/**
 * IT재고 노트북·데스크탑 탭 B칸 '사양(PC라벨)' 글자 다루기 — 순수 함수(실행 import 없음, `import type` 만 → Node 24 로 바로 시험).
 * 설계 docs/tasks/2026-11-27-pc-spec-edit.md §3-1 · G5(형식) · G6(6조각 아니면 글자 통째).
 *
 * 꼴: CPU/세대/RAM/SSD/HDD/그래픽 — 빗금 6조각, 띄어쓰기 없음(예 `U5/225/16/512/X/내장`, `I7/12/32/1024/2/3060`).
 *   RAM·SSD·HDD 는 숫자만(GB 기준). SSD 1TB = `1024`, HDD 는 TB 를 작은 숫자로(2TB = `2`, 1TB = `1`), 없음 = `X`.
 *   앱의 읽기 규칙(lib/salesConfirms/stockSpec.ts — SSD 10 미만 = TB, HDD 100 미만 = TB)과 맞춤.
 *   바꾼 자리만 갈아 끼우고 나머지 조각 글자는 그대로("Arc" 를 "ARC" 로 바꾸지 않음).
 *   6조각이 아니면(5·7·4조각, 맥 등) 칸을 나누지 않고 "글자 통째" 고치기(사람이 친 그대로, SPEC_TEXT_MAX 자 이내).
 *
 * ── 화면(사양 창·수정 창·확인서 줄)이 쓰는 것 ──
 *   SPEC_SLOTS / SpecSlot / SpecPatch        칸 이름·순서 ['CPU','세대','RAM','SSD','HDD','그래픽'], 바꿀 자리 묶음
 *   SPEC_SLOT_MAX (20) · SPEC_TEXT_MAX (60)  조각 하나 / 글자 통째 최대 길이
 *   splitSpecLabel(label): string[] | null   6조각 배열(빈 라벨은 ['',…6개]), 6조각이 아니면 null(= 글자 통째 모드)
 *   normalizeSlot(slot, input): {value}|{error}  사람이 친 값 → 시트 관례 글자(32GB→32, SSD 1TB→1024, HDD 2TB→2, x·없음→X, 띄어쓰기 뺌)
 *   replaceSlots(before, changes): string    before 의 바뀐 자리만 갈아 끼움(각 자리는 normalizeSlot). 6조각 아님·형식 오류면 throw
 *   planSpecEdit(before, after): SpecEditPlan  저장 전 검사(서버 updateAssetSpec 과 같은 함수) — {ok, mode, label, changed, change, touchesGrade, same} | {ok:false, error}
 *                                            칸 모드면 화면이 보낸 after 를 before 조각 + 바뀐 자리(normalizeSlot)로 다시 만들어 같아야 통과
 *                                            → 화면은 조각마다 normalizeSlot 결과를 넣어 after 를 만들 것
 *   describeSpecChange(before, after): string  "RAM 16→32, SSD 256→512"(칸 모드) / "사양 글자 고침"(글자 통째) / "바뀐 칸 없음"
 *   touchesGradeSlots(before, after): boolean  CPU·세대·그래픽이 바뀌었는지(등급 자동 계산 안내용, 글자 통째면 글자가 바뀌었으면 true)
 *   checkSpecLabel(label): string | null     새 줄(＋ 재고입력)에 쓸 라벨 검사 — 오류 문구 또는 null
 *   stockLabelPatchFromSpec(spec): Partial<Record<'RAM'|'SSD'|'HDD'|'그래픽', string>>
 *                                            확인서 출고 값(32GB·1TB·X·RTX 3060) → 라벨 조각 제안. CPU·세대는 제안 안 함, 자신 없으면 그 자리 뺌
 */
import type { SalesSpec } from '@/lib/salesConfirms/types';

export const SPEC_SLOTS = ['CPU', '세대', 'RAM', 'SSD', 'HDD', '그래픽'] as const;
export type SpecSlot = (typeof SPEC_SLOTS)[number];
export type SpecPatch = Partial<Record<SpecSlot, string>>;

export const SPEC_SLOT_MAX = 20;
export const SPEC_TEXT_MAX = 60;

// 줄바꿈·탭 등 보이지 않는 글자(시트 칸 한 줄 글자에 들어가면 안 됨)
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
// "없음" 꼴 — 시트 관례 글자는 X
const NONE_RE = /^(x|없음|무|none|-+)$/i;
// 숫자 + 단위(없어도 됨)
const CAPACITY_RE = /^(\d+(?:\.\d+)?)(gb|g|tb|t)?$/i;
// 등급(구분 칸 수식)이 보는 자리
const GRADE_SLOTS: ReadonlySet<SpecSlot> = new Set<SpecSlot>(['CPU', '세대', '그래픽']);

/** 6조각이면 조각 배열(글자 그대로 — 앞뒤 공백도 그대로), 아니면 null(글자 통째 고치기). 빈 라벨은 ['', …6개] */
export function splitSpecLabel(label: string): string[] | null {
  const raw = String(label ?? '');
  if (raw.trim() === '') return ['', '', '', '', '', ''];
  const parts = raw.split('/');
  return parts.length === SPEC_SLOTS.length ? parts : null;
}

function isBlankLabel(label: string): boolean {
  return String(label ?? '').trim() === '';
}

/** 숫자 문자열 정리("016" → "16", "16.0" → "16") */
function numText(n: number): string {
  return String(n);
}

/**
 * 사람이 친 값 → 시트 관례 글자. 오류면 { error }(쉬운 말).
 * - 띄어쓰기는 뺌(시트 관례 — 빗금 옆·조각 안 띄어쓰기 없음), 빈 값은 오류("없으면 X"), 빗금(/)·보이지 않는 글자·20자 넘음은 오류.
 * - 없음 꼴(x·없음·무·none·-) → X (어느 자리든).
 * - RAM: 32GB·32G·32 → 32 (TB·숫자 아닌 글은 오류)
 * - SSD: 512GB → 512, 1TB → 1024, 단위 없이 10 미만(1·2) → TB 로 보고 ×1024(읽기 규칙과 같음), GB 로 10 미만은 오류
 * - HDD: 2TB → 2, 1TB → 1, 500GB → 500, 1000GB·1024GB → 1(TB), 단위 없는 숫자는 그대로(100 미만 = TB 로 읽힘), GB 로 100 미만은 오류
 * - CPU·세대·그래픽: 띄어쓰기만 뺀 글자 그대로(대소문자 그대로)
 */
export function normalizeSlot(slot: SpecSlot, input: string): { value: string } | { error: string } {
  const t = String(input ?? '').replace(/\s+/g, ''); // 줄바꿈·탭도 띄어쓰기로 보고 뺌
  if (CONTROL_RE.test(t)) return { error: `${slot} 칸에 보이지 않는 글자가 섞여 있어요 — 다시 적어 주세요` };
  if (!t) return { error: `${slot} 칸이 비었어요 — 없으면 X 를 적어 주세요` };
  if (t.includes('/')) return { error: `${slot} 칸에는 빗금(/)을 못 써요` };
  if (t.length > SPEC_SLOT_MAX) return { error: `${slot} 칸은 ${SPEC_SLOT_MAX}자까지예요` };
  if (NONE_RE.test(t)) return { value: 'X' };

  if (slot === 'RAM' || slot === 'SSD' || slot === 'HDD') {
    const m = CAPACITY_RE.exec(t);
    if (!m) return { error: `${slot} 칸은 GB 숫자만 적어 주세요(예: ${slot === 'RAM' ? '16' : slot === 'SSD' ? '512' : '2(TB) 또는 X'})` };
    const n = Number(m[1]);
    if (!Number.isFinite(n) || n <= 0) return { error: `${slot} 칸 숫자가 올바르지 않아요` };
    const unit = (m[2] ?? '').toLowerCase();
    const isTb = unit === 'tb' || unit === 't';
    const isGb = unit === 'gb' || unit === 'g';
    if (slot === 'RAM') {
      if (isTb) return { error: 'RAM 칸은 GB 숫자만 적어 주세요(예: 16)' };
      return { value: numText(n) };
    }
    if (slot === 'SSD') {
      if (isTb || (!isGb && n < 10)) {
        const gb = n * 1024;
        if (!Number.isInteger(gb)) return { error: 'SSD 칸은 GB 숫자로 적어 주세요(1TB = 1024)' };
        return { value: numText(gb) };
      }
      if (isGb && n < 10) return { error: 'SSD 칸 숫자가 너무 작아요 — GB 로 적어 주세요(1TB = 1024)' };
      return { value: numText(n) };
    }
    // HDD — 시트 관례: TB 는 작은 숫자(2·1), GB 는 그대로
    if (isTb) return { value: numText(n) };
    if (isGb) {
      if (n >= 1000 && n % 1000 === 0) return { value: numText(n / 1000) };
      if (n >= 1024 && n % 1024 === 0) return { value: numText(n / 1024) };
      if (n < 100) return { error: 'HDD 칸에 100GB 미만을 적으면 시트에서 TB 로 읽혀요 — 다시 확인해 주세요' };
      return { value: numText(n) };
    }
    return { value: numText(n) };
  }
  return { value: t };
}

/**
 * before 라벨의 바뀐 자리만 갈아 끼움 — 나머지 조각은 글자 그대로. 바꾸는 자리는 normalizeSlot 을 거침.
 * before 가 6조각이 아니면(글자 통째 모드) throw. 형식 오류도 throw(문구는 화면에 그대로 보여도 되는 쉬운 말).
 */
export function replaceSlots(before: string, changes: SpecPatch): string {
  const parts = splitSpecLabel(before);
  if (!parts) throw new Error('사양 글자가 6칸 꼴이 아니라 칸별로 못 바꿔요 — 글자 통째로 고쳐 주세요');
  const out = [...parts];
  SPEC_SLOTS.forEach((slot, i) => {
    const v = changes[slot];
    if (v === undefined) return;
    const r = normalizeSlot(slot, v);
    if ('error' in r) throw new Error(r.error);
    out[i] = r.value;
  });
  return out.join('/');
}

/** 이력·확인 창 문구 — "RAM 16→32, SSD 256→512"(빈 조각은 '빈칸') / 글자 통째면 "사양 글자 고침" / 같으면 "바뀐 칸 없음" */
export function describeSpecChange(before: string, after: string): string {
  const b = splitSpecLabel(before);
  const a = splitSpecLabel(after);
  if (b && a) {
    const parts: string[] = [];
    SPEC_SLOTS.forEach((slot, i) => {
      if (b[i] !== a[i]) parts.push(`${slot} ${b[i] || '빈칸'}→${a[i] || '빈칸'}`);
    });
    return parts.length ? parts.join(', ') : '바뀐 칸 없음';
  }
  return String(before ?? '').trim() === String(after ?? '').trim() ? '바뀐 칸 없음' : '사양 글자 고침';
}

/** CPU·세대·그래픽 자리가 바뀌었는지(구분 칸 수식이 보는 자리) — 글자 통째면 글자가 바뀌었으면 true */
export function touchesGradeSlots(before: string, after: string): boolean {
  const b = splitSpecLabel(before);
  const a = splitSpecLabel(after);
  if (b && a) return SPEC_SLOTS.some((slot, i) => GRADE_SLOTS.has(slot) && b[i] !== a[i]);
  return String(before ?? '').trim() !== String(after ?? '').trim();
}

export type SpecEditPlan =
  | {
      ok: true;
      /** slots = 6칸 고치기, text = 글자 통째 */
      mode: 'slots' | 'text';
      /** 시트에 쓸 글자(칸 모드면 replaceSlots 결과 = 화면이 보낸 after 와 같음) */
      label: string;
      /** 칸 모드에서 바뀐 자리(글자 통째면 []) */
      changed: SpecSlot[];
      /** describeSpecChange 결과 */
      change: string;
      /** CPU·세대·그래픽이 바뀜(굳은 줄 안내용) */
      touchesGrade: boolean;
      /** 바뀐 것이 없음 */
      same: boolean;
    }
  | { ok: false; error: string };

/**
 * 저장 전 검사 — 서버(updateAssetSpec·수정 창 저장)와 화면이 같은 함수를 씀.
 * - before 가 6조각(또는 빈 라벨)이고 after 도 6조각: 바뀐 자리만 normalizeSlot 으로 다시 만들어 after 와 글자까지 같아야 통과
 *   (화면이 보낸 글자를 그대로 믿지 않음). 빈 라벨에서 새로 적을 때는 여섯 칸 모두 채워야 함(없으면 X).
 * - before 가 6조각이 아니면(또는 빈 라벨에서 6조각이 아닌 글을 적으면): 글자 통째 — 사람이 친 그대로(앞뒤 공백 정리 안 함),
 *   비어 있지 않고 SPEC_TEXT_MAX 자 이내, 보이지 않는 글자 없음.
 */
export function planSpecEdit(before: string, after: string): SpecEditPlan {
  const b = String(before ?? '');
  const a = String(after ?? '');
  if (CONTROL_RE.test(a)) return { ok: false, error: '사양 글자에 줄바꿈·보이지 않는 글자는 못 써요' };
  const bParts = splitSpecLabel(b);
  const aParts = a.split('/');
  const slotMode = bParts !== null && (aParts.length === SPEC_SLOTS.length || !isBlankLabel(b));

  if (slotMode && bParts) {
    if (aParts.length !== SPEC_SLOTS.length) {
      return { ok: false, error: '사양은 CPU/세대/RAM/SSD/HDD/그래픽 여섯 칸이어야 해요' };
    }
    const changes: SpecPatch = {};
    const changed: SpecSlot[] = [];
    SPEC_SLOTS.forEach((slot, i) => {
      if (aParts[i] !== bParts[i]) {
        changes[slot] = aParts[i];
        changed.push(slot);
      }
    });
    let label: string;
    try {
      label = replaceSlots(b, changes);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '사양 칸 형식이 맞지 않아요' };
    }
    if (label !== a) {
      const lParts = label.split('/');
      const i = lParts.findIndex((p, k) => p !== aParts[k]);
      const slot = SPEC_SLOTS[Math.max(0, i)];
      return { ok: false, error: `${slot} 칸은 '${lParts[Math.max(0, i)]}'(으)로 적어 주세요` };
    }
    if (isBlankLabel(b) && aParts.some((p) => p === '')) {
      return { ok: false, error: '빈 칸이 있어요 — 여섯 칸을 모두 적어 주세요(없으면 X)' };
    }
    if (label.length > SPEC_TEXT_MAX) return { ok: false, error: `사양 글자는 ${SPEC_TEXT_MAX}자까지예요` };
    return {
      ok: true,
      mode: 'slots',
      label,
      changed,
      change: describeSpecChange(b, label),
      touchesGrade: changed.some((s) => GRADE_SLOTS.has(s)),
      same: changed.length === 0,
    };
  }

  // 글자 통째
  if (a.trim() === '') return { ok: false, error: '사양 글자가 비었어요' };
  if (a.length > SPEC_TEXT_MAX) return { ok: false, error: `사양 글자는 ${SPEC_TEXT_MAX}자까지예요` };
  const same = a.trim() === b.trim();
  return {
    ok: true,
    mode: 'text',
    label: a,
    changed: [],
    change: same ? '바뀐 칸 없음' : '사양 글자 고침',
    touchesGrade: !same,
    same,
  };
}

/**
 * 새 줄(＋ 재고입력·품목 바꾸기로 새 탭에 만드는 줄)에 쓸 사양 라벨 검사 — 오류 문구, 괜찮으면 null.
 * 6조각이면 조각마다 normalizeSlot 결과와 글자까지 같아야 함(시트 관례 꼴), 6조각이 아니면 글자 통째(SPEC_TEXT_MAX 자 이내).
 */
export function checkSpecLabel(label: string): string | null {
  const t = String(label ?? '');
  if (t.trim() === '') return '사양 글자가 비었어요';
  if (CONTROL_RE.test(t)) return '사양 글자에 줄바꿈·보이지 않는 글자는 못 써요';
  if (t.length > SPEC_TEXT_MAX) return `사양 글자는 ${SPEC_TEXT_MAX}자까지예요`;
  const parts = t.split('/');
  if (parts.length !== SPEC_SLOTS.length) return null;
  for (let i = 0; i < SPEC_SLOTS.length; i++) {
    const slot = SPEC_SLOTS[i];
    const r = normalizeSlot(slot, parts[i]);
    if ('error' in r) return r.error;
    if (r.value !== parts[i]) return `${slot} 칸은 '${r.value}'(으)로 적어 주세요`;
  }
  return null;
}

// ───────── 확인서 출고 값 → 라벨 조각 제안(자동 반영 아님 — 사양 창에 미리 넣어 사람이 확인) ─────────

function suggestCapacity(slot: 'RAM' | 'SSD' | 'HDD', raw: string | undefined): string | null {
  const t = String(raw ?? '').trim();
  if (!t) return null;
  const compact = t.replace(/\s+/g, '');
  if (NONE_RE.test(compact)) return slot === 'RAM' ? null : 'X';
  const m = CAPACITY_RE.exec(compact);
  if (!m) return null; // "16GB+8GB"·"DDR4 16GB" 등 — 자신 없음
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = (m[2] ?? '').toLowerCase();
  const isTb = unit === 'tb' || unit === 't';
  const isGb = unit === 'gb' || unit === 'g';
  if (slot === 'RAM') {
    if (isTb || !Number.isInteger(n)) return null;
    return numText(n);
  }
  if (slot === 'SSD') {
    if (isTb) {
      const gb = n * 1024;
      return Number.isInteger(gb) ? numText(gb) : null;
    }
    if (!isGb && n < 64) return null; // 단위 없는 작은 숫자 — TB 인지 GB 인지 모름
    if (isGb && n < 10) return null;
    return Number.isInteger(n) ? numText(n) : null;
  }
  // HDD
  if (isTb) return numText(n);
  if (!isGb) return null; // 단위 없는 숫자 — TB 인지 GB 인지 모름
  if (n >= 1000 && n % 1000 === 0) return numText(n / 1000);
  if (n >= 1024 && n % 1024 === 0) return numText(n / 1024);
  if (n < 100) return null;
  return Number.isInteger(n) ? numText(n) : null;
}

// 그래픽 앞말(떼고 숫자만 남기는 이름) — 긴 것부터(GTX 가 GT 보다 먼저)
const GPU_PREFIX_RE = /^(nvidia|geforce|rtx|gtx|gt|rx)/i;

function suggestGpu(raw: string | undefined): string | null {
  const t = String(raw ?? '').trim();
  if (!t) return null;
  const compact = t.replace(/\s+/g, '');
  if (/^(내장|내장그래픽|내장그래픽카드)$/.test(compact)) return '내장';
  if (/^arc$/i.test(compact)) return compact; // ARC·Arc — 적은 글자 그대로
  let s = compact;
  for (let guard = 0; guard < 4; guard++) {
    const m = GPU_PREFIX_RE.exec(s);
    if (!m || m[0].length >= s.length) break;
    s = s.slice(m[0].length);
  }
  if (/^\d{3,4}$/.test(s)) return s; // RTX 3060 → 3060
  if (/^\d{3,4}S$/.test(s)) return s; // 1660S 그대로
  return null; // 1660SUPER·3060Ti 등 — 자신 없음(사람이 창에서 적음)
}

/**
 * 확인서 출고 값(SalesSpec — RAM '32GB'·SSD '1TB'·HDD 'X'·그래픽 'RTX 3060') → 라벨 조각 제안.
 * CPU·세대는 제안 안 함. 자신 없으면 그 자리를 뺌. 지금 라벨과 같은지 비교는 화면이(sameSpecValue).
 * 되돌려 읽기: specFromStockLabel(replaceSlots(label, patch)) 의 RAM·SSD·HDD 가 확인서 값과 sameSpecValue 로 같음.
 */
export function stockLabelPatchFromSpec(spec: SalesSpec): Partial<Record<'RAM' | 'SSD' | 'HDD' | '그래픽', string>> {
  const out: Partial<Record<'RAM' | 'SSD' | 'HDD' | '그래픽', string>> = {};
  const ram = suggestCapacity('RAM', spec?.RAM);
  if (ram) out.RAM = ram;
  const ssd = suggestCapacity('SSD', spec?.SSD);
  if (ssd) out.SSD = ssd;
  const hdd = suggestCapacity('HDD', spec?.HDD);
  if (hdd) out.HDD = hdd;
  const gpu = suggestGpu(spec?.['그래픽']);
  if (gpu) out['그래픽'] = gpu;
  return out;
}

// ── 입력 지점 전용(2026-12-16) — 사람이 치는 글만 대문자로 / 빗금 한 줄을 여섯 칸으로 ──
// normalizeSlot·checkSpecLabel·planSpecEdit 은 그대로 둠(오버홀·확인서·시트 되읽기가 같이 씀).
// 아래 함수는 화면 입력 칸(SpecSlotsEditor 등)에서만 부름 → 앞으로 넣는 값만 대문자, 시트에 이미 든 값은 안 건드림.

/** 영문(a-z)만 대문자로 — 한글·숫자·기호 그대로(i5 → I5, x → X, 1660s → 1660S, 내장 → 내장) */
export function upperSpecInput(text: string): string {
  return String(text ?? '').replace(/[a-z]/g, (c) => c.toUpperCase());
}

/** 빗금으로 이어 쓴 사양 글자의 영문을 대문자로(빗금·빈 조각 그대로) */
export function upperSpecLabel(label: string): string {
  return upperSpecInput(label);
}

export type SpecPasteResult =
  | {
      ok: true;
      /** 칸마다 정리된 값(normalizeSlot 결과). 사람이 비워 둔 조각('')은 '' — 그 칸은 안 건드림 */
      parts: string[];
    }
  | { ok: false; error: string; count: number };

/**
 * 빗금 한 줄(`i5/12/16/256/x/내장`)을 여섯 칸으로. 전각 빗금(／)·앞뒤 공백 정리 → 영문 대문자 → 딱 6조각이 아니면 error.
 * 빈 조각(`//`)은 X 가 아니라 빈 칸 그대로(그 칸은 안 건드림). 칸 하나가 규칙에 안 맞으면 normalizeSlot 의 쉬운 말 error.
 */
export function parseSpecPaste(text: string): SpecPasteResult {
  const t = upperSpecInput(String(text ?? '').replace(/[／⁄]/g, '/')).trim();
  if (t === '') return { ok: false, error: '6조각이어야 해요 — 지금 0조각이에요(CPU/세대/RAM/SSD/HDD/그래픽, 없으면 X)', count: 0 };
  const pieces = t.split('/');
  if (pieces.length !== SPEC_SLOTS.length) {
    return {
      ok: false,
      error: `6조각이어야 해요 — 지금 ${pieces.length}조각이에요(CPU/세대/RAM/SSD/HDD/그래픽, 없으면 X)`,
      count: pieces.length,
    };
  }
  const parts: string[] = [];
  for (let i = 0; i < SPEC_SLOTS.length; i++) {
    const piece = pieces[i].trim();
    if (piece === '') {
      parts.push('');
      continue;
    }
    const r = normalizeSlot(SPEC_SLOTS[i], piece);
    if ('error' in r) return { ok: false, error: r.error, count: pieces.length };
    parts.push(r.value);
  }
  return { ok: true, parts };
}
