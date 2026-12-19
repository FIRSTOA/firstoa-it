import 'server-only';
/**
 * **구글시트에 쓴 줄을 앱 DB 에도 바로 적기(write-through)** — 2026-12-18 M3-A.
 * 설계 docs/tasks/2026-12-17-inventory-read-from-db.md §4-3(가) 와 결정 R5.
 *
 * ── 왜 있나(쉬운 말) ──
 *   ③ 전에는 쓰기가 그대로 구글시트로 갑니다. 그런데 화면(②)은 앱 DB 를 읽습니다 →
 *   저장한 값이 **다음 담기(최대 10분)까지 화면에 안 보여** 사람이 "저장이 안 됐네" 하고 또 누릅니다.
 *   그래서 시트 쓰기가 **확실히 성공한 바로 뒤**에, 우리가 쓴 그 칸만 앱 DB 한 줄에 같이 적습니다.
 *   **구글 호출은 0회** 늘어납니다(새로 읽을 것이 없음 — 무엇을 썼는지 이미 압니다).
 *
 * ── 이 파일의 약속 ──
 *   1) **시트 쓰기가 성공한 뒤에만** 부릅니다(거절·시간 초과·"모름"이면 부르는 쪽이 아예 안 부름).
 *   2) 열쇠는 **(품목, 시트 줄 번호)** — 자산번호로 찾지 않습니다(겹친 번호가 있어 남의 기기를 고침).
 *      그 위에 "그 줄의 자산번호가 아직 이것인가"를 한 번 더 봅니다(줄이 밀렸을 때 안전핀).
 *   3) **쓴 칸만** 고치고 나머지는 그대로. 같이 적는 것은 `sheet_fingerprint=''`(→ 다음 담기가 그 줄을
 *      **반드시** 다시 씀)과 `updated_by='앱쓰기'` 뿐이고 `source` 는 'sheet' 그대로입니다.
 *   4) **읽을 때 계산하는 칸(상태·사양 등급·새기기·악성 …)은 적지 않습니다** — 표에 칸이 없습니다.
 *   5) 앱 DB 에 쓰는 곳은 **assetStore.applyWrittenCells 한 함수**뿐입니다(이 파일이 그 함수만 부름).
 *   6) **실패해도 해롭지 않아야 합니다** — 여기서는 **예외를 절대 던지지 않고**(부르는 쪽 시트 결과를 안 바꿈)
 *      사람에게 경고도 안 띄우고 **로그만** 남깁니다. 다음 담기(10분 안)가 시트 값으로 덮습니다.
 *   7) 로그는 `[inventory-write]` + code·품목·ms 만 — 자산번호·업체명·비고 값은 한 글자도 안 찍습니다.
 *
 * ── 바깥(구글시트·네이버·카톡·works·영업웹)을 부르지 않습니다 ──
 *   딱 하나 예외가 **줄 지우기 뒤 담기**입니다(아래 `noteSheetRowDeleted`) — 그때만 담기가 구글시트를 **읽습니다**.
 *   시트에 쓰는 코드는 이 파일에 한 줄도 없습니다.
 *
 * ── import 차례(순환 막기) ──
 *   `lib/inventory/sheets.ts` → 이 파일 → `assetStore.ts` 로 **한 방향**입니다.
 *   담기(`importFromSheets.ts`)는 거꾸로 `sheets.ts` 를 import 하므로, 여기서 담기를 **정적 import 하면 고리**가 됩니다
 *   (sheets → writeThrough → importFromSheets → sheets). 그래서 줄 지우기 쪽만 `await import()`(부를 때 불러오기)입니다.
 *   **이 파일에 `importFromSheets` 를 맨 위 import 로 올리지 마세요.**
 */
import type { Asset } from '@/lib/types';
import { applyWrittenCells, isStockStoreError, type StockCellPatch, type StockValueField } from './assetStore';
import {
  INVENTORY_IMPORT_ENABLED,
  INVENTORY_WRITE_LOG_TAG,
  INVENTORY_WRITE_THROUGH,
  inventoryRowUpdateToDb,
} from './config';
import type { CellWrite, WritableRole } from './sheetCellPlan';

/**
 * 지금 write-through 를 할 때인가.
 * - 스위치가 꺼져 있으면 **예전과 글자까지 같게** — 앱 DB 를 한 글자도 안 건드리고 담기도 안 부릅니다.
 * - ①단계 담기가 꺼져 있어도 안 합니다(담기가 멈춘 사본을 write-through 만 반쯤 고쳐 놓지 않으려고).
 */
function writeThroughOn(): boolean {
  return INVENTORY_WRITE_THROUGH && INVENTORY_IMPORT_ENABLED;
}

/** 시트 쓰기 역할 → 앱 DB 칸 이름(담기 쪽 valuesOf 와 같은 짝) */
const ROLE_COLUMN: Record<WritableRole, StockValueField> = {
  spec: 'spec_label',
  remark: 'history',
  model: 'model',
  brand: 'brand',
  location: 'location',
  serial: 'serial_no',
  screen: 'screen',
};

/**
 * 시트 칸에 쓴 글자 → 앱 DB 에 담길 글자.
 * 담기는 시트를 읽어 `cell()`(앞뒤 공백 뗌) → `Asset` → `valuesOf` 로 담으므로 여기서도 같은 모양이어야 합니다.
 * 화면크기만 다릅니다 — 시트 빈 칸을 `Asset.screen` 이 `'-'` 로 들고 있어서 앱 DB 에도 `'-'` 가 담깁니다.
 */
function dbValue(role: WritableRole, written: string): string {
  const t = String(written ?? '').trim();
  return role === 'screen' ? t || '-' : t;
}

/** 모든 실패를 여기서 받아 냄 — **절대 던지지 않음**, 로그만(code·품목·ms) */
async function run(code: string, category: string, job: () => Promise<string>): Promise<void> {
  const started = Date.now();
  try {
    const outcome = await job();
    if (outcome === 'no_row') {
      // 그 열쇠로 살아 있는 줄이 없음(줄이 밀렸거나 아직 안 담긴 새 줄) — 다음 담기가 맞춥니다
      console.warn(`${INVENTORY_WRITE_LOG_TAG} code=${code}_no_row category=${category} ms=${Date.now() - started}`);
      return;
    }
    if (outcome === 'written') {
      console.log(`${INVENTORY_WRITE_LOG_TAG} code=${code} category=${category} ms=${Date.now() - started}`);
    }
  } catch (err) {
    const pg = isStockStoreError(err) ? err.code : err instanceof Error ? err.name : 'unknown';
    console.warn(`${INVENTORY_WRITE_LOG_TAG} code=${code}_failed category=${category} pg=${pg} ms=${Date.now() - started}`);
  }
}

/**
 * 이미 있는 줄에 **쓴 칸만** 옮겨 적기 — `updateAssetInSheet`(같은 탭 수정)·`updateAssetSpecInSheet` 가 부릅니다.
 * `gubunCode` 는 사양(B)을 바꿔 시트 구분(A) 수식이 다시 계산될 때만 넘어옵니다(부르는 쪽이 판단).
 */
export async function noteSheetCellWrites(input: {
  category: string;
  sheetRow: number;
  /** 시트에서 방금 읽은 그 줄의 자산번호 칸 글자 */
  assetId: string;
  writes: readonly CellWrite[];
  gubunCode?: string;
}): Promise<void> {
  if (!writeThroughOn()) return;
  const values: StockCellPatch = {};
  for (const w of input.writes) values[ROLE_COLUMN[w.role]] = dbValue(w.role, w.value);
  if (typeof input.gubunCode === 'string') values.gubun_code = input.gubunCode.trim();
  if (Object.keys(values).length === 0) return;
  await run('cells', input.category, () =>
    applyWrittenCells({
      category: input.category,
      sheetRow: input.sheetRow,
      expectAssetId: input.assetId,
      values,
    }),
  );
}

/**
 * 앱이 시트 맨 아래에 **방금 만든 줄** — 새 줄 번호로 앱 DB 에 넣기(`createAssetInSheet`).
 * 맨 아래에 붙이므로 아래 줄 번호가 밀리는 일은 없습니다.
 *
 * 시트 수식이 채우는 칸(품목·업체명·종료일·오버홀 펼침, 노트북·모니터의 화면크기)은 **우리가 모르므로 비워 둡니다** —
 * 다음 담기가 채웁니다. 구분(A)만, 수식을 실제로 붙인 줄일 때 같은 계산(gubunRule)으로 같이 적습니다(부르는 쪽이 판단).
 */
export async function noteSheetRowCreated(input: {
  category: string;
  sheetRow: number;
  asset: Asset;
  /** 시트 B칸에 실제로 쓴 사양 글자('' = 안 씀) */
  specLabel: string;
  /** 화면크기 칸에 값을 썼는지(노트북·모니터는 수식이라 안 씀) */
  screenWritten: boolean;
  /** 시트 구분(A) 수식이 낼 값('' = 모름 → 비워 둠) */
  gubunCode: string;
}): Promise<void> {
  if (!writeThroughOn()) return;
  const a = input.asset;
  const t = (v: string | undefined) => String(v ?? '').trim();
  // 칸 이름을 하나씩 적음(**펼치기 금지** — Asset 에 칸이 늘어도 저절로 안 새어 나가게)
  const values: StockCellPatch = {
    asset_id: t(a.assetId),
    model: t(a.model),
    brand: t(a.brand),
    location: t(a.location),
    serial_no: t(a.serialNo),
    history: t(a.history),
    spec_label: t(input.specLabel),
    screen: input.screenWritten ? t(a.screen) || '-' : '-',
    gubun_code: t(input.gubunCode),
  };
  await run('created', input.category, () =>
    applyWrittenCells({ category: input.category, sheetRow: input.sheetRow, values, created: true }),
  );
}

/**
 * **시트에서 줄을 지운 뒤** — 그 아래 줄 번호가 전부 1씩 당겨져 앱 DB 열쇠 (품목, 줄 번호)가 **통째로 어긋납니다.**
 * write-through 로는 못 고치고(어느 줄이 어디로 갔는지 한 줄씩 다시 써야 함) 담기만 고칠 수 있어서,
 * 간격을 거의 무시하고(trigger 'write' — 10초) **담기를 한 번 돌립니다**. 지우기는 드문 일이라 구글 읽기 2회가 늘어도 괜찮습니다.
 *
 * - `after()` 를 쓰지 않습니다 — 이 길은 라이브러리라 요청 컨텍스트 밖에서도 불립니다. 그래서 그냥 기다립니다(지우기가 몇 초 느려짐).
 * - **예외를 던지지 않습니다.** 담기가 실패해도 시트는 이미 지워졌고, 다음 담기가 맞춥니다.
 * - 담기(`importFromSheets`)는 거꾸로 `sheets.ts` 를 import 하므로 **여기서만 `await import()`** 로 부릅니다(순환 막기).
 */
export async function noteSheetRowDeleted(category: string): Promise<void> {
  if (!writeThroughOn()) return;
  const started = Date.now();
  try {
    const { runInventoryImport } = await import('./importFromSheets');
    const r = await runInventoryImport({ trigger: 'write' });
    if (!r.ok) {
      console.warn(`${INVENTORY_WRITE_LOG_TAG} code=deleted_${r.code} category=${category} ms=${Date.now() - started}`);
      return;
    }
    console.log(`${INVENTORY_WRITE_LOG_TAG} code=deleted category=${category} ms=${Date.now() - started}`);
  } catch (err) {
    const name = err instanceof Error ? err.name : 'unknown';
    console.warn(`${INVENTORY_WRITE_LOG_TAG} code=deleted_failed category=${category} pg=${name} ms=${Date.now() - started}`);
  }
}

/**
 * 예약 칸(예약자·예약일) 두 칸을 **다 쓴 뒤** — `writeReservation` 이 부릅니다.
 * 중간에 실패해 반쯤 쓴 경우에는 부르지 않습니다(다음 담기가 맞춤).
 * ★ 예약 길의 C1(읽기~쓰기 사이에 await 금지)은 그대로입니다 — 이 적기는 **시트 쓰기가 끝난 뒤**라 그 틈을 넓히지 않습니다.
 */
export async function noteReservationWritten(input: {
  category: string;
  sheetRow: number;
  assetId: string;
  by: string;
  date: string;
}): Promise<void> {
  if (!writeThroughOn()) return;
  await run('reserve', input.category, () =>
    applyWrittenCells({
      category: input.category,
      sheetRow: input.sheetRow,
      expectAssetId: input.assetId,
      values: { reserved_by: String(input.by ?? '').trim(), reserved_at: String(input.date ?? '').trim() },
    }),
  );
}

/**
 * 자산번호 바꾸기(자산번호·비고 두 칸)가 **성공한 뒤** — `writeAssetIdCells` 가 부릅니다.
 * 찾을 때는 **옛 자산번호**로(아직 앱 DB 에는 옛 번호가 들어 있음), 적을 때는 새 번호로.
 *
 * ★ ③ W-G 방어 한 줄 — **그 품목의 줄 수정이 앱 DB 로 켜져 있으면 비고(history)를 적지 않습니다.**
 *   이 파일의 다른 함수와 달리 여기만 예외를 두는 까닭: 그 품목은 비고가 **앱이 원본**(`app_fields` 에 'history')인데
 *   `applyWrittenCells` 는 칸 주인을 보지 않아, 시트에서 읽은 **옛 비고**로 앱이 고쳐 둔 비고를 조용히 덮습니다
 *   (위치·회수 꼬리·`새기기` 가 통째로 사라짐). 자산번호 칸은 그 길에서 앱이 안 쓰므로 그대로 적습니다.
 *   지금 구조에서는 여기까지 올 일이 없지만(그 품목은 `assetIdChange` 가 앱 DB 길로 보내거나 'paused'),
 *   스위치 조합이 바뀌어도 값이 조용히 사라지지 않게 막아 둡니다.
 */
export async function noteAssetIdWritten(input: {
  category: string;
  sheetRow: number;
  oldAssetId: string;
  newAssetId: string;
  /** 비고도 같이 썼으면 그 글자(안 썼으면 null) */
  history: string | null;
}): Promise<void> {
  if (!writeThroughOn()) return;
  const values: StockCellPatch = { asset_id: String(input.newAssetId ?? '').trim() };
  if (input.history !== null && !inventoryRowUpdateToDb(input.category)) values.history = String(input.history).trim();
  await run('assetid', input.category, () =>
    applyWrittenCells({
      category: input.category,
      sheetRow: input.sheetRow,
      expectAssetId: input.oldAssetId,
      values,
    }),
  );
}
