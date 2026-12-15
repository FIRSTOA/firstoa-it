/**
 * PC 세대 묶음 열쇠 ↔ 이름 ↔ 순서 — 순수(import 없음). 화면(브라우저)과 서버가 같이 씀.
 * 세대를 **읽는** 규칙은 cpuGen.ts 한 곳(이 파일은 열쇠 모양만). 설계 §4-2 · 사용자 답 Q4(서로 다른 체계를 같은 숫자로 억지로 맞추지 않음).
 *
 * 열쇠 꼴 `<종류>:<숫자>`
 *   ultra:N   울트라 시리즈N(인텔 Core Ultra 5 225H → 2)
 *   core:N    인텔 Core Nxx(울트라 아님 — Core 7 240H → 2)
 *   intel:N   인텔 Core i N세대(2~14)
 *   ryzen:N   라이젠 N000번대(4자리 모델)
 *   ryzen3:N  라이젠 Nxx(3자리 모델 — 4자리와 섞지 않음)
 *   apple:N   애플 MN
 */

export type GenKind = 'ultra' | 'core' | 'intel' | 'ryzen' | 'ryzen3' | 'apple';
export type GenFamily = 'ultra' | 'core' | 'intel' | 'ryzen' | 'apple';

export type GenInfo = { key: string; kind: GenKind; family: GenFamily; n: number; label: string };

const KINDS: readonly GenKind[] = ['ultra', 'core', 'intel', 'ryzen', 'ryzen3', 'apple'];

/** 묶음 머리줄 순서(표 ① — 새 체계 → 옛 체계) */
export const GEN_FAMILIES: readonly { family: GenFamily; label: string }[] = [
  { family: 'ultra', label: '인텔 Core Ultra(울트라)' },
  { family: 'core', label: '인텔 Core 1xx·2xx(울트라 아님)' },
  { family: 'intel', label: '인텔 Core i(세대)' },
  { family: 'ryzen', label: 'AMD 라이젠' },
  { family: 'apple', label: '애플' },
];

export function genKeyOf(kind: GenKind, n: number): string {
  return `${kind}:${n}`;
}

function familyOf(kind: GenKind): GenFamily {
  return kind === 'ryzen3' ? 'ryzen' : kind;
}

function labelOf(kind: GenKind, n: number): string {
  switch (kind) {
    case 'ultra':
      return `울트라 시리즈${n}`;
    case 'core':
      return `인텔 Core ${n}xx(울트라 아님)`;
    case 'intel':
      return `인텔 ${n}세대`;
    case 'ryzen':
      return `라이젠 ${n}000번대`;
    case 'ryzen3':
      return `라이젠 ${n}xx(3자리 모델)`;
    case 'apple':
      return `애플 M${n}`;
  }
}

/** 열쇠 → 정보(모르는 꼴이면 null) */
export function genInfo(key: string | null | undefined): GenInfo | null {
  const m = /^([a-z0-9]+):(\d{1,2})$/.exec(String(key ?? ''));
  if (!m) return null;
  const kind = m[1] as GenKind;
  if (!KINDS.includes(kind)) return null;
  const n = Number(m[2]);
  return { key: genKeyOf(kind, n), kind, family: familyOf(kind), n, label: labelOf(kind, n) };
}

/** 표에 보일 이름(모르는 열쇠·null = '정보 확인 필요') */
export function genLabel(key: string | null | undefined): string {
  return genInfo(key)?.label ?? '정보 확인 필요';
}

/** 정렬 — 묶음 순서(GEN_FAMILIES) → 같은 묶음 안은 4자리 라이젠 먼저 → 숫자 큰(새) 것 먼저. 모르는 열쇠·null 은 맨 뒤 */
export function compareGenKeys(a: string | null, b: string | null): number {
  const ia = genInfo(a);
  const ib = genInfo(b);
  if (!ia || !ib) return ia ? -1 : ib ? 1 : 0;
  const fa = GEN_FAMILIES.findIndex((f) => f.family === ia.family);
  const fb = GEN_FAMILIES.findIndex((f) => f.family === ib.family);
  if (fa !== fb) return fa - fb;
  if (ia.kind !== ib.kind) return ia.kind === 'ryzen' ? -1 : 1;
  return ib.n - ia.n;
}
