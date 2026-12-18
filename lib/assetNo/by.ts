/**
 * 자산기번 발번 기록에 남는 **이름** — 로그인 이름 먼저, 없으면 화면에 적은 '쓰는 분 이름'(순수. 같은 폴더 config.ts 만 씀).
 * 설계 docs/tasks/2026-12-18-asset-number-issue.md §4-1(`by_name` 20자, 빈 것 거절) · §12(로그인 전이라 이름은 적는 사람이 직접).
 *
 * **적은 이름은 본인 확인이 아닙니다**(아무 이름이나 적을 수 있음) — 권한 판단에 쓰지 말 것. 기록·카톡 글에만.
 * 전화·메일·주소(URL) 꼴·긴 숫자 덩어리면 이름으로 안 받습니다('').
 *
 * lib/notice/by.ts 와 **같은 규칙을 새로 적은 것**(그 파일을 import 하지 않음 — 공지 쪽 글자 한도가 바뀌어도 여기가 안 흔들리게).
 * 다른 점 하나: 전화·카드 꼴 찾기에 **뒤돌아보기(?<!) 를 안 씁니다** — 옛 아이폰 Safari 가 못 읽어 화면이 깨짐(CLAUDE.md 공지 절).
 *   가리기(mask)가 아니라 "이름으로 쓸 수 있나"만 보므로 더 넓게 걸러도 괜찮습니다(걸리면 이름 칸이 비어 사람이 다시 적음).
 */
import { ASSET_NO_BY_MAX } from './config';

// 제어 글자 · 폭 없는 글자 · 글 방향 바꾸는 글자(화면 글자를 뒤집어 속임)
// eslint-disable-next-line no-control-regex
const INVISIBLE_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
/** 값이 없다는 뜻으로 적은 글자 — 이름 칸에 '없음'이 그대로 남지 않게 */
const BLANK_WORD_RE = /^(?:-+|—+|n\/?a|null|none|undefined|unknown|없음|모름|미상|해당\s*없음)$/i;
/** 주소(URL) 꼴 */
const URL_RE = /https?:|www\.|\/\//i;
/** 메일 꼴 */
const EMAIL_RE = /[^\s@]{1,64}@[^\s@]{1,63}\.[^\s@]{1,63}/;
/** 7자리 넘게 이어진 숫자(이름일 수 없음 — 전화·카드·사번) */
const LONG_DIGITS_RE = /\d{7,}/;
/** 가운데에 `-`·`.`·띄어쓰기를 넣은 번호 꼴(전화·카드) */
const NUMBER_GROUPS_RE = /\d{2,4}[-. ]\d{3,4}[-. ]\d{3,4}/;
/** 국번부터 붙여 쓴 전화 꼴 */
const PHONE_RE = /0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}/;
/** 글자(한글·영문 등)가 하나는 있어야 이름 */
const HAS_LETTER_RE = /\p{L}/u;
/** 아주 긴 칸에서 정규식이 느려지지 않게 먼저 자름 */
const PRE_CUT = 2000;

/** 글 칸 → 한 줄 글(NFKC·공백 하나로). '없음' 류면 '' */
function cleanOneLine(v: unknown): string {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  const s = String(v)
    .slice(0, PRE_CUT)
    .toWellFormed()
    .normalize('NFKC')
    .replace(INVISIBLE_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  return BLANK_WORD_RE.test(s) ? '' : s;
}

/** 글자 수(코드포인트) 기준 자르기 — 그림 글자가 반으로 잘리지 않게 */
function cutText(s: string, max: number): string {
  const cs = [...s];
  return cs.length <= max ? s : cs.slice(0, max).join('').trimEnd();
}

/** 이름으로 쓰면 안 되는 글(전화·메일·주소·긴 숫자) */
function looksSensitive(s: string): boolean {
  return URL_RE.test(s) || EMAIL_RE.test(s) || LONG_DIGITS_RE.test(s) || NUMBER_GROUPS_RE.test(s) || PHONE_RE.test(s);
}

/** 화면에 적은 이름 → 20자 한 줄. 이름으로 못 쓰는 글이면 '' */
export function typedAssetNoBy(v: unknown): string {
  const s = cleanOneLine(v);
  if (!s || looksSensitive(s) || !HAS_LETTER_RE.test(s)) return '';
  return cutText(s, ASSET_NO_BY_MAX);
}

/** 로그인 이름(없으면 아이디) → 화면에 적은 이름 → '' */
export function assetNoByOf(
  user: { name?: string | null; username?: string | null } | null,
  typed?: unknown,
): string {
  const login = cutText(String(user?.name || user?.username || '').trim(), ASSET_NO_BY_MAX);
  return login || typedAssetNoBy(typed);
}
