import 'server-only';
import { CS_ID_PATTERN, CS_SELECT, csIdOf, feedRowFromCs, isItTab } from './csRow';
import type { ItasFeedRow, ItasSourceErrorCode } from './types';

/**
 * CS 앱 접수 읽기 — CS 저장 공간(카톡 outbox 와 같은 CS Supabase)을 **읽기만** 하는 유일한 파일(설계 「①' 읽기만」 J1~J12).
 *
 * 지키는 것
 *  - CS 를 부르는 곳은 아래 비공개 csGet 하나. fetch 에 기본값(가져오기) 말고는 아무 설정도 주지 않음 — 보내는 내용·특별 머리 없음.
 *    표 이름은 csGet 안에 고정(인자로 표를 못 바꿈). supabase-js 로 CS 클라이언트를 만들지 않음(쓰기 함수가 생기지 않게).
 *  - 키·주소 = 환경값 MESSENGER_SUPABASE_URL·MESSENGER_SUPABASE_ANON_KEY(서버 전용, 브라우저 이름 아님). ITAS 에서 이 이름을 읽는 곳은 여기 하나.
 *    주소 기본값은 카톡 발송 파일(lib/ 의 outbox 보내기)과 같은 값을 여기 따로 둠(그 파일은 import 하지 않음 — J11).
 *  - 로그·오류 문구엔 HTTP 숫자·PostgREST code 만(J9). 응답의 message·details·hint·값·키·주소·열쇠 목록·업체명은 어디에도 안 남김.
 *  - 한 번 부르기 8초, 1000줄씩 페이지, 5000줄 넘으면 too_many(아무것도 안 돌려줌).
 */

const CS_URL = (process.env.MESSENGER_SUPABASE_URL || 'https://kkdiihazgzesbqxjytqv.supabase.co').replace(/\/+$/, '');
const TIMEOUT_MS = 8_000;
const PAGE = 1000;
const MAX_ROWS = 5000;
const KEY_CHUNK = 50;
const MAX_KEYS = 200;

type Fail = { ok: false; code: ItasSourceErrorCode; error: string };

const FAIL_TEXT: Record<ItasSourceErrorCode, string> = {
  no_key: 'CS 앱 연결 키가 아직 없어요 — 개발 담당에게 알려 주세요',
  forbidden: 'CS 앱이 읽기를 막았어요(권한) — 개발 담당에게 알려 주세요',
  not_found: 'CS 앱 접수 표의 칸 이름이 바뀐 것 같아요 — 개발 담당에게 알려 주세요',
  unreachable: 'CS 앱이 응답하지 않아요 — 잠시 뒤 저절로 다시 해요',
  bad_shape: 'CS 앱이 보낸 모양이 달라요 — 하나도 가져오지 않았어요',
  too_many: 'CS 앱 접수가 한 번에 너무 많아요(5000줄 넘음) — 하나도 가져오지 않았어요',
};

function fail(code: ItasSourceErrorCode): Fail {
  return { ok: false, code, error: FAIL_TEXT[code] };
}

/** CS 앱 키가 있는지(값은 안 봄) */
export function itasSourceReady(): boolean {
  return Boolean(process.env.MESSENGER_SUPABASE_ANON_KEY);
}

/** PostgREST 오류 code → 실패 종류(J8). 본문에서 code 한 칸만 읽음 */
function classify(status: number, pgCode: string): ItasSourceErrorCode {
  if (status === 401 || status === 403 || pgCode === '42501') return 'forbidden';
  if (status === 404 || ['PGRST205', 'PGRST204', 'PGRST200', '42P01', '42703'].includes(pgCode)) return 'not_found';
  if (status >= 500 || status === 408 || status === 429) return 'unreachable';
  return 'bad_shape';
}

/**
 * CS 접수 표 한 번 읽기(가져오기만). query = PostgREST 주소 뒤(select·거르기·순서·limit·offset).
 * 성공이면 JSON 배열 그대로(모양 검사는 부르는 쪽 — csRow.feedRowFromCs).
 */
async function csGet(query: URLSearchParams): Promise<{ ok: true; rows: unknown[] } | Fail> {
  const key = process.env.MESSENGER_SUPABASE_ANON_KEY;
  if (!key) return fail('no_key');
  let res: Response;
  try {
    res = await fetch(`${CS_URL}/rest/v1/service_receptions?${query.toString()}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    console.warn(`[itas-source] CS 읽기 실패(${name === 'TimeoutError' || name === 'AbortError' ? '시간 초과' : '연결'})`);
    return fail('unreachable');
  }
  if (!res.ok) {
    // 오류 본문에서는 code 한 칸만(message·details·hint 에 행 값이 들어갈 수 있음 — 안 읽고 안 남김)
    let pgCode = '';
    try {
      const j: unknown = await res.json();
      if (typeof j === 'object' && j !== null && typeof (j as { code?: unknown }).code === 'string') {
        pgCode = String((j as { code: string }).code).slice(0, 12);
      }
    } catch {
      /* 본문이 JSON 아님 — code 없음 */
    }
    const code = classify(res.status, pgCode);
    console.warn(`[itas-source] CS 응답 ${res.status}${pgCode ? ` code=${pgCode}` : ''} → ${code}`);
    return fail(code);
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') return fail('unreachable');
    console.warn('[itas-source] CS 응답이 JSON 아님');
    return fail('bad_shape');
  }
  if (!Array.isArray(data)) {
    console.warn('[itas-source] CS 응답이 목록 아님');
    return fail('bad_shape');
  }
  return { ok: true, rows: data };
}

/** 거르기 조건(이름·값 쌍) + select·순서로 끝까지 페이지(1000줄씩). 5000줄 넘으면 too_many */
async function readPaged(filters: [string, string][], seen: { n: number }): Promise<{ ok: true; rows: unknown[] } | Fail> {
  const out: unknown[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const q = new URLSearchParams();
    q.set('select', CS_SELECT);
    for (const [k, v] of filters) q.append(k, v);
    q.set('order', 'created_at.asc,id.asc');
    q.set('limit', String(PAGE));
    q.set('offset', String(offset));
    const got = await csGet(q);
    if (!got.ok) return got;
    out.push(...got.rows);
    seen.n += got.rows.length;
    if (seen.n > MAX_ROWS) return fail('too_many');
    if (got.rows.length < PAGE) return { ok: true, rows: out };
    if (seen.n >= MAX_ROWS) return fail('too_many');
  }
}

/** 날짜 'YYYY-MM-DD' 꼴만 */
function ymdOk(s: string | null): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

/**
 * 기간 창 읽기(J3·J5). 종류 조건 두 갈래(ⓐ 종류 IT ⓑ 원격이관 + 한조처리 'IT')를 따로 읽고 CS id 로 겹침을 없앰.
 *   deep: openSince = null → receipt_date >= since 전부(상태·지움 상관없이)
 *   보통: receipt_date >= since 또는 (상태가 완료·원격완료가 아니고 receipt_date >= openSince)
 * 돌려주는 줄은 csRow.isItTab 로 다시 확인한 것만(아니면 버림 — 서버 거르기와 다른 줄).
 */
export async function fetchItasWindow(w: {
  since: string;
  openSince: string | null;
}): Promise<{ ok: true; rows: ItasFeedRow[]; badShape: number } | Fail> {
  if (!ymdOk(w.since) || (w.openSince !== null && !ymdOk(w.openSince))) return fail('bad_shape');
  if (!itasSourceReady()) return fail('no_key');

  const windowFilter: [string, string] =
    w.openSince === null
      ? ['receipt_date', `gte.${w.since}`]
      : ['or', `(receipt_date.gte.${w.since},and(receipt_date.gte.${w.openSince},or(status.is.null,status.not.in.("완료","원격완료"))))`];
  const branches: [string, string][][] = [
    [['type', 'eq.IT'], windowFilter],
    [['type', 'eq.원격이관'], ['remote_meta->>hanjo', 'like.*IT*'], windowFilter],
  ];

  const seen = { n: 0 };
  const byId = new Map<string, ItasFeedRow>();
  let badShape = 0;
  for (const filters of branches) {
    const got = await readPaged(filters, seen);
    if (!got.ok) return got;
    for (const raw of got.rows) {
      const row = feedRowFromCs(raw);
      if (!row) {
        badShape += 1;
        continue;
      }
      if (row.type !== 'IT') continue; // 서버 거르기와 CS 판정이 다름(대소문자 등) — IT 탭이 아님
      byId.set(row.key, row);
    }
  }
  if (badShape > 0) console.warn(`[itas-source] 모양 다른 줄 ${badShape}건 건너뜀`);
  return { ok: true, rows: [...byId.values()], badShape };
}

/**
 * 열쇠로 다시 읽기(J5 확인 읽기·한 건 받기) — 종류 조건 없이(IT 가 아닌 종류로 바뀐 것도 오게).
 * 50개씩, 한 번에 최대 200. missing = 요청했는데 안 온 열쇠(모양이 달라 건너뛴 줄은 missing 아님).
 */
export async function fetchItasByKeys(
  keys: string[],
): Promise<{ ok: true; rows: ItasFeedRow[]; missing: string[]; badShape: number } | Fail> {
  if (!itasSourceReady()) return fail('no_key');
  const ids: string[] = [];
  for (const k of keys.slice(0, MAX_KEYS)) {
    if (!k.startsWith('app:')) continue;
    const id = k.slice(4);
    if (CS_ID_PATTERN.test(id) && !ids.includes(id)) ids.push(id);
  }
  const rows: ItasFeedRow[] = [];
  const came = new Set<string>();
  let badShape = 0;
  const seen = { n: 0 };
  for (let i = 0; i < ids.length; i += KEY_CHUNK) {
    const part = ids.slice(i, i + KEY_CHUNK);
    const got = await readPaged([['id', `in.(${part.map((x) => `"${x}"`).join(',')})`]], seen);
    if (!got.ok) return got;
    for (const raw of got.rows) {
      const rawId = csIdOf(raw);
      if (rawId) came.add(rawId);
      const row = feedRowFromCs(raw);
      if (!row) {
        badShape += 1;
        continue;
      }
      rows.push(row);
    }
  }
  const missing = ids.filter((id) => !came.has(id)).map((id) => `app:${id}`);
  if (badShape > 0) console.warn(`[itas-source] 열쇠 읽기 모양 다른 줄 ${badShape}건`);
  return { ok: true, rows, missing, badShape };
}

/**
 * diag(배포 뒤 팀장 확인 — 값 없음): 최근 30일 IT 두 갈래를 읽어 건수·칸 이름만, 그리고 종류 상관없이 id 만 5줄(권한이 빈 결과를 주는지).
 * 우리 표에는 아무것도 안 씀.
 */
export async function diagItasSource(since: string): Promise<{
  ok: boolean;
  code?: ItasSourceErrorCode;
  fetched: number;
  it: number;
  anyRows: number;
  columns: string[];
}> {
  if (!itasSourceReady()) return { ok: false, code: 'no_key', fetched: 0, it: 0, anyRows: 0, columns: [] };
  if (!ymdOk(since)) return { ok: false, code: 'bad_shape', fetched: 0, it: 0, anyRows: 0, columns: [] };
  const probe = new URLSearchParams();
  probe.set('select', 'id');
  probe.set('order', 'created_at.desc');
  probe.set('limit', '5');
  const any = await csGet(probe);
  if (!any.ok) return { ok: false, code: any.code, fetched: 0, it: 0, anyRows: 0, columns: [] };

  const seen = { n: 0 };
  const columns = new Set<string>();
  let fetched = 0;
  let it = 0;
  const branches: [string, string][][] = [
    [['type', 'eq.IT'], ['receipt_date', `gte.${since}`]],
    [['type', 'eq.원격이관'], ['remote_meta->>hanjo', 'like.*IT*'], ['receipt_date', `gte.${since}`]],
  ];
  for (const filters of branches) {
    const got = await readPaged(filters, seen);
    if (!got.ok) return { ok: false, code: got.code, fetched, it, anyRows: any.rows.length, columns: [...columns].sort() };
    for (const raw of got.rows) {
      fetched += 1;
      if (typeof raw === 'object' && raw !== null) for (const k of Object.keys(raw)) columns.add(k);
      const row = feedRowFromCs(raw);
      if (row && isItTab(row.type, row.hanjo)) it += 1;
    }
  }
  return { ok: true, fetched, it, anyRows: any.rows.length, columns: [...columns].sort() };
}
