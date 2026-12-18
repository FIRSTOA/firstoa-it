/**
 * ITAS → 네이버 IT 캘린더 스위치 — import 없는 상수만(설계 docs/tasks/2026-12-18-itas-calendar-sheet.md §4-2 · 맨 위 "★ 사용자 답"·C25·C30).
 * 읽는 곳: lib/itas/calendarPlan.ts(순수) · lib/itas/calendar.ts(네이버를 부르는 유일한 파일) · app/itas/calendarActions.ts · app/itas/actions.ts(저장 뒤 after())
 * · 화면 components/itas/ItasCalendarBox.tsx(단추 숨김 — 서버도 같은 스위치를 다시 봄, C28).
 *
 * **값을 올리는 커밋은 사용자 승인 뒤, 그때마다 integration-rules**(C16). 켜는 차례 = 'test'(업체명에 '시험'·'테스트' 든 접수만) → 'on'.
 * 비상 끄기 = ITAS_CAL_SAVE_MODE 'off' + ITAS_CAL_MOVE_ENABLED false 한 커밋. 이미 네이버에 쓴 완료 표시·제목 머리·날짜는 안 되돌아감(사람이 네이버에서).
 */

/** 저장 때 완료 표시 + 제목 앞 처리자 이름(after()). 'off' 면 저장 뒤 아무것도 안 함(열쇠·DB 읽기 전에 멈춤 — C27) */
export const ITAS_CAL_SAVE_MODE: 'off' | 'test' | 'on' = 'off';

/** SAVE_MODE 아래 스위치(C25) — false 면 완료 표시만(제목은 안 건드림). SAVE_MODE 'off' 면 이 값과 상관없이 아무것도 안 함 */
export const ITAS_CAL_TITLE_ENABLED: boolean = false;

/** 상세 상자의 [이 날짜로 옮기기] — false 면 상자는 보기만(단추 숨김 + 서버 거절) */
export const ITAS_CAL_MOVE_ENABLED: boolean = false;

/**
 * 옮길 수 있는 끝 날 = 오늘(한국) + n일. **120 넘게 올리지 말 것** — CS 동기화(naver-calendar-sync)는 오늘 −30 ~ +120일만 봐서,
 * 그 밖으로 옮긴 일정은 CS 가 "지워진 일정"으로 보고 CS 일정리스트 줄을 지울 수 있음(설계 §1-2 위험).
 */
export const ITAS_CAL_MOVE_MAX_DAYS = 60;

/**
 * 쓰는 캘린더 이름 — it_naver_calendars 에서 name 이 **정확히** 같은 줄이 하나일 때만 씀(0개·2개 이상이면 no_calendar — C3).
 * 캘린더 id 는 저장소에 적지 않음(DB 에서 이름으로 찾음).
 */
export const ITAS_CAL_NAME = 'it접수 익익일통합';

/**
 * 네이버 완료 표시를 하는 처리여부(C30 — 팀장 결정, 사용자 확인함 2026-12-18 "넷으로 가자").
 * 재접수·A/S접수(다시 열릴 수 있음)·이관 셋·종료 시각만 있는 경우는 완료 표시 안 함(우리는 완료를 풀지 않고 CS 동기화도 안 내림).
 */
export const ITAS_CAL_DONE_RESULTS: readonly string[] = ['처리완료', '자체해결', '접수취소', '중복접수'];
