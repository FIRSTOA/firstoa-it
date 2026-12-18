/**
 * 자산기번 발번(/asset-no) — 스위치·카톡방 이름·한도·표 이름. **값 import 없는 순수 상수 파일**(브라우저도 읽음 — 비밀 없음).
 * 설계 docs/tasks/2026-12-18-asset-number-issue.md §0-2 D16·D18·D20·D21 · §6 · §7.
 * 다른 기능의 방 이름 상수 파일(lib/withdrawal/config.ts · lib/itas/reportConfig.ts)과 같은 투 — 여기서 다른 파일을 import 하지 말 것.
 */

// ───────── 스위치 ─────────

/**
 * 카톡(`자산기번 출력방`) 보내기 — **2026-12-18 켬**(사용자 "자산번호 출력방에 자동으로 글쓰게 해줘" = 승인 · 같은 날 방 이름 글자와 봇 초대를 다시 확인받음 · integration-rules 뒤).
 * 꺼져 있으면 뽑기·기록은 그대로 되고 카톡만 안 감(사람이 결과를 복사해 붙여넣음) — **비상 끄기 = 이 줄 false** 한 줄.
 * 카톡이 실패해도 **번호는 나간 것**입니다(원본은 앱 DB, 카톡은 기록).
 * 켤 때 같이 고친 두 곳: lib/messengerOutbox.ts 머리 주석 "지금 부르는 곳"(넷 → 다섯) · CLAUDE.md 의 같은 목록 줄.
 */
export const ASSET_NO_KAKAO_ENABLED: boolean = true;

/**
 * 다른 부서 앱이 부르는 창구(POST /api/export/asset-no/issue) — **③단계, 부서·앱이 정해지기 전엔 꺼 둠**(D20).
 * 켜도 줄마다 `allow_api = true` 여야 뽑힘(D21 — 상대 앱 실수로 IT 줄이 말라붙지 않게). 열쇠는 환경값 `IT_ASSET_NO_KEY`(코드에 값 없음).
 */
export const ASSET_NO_API_ENABLED: boolean = false;

// ───────── 카톡방 ─────────

/**
 * 카톡방 이름 — 사용자 답(2026-12-18) "카톡방 이름은 **자산기번 출력방**".
 * **한 글자(띄어쓰기 포함)만 달라도 안 감** → 켜기 전에 카톡에 보이는 글자 그대로 사용자에게 다시 확인할 것. 이 상수 한 곳이 원본(사본 금지).
 */
export const ASSET_NO_KAKAO_ROOM = '자산기번 출력방';

// ───────── 한도 ─────────

/** 한 번에 뽑을 수 있는 최대 개수(Q4 추천안 — 손가락 실수 울타리). DB 검사 `count` 1~500 과 같아야 함 */
export const ISSUE_MAX = 500;

/**
 * 한 번에 나갈 수 있는 **토막** 최대 개수(D9) — 넘으면 안 뽑고 "구간 설정을 봐 주세요".
 * **lib/assetNo/ranges.ts `RANGE_MAX_PIECES` 와 같은 값이어야 함**(그 파일은 import 0 이라 사본) — 고칠 때는 두 곳 다.
 * 부르는 쪽은 `takeNumbers(series, count, { maxPieces: ISSUE_PIECES_MAX })` 로 넘겨 주세요.
 */
export const ISSUE_PIECES_MAX = 5;

/** 남은 번호가 이 수보다 적으면 주황 + 카톡 글 마지막에 ⚠ 한 줄(D12) */
export const LOW_REMAIN = 100;

/** 카톡 글 전체 글자 수(코드포인트) */
export const ASSET_NO_MESSAGE_MAX = 1000;

/** 쓰는 분 이름(로그인 이름 또는 화면에 적은 이름) 최대 — DB 검사와 같아야 함 */
export const ASSET_NO_BY_MAX = 20;
/** 무엇에 쓰려고(선택) 최대 */
export const ASSET_NO_PURPOSE_MAX = 60;
/** 줄 쓰임(label) 최대 — 거래처 이름이 들어갈 수 있음: 저장소·로그·창구 응답에 넣지 말 것 */
export const ASSET_NO_LABEL_MAX = 60;
/** 쓰는 부서(owner_team · 창구의 source_team) 최대 */
export const ASSET_NO_TEAM_MAX = 20;
/** 같은 요청 두 번 막기 열쇠(request_id) 최대 */
export const ASSET_NO_REQUEST_ID_MAX = 40;

/** 기록이 이 시간을 넘도록 `issuing` 이면 화면에 "확인 필요"(§2-1 ③만 실패한 아주 드문 경우) */
export const ASSET_NO_ISSUING_STALE_MS = 90_000;

// ───────── 표 이름(SQL 순서표 66번 · supabase/asset_no_schema.sql) ─────────

/** 번호 줄 — 구간·건너뛸 구간·마지막 번호 */
export const ASSET_NO_SERIES_TABLE = 'it_asset_no_series';
/** 뽑은 기록 — 진짜 삭제 없음(D5·D13) */
export const ASSET_NO_ISSUES_TABLE = 'it_asset_no_issues';

/** 표가 아직 없을 때(42P01/PGRST205) 화면에 보여 줄 한 줄 */
export const ASSET_NO_MISSING_TABLE_MESSAGE = 'SQL 순서표 66번을 먼저 실행해 주세요. (자산기번 표가 아직 없어요)';
