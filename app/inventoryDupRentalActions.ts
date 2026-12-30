'use server';

/**
 * IT 재고 리스트 자산번호 겹침 띠 — 임대리스트 임대중 확인(읽기만). 띠를 펼칠 때 1번.
 * 설계 docs/tasks/2026-12-30-dup-asset-rental.md. revalidatePath 0 · 쓰기 0.
 */

import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { readDupRental } from '@/lib/inventory/dupRentalSource';
import type { DupRentalResult } from '@/lib/inventory/dupRentalTypes';

export async function readDupAssetRental(nos: string[]): Promise<DupRentalResult> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, error: '이 앱 화면에서만 할 수 있어요.' };
  if (!Array.isArray(nos)) return { ok: false, error: '확인할 번호가 없어요.' };
  return readDupRental(nos.filter((n): n is string => typeof n === 'string').slice(0, 50));
}
