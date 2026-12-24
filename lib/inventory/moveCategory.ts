/**
 * IT 재고 — **품목 바꾸기**(모니터로 잘못 등록한 걸 노트북으로 …)를 **앱 DB 안에서** 하기
 * (③단계 W-F2, 설계 `docs/tasks/2026-12-20-category-move-to-db.md` — 맨 위 결정 표 M1~M20 이 본문보다 우선).
 *
 * 부르는 곳은 `lib/inventory/rowUpdate.ts updateInventoryAsset` **한 곳**이고, 갈래(시트냐 앱 DB 냐)도 거기서만 집니다.
 * 스위치는 `config.inventoryMoveToDb(옛 품목, 새 품목)` — 꺼져 있으면 이 파일은 **한 번도 안 불립니다**.
 *
 * ── 구글시트·네이버·카톡·works·영업웹 호출 0 ──
 *   이 파일은 `updateAssetInSheet`·`createAssetInSheet`·`deleteRowAt`·`moveRowToCategory`·`fillAutoFormulas`·
 *   `fillNewRows`·`writeCells` 를 **import 하지 않습니다**. `./sheets` 에서 가져오는 것은 **오류 모양**(`SheetWriteRefused`)과
 *   **돌려주는 타입**(`SheetUpdateOutcome`) 둘뿐이라 시트를 부르는 코드가 아닙니다.
 *   지금 시트 길은 품목 바꾸기 한 번에 **읽기 2 · 쓰기 2**(새 탭 append + 옛 탭 줄 지우기)를 쓰는데, 여기서는 **0** 입니다.
 *
 * ── 왜 "같은 줄의 category 한 칸만" 이 아닌가(M2) ──
 *   ⓐ 표의 유일 열쇠가 `(category, sheet_row)` 라 **새 품목 탭의 같은 줄 번호와 부딪칩니다**(23505).
 *   ⓑ 옛 탭 **시트 줄이 그대로 남아** 다음 담기가 그 자리를 "새 줄"로 보고 **유령 기기**를 만듭니다.
 *   그래서 차례는 **① 새 품목에 새 줄 → ② 옛 줄에 묘비**(`app_deleted_at`)입니다. 묘비가 그 자리를 계속 차지해 유령이 안 생깁니다.
 *
 * ── 차례를 뒤집으면 안 되는 까닭(M7) ──
 *   묘비를 먼저 찍고 만들기가 실패하면 **살아 있는 줄이 한 줄도 없어 기기가 통째로 사라집니다.**
 *   그래서 "원자적(둘 다 아니면 아무것도)" 대신 "**되돌릴 수 있게**" 를 택했습니다 — 최악이어도 **같은 번호 두 줄**이고,
 *   두 줄인 동안 그 기기는 줄 수정이 거절되며(안전) 빨간 띠·점검 목록에 바로 뜹니다.
 *
 * ── 옛 품목 시트 줄은 **그대로 둡니다**(M12) ──
 *   지우면 그 탭 아래 줄 번호가 전부 밀려 앱이 고쳐 둔 값이 남의 기기에 붙습니다(★1).
 *   그래서 옮긴 기기는 **옛 탭 구글시트에 영영 남아 보입니다** — 앱 목록이 맞는 값입니다.
 *
 * ── 🔴 외길 ──
 *   옮긴 기기는 `sheet_row` 가 빈 **앱이 만든 줄**이 됩니다(W-F1 과 같은 선). 스위치를 내려도 그 기기는 시트에 없습니다.
 */
import 'server-only';

import type { Asset } from '@/lib/types';
import {
  STOCK_VALUE_FIELDS,
  insertAppStockAsset,
  markStockAssetAppDeleted,
  readModelScreenEntries,
  readStockAssetCarryValues,
  type RowUpdateDbRow,
  type StockValueField,
} from './assetStore';
import { whatOf } from './assetWhat';
import { INVENTORY_WRITE_LOG_TAG, STOCK_APP_MOVE_BY, STOCK_APP_MOVE_UNDO_BY, inventoryMoveToDb } from './config';
import { deriveMovedCells, isPcCategory, isScreenDerived, tidySpace, type ModelScreenEntry } from './derive';
import { logAssetMovement } from './movements';
import {
  NO_TABLE_TEXT,
  ROW_CHANGED_TEXT,
  cellsOf,
  colsOf,
  dbConflictError,
  dbText,
  storedText,
} from './rowCells';
import { ROLE_LABELS, assetRoleValues, findMoveConflict } from './sheetCellPlan';
import { SheetWriteRefused, type SheetUpdateOutcome } from './sheets';
import { checkSpecLabel } from './specLabel';
import { parseLocationStatus_ } from './status';

/** 섞인 상태(한쪽만 앱 DB) — 지금 다섯 품목이 전부 켜져 있어 **한 번도 안 걸립니다**(설계 M16) */
export function moveMixedText(from: string, to: string): string {
  return (
    `${from} → ${to} 품목 바꾸기는 지금 할 수 없어요 — 두 품목이 서로 다른 곳(앱·구글시트)에 적히는 중이에요. ` +
    `${to}로 새로 등록한 뒤 원래 ${from} 줄을 지워 주세요.`
  );
}

const UNCERTAIN_CREATE_TEXT =
  'IT재고(앱 DB)에 새 품목 줄을 만들었는지 확인이 안 됐어요 — 목록을 새로 고쳐 보고, 같은 자산번호가 두 줄이면 재고 DB 옮기기 › 점검에서 정리해 주세요.';
const UNCERTAIN_TOMB_TEXT =
  '새 품목 줄은 만들었는데 원래 줄을 지웠는지 확인이 안 됐어요 — 목록을 새로 고쳐 보고, 같은 자산번호가 두 줄이면 원래 품목 줄을 지워 주세요.';

function partialText(from: string, to: string): string {
  return (
    `${to}에 새 줄은 만들었는데 원래 ${from} 줄을 못 지웠어요 — 같은 자산번호가 두 줄이에요. ` +
    `목록에서 원래 ${from} 줄을 지워 주세요.`
  );
}

/**
 * 품목 바꾸기(앱 DB). 돌려주는 모양·던지는 오류는 **시트 길 `moveRowToCategory` 와 같습니다**
 * (`{ written: [], warnings, moved: true }` · `SheetWriteRefused('partial')`) — 그래서
 * `app/actions.ts`·`components/InventoryPage.tsx` 는 **한 글자도 안 바뀌었습니다**(M18).
 *
 * @param row   `rowUpdate` 가 이미 읽어 둔 **옛 줄**(id·품목·updated_at·값 17칸)
 * @param asset 화면이 보낸 새 값(품목이 바뀐 것)
 * @param before 수정 창을 열 때의 값 — 있으면 동시 수정 검사(없으면 건너뜀, 시트 길과 같음)
 */
export async function moveCategoryInDb(
  row: RowUpdateDbRow,
  asset: Asset,
  before?: Asset,
): Promise<SheetUpdateOutcome> {
  const from = row.category;
  const to = asset.category;
  const t0 = Date.now();

  // 0-b 스위치 — 부르는 쪽(rowUpdate)이 이미 봤지만, 다른 길로 들어와도 시트가 아닌 곳에 쓰지 않게 한 겹 더
  if (!inventoryMoveToDb(from, to)) throw new SheetWriteRefused('invalid', moveMixedText(from, to));

  // 사양(B)은 옛·새가 **둘 다 노트북·데스크탑일 때만** 가져갑니다(모니터 '삼성 24인치' 가 노트북 B칸으로 가지 않게 — 시트 길과 같은 규칙)
  const carrySpec = isPcCategory(from) && isPcCategory(to);

  // ── 0-c 나머지 값 칸 읽기(구입처·매입가·담당자·오버홀 펼침 …) ──
  //   줄 수정 길은 목록에 쓰는 칸만 읽습니다. 품목 바꾸기는 **새 줄을 만드는 것**이라 나머지도 같이 옮겨야 합니다(M11).
  const carry = await readStockAssetCarryValues(row.id);
  if (carry.kind === 'no_table') throw new Error(NO_TABLE_TEXT);
  if (carry.kind === 'not_found') throw new SheetWriteRefused('conflict', ROW_CHANGED_TEXT);
  if (carry.kind !== 'ok') {
    throw new Error(`IT재고(앱 DB)를 못 읽었어요(${carry.code}) — 아무것도 안 바꿨어요.`);
  }
  // 두 번 읽는 사이에 누가 바꿨으면 **옛 값을 베껴 담게** 됩니다 — 그러느니 멈춥니다
  if (carry.updatedAt !== row.updatedAt) throw new SheetWriteRefused('conflict', ROW_CHANGED_TEXT);

  // ── 0-d 동시 수정 검사 — 시트 길과 **같은 순수 함수**(사본 금지, M19) ──
  if (before) {
    const c = findMoveConflict({
      cols: colsOf(from),
      current: cellsOf(row),
      desired: assetRoleValues(asset, carrySpec),
      before: assetRoleValues(before, carrySpec),
    });
    if (c) throw dbConflictError(c.role, c.current);
  }

  // ── 0-e 새 줄 값 만들기(§6-1 — ① 옛 값 바탕 → ② 화면 값 → ③ 새 품목 기준 다시 계산) ──
  const warnings: string[] = [];

  // ① 바탕 — 값 칸 29개를 **전부** 옮겨 담습니다(안 읽은 칸은 없음: carry 가 나머지를 덮음)
  const values: Partial<Record<StockValueField, string>> = {};
  for (const f of STOCK_VALUE_FIELDS) {
    const kept = carry.values[f];
    values[f] = kept !== undefined ? kept : storedText(row, f);
  }

  // ② 화면이 보낸 칸 — 자산번호는 **안 바뀝니다**(수정에서 번호 바꾸기는 이미 거절). 비고는 `.trim()` 만(dbText 규칙)
  values.location = dbText('location', asset.location);
  values.history = dbText('history', asset.history);
  values.model = dbText('model', asset.model);
  values.brand = dbText('brand', asset.brand);
  values.serial_no = dbText('serial_no', asset.serialNo);

  // ③-1 사양(PC라벨) 형식 검사 — PC↔PC 로 옮길 때 사람이 적은 값만(시트 길 `createAssetInSheet` 과 같은 검사)
  const typedSpec = carrySpec ? tidySpace(asset.specLabel ?? '') : '';
  if (typedSpec) {
    const specError = checkSpecLabel(typedSpec);
    if (specError) throw new SheetWriteRefused('invalid', `사양(PC라벨) 칸: ${specError}`, { field: ROLE_LABELS.spec });
  }

  // ③-2 네 칸 다시 계산 — 순수 `./derive deriveMovedCells` **한 곳**(Node 로 품목 조합을 바로 시험할 수 있게)
  //   모델 사전을 못 읽어도 **옮기기를 막지 않습니다**(새 기기 등록과 같은 판단) — 화면크기만 비우고 경고.
  let entries: readonly ModelScreenEntry[] | null = null;
  if (isScreenDerived(to)) {
    const dict = await readModelScreenEntries();
    if (dict.kind === 'ok') entries = dict.entries as readonly ModelScreenEntry[];
    else {
      // ★ "모델명을 다시 저장하면 채워져요" 는 거짓말입니다(2026-12-24 — `createRow.ts` 와 같은 글로 맞춤):
      //   `rowUpdate` 는 모델명이 **실제로 바뀐 때**만 다시 계산하므로 같은 글자를 저장하면 아무 일도 안 납니다.
      warnings.push('모델 사전(품목항목)을 못 읽어 화면크기를 비워 뒀어요 — 목록을 다시 읽을 때 사전에서 채워 보여 줘요.');
    }
  }
  const derived = deriveMovedCells({
    from,
    to,
    assetId: values.asset_id ?? '',
    model: values.model ?? '',
    brand: values.brand ?? '',
    screenTyped: asset.screen ?? '',
    specTyped: typedSpec,
    subItem: storedText(row, 'sub_item'),
    entries,
  });
  values.spec_label = derived.spec_label;
  values.screen = derived.screen;
  values.gubun_code = derived.gubun_code;
  values.sub_item = derived.sub_item;

  // ── ① 새 품목에 새 줄 ──
  //   ★ `ignoreIds` 에 **옛 줄 id** 를 넘깁니다 — 묘비는 아직 안 찍었으므로 "넣은 뒤 겹침 다시 세기"가
  //     자기 자신을 보고 스스로 되돌려 **100% 실패**합니다(설계 M6). 중복 막이(`createGuard`)는 **안 부릅니다**(같은 까닭).
  const created = await insertAppStockAsset({
    category: to,
    values,
    by: STOCK_APP_MOVE_BY,
    ignoreIds: [row.id],
  });
  if (created.kind === 'no_table') throw new SheetWriteRefused('invalid', NO_TABLE_TEXT);
  if (created.kind === 'duplicate') {
    const tail = created.rolledBack
      ? '아무것도 안 바꿨어요.'
      : '게다가 방금 만든 줄을 되돌리지 못했어요 — 재고 DB 옮기기 › 점검에서 정리해 주세요.';
    throw new SheetWriteRefused('invalid', `같은 자산번호를 쓰는 줄이 이미 또 있어요(${created.where}) — ${tail}`);
  }
  if (created.kind === 'failed') {
    if (created.code === 'too_long') {
      throw new SheetWriteRefused('invalid', '적은 글자가 칸 길이를 넘었어요 — 아무것도 안 바꿨어요.');
    }
    throw new SheetWriteRefused('invalid', `IT재고(앱 DB)에 ${to} 줄을 못 만들었어요(${created.code}) — 아무것도 안 바꿨어요.`);
  }
  // '모름' = 줄이 생겼을 수도 있음 → `partial` 로 던져야 `app/actions.ts` 가 색인을 비우고 목록을 다시 그립니다(diff 0 유지)
  if (created.kind === 'uncertain') throw new SheetWriteRefused('partial', UNCERTAIN_CREATE_TEXT);
  if (created.dupCheck === 'unknown') {
    warnings.push(
      '옮기기는 했는데 같은 자산번호가 또 있는지 다시 못 봤어요 — 재고 DB 옮기기 › 점검에서 겹친 자산번호를 확인해 주세요.',
    );
  }

  // ── ② 옛 줄에 묘비(처음 읽은 updated_at 조건부 — 그 한 줄이 29칸 전부를 지켜 줍니다) ──
  const tomb = await markStockAssetAppDeleted({ id: row.id, updatedAt: row.updatedAt, by: STOCK_APP_MOVE_BY });
  if (tomb.kind !== 'written') {
    // ★ '모름'(uncertain)일 때는 **되돌리지 않습니다** — 묘비가 사실은 찍혔을 수 있고, 그때 새 줄까지 거두면
    //   살아 있는 줄이 **한 줄도 없어 기기가 통째로 사라집니다**(M7 이 막으려는 바로 그 일).
    //   확실히 안 찍힌 때(conflict·no_table·failed)만 되돌립니다.
    if (tomb.kind === 'uncertain') {
      console.warn(`${INVENTORY_WRITE_LOG_TAG} code=move_tomb_uncertain from=${from} to=${to} ms=${Date.now() - t0}`);
      // `partial` = 새 줄은 확실히 생겼음 → 색인 비우기·목록 다시 그리기까지 같이(app/actions.ts diff 0)
      throw new SheetWriteRefused('partial', UNCERTAIN_TOMB_TEXT);
    }
    const undo = await markStockAssetAppDeleted({
      id: created.id,
      updatedAt: created.updatedAt,
      by: STOCK_APP_MOVE_UNDO_BY,
    });
    if (undo.kind !== 'written') {
      console.error(`${INVENTORY_WRITE_LOG_TAG} code=move_partial from=${from} to=${to} ms=${Date.now() - t0}`);
      throw new SheetWriteRefused('partial', partialText(from, to));
    }
    console.warn(`${INVENTORY_WRITE_LOG_TAG} code=move_rolled_back from=${from} to=${to} ms=${Date.now() - t0}`);
    if (tomb.kind === 'conflict') throw new SheetWriteRefused('conflict', ROW_CHANGED_TEXT);
    if (tomb.kind === 'no_table') throw new Error(NO_TABLE_TEXT);
    if (tomb.code === 'too_long') throw new SheetWriteRefused('invalid', '적은 글자가 칸 길이를 넘었어요 — 아무것도 안 바꿨어요.');
    throw new Error(`IT재고(앱 DB)에서 원래 줄을 못 지웠어요(${tomb.code}) — 아무것도 안 바뀌었어요.`);
  }

  // ── ④ 자산 이력 **한 줄만** ──
  //   글자·값이 시트 길(`createAssetInSheet` 의 품목 바꾸기 갈래)과 같습니다.
  //   ★ `toLocation` 을 null 로 바꾸지 말 것 — `lib/assetOutbound.ts` 가 `toLocation==='임대중' && fromLocation!=='임대중'`
  //     일 때만 "나감"으로 셉니다. 품목만 바꾸면 from = to 라 안 세지만, null 로 두면 "품목을 바로잡으면서 같이
  //     임대중으로 내보낸" 진짜 출고가 집계에서 빠집니다(M10).
  //   ★ 묘비 쪽에는 이력을 **안 남깁니다** — `deleteInventoryAsset` 을 재사용하면 `앱에서 삭제됨`(to `삭제됨`) 줄이 하나 더 생겨
  //     `assetOutbound` 가 그것을 "임대중에서 돌아옴"으로 읽어 같은 날 나감 한 대를 깎습니다(M9).
  const oldLocation = storedText(row, 'location');
  const logged = await logAssetMovement({
    assetNumber: values.asset_id ?? asset.assetId,
    category: to,
    fromLocation: oldLocation || null,
    toLocation: asset.location || null,
    fromStatus: parseLocationStatus_(oldLocation, from, storedText(row, 'history')).status,
    toStatus: parseLocationStatus_(asset.location, to, asset.history).status,
    memo: '품목 변경(다른 시트로 이동)',
    // 방금 **저장한 값**으로(구분·화면크기·사양이 앱 계산 값이라 화면에 보이는 것과 같아집니다)
    what: whatOf({
      category: to,
      gubunCode: values.gubun_code,
      specLabel: values.spec_label,
      model: values.model,
      screen: values.screen,
      subItem: values.sub_item,
    }),
  });
  if (!logged) warnings.push('품목은 바꿨는데 자산 이력(품목 변경)에 못 남겼어요.');

  console.info(`${INVENTORY_WRITE_LOG_TAG} code=move_ok from=${from} to=${to} ms=${Date.now() - t0}`);
  return { written: [], warnings, moved: true };
}
