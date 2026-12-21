/**
 * firstoa-works(ERP)를 **어느 길로** 읽을지 — 묶음마다 스위치 한 줄.
 * 설계 docs/tasks/2026-12-17-works-open-api.md §3-1 · §7 · §11.
 *
 *  - 'db'   = 옛 길: ERP Supabase 를 service_role 열쇠로 바로 읽음(lib/works/client.ts — 지금까지 그대로)
 *  - 'open' = 새 길: ERP 가 열어 준 **읽기 전용 창구**(lib/works/openClient.ts — 열쇠 이름 WORKS_OPEN_API_TOKEN)
 *
 * ★ 1차-a(2026-12-18): 자리 잡기 · 2단계 준비(2026-12-18): **`lookup` 만** lib/withdrawal/rentalLookup.ts 가 읽음(새 길 갈래 붙임).
 *   나머지 묶음은 아직 읽는 코드 없음 — 묶음마다 갈래를 붙이는 것은 그 단계에서(설계 §7 · §11).
 *   그때도 새 길이 실패하면 **저절로 옛 길로 가지 않게** 할 것(조용히 옛 열쇠를 계속 쓰면 다 옮겼는지 알 수 없음 — 설계 §7).
 *   값을 'open' 으로 올리는 커밋은 **사용자 승인 뒤 묶음 하나씩**(설계 §7 표 순서). `stockGap` 을 올릴 때만 integration-rules.
 *   되돌리기 = 그 묶음만 'db' 로 한 줄(옛 열쇠가 살아 있는 동안만 됨 — 그래서 열쇠 교체가 맨 마지막).
 *
 * import 0줄 — 순수 상수(화면·서버·Node 시험 어디서나 import 가능).
 */

/** 읽는 곳 묶음(설계 §2 표 1~8) */
export type WorksSourceArea =
  | 'lookup' // 1 반출 찾기·보낼 때 다시 확인·외부AS 기기 찾기(lib/withdrawal/rentalLookup.ts)
  | 'rentalSync' // 2 임대리스트 대조·반영(lib/rentals/worksSync.ts)
  | 'billing' // 3 청구 대조·반영(lib/rentals/worksBilling.ts)
  | 'contracts' // 4 계약관리(lib/contracts/worksSource.ts)
  | 'opsReport' // 5 IT 운영 보고서·고객 환경 파악(lib/opsReport/assets.ts)
  | 'gap' // 6 외부AS 업체 없는 지역(lib/externalAs/gapSource.ts)
  | 'pcLifecycle' // 7 PC 세대·교체 검토(lib/pcLifecycle/load.ts)
  | 'stockGap'; // 8 임대중인데 재고에 없는 기기 — 점검·등록(lib/inventory/rentalGapSource.ts · rentalGapRegister.ts)

export type WorksSourceMode = 'db' | 'open';

/**
 * ★ lookup 'open'(2026-12-18 — 실제 사이트 🔎 찾기 비교 100번 모두 같음 확인 뒤)
 *   billing 'open'(2026-12-21 — 실제 사이트 🔎 청구 전체 비교 174,999줄 번호까지 모두 같음 확인 뒤). 나머지는 'db'.
 */
export const WORKS_SOURCE: Readonly<Record<WorksSourceArea, WorksSourceMode>> = {
  lookup: 'open', // 반출·외부AS 임대리스트 찾기 — 'open' = 읽기 전용 창구(되돌리기 = 'db' 한 줄)
  rentalSync: 'db',
  billing: 'open', // 청구 대조·반영 — 'open' = 읽기 전용 창구(되돌리기 = 'db' 한 줄). 안전장치 두 개는 lib/rentals/worksBilling.ts · app/rentals/actions.ts
  contracts: 'db',
  opsReport: 'db',
  gap: 'db',
  pcLifecycle: 'db',
  stockGap: 'db',
};

/* ── 새 창구 부르기 설정(openClient.ts 가 씀) ───────────────────────────── */

/** 창구 주소 = WORKS_APP_ORIGIN(lib/works/appUrl.ts) + 이 경로. 새 환경값을 만들지 않음 */
export const WORKS_OPEN_BASE_PATH = '/api/open/v1';

/**
 * 한 쪽 줄 수 — 창구 최대는 2000 이지만 묶음이 다 켜지면 한 쪽 응답이 4MB 안팎이라(설계 §3-2 추측)
 * Vercel 응답 한도(4.5MB)에서 멀게 1000.
 */
export const WORKS_OPEN_PAGE_LIMIT = 1000;

/** 창구가 받는 한 쪽 최대(ERP routes/open-api.ts paging — 넘기면 ERP 가 조용히 2000 으로 자름) */
export const WORKS_OPEN_PAGE_LIMIT_MAX = 2000;

/** 한 번 부르기(한 쪽) 시간 제한 — 자동 재시도 없음 */
export const WORKS_OPEN_PAGE_TIMEOUT_MS = 20_000;

/** 동시에 부르는 수 — ERP 쪽 DB 연결이 서버마다 3개(설계 §2-1). 이 서버 인스턴스 안에서 지킴 */
export const WORKS_OPEN_CONCURRENCY = 3;

/** 쪽 넘기기 끝없이 돌지 않게 — 1000줄 × 400쪽 = 40만 줄(임대리스트 약 2만 3천 · 청구 약 16만) */
export const WORKS_OPEN_MAX_PAGES = 400;

/** q(찾기 글자) 최대 — ERP 가 100자에서 조용히 자르므로 우리가 먼저 막음(잘린 글자로 찾지 않게) */
export const WORKS_OPEN_Q_MAX = 100;
