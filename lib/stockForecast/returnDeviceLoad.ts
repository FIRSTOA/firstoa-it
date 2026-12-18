import 'server-only';

/**
 * 확인서 목록·상세의 회수 기기 구분·사양 — 읽기(설계 docs/tasks/2026-12-10-incoming-forecast.md IN17~IN21·§5-3). **쓰기 0.**
 *   ① 철수·교체 줄 재료(confirmSource.readReturnLinesByIds — 교체는 p_items 안 읽음, 연락처·주소·임대료 안 읽음)
 *   + IT재고 시트 **batchGet 1회**(listAllAssets — findAssetsInSheets 와 같은 한 번 읽기. 자산번호뿐 아니라 S/N 정확히 같은 기기·같은 모델 모니터 인치도
 *     봐야 해서 전체 목록을 받음) + (상세만) 반출 보고(confirmSource.earlierReportsByConfirm — 그 한 건, 시험 보고 뺌).
 * 시트 한도(429)·끊김은 **자동 재시도 없음** → "사양 못 읽음 — 🔄"(sheet 'failed'·'partial'). 못 읽은 탭의 번호는 "재고에 없음"이 아니라 못 읽음(IN12·IN20).
 * 결과를 보관하지 않음(서버 캐시 0 — 사람이 시트를 고치면 다음 읽기에 바로 보여야). 부르는 때(열 때·새 id·ver 오름·🔄 만)는 화면 몫(IN18·IN19).
 * 응답에 비고 원문·연락처·주소·임대료 없음 · 목록 요약엔 자산번호도 없음. 로그는 code·개수만.
 * 부르는 곳: app/confirm-form/returnDeviceActions.ts(developer 2 — 로그인 붙일 때 같이 막을 곳).
 */
import { readInventoryAssets } from '@/lib/inventory/readSource';
import { isInventorySheetConfigured } from '@/lib/inventory/sheets';
import { failAllTabs, failedEveryTab, isQuotaFailure } from '@/lib/inventory/tabRead';
import type { TabReadFailure } from '@/lib/stocktake';
import type { Asset } from '@/lib/types';
import { parseReturnConfirmRow } from '@/lib/withdrawal/confirmLines';
import { isConfirmId } from '@/lib/withdrawal/confirmMatch';
import { confirmCategoryOf, earlierReportsByConfirm, readReturnLinesByIds } from '@/lib/withdrawal/confirmSource';
import type { ProgressReport } from '@/lib/withdrawal/returnProgress';
import {
  buildReturnDeviceViews,
  buildReturnIndex,
  incomingLinesOf,
  lineReturnStates,
  summarizeReturnDevices,
  type ReturnConfirmLines,
  type ReturnDeviceView,
  type ReturnSummary,
} from './incoming';

/** 목록 한 번에 받는 확인서 수(IN18 — 최대 200건) */
export const RETURN_SUMMARY_MAX_IDS = 200;

/** IT재고 시트 읽기 결과(화면 띠) */
export type ReturnSheetState = {
  /** ok = 다 읽음 · partial = 일부 탭 못 읽음 · failed = 전혀 못 읽음 · skipped = 읽을 기기가 없어 안 읽음 */
  state: 'ok' | 'partial' | 'failed' | 'skipped';
  /** 못 읽은 탭(품목 이름) */
  failedTabs: string[];
  /** 읽기 한도(429)에 걸림 — "1분쯤 뒤 🔄" */
  quota: boolean;
};

export type ReturnSummariesResult =
  | {
      ok: true;
      /** 확인서 id → 요약(철수·교체이고 IT 줄 있는 것만 — 없는 id 는 결과에 없음) */
      summaries: Record<string, ReturnSummary>;
      sheet: ReturnSheetState;
    }
  | { ok: false; error: string };

export type ReturnDevicesResult =
  | {
      ok: true;
      confirmId: string;
      type: '철수' | '교체';
      /** 영업 판(화면이 ver 오름 때만 다시 읽을 때) */
      ver: number;
      /** 철수·교체 날짜(null = 없음) */
      date: string | null;
      /** 확인서 IT 줄 순서 그대로 */
      devices: ReturnDeviceView[];
      sheet: ReturnSheetState;
      /** 반출 보고 읽기 — ok · failed(줄마다 ret 'unknown') · columnsMissing(블록 C 전 — 보고 없음으로 봄) */
      reports: 'ok' | 'failed' | 'columnsMissing';
    }
  | { ok: false; error: string; notFound?: true };

/**
 * IT재고 한 번 읽기 — 설정 없음·예외도 "전부 못 읽음"으로(throw 안 함, 재시도 없음).
 *
 * **②단계 M3(2026-12-18)**: 읽기 입구 `readInventoryAssets('stock-forecast')` 로 갑니다(구글시트 batchGet 1회 또는 앱 DB).
 * 칸 묶음은 'list' — `buildReturnIndex`·`summarizeReturnDevices` 가 자산번호·시리얼·모델·화면크기·위치·비고·구분·사양을 씁니다.
 * 앱 DB 를 못 읽어도 **다섯 탭 전부 실패**로 와서 지금처럼 "사양 못 읽음 — 🔄"(sheet 'failed')가 됩니다.
 */
async function readInventoryOnce(): Promise<{ assets: Asset[]; failed: TabReadFailure[] }> {
  const all = (message: string): { assets: Asset[]; failed: TabReadFailure[] } => ({ assets: [], failed: failAllTabs(null, message) });
  if (!isInventorySheetConfigured()) return all('IT재고 시트 설정 없음');
  try {
    const read = await readInventoryAssets('stock-forecast', { fields: 'list' });
    return { assets: read.assets, failed: read.failed };
  } catch (err) {
    console.warn('[return-devices] IT재고 읽기 실패', (err as { code?: string; status?: number } | null)?.code ?? 'unknown');
    return all('읽기 실패');
  }
}

function sheetStateOf(failed: readonly TabReadFailure[]): ReturnSheetState {
  const failedTabs = [...new Set(failed.map((f) => f.tab))];
  return {
    state: failed.length === 0 ? 'ok' : failedEveryTab(failed) ? 'failed' : 'partial',
    failedTabs,
    quota: failed.some(isQuotaFailure),
  };
}

const SKIPPED: ReturnSheetState = { state: 'skipped', failedTabs: [], quota: false };

/** ① 조각 → 요약·상세가 받는 모양(IT 줄만) */
async function readConfirmLines(ids: readonly string[]): Promise<ReturnConfirmLines[]> {
  const { rows } = await readReturnLinesByIds(ids);
  const out: ReturnConfirmLines[] = [];
  for (const r of rows) {
    const v = parseReturnConfirmRow(r, confirmCategoryOf);
    if (!v) continue;
    out.push({ id: v.id, type: v.type, ver: v.ver, date: /^\d{4}-\d{2}-\d{2}$/.test(v.date) ? v.date : null, lines: incomingLinesOf(v) });
  }
  return out;
}

/**
 * 확인서 목록 '품목 · 사양' 칸 회수 요약(IN17·IN18) — ids 중 꼴이 맞는 앞 RETURN_SUMMARY_MAX_IDS 개.
 * ① 읽기 + (IT 줄이 하나라도 있으면) IT재고 batchGet 1회. 시트를 못 읽어도 ok(품목 수만, sheet 'failed'·요약 sheet 'failed'/'partial').
 * ① 을 못 읽으면 { ok:false } (code 로그).
 */
export async function loadReturnDeviceSummaries(ids: readonly string[]): Promise<ReturnSummariesResult> {
  const want = [...new Set(ids)].filter(isConfirmId).slice(0, RETURN_SUMMARY_MAX_IDS);
  if (!want.length) return { ok: true, summaries: {}, sheet: SKIPPED };
  let confirms: ReturnConfirmLines[];
  try {
    confirms = (await readConfirmLines(want)).filter((c) => c.lines.length > 0);
  } catch (err) {
    console.warn('[return-devices] 확인서 읽기 실패', (err as { code?: string } | null)?.code ?? 'unknown');
    return { ok: false, error: '회수 기기를 못 읽었어요 — 잠시 뒤 🔄 다시 읽어 주세요.' };
  }
  if (!confirms.length) return { ok: true, summaries: {}, sheet: SKIPPED };
  const inv = await readInventoryOnce();
  const idx = buildReturnIndex(inv.assets, inv.failed.map((f) => f.tab));
  const sheet = sheetStateOf(inv.failed);
  const summaries: Record<string, ReturnSummary> = {};
  for (const c of confirms) summaries[c.id] = summarizeReturnDevices(c, idx, sheet.state === 'failed');
  console.info(`[return-devices] 요약 ${confirms.length}장 · 시트 ${sheet.state}${sheet.failedTabs.length ? `(${sheet.failedTabs.join('·')})` : ''}`);
  return { ok: true, summaries, sheet };
}

/**
 * 확인서 상세 '회수할 기기'(IN19) — 한 건. ① 읽기 + 반출 보고(그 확인서 — 시험 보고 뺌) + IT재고 batchGet 1회(IT 줄이 있을 때).
 * 철수·교체가 아니거나 없으면 { ok:false, notFound:true }. 반출 보고를 못 읽어도 ok(reports 'failed' — 줄마다 'unknown').
 */
export async function loadReturnDevices(id: string): Promise<ReturnDevicesResult> {
  if (!isConfirmId(id)) return { ok: false, notFound: true, error: '확인서 번호가 이상해요 — 화면을 새로 고쳐 주세요.' };
  let c: ReturnConfirmLines | undefined;
  try {
    c = (await readConfirmLines([id]))[0];
  } catch (err) {
    console.warn('[return-devices] 확인서 읽기 실패', (err as { code?: string } | null)?.code ?? 'unknown');
    return { ok: false, error: '회수 기기를 못 읽었어요 — 잠시 뒤 🔄 다시 읽어 주세요.' };
  }
  if (!c) return { ok: false, notFound: true, error: '철수·교체 확인서를 못 찾았어요.' };

  let progress: ProgressReport[] | null = null;
  let reports: 'ok' | 'failed' | 'columnsMissing' = 'ok';
  const [rep, inv] = await Promise.all([
    earlierReportsByConfirm([c.id]).then(
      (r) => r,
      (err: unknown) => {
        console.warn('[return-devices] 반출 보고 읽기 실패', (err as { code?: string } | null)?.code ?? 'unknown');
        return null;
      },
    ),
    c.lines.length ? readInventoryOnce() : Promise.resolve(null),
  ]);
  if (!rep) reports = 'failed';
  else if (rep.columnsMissing) {
    reports = 'columnsMissing';
    progress = [];
  } else progress = rep.progressReports;

  const idx = buildReturnIndex(inv?.assets ?? [], inv ? inv.failed.map((f) => f.tab) : []);
  const devices = buildReturnDeviceViews(c, idx, lineReturnStates(c.id, c.lines, progress));
  return {
    ok: true,
    confirmId: c.id,
    type: c.type,
    ver: c.ver,
    date: c.date,
    devices,
    sheet: inv ? sheetStateOf(inv.failed) : SKIPPED,
    reports,
  };
}
