/**
 * 오늘 담당(팝업·홈 띠) — 브라우저 안 한 곳에서만 읽고 나눠 씀. 설계 docs/tasks/2026-12-17-duty-rotation.md §6.
 * - 서버(GET /api/notice/duty)는 **필요한 때만**: 화면을 새로 열 때 1번 · 날이 바뀐 뒤 1번 · 안내 시각이 됐는데 그 전에 읽은 것이면 1번 · 이 기기에서 담당·예약을 저장한 뒤.
 *   주기적으로 부르지 말 것 — 30초마다 도는 것(DutyPopup)은 브라우저 시계 비교뿐.
 * - 실패는 조용히(10분 뒤 한 번 더 — 카톡이 따로 있음).
 */
import { NOTICE_DUTY_POPUP_ENABLED } from '@/lib/notice/config';

export type DutyTodayItem = {
  /** '<공지 id>@<YYYY-MM-DD>' */
  key: string;
  title: string;
  /** 뜨기 시작·끝(ms) */
  from: number;
  until: number;
  /** '오전 9시부터 15분' */
  when: string;
  deep: boolean;
  deepItems: string[];
  deskItems: string[];
  lead: string;
  rows: { zone: string; todo: string; names: string[] }[];
  rest: string[];
  people: string[];
  /** false = 늘 같은 장소(팝업 글에 '이번 주'를 안 붙임). 옛 응답엔 없음 = 돌아감 */
  rotate?: boolean;
};

/** preview = 공지 화면 미리 보기(확인해도 기록 안 함) · manual = 홈 띠에서 다시 연 것(이미 확인했어도 안 닫힘) */
export type DutyOpen = { item: DutyTodayItem; preview: boolean; manual: boolean };

const DAY = 86_400_000;
const KST_MS = 9 * 3600_000;
const RETRY_MS = 10 * 60_000;
const ACK_KEY = 'it_duty_ack';
const BAR_KEY = 'it_duty_bar_hide';

let items: DutyTodayItem[] = [];
let loadedAt = 0; // 마지막으로 성공한 때
let failedAt = 0;
let failsToday = 0;
let triedDay = -1; // 마지막으로 부른 날(한국)
let inflight: Promise<void> | null = null;
let open: DutyOpen | null = null;
const listeners = new Set<() => void>();

const dayOf = (ms: number) => Math.floor((ms + KST_MS) / DAY);
const tell = () => listeners.forEach((f) => f());

export function subscribeDuty(f: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === ACK_KEY || e.key === BAR_KEY) f();
  };
  listeners.add(f);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(f);
    window.removeEventListener('storage', onStorage);
  };
}

export const dutyItems = (): DutyTodayItem[] => items;
export const dutyOpen = (): DutyOpen | null => open;

function isItem(v: unknown): v is DutyTodayItem {
  const o = v as DutyTodayItem | null;
  return !!o && typeof o.key === 'string' && typeof o.title === 'string' && Number.isFinite(o.from) && Number.isFinite(o.until) && Array.isArray(o.rows) && Array.isArray(o.people) && Array.isArray(o.rest);
}

function load(): Promise<void> {
  if (inflight) return inflight;
  const now = Date.now();
  if (dayOf(now) !== triedDay) failsToday = 0;
  triedDay = dayOf(now);
  inflight = (async () => {
    try {
      const res = await fetch('/api/notice/duty', { cache: 'no-store' });
      const j = (await res.json()) as { ok?: boolean; items?: unknown[] };
      if (!res.ok || !j?.ok || !Array.isArray(j.items)) throw new Error('bad');
      items = j.items.filter(isItem);
      loadedAt = Date.now();
      failedAt = 0;
      tell();
    } catch {
      failedAt = Date.now();
      failsToday += 1;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** 지금 읽어야 하면 읽음 — 시계만 보고 정함(부르는 쪽은 30초마다 불러도 됨) */
export function ensureDutyFresh(now: number): void {
  if (!NOTICE_DUTY_POPUP_ENABLED || inflight) return;
  if (failedAt) {
    if (dayOf(now) !== triedDay || (failsToday < 2 && now - failedAt >= RETRY_MS)) void load();
    return;
  }
  const stale = !loadedAt || dayOf(loadedAt) !== dayOf(now);
  const due = items.some((it) => now >= it.from && now < it.until && loadedAt < it.from);
  if (stale || due) void load();
}

/** 이 기기에서 담당·예약을 바꾼 뒤 */
export function refreshDutyToday(): void {
  if (NOTICE_DUTY_POPUP_ENABLED) void load();
}

// ── 확인·닫기(브라우저에만) ──
const mem = new Map<string, string>();
function readKey(k: string): string {
  try {
    return window.localStorage.getItem(k) ?? '';
  } catch {
    return mem.get(k) ?? '';
  }
}
function writeKey(k: string, v: string): void {
  try {
    window.localStorage.setItem(k, v);
  } catch {
    mem.set(k, v);
  }
  tell();
}
/** 'A B' 꼴 — 오늘 것만 남김(공지가 둘이어도 각각) */
function addKey(k: string, key: string): void {
  const day = key.split('@')[1] ?? '';
  const kept = readKey(k).split(' ').filter((x) => x && x !== key && x.endsWith(`@${day}`));
  writeKey(k, [...kept, key].join(' '));
}
export const isDutyAcked = (key: string): boolean => readKey(ACK_KEY).split(' ').includes(key);
export const ackDuty = (key: string): void => addKey(ACK_KEY, key);
export const isDutyBarHidden = (key: string): boolean => readKey(BAR_KEY).split(' ').includes(key);
export const hideDutyBar = (key: string): void => addKey(BAR_KEY, key);

// ── 창 열기·닫기(저절로 · 홈 띠 [담당표 보기] · 공지 [👀 팝업 미리 보기]) ──
export function openDuty(item: DutyTodayItem, how: { preview?: boolean; manual?: boolean } = {}): void {
  open = { item, preview: !!how.preview, manual: !!how.manual };
  tell();
}
export function closeDuty(): void {
  if (!open) return;
  open = null;
  tell();
}
