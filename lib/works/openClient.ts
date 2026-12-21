import 'server-only';

/**
 * firstoa-works(ERP) **읽기 전용 창구** 부르기 — 열쇠 `WORKS_OPEN_API_TOKEN` 을 읽는 **유일한 파일**.
 * 설계 docs/tasks/2026-12-17-works-open-api.md §1 · §3 · §8. 창구 모양은 ERP 코드(routes/open-api.ts · lib/openApi.ts)를 읽어 맞춤(2026-12-18).
 *
 * 창구(GET 만 — 쓰는 주소는 아예 없음)
 *  - /me            → { app, department, scopes[] }  이 토큰에 켜진 묶음
 *  - /lease         → { items[], count, next, syncUntil }  ?after=&limit=(1~2000)&since=ISO&q=(구분번호·거래처명·S/N·자산번호·관리번호 글자 하나)
 *  - /lease/ids     → { ids[], count }  지금 있는 임대리스트 번호 전부
 *  - /billings      → { items[], count, next, syncUntil }  ?month=YYYY-MM&assetId=&after=&limit=&since=  (billing.it 토큰은 IT 품목만)
 *  - /billings/ids  → { ids[], count }
 *  쪽 넘기기: 답의 next 가 있으면 after=next 로 이어 받고, null 이면 끝(꽉 찬 쪽이면 next 가 있어 빈 쪽을 한 번 더 받음).
 *  syncUntil = ERP DB 시계 − 5분(UTC 글자) — 여러 쪽이면 **첫 쪽의 것**을 다음 since 로(글자 그대로 저장·전달만).
 *
 * 지킬 것
 *  - **일부만 돌려주지 않음** — 한 쪽이라도 실패하면(칸 이름표 빠짐 포함) 전체를 WorksOpenError 로.
 *  - cache:'no-store' · redirect:'error'(열쇠가 다른 주소로 안 가게) · 쪽마다 시간 제한 · **자동 재시도 0**.
 *  - 동시에 부르는 수는 이 서버 인스턴스 안에서 3개까지(ERP DB 연결이 서버마다 3개).
 *  - 로그는 `[works-open]` + 길 이름·code·건수·ms 만 — 주소의 q 값(거래처명·S/N)·응답 값·열쇠·ERP 오류 글 금지.
 *  - 창구는 부를 때마다 ERP 쪽에서 '마지막 사용' 기록을 고침(ERP 의 일 — 우리 쓰기 아님). 자동 새로 고침·폴링에 붙이지 말 것.
 *
 * 오류 code: 열쇠 없음 works_no_key · 401 works_auth(열쇠 틀림·꺼짐) · 403 works_scope(묶음 없음) · 400 works_query ·
 *   그 밖 HTTP·끊김 works_http · 시간 초과 works_timeout · 모양 다름 works_shape · 칸 이름표 빠짐 works_column · 쪽이 끝없음 works_too_many
 */
import { WORKS_APP_ORIGIN } from './appUrl';
import {
  WORKS_OPEN_BASE_PATH,
  WORKS_OPEN_CONCURRENCY,
  WORKS_OPEN_MAX_PAGES,
  WORKS_OPEN_PAGE_LIMIT,
  WORKS_OPEN_PAGE_LIMIT_MAX,
  WORKS_OPEN_PAGE_TIMEOUT_MS,
  WORKS_OPEN_Q_MAX,
} from './config';
import {
  BILLING_OPEN_FIELDS,
  LEASE_NOT_IN_OPEN,
  LEASE_OPEN_FIELDS,
  mapOpenRows,
  pickOpenFields,
  scopeOn,
  type WorksOpenField,
  type WorksOpenRow,
} from './openMap';

export type WorksOpenCode =
  | 'works_no_key'
  | 'works_auth'
  | 'works_scope'
  | 'works_query'
  | 'works_http'
  | 'works_timeout'
  | 'works_shape'
  | 'works_column'
  | 'works_too_many';

export class WorksOpenError extends Error {
  readonly code: WorksOpenCode;
  readonly status: number | null;
  /** works_column 일 때 응답에 없던 칸(창구 이름) — 칸 이름만, 값 없음 */
  readonly columns: readonly string[];
  constructor(code: WorksOpenCode, status: number | null = null, columns: readonly string[] = []) {
    super(`firstoa-works 창구 읽기 실패: ${code}${status !== null ? ` (${status})` : ''}`);
    this.name = 'WorksOpenError';
    this.code = code;
    this.status = status;
    this.columns = columns;
  }
}

/** 오류를 code 로 — WorksOpenError 가 아니면 works_http(값·글 없이) */
export function worksOpenCodeOf(e: unknown): WorksOpenCode {
  return e instanceof WorksOpenError ? e.code : 'works_http';
}

/* ── 열쇠 ─────────────────────────────────────────────────────────────────── */

/** 열쇠 글자 — 비었거나 헤더에 못 싣는 글자(빈칸·줄바꿈·한글 등)가 있으면 null(값은 어디에도 안 남김) */
function openToken(): string | null {
  const t = (process.env.WORKS_OPEN_API_TOKEN ?? '').trim();
  if (!t || !/^[\x21-\x7e]+$/.test(t)) return null;
  return t;
}

/** 새 창구 열쇠가 들어 있나(로컬·환경값 없음이면 false) */
export function isWorksOpenConfigured(): boolean {
  return openToken() !== null;
}

/* ── 동시 3개 ─────────────────────────────────────────────────────────────── */

let active = 0;
const waiters: (() => void)[] = [];

async function acquire(): Promise<void> {
  if (active < WORKS_OPEN_CONCURRENCY) {
    active++;
    return;
  }
  await new Promise<void>((resolve) => waiters.push(resolve));
  // release 가 자리를 그대로 넘겨줌(active 그대로)
}

function release(): void {
  const next = waiters.shift();
  if (next) next();
  else active = Math.max(0, active - 1);
}

/* ── 한 번 부르기 ─────────────────────────────────────────────────────────── */

type OpenPath = 'me' | 'lease' | 'lease/ids' | 'billings' | 'billings/ids';
type Params = Record<string, string | number | undefined>;

const isAbort = (e: unknown) => {
  const name = e instanceof Error ? e.name : '';
  return name === 'TimeoutError' || name === 'AbortError';
};

async function getJson(path: OpenPath, params: Params, timeoutMs: number): Promise<unknown> {
  const token = openToken();
  if (!token) throw new WorksOpenError('works_no_key');
  const url = new URL(`${WORKS_OPEN_BASE_PATH}/${path}`, WORKS_APP_ORIGIN);
  // 열쇠를 싣기 전 — 주소가 정해 둔 https 출처가 아니면 부르지 않음
  if (url.protocol !== 'https:' || url.origin !== WORKS_APP_ORIGIN) throw new WorksOpenError('works_no_key');
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
  if (timeoutMs <= 0) throw new WorksOpenError('works_timeout');

  await acquire();
  try {
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new WorksOpenError(isAbort(e) ? 'works_timeout' : 'works_http');
    }
    if (!res.ok) {
      // 본문(ERP 오류 글)은 읽지 않고 버림 — 글에 묶음 이름·안내가 섞여 있어 로그·화면에 안 실음
      try {
        await res.body?.cancel();
      } catch {
        // 버리기 실패는 상관없음
      }
      const s = res.status;
      if (s === 401) throw new WorksOpenError('works_auth', s);
      if (s === 403) throw new WorksOpenError('works_scope', s);
      if (s === 400) throw new WorksOpenError('works_query', s);
      throw new WorksOpenError('works_http', s);
    }
    try {
      return await res.json();
    } catch (e) {
      throw new WorksOpenError(isAbort(e) ? 'works_timeout' : 'works_shape', res.status);
    }
  } finally {
    release();
  }
}

/* ── 값 검사(보내기 전) ───────────────────────────────────────────────────── */

const ISO_Z = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const INT31 = (n: number) => Number.isSafeInteger(n) && n >= 0 && n < 2 ** 31;

/** since = 창구가 준 syncUntil 꼴(UTC …Z)만. 아니면 보내지 않고 works_query */
function checkSince(since: string | undefined): string | undefined {
  if (since === undefined) return undefined;
  if (!ISO_Z.test(since)) throw new WorksOpenError('works_query');
  return since;
}

/** q = 1~100자, 제어문자 없음. 100자 넘으면 ERP 가 조용히 잘라 다른 것을 찾으므로 우리가 먼저 막음 */
function checkQ(q: string | undefined): string | undefined {
  if (q === undefined) return undefined;
  const t = q.trim();
  if (!t || t.length > WORKS_OPEN_Q_MAX || /[\u0000-\u001f\u007f]/.test(t)) throw new WorksOpenError('works_query');
  return t;
}

function checkLimit(limit: number | undefined): number {
  const n = limit ?? WORKS_OPEN_PAGE_LIMIT;
  if (!Number.isSafeInteger(n) || n < 1 || n > WORKS_OPEN_PAGE_LIMIT_MAX) throw new WorksOpenError('works_query');
  return n;
}

/* ── 쪽 넘기기 ───────────────────────────────────────────────────────────── */

type PageOpts = {
  /** 이 번호보다 큰 줄부터(0 = 처음) */
  after?: number;
  limit?: number;
  /** 한 쪽만 받고 끝(번호 하나 찾기 등) */
  onePage?: boolean;
  /** 이 시각(ms)을 넘기면 works_timeout — 쪽마다 시간 제한은 min(20초, 남은 시간) */
  deadlineAt?: number;
  /** 이 쪽 수를 받고도 다음 쪽이 남으면 works_too_many(찾기처럼 결과가 작아야 하는 곳 — 기본 WORKS_OPEN_MAX_PAGES) */
  maxPages?: number;
};

type PagedRaw<T> = { rows: T[]; syncUntil: string; pages: number; next: number | null };

/**
 * 쪽을 끝까지(onePage 면 한 쪽) 받으며 쪽마다 mapPage 로 바꿈(받은 원문은 바로 버려 메모리를 줄임).
 * 검사: 답이 { items[], next, syncUntil } 꼴 · 줄 번호가 after 보다 크고 차례로 커짐 · next 가 있으면 = 마지막 줄 번호 · 꽉 찬 쪽.
 */
async function fetchPaged<T>(
  path: 'lease' | 'billings',
  params: Params,
  mapPage: (items: unknown[]) => T[],
  opts: PageOpts,
): Promise<PagedRaw<T>> {
  const limit = checkLimit(opts.limit);
  let after = opts.after ?? 0;
  if (!INT31(after)) throw new WorksOpenError('works_query');
  const out: T[] = [];
  let syncUntil = '';
  const maxPages = opts.maxPages ?? WORKS_OPEN_MAX_PAGES;
  if (!Number.isSafeInteger(maxPages) || maxPages < 1 || maxPages > WORKS_OPEN_MAX_PAGES) throw new WorksOpenError('works_query');
  for (let page = 0; page < maxPages; page++) {
    const left = opts.deadlineAt !== undefined ? opts.deadlineAt - Date.now() : WORKS_OPEN_PAGE_TIMEOUT_MS;
    if (left <= 0) throw new WorksOpenError('works_timeout');
    const body = await getJson(path, { ...params, after, limit }, Math.min(WORKS_OPEN_PAGE_TIMEOUT_MS, left));
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new WorksOpenError('works_shape');
    const b = body as { items?: unknown; next?: unknown; syncUntil?: unknown };
    if (!Array.isArray(b.items)) throw new WorksOpenError('works_shape');
    if (typeof b.syncUntil !== 'string' || !b.syncUntil) throw new WorksOpenError('works_shape');
    const next = b.next === null || b.next === undefined ? null : b.next;
    if (next !== null && (typeof next !== 'number' || !INT31(next))) throw new WorksOpenError('works_shape');
    if (page === 0) syncUntil = b.syncUntil;

    // 줄 번호: after 보다 크고 차례로 커짐(창구는 번호 순)
    let prev = after;
    for (const it of b.items) {
      const id = typeof it === 'object' && it !== null ? (it as { id?: unknown }).id : undefined;
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= prev) throw new WorksOpenError('works_shape');
      prev = id;
    }
    if (b.items.length > limit) throw new WorksOpenError('works_shape');
    if (next !== null && (b.items.length !== limit || next !== prev || next <= after)) throw new WorksOpenError('works_shape');

    out.push(...mapPage(b.items));
    if (next === null || opts.onePage) return { rows: out, syncUntil, pages: page + 1, next };
    after = next;
  }
  throw new WorksOpenError('works_too_many');
}

/** mapOpenRows 결과를 줄로 — 실패면 WorksOpenError(칸 이름표 빠짐 = works_column + 칸 이름) */
function mapOrThrow(items: unknown[], fields: readonly WorksOpenField[], scopes: readonly string[]): WorksOpenRow[] {
  const r = mapOpenRows(items, fields, scopes);
  if (r.ok) return r.rows;
  if (r.code === 'works_column') throw new WorksOpenError('works_column', null, r.missing.map((x) => x.open));
  throw new WorksOpenError('works_shape');
}

function logOk(path: string, rows: number, pages: number, ms: number): void {
  console.info(`[works-open] ${path} code=ok rows=${rows} pages=${pages} ms=${ms}`);
}

function logFail(path: string, e: unknown, ms: number): void {
  const code = worksOpenCodeOf(e);
  const status = e instanceof WorksOpenError && e.status !== null ? ` status=${e.status}` : '';
  console.warn(`[works-open] ${path} code=${code}${status} ms=${ms}`);
}

/* ── 내보내는 함수 ───────────────────────────────────────────────────────── */

export type WorksOpenMe = {
  /** ERP 관리 화면에 적힌 앱 이름 */
  app: string;
  department: string | null;
  /** 이 토큰에 켜진 묶음(lease · lease.contact · lease.money · billing.it …) */
  scopes: string[];
};

/** /me — 이 토큰에 켜진 묶음. 연결 확인용 */
export async function readWorksOpenMe(opts: { deadlineAt?: number } = {}): Promise<WorksOpenMe> {
  const t0 = Date.now();
  try {
    const left = opts.deadlineAt !== undefined ? opts.deadlineAt - Date.now() : WORKS_OPEN_PAGE_TIMEOUT_MS;
    const body = await getJson('me', {}, Math.min(WORKS_OPEN_PAGE_TIMEOUT_MS, left));
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new WorksOpenError('works_shape');
    const b = body as { app?: unknown; department?: unknown; scopes?: unknown };
    if (!Array.isArray(b.scopes) || !b.scopes.every((s) => typeof s === 'string')) throw new WorksOpenError('works_shape');
    const me: WorksOpenMe = {
      app: typeof b.app === 'string' ? b.app : '',
      department: typeof b.department === 'string' ? b.department : null,
      scopes: [...new Set(b.scopes as string[])],
    };
    console.info(`[works-open] me code=ok scopes=${me.scopes.length} ms=${Date.now() - t0}`);
    return me;
  } catch (e) {
    logFail('me', e, Date.now() - t0);
    throw e instanceof WorksOpenError ? e : new WorksOpenError('works_http');
  }
}

export type WorksOpenLeaseRead = {
  /** 지금 모양(snake_case) 줄 — 묶음이 켜진 칸만(id 늘 포함) */
  rows: WorksOpenRow[];
  /** 묶음이 꺼져 이번에 안 온 칸(db 이름) — 오류 아님. 부르는 쪽이 멈출지 정함 */
  scopeOff: string[];
  /** 부르는 쪽이 원했지만 창구에 없는 칸(db 이름 — input_date_raw 등) */
  notInOpen: string[];
  /** 첫 쪽의 syncUntil(다음 since 로 — 글자 그대로) */
  syncUntil: string;
  pages: number;
  ms: number;
};

/**
 * /lease 끝까지 — cols(snake_case select 칸)를 지금 모양 줄로. scopes 는 readWorksOpenMe().scopes.
 * cols 에 대응표에도 '창구에 없는 칸' 목록에도 없는 칸이 있으면 부르기 전에 works_column(이 파일·openMap 에 한 줄 더할 것).
 * since·q 는 선택. q 는 글자 하나 찾기 — 받은 줄을 부르는 쪽이 다시 정확히 비교할 것(설계 §2-1).
 */
export async function readWorksOpenLease(opts: {
  cols: readonly string[];
  scopes: readonly string[];
  since?: string;
  q?: string;
  deadlineAt?: number;
  /** 이 쪽 수를 넘으면 works_too_many(찾기 — 결과가 너무 많으면 그 글자로는 안 찾음) */
  maxPages?: number;
}): Promise<WorksOpenLeaseRead> {
  const t0 = Date.now();
  try {
    const picked = pickOpenFields(LEASE_OPEN_FIELDS, ['id', ...opts.cols], LEASE_NOT_IN_OPEN);
    if (picked.unknown.length) throw new WorksOpenError('works_column', null, picked.unknown);
    const params: Params = { since: checkSince(opts.since), q: checkQ(opts.q) };
    const r = await fetchPaged('lease', params, (items) => mapOrThrow(items, picked.fields, opts.scopes), {
      deadlineAt: opts.deadlineAt,
      maxPages: opts.maxPages,
    });
    const scopeOff = picked.fields.filter((x) => !scopeOn(x.scope, opts.scopes)).map((x) => x.db);
    const ms = Date.now() - t0;
    logOk(opts.q !== undefined ? 'lease(q)' : opts.since !== undefined ? 'lease(since)' : 'lease', r.rows.length, r.pages, ms);
    return { rows: r.rows, scopeOff, notInOpen: picked.notInOpen, syncUntil: r.syncUntil, pages: r.pages, ms };
  } catch (e) {
    logFail('lease', e, Date.now() - t0);
    throw e instanceof WorksOpenError ? e : new WorksOpenError('works_http');
  }
}

/**
 * /lease 번호 하나 — after=번호−1&limit=1 로 한 쪽만. 온 줄의 번호가 다르면(지워진 건) null.
 * 로그는 실패할 때만(다시 읽기에서 수십 번 부르므로).
 */
export async function readWorksOpenLeaseById(
  id: number,
  opts: { cols: readonly string[]; scopes: readonly string[]; deadlineAt?: number },
): Promise<WorksOpenRow | null> {
  const t0 = Date.now();
  try {
    if (!Number.isSafeInteger(id) || id <= 0 || id >= 2 ** 31) throw new WorksOpenError('works_query');
    const picked = pickOpenFields(LEASE_OPEN_FIELDS, ['id', ...opts.cols], LEASE_NOT_IN_OPEN);
    if (picked.unknown.length) throw new WorksOpenError('works_column', null, picked.unknown);
    const r = await fetchPaged('lease', {}, (items) => mapOrThrow(items, picked.fields, opts.scopes), {
      after: id - 1,
      limit: 1,
      onePage: true,
      deadlineAt: opts.deadlineAt,
    });
    const row = r.rows[0];
    return row && row.id === id ? row : null;
  } catch (e) {
    logFail('lease(id)', e, Date.now() - t0);
    throw e instanceof WorksOpenError ? e : new WorksOpenError('works_http');
  }
}

export type WorksOpenBillingRead = {
  /** 지금 모양 줄 — id · asset_id · billing_month · amount · status */
  rows: WorksOpenRow[];
  syncUntil: string;
  pages: number;
  ms: number;
};

/**
 * /billings 끝까지 — month(YYYY-MM)·assetId·since 는 선택. billing.it 토큰이면 IT 품목 청구만 옴(ERP 가 거름).
 * scopes 에 billing.it 도 billing 도 없으면 창구가 403(works_scope).
 */
export async function readWorksOpenBillings(opts: {
  scopes: readonly string[];
  month?: string;
  assetId?: number;
  since?: string;
  deadlineAt?: number;
  /** 한 쪽 줄 수(기본 WORKS_OPEN_PAGE_LIMIT, 최대 2000) — 청구는 다섯 칸뿐이라 전체를 읽을 때는 2000 으로 쪽 수를 줄임 */
  limit?: number;
}): Promise<WorksOpenBillingRead> {
  const t0 = Date.now();
  try {
    if (opts.month !== undefined && !MONTH.test(opts.month)) throw new WorksOpenError('works_query');
    if (opts.assetId !== undefined && !(INT31(opts.assetId) && opts.assetId > 0)) throw new WorksOpenError('works_query');
    const params: Params = { month: opts.month, assetId: opts.assetId, since: checkSince(opts.since) };
    const r = await fetchPaged('billings', params, (items) => mapOrThrow(items, BILLING_OPEN_FIELDS, opts.scopes), {
      deadlineAt: opts.deadlineAt,
      limit: opts.limit,
    });
    const ms = Date.now() - t0;
    logOk(opts.month !== undefined ? 'billings(month)' : opts.since !== undefined ? 'billings(since)' : 'billings', r.rows.length, r.pages, ms);
    return { rows: r.rows, syncUntil: r.syncUntil, pages: r.pages, ms };
  } catch (e) {
    logFail('billings', e, Date.now() - t0);
    throw e instanceof WorksOpenError ? e : new WorksOpenError('works_http');
  }
}

export type WorksOpenIds = { ids: number[]; count: number; ms: number };

async function readIds(path: 'lease/ids' | 'billings/ids', deadlineAt?: number): Promise<WorksOpenIds> {
  const t0 = Date.now();
  try {
    const left = deadlineAt !== undefined ? deadlineAt - Date.now() : WORKS_OPEN_PAGE_TIMEOUT_MS;
    const body = await getJson(path, {}, Math.min(WORKS_OPEN_PAGE_TIMEOUT_MS, left));
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new WorksOpenError('works_shape');
    const b = body as { ids?: unknown; count?: unknown };
    if (!Array.isArray(b.ids) || typeof b.count !== 'number') throw new WorksOpenError('works_shape');
    const ids: number[] = [];
    let prev = 0;
    for (const v of b.ids) {
      // 창구는 번호 순 — 1 이상 정수이고 차례로 커져야 함(겹침 없음)
      if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= prev) throw new WorksOpenError('works_shape');
      ids.push(v);
      prev = v;
    }
    // 창구의 count 는 같은 답의 ids 개수 — 다르면 모양이 바뀐 것
    if (b.count !== ids.length) throw new WorksOpenError('works_shape');
    const ms = Date.now() - t0;
    logOk(path, ids.length, 1, ms);
    return { ids, count: b.count, ms };
  } catch (e) {
    logFail(path, e, Date.now() - t0);
    throw e instanceof WorksOpenError ? e : new WorksOpenError('works_http');
  }
}

/** /lease/ids — 지금 있는 임대리스트 번호 전부(지워진 줄 찾기용) */
export function readWorksOpenLeaseIds(opts: { deadlineAt?: number } = {}): Promise<WorksOpenIds> {
  return readIds('lease/ids', opts.deadlineAt);
}

/** /billings/ids — 지금 있는 청구 번호 전부(billing.it 토큰이면 IT 품목 청구만) */
export function readWorksOpenBillingIds(opts: { deadlineAt?: number } = {}): Promise<WorksOpenIds> {
  return readIds('billings/ids', opts.deadlineAt);
}
