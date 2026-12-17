/**
 * 앱 DB 줄(it_stock_assets) 하나 → 앱 안 모양 `Asset`.
 * **lib/inventory/sheets.ts 의 `mapRowToAsset` 의 거울**입니다(설계 docs/tasks/2026-12-17-inventory-read-from-db.md §4-2 M0-B · R11).
 *
 * ── 이 파일의 약속 ──
 *  - **순수 파일**: `import type`(지워짐)과 **순수 함수**(./status · ./specClassification — 둘 다 import 0줄)만 끌어옵니다.
 *    server-only(assetStore·sheets)·Supabase·googleapis 는 한 줄도 import 하지 않습니다 → Node 로 바로 돌려 볼 수 있습니다.
 *  - **파생 칸을 여기서 새로 계산하지 않습니다** — 상태·사양등급·CPU 종류·새기기·악성은 시트 쪽과 **똑같은 함수**를 부릅니다.
 *    두 곳에서 다르게 계산하면 화면 숫자가 조용히 갈라집니다(R11 · M0-E 기계 견주기가 0건이어야 함).
 *  - **`...row` 펼치기 금지** — 칸 이름을 하나씩 적습니다(영업웹 lib/stockExport/build.ts 와 같은 규칙).
 *    DB 에 칸이 늘어도 `Asset` 으로 저절로 새어 나가지 않습니다.
 *  - **안 읽은 칸(undefined·null)은 시트가 빈칸일 때와 똑같은 값**이 됩니다 — 화면마다 칸 묶음
 *    (lib/inventory/config.ts `STOCK_READ_SETS`)으로 좁혀 읽기 때문입니다. 빈 글자가 기본이고,
 *    예약 두 칸만 `undefined`(시트 쪽 `|| undefined` 와 같음 — 예약 판정이 이 모양을 봅니다).
 *
 * 담는 쪽 짝 = lib/inventory/importFromSheets.ts `valuesOf`(Asset → DB 칸).
 * **한쪽 칸을 고치면 둘 다 보세요**(그리고 대조 lib/inventory/compare.ts `FIELDS` 도).
 */
import type { Asset } from '@/lib/types';
import { parseGubunAndSpec_ } from './specClassification';
import { deriveIsNew, deriveMalicious, parseLocationStatus_ } from './status';

/**
 * 사양 분류(사무용·설계용·저사양)를 매기는 품목 — 시트 쪽 `SPEC_CLASSIFIED_CATEGORIES` 와 **같아야** 합니다.
 * (sheets.ts 에서 내보내지 않는 상수라 같은 두 글자를 여기에도 적습니다 — 이 저장소의 다른 파일들과 같은 방식.
 *  품목을 늘릴 일이 생기면 sheets.ts 와 **같이** 고칠 것.)
 */
const SPEC_CLASSIFIED_CATEGORIES = new Set(['노트북', '데스크탑']);
/** '품목' 칸이 세부 이름(나스·마우스 …)으로 실제 쓰이는 탭 — 시트 쪽 `SUB_ITEM_CATEGORIES` 와 같아야 함 */
const SUB_ITEM_CATEGORIES = new Set(['기타주변기기']);

/** DB 에서 읽어 온 값 칸(좁혀 읽으면 없을 수 있음) */
type DbText = string | null | undefined;

/**
 * 받는 줄 모양 — `assetStore.readStockAssets` 가 주는 줄(StockAssetRow)이 그대로 들어맞고,
 * 칸 묶음으로 좁혀 읽은 줄(칸이 없는 줄)도 들어맞게 **category 말고는 전부 선택**입니다.
 * (`vga`·`extra`·담기 기록 칸은 `Asset` 에 자리가 없어 **안 읽고 안 씁니다**.)
 */
export type DbAssetSource = {
  category: string;
  /** 진짜 시트 줄 번호(담기가 Asset.sheetRow 로 담음) */
  sheet_row?: number | null;
  asset_id?: DbText;
  spec_label?: DbText;
  model?: DbText;
  brand?: DbText;
  location?: DbText;
  serial_no?: DbText;
  history?: DbText;
  screen?: DbText;
  sub_item?: DbText;
  gubun_code?: DbText;
  client_name?: DbText;
  end_date?: DbText;
  overhaul_date?: DbText;
  vendor?: DbText;
  purchase_price?: DbText;
  usage_class?: DbText;
  reserved_by?: DbText;
  reserved_at?: DbText;
  manager?: DbText;
  os?: DbText;
  cpu?: DbText;
  motherboard?: DbText;
  memory?: DbText;
  gpu?: DbText;
  ssd?: DbText;
  hdd?: DbText;
  power?: DbText;
  case_name?: DbText;
};

/**
 * 시트 쪽 `cell()` 과 같은 규칙 — 글자로 바꾸고 **앞뒤 공백을 떼어** 냅니다.
 * (시트에서 담긴 값은 이미 떼어진 값이라 바뀌는 것이 없고, ③에서 앱이 쓴 값이 들어와도 시트 쪽과 똑같아집니다.)
 */
function text(v: DbText): string {
  return v == null ? '' : String(v).trim();
}

/**
 * 앱 DB 줄 → `Asset`. 설계 문서에서는 `dbRowToAsset` 이라고 불렀던 그 함수입니다.
 *
 * 칸 차례는 `mapRowToAsset` 과 **같은 차례**로 적어 두었습니다(두 파일을 나란히 놓고 보기 쉽게).
 */
export function dbAssetToAsset(row: DbAssetSource): Asset {
  const category = String(row.category ?? '');
  const location = text(row.location);
  const remark = text(row.history);
  const ssd = text(row.ssd);
  const hdd = text(row.hdd);

  // B칸 '사양(PC라벨)'/'사양' 원문 — 품목을 가리지 않고 그대로(시트 쪽과 같음)
  const specLabel = text(row.spec_label);

  // 사양 분류는 PC 전용 — 모니터·빔·기타는 '' 로 둬야 화면에 '확인필요' 꼬리표가 안 뜹니다(시트 쪽과 같은 기준)
  let spec = SPEC_CLASSIFIED_CATEGORIES.has(category) ? '확인필요' : '';
  let cpuType = '';
  let gubunCode = '';
  if (SPEC_CLASSIFIED_CATEGORIES.has(category)) {
    const gubun = text(row.gubun_code);
    const classified = parseGubunAndSpec_(gubun, specLabel);
    if (!classified.needsReview && classified.tierGroup) spec = classified.tierGroup;
    cpuType = classified.cpuType || '미상';
    gubunCode = gubun;
  }

  const reservedBy = text(row.reserved_by);
  const subItem = SUB_ITEM_CATEGORIES.has(category) ? text(row.sub_item) : '';

  return {
    assetId: text(row.asset_id),
    category,
    brand: text(row.brand),
    model: text(row.model),
    cpu: text(row.cpu),
    spec,
    specLabel,
    cpuType,
    gubunCode,
    subItem,
    ram: text(row.memory), // 칸 이름이 다름: DB memory ↔ Asset ram
    storage: [ssd, hdd].filter(Boolean).join(' / '),
    screen: text(row.screen) || '-',
    location,
    status: parseLocationStatus_(location, category, remark).status,
    history: remark,
    isNew: deriveIsNew(remark),
    malicious: deriveMalicious(remark),
    serialNo: text(row.serial_no),
    reservedBy: reservedBy || undefined,
    reservedAt: text(row.reserved_at) || undefined,
    vendor: text(row.vendor),
    purchasePrice: text(row.purchase_price),
    clientName: text(row.client_name),
    endDate: text(row.end_date),
    overhaulDate: text(row.overhaul_date),
    manager: text(row.manager),
    os: text(row.os),
    motherboard: text(row.motherboard),
    gpu: text(row.gpu),
    ssd,
    hdd,
    power: text(row.power),
    caseName: text(row.case_name),
    usageClass: text(row.usage_class),
    // sheetRow = 진짜 시트 줄 번호. 시트 쪽은 parseTabValues 가 붙여 줍니다(mapRowToAsset 에는 없는 칸).
    ...(typeof row.sheet_row === 'number' ? { sheetRow: row.sheet_row } : {}),
    // repairPending('수리 보냄')은 시트 쪽과 같이 **여기서 안 채웁니다** — 서버가 attachRepairPending 으로 붙입니다.
  };
}
