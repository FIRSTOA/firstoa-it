/**
 * 출고 예정 반영 재고(IT 재고 리스트 상자) — 공용 타입 (설계 docs/tasks/2026-12-02-asset-history-spec-forecast.md §3 C·§5-계약).
 * server-only 아님(화면·서버 둘 다). 타입만 — 실행 코드 없음.
 *
 * 흐름: app/forecastActions.ts getStockForecastData() = Supabase 영업 확인서만 읽어(시트 0·쓰기 0) ForecastData
 *   → 화면이 이미 가진 IT재고 items 와 함께 forecast.ts buildStockForecast() (순수) → StockForecast.
 */
import type { SalesSpec } from '@/lib/salesConfirms/types';
import type { Asset } from '@/lib/types';

/** 확인서 품목 한 줄(칸 계산은 서버 slots.ts 에서 끝냄 — 연락처·설치장소·임대료 없음) */
export type ForecastLine = {
  /** 영업 품목구분(비면 '기타') */
  cat: string;
  /** itemKind: device(장비) · monitor · other(태블릿 아닌 기타·유지보수·소프트웨어 — 안 셈) */
  kind: 'device' | 'monitor' | 'other';
  model: string;
  maker: string;
  /** '새기기' | '중고기' | ''(교체 after 줄은 빈칸 = 보통 칸) */
  state: string;
  spec: SalesSpec;
  /** specExtra 값들(교체 after 사양 글 포함)을 ' / ' 로 이은 글 — 구분 짐작에만 */
  extraText: string;
  /** 영업 수량 */
  qty: number;
  /** 칸마다(영업 수량 칸 + `＋ 줄 추가` 칸) IT가 붙인 자산번호('' = 아직). 유지보수·소프트웨어 줄은 [] */
  slots: { unitNo: number; assetId: string }[];
};

export type ForecastConfirm = {
  id: string;
  docNo: string;
  company: string;
  /** '납품' | '교체' | ''(옛 원문 = 납품) */
  type: string;
  /** 'YYYY-MM-DD' 또는 null(납품일 없음) */
  deliveryDate: string | null;
  /** ③ 처리여부('' = ③ 줄 없음 = 접수) */
  status: string;
  directShip: boolean;
  /** (2026-12-10) 상대방(위탁사)이 가는 건 — readDeliveryHints 의 who.notOurs. 우리 창고에서 안 나감 → 숫자에서 뺌(ex 'notOurs') */
  notOurs?: boolean;
  /** ③ prep_event_id 로 연결된 출고 준비 완료 보고를 이미 보냄(기기는 이미 임대중) */
  reportSent: boolean;
  /** 영업에서 지움(① sales_state '지움') */
  salesDeleted: boolean;
  lines: ForecastLine[];
};

export type ForecastData = {
  /** 오늘(한국) 'YYYY-MM-DD' */
  today: string;
  /** 다음 영업일(주말만 건너뜀 — lib/businessDay) */
  nextBusinessDay: string;
  /** 납품·교체 확인서 중 납품일 ≥ 오늘−14 또는 (납품일 없음 · 처음 받은 지 60일 안) */
  confirms: ForecastConfirm[];
  /** ⑤ 'main' 마지막 성공 시각(ISO) — 화면이 10분 넘었으면 영업 확인서 받기(Y10). null = 아직 못 받음·못 읽음 */
  importedAt: string | null;
  /** 직송 칸을 못 읽음 → 직송도 숫자에 섞였을 수 있음(화면 주황 띠) */
  modesFailed: boolean;
  /** ④ 기기 칸을 못 읽음 → 이미 배정한 기기도 영업 글로 짐작해 셈(화면 주황 띠) */
  unitsReady: boolean;
  /** (더함) ④ extra 칸이 없어(SQL 블록 A 전) `＋ 줄 추가` 칸을 못 셈 — 지금은 늘 true 일 것 */
  addedLinesKnown: boolean;
};

export type ForecastCategory = '데스크탑' | '노트북' | '모니터';

/** 영업 요청 한 줄 → 구분 짐작(requestCode.ts guessRequest) */
export type RequestGuess = {
  /** 셀 품목(null = 다른 품목 — 안 셈) */
  category: ForecastCategory | null;
  /** 후보 구분 — null = 품목 전체(CPU·인치를 모름). 모니터는 null(인치 → 구분은 재고를 보고 forecast 가 정함 — inch 칸) */
  candidates: string[] | null;
  /** 후보가 딱 하나이고 다름 없음(모니터 = 인치를 앎) */
  sure: boolean;
  /** 영업 글(구분코드·고급/일반·사무/설계 낱말)과 사양 계산이 서로 다름 */
  conflict: boolean;
  /** 모르는 칸 */
  unknown: ('cpu' | 'gen' | 'vga' | 'inch')[];
  /** 보여 줄 짐작 한 줄 — 'I5고사데' / 'I5고사데·I5일사데 중' / '데스크탑 구분 모름' / '24인치' */
  label: string;
  /** (더함) 왜 하나로 못 정했나 쉬운 말('' = 확실) — 예 '세대를 몰라서' */
  reason: string;
  /** (더함) 그래픽 칸이 비어 내장으로 봄(가정 G1 — 맞춤 검사로 확인) */
  assumedNoGpu: boolean;
  /** (더함) 모니터 인치(모르면 null) */
  inch: number | null;
};

/** 확인서 한 건 요약 — 화면이 salesConfirmHref(id) 로 상세에 감 */
export type ForecastConfirmBrief = {
  id: string;
  docNo: string;
  company: string;
  deliveryDate: string | null;
  /** '납품' | '교체' | '' */
  type: string;
};

/** 구분 줄·묶음 안 "어느 확인서 몇 대" */
export type ForecastConfirmRef = ForecastConfirmBrief & {
  count: number;
  /** assigned = 자산번호 붙은 기기(실제 구분) · guess = 영업 글로 짐작 · new = 새기기 요청(자산번호 아직) */
  how: 'assigned' | 'guess' | 'new';
};

/** 품목 카드 한 장(데스크탑·노트북·모니터) */
export type ForecastCategoryTotal = {
  category: ForecastCategory;
  /** 내부재고(상품화준비중+상품화완료) 대수 — 목록 필터와 무관 */
  stock: number;
  /** 품목 합계에서 빠지는 출고 예정 = 배정(내부재고인 기기) + 짐작 확실 + 구분 못 함. 새기기 미정은 안 넣음 */
  sure: number;
  /** 남음 = stock − sure (음수 = 모자람) */
  remaining: number;
  /** (더함 2026-12-10) 예약 걸린 내부재고 기기 대수(확인서에 이미 배정돼 셌으면 제외) */
  reserved: number;
  /** (더함) 예약까지 뺀 남음 = remaining − reserved (음수 = 모자람) */
  free: number;
  /** 새기기 요청(자산번호 아직 — 창고/구매 미정) 대수. 화면은 "새기기까지 나가면 = remaining − newPending" */
  newPending: number;
  /** sure 중 구분 못 함 대수(unsure 묶음 합) */
  unknown: number;
  /** 이 품목 탭을 못 읽음 → 숫자 0, 예측 안 함(Y8) */
  unreadable?: boolean;
};

/** 구분 줄(품목 → 구분) — 내부재고가 있거나 예정이 있는 구분 전부 */
export type ForecastRow = {
  category: ForecastCategory;
  /** 구분(PC = 시트 A 구분코드 등 bucketOf, 모니터 = 화면크기). 재고에 없는 모니터 인치는 '24인치(재고 0)' */
  code: string;
  /** 이 구분 내부재고 */
  stock: number;
  /** 확실 예정(배정 + 짐작 확실) — 납품일 오늘 */
  today: number;
  /** 다음 영업일까지(오늘 다음 날 ~ 다음 영업일) */
  next: number;
  /** 그 뒤 */
  later: number;
  /** 남음 = stock − (today + next + later), 음수 = 모자람 */
  remaining: number;
  /** (더함 2026-12-10) 예약 걸린 내부재고 기기 대수(확인서에 이미 배정돼 셌으면 제외) */
  reserved: number;
  /** (더함) 예약까지 뺀 남음 = remaining − reserved */
  free: number;
  /** (더함) 예약자 이름(기기마다 하나, 화면 title 용 — 영업웹 창구로는 안 보냄) */
  reservedNames: string[];
  /** 이 구분으로 짐작한 새기기 요청(자산번호 아직) — remaining 에 안 넣음 */
  newPending: number;
  /** 어느 확인서 몇 대(배정·짐작·새기기 따로) */
  confirms: ForecastConfirmRef[];
};

/** 구분 못 함 묶음(같은 품목·같은 후보끼리) — 품목 합계(sure)엔 들어감 */
export type ForecastUnsure = {
  category: ForecastCategory;
  /** 예 'I5고사데·I5일사데 중(세대를 몰라서)' */
  label: string;
  /** 후보 구분(null = 품목 전체) */
  candidates: string[] | null;
  count: number;
  /** 후보 구분 내부재고 합 − (후보 안 확실 예정 + 이 묶음) — 음수 = 모자람 */
  remaining: number;
  /** (더함 2026-12-10) 후보 구분의 예약 대수(확인서 배정 제외) */
  reserved: number;
  /** (더함) remaining − reserved */
  free: number;
  confirms: ForecastConfirmRef[];
};

/** 새기기 요청 묶음(자산번호 아직, 확실 예정과 따로 — Y4b) */
export type ForecastNewPending = {
  category: ForecastCategory;
  /** 하나로 정한 구분(null = 후보 여럿·모름 — label 참고) */
  code: string | null;
  label: string;
  count: number;
  confirms: ForecastConfirmRef[];
};

/** 숫자에 안 넣은 것·안내(Y2b·Y3·Y4·Y8) — 화면은 "label — count{unit}" */
export type ForecastExcluded = {
  /** 문장(숫자 없이) — 예 '납품일 지났는데 출고·취소 표시 없음' */
  label: string;
  count: number;
  /** (더함) count 의 단위 — 확인서 건수 '건' / 기기 대수 '대' */
  unit: '건' | '대';
  /** (더함) 자세히(자산번호·위치 등 짧은 글, 최대 30줄) */
  details?: string[];
  /** (더함) 해당 확인서 */
  confirms?: ForecastConfirmBrief[];
};

/** 맞춤 검사(Y11) 숫자 */
export type ForecastSelfCheck = {
  /** 자산번호가 붙고 IT재고에서 찾은 칸(데스크탑·노트북·모니터) */
  assigned: number;
  /** 그중 영업 글 짐작이 확실했던 칸 */
  sure: number;
  /** 그중 짐작 = 실제 구분 */
  match: number;
  /** 그래픽 빈칸을 내장으로 본(가정 G1) 확실 칸 / 그중 맞음 */
  assumedNoGpu: number;
  assumedNoGpuMatch: number;
  /** 틀린 짝(짐작 → 실제) 상위 10 */
  misses: { guess: string; actual: string; count: number }[];
};

/** buildStockForecast 결과 — 화면(StockForecastBox) 이 그대로 그림 */
export type StockForecast = {
  /** 품목 카드 3장(데스크탑·노트북·모니터 순서) */
  categories: ForecastCategoryTotal[];
  /** 구분 줄 — 품목 순서, 그 안은 예정 있는 줄(남음 적은 순) → 예정 없는 줄(내부재고 많은 순) */
  rows: ForecastRow[];
  /** 구분 못 함 묶음 */
  unsure: ForecastUnsure[];
  /** 새기기 요청 묶음(구분별·후보별) */
  newPending: ForecastNewPending[];
  /** 숫자에 안 넣은 것·안내 */
  excluded: ForecastExcluded[];
  /** 숫자에 넣은 확인서(납품일 순) — 화면이 오늘/다음 영업일/그 뒤 건수를 셈 */
  confirms: ForecastConfirmBrief[];
  /** 맞춤 검사 한 줄 — '배정된 n대 중 짐작 확실 m대, 그중 맞음 k대' ('' = 배정 기기 없음) */
  selfCheck: string;
  /** (더함) 맞춤 검사 숫자 */
  selfCheckStats: ForecastSelfCheck;
};

export type StockForecastInput = {
  /** IT 재고 리스트 화면이 이미 읽은 IT재고 전체(필터 전) */
  assets: readonly Asset[];
  /** 못 읽은 탭의 품목(InventoryReadWarning 의 failed[].tab) */
  failedCategories: readonly string[];
  data: ForecastData;
};
