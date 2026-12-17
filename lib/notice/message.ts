// 공지 카톡 글 만들기·보낸 상태·쉬운 말 — 순수 함수(값 import 없음, 화면·서버 공용). 설계 §5-2.
// 연락처 가리기 없음(공지는 사람이 일부러 쓰는 글). 미리 보기와 실제 보내는 글은 이 함수 하나 — 글자까지 같음.

/** 카톡 한 번 전체 글자 수(코드포인트) — config.ts 가 다시 내보냄(숫자는 여기 한 곳) */
export const NOTICE_MESSAGE_MAX = 1500;
export const NOTICE_TITLE_MAX = 40;
export const NOTICE_BODY_MAX = 1000;
/** 처리 중(in_flight)이 이 시간을 넘으면 '모름' */
export const NOTICE_IN_FLIGHT_MS = 2 * 60_000;

/**
 * 시험 공지 제목 낱말 — 지우기 판정(noticeDeletable) 한 곳. 영어 test 는 앞뒤가 영문자가 아닐 때만(latest·contest 는 아님).
 * 뒤돌아보기(?<!) 는 옛 아이폰 Safari 가 못 읽어 화면이 깨지므로 쓰지 말 것.
 */
export const NOTICE_TEST_TITLE_RE = /시험|테스트|(^|[^a-z])test([^a-z]|$)/i;

/**
 * 공지를 진짜로 지워도 되나(사용자 2026-12-14 "시험 공지와 안 보낸 공지만"):
 * 제목에 시험·테스트·test 가 들었거나, 카톡에 넣은 적(sent_at 있는 보내는 줄 — 보냄·모름·보내는 중)이 없을 때만.
 * 화면은 단추를 보일지에만 쓰고, 서버(store.deleteNoticeRows)가 방금 읽은 값으로 다시 판정함.
 */
export function noticeDeletable(title: string, everSent: boolean): boolean {
  return NOTICE_TEST_TITLE_RE.test(String(title ?? '')) || !everSent;
}

export type NoticeSendState = 'sent' | 'pending' | 'failed' | 'uncertain' | 'skipped' | 'missed';

/** 줄바꿈 \r\n→\n, 제어 문자 제거(탭은 띄어쓰기), 줄 끝 공백 제거, 빈 줄 3개 이상 → 2개(= 연속 \n 3개 넘으면 \n\n), 앞뒤 trim */
function cleanText(raw: string): string {
  const s = String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u2028\u2029\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .split('\n')
    .map((l) => l.replace(/[ \u00A0\u3000]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

/** 제목은 한 줄 — 줄바꿈은 띄어쓰기로 */
function cleanTitle(raw: string): string {
  return cleanText(String(raw ?? '').replace(/[\r\n]+/g, ' ')).replace(/ {2,}/g, ' ');
}

export function buildNoticeMessage(input: {
  title: string;
  body: string;
  photoCount: number;
  albumUrl: string;
  /**
   * 담당표 글(lib/notice/duty.ts dutyText) — 본문과 사진 사이(설계 2026-12-17-duty-rotation §5-1 · C5).
   * **비우면 글이 예전과 글자까지 같아야 함**(담당 없는 공지). 담당표만 있어도 보낼 수 있음(empty 아님).
   */
  dutyText?: string;
}): { ok: true; message: string } | { ok: false; code: 'empty' | 'too_long' } {
  const title = cleanTitle(input.title);
  const body = cleanText(input.body);
  const photos = Number.isFinite(input.photoCount) ? Math.max(0, Math.floor(input.photoCount)) : 0;
  const url = String(input.albumUrl ?? '').trim();
  const duty = cleanText(input.dutyText ?? '');
  if (!title || (!body && photos === 0 && !duty)) return { ok: false, code: 'empty' };
  let message = `📢 ${title}`;
  if (body) message += `\n${body}`;
  if (duty) message += `${body ? '\n\n' : '\n'}${duty}`;
  if (photos > 0 && url) message += `\n\n📷 사진 ${photos}장 보기\n${url}`;
  if ([...message].length > NOTICE_MESSAGE_MAX) return { ok: false, code: 'too_long' };
  return { ok: true, message };
}

/**
 * 기록 줄 → 상태. outcome skipped/missed 는 그대로 /
 * sent_at 없음: kakao_error 없음 = pending, 있음(rejected_*) = failed /
 * sent_at 있음: in_flight 가 2분 넘음·uncertain_*·revert_failed = uncertain, in_flight 2분 안 = pending, 빈 값 = sent.
 */
export function noticeSendState(
  row: { outcome: string; sentAt: string | null; kakaoError: string; createdAt: string },
  nowMs: number,
): NoticeSendState {
  if (row.outcome === 'skipped') return 'skipped';
  if (row.outcome === 'missed') return 'missed';
  if (!row.sentAt) return row.kakaoError ? 'failed' : 'pending';
  if (!row.kakaoError) return 'sent';
  if (row.kakaoError === 'in_flight') {
    const t = Date.parse(row.sentAt);
    if (Number.isFinite(t) && nowMs - t <= NOTICE_IN_FLIGHT_MS) return 'pending';
    return 'uncertain';
  }
  return 'uncertain';
}

/** kakao_error code(DB 검사 ^[a-z0-9_]{0,40}$) → 쉬운 말. ITAS 보고(lib/itas/reportMessage.ts)와 같은 낱말. 방 이름·글은 안 넣음 */
const KAKAO_ERROR_TEXT: Record<string, string> = {
  in_flight: '보내는 중에 끊겼어요 — 카톡방에 글이 왔는지 봐 주세요',
  uncertain_timeout: '카톡 서버가 8초 안에 답하지 않았어요 — 갔을 수도 있어요',
  uncertain_disconnected: '카톡 서버와 연결이 끊겼어요 — 갔을 수도 있어요',
  uncertain_http_5xx: '카톡 서버 오류(5xx) — 갔을 수도 있어요',
  uncertain_unknown: '카톡 결과를 알 수 없어요 — 갔을 수도 있어요',
  rejected_no_key: '카톡 보내기 설정이 없어 안 갔어요',
  rejected_http_4xx: '카톡 서버가 받지 않았어요(4xx) — 안 갔어요',
  revert_failed: "안 갔는데 '보냄' 표시를 되돌리지 못했어요 — 카톡방을 보고 [확인함]",
};

export function kakaoErrorText(code: string): string {
  if (!code) return '';
  return KAKAO_ERROR_TEXT[code] ?? `카톡 상태를 알 수 없어요(${/^[a-z0-9_]{1,40}$/.test(code) ? code : '?'})`;
}

/** 건너뜀·놓침 이유 code(DB 검사 ^[a-z0-9_]{0,24}$) → 쉬운 말 */
const SKIP_REASON_TEXT: Record<string, string> = {
  skip_once: '[다음 한 번 건너뛰기]로 건너뛰었어요',
  switch_off: '예약 보내기가 꺼져 있어서 보내지 않았어요',
  daily_cap: '하루 보내기 한도에 걸려 보내지 않았어요',
  late: '정해진 시각보다 30분 넘게 늦어서 보내지 않았어요',
  archived: '보관된 공지라 보내지 않았어요',
  empty: '보낼 글이나 사진이 없어서 보내지 않았어요',
  room_unknown: '보낼 카톡방이 목록에 없어서 보내지 않았어요',
  too_long: '글이 너무 길어서 보내지 않았어요',
  bad_rule: '예약 값이 이상해서 예약을 껐어요',
  uncertain_open: "앞서 보낸 것이 갔는지 모름으로 남아 있어 보내지 않았어요 — 카톡방을 보고 [확인함]",
  read_failed: '공지·사진·한도를 읽지 못해 보내지 않았어요 — 필요하면 [지금 보내기]',
  no_origin: '사진 링크 주소를 만들지 못해 보내지 않았어요 — 필요하면 [지금 보내기]',
  duty_no_rule: '담당표를 붙일 날짜(예약 요일·시각)가 없어서 보내지 않았어요',
  duty_invalid: '저장된 담당표가 이상해서 보내지 않았어요 — 담당 상자에서 다시 저장해 주세요',
};

export function skipReasonText(code: string): string {
  if (!code) return '';
  return SKIP_REASON_TEXT[code] ?? `보내지 않았어요(${/^[a-z0-9_]{1,24}$/.test(code) ? code : '?'})`;
}
