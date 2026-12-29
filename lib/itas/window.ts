import 'server-only';
import { ITAS_HANDLING_BODY_MAX } from './config';
import {
  describeShape,
  parseHandlingReply,
  parseWindowKey,
  parseWindowList,
  windowKeyKind,
  type HandlingReply,
  type WindowShape,
} from './feedRow';
import { kstYmd, shiftYmd } from './normalize';
import type { ItasWindowErrorCode, ItasWindowRow, PushField } from './types';

/**
 * CS 쪽 IT 창구를 부르는 **유일한 파일**(설계 docs/tasks/2026-12-10-itas-window.md M1~M4, 검사실 C9·C10).
 *  - R1 받기  GET  <주소>/functions/v1/it-as-feed?since=…&open=1  (fetchWindowList)
 *             GET  <주소>/functions/v1/it-as-feed?key=…            (fetchWindowKey)
 *  - R2 돌려쓰기 POST <주소>/functions/v1/it-as-handling {key,set,before,by} (postWindowHandling — import 하는 곳은 lib/itas/push.ts 하나)
 *  - 첫 연결 진단(diagWindow — 값 없이 칸 이름·종류·건수, R2 는 빈 본문 {} 로 불러 400 이면 열쇠·주소 맞음)
 *
 * 지키는 것
 *  - 주소 = 환경값 FIELD_ITAS_BASE_URL(앞뒤 공백 뗌) → new URL 로 읽어 https · 사용자·비밀번호·포트·?·# 없음 · 경로 '' 또는 '/' ·
 *    호스트가 .supabase.co 로 끝남. 하나라도 아니면 토큰을 머리에 싣기 전에 no_key(부르지 않음). 새 코드엔 주소 글자를 두지 않음(M2).
 *  - 토큰 = 환경값 FIELD_ITAS_TOKEN → 머리 x-itas-token. 이 파일 밖에선 이 이름들을 읽지 않음. 값은 로그·응답·오류 글 어디에도 없음.
 *  - 모든 fetch: redirect 'error'(토큰이 다른 곳으로 새지 않게) · cache 'no-store' · 시간 한도(목록 15초·키 25초·R2 30초).
 *  - 로그 = '[itas-window]' + 무엇·HTTP 숫자·건수·ms·우리 code 만. CS 의 error·message 글·열쇠·업체·처리내용·주소·err.message 는 안 남김.
 */

const FEED_PATH = '/functions/v1/it-as-feed';
const HANDLING_PATH = '/functions/v1/it-as-handling';
const LIST_TIMEOUT_MS = 15_000;
const KEY_TIMEOUT_MS = 25_000;
const HANDLING_TIMEOUT_MS = 30_000;
const DIAG_AUTH_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024; // 2000줄 목록도 넉넉히 — 넘으면 모양 다름으로 봄
const BY_MAX = 20;

const FAIL_TEXT: Record<ItasWindowErrorCode, string> = {
  no_key: 'CS 창구 열쇠·주소가 아직 없어요 — 개발 담당에게 알려 주세요',
  forbidden: 'CS 창구 열쇠가 맞지 않아요 — 개발 담당에게 알려 주세요',
  cs_off: 'CS 창구가 꺼져 있어요(CS 쪽) — CS 담당에게 알려 주세요',
  bad_request: '받는 요청이 잘못됐어요 — 개발 담당에게 알려 주세요',
  unreachable: 'CS 창구가 응답하지 않아요 — 잠시 뒤 저절로 다시 해요',
  bad_shape: 'CS 창구가 보낸 모양이 달라요 — 하나도 가져오지 않았어요',
  too_many: 'CS 창구 접수가 한 번에 너무 많아요 — 하나도 가져오지 않았어요',
};

export function windowFailText(code: ItasWindowErrorCode): string {
  return FAIL_TEXT[code];
}

// ───────── 주소·토큰 ─────────

/** C9 — 주소 검사. 통과하면 'https://<호스트>' 만(경로는 코드가 붙임), 아니면 null */
export function checkedBase(raw: string | undefined): string | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  if (u.username !== '' || u.password !== '' || u.port !== '' || u.search !== '' || u.hash !== '') return null;
  if (u.pathname !== '' && u.pathname !== '/') return null;
  const host = u.hostname.toLowerCase();
  if (!host.endsWith('.supabase.co') || host.length <= '.supabase.co'.length || host.startsWith('.')) return null;
  return `https://${host}`;
}

/** 토큰 — 앞뒤 공백 뗌, 머리에 실을 수 있는 글자(보이는 ASCII)만, 1~512자. 아니면 null */
export function checkedToken(raw: string | undefined): string | null {
  const s = (raw ?? '').trim();
  if (!s || s.length > 512 || !/^[\x21-\x7e]+$/.test(s)) return null;
  return s;
}

type Conf = { base: string; token: string };
function conf(): Conf | null {
  const base = checkedBase(process.env.FIELD_ITAS_BASE_URL);
  const token = checkedToken(process.env.FIELD_ITAS_TOKEN);
  return base && token ? { base, token } : null;
}

/** 창구 열쇠·주소가 있는지(주소는 C9 검사를 통과해야 true). 값은 안 돌려줌 */
export function itasWindowReady(): { token: boolean; base: boolean } {
  return { token: checkedToken(process.env.FIELD_ITAS_TOKEN) !== null, base: checkedBase(process.env.FIELD_ITAS_BASE_URL) !== null };
}

// ───────── 부르기 한 길 ─────────

type CallOk = { ok: true; status: number; json: unknown; ms: number };
type CallFail = { ok: false; reason: 'no_key' | 'timeout' | 'network'; ms: number };

/**
 * 창구 한 번 부르기 — 이 파일의 fetch 는 여기 하나. 주소·토큰 검사를 통과해야만 부름.
 * 본문은 JSON 으로 읽어 돌려줌(JSON 아니거나 너무 크면 json = undefined — 부르는 쪽이 모양 다름으로 봄).
 */
async function windowCall(
  label: 'list' | 'key' | 'handling' | 'diag-handling',
  path: typeof FEED_PATH | typeof HANDLING_PATH,
  o: { method: 'GET' | 'POST'; query?: URLSearchParams; body?: string; timeoutMs: number },
): Promise<CallOk | CallFail> {
  const c = conf();
  if (!c) return { ok: false, reason: 'no_key', ms: 0 };
  const url = new URL(path, c.base);
  if (o.query) url.search = o.query.toString();
  const headers: Record<string, string> = { 'x-itas-token': c.token, Accept: 'application/json' };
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
    if (buf.byteLength > 0 && buf.byteLength <= MAX_RESPONSE_BYTES) {
      try {
        json = JSON.parse(new TextDecoder().decode(buf));
      } catch {
        json = undefined; // JSON 아님(게이트웨이 글 등) — 부르는 쪽이 모양 다름·cs_error 로 봄
      }
    }
    return { ok: true, status: res.status, json, ms: Date.now() - t0 };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const timeout = name === 'TimeoutError' || name === 'AbortError';
    // err.message 는 안 남김(주소가 섞일 수 있음 — C10)
    console.warn(`[itas-window] ${label} 실패(${timeout ? '시간 초과' : name || '연결'}) ms=${Date.now() - t0}`);
    return { ok: false, reason: timeout ? 'timeout' : 'network', ms: Date.now() - t0 };
  }
}

/** R1 HTTP 숫자 → 실패 code(§5-4) */
function failCodeOf(status: number): ItasWindowErrorCode {
  if (status === 401 || status === 403) return 'forbidden';
  if (status === 503) return 'cs_off';
  if (status === 408 || status === 429 || status >= 500) return 'unreachable';
  return 'bad_request';
}

function fail(code: ItasWindowErrorCode): { ok: false; code: ItasWindowErrorCode; error: string } {
  return { ok: false, code, error: FAIL_TEXT[code] };
}

// ───────── R1 목록 ─────────

export type WindowListResult =
  | { ok: true; rows: ItasWindowRow[]; truncated: boolean; clipped: boolean; badShape: number; ms: number }
  | { ok: false; code: ItasWindowErrorCode; error: string };

/**
 * R1 목록(M10 — 보통 since=오늘−n & open=1, 그날 첫 번은 since=오늘−90. n = importer.WINDOW_NORMAL_DAYS, 2026-12-23 부터 7).
 * `open=1` 은 거르기가 아니라 **확장**(since 범위 + 그 앞 90일 안의 안 끝난 줄도) — 빼면 안 끝난 줄이 목록에서 사라짐.
 * 실패면 줄 0(아무것도 안 씀은 부르는 쪽)
 */
export async function fetchWindowList(q: { since: string; open: boolean }): Promise<WindowListResult> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(q.since)) return fail('bad_request');
  const query = new URLSearchParams();
  query.set('since', q.since);
  if (q.open) query.set('open', '1');
  const got = await windowCall('list', FEED_PATH, { method: 'GET', query, timeoutMs: LIST_TIMEOUT_MS });
  if (!got.ok) return fail(got.reason === 'no_key' ? 'no_key' : 'unreachable');
  if (got.status !== 200) {
    const code = failCodeOf(got.status);
    console.warn(`[itas-window] list ${got.status} → ${code} ms=${got.ms}`);
    return fail(code);
  }
  const parsed = parseWindowList(got.json);
  if (!parsed.ok) {
    console.warn(`[itas-window] list 200 모양 다름 ms=${got.ms}`);
    return fail('bad_shape');
  }
  console.warn(
    `[itas-window] list 200 rows=${parsed.rows.length} bad=${parsed.badShape}${parsed.truncated ? ' truncated' : ''}${parsed.clipped ? ' clipped' : ''} ms=${got.ms}`,
  );
  return { ok: true, rows: parsed.rows, truncated: parsed.truncated, clipped: parsed.clipped, badShape: parsed.badShape, ms: got.ms };
}

// ───────── R1 한 건 ─────────

export type WindowKeyResult =
  | { kind: 'row'; row: ItasWindowRow }
  | { kind: 'merged'; mergedInto: string } // 404 + mergedInto(시트 열쇠인데 앱 접수에 이어진 줄)
  | { kind: 'gone' } // 404(없음·IT 아님)
  | { kind: 'failed'; code: ItasWindowErrorCode; error: string };

/** R1 한 건(?key=). 열쇠 꼴이 아니면 부르지 않고 bad_request. timeoutMs 는 25초 안에서 줄일 때만(확인 읽기 25초 예산) */
export async function fetchWindowKey(key: string, opts?: { timeoutMs?: number }): Promise<WindowKeyResult> {
  if (!windowKeyKind(key)) return { kind: 'failed', ...failNoOk('bad_request') };
  const timeoutMs = Math.max(1_000, Math.min(KEY_TIMEOUT_MS, opts?.timeoutMs ?? KEY_TIMEOUT_MS));
  const query = new URLSearchParams();
  query.set('key', key);
  const got = await windowCall('key', FEED_PATH, { method: 'GET', query, timeoutMs });
  if (!got.ok) return { kind: 'failed', ...failNoOk(got.reason === 'no_key' ? 'no_key' : 'unreachable') };
  if (got.status !== 200 && got.status !== 404) {
    const code = failCodeOf(got.status);
    console.warn(`[itas-window] key ${got.status} → ${code} ms=${got.ms}`);
    return { kind: 'failed', ...failNoOk(code) };
  }
  const parsed = parseWindowKey(got.status, got.json, key);
  console.warn(`[itas-window] key ${got.status} ${parsed.kind}${parsed.kind === 'row' && parsed.row.stale ? ' stale' : ''} ms=${got.ms}`);
  if (parsed.kind === 'bad_shape') return { kind: 'failed', ...failNoOk('bad_shape') };
  return parsed;
}

function failNoOk(code: ItasWindowErrorCode): { code: ItasWindowErrorCode; error: string } {
  return { code, error: FAIL_TEXT[code] };
}

// ───────── R2 돌려쓰기 ─────────

export type HandlingBodyInput = {
  key: string;
  set: Partial<Record<PushField, string>>;
  before: Partial<Record<PushField, string>>;
  by: string;
};

export type PostHandlingResult =
  | { kind: 'reply'; reply: HandlingReply; bytes: number; ms: number }
  /**
   * no_key = 열쇠·주소 없음(안 부름) · bad_request = 우리 본문 검사에 걸림(안 부름 — 우리 실수) · too_big = 8,000바이트 넘음(안 부름)
   * timeout = 30초 안에 답 없음·끊김(들어갔을 수도 — R2 는 같은 요청 두 번이 안전)
   */
  | { kind: 'failed'; code: 'no_key' | 'bad_request' | 'too_big' | 'timeout'; bytes: number };

const PUSH_FIELD_SET = new Set<string>(['handler', 'result', 'handled', 'start', 'end']);

/**
 * R2 한 번(본문 {key, set, before, by} 만 — 다른 칸은 싣지 않음). 보내기 판단·잠금·결과 쓰기는 lib/itas/push.ts.
 * 여기서는 마지막 안전 검사만: 열쇠 꼴 · by 1~20자 · set 은 보내는 다섯 칸 중 하나 이상(글자) · before 는 set 칸만(글자) · 8,000바이트.
 */
export async function postWindowHandling(body: HandlingBodyInput): Promise<PostHandlingResult> {
  const by = typeof body.by === 'string' ? body.by.trim().replace(/\s+/g, ' ') : '';
  const setKeys = Object.keys(body.set ?? {});
  const beforeKeys = Object.keys(body.before ?? {});
  const okShape =
    windowKeyKind(body.key) !== null &&
    by.length >= 1 &&
    by.length <= BY_MAX &&
    setKeys.length > 0 &&
    setKeys.every((k) => PUSH_FIELD_SET.has(k) && typeof body.set[k as PushField] === 'string') &&
    beforeKeys.every((k) => setKeys.includes(k) && typeof body.before[k as PushField] === 'string');
  if (!okShape) return { kind: 'failed', code: 'bad_request', bytes: 0 };
  const set: Record<string, string> = {};
  const before: Record<string, string> = {};
  for (const k of setKeys) set[k] = body.set[k as PushField] as string;
  for (const k of setKeys) before[k] = typeof body.before[k as PushField] === 'string' ? (body.before[k as PushField] as string) : '';
  const text = JSON.stringify({ key: body.key, set, before, by });
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > ITAS_HANDLING_BODY_MAX) return { kind: 'failed', code: 'too_big', bytes };
  const got = await windowCall('handling', HANDLING_PATH, { method: 'POST', body: text, timeoutMs: HANDLING_TIMEOUT_MS });
  if (!got.ok) return { kind: 'failed', code: got.reason === 'no_key' ? 'no_key' : 'timeout', bytes };
  const reply = parseHandlingReply(got.status, got.json);
  console.warn(
    `[itas-window] handling ${got.status} db=${reply.db || '-'} sheet=${reply.sheet || '-'}${reply.sheetErrorCode ? ` sheetCode=${reply.sheetErrorCode}` : ''}${reply.reason ? ` reason=${reply.reason}` : ''} fields=${setKeys.length} ms=${got.ms}`,
  );
  return { kind: 'reply', reply, bytes, ms: got.ms };
}

// ───────── 진단(M30) ─────────

export type WindowDiag = {
  configured: {
    token: boolean;
    base: boolean; // 환경값이 있음
    baseLooksSupabase: boolean; // C9 검사 통과
    /**
     * 카톡·①'' 와 같은 CS 프로젝트인지 — null(안 셈): 카톡 쪽 주소 환경값은 ITAS 파일 중 source.ts 만 읽는 규칙(①'' J12 ③)이라
     * 여기서 비교하지 않음. 팀장이 Vercel 화면에서 두 값의 호스트를 눈으로 비교.
     */
    sameProjectAsMessenger: null;
  };
  list: { since: string; http: number | null; code: ItasWindowErrorCode | null; ms: number; shape: WindowShape | null };
  key: {
    probed: boolean;
    http: number | null;
    ms: number;
    result: 'row' | 'merged' | 'gone' | 'bad_shape' | 'failed' | null;
    stale: boolean | null;
    nullFields: string[];
  };
  /** R2 빈 본문 {} — 400 이면 열쇠·주소 맞음(CS 는 본문 검사가 먼저라 아무것도 안 씀) */
  handlingAuth: { http: number | null; ms: number; ok: boolean };
};

/**
 * 첫 연결 진단 — 값 없이 칸 이름·종류·건수(쓰기 0). 목록 = since 오늘−7 & open=1.
 * 키 조회는 probeKey(없으면 목록에서 원격 탭이 이어진 앱 줄 하나, 없으면 첫 줄)로 한 번.
 * rows 는 importer 가 "우리 표와 몇 개 맞는지"(건수만)를 셀 때만 씀 — 응답에 싣지 말 것.
 */
export async function diagWindow(probeKey: string | null): Promise<{ report: WindowDiag; rows: ItasWindowRow[] }> {
  const envBase = (process.env.FIELD_ITAS_BASE_URL ?? '').trim() !== '';
  const ready = itasWindowReady();
  const since = shiftYmd(kstYmd(Date.now()), -7);
  const report: WindowDiag = {
    configured: { token: ready.token, base: envBase, baseLooksSupabase: ready.base, sameProjectAsMessenger: null },
    list: { since, http: null, code: null, ms: 0, shape: null },
    key: { probed: false, http: null, ms: 0, result: null, stale: null, nullFields: [] },
    handlingAuth: { http: null, ms: 0, ok: false },
  };
  if (!ready.token || !ready.base) {
    report.list.code = 'no_key';
    return { report, rows: [] };
  }

  const query = new URLSearchParams();
  query.set('since', since);
  query.set('open', '1');
  const list = await windowCall('list', FEED_PATH, { method: 'GET', query, timeoutMs: LIST_TIMEOUT_MS });
  let rows: ItasWindowRow[] = [];
  if (!list.ok) {
    report.list.code = list.reason === 'no_key' ? 'no_key' : 'unreachable';
    report.list.ms = list.ms;
  } else {
    report.list.http = list.status;
    report.list.ms = list.ms;
    if (list.status === 200) {
      report.list.shape = describeShape(list.json);
      const parsed = parseWindowList(list.json);
      if (parsed.ok) rows = parsed.rows;
      else report.list.code = 'bad_shape';
    } else {
      report.list.code = failCodeOf(list.status);
    }
  }

  const probe =
    probeKey && windowKeyKind(probeKey)
      ? probeKey
      : (rows.find((r) => r.kind === 'app' && r.sheet !== null) ?? rows[0])?.key ?? null;
  if (probe) {
    report.key.probed = true;
    const kq = new URLSearchParams();
    kq.set('key', probe);
    const got = await windowCall('key', FEED_PATH, { method: 'GET', query: kq, timeoutMs: KEY_TIMEOUT_MS });
    if (!got.ok) {
      report.key.result = 'failed';
      report.key.ms = got.ms;
    } else {
      report.key.http = got.status;
      report.key.ms = got.ms;
      if (got.status === 200 || got.status === 404) {
        const parsed = parseWindowKey(got.status, got.json, probe);
        report.key.result = parsed.kind;
        if (parsed.kind === 'row') {
          report.key.stale = parsed.row.stale;
          const h = parsed.row.handling;
          report.key.nullFields = (['handler', 'result', 'handled', 'start', 'end', 'extraCount', 'linked'] as const).filter((f) => h[f] === null);
        }
      } else {
        report.key.result = 'failed';
      }
    }
  }

  const auth = await windowCall('diag-handling', HANDLING_PATH, { method: 'POST', body: '{}', timeoutMs: DIAG_AUTH_TIMEOUT_MS });
  if (auth.ok) {
    report.handlingAuth = { http: auth.status, ms: auth.ms, ok: auth.status === 400 };
  } else {
    report.handlingAuth = { http: null, ms: auth.ms, ok: false };
  }
  console.warn(
    `[itas-window] diag list=${report.list.http ?? report.list.code} key=${report.key.http ?? report.key.result ?? '-'} handling=${report.handlingAuth.http ?? '-'}`,
  );
  return { report, rows };
}
