/**
 * IT 재고 — 구글시트에서 앱 DB(Supabase)로 옮기기: **스위치와 상수 한 곳**.
 * 순수 파일 — **import 0줄**(화면·서버·Node 시험이 같이 읽음, 비밀값 없음). 오버홀 lib/overhaulSpec/config.ts 와 같은 방식.
 * 설계 docs/tasks/2026-12-16-inventory-leave-sheets.md §6(네 단계)·§5(표).
 *
 * ── 네 단계와 스위치 ──
 *   ① INVENTORY_IMPORT_ENABLED   시트 → 앱 DB 담기만(시트가 그대로 원본, 화면은 아무것도 안 바뀜)
 *   ② INVENTORY_READ_SOURCE      화면이 어디서 읽나
 *   ③ INVENTORY_WRITE_SOURCE     쓰기를 어디에 하나
 *   ③~④ INVENTORY_SHEET_MIRROR   앱 DB → 시트 거울
 *
 * **② 는 2026-12-17 부터 lib/inventory/readSource.ts 가 읽습니다** — 다만 아래 `INVENTORY_DB_SCOPES` 가 비어 있으면 전부 구글시트입니다.
 * **③ 은 2026-12-19(W-C) 부터 읽습니다** — 다만 아래 `INVENTORY_DB_WRITE_SCOPES` 가 비어 있으면 전부 구글시트입니다.
 * **④ 거울(INVENTORY_SHEET_MIRROR)은 아직 아무 코드도 읽지 않습니다** — ③ 설계에서 **거울은 안 만들기로** 했습니다
 * (docs/tasks/2026-12-19-inventory-write-to-db.md W4 · §3-3). 자리만 남겨 둡니다.
 * 켜는 커밋은 사용자 승인 뒤입니다.
 */

/**
 * ① 시트 5탭 + '품목항목' 탭을 읽어 앱 DB(it_stock_assets·it_stock_model_screen)에 담을지.
 *
 * **꺼져 있으면 시트 열쇠를 읽기 전에 멈춥니다**(구글 호출 0 · DB 쓰기 0 — 담기 상태 줄에 'switch_off' 만 적음).
 * 켜는 커밋은 **사용자 승인 뒤**. 담기는 바깥(시트·네이버·카톡·works·영업웹)에 **한 글자도 쓰지 않습니다** —
 * 구글시트는 읽기만(listAllAssets 1회 + '품목항목' 1회)이라 integration-rules 없이도 켤 수 있게 만들었습니다.
 *
 * 비상 끄기 = **이 줄을 false 로** 한 줄 커밋. 담긴 줄은 ②단계 전까지 아무 화면도 읽지 않으므로 그대로 둬도 무해합니다.
 */
export const INVENTORY_IMPORT_ENABLED = true; // 2026-12-17 켬 — 사용자 승인("둘다해")

/**
 * ② 화면이 재고를 어디서 읽나 — **읽는 곳은 lib/inventory/readSource.ts `readInventoryAssets` 한 곳**(2026-12-17 M0-C).
 * 'sheets' = 지금처럼 구글시트 / 'db' = 앱 DB. **'db' 로 바꿔도 아래 `INVENTORY_DB_SCOPES` 에 적은 화면만** 앱 DB 를 읽습니다.
 * 영업웹 창구(/api/export/*)와 쓰기 판단에 쓰는 읽기는 이 값과 상관없이 늘 구글시트입니다(설계 R7·R8).
 */
export const INVENTORY_READ_SOURCE: 'sheets' | 'db' = 'db'; // 2026-12-18 M1 — 아래 INVENTORY_DB_SCOPES 에 적은 화면만

/**
 * ③ 재고 쓰기를 어디에 하나 — 읽기 쪽(`INVENTORY_READ_SOURCE`)과 **같은 모양**(설계 W14 되돌리기 두 겹).
 * 'sheets' = 지금처럼 구글시트 / 'db' = 앱 DB. **'db' 로 바꿔도 아래 `INVENTORY_DB_WRITE_SCOPES` 에 적은 입구만** 앱 DB 에 씁니다.
 *
 * **비상 되돌리기 = 이 줄을 'sheets' 로**(전부) 또는 아래 목록에서 그 입구 이름만 빼기(그 입구만).
 * 되돌리면 그다음 쓰기부터 다시 구글시트로 갑니다 — 다만 **되돌린 때까지 앱에서만 바뀐 값은 시트에 없습니다**
 * (시트를 다시 '원본'으로 삼을 수는 없음 — 설계 §3-4 🟡). 화면 값은 `app_fields`(칸 주인)가 지켜 주므로 안 깨집니다.
 *
 * ★ **W-E2(줄 수정·사양·지우기, 2026-12-19)부터는 되돌리기가 사실상 한 방향입니다**(설계 ★3 — 사용자가 알고 승인).
 *   켠 뒤로 시트의 위치·비고·모델·제조사·시리얼·사양은 **그날부터 낡습니다**. 스위치를 내리면 그다음 쓰기는 다시
 *   시트로 가는데, 그때 `before`(= 앱 DB 값) 가 시트 현재값과 달라 **거의 다 "그 사이 바뀌었어요"(conflict) 로 거절**됩니다.
 *   정말 되돌리려면 "앱 DB 값을 시트에 한 번 맞춰 쓰는 일회 스크립트"(주인 칸이 있는 줄만, 사용자 승인 + integration-rules)가 필요합니다.
 */
export const INVENTORY_WRITE_SOURCE: 'sheets' | 'db' = 'db';

/**
 * 앱 DB 에 쓸 수 있는 **쓰기 입구 이름**(scope) — 되돌리기를 **입구 하나씩** 하려고 이름을 지어 둡니다(설계 §7 스위치).
 * 차례는 "터져도 피해가 작은 것부터"(W16): 예약 → 사양 → 줄 수정 → 새 줄·지우기 → 자산번호.
 */
export type InventoryWriteScope =
  /** ③ W-C — 예약 걸기·풀기(lib/stockReserve/apply.ts — IT 화면·영업웹 창구가 같이 쓰는 한 길) */
  | 'reserve'
  /** ③ W-D — 사양(B) 바꾸기. **2026-12-19 부터 안 씁니다** — 사양도 'row-update' 한 스위치로 같이 갑니다(설계 ★ 범위 수정) */
  | 'spec'
  /**
   * ③ W-E2 — **이미 있는 줄 수정**(위치·비고·모델·제조사·시리얼·화면크기 **+ 사양(B)·구분(A) + 줄 지우기**).
   * ★ 넷(수정·사양·지우기)이 **한 스위치**인 까닭: 줄 지우기만 시트로 남으면 시트 줄 번호가 밀려
   *   담기 열쇠 (품목, 줄 번호)가 어긋나고 **앱이 쓴 위치·비고가 남의 기기에 붙습니다**(설계 ★1).
   */
  | 'row-update'
  /** ③ W-F — 새 줄 만들기·품목 바꾸기 */
  | 'create'
  /**
   * ③ W-F2 — **품목 바꾸기**(수정 창에서 품목 칸을 바꿔 저장). 판정은 `inventoryMoveToDb(옛 품목, 새 품목)` 한 곳 —
   * 이 scope **와** 옛 품목의 `'row-update'` **와** 새 품목의 `'create'` 가 다 켜졌을 때만 앱 DB 길입니다.
   * 꺼져 있으면 **지금과 글자까지 같은** 안내로 막힙니다(= 되돌리기가 공짜).
   */
  | 'move'
  /** ③ W-F — 줄 지우기 */
  | 'delete'
  /**
   * ③ W-G — **자산번호 바꾸기**(`🔢`). 품목별 스위치(`INVENTORY_DB_WRITE_CATEGORIES`)와 **같이** 봅니다 —
   * 판정은 `inventoryAssetIdToDb(품목)` 한 곳. `'row-update'` 가 그 품목에 켜져 있지 않으면 앱 DB 길로 가지 않습니다
   * (그 품목은 아직 시트가 원본이라, 앱 DB 에만 새 번호를 쓰면 write-through 의 `expectAssetId` 가 영영 안 맞아
   *  그 줄이 시트와 완전히 끊깁니다).
   */
  | 'asset-id';

/**
 * **앱 DB 에 쓰는 입구 목록** — 비어 있으면 `INVENTORY_WRITE_SOURCE` 가 'db' 여도 **전부 구글시트**입니다.
 *
 * ★ **SQL 순서표 67번(stock_assets_schema.sql 블록 A)을 먼저 실행해야** 켤 수 있습니다 —
 *   `app_fields`(칸 주인) 칸이 없으면 앱이 쓴 값을 **다음 담기가 10분 안에 시트 값으로 덮습니다**(조용히 되돌림).
 *   그래서 칸이 없으면 쓰기 길이 **아예 거절**합니다(not_configured) — 반쯤 쓰지 않습니다.
 *
 * 목록을 늘리는 커밋은 **사용자 승인 + integration-rules(전·후) 뒤**(W20).
 */
export const INVENTORY_DB_WRITE_SCOPES: readonly InventoryWriteScope[] = [
  // ③ W-C(2026-12-19) — 예약을 앱 DB 로. **2026-12-19 켰습니다**.
  // 켜면: 구글시트 예약자·예약일 두 칸에 **더는 안 씁니다**(시트 값이 그날부터 낡음).
  //       영업웹 쓰기 창구(it-reserve/1)도 같은 길이라 **IT·영업웹이 한 원본**을 봅니다(설계 §6 ⚠ 두 원본 막기).
  'reserve', // 2026-12-19 켬 — 사용자 "켜"
  // ③ W-E2(2026-12-19) — 이미 있는 줄 수정·사양·줄 지우기를 앱 DB 로. **2026-12-20 켰습니다.**
  //   켜는 한 줄 = 아래 주석을 풀기 + 바로 아래 `INVENTORY_DB_WRITE_CATEGORIES` 에 품목 이름을 적기(둘 다 있어야 켜짐).
  //   켜기 전에 꼭 볼 것: ⓐ SQL 67번 ⓑ `/inventory-migration` 의 **겹친 자산번호 0** ⓒ `앱 계산 대조` 의 「다른 칸」
  //   ⓓ 영업웹 기기 상세 창구 'export-device' 가 켜져 있을 것(안 켜면 견적 사양이 낡음).
  //   ⓔ ★ **읽기 scope 넷을 같이 켤 것** — 위 INVENTORY_DB_SCOPES 의 'asset-action'·'prep-stock'·'withdrawal-stock'·'overhaul'.
  //      쓰기만 앱 DB 로 가면 그 넷은 **구글시트 값을 `before` 로 들고 와** 앱 DB 값과 달라 거의 다 '그 사이 바뀌었어요'(충돌)로 거절됩니다
  //      (= 반출 회수 입고·오버홀 사양 쓰기·출고 준비 재고 반영·수정 창이 통째로 멈춤). W-E1 이 그 넷의 읽기 길을 이미 깔아 뒀습니다.
  //   ⓕ ★ **'row-update' 를 켤 때 바로 아래 'asset-id' 도 같이 켤 것**(한 커밋에서 두 줄).
  //      안 켜면 `🔢 자산번호 바꾸기`가 스스로 막힙니다('paused' — 시트 길이 시트 비고를 읽어 writeThrough 로 되적는데
  //      그 함수가 칸 주인을 안 봐서 앱이 고친 비고를 덮기 때문). 그런데 'row-update' 가 켜지면 **겹친 자산번호 기기는
  //      줄 수정 자체가 거절**(duplicate)되므로, 고칠 유일한 길인 자산번호 바꾸기까지 같이 막으면 손쓸 방법이 없어집니다.
  //   ⓖ ~~품목 바꾸기는 막힙니다~~ → **2026-12-22 풀림**(아래 `'move'`). 옛 까닭:(새 줄 + 옛 줄 지우기 = 줄 번호 밀림 — 설계 ★4). 사람에게는 "새로 등록한 뒤 원래 줄을 지워 주세요" 안내.
  'row-update',
  // ③ W-G(2026-12-20) — 자산번호 바꾸기(`🔢`)를 앱 DB 로. **2026-12-20 켰습니다.**
  //   켜는 한 줄 = 아래 주석을 풀기. **위 'row-update' 와 같은 커밋에서 켤 것**(ⓕ) — 'row-update' 가 꺼져 있으면
  //   이 줄만 켜도 아무 품목에서도 앱 DB 길로 가지 않습니다(`inventoryAssetIdToDb` 가 둘 다 봅니다).
  //   켜면: 구글시트 자산번호(M)·비고(F) 칸에 **더는 안 씁니다** — 시트 그 줄은 **옛 번호 그대로** 남습니다.
  //         그 줄은 담기에서 `ownerConflict`(시트 번호 ≠ 앱 번호)로 걸려 **시트에서 아무 칸도 안 가져옵니다** — 일부러 그렇습니다.
  //   되돌리기 = 이 줄만 다시 주석(그다음 바꾸기부터 시트 길). 이미 앱 DB 에만 바뀐 번호는 시트에 안 돌아갑니다.
  'asset-id',
  // ③ W-F1(2026-12-20) — **새 줄 만들기**(새 기기 등록 · 입고완료 · 사진 일괄 · 실재고 신규등록 · 임대리스트 등록)를 앱 DB 로.
  //   **2026-12-20 켰습니다**(품목은 `INVENTORY_DB_WRITE_CATEGORIES` 를 그대로 씀).
  //   🔴 **여기부터가 외길입니다**(설계 §3-4) — 앱이 만든 기기는 **구글시트에 줄이 없습니다**. 스위치를 내리면
  //      그다음 등록부터 다시 시트로 가지만, **이미 앱에만 만든 기기는 시트에 영영 없습니다**(시트를 다시 '원본'으로 삼을 수 없음).
  //   켜기 전에 꼭 볼 것: ⓐ SQL 67번 ⓑ `/inventory-migration` 의 **겹친 자산번호 0** ⓒ 담기가 돌고 있는지
  //      ⓓ `'row-update'`·`'asset-id'` 가 그 품목에 켜져 있을 것(`inventoryCreateToDb` 가 row-update 를 같이 봅니다 — 아래 ★).
  //   켜면 달라지는 것: 시트 수식 칸(품목·업체명·종료일·오버홀 펼침·VGA·용도구분)이 **새 줄에만 빕니다** —
  //      구분(A)·화면크기·모니터 사양(B)은 앱이 계산해 채웁니다(`lib/inventory/derive.ts`).
  //      기기 상세 창의 오버홀 칸(OS·CPU·메인보드 …)도 **앱이 만든 줄은 빕니다**(시트 IMPORTRANGE 가 없으므로).
  'create',
  // ③ W-F2(2026-12-20) — **품목 바꾸기**를 앱 DB 로. **2026-12-22 켰습니다**(설계 docs/tasks/2026-12-20-category-move-to-db.md M5, integration-rules 전·후).
  //   켠 한 줄 = 아래 `'move'`. 사용자 "켜"(2026-12-22) + **integration-rules 전·후 2회** 뒤에 켬(W20 — 켜서
  //   `moveRowToCategory`(시트 append + 시트 줄 지우기)가 죽은 길이 됩니다 = "시트 쓰기가 사라지는 조각").
  //   켜기 전에 꼭 볼 것:
  //     ⓐ SQL 67번 ⓑ `/inventory-migration` 의 **겹친 자산번호**(두 줄이면 그 기기는 수정 자체가 거절됨)
  //     ⓒ 위 'row-update' 와 'create' 가 **옮기는 두 품목 모두** 켜져 있을 것(`inventoryMoveToDb` 가 셋 다 봅니다)
  //     ⓓ 켠 날 기기 **한 대**로 사용자와 같이 시험(목록·자산 이력·10분 뒤 담기까지).
  //   켜면 달라지는 것:
  //     · 구글시트에 **한 글자도 안 씁니다**(지금은 새 탭 append + 옛 탭 줄 지우기 = 쓰기 2·읽기 2 → **전부 0**).
  //     · 🔴 **옮긴 기기는 "앱이 만든 줄"**(`sheet_row` 빈 값)이 됩니다 — 되돌려도 시트에는 새 품목 줄이 없습니다
  //       (W-F1 새 줄 만들기와 **같은 외길** 위 — 새로 넘는 선은 아닙니다).
  //     · 옛 품목 **시트 줄은 그대로 남습니다**(지우면 그 탭 아래 줄 번호가 전부 밀림 — ★1). 사람이 손으로 지우지 말 것.
  //     · 지금 조용히 사라지던 값(구입처·매입가·담당자·예약·오버홀 펼침)이 **같이 따라갑니다**(설계 M11).
  //   되돌리기 = 이 줄만 다시 주석(그다음부터 지금처럼 "막힘"). 이미 옮긴 기기는 새 품목 그대로입니다.
  'move', // 2026-12-22 켬 — 사용자 "켜"
];

/**
 * ③ W-E2 — **품목(탭)별로** 줄 수정을 앱 DB 로 켜는 목록. 비어 있으면 `'row-update'` 가 목록에 있어도 **전부 구글시트**입니다.
 *
 * 왜 품목별인가(설계 "쪼갤 수 있는 유일한 선"): 시트 줄 번호는 **탭마다** 세므로, 한 품목만 앱 DB 로 옮겨도
 * 다른 품목의 줄 번호가 흔들리지 않습니다. **호출처별(수정 창·반출·오버홀 …)로 쪼개면 안 됩니다** —
 * 한 줄에 두 길이 섞이면 `writeThrough.noteSheetCellWrites` 가 앱이 원본인 칸을 시트의 낡은 값으로 덮습니다.
 *
 * 켜는 차례(피해가 작은 것부터): 기타주변기기(파생 칸 없음) → 빔프로젝트 → 모니터(파생 `screen`·`spec_label`) →
 * 노트북·데스크탑(사양(B)·구분(A)).
 *
 * **되돌리기** = 이 목록에서 그 품목 이름만 빼기(그 품목만) 또는 `'row-update'` 를 빼기(전부). 위 ★ 경고를 꼭 읽을 것.
 */
export const INVENTORY_DB_WRITE_CATEGORIES: readonly string[] = [
  '기타주변기기',
  '빔프로젝트',
  '모니터',
  '노트북',
  '데스크탑',
];

/**
 * 이 쓰기 입구를 앱 DB 로 쓰나 — 스위치가 'db' 이고 **목록에 이름이 있을 때만**.
 * ★ **이 함수를 화면·서버 액션·라우트에서 부르지 마세요** — 갈래는 그 입구의 안쪽 한 곳에서만 집니다
 * (예약은 lib/stockReserve/apply.ts 한 곳). 읽기 쪽 `readSource.readsFromDb` 와 같은 규칙입니다.
 */
export function inventoryWritesToDb(scope: InventoryWriteScope): boolean {
  return INVENTORY_WRITE_SOURCE === 'db' && (INVENTORY_DB_WRITE_SCOPES as readonly string[]).includes(scope);
}

/**
 * ③ W-E2 — **이 품목의 줄 수정·사양·지우기를 앱 DB 로 하나** — 스위치 세 겹이 전부 켜졌을 때만.
 * ★ 갈래를 가르는 곳은 `lib/inventory/rowUpdate.ts` **한 곳**입니다 — 화면·서버 액션에서 이 함수를 부르지 마세요.
 */
export function inventoryRowUpdateToDb(category: string): boolean {
  return inventoryWritesToDb('row-update') && INVENTORY_DB_WRITE_CATEGORIES.includes(String(category ?? ''));
}

/**
 * 한 품목이라도 앱 DB 로 켜져 있나 — **꺼져 있으면 앱 DB 를 한 번도 안 읽고** 예전 시트 길 그대로 갑니다
 * (품목을 모르는 입구 = 줄 지우기·사양 창이 "어느 품목인지" 찾으려고 DB 를 읽기 전에 먼저 봅니다).
 */
export function inventoryRowUpdateToDbAny(): boolean {
  return inventoryWritesToDb('row-update') && INVENTORY_DB_WRITE_CATEGORIES.length > 0;
}

/**
 * ③ W-G — **이 품목의 자산번호 바꾸기를 앱 DB 로 하나**. scope `'asset-id'` **와** 그 품목의 `'row-update'` 가 둘 다 켜졌을 때만.
 *
 * ★ 왜 둘 다 보나: `'row-update'` 가 꺼진 품목은 아직 **구글시트가 원본**이라, 그 줄의 수정이 시트로 가고
 *   `writeThrough.applyWrittenCells` 가 **시트의 자산번호**(`expectAssetId`)로 앱 DB 줄을 찾습니다.
 *   그런 품목에서 앱 DB 번호만 바꿔 버리면 그 열쇠가 영영 안 맞아 **그 줄이 시트와 완전히 끊깁니다**
 *   (사람이 시트에서 고쳐도 화면에 안 들어옴). 그래서 켜지 않은 품목은 아예 거절합니다.
 *
 * ★ 갈래를 가르는 곳은 `lib/inventory/assetIdChange.ts`·`assetIdPreview.ts` 두 곳입니다 — 화면·서버 액션에서 부르지 마세요.
 */
export function inventoryAssetIdToDb(category: string): boolean {
  return inventoryWritesToDb('asset-id') && inventoryRowUpdateToDb(category);
}

/**
 * 한 품목이라도 자산번호 바꾸기가 앱 DB 로 켜져 있나 — 켜져 있으면 **미리 보기도 앱 DB 에서 읽습니다**(모든 품목).
 * 켠 뒤에는 시트의 자산번호 칸이 낡기 시작해, "그 번호가 이미 있나"를 시트로 보면 **틀린 답**이 나오기 때문입니다.
 */
export function inventoryAssetIdToDbAny(): boolean {
  return inventoryWritesToDb('asset-id') && inventoryRowUpdateToDbAny();
}

/**
 * ③ W-F1 — **이 품목의 새 줄 만들기를 앱 DB 로 하나**. scope `'create'` **와** 그 품목의 `'row-update'` 가 둘 다 켜졌을 때만.
 *
 * ★ 왜 `'row-update'` 까지 보나(`inventoryAssetIdToDb` 와 같은 까닭): 앱이 만든 줄은 `sheet_row` 가 **비어 있습니다**.
 *   그 품목의 줄 수정이 아직 구글시트 길이면, 그 기기를 고치려 할 때 `updateAssetInSheet` 가 시트에서 그 번호를
 *   **영영 못 찾아** 저장이 통째로 막힙니다(만들 수만 있고 고칠 수 없는 기기가 생김). 그래서 켜지 않은 품목은 아예 거절합니다.
 *
 * ★ 갈래를 가르는 곳은 `lib/inventory/createRow.ts` **한 곳**입니다 — 화면·서버 액션에서 부르지 마세요.
 */
export function inventoryCreateToDb(category: string): boolean {
  return inventoryWritesToDb('create') && inventoryRowUpdateToDb(category);
}

/**
 * ③ W-F2 — **이 품목에서 저 품목으로 옮기기를 앱 DB 로 하나**. 세 겹이 **다** 켜졌을 때만:
 * scope `'move'` · 옛 품목의 `'row-update'`(= 옛 줄에 묘비를 찍어도 되나) · 새 품목의 `'create'`(= 새 줄을 앱에 만들어도 되나).
 *
 * ★ 한쪽만 앱 DB 인 **섞인 상태는 일부러 거절**합니다(설계 M16):
 *   옛쪽이 시트면 **시트 줄을 지워야** 하는데 그러면 그 탭 아래 줄 번호가 전부 밀리고(★1),
 *   새쪽이 시트면 시트에 줄을 만들어 놓고 앱 DB 에 묘비를 찍는 **두 집 살림**이 되어 끊겼을 때 어느 쪽이 맞는지 알 수 없습니다.
 *   다섯 품목이 전부 켜진 지금은 이 거절이 **한 번도 안 걸립니다**.
 *
 * ★ 갈래를 가르는 곳은 `lib/inventory/rowUpdate.ts updateInventoryAsset` **한 곳**입니다 — 화면·서버 액션에서 부르지 마세요.
 *
 * ★ 예외 하나 — **화면이 "확인 창을 띄울까"를 물을 때는 불러도 됩니다**(`components/AssetModal.tsx` — 꺼져 있으면 창을 안 띄우고
 *   예전처럼 서버가 "지금 할 수 없어요"를 돌려줍니다). **쓰기 갈래**를 화면에서 가르지 말라는 뜻이고, 저장은 늘 `onSave` 한 길입니다.
 */
export function inventoryMoveToDb(from: string, to: string): boolean {
  return inventoryWritesToDb('move') && inventoryRowUpdateToDb(from) && inventoryCreateToDb(to);
}

/**
 * ③ W-F0(2026-12-20) — **새 기기를 만들기 전에 "앱 DB 에도 그 번호가 있나"를 보기**.
 *
 * 왜 있나(검사실 연동희가 찾은 구멍 둘):
 *  ⓐ **W-G 로 앱에서 자산번호를 바꾸면 구글시트에는 옛 번호가 그대로 남습니다.** 그 **새 번호**로 기기를 등록하면
 *     `createAssetInSheet` 의 중복 검사(시트 색인 `rowByAssetId`)가 못 잡아 **시트에도 앱 DB 에도 줄이 하나 더** 생깁니다.
 *  ⓑ **W-E2 로 앱에서 지운 줄은 시트에 남습니다**(일부러 — 시트 줄을 지우면 아래 줄 번호가 밀림).
 *     그래서 같은 번호로 다시 등록하면 시트 검사가 "이미 존재하는 자산번호예요."로 **잘못 거절**합니다.
 * 둘 다 "앱 DB 의 **살아 있는** 줄"을 기준으로 다시 봐야 풀립니다 — 보는 곳은 `lib/inventory/createGuard.ts` 한 곳.
 *
 * **꺼져 있으면 첫 줄에서 돌아옵니다**(Supabase 왕복 0 · 구글 호출 0 — 예전과 글자까지 같음).
 * 켜면 Supabase 가 죽었을 때 **새 기기 등록이 막힙니다**(읽기 실패를 "없음"으로 보면 중복 줄이 생기므로 일부러).
 * 그래서 켜는 커밋은 **`'row-update'`·`'asset-id'`(W-E2·W-G)와 같은 커밋**이어야 합니다 — 비상 끄기 = 이 줄을 false 로.
 */
export const INVENTORY_CREATE_DB_GUARD = true;

/**
 * ③~④ 앱 DB 에 쓴 것을 구글시트에도 따라 적을지(거울). **아직 아무 코드도 읽지 않는 값**.
 * 설계 2026-12-19 W4 에서 **거울은 안 만들기로** 했습니다(새 고장 모드·④에서 바로 버릴 코드) — 자리만 남겨 둡니다.
 */
export const INVENTORY_SHEET_MIRROR = false;

/**
 * ②.5 **구글시트에 쓴 줄을 앱 DB 에도 바로 적기(write-through)** — 2026-12-18 M3-A.
 * 설계 docs/tasks/2026-12-17-inventory-read-from-db.md §4-3(가)·R5.
 *
 * 왜 있나: ③ 전에는 쓰기가 그대로 구글시트로 갑니다. 그런데 화면은 앱 DB 를 읽으므로,
 * 저장한 값이 **다음 담기(최대 10분)까지 화면에 안 보입니다** → 사람이 "저장이 안 됐네" 하고 또 누릅니다.
 * 그래서 시트 쓰기가 **확실히 성공한 바로 뒤**, 우리가 쓴 그 칸만 앱 DB 한 줄에 같이 적습니다(구글 호출 0회).
 *
 * 지키는 것(lib/inventory/writeThrough.ts 머리 주석에 자세히):
 *  - 시트 쓰기가 성공한 뒤에만 — 거절(SheetWriteRefused)·시간 초과·"모름"이면 **안 적음**.
 *  - 열쇠는 **(품목, 시트 줄 번호)** — 자산번호로 찾지 않음(겹친 번호가 있어 남의 기기를 고침).
 *  - **쓴 칸만** 고치고 `sheet_fingerprint` 를 비움 → 다음 담기가 그 줄을 반드시 다시 씁니다.
 *  - **실패해도 해롭지 않음** — 예외를 던지지 않고 경고도 안 띄우고 로그만. 다음 담기가 시트 값으로 덮습니다.
 *
 * 비상 끄기 = **이 줄을 false 로** 한 줄 커밋 → 그다음 쓰기부터 **예전과 글자까지 같게** 돕니다
 * (앱 DB 를 한 글자도 안 건드리고, 줄 지우기 뒤 담기도 안 부릅니다).
 * ①단계 담기 스위치(`INVENTORY_IMPORT_ENABLED`)가 꺼져 있으면 이 값과 상관없이 아무것도 안 합니다 —
 * 담기가 멈춘 사본을 write-through 만 반쯤 고쳐 놓지 않으려고요.
 */
export const INVENTORY_WRITE_THROUGH = true; // 2026-12-18 M3-A

/**
 * ③ W-A3(2026-12-19) **담기가 칸 주인(앱이 원본인 칸)을 존중할지**.
 * true  = 줄의 `app_fields` 에 든 칸은 시트 값으로 덮지 않고, 앱이 만든 줄(sheet_row null)·앱이 지운 줄(app_deleted_at)은
 *         쓸어내기·되살리기에서 뺍니다. **SQL 67번을 실행하기 전에는 칸이 없어 저절로 옛 모양으로 돕니다**(칸 확인 질의 1번).
 * false = 이 분기를 통째로 끔 → 담기가 예전과 **글자까지 같게**(칸 확인 질의도 안 함).
 * 아래 `INVENTORY_DB_WRITE_SCOPES` 가 비어 있는 동안은 모든 줄의 app_fields 가 비어 있어 **켜 두어도 동작이 하나도 안 바뀝니다.**
 * ★ 쓰기 입구를 하나라도 켠 뒤에는 **이 줄을 false 로 끄지 마세요** — 담기가 앱이 쓴 값을 시트 값으로 덮습니다
 *   (끄려면 `INVENTORY_WRITE_SOURCE='sheets'` 를 **먼저** 배포할 것). 비상 끄기 차례 = 쓰기 스위치 → 이 줄.
 */
export const INVENTORY_IMPORT_RESPECT_APP_OWNED = true;

// ───────── 표 이름(SQL 순서표 57번 = supabase/stock_assets_schema.sql) ─────────
//
// 이 세 표를 읽고 쓰는 곳은 lib/inventory/assetStore.ts **한 곳뿐**입니다.
// (다른 it_* 표 이름은 lib/supabase/server.ts 에 모여 있지만, 이 파일은 import 0 이어야 해서 여기에 둡니다 —
//  ②단계에서 server.ts 로 옮길 때 이름만 그대로 옮기면 됩니다.)

/** 시트 줄 하나 = 한 줄. 열쇠 = (품목, 시트 줄 번호) — 자산번호는 유일 아님(겹침을 찾아내려고 일부러) */
export const STOCK_ASSETS_TABLE = 'it_stock_assets';
/** '품목항목' 탭 사본(모델명 → 화면 인치). 열쇠 = 시트 줄 번호 */
export const STOCK_MODEL_SCREEN_TABLE = 'it_stock_model_screen';
/** 담기 상태 한 줄 */
export const STOCK_SYNC_STATE_TABLE = 'it_stock_sync_state';
/** 담기 상태 줄 id — **'main' 하나뿐**(다른 글자를 넣으면 DB 검사 23514) */
export const STOCK_SYNC_STATE_ID = 'main';

/** 표를 만드는 SQL 순서표 번호 — 화면 안내 글에 씀("SQL 57번 먼저") */
export const INVENTORY_SQL_STEP = 57;

/** 표가 아직 없을 때(42P01/PGRST205) 화면에 보일 쉬운 말 */
export const INVENTORY_MISSING_TABLE_MESSAGE =
  `IT 재고 담기 표가 아직 없어요 — Supabase SQL Editor 에서 supabase/stock_assets_schema.sql(순서표 ${INVENTORY_SQL_STEP}번)을 먼저 실행해 주세요. 그동안 화면은 구글시트 그대로 돌아갑니다.`;

// ───────── 담기 주기·크기 ─────────

/**
 * ① 담기 주기 = **하루 한 번**(저절로 도는 길이 생기면 이 간격 안에서는 건너뜁니다).
 * 20시간으로 둔 까닭: 하루 한 번 깨우는 쪽이 조금 일찍·늦게 와도 "오늘은 이미 담았음"으로 빠지지 않게.
 */
export const INVENTORY_IMPORT_GAP_MS = 20 * 60 * 60 * 1000;

/** 홈 화면이 열릴 때 응답 뒤(after)에 저절로 담는 최소 간격 — 사용자가 10분을 고름(2026-12-17) */
export const INVENTORY_IMPORT_AUTO_GAP_MS = 10 * 60 * 1000;

/** 사람이 [지금 담기] 를 누를 때의 최소 간격 — 두 번 눌러도 한 번만 돕니다(겹침 막기도 겸함) */
export const INVENTORY_IMPORT_FORCE_GAP_MS = 60 * 1000;

/**
 * **시트에서 줄을 지운 바로 뒤** 담기를 한 번 돌릴 때의 최소 간격(trigger 'write').
 * 줄을 지우면 그 아래 시트 줄 번호가 전부 1씩 당겨져 앱 DB 열쇠 (품목, 줄 번호)가 **통째로 어긋납니다** —
 * write-through 로는 못 고치고 담기만 고칠 수 있어서, 간격을 거의 0 으로 둡니다(10초 = 연달아 지울 때 몰아치기 막기).
 */
export const INVENTORY_IMPORT_WRITE_GAP_MS = 10 * 1000;

/**
 * 담기 한 번이 이보다 오래 걸리면 사고로 봅니다(실측 목표: 시트 읽기 1~3초 + DB 쓰기 몇 초).
 * 담기가 끝나기 전에 끊기면 그 담기는 다음 간격(위 두 값)이 지날 때까지만 다음 담기를 막습니다 —
 * 표에 '지금 도는 중' 칸이 따로 없어서, 겹침 막기는 last_attempt_at 조건부 update 한 가지입니다.
 */
export const INVENTORY_IMPORT_STALE_MS = 15 * 60 * 1000;

/** 한 번에 넣을 줄 수(묶음 upsert) */
export const INVENTORY_IMPORT_CHUNK = 500;

/** Supabase 읽기 한 쪽 크기 — 한 번에 1,000줄까지만 주므로 이 크기로 끝까지 페이지 */
export const INVENTORY_READ_PAGE = 1000;

/**
 * 시트 데이터가 시작하는 줄 번호(머리줄이 1행). 담기는 **품목 목록 안 차례**로 줄 번호를 매깁니다 —
 * 자세한 까닭과 한계는 lib/inventory/importFromSheets.ts 의 sheet_row 주석을 보세요.
 */
export const STOCK_SHEET_FIRST_DATA_ROW = 2;

/** it_stock_assets.source — 'sheet' = 시트에서 담은 줄 · 'app' = ③부터 앱이 만든 줄(DB 검사가 이 둘만 받음) */
export const STOCK_SOURCE_SHEET = 'sheet';
export const STOCK_SOURCE_APP = 'app';

/** it_stock_assets.updated_by — ①단계 담기가 적는 글자(50자 한도) */
export const STOCK_IMPORT_BY = '담기';

/** it_stock_assets.updated_by — write-through 가 적는 글자(= 앱이 시트에 쓴 값을 그대로 옮긴 줄) */
export const STOCK_WRITE_THROUGH_BY = '앱쓰기';

/**
 * it_stock_assets.app_deleted_by — ③ W-E2 에서 **앱이 지운 줄**에 적는 글자(SQL 67번 ⓒ, 50자 한도).
 * 지금은 지우기 길에 **사람 이름이 없어서**(`deleteAsset` 액션이 이름을 안 받음) 고정 글자를 적습니다 —
 * 이름을 받게 되면(W-F·W-G) 그 이름으로 바꾸세요. 사람 이름은 **DB·화면에만**(로그·창구 응답 금지).
 */
export const STOCK_APP_DELETED_BY = '앱삭제';

/** it_stock_assets.updated_by — ③ W-F1 에서 **앱이 만든 줄**에 적는 글자(50자 한도) */
export const STOCK_APP_CREATE_BY = '앱등록';

/**
 * it_stock_assets.app_deleted_by — ③ W-F1 에서 **방금 만들었는데 같은 번호가 이미 있어 되돌린 줄**(묘비).
 * 사람이 지운 것이 아니라 앱이 스스로 거둔 줄이라 `STOCK_APP_DELETED_BY`('앱삭제') 와 글자를 나눕니다.
 */
export const STOCK_APP_DUP_CANCEL_BY = '중복취소';

/**
 * ③ W-F2 — **품목 바꾸기**가 적는 글자(새 줄의 `updated_by` · 옛 줄의 `app_deleted_by`, 50자 한도).
 * 사람이 지운 것도 앱이 새로 만든 것도 아니라 위 두 글자와 나눕니다(목록·점검에서 "왜 이 줄이 묘비인가"를 알 수 있게).
 */
export const STOCK_APP_MOVE_BY = '품목바꾸기';

/** ③ W-F2 — 옛 줄에 묘비를 **못 찍어** 방금 만든 새 줄을 도로 거둘 때(`app_deleted_by`) */
export const STOCK_APP_MOVE_UNDO_BY = '품목바꾸기취소';

/** 로그 머리 — 로그에는 code·건수·ms 만 적습니다(자산번호·업체명·값 금지) */
export const INVENTORY_LOG_TAG = '[inventory-import]';

/** write-through 로그 머리 — 여기도 code·품목·ms 만(자산번호·값 금지) */
export const INVENTORY_WRITE_LOG_TAG = '[inventory-write]';

// ───────── 글자 길이 한도 — supabase/stock_assets_schema.sql 의 검사(check)와 **같아야 함**(고치면 둘 다) ─────────
//
// 넘는 줄을 담으면 그 묶음이 통째로 23514 로 거절되므로, 담기 전에 여기서 걸러 "담지 못한 줄 n"으로 셉니다.
// **값을 자르지 않습니다** — 자르면 대조가 늘 "다른 줄"로 보입니다(SQL 머리 주석).

export const STOCK_ASSET_ID_MIN = 1;

export const STOCK_FIELD_MAX = {
  asset_id: 60,
  spec_label: 300,
  model: 300,
  brand: 100,
  location: 200,
  serial_no: 200,
  history: 8000,
  screen: 100,
  sub_item: 200,
  gubun_code: 100,
  vga: 100,
  client_name: 300,
  end_date: 60,
  overhaul_date: 60,
  vendor: 200,
  purchase_price: 60,
  usage_class: 100,
  reserved_by: 100,
  reserved_at: 60,
  manager: 100,
  os: 300,
  cpu: 300,
  motherboard: 300,
  memory: 500,
  gpu: 500,
  ssd: 500,
  hdd: 500,
  power: 300,
  case_name: 300,
  sheet_fingerprint: 120,
  updated_by: 50,
} as const;

export const STOCK_MODEL_FIELD_MAX = {
  model_raw: 200,
  model_key: 200,
  screen: 60,
  item: 60,
  maker: 100,
  gubun: 100,
  origin: 60,
  note: 500,
  sheet_fingerprint: 120,
} as const;

/** 시트 줄 번호 한도(DB 검사와 같음) — 기기 줄은 2부터, 모델 사전은 1부터 */
export const STOCK_ROW_MIN = 2;
export const STOCK_MODEL_ROW_MIN = 1;
export const STOCK_ROW_MAX = 1000000;

/** 담기 상태 줄의 last_error_code 로 쓸 수 있는 글자(40자 한도 — DB 검사) */
export const INVENTORY_IMPORT_CODES = [
  /** 스위치가 꺼져 있음 */
  'switch_off',
  /** 다른 담기가 방금 돌았거나 돌고 있음 */
  'skipped',
  /** Supabase 설정이 없음 */
  'no_config',
  /** 표가 아직 없음(SQL 57번 전) */
  'no_table',
  /** 구글시트 설정(시트 ID·서비스계정)이 없음 */
  'no_sheet',
  /** 다섯 탭을 전부 못 읽음(읽기 한도 등) */
  'sheet_failed',
  /** '품목항목' 탭 머리줄이 달라짐 */
  'header_changed',
  /** DB 쓰기·읽기 실패 */
  'db_error',
  /** 그 밖 */
  'error',
] as const;
export type InventoryImportCode = (typeof INVENTORY_IMPORT_CODES)[number];

/** 모델 사전 탭 이름 — 로그·결과 표에서 품목(탭) 이름과 나란히 쓰는 글자 */
export const STOCK_MODEL_TAB_LABEL = '품목항목';

/**
 * ④ 거울 끊기 — '품목항목' 탭을 **일부러 안 읽었다**는 표시(`InventoryImportTab.code`).
 * `MODEL_DICT_USE_MIRROR` 가 false 일 때만 납니다. **읽기 실패(`read_fail`·`quota`·`no_sheet`)와 섞지 마세요** —
 * 화면이 "못 읽은 탭이 있어요" 로 알리면 사람이 고칠 것이 있다고 오해합니다.
 */
export const INVENTORY_TAB_MIRROR_OFF = 'mirror_off';

// ───────── ② 화면이 앱 DB 를 읽게 — 화면 목록·칸 묶음 (2026-12-17 M0-C) ─────────
//
// 설계 docs/tasks/2026-12-17-inventory-read-from-db.md §4-1(R2 되돌리기 두 겹) · §4-6(전송량).
// **읽는 곳은 lib/inventory/readSource.ts `readInventoryAssets` 한 곳뿐**입니다 —
// 화면·서버 액션이 INVENTORY_READ_SOURCE 를 직접 보고 갈라지게 만들지 마세요(갈래가 45군데로 흩어집니다).

/**
 * 앱 DB 로 읽을 수 있는 **화면 이름**(scope). 이름을 지어 두는 까닭 = 되돌리기를 **화면 하나씩** 하려고(R2).
 * 새 화면을 옮길 때 여기에 이름을 한 줄 더하고, 그 화면이 `readInventoryAssets('<이름>')` 를 부릅니다.
 */
export type InventoryReadScope =
  /** M1 — PC 세대·교체 검토 (/pc-lifecycle) */
  | 'pc-lifecycle'
  /** M1 — 판매리스트 (/sales) */
  | 'sales'
  /** M2 — 재고 현황판 (/inventory-status) */
  | 'inventory-status'
  /** M2 — 홈 IT재고 카드 */
  | 'home-card'
  /** M2 — 입고 📊 통계 */
  | 'receiving-stats'
  /** M2 — 입고 화면의 IT재고 칸 */
  | 'receiving-inventory'
  /** M2 — 자산 이력의 빈 '무엇' 칸 채우기 */
  | 'asset-history'
  /** M2 — 청구 "IT재고에서 시리얼로 찾기" */
  | 'billing-serial'
  /** M3 — IT 재고 리스트 (/) */
  | 'inventory'
  /** M3 — 확인서 회수 기기 구분·사양(출고 예정 '들어올 예정' 재료 — lib/stockForecast/returnDeviceLoad.ts) */
  | 'stock-forecast'
  /** M3 — 임대중인데 IT재고에 없는 기기 **점검**(/rentals 맨 아래 상자 — 등록 쪽은 늘 구글시트) */
  | 'rental-gap'
  /** M3 — 외부AS이관 기기 찾기(자산번호 한 개) */
  | 'external-as'
  /** ③ W-B — 영업웹 IT 재고 목록 창구(it-stock/1, lib/stockExport/serve.ts) */
  | 'export-stock'
  /** ③ W-B — 영업웹 기기 상세 창구(it-device/1, lib/stockExport/deviceServe.ts — 요청받은 품목 하나만 읽음) */
  | 'export-device'
  // ───── ③ W-E1(2026-12-19) — **쓰기 직전에 "지금 값"을 읽는 곳**(②가 미룬 M4). 쓰기는 아직 전부 구글시트입니다.
  //   설계 docs/tasks/2026-12-19-inventory-write-to-db.md §4 W-E 표 ⓐ~ⓖ · W15.
  //   ★ 이 일곱은 **W-E2(줄 수정을 앱 DB 로)와 가까이** 켜세요 — 읽기만 먼저 켜면 `listAllAssets` 가 덤으로 갈아 주던
  //     **쓰기용 줄 번호 색인**(sheets.ts getCache)이 안 갱신돼 `updateAssetInSheet`·`createAssetInSheet` 가 색인을
  //     스스로 새로 만듭니다(구글 읽기가 오히려 늘 수 있음 — 설계 §3-1 ⑥).
  /** ③ W-E1 ⓐ — 자산번호로 기존 기기 찾기(app/actions.ts lookupKnownAsset — 입고 등록 폼·청구·일정 창 미리 채우기) */
  | 'asset-action'
  /** ③ W-E1 ⓑ — 출고 준비(app/shipment-prep/reportActions.ts — 기기 조회 + 재고 반영 전 그 줄 읽기) */
  | 'prep-stock'
  /** ③ W-E1 ⓒ — 반출 회수 입고(lib/withdrawal/stock.ts — 실행·미리 보기) */
  | 'withdrawal-stock'
  /** ③ W-E1 ⓓ — 오버홀 판·CMD 자동 처리(lib/overhaulSpec/source.ts readOverhaulInventory) */
  | 'overhaul'
  /** ③ W-E1 ⓔ — 실재고 조사(app/stocktake/actions.ts — 조사 시작·위치 목록·사진 반영) */
  | 'stocktake'
  /** ③ W-E1 ⓕ — 입고완료의 귀환자산 판별(app/receiving/actions.ts findExistingAsset) */
  | 'receiving-complete'
  /** ③ W-E1 ⓖ — 확인서·출고 준비가 쓰는 자산번호 색인(lib/inventory/assetIndex.ts — 5분 공유 캐시) */
  | 'asset-index'
  /** 2026-12-23 — 영업 확인서 출력 창이 그 확인서 자산번호의 사양·구분을 읽음(app/confirm-form/salesPrintStockActions.ts, 읽기만) */
  | 'sales-print';

/**
 * **앱 DB 로 읽는 화면 목록** — 비어 있으면 `INVENTORY_READ_SOURCE` 가 'db' 여도 **전부 구글시트**입니다.
 *
 * 되돌리기 두 겹(R2): ⓐ 위 `INVENTORY_READ_SOURCE = 'sheets'` 한 줄이면 전부 시트로,
 * ⓑ 사고가 난 화면 하나만 되돌리려면 **이 목록에서 그 이름만** 빼면 됩니다.
 * 목록을 늘리는 커밋은 **사용자 승인 뒤**(묶음마다 배포하고 눈으로 숫자를 견준 뒤 다음 화면).
 */
export const INVENTORY_DB_SCOPES: readonly InventoryReadScope[] = [
  // 2026-12-18 M1 — 읽기만 하고(시트·DB 쓰기 0) 숫자가 밖으로 안 나가는 작은 화면 둘부터.
  // 두 화면 모두 "📦 n분 전 재고 기준" 띠로 언제 담은 값인지 보여 줍니다(lib/inventory/freshness.ts).
  'pc-lifecycle',
  'sales',
  // 2026-12-18 M2 — 재고 숫자를 **보여 주기만** 하는 화면들(여전히 시트·DB 쓰기 0, 영업웹 창구는 안 건드림).
  // 띠는 재고가 **본문**인 재고 현황판에만 답니다 — 홈 카드·입고·자산 이력·청구는 재고가 보조라 띠를 안 붙입니다
  // (못 읽었을 때는 거기서도 예전과 같은 "못 읽었어요" 띠·오류가 뜹니다 — "0대"로 보이지 않게).
  'inventory-status',
  'home-card',
  'receiving-stats',
  'receiving-inventory',
  'asset-history',
  'billing-serial',
  // 2026-12-18 M3 — **읽기만 하는 곳**을 마저(쓰기가 섞인 화면은 그대로 구글시트 — ③에서 같이 옮김).
  // 셋 다 재고가 **보조**라 "n분 전 재고 기준" 띠를 안 붙입니다(못 읽으면 그 화면의 기존 오류·'모름'이 알림).
  'stock-forecast',
  'external-as',
  // 2026-12-18 M3-A — **write-through**(시트 쓰기 성공 뒤 그 줄만 앱 DB 에도 적기, lib/inventory/writeThrough.ts)를
  // 넣은 뒤에 켰습니다. 그 전에는 「시트에 썼는데 화면은 최대 10분 옛 값」이라 사람이 저장이 안 된 줄 알고 또 눌렀습니다.
  //   · 'inventory'(IT 재고 리스트 `/`) — 띠 「📦 n분 전 재고 기준」을 보여 줍니다(재고가 본문인 화면).
  //   · 'rental-gap'(임대중인데 재고에 없는 기기 점검) — 등록도 createAssetInSheet 라 거울이 걸려 바로 목록에서 빠집니다.
  // **되돌리기** = 이 두 줄을 빼거나(그 화면만), INVENTORY_READ_SOURCE 를 'sheets' 로(전부).
  //   write-through 자체를 끄려면 INVENTORY_WRITE_THROUGH = false 한 줄.
  'rental-gap',
  'inventory',
  // ③ W-B(2026-12-19) — 영업웹 창구 둘의 읽기 소스. 켜면 읽기 앞에 담기를 깨우고(8초까지),
  // 담기가 3시간보다 낡았으면 503 sheet_unavailable(응답 모양·code·Retry-After 는 그대로).
  // **따로 켜고 따로 되돌립니다** — 되돌리기 = 그 줄을 다시 주석 처리(코드는 예전 길로 돌아감).
  //   · 'export-stock'(it-stock/1 목록·출고 예정) — 2026-12-19 켬(사용자 "영업팀꺼도 진행해", integration-rules 조건부 통과).
  //   · 'export-device'(it-device/1 견적용 상세) — 2026-12-19 켬. W-E 가 사양(B)을 앱 DB 로 옮기므로 **그 전에** 켜야 영업웹 견적 사양이 안 낡습니다.
  // ★ 조건 A(연동희): deviceServe 가 노트북·데스크탑을 'detail' 로 읽는 것을 'list' 로 내리지 말 것 —
  //   내리면 부품 칸이 비어 specStatus 가 'none' 이 되고 영업웹이 견적 넣기를 막습니다.
  'export-stock',
  'export-device', // 2026-12-19 켬 — W-E(사양·줄 수정)를 켜기 전에 먼저(연동희: 안 켜면 영업웹 견적 사양이 낡음)
  // ③ W-E1(2026-12-19) — 쓰기 판단에 쓰는 읽기 일곱. **2026-12-20 켰습니다**.
  //   켜는 커밋은 사용자 승인 뒤이고, 켜기 전에 꼭 볼 것:
  //    ⓐ `/inventory-migration` 의 **겹친 자산번호 0**(2026-12-17 실측 12건) — 겹친 번호는 앱 DB 가 "앞 탭 · 뒤 줄" 한 줄만 골라 줍니다.
  //    ⓑ 담기가 10분 안에 돌고 있는지(띠 「📦 n분 전 재고 기준」). 사람이 구글시트를 직접 고치면 그만큼 낡은 값을 봅니다 —
  //       그래도 **잘못 쓰지는 않습니다**: updateAssetInSheet 가 쓰기 직전 그 줄을 다시 읽어 before 와 달라 **충돌(거절)** 로 끝납니다.
  //    ⓒ W-E2(줄 수정을 앱 DB 로)와 **가까이** 켤 것(위 ★ 줄 번호 색인).
  'asset-action',
  'prep-stock',
  'withdrawal-stock',
  'overhaul',
  'stocktake',
  'receiving-complete',
  'asset-index',
  'sales-print', // 2026-12-23 확인서 출력 종이 — 그 확인서 자산번호만 읽음(쓰기 0)
];

/** 칸 묶음에 쓸 수 있는 칸 이름 — 값 칸(위 STOCK_FIELD_MAX) + 줄 열쇠 두 칸. 오타는 TypeScript 가 잡습니다 */
type StockReadColumn = keyof typeof STOCK_FIELD_MAX | 'category' | 'sheet_row';

/**
 * **화면마다 읽을 칸 묶음**(R12 · §4-6 전송량). Supabase 전송량은 영업웹·택배와 한 통(월 250GB)을 쓰므로,
 * 2,900줄짜리 목록을 **모든 칸**으로 읽는 길을 화면에 열어 두지 않습니다.
 *
 * 왜 이렇게 나눴나(한 줄): **화면에 보이거나 판정에 쓰는 칸만 `list` 에 두고, 길고 한 대만 볼 때 쓰는 상세 사양·금액은 `detail` 로 미룹니다.**
 *  - `count`  = 상태별 대수만 셀 때. 상태는 **위치 + 비고**로 매번 계산하므로 둘은 뺄 수 없고(lib/inventory/status.ts),
 *               `asset_id` 는 '수리 보냄'(입고 대장)과 맞추는 열쇠라 같이 둡니다(60자라 전송량에 거의 안 보탬).
 *  - `list`   = 목록·거르기·현황판·통계·PC 세대. 표에 보이는 칸 + 구분/사양 등급 판정에 쓰는 칸까지.
 *  - `detail` = `Asset` 이 가진 **모든 칸**. 오버홀 펼침(OS·CPU·메인보드 …)과 업체명·금액이 여기 있습니다.
 *               지금 쓰는 곳은 **IT 재고 리스트(`/`) 하나뿐**입니다 — 목록에서 기기를 누르면 바로 열리는
 *               **기기 상세 창**(components/AssetDetailModal.tsx)이 이 칸들을 그리고, **엑셀 내려받기**가
 *               `RAM(GB)`·`저장용량(GB)`(= DB memory·ssd·hdd) 칸을 내보내기 때문입니다.
 *               `list` 로 읽으면 그 칸들이 **조용히 빈칸**이 됩니다(값이 없어진 것처럼 보임) → 회귀.
 *               ★ 2,900줄을 이 묶음으로 읽으면 `list` 보다 한 번에 대략 두 배를 받습니다. 전송량이 문제가 되면
 *                 다음 할 일은 **상세 창이 그 한 대만 `detail` 로 따로 읽게** 바꾸고 `/` 를 `list` 로 내리는 것입니다
 *                 (설계 M3-B) — 그때 엑셀의 RAM·저장용량 칸을 어떻게 할지 사용자에게 먼저 물어야 합니다.
 *
 * **`history`(비고)는 어느 묶음에서도 못 뺍니다** — 상태·'새기기'·악성·회수 토막·실재고 배지 판정이 전부 이 글자를 봅니다.
 * `vga`·`extra` 는 `Asset` 에 자리가 없어 어느 묶음에도 없습니다(읽지 않음).
 *
 * ★ **좁혀 읽으면 Asset 에서 비는 칸**(2026-12-18 M1 실측 — 안 읽은 칸은 시트가 빈칸일 때와 같은 값):
 *  - `list` 로 읽으면 — `ram`·`storage`·`ssd`·`hdd`·`os`·`motherboard`·`gpu`·`power`·`caseName`·`manager`·
 *    `vendor`·`purchasePrice`·`clientName`·`endDate`·`overhaulDate`·`usageClass` 가 **빈 글자**가 됩니다.
 *    (상태·새기기·악성·구분·사양 등급·CPU 종류·화면크기·예약은 `list` 로도 **전부 같습니다** — 기계로 견줌)
 *  - `count` 로 읽으면 위에 더해 — `spec`='확인필요' · `cpuType`='미상' · `gubunCode`·`specLabel`·`model`·`brand`·
 *    `serialNo`·`screen`·`cpu`·예약·`sheetRow` 가 빕니다(**상태는 그대로 맞습니다**). **대수만 세는 곳에만** 쓰세요.
 * 새 화면을 옮길 때는 **그 화면이 그리거나 판정에 쓰는 칸이 묶음에 다 있는지** 보고, 모자라면 여기에 칸을 더하세요.
 */
export const STOCK_READ_SETS = {
  count: ['category', 'asset_id', 'location', 'history'],
  list: [
    'category',
    'sheet_row',
    'asset_id',
    'location',
    'history',
    'model',
    'brand',
    'serial_no',
    'spec_label',
    'gubun_code',
    // 오버홀 펼침 CPU(R) — 긴 칸 중 유일하게 목록에서도 씁니다: PC 세대 판정(lib/pcLifecycle/cpuGen.ts 가 사양 B 와 견줌)과
    // IT 재고 리스트의 노트북 'CPU 종류' 셈(components/InventoryPage.tsx)·엑셀 내려받기가 Asset.cpu 를 봅니다. (2026-12-18 M1)
    'cpu',
    'screen',
    'sub_item',
    'reserved_by',
    'reserved_at',
  ],
  detail: [
    'category',
    'sheet_row',
    'asset_id',
    'location',
    'history',
    'model',
    'brand',
    'serial_no',
    'spec_label',
    'gubun_code',
    'screen',
    'sub_item',
    'reserved_by',
    'reserved_at',
    'os',
    'cpu',
    'motherboard',
    'memory',
    'gpu',
    'ssd',
    'hdd',
    'power',
    'case_name',
    'manager',
    'vendor',
    'purchase_price',
    'client_name',
    'end_date',
    'overhaul_date',
    'usage_class',
  ],
} as const satisfies Record<string, readonly StockReadColumn[]>;

/** 칸 묶음 이름 — `readInventoryAssets(scope, { fields })` 가 받는 값 */
export type InventoryFieldSet = keyof typeof STOCK_READ_SETS;

/** 읽기 입구 로그 머리 — code·scope·건수·ms 만(자산번호·업체명·비고 값 금지) */
export const INVENTORY_READ_LOG_TAG = '[inventory-read]';

/**
 * **읽을 때 빈 화면크기(인치)를 모델 사전으로 채우기** — 2026-12-24(사용자 신고 "인치 적기가 안 먹혀").
 *
 * ③에서 앱 DB 가 원본이 된 뒤로 화면의 인치는 `it_stock_assets.screen` 에 **저장된 글자**입니다.
 * 모델 사전(품목항목)에 인치를 넣어도 **이미 저장된 줄을 다시 계산하는 길이 없어**(담기는 앱이 만든 줄·`app_fields`
 * 에 잡힌 줄을 일부러 안 덮음) 영영 빈 칸으로 남았습니다. 그래서 `lib/inventory/readSource.ts` 가 **보여 줄 때만**
 * 빈 칸을 채웁니다 — **저장은 하지 않습니다**(앱 DB·구글시트 쓰기 0).
 *
 * - 계산은 쓰기 길과 **같은 함수**(`derive.deriveScreenInch`·`deriveMonitorSpec`) · 사전은 요청 하나에 **한 번**만 읽음
 * - **빈 칸만** 채우고 계산이 '' 면 저장값 그대로 · 사전을 못 읽으면 통째로 건너뜀(목록을 막지 않음)
 * - 늘어나는 비용 = 앱 DB 읽기 **화면당 1번**(약 290줄). 구글시트·네이버·카톡·works 호출은 **0 증가**.
 *
 * 비상 끄기 = **이 줄을 false 로** 한 줄 커밋 → `readFromDb` 가 첫 줄에서 건너뛰어 **지금과 글자까지 같아집니다**.
 */
export const INVENTORY_COMPUTE_SCREEN_ON_READ = true;
