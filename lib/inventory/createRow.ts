/**
 * IT 재고 — **새 기기 한 줄 만들기 입구**(③단계 W-F1, 설계 `docs/tasks/2026-12-19-inventory-write-to-db.md` §4 W-F).
 *
 * 부르는 쪽(`app/actions.ts createAsset` · `lib/inventory/rentalGapRegister.ts`)은 **이 파일만** 부릅니다.
 * 어디에 만들지(구글시트 ↔ 앱 DB)는 **여기 한 곳**에서 갈라집니다 — 화면·서버 액션이 스위치를 직접 보면
 * 갈래가 수십 곳으로 흩어져 한쪽만 고쳐지고 값이 조용히 어긋납니다(줄 수정 `./rowUpdate` 와 같은 방식).
 *
 * ── 스위치(세 겹) ──
 *   `inventoryCreateToDb(품목)` = `INVENTORY_WRITE_SOURCE==='db'` + scope `'create'` + 그 품목이 `'row-update'` 로도 켜져 있을 것.
 *   하나라도 아니면 **예전 그대로 구글시트**(`./sheets createAssetInSheet` — 그 파일은 이번 조각에서 한 글자도 안 고쳤습니다).
 *
 * ── 🔴 여기부터가 외길입니다 ──
 *   앱이 만든 줄은 **구글시트에 없습니다**(`sheet_row` 가 빈 값 · `source='app'`). 스위치를 내리면 그다음 등록부터
 *   다시 시트로 가지만, **이미 앱에만 만든 기기는 시트에 영영 없습니다**(설계 §3-4 🔴).
 *
 * ── ★ `created`(시트 줄 번호)를 주지 않습니다 ──
 *   앱 DB 길은 `where:'db'` 를 돌려주고 `rowNumber` 는 늘 `null` 입니다. 부르는 쪽은 그때
 *   **`fillAutoFormulas`(시트 본보기 줄에서 수식 칸 복사)를 부르면 안 됩니다** — 시트에 그 번호가 없어
 *   "수식 못 붙임" 경고만 나고 구글 호출만 낭비합니다. 시트가 계산하던 칸은 앱이 계산합니다(`./derive`).
 *
 * ── 앱 DB 쪽에서 지키는 것 ──
 *   · 사양 형식 검사(`checkSpecLabel`)는 **시트 길과 똑같이** 먼저 봅니다.
 *   · 시트가 계산하던 칸은 앱이 계산(`./derive` 한 곳) — 구분(A)·화면크기(인치)·모니터 사양(B)·품목(sub_item).
 *   · **업체명(K)·종료일(L)·오버홀 펼침(O~Y)·VGA(C)·용도구분(Z)은 빈 칸**입니다(설계 W7~W10 — 사용자 2026-12-18 "필요없어").
 *     그래서 **앱이 만든 기기는 기기 상세 창의 OS·CPU·메인보드 칸이 영영 빕니다**(시트 IMPORTRANGE 가 없으므로).
 *   · 자산 이력(`logAssetMovement`)은 시트 길과 **같은 글자·같은 값** — `movementContext` 의 `toLocation`·`toStatus`
 *     덮어쓰기(임대리스트 등록이 `null` 을 넘김)를 그대로 지킵니다. 안 지키면 "나간 기기" 집계가 오늘 나간 것으로 셉니다.
 *   · 겹친 자산번호 막기는 `./createGuard`(부르는 쪽) + **넣은 뒤 다시 세기**(`insertAppStockAsset`) 두 겹.
 *   · **성공이 아니면 반드시 던집니다** — 값으로 돌려주면 입고완료가 '입고완료'로 바뀌어 버립니다.
 *
 * ── 안 하는 것 ──
 *   거울(앱 DB → 시트 베껴 적기) 없음(설계 W4 — 사용자 결정). 품목 바꾸기는 W-F2 — **2026-12-22 켬**(`moveCategory.ts` 가 앱 DB 로, `moveRowToCategory` 는 죽은 길).
 */
import 'server-only';

import type { Asset } from '@/lib/types';
import { insertAppStockAsset, readModelScreenEntries, type StockValueField } from './assetStore';
import { inventoryCreateToDb } from './config';
import { CREATE_DUPLICATE_MESSAGE } from './createGuard';
import {
  deriveGubun,
  deriveMonitorSpec,
  deriveScreenInch,
  deriveSubItem,
  isMonitorSpecDerived,
  isPcCategory,
  isScreenDerived,
  tidySpace,
  type ModelScreenEntry,
} from './derive';
import { logAssetMovement } from './movements';
import { ROLE_LABELS } from './sheetCellPlan';
import { SheetWriteRefused, createAssetInSheet } from './sheets';
import { checkSpecLabel } from './specLabel';
import { parseLocationStatus_ } from './status';
import { whatOf } from './assetWhat';

/** 새 기기를 만들 때 자산 이력에 남길 것(시트 길 `createAssetInSheet` 와 같은 모양) */
export type CreateMovementContext = {
  fromLocation: string | null;
  fromStatus: string | null;
  memo?: string;
  toLocation?: string | null;
  toStatus?: string | null;
};

/**
 * 새 줄 만들기 결과.
 * `where` = 어디에 만들었나. **`'db'` 면 `rowNumber` 가 늘 `null` 이고 시트 수식 붙이기를 부르면 안 됩니다.**
 */
export type InventoryCreateOutcome = {
  /** 구글시트 줄 번호(앱 DB 길에서는 늘 null) */
  rowNumber: number | null;
  warnings: string[];
  where: 'sheet' | 'db';
};

const NO_TABLE_TEXT =
  'IT재고 표(앱 DB)가 아직 준비되지 않았어요 — SQL 67번을 먼저 해 주세요. 아무것도 안 만들었어요.';
const DUP_LEFT_TEXT =
  '같은 자산번호가 두 줄이 됐어요 — 되돌리지 못했어요. 재고 DB 옮기기 › 점검에서 정리해 주세요.';
const UNCERTAIN_TEXT =
  'IT재고(앱 DB)에 만들었는지 확인이 안 됐어요 — 목록을 새로 고쳐 보고, 없으면 다시 해 주세요.';

/**
 * 새 기기 한 줄 만들기 — 시트 `createAssetInSheet` 의 입구.
 * 던지는 오류는 시트 길과 **같은 모양**입니다(`SheetWriteRefused` = 확실히 안 만들어짐 · 그 밖 Error).
 * 이미 있는 자산번호일 때의 글자는 **`CREATE_DUPLICATE_MESSAGE` 그대로**(`rentalGapRegister` 가 그 글자로 '이미 있음'을 가립니다).
 */
export async function createInventoryAsset(
  asset: Asset,
  movementContext?: CreateMovementContext,
  opts?: { formulaFill?: 'inline' | 'defer' },
): Promise<InventoryCreateOutcome> {
  if (!inventoryCreateToDb(asset.category)) {
    const out = await createAssetInSheet(asset, movementContext, opts);
    return { rowNumber: out.rowNumber, warnings: out.warnings, where: 'sheet' };
  }
  return createInDb(asset, movementContext);
}

async function createInDb(asset: Asset, movementContext?: CreateMovementContext): Promise<InventoryCreateOutcome> {
  const category = asset.category;
  const warnings: string[] = [];

  // ── ① 사양(PC라벨) — 시트 길과 **똑같은 검사**. 노트북·데스크탑만 사람이 적습니다.
  const specLabel = isPcCategory(category) ? tidySpace(asset.specLabel ?? '') : '';
  if (specLabel) {
    const specError = checkSpecLabel(specLabel);
    if (specError) throw new SheetWriteRefused('invalid', `사양(PC라벨) 칸: ${specError}`, { field: ROLE_LABELS.spec });
  }

  const assetId = String(asset.assetId ?? '').trim();
  const model = tidySpace(asset.model);
  const brand = String(asset.brand ?? '').trim();

  // ── ② 화면크기(인치) — 노트북·모니터는 **모델 사전**에서 계산(시트에서 수식이던 칸).
  //    사전을 못 읽어도 **만들기를 막지 않습니다**(입고완료가 통째로 멈추면 더 나쁨) — 빈 칸 + 경고.
  let screenText = '';
  if (isScreenDerived(category)) {
    const dict = await readModelScreenEntries();
    if (dict.kind === 'ok') screenText = deriveScreenInch(model, dict.entries as readonly ModelScreenEntry[]);
    else {
      // ★ "모델명을 다시 저장하면 채워져요" 는 **거짓말이었습니다**(2026-12-24 고침) —
      //   rowUpdate 는 모델명이 **실제로 바뀐 때**(wroteModel)만 다시 계산하므로 같은 글자를 저장하면 아무 일도 안 납니다.
      //   지금은 읽기 입구(readSource.fillScreens)가 **빈 인치를 보여 줄 때 사전으로 채워** 주므로 그 말로 고칩니다.
      warnings.push(
        '모델 사전(품목항목)을 못 읽어 화면크기를 비워 뒀어요 — 목록을 다시 읽을 때 사전에서 채워 보여 줘요.',
      );
    }
  } else {
    const raw = String(asset.screen ?? '').trim();
    screenText = raw === '-' ? '' : raw;
  }

  // ── ③ 모니터 사양(B) = 제조사 + 화면크기(시트 수식 자리)
  const specText = isMonitorSpecDerived(category) ? deriveMonitorSpec(brand, screenText) : specLabel;

  // ── ④ 구분(A) — 노트북·데스크탑만
  const gubunCode = deriveGubun(category, specText, assetId);
  const subItem = deriveSubItem(category, asset.subItem ?? '');

  // 값 칸 — **적는 칸만** 이름을 하나씩(펼치기 금지). 나머지는 assetStore 가 빈 글자로 채웁니다.
  // ★ 비고(history)는 `.trim()` 만 — 가운데 공백·줄바꿈을 건드리면 stripNewTag·replaceTailInHistory·
  //   historySegments·SEG_DATE_RE 가 토막을 글자 그대로 잘라 붙이지 못합니다.
  const values: Partial<Record<StockValueField, string>> = {
    asset_id: assetId,
    model,
    brand,
    location: String(asset.location ?? '').trim(),
    serial_no: String(asset.serialNo ?? '').trim(),
    history: String(asset.history ?? '').trim(),
    // 화면크기는 빈 칸을 '-' 로 담습니다(담기·줄 수정과 같은 규칙 — dbAsset 이 그대로 되읽음)
    screen: screenText || '-',
    sub_item: subItem,
    spec_label: specText,
    gubun_code: gubunCode,
  };

  const res = await insertAppStockAsset({ category, values });
  if (res.kind === 'duplicate') {
    if (!res.rolledBack) throw new Error(DUP_LEFT_TEXT);
    // ★ 글자를 바꾸지 말 것 — rentalGapRegister 가 이 글자로 '이미 있음(⏭)' 을 가립니다
    throw new Error(CREATE_DUPLICATE_MESSAGE);
  }
  if (res.kind === 'no_table') throw new SheetWriteRefused('invalid', NO_TABLE_TEXT);
  if (res.kind === 'failed') {
    if (res.code === 'too_long') {
      throw new SheetWriteRefused('invalid', '적은 글자가 칸 길이를 넘었어요 — 아무것도 안 만들었어요.');
    }
    throw new SheetWriteRefused('invalid', `IT재고(앱 DB)에 못 만들었어요(${res.code}) — 아무것도 안 만들었어요.`);
  }
  if (res.kind === 'uncertain') throw new Error(UNCERTAIN_TEXT);

  if (res.dupCheck === 'unknown') {
    warnings.push(
      '만들기는 했는데 같은 자산번호가 이미 있는지 다시 못 봤어요 — 재고 DB 옮기기 › 점검에서 겹친 자산번호를 확인해 주세요.',
    );
  }

  // ── ⑤ 자산 이력 — 시트 길 `createAssetInSheet` 과 **같은 글자·같은 값**
  const toStatus = parseLocationStatus_(asset.location, category, asset.history).status;
  const logged = await logAssetMovement({
    assetNumber: assetId,
    category,
    fromLocation: movementContext?.fromLocation ?? null,
    toLocation: movementContext && movementContext.toLocation !== undefined ? movementContext.toLocation : asset.location || null,
    fromStatus: movementContext?.fromStatus ?? null,
    toStatus: movementContext && movementContext.toStatus !== undefined ? movementContext.toStatus : toStatus,
    memo: movementContext?.memo ?? (movementContext ? '품목 변경(다른 시트로 이동)' : '신규 등록'),
    // 방금 **저장한 값**으로(구분·화면크기·사양이 앱 계산 값이라 화면에 보이는 것과 같아집니다)
    what: whatOf({ category, gubunCode, specLabel: specText, model, screen: values.screen, subItem }),
  });
  if (!logged) warnings.push('IT재고 줄은 만들었는데 자산 이력(신규 등록)에 못 남겼어요.');

  return { rowNumber: null, warnings, where: 'db' };
}
