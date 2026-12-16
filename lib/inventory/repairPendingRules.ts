/**
 * 수리 보냄 — 입고 대장에 `수리입고예정 · 입고대기` 줄이 있는 기기를 **'수리중'에 덧붙여** 세는 규칙(순수).
 * 사용자 요청(2026-12-17) "입고대기에 수리입고 대기면 메인화면에 수리중에도 카운트가 되어야해".
 *
 * ── 왜 필요한가(기획실 조사) ──
 *   수리를 보내는 길이 둘인데 한쪽만 세어졌음.
 *   ⓐ IT 재고 리스트 줄의 🔧(`app/actions.ts requestRepair`) — 시트 위치를 `수리발주(업체)` 로 **바꿈** → 예전부터 '수리중'
 *   ⓑ `/receiving` 에서 `수리입고예정` 직접 등록(`createReceiving`) — **시트에 안 씀**(임대중·선반 그대로) → 안 세어졌음
 *   ⓐ 는 둘 다 걸리므로 그냥 더하면 두 번 셈 → 여기서는 **자산번호로 합집합**(한 대는 한 번만).
 *
 * ── 사용자 답(바꾸지 말 것) ──
 *   ① 자산 `status` 를 바꿔치기하지 않음 — 임대중 기기는 임대중 칸에도 그대로 남고 '수리중'에 **덧붙여** 셈
 *      (그래서 상태 카드를 전부 더하면 '전체'보다 커질 수 있음 — 알고 가는 것).
 *   ② 돌아왔는데 `입고완료 처리` 를 안 누른 건도 계속 수리중으로 세고, 30일이 넘으면 화면에 알림.
 *
 * 순수 — DB·구글시트·시계를 모름(`nowMs` 는 부르는 쪽이 넘김). 실행 import 는 judge(순수)·config(import 없음)뿐이라 Node 로 바로 시험됨.
 * 서버 읽기는 `lib/inventory/repairPendingSource.ts`(server-only) 한 곳.
 *
 * **'수리중' 판정은 `assetHasStatus`(lib/filters.ts) 한 곳** — 숫자(StatsRow)와 목록(filterAssets)이 같은 함수를 봅니다.
 * 이 파일은 그 함수가 쓰는 재료(`isRepairPending`)와 붙이기(`attachRepairPending`)만 둡니다.
 */
import { overhaulAssetKey } from '@/lib/overhaulSpec/config';
import { kstDateOf, kstTodayOf } from '@/lib/overhaulSpec/judge';
import type { Asset, RepairPendingMark } from '@/lib/types';

/** 합집합으로 세는 상태 칸은 '수리중' 하나뿐 */
export const REPAIR_STATUS = '수리중';

/**
 * 임대중 — `🔧 수리요청` 이 **시트 위치를 안 바꾸는** 조건(2026-12-17 사용자 답).
 * 고객 현장 기기를 가져와 고치는 것이라 임대가 끝난 게 아니므로 임대중 칸에 그대로 남고,
 * 입고 대장 줄 덕분에 `assetHasStatus` 가 '수리중' 에도 같이 셉니다.
 */
export const RENTED_STATUS = '임대중';

/** 수리 보낸 지 이만큼(한국 날짜 기준 날 수) 넘으면 "오래 안 돌아옴"으로 알림(사용자 답 ②) */
export const REPAIR_STALE_DAYS = 30;

/** 입고 대장에서 읽은 줄 — 브라우저로 가는 칸은 이 둘 + 아래 RepairPendingMark 뿐(매입가·담당자·비고는 안 가져옴) */
export type RepairPendingSent = {
  /** 입고 대장 줄이 생긴 때(ISO) = 수리 보낸 때 */
  sentAt: string;
  /** 수리처(입고 대장 vendor) — 배지 툴팁에만 */
  vendor: string;
};

/** 자산번호 열쇠(overhaulAssetKey) → 가장 **오래된**(먼저 보낸) 줄 */
export type RepairPendingMap = Record<string, RepairPendingSent>;

/** `repairPending` 칸을 가진 것(자산 한 대 또는 현황판 요약 줄 — 현황판은 boolean 만 들고 다님) */
type RepairHolder = { repairPending?: RepairPendingMark | boolean | null };

/**
 * 자산번호 → 열쇠. **`lib/overhaulSpec/config.ts overhaulAssetKey` 를 그대로 씀**(NFKC + 공백제거 + 대문자)
 * — 정규식 사본을 만들지 말 것. 대소문자·공백이 달라도 같은 기기로 봅니다.
 */
export function repairKeyOf(raw: string | null | undefined): string {
  return overhaulAssetKey(raw);
}

/** 'YYYY-MM-DD' → UTC 밀리초(날 수 빼기용). 꼴이 아니면 null */
function ymdMs(ymd: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null;
}

/**
 * 수리 보낸 지 며칠 됐나 — **한국 날짜**로 셈(보낸 날 0). 못 읽으면 null, 미래 날짜는 0.
 * 한국 날짜 바꾸기는 `lib/overhaulSpec/judge.ts` 의 kstDateOf·kstTodayOf 를 import(사본 금지) —
 * 여기서는 이미 'YYYY-MM-DD' 가 된 두 날짜의 날 수만 뺍니다.
 */
export function repairPendingDays(sentAt: string | null | undefined, nowMs: number): number | null {
  const from = ymdMs(kstDateOf(sentAt));
  const to = ymdMs(kstTodayOf(nowMs));
  if (from === null || to === null) return null;
  return Math.max(0, Math.round((to - from) / 86_400_000));
}

/** 입고 대장 줄 → 화면이 들고 다닐 표시(며칠·오래됨은 서버가 그릴 때 계산 — 브라우저 시계를 안 씀) */
export function repairMarkOf(sent: RepairPendingSent, nowMs: number): RepairPendingMark {
  const days = repairPendingDays(sent.sentAt, nowMs);
  return {
    sentAt: sent.sentAt,
    vendor: sent.vendor,
    days,
    stale: days !== null && days >= REPAIR_STALE_DAYS,
  };
}

/** 그 기기가 "수리 보냈는데 아직 안 돌아옴"인가 — 표시를 이미 붙인 뒤(화면·집계가 부르는 것) */
export function isRepairPending(it: RepairHolder): boolean {
  return Boolean(it.repairPending);
}

/** 그 기기가 "수리 보냈는데 아직 안 돌아옴"인가 — 표시를 붙이기 전(입고 대장 조회표로 판정) */
export function repairPendingOf(
  asset: Pick<Asset, 'assetId'>,
  map: RepairPendingMap,
  nowMs: number,
): RepairPendingMark | null {
  const key = repairKeyOf(asset.assetId);
  if (!key) return null;
  const sent = map[key];
  return sent ? repairMarkOf(sent, nowMs) : null;
}

/**
 * IT재고 목록에 "수리 보냄" 표시를 붙입니다 — **상태(status)는 한 글자도 안 바꿈**(사용자 답 ①).
 * 입고 대장에만 있고 IT재고에 줄이 없는 자산번호는 저절로 빠집니다(여기서 기기를 만들지 않음).
 * 붙을 게 하나도 없으면 받은 배열을 그대로 돌려줍니다(쓸데없는 복사 안 함).
 */
export function attachRepairPending(items: Asset[], map: RepairPendingMap, nowMs: number): Asset[] {
  if (items.length === 0) return items;
  let any = false;
  const out = items.map((it) => {
    const mark = repairPendingOf(it, map, nowMs);
    if (!mark) return it;
    any = true;
    return { ...it, repairPending: mark };
  });
  return any ? out : items;
}

/** 수리 보낸 지 REPAIR_STALE_DAYS 일 넘은 기기 수(화면 안내 한 줄) */
export function countStaleRepair(items: readonly Asset[]): number {
  let n = 0;
  for (const it of items) {
    const mark = it.repairPending;
    if (mark && typeof mark === 'object' && mark.stale) n += 1;
  }
  return n;
}
