import 'server-only';

/**
 * 자산번호 겹침 띠 — 임대리스트(works) 임대중 확인. **읽기만**(쓰기 0 · 캐시 0 · 폴링 0).
 * 설계 docs/tasks/2026-12-30-dup-asset-rental.md D4~D9·D17.
 *
 * works 를 직접 부르지 않고 `lookupRentalMany`(works → 사본 되돌리기·스위치·판정 포함)를 그대로 부릅니다.
 * 브라우저로 가는 칸은 순번·거래처명·임대중 여부 셋뿐 — 칸 이름을 적어 옮겨 담음(펼치기 금지).
 * 로그에는 code·건수·ms 만(번호·거래처명 금지).
 */

import { lookupRentalMany } from '@/lib/withdrawal/rentalLookup';
import { readRentalSyncedAt } from '@/lib/rentals/server';
import { rentalSyncWhen } from '@/lib/rentals/syncedView';
import { isRentingStatus } from '@/lib/pcLifecycle/rules';
import { looksLikeAssetId } from '@/lib/inventory/rentalGapRules';
import { dupAssetKey, isNoAssetIdText, isOddAssetId } from '@/lib/inventory/assetIdDup';
import {
  DUP_RENTAL_LINES_MAX,
  DUP_RENTAL_LOOKUP_MAX,
  type DupRentalGroup,
  type DupRentalResult,
} from '@/lib/inventory/dupRentalTypes';

/** 임대리스트로 물어볼 수 있는 "진짜 번호 꼴"인가(D9) */
export function worksLookupable(no: string): boolean {
  return looksLikeAssetId(dupAssetKey(no)) && !isOddAssetId(no) && !isNoAssetIdText(no);
}

export async function readDupRental(rawNos: readonly string[]): Promise<DupRentalResult> {
  const t0 = Date.now();
  // 같은 열쇠는 한 번만
  const seen = new Set<string>();
  const nos: string[] = [];
  for (const n of rawNos) {
    const s = typeof n === 'string' ? n.trim().slice(0, 60) : '';
    const k = dupAssetKey(s);
    if (s === '' || seen.has(k)) continue;
    seen.add(k);
    nos.push(s);
  }
  if (nos.length === 0) return { ok: false, error: '확인할 번호가 없어요.' };
  if (nos.length > DUP_RENTAL_LOOKUP_MAX) {
    return { ok: false, error: `겹친 번호가 너무 많아요(${DUP_RENTAL_LOOKUP_MAX}개까지) — 임대리스트 확인은 건너뛰었어요.` };
  }

  const askable = nos.filter(worksLookupable);
  const groups = new Map<string, DupRentalGroup>();
  for (const n of nos) if (!askable.includes(n)) groups.set(n, { no: n, renting: 0, lines: [], state: 'skipped' });

  let source = 'works' as 'works' | 'rental_copy';
  let warning = '';
  if (askable.length > 0) {
    let res: Awaited<ReturnType<typeof lookupRentalMany>>;
    try {
      res = await lookupRentalMany(askable.map((assetId) => ({ assetId })));
    } catch {
      console.warn(`[dup-rental] code=throw n=${askable.length} ms=${Date.now() - t0}`);
      return { ok: false, error: '임대리스트를 못 읽었어요 — 아래 임대중 수는 IT재고 위치 기준이에요.' };
    }
    if (res.state === 'error') {
      console.warn(`[dup-rental] code=error n=${askable.length} ms=${Date.now() - t0}`);
      return { ok: false, error: '임대리스트를 못 읽었어요 — 아래 임대중 수는 IT재고 위치 기준이에요.' };
    }
    askable.forEach((no, i) => {
      const r = res.results[i];
      if (!r) {
        groups.set(no, { no, renting: 0, lines: [], state: 'error' });
        return;
      }
      if (r.state === 'found' || r.state === 'none') {
        if (r.source === 'rental_copy') source = 'rental_copy';
        if (r.warning && !warning) warning = r.warning;
      }
      if (r.state === 'found') {
        const lines = r.candidates.map((c) => ({ seq: String(c.seq ?? ''), vendor: String(c.vendor ?? ''), renting: isRentingStatus(c.status) }));
        groups.set(no, {
          no,
          renting: lines.filter((l) => l.renting).length,
          lines: lines.slice(0, DUP_RENTAL_LINES_MAX),
          state: 'found',
        });
      } else if (r.state === 'none') {
        groups.set(no, { no, renting: 0, lines: [], state: 'none' });
      } else {
        groups.set(no, { no, renting: 0, lines: [], state: 'error' });
      }
    });
  }

  let syncedWhen = '';
  if (source === 'rental_copy') syncedWhen = rentalSyncWhen(await readRentalSyncedAt());
  console.info(`[dup-rental] code=ok source=${source} n=${nos.length} ms=${Date.now() - t0}`);
  return {
    ok: true,
    read: { source, syncedWhen, warning, groups: nos.map((n) => groups.get(n)!) },
  };
}
