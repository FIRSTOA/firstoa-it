/**
 * 모델 사전 — 여러 줄 붙여넣기 파서(순수, 읽기·쓰기 0).
 *
 * 왜 따로 만들었나: IT 재고 리스트에 "인치를 모르는 모델"이 수십 종 나오는데 `/model-catalog` 의 ✎ 는 한 종씩이라
 * 52번을 눌러야 했습니다. 그래서 `모델명, 품목, 인치` 를 줄마다 붙여 넣는 창(ModelDictPasteDialog)이 쓰는 파서입니다.
 *
 * - 구분자는 **탭 또는 쉼표만**(공백 금지 — 모델명에 공백이 있음: `HP 840 G7`·`MacBook Pro 14 (M4)`).
 *   한 줄에 탭이 있으면 탭으로만, 없으면 쉼표로 나눕니다(모델명에 쉼표가 있으면 안 맞음 → 'cols' 로 빨갛게).
 * - 모델명은 `tidySpace` 로 다듬습니다 — `saveModelDictRow` 와 같은 규칙이라야 두 열쇠가 맞습니다.
 * - 품목·인치 판정은 기존 `isItemCatalogCategory`·`checkInch` 를 그대로 씁니다(사본 금지).
 * - 서버가 저장할 때 다시 전부 검사합니다(`saveModelDictRow`) — 이 파서는 미리보기용입니다.
 */
import { tidySpace } from '@/lib/inventory/derive';
import { catalogModelKey, checkInch, isItemCatalogCategory } from '@/lib/inventory/itemCatalog';

/** 한 번에 받는 줄 수 — 서버 시간 벽(50초)과 같이 고칠 것 */
export const MODEL_DICT_PASTE_MAX = 60;

export type PasteProblem = '' | 'cols' | 'no_model' | 'bad_item' | 'bad_inch' | 'dup';

export type PasteRow = {
  /** 붙여 넣은 글의 줄 번호(1부터, 빈 줄 포함) */
  line: number;
  model: string;
  item: string;
  inch: string;
  problem: PasteProblem;
};

export const PASTE_PROBLEM_TEXT: Record<Exclude<PasteProblem, ''>, string> = {
  cols: '칸이 3개가 아니에요 (모델명, 품목, 인치)',
  no_model: '모델명이 없어요',
  bad_item: '품목은 모니터·노트북만 돼요',
  bad_inch: '인치 꼴이 아니에요 (10~110, 소수 한 자리)',
  dup: '같은 모델명이 위에 또 있어요',
};

export function parseModelDictPaste(text: string): { rows: PasteRow[]; tooMany: boolean } {
  const lines = String(text ?? '').split(/\r?\n/);
  const rows: PasteRow[] = [];
  const seen = new Set<string>();
  let tooMany = false;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    if (raw.trim() === '') continue;
    if (rows.length >= MODEL_DICT_PASTE_MAX) {
      tooMany = true;
      break;
    }
    const parts = (raw.includes('\t') ? raw.split('\t') : raw.split(',')).map((p) => p.trim());
    const base = { line: i + 1 };
    if (parts.length !== 3) {
      rows.push({ ...base, model: tidySpace(parts[0] ?? ''), item: parts[1] ?? '', inch: parts[2] ?? '', problem: 'cols' });
      continue;
    }
    const model = tidySpace(parts[0]);
    const item = parts[1];
    const inch = parts[2];
    let problem: PasteProblem = '';
    if (model === '' || catalogModelKey(model) === '') problem = 'no_model';
    else if (!isItemCatalogCategory(item)) problem = 'bad_item';
    else if (!checkInch(inch).ok) problem = 'bad_inch';
    else {
      const key = catalogModelKey(model);
      if (seen.has(key)) problem = 'dup';
      else seen.add(key);
    }
    rows.push({ ...base, model, item, inch, problem });
  }
  return { rows, tooMany };
}
