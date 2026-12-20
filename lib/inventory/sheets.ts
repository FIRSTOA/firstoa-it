import 'server-only';
import type { sheets_v4 } from 'googleapis';
import { kstTodayYmd } from '@/lib/contracts/renewal';
import { columnLetter, getSheetsClient, isGoogleServiceAccountConfigured } from '@/lib/googleAuth';
import { describeSheetReadError, mergeTabReads, type TabReadFailure } from '@/lib/stocktake';
import { sheetFailReason } from '@/lib/syncFailure';
import { CATEGORIES, type Asset } from '@/lib/types';
import { whatOf, type AssetWhat } from './assetWhat';
import { AUTO_ROLE_LABELS, isFormulaCategory, planFormulaFill, type FillSkipReason, type HeaderRoles } from './formulaFill';
import { gubunFromLabel } from './gubunRule';
import { logAssetMovement } from './movements';
import {
  ROLE_LABELS,
  assetRoleValues,
  findForbiddenWrite,
  findMoveConflict,
  planCellWrites,
  type CellWrite,
  type RoleCols,
  type RowCell,
  type WritableRole,
} from './sheetCellPlan';
import { parseGubunAndSpec_ } from './specClassification';
import { checkSpecLabel, planSpecEdit } from './specLabel';
import { deriveIsNew, deriveMalicious, parseLocationStatus_ } from './status';
import { failAllTabs, isQuotaFailure, type InventoryRead } from './tabRead';
// 앱 DB 거울(write-through) — 시트 쓰기가 **확실히 성공한 뒤**에만 부르고, 이 함수들은 **예외를 던지지 않습니다**
// (실패해도 시트 결과는 그대로, 다음 담기가 시트 값으로 덮음). 스위치 config.ts INVENTORY_WRITE_THROUGH 한 줄로 끔.
import {
  noteAssetIdWritten,
  noteReservationWritten,
  noteSheetCellWrites,
  noteSheetRowCreated,
  noteSheetRowDeleted,
} from './writeThrough';

// parseGubunAndSpec_(구분→사양등급 분류)은 원본 대시보드도 이 두 카테고리에만 적용합니다.
const SPEC_CLASSIFIED_CATEGORIES = new Set(['노트북', '데스크탑']);
// "품목" 컬럼이 세부 항목명(나스/마우스 등)으로 실제 쓰이는 건 기타주변기기 시트뿐입니다.
const SUB_ITEM_CATEGORIES = new Set(['기타주변기기']);

/**
 * 데스크탑/노트북/모니터/빔프로젝트/기타주변기기 5개 구글시트를 재고 데이터의
 * 기본 소스로 읽고 씁니다 (lib/dataSource.ts 의 DATA_SOURCE === 'sheets' 일 때).
 * lib/rentals/server.ts 와 동일한 패턴(헤더 텍스트로 컬럼 매칭, 10분 캐시)을 재사용합니다.
 *
 * 준비 방법: lib/rentals/server.ts 와 같은 서비스 계정을 재사용하되, 이제 쓰기도 하므로
 * 시트 공유 권한을 "편집자"로 줘야 합니다. .env.local 에 GOOGLE_INVENTORY_SHEET_ID
 * (비워두면 GOOGLE_RENTAL_SHEET_ID 재사용) / GOOGLE_INVENTORY_SHEET_TAB_* 채우기.
 */

const SHEET_ID = process.env.GOOGLE_INVENTORY_SHEET_ID || process.env.GOOGLE_RENTAL_SHEET_ID;

const CATEGORY_TABS: Record<string, string> = {
  데스크탑: process.env.GOOGLE_INVENTORY_SHEET_TAB_DESKTOP || '데스크탑',
  노트북: process.env.GOOGLE_INVENTORY_SHEET_TAB_NOTEBOOK || '노트북',
  모니터: process.env.GOOGLE_INVENTORY_SHEET_TAB_MONITOR || '모니터',
  빔프로젝트: process.env.GOOGLE_INVENTORY_SHEET_TAB_BEAM || '빔프로젝트',
  기타주변기기: process.env.GOOGLE_INVENTORY_SHEET_TAB_PERIPHERAL || '기타주변기기',
};

export function isInventorySheetConfigured(): boolean {
  return Boolean(SHEET_ID) && isGoogleServiceAccountConfigured();
}

function requireSheetId(): string {
  if (!SHEET_ID) {
    throw new Error('GOOGLE_INVENTORY_SHEET_ID(또는 GOOGLE_RENTAL_SHEET_ID) 환경변수가 없어요.');
  }
  return SHEET_ID;
}

function requireTab(category: string): string {
  const tab = CATEGORY_TABS[category];
  if (!tab) throw new Error(`알 수 없는 품목 카테고리예요: ${category}`);
  return tab;
}

type HeaderMap = {
  assetIdCol: number;
  modelCol: number;
  brandCol: number;
  locationCol: number;
  serialCol: number;
  remarkCol: number;
  cpuCol: number;
  memoryCol: number;
  ssdCol: number;
  hddCol: number;
  screenCol: number;
  gubunCol: number; // "구분" — 사양등급 분류 코드 원문 (예: "I7고사데")
  specCodeCol: number; // "사양(PC라벨)" — "I7/12/32/1024/2/3060" 형식, 세대 추출용
  vgaCol: number; // "VGA" — 노트북·데스크탑 C칸(B에서 자동 계산되는 수식). 쓰지 않음, 굳은 줄 안내에만
  reserverCol: number; // "예약자"
  reserveDateCol: number; // "예약일"
  // "품목" — 노트북/데스크탑/모니터는 카테고리명 고정값이라 의미 없고, 기타주변기기 시트에서만
  // "나스"/"마우스" 같은 세부 항목명이 들어있어서 그 카테고리에 한해 subItem으로 씁니다.
  itemCol: number;
  // 아래는 전부 자산 상세 팝업 표시 전용(읽기만, 쓰기는 안 함) — 탭마다 없을 수 있어서
  // 안 찾으면 -1(= 빈 문자열)이어도 정상입니다.
  vendorCol: number; // 구입처
  purchasePriceCol: number; // 구매단가
  clientNameCol: number; // 업체명
  endDateCol: number; // 종료일
  overhaulDateCol: number; // 오버홀날짜
  managerCol: number; // 담당자
  osCol: number;
  motherboardCol: number; // 메인보드
  gpuCol: number; // 그래픽카드
  powerCol: number; // POWER
  caseCol: number; // 케이스
  usageClassCol: number; // 용도구분
  columnCount: number;
};

type SheetCache = {
  header: HeaderMap;
  rowByAssetId: Map<string, number>; // 시트 상의 실제 1-based 행 번호
  builtAt: number;
};

function findIncludes(header: string[], needle: string): number {
  return header.findIndex((h) => h.includes(needle));
}

// CPU/SSD/HDD 는 헤더가 짧아서 '사양(PC라벨)\nCPU 세대 RAM SSD HDD VGA' 같은 조합 설명
// 헤더와 혼동될 수 있어 정확히 일치하는 컬럼만 찾습니다.
function findExact(header: string[], text: string): number {
  return header.findIndex((h) => h.trim() === text);
}

// 자산번호 → 행번호 인덱스는 시트 하나당 수백~수천 행을 매 조회마다 다시 읽지 않도록
// 캐시합니다 (lib/rentals/server.ts 와 동일한 10분 TTL 패턴).
const CACHE_TTL_MS = 10 * 60 * 1000;
const cacheByCategory = new Map<string, SheetCache>();

function buildHeaderMap(tab: string, header: string[]): HeaderMap {
  const headerMap: HeaderMap = {
    assetIdCol: findIncludes(header, '자산번호'),
    modelCol: findIncludes(header, '모델명'),
    brandCol: findIncludes(header, '제조사'),
    locationCol: findIncludes(header, '위치'),
    serialCol: findIncludes(header, '시리얼'),
    remarkCol: findIncludes(header, '비고'),
    cpuCol: findExact(header, 'CPU'),
    memoryCol: findIncludes(header, '메모리'),
    ssdCol: findExact(header, 'SSD'),
    hddCol: findExact(header, 'HDD'),
    screenCol: findIncludes(header, '화면크기'),
    gubunCol: findExact(header, '구분'),
    specCodeCol: findIncludes(header, '사양'),
    vgaCol: findExact(header, 'VGA'),
    reserverCol: findIncludes(header, '예약자'),
    reserveDateCol: findIncludes(header, '예약일'),
    itemCol: findExact(header, '품목'),
    vendorCol: findIncludes(header, '구입처'),
    purchasePriceCol: findIncludes(header, '구매단가'),
    clientNameCol: findIncludes(header, '업체명'),
    endDateCol: findIncludes(header, '종료일'),
    overhaulDateCol: findIncludes(header, '오버홀'),
    managerCol: findIncludes(header, '담당자'),
    osCol: findExact(header, 'OS'),
    motherboardCol: findIncludes(header, '메인보드'),
    gpuCol: findIncludes(header, '그래픽카드'),
    powerCol: findExact(header, 'POWER'),
    caseCol: findIncludes(header, '케이스'),
    usageClassCol: findIncludes(header, '용도구분'),
    columnCount: header.length,
  };

  if (headerMap.assetIdCol === -1) {
    throw new Error(`"${tab}" 시트에서 "자산번호" 헤더를 찾지 못했어요.`);
  }
  return headerMap;
}

/**
 * 구글 호출 옵션 — 예약 길만 넘김(자동 다시 하기 끔 + 시간 제한, 설계 2026-12-10-it-stock-reserve C4).
 * 안 넘기면 예전과 같음(googleapis 기본 — GET 은 429·5xx 때 저절로 다시 함).
 */
type SheetReqOpts = { retry?: boolean; timeout?: number };

async function buildCache(category: string, req?: SheetReqOpts): Promise<SheetCache> {
  const tab = requireTab(category);
  const sheets = getSheetsClient();

  const headerRes = await sheets.spreadsheets.values.get(
    {
      spreadsheetId: requireSheetId(),
      range: `${tab}!1:1`,
    },
    req,
  );
  const headerMap = buildHeaderMap(tab, (headerRes.data.values?.[0] ?? []).map((v) => String(v ?? '')));

  const idColLetter = columnLetter(headerMap.assetIdCol);
  const idRes = await sheets.spreadsheets.values.get(
    {
      spreadsheetId: requireSheetId(),
      range: `${tab}!${idColLetter}2:${idColLetter}`,
    },
    req,
  );
  const rowByAssetId = new Map<string, number>();
  (idRes.data.values ?? []).forEach((row, i) => {
    const id = String(row[0] ?? '').trim();
    if (id) rowByAssetId.set(id, i + 2); // 헤더가 1행이므로 데이터는 2행부터 시작
  });

  return { header: headerMap, rowByAssetId, builtAt: Date.now() };
}

// 같은 탭 색인을 동시에 여러 번 만들지 않게(실재고 조사처럼 3건씩 같이 도는 곳 — 읽기 한도 아낌)
const buildingByCategory = new Map<string, Promise<SheetCache>>();

/** maxAgeMs = 이보다 오래된 색인이면 새로 만듦(기본 10분, 새 줄 만들기 직전은 1분 — 중복 줄 막기). req = 새로 만들 때의 구글 호출 옵션(예약 길만) */
async function getCache(category: string, maxAgeMs = CACHE_TTL_MS, req?: SheetReqOpts): Promise<SheetCache> {
  const cached = cacheByCategory.get(category);
  if (cached && Date.now() - cached.builtAt < maxAgeMs) return cached;
  const pending = buildingByCategory.get(category);
  if (pending) return pending;
  const building = buildCache(category, req)
    .then((fresh) => {
      cacheByCategory.set(category, fresh);
      return fresh;
    })
    .finally(() => buildingByCategory.delete(category));
  buildingByCategory.set(category, building);
  return building;
}

function cell(row: unknown[], col: number): string {
  return col >= 0 ? String(row[col] ?? '').trim() : '';
}

/**
 * 시트 행 하나를 Asset으로 변환합니다. listAssetsFromSheet(전체 목록)와
 * getAssetFromSheets(자산번호 단건 조회, 입고 기능의 기존자산 자동조회/귀환자산 처리에 씀)가
 * 이 매핑을 공유합니다 — assetId가 비어있는지 확인하는 건 호출부 책임입니다.
 */
function mapRowToAsset(row: unknown[], header: HeaderMap, category: string): Asset {
  const assetId = cell(row, header.assetIdCol);
  const remark = cell(row, header.remarkCol);
  const location = cell(row, header.locationCol);
  const ssd = cell(row, header.ssdCol);
  const hdd = cell(row, header.hddCol);

  // "사양(PC라벨)"/"사양" B열 — 카테고리별로 형식은 달라도(노트북/데스크탑은 "I5/11/8/256/X/내장"
  // 코드, 모니터는 "삼성 24인치", 기타주변기기는 "4TB * 2" 등) 다 그 시트의 간략 사양이라
  // 카테고리 구분 없이 그대로 읽어서 보여줍니다.
  const specLabel = cell(row, header.specCodeCol);

  // 사양 분류(사무용·설계용·저사양)는 PC 전용 — 모니터·빔·기타는 '' 로 둬서 화면에 '확인필요' 꼬리표가 안 뜨게 합니다
  // (영업웹 창구 lib/stockExport/build.ts 도 PC 가 아니면 specTier 를 '' 로 보냄 — 같은 기준).
  let spec = SPEC_CLASSIFIED_CATEGORIES.has(category) ? '확인필요' : '';
  let cpuType = '';
  let gubunCode = '';
  if (SPEC_CLASSIFIED_CATEGORIES.has(category)) {
    const gubun = cell(row, header.gubunCol);
    const classified = parseGubunAndSpec_(gubun, specLabel);
    if (!classified.needsReview && classified.tierGroup) spec = classified.tierGroup;
    cpuType = classified.cpuType || '미상';
    gubunCode = gubun;
  }

  const reservedBy = cell(row, header.reserverCol);
  const subItem = SUB_ITEM_CATEGORIES.has(category) ? cell(row, header.itemCol) : '';

  return {
    assetId,
    category,
    brand: cell(row, header.brandCol),
    model: cell(row, header.modelCol),
    cpu: cell(row, header.cpuCol),
    spec,
    specLabel,
    cpuType,
    gubunCode,
    subItem,
    ram: cell(row, header.memoryCol),
    storage: [ssd, hdd].filter(Boolean).join(' / '),
    screen: cell(row, header.screenCol) || '-',
    location,
    status: parseLocationStatus_(location, category, remark).status,
    history: remark,
    isNew: deriveIsNew(remark),
    malicious: deriveMalicious(remark),
    serialNo: cell(row, header.serialCol),
    reservedBy: reservedBy || undefined,
    reservedAt: cell(row, header.reserveDateCol) || undefined,
    vendor: cell(row, header.vendorCol),
    purchasePrice: cell(row, header.purchasePriceCol),
    clientName: cell(row, header.clientNameCol),
    endDate: cell(row, header.endDateCol),
    overhaulDate: cell(row, header.overhaulDateCol),
    manager: cell(row, header.managerCol),
    os: cell(row, header.osCol),
    motherboard: cell(row, header.motherboardCol),
    gpu: cell(row, header.gpuCol),
    ssd,
    hdd,
    power: cell(row, header.powerCol),
    caseName: cell(row, header.caseCol),
    usageClass: cell(row, header.usageClassCol),
  };
}

/**
 * 탭 하나의 값(values[0] = 1행 머리줄, 시트 그대로)을 Asset[] 과 쓰기용 자산번호→행 번호 색인으로 바꿉니다.
 * 탭별 읽기(listAssetsFromSheet)와 5탭 한 번에 읽기(listAllAssets)가 이 함수 하나를 같이 써서 목록·색인이 똑같음.
 * 색인은 buildCache와 같은 규칙 — 같은 번호가 여러 줄이면 마지막 줄.
 */
function parseTabValues(category: string, tab: string, values: unknown[][]): { assets: Asset[]; index: SheetCache } {
  const header = buildHeaderMap(tab, (values[0] ?? []).map((v) => String(v ?? '')));

  const rowByAssetId = new Map<string, number>();
  const assets: Asset[] = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const id = cell(row, header.assetIdCol);
    if (!id) continue;
    rowByAssetId.set(id, i + 1); // values[0]이 1행(머리줄)
    // sheetRow = 진짜 시트 줄 번호. 색인(rowByAssetId)은 번호마다 한 줄만 기억해 **중복 번호를 못 가리므로**,
    // 자산번호 바꾸기가 "어느 줄"을 고칠지 이 값으로만 가립니다(lib/inventory/assetIdChange.ts).
    assets.push({ ...mapRowToAsset(row, header, category), sheetRow: i + 1 });
  }
  return { assets, index: { header, rowByAssetId, builtAt: Date.now() } };
}

/**
 * 카테고리 하나의 시트를 전부 읽어 Asset[] 로 변환합니다.
 * 머리줄과 데이터를 한 번에 읽습니다(예전엔 머리줄 → 자산번호 열 → 전체를 차례로 세 번 읽어서
 * 서버가 새로 뜬 직후 탭마다 1.5~2초씩 걸렸음). 읽은 김에 쓰기용 자산번호→행 번호 색인도
 * 방금 읽은 최신 값으로 갈아 둡니다(buildCache와 같은 규칙 — 같은 번호가 여러 줄이면 마지막 줄).
 */
export async function listAssetsFromSheet(category: string): Promise<Asset[]> {
  const tab = requireTab(category);
  const sheets = getSheetsClient();

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: requireSheetId(),
    range: tab,
  });
  const { assets, index } = parseTabValues(category, tab, res.data.values ?? []);
  cacheByCategory.set(category, index);
  return assets;
}

function logTabFailures(merged: { items: Asset[]; failed: TabReadFailure[] }): InventoryRead {
  for (const f of merged.failed) console.error(`[inventory] IT재고 "${f.tab}" 탭 읽기 실패:`, f.status ?? '-', f.message);
  return { assets: merged.items, failed: merged.failed };
}

/**
 * IT재고 5개 탭을 읽어 하나의 목록으로 합칩니다(순서 = CATEGORIES, 탭 안은 시트 줄 순서).
 * 읽기는 batchGet 한 번(= 구글 읽기 1회 — 예전엔 탭마다 1회씩 5회, 서비스계정 분당 60회를 앱 전체가 같이 씀).
 * 응답을 탭별 머리줄+데이터로 나눠 탭별 읽기와 같은 parseTabValues 에 넣고, 쓰기용 행 번호 색인도 탭마다 갈아 둡니다.
 *
 * 못 읽은 탭은 빈 목록으로 숨기지 않고 failed 로 같이 돌려줍니다(예전엔 조용히 [] → 대수·위치가 말없이 빠졌음,
 * 2026-11-27 실재고 조사 신고). 화면은 lib/inventory/tabRead.ts inventoryReadWarning 으로 주황 띠.
 * - 한 탭 범위가 잘못되면(탭 이름이 바뀜 등) batchGet 전체가 실패하므로, 그땐 탭별 읽기로 한 번 되돌아가 어느 탭인지 가림.
 * - 읽기 한도(429)로 실패했으면 되돌아가지 않고 다섯 탭 모두 실패로 — 탭별 5회도 똑같이 막히고 한도만 더 씀.
 */
export async function listAllAssets(): Promise<InventoryRead> {
  const tabs = CATEGORIES.map((category) => requireTab(category));
  let valueRanges: { values?: unknown[][] | null }[];
  try {
    const res = await getSheetsClient().spreadsheets.values.batchGet({
      spreadsheetId: requireSheetId(),
      ranges: tabs, // listAssetsFromSheet 의 range 와 같은 글자(탭 이름 그대로 = 시트 전체)
    });
    valueRanges = res.data.valueRanges ?? [];
  } catch (err) {
    const { status, message } = describeSheetReadError(err);
    if (isQuotaFailure({ status, message })) {
      console.error('[inventory] IT재고 5탭 한 번에 읽기 실패(읽기 한도 — 탭별로 다시 읽지 않음):', status ?? '-', message);
      return { assets: [], failed: failAllTabs(status, message) };
    }
    console.error('[inventory] IT재고 5탭 한 번에 읽기 실패 — 탭별로 다시 읽어요:', status ?? '-', message);
    const settled = await Promise.allSettled(CATEGORIES.map((category) => listAssetsFromSheet(category)));
    return logTabFailures(mergeTabReads<Asset>(CATEGORIES, settled));
  }

  // 응답 valueRanges 는 요청한 ranges 와 같은 순서(구글 API 약속). 탭 하나의 머리줄이 깨져도 그 탭만 실패.
  const settled = CATEGORIES.map((category, i): PromiseSettledResult<Asset[]> => {
    try {
      const range = valueRanges[i];
      if (!range) throw new Error('한 번에 읽은 결과에 이 탭이 없어요');
      const { assets, index } = parseTabValues(category, tabs[i], range.values ?? []);
      cacheByCategory.set(category, index);
      return { status: 'fulfilled', value: assets };
    } catch (reason) {
      return { status: 'rejected', reason };
    }
  });
  return logTabFailures(mergeTabReads<Asset>(CATEGORIES, settled));
}

// ── 앱이 IT재고 시트에 쓰는 칸 (2026-11-27 실측 — 설계 docs/tasks/2026-11-27-pc-spec-edit.md §0-1·§3-2) ──
// 노트북·데스크탑 탭(28칸 A~AB): A 구분(수식) · B 사양(PC라벨)(값) · C VGA(수식) · D 화면크기(노트북 = 수식) / 구입처(데스크탑 = 값) ·
//   E 발매일 / 구매단가 · F 비고 · G 품목(수식) · H 모델명 · I 제조사 · J 위치 · K 업체명(수식) · L 종료일(수식) · M 자산번호 · N 시리얼 ·
//   O 오버홀날짜(수식 — '오버홀상세사양' 탭에서 O~Y 11칸을 펼침) · P~Y 담당자·OS·CPU·메인보드·메모리·그래픽카드·SSD·HDD·POWER·케이스
//   (O 수식이 펼친 칸 — 값을 쓰면 O 가 펼치지 못해 오버홀 정보가 통째로 사라짐) · Z 용도구분 · AA 예약자 · AB 예약일.
// 모니터 탭은 A 화면크기·B 사양도 수식.
// 예전 주석은 "O열(A~O)까지는 앱이 써도 안전"이라 했지만 틀렸음 — A~O 안에 수식이 7칸(A·C·D·G·K·L·O) 있어서
// 줄 통째 다시 쓰기(values.update A:O)가 수식을 값으로 굳혔음(약 70줄, 2026-11-27 실측).
// 지금 규칙:
//  - 이미 있는 줄 = writeCells 만 — 머리줄 이름(역할)으로 찾은 허용 칸(사양[노트북·데스크탑만]·비고·모델명·제조사·위치·시리얼·화면크기)
//    중 바뀐 칸만, 수식 칸은 절대 안 씀, 쓰기 직전 그 줄을 다시 읽어 자산번호 확인, values.batchUpdate RAW 한 칸씩.
//  - 새 줄(append) = buildRowArray 가 A~O 크기 배열(자동 계산 자리는 빈 글자). 그 뒤 노트북·데스크탑·모니터는 같은 탭 본보기 줄의
//    자동 계산 칸 수식을 칸마다 copyPaste(PASTE_FORMULA)로 붙임(fillNewRows — 2026-12-03 설계 receiving-gubun-stats F1~F10).
//  - 예약자·예약일은 예약 전용 함수만(writeReservation — 설계 2026-12-10-it-stock-reserve RS10·C1~C4): 쓰기 직전 그 줄을 다시 읽어 확인,
//    머리줄이 정확히 '예약자'·'예약일'인 두 칸만, 수식이면 안 씀. **예약자 RAW, 예약일만 USER_ENTERED**(앱이 만든 한국 날짜 글자만 — 날짜 값이 되게).
//    걸기 = 예약일 → 예약자, 풀기 = 예약자 '' → 예약일 ''(중간에 끊겨도 "예약 아님"으로 남는 순서).
const WRITABLE_COLUMN_LIMIT = 15; // 새 줄 배열 크기: A(0)~O(14) — P 뒤(오버홀 펼침·용도구분·예약)는 새 줄에도 안 씀

const PC_CATEGORIES = SPEC_CLASSIFIED_CATEGORIES; // 사양(PC라벨) B칸을 앱이 쓰는 품목 = 노트북·데스크탑
// 화면크기가 시트 수식(모델명으로 '품목항목' 탭에서 찾음)인 품목 — 새 줄에도 값을 안 씀(F6, 본보기 수식이 채움). 빔은 값 그대로
const SCREEN_FORMULA_CATEGORIES = new Set(['노트북', '모니터']);

function buildRowArray(header: HeaderMap, asset: Asset, specLabel: string): string[] {
  const knownCols = [
    header.assetIdCol,
    header.modelCol,
    header.brandCol,
    header.locationCol,
    header.serialCol,
    header.remarkCol,
    header.screenCol,
  ].filter((c) => c < WRITABLE_COLUMN_LIMIT);
  const size = Math.min(
    Math.max(header.columnCount, ...knownCols.map((c) => c + 1)),
    WRITABLE_COLUMN_LIMIT,
  );
  const row = new Array(size).fill('');

  const set = (col: number, value: string) => {
    if (col >= 0 && col < size) row[col] = value;
  };
  set(header.assetIdCol, asset.assetId);
  set(header.modelCol, asset.model);
  set(header.brandCol, asset.brand);
  set(header.locationCol, asset.location);
  set(header.serialCol, asset.serialNo);
  set(header.remarkCol, asset.history);
  if (!SCREEN_FORMULA_CATEGORIES.has(asset.category)) set(header.screenCol, asset.screen === '-' ? '' : asset.screen);
  // 사양(PC라벨) — 노트북·데스크탑이고 검사(checkSpecLabel)를 통과한 값일 때만(호출부가 그 밖엔 '' 를 넘김)
  if (specLabel && PC_CATEGORIES.has(asset.category)) set(header.specCodeCol, specLabel);
  return row;
}

function parseRowNumberFromRange(range?: string | null): number | null {
  if (!range) return null;
  const match = range.match(/![A-Za-z]+(\d+)/);
  return match ? Number(match[1]) : null;
}

/**
 * 대상 카테고리 시트 맨 아래에 새 행을 추가합니다. 이미 있는 자산번호면 에러.
 * movementContext는 카테고리를 바꿔서 수정하는 경우(updateAssetInSheet가 내부적으로 호출) 이전
 * 위치/상태를 넘겨주기 위한 것 — 일반적인 신규 등록에서는 안 넘기면 "신규 등록"으로 기록됩니다.
 * memo를 넘기면 그 문구를 그대로 씁니다(예: 입고완료 시 매입가/구입처를 자산 이력에 남기기 위해
 * app/receiving/actions.ts가 넘김) — 자산 이력(/asset-history)에서 "언제 어디서 얼마에
 * 매입했는지"를 한눈에 보려면 신규 등록 시점에 이 정보가 메모에 남아있어야 합니다.
 *
 * 2026-11-30(설계 pc-spec-edit G14·연동 규칙 D):
 * - 노트북·데스크탑이면 asset.specLabel 을 B칸 '사양(PC라벨)'에도 씀 — checkSpecLabel 을 통과한 값만(아니면 throw), 다른 품목은 안 씀.
 * - 쓰기 모드 RAW(적은 글자 그대로) — 예전 USER_ENTERED 는 숫자만인 시리얼을 숫자로 바꿔 앞 0 을 잃었음. 새 줄의 시리얼·모델명은 글자로 저장.
 * - 중복 줄 막기: 색인이 1분보다 오래됐으면 그 탭 색인을 새로 만들어(읽기 2) 확인 — 사람이 방금 시트에 넣은 번호도 거르게.
 *   1분 안에 사람이 넣은 같은 번호는 못 거름(남은 위험). 실재고 조사처럼 여러 건이면 1분에 탭당 한 번만 다시 만듦.
 *
 * 2026-12-03(설계 receiving-gubun-stats F1~F10, 연동 규칙 기준 1~9):
 * - 노트북·모니터는 화면크기 값을 안 씀(F6 — 그 자리는 시트 수식 칸).
 * - 새 줄 자동 계산 칸(구분·VGA·품목·업체명·종료일·오버홀 / 모니터 화면크기·사양 …): opts.formulaFill
 *   'inline'(기본) = 바로 주변 읽기 1·붙이기 1, 'defer' = 안 붙이고 줄 번호만 돌려줌(부른 쪽이 여러 줄을 모아 fillAutoFormulas 1번).
 *   붙이기 실패는 던지지 않고 warnings(F7 — 줄은 이미 생겼으니 성공). append 실패는 예전처럼 던짐.
 * - 이력 '신규 등록' 의 구분 = 사양이 있으면 gubunFromLabel(시트 A 수식 사본, 시트 읽기 0 — F10).
 */
export async function createAssetInSheet(
  asset: Asset,
  movementContext?: { fromLocation: string | null; fromStatus: string | null; memo?: string; toLocation?: string | null; toStatus?: string | null },
  opts?: { formulaFill?: 'inline' | 'defer' },
): Promise<{ rowNumber: number | null; warnings: string[] }> {
  const tab = requireTab(asset.category);
  const specLabel = PC_CATEGORIES.has(asset.category) ? (asset.specLabel ?? '') : '';
  if (specLabel.trim()) {
    const specError = checkSpecLabel(specLabel);
    if (specError) throw new SheetWriteRefused('invalid', `사양(PC라벨) 칸: ${specError}`, { field: ROLE_LABELS.spec });
  }
  const cache = await getCache(asset.category, CREATE_INDEX_MAX_AGE_MS);
  if (cache.rowByAssetId.has(asset.assetId)) {
    throw new Error('이미 존재하는 자산번호예요.');
  }

  const row = buildRowArray(cache.header, asset, specLabel.trim() ? specLabel : '');
  const sheets = getSheetsClient();
  const appendRes = await sheets.spreadsheets.values.append({
    spreadsheetId: requireSheetId(),
    range: `${tab}!A:A`,
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: [row] },
  });

  const rowNumber = parseRowNumberFromRange(appendRes.data.updates?.updatedRange);
  if (rowNumber) cache.rowByAssetId.set(asset.assetId, rowNumber);

  // 새 줄 자동 계산 칸 — 빔·기타주변기기는 수식 0 이라 부르지도 않음. 실패해도 던지지 않음(F7)
  const warnings: string[] = [];
  let formulaFilled = false; // 이 줄에 자동 계산 칸 수식을 실제로 붙였나(앱 DB 거울의 구분 칸 판단에만 씀)
  if (opts?.formulaFill !== 'defer' && isFormulaCategory(asset.category)) {
    const fill = await fillNewRows(asset.category, [{ assetId: asset.assetId, rowHint: rowNumber ?? undefined }], { reindex: false });
    warnings.push(...fill.warnings);
    formulaFilled = fill.filled.includes(asset.assetId);
  }

  const toStatus = parseLocationStatus_(asset.location, asset.category, asset.history).status;
  // F10: 사양이 있으면 구분 = 시트 A 수식 사본으로 계산한 값(시트가 같은 값을 계산함)
  const specText = specLabel.trim();
  const gubunCalc = specText && (asset.category === '노트북' || asset.category === '데스크탑') ? gubunFromLabel(asset.category, specText) : '';
  await logAssetMovement({
    assetNumber: asset.assetId,
    category: asset.category,
    fromLocation: movementContext?.fromLocation ?? null,
    toLocation: movementContext && movementContext.toLocation !== undefined ? movementContext.toLocation : asset.location || null,
    fromStatus: movementContext?.fromStatus ?? null,
    toStatus: movementContext && movementContext.toStatus !== undefined ? movementContext.toStatus : toStatus,
    memo: movementContext?.memo ?? (movementContext ? '품목 변경(다른 시트로 이동)' : '신규 등록'),
    what: whatOf(gubunCalc ? { ...asset, gubunCode: gubunCalc } : asset),
  });
  // 앱 DB 거울 — 맨 아래에 붙인 줄이라 아래 줄 번호가 밀리지 않음. 줄 번호를 못 읽었으면 안 함(다음 담기가 담음).
  // 시트 수식이 채우는 칸(품목·업체명·종료일·오버홀 펼침, 노트북·모니터 화면크기)은 모르니 비워 둠 —
  // 구분(A)만, 수식을 실제로 붙인 줄일 때 같은 계산(gubunFromLabel)으로 같이 적음.
  if (rowNumber) {
    await noteSheetRowCreated({
      category: asset.category,
      sheetRow: rowNumber,
      asset,
      specLabel: specText,
      screenWritten: !SCREEN_FORMULA_CATEGORIES.has(asset.category),
      gubunCode: newRowGubun(formulaFilled, asset.category, specText, asset.assetId),
    });
  }
  return { rowNumber, warnings };
}

// ───────── 이미 있는 줄 쓰기·지우기 — 쓰기 직전 다시 읽기 + 자산번호 확인 + 바뀐 칸만 ─────────

const CREATE_INDEX_MAX_AGE_MS = 60 * 1000;

export type SheetRefusalKind = 'conflict' | 'row_moved' | 'not_found' | 'formula' | 'invalid' | 'partial';

/**
 * 시트에 안 쓰고(또는 일부만 하고) 멈춘 이유 — 동시 수정 충돌·줄 위치 바뀜·못 찾음·수식 칸·형식 오류·품목 바꾸기 반쯤 됨.
 * **값으로 돌려주지 않고 반드시 던짐**(연동 규칙 A1 — 출고 준비 재고 반영이 안 쓴 줄을 '반영됨'으로 적지 않게).
 * 화면 액션(app/actions.ts)만 이것을 { ok:false, error, conflict } 로 바꿈.
 * message 엔 자산번호·칸 이름만(비고·업체명 등 줄 값 없음 — stock_issues·서버 로그로 가도 안전).
 * current(충돌 칸의 지금 시트 값)는 화면 응답에만 — 로그에 안 찍히게 열거되지 않는 속성(A8).
 */
export class SheetWriteRefused extends Error {
  readonly kind: SheetRefusalKind;
  readonly field: string;
  declare readonly current: string | undefined;
  constructor(kind: SheetRefusalKind, message: string, extra?: { field?: string; current?: string }) {
    super(message);
    this.name = 'SheetWriteRefused';
    this.kind = kind;
    this.field = extra?.field ?? '';
    Object.defineProperty(this, 'current', { value: extra?.current, enumerable: false, writable: false });
  }
}

export function isSheetWriteRefused(err: unknown): err is SheetWriteRefused {
  return err instanceof SheetWriteRefused || (err instanceof Error && err.name === 'SheetWriteRefused' && 'kind' in err);
}

function conflictError(role: WritableRole, current: string): SheetWriteRefused {
  return new SheetWriteRefused(
    'conflict',
    `그 사이 시트에서 ${ROLE_LABELS[role]} 칸이 바뀌어 아무것도 안 썼어요 — 지금 값을 다시 읽고(다시 열기) 해 주세요.`,
    { field: ROLE_LABELS[role], current },
  );
}

const FROZEN_ROW_WARNING =
  '이 줄은 구분(등급)·VGA 자동 계산이 멈춰 있어요 — 시트의 구분·VGA 칸이 새 사양을 따라 안 바뀔 수 있어요.';

/**
 * 구글 API 오류 → HTTP 상태·문구만 남긴 오류. 구글 오류 객체엔 보낸 요청 본문(칸 값 — 비고 등)이 붙어 있어서
 * 부른 쪽이 오류를 통째로 로그에 찍어도 줄 값이 안 새게(연동 규칙 A8). 상태는 status 로 남겨 sheetFailReason 이 그대로 읽음.
 */
function plainSheetError(err: unknown): Error {
  if (isSheetWriteRefused(err)) return err;
  const e = (typeof err === 'object' && err !== null ? err : {}) as { status?: unknown; code?: unknown; response?: { status?: unknown } | null };
  let status: number | undefined;
  for (const v of [e.response?.status, e.status, e.code]) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{3}$/.test(v) ? Number(v) : NaN;
    if (n >= 400 && n < 600) {
      status = n;
      break;
    }
  }
  const out = new Error(err instanceof Error ? err.message : String(err));
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) out.name = err.name;
  if (status !== undefined) Object.assign(out, { status });
  return out;
}

/** 범위 글자용 탭 이름 — 작은따옴표로 감쌈(탭 이름에 띄어쓰기·기호가 있어도 안전) */
function quoteTab(tab: string): string {
  return `'${tab.replace(/'/g, "''")}'`;
}

type RowSnapshot = {
  category: string;
  tab: string;
  rowNumber: number;
  /** 같은 읽기에서 받은 머리줄로 만든 칸 위치(10분 색인의 머리줄이 낡았어도 맞는 칸에 씀) */
  header: HeaderMap;
  /** 같은 읽기의 머리줄 글자(끝 빈 칸 뗌) — 예약 칸은 이 글자가 정확히 '예약자'·'예약일'인지 봄(C2) */
  headerTexts: string[];
  cells: RowCell[];
  /** 줄 지우기용 탭 번호(gid) — 못 읽었으면 null */
  sheetGid: number | null;
};

function gridCells(grid: sheets_v4.Schema$GridData | undefined): RowCell[] {
  const values = grid?.rowData?.[0]?.values ?? [];
  return values.map((v) => ({
    text: String(v?.formattedValue ?? ''),
    formula: Boolean(v?.userEnteredValue?.formulaValue),
  }));
}

function snapText(snap: RowSnapshot, col: number): string {
  return col >= 0 ? (snap.cells[col]?.text ?? '').trim() : '';
}

/**
 * 이력 줄에 같이 남길 "무엇인지"(구분·사양·모델) — 이미 읽어 둔 snap 에서만 계산(새 시트 읽기 0).
 * override = 방금 쓴 값(snap 은 쓰기 전 줄이라 쓴 칸은 새 값으로).
 */
function whatFromSnap(snap: RowSnapshot, category: string, override?: { specLabel?: string; model?: string }): AssetWhat {
  const h = snap.header;
  return whatOf({
    category,
    gubunCode: SPEC_CLASSIFIED_CATEGORIES.has(category) ? snapText(snap, h.gubunCol) : '',
    specLabel: override?.specLabel ?? snapText(snap, h.specCodeCol),
    model: override?.model?.trim() || snapText(snap, h.modelCol),
    screen: snapText(snap, h.screenCol),
    subItem: SUB_ITEM_CATEGORIES.has(category) ? snapText(snap, h.itemCol) : '',
  });
}

/**
 * 머리줄 + 그 줄을 **읽기 한 번**(spreadsheets.get, includeGridData, fields 좁게)으로 — 보이는 값과 수식 여부를 같이.
 * 예전 updateAssetInSheet 의 values.get 한 번을 이것으로 바꾼 것(읽기 횟수 같음, A3). 탭 번호(gid)도 같이 받아 지우기 때 따로 안 읽음.
 */
async function readRowSnapshot(category: string, rowNumber: number, req?: SheetReqOpts): Promise<RowSnapshot> {
  if (!Number.isInteger(rowNumber) || rowNumber < 2) throw new Error(`IT재고 시트 줄 번호가 이상해요(${rowNumber})`);
  const tab = requireTab(category);
  let res: { data: sheets_v4.Schema$Spreadsheet };
  try {
    res = await getSheetsClient().spreadsheets.get(
      {
        spreadsheetId: requireSheetId(),
        ranges: [`${quoteTab(tab)}!1:1`, `${quoteTab(tab)}!${rowNumber}:${rowNumber}`],
        includeGridData: true,
        fields: 'sheets(properties(sheetId,title),data(startRow,rowData(values(formattedValue,userEnteredValue(formulaValue)))))',
      },
      req,
    );
  } catch (err) {
    throw plainSheetError(err);
  }
  const list = res.data.sheets ?? [];
  const sheet = list.find((s) => s.properties?.title === tab) ?? (list.length === 1 ? list[0] : undefined);
  if (!sheet) throw new Error(`"${tab}" 시트를 찾지 못했어요.`);
  const grids = sheet.data ?? [];
  // startRow 가 0 이면 응답에서 빠짐(기본값) → 없으면 0
  const headerGrid = grids.find((g) => (g.startRow ?? 0) === 0);
  const rowGrid = grids.find((g) => (g.startRow ?? 0) === rowNumber - 1);
  // 머리줄 끝의 빈 칸은 뗌(values.get 이 돌려주던 머리줄과 같게 — columnCount 가 새 줄 배열 크기에 쓰임)
  const headerTexts = gridCells(headerGrid).map((c) => c.text);
  while (headerTexts.length > 0 && headerTexts[headerTexts.length - 1] === '') headerTexts.pop();
  const header = buildHeaderMap(tab, headerTexts);
  // 첫 탭의 sheetId 0 도 응답에서 빠질 수 있음 — 제목이 맞는 탭이면 없을 때 0
  const sheetGid = sheet.properties?.title === tab ? (sheet.properties.sheetId ?? 0) : null;
  return { category, tab, rowNumber, header, headerTexts, cells: gridCells(rowGrid), sheetGid };
}

/** 색인에서 줄 번호 — 같은 글자 먼저, 없으면 대소문자 무시 */
function rowOf(cache: SheetCache, assetId: string): number | undefined {
  const key = assetId.trim();
  const exact = cache.rowByAssetId.get(key);
  if (exact) return exact;
  const upper = key.toUpperCase();
  for (const [id, row] of cache.rowByAssetId) if (id.toUpperCase() === upper) return row;
  return undefined;
}

/**
 * 쓰기·지우기 직전 그 줄을 다시 읽고 자산번호 칸이 대상인지 확인(설계 §3-2-3).
 * 다르면(그 사이 줄이 끼거나 빠짐) 그 품목 색인을 지우고 한 번 새로 만들어(읽기 2) 다시 읽음(읽기 1). 그래도 다르면 throw — 남의 줄에 안 씀.
 */
async function readVerifiedRow(category: string, assetId: string, rowNumber: number, req?: SheetReqOpts): Promise<RowSnapshot> {
  const want = assetId.trim().toUpperCase();
  const first = await readRowSnapshot(category, rowNumber, req);
  if (snapText(first, first.header.assetIdCol).toUpperCase() === want) {
    rememberHeader(category, first.header);
    return first;
  }
  console.warn('[inventory] 기억한 줄의 자산번호가 다름 — 색인을 새로 만들어 한 번 더:', category, assetId.trim(), rowNumber);
  cacheByCategory.delete(category);
  const fresh = await getCache(category, CACHE_TTL_MS, req);
  const again = rowOf(fresh, assetId);
  if (!again || again === rowNumber) {
    throw new SheetWriteRefused(
      'row_moved',
      `IT재고 시트 ${category} 탭에서 ${assetId.trim()} 줄을 못 찾았어요(그 사이 줄 위치가 바뀐 것 같아요) — 잠시 뒤 다시 해 주세요.`,
    );
  }
  const second = await readRowSnapshot(category, again, req);
  if (snapText(second, second.header.assetIdCol).toUpperCase() !== want) {
    console.error('[inventory] 색인을 새로 만들어도 줄의 자산번호가 다름 — 안 씀:', category, assetId.trim(), again);
    throw new SheetWriteRefused(
      'row_moved',
      `IT재고 시트 줄 위치가 바뀌어 ${assetId.trim()} 줄을 확인하지 못했어요 — 잠시 뒤 다시 해 주세요.`,
    );
  }
  return second;
}

/** 방금 읽은 머리줄로 10분 색인의 머리줄을 갈아 둠(줄 번호 색인은 그대로 — 칸이 늘거나 줄어도 줄 번호는 안 바뀜) */
function rememberHeader(category: string, header: HeaderMap): void {
  const cached = cacheByCategory.get(category);
  if (cached) cached.header = header;
}

/** 이 탭에서 앱이 쓸 수 있는 칸(역할 → 칸 위치, 못 찾으면 -1). 사양은 노트북·데스크탑만 */
function writableCols(header: HeaderMap, category: string): RoleCols {
  return {
    spec: PC_CATEGORIES.has(category) ? header.specCodeCol : -1,
    remark: header.remarkCol,
    model: header.modelCol,
    brand: header.brandCol,
    location: header.locationCol,
    serial: header.serialCol,
    screen: header.screenCol,
  };
}

/** 어떤 경로로도 앱이 쓰면 안 되는 칸 — 자산번호(새 줄만)·자동 계산 칸·오버홀 펼침 칸·용도구분·예약(전용 함수만) */
function forbiddenCols(header: HeaderMap, category: string): number[] {
  const cols = [
    header.assetIdCol,
    header.gubunCol,
    header.vgaCol,
    header.itemCol,
    header.clientNameCol,
    header.endDateCol,
    header.overhaulDateCol,
    header.managerCol,
    header.osCol,
    header.cpuCol,
    header.motherboardCol,
    header.memoryCol,
    header.gpuCol,
    header.ssdCol,
    header.hddCol,
    header.powerCol,
    header.caseCol,
    header.usageClassCol,
    header.reserverCol,
    header.reserveDateCol,
  ];
  if (PC_CATEGORIES.has(category) && header.overhaulDateCol >= 0) {
    // 노트북·데스크탑: 오버홀날짜(O) 수식이 오른쪽 11칸(O~Y)을 펼침(실측) — 그 자리 전부
    for (let c = header.overhaulDateCol; c <= header.overhaulDateCol + 10; c++) cols.push(c);
  }
  return cols.filter((c) => c >= 0);
}

/** 쓰기 직전 방어(A2) — 허용 칸 밖이거나 금지 칸이면 아무것도 안 쓰고 throw */
function assertWritable(snap: RowSnapshot, writes: readonly CellWrite[]): void {
  const cols = writableCols(snap.header, snap.category);
  const bad = findForbiddenWrite(
    writes,
    Object.values(cols).filter((c): c is number => typeof c === 'number'),
    forbiddenCols(snap.header, snap.category),
  );
  if (bad) {
    console.error('[inventory] 앱이 쓰면 안 되는 칸을 쓰려 해서 멈춤:', snap.tab, columnLetter(bad.col), ROLE_LABELS[bad.role]);
    throw new Error(`IT재고 시트 ${snap.tab} 탭의 ${columnLetter(bad.col)}칸은 앱이 쓰면 안 되는 칸이라 저장을 멈췄어요 — 시트 머리줄을 확인해 주세요.`);
  }
}

/** 바뀐 칸만 한 요청으로 — 칸마다 한 칸 범위('탭'!J183), RAW(적은 글자 그대로). 칸이 없으면 부르지 않음 */
async function writeCells(snap: RowSnapshot, writes: readonly CellWrite[]): Promise<void> {
  if (writes.length === 0) return;
  assertWritable(snap, writes);
  try {
    await getSheetsClient().spreadsheets.values.batchUpdate({
      spreadsheetId: requireSheetId(),
      requestBody: {
        valueInputOption: 'RAW',
        data: writes.map((w) => ({
          range: `${quoteTab(snap.tab)}!${columnLetter(w.col)}${snap.rowNumber}`,
          values: [[w.value]],
        })),
      },
    });
  } catch (err) {
    // 한 요청이지만 전부 됐는지·하나도 안 됐는지 보장은 없음(연동 규칙 C) — 다시 하면 이미 된 칸은 "같은 값"이라 건너뛰고 이어서 씀
    throw plainSheetError(err);
  }
}

/**
 * 앱 DB 거울용 — **새로 만든 줄**의 구분(A). 수식을 실제로 붙인 노트북·데스크탑일 때만 같은 사본으로 계산합니다.
 * mirrorGubun 과 같이 **절대 던지지 않습니다**(시트 쓰기는 이미 끝났고, 구분은 다음 담기가 맞춤).
 */
function newRowGubun(formulaFilled: boolean, category: string, specLabel: string, assetId: string): string {
  try {
    if (!formulaFilled || !PC_CATEGORIES.has(category)) return '';
    return gubunFromLabel(category as '노트북' | '데스크탑', specLabel, { assetId, item: category });
  } catch {
    return '';
  }
}

/**
 * 앱 DB 거울용 — 사양(B)을 바꾸면 시트 구분(A) 수식이 **다시 계산**되는데 우리는 그 결과를 모릅니다.
 * 그래서 같은 수식 사본(gubunRule.ts gubunFromLabel — 2026-12-03 두 탭 1,169줄 전부 같음을 확인)으로 계산해
 * 앱 DB 에도 같이 적습니다(안 적으면 `/` 에서 구분·등급이 최대 10분 옛 값으로 보임).
 *
 * **이럴 때만** 값을 돌려줍니다(아니면 undefined = 구분 칸을 안 건드림 → 다음 담기가 맞춤):
 *  - 노트북·데스크탑이고
 *  - 이번에 사양(B) 칸을 실제로 썼고
 *  - 그 줄의 구분(A)·VGA(C)가 **둘 다 수식**일 때(굳은 줄은 시트 A 가 애초에 안 바뀜 — rowIsFrozen).
 */
function mirrorGubun(
  snap: RowSnapshot,
  category: string,
  writes: readonly CellWrite[],
  specLabel: string | undefined,
): string | undefined {
  // 거울은 **절대 시트 쓰기를 깨면 안 됩니다** — 이 계산이 어쩌다 던져도 조용히 포기(구분은 다음 담기가 맞춤).
  try {
    if (!PC_CATEGORIES.has(category)) return undefined;
    if (!writes.some((w) => w.role === 'spec')) return undefined;
    if (rowIsFrozen(snap)) return undefined;
    return gubunFromLabel(category as '노트북' | '데스크탑', specLabel ?? '', {
      assetId: snapText(snap, snap.header.assetIdCol),
      item: snapText(snap, snap.header.itemCol),
    });
  } catch {
    return undefined;
  }
}

/** 굳은 줄(구분·VGA 칸이 수식이 아님 — 예전 통째 쓰기 흔적 또는 앱으로 만든 새 줄) */
function rowIsFrozen(snap: RowSnapshot): boolean {
  const { gubunCol, vgaCol } = snap.header;
  const frozen = (col: number) => col >= 0 && !(snap.cells[col]?.formula ?? false);
  return frozen(gubunCol) || frozen(vgaCol);
}

/**
 * 방금 확인한 줄을 지움(deleteDimension). 품목 바꾸기·🗑 지우기 둘 다 readVerifiedRow 바로 뒤에 부름(설계 §3-2-9, A6·A7).
 * 탭 번호는 같은 읽기에서 받은 것(예전엔 탭 목록을 한 번 더 읽었음).
 */
async function deleteRowAt(snap: RowSnapshot): Promise<void> {
  if (snap.sheetGid === null) throw new Error(`"${snap.tab}" 시트 번호를 못 읽어 줄을 지우지 않았어요.`);
  try {
    await getSheetsClient().spreadsheets.batchUpdate({
      spreadsheetId: requireSheetId(),
      requestBody: {
        requests: [
          {
            deleteDimension: {
              range: { sheetId: snap.sheetGid, dimension: 'ROWS', startIndex: snap.rowNumber - 1, endIndex: snap.rowNumber },
            },
          },
        ],
      },
    });
  } catch (err) {
    throw plainSheetError(err);
  }
  // 삭제하면 그 아래 행번호가 전부 밀리므로 해당 시트 캐시는 통째로 무효화합니다.
  cacheByCategory.delete(snap.category);
  // 앱 DB 열쇠도 (품목, 시트 줄 번호)라 그 아래가 통째로 어긋남 — write-through 로는 못 고쳐서 담기를 바로 한 번.
  // 던지지 않음(시트 줄은 이미 지워졌고, 담기가 실패해도 다음 담기가 맞춤).
  await noteSheetRowDeleted(snap.category);
}

async function findAssetAnywhere(
  assetId: string,
  preferredCategory: string,
): Promise<{ category: string; rowNumber: number } | null> {
  const order = [preferredCategory, ...CATEGORIES.filter((c) => c !== preferredCategory)];
  for (const category of order) {
    const cache = await getCache(category);
    const rowNumber = cache.rowByAssetId.get(assetId);
    if (rowNumber) return { category, rowNumber };
  }
  return null;
}

/**
 * 자산번호로 IT재고 5개 탭 전체를 뒤져서 이미 등록된 자산인지 확인합니다. 입고 대장에서
 * "귀환자산"(렌탈 등으로 나갔다가 돌아오는 이미 있는 자산번호)을 자동으로 알아보는 데 씁니다
 * (app/actions.ts의 lookupKnownAsset, app/receiving/actions.ts의 completeReceiving).
 * 읽기 횟수: 탭 색인이 살아 있으면 1회, 서버가 새로 떴거나 10분 지났으면 최대 11회 — 여러 번호를 연달아 찾을 땐
 * findAssetsInSheets(늘 1회)를 쓸 것.
 */
export async function getAssetFromSheets(assetId: string): Promise<Asset | null> {
  const trimmed = assetId.trim();
  if (!trimmed) return null;

  const found = await findAssetAnywhere(trimmed, CATEGORIES[0]);
  if (!found) return null;

  const tab = requireTab(found.category);
  const { header } = await getCache(found.category);
  const sheets = getSheetsClient();
  const rowRes = await sheets.spreadsheets.values.get({
    spreadsheetId: requireSheetId(),
    range: `${tab}!${found.rowNumber}:${found.rowNumber}`,
  });
  const row = (rowRes.data.values?.[0] ?? []).map((v) => String(v ?? ''));
  return mapRowToAsset(row, header, found.category);
}

/**
 * 자산번호 여러 개를 IT재고 5탭에서 한 번에 찾음 — listAllAssets(batchGet, 구글 읽기 **1회**)로 읽어서.
 * 실재고 조사(사진 스캔·재고 반영·위치 수정 — app/stocktake/actions.ts)가 씀. 예전엔 번호마다 getAssetFromSheets 라,
 * 서버 인스턴스가 새로 떴거나 탭 색인이 10분 지났으면 탭마다 머리줄+자산번호 열 2회씩(최대 10회) + 그 줄 1회 = 번호 하나에 최대 11회 →
 * 선반 하나 스캔·반영에 읽기 한도(서비스계정 분당 60회, 앱 전체가 같이 씀)를 거의 다 쓰고 바로 뒤 위치 목록 읽기가 429 로 막혔음.
 *
 * 답은 getAssetFromSheets 와 같게: 같은 번호가 여러 탭에 있으면 CATEGORIES 순서로 앞 탭, 한 탭에 여러 줄이면 마지막 줄(색인 규칙),
 * 글자 그대로(앞뒤 공백만 뗌) 비교. found 에는 **확실한 답만** — 못 읽은 탭이 찾은 탭보다 앞이면(거기에 같은 번호가 있었을 수 있음) 뺌.
 * 못 찾았는데 failed 가 있으면 "없음"이 아니라 "모름"(부른 쪽이 판단 — 신규등록·새 줄 만들기 금지).
 * 읽은 김에 쓰기용 행 번호 색인도 갈아 둠(listAllAssets) → 바로 뒤 updateAssetInSheet·createAssetInSheet 가 색인을 다시 안 읽음.
 * 결과를 요청 밖에 보관하지 않음(사람이 시트에서 고친 게 바로 보여야 함 — 사용자 결정).
 */
export async function findAssetsInSheets(
  assetIds: readonly string[],
): Promise<{ found: Map<string, Asset>; failed: TabReadFailure[] }> {
  const wanted = new Set(assetIds.map((id) => id.trim()).filter(Boolean));
  const found = new Map<string, Asset>();
  if (wanted.size === 0) return { found, failed: [] };

  const { assets, failed } = await listAllAssets();
  const order = (category: string) => (CATEGORIES as readonly string[]).indexOf(category);
  for (const a of assets) {
    if (!wanted.has(a.assetId)) continue;
    const prev = found.get(a.assetId);
    // 앞 탭이 이김, 같은 탭이면 뒤 줄(시트 줄 순서로 옴)이 이김
    if (!prev || order(a.category) <= order(prev.category)) found.set(a.assetId, a);
  }
  if (failed.length > 0) {
    // 탭 이름을 모르는 실패(-1)면 어느 답도 확실하지 않음 → 전부 뺌(지금은 실패의 tab 이 늘 CATEGORIES 이름이라 안 생김)
    const firstFailed = Math.min(...failed.map((f) => order(f.tab)));
    for (const [id, a] of found) if (order(a.category) > firstFailed) found.delete(id);
  }
  return { found, failed };
}

export type SheetUpdateOutcome = {
  /** 실제로 쓴 칸(역할) — 비었으면 쓰기 API 를 안 부름 */
  written: WritableRole[];
  /** 쓰기가 성공한 뒤 사람이 알면 좋은 것(화면 주황) — 실패·충돌은 여기가 아니라 throw */
  warnings: string[];
  /** 사양(PC라벨)을 바꿨으면 이력 메모용 — 부른 화면 액션이 남김(출고 준비 재고 반영 경로에선 사양이 안 바뀌어 안 생김) */
  specChange?: { before: string; after: string; change: string; mode: 'slots' | 'text' };
  /** 품목을 바꿔 다른 탭으로 옮김(새 줄 + 원래 줄 지움) */
  moved?: true;
};

/** `updateAssetInSheet` 의 선택 칸 — **안 넘기면 예전과 글자까지 같습니다**(③ W-F2-b, 2026-12-20) */
export type SheetUpdateOpts = {
  /**
   * 품목 바꾸기(다른 탭으로 옮기기)를 이 시트 길에서 해도 되나. **기본값은 `true`**(= 예전 그대로).
   *
   * ★ `false` 를 넘기면 `moveRowToCategory` 를 **아예 안 부르고** 거절합니다. 품목 바꾸기는 그 안에서
   *   **옛 탭의 시트 줄을 진짜로 지우는데**(`deleteRowAt`), 그러면 그 탭 **아래 줄 번호가 전부 하나씩 밀립니다**.
   *   앱 DB 의 열쇠는 (품목, 시트 줄 번호)라, 한 품목이라도 앱 DB 로 켜져 있으면 앱이 고쳐 둔 값이
   *   **남의 기기에 붙습니다**(설계 ★1). 지금 남은 **유일한 "시트 줄 지우기" 통로**라서 여기서 막습니다.
   *   넘기는 곳은 `lib/inventory/rowUpdate.ts` 한 곳(`allowMove: !inventoryRowUpdateToDbAny()`).
   */
  allowMove?: boolean;
};

/**
 * 자산번호가 일치하는 행을 찾아 업데이트합니다. 대상 카테고리 시트에 없으면 나머지
 * 4개 시트도 찾아봅니다 (수정하면서 카테고리를 바꾼 경우). 카테고리가 바뀐 경우,
 * 새 시트에 먼저 추가하고 성공한 뒤에만 원래 시트에서 지웁니다 (중간에 실패해도
 * 자산이 통째로 사라지지 않도록).
 *
 * 2026-11-30 고침(설계 pc-spec-edit G4·§3-2, 연동 규칙 A~C): 예전엔 A~O 한 줄을 화면 값으로 통째 다시 써서(values.update USER_ENTERED)
 * 그 안의 수식 7칸(구분·VGA·화면크기·품목·업체명·종료일·오버홀)을 값으로 굳혔음. 지금은
 * - 같은 탭: 그 줄을 다시 읽어(머리줄과 같이 읽기 1번) 자산번호 확인 → 허용 칸 중 **바뀐 칸만**(sheetCellPlan.planCellWrites) →
 *   **수식 칸은 안 씀**(화면크기만 빼고 경고, 그 밖은 거절) → values.batchUpdate RAW 한 칸씩. 쓸 칸이 없으면 쓰기 0번.
 * - before(화면이 연 때 값·방금 읽은 Asset)를 넘기면 동시 수정 검사: 바꾸려는 칸의 지금 시트 값이 before 도 새 값도 아니면 아무것도 안 씀.
 *   사양(PC라벨)은 before 가 있을 때만(바뀐 자리를 planSpecEdit 로 검사해 다시 만든 글자).
 * - 충돌·줄 못 찾음·줄 위치 바뀜·수식 칸은 SheetWriteRefused 로 **던짐**(값으로 돌려주지 않음 — A1).
 *   돌려주는 warnings 는 쓰기 성공 뒤의 것만(화면크기 수식이라 뺌·굳은 줄·이력 못 남김).
 * - 자산번호 칸은 안 씀 — 자산번호를 바꾸는 수정은 거절.
 *
 * 2026-12-20(③ W-F2-b): `opts.allowMove === false` 면 **품목 바꾸기를 안 합니다**(위 SheetUpdateOpts 주석).
 *   안 넘기면 예전과 글자까지 같습니다 — 쓰기 규칙(허용 칸·수식 칸·바뀐 칸만·RAW)은 **한 글자도 안 바뀌었습니다**.
 */
export async function updateAssetInSheet(
  originalAssetId: string,
  asset: Asset,
  before?: Asset,
  opts?: SheetUpdateOpts,
): Promise<SheetUpdateOutcome> {
  const idKey = originalAssetId.trim();
  if (!idKey) throw new SheetWriteRefused('invalid', '자산번호가 비었어요.');
  if (asset.assetId.trim().toUpperCase() !== idKey.toUpperCase()) {
    throw new SheetWriteRefused('invalid', '자산번호는 수정에서 바꿀 수 없어요 — 새로 등록한 뒤 원래 줄을 지워 주세요.');
  }
  const found = await findAssetAnywhere(idKey, asset.category);
  if (!found) {
    throw new SheetWriteRefused(
      'not_found',
      `자산번호 ${originalAssetId}를 ${CATEGORIES.join('/')} 어느 시트에서도 찾지 못했어요.`,
    );
  }
  if (found.category === asset.category) return updateRowInPlace(found, idKey, asset, before);
  if (opts?.allowMove === false) {
    throw new SheetWriteRefused(
      'invalid',
      `${found.category} → ${asset.category} 품목 바꾸기는 지금 할 수 없어요 — IT재고를 앱으로 옮기는 중이라 ` +
        `구글시트에서 줄을 옮기면 그 아래 다른 기기 줄이 밀려요. ` +
        `${asset.category}로 새로 등록한 뒤 원래 ${found.category} 줄을 지워 주세요.`,
    );
  }
  return moveRowToCategory(found, idKey, asset, before);
}

/** 같은 탭 안 수정 — 바뀐 칸만 */
async function updateRowInPlace(
  found: { category: string; rowNumber: number },
  idKey: string,
  asset: Asset,
  before: Asset | undefined,
): Promise<SheetUpdateOutcome> {
  // 사양(PC라벨): 노트북·데스크탑이고 before 가 있고 사람이 바꿨을 때만 — 서버가 바뀐 자리로 다시 만들어 형식 검사
  const pc = PC_CATEGORIES.has(found.category);
  let specEdit: Extract<ReturnType<typeof planSpecEdit>, { ok: true }> | null = null;
  const beforeSpec = before?.specLabel ?? '';
  if (pc && before && (asset.specLabel ?? '').trim() !== beforeSpec.trim()) {
    const plan = planSpecEdit(beforeSpec, asset.specLabel ?? '');
    if (!plan.ok) throw new SheetWriteRefused('invalid', `사양(PC라벨) 칸: ${plan.error}`, { field: ROLE_LABELS.spec });
    specEdit = plan;
  }
  const includeSpec = specEdit !== null;

  // ── 읽기 → 계획 → 쓰기 사이에 다른 await 를 두지 않음(A4 — 틈을 짧게) ──
  const snap = await readVerifiedRow(found.category, idKey, found.rowNumber);
  const plan = planCellWrites({
    cols: writableCols(snap.header, found.category),
    current: snap.cells,
    desired: assetRoleValues(asset, includeSpec, specEdit?.label),
    before: before ? assetRoleValues(before, includeSpec) : undefined,
  });
  if (plan.kind === 'conflict') throw conflictError(plan.role, plan.current);
  if (plan.kind === 'formula') {
    throw new SheetWriteRefused('formula', `${ROLE_LABELS[plan.role]} 칸은 시트 자동 계산(수식)이라 앱에서 못 바꿔요 — 아무것도 안 바꿨어요.`, {
      field: ROLE_LABELS[plan.role],
    });
  }
  if (plan.kind === 'bad_column') {
    throw new Error(`IT재고 시트 ${snap.tab} 탭 머리줄이 이상해요(${ROLE_LABELS[plan.role]} 칸이 다른 칸과 겹침) — 아무것도 안 바꿨어요.`);
  }
  await writeCells(snap, plan.writes);

  // ── 여기부터는 쓰기 성공 뒤 ──
  // 앱 DB 거울 — **쓴 칸만**, 열쇠는 (품목, 시트 줄 번호). 던지지 않음(실패해도 시트 결과는 그대로)
  await noteSheetCellWrites({
    category: found.category,
    sheetRow: snap.rowNumber,
    assetId: snapText(snap, snap.header.assetIdCol),
    writes: plan.writes,
    gubunCode: mirrorGubun(snap, found.category, plan.writes, specEdit?.label),
  });
  const warnings: string[] = [];
  if (plan.formulaSkipped.includes('screen')) {
    warnings.push('화면크기 칸은 시트 자동 계산이라 앱에서 안 바꿔요 — 그 칸만 빼고 저장했어요.');
  }
  const wroteSpec = plan.writes.some((w) => w.role === 'spec');
  if (wroteSpec && specEdit?.touchesGrade && rowIsFrozen(snap)) warnings.push(FROZEN_ROW_WARNING);

  // 위치가 실제로 바뀐 경우만 이동 이력으로 기록합니다 (모델명 등만 고친 편집은 기록 안 함).
  if (plan.writes.some((w) => w.role === 'location')) {
    const oldLocation = snapText(snap, snap.header.locationCol);
    const oldRemark = snapText(snap, snap.header.remarkCol);
    const oldStatus = parseLocationStatus_(oldLocation, found.category, oldRemark).status;
    const newStatus = parseLocationStatus_(asset.location, asset.category, asset.history).status;
    const logged = await logAssetMovement({
      assetNumber: asset.assetId,
      category: asset.category,
      fromLocation: oldLocation || null,
      toLocation: asset.location || null,
      fromStatus: oldStatus,
      toStatus: newStatus,
      memo: '위치 수정',
      what: whatFromSnap(snap, found.category, {
        specLabel: wroteSpec && specEdit ? specEdit.label : undefined,
        model: asset.model,
      }),
    });
    if (!logged) warnings.push('시트는 바뀌었는데 자산 이력(위치 수정)에 못 남겼어요.');
  }

  return {
    written: plan.writes.map((w) => w.role),
    warnings,
    specChange:
      wroteSpec && specEdit
        ? { before: snapText(snap, snap.header.specCodeCol), after: specEdit.label, change: specEdit.change, mode: specEdit.mode }
        : undefined,
  };
}

/**
 * 품목 바꾸기 — 새 탭에 먼저 만들고(createAssetInSheet) 성공한 뒤에만 원래 줄을 지움(지우기 직전 자산번호 다시 확인 — A6).
 * 원래 줄은 통째로 지워지므로 수식·오버홀 펼침·예약 칸도 같이 사라짐(예전과 같음).
 * 사양(PC라벨)은 원래·새 탭이 둘 다 노트북·데스크탑일 때만 옮김(모니터 '삼성 24인치' 같은 글이 노트북 B칸으로 가지 않게).
 */
async function moveRowToCategory(
  found: { category: string; rowNumber: number },
  idKey: string,
  asset: Asset,
  before: Asset | undefined,
): Promise<SheetUpdateOutcome> {
  const carrySpec = PC_CATEGORIES.has(found.category) && PC_CATEGORIES.has(asset.category);
  const snap = await readVerifiedRow(found.category, idKey, found.rowNumber);
  if (before) {
    const c = findMoveConflict({
      cols: writableCols(snap.header, found.category),
      current: snap.cells,
      desired: assetRoleValues(asset, carrySpec),
      before: assetRoleValues(before, carrySpec),
    });
    if (c) throw conflictError(c.role, c.current);
  }
  const oldLocation = snapText(snap, snap.header.locationCol);
  const oldRemark = snapText(snap, snap.header.remarkCol);
  const oldStatus = parseLocationStatus_(oldLocation, found.category, oldRemark).status;

  // 카테고리 변경: 새 시트에 먼저 추가 성공한 뒤에만 기존 행을 지웁니다.
  // 새 줄 자동 계산 칸 붙이기는 실패해도 던지지 않음 → 원래 줄 지우기는 그대로 이어짐, 안내는 warnings 로
  const created = await createAssetInSheet(
    { ...asset, specLabel: carrySpec ? asset.specLabel : '' },
    { fromLocation: oldLocation || null, fromStatus: oldStatus },
  );
  try {
    const again = await readVerifiedRow(found.category, idKey, snap.rowNumber);
    await deleteRowAt(again);
  } catch (err) {
    console.error('[inventory] 품목 바꾸기 — 새 탭엔 만들었는데 원래 줄을 못 지움:', idKey, found.category, '→', asset.category);
    throw new SheetWriteRefused(
      'partial',
      `${asset.category} 탭에 새 줄은 만들었는데 원래 ${found.category} 탭 줄은 못 지웠어요(${sheetFailReason(err)}) — ` +
        `자산번호 ${idKey}가 두 탭에 있어요. 시트에서 원래 ${found.category} 탭 줄을 확인해 지워 주세요.`,
    );
  }
  return { written: [], warnings: created.warnings, moved: true };
}

/**
 * 자산번호가 일치하는 행을 찾아 실제로 삭제합니다. category 는 어느 시트부터 찾을지
 * 힌트일 뿐이며, 없거나 틀려도 나머지 4개 시트를 마저 찾아봅니다.
 * 지우기 전 그 줄을 다시 읽어 자산번호가 대상인지 확인(A7 — 그 읽기로 탭 번호도 받아 예전보다 읽기 1번 적음). 다르면 안 지움.
 */
export async function deleteAssetFromSheet(assetId: string, category?: string): Promise<void> {
  const found = await findAssetAnywhere(assetId, category ?? CATEGORIES[0]);
  if (!found) {
    throw new SheetWriteRefused('not_found', `자산번호 ${assetId}를 ${CATEGORIES.join('/')} 어느 시트에서도 찾지 못했어요.`);
  }

  const snap = await readVerifiedRow(found.category, assetId, found.rowNumber);
  const oldLocation = snapText(snap, snap.header.locationCol);
  const oldRemark = snapText(snap, snap.header.remarkCol);
  const oldStatus = parseLocationStatus_(oldLocation, found.category, oldRemark).status;
  const deletedWhat = whatFromSnap(snap, found.category); // 지우기 전 줄 값(이력용)

  await deleteRowAt(snap);

  await logAssetMovement({
    assetNumber: assetId,
    category: found.category,
    fromLocation: oldLocation || null,
    toLocation: null,
    fromStatus: oldStatus,
    toStatus: '삭제됨',
    memo: '앱에서 삭제됨',
    what: deletedWhat,
  });
}

// ───────── 사양(PC라벨) 바꾸기 — 노트북·데스크탑 B칸 하나만(설계 pc-spec-edit G1·G8·§3-3) ─────────

export type SheetAssetSpec = {
  assetId: string;
  category: '노트북' | '데스크탑';
  /** B칸 보이는 글자 그대로(앞뒤 공백 포함) — 저장할 때 before 로 다시 넘김 */
  label: string;
  /** 구분(A) 글자 */
  gubun: string;
  /** 구분(A)·VGA(C)가 수식인지(false = 굳은 줄 — 사양을 바꿔도 등급이 안 따라옴) */
  autoCalc: boolean;
  /** 오버홀 때 잰 값(읽기만 — O 수식이 펼친 칸, 앱이 못 바꿈) */
  overhaul: { cpu: string; ram: string; ssd: string; hdd: string; gpu: string };
};

function pcCategory(category: string): '노트북' | '데스크탑' | null {
  return category === '노트북' || category === '데스크탑' ? category : null;
}

/**
 * 노트북·데스크탑 탭에서만 자산번호 줄 찾기(힌트 품목 먼저). 같은 번호가 모니터 탭에도 있을 수 있어 다른 탭은 안 봄.
 * 10분 색인에 없으면 1분보다 오래된 탭 색인만 한 번 새로 만들어 다시(사람이 방금 시트에 넣은 줄 — 1분에 탭당 한 번까지).
 */
async function findPcAsset(assetId: string, categoryHint?: string): Promise<{ category: '노트북' | '데스크탑'; rowNumber: number } | null> {
  const hint = pcCategory(categoryHint ?? '');
  const order: ('노트북' | '데스크탑')[] = hint === '데스크탑' ? ['데스크탑', '노트북'] : ['노트북', '데스크탑'];
  for (const maxAge of [CACHE_TTL_MS, CREATE_INDEX_MAX_AGE_MS]) {
    for (const category of order) {
      const rowNumber = rowOf(await getCache(category, maxAge), assetId);
      if (rowNumber) return { category, rowNumber };
    }
  }
  return null;
}

/** 사양 창 열 때 — 지금 시트 값을 새로 읽음(캐시 안 씀). 읽기 1번(줄이 밀렸으면 +3) */
export async function readAssetSpecFromSheet(assetId: string, categoryHint?: string): Promise<SheetAssetSpec> {
  const id = assetId.trim();
  const found = await findPcAsset(id, categoryHint);
  if (!found) throw new SheetWriteRefused('not_found', `노트북·데스크탑 탭에서 자산번호 ${id}를 찾지 못했어요.`);
  const snap = await readVerifiedRow(found.category, id, found.rowNumber);
  const h = snap.header;
  if (h.specCodeCol < 0) throw new Error(`"${snap.tab}" 시트에서 "사양" 머리줄을 찾지 못했어요.`);
  if (snap.cells[h.specCodeCol]?.formula) {
    throw new SheetWriteRefused('formula', '이 줄의 사양 칸은 시트 자동 계산(수식)이라 앱에서 못 바꿔요.', { field: ROLE_LABELS.spec });
  }
  return {
    assetId: snapText(snap, h.assetIdCol),
    category: found.category,
    label: snap.cells[h.specCodeCol]?.text ?? '',
    gubun: snapText(snap, h.gubunCol),
    autoCalc: !rowIsFrozen(snap),
    overhaul: {
      cpu: snapText(snap, h.cpuCol),
      ram: snapText(snap, h.memoryCol),
      ssd: snapText(snap, h.ssdCol),
      hdd: snapText(snap, h.hddCol),
      gpu: snapText(snap, h.gpuCol),
    },
  };
}

export type SheetSpecSaveOutcome = {
  /** 지금 시트에 있는 사양 글자(쓴 값, 또는 이미 같았으면 시트 값) */
  label: string;
  /** 쓰기 전 시트 글자 */
  before: string;
  /** "RAM 16→32" / "사양 글자 고침" */
  change: string;
  mode: 'slots' | 'text';
  /** false = 시트가 이미 새 값이라 안 씀(다시 눌러도 안전) */
  wrote: boolean;
  /** 쓰기 성공 뒤 안내(굳은 줄) */
  warnings: string[];
  /** 그 줄 구분(A) 글자 — 이력에 같이 남김(이미 읽은 snap 값) */
  gubun: string;
};

/**
 * 사양 B칸 하나만 갈아 끼움. before = 화면이 연 때(getAssetSpec) 값, after = 화면이 만든 새 글자.
 * - after 는 planSpecEdit 로 다시 만들어 같아야 함(칸 모드 — 바뀐 자리만 normalizeSlot, 나머지 조각 글자 그대로) / 글자 통째는 60자 이내.
 * - 그 줄을 다시 읽어(읽기 1) 자산번호 확인 → B가 수식이면 거절 → 지금 값 = 새 값이면 안 쓰고 성공 → 지금 값 ≠ before 면 충돌(throw) → B 한 칸 RAW.
 * - 굳은 줄(A·C 수식 아님)에서 CPU·세대·그래픽을 바꿨으면 warnings.
 * - 실패·충돌은 SheetWriteRefused 로 던짐. 이력(it_asset_movements)·색인 무효화는 부른 액션(updateAssetSpec)이 함.
 */
export async function updateAssetSpecInSheet(input: {
  assetId: string;
  category: string;
  before: string;
  after: string;
}): Promise<SheetSpecSaveOutcome> {
  const id = input.assetId.trim();
  const category = pcCategory(input.category);
  if (!category) throw new SheetWriteRefused('invalid', '사양 바꾸기는 노트북·데스크탑만 돼요.');
  const edit = planSpecEdit(input.before, input.after);
  if (!edit.ok) throw new SheetWriteRefused('invalid', edit.error, { field: ROLE_LABELS.spec });
  if (edit.same) throw new SheetWriteRefused('invalid', '바뀐 칸이 없어요.', { field: ROLE_LABELS.spec });

  // 10분 색인에 없으면(사람이 방금 시트에 넣은 줄) 1분보다 오래된 색인일 때만 한 번 새로 만들어 봄
  const rowNumber = rowOf(await getCache(category), id) ?? rowOf(await getCache(category, CREATE_INDEX_MAX_AGE_MS), id);
  if (!rowNumber) throw new SheetWriteRefused('not_found', `${category} 탭에서 자산번호 ${id}를 찾지 못했어요.`);

  // ── 읽기 → 계획 → 쓰기 사이에 다른 await 를 두지 않음(A4) ──
  const snap = await readVerifiedRow(category, id, rowNumber);
  const col = snap.header.specCodeCol;
  if (col < 0) throw new Error(`"${snap.tab}" 시트에서 "사양" 머리줄을 찾지 못했어요.`);
  const plan = planCellWrites({
    cols: { spec: col },
    current: snap.cells,
    desired: { spec: edit.label },
    before: { spec: input.before },
  });
  if (plan.kind === 'conflict') throw conflictError('spec', plan.current);
  if (plan.kind !== 'write') {
    throw new SheetWriteRefused('formula', '이 줄의 사양 칸은 시트 자동 계산(수식)이라 앱에서 못 바꿔요.', { field: ROLE_LABELS.spec });
  }
  const beforeText = snap.cells[col]?.text ?? '';
  if (plan.writes.length === 0) {
    // 시트가 이미 새 값(그 사이 같은 값으로 고쳤거나, 앞서 쓴 저장이 응답만 못 받음) — 쓰지 않고 성공
    return { label: beforeText, before: beforeText, change: edit.change, mode: edit.mode, wrote: false, warnings: [], gubun: snapText(snap, snap.header.gubunCol) };
  }
  await writeCells(snap, plan.writes);

  // 앱 DB 거울 — 사양(B) 한 칸(+ 시트 구분 수식이 다시 낼 값). 던지지 않음
  await noteSheetCellWrites({
    category,
    sheetRow: snap.rowNumber,
    assetId: snapText(snap, snap.header.assetIdCol),
    writes: plan.writes,
    gubunCode: mirrorGubun(snap, category, plan.writes, edit.label),
  });

  const warnings: string[] = [];
  if (edit.touchesGrade && rowIsFrozen(snap)) warnings.push(FROZEN_ROW_WARNING);
  return { label: edit.label, before: beforeText, change: edit.change, mode: edit.mode, wrote: true, warnings, gubun: snapText(snap, snap.header.gubunCol) };
}

// ───────── 예약 칸(예약자·예약일) 읽기·쓰기 — 설계 docs/tasks/2026-12-10-it-stock-reserve.md RS10 · 검사실 C1~C4 ─────────
// 부르는 곳은 lib/stockReserve/apply.ts 하나(영업웹 쓰기 창구·IT 화면 같은 길 — 잠금·판단·기록은 거기서).
// - 읽기(readReservationRow): 색인으로 줄 찾기 → readVerifiedRow(머리줄+그 줄 읽기 1번, 자산번호 확인) → 그 **한 스냅샷**에서 칸 위치·값·수식 여부.
// - 쓰기(writeReservation): 같은 스냅샷만(WeakMap — 다른 데서 만든 줄 정보로는 못 씀). 쓰기 직전 칸 위치를 그 스냅샷 머리줄로 다시 확인(C2).
//   걸기 = ① 예약일 USER_ENTERED(kstTodayYmd() 글자만) ② 예약자 RAW. 풀기 = ① 예약자 '' RAW ② 예약일 '' RAW. 한 칸 범위씩 차례로.
// - 구글 호출은 자동 다시 하기 끔(429 재시도 0) + 6초 시간 제한. 읽기~쓰기 사이에 다른 await 를 두는 건 부른 쪽(apply.ts)도 금지.
// - 오류 문구엔 품목·칸 이름만(자산번호·이름·줄 값 없음).

const RESERVE_BY_HEADER = '예약자';
const RESERVE_DATE_HEADER = '예약일';
/** 예약 칸이 없는 탭(2026-12-10 '전' 검사 실측) — 읽기 전에 거절(C3) */
const NO_RESERVE_CATEGORIES = new Set(['기타주변기기']);
const RESERVE_REQ: SheetReqOpts = { retry: false, timeout: 6_000 };
/** 색인에 없을 때 색인을 새로 만들어 볼 나이 — 영업웹 목록(읽기 창구 60초 재사용)에 막 보인 새 기기가 "없음"으로 오래 남지 않게 */
const RESERVE_INDEX_RETRY_AGE_MS = 15_000;
const RESERVE_NAME_MAX = 50;
const RESERVE_CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** 예약 길이 읽은 줄 하나(쓰기 전 모습). 쓰기는 이 값을 그대로 writeReservation 에 넘겨야 함 */
export type ReservationTarget = {
  readonly category: string;
  readonly rowNumber: number;
  /** 시트 자산번호 칸 글자 */
  readonly assetId: string;
  /** 같은 스냅샷을 목록 읽기와 같은 규칙(mapRowToAsset)으로 — 상태(parseLocationStatus_)·구분·사양 */
  readonly asset: Asset;
  /** 자산 이력 "무엇"(시트 추가 읽기 0) */
  readonly what: AssetWhat;
  /** 예약자·예약일 칸 보이는 글자(앞뒤 공백 뗌) */
  readonly byText: string;
  readonly dateText: string;
  readonly byFormula: boolean;
  readonly dateFormula: boolean;
};

type ReservationInternal = { snap: RowSnapshot; byCol: number; dateCol: number };
const reservationSnaps = new WeakMap<ReservationTarget, ReservationInternal>();

/** 머리줄에서 글자가 정확히 label 인 칸 — 딱 하나일 때만, 아니면 -1 */
function exactHeaderCol(headerTexts: readonly string[], label: string): number {
  let found = -1;
  for (let i = 0; i < headerTexts.length; i++) {
    if (headerTexts[i].trim() !== label) continue;
    if (found >= 0) return -1;
    found = i;
  }
  return found;
}

/**
 * 예약 두 칸 위치(C2) — 머리줄 글자가 trim 뒤 정확히 '예약자'·'예약일'(includes 아님), 한 칸씩, 서로 다름,
 * 목록 읽기(findIncludes — mapRowToAsset·영업웹 읽기 창구)가 보는 칸과 같음, 다른 금지 칸·앱이 쓰는 칸과 안 겹침. 하나라도 어긋나면 null.
 */
function reservationCols(snap: RowSnapshot): { byCol: number; dateCol: number } | null {
  const byCol = exactHeaderCol(snap.headerTexts, RESERVE_BY_HEADER);
  const dateCol = exactHeaderCol(snap.headerTexts, RESERVE_DATE_HEADER);
  if (byCol < 0 || dateCol < 0 || byCol === dateCol) return null;
  if (snap.header.reserverCol !== byCol || snap.header.reserveDateCol !== dateCol) return null;
  // forbiddenCols 는 예약 두 칸 자기 자리도 넣음 → 그 자리를 한 번씩만 빼고 남은 금지 칸(오버홀 펼침 포함)·허용 칸과 겹치면 안 됨
  const others = forbiddenCols(snap.header, snap.category);
  for (const own of [snap.header.reserverCol, snap.header.reserveDateCol]) {
    const i = others.indexOf(own);
    if (i >= 0) others.splice(i, 1);
  }
  for (const c of Object.values(writableCols(snap.header, snap.category))) if (typeof c === 'number' && c >= 0) others.push(c);
  if (others.includes(byCol) || others.includes(dateCol)) return null;
  return { byCol, dateCol };
}

/** 예약 칸 쓰기가 구글 쪽에서 실패함. completed = 이 오류 전에 끝난 쓰기 수(0·1) — 순서상 "예약 상태"를 아는 데 씀 */
export class ReservationWriteError extends Error {
  readonly completed: number;
  /** 구글 HTTP 상태(응답이 없었으면 null = 시간 초과·끊김) */
  readonly status: number | null;
  /** 읽기·쓰기 한도(429·quota) */
  readonly quota: boolean;
  /** 걸기면 쓰려던 예약일(한국 날짜 글자) — 결과를 모를 때 표식에 같은 날짜를 남기려고 */
  readonly date: string | null;
  constructor(completed: number, err: unknown, date: string | null) {
    const plain = plainSheetError(err) as Error & { status?: unknown };
    super('IT재고 시트 예약 칸 쓰기가 실패했어요.');
    this.name = 'ReservationWriteError';
    this.completed = completed;
    this.status = typeof plain.status === 'number' ? plain.status : null;
    this.quota = this.status === 429 || /quota|rate ?limit/i.test(plain.message);
    this.date = date;
  }
}

export function isReservationWriteError(err: unknown): err is ReservationWriteError {
  return err instanceof ReservationWriteError || (err instanceof Error && err.name === 'ReservationWriteError' && 'completed' in err);
}

/**
 * 예약 길의 줄 읽기 — 품목 탭 하나만(C3: 기타주변기기는 읽기 전에 거절).
 * 색인에 없으면, 색인이 15초 넘었을 때만 한 번 새로 만들어(읽기 2) 다시 찾음(방금 시트에 넣은 기기를 "없음"으로 보지 않게).
 * 던지는 것: SheetWriteRefused — not_found(그 탭에 없음) · row_moved(줄 위치가 바뀜) · invalid(field 'category' = 예약 칸 없는 품목,
 *   '예약 칸' = 머리줄 이상) / 그 밖 = 구글 오류(plainSheetError — status 만 남김).
 */
export async function readReservationRow(category: string, assetId: string): Promise<ReservationTarget> {
  if (NO_RESERVE_CATEGORIES.has(category)) {
    throw new SheetWriteRefused('invalid', `${category} 탭에는 예약 칸이 없어요.`, { field: 'category' });
  }
  const key = assetId.trim();
  if (!key) throw new SheetWriteRefused('invalid', '자산번호가 비었어요.', { field: 'assetId' });
  try {
    let cache = await getCache(category, CACHE_TTL_MS, RESERVE_REQ);
    let row = rowOf(cache, key);
    if (!row && Date.now() - cache.builtAt > RESERVE_INDEX_RETRY_AGE_MS) {
      cacheByCategory.delete(category);
      cache = await getCache(category, CACHE_TTL_MS, RESERVE_REQ);
      row = rowOf(cache, key);
    }
    if (!row) throw new SheetWriteRefused('not_found', `IT재고 시트 ${category} 탭에서 그 자산번호를 못 찾았어요.`);

    const snap = await readVerifiedRow(category, key, row, RESERVE_REQ);
    const cols = reservationCols(snap);
    if (!cols) {
      throw new SheetWriteRefused('invalid', `IT재고 시트 ${category} 탭 머리줄에서 예약 칸(예약자·예약일)을 정확히 찾지 못했어요.`, {
        field: '예약 칸',
      });
    }
    const target: ReservationTarget = {
      category,
      rowNumber: snap.rowNumber,
      assetId: snapText(snap, snap.header.assetIdCol),
      asset: mapRowToAsset(
        snap.cells.map((c) => c.text),
        snap.header,
        category,
      ),
      what: whatFromSnap(snap, category),
      byText: snapText(snap, cols.byCol),
      dateText: snapText(snap, cols.dateCol),
      byFormula: snap.cells[cols.byCol]?.formula ?? false,
      dateFormula: snap.cells[cols.dateCol]?.formula ?? false,
    };
    reservationSnaps.set(target, { snap, byCol: cols.byCol, dateCol: cols.dateCol });
    return target;
  } catch (err) {
    throw plainSheetError(err);
  }
}

/** 예약 칸만 바꾼 뒤의 모습(쓰기 응답용 — 시트를 다시 읽지 않음). 다른 칸은 읽은 그대로 */
export function reservationAssetAfter(target: ReservationTarget, after: { by: string; date: string }): Asset {
  const inner = reservationSnaps.get(target);
  if (!inner) return target.asset;
  const texts = inner.snap.cells.map((c) => c.text);
  const width = Math.max(texts.length, inner.byCol + 1, inner.dateCol + 1);
  while (texts.length < width) texts.push('');
  texts[inner.byCol] = after.by;
  texts[inner.dateCol] = after.date;
  return mapRowToAsset(texts, inner.snap.header, target.category);
}

export type ReservationWriteOp = { kind: 'set'; by: string } | { kind: 'clear'; dateOnly: boolean };

async function putReservationCell(snap: RowSnapshot, col: number, value: string, mode: 'RAW' | 'USER_ENTERED'): Promise<void> {
  await getSheetsClient().spreadsheets.values.batchUpdate(
    {
      spreadsheetId: requireSheetId(),
      requestBody: {
        valueInputOption: mode,
        data: [{ range: `${quoteTab(snap.tab)}!${columnLetter(col)}${snap.rowNumber}`, values: [[value]] }],
      },
    },
    RESERVE_REQ,
  );
}

/**
 * 예약 칸 쓰기 — readReservationRow 가 돌려준 줄로만(C1). 걸면 쓴 한국 날짜(kstTodayYmd) 글자를 돌려줌(표식 reserved_on 에 그대로).
 * 쓰기 전에 아무것도 안 쓰고 멈추는 것(SheetWriteRefused): 칸 위치가 머리줄과 다름(invalid) · 예약 칸 수식(formula) ·
 *   걸기인데 예약자 칸이 이미 차 있음(conflict — 남의 예약을 덮지 않음) · 날짜만 정리인데 예약자가 있음(conflict).
 * 쓰다가 구글 실패 = ReservationWriteError(completed 0·1). 다시 하지 않음.
 */
export async function writeReservation(target: ReservationTarget, op: ReservationWriteOp): Promise<{ date: string | null }> {
  const inner = reservationSnaps.get(target);
  if (!inner) throw new Error('예약 칸 쓰기는 readReservationRow 가 방금 읽은 줄로만 해요.');
  const { snap } = inner;
  const cols = reservationCols(snap);
  if (!cols || cols.byCol !== inner.byCol || cols.dateCol !== inner.dateCol) {
    throw new SheetWriteRefused('invalid', `IT재고 시트 ${target.category} 탭 예약 칸 위치를 확인하지 못해 아무것도 안 썼어요.`, {
      field: '예약 칸',
    });
  }
  const { byCol, dateCol } = cols;
  if ((snap.cells[byCol]?.formula ?? false) || (snap.cells[dateCol]?.formula ?? false)) {
    throw new SheetWriteRefused('formula', '예약 칸이 시트 자동 계산(수식)이라 앱에서 못 써요 — 아무것도 안 썼어요.', { field: '예약 칸' });
  }
  const curBy = snapText(snap, byCol);

  let date: string | null = null;
  let steps: { col: number; value: string; mode: 'RAW' | 'USER_ENTERED' }[];
  if (op.kind === 'set') {
    if (curBy) throw new SheetWriteRefused('conflict', '이미 예약자가 있어 덮어쓰지 않았어요.', { field: RESERVE_BY_HEADER });
    const by = String(op.by ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
    if (!by || by.length > RESERVE_NAME_MAX || RESERVE_CONTROL.test(op.by)) {
      throw new SheetWriteRefused('invalid', '예약자 이름이 비었거나 너무 길어요.', { field: RESERVE_BY_HEADER });
    }
    date = kstTodayYmd();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new SheetWriteRefused('invalid', '오늘 날짜를 만들지 못했어요.', { field: RESERVE_DATE_HEADER });
    steps = [
      { col: dateCol, value: date, mode: 'USER_ENTERED' },
      { col: byCol, value: by, mode: 'RAW' },
    ];
  } else if (op.dateOnly) {
    if (curBy) throw new SheetWriteRefused('conflict', '예약자가 있어 날짜만 지우지 않았어요.', { field: RESERVE_BY_HEADER });
    steps = [{ col: dateCol, value: '', mode: 'RAW' }];
  } else {
    steps = [
      { col: byCol, value: '', mode: 'RAW' },
      { col: dateCol, value: '', mode: 'RAW' },
    ];
  }

  for (let i = 0; i < steps.length; i++) {
    try {
      await putReservationCell(snap, steps[i].col, steps[i].value, steps[i].mode);
    } catch (err) {
      throw new ReservationWriteError(i, err, date);
    }
  }
  // 앱 DB 거울 — 두 칸을 **다 쓴 뒤**에만(반쯤 썼으면 안 적음, 다음 담기가 맞춤).
  // 읽기~쓰기 사이(C1)가 아니라 **쓰기가 끝난 뒤**라 예약 길의 틈을 넓히지 않음. 던지지 않음
  await noteReservationWritten({
    category: target.category,
    sheetRow: snap.rowNumber,
    assetId: snapText(snap, snap.header.assetIdCol),
    by: steps.find((s) => s.col === byCol)?.value ?? '',
    date: op.kind === 'set' ? (date ?? '') : '',
  });
  return { date };
}

// ───────── 자산번호 칸(자산번호·비고) 읽기·쓰기 — 설계 docs/tasks/2026-12-17-asset-id-change.md A1~A6 · 검사실 1~4 ─────────
// 부르는 곳은 lib/inventory/assetIdChange.ts 하나(잠금·기록 표·자산 이력·따라 옮기기는 거기서).
// ★ **이 길만 자산번호(M) 칸을 씁니다.** forbiddenCols·assertWritable·writeCells·planCellWrites·updateAssetInSheet·createAssetInSheet 는
//   그대로 자산번호를 금지 칸으로 둡니다(A1) — 일반 수정 길을 느슨하게 만들면 **모든 저장이 자산번호를 쓸 수 있게** 됩니다.
//   방식은 예약 칸(readReservationRow·writeReservation·reservationCols)과 같은 모양: 금지 칸에서 자기 자리만 한 번 빼고,
//   다른 금지 칸(오버홀 펼침 등)·다른 허용 칸과 안 겹치는지 보고, 그 **한 스냅샷**으로만 씀(WeakMap).
// - 읽기(readAssetIdRow): **readVerifiedRow 를 쓰지 않음.** 그 함수는 줄이 안 맞으면 색인을 새로 만들어 rowOf(옛 번호)로
//   **같은 번호의 다른 줄**을 찾습니다 — 이 기능이 고치려는 것이 바로 중복 번호라 엉뚱한 줄에 쓰게 됩니다.
//   그래서 readRowSnapshot(품목, 줄 번호)을 **직접 한 번**만 부르고, 색인은 아예 안 봅니다.
//   자산번호·시리얼·모델명이 화면이 본 값과 같은지는 **부른 쪽**이 이 한 스냅샷의 글자로 봅니다(A3 — 다르면 색인 재시도 없이 거절).
// - 쓰기(writeAssetIdCells): **비고(F) 먼저 → 자산번호(M) 나중.** 중간에 끊겨도 번호는 안 바뀐 채 꼬리만 남아 다시 할 수 있고,
//   꼬리는 planHistoryWithOldId 의 historyHasTail 판정으로 두 번 안 붙습니다. 한 칸 범위씩 RAW, 자동 다시 하기 0.
//   429(한도)·그 밖 4xx = **확실히 안 씀**(failed) · 응답 없음·5xx·시간 초과 = **모름**(unknown) — 부른 쪽이 기록 state 로 적음.
// - 쓰기를 한 번이라도 보냈으면 그 품목 10분 색인을 버림(옛 번호 → 그 줄이 색인에 남지 않게). forgetAssetBriefs 는 부른 쪽.
// - 오류 문구엔 품목·칸 이름만(자산번호·모델·시리얼·비고 없음 — A18).

const ASSET_ID_HEADER = '자산번호';
const ASSET_ID_REQ: SheetReqOpts = { retry: false, timeout: 6_000 };
/** 칸에 넣을 수 있는 길이 — **마지막 방어**. 진짜 번호 꼴 검사는 lib/inventory/assetIdRules.ts checkNewAssetId(부르는 쪽) */
const ASSET_ID_CELL_MAX = 30;
const ASSET_ID_CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
/** 비고 칸 길이 — 시트 한 칸 한도(5만 자)보다 넉넉히 앞에서 멈춤 */
const ASSET_ID_REMARK_MAX = 20_000;

/** 자산번호 바꾸기 길이 읽은 줄 하나(쓰기 전 모습). 쓰기는 이 값을 그대로 writeAssetIdCells 에 넘겨야 함 */
export type AssetIdTarget = {
  readonly category: string;
  readonly rowNumber: number;
  /** 시트 자산번호 칸 글자(앞뒤 공백 뗌) — 부른 쪽이 화면이 본 옛 번호와 견줌(A3) */
  readonly assetId: string;
  readonly serialNo: string;
  readonly model: string;
  /** 비고 칸 글자 — 꼬리 `구번호 …` 계획의 재료(planHistoryWithOldId) */
  readonly history: string;
  readonly assetIdFormula: boolean;
  readonly remarkFormula: boolean;
};

type AssetIdInternal = { snap: RowSnapshot; idCol: number; remarkCol: number };
const assetIdSnaps = new WeakMap<AssetIdTarget, AssetIdInternal>();

/**
 * 자산번호·비고 두 칸 위치 — 머리줄 글자가 trim 뒤 **정확히 '자산번호'인 칸이 딱 하나**이고 목록 읽기가 보는 칸(header.assetIdCol)과 같음,
 * 비고는 허용 칸 writableCols().remark 이고 header.remarkCol 과 같음, 둘이 서로 다름,
 * 남은 금지 칸(오버홀 펼침·예약·수식 칸 …)·다른 허용 칸과 안 겹침. 하나라도 어긋나면 null(아무것도 안 씀).
 */
function assetIdCols(snap: RowSnapshot): { idCol: number; remarkCol: number } | null {
  const idCol = exactHeaderCol(snap.headerTexts, ASSET_ID_HEADER);
  if (idCol < 0 || snap.header.assetIdCol !== idCol) return null;
  const allowed = writableCols(snap.header, snap.category);
  const remarkCol = allowed.remark;
  if (typeof remarkCol !== 'number' || remarkCol < 0 || snap.header.remarkCol !== remarkCol) return null;
  if (idCol === remarkCol) return null;
  // forbiddenCols 는 자산번호 자기 자리도 넣음 → 그 자리를 한 번만 빼고, 남은 금지 칸과 겹치면 안 됨
  const others = forbiddenCols(snap.header, snap.category);
  const own = others.indexOf(snap.header.assetIdCol);
  if (own >= 0) others.splice(own, 1);
  // 허용 칸도 비고 자기 자리만 한 번 빼고 전부 "겹치면 안 되는 칸"(머리줄이 이상해 비고가 모델명 칸이면 거절)
  const otherAllowed = Object.values(allowed).filter((c): c is number => typeof c === 'number' && c >= 0);
  const ownRemark = otherAllowed.indexOf(snap.header.remarkCol);
  if (ownRemark >= 0) otherAllowed.splice(ownRemark, 1);
  others.push(...otherAllowed);
  if (others.includes(idCol) || others.includes(remarkCol)) return null;
  return { idCol, remarkCol };
}

/**
 * 자산번호 바꾸기 길의 줄 읽기 — **줄 번호로만**(자산번호로 줄을 찾지 않음 — 중복 번호 때문에 A3).
 * 읽기 1번(readRowSnapshot = 머리줄 + 그 줄), 색인은 안 보고 안 고침.
 * 던지는 것: SheetWriteRefused invalid(머리줄에서 자산번호·비고 칸을 정확히 못 찾음) / 그 밖 = 구글 오류(plainSheetError — status 만).
 */
export async function readAssetIdRow(category: string, rowNumber: number): Promise<AssetIdTarget> {
  try {
    const snap = await readRowSnapshot(category, rowNumber, ASSET_ID_REQ);
    const cols = assetIdCols(snap);
    if (!cols) {
      throw new SheetWriteRefused(
        'invalid',
        `IT재고 시트 ${category} 탭 머리줄에서 자산번호·비고 칸을 정확히 찾지 못했어요 — 아무것도 안 썼어요.`,
        { field: ASSET_ID_HEADER },
      );
    }
    const target: AssetIdTarget = {
      category,
      rowNumber: snap.rowNumber,
      assetId: snapText(snap, cols.idCol),
      serialNo: snapText(snap, snap.header.serialCol),
      model: snapText(snap, snap.header.modelCol),
      history: snapText(snap, cols.remarkCol),
      assetIdFormula: snap.cells[cols.idCol]?.formula ?? false,
      remarkFormula: snap.cells[cols.remarkCol]?.formula ?? false,
    };
    assetIdSnaps.set(target, { snap, idCol: cols.idCol, remarkCol: cols.remarkCol });
    return target;
  } catch (err) {
    throw plainSheetError(err);
  }
}

/** 자산번호 쓰기 결과 — 구글 쪽 실패는 던지지 않고 이 값으로(부른 쪽이 기록 표 state 에 그대로 적음) */
export type AssetIdWriteResult =
  | { ok: true; wroteHistory: boolean }
  | {
      ok: false;
      /** failed = 자산번호를 **확실히 안 씀**(429·그 밖 4xx·비고에서 먼저 멈춤) · unknown = 썼는지 모름(5xx·끊김·시간 초과) */
      state: 'failed' | 'unknown';
      /** 이 실패 전에 끝난 쓰기 수(0·1) */
      wrote: number;
      status: number | null;
      quota: boolean;
    };

/**
 * 자산번호(M)·비고(F) 두 칸 쓰기 — readAssetIdRow 가 돌려준 줄로만.
 * 쓰기 전에 **아무것도 안 쓰고 멈추는 것**(SheetWriteRefused): 칸 위치가 그 스냅샷 머리줄과 다름(invalid) ·
 *   두 칸 중 하나라도 수식(formula) · 새 번호가 비었거나 길거나 제어 문자·'='로 시작(invalid) · 지금 번호와 같음(invalid) ·
 *   비고가 너무 긺(invalid).
 * next.history 가 null 이면 비고를 안 씀(꼬리를 못 붙이거나 이미 있음 — A6).
 */
export async function writeAssetIdCells(
  target: AssetIdTarget,
  next: { newAssetId: string; history: string | null },
): Promise<AssetIdWriteResult> {
  const inner = assetIdSnaps.get(target);
  if (!inner) throw new Error('자산번호 칸 쓰기는 readAssetIdRow 가 방금 읽은 줄로만 해요.');
  const { snap } = inner;
  const cols = assetIdCols(snap);
  if (!cols || cols.idCol !== inner.idCol || cols.remarkCol !== inner.remarkCol) {
    throw new SheetWriteRefused('invalid', `IT재고 시트 ${target.category} 탭 자산번호 칸 위치를 확인하지 못해 아무것도 안 썼어요.`, {
      field: ASSET_ID_HEADER,
    });
  }
  const { idCol, remarkCol } = cols;
  if ((snap.cells[idCol]?.formula ?? false) || (snap.cells[remarkCol]?.formula ?? false)) {
    throw new SheetWriteRefused('formula', '자산번호·비고 칸이 시트 자동 계산(수식)이라 앱에서 못 써요 — 아무것도 안 썼어요.', {
      field: ASSET_ID_HEADER,
    });
  }
  const id = String(next.newAssetId ?? '').trim();
  if (!id || id.length > ASSET_ID_CELL_MAX || ASSET_ID_CONTROL.test(next.newAssetId ?? '') || id.startsWith('=')) {
    throw new SheetWriteRefused('invalid', '새 자산번호가 비었거나 시트 칸에 넣을 수 없는 글자예요 — 아무것도 안 썼어요.', {
      field: ASSET_ID_HEADER,
    });
  }
  const curId = snapText(snap, idCol);
  if (curId.toUpperCase() === id.toUpperCase()) {
    throw new SheetWriteRefused('invalid', '지금 자산번호와 같아 아무것도 안 썼어요.', { field: ASSET_ID_HEADER });
  }
  const curHistory = snapText(snap, remarkCol);
  const history = next.history === null ? null : String(next.history);
  if (history !== null && history.length > ASSET_ID_REMARK_MAX) {
    throw new SheetWriteRefused('invalid', '비고가 너무 길어 아무것도 안 썼어요.', { field: ROLE_LABELS.remark });
  }

  // 비고 먼저 → 자산번호 나중(끊겨도 번호는 그대로 — 다시 하면 꼬리는 historyHasTail 로 두 번 안 붙음)
  const steps: { col: number; value: string }[] = [];
  if (history !== null && history !== curHistory) steps.push({ col: remarkCol, value: history });
  steps.push({ col: idCol, value: id });

  let sent = 0;
  try {
    for (let i = 0; i < steps.length; i++) {
      try {
        await getSheetsClient().spreadsheets.values.batchUpdate(
          {
            spreadsheetId: requireSheetId(),
            requestBody: {
              valueInputOption: 'RAW',
              data: [{ range: `${quoteTab(snap.tab)}!${columnLetter(steps[i].col)}${snap.rowNumber}`, values: [[steps[i].value]] }],
            },
          },
          ASSET_ID_REQ,
        );
        sent += 1;
      } catch (err) {
        const plain = plainSheetError(err) as Error & { status?: unknown };
        const status = typeof plain.status === 'number' ? plain.status : null;
        const quota = status === 429 || /quota|rate ?limit/i.test(plain.message);
        const onAssetId = steps[i].col === idCol;
        // 자산번호 요청을 보내기 전에 멈췄거나(비고에서 실패) 확실한 거절(4xx)이면 번호는 **안 바뀜**
        const sure = !onAssetId || quota || (status !== null && status >= 400 && status < 500);
        console.error(
          `[asset-id-change] sheet write code=${sure ? 'failed' : 'unknown'} category=${target.category} row=${target.rowNumber} status=${status ?? '-'} sent=${sent}`,
        );
        return { ok: false, state: sure ? 'failed' : 'unknown', wrote: sent, status, quota };
      }
    }
    // 앱 DB 거울 — 두 칸을 **다 쓴 뒤**에만(중간에 멈췄으면 위에서 이미 돌아감). 던지지 않음
    await noteAssetIdWritten({
      category: target.category,
      sheetRow: snap.rowNumber,
      oldAssetId: curId,
      newAssetId: id,
      history: steps.length > 1 ? history : null,
    });
    return { ok: true, wroteHistory: steps.length > 1 };
  } finally {
    // 쓰기를 한 번이라도 보냈으면 옛 번호 → 그 줄 색인이 틀림(결과를 모를 때도) — 그 품목 10분 색인만 버림.
    // 보내기 전 거절(위 SheetWriteRefused)은 여기까지 오지 않음. forgetAssetBriefs 는 부른 쪽(assetIdChange.ts).
    cacheByCategory.delete(target.category);
  }
}

// ───────── 앱이 방금 만든 새 줄에 시트 수식 넣기 — 설계 docs/tasks/2026-12-03-receiving-gubun-stats.md F1~F10 · 연동 규칙 기준 1~9 ─────────
// 방법(11-30 되살리기와 같음): 같은 탭 본보기 줄의 자동 계산 칸을 **칸마다** spreadsheets.batchUpdate copyPaste(PASTE_FORMULA, 1칸 → 1칸).
// 수식 글자를 앱이 만들지 않음(행 번호 맞추기는 시트가 함) · values.update/batchUpdate 로 수식 칸에 쓰지 않음.
// 어느 칸을 붙일지는 순수 함수 formulaFill.ts planFormulaFill 한 곳(자동 칸 목록 AUTO_ROLES 도 거기만 — forbiddenCols 와 섞지 않음).
// 읽기: 탭마다 spreadsheets.get 1번(머리줄 + 새 줄 위 10줄·아래 5줄, 탭 번호 gid 같이) · 쓰기: 탭마다 batchUpdate 1번.
// 실패(읽기·붙이기·429·권한·끊김)는 던지지 않고 warnings — 429 다시 하지 않음. 로그·warnings 엔 탭·칸 이름·자산번호·HTTP 상태만(줄 값 없음).

const FILL_ABOVE = 10;
const FILL_BELOW = 5;
const FILL_MAX_TARGETS = 200;

/** 새 줄 주변을 한 번 읽은 결과 — 머리줄·탭 번호(gid)·줄들(창 안의 모든 줄, 빈 줄은 cells []) */
type FillArea = { tab: string; header: HeaderMap; sheetGid: number; rows: { rowNumber: number; cells: RowCell[] }[] };

/** 머리줄(역할) → formulaFill 의 칸 위치. 값 칸(앱이 값을 쓰는 칸·예약 칸)은 자동 칸과 겹치면 안 붙이도록 같이 넘김 */
function fillHeaderRoles(header: HeaderMap, category: string): HeaderRoles {
  const pc = PC_CATEGORIES.has(category);
  return {
    assetIdCol: header.assetIdCol,
    auto: {
      gubun: header.gubunCol,
      vga: header.vgaCol,
      screen: header.screenCol,
      spec: pc ? -1 : header.specCodeCol, // PC 의 B 사양은 값 칸(사람이 적음) — 자동 칸 아님
      item: header.itemCol,
      client: header.clientNameCol,
      endDate: header.endDateCol,
      overhaul: header.overhaulDateCol,
      usage: header.usageClassCol,
    },
    valueCols: [
      header.assetIdCol,
      header.modelCol,
      header.brandCol,
      header.locationCol,
      header.serialCol,
      header.remarkCol,
      ...(pc ? [header.specCodeCol] : []),
      header.reserverCol,
      header.reserveDateCol,
    ],
  };
}

/** 줄 번호마다 [r−10, r+5] 창 — 겹치거나 붙은 창은 합침(한 번 읽기에 여러 범위) */
function fillWindows(rowNumbers: readonly number[]): { start: number; end: number }[] {
  const sorted = [...new Set(rowNumbers)].filter((n) => Number.isInteger(n) && n >= 2).sort((a, b) => a - b);
  const out: { start: number; end: number }[] = [];
  for (const r of sorted) {
    const start = Math.max(2, r - FILL_ABOVE);
    const end = r + FILL_BELOW;
    const last = out[out.length - 1];
    if (last && start <= last.end + 1) last.end = Math.max(last.end, end);
    else out.push({ start, end });
  }
  return out;
}

/**
 * 머리줄 + 창들을 **읽기 한 번**(spreadsheets.get, includeGridData, fields 좁게) — 보이는 글자·수식 여부·탭 번호(gid, 첫 탭 0 포함).
 * 탭 목록을 따로 읽지 않음. 창 끝이 시트 끝을 넘어도 시트가 잘라 줌(창 시작은 늘 새 줄 이하).
 */
async function readFillArea(category: string, rowNumbers: readonly number[]): Promise<FillArea> {
  const tab = requireTab(category);
  const windows = fillWindows(rowNumbers);
  let res: { data: sheets_v4.Schema$Spreadsheet };
  try {
    res = await getSheetsClient().spreadsheets.get({
      spreadsheetId: requireSheetId(),
      ranges: [`${quoteTab(tab)}!1:1`, ...windows.map((w) => `${quoteTab(tab)}!${w.start}:${w.end}`)],
      includeGridData: true,
      fields: 'sheets(properties(sheetId,title),data(startRow,rowData(values(formattedValue,userEnteredValue(formulaValue)))))',
    });
  } catch (err) {
    throw plainSheetError(err);
  }
  const sheet = (res.data.sheets ?? []).find((s) => s.properties?.title === tab);
  if (!sheet) throw new Error(`"${tab}" 시트를 찾지 못했어요.`);
  const grids = sheet.data ?? [];
  // startRow 가 0 이면 응답에서 빠짐(기본값). 창은 2행부터라 startRow 0 = 머리줄
  const headerTexts = gridCells(grids.find((g) => (g.startRow ?? 0) === 0)).map((c) => c.text);
  while (headerTexts.length > 0 && headerTexts[headerTexts.length - 1] === '') headerTexts.pop();
  const header = buildHeaderMap(tab, headerTexts);
  const rows: FillArea['rows'] = [];
  for (const w of windows) {
    const data = grids.find((g) => (g.startRow ?? 0) === w.start - 1)?.rowData ?? [];
    for (let n = w.start; n <= w.end; n++) {
      const values = data[n - w.start]?.values ?? [];
      rows.push({
        rowNumber: n,
        cells: values.map((v) => ({ text: String(v?.formattedValue ?? ''), formula: Boolean(v?.userEnteredValue?.formulaValue) })),
      });
    }
  }
  // 첫 탭의 sheetId 0 은 응답에서 빠질 수 있음 — 제목이 맞는 탭이므로 없으면 0
  return { tab, header, sheetGid: sheet.properties?.sheetId ?? 0, rows };
}

function fillIdsText(ids: readonly string[]): string {
  return ids.length <= 5 ? ids.join(', ') : `${ids.slice(0, 5).join(', ')} 외 ${ids.length - 5}대`;
}

/** 쉬운 말 경고(줄 값 없음 — 탭·자산번호·칸 이름만) */
function fillWarning(category: string, tab: string, ids: readonly string[], reason: FillSkipReason | 'failed', why?: string): string {
  const what = category === '모니터' ? '화면크기·업체명 등' : '구분·업체명 등';
  const head = `IT재고 ${tab} 탭 새 줄(${fillIdsText(ids)})`;
  const drag = '시트에서 위 줄 수식을 끌어 내려 주세요.';
  switch (reason) {
    case 'asset_mismatch':
    case 'bad_row':
      return `${head} 위치를 확인하지 못해 자동 계산 칸(${what})을 안 채웠어요 — ${drag}`;
    case 'no_template':
      return `${head} 주변에 본보기 줄(자동 계산 칸이 다 있는 줄)이 없어 자동 계산 칸(${what})을 안 채웠어요 — ${drag}`;
    case 'not_new_row':
      return `${head}에 이미 일부 자동 계산 칸이 있어 손대지 않았어요 — 시트에서 빈 자동 계산 칸(${what})을 확인해 주세요.`;
    case 'nothing_blank':
      return `${head}의 자동 계산 칸(${what})에 값이 들어 있어 수식을 안 넣었어요 — 시트에서 확인해 주세요.`;
    case 'overhaul_spill_busy':
      return `${head}의 ${AUTO_ROLE_LABELS.overhaul} 칸은 오른쪽 칸(오버홀 상세 자리)이 비어 있지 않아 안 넣었어요 — 시트에서 확인해 주세요.`;
    case 'bad_header':
      return `${head} — 시트 머리줄이 예상과 달라 자동 계산 칸(${what})을 안 채웠어요. 시트 머리줄을 확인해 주세요.`;
    default:
      return `${head}은 만들었는데 자동 계산 칸(${what})을 못 채웠어요${why ? `(${why})` : ''} — ${drag}`;
  }
}

/**
 * 새 줄 자동 계산 칸 붙이기 — **던지지 않음**(모든 실패는 warnings).
 * reindex=false(inline — createAssetInSheet 가 append 응답 줄 번호로 바로): 읽기 1·쓰기 1, 줄이 다르면 안 붙이고 경고.
 * reindex=true(defer 모음 — fillAutoFormulas): 줄 번호 = 힌트 → 없으면 10분 색인(읽기 0) → 그래도 없거나 읽은 줄 자산번호가 다르면
 *   그 탭 색인을 **최대 1번** 새로 만들어(읽기 2) 다시 읽음(읽기 1). 그래도 다르면 안 붙임. 쓰기는 탭마다 1번.
 */
async function fillNewRows(
  category: string,
  targets: readonly { assetId: string; rowHint?: number }[],
  opts: { reindex: boolean },
): Promise<{ filled: string[]; warnings: string[] }> {
  if (!isFormulaCategory(category)) return { filled: [], warnings: [] }; // 빔·기타주변기기 = 수식 0
  const list: { assetId: string; row: number | null }[] = [];
  const seen = new Set<string>();
  for (const t of targets.slice(0, FILL_MAX_TARGETS)) {
    const id = typeof t?.assetId === 'string' ? t.assetId.trim() : '';
    if (!id || id.length > 40 || seen.has(id.toUpperCase())) continue;
    seen.add(id.toUpperCase());
    const hint = typeof t.rowHint === 'number' && Number.isInteger(t.rowHint) && t.rowHint >= 2 ? t.rowHint : null;
    list.push({ assetId: id, row: hint });
  }
  if (list.length === 0) return { filled: [], warnings: [] };
  const tab = CATEGORY_TABS[category] ?? category;
  const allIds = list.map((t) => t.assetId);
  const overflow =
    targets.length > FILL_MAX_TARGETS
      ? [`IT재고 ${tab} 탭 새 줄이 ${FILL_MAX_TARGETS}대를 넘어 앞 ${FILL_MAX_TARGETS}대만 자동 계산 칸을 채웠어요 — 나머지는 시트에서 위 줄 수식을 끌어 내려 주세요.`]
      : [];

  try {
    let reindexed = false;
    const reindex = async () => {
      reindexed = true;
      cacheByCategory.delete(category);
      const fresh = await getCache(category);
      for (const t of list) t.row = rowOf(fresh, t.assetId) ?? null;
    };

    // 힌트 없는 대상 — 이미 있는 10분 색인에서(읽기 0, 맞는지는 아래 읽기에서 자산번호로 확인)
    const cached = cacheByCategory.get(category);
    if (cached) for (const t of list) if (t.row === null) t.row = rowOf(cached, t.assetId) ?? null;
    if (opts.reindex && list.some((t) => t.row === null)) await reindex();

    const planNow = async () => {
      const withRow = list.filter((t): t is { assetId: string; row: number } => t.row !== null);
      if (withRow.length === 0) return null;
      const area = await readFillArea(category, withRow.map((t) => t.row));
      const plan = planFormulaFill({
        category,
        header: fillHeaderRoles(area.header, category),
        rows: area.rows,
        targets: withRow.map((t) => ({ assetId: t.assetId, rowNumber: t.row })),
      });
      return { area, plan };
    };

    let step = await planNow();
    if (opts.reindex && !reindexed && step?.plan.skipped.some((s) => s.reason === 'asset_mismatch')) {
      // 줄이 밀림(같은 때 입고완료한 다른 줄·사람이 끼운 줄) — 색인 1번 새로 → 줄이 바뀐 게 있으면 전부 다시 읽고 다시 계획(읽기→쓰기 사이를 짧게)
      const before = list.map((t) => t.row);
      await reindex();
      if (list.some((t, i) => t.row !== before[i])) step = await planNow();
    }

    const warnings: string[] = [...overflow];
    const byReason = new Map<FillSkipReason, string[]>();
    const add = (reason: FillSkipReason, id: string) => {
      const arr = byReason.get(reason) ?? [];
      if (!arr.includes(id)) arr.push(id);
      byReason.set(reason, arr);
    };
    for (const t of list) if (t.row === null) add('asset_mismatch', t.assetId); // 색인에서도 못 찾음
    for (const s of step?.plan.skipped ?? []) if (s.reason !== 'already') add(s.reason, s.assetId);

    const filled: string[] = [];
    const copies = step?.plan.copies ?? [];
    if (step && copies.length > 0) {
      const gid = step.area.sheetGid;
      try {
        await getSheetsClient().spreadsheets.batchUpdate({
          spreadsheetId: requireSheetId(),
          requestBody: {
            requests: copies.map((c) => ({
              copyPaste: {
                source: { sheetId: gid, startRowIndex: c.fromRow - 1, endRowIndex: c.fromRow, startColumnIndex: c.col, endColumnIndex: c.col + 1 },
                destination: { sheetId: gid, startRowIndex: c.toRow - 1, endRowIndex: c.toRow, startColumnIndex: c.col, endColumnIndex: c.col + 1 },
                pasteType: 'PASTE_FORMULA',
                pasteOrientation: 'NORMAL',
              },
            })),
          },
        });
        for (const c of copies) if (!filled.includes(c.assetId)) filled.push(c.assetId);
      } catch (err) {
        const plain = plainSheetError(err);
        const ids = [...new Set(copies.map((c) => c.assetId))];
        console.error('[inventory] 새 줄 자동 계산 칸 붙이기 실패:', tab, ids.join(','), describeSheetReadError(plain).status ?? '-');
        warnings.push(fillWarning(category, tab, ids, 'failed', sheetFailReason(plain)));
      }
    }
    for (const [reason, ids] of byReason) {
      console.warn('[inventory] 새 줄 자동 계산 칸 안 붙임:', tab, reason, ids.join(','));
      warnings.push(fillWarning(category, tab, ids, reason));
    }
    if (filled.length > 0) {
      const cols = [...new Set(copies.map((c) => columnLetter(c.col)))].join(',');
      console.log('[inventory] 새 줄 자동 계산 칸 붙임:', tab, filled.join(','), `칸 ${cols}`, `${copies.length}칸`);
    }
    return { filled, warnings };
  } catch (err) {
    const plain = plainSheetError(err);
    console.error('[inventory] 새 줄 자동 계산 칸 채우기 실패(읽기):', tab, allIds.join(','), describeSheetReadError(plain).status ?? '-');
    return { filled: [], warnings: [...overflow, fillWarning(category, tab, allIds, 'failed', sheetFailReason(plain))] };
  }
}

/**
 * 여러 새 줄을 모아서 자동 계산 칸 붙이기(defer 모음 — 입고완료 창 fillReceivedFormulas·사진 일괄 등록 끝).
 * 탭마다 부를 것(category 하나). rowHint = createAssetInSheet 가 돌려준 줄 번호(없으면 색인). **던지지 않음.**
 * 부른 쪽이 "앱이 방금 만든 줄"만 넘길 것 — 그래도 planFormulaFill 이 자산번호·새 줄 모양(자동 칸에 수식 0)을 다시 확인함.
 */
export async function fillAutoFormulas(
  category: string,
  targets: { assetId: string; rowHint?: number }[],
): Promise<{ filled: string[]; warnings: string[] }> {
  if (!Array.isArray(targets)) return { filled: [], warnings: [] };
  return fillNewRows(category, targets, { reindex: true });
}
