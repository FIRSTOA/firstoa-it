/**
 * AI 구독 결제 화면 공용 — 액션 부르기(예외를 쉬운 글로) · 날짜·금액 글 · 그림 색(서비스에 고정) · 세로축 눈금.
 * 계산·판정은 lib/aiSubscription/* 순수 함수와 서버가 함 — 여기는 보여 주는 글과 색만. 오늘 날짜는 만들지 않음(서버가 준 today 만).
 */
import { actionFailureMessage } from '@/components/stocktake/useStocktakeLocations';
import { formatWon } from '@/lib/aiSubscription/money';
import { AI_BY_MAX } from '@/lib/aiSubscription/types';
import type { AiActionFail, AiDelta, AiMonthSummary, AiReceiptState, AiSum } from '@/lib/aiSubscription/types';
import { vendorName } from '@/lib/aiSubscription/vendors';

export type AiSubTab = 'dash' | 'list' | 'import' | 'settings';

/** 영수증 탭 거르기 — 대시보드 "확인 필요" 카드가 바꿔 주므로 탭 밖(AiSubHome)에 둠 */
export type ReceiptFilter = { view: 'all' | 'check' | 'void'; vendor: string; month: string; query: string; /** 자동(어사이드)으로 들어온 것만 */ auto: boolean };
export const DEFAULT_RECEIPT_FILTER: ReceiptFilter = { view: 'all', vendor: 'all', month: 'all', query: '', auto: false };

/** 서버 답을 못 받으면(로그인 끊김·옛 화면·연결 끊김) code 'network' + 쉬운 말 — 저장은 됐는지 모르는 상태 */
export async function callAction<T extends { ok: boolean }>(run: () => Promise<T>, what: string): Promise<T | AiActionFail> {
  try {
    return await run();
  } catch (err) {
    return { ok: false, code: 'network', error: actionFailureMessage(err, what) };
  }
}

// ───────── 쓰는 분 이름(로그인 안 했을 때만 씀 — 로그인했으면 서버가 로그인 이름을 남김) ─────────

const BY_KEY = 'it_ai_sub_by';
/** 브라우저 저장이 막힌 기기에서도 화면이 열려 있는 동안은 기억 */
let byMemory: string | null = null;

export function typedBy(): string {
  if (byMemory !== null) return byMemory;
  try {
    return (window.localStorage.getItem(BY_KEY) ?? '').slice(0, AI_BY_MAX);
  } catch {
    return '';
  }
}

export function rememberBy(v: string): void {
  byMemory = v;
  try {
    window.localStorage.setItem(BY_KEY, v);
  } catch {
    // 저장이 막힌 기기 — byMemory 만 씀
  }
}

/** 복사 — 권한이 없거나 안 되는 기기면 false(부르는 쪽이 글 칸을 보여 줌) */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// ───────── 날짜 글(한국 시각 고정 — 로컬 시간대를 안 씀) ─────────

const KST_MS = 9 * 3600_000;

/** ISO 시각 → 한국 '12-04'. 못 읽으면 '' */
export function kstMd(iso: string | null): string {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t + KST_MS).toISOString().slice(5, 10) : '';
}
/** ISO 시각 → 한국 '2026-12-04 09:30'. 못 읽으면 '-' */
export function kstFull(iso: string | null): string {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t + KST_MS).toISOString().slice(0, 16).replace('T', ' ') : '-';
}
/** '2026-12-03' → '12월 3일' */
export function mdText(ymd: string): string {
  return `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`;
}
/** '2026-12' → '2026년 12월' */
export function monthText(month: string): string {
  return `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`;
}

// ───────── 금액 글 ─────────

/** 합계 글 — `약 29,000원` · `29,000원` · 원화를 하나도 못 구했으면 `원화 모름` · 결제가 없으면 `-` */
export function sumText(s: AiSum): string {
  if (s.count === 0) return '-';
  if (s.noWonCount === s.count) return '원화 모름';
  return `${s.estimated ? '약 ' : ''}${formatWon(s.won)}`;
}
/** 합계 옆에 꼭 붙일 글('' = 빠진 것 없음) */
export function noWonText(s: { noWonCount: number }): string {
  return s.noWonCount > 0 ? `${s.noWonCount}건은 환율이 없어 빠짐` : '';
}
/** 그림용 짧은 원화 — `123만` · `2.9만` · `1.2억` · `9,800` */
export function shortWon(won: number): string {
  const trim = (n: number) => (n >= 100 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString('ko-KR');
  if (won >= 100_000_000) return `${trim(won / 100_000_000)}억`;
  if (won >= 10_000) return `${trim(won / 10_000)}만`;
  return Math.round(won).toLocaleString('ko-KR');
}

/** 지난달 대비 글 */
export function deltaText(d: AiDelta): { main: string; sub: string } {
  const diff = `${d.wonDiff >= 0 ? '+' : '-'}${formatWon(Math.abs(d.wonDiff))}`;
  const pct = `${Math.abs(d.pct ?? 0).toLocaleString('ko-KR')}%`;
  switch (d.dir) {
    case 'up':
      return { main: `▲ ${pct}`, sub: diff };
    case 'down':
      return { main: `▼ ${pct}`, sub: diff };
    case 'flat':
      return { main: '비슷해요', sub: diff };
    case 'new':
      return { main: '새로 생김', sub: diff };
    case 'gone':
      return { main: '이번 달 없음', sub: '' };
    case 'unknown':
      return { main: '견줄 수 없음', sub: '원화를 모르는 결제가 있어요' };
    default:
      return { main: '-', sub: '' };
  }
}

export const STATE_LABEL: Record<AiReceiptState, string> = { ok: '정상', check: '확인 필요', void: '뺌' };

// ───────── 월별 막대 — 색은 서비스에 고정(순위가 바뀌어도 안 바뀜), 쌓는 순서도 이 순서(아래부터) ─────────

export type AiSeries = { key: string; name: string; color: string };
const OTHER: AiSeries = { key: 'other', name: '그 밖', color: '#94a3b8' };
const NAMED: readonly AiSeries[] = (
  [
    ['anthropic', '#257de0'],
    ['openai', '#f47230'],
    ['supabase', '#00b894'],
    ['vercel', '#f2a600'],
    ['google_ws', '#ee7fac'],
    ['cursor', '#008a17'],
    ['perplexity', '#6a4ce2'],
  ] as const
).map(([key, color]) => ({ key, name: vendorName(key), color }));
export const AI_SERIES: readonly AiSeries[] = [...NAMED, OTHER];

/** 서비스 열쇠 → 색. 목록 밖·모르는 서비스는 회색 '그 밖' */
export function seriesOf(vendorKey: string): AiSeries {
  return NAMED.find((s) => s.key === vendorKey) ?? OTHER;
}

export type AiStackItem = { series: AiSeries; won: number; noWonCount: number; parts: AiMonthSummary['parts'] };
export type AiMonthStack = { month: string; sum: AiSum; items: AiStackItem[] };

/** 한 달을 그림 조각으로 — 같은 서비스의 구독·API 는 합치고, 목록 밖 서비스는 '그 밖' 하나로(안에 든 것은 parts) */
export function stackMonth(m: AiMonthSummary): AiMonthStack {
  // AiMonthSummary.parts 의 key = `서비스열쇠|종류`(모르는 서비스는 `?글자|종류`)
  const items = AI_SERIES.map((series): AiStackItem => {
    const parts = m.parts.filter((p) => seriesOf(p.key.split('|')[0]).key === series.key);
    return { series, parts, won: parts.reduce((s, p) => s + p.won, 0), noWonCount: parts.reduce((s, p) => s + p.noWonCount, 0) };
  }).filter((x) => x.parts.length > 0);
  return { month: m.month, sum: m.sum, items };
}

/** 세로축 — 보기 좋은 눈금(0 포함 4~5줄) */
export function niceScale(max: number): { top: number; ticks: number[] } {
  if (!(max > 0)) return { top: 1, ticks: [0] };
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5].map((k) => k * pow).find((s) => s >= raw) ?? 10 * pow;
  const n = Math.max(1, Math.ceil(max / step - 1e-9));
  return { top: n * step, ticks: Array.from({ length: n + 1 }, (_, i) => i * step) };
}
