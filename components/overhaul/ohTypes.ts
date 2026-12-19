/**
 * 오버홀 사양 화면이 쓰는 모양·말·색 — 화면 전용. 서버 값 모양은 lib/overhaulSpec/types.ts(액션 입출력 절)가 기준.
 * 타입은 거기서 가져오고, 여기엔 화면 글자(짧은 라벨·색)와 날짜 helper 만 둠.
 * 순수 — 실행 import 는 순수 파일(lib/overhaulSpec/hide.ts — 줄 치우기 칩 글자) 하나뿐.
 */
import { OVERHAUL_HIDE_KINDS, type OverhaulHideKind } from '@/lib/overhaulSpec/hide';
import type {
  MirrorResult,
  OverhaulBoardResult,
  OverhaulDeviceView,
  OverhaulParts,
  OverhaulSaveEdit,
  OverhaulSaveRow,
  OverhaulTone,
  PasteBlockView as ServerPasteBlockView,
  StockResult,
  VerdictState,
} from '@/lib/overhaulSpec/types';

export type PasteBlockView = ServerPasteBlockView;
export type DeviceView = OverhaulDeviceView;
export type SaveRow = OverhaulSaveRow;
export type BoardView = Extract<OverhaulBoardResult, { ok: true }>;
/** 사람이 고친 칸(index 는 보낼 때 붙임) */
export type BlockEdit = Omit<OverhaulSaveEdit, 'index'>;

/** 브라우저에 기억하는 작업자 이름 칸(붙여넣기·취소 둘 다 씀) */
export const WORKER_KEY = 'it-overhaul-worker';

export const PART_LABELS: { key: keyof OverhaulParts; label: string }[] = [
  { key: 'os', label: 'OS' },
  { key: 'cpu', label: 'CPU' },
  { key: 'board', label: '메인보드' },
  { key: 'memory', label: '메모리' },
  { key: 'gpu', label: '그래픽' },
  { key: 'ssd', label: 'SSD' },
  { key: 'hdd', label: 'HDD' },
];
export const SLOT_NAMES = ['CPU', '세대', 'RAM', 'SSD', 'HDD', '그래픽'] as const;

/** 목록 칩 — waiting 은 숫자만(기기 목록 없음), hidden 은 치워 둔 줄 목록, rented 는 접힌 참고 목록 */
export type DeviceGroup = 'place' | 'specDiff' | 'check' | 'waiting' | 'hidden' | 'rented';
export type ListMode = 'place' | 'specDiff' | 'check' | 'rented';

/** 그 줄을 치울 수 있는 목록인지 — 규칙·글자는 lib/overhaulSpec/hide.ts 한 곳(사본 만들지 말 것) */
export const canHideMode = (mode: ListMode): mode is OverhaulHideKind => (OVERHAUL_HIDE_KINDS as readonly string[]).includes(mode);

/** 그 줄을 치울 때 서버로 돌려보낼 값(화면이 본 그대로 — updated_at·까닭 지문) */
export function hideRowOf(d: DeviceView, kind: OverhaulHideKind): { recordId: string; updatedAt: string; key: string } {
  return { recordId: d.recordId, updatedAt: d.updatedAt ?? '', key: d.hideKeys?.[kind] ?? '' };
}

/** 치울 수 있는 줄인지 — 기록 updated_at 을 못 받은 옛 응답이면 못 치움(동시 수정 확인을 못 해서) */
export const hidable = (d: DeviceView): boolean => !!d.updatedAt;

/** 치운 때 → `12-16 14:05`(한국) */
export function hiddenAtLabel(iso: string): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '';
  const parts = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(t);
  const at = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${at('month')}-${at('day')} ${at('hour')}:${at('minute')}`;
}

export type Tone = OverhaulTone | 'cyan';

/** 서버가 나눈 목록 표시(lists)로 고름 — 화면이 판정을 다시 계산하지 않음 */
export function inGroup(d: DeviceView, g: 'place' | 'specDiff' | 'check'): boolean {
  return d.lists[g];
}

/** 오버홀 끝 판정 짧은 라벨(긴 글은 verdict.text — title 로) */
const VERDICT_SHORT: Record<VerdictState, string> = {
  done: '오버홀 끝',
  same_day: '같은 날',
  before: '오버홀 기다림',
  unknown_base: '기준일 모름',
  no_date: '날짜 없음',
  bad_date: '날짜 이상',
};
export const verdictShort = (state: VerdictState): string => VERDICT_SHORT[state] ?? '판정 없음';

/** 'YYYY-MM-DD' → 'MM-DD'(다른 글자는 그대로) */
export function shortDate(ymd: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(ymd ?? '');
  return m ? `${m[1]}-${m[2]}` : String(ymd ?? '');
}

/** 한국 날짜 'YYYY-MM-DD' (브라우저 시계가 어느 나라든) */
export function kstToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

/** 시트 거울 결과 → 말·색 */
export function mirrorInfo(r: MirrorResult | undefined, offText = '안 함'): { text: string; tone: Tone } {
  if (!r) return { text: offText, tone: 'muted' };
  switch (r.state) {
    case 'done':
      return { text: '적음', tone: 'good' };
    case 'off':
      return { text: '꺼짐', tone: 'muted' };
    case 'pending':
      return { text: '못 적음(대기)', tone: 'warn' };
    case 'writing':
      return { text: '쓰는 중', tone: 'warn' };
    case 'conflict':
      return { text: '시트 칸이 달라 안 씀', tone: 'bad' };
    default:
      return { text: '못 적음', tone: 'bad' };
  }
}

/** IT재고 쓰기 결과 → 말·색 */
export function stockInfo(r: StockResult | undefined, offText = '안 함'): { text: string; tone: Tone } {
  if (!r) return { text: offText, tone: 'muted' };
  switch (r.state) {
    case 'written':
      return { text: '바꿈', tone: 'good' };
    case 'same':
      return { text: '이미 같음', tone: 'good' };
    case 'off':
      return { text: '꺼짐', tone: 'muted' };
    case 'skipped':
      return { text: '안 바꿈', tone: 'muted' };
    case 'refused':
      return { text: '막힘', tone: 'warn' };
    case 'stopped':
      return { text: '멈춤', tone: 'warn' };
    default:
      return { text: '못 바꿈', tone: 'bad' };
  }
}

export const stockOk = (r: StockResult | undefined): boolean => r?.state === 'written' || r?.state === 'same';
