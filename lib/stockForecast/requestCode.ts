/**
 * 영업 확인서 요청 한 줄 → IT재고 구분 짐작 (설계 2026-12-02-asset-history-spec-forecast Y5 — 시트 A칸 수식 그대로 계산).
 * 순수(import 는 타입·gubunRule 만 — Node 로 옮겨 적어 돌려 볼 수 있음). 화면(forecast.ts)이 씀.
 *
 * 순서: 품목 → 볼 글(사양 CPU · 모델명 · specExtra 글 — 설치장소·요청사항은 안 봄) → 글 속 구분코드·IT 라벨 → CPU → 세대(I 계열만) → 그래픽
 *   → 모르는 칸은 경계값을 다 넣어 gubunFromParts → 후보 구분 집합 → 글 속 구분코드·낱말(고급/일반·사무/설계)로 좁힘
 *   → 좁혔더니 비면(영업 글과 사양이 다름) 둘을 합친 후보·확실 아님. 확실 = 후보 딱 하나 + 다름 없음.
 * 가정 G1: 그래픽 칸이 비고 글에 설계·디자인·CAD·캐드·3D·렌더·영상이 없으면 내장(0) — 맞춤 검사(Y11)로 배포 뒤 확인.
 * 애매하면 맞추지 않음(후보 묶음). 예문·시험엔 실제 업체·자산번호 쓰지 말 것(OO상사·A0001).
 */
import { gubunFromLabel, gubunFromParts, splitGubunCode, type GubunCategory } from '@/lib/inventory/gubunRule';
import type { ForecastCategory, ForecastLine, RequestGuess } from './types';

/** 세대를 모를 때 넣어 보는 값(시트 경계 8·9·10·12 를 다 지남) */
export const GEN_PROBE: readonly number[] = [7, 8, 9, 10, 11, 12];
/** 그래픽을 모를 때 넣어 보는 값(시트 경계 730·1000·1050·1060·1080·1660 앞뒤) */
export const VGA_PROBE: readonly number[] = [0, 730, 731, 999, 1000, 1050, 1060, 1080, 1659, 1660];
const VGA_PROBE_DISCRETE: readonly number[] = VGA_PROBE.filter((v) => v > 0);

const DESIGN_WORDS = /설계|디자인|CAD|캐드|3D|렌더|영상/i;

const s = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '').trim();

/**
 * 셀 품목(Y5 품목 줄): 모니터 → 모니터 / 장비 중 노트북·맥북·그램·갤럭시북 → 노트북 / 데스크·본체·PC·미니PC·올인원·워크스테이션 → 데스크탑 / 그 밖 → null(안 셈).
 * 태블릿·아이패드는 'PC'가 들어 있어도 안 셈.
 */
export function forecastCategoryOf(cat: string, kind: ForecastLine['kind']): ForecastCategory | null {
  if (kind === 'monitor') return '모니터';
  if (kind !== 'device') return null;
  const c = s(cat);
  if (/태블릿|아이패드|패드/i.test(c)) return null;
  if (/노트북|맥북|그램|갤럭시\s*북|laptop|notebook/i.test(c)) return '노트북';
  if (/데스크|본체|PC|올인원|일체형|워크스테이션/i.test(c)) return '데스크탑';
  return null;
}

// ───────────── 글 읽기 ─────────────

/** 글 속 구분코드(`I5고사데`, 범위 `I5-I7일설데` → 둘). 찾은 자리는 지운 글도 돌려줌(낱말 읽기에서 '고사'·'일설'이 안 걸리게) */
export function codesInText(text: string): { codes: string[]; rest: string } {
  const codes: string[] = [];
  const rest = text.replace(
    /([A-Za-z][0-9])(?:\s*[-~/]\s*([A-Za-z][0-9]))?\s*(고|일)\s*(사|설)\s*(데|노)/g,
    (_m, a: string, b: string | undefined, t: string, u: string, k: string) => {
      for (const cpu of [a, b]) if (cpu) codes.push(`${cpu.toUpperCase()}${t}${u}${k}`);
      return ' ';
    },
  );
  return { codes: [...new Set(codes)], rest };
}

/** 글 속 IT 라벨(`I5/11/8/256/X/내장` 꼴) — 시트 수식으로 바로 구분. 찾은 자리는 지운 글도 */
export function labelsInText(text: string): { labels: string[]; rest: string } {
  const labels: string[] = [];
  const rest = text.replace(/(?<![A-Za-z0-9])[A-Za-z][0-9A-Za-z]\/[^/\s]+\/[^/\s]+\/[^/\s]+\/[^/\s]+\/[^/\s]+/g, (m) => {
    labels.push(m);
    return ' ';
  });
  return { labels, rest };
}

/** 구분코드 앞 CPU 두 글자를 대문자로(시트는 라벨 글자 그대로 붙임 — 'i5/…' 라벨이면 'i5고사데') */
function normCode(code: string): string {
  return splitGubunCode(code) || /^m\d맥북$/i.test(code) ? code.slice(0, 2).toUpperCase() + code.slice(2) : code;
}

/** 구분 결과가 진짜 구분(확인필요·#VALUE!·라벨 그대로 아님)인지 */
function isRealCode(code: string): boolean {
  return !!splitGubunCode(code) || code === '맥미니' || /^M\d맥북$/i.test(code);
}

const isAppleContext = (t: string) => /맥북|맥미니|맥\s*미니|mac|apple|애플|아이맥/i.test(t);

/**
 * CPU 두 글자(I5·U7·A5·M2 …) + 그 자리 바로 뒤 숫자로 읽은 세대.
 * i3·i5·i7·i9 → I# · 울트라/Ultra 5·7·9·U5 → U# · Core 5 210H(울트라·i 없이) → I# + 세대 앞 두 자리 · 라이젠/Ryzen/R5 → A# · (애플 글일 때만) M1~M4 → M#.
 * cpuField = 사양 CPU 칸(그 칸에서만 'A5' 그대로·모델 숫자만 있는 '12400' 도 읽음).
 */
export function cpusInText(text: string, cpuField: string, apple: boolean): { cpus: string[]; gens: number[] } {
  const cpus = new Set<string>();
  const gens = new Set<number>();
  let t = ` ${text} `;
  // 울트라 먼저(뒤의 Core 5 패턴에 안 걸리게 모델 숫자까지 지움 — 'Core Ultra 7 155H')
  t = t.replace(/(?:(?:코어|core)\s*)?(?:울트라|ultra)\s*([3579])(?![0-9])(?:\s*-?\s*\d{3}[A-Za-z]{0,2})?/gi, (_m, n: string) => {
    cpus.add(`U${n}`);
    return ' ';
  });
  t = t.replace(/(?<![A-Za-z0-9])U([3579])(?![0-9A-Za-z])/g, (_m, n: string) => {
    cpus.add(`U${n}`);
    return ' ';
  });
  // Core 5 210H — IT 라벨은 I5/210 (시트 세대 = 앞 두 자리 21)
  t = t.replace(/(?:코어|core)\s*([3579])\s*-?\s*(\d{3})(?![0-9])/gi, (_m, n: string, d: string) => {
    cpus.add(`I${n}`);
    gens.add(Number(d.slice(0, 2)));
    return ' ';
  });
  // 'Corei5' 처럼 붙여 쓴 것
  t = t.replace(/(core|코어)(?=i[3579])/gi, '$1 ');
  // i5 + 바로 뒤 세대 숫자
  const iRe = /(?<![A-Za-z0-9])i([3579])(?![0-9])(?:\s*([-/ ])\s*(\d{1,5})(?![0-9])(?!\s*(?:GB|G\b|TB|T\b|MB|기가|테라|인치|형|"|”)))?/gi;
  for (const m of t.matchAll(iRe)) {
    cpus.add(`I${m[1]}`);
    if (m[3]) {
      const g = genFromModelNumber(m[3], m[2] ?? '');
      if (g !== null) gens.add(g);
    }
  }
  // 라이젠
  for (const m of t.matchAll(/(?:라이젠|ryzen)\s*([3579])(?![0-9])/gi)) cpus.add(`A${m[1]}`);
  for (const m of t.matchAll(/(?<![A-Za-z0-9])R([3579])(?![0-9A-Za-z])/g)) cpus.add(`A${m[1]}`);
  // 사양 CPU 칸에 IT 라벨처럼 'A5' 만 적은 것
  for (const m of ` ${cpuField} `.matchAll(/(?<![A-Za-z0-9])A([3579])(?![0-9A-Za-z])/g)) cpus.add(`A${m[1]}`);
  // 애플
  if (apple) {
    for (const m of t.matchAll(/(?<![A-Za-z0-9.])M([1-4])(?![0-9])/g)) cpus.add(`M${m[1]}`);
    if (/맥\s*미니|mac\s*mini/i.test(t) && ![...cpus].some((c) => c.startsWith('M'))) cpus.add('M?');
  }
  // 'N세대'·'Nth'·'N gen'
  for (const m of t.matchAll(/(?<![0-9])(\d{1,2})\s*세대/g)) addGen(gens, Number(m[1]));
  for (const m of t.matchAll(/(?<![0-9])(\d{1,2})\s*(?:th|nd|rd|st)\b/gi)) addGen(gens, Number(m[1]));
  for (const m of t.matchAll(/(?<![0-9])(\d{1,2})\s*gen\b/gi)) addGen(gens, Number(m[1]));
  // 사양 CPU 칸의 모델 숫자만(예 '인텔 12400F') — 그래픽 꼬리·용량 숫자는 빼고
  for (const m of ` ${cpuField} `.matchAll(
    /(?<![A-Za-z0-9])(?<!(?:RTX|GTX|GT|RX|Quadro|DDR\d?)\s?)(\d{4,5})[A-Za-z]{0,2}\d?(?![0-9])(?!\s*(?:GB|G\b|TB|MB|MHz|기가))/gi,
  )) {
    const g = genFromModelNumber(m[1], '');
    if (g !== null) gens.add(g);
  }
  return { cpus: [...cpus], gens: [...gens] };
}

function addGen(gens: Set<number>, n: number) {
  if (Number.isFinite(n) && n >= 1 && n <= 20) gens.add(n);
}

/**
 * 인텔 모델 숫자 → 세대: 다섯 자리 → 앞 두 자리(12400 → 12) · 네 자리 1로 시작 → 앞 두 자리(1235 → 12) · 네 자리 2~9 → 앞 한 자리(8500 → 8)
 * · 두 자리(I5-10, I5/12) → 그 숫자(2~14) · 한 자리는 '-'·'/' 로 붙었을 때만(I5-9) · 세 자리 → 모름(null).
 */
export function genFromModelNumber(digits: string, sep: string): number | null {
  const d = digits.trim();
  if (!/^\d+$/.test(d)) return null;
  if (d.length === 5) return Number(d.slice(0, 2));
  if (d.length === 4) return d.startsWith('1') ? Number(d.slice(0, 2)) : Number(d.slice(0, 1));
  if (d.length === 2) {
    const n = Number(d);
    return n >= 2 && n <= 14 ? n : null;
  }
  if (d.length === 1 && (sep === '-' || sep === '/')) {
    const n = Number(d);
    return n >= 1 ? n : null;
  }
  return null;
}

type VgaRead = { values: number[] | null; discreteUnknown: boolean; assumedNoGpu: boolean };

/** 그래픽 칸 글에서 숫자(3~4자리, GB·G 붙은 메모리 숫자 뺌) */
function gpuNumbers(text: string): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(/(?<![0-9])(\d{3,4})(?![0-9])(?!\s*(?:GB|G\b|TB|MB|기가))/gi)) out.add(Number(m[1]));
  return [...out];
}

/** 그 밖 글(CPU·모델·사양 글)에서는 그래픽 이름이 붙은 숫자만(RTX 3060·GTX1660·GT1030·Quadro P620·RX 6600) */
function namedGpuNumbers(text: string): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(/(?:RTX|GTX|GT|RX|Quadro|GeForce|Radeon\s*RX|Arc)\s*-?\s*[A-Za-z]?\s*(\d{3,4})(?![0-9])/gi)) out.add(Number(m[1]));
  return [...out];
}

/**
 * VGA(시트 C칸 숫자): 그래픽 칸 먼저 — 내장·없음·X·UHD·Iris → 0 / 그래픽 숫자 / '외장'(숫자 없음) → 0보다 큰 것 중 모름.
 * 칸이 비면 다른 글의 그래픽 이름 숫자 → '내장'·'외장' 낱말 → (G1) 설계 낱말이 없으면 0, 있으면 모름. explicitCodes 가 있으면 G1 안 씀(글의 구분코드가 정함).
 */
export function readVga(gfx: string, others: string, wordText: string, explicitCodes: boolean): VgaRead {
  const g = s(gfx);
  if (g) {
    const discrete = /rtx|gtx|\bgt\s*-?\d|quadro|geforce|nvidia|\brx\s*-?\d|radeon\s*rx|\barc\b|외장|그래픽\s*카드/i.test(g);
    const integrated =
      /^(x|없음|내장|미포함|해당\s*없음|-|no|none|0)$/i.test(g) || /내장|uhd|iris|intel|인텔|hd\s*graphics|radeon\s*graphics|vega/i.test(g);
    // 'Intel HD 4600' 처럼 내장 이름에 붙은 숫자를 그래픽카드 숫자로 읽지 않게 내장 먼저
    if (integrated && !discrete) return { values: [0], discreteUnknown: false, assumedNoGpu: false };
    const nums = gpuNumbers(g);
    if (nums.length) return { values: nums, discreteUnknown: false, assumedNoGpu: false };
    if (discrete || /vga|gpu/i.test(g)) return { values: null, discreteUnknown: true, assumedNoGpu: false };
    return { values: null, discreteUnknown: false, assumedNoGpu: false };
  }
  const named = namedGpuNumbers(others);
  if (named.length) return { values: named, discreteUnknown: false, assumedNoGpu: false };
  if (/외장|그래픽\s*카드/.test(others)) return { values: null, discreteUnknown: true, assumedNoGpu: false };
  if (/내장/.test(others)) return { values: [0], discreteUnknown: false, assumedNoGpu: false };
  if (explicitCodes || DESIGN_WORDS.test(wordText)) return { values: null, discreteUnknown: false, assumedNoGpu: false };
  return { values: [0], discreteUnknown: false, assumedNoGpu: true };
}

/** 낱말: 고급·고사양·고성능 → 고 / 일반·보급 → 일 · 사무 → 사 / 설계·디자인·CAD·캐드·3D → 설 (둘 다 있으면 그 칸은 안 좁힘) */
export function wordsInText(text: string): { tier: '고' | '일' | null; use: '사' | '설' | null } {
  const hi = /고급|고사양|고성능/.test(text);
  const lo = /일반|보급/.test(text);
  const office = /사무/.test(text);
  const design = /설계|디자인|CAD|캐드|3D/i.test(text);
  return { tier: hi === lo ? null : hi ? '고' : '일', use: office === design ? null : office ? '사' : '설' };
}

/**
 * 모니터 인치: 사양 '인치' 칸 숫자 하나 → 없으면 모델·사양 글의 24인치·24"·24형·24inch·**24모니터**(영업이 모델 칸에 "24모니터"로 적음 —
 * 2026-12-03 사용자 신고, 숫자 바로 뒤 '모니터'일 때만 — LS24C310 같은 모델 번호 속 숫자는 안 읽음) (둘 이상 다르면 모름)
 */
export function inchOf(inchField: string, texts: string): number | null {
  const pick = (vals: number[]): number | null => {
    const u = [...new Set(vals.filter((v) => v >= 10 && v <= 100))];
    return u.length === 1 ? u[0] : null;
  };
  const f = s(inchField);
  if (f) {
    const vals = [...f.matchAll(/(?<![0-9.])(\d{2}(?:\.\d{1,2})?)(?![0-9])/g)].map((m) => Number(m[1]));
    return pick(vals);
  }
  const vals = [...texts.matchAll(/(?<![0-9.])(\d{2}(?:\.\d{1,2})?)\s*(?:인치|"|”|''|형|inch|모니터)/gi)].map((m) => Number(m[1]));
  return pick(vals);
}

/** 인치 글자: 24 → '24인치', 23.8 → '23.8인치' */
export function inchLabel(inch: number): string {
  return `${Number(inch.toFixed(2))}인치`;
}

const suffixOf = (c: GubunCategory) => (c === '데스크탑' ? '데' : '노');

function codeMatchesCategory(code: string, c: GubunCategory): boolean {
  const sp = splitGubunCode(code);
  if (sp) return sp.kind === suffixOf(c);
  if (code === '맥미니') return c === '데스크탑' || c === '노트북';
  if (/^M\d맥북$/i.test(code)) return c === '노트북';
  return false;
}

/** 모르는 칸에 경계값을 다 넣어 본 구분 집합 */
function computeCandidates(c: GubunCategory, cpus: readonly string[], gens: readonly number[], vgas: readonly number[], has5080: boolean): Set<string> {
  const out = new Set<string>();
  for (const cpu of cpus) {
    // 맥미니(칩 모름) — 데스크탑 수식은 'M'이면 맥미니, 노트북은 칩 숫자가 있어야 맥북
    if (cpu === 'M?') {
      if (c === '데스크탑') out.add('맥미니');
      continue;
    }
    const isI = cpu.toUpperCase().startsWith('I');
    const genList = isI ? (gens.length ? gens : GEN_PROBE) : [GEN_PROBE[0]];
    for (const gen of genList) for (const vga of vgas) out.add(gubunFromParts({ category: c, cpu2: cpu, gen, vga, has5080 }));
  }
  return out;
}

function sameSet(a: Set<string>, b: Set<string>): boolean {
  return a.size === b.size && [...a].every((x) => b.has(x));
}

const REASON: Record<'cpu' | 'cpus' | 'gen' | 'vga' | 'conflict' | 'codes', string> = {
  cpu: 'CPU를 몰라서',
  cpus: 'CPU가 여럿 적혀 있어서',
  gen: '세대를 몰라서',
  vga: '그래픽을 몰라서',
  conflict: '영업 글과 사양이 서로 달라서',
  codes: '영업 글에 구분이 여럿이라',
};

/**
 * 영업 요청 한 줄 → 구분 짐작(Y5). 모니터는 인치만(구분 이름은 재고를 보는 forecast 가 정함).
 * 예(확실): i5-12400 + 그래픽 빈칸 데스크탑 → I5고사데 / i3 데스크탑 → I3일사데 / 울트라 5 노트북 + 내장 → U5고사노 /
 *   I7 고급설계 데스크탑 → I7고설데 / i5-8500 사무용 → I5일사데.
 * 예(후보): I5 사무용 데스크탑 → I5고사데·I5일사데 / i5-12400 일반사무 → I5고사데·I5일사데(다름).
 */
export function guessRequest(line: Pick<ForecastLine, 'cat' | 'kind' | 'model' | 'maker' | 'spec' | 'extraText'>): RequestGuess {
  const category = forecastCategoryOf(line.cat, line.kind);
  const base: RequestGuess = {
    category,
    candidates: null,
    sure: false,
    conflict: false,
    unknown: [],
    label: '',
    reason: '',
    assumedNoGpu: false,
    inch: null,
  };
  const spec = line.spec ?? {};
  const cpuField = s(spec.CPU);
  const model = s(line.model);
  const extra = s(line.extraText);
  const all = [cpuField, model, extra].filter(Boolean).join(' / ');

  if (category === null) return { ...base, label: '다른 품목' };

  if (category === '모니터') {
    const inch = inchOf(s(spec.인치), [model, extra].filter(Boolean).join(' / '));
    if (inch === null) return { ...base, unknown: ['inch'], label: '모니터 인치 모름', reason: '인치를 몰라서' };
    return { ...base, sure: true, inch, label: inchLabel(inch) };
  }

  // 글 속 IT 라벨 → 구분코드 → 남은 글
  const lab = labelsInText(all);
  const labelCodes = lab.labels.map((l) => normCode(gubunFromLabel(category, l))).filter(isRealCode);
  const cod = codesInText(lab.rest);
  const wordText = cod.rest;
  const rawCodes = [...new Set([...labelCodes, ...cod.codes])];
  const codes = rawCodes.filter((c) => codeMatchesCategory(c, category));
  let conflict = codes.length !== rawCodes.length; // 노트북 줄에 '…데' 처럼 품목이 다른 구분코드

  const apple = isAppleContext(`${line.cat} ${line.maker} ${model} ${extra}`);
  const read = cpusInText(all, cpuField, apple);
  let cpus = read.cpus;
  if (cpus.length === 0 && codes.length) cpus = [...new Set(codes.map((c) => splitGubunCode(c)?.cpu2.toUpperCase()).filter((x): x is string => !!x))];
  if (cpus.length === 0) {
    if (codes.length === 1 && !conflict) return { ...base, candidates: codes, sure: true, label: codes[0] };
    if (codes.length) return { ...base, candidates: codes, conflict, label: `${codes.join('·')} 중`, reason: conflict ? REASON.conflict : REASON.codes };
    return { ...base, unknown: ['cpu'], label: `${category} 구분 모름`, reason: REASON.cpu };
  }

  const others = [cpuField, model, extra].join(' / ');
  const vga = readVga(s(spec.그래픽), others, wordText, codes.length > 0);
  const has5080 = /5080/.test(`${all} ${s(spec.그래픽)}`);
  const vgaValues = vga.values ?? (vga.discreteUnknown ? VGA_PROBE_DISCRETE : VGA_PROBE);
  let cand = computeCandidates(category, cpus, read.gens, vgaValues, has5080);
  if (cand.size === 0 && codes.length === 0) return { ...base, unknown: ['cpu'], label: `${category} 구분 모름`, reason: REASON.cpu };

  // 글 속 구분코드로 좁힘(계산이 아무것도 안 냈으면 — 노트북 맥미니 등 — 글의 구분코드 그대로)
  if (codes.length && cand.size === 0) cand = new Set(codes);
  else if (codes.length) {
    const narrowed = [...cand].filter((c) => codes.includes(c));
    if (narrowed.length) cand = new Set(narrowed);
    else {
      conflict = true;
      for (const c of codes) cand.add(c);
    }
  }
  // 낱말로 좁힘(구분코드 모양만 — 맥미니·맥북은 그대로)
  const w = wordsInText(wordText);
  if (w.tier || w.use) {
    const keep = (c: string) => {
      const sp = splitGubunCode(c);
      if (!sp) return true;
      return (!w.tier || sp.tier === w.tier) && (!w.use || sp.use === w.use);
    };
    const narrowed = [...cand].filter(keep);
    if (narrowed.length) cand = new Set(narrowed);
    else {
      conflict = true;
      const suffix = suffixOf(category);
      for (const cpu of cpus) {
        if (cpu.startsWith('M')) continue;
        for (const t of w.tier ? [w.tier] : (['고', '일'] as const)) for (const u of w.use ? [w.use] : (['사', '설'] as const)) cand.add(`${cpu}${t}${u}${suffix}`);
      }
    }
  }

  const candidates = [...cand].sort();
  const unknown: RequestGuess['unknown'] = [];
  const hasI = cpus.some((c) => c.startsWith('I'));
  if (hasI && read.gens.length === 0) unknown.push('gen');
  if (vga.values === null) unknown.push('vga');
  const sure = candidates.length === 1 && !conflict;
  // 가정 G1 이 결과를 정했는지(그래픽을 모른다고 보면 후보가 달라질 때만 표시)
  const assumedNoGpu = vga.assumedNoGpu && !sameSet(computeCandidates(category, cpus, read.gens, VGA_PROBE, has5080), computeCandidates(category, cpus, read.gens, [0], has5080));
  let reason = '';
  if (!sure) {
    const r: string[] = [];
    if (conflict) r.push(REASON.conflict);
    if (cpus.length > 1) r.push(REASON.cpus);
    if (unknown.includes('gen')) r.push(REASON.gen);
    if (unknown.includes('vga')) r.push(REASON.vga);
    if (!r.length && codes.length > 1) r.push(REASON.codes);
    reason = r.join(' · ');
  }
  return {
    ...base,
    candidates,
    sure,
    conflict,
    unknown,
    label: sure ? candidates[0] : `${candidates.join('·')} 중`,
    reason,
    assumedNoGpu,
  };
}
