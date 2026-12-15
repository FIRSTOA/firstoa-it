// 공지 화면·서버가 같이 쓰는 타입 — import type 만(값 없음). 설계 §4·§5·§6.
// DB 칸(snake) ↔ 화면 이름(camel) 짝은 각 타입 위 주석. 본문(body)·보낸 글(message)은 목록·기록 줄에 없음(상세·펼침 때만).
import type { NoticeRuleSpec } from './schedule';
import type { NoticeSendState } from './message';

export type { NoticeRuleSpec, NoticeSendState };

/** it_notice_sends.kind */
export type NoticeSendKind = 'now' | 'schedule';

/**
 * 예약 규칙 보기 — it_notice_rules
 * spec = days·at_time→at·starts_on→startsOn·ends_on→endsOn(null → '') / enabled / rev /
 * next_run_at→nextRunAt(ISO) / skip_at→skipAt(ISO) / notice_id→noticeId.
 * describe = describeRule(spec) 글. overdue = 켜져 있고 next_run_at 이 10분 넘게 지났는데 안 감(깨우는 장치 의심).
 */
export type NoticeRuleView = {
  noticeId: string;
  spec: NoticeRuleSpec;
  enabled: boolean;
  rev: number;
  nextRunAt: string | null;
  skipAt: string | null;
  describe: string;
  overdue: boolean;
};

/** 목록 줄의 마지막 보낸 기록 요약 */
export type NoticeLastSend = {
  state: NoticeSendState;
  /** sent_at ?? created_at (ISO) */
  at: string;
  kind: NoticeSendKind;
};

/**
 * 공지 목록 줄(본문 없음) — it_notices: id·title·room_key→roomKey·archived_at→archivedAt·updated_at→updatedAt
 * roomLabel = NOTICE_ROOMS 의 label(목록에 없는 열쇠면 '')
 */
export type NoticeListRow = {
  id: string;
  title: string;
  roomKey: string;
  roomLabel: string;
  archivedAt: string | null;
  updatedAt: string;
  rule: NoticeRuleView | null;
  lastSend: NoticeLastSend | null;
  /**
   * 사진 갤러리 카드(2026-12-15 사용자 "리스트 형식보다는 사진 갤러리형식으로") — 부르는 액션(listNotices)이 채움.
   * albumId = it_notices.album_id(상세 NoticeDetail 에도 나가는 값). cover = 첫 사진 공개 주소(없으면 null),
   * photoCount = 장 수(사진 폴더를 못 읽으면 null — 카드에 "사진 못 읽음"), everSent = 카톡에 넣은 적(sent_at 있는 보내는 줄) — 지우기 단추용.
   */
  albumId: string;
  cover: string | null;
  photoCount: number | null;
  everSent: boolean;
};

/**
 * 공지 상세(본문 포함) — it_notices 칸 그대로: body·album_id→albumId·created_by→createdBy·updated_by→updatedBy·
 * archived_by→archivedBy·created_at→createdAt. updatedAt 은 글 고치기 동시 수정 검사(expectedUpdatedAt) — 문자열 그대로.
 */
export type NoticeDetail = {
  id: string;
  title: string;
  body: string;
  roomKey: string;
  roomLabel: string;
  albumId: string;
  createdBy: string;
  updatedBy: string;
  archivedAt: string | null;
  archivedBy: string;
  createdAt: string;
  updatedAt: string;
  rule: NoticeRuleView | null;
};

/**
 * 보낸 기록 줄(message 칸 없음) — it_notice_sends:
 * id · notice_id→noticeId · kind · scheduled_for→scheduledFor · outcome('' | 'skipped' | 'missed') ·
 * skip_reason→skipReason · missed_count→missedCount · room(그때 방 글자) · photo_count→photoCount ·
 * sent_at→sentAt(차지 표시) · kakao_error→kakaoError · kakao_confirmed_at/by→confirmedAt/confirmedBy ·
 * sent_by→sentBy · created_at→createdAt. state = noticeSendState 결과.
 */
export type NoticeSendRow = {
  id: string;
  noticeId: string;
  kind: NoticeSendKind;
  scheduledFor: string | null;
  outcome: '' | 'skipped' | 'missed';
  state: NoticeSendState;
  skipReason: string;
  missedCount: number;
  room: string;
  photoCount: number;
  sentAt: string | null;
  kakaoError: string;
  confirmedAt: string | null;
  confirmedBy: string;
  sentBy: string;
  createdAt: string;
};

/** 공지 사진 한 장(화면용) — 주소는 서버가 만든 공개 주소 */
export type NoticePhoto = { path: string; name: string; url: string };

/** 액션 반환 공통: 성공은 {ok:true, …}, 실패는 {ok:false, code, error(쉬운 말)} */
export type NoticeActionFail = { ok: false; code: string; error: string };
export type NoticeActionResult<T extends object = Record<string, never>> = ({ ok: true } & T) | NoticeActionFail;
