/**
 * IT 운영 보고서 — 업체 묶기(순수, import 없음).
 * ITAS 접수에는 고객사 번호 칸이 없고, 상호(vendor) 칸에 **상호 + 현장·메모 + 마감구분**이 붙어 들어옴
 *   (형식 예: 'OO상사 본관 > 별관' · 'OO상사-매월마감' · '(주)OO상사2026-05-21 교체분기마감' · '1주식회사 OO상사본사 / 메모' · '(주)OO상사별관 공사현장').
 * 그래서 접수 하나의 업체 열쇠는 아래 순서로 정함(먼저 걸린 것):
 *   ① 저장된 열쇠(보고서 관리에 등록한 업체 · 이 기간 보고서)가 상호의 앞부분과 같음(가장 긴 것) — 저장된 것과 안 끊기게
 *   ② works 임대리스트 거래처명(정리 이름)이 상호의 앞부분과 같음(가장 긴 것) — 기존 고객사 데이터로 묶음
 *     ①②가 다 걸리면 **더 긴 쪽**(같으면 ①) — 등록한 'OO상사'가 임대리스트의 다른 거래처 'OO상사건설' 접수를 끌어안지 않게(2026-12-16)
 *   ③ 상호 글자 정리(현장·메모·날짜·마감구분 뗌 — vendorHead) → 같은 기간의 다른 ③ 열쇠가 이 열쇠의 앞부분이면 짧은 쪽으로 합침
 *   앞부분 비교는 3글자 이상일 때만(완전히 같으면 길이 상관없음).
 * 열쇠는 it_ops_reports.company_key 로 **저장**됨 — 규칙을 바꾸면 저장된 보고서와 끊길 수 있음(①이 붙잡아 주지만 바꿀 땐 조심).
 * lib/itas/link.ts vendorKey 는 접수 잇기용이라 따로 바뀔 수 있어 가져다 쓰지 않음.
 *
 * 이름 정리(nameCore): NFKC(㈜ → (주)) → CS 앱 상호 앞 순번('3.OO상사'·'1주식회사 OO') 뗌 → 법인 표시(주식회사·(주)·유한회사·사단법인 …) 뗌
 *   → 괄호 안 뗌 → 글자·숫자만 → 소문자 → 80자. 괄호를 떼서 비면 괄호 안을 남긴 채(예 '(OO학교)').
 */

export const NO_NAME_KEY = '~none';

/** 앞부분 비교(①②③)를 하는 가장 짧은 열쇠 길이 */
export const PREFIX_MIN = 3;

// 숫자 1~2자리 + 구분 글자(점·괄호·띄어쓰기·하이픈)가 있거나, 숫자 바로 뒤가 법인 표시일 때만 뗌 — '1등상사'·'24시마트'·'3M코리아'는 그대로
const CS_NUM_HEAD = /^[\s#]*\d{1,2}(?:[\s.)\]-]+(?=주식회사|유한회사|\(주\)|\(유\)|[A-Za-z가-힣])|(?=주식회사|유한회사|\(주\)|\(유\)))/u;
const COMPANY_MARKS = /주식회사|유한책임회사|유한회사|합자회사|합명회사|사단법인|재단법인|학교법인|의료법인|사회복지법인|농업회사법인|\(\s*[주유사재]\s*\)/g;
const BRACKETS = /\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g;

function compact(s: string): string {
  return Array.from(s.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()).slice(0, 80).join('');
}

function len(s: string): number {
  return Array.from(s).length;
}

function marksOff(raw: string | null | undefined): string {
  return String(raw ?? '')
    .normalize('NFKC')
    .replace(CS_NUM_HEAD, '')
    .replace(COMPANY_MARKS, '');
}

/** 이름 정리(비교·저장 열쇠용) — works 거래처명에도 같은 규칙 */
export function nameCore(raw: string | null | undefined): string {
  const base = marksOff(raw);
  return compact(base.replace(BRACKETS, '')) || compact(base);
}

/** 상호 전체(현장·메모 포함)를 정리한 글자들 — 앞부분 비교용(괄호 뗀 것 · 괄호 남긴 것) */
function vendorCores(vendor: string): string[] {
  const base = marksOff(vendor);
  const a = compact(base.replace(BRACKETS, ''));
  const b = compact(base);
  return a === b ? [a] : [a, b];
}

const SEPARATORS = new Set(['>', '/', '|', '\\', '→', '-', '–', '—']);
const OPENS = '([{';
const CLOSES = ')]}';
const DATE_IN = /\d{4}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}/u;
const CLOSE_MARK = /\s*(?:매월|매달|월|분기|반기|연간|연|년|정기)?\s*마감\s*$/u;

/**
 * 상호 칸에서 상호 부분만 — 화면에 보일 이름 · ③ 열쇠의 바탕.
 * 날짜가 나오면 그 앞까지 → 괄호 밖 첫 구분 글자(> / | \ → - –)의 앞까지(앞이 2글자 이상일 때만) → 끝의 마감구분(매월마감·분기마감 …) 뗌.
 */
export function vendorHead(vendor: string | null | undefined): string {
  let s = String(vendor ?? '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(CS_NUM_HEAD, '');
  const d = s.search(DATE_IN);
  if (d > 0) s = s.slice(0, d);
  let depth = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (OPENS.includes(c)) depth += 1;
    else if (CLOSES.includes(c)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && SEPARATORS.has(c)) {
      const head = s.slice(0, i);
      if (len(nameCore(head)) >= 2) {
        s = head;
        break;
      }
    }
  }
  for (let n = 0; n < 2; n += 1) s = s.replace(CLOSE_MARK, '');
  return s.replace(/[\s,.;:·~]+$/u, '').trim();
}

/** ③ 상호 글자로만 만든 열쇠(상호 부분이 비면 NO_NAME_KEY) */
export function companyKeyOf(vendor: string | null | undefined): string {
  return nameCore(vendorHead(vendor)) || NO_NAME_KEY;
}

/** 업체로 보기 어려운 말(열쇠가 이 말이거나, 이 말 + 2글자 안) */
const GENERIC = ['개인', '미상', '모름', '없음', '테스트', '시험', 'test', '고객', '기타', '확인필요', '미확인', '업체명', '상호', '무명', '불명', '사용자'];

/** 열쇠 → 식별 상태 */
export function companyFlagOf(key: string): '' | 'no_name' | 'unclear' {
  if (key === NO_NAME_KEY) return 'no_name';
  const n = len(key);
  if (n < 2) return 'unclear';
  if (/^\d+$/.test(key)) return 'unclear';
  if (GENERIC.some((g) => key === g || (key.startsWith(g) && n <= len(g) + 2))) return 'unclear';
  return '';
}

/** 어떻게 묶었나 — saved 저장된 보고서 열쇠 · works 임대리스트 거래처명 · text 상호 글자만 */
export type CompanyLink = 'saved' | 'works' | 'text';

/** 이미 아는 업체(열쇠 = nameCore 결과 또는 저장된 company_key, 이름 = 보일 이름) */
export type KnownCompany = { key: string; name: string };

export type CompanyPick = { key: string; link: CompanyLink; name: string };

type DictEntry = { key: string; name: string; n: number };
type Dict = Map<string, DictEntry[]>;

function makeDict(list: readonly KnownCompany[] | undefined): Dict {
  const out: Dict = new Map();
  const seen = new Set<string>();
  for (const k of list ?? []) {
    const key = String(k?.key ?? '');
    if (!key || key === NO_NAME_KEY || seen.has(key)) continue;
    seen.add(key);
    const bucket = out.get(key[0]) ?? [];
    bucket.push({ key, name: String(k?.name ?? '').replace(/\s+/g, ' ').trim(), n: len(key) });
    out.set(key[0], bucket);
  }
  for (const bucket of out.values()) bucket.sort((a, b) => b.n - a.n);
  return out;
}

/** 정리 글자들 중 하나의 앞부분과 같은 가장 긴 열쇠(같으면 길이 상관없음, 앞부분은 PREFIX_MIN 이상) */
function longestPrefix(dict: Dict, cores: readonly string[]): DictEntry | null {
  let best: DictEntry | null = null;
  for (const core of cores) {
    if (!core) continue;
    for (const e of dict.get(core[0]) ?? []) {
      if (core === e.key || (e.n >= PREFIX_MIN && core.startsWith(e.key))) {
        if (!best || e.n > best.n) best = e;
        break; // 긴 순으로 놓여 있어 첫 번째가 이 글자의 가장 긴 것
      }
    }
  }
  return best;
}

/**
 * 상호 글자들 → 업체 열쇠(맨 위 설명 ①②③). 같은 상호 글자는 한 번만 셈.
 * saved = 등록 업체 · 이 기간 저장된 보고서(열쇠·이름), works = 임대리스트 거래처(nameCore 열쇠·거래처명).
 */
export function resolveCompanies(vendors: readonly string[], known: { saved?: readonly KnownCompany[]; works?: readonly KnownCompany[] } = {}): Map<string, CompanyPick> {
  const saved = makeDict(known.saved);
  const works = makeDict(known.works);
  const out = new Map<string, CompanyPick>();
  const pending = new Map<string, string>(); // 상호 → ③ 열쇠
  for (const raw of new Set(vendors.map((v) => String(v ?? '')))) {
    const tk = companyKeyOf(raw);
    if (tk === NO_NAME_KEY) {
      out.set(raw, { key: NO_NAME_KEY, link: 'text', name: '' });
      continue;
    }
    const cores = [...vendorCores(raw), tk];
    const s = longestPrefix(saved, cores);
    const w = longestPrefix(works, cores);
    if (s && (!w || s.n >= w.n)) {
      out.set(raw, { key: s.key, link: 'saved', name: s.name });
      continue;
    }
    if (w) {
      out.set(raw, { key: w.key, link: 'works', name: w.name });
      continue;
    }
    pending.set(raw, tk);
  }
  // ③ 끼리: 짧은 열쇠가 긴 열쇠의 앞부분이면 짧은 쪽으로(짧은 것부터 정해 두므로 여러 겹도 맨 짧은 것으로)
  const keys = [...new Set(pending.values())].sort((a, b) => len(a) - len(b) || a.localeCompare(b));
  const root = new Map<string, string>();
  for (const k of keys) {
    let to = k;
    let toLen = 0;
    for (const p of root.keys()) {
      const pl = len(p);
      if (p !== k && pl >= PREFIX_MIN && pl < len(k) && pl > toLen && k.startsWith(p)) {
        to = root.get(p) ?? p;
        toLen = pl;
      }
    }
    root.set(k, to);
  }
  for (const [raw, tk] of pending) out.set(raw, { key: root.get(tk) ?? tk, link: 'text', name: '' });
  return out;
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

/** ③ 으로 묶인 업체의 보일 이름 — 열쇠와 정리 이름이 같은 상호 부분 중 가장 많은 것, 없으면 상호 부분 중 가장 많은 것 */
export function textDisplayName(key: string, vendors: readonly string[]): string {
  const heads = vendors.map((v) => vendorHead(v)).filter(Boolean);
  return pickDisplayName(heads.filter((h) => nameCore(h) === key)) || pickDisplayName(heads);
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
 * 비슷한 업체 — 두 열쇠가 3글자 이상이고 한쪽이 다른 쪽을 품음(앞부분이 아닌 가운데 — 앞부분은 이미 위에서 합침).
 * **합치지 않음** — 화면이 "비슷한 이름"으로 알림만. 돌려주는 값 = 열쇠 → 비슷한 다른 열쇠들.
 */
export function similarKeys(keys: readonly string[]): Map<string, string[]> {
  const usable = keys.filter((k) => k !== NO_NAME_KEY && len(k) >= PREFIX_MIN);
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
