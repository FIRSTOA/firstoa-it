'use server';

/**
 * IT 재고 리스트 — 「✎ 한 번에 바꾸기」 서버 액션(2026-12-30).
 * 설계 `docs/tasks/2026-12-30-inventory-bulk-edit.md` + 사용자 답(위치 · 제조사 · **비고 덧붙이기** 셋).
 *
 * ── 지키는 것 ──
 *   · **쓰기는 `lib/inventory/rowUpdate.ts updateInventoryAsset` 한 길뿐**입니다.
 *     `assetStore`·`sheets.ts` 의 읽기·쓰기 함수를 부르지 않습니다(오류를 가르는 순수 판정 `isSheetWriteRefused` 하나만 가져옴).
 *     두 번째 길을 만들면 `writeThrough` 가 앱이 원본인 칸을 시트 낡은 값으로 덮습니다(③ 설계 §3).
 *   · **구글시트·네이버·카톡·works·영업웹에 한 글자도 안 씁니다** — `noSheet: true` 라 시트 길로 넘어가지도 않습니다.
 *   · **`noMove: true`** — 그 사이 품목이 바뀐 기기를 묶음이 되돌리지 않게.
 *   · 줄마다 **화면이 본 값(`before`)** 을 그대로 보내 조건부로 씁니다 — 그 사이 바뀐 줄은 그 줄만 충돌로 거절.
 *   · 값 검사·줄마다 계획은 **순수 `lib/inventory/bulkEdit.ts` 한 곳**(화면과 같은 함수 — 화면 값을 믿지 않고 다시 봅니다).
 *   · `revalidatePath('/')` 는 **루프 밖에서 한 번**(바뀐 게 있을 때만).
 *   · 로그는 `[inventory-bulk]` + 건수·ms 만 — **자산번호·위치·업체명·비고 글자 금지**.
 *
 * 'use server' 파일이라 async 함수만 export 합니다(타입은 허용 — 값·상수는 lib/inventory/bulkEdit.ts 에).
 */
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { DATA_SOURCE } from '@/lib/dataSource';
import { forgetAssetBriefs } from '@/lib/inventory/assetIndex';
import {
  BULK_EDIT_MAX,
  checkBulkEditValues,
  planBulkRow,
  type BulkEditNote,
  type BulkEditRef,
  type BulkEditResult,
  type BulkEditValues,
} from '@/lib/inventory/bulkEdit';
import { inventoryRowUpdateToDb } from '@/lib/inventory/config';
import { updateInventoryAsset } from '@/lib/inventory/rowUpdate';
import { isSheetWriteRefused } from '@/lib/inventory/sheets';
import type { Asset } from '@/lib/types';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

const OFF_MESSAGE = '지금은 구글시트 연동 중이 아니라 이 기능이 꺼져 있어요.';
const SHEET_CATEGORY_TEXT = '이 품목은 아직 앱 재고로 안 옮겨서 한 번에 못 바꿔요 — 기기 수정 창에서 해 주세요.';
const BAD_ROW_TEXT = '기기 정보를 알 수 없어요 — 🔄 다시 읽기 뒤에 해 주세요.';

function batchError(error: string): BulkEditResult {
  return {
    ok: false,
    done: 0,
    unchanged: 0,
    skipped: [],
    failed: [],
    handled: [],
    stopped: false,
    notTried: 0,
    warnings: [],
    error,
  };
}

/**
 * 고른 기기 여러 대의 위치·제조사를 같은 값으로 바꾸고, 비고 맨 뒤에 한 줄 덧붙입니다.
 * `rows` 는 **화면이 보고 있던 그 줄들**(Asset) — 그대로 `before` 로 써서 조건부로 씁니다.
 */
export async function bulkEditAssets(rows: Asset[], values: BulkEditValues): Promise<BulkEditResult> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return batchError('이 앱 화면에서만 할 수 있어요.');
  if (DATA_SOURCE !== 'sheets') return batchError(OFF_MESSAGE);
  if (!Array.isArray(rows) || rows.length === 0) return batchError('바꿀 기기가 없어요.');
  if (rows.length > BULK_EDIT_MAX) return batchError(`한 번에 ${BULK_EDIT_MAX}대까지 — 나눠서 눌러 주세요.`);

  const check = checkBulkEditValues(values);
  if (!check.ok) return batchError(check.error);
  const patch = check.patch;

  const started = Date.now();
  const skipped: BulkEditNote[] = [];
  const failed: BulkEditNote[] = [];
  const handled: BulkEditRef[] = [];
  const warnings: string[] = [];
  let done = 0;
  let unchanged = 0;
  let stopped = false;
  let notTried = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const assetId = String(row?.assetId ?? '').trim();
    const category = String(row?.category ?? '').trim();
    if (!assetId || !category) {
      failed.push({ assetId, message: BAD_ROW_TEXT });
      continue;
    }
    // 아직 구글시트가 원본인 품목이면 그 줄만 거절(시트에 안 씀)
    if (!inventoryRowUpdateToDb(category)) {
      failed.push({ assetId, message: SHEET_CATEGORY_TEXT });
      continue;
    }

    const plan = planBulkRow(
      { assetId, category, location: String(row.location ?? ''), history: String(row.history ?? '') },
      patch,
    );
    if (plan.kind === 'refuse') {
      failed.push({ assetId, message: plan.error });
      continue;
    }
    if (plan.kind === 'skip') {
      skipped.push({ assetId, message: plan.reason });
      continue;
    }
    if (plan.kind === 'unchanged') {
      unchanged++;
      handled.push({ assetId, category });
      continue;
    }

    // 화면이 본 줄 그대로를 before 로, 바꾸는 칸만 덮어쓴 것을 새 값으로(한 대 수정 창과 같은 모양)
    const next: Asset = { ...row };
    if (plan.next.location !== undefined) next.location = plan.next.location;
    if (plan.next.brand !== undefined) next.brand = plan.next.brand;
    if (plan.next.history !== undefined) next.history = plan.next.history;

    try {
      const out = await updateInventoryAsset(assetId, next, row, { noMove: true, noSheet: true });
      if (out.written.length > 0) done++;
      else unchanged++;
      handled.push({ assetId, category });
      for (const w of out.warnings) if (warnings.length < 3 && !warnings.includes(w)) warnings.push(w);
    } catch (err) {
      if (isSheetWriteRefused(err)) {
        // not_found = 앱 재고에 줄이 없음(일부러 안 함) / 그 밖은 충돌·거절
        if (err.kind === 'not_found') skipped.push({ assetId, message: err.message });
        else failed.push({ assetId, message: err.message });
        continue;
      }
      // 표 없음·설정·연결·"썼는지 모름" — 남은 줄도 같은 까닭으로 막히므로 멈춥니다(시도 안 한 줄은 선택에 그대로 남음)
      failed.push({ assetId, message: err instanceof Error ? err.message : 'IT재고에 못 썼어요 — 잠시 뒤 다시 해 주세요.' });
      stopped = true;
      notTried = rows.length - i - 1;
      break;
    }
  }

  if (done > 0) {
    // 제조사를 바꿨으면 자산 요약 색인도 새로(app/actions.ts 의 BRIEF_ROLES 와 같은 뜻)
    if (patch.brand) forgetAssetBriefs();
    revalidatePath('/');
  }
  console.log(
    `[inventory-bulk] rows=${rows.length} done=${done} same=${unchanged} skip=${skipped.length} fail=${failed.length}` +
      `${stopped ? ` stopped left=${notTried}` : ''} ${Date.now() - started}ms`,
  );

  return {
    ok: failed.length === 0 && !stopped,
    done,
    unchanged,
    skipped,
    failed,
    handled,
    stopped,
    notTried,
    warnings,
  };
}
