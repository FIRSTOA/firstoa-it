'use server';

import { requireUnlock, UnlockRequired } from '@/lib/contracts/secrets';
import { previewImport, applyImport } from '@/lib/contracts/sheetImport';
import type { ActionResult, ImportPlan, ImportPreview, ImportResult } from '@/lib/contracts/types';
import { requireUser } from '@/lib/auth/session';

// 2026-12-15 비밀번호 잠금 없앰 — requireUnlock 은 늘 통과. 아래 분기는 혹시 몰라 남김
const LOCKED = { ok: false as const, error: '화면을 새로 고쳐 다시 해 주세요.', needUnlock: true };

/** 시트 옮기기 미리보기 — 쓰기 없음, 비밀 값은 응답에 없음(개수만) */
export async function previewSheetImport(): Promise<ActionResult<{ preview: ImportPreview }>> {
  await requireUser();
  try {
    await requireUnlock();
  } catch (e) {
    if (e instanceof UnlockRequired) return LOCKED;
    return { ok: false, error: '인증 확인에 실패했어요.' };
  }
  return previewImport();
}

/** 시트 옮기기 반영 — 시트를 다시 읽어 지문이 같을 때만 */
export async function applySheetImport(plan: ImportPlan): Promise<ActionResult<{ result: ImportResult }>> {
  await requireUser();
  let actor: string;
  try {
    actor = (await requireUnlock()).name;
  } catch (e) {
    if (e instanceof UnlockRequired) return LOCKED;
    return { ok: false, error: '인증 확인에 실패했어요.' };
  }
  return applyImport(plan, actor);
}
