/**
 * 계정 비밀 칸('account') 한 줄 안에 아이디·비밀번호·관리하는 사람을 나눠 담는 꼴 — 2026-12-31.
 *
 * 사용자 요청 "소프트웨어 계약 관리할려면 마스터아이디 비밀번호 쓰는란과 사용자 아이디 비밀번호가 있어야하고
 * 그걸 누가 쓰는지까지" → 답 "응"(SQL 0 — 이미 있는 비밀 칸 한 줄에 줄을 나눠 저장).
 *
 * 저장 꼴(빈 칸은 그 줄을 안 씀):
 *   아이디: …
 *   비밀번호: …
 *   관리: …
 * - 상품(계약) 쪽 = 마스터 계정, 좌석 쪽 = 그 사용자의 계정(쓰는 사람은 좌석의 사용자 칸).
 * - 이 꼴이 아닌 값(시트에서 옮긴 글·예전에 한 칸에 적은 글)은 'legacy' — 지우지 않고 그대로 보여 줌.
 * - ★ 머리말 글자(아이디·비밀번호·관리)를 바꾸면 이미 저장된 값이 전부 '예전 글'로 보임 — 바꾸지 말 것.
 * - ★ renewalNotice.accountIdOf 가 이 파일로 아이디만 뽑음(비밀번호는 응답·글에 절대 안 실음).
 *
 * import 0 — 서버·화면·Node 시험이 같이 씀.
 */

export type AccountParts = { id: string; pw: string; holder: string };

export type ParsedAccount =
  | { kind: 'empty' }
  | { kind: 'parts'; parts: AccountParts }
  | { kind: 'legacy'; raw: string };

/** 아이디 최대 글자(이메일 꼴 포함) */
export const ACCOUNT_ID_MAX = 200;
/** 비밀번호 최대 글자 */
export const ACCOUNT_PW_MAX = 200;
/** 관리하는 사람 최대 글자 */
export const ACCOUNT_HOLDER_MAX = 60;

const LINE_RE = /^(아이디|비밀번호|관리)[:：] ?(.*)$/;
const KEY_OF: Record<string, keyof AccountParts> = { 아이디: 'id', 비밀번호: 'pw', 관리: 'holder' };

/** 아이디에 못 쓰는 글자 — 띄어쓰기와 예전 글의 구분자(/ |) */
const ID_BAD_RE = /[\s/|]/;

const oneLine = (v: string): string => String(v ?? '').replace(/[\r\n]+/g, '');

/** 저장된 값을 읽음. 우리 꼴이면 parts, 아니면 legacy(원문 그대로), 비면 empty. */
export function parseAccountValue(value: string | null | undefined): ParsedAccount {
  const s = String(value ?? '');
  if (s.trim() === '') return { kind: 'empty' };
  const parts: AccountParts = { id: '', pw: '', holder: '' };
  const seen = new Set<keyof AccountParts>();
  for (const line of s.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const m = LINE_RE.exec(line);
    if (!m) return { kind: 'legacy', raw: s };
    const k = KEY_OF[m[1]];
    if (!k || seen.has(k)) return { kind: 'legacy', raw: s };
    seen.add(k);
    parts[k] = m[2];
  }
  // 아이디에 띄어쓰기·/·| 가 있으면 우리가 쓴 값이 아님(예: "아이디: abc / 비밀번호: x"·"아이디:abc/1234" 한 줄 글)
  // ★ 이걸 빼면 예전 글의 비밀번호가 accountIdOf 를 거쳐 갱신 안내 글에 섞여 나갈 수 있음
  if (ID_BAD_RE.test(parts.id)) return { kind: 'legacy', raw: s };
  if (seen.size === 0) return { kind: 'legacy', raw: s };
  // ★ 이 화면(buildAccountValue)이 쓴 모양과 글자까지 같을 때만 칸으로 봄 — 사람이 손으로 적은
  //   "아이디:abc,1234" 같은 글은 예전 글로 남겨 둠(줄 차례·띄어쓰기 하나만 달라도 legacy)
  if (buildAccountValue(parts) !== s) return { kind: 'legacy', raw: s };
  return { kind: 'parts', parts };
}

/** 세 칸을 저장 꼴로. 셋 다 비면 ''(= 지우기). 아이디·관리는 앞뒤 공백을 떼고, 비밀번호는 줄바꿈만 뗌. */
export function buildAccountValue(p: AccountParts): string {
  const id = oneLine(p.id).trim();
  const pw = oneLine(p.pw);
  const holder = oneLine(p.holder).trim();
  const out: string[] = [];
  if (id) out.push(`아이디: ${id}`);
  if (pw.trim()) out.push(`비밀번호: ${pw}`);
  if (holder) out.push(`관리: ${holder}`);
  return out.join('\n');
}

/** 저장 전 검사 — 문제가 있으면 쉬운 말 한 줄, 없으면 '' */
export function checkAccountParts(p: AccountParts): string {
  const id = oneLine(p.id).trim();
  const pw = oneLine(p.pw);
  const holder = oneLine(p.holder).trim();
  if (/\s/.test(id)) return '아이디에 띄어쓰기가 있어요. 띄어쓰기를 지워 주세요.';
  if (ID_BAD_RE.test(id)) return '아이디에 / 나 | 글자는 쓸 수 없어요. 비밀번호는 비밀번호 칸에 따로 적어 주세요.';
  if (id.length > ACCOUNT_ID_MAX) return `아이디가 너무 길어요(${ACCOUNT_ID_MAX}자까지).`;
  if (pw.length > ACCOUNT_PW_MAX) return `비밀번호가 너무 길어요(${ACCOUNT_PW_MAX}자까지).`;
  if (holder.length > ACCOUNT_HOLDER_MAX) return `관리하는 사람 이름이 너무 길어요(${ACCOUNT_HOLDER_MAX}자까지).`;
  return '';
}

const ID_PREFIX_RE = /^(?:id|아이디|계정)\s*[:：]\s*/i;
const PW_PREFIX_RE = /^(?:pw|password|비번|비밀번호|패스워드|암호)\s*[:：]\s*/i;

/**
 * 예전 글을 칸에 나눠 넣을 때 미리 채울 값(사람이 보고 고친 뒤 저장 — 짐작이 틀려도 저장 전에 보임).
 * 첫 구분자(/ · | · 줄바꿈) 앞 = 아이디, 뒤가 한 줄이면 비밀번호. 자신 없으면 빈칸.
 */
export function guessAccountParts(raw: string): AccountParts {
  const s = String(raw ?? '').trim();
  const empty: AccountParts = { id: '', pw: '', holder: '' };
  if (!s) return empty;
  const m = /^(.*?)\s*(?:\/|\||\r?\n)\s*([\s\S]*)$/.exec(s);
  if (!m) {
    const only = s.replace(ID_PREFIX_RE, '');
    return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(only) ? { ...empty, id: only } : empty;
  }
  const id = m[1].trim().replace(ID_PREFIX_RE, '');
  const rest = m[2].trim();
  return {
    id: id && !/\s/.test(id) ? id : '',
    pw: rest && !/[\r\n]/.test(rest) ? rest.replace(PW_PREFIX_RE, '') : '',
    holder: '',
  };
}
