/**
 * 같은 업체·출고일로 예약된 기기 **묶기** — 순수 (설계 docs/tasks/2026-12-23-reserve-batch.md §3-3 · 결정 D1~D11).
 * import 는 `rules.nameKey` **하나**(사본 금지 — 예약 쪽 이름 비교가 `markNameMatches`·`reservedViaOf` 와 한 규칙이어야 함).
 * DB·시트 호출 없음 — 화면·서버·Node 시험이 같이 씁니다.
 *
 * ── 묶는 뜻(D1 — 사용자 결정) ──
 *   "한 번에 누른 것"이 **아니라** "지금 업체명·출고일이 같은 것". 그래서 **저장하는 값이 하나도 없고**(SQL 0)
 *   옛 예약에도 바로 보입니다. 대신 사람이 `✎` 로 한 대의 출고일만 바꾸면 그 기기는 묶음에서 빠집니다.
 *
 * ── ★ 업체명이 빈 예약은 안 묶습니다(D5) ──
 *   영업웹이 건 예약은 업체명이 **선택**이라 '' 일 수 있습니다. '' 끼리 묶으면 **남남인 예약이 한 덩이**가 됩니다.
 *   `dueAttach.reserveExtraOf` 가 예약자가 비었거나 표식 이름이 다르면 업체명·출고일을 빈 글자로 주므로
 *   **거짓말 방지(D6)가 그대로 여기에 걸립니다** — 새 판정을 만들지 말 것.
 */
import { nameKey } from './rules';

/**
 * 출고예상일·업체명을 **묶음으로 한 번에 고칠** 때 한 요청의 최대 대수(D11-ⓒ).
 * 구글 호출 0·잠금 0 이라 예약 걸기·풀기의 10대(`RESERVE_IT_BATCH_MAX`)와 **다른 숫자**입니다
 * (그쪽은 구글 분당 한도 때문). 20대 = Supabase 왕복 최대 40번 — `app/page.tsx maxDuration 60` 안.
 * 예약 쓰기 타입 파일(`types.ts`)을 열지 않으려고 여기 둡니다(설계 §6 조각 4).
 */
export const RESERVE_DUE_BATCH_MAX = 20;

/**
 * 묶는 데 필요한 칸만 — `Asset` 을 그대로 넣어도 됩니다(구조 타입).
 * `reserveDue` 는 서버가 붙여 준 값(`ReserveDueMark`)이고, 여기서는 업체명·출고일 두 칸만 봅니다.
 */
export type ReserveBatchItem = {
  assetId: string;
  category: string;
  reservedBy?: string;
  reserveDue?: { client: string; due: string };
};

/**
 * 열쇠 구분자. 업체명에는 제어문자가 못 들어갑니다(`due.cleanClientName` 의 CONTROL_RE 가 저장 때 막음)
 * → 줄바꿈으로 나누면 열쇠가 모호해질 수 없습니다.
 */
const KEY_SEP = '\n';

const textOf = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * 이 기기가 속한 묶음 열쇠. **'' = 묶지 않음**(칩도 안 보임).
 *
 * ① 예약자가 비면 '' (예약이 아님)
 * ② `reserveDue` 가 없으면 '' (예약자가 있는데도 없으면 서버가 못 붙인 것 — 표식을 못 읽음)
 * ③ `nameKey(업체명)` 이 비면 '' (★ D5 — 업체명 없는 예약은 안 묶음)
 * ④ 그 밖 `업체명열쇠 + '\n' + 출고일`  (출고일은 'YYYY-MM-DD' 또는 '' — **둘 다 비면 같음**, D7)
 *
 * 업체명 비교는 `nameKey`(NFC → 공백 전부 제거 → 소문자)라 `OO 상사` = `OO상사` = `oo상사`.
 * 전각(`ＯＯ상사`)·괄호 안 글자(`OO상사(2층)`)는 **다른 묶음**입니다(§3-3 — 일부러).
 */
export function batchKeyOf(item: ReserveBatchItem | null | undefined): string {
  if (!item) return '';
  if (!textOf(item.reservedBy).trim()) return '';
  const d = item.reserveDue;
  if (!d) return '';
  const client = nameKey(textOf(d.client));
  if (!client) return '';
  return `${client}${KEY_SEP}${textOf(d.due).trim()}`;
}

/**
 * 묶음마다 대수 — 화면이 줄마다 `has/get` 한 번으로 보게(목록을 다시 돌지 않게).
 * **전체 목록으로 세세요**(거른 목록이 아니라) — 거르기를 걸어도 숫자가 안 바뀌어야 합니다(§4-3).
 * `Record` 가 아니라 `Map` 인 까닭: 열쇠 재료가 **사람이 적은 업체명**이라 `__proto__` 같은 글자가 와도 안전해야 합니다.
 */
export function countReserveBatches(items: readonly ReserveBatchItem[]): Map<string, number> {
  const sizes = new Map<string, number>();
  for (const it of items) {
    const key = batchKeyOf(it);
    if (!key) continue;
    sizes.set(key, (sizes.get(key) ?? 0) + 1);
  }
  return sizes;
}

/** 그 묶음에 든 기기(받은 차례 그대로). 열쇠가 ''이면 빈 목록 — 묶지 않는 줄이 통째로 골라지지 않게 */
export function pickReserveBatch<T extends ReserveBatchItem>(items: readonly T[], key: string): T[] {
  if (!key) return [];
  return items.filter((it) => batchKeyOf(it) === key);
}

/** 한 묶음을 화면 글로 쓸 재료(D12~D15) — 문장은 화면이 만듭니다 */
export type ReserveBatchLabel = {
  /** 보여 줄 업체명 — **첫 줄에 적힌 글자 그대로**(열쇠가 아님). 묶음이 비면 '' */
  client: string;
  /** 출고일 'YYYY-MM-DD' 또는 '' (''면 화면에 `출고일 없음`) */
  due: string;
  /** 묶음 대수 */
  count: number;
  /**
   * 예약자 이름(보이는 글자) — `nameKey` 로 같은 사람을 솎은 뒤 나온 차례.
   * 예약자는 열쇠에 **안 넣으므로**(D8) 둘 이상일 수 있습니다 → 화면이 `예약자 2명 (홍길동 · 김철수)` 로 알림.
   */
  reservers: string[];
};

/**
 * 한 묶음(= `pickReserveBatch` 결과)의 화면 글 재료.
 * **같은 묶음만 넣으세요** — 섞어 넣으면 업체명·출고일은 첫 줄 값이 됩니다.
 */
export function batchLabelOf(items: readonly ReserveBatchItem[]): ReserveBatchLabel {
  const first = items[0];
  const seen = new Set<string>();
  const reservers: string[] = [];
  for (const it of items) {
    const by = textOf(it.reservedBy).trim();
    if (!by) continue;
    const k = nameKey(by);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    reservers.push(by);
  }
  return {
    client: textOf(first?.reserveDue?.client).trim(),
    due: textOf(first?.reserveDue?.due).trim(),
    count: items.length,
    reservers,
  };
}
