/*
 * ITAS ③-a — 비슷한 지난 접수 점수·요약(순수 — symptomTerms 만 import). 설계 docs/tasks/2026-12-10-itas-stage3.md §5-2·§5-3.
 * 읽기·화면은 similarQuery.ts·SimilarPanel.tsx. 여기는 계산만(Node 로 바로 돌려 볼 수 있음).
 */
import { ACTION_TAGS, STOP_WORDS, SYMPTOM_TAGS } from './symptomTerms';

export type SimilarCand = {
  id: string;
  date: string;
  vendor: string;
  item: string;
  model: string;
  title: string;
  summary: string;
  assetNo: string;
  serial: string;
  result: string; // 접수 줄에 있는 CS·시트 처리여부(없으면 '')
};
export type SimilarHit = SimilarCand & { score: number; matched: string[]; handled: string; via: 'device' | 'symptom' };

const MAX_FREE_WORDS = 6;
const STOP = new Set(STOP_WORDS.map((w) => w.toLowerCase()));

/** 비교용: 소문자 + 한글·영숫자만 */
export function compact(s: string): string {
  return (s ?? '').toLowerCase().replace(/[^가-힣a-z0-9]/g, '');
}

/** 글 → 증상 태그(맞은 것) + 사전 밖 낱말(한글 2자 이상·영숫자 3자 이상, 흔한 말 뺌, 최대 6) */
export function termsOf(text: string): { tags: string[]; words: string[] } {
  const low = (text ?? '').toLowerCase();
  const flat = compact(low);
  const tags: string[] = [];
  for (const t of SYMPTOM_TAGS) {
    if (t.words.some((w) => (w.length <= 2 && /^[a-z]+$/.test(w) ? new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(low) : flat.includes(compact(w))))) tags.push(t.tag);
  }
  const tagWords = new Set(SYMPTOM_TAGS.flatMap((t) => t.words.map(compact)));
  const words: string[] = [];
  for (const tok of low.split(/[^가-힣a-z0-9]+/)) {
    if (!tok) continue;
    const hangul = /[가-힣]/.test(tok);
    if (hangul ? tok.length < 2 : tok.length < 3) continue;
    if (/^\d+$/.test(tok)) continue;
    if (STOP.has(tok) || tagWords.has(tok) || words.includes(tok)) continue;
    words.push(tok);
    if (words.length >= MAX_FREE_WORDS) break;
  }
  return { tags, words };
}

/** 조치 태그(처리내용에서) */
export function actionTagsOf(text: string): string[] {
  const flat = compact(text);
  if (!flat) return [];
  return ACTION_TAGS.filter((t) => t.words.some((w) => flat.includes(compact(w)))).map((t) => t.tag);
}

export function tagLabel(tag: string): string {
  return SYMPTOM_TAGS.find((t) => t.tag === tag)?.label ?? ACTION_TAGS.find((t) => t.tag === tag)?.label ?? tag;
}

/** 두 글자 조각 Dice(0~1) */
export function dice(a: string, b: string): number {
  const x = compact(a);
  const y = compact(b);
  if (x.length < 2 || y.length < 2) return 0;
  const grams = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2);
      m.set(g, (m.get(g) ?? 0) + 1);
    }
    return m;
  };
  const ga = grams(x);
  const gb = grams(y);
  let inter = 0;
  for (const [g, n] of ga) inter += Math.min(n, gb.get(g) ?? 0);
  return (2 * inter) / (x.length - 1 + (y.length - 1));
}

const SKIP_RESULTS = ['중복접수', '접수취소'];
export function isSkippedResult(result: string): boolean {
  return SKIP_RESULTS.some((r) => (result ?? '').includes(r));
}

/** 후보 점수 — 태그 겹침×3 + Dice×4 + 같은 품목 +1 + 같은 모델 +1. 문턱: 태그 1개 이상 겹침 또는 Dice ≥ 0.35(아니면 score 0) */
export function scoreCase(
  q: { tags: string[]; words: string[]; text: string; item: string; model: string },
  c: SimilarCand,
): { score: number; matched: string[] } {
  const ct = termsOf(`${c.title} ${c.summary}`);
  const shared = q.tags.filter((t) => ct.tags.includes(t));
  const d = dice(q.text, `${c.title} ${c.summary}`);
  if (shared.length === 0 && d < 0.35) return { score: 0, matched: [] };
  let score = shared.length * 3 + d * 4;
  if (q.item && compact(q.item) === compact(c.item)) score += 1;
  if (q.model && compact(q.model).length >= 3 && compact(q.model) === compact(c.model)) score += 1;
  const sharedWords = q.words.filter((w) => ct.words.includes(w)).slice(0, 2);
  return { score: Math.round(score * 100) / 100, matched: [...shared.map(tagLabel), ...sharedWords] };
}

/** 처리내용·처리여부 고르기 — 앞에서부터 처음 있는 값(우리 처리 줄 → CS 쪽 → 누적 시트). 자르기만(가림은 부르는 쪽) */
export function pickFirst(vals: (string | null | undefined)[], max: number): string {
  for (const v of vals) {
    const s = (v ?? '').replace(/\s+/g, ' ').trim();
    if (s) return s.length > max ? `${s.slice(0, max)}…` : s;
  }
  return '';
}

export type SimilarSummary = {
  total: number;
  resultCounts: { result: string; n: number }[];
  actions: { tag: string; label: string; n: number }[];
  transferRate: number; // 처리여부 있는 접수 중 방문·교체·A/S 이관 비율(0~1)
  withResult: number;
};

/** 비슷한 접수 묶음 요약 — 처리여부 수, 자주 한 조치(2건 이상, 상위 3), 이관 비율 */
export function summarizeSimilar(hits: SimilarHit[]): SimilarSummary {
  const counts = new Map<string, number>();
  const act = new Map<string, number>();
  let withResult = 0;
  let transfer = 0;
  for (const h of hits) {
    const r = h.result.trim();
    if (r) {
      withResult++;
      counts.set(r, (counts.get(r) ?? 0) + 1);
      if (r.includes('이관')) transfer++;
    }
    for (const t of new Set(actionTagsOf(h.handled))) act.set(t, (act.get(t) ?? 0) + 1);
  }
  return {
    total: hits.length,
    resultCounts: [...counts].map(([result, n]) => ({ result, n })).sort((a, b) => b.n - a.n),
    actions: [...act]
      .filter(([, n]) => n >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([tag, n]) => ({ tag, label: tagLabel(tag), n })),
    transferRate: withResult ? transfer / withResult : 0,
    withResult,
  };
}
