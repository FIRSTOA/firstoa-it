/*
 * ITAS ⑥-a 점검표 양식 추천(순수). 설계 docs/tasks/2026-12-10-itas-stage3.md §7-2.
 * ③ 과 같은 symptomTerms 로 접수 제목·증상 낱말 vs 양식 keywords·제목 점수. 못 고르면 빈 양식 하나.
 */
import { dice, termsOf, compact, tagLabel } from './similar';
import type { ChecklistTemplate } from './checklists/types';

export type ChecklistPickRow = { key: string; rev: number; title: string; why: string[]; score: number };

const PICK_MAX = 3;

function keywordHit(lowText: string, flatText: string, kw: string): boolean {
  const k = compact(kw);
  if (k.length < 2) return false;
  if (/^[a-z0-9]+$/.test(k) && k.length <= 3) return new RegExp(`(^|[^a-z0-9])${k}([^a-z0-9]|$)`).test(lowText);
  return flatText.includes(k);
}

/** 접수 글(제목+증상) → 추천 양식 최대 3(점수 높은 순). 문턱을 못 넘으면 빈 양식 하나 */
export function pickChecklists(text: string, templates: readonly ChecklistTemplate[]): ChecklistPickRow[] {
  const low = (text ?? '').toLowerCase();
  const flat = compact(low);
  const q = termsOf(text ?? '');
  const scored: ChecklistPickRow[] = [];
  for (const t of templates) {
    if (t.keywords.length === 0) continue; // 빈 양식 등 — 추천 대상 아님
    const tt = termsOf(`${t.title} ${t.keywords.join(' ')}`);
    const sharedTags = q.tags.filter((x) => tt.tags.includes(x));
    const hits = t.keywords.filter((kw) => keywordHit(low, flat, kw));
    const d = dice(text ?? '', t.title);
    if (sharedTags.length === 0 && hits.length === 0 && d < 0.35) continue;
    const score = sharedTags.length * 3 + hits.length * 2 + d * 2;
    scored.push({
      key: t.key,
      rev: t.rev,
      title: t.title,
      why: [...sharedTags.map(tagLabel), ...hits.filter((h) => !sharedTags.map(tagLabel).includes(h))].slice(0, 4),
      score: Math.round(score * 100) / 100,
    });
  }
  scored.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
  if (scored.length > 0) return scored.slice(0, PICK_MAX);
  const blank = templates.find((t) => t.key === 'blank');
  return blank ? [{ key: blank.key, rev: blank.rev, title: blank.title, why: [], score: 0 }] : [];
}
