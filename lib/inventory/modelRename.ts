/**
 * IT 재고 모델명 통일 — 짝 목록 파서·비슷한 이름 묶기·추천 대상 고르기·이력 글(순수, 읽기·쓰기 0).
 * 설계 `docs/tasks/2026-12-31-model-name-unify.md` §2-2 (§0 결정 표 R5·R6·R9 가 본문보다 우선).
 *
 * 왜 만들었나: 같은 기기인데 `15Z90S-GAP76ML` / `15Z90S-G.AP76ML` 처럼 점·띄어쓰기·대소문자만 다르게 적힌
 * 모델명이 있어 품목 목록이 갈라져 보입니다. 사람이 "옛 이름 → 새 이름" 짝을 붙여 넣으면 한꺼번에 모으는 창이 씁니다.
 *
 * 조심할 것
 * - ★ 열쇠가 둘이고 뜻이 다릅니다 — 섞지 말 것.
 *   ① 바꿀 기기를 찾는 열쇠 = `itemCatalog.catalogModelKey`(점·하이픈 그대로). 품목 목록 표가 이미 이 열쇠로 묶음 → 화면 묶음과 바뀌는 범위가 같음.
 *   ② 비슷한 이름을 제안하는 열쇠 = 아래 `unifyModelKey`(공백·점만 더 뗌). **제안(보여 주기) 전용** — 실제 대상 고르기에 쓰지 말 것.
 *   `lib/receivingDetail.ts modelKey` 는 기호를 전부 떼서 너무 느슨하므로(`840 G7` = `840-G7`) 쓰지 않습니다.
 * - `chain`(A→B, B→C)을 반드시 거절 — 빼면 돌리는 차례에 따라 결과가 달라집니다.
 * - 구분자는 탭 → `→`(또는 `->`) → 쉼표 차례. 공백 금지(모델명에 공백이 있음).
 * - 글자 규칙은 기존 함수 재사용만(`catalogModelKey`·`MODEL_MAX`·`tidySpace`) — 사본 금지.
 * - 서버가 저장할 때 다시 전부 검사합니다 — 이 파일은 미리 보기·서버 공용 규칙입니다.
 * - 자산 이력 글 `renameMemo` 는 날짜로 시작하지 않게 씁니다(R9). 비고(history)에는 적지 않음.
 *
 * 아래 세 상수는 서버 액션(`app/model-catalog/renameActions.ts`)의 시간 벽·상한과 같이 고칠 것.
 */
import { tidySpace } from '@/lib/inventory/derive';
import { MODEL_MAX, catalogModelKey } from '@/lib/inventory/itemCatalog';

/** 한 번에 받는 짝 줄 */
export const MODEL_RENAME_PAIR_MAX = 30;
/** 한 번에 바꾸는 기기(서버 상한) */
export const MODEL_RENAME_DEVICE_MAX = 60;
/** 서버 시간 벽(ms) */
export const MODEL_RENAME_WALL_MS = 45_000;
/** 새 이름 최대 글자(= DB `STOCK_FIELD_MAX.model`) */
export const MODEL_RENAME_NAME_MAX = 300;

export type RenameProblem =
  | ''
  | 'cols'
  | 'no_old'
  | 'no_new'
  | 'control'
  | 'too_long'
  | 'same'
  | 'dup'
  | 'chain';

export const RENAME_PROBLEM_TEXT: Record<Exclude<RenameProblem, ''>, string> = {
  cols: '칸이 2개가 아니에요 (옛 이름 → 새 이름)',
  no_old: '옛 이름이 없어요',
  no_new: '새 이름이 없어요',
  control: '새 이름에 줄바꿈·보이지 않는 글자가 있어요',
  too_long: `새 이름은 ${MODEL_RENAME_NAME_MAX}자까지예요`,
  same: '옛 이름과 새 이름이 같아요',
  dup: '같은 옛 이름이 위에 또 있어요',
  chain: 'A→B, B→C 처럼 이어지는 짝은 안 돼요 — 한 번에 하나씩 해 주세요',
};

export type RenameWarn = 'long_for_dict' | 'new_unused' | 'cross_category';

export const RENAME_WARN_TEXT: Record<RenameWarn, string> = {
  long_for_dict: `새 이름이 ${MODEL_MAX}자를 넘어 모델 사전에 못 넣어요 — 인치가 빌 수 있어요`,
  new_unused: '새 이름을 지금 쓰는 기기가 없어요 — 오타일 수 있어요',
  cross_category: '옛 이름이 두 품목 이상에 걸쳐 있어요',
};

export type RenamePairRow = {
  /** 붙여 넣은 글의 줄 번호(1부터, 빈 줄 포함) */
  line: number;
  /** 옛 이름(tidySpace 한 값) */
  old: string;
  /** 새 이름(tidySpace 한 값) */
  next: string;
  problem: RenameProblem;
};

const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** ② 비슷한 이름 열쇠 — catalogModelKey 에서 공백과 점만 더 뗌(`wide` 면 하이픈·괄호·밑줄·슬래시도). 제안 전용 */
export function unifyModelKey(model: unknown, wide = false): string {
  const base = catalogModelKey(model);
  return base.replace(wide ? /[\s.\-_()[\]{}/]/g : /[\s.]/g, '');
}

function splitPair(raw: string): string[] {
  if (raw.includes('\t')) return raw.split('\t');
  if (raw.includes('→')) return raw.split('→');
  if (raw.includes('->')) return raw.split('->');
  return raw.split(',');
}

export function parseRenamePairs(text: string): { rows: RenamePairRow[]; tooMany: boolean } {
  const lines = String(text ?? '').split(/\r?\n/);
  const rows: RenamePairRow[] = [];
  const seen = new Set<string>();
  let tooMany = false;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    if (raw.trim() === '') continue;
    if (rows.length >= MODEL_RENAME_PAIR_MAX) {
      tooMany = true;
      break;
    }
    const parts = splitPair(raw);
    const line = i + 1;
    if (parts.length !== 2) {
      rows.push({ line, old: tidySpace(parts[0] ?? ''), next: tidySpace(parts[1] ?? ''), problem: 'cols' });
      continue;
    }
    const old = tidySpace(parts[0]);
    const next = tidySpace(parts[1]);
    const oldKey = catalogModelKey(old);
    const newKey = catalogModelKey(next);
    let problem: RenameProblem = '';
    if (old === '' || oldKey === '') problem = 'no_old';
    else if (next === '' || newKey === '') problem = 'no_new';
    else if (CONTROL_RE.test(parts[1])) problem = 'control';
    else if (next.length > MODEL_RENAME_NAME_MAX) problem = 'too_long';
    // ★ `same` 은 **글자 완전 일치**로만 봅니다(열쇠 비교 금지 — 2026-12-31 검사실).
    //   `catalogModelKey` 는 소문자로 접으므로 열쇠로 보면 `24mk430h-b → 24MK430H-B` 가 'same' 이 되어
    //   **대소문자만 다른 철자를 모으는 길이 통째로 막힙니다**(사용자 답 A1 이 바로 그 경우를 포함).
    //   열쇠가 같은 짝 = "그 묶음 기기를 전부 이 철자로" 라는 뜻이고, 이미 그 철자인 기기는 서버가 `unchanged` 로 건너뜁니다.
    else if (old === next) problem = 'same';
    else if (seen.has(oldKey)) problem = 'dup';
    else seen.add(oldKey);
    rows.push({ line, old, next, problem });
  }

  // chain — 새 이름이 다른 줄의 옛 이름이거나, 옛 이름이 다른 줄의 새 이름
  const oldKeys = new Map<string, number>();
  const newKeys = new Map<string, number>();
  rows.forEach((r, idx) => {
    if (r.problem === 'cols' || r.problem === 'no_old' || r.problem === 'no_new') return;
    const ok = catalogModelKey(r.old);
    const nk = catalogModelKey(r.next);
    if (!oldKeys.has(ok)) oldKeys.set(ok, idx);
    if (!newKeys.has(nk)) newKeys.set(nk, idx);
  });
  rows.forEach((r, idx) => {
    if (r.problem !== '') return;
    const ok = catalogModelKey(r.old);
    const nk = catalogModelKey(r.next);
    const asOld = oldKeys.get(nk);
    const asNew = newKeys.get(ok);
    if ((asOld !== undefined && asOld !== idx) || (asNew !== undefined && asNew !== idx)) r.problem = 'chain';
  });
  return { rows, tooMany };
}

/** 짝 하나의 경고(막지 않음) — 미리 보기가 센 값을 받아 판정 */
export function renameWarnings(input: { next: string; newHit: number; categoryCount: number }): RenameWarn[] {
  const out: RenameWarn[] = [];
  if (input.next.length > MODEL_MAX) out.push('long_for_dict');
  if (input.newHit === 0) out.push('new_unused');
  if (input.categoryCount >= 2) out.push('cross_category');
  return out;
}

/** 품목 목록 줄 중 이 파일이 읽는 칸만(StockModelLine 이 그대로 들어맞음) */
export type RenameLineInput = {
  category: string;
  model: string;
  total: number;
  inchFrom: string;
};

export type RenameGroup<L extends RenameLineInput = RenameLineInput> = {
  category: string;
  /** unifyModelKey */
  key: string;
  /** 모을 이름 추천(pickRenameTarget) */
  target: L;
  /** 나머지 이름들(target 제외) */
  others: L[];
};

/** 모을 이름 고르기: ① 사전에 인치 있는 이름 ② 대수 많은 이름 ③ 글자 긴 이름 ④ 가나다. 추천일 뿐 */
export function pickRenameTarget<L extends RenameLineInput>(members: readonly L[]): L {
  // ★ "사전에 인치가 있다" = app·app_moved·sheet 셋뿐.
  //   `app_off` 는 앱 사전에 **인치 없음**으로 정해 둔 것이라 인치가 비고, `none`·`unknown` 도 없음·모름입니다.
  //   `na` 는 인치를 안 쓰는 품목(데스크탑·빔·기타) — 한 묶음은 품목이 같아 어차피 동점입니다.
  const hasInch = (l: L) => (l.inchFrom === 'app' || l.inchFrom === 'app_moved' || l.inchFrom === 'sheet' ? 1 : 0);
  const sorted = [...members].sort(
    (a, b) =>
      hasInch(b) - hasInch(a) ||
      b.total - a.total ||
      b.model.length - a.model.length ||
      (a.model < b.model ? -1 : a.model > b.model ? 1 : 0),
  );
  return sorted[0];
}

/** 화면이 가진 품목 목록으로 비슷한 이름 묶음 찾기(서버 호출 0). 철자가 둘 이상인 묶음만 */
export function findRenameGroups<L extends RenameLineInput>(
  lines: readonly L[],
  opts: { wide?: boolean } = {},
): RenameGroup<L>[] {
  const map = new Map<string, L[]>();
  for (const l of lines) {
    const key = unifyModelKey(l.model, opts.wide === true);
    if (key === '') continue;
    const id = `${l.category}|${key}`;
    const arr = map.get(id);
    if (arr) arr.push(l);
    else map.set(id, [l]);
  }
  const groups: RenameGroup<L>[] = [];
  for (const arr of map.values()) {
    // 같은 catalogModelKey 는 목록에서 한 줄이라 여기선 이미 서로 다른 이름들 — 한 줄뿐이면 제안할 것 없음
    if (new Set(arr.map((l) => catalogModelKey(l.model))).size < 2) continue;
    const target = pickRenameTarget(arr);
    groups.push({
      category: target.category,
      key: unifyModelKey(target.model, opts.wide === true),
      target,
      others: arr.filter((l) => l !== target),
    });
  }
  groups.sort((a, b) => (a.category < b.category ? -1 : a.category > b.category ? 1 : a.key < b.key ? -1 : 1));
  return groups;
}

/** 묶음 → 짝 목록 칸에 넣을 줄들(`옛 → 새`) */
export function renamePairLines<L extends RenameLineInput>(g: RenameGroup<L>): string[] {
  return g.others.map((o) => `${o.model} → ${g.target.model}`);
}

/** 자산 이력 메모(R9) — 날짜로 시작하지 않음 */
export function renameMemo(old: string, next: string, by: string): string {
  const who = tidySpace(by ?? '');
  return `모델명 통일 — ${old} → ${next}${who ? ` · ${who}` : ''}`;
}
