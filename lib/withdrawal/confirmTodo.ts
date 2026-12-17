import 'server-only';

/**
 * 📝 보고 안 쓴 확인서(mode 'unreported') — 설계 docs/tasks/2026-12-18-withdrawal-confirm-pick.md §3.
 * 지난 WITHDRAWAL_TODO_PAST_DAYS(10)일 철수·교체 확인서 중 **반출 보고(시험 아님·취소 아님)를 한 번도 안 쓴 것**.
 * 읽기만(우리 DB ①③ + 반출 표) — 쓰기·시트·카톡 0. **고르기 화면에서 칩을 누를 때 1번 + 🔄 뒤 1번만** 부를 것(폴링·"열 때 저절로" 금지 — 전송량).
 * 새 파일인 까닭: returnProgressSource 가 confirmSource 를 import 하므로 confirmSource 에서 returnStateForConfirms 를 부르면 import 고리가 생김.
 * 순서: 기간 안 확인서 읽기(10일 — 한 번에) → 그 id 의 보고 있음 판정(returnStateForConfirms — 줄 0 확인서도 map 에 들어감)
 * → 처리여부 '취소' 뺌 → 오래된 날짜 먼저 → WITHDRAWAL_CONFIRM_LIST_MAX 자름(omitted).
 * ("두 번 나눠 읽기"는 90일 기준 설계였음 — 10일이면 한 번에 읽어도 날짜 목록의 3배쯤이라 단순하게 한 번에.)
 */
import { WITHDRAWAL_CONFIRM_LIST_MAX } from './config';
import { attachWorkStatus, listReturnConfirmsInRange, type ConfirmReadStats } from './confirmSource';
import { returnStateForConfirms } from './returnProgressSource';
import type { ReturnConfirmView } from './types';

export async function listUnreportedReturnConfirms(range: { from: string; to: string }): Promise<{
  confirms: ReturnConfirmView[];
  omitted: number;
  stats: ConfirmReadStats;
  columnsMissing: boolean;
}> {
  const { confirms: all, stats } = await listReturnConfirmsInRange(range);
  if (!all.length) return { confirms: [], omitted: 0, stats, columnsMissing: false };
  const state = await returnStateForConfirms(all.map((c) => c.id));
  if (state.columnsMissing) return { confirms: [], omitted: 0, stats, columnsMissing: true };
  const unreported = all.filter((c) => !state.map.has(c.id));
  const withStatus = (await attachWorkStatus(unreported)).filter((c) => c.workStatus !== '취소');
  const sorted = [...withStatus].sort(
    (a, b) => a.date.localeCompare(b.date) || (a.savedAt ?? '').localeCompare(b.savedAt ?? '') || a.docNo.localeCompare(b.docNo) || a.id.localeCompare(b.id),
  );
  return {
    confirms: sorted.slice(0, WITHDRAWAL_CONFIRM_LIST_MAX),
    omitted: Math.max(0, sorted.length - WITHDRAWAL_CONFIRM_LIST_MAX),
    stats,
    columnsMissing: false,
  };
}
