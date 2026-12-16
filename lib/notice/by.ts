/**
 * 공지 기록에 남는 이름 — 로그인 이름 먼저, 없으면 화면에 적은 '쓰는 분 이름'(순수 함수, 서버 액션만 씀).
 * 2026-12-16 사용자 "공지 로그인한 사람만 쓸수있어요 잔아 / 아직 그게 구축이 안되었다고" → 로그인 없이도 씀.
 * 적은 이름은 본인 확인이 아님(아무 이름이나 적을 수 있음) — 권한 판단에 쓰지 말 것. 기록에만.
 * 전화·메일·주소(URL) 꼴이면 이름으로 안 받음(''), DB 검사 20자(코드포인트).
 */
import { cleanText, cutText, maskSensitive } from '@/lib/aiSubscription/importParse';
import { NOTICE_BY_MAX } from './config';

const URL_RE = /https?:|www\.|\/\//i;

/** 화면에 적은 이름 → 20자 한 줄. 이름으로 못 쓰는 글이면 '' */
export function typedNoticeBy(v: unknown): string {
  const s = cleanText(v);
  if (!s || URL_RE.test(s) || maskSensitive(s).masked || !/\p{L}/u.test(s)) return '';
  return cutText(s, NOTICE_BY_MAX);
}

/** 로그인 이름(없으면 아이디) → 적은 이름 → '' */
export function noticeByOf(user: { name?: string | null; username?: string | null } | null, typed?: unknown): string {
  const login = cutText(String(user?.name || user?.username || '').trim(), NOTICE_BY_MAX);
  return login || typedNoticeBy(typed);
}
