/**
 * IT 업무일지 ② — 주소 검사·확인증 본문(순수, import 는 같은 폴더 config 만 · 화면·서버·문지기 공용 · Node 로 바로 시험).
 * 설계 docs/tasks/2026-12-15-it-worklog-embed.md WL4 ⑤ · WL8 · WL9.
 */
import { GW_NEXT_MAX, WORKLOG_P_MAX } from './config';

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/** '//'·'\'·'..'·제어문자가 없는지 — 원문과 한 번 푼 글 둘 다(%2F%2F·%5C·%2e%2e 꼴도 막음). 못 풀면 false */
function cleanPath(raw: string): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return false;
  }
  for (const s of [raw, decoded]) {
    if (s.includes('//') || s.includes('\\') || s.includes('..') || CONTROL.test(s)) return false;
  }
  return true;
}

/** 앞머리가 정확히 base 이고 그 뒤가 끝·'/'·'?' 인지('/gwx'·'/worklogs' 막기) */
function underBase(s: string, base: string): boolean {
  if (!s.startsWith(base)) return false;
  const rest = s.slice(base.length);
  return rest === '' || rest.startsWith('/') || rest.startsWith('?');
}

/** 그룹웨어가 handoff 에 넘긴 next → '/gw' 안쪽이면 그대로, 아니면 '/gw/'(WL4 ⑤) */
export function safeGwNext(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > GW_NEXT_MAX) return '/gw/';
  if (!underBase(raw, '/gw') || !cleanPath(raw)) return '/gw/';
  return raw;
}

/** 우리 화면 ?p= → 그룹웨어 안쪽 업무일지 주소, 아니면 '/worklog'(그룹웨어가 아침 브리핑/퇴근일지를 고름 — WL8) */
export function safeWorklogPath(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > WORKLOG_P_MAX) return '/worklog';
  if (!underBase(raw, '/worklog') || !cleanPath(raw)) return '/worklog';
  if (underBase(raw, '/worklog/login') || underBase(raw, '/worklog/logout')) return '/worklog';
  return raw;
}

/** 우리 업무일지 화면 주소(왼쪽 메뉴·홈 단추) */
export function worklogPageHref(innerPath: string): string {
  return `/worklog?p=${encodeURIComponent(safeWorklogPath(innerPath))}`;
}

/** iframe 안 그룹웨어가 보내는 화면 이동 알림 — {type:'gw:nav', path} 이고 path 가 업무일지 안쪽일 때만(출처·창 확인은 부르는 쪽, WL9) */
export function isWorklogNavMessage(data: unknown): data is { type: 'gw:nav'; path: string } {
  if (!data || typeof data !== 'object') return false;
  const d = data as { type?: unknown; path?: unknown };
  return d.type === 'gw:nav' && typeof d.path === 'string' && safeWorklogPath(d.path) === d.path;
}

/** UTF-8 글 → base64url(패딩 없음) — 그룹웨어 embed-token.ts 의 b64urlToBytes 와 맞물림 */
export function base64UrlOfText(text: string): string {
  let bin = '';
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * 확인증 앞부분(서명 전) — base64url(JSON {e: 사번, n: nonce, exp: 만료 유닉스 초}). **v(직원 화면으로 보기)는 절대 안 넣음**(WL4 ⑦).
 * 사번이 비었거나 exp 가 정수가 아니면 null.
 */
export function embedTokenBody(empNo: string, nonce: string, exp: number): string | null {
  const e = String(empNo ?? '').trim();
  if (!e || !/^[0-9a-f]{32}$/.test(nonce) || !Number.isInteger(exp) || exp <= 0) return null;
  return base64UrlOfText(JSON.stringify({ e, n: nonce, exp }));
}
