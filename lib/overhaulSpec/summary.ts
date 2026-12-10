/**
 * 오버홀 사양 — 읽은 값(ParsedRaw) → 사양 6조각(시트 P·IT재고 B) + 부품 글자(시트 D~J) + 구분(C) + 시리얼 글자(Q).
 * 순수(실행 import = config·specLabel·gubunRule — Node 시험 같이). 로그 없음.
 * 설계 docs/tasks/2026-12-10-spec-paste-overhaul.md §0-6·V6·V7(부품 글자 꼴은 데이터실 실측이 기준 — 아래 각 함수 주석).
 *
 * ── 6조각 관례(시트 P 실측, 데이터실 2026-12-10) ──
 *   CPU  I3·I5·I7·I9(인텔 코어 iN) · U5·U7·U9(코어 울트라) · I5(코어 5·7 시리즈 1·2 = 'I'+숫자) · A3~A9(라이젠)
 *   세대 두 자리 `08`·`12`(iN-4자리 = 0+첫 자리, 1로 시작+꼬리(1135G7) = 앞 두 자리, 5자리 = 앞 두 자리, `nth Gen` 머리 = 그 숫자),
 *        울트라·코어 N = 모델 세 자리(`225`), 라이젠 4자리 = 앞 두 자리(5600 → `56`)·3자리 = 그대로
 *   RAM  모듈 합계 GB
 *   SSD  **A 규칙(팀장 결정)**: 이름에 NNNGB·NTB 가 있으면 그 숫자, 없으면 GiB×1.0737 을 128·256·512·1024·2048 중 가장 가까운 급
 *   HDD  회전 디스크 = 1TB 급 이상 TB 숫자(1863GiB → `2`)·아니면 GB 급 / 디스크가 SSD 둘이면 작은 쪽 SSD 칸·큰 쪽 HDD 칸(1TB 급 이상 TB 숫자) / 없음 `X`
 *   그래픽 외장 = 숫자(+`TI`·`S`), 인텔 Arc 내장 = `Arc`, 내장 = `내장`(기본 디스플레이 어댑터만이면 내장, 단 F·KF CPU 는 모름)
 *   자신 없는 조각 = '?'(UNKNOWN_SLOT) — 사람이 채워야 사양 저장(M4). 맥은 전부 '?'.
 */
import { normalizeSlot, SPEC_SLOTS } from '@/lib/inventory/specLabel';
import { gubunFromLabel } from '@/lib/inventory/gubunRule';
import { isGenericSerial, OVERHAUL_FIELD_MAX } from './config';
import type {
  OverhaulPartKey,
  OverhaulParts,
  OverhaulSlotName,
  OverhaulSlots,
  OverhaulSummary,
  ParsedDisk,
  ParsedGpu,
  ParsedMemoryModule,
  ParsedRaw,
} from './types';

/** 자신 없는 조각 표시 */
export const UNKNOWN_SLOT = '?';

/** 부품 칸 — 기록 칸 이름·시트 칸·화면 이름(화면 ✎ 고치기 칸 순서) */
export const OVERHAUL_PART_FIELDS: readonly { key: OverhaulPartKey; col: 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J'; label: string }[] = [
  { key: 'os', col: 'D', label: 'OS' },
  { key: 'cpu', col: 'E', label: 'CPU' },
  { key: 'board', col: 'F', label: '메인보드' },
  { key: 'memory', col: 'G', label: '메모리' },
  { key: 'gpu', col: 'H', label: '그래픽카드' },
  { key: 'ssd', col: 'I', label: 'SSD' },
  { key: 'hdd', col: 'J', label: 'HDD' },
];

/** 빈 부품 */
export function emptyParts(): OverhaulParts {
  return { os: '', cpu: '', board: '', memory: '', gpu: '', ssd: '', hdd: '' };
}

const oneSpace = (s: string) => String(s ?? '').replace(/\s+/g, ' ').trim();

// ───────── CPU ─────────

/** CPU 이름 → { cpu: 'I5', gen: '12' } — 규칙 밖이면 null */
export function cpuSlots(name: string): { cpu: string; gen: string } | null {
  const n = oneSpace(name);
  let m: RegExpExecArray | null;
  if ((m = /Core(?:\(TM\))?\s*Ultra\s+([3579])\s+(\d{3})/i.exec(n))) return { cpu: 'U' + m[1], gen: m[2] };
  if ((m = /Core\(TM\)\s+([3579])\s+(\d{3})[A-Z]*\b/.exec(n))) return { cpu: 'I' + m[1], gen: m[2] };
  if ((m = /\bi([3579])-(\d{4,5})([A-Z][A-Z0-9]*)?\b/i.exec(n))) {
    const th = /\b(\d{1,2})th Gen\b/i.exec(n);
    let gen: string;
    if (th) gen = th[1];
    else if (m[2].length === 5) gen = m[2].slice(0, 2);
    else if (m[2][0] === '1' && m[3]) gen = m[2].slice(0, 2); // 1035G4 꼴(10세대 노트북 4자리)
    else gen = m[2][0];
    return { cpu: 'I' + m[1], gen: gen.padStart(2, '0') };
  }
  if ((m = /Ryzen\s+([3579])\s+(?:PRO\s+)?(\d{3,4})/i.exec(n))) return { cpu: 'A' + m[1], gen: m[2].length === 4 ? m[2].slice(0, 2) : m[2] };
  return null;
}

/** F·KF = 내장 그래픽 없는 인텔 */
const NO_IGPU_RE = /\bi[3579]-\d{4,5}K?F\b/i;

/**
 * E 칸에 모델 꼬리(F·K·U·H·G7 …)를 남길지 — false(팀장 결정 2026-12-10: 시트 옛 기록과 글자가 같게).
 * 근거(2026-12-10 실측, 최근 300줄): 시트 사람 값은 꼬리를 뗀 꼴(`i5-12400 (12세대)`)이 다수 — 뗌 279/300 같음, 남김 77/300.
 * 6조각·판정에는 영향 없음(F CPU 의 내장 그래픽 판단은 원문 이름으로 따로 함).
 */
export const CPU_TEXT_KEEP_SUFFIX = false;

/**
 * E 칸 글자(꼬리 뗌): `인텔 코어 i5-12400 (12세대) 6코어 12스레드` · `인텔 코어 Ultra 5 225 14코어 14스레드`
 * · `인텔 코어 7 240 10코어 16스레드` · `AMD 라이젠 5 5600G 6코어 12스레드`(라이젠은 G·X 가 모델 이름이라 그대로) · 그 밖 = 이름에서 (R)·(TM)·클럭·`n-Core Processor` 를 뗀 글.
 * 세대는 6조각과 같은 두 자리(`(09세대)` — 실측 꼴). 코드명(앨더레이크 등)은 틀릴 수 있어 안 넣음(V7). 코어·스레드는 원문 숫자가 있을 때만.
 */
export function cpuText(cpu: ParsedRaw['cpu']): string {
  if (!cpu) return '';
  const n = oneSpace(cpu.name);
  const sfx = (s: string) => (CPU_TEXT_KEEP_SUFFIX ? s.toUpperCase() : '');
  let m: RegExpExecArray | null;
  let head: string;
  if ((m = /Core(?:\(TM\))?\s*Ultra\s+([3579])\s+(\d{3})([A-Z]*)/i.exec(n))) head = `인텔 코어 Ultra ${m[1]} ${m[2]}${sfx(m[3])}`;
  else if ((m = /Core\(TM\)\s+([3579])\s+(\d{3})([A-Z]*)/.exec(n))) head = `인텔 코어 ${m[1]} ${m[2]}${sfx(m[3])}`;
  else if ((m = /\bi([3579])-(\d{4,5})([A-Z][A-Z0-9]*)?\b/i.exec(n))) {
    const s = cpuSlots(n);
    head = `인텔 코어 i${m[1]}-${m[2]}${sfx(m[3] ?? '')}${s ? ` (${s.gen}세대)` : ''}`;
  } else if ((m = /Ryzen\s+([3579])\s+(PRO\s+)?(\d{3,4}[A-Z0-9]*)/i.exec(n))) head = `AMD 라이젠 ${m[1]} ${m[2] ? 'PRO ' : ''}${m[3].toUpperCase()}`;
  else {
    head = oneSpace(
      n
        .replace(/\((?:R|TM)\)/gi, '')
        .replace(/\bCPU\b/gi, '')
        .replace(/@\s*[\d.]+\s*GHz/i, '')
        .replace(/\b\d+-Core Processor\b/i, '')
        .replace(/\b(?:with|w\/)\s+Radeon.*$/i, '')
        .replace(/\bProcessor\b/i, ''),
    );
  }
  const tail = [cpu.cores != null ? `${cpu.cores}코어` : '', cpu.threads != null ? `${cpu.threads}스레드` : ''].filter(Boolean).join(' ');
  return [head, tail].filter(Boolean).join(' ');
}

// ───────── 메모리 ─────────

/** 메모리 제조사 → 시트 관례 글자(실측: Samsung → 삼성, SK Hynix·Hynix/Hyundai → SK하이닉스, Kingston → 킹스톤, 그 밖 원문 그대로, Unknown 은 뺌) */
export function memoryMakerText(maker: string): string {
  const m = oneSpace(maker);
  if (!m || /^(unknown|undefined|not specified)$/i.test(m)) return '';
  if (/samsung/i.test(m)) return '삼성';
  if (/hynix|hyundai/i.test(m)) return 'SK하이닉스';
  if (/kingston/i.test(m)) return '킹스톤';
  return m;
}

/** 속도 → DDR 종류(실측 관례: 4800 이상 DDR5 · 2133~4267 DDR4(LPDDR4X 4267 도 DDR4) · 그 아래 DDR3) */
export function ddrOf(speed: number | null): string {
  if (speed == null || !Number.isFinite(speed) || speed <= 0) return '';
  if (speed >= 4800) return 'DDR5';
  if (speed >= 2133) return 'DDR4';
  if (speed >= 800) return 'DDR3';
  return '';
}

function gbText(gb: number): string {
  const r = Math.round(gb);
  return Math.abs(r - gb) < 0.05 ? String(r) : gb.toFixed(1);
}

/** 제조사 칸이 이름이 아닌 코드(`0x80CE` 같은 16진수) — 실측 시트는 이런 모듈의 제조사를 안 적음 */
const HEX_MAKER_RE = /^0x[0-9a-f]+$/i;

/**
 * G 칸 글자(실측 꼴): `삼성 DDR4-3200 8GB × 2 (총 16GB)`.
 * 실측 관례: 제조사·종류-속도는 **하나만**(이름이 있는 첫 모듈의 제조사 — 16진수 코드·Unknown 은 건너뜀, 속도가 있는 첫 모듈의 종류-속도),
 * 용량은 같은 것끼리 묶어 `8GB × 1 + 16GB × 1`. 합계를 정수로 못 내면 `(총 …)` 를 뺌. 모듈이 없으면 ''.
 */
export function memoryText(mods: readonly ParsedMemoryModule[], totalGb: number | null): string {
  if (!mods.length) return '';
  const maker = mods.map((m) => memoryMakerText(m.maker)).find((t) => t && !HEX_MAKER_RE.test(t)) ?? '';
  const sped = mods.find((m) => ddrOf(m.speed));
  const kind = sped ? `${ddrOf(sped.speed)}-${sped.speed}` : '';
  const sizes: { gb: string; count: number }[] = [];
  for (const m of mods) {
    const gb = gbText(m.gb);
    const g = sizes.find((x) => x.gb === gb);
    if (g) g.count++;
    else sizes.push({ gb, count: 1 });
  }
  const body = [maker, kind, sizes.map((s) => `${s.gb}GB × ${s.count}`).join(' + ')].filter(Boolean).join(' ');
  return totalGb != null ? `${body} (총 ${totalGb}GB)` : body;
}

// ───────── 디스크 ─────────

/** SSD 급(A 규칙 — 팀장 결정) */
export const SSD_TIERS_GB = [128, 256, 512, 1024, 2048] as const;
/** HDD·그 밖 급(시제품 그대로) */
const WIDE_TIERS_GB = [16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192] as const;
const GIB_TO_GB = 1.073741824;

function nearestTier(gb: number, tiers: readonly number[]): number {
  let best = tiers[0];
  for (const t of tiers) if (Math.abs(Math.log(t / gb)) < Math.abs(Math.log(best / gb))) best = t;
  return best;
}

/** 이름 속 용량(`500GB`·`1TB` — 1TB = 1024) — 없으면 null */
export function nameCapacityGb(model: string): number | null {
  let m = /(?:^|[\s_-])(\d{2,4})\s?GB\b/i.exec(model);
  if (m) return Number(m[1]);
  m = /(?:^|[\s_-])(\d)\s?TB\b/i.exec(model);
  if (m) return Number(m[1]) * 1024;
  return null;
}

/** SSD 표기 용량 GB(A 규칙) — 못 정하면 null */
export function ssdLabelGb(d: ParsedDisk): number | null {
  const named = nameCapacityGb(d.model);
  if (named) return named;
  if (d.gib == null || !(d.gib > 0)) return null;
  return nearestTier(d.gib * GIB_TO_GB, SSD_TIERS_GB);
}

/** 회전 HDD → HDD 칸 글자(1TB 급 이상 TB 숫자, 아니면 GB 급) */
function hddSlotText(d: ParsedDisk): string | null {
  if (d.gib == null || !(d.gib > 0)) return null;
  const gb = d.gib * GIB_TO_GB;
  if (gb >= 900) return String(Math.round(gb / 1000));
  return String(nearestTier(gb, WIDE_TIERS_GB));
}

/** 둘째 SSD → HDD 칸 글자(1TB 급 이상 TB 숫자) */
function secondSsdSlotText(d: ParsedDisk): string | null {
  const gb = ssdLabelGb(d);
  if (gb == null) return null;
  return gb >= 1000 ? String(Math.round(gb / 1024)) : String(gb);
}

/**
 * 디스크 칸 나누기 — SSD 칸 디스크(I)·나머지(J)와 6조각 SSD·HDD 글자(null = 자신 없음).
 * 내부 디스크(USB·외장 뺌) 0 = 둘 다 null · 3개 이상 = SSD 는 가장 작은 SSD, HDD null(사람마다 적는 법이 다름) ·
 * SSD 둘 = 작은 쪽 SSD 칸·큰 쪽 HDD 칸 · 그 밖 = 첫 SSD·첫 HDD(없으면 X).
 */
export function assignDisks(disks: readonly ParsedDisk[]): {
  first: ParsedDisk | null;
  rest: ParsedDisk[];
  ssd: string | null;
  hdd: string | null;
} {
  const all = disks.filter((d) => d.kind !== 'excluded');
  if (!all.length) return { first: null, rest: [], ssd: null, hdd: null };
  const ssds = all.filter((d) => d.kind === 'ssd');
  const hdds = all.filter((d) => d.kind === 'hdd');
  const bySize = (a: ParsedDisk, b: ParsedDisk) => (a.gib ?? 0) - (b.gib ?? 0);
  if (all.length > 2) {
    const s = ssds.length ? [...ssds].sort(bySize)[0] : null;
    const first = s ?? all[0];
    const sGb = s ? ssdLabelGb(s) : null;
    return { first, rest: all.filter((d) => d !== first), ssd: s ? (sGb == null ? null : String(sGb)) : 'X', hdd: null };
  }
  if (ssds.length === 2) {
    const [a, b] = [...ssds].sort(bySize);
    const aGb = ssdLabelGb(a);
    return { first: a, rest: [b], ssd: aGb == null ? null : String(aGb), hdd: secondSsdSlotText(b) };
  }
  const s = ssds[0] ?? null;
  const h = hdds[0] ?? null;
  const sGb = s ? ssdLabelGb(s) : null;
  const first = s ?? h ?? all[0];
  return {
    first,
    rest: all.filter((d) => d !== first),
    ssd: s ? (sGb == null ? null : String(sGb)) : 'X',
    hdd: h ? hddSlotText(h) : 'X',
  };
}

/**
 * I·J 칸 디스크 글자 `모델 (표기 용량)` — 괄호 용량은 시트 실측 관례(6조각 A 규칙과 다름 — 이름 속 용량을 안 봄):
 *  SSD = GiB×1.0737 의 가장 가까운 SSD 급(465.76 → 512, 이름이 `500GB` 여도 512) · 크기를 모르면 이름 속 용량
 *  HDD = 1TB 급 아래면 가장 가까운 급(931.51 → 1024, 465 → 512), 그 위는 GiB 반올림(1863.01 → 1863)
 */
export function diskText(d: ParsedDisk | null): string {
  if (!d) return '';
  let cap: number | null;
  if (d.gib == null || !(d.gib > 0)) cap = d.kind === 'hdd' ? null : nameCapacityGb(d.model);
  else if (d.kind === 'hdd') cap = d.gib < 1024 ? nearestTier(d.gib * GIB_TO_GB, WIDE_TIERS_GB) : Math.round(d.gib);
  else cap = nearestTier(d.gib * GIB_TO_GB, SSD_TIERS_GB);
  return cap != null ? `${d.model} (${cap}GB)` : d.model;
}

// ───────── 그래픽 ─────────

/** 그래픽 6조각(null = 자신 없음) — 외장 > 모름이 하나라도 있으면 null > Arc > 내장 > 기본 어댑터만(F CPU 면 null) */
export function gpuSlot(gpus: readonly ParsedGpu[], cpuName: string): string | null {
  if (!gpus.length) return null;
  const d = gpus.find((g) => g.kind === 'dgpu');
  if (d) return d.slot;
  if (gpus.some((g) => g.kind === 'unknown')) return null;
  if (gpus.some((g) => g.kind === 'arc')) return 'Arc';
  if (gpus.some((g) => g.kind === 'igpu')) return '내장';
  if (gpus.some((g) => g.kind === 'basic')) return NO_IGPU_RE.test(cpuName) ? null : '내장';
  return null;
}

/** H 칸 글자 — 실제 그래픽 **하나**(외장 우선 → Arc → 내장 → 모름 → 기본 어댑터, 가상·원격 어댑터는 뺌) */
export function gpuText(gpus: readonly ParsedGpu[]): string {
  const order: ParsedGpu['kind'][] = ['dgpu', 'arc', 'igpu', 'unknown', 'basic'];
  for (const k of order) {
    const g = gpus.find((x) => x.kind === k && x.name);
    if (g) return g.name;
  }
  return '';
}

// ───────── 6조각 ─────────

/** 값 → 조각 글자(normalizeSlot 통과값, 못 하면 '?') */
function slotValue(slot: OverhaulSlotName, v: string | null | undefined): string {
  if (v == null || v === '' || v === UNKNOWN_SLOT) return UNKNOWN_SLOT;
  const r = normalizeSlot(slot, v);
  return 'error' in r ? UNKNOWN_SLOT : r.value;
}

/** 읽은 값 → 6조각(길이 6, '?' = 자신 없음). 못 읽는 판·맥은 전부 '?' */
export function slotsOf(p: ParsedRaw): OverhaulSlots {
  if (!p.readable || p.mac) return SPEC_SLOTS.map(() => UNKNOWN_SLOT);
  const c = p.cpu ? cpuSlots(p.cpu.name) : null;
  const disk = assignDisks(p.disks);
  const raw: (string | null)[] = [
    c ? c.cpu : null,
    c ? c.gen : null,
    p.memoryTotalGb == null ? null : String(p.memoryTotalGb),
    disk.ssd,
    disk.hdd,
    gpuSlot(p.gpus, p.cpu?.name ?? ''),
  ];
  return SPEC_SLOTS.map((s, i) => slotValue(s, raw[i]));
}

/** '?' 조각 이름 */
export function unknownSlotNames(slots: readonly string[]): OverhaulSlotName[] {
  return SPEC_SLOTS.filter((_, i) => (slots[i] ?? UNKNOWN_SLOT) === UNKNOWN_SLOT || (slots[i] ?? '') === '');
}

/** 6조각 → 사양 글자('?'·빈 조각·normalizeSlot 과 다른 조각이 하나라도 있으면 '' — 그 기록은 IT재고 B 안 씀) */
export function specLabelOf(slots: readonly string[]): string {
  if (slots.length !== SPEC_SLOTS.length) return '';
  const out: string[] = [];
  for (let i = 0; i < SPEC_SLOTS.length; i++) {
    const v = String(slots[i] ?? '');
    if (!v || v === UNKNOWN_SLOT) return '';
    const r = normalizeSlot(SPEC_SLOTS[i], v);
    if ('error' in r || r.value !== v) return '';
    out.push(v);
  }
  return out.join('/');
}

/**
 * 사람이 고친 6조각(M4 — 화면이 보낸 값)을 읽은 값 위에 덮음. 서버 [저장]이 씀.
 * edited[i] 가 undefined 면 읽은 값 그대로, '' 또는 '?' 면 '?'(사양 저장 안 함), 그 밖은 normalizeSlot — 오류면 errors 에 쉬운 말.
 */
export function applySlotEdits(
  base: readonly string[],
  edited: readonly (string | null | undefined)[] | undefined,
): { slots: OverhaulSlots; errors: string[] } {
  const errors: string[] = [];
  const slots = SPEC_SLOTS.map((slot, i) => {
    const e = edited?.[i];
    if (e === undefined || e === null) return String(base[i] ?? UNKNOWN_SLOT) || UNKNOWN_SLOT;
    const t = String(e).trim();
    if (!t || t === UNKNOWN_SLOT) return UNKNOWN_SLOT;
    const r = normalizeSlot(slot, t);
    if ('error' in r) {
      errors.push(r.error);
      return UNKNOWN_SLOT;
    }
    return r.value;
  });
  return { slots, errors };
}

// ───────── 부품 글자 ─────────

/** D 칸 — `Microsoft ` 머리 뗀 OS 이름(`Windows 11 Pro`) */
export function osText(caption: string): string {
  return oneSpace(caption).replace(/^Microsoft\s+/i, '');
}

const CONTROL_RE = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

/** 부품 칸 하나 정리(제어 문자 뺌·앞뒤 공백 뗌·DB 길이 안으로 자름) — 사람이 고친 칸에도 씀 */
export function cleanPartText(key: OverhaulPartKey | 'power' | 'case_name', v: string): string {
  const max = OVERHAUL_FIELD_MAX[key];
  return String(v ?? '').replace(CONTROL_RE, '').trim().slice(0, max);
}

/** 읽은 값 → D~J 글자(못 읽는 판은 전부 '') */
export function partsOf(p: ParsedRaw): OverhaulParts {
  if (!p.readable) return emptyParts();
  const disk = assignDisks(p.disks);
  const parts: OverhaulParts = {
    os: osText(p.osCaption),
    cpu: cpuText(p.cpu),
    board: oneSpace([p.boardMaker, p.boardModel].filter(Boolean).join(' ')),
    memory: memoryText(p.memory, p.memoryTotalGb),
    gpu: gpuText(p.gpus),
    ssd: diskText(disk.first),
    hdd: disk.rest.map(diskText).filter(Boolean).join(' / '),
  };
  for (const f of OVERHAUL_PART_FIELDS) parts[f.key] = cleanPartText(f.key, parts[f.key]);
  return parts;
}

// ───────── 시리얼(Q) ─────────

/**
 * Q 칸·serial_raw 글자 — 원문 S/N 줄 그대로(앞뒤 공백 뗌). 기본값(조립PC BIOS 글자)이면 첫 낱말만(`Default string` → `Default`,
 * `System Serial Number` → `System` — 실측 관례), 첫 낱말이 기본값 목록에 없으면(`To Be Filled By O.E.M.`) 원문 그대로(첫 낱말 `To` 로 줄이면 기본값으로 못 알아봄).
 */
export function serialText(raw: string): string {
  const t = oneSpace(raw);
  if (!t) return '';
  if (isGenericSerial(t)) {
    const first = t.split(' ')[0];
    if (isGenericSerial(first)) return first.slice(0, OVERHAUL_FIELD_MAX.serial_raw);
  }
  return t.slice(0, OVERHAUL_FIELD_MAX.serial_raw);
}

// ───────── 한 번에 ─────────

/**
 * 읽은 값 → 요약(부품·6조각·사양 글자·구분). category 는 IT재고에서 찾은 품목(모르면 '' — 구분 '').
 * 구분 = gubunFromLabel(품목, 사양 글자)(시트 A 수식 사본) — 사양 글자가 ''면 ''.
 */
export function summarizeOverhaul(p: ParsedRaw, category: string = ''): OverhaulSummary {
  const slots = slotsOf(p);
  return summaryFromSlots(partsOf(p), slots, category);
}

/** 부품·6조각(사람이 고친 값 포함) → 요약 */
export function summaryFromSlots(parts: OverhaulParts, slots: OverhaulSlots, category: string = ''): OverhaulSummary {
  const specLabel = specLabelOf(slots);
  const gubun = specLabel && (category === '노트북' || category === '데스크탑') ? gubunFromLabel(category, specLabel) : '';
  return { parts, slots: [...slots], unknown: unknownSlotNames(slots), specLabel, gubun: gubun.slice(0, OVERHAUL_FIELD_MAX.gubun) };
}
