/*
 * ITAS ⑥-a 양식 목록(순수). key+rev 가 겹치면 모듈을 읽는 순간(빌드) throw.
 * ⑥-b 에서 DB 양식(origin 'db')이 더해져도 코드 기본 양식이 먼저.
 */
import { BUILTIN_CHECKLISTS } from './builtin';
import type { ChecklistTemplate } from './types';

function assertUnique(list: readonly ChecklistTemplate[]): void {
  const seen = new Set<string>();
  for (const t of list) {
    const k = `${t.key}@${t.rev}`;
    if (seen.has(k)) throw new Error(`점검표 양식 key+rev 가 겹쳐요: ${k}`);
    seen.add(k);
  }
}
assertUnique(BUILTIN_CHECKLISTS);

export const CHECKLIST_TEMPLATES: readonly ChecklistTemplate[] = BUILTIN_CHECKLISTS;

/** key 의 가장 새 rev (rev 를 주면 그 rev). 없으면 null */
export function findTemplate(key: string, rev?: number): ChecklistTemplate | null {
  const same = CHECKLIST_TEMPLATES.filter((t) => t.key === key);
  if (rev !== undefined) return same.find((t) => t.rev === rev) ?? null;
  return same.sort((a, b) => b.rev - a.rev)[0] ?? null;
}

export { BUILTIN_CHECKLISTS } from './builtin';
export type * from './types';
