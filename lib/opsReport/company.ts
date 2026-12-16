/**
 * IT 운영 보고서 — 업체 묶기(순수, import 없음).
 * ITAS 접수에는 고객사 번호 칸이 없어 **상호(vendor) 글자를 정리한 열쇠**로 묶음 — 같은 업체의 여러 접수 = 한 업체.
 * 이 열쇠는 it_ops_reports.company_key 로 **저장**되므로 규칙을 바꾸면 저장된 보고서와 끊김 → 바꾸지 말 것
 * (lib/itas/link.ts vendorKey 는 접수 잇기용이라 따로 바뀔 수 있어 가져다 쓰지 않음).
 *
 * 정리: NFKC(㈜ → (주)) → CS 앱 상호 앞 순번 머리('3.OO상사') 뗌 → 회사 꼬리((주)·주식회사·(유)·유한회사) 뗌 → 괄호 안(지점·메모) 뗌
 *       → 글자·숫자만 → 소문자 → 80자. 괄호를 떼서 비면 괄호를 남긴 채 다시(예 '(OO학교)').
 */

export const NO_NAME_KEY = '~none';

// 숫자 1~2자리 + 구분 글자(점·괄호·띄어쓰기·하이픈)가 **있어야** 뗌 — '1등상사'·'24시마트'·'3M코리아'처럼 이름 안의 숫자는 그대로
const CS_NUM_HEAD = /^[\s#]*\d{1,2}[\s.)\]-]+(?=주식회사|유한회사|\(주\)|\(유\)|[A-Za-z가-힣])/u;
const COMPANY_MARKS = /주식회사|유한회사|유한책임회사|\(\s*주\s*\)|\(\s*유\s*\)/g;
const BRACKETS = /\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g;

function compact(s: string): string {
  return Array.from(s.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()).slice(0, 80).join('');
}

/** 상호 → 저장 열쇠(빈 상호 = NO_NAME_KEY) */
export function companyKeyOf(vendor: string | null | undefined): string {
  const base = String(vendor ?? '')
    .normalize('NFKC')
    .replace(CS_NUM_HEAD, '')
    .replace(COMPANY_MARKS, '');
  const k = compact(base.replace(BRACKETS, ''));
  if (k) return k;
  const k2 = compact(base);
  return k2 || NO_NAME_KEY;
}

/** 업체로 보기 어려운 말(열쇠가 이 말이거나, 이 말 + 2글자 안) */
const GENERIC = ['개인', '미상', '모름', '없음', '테스트', '시험', 'test', '고객', '기타', '확인필요', '미확인', '업체명', '상호', '무명', '불명', '사용자'];

/** 열쇠 → 식별 상태 */
export function companyFlagOf(key: string): '' | 'no_name' | 'unclear' {
  if (key === NO_NAME_KEY) return 'no_name';
  const len = Array.from(key).length;
  if (len < 2) return 'unclear';
  if (/^\d+$/.test(key)) return 'unclear';
  if (GENERIC.some((g) => key === g || (key.startsWith(g) && len <= Array.from(g).length + 2))) return 'unclear';
  return '';
}

/** 화면에 보일 상호 — 가장 많이 적힌 글자(같으면 먼저 본 것) */
export function pickDisplayName(names: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const raw of names) {
    const n = String(raw ?? '').replace(/\s+/g, ' ').trim();
    if (!n) continue;
    counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  let best = '';
  let bestN = 0;
  for (const [n, c] of counts) {
    if (c > bestN) {
      best = n;
      bestN = c;
    }
  }
  return best;
}

/** 서로 다른 글자로 적힌 상호(공백 정리 뒤, 많은 순, 최대 max) */
export function distinctNames(names: readonly string[], max = 5): string[] {
  const counts = new Map<string, number>();
  for (const raw of names) {
    const n = String(raw ?? '').replace(/\s+/g, ' ').trim();
    if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([n]) => n);
}

/**
 * 비슷한 업체 — 두 열쇠가 3글자 이상이고 한쪽이 다른 쪽을 품음(예 'oo상사' ↔ 'oo상사본점'). **합치지 않음** — 화면이 "비슷한 이름"으로 알림만.
 * 돌려주는 값 = 열쇠 → 비슷한 다른 열쇠들.
 */
export function similarKeys(keys: readonly string[]): Map<string, string[]> {
  const usable = keys.filter((k) => k !== NO_NAME_KEY && Array.from(k).length >= 3);
  const out = new Map<string, string[]>();
  for (let i = 0; i < usable.length; i += 1) {
    for (let j = i + 1; j < usable.length; j += 1) {
      const a = usable[i];
      const b = usable[j];
      if (a.includes(b) || b.includes(a)) {
        out.set(a, [...(out.get(a) ?? []), b]);
        out.set(b, [...(out.get(b) ?? []), a]);
      }
    }
  }
  return out;
}
