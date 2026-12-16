/**
 * 반출 보고 ③ IT재고 회수 입고 — 순수 규칙(브라우저·서버·Node 시험 같이). 실행 import 는 같은 폴더 순수 파일만(config·matchRules·serialKey) + 타입.
 * 설계 docs/tasks/2026-12-01-withdrawal-go-live-stock.md — 맨 위 "사용자 답"(재고 위치) → S4·S7·S8·S9·S11, §4 연동 규칙 B.
 *
 * - 재고 위치(사용자 답): 데스크탑·노트북 = 칩 '오버홀대기'·'수리대기'만(정상 기본 오버홀대기, 고장·파손 기본 수리대기).
 *   모니터 = 정상이면 사람이 적은 선반 위치 필수(기본값 없음), 고장·파손은 기본 '수리대기'(글로 바꿀 수 있음).
 *   공통(S4): 앞뒤 공백 뗌, 1~30자, 줄바꿈·제어 문자 금지, '임대중' 금지. `재고 안 바꿈`(want=false)이면 검사 안 함.
 * - 찾기(S7): 자산번호 → S/N 같음 → serialKey(5글자 이상). 같은 번호가 여러 탭이면 기기 품목 탭. 그 품목 탭을 못 읽었으면 error(not_found 아님).
 * - 판정(S8): 줄 자산번호 빔 no_asset_id · 다름 conflict · 이미 목표 위치 + 같은 꼬리 applied(안 씀) · 지금 위치가 허용 넷 밖이면 skipped.
 * - 꼬리(S9·S11): 'yy.mm.dd 업체명 회수'(회수일 기준, 업체명의 `/`·`*` 뺌, 상태 글자 없음).
 */
import {
  SERIAL_KEY_MIN_LENGTH,
  WITHDRAWAL_STOCK_FORBIDDEN,
  WITHDRAWAL_STOCK_LOCATION_CHIPS,
  WITHDRAWAL_STOCK_LOCATION_MAX,
  WITHDRAWAL_STOCK_REPLACEABLE,
} from './config';
import { normalizeAssetId } from './matchRules';
import { sameSerialExact, serialKey } from './serialKey';
import type { WithdrawalCategory, WithdrawalCondition } from './types';

// ── 재고 위치 ────────────────────────────────────────────────

/** 데스크탑·노트북인지(위치 = 칩 둘만) */
export function isPcCategory(category: string): boolean {
  return category === '데스크탑' || category === '노트북';
}

/** 저장된 기기의 상태(옛 보고는 condition 이 없음 → broken 으로) — confirmMatch.unitCondition 과 같은 규칙 */
export function conditionOf(u: { condition?: WithdrawalCondition | null; broken?: boolean }): WithdrawalCondition {
  if (u.condition === '정상' || u.condition === '고장' || u.condition === '파손') return u.condition;
  return u.broken ? '고장' : '정상';
}

/** 상태로 정한 기본 위치 — PC 정상 '오버홀대기', 고장·파손 '수리대기'(모니터도). **모니터 정상 = ''**(사람이 선반 위치를 적어야 함) */
export function defaultStockLocation(category: WithdrawalCategory | string, condition: WithdrawalCondition): string {
  const broken = condition !== '정상';
  if (isPcCategory(category)) return broken ? '수리대기' : '오버홀대기';
  return broken ? '수리대기' : '';
}

/**
 * 선반 꼴(A1·L3·M2 등 — lib/inventory/status.ts 모니터가 '상품화완료'로 보는 모양과 같게: A~F·L·M·N).
 * K 는 파손·스크래치 자리라 아님(2026-12-09), I 도 아님(2026-12-16 사용자 "I열은 아예 빼줘") — status.ts isNonStockShelf 와 같은 뜻.
 * 화면 안내용(사용자 답: 모니터에선 안내 안 띄움). status.ts 를 바꾸면 이것도 같이.
 */
export function isShelfLikeLocation(v: string): boolean {
  return /^[A-FLMN]\d+$/i.test(String(v ?? '').trim());
}

// 줄바꿈·탭·제어 문자·줄/문단 구분 문자
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

export const STOCK_LOCATION_REQUIRED_MESSAGE = "모니터 재고 위치를 적어 주세요(예: A1) — 재고를 안 바꾸려면 '재고 안 바꿈'을 골라 주세요";

/**
 * 재고 위치 검사(S4 + 사용자 답) — 서버(보내기·🔁 위치 넣기·재고 실행)와 화면이 같이 씀. 화면 값을 그대로 쓰지 말고 이 결과(location)를 쓸 것.
 * - want = false(`재고 안 바꿈`): 검사 안 함, location ''(쓰지 않음)
 * - 빈 값: 상태 기본값(defaultStockLocation). 모니터 정상은 기본값이 없어 거절(needLocation)
 * - 데스크탑·노트북: '오버홀대기'·'수리대기' 밖이면 거절
 * - 공통: 30자 넘음·줄바꿈/제어 문자·'임대중'(띄어쓰기 빼고 들어 있으면) 거절
 * error 문구엔 기기 번호가 없음(부르는 쪽이 "n번 기기: " 를 붙임).
 */
export function checkStockLocation(
  category: WithdrawalCategory | string,
  condition: WithdrawalCondition,
  raw: unknown,
  want: boolean,
): { ok: true; location: string } | { ok: false; error: string; needLocation?: true } {
  if (!want) return { ok: true, location: '' };
  if (raw !== undefined && raw !== null && typeof raw !== 'string') return { ok: false, error: '재고 위치가 이상해요 — 다시 골라 주세요' };
  const s = String(raw ?? '').trim();
  if (!s) {
    const d = defaultStockLocation(category, condition);
    if (!d) return { ok: false, error: STOCK_LOCATION_REQUIRED_MESSAGE, needLocation: true };
    return { ok: true, location: d };
  }
  if (CONTROL_RE.test(s)) return { ok: false, error: '재고 위치에 줄바꿈·특수 문자는 넣을 수 없어요' };
  if (s.length > WITHDRAWAL_STOCK_LOCATION_MAX) return { ok: false, error: `재고 위치는 ${WITHDRAWAL_STOCK_LOCATION_MAX}자까지예요` };
  const compact = s.replace(/\s+/g, '');
  if (WITHDRAWAL_STOCK_FORBIDDEN.some((f) => compact.includes(f))) {
    return { ok: false, error: "회수한 기기라 재고 위치를 '임대중'으로 적을 수 없어요" };
  }
  if (isPcCategory(category) && !(WITHDRAWAL_STOCK_LOCATION_CHIPS as readonly string[]).includes(s)) {
    return { ok: false, error: `${category} 재고 위치는 ${WITHDRAWAL_STOCK_LOCATION_CHIPS.join('·')} 중에서 골라 주세요` };
  }
  return { ok: true, location: s };
}

/**
 * 재고에 넣을 때의 목표 위치 — 저장된 units[].stock.location(보낼 때 검사한 값)을 **다시 검사**, 없으면(옛 보고) 그 순간 상태로 기본값.
 * 모니터 정상인데 위치 없음 = need_location(시트 안 씀 → 상세에서 위치를 적고 🔁).
 */
export function resolveStockTarget(u: {
  category: WithdrawalCategory | string;
  condition?: WithdrawalCondition | null;
  broken?: boolean;
  stock?: { want?: boolean; location?: string } | null;
}): { ok: true; location: string } | { ok: false; reason: 'need_location' | 'error'; message: string } {
  const condition = conditionOf(u);
  const stored = typeof u.stock?.location === 'string' ? u.stock.location : '';
  const c = checkStockLocation(u.category, condition, stored, true);
  if (c.ok) return c;
  if (c.needLocation) {
    return { ok: false, reason: 'need_location', message: '모니터 위치가 없어요 — 위치(예: A1)를 적고 🔁 재고 다시 넣기를 눌러 주세요.' };
  }
  return { ok: false, reason: 'error', message: `저장된 재고 위치를 쓸 수 없어요(${c.error}) — 위치를 다시 적고 🔁 재고 다시 넣기를 눌러 주세요.` };
}

// ── 비고 꼬리(S9·S11) ─────────────────────────────────────────

/** 'YYYY-MM-DD' → 'yy.mm.dd'(모양이 다르면 '') */
export function shortYmd(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd ?? '').trim());
  return m ? `${m[1].slice(2)}.${m[2]}.${m[3]}` : '';
}

/** 꼬리에 넣는 업체명 — `/`(비고 나눔)·`*`(`/*` 악성 표시) 빼고, 제어 문자·겹친 공백 정리 */
export function tailCompany(company: string): string {
  return String(company ?? '')
    .replace(/[/*]/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 비고 꼬리 'yy.mm.dd 업체명 회수'(회수일 기준). 상태(고장·파손) 글자는 넣지 않음(S11 — 모니터는 비고의 '파손'으로 상태가 바뀜) */
export function stockTail(reportDate: string, company: string): string {
  return [shortYmd(reportDate), tailCompany(company), '회수'].filter(Boolean).join(' ');
}

/** 비고에 이미 그 꼬리가 있는지(앞뒤 공백 무시, 글자 포함) */
export function historyHasTail(history: string, tail: string): boolean {
  return Boolean(tail) && String(history ?? '').includes(tail);
}

const SEG_DATE_RE = /^(\d{2}\.\d{2}\.\d{2})(?:\s|$)/;

/**
 * 회수 뒤 다시 나간 기록(2026-12-09 사용자 "막기"): 비고를 '/' 로 나눈 토막 중 맨 앞이 'yy.mm.dd'(앱이 적는 꼴 — 출고 준비 `yy.mm.dd 업체명`)이고
 * '회수'로 끝나지 않는 토막의 날짜가 **회수일 이상**이면 그 날짜(가장 늦은 것), 없으면 ''.
 * 회수일 = 꼬리(stockTail) 맨 앞 날짜 — 꼬리에 날짜가 없으면 ''(판정 안 함). 같은 날 출고도 다시 나간 것으로 봄(안 바꾸는 쪽이 안전 — 사람이 확인).
 */
export function reshippedAfterRecovery(history: string, tail: string): string {
  const rec = SEG_DATE_RE.exec(String(tail ?? '').trim())?.[1] ?? '';
  if (!rec) return '';
  let latest = '';
  for (const raw of String(history ?? '').split('/')) {
    const seg = raw.trim();
    if (!seg || /회수$/.test(seg)) continue;
    const d = SEG_DATE_RE.exec(seg)?.[1];
    if (d && d >= rec && d > latest) latest = d;
  }
  return latest;
}

/** 비고 끝에 ' / 꼬리'(비고가 비면 꼬리만) */
export function appendTail(history: string, tail: string): string {
  return [String(history ?? '').trim(), tail].filter(Boolean).join(' / ');
}

/**
 * 비고의 옛 꼬리 토막을 새 꼬리로 바꿈(보낸 보고 취소 → 다시 쓰기, 설계 2026-12-02-withdrawal-edit-sent V14·C6).
 * 토막 = '/' 로 나눈 조각(앞뒤 공백 뗀 글자). **문자열 위치로만 치환**(split/join 재조립 금지 — 사람이 쓴 `a/b` 모양·공백 유지).
 * - kind 'replaced' : 옛 토막 1개 → 그 토막만 새 꼬리로(앞뒤 공백 유지)
 * - kind 'removed'  : 옛 토막 1개 + 새 꼬리가 이미 있음 → 옛 토막과 이웃 구분 '/' 하나만 뺌
 * - kind 'appended' : 옛 토막 0개 + 새 꼬리 없음 → 지금처럼 끝에 ' / 새 꼬리'
 * - kind 'unchanged': 옛 토막 0개 + 새 꼬리 이미 있음(또는 옛·새가 같거나 옛이 빔 → 지금 규칙) → 그대로
 * - kind 'ambiguous': 옛 토막 2개 이상 → 안 씀(부르는 쪽이 issue)
 */
export type TailReplace = { kind: 'replaced' | 'removed' | 'appended' | 'unchanged' | 'ambiguous'; history: string; oldCount: number };

export function replaceTailInHistory(history: string, oldTail: string, newTail: string): TailReplace {
  const h = String(history ?? '');
  const hasNew = historyHasTail(h, newTail);
  const plain = (): TailReplace => (hasNew ? { kind: 'unchanged', history: h, oldCount: 0 } : { kind: 'appended', history: appendTail(h, newTail), oldCount: 0 });
  const ot = String(oldTail ?? '').trim();
  if (!ot || ot === String(newTail ?? '').trim()) return plain();

  // 토막 위치(앞뒤 공백 뗀 [s, e)) — 원문 글자는 안 건드림
  const segs: { s: number; e: number; raw: number; slashBefore: number }[] = [];
  let start = 0;
  let slashBefore = -1;
  for (let i = 0; i <= h.length; i++) {
    if (i === h.length || h[i] === '/') {
      let s = start;
      let e = i;
      while (s < e && /\s/.test(h[s])) s++;
      while (e > s && /\s/.test(h[e - 1])) e--;
      segs.push({ s, e, raw: start, slashBefore });
      slashBefore = i;
      start = i + 1;
    }
  }
  const hits = segs.map((g, idx) => (h.slice(g.s, g.e) === ot ? idx : -1)).filter((i) => i >= 0);
  if (hits.length === 0) return plain();
  if (hits.length > 1) return { kind: 'ambiguous', history: h, oldCount: hits.length };
  const idx = hits[0];
  const g = segs[idx];
  if (!hasNew) return { kind: 'replaced', history: h.slice(0, g.s) + newTail + h.slice(g.e), oldCount: 1 };
  // 새 꼬리가 이미 다른 토막에 있음 → 옛 토막과 이웃 '/' 하나만 뺌
  if (idx < segs.length - 1) {
    const next = segs[idx + 1];
    return { kind: 'removed', history: h.slice(0, g.s) + h.slice(next.s), oldCount: 1 };
  }
  if (g.slashBefore >= 0) {
    let p = g.slashBefore;
    while (p > 0 && /\s/.test(h[p - 1])) p--;
    return { kind: 'removed', history: h.slice(0, p) + h.slice(g.e), oldCount: 1 };
  }
  return { kind: 'removed', history: h.slice(0, g.s) + h.slice(g.e), oldCount: 1 };
}

/** 자산 이력 메모(S9) — "반출 보고 — OO상사 회수(고장)". 시트에는 안 씀(이력 표만) */
export function stockMovementMemo(company: string, condition: WithdrawalCondition): string {
  const name = String(company ?? '').trim() || '업체 미입력';
  return `반출 보고 — ${name} 회수${condition !== '정상' ? `(${condition})` : ''}`;
}

// ── 찾기(S7) ──────────────────────────────────────────────────

/** IT재고 줄에서 필요한 칸만(lib/types Asset 의 일부 — 이 파일이 lib/types 를 안 끌어오게) */
export type StockSheetRow = { assetId: string; category: string; location: string; history: string; serialNo: string };

export type StockFind<R extends StockSheetRow> =
  | { state: 'found'; row: R; by: 'assetId' | 'serial' | 'serialKey' }
  | { state: 'not_found'; message: string }
  | { state: 'error'; message: string };

const tabsLabel = (tabs: readonly string[]) => [...new Set(tabs)].join('·');

/**
 * 기기 하나를 IT재고 줄에서 찾음 — listAllAssets 로 한 번 읽은 rows·failedTabs(못 읽은 탭 이름)만 씀(시트 안 읽음).
 * 순서: 자산번호(대소문자 무시) → S/N 같음(대소문자·앞뒤 공백만 무시) → serialKey(5글자 이상). 앞 단계에서 맞으면 거기서 멈춤.
 * 맞은 줄이 여럿이면: 기기 품목 탭 줄이 하나면 그것, 품목 탭에 여럿이면 error(시트 정리 필요), 품목 탭에 없고 다른 탭에 하나면 그것(못 읽은 탭이 있으면 error).
 * 기기 품목 탭을 못 읽었으면 error. 못 찾았는데 못 읽은 탭이 있으면 error(없는지 모름 — not_found 아님).
 */
export function findStockRow<R extends StockSheetRow>(
  unit: { category: string; assetId: string; serial: string },
  rows: readonly R[],
  failedTabs: readonly string[],
): StockFind<R> {
  if (failedTabs.includes(unit.category)) {
    return { state: 'error', message: `IT재고 시트의 ${unit.category} 탭을 못 읽었어요 — 잠시 뒤 🔁 재고 다시 넣기를 눌러 주세요.` };
  }
  const a = normalizeAssetId(unit.assetId);
  const s = String(unit.serial ?? '').trim();
  const sk = serialKey(s);
  if (!a && !s) return { state: 'not_found', message: '자산번호·S/N 이 없어 IT재고에서 찾지 못했어요.' };

  const stages: { by: 'assetId' | 'serial' | 'serialKey'; hits: () => R[] }[] = [];
  if (a) stages.push({ by: 'assetId', hits: () => rows.filter((r) => normalizeAssetId(r.assetId) === a) });
  if (s) stages.push({ by: 'serial', hits: () => rows.filter((r) => sameSerialExact(r.serialNo, s)) });
  if (sk.length >= SERIAL_KEY_MIN_LENGTH) stages.push({ by: 'serialKey', hits: () => rows.filter((r) => serialKey(r.serialNo) === sk) });

  for (const stage of stages) {
    const hits = stage.hits();
    if (!hits.length) continue;
    const what = stage.by === 'assetId' ? '자산번호' : 'S/N';
    const own = hits.filter((r) => r.category === unit.category);
    if (own.length === 1) return { state: 'found', row: own[0], by: stage.by };
    if (own.length > 1) {
      return { state: 'error', message: `IT재고 ${unit.category} 탭에 같은 ${what} 줄이 ${own.length}개 있어요 — 시트에서 정리한 뒤 🔁 재고 다시 넣기를 눌러 주세요.` };
    }
    if (failedTabs.length) {
      return {
        state: 'error',
        message: `IT재고 시트의 ${tabsLabel(failedTabs)} 탭을 못 읽어 어느 줄인지 확실하지 않아요 — 잠시 뒤 🔁 재고 다시 넣기를 눌러 주세요.`,
      };
    }
    if (hits.length === 1) return { state: 'found', row: hits[0], by: stage.by };
    return {
      state: 'error',
      message: `IT재고 ${tabsLabel(hits.map((r) => r.category))} 탭에 같은 ${what} 줄이 ${hits.length}개 있어요 — 시트에서 정리한 뒤 🔁 재고 다시 넣기를 눌러 주세요.`,
    };
  }
  if (failedTabs.length) {
    return {
      state: 'error',
      message: `IT재고 시트의 ${tabsLabel(failedTabs)} 탭을 못 읽어 IT재고에 있는지 몰라요 — 잠시 뒤 🔁 재고 다시 넣기를 눌러 주세요.`,
    };
  }
  return { state: 'not_found', message: 'IT재고에 없는 기기예요 — 번호를 확인하거나 📦 입고 대장으로 넘겨 주세요.' };
}

// ── 판정(S8) ──────────────────────────────────────────────────

export type StockJudge =
  /** 씀 — location·history 가 새 값(바뀐 칸만 쓰는 건 updateAssetInSheet 가 함) */
  | { result: 'write'; location: string; history: string; locationChanges: boolean; historyChanges: boolean }
  /** 이미 목표 위치 + 같은 꼬리 — 안 씀, 넣은 것으로 셈 */
  | { result: 'applied' }
  /**
   * oldTailLeft: 꼬리 바꿔 쓰기 중이었는데 위치 가드로 안 써서 옛 꼬리가 남아 있음(C7) — 값은 옛 꼬리 글자
   * reshipped: 지금 '임대중'이고 비고에 회수일 이후 출고 기록이 있음 — 그 날짜(yy.mm.dd)
   */
  | { result: 'skipped'; currentLocation: string; oldTailLeft?: string; reshipped?: string }
  | { result: 'no_asset_id' }
  | { result: 'conflict'; sheetAssetId: string }
  /** 꼬리 바꿔 쓰기 — 비고에 옛 꼬리 토막이 2개 이상이라 안 씀(C6) */
  | { result: 'ambiguous_tail'; count: number };

export type JudgeOpts = { replaceTail?: { oldTail: string } };

/**
 * 찾은 줄로 판정(S8) — 위에서부터:
 * ① 줄 자산번호 빔 → no_asset_id(앱은 자산번호 칸을 못 씀) ② 보고 자산번호가 있고 줄 자산번호와 다름 → conflict
 * ②' 지금 위치 '임대중' && 비고에 회수일 이후 출고 기록(reshippedAfterRecovery) → skipped + reshipped(다시 나간 기기를 오버홀대기로 되돌리지 않음 — 2026-12-09)
 * ③ 지금 위치 = 목표 && 비고에 같은 꼬리 → applied(안 씀 — 예전 실행이 쓰고 기록만 못 했을 때도 두 번 안 씀)
 * ④ 지금 위치 ≠ 목표 && 지금 위치가 허용 넷(임대중·빈 칸·오버홀대기·수리대기) 밖 → skipped(사람이 적은 목표여도 — 가드는 시트의 지금 위치를 봄)
 * ⑤ 그 밖 → write(위치 = 목표, 비고 = 꼬리가 없을 때만 ' / 꼬리')
 */
export function judgeStockRow(unit: { assetId: string }, row: StockSheetRow, target: string, tail: string, opts?: JudgeOpts): StockJudge {
  const rowId = String(row.assetId ?? '').trim();
  if (!rowId) return { result: 'no_asset_id' };
  const ua = normalizeAssetId(unit.assetId);
  if (ua && normalizeAssetId(rowId) !== ua) return { result: 'conflict', sheetAssetId: rowId };
  const cur = String(row.location ?? '').trim();
  const oldTail = String(opts?.replaceTail?.oldTail ?? '').trim();
  if (cur === '임대중') {
    const reshipped = reshippedAfterRecovery(row.history, tail);
    if (reshipped) {
      // 꼬리 바꿔 쓰기 중이면 옛 꼬리가 남는다는 안내(C7)도 같이
      const left = oldTail && oldTail !== tail.trim() && replaceTailInHistory(row.history, oldTail, tail).oldCount > 0;
      return { result: 'skipped', currentLocation: cur, reshipped, ...(left ? { oldTailLeft: oldTail } : {}) };
    }
  }
  const hasTail = historyHasTail(row.history, tail);
  if (oldTail && oldTail !== tail.trim()) {
    // 꼬리 바꿔 쓰기(V14) — 위치 판정은 아래와 같은 순서·같은 규칙, 비고만 replaceTailInHistory
    const r = replaceTailInHistory(row.history, oldTail, tail);
    if (cur === target && hasTail && r.kind === 'unchanged') return { result: 'applied' };
    if (cur !== target && !WITHDRAWAL_STOCK_REPLACEABLE.includes(cur)) {
      return { result: 'skipped', currentLocation: cur, ...(r.oldCount > 0 ? { oldTailLeft: oldTail } : {}) };
    }
    if (r.kind === 'ambiguous') return { result: 'ambiguous_tail', count: r.oldCount };
    return {
      result: 'write',
      location: target,
      history: r.history,
      locationChanges: cur !== target,
      historyChanges: r.history !== String(row.history ?? ''),
    };
  }
  if (cur === target && hasTail) return { result: 'applied' };
  if (cur !== target && !WITHDRAWAL_STOCK_REPLACEABLE.includes(cur)) return { result: 'skipped', currentLocation: cur };
  return {
    result: 'write',
    location: target,
    history: hasTail ? row.history : appendTail(row.history, tail),
    locationChanges: cur !== target,
    historyChanges: !hasTail,
  };
}

/** 결과 문구(쉬운 말) — 실행 결과(stock_issues)·미리 보기 줄이 같이 씀 */
export function skippedMessage(currentLocation: string, preview = false, oldTailLeft?: string): string {
  const base = preview
    ? `지금 위치가 ${currentLocation} 라 안 바꿀 거예요(이미 선반·판매 등 — 바꾸려면 IT 재고 화면에서 직접).`
    : `지금 위치가 ${currentLocation} 라 안 바꿨어요(이미 선반·판매 등 — 바꾸려면 IT 재고 화면에서 직접).`;
  return oldTailLeft ? `${base} 비고에 옛 꼬리(${oldTailLeft})가 남아 있음 — 직접 정리해 주세요.` : base;
}
/** 회수 뒤 다시 나간 기기(reshipped) — 위치·비고 안 씀. sameDay = 출고 기록이 회수일과 같은 날 */
export function reshippedMessage(date: string, sameDay = false, oldTailLeft?: string): string {
  const when = sameDay ? `회수한 날 출고 기록(${date})` : `회수 뒤 출고 기록(${date})`;
  const base = `지금 임대중이고 비고에 ${when}이 있어 다시 나간 기기로 보고 안 바꿨어요 — 창고에 있으면 IT 재고 화면에서 직접 바꿔 주세요.`;
  return oldTailLeft ? `${base} 비고에 옛 꼬리(${oldTailLeft})가 남아 있음 — 직접 정리해 주세요.` : base;
}
export function ambiguousTailMessage(count: number): string {
  return `비고에 같은 옛 회수 기록이 ${count}번 들어 있어 안 썼어요 — IT 재고 화면에서 직접 정리해 주세요.`;
}
export const NO_ASSET_ID_MESSAGE = 'S/N 으로 찾은 IT재고 줄에 자산번호가 비어 있어 안 썼어요 — IT재고 시트에 자산번호를 먼저 적어 주세요.';
export function conflictMessage(sheetAssetId: string): string {
  return `IT재고 줄의 자산번호(${sheetAssetId})가 보고 자산번호와 달라 안 썼어요 — 번호를 확인해 주세요.`;
}
