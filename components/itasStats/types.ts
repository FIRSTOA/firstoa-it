/**
 * ITAS 통계 화면이 쓰는 타입 — **원본은 `lib/itas/stats.ts`**(순수). 여기서는 이름만 다시 내보냄.
 * 처음엔 디자인실이 설계 §8-4 모양으로 임시 선언을 두었는데, 개발실 타입이 그 상위집합이라
 * 2026-12-23 팀장이 re-export 로 바꿔 끼움(화면 코드 변경 0).
 * 타입을 고칠 일이 생기면 `lib/itas/stats.ts` 를 고칠 것 — 이 파일에 새 선언을 만들지 말 것.
 */
export type {
  StatRow,
  PersonRow,
  HandlerRow,
  TopVendor,
  FlowRow,
  ValueCount,
  StatBlock as StatBlockData,
  ItasStatsView as ItasStatsViewData,
  FlowUnit as RangeUnit,
  // 2026-12-29 더함(설계 docs/tasks/2026-12-29-itas-stats-redesign.md) — 표 넷이 쓰는 모양
  AuthorRouteRow,
  RemoteHandlerRow,
  PersonDuration,
  DurationStat,
  DurationStats,
  DoneApproxStat,
  PeriodHead,
  ItasRoute,
  ItasHalfDay,
  // 2026-12-29 더함 — `📡 원격 담당자별` 표 하나만 FIRSTOA CS 통계 창구 값(사용자 "원격 담당자별 표만 CS 로")
  CsRemoteHandlerRow,
  CsRemoteBlock,
  CsRemoteView as CsRemoteViewData,
  CsRemoteOneView as CsRemoteOneViewData,
} from '@/lib/itas/stats';
