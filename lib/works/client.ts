import 'server-only';

/**
 * firstoa-works(별도 ERP, Supabase 프로젝트 ajpcadmhfumcdwjseqez)의 assets/billings
 * 테이블을 읽기 전용으로 조회하는 클라이언트입니다. 같은 Supabase JS 클라이언트 대신 REST
 * (PostgREST)를 직접 호출합니다 — firstoa-it은 이미 자기 Supabase 프로젝트용
 * @supabase/supabase-js 클라이언트(lib/supabase/server.ts)를 쓰고 있어서, 두 번째 프로젝트도
 * 같은 패키지로 클라이언트를 하나 더 만드는 대신 가벼운 fetch 래퍼로 충분합니다.
 *
 * 페이지당 1000행 캡을 실측 확인했습니다(limit=5000 요청해도 1000행만 돌아옴) — 그래서
 * Range 헤더로 페이지네이션하고, 왕복 시간을 줄이려 여러 페이지를 동시에 요청합니다.
 */

const WORKS_URL = process.env.WORKS_SUPABASE_URL;
const WORKS_KEY = process.env.WORKS_SUPABASE_SERVICE_ROLE_KEY;

const PAGE_SIZE = 1000;
const CONCURRENCY = 8;

export function isWorksConfigured(): boolean {
  return Boolean(WORKS_URL && WORKS_KEY);
}

function headers(): HeadersInit {
  return { apikey: WORKS_KEY!, Authorization: `Bearer ${WORKS_KEY}` };
}

function requireConfig(): { url: string; key: string } {
  if (!WORKS_URL || !WORKS_KEY) {
    throw new Error('WORKS_SUPABASE_URL / WORKS_SUPABASE_SERVICE_ROLE_KEY 환경변수가 없어요.');
  }
  return { url: WORKS_URL, key: WORKS_KEY };
}

async function fetchCount(table: string): Promise<number> {
  const { url } = requireConfig();
  const res = await fetch(`${url}/rest/v1/${table}?select=id`, {
    headers: { ...headers(), Prefer: 'count=exact', Range: '0-0' },
  });
  if (!res.ok) throw new Error(`firstoa-works ${table} 건수 조회 실패: ${res.status}`);
  const range = res.headers.get('content-range') ?? '';
  const total = Number(range.split('/')[1]);
  return Number.isFinite(total) ? total : 0;
}

async function fetchPage<T>(table: string, selectCols: string, offset: number): Promise<T[]> {
  const { url } = requireConfig();
  const res = await fetch(`${url}/rest/v1/${table}?select=${selectCols}`, {
    headers: { ...headers(), Range: `${offset}-${offset + PAGE_SIZE - 1}` },
  });
  if (!res.ok) throw new Error(`firstoa-works ${table} 조회 실패(offset=${offset}): ${res.status}`);
  return (await res.json()) as T[];
}

/**
 * table 전체를 페이지네이션으로 읽어옵니다. 한 페이지라도 실패하면 즉시 throw합니다 —
 * 일부만 받아온 상태로 호출부가 반영(upsert/delete)을 진행하면 안 되기 때문입니다
 * (기존 구글시트 동기화와 같은 안전 원칙 — lib/rentals/sync.ts 참고).
 */
export async function fetchAllWorksRows<T>(table: string, selectCols: string): Promise<T[]> {
  const total = await fetchCount(table);
  const offsets: number[] = [];
  for (let o = 0; o < total; o += PAGE_SIZE) offsets.push(o);

  const pagesAll: T[][] = new Array(offsets.length);
  for (let i = 0; i < offsets.length; i += CONCURRENCY) {
    const batch = offsets.slice(i, i + CONCURRENCY);
    const pages = await Promise.all(batch.map((offset) => fetchPage<T>(table, selectCols, offset)));
    pages.forEach((page, j) => {
      pagesAll[i + j] = page;
    });
  }
  return pagesAll.flat();
}

/**
 * assets 에서 품목(item_category)이 items 중 하나인 줄만 읽습니다 — 계약 관리(lib/contracts/worksSource.ts) 전용.
 * - 값은 encodeURIComponent, 큰따옴표로 감싼 in.("…","…") 필터 + order=id.asc(페이지가 섞이지 않게).
 * - 건수 요청 없이 Range 1000줄씩 순서대로 읽고, 받은 줄이 1000 미만이면 끝.
 * - 항상 새로 읽음(cache: 'no-store') + 요청마다 시간 제한(기본 8초). 실패하면 throw — 일부만 돌려주지 않음.
 */
export async function fetchWorksAssetsByItems<T>(
  items: readonly string[],
  selectCols: string,
  opts: { timeoutMs?: number } = {},
): Promise<T[]> {
  const { url } = requireConfig();
  const timeoutMs = opts.timeoutMs ?? 8000;
  const list = items.map((i) => `"${i.replace(/"/g, '')}"`).join(',');
  const filter = `item_category=${encodeURIComponent(`in.(${list})`)}`;
  const out: T[] = [];
  for (let offset = 0, page = 0; page < 100; offset += PAGE_SIZE, page++) {
    const res = await fetch(`${url}/rest/v1/assets?select=${selectCols}&${filter}&order=id.asc`, {
      headers: { ...headers(), Range: `${offset}-${offset + PAGE_SIZE - 1}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`firstoa-works assets 조회 실패(offset=${offset}): ${res.status}`);
    const rows = (await res.json()) as T[];
    out.push(...rows);
    if (rows.length < PAGE_SIZE) return out;
  }
  throw new Error('firstoa-works assets 조회가 100페이지를 넘었어요.');
}

/** fetchWorksAssetsForGap 실패 이유(code 만 — 값·주소·err.message 없음) */
export type WorksGapReadCode = 'works_config' | 'works_column' | 'works_query' | 'works_http' | 'works_timeout' | 'works_too_many' | 'works_shape';

export class WorksGapReadError extends Error {
  readonly code: WorksGapReadCode;
  readonly status: number | null;
  constructor(code: WorksGapReadCode, status: number | null = null) {
    super(`firstoa-works assets 읽기 실패: ${code}${status !== null ? ` (${status})` : ''}`);
    this.name = 'WorksGapReadError';
    this.code = code;
    this.status = status;
  }
}

/**
 * assets 를 거르기 조건으로 끝까지 읽기 — 읽기만(쓰기 없음). 쓰는 곳: 외부AS이관 '업체 없는 지역'(lib/externalAs/gapSource.ts) ·
 * PC 세대·교체 검토(lib/pcLifecycle/load.ts — 노트북·데스크탑 품목 줄의 자산번호·임대여부·거래처(+ 납품/교체일 칸이 정해지면 그 칸)).
 * 설계 docs/tasks/2026-12-14-external-as-vendors.md G8.
 *  - activeOnly(기본 true): rental_status 가 '임대종료' 아닌 줄(임대리스트 화면 '임대중' 탭 `.neq('status','임대종료')` 과 같음 — 빈 값은 안 들어옴)
 *  - itemIlike: 품목(item_category) 글자 조각 목록(코드 안 고정 값 — 한글·영문·숫자만, 아니면 throw) → or(item_category.ilike.*조각*,…). null = 품목 안 거름(점검용)
 *  - order=id.asc, Range 1000줄씩 차례로(받은 줄이 1000 미만이면 끝, 100장 넘으면 works_too_many), maxRows 를 주면 그만큼만(점검의 칸 확인 = 1)
 *  - 한 장 pageTimeoutMs(기본 8초) · 전체 totalTimeoutMs(기본 25초) 넘으면 works_timeout — **일부만 돌려주지 않음**(실패면 throw)
 *  - 400 이고 PostgREST code 42703·PGRST204(칸 없음)이면 works_column, 그 밖 400 = works_query, 416(읽던 자리가 줄 수를 넘음) = 끝, 그 밖 HTTP = works_http
 *  - 항상 새로 읽음(cache: 'no-store'). 오류 본문은 code 만 봄(로그·응답에 안 실음).
 */
export async function fetchWorksAssetsForGap<T>(
  selectCols: string,
  opts: { itemIlike: readonly string[] | null; activeOnly?: boolean; maxRows?: number; pageTimeoutMs?: number; totalTimeoutMs?: number },
): Promise<T[]> {
  if (!WORKS_URL || !WORKS_KEY) throw new WorksGapReadError('works_config');
  const url = WORKS_URL;
  const pageTimeoutMs = opts.pageTimeoutMs ?? 8000;
  const deadline = Date.now() + (opts.totalTimeoutMs ?? 25_000);
  const maxRows = opts.maxRows !== undefined ? Math.max(1, Math.floor(opts.maxRows)) : null;
  if (!/^[a-z_][a-z0-9_]*(,[a-z_][a-z0-9_]*)*$/.test(selectCols)) throw new WorksGapReadError('works_query');

  const conds: string[] = [];
  if (opts.activeOnly ?? true) conds.push(`rental_status=${encodeURIComponent('neq.임대종료')}`);
  if (opts.itemIlike) {
    const parts = [...new Set(opts.itemIlike)];
    if (!parts.length || !parts.every((p) => /^[0-9A-Za-z가-힣]{1,20}$/.test(p))) throw new WorksGapReadError('works_query');
    conds.push(`or=${encodeURIComponent(`(${parts.map((p) => `item_category.ilike.*${p}*`).join(',')})`)}`);
  }
  const query = [`select=${selectCols}`, ...conds, 'order=id.asc'].join('&');

  const out: T[] = [];
  for (let offset = 0, page = 0; page < 100; offset += PAGE_SIZE, page++) {
    const left = deadline - Date.now();
    if (left <= 0) throw new WorksGapReadError('works_timeout');
    const size = maxRows !== null ? Math.min(PAGE_SIZE, maxRows - out.length) : PAGE_SIZE;
    let res: Response;
    try {
      res = await fetch(`${url}/rest/v1/assets?${query}`, {
        headers: { ...headers(), Range: `${offset}-${offset + size - 1}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(Math.min(pageTimeoutMs, left)),
      });
    } catch (e) {
      const name = e instanceof Error ? e.name : '';
      if (name === 'TimeoutError' || name === 'AbortError') throw new WorksGapReadError('works_timeout');
      throw new WorksGapReadError('works_http');
    }
    // 읽던 자리가 줄 수를 넘음(1000의 배수에서 끝남) — 끝으로 봄
    if (res.status === 416) return out;
    if (!res.ok) {
      let pgCode = '';
      try {
        const body = (await res.json()) as { code?: unknown };
        pgCode = typeof body?.code === 'string' ? body.code : '';
      } catch {
        // 본문이 JSON 이 아님 — code 없이
      }
      if (res.status === 400) throw new WorksGapReadError(pgCode === '42703' || pgCode === 'PGRST204' ? 'works_column' : 'works_query', 400);
      throw new WorksGapReadError('works_http', res.status);
    }
    let rows: unknown;
    try {
      rows = await res.json();
    } catch (e) {
      const name = e instanceof Error ? e.name : '';
      throw new WorksGapReadError(name === 'TimeoutError' || name === 'AbortError' ? 'works_timeout' : 'works_shape');
    }
    if (!Array.isArray(rows)) throw new WorksGapReadError('works_shape');
    out.push(...(rows as T[]));
    if (maxRows !== null && out.length >= maxRows) return out.slice(0, maxRows);
    if (rows.length < size) return out;
  }
  throw new WorksGapReadError('works_too_many');
}

/**
 * assets 몇 줄을 **모든 칸**(select=*)으로 읽기 — PC 세대·교체 검토 `🔍 임대리스트 칸 점검`(lib/pcLifecycle/load.ts diagWorksColumns) 전용. 읽기만(GET, 쓰기 없음).
 * 부르는 쪽은 **칸 이름과 날짜꼴 여부만** 셈 — 값을 화면·로그·응답에 싣지 않음(이 함수도 값을 로그에 안 남김).
 *  - 품목 조각(itemIlike — 한글·영문·숫자만, 아니면 throw) or(…ilike…) · order=id.desc(최근 줄부터) · rows 줄(1~50)
 *  - 시간 제한 timeoutMs(기본 8초) · 자동 재시도 0 · cache: 'no-store'. 실패면 WorksGapReadError(code 만)
 */
export async function fetchWorksAssetSample(opts: { itemIlike: readonly string[]; rows: number; timeoutMs?: number }): Promise<Record<string, unknown>[]> {
  if (!WORKS_URL || !WORKS_KEY) throw new WorksGapReadError('works_config');
  const rows = Math.max(1, Math.min(50, Math.floor(opts.rows)));
  const parts = [...new Set(opts.itemIlike)];
  if (!parts.length || !parts.every((p) => /^[0-9A-Za-z가-힣]{1,20}$/.test(p))) throw new WorksGapReadError('works_query');
  const cond = `or=${encodeURIComponent(`(${parts.map((p) => `item_category.ilike.*${p}*`).join(',')})`)}`;
  let res: Response;
  try {
    res = await fetch(`${WORKS_URL}/rest/v1/assets?select=*&${cond}&order=id.desc&limit=${rows}`, {
      headers: headers(),
      cache: 'no-store',
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
    });
  } catch (e) {
    const name = e instanceof Error ? e.name : '';
    throw new WorksGapReadError(name === 'TimeoutError' || name === 'AbortError' ? 'works_timeout' : 'works_http');
  }
  if (!res.ok) {
    if (res.status === 400) throw new WorksGapReadError('works_query', 400);
    throw new WorksGapReadError('works_http', res.status);
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new WorksGapReadError('works_shape');
  }
  if (!Array.isArray(body) || !body.every((r) => r && typeof r === 'object' && !Array.isArray(r))) throw new WorksGapReadError('works_shape');
  return body as Record<string, unknown>[];
}

/**
 * assets 몇 줄만 조건으로 읽기 — 반출 보고(lib/withdrawal/rentalLookup.ts) 전용. 읽기만(쓰기 없음).
 * 조건(하나만):
 *   - assetCodeIlike: asset_code ILIKE 값(와일드카드 없이 주면 "대소문자 무시 같음")
 *   - serialIlike   : device_sn ILIKE 패턴('%' 와일드카드 — lib/withdrawal/serialKey.ts serialLikePatterns)
 *   - ids           : id 목록(최대 1000개, 정수만)
 *   - seqs          : 순번(classification_number) 목록 — 숫자 토막(1~12자리)만, 최대 200개, 같음(in) — 반출 보고 확인서 줄 기기(2026-12-01 P13)
 *   - assetCodesAnyIlike / serialsAnyIlike: 위 두 조건의 여러 값 or(…) 묶음 — 반출 보고 사진 묶어 찾기(2026-12-02 L12). 값 꼴을 여기서도 검사(자산번호 ^[A-Z0-9._-]{1,30}$ ·
 *     S/N 패턴 ^%[A-Z0-9_%]{3,200}$ 가 아니면 throw — 따옴표·쉼표·괄호가 못 섞임), 각 최대 50개
 * 값은 여기서 encodeURIComponent. order=id.desc · limit(기본 50, 최대 1000) — 넘치면 앞 limit 줄만(부르는 쪽이 받은 줄 수로 판단).
 * 항상 새로 읽음(cache: 'no-store') + 시간 제한(기본 8초). 실패하면 throw — 일부만 돌려주지 않음.
 */
export type WorksAssetsFilter =
  | { assetCodeIlike: string }
  | { serialIlike: string }
  | { ids: readonly number[] }
  | { seqs: readonly string[] }
  | { assetCodesAnyIlike: readonly string[] }
  | { serialsAnyIlike: readonly string[] };

export async function fetchWorksAssetsWhere<T>(
  filter: WorksAssetsFilter,
  selectCols: string,
  opts: { limit?: number; timeoutMs?: number } = {},
): Promise<T[]> {
  const { url } = requireConfig();
  const timeoutMs = opts.timeoutMs ?? 8000;
  const limit = Math.max(1, Math.min(PAGE_SIZE, Math.floor(opts.limit ?? 50)));
  let cond: string;
  if ('ids' in filter) {
    const ids = [...new Set(filter.ids)].filter((n) => Number.isSafeInteger(n));
    if (!ids.length) return [];
    if (ids.length > PAGE_SIZE) throw new Error('firstoa-works assets id 조건이 너무 많아요.');
    cond = `id=${encodeURIComponent(`in.(${ids.join(',')})`)}`;
  } else if ('seqs' in filter) {
    // 숫자 토막만(따옴표·쉼표·괄호가 섞일 수 없게) — 큰따옴표로 감싼 in.("…") (칸이 글자여도 숫자여도 같게)
    const seqs = [...new Set(filter.seqs.map((s) => String(s).trim()))].filter((s) => /^\d{1,12}$/.test(s));
    if (!seqs.length) return [];
    if (seqs.length > 200) throw new Error('firstoa-works assets 순번 조건이 너무 많아요.');
    cond = `classification_number=${encodeURIComponent(`in.(${seqs.map((s) => `"${s}"`).join(',')})`)}`;
  } else if ('assetCodesAnyIlike' in filter) {
    const codes = [...new Set(filter.assetCodesAnyIlike)];
    if (!codes.length) return [];
    if (codes.length > 50) throw new Error('firstoa-works assets 자산번호 조건이 너무 많아요.');
    if (!codes.every((c) => /^[A-Z0-9._-]{1,30}$/.test(c))) throw new Error('firstoa-works assets 자산번호 조건 값이 이상해요.');
    cond = `or=${encodeURIComponent(`(${codes.map((c) => `asset_code.ilike."${c}"`).join(',')})`)}`;
  } else if ('serialsAnyIlike' in filter) {
    const pats = [...new Set(filter.serialsAnyIlike)];
    if (!pats.length) return [];
    if (pats.length > 50) throw new Error('firstoa-works assets S/N 조건이 너무 많아요.');
    if (!pats.every((p) => /^%[A-Z0-9_%]{3,200}$/.test(p) && p.endsWith('%'))) throw new Error('firstoa-works assets S/N 조건 값이 이상해요.');
    cond = `or=${encodeURIComponent(`(${pats.map((p) => `device_sn.ilike."${p}"`).join(',')})`)}`;
  } else if ('assetCodeIlike' in filter) {
    cond = `asset_code=${encodeURIComponent(`ilike.${filter.assetCodeIlike}`)}`;
  } else {
    cond = `device_sn=${encodeURIComponent(`ilike.${filter.serialIlike}`)}`;
  }
  const res = await fetch(`${url}/rest/v1/assets?select=${selectCols}&${cond}&order=id.desc&limit=${limit}`, {
    headers: headers(),
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`firstoa-works assets 조회 실패: ${res.status}`);
  return (await res.json()) as T[];
}
