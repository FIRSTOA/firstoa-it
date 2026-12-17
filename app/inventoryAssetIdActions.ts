'use server';

/**
 * 자산번호 바꾸기 서버 액션 — 설계 docs/tasks/2026-12-17-asset-id-change.md.
 * - getAssetIdChangePreviewAction: 영향 미리 보기(읽기만, 시트 1회 + DB 숫자).
 * - changeAssetIdAction: lib/inventory/assetIdChange.ts changeAssetIdOnce 를 부르는 얇은 껍질. 성공이면 revalidatePath('/').
 * 모든 액션 첫 줄 requireUser + 같은 사이트 요청 확인. throw 대신 결과 객체.
 * 로그인 붙일 때: 이 파일 전부(이미 requireUser).
 */

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/session';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { getAssetIdChangePreview, type AssetIdPreview } from '@/lib/inventory/assetIdPreview';
import { changeAssetIdOnce, type ChangeAssetIdInput, type ChangeAssetIdResult } from '@/lib/inventory/assetIdChange';

export type AssetIdActionFail = { ok: false; code: string; message: string; state?: 'unknown' };

async function sameSite(): Promise<AssetIdActionFail | null> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  return null;
}

export async function getAssetIdChangePreviewAction(input: {
  assetId: string;
  category?: string;
}): Promise<AssetIdPreview | AssetIdActionFail> {
  const bad = await sameSite();
  if (bad) return bad;
  return getAssetIdChangePreview({ assetId: input?.assetId, category: input?.category });
}

export async function changeAssetIdAction(input: ChangeAssetIdInput): Promise<ChangeAssetIdResult | AssetIdActionFail> {
  const bad = await sameSite();
  if (bad) return bad;
  const result = await changeAssetIdOnce(input);
  // 모름(unknown)일 때도 다시 그림 — 시트에 썼을 수도 있어 화면이 옛 번호로 남으면 안 됩니다(검사실 권고 1)
  if (result.ok || ('state' in result && result.state === 'unknown')) revalidatePath('/');
  return result;
}
