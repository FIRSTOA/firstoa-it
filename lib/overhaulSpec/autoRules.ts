/**
 * 오버홀 사양 — CMD 자동 처리 판정(순수 — Node 로 바로 시험 가능, 실행 import 는 `./mac` 하나뿐).
 * 설계 docs/tasks/2026-12-18-overhaul-auto-collect.md §4·§5. 화면·서버가 **같은 함수**를 씀(사본 금지).
 *
 * 하는 일
 *  · decideAuto — 기록이 만들어진 기기 하나를 "IT재고 사양(B)을 자동으로 넣을까 / 보류할까" 가름.
 *  · diffOverhaulFields / diffOverhaulValues — 같은 날 다시 올라온 사양에서 바뀐 칸(값까지 / 이름만). 둘은 같은 DIFF_FIELDS 한 목록.
 *  · carryHumanFields — 사람이 적은 칸(작업자·POWER·케이스)은 새 기록이 비었으면 앞 기록 것을 이어받음.
 *  · autoHoldText — 보류 이유 코드 → 쉬운 말 한 줄(화면·검은 창이 같이 씀).
 * 여기서 시트·DB 를 읽거나 쓰지 않음 — 입력은 부른 쪽이 이미 읽은 값.
 */
import type { MacMatch } from './mac';

/** 자동 처리가 보류로 돌리는 이유(OverhaulInboxProblem 의 일부 — config.ts 에 같은 글자로 있음) */
export type AutoHoldReason =
  | 'stock_read_failed'
  | 'not_pc'
  | 'not_in_stock'
  | 'dup_asset'
  | 'mac_other'
  | 'mac_many'
  | 'serial_different'
  | 'auto_limit'
  | 'sheet_quota';

export type AutoDecision =
  | { kind: 'apply' }
  /** 남의 기기 — 자동 처리에 아예 안 들어감(기록만, 시트·IT재고 0) */
  | { kind: 'foreign' }
  | { kind: 'hold'; reason: AutoHoldReason };

export type AutoInput = {
  /** 남의 기기(device_owner='foreign') */
  foreign: boolean;
  /** IT재고 5탭 중 **하나라도** 못 읽음(inv.failed 가 비어 있지 않음) — 없음으로 보지 않음 */
  stockReadFailed: boolean;
  /** IT재고 노트북·데스크탑 탭에서 그 번호가 몇 줄인가(OverhaulInventory.pcKeyCount) */
  pcCount: number;
  /** 다른 탭(모니터 등)에 같은 번호가 있음 */
  inOtherTab: boolean;
  /** MAC 판정 */
  mac: MacMatch;
  /** 시리얼이 IT재고와 다름(judge.checkSerial 의 blocksStock) */
  serialBlocks: boolean;
  /** 사람이 "이 번호가 맞아요"로 MAC 보류를 넘김(화면 [이 번호로 저장]만) */
  confirmMac?: boolean;
  /**
   * 사람이 "시리얼이 달라도 이 기기가 맞아요"로 시리얼 보류를 넘김(2026-12-18 확인 창만).
   * **confirmMac 과 따로** — 합치면 MAC 확인이 시리얼까지 통과시킵니다(D7). 창구(CMD 자동)는 스스로 못 켬.
   */
  confirmSerial?: boolean;
};

/**
 * 판정 순서(설계 §4-3) — 위에서부터 첫 번째로 걸린 것:
 *  남의 기기 → 탭 못 읽음 → 다른 탭에 있음 → IT재고에 없음 → 두 줄 이상 → MAC 이 다른 기기/여럿 → 시리얼 다름 → 넣기.
 * **번호가 노트북·데스크탑 탭에 딱 한 줄**이고 다른 탭에 없을 때만 넣기로 감.
 */
export function decideAuto(i: AutoInput): AutoDecision {
  if (i.foreign) return { kind: 'foreign' };
  if (i.stockReadFailed) return { kind: 'hold', reason: 'stock_read_failed' };
  if (i.inOtherTab) return { kind: 'hold', reason: 'not_pc' };
  if (i.pcCount <= 0) return { kind: 'hold', reason: 'not_in_stock' };
  if (i.pcCount >= 2) return { kind: 'hold', reason: 'dup_asset' };
  if (!i.confirmMac) {
    if (i.mac.kind === 'many') return { kind: 'hold', reason: 'mac_many' };
    if (i.mac.kind === 'other') return { kind: 'hold', reason: 'mac_other' };
  }
  if (i.serialBlocks && !i.confirmSerial) return { kind: 'hold', reason: 'serial_different' };
  return { kind: 'apply' };
}

/** 보류 이유 → 쉬운 말(화면·검은 창 공용 — 자산번호·MAC 값은 안 넣음) */
export function autoHoldText(reason: string): string {
  switch (reason) {
    case 'dup_asset':
      return 'IT재고에 같은 번호가 2줄 이상이에요 — IT 재고 상세의 🔢 자산번호 바꾸기로 먼저 정리해 주세요';
    case 'not_in_stock':
      return 'IT재고에 없는 번호예요 — 기록만 해 두고 IT재고는 안 바꿨어요';
    case 'not_pc':
      return '노트북·데스크탑이 아닌 탭에 있는 번호예요 — IT재고는 안 바꿨어요';
    case 'mac_other':
      return '번호와 MAC 이 서로 다른 기기를 가리켜요 — 번호가 맞는지 보고 골라 주세요';
    case 'mac_many':
      return 'MAC 이 여러 기기를 가리켜요(도킹·USB 랜을 돌려 쓰나요?) — 번호를 확인해 주세요';
    case 'serial_different':
      return '시리얼이 IT재고와 달라요 — 번호가 맞는지 확인해 주세요';
    case 'auto_limit':
      return '한 번에 자동으로 넣는 대수를 넘었어요 — 아래에서 [이 번호로 저장]을 눌러 주세요';
    case 'sheet_quota':
      return '구글시트가 바쁘거나 못 써서 안 넣었어요 — 잠시 뒤 [이 번호로 저장]을 눌러 주세요';
    case 'stock_read_failed':
      return 'IT재고를 못 읽었어요 — 잠시 뒤 [이 번호로 저장]을 눌러 주세요';
    default:
      return '';
  }
}

/** 보류 중 "기록은 만들어졌고 IT재고만 못 넣은" 이유(위치 칸을 보여 줄 수 있는 줄) */
export const AUTO_HOLD_REASONS: readonly AutoHoldReason[] = [
  'stock_read_failed',
  'not_pc',
  'not_in_stock',
  'dup_asset',
  'mac_other',
  'mac_many',
  'serial_different',
  'auto_limit',
  'sheet_quota',
];

export function isAutoHoldReason(v: string): v is AutoHoldReason {
  return (AUTO_HOLD_REASONS as readonly string[]).includes(v);
}

// ───────── 같은 날 다시 올라옴(§5) ─────────

/**
 * 사양에서 "바뀌었다"고 말할 칸(이름·차례 — 여기 한 곳). 2026-12-18 부터 **값까지 담는** diffOverhaulFields 도 이 목록을 씁니다.
 * 이 목록을 고치면 CMD 취소 이유 글자(replacedReasonText)도 같이 바뀝니다 — 함부로 늘리지 말 것.
 */
export const DIFF_FIELDS: readonly { key: string; label: string }[] = [
  { key: 'os', label: 'OS' },
  { key: 'cpu', label: 'CPU' },
  { key: 'board', label: '메인보드' },
  { key: 'memory', label: '메모리' },
  { key: 'gpu', label: '그래픽' },
  { key: 'ssd', label: 'SSD' },
  { key: 'hdd', label: 'HDD' },
  { key: 'serial_raw', label: '시리얼' },
  { key: 'mac_address', label: 'MAC' },
];

/** 앞 기록 → 새 기록에서 다른 칸 — **값까지**(2026-12-18 "바뀐 것" 상자 ② 묶음). 차례·판정은 아래 diffOverhaulValues 와 **같은 한 곳** */
export type OverhaulFieldDiff = { key: string; label: string; before: string; after: string };

export function diffOverhaulFields(before: Record<string, unknown>, after: Record<string, unknown>): OverhaulFieldDiff[] {
  const out: OverhaulFieldDiff[] = [];
  for (const f of DIFF_FIELDS) {
    const a = String(before[f.key] ?? '').trim();
    const b = String(after[f.key] ?? '').trim();
    if (a !== b) out.push({ key: f.key, label: f.label, before: a, after: b });
  }
  return out;
}

/**
 * 앞 기록 → 새 기록에서 다른 칸의 **이름**(없으면 []). 값·원문은 이유 글에 안 넣음.
 * 2026-12-18 부터 위 diffOverhaulFields 위에 얹음 — **결과 글자는 그대로**(CMD 취소 이유 void_reason 이 이 글자를 씀).
 */
export function diffOverhaulValues(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  return diffOverhaulFields(before, after).map((f) => f.label);
}

/** 앞 기록을 취소하면서 남기는 이유(void_reason, 200자) — `CMD 새 사양 — 메모리 · SSD 바뀜` */
export function replacedReasonText(changed: readonly string[]): string {
  const body = changed.length ? `${changed.join(' · ')} 바뀜` : '같은 날 다시 받음(바뀐 칸 없음)';
  return `CMD 새 사양 — ${body}`.slice(0, 200);
}

/** 사람이 적는 칸 — 새 기록이 비었을 때 앞 기록 것을 이어받음(작업자·POWER·케이스). 원문에서 읽는 칸은 새 값 */
const CARRY_FIELDS = ['worker', 'power', 'case_name'] as const;

export function carryHumanFields(
  prev: Partial<Record<(typeof CARRY_FIELDS)[number], string>>,
  next: Partial<Record<(typeof CARRY_FIELDS)[number], string>>,
): Partial<Record<(typeof CARRY_FIELDS)[number], string>> {
  const out: Partial<Record<(typeof CARRY_FIELDS)[number], string>> = {};
  for (const k of CARRY_FIELDS) {
    const n = String(next[k] ?? '');
    const p = String(prev[k] ?? '');
    if (!n && p) out[k] = p;
  }
  return out;
}
