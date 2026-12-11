import 'server-only';
import {
  EXTERNAL_AS_DIAG_WRITE_TIMEOUT_MS,
  EXTERNAL_AS_LIST_TIMEOUT_MS,
  EXTERNAL_AS_MAX_RESPONSE_BYTES,
  EXTERNAL_AS_ONE_TIMEOUT_MS,
} from './config';
import { describeFirstRow, failCode, parseListBody, parseOneBody } from './parse';
import { isKnownStatus } from './rules';
import type { ExternalAsCode, ExternalAsDiag, ExternalAsListResult, ExternalAsOneResult } from './types';

/**
 * 복합기 외부AS이관 창구를 부르는 **유일한 파일**(설계 K2~K4·K17). 환경값
 * MFP_EXTERNAL_AS_URL · MFP_EXTERNAL_AS_READ_KEY · MFP_EXTERNAL_AS_WRITE_KEY 를 읽는 곳도 여기뿐.
 *  - 주소 검사(K3): https · 사용자/비밀번호/포트/?/# 없음 · 호스트 .vercel.app · 경로 '' '/' 또는 읽기 주소 전체. 하나라도 아니면 키를 싣기 전에 no_config.
 *  - 모든 fetch: redirect 'error' · cache 'no-store' · 시간 제한 · 응답 8MB 넘으면 bad_shape · 자동 재시도 0.
 *  - 로그 '[external-as]' + 무엇·HTTP·code·건수·ms 만(이름·거래처·연락처·키·주소·복합기 message·err.message 없음).
 *  - 쓰기(②단계)는 아직 없음 — 진단의 빈 본문 {} 한 번만(복합기가 본문 검사를 먼저 해서 아무것도 안 씀).
 */

const READ_PATH = '/api/export/external-as';
const WRITE_PATH = '/api/export/external-as/write';

const FAIL_TEXT: Record<ExternalAsCode, string> = {
  no_config: '복합기 창구 주소·키가 아직 없어요 — 개발 담당에게 알려 주세요',
  unauthorized: '복합기 창구 키가 맞지 않아요 — 개발 담당에게 알려 주세요',
  not_configured: '복합기 창구가 아직 준비 안 됐어요(키 또는 SQL) — 복합기 담당에게 알려 주세요',
  db_unavailable: '복합기 쪽 데이터를 지금 못 읽어요 — 잠시 뒤 다시 읽어 주세요',
  rate_limited: '요청이 너무 잦아요 — 잠시 뒤 다시 해 주세요',
  bad_request: '요청이 잘못됐어요 — 개발 담당에게 알려 주세요',
  not_ours: '복합기 건은 복합기 앱에서 고쳐요',
  not_found: '그 건이 없어요(지워졌을 수 있어요)',
  conflict: '그 사이 다른 곳에서 바뀌었어요',
  internal: '복합기 쪽에서 오류가 났어요 — 잠시 뒤 다시 읽어 주세요',
  timeout: '복합기 창구가 시간 안에 답하지 않아요 — 다시 읽어 주세요',
  network: '복합기 창구에 연결이 안 돼요 — 다시 읽어 주세요',
  bad_shape: '복합기 창구가 보낸 모양이 달라요 — 하나도 가져오지 않았어요',
  bad_schema: '복합기 창구 판이 바뀌었어요 — 개발 담당에게 알려 주세요',
  write_off: '지금은 보기만 할 수 있어요',
  too_big: '내용이 너무 길어요',
};

export function externalAsFailText(code: ExternalAsCode): string {
  return FAIL_TEXT[code];
}

function fail(code: ExternalAsCode): { ok: false; code: ExternalAsCode; error: string } {
  return { ok: false, code, error: FAIL_TEXT[code] };
}

// ───────── 주소·키 ─────────

type UrlShape = ExternalAsDiag['configured']['urlShape'];

/** 주소 꼴 검사. 통과하면 'https://<호스트>' 만(경로는 코드가 붙임) */
function checkUrl(raw: string | undefined): { base: string | null; shape: UrlShape } {
  const s = (raw ?? '').trim();
  if (!s) return { base: null, shape: 'empty' };
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return { base: null, shape: 'bad' };
  }
  if (u.protocol !== 'https:') return { base: null, shape: 'bad' };
  if (u.username !== '' || u.password !== '' || u.port !== '' || u.search !== '' || u.hash !== '') return { base: null, shape: 'bad' };
  const host = u.hostname.toLowerCase();
  if (!host.endsWith('.vercel.app') || host.length <= '.vercel.app'.length || host.startsWith('.')) return { base: null, shape: 'bad' };
  const path = u.pathname.replace(/\/+$/, '');
  if (path === '') return { base: `https://${host}`, shape: 'origin_only' };
  if (path === READ_PATH) return { base: `https://${host}`, shape: 'full_read_url' };
  return { base: null, shape: 'bad' };
}

/** 키 — 앞뒤 공백 뗌, 머리에 실을 수 있는 글자(보이는 ASCII)만, 1~512자 */
function checkKey(raw: string | undefined): string | null {
  const s = (raw ?? '').trim();
  return s && s.length <= 512 && /^[\x21-\x7e]+$/.test(s) ? s : null;
}

// ───────── 부르기 한 길 ─────────

type CallOk = { ok: true; status: number; json: unknown; oversize: boolean; ms: number };
type CallFail = { ok: false; code: 'no_config' | 'timeout' | 'network'; ms: number };

async function call(
  label: 'list' | 'one' | 'diag-write',
  kind: 'read' | 'write',
  o: { method: 'GET' | 'POST'; query?: URLSearchParams; body?: string; timeoutMs: number },
): Promise<CallOk | CallFail> {
  const { base } = checkUrl(process.env.MFP_EXTERNAL_AS_URL);
  const key = checkKey(kind === 'read' ? process.env.MFP_EXTERNAL_AS_READ_KEY : process.env.MFP_EXTERNAL_AS_WRITE_KEY);
  if (!base || !key) return { ok: false, code: 'no_config', ms: 0 };
  const url = new URL(kind === 'read' ? READ_PATH : WRITE_PATH, base);
  if (o.query) url.search = o.query.toString();
  const headers: Record<string, string> = { 'x-export-key': key, Accept: 'application/json' };
  if (o.body !== undefined) headers['Content-Type'] = 'application/json';
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      method: o.method,
      headers,
      body: o.body,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(o.timeoutMs),
    });
    const buf = await res.arrayBuffer();
    let json: unknown = undefined;
    const oversize = buf.byteLength > EXTERNAL_AS_MAX_RESPONSE_BYTES;
    if (buf.byteLength > 0 && !oversize) {
      try {
        json = JSON.parse(new TextDecoder().decode(buf));
      } catch {
        json = undefined;
      }
    }
    return { ok: true, status: res.status, json, oversize, ms: Date.now() - t0 };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const timeout = name === 'TimeoutError' || name === 'AbortError';
    console.warn(`[external-as] ${label} 실패(${timeout ? '시간 초과' : name || '연결'}) ms=${Date.now() - t0}`); // err.message 는 주소가 섞일 수 있어 안 남김
    return { ok: false, code: timeout ? 'timeout' : 'network', ms: Date.now() - t0 };
  }
}

// ───────── 읽기 ─────────

/** 목록 읽기(team 은 서버가 고른 값만) */
export async function fetchExternalAsList(team: 'all' | 'it' | 'mfp' = 'all'): Promise<ExternalAsListResult> {
  const query = new URLSearchParams();
  query.set('team', team);
  const got = await call('list', 'read', { method: 'GET', query, timeoutMs: EXTERNAL_AS_LIST_TIMEOUT_MS });
  if (!got.ok) return fail(got.code);
  if (got.status !== 200) {
    const code = failCode(got.status, got.json);
    console.warn(`[external-as] list ${got.status} → ${code} ms=${got.ms}`);
    return fail(code);
  }
  if (got.oversize) return fail('bad_shape');
  const p = parseListBody(got.json);
  if (!p.ok) {
    console.warn(`[external-as] list 200 ${p.code} ms=${got.ms}`);
    return fail(p.code);
  }
  console.warn(`[external-as] list 200 rows=${p.rows.length} bad=${p.badRows} ms=${got.ms}`);
  return { ok: true, rows: p.rows, readAt: p.readAt, badRows: p.badRows, ms: got.ms };
}

/** 한 건 읽기(?id=) — id 는 uuid 꼴만 */
export async function fetchExternalAsOne(id: string): Promise<ExternalAsOneResult> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return fail('bad_request');
  const query = new URLSearchParams();
  query.set('id', id.toLowerCase());
  const got = await call('one', 'read', { method: 'GET', query, timeoutMs: EXTERNAL_AS_ONE_TIMEOUT_MS });
  if (!got.ok) return fail(got.code);
  if (got.status !== 200) {
    const code = failCode(got.status, got.json);
    console.warn(`[external-as] one ${got.status} → ${code} ms=${got.ms}`);
    return fail(code);
  }
  if (got.oversize) return fail('bad_shape');
  const p = parseOneBody(got.json);
  console.warn(`[external-as] one 200 ${p.kind === 'bad' ? p.code : p.kind} ms=${got.ms}`);
  if (p.kind === 'bad') return fail(p.code);
  if (p.kind === 'gone') return { ok: true, kind: 'gone' };
  return { ok: true, kind: 'row', row: p.row };
}

// ───────── 진단(K17) ─────────

/** 첫 연결 진단 — 값 없이 칸 이름·종류·건수·HTTP·code 만. 쓰기는 빈 본문 {} 한 번(400 이면 키 맞음, 아무것도 안 씀) */
export async function diagExternalAsWindow(): Promise<ExternalAsDiag> {
  const urlRaw = process.env.MFP_EXTERNAL_AS_URL;
  const readKey = checkKey(process.env.MFP_EXTERNAL_AS_READ_KEY);
  const writeKey = checkKey(process.env.MFP_EXTERNAL_AS_WRITE_KEY);
  const u = checkUrl(urlRaw);
  const report: ExternalAsDiag = {
    configured: {
      url: (urlRaw ?? '').trim() !== '',
      urlShape: u.shape,
      readKey: readKey !== null,
      writeKey: writeKey !== null,
      keysDiffer: readKey && writeKey ? readKey !== writeKey : null,
    },
    read: {
      http: null, code: null, ms: 0, schemaOk: null, countIt: null, countAll: null,
      shape: null, missingFields: [], extraFields: [], unknownStatusCount: 0,
    },
    write: { http: null, code: null, ms: 0, keyOk: false },
  };
  if (!u.base) {
    report.read.code = 'no_config';
    report.write.code = 'no_config';
    return report;
  }

  if (readKey) {
    const q = new URLSearchParams();
    q.set('team', 'it');
    const it = await call('list', 'read', { method: 'GET', query: q, timeoutMs: EXTERNAL_AS_LIST_TIMEOUT_MS });
    if (!it.ok) {
      report.read.code = it.code;
      report.read.ms = it.ms;
    } else {
      report.read.http = it.status;
      report.read.ms = it.ms;
      if (it.status === 200 && !it.oversize) {
        const d = describeFirstRow(it.json);
        report.read.shape = d.shape;
        report.read.missingFields = d.missing;
        report.read.extraFields = d.extra;
        report.read.countIt = d.count;
        const p = parseListBody(it.json);
        report.read.schemaOk = p.ok || p.code !== 'bad_schema';
        if (!p.ok) report.read.code = p.code;
        else report.read.unknownStatusCount = p.rows.filter((r) => !isKnownStatus(r.status)).length;
        const qa = new URLSearchParams();
        qa.set('team', 'all');
        const all = await call('list', 'read', { method: 'GET', query: qa, timeoutMs: EXTERNAL_AS_LIST_TIMEOUT_MS });
        if (all.ok && all.status === 200 && !all.oversize) report.read.countAll = describeFirstRow(all.json).count;
      } else {
        report.read.code = it.oversize ? 'bad_shape' : failCode(it.status, it.json);
      }
    }
  } else {
    report.read.code = 'no_config';
  }

  if (writeKey) {
    const w = await call('diag-write', 'write', { method: 'POST', body: '{}', timeoutMs: EXTERNAL_AS_DIAG_WRITE_TIMEOUT_MS });
    if (!w.ok) {
      report.write.code = w.code;
      report.write.ms = w.ms;
    } else {
      report.write.http = w.status;
      report.write.ms = w.ms;
      const field = typeof (w.json as { field?: unknown } | undefined)?.field === 'string' ? (w.json as { field: string }).field : '';
      report.write.keyOk = w.status === 400 && field === 'action';
      if (!report.write.keyOk) report.write.code = failCode(w.status, w.json);
    }
  } else {
    report.write.code = 'no_config';
  }
  console.warn(`[external-as] diag read=${report.read.http ?? report.read.code} write=${report.write.http ?? report.write.code}`);
  return report;
}
