/**
 * 자산기번 화면 도우미(순수 — 계산은 lib/assetNo 의 함수를 부르기만 함).
 */
import {
  checkSeries,
  maxNoOf,
  nextNo,
  prefixKey,
  remainingCount,
  type AssetNoSeries,
} from '@/lib/assetNo/ranges';
import { formatAssetNo } from '@/lib/assetNo/rules';
import type { AssetNoSeriesRow } from './types';

export const BY_STORAGE_KEY = 'it_asset_no_by';

/** 줄 행 → 계산용 모양(그대로 넘겨도 되지만 칸을 분명히) */
export function seriesCalc(s: AssetNoSeriesRow): AssetNoSeries {
  return {
    slotNo: s.slotNo,
    prefix: s.prefix,
    digits: s.digits,
    rangeStart: s.rangeStart,
    rangeEnd: s.rangeEnd,
    blocks: s.blocks,
    lastNo: s.lastNo,
  };
}

export type SeriesState = {
  /** 줄 값이 이상할 때의 글(없으면 null) — "다 썼다" 와 구분하려고 따로 */
  error: string | null;
  next: number | null;
  nextText: string;
  remaining: number;
};

export function seriesState(s: AssetNoSeriesRow): SeriesState {
  const calc = seriesCalc(s);
  const error = checkSeries(calc);
  if (error) return { error, next: null, nextText: '', remaining: 0 };
  const next = nextNo(calc);
  return {
    error: null,
    next,
    nextText: next === null ? '' : formatAssetNo(s.prefix, s.digits, next),
    remaining: remainingCount(calc),
  };
}

/** 칸 글 → 번호. 빈 칸은 value null, 숫자가 아니면 bad */
export function parseNoText(s: string): { value: number | null; bad: boolean } {
  const t = s.trim();
  if (!t) return { value: null, bad: false };
  if (!/^\d{1,15}$/.test(t)) return { value: null, bad: true };
  return { value: Number(t), bad: false };
}

/**
 * 구간 끝 제안 — 같은 접두·자리수인 **다른 줄 중 시작이 내 시작보다 뒤인 가장 가까운 줄의 시작 직전**.
 * 그런 줄이 없으면 자리수가 허락하는 끝(9999 꼴). 값이 이상하면 null.
 */
export function suggestRangeEnd(
  prefix: string,
  digits: number,
  start: number,
  slotNo: number,
  others: readonly AssetNoSeriesRow[],
): number | null {
  const max = maxNoOf(digits);
  if (max === null) return null;
  const key = prefixKey(prefix);
  const later = others
    .filter((o) => o.slotNo !== slotNo && o.digits === digits && prefixKey(o.prefix) === key && o.rangeStart > start)
    .map((o) => o.rangeStart);
  return later.length ? Math.min(...later) - 1 : max;
}

/** 전체 줄 목록 복사 글(이행기용) — 줄마다 한 줄 */
export function allSeriesText(list: readonly AssetNoSeriesRow[]): string {
  return [...list]
    .sort((a, b) => a.slotNo - b.slotNo)
    .map((s) => {
      const st = seriesState(s);
      const label = s.label ? ` (${s.label})` : '';
      const last = s.lastNo === null ? '없음' : formatAssetNo(s.prefix, s.digits, s.lastNo);
      const next = st.error ? '줄 값 확인 필요' : st.nextText || '다 썼음';
      const team = s.ownerTeam ? ` · ${s.ownerTeam}` : '';
      const rest = st.error ? '' : ` · 남은 ${st.remaining}개`;
      return `${s.slotNo}번 줄${label}${team} · 마지막 ${last} · 다음 ${next}${rest}${s.active ? '' : ' · 쉼'}`;
    })
    .join('\n');
}

/** 한국 시각 `12-18 14:30` */
export function fmtKst(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const parts = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${g('month')}-${g('day')} ${g('hour')}:${g('minute')}`;
}

/** 클립보드 복사(권한이 없으면 숨은 입력칸으로 한 번 더) — 성공 여부만 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 아래로
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
