import 'server-only';
import {
  EXTERNAL_AS_DIAG_WRITE_TIMEOUT_MS,
  EXTERNAL_AS_LIST_TIMEOUT_MS,
  EXTERNAL_AS_MAX_RESPONSE_BYTES,
  EXTERNAL_AS_ONE_TIMEOUT_MS,
  EXTERNAL_AS_WRITE_BODY_MAX,
  EXTERNAL_AS_WRITE_ENABLED,
} from './config';
import { describeFirstRow, failCode, parseListBody, parseOneBody, parseWriteReply, type ParsedWriteFail } from './parse';
import { isKnownStatus } from './rules';
import {
  EXTERNAL_AS_FIELD_LABEL,
  type ExternalAsCode,
  type ExternalAsDiag,
  type ExternalAsListResult,
  type ExternalAsOneResult,
  type ExternalAsSeenValues,
  type ExternalAsSetValues,
  type ExternalAsWriteAction,
  type ExternalAsWriteFail,
  type ExternalAsWriteResult,
} from './types';

/**
 * 복합기 외부AS이관 창구를 부르는 **유일한 파일**(설계 K2~K4·K17). 환경값
 * MFP_EXTERNAL_AS_URL · MFP_EXTERNAL_AS_READ_KEY · MFP_EXTERNAL_AS_WRITE_KEY 를 읽는 곳도 여기뿐.
 *  - 주소 검사(K3): https · 사용자/비밀번호/포트/?/# 없음 · 호스트 .vercel.app · 경로 '' '/' 또는 읽기 주소 전체. 하나라도 아니면 키를 싣기 전에 no_config.
 *  - 모든 fetch: redirect 'error' · cache 'no-store' · 시간 제한 · 응답 8MB 넘으면 bad_shape · 자동 재시도 0.
 *  - 로그 '[external-as]' + 무엇·HTTP·code·건수·ms 만(이름·거래처·연락처·증상·id·clientKey·키·주소·복합기 message·err.message 없음).
 *  - 쓰기(②단계) = `postWrite` **한 길**(쓰기 키로 쓰기 주소 POST 는 여기와 진단의 빈 본문 {} 뿐). 첫 줄에서 EXTERNAL_AS_WRITE_ENABLED 확인 —
 *    false 면 키도 안 읽고 fetch 도 안 함('write_off'). 반복문 안에서 부르지 않음(일괄 쓰기 없음).
 */

const READ_PATH = '/api/export/external-as';
const WRITE_PATH = '/api/export/external-as/write';

/** 쓰기 한 번 시간 한도(검사실 조건 Y13 — 8~10초, 쓰기 전용). 넘으면 'timeout' = 저장됐는지 모름. 자동 재시도 없음 */
const WRITE_TIMEOUT_MS = 9_000;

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
  too_big: '내용이 너무 길어요 — 증상·특이사항·메모를 줄여 주세요',
  no_change: '바뀐 게 없어요',
  bad_input: '값을 확인해 주세요',
  cannot_delete: "지울 수 없는 건이에요 — IT 가 만든 접수대기 건만 지워요(업체에 넘긴 뒤엔 상태를 '취소'로 바꿔 주세요)",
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

type CallOk = { ok: true; status: number; json: unknown; oversize: boolean; ms: number; retryAfterSec: number | null };
type CallFail = { ok: false; code: 'no_config' | 'timeout' | 'network'; ms: number };

/** Retry-After 머리(초 숫자만) → 1~3600, 아니면 null */
function retryAfterOf(v: string | null): number | null {
  if (!v || !/^\d{1,6}$/.test(v.trim())) return null;
  const n = Number(v.trim());
  return n >= 1 ? Math.min(n, 3600) : null;
}

/**
 * 부르기 한 길(읽기·쓰기 공통). kind 가 키와 주소를 같이 정함 — 'read' = 읽기 키 + 읽기 주소, 'write' = 쓰기 키 + 쓰기 주소
 * (읽기 키로 쓰기·쓰기 키로 읽기를 못 하게 한 묶음). kind 'write' 로 부르는 곳 = postWrite·진단(빈 본문 {})뿐.
 */
async function call(
  label: 'list' | 'one' | 'diag-write' | ExternalAsWriteAction,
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
    return { ok: true, status: res.status, json, oversize, ms: Date.now() - t0, retryAfterSec: retryAfterOf(res.headers.get('retry-after')) };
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

// ───────── 쓰기(②단계) — 한 길 ─────────

/** 창구에 보내는 본문(서버 액션이 칸 이름·값·이름·id·clientKey 를 다 검사·정리한 뒤에만 만듦) */
export type ExternalAsWriteBody =
  | { action: 'create'; clientKey: string; by: string; set: ExternalAsSetValues }
  | { action: 'update'; id: string; by: string; set: ExternalAsSetValues; before: ExternalAsSeenValues }
  | { action: 'delete'; id: string; by: string; expectUpdatedAt: string };

/** 모름(uncertain)일 때 이유 한 마디 */
const UNSURE_REASON: Partial<Record<ExternalAsCode, string>> = {
  timeout: '복합기 창구가 시간 안에 답하지 않음',
  network: '복합기 창구 연결이 끊김',
  db_unavailable: '복합기 DB 가 답하지 않음',
  internal: '복합기 쪽 오류',
  bad_shape: '복합기 응답 모양이 다름',
  bad_schema: '복합기 창구 판이 다름',
};

function labelsOf(fields: readonly string[] | undefined): string[] {
  return (fields ?? []).map((f) => EXTERNAL_AS_FIELD_LABEL[f as keyof typeof EXTERNAL_AS_FIELD_LABEL]).filter((x): x is string => Boolean(x));
}

/** 실패 → 화면 글(우리 상수로만 — 복합기 message 는 안 씀) */
function writeText(p: ParsedWriteFail, action: ExternalAsWriteAction, retryAfterSec: number | null): string {
  if (p.uncertain) {
    const what = action === 'create' ? '등록됐는지' : action === 'delete' ? '지워졌는지' : '저장됐는지';
    const tail =
      action === 'create'
        ? '[같은 내용 다시 보내기]를 눌러 주세요(같은 등록은 두 번 생기지 않아요). 창을 닫고 🔄 로 목록을 봐도 돼요.'
        : '[다시 읽어 확인]을 눌러 주세요.';
    return `${what} 몰라요(${UNSURE_REASON[p.code] ?? '복합기 답을 못 받음'}) — ${tail}`;
  }
  switch (p.code) {
    case 'conflict':
      return p.fields?.includes('updatedAt')
        ? '그 사이 다른 곳에서 바뀌어 안 지웠어요 — 새 값을 보고 다시 해 주세요.'
        : '그 사이 다른 곳에서 바뀌어 아무것도 안 바꿨어요 — 새 값으로 다시 열어 주세요.';
    case 'not_found':
      return '그 건이 없어요 — 이미 지워졌을 수 있어요.';
    case 'bad_request': {
      const labels = labelsOf(p.fields);
      return labels.length ? `복합기가 ${labels.join('·')} 칸 값을 받지 않았어요 — 값을 확인해 주세요.` : FAIL_TEXT.bad_request;
    }
    case 'rate_limited':
      return retryAfterSec ? `요청이 너무 잦아요 — ${retryAfterSec}초쯤 뒤 다시 해 주세요.` : FAIL_TEXT.rate_limited;
    case 'bad_shape':
      return '복합기 창구 응답 모양이 달라 안 바꿨어요 — 개발 담당에게 알려 주세요.';
    default:
      return FAIL_TEXT[p.code];
  }
}

/**
 * 복합기 쓰기 창구 POST — **쓰기 한 길**(설계 K6·K10, 검사실 조건 Y1·Y2·Y11~Y13·Y15·Y22).
 * 1) 쓰기 스위치(config) 꺼짐 → 키도 안 읽고 fetch 도 안 하고 write_off. 2) 본문 UTF-8 16KB 넘음 → too_big(안 부름).
 * 3) call('write') — 쓰기 키 + 쓰기 주소만, 9초, redirect 'error', no-store, 자동 재시도 0.
 * 4) 응답은 parseWriteReply(code 만 믿음, message 버림) — 시간 초과·끊김·503 db_unavailable·5xx = uncertain(저장됐는지 모름).
 * expect.transferNo = 고치기 때 화면이 본 X-n(숫자일 때만 응답 줄과 비교).
 */
export async function postWrite(body: ExternalAsWriteBody, expect: { transferNo?: number | null } = {}): Promise<ExternalAsWriteResult> {
  if (!EXTERNAL_AS_WRITE_ENABLED) return { ok: false, code: 'write_off', error: FAIL_TEXT.write_off, uncertain: false };

  const text = JSON.stringify(body);
  if (new TextEncoder().encode(text).byteLength > EXTERNAL_AS_WRITE_BODY_MAX) {
    return { ok: false, code: 'too_big', error: FAIL_TEXT.too_big, uncertain: false };
  }

  const got = await call(body.action, 'write', { method: 'POST', body: text, timeoutMs: WRITE_TIMEOUT_MS });
  if (!got.ok) {
    // no_config = 키를 싣기 전에 멈춤(확실히 안 씀) / timeout·network = 보냈을 수 있음(모름)
    const p: ParsedWriteFail = { ok: false, code: got.code, uncertain: got.code !== 'no_config' };
    return { ...p, error: got.code === 'no_config' ? FAIL_TEXT.no_config : writeText(p, body.action, null) };
  }
  if (got.oversize) {
    console.warn(`[external-as] ${body.action} ${got.status} → bad_shape(너무 큼) ms=${got.ms}`);
    const p: ParsedWriteFail = { ok: false, code: 'bad_shape', uncertain: got.status === 200 || got.status >= 500 };
    return { ...p, error: writeText(p, body.action, null) };
  }

  const r = parseWriteReply(got.status, got.json, {
    action: body.action,
    id: body.action === 'create' ? null : body.id,
    transferNo: body.action === 'update' ? expect.transferNo : null,
  });
  if (r.ok) {
    console.warn(`[external-as] ${body.action} ${got.status} ok${r.duplicate ? ' duplicate' : ''} ms=${got.ms}`);
    return r;
  }
  console.warn(`[external-as] ${body.action} ${got.status} → ${r.code}${r.uncertain ? ' uncertain' : ''} ms=${got.ms}`);
  const out: ExternalAsWriteFail = { ...r, error: writeText(r, body.action, got.retryAfterSec) };
  const labels = labelsOf(r.fields);
  if (labels.length) out.fieldsLabel = labels;
  if (r.code === 'rate_limited' && got.retryAfterSec) out.retryAfterSec = got.retryAfterSec;
  return out;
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
