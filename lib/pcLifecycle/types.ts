/**
 * PC 세대·교체 검토(/pc-lifecycle) — 타입. 순수(실행 import 없음). 화면(브라우저)과 서버가 같이 씀.
 * 설계 docs/tasks/2026-12-15-pc-generation-lifecycle.md §5.
 *
 * PcRow = 브라우저로 가는 기기 한 줄 — load.ts·rules.ts 가 **칸 이름을 적어 옮겨 담음**(Asset 펼치기 금지 — 칸이 늘어도 저절로 안 나가게).
 * 넣지 말 것: 비고 원문·시리얼·오버홀 원문·구입처·매입가·연락처·works 줄 id·거래처 코드.
 */
import type { StockFreshnessView } from '@/lib/inventory/freshness';
import type { TabReadFailure } from '@/lib/stocktake';

export type PcCategory = '노트북' | '데스크탑';

/** 상태 묶음 — 임대중 / 재고(상품화완료+상품화준비중) / 수리중 / 판매·폐기 / 기타(미정·기타) */
export type StatusGroup = 'rented' | 'stock' | 'repair' | 'gone' | 'other';

/** 사용 기간 묶음(1년 단위) — none = 날짜 없음·확인 필요 */
export type AgeBucket = 'lt1' | 'y1' | 'y2' | 'y3' | 'y4' | 'y5' | 'none';

/** 시작일 출처 — purchase = 입고 대장 구매입고 입고완료일 · delivery = 임대리스트 그 번호의 가장 이른 납품/교체일 */
export type StartSource = 'purchase' | 'delivery' | '';

export type CheckCode =
  | 'gen_blank'
  | 'gen_unknown'
  | 'gen_mismatch'
  | 'gen_oh_only'
  | 'date_none'
  | 'date_conflict'
  | 'date_multi'
  | 'date_future'
  | 'not_in_rental'
  | 'status_mismatch'
  | 'asset_multi'
  | 'asset_dup';

export type PcCheck = { code: CheckCode; text: string };

export type PcRow = {
  assetId: string;
  category: PcCategory;
  brand: string;
  model: string;
  /** 세대 묶음 열쇠(gens.ts) — null = 정보 확인 필요 */
  genKey: string | null;
  /** Asset.status(parseLocationStatus_ 결과) 그대로 */
  status: string;
  statusGroup: StatusGroup;
  /** 재고 중 비고 마지막 날짜 토막이 '…회수'(회수 뒤 대기) */
  recovered: boolean;
  /** 'YYYY-MM-DD' 또는 '' */
  startDate: string;
  startSource: StartSource;
  /** 시작일 ~ 기준일 꽉 찬 개월 수(null = 날짜 없음·확인 필요) */
  ageMonths: number | null;
  ageBucket: AgeBucket;
  /** 정보 확인 필요 이유(없으면 []) */
  checks: PcCheck[];
  /** 임대리스트(works·사본) 임대중 줄의 거래처 — 교체 검토 목록에만 보임('' = 모름·임대중 아님) */
  clientName: string;
};

/** 임대리스트를 어디서 읽었나 — works(실시간) / copy(it_rental_list 사본) / none(둘 다 실패) */
export type RentalSource = 'works' | 'copy' | 'none';

/** works '납품/교체일' 칸 — off(칸 이름 아직 모름 = config null) / ok(읽음) / missing(config 칸이 works 에 없음) / unavailable(works 를 못 읽어 사본·없음) */
export type DeliveryState = 'off' | 'ok' | 'missing' | 'unavailable';

export type PcLifecycleData = {
  /** 기준일 = 오늘 한국 날짜 */
  today: string;
  /** 읽은 시각 'HH:MM'(한국) */
  readAtText: string;
  rows: PcRow[];
  /** IT재고 못 읽은 탭(메시지는 짧은 꼴로만 — 원문 안 보냄). 앱 DB 에서 읽었으면 늘 빈 목록 */
  inventoryFailed: TabReadFailure[];
  /**
   * "이 재고는 언제 것인가" 띠 — 앱 DB(담아 둔 사본)를 읽었을 때만(null = 구글시트에서 바로 읽음 = 띠 없음).
   * 글자·색은 서버가 만들어 넘김(lib/inventory/freshness.ts) — 담은 때(ISO) 말고 값은 들어 있지 않음.
   */
  stock: StockFreshnessView | null;
  rental: { source: RentalSource; note: string; delivery: DeliveryState; deliveryNote: string };
  purchase: { ok: boolean; note: string };
};

/** 칸 점검 결과 — 칸 이름과 날짜꼴 여부(줄 수)만. 값·자산번호·거래처 없음 */
export type WorksDiagColumn = { name: string; dateRows: number; filledRows: number; forbidden: boolean };

export type WorksDiagReport = {
  readAt: string;
  ms: number;
  /** 읽어 본 줄 수(노트북·데스크탑 품목, 최근 것부터) */
  sampled: number;
  columns: WorksDiagColumn[];
  /** config WORKS_DELIVERY_COLUMN(꼴 검사 뒤) — null = 아직 안 정함 */
  configured: string | null;
  /** configured 칸이 읽은 줄 칸 목록에 있는지(null = 안 정함) */
  configuredFound: boolean | null;
  /** 실패 code('' = 없음) */
  error: string;
};

export type WorksDiagResult = { ok: true; report: WorksDiagReport } | { ok: false; error: string };
