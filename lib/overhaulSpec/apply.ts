import 'server-only';
/**
 * 오버홀 사양 → IT재고 노트북·데스크탑 B(사양)·J(위치) 쓰기 — **이 파일 한 곳**(설계 docs/tasks/2026-12-10-spec-paste-overhaul.md V15·V16·V17·V20, §8 B1~B6).
 *
 *  - 스위치 OVERHAUL_STOCK_WRITE = false 면 updateAssetInSheet 호출 0(기기마다 'off').
 *  - 쓰기 = 기기마다 `updateAssetInSheet(줄 자산번호, {...방금 읽은 줄, specLabel?, location?}, 방금 읽은 줄)` **한 번**(B·J 두 칸만 다름 →
 *    함수가 바뀐 칸만·RAW·수식 칸 안 씀·쓰기 직전 그 줄을 다시 읽어 자산번호 확인). lib/inventory/sheets.ts·sheetCellPlan.ts 는 안 고침.
 *    row = 같은 요청에서 listAllAssets 로 방금 읽은 줄(부른 쪽이 넘김 — 이 파일은 시트를 더 읽지 않음, getAssetFromSheets 금지).
 *  - 막는 것(B2·B3·B4 — 화면 값을 믿지 않고 여기서 다시): 노트북·데스크탑 아님 · 지금 위치 판매·폐기 · 시리얼 다름 · 다시 나감(reshipped)
 *    · 위치는 위치 적기 대상(placeCheck.place)일 때만 + judge.checkPlaceLocation(선반 꼴·30자) · 사양은 기록 spec_label 을 조각마다
 *    normalizeSlot 으로 다시 만든 글자가 planSpecEdit 통과일 때만(spec_label '' 이면 안 씀).
 *  - **임대중은 위치(J)만 막고 사양(B)은 씁니다**(2026-12-17 사용자 "임대중인기기도 사양만 넣기 할수있어야해 임대중은 그대로 두고 사양만 적게").
 *    임대 나간 기기를 그 자리에서 오버홀한 경우 — 위치는 `임대중` 그대로 두고 B 한 칸만 바꿉니다(비고·수식 칸은 그대로).
 *    판매·폐기는 예전처럼 둘 다 막고, 시리얼 다름·다시 나감(reshipped)은 임대중이어도 **사양까지** 막습니다(그 기록이 지금 기기와 다를 수 있어서).
 *  - SheetWriteRefused = 그 기기 "안 함 + 이유"(됨으로 안 적음), 429 면 남은 기기 멈춤, 12대 넘으면 3초씩, 남은 시간 30초 미만이면 멈춤.
 *  - 이력(V17): 위치 = '위치 수정'(updateAssetInSheet 가 남김) + `오버홀 사양 — 오버홀 끝 (오버홀 yy.mm.dd · 기준 회수 yy.mm.dd)`,
 *    사양 = specChangeMemoText(…, '오버홀 사양')(app/actions.ts specChangeMemo 와 같은 글자). 기록에 stock_spec_at·placed_location(참고).
 * 로그 = `[overhaul-spec]` + 단계·code·건수만.
 */
import { isSheetWriteRefused, updateAssetInSheet } from '@/lib/inventory/sheets';
import { whatOf } from '@/lib/inventory/assetWhat';
import { logAssetMovement } from '@/lib/inventory/movements';
import { normalizeSlot, planSpecEdit, SPEC_SLOTS } from '@/lib/inventory/specLabel';
import { parseLocationStatus_ } from '@/lib/inventory/status';
import type { Asset } from '@/lib/types';
import {
  OVERHAUL_LOG_TAG,
  OVERHAUL_STOCK_MAX_DEVICES,
  OVERHAUL_STOCK_PAUSE_AFTER,
  OVERHAUL_STOCK_PAUSE_MS,
  OVERHAUL_STOCK_WRITE,
} from './config';
import { checkPlaceLocation } from './judge';
import { recordOverhaulStock } from './store';
import type { BaseDate, DeviceJudgement, StockResult } from './types';

const PC_CATEGORIES = new Set(['노트북', '데스크탑']);
/**
 * IT재고에 아무것도 안 쓰는 위치 — **'임대중'을 빼지 말 것**(2026-12-17).
 * 임대중은 planTask 가 따로 갈라 "위치만 안 씀"으로 바꾸고, 그 갈래가 없어지면 여기 목록이 다시 통째로 막습니다(안전벽).
 */
const BLOCKED_STATUSES = new Set(['임대중', '판매', '폐기']);
const RENTED_STATUS = '임대중';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 'YYYY-MM-DD' → 'yy.mm.dd'('' = 모름) */
function shortYmd(ymd: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd ?? '').trim());
  return m ? `${m[1].slice(2)}.${m[2]}.${m[3]}` : '';
}

/**
 * 사양 변경 이력 글자 — app/actions.ts 의 비공개 specChangeMemo 와 **글자까지 같음**(이번엔 그 파일을 안 고쳐서 같은 규칙을 여기 둠 —
 * 나중에 lib/inventory/specMemo.ts 로 옮기면 둘 다 그것을 부를 것).
 */
export function specChangeMemoText(change: { before: string; after: string; change: string; mode: 'slots' | 'text' }, tail: string): string {
  const arrow = `(${change.before.trim() || '빈칸'} → ${change.after.trim()})`;
  return change.mode === 'slots' ? `사양 변경 ${change.change} ${arrow} · ${tail}` : `사양 변경 ${arrow} · ${tail}`;
}

const BASE_WORD: Record<BaseDate['source'], string> = {
  withdrawal: '회수',
  recovery_tail: '회수',
  ship_tail: '출고',
  movement: '이력',
};

/** 위치 이력 메모(V17) — `오버홀 사양 — 오버홀 끝 (오버홀 yy.mm.dd · 기준 회수 yy.mm.dd)` */
export function overhaulPlaceMemo(overhaulDate: string | null, base: BaseDate | null): string {
  const oh = shortYmd(overhaulDate) || '날짜 모름';
  const b = base ? `기준 ${BASE_WORD[base.source]} ${shortYmd(base.date) || base.date}` : '기준일 모름';
  return `오버홀 사양 — 오버홀 끝 (오버홀 ${oh} · ${b})`;
}

/** 기록 spec_label → IT재고 B 에 쓸 글자(조각마다 normalizeSlot). 6조각이 아니거나 '?'·빈 조각이면 null */
export function stockSpecFromRecord(specLabel: string): string | null {
  const parts = String(specLabel ?? '').split('/');
  if (parts.length !== SPEC_SLOTS.length) return null;
  const out: string[] = [];
  for (let i = 0; i < SPEC_SLOTS.length; i++) {
    const p = parts[i];
    if (!p || p.includes('?')) return null;
    const r = normalizeSlot(SPEC_SLOTS[i], p);
    if ('error' in r) return null;
    out.push(r.value);
  }
  return out.join('/');
}

// ───────── 실행 ─────────

export type OverhaulStockTask = {
  /** 화면이 보낸 번호(결과 짝) */
  key: string;
  /** 방금 읽은 IT재고 줄 — 없으면(못 찾음·탭 못 읽음) reason 으로 */
  row: Asset | null;
  /** 못 찾은 이유(row 가 null 일 때) */
  missing?: 'not_found' | 'not_pc' | 'read_failed';
  /** 그 기기 가장 최근 기록(사양 after 재료·이력 메모) */
  record: { id: string; specLabel: string; overhaulDate: string | null } | null;
  /** 서버가 다시 계산한 판정 */
  judgement: Pick<DeviceJudgement, 'serial' | 'reshipped' | 'placeCheck' | 'base'> | null;
  /** 적을 선반(없으면 위치 안 씀) */
  location?: string;
  /** B(사양)도 쓸지 */
  spec: boolean;
  /** 사양 이력 메모 꼬리(안 주면 `오버홀 사양` 그대로 — CMD 자동 처리만 `오버홀 사양(CMD)`, 2026-12-18) */
  memoTail?: string;
};

export type OverhaulStockOutcome = { key: string; location?: StockResult; spec?: StockResult };

const r = (state: StockResult['state'], text: string): StockResult => ({ state, text });

function statusOf(err: unknown): number | null {
  const e = (typeof err === 'object' && err !== null ? err : {}) as { status?: unknown; code?: unknown; response?: { status?: unknown } | null };
  for (const v of [e.response?.status, e.status, e.code]) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{3}$/.test(v) ? Number(v) : NaN;
    if (n >= 400 && n < 600) return n;
  }
  return null;
}

/** 시트 쓰기 실패 → 쉬운 말(SheetWriteRefused message 는 자산번호·칸 이름만 담은 글이라 그대로, 그 밖은 상태 번호로만) */
function writeFailure(err: unknown): { result: StockResult; quota: boolean; logTag: string } {
  if (isSheetWriteRefused(err)) return { result: r('refused', `IT재고에 안 썼어요 — ${err.message}`), quota: false, logTag: `refused:${err.kind}` };
  const status = statusOf(err);
  const raw = err instanceof Error ? err.message : String(err);
  if (status === 429 || /quota|rate ?limit/i.test(raw)) {
    return { result: r('error', '구글시트 1분 사용 한도에 걸렸어요 — 1분쯤 뒤 다시 눌러 주세요.'), quota: true, logTag: '429' };
  }
  if (status === 403) return { result: r('error', '구글시트 편집 권한이 없어요 — 관리자에게 알려 주세요.'), quota: false, logTag: '403' };
  return { result: r('error', `IT재고 시트에 못 썼어요(${status ?? '연결 문제'}) — 잠시 뒤 다시 눌러 주세요.`), quota: false, logTag: String(status ?? 'unknown') };
}

type Plan = { location?: string; spec?: string; locRes?: StockResult; specRes?: StockResult };

/** 기기 하나 — 쓸 값 정하기(시트 호출 없음). 못 쓰는 이유는 결과로 */
function planTask(t: OverhaulStockTask): Plan {
  const wantLoc = t.location !== undefined;
  const both = (res: StockResult): Plan => ({ locRes: wantLoc ? res : undefined, specRes: t.spec ? res : undefined });
  if (!t.row) {
    if (t.missing === 'read_failed') return both(r('error', 'IT재고 탭을 못 읽어 안 썼어요 — 1분쯤 뒤 다시 눌러 주세요.'));
    if (t.missing === 'not_pc') return both(r('skipped', '노트북·데스크탑이 아니라 안 써요.'));
    return both(r('skipped', 'IT재고에 없는 번호라 안 써요.'));
  }
  const row = t.row;
  if (!PC_CATEGORIES.has(row.category)) return both(r('skipped', '노트북·데스크탑이 아니라 안 써요.'));
  const cur = parseLocationStatus_(row.location, row.category, row.history).status;
  // 임대중 = **위치만** 못 바꾸고 사양(B)은 그대로 씀(2026-12-17 사용자 결정) — 판매·폐기는 예전처럼 둘 다 막음
  const rented = cur === RENTED_STATUS;
  if (BLOCKED_STATUSES.has(cur) && !rented) return both(r('skipped', `지금 IT재고 위치가 ${cur}이라 안 써요.`));
  if (!t.record || !t.judgement) return both(r('skipped', '오버홀 기록이 없어 안 써요.'));
  if (t.judgement.serial.blocksStock) return both(r('refused', '시리얼이 IT재고와 달라 안 써요 — 자산번호를 확인해 주세요.'));
  if (t.judgement.reshipped) return both(r('skipped', `오버홀 뒤 다시 나간 기록(${t.judgement.reshipped})이 있어 안 써요.`));

  const plan: Plan = {};
  if (wantLoc) {
    // 임대중이면 J 는 손대지 않음(plan.location 을 안 채우므로 시트에도 그 칸이 안 들어감)
    if (rented) plan.locRes = r('skipped', t.spec ? '지금 임대중이라 위치는 안 바꿔요(사양만 넣어요).' : '지금 임대중이라 위치는 안 바꿔요.');
    else if (!t.judgement.placeCheck.place) plan.locRes = r('skipped', t.judgement.placeCheck.text || '위치 적기 대상이 아니에요.');
    else {
      const chk = checkPlaceLocation(t.location ?? '', row.category, row.history);
      if (!chk.ok) plan.locRes = r('refused', chk.error);
      else if (chk.location === String(row.location ?? '').trim()) plan.locRes = r('same', '이미 그 위치예요.');
      else plan.location = chk.location;
    }
  }
  if (t.spec) {
    const after = stockSpecFromRecord(t.record.specLabel);
    if (!after) plan.specRes = r('skipped', '기록 사양이 다 정해지지 않아(?) IT재고 사양은 안 써요.');
    else {
      const sp = planSpecEdit(row.specLabel ?? '', after);
      if (!sp.ok) plan.specRes = r('refused', `사양을 못 써요 — ${sp.error}`);
      else if (sp.same) plan.specRes = r('same', 'IT재고 사양이 이미 같아요.');
      else plan.spec = after;
    }
  }
  return plan;
}

/**
 * IT재고 B·J 쓰기 — 한 번에 OVERHAUL_STOCK_MAX_DEVICES 대까지(넘는 것은 'stopped'). stopAtMs 넘으면 남은 기기 'stopped'.
 * 결과 stopped = 한도·시간으로 못 한 기기 수.
 */
export async function applyOverhaulStock(tasks: readonly OverhaulStockTask[], opts: { stopAtMs: number }): Promise<{ results: OverhaulStockOutcome[]; stopped: number }> {
  const results: OverhaulStockOutcome[] = [];
  let stopped = 0;
  const stopAll = (from: number, text: string) => {
    for (const t of tasks.slice(from)) {
      results.push({
        key: t.key,
        location: t.location !== undefined ? r('stopped', text) : undefined,
        spec: t.spec ? r('stopped', text) : undefined,
      });
      stopped += 1;
    }
  };
  if (!OVERHAUL_STOCK_WRITE) {
    for (const t of tasks) {
      results.push({
        key: t.key,
        location: t.location !== undefined ? r('off', 'IT재고 쓰기가 아직 꺼져 있어요 — 앱에만 기록했어요.') : undefined,
        spec: t.spec ? r('off', 'IT재고 쓰기가 아직 꺼져 있어요 — 앱에만 기록했어요.') : undefined,
      });
    }
    return { results, stopped };
  }

  const rest = tasks.length > OVERHAUL_STOCK_PAUSE_AFTER;
  let calls = 0;
  for (let i = 0; i < tasks.length; i++) {
    if (i >= OVERHAUL_STOCK_MAX_DEVICES) {
      stopAll(i, `한 번에 ${OVERHAUL_STOCK_MAX_DEVICES}대까지예요 — 남은 기기는 다시 눌러 주세요.`);
      break;
    }
    if (Date.now() >= opts.stopAtMs) {
      stopAll(i, '시간이 모자라 멈췄어요 — 남은 기기는 다시 눌러 주세요.');
      break;
    }
    const t = tasks[i];
    const p = planTask(t);
    const out: OverhaulStockOutcome = { key: t.key, location: p.locRes, spec: p.specRes };
    if ((p.location !== undefined || p.spec !== undefined) && t.row && t.record) {
      if (rest && calls > 0) await sleep(OVERHAUL_STOCK_PAUSE_MS);
      calls += 1;
      const row = t.row;
      try {
        // B·J 두 칸만 다름(나머지는 방금 읽은 줄 그대로) → 함수가 바뀐 칸만 씀. before = 방금 읽은 줄(동시 수정 검사)
        const res = await updateAssetInSheet(
          row.assetId,
          { ...row, ...(p.location !== undefined ? { location: p.location } : {}), ...(p.spec !== undefined ? { specLabel: p.spec } : {}) },
          row,
        );
        const wroteLoc = res.written.includes('location');
        const wroteSpec = res.written.includes('spec');
        if (p.location !== undefined) out.location = wroteLoc ? r('written', `${p.location} 에 넣었어요.`) : r('same', '바뀐 칸이 없었어요.');
        if (p.spec !== undefined) out.spec = wroteSpec ? r('written', 'IT재고 사양을 바꿨어요.') : r('same', '바뀐 칸이 없었어요.');
        const what = whatOf({ ...row, specLabel: wroteSpec && res.specChange ? res.specChange.after : row.specLabel });
        if (wroteLoc) {
          const ok = await logAssetMovement({
            assetNumber: row.assetId,
            category: row.category,
            fromLocation: null,
            toLocation: null,
            fromStatus: null,
            toStatus: null,
            memo: overhaulPlaceMemo(t.record.overhaulDate, t.judgement?.base ?? null),
            what,
          });
          if (!ok) console.warn(`${OVERHAUL_LOG_TAG} 위치 이력 메모 못 남김(시트는 씀)`);
        }
        if (wroteSpec && res.specChange) {
          const ok = await logAssetMovement({
            assetNumber: row.assetId,
            category: row.category,
            fromLocation: null,
            toLocation: null,
            fromStatus: null,
            toStatus: null,
            memo: specChangeMemoText(res.specChange, t.memoTail ?? '오버홀 사양'),
            what,
          });
          if (!ok) console.warn(`${OVERHAUL_LOG_TAG} 사양 이력 못 남김(시트는 씀)`);
        }
        if (res.warnings.length) {
          const w = res.warnings.join(' ');
          if (out.location?.state === 'written') out.location = r('written', `${out.location.text} ${w}`);
          else if (out.spec?.state === 'written') out.spec = r('written', `${out.spec.text} ${w}`);
        }
        if (wroteLoc || wroteSpec) {
          await recordOverhaulStock(t.record.id, { specWritten: wroteSpec, placedLocation: wroteLoc ? p.location : undefined });
        }
      } catch (err) {
        const f = writeFailure(err);
        console.warn(`${OVERHAUL_LOG_TAG} IT재고 쓰기 안 됨`, f.logTag);
        if (p.location !== undefined) out.location = f.result;
        if (p.spec !== undefined) out.spec = f.result;
        if (f.quota) {
          results.push(out);
          stopAll(i + 1, '구글시트 1분 사용 한도에 걸려 멈췄어요 — 1분쯤 뒤 다시 눌러 주세요.');
          break;
        }
      }
    }
    results.push(out);
  }
  return { results, stopped };
}
