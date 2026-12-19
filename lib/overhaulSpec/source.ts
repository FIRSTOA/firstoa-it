import 'server-only';
/**
 * 오버홀 사양 — 읽기만 모은 곳(설계 docs/tasks/2026-12-10-spec-paste-overhaul.md V3★·§3-2·§8 C).
 *  ① 오버홀 시트 '오버홀사양' A1:T — values.get **요청당 1번**(+ 머리줄 확인 V4★ = R1 뺀 나머지, R 는 macColumnReady 로 따로). 캐시 없음.
 *  ② IT재고 5탭 — listAllAssets **요청당 1번**(batchGet). 못 읽은 탭을 빈 목록으로 보지 않음(read_failed).
 *  ③ 반출 보고(it_withdrawal_reports — 보냄·시험 아님·취소 아님, 필요한 칸만) · ④ 자산 이력(asset_movements — 후보 번호 .in 만).
 * 쓰기 0. 로그 = `[overhaul-spec]` + 단계·code·건수만(자산번호·시리얼·원문·시트 ID 없음).
 */
import { getSheetsClient, isGoogleServiceAccountConfigured } from '@/lib/googleAuth';
import { DATA_SOURCE } from '@/lib/dataSource';
import { readInventoryAssets } from '@/lib/inventory/readSource';
import { isInventorySheetConfigured } from '@/lib/inventory/sheets';
import { failAllTabs, isQuotaFailure } from '@/lib/inventory/tabRead';
import type { TabReadFailure } from '@/lib/stocktake';
import { ASSET_MOVEMENTS_TABLE, createAdminClient, isSupabaseConfigured, WITHDRAWAL_REPORTS_TABLE } from '@/lib/supabase/server';
import type { Asset } from '@/lib/types';
import {
  checkOverhaulHeader,
  macColumnReady,
  OVERHAUL_LOG_TAG,
  overhaulAssetKey,
  overhaulReadRange,
  overhaulSheetId,
} from './config';
import { sheetRowsFromValues } from './mirrorPlan';
import type { JudgeMovement, JudgeWithdrawalUnit, OverhaulDeviceFind, SheetRow } from './types';

const PAGE = 1000;
const KEY_CHUNK = 100;
/** 시트 읽기 한 번 기다리는 시간 — 약 1MB(원문 포함). 같은 요청 안에서 다시 시도하지 않음(한도만 더 씀) */
const SHEET_READ_OPTS = { timeout: 20_000, retry: false } as const;
/** 반출 보고는 이 날수 안 회수일만 읽음(전송량 — 그보다 옛 회수는 비고 회수 꼬리·이력이 근거로 남음) */
const WITHDRAWAL_WINDOW_DAYS = 400;

const PC_CATEGORIES = new Set(['노트북', '데스크탑']);

// ───────── ① 오버홀 시트 ─────────

export type OverhaulSheetReadCode = 'not_configured' | 'header' | 'quota' | 'forbidden' | 'not_found' | 'unreachable';

export type OverhaulSheetRead =
  | {
      ok: true;
      /** 데이터 줄(머리줄 뺌, 빈 줄도 그대로 — mirrorPlan.sheetRowsFromValues) — cells 는 20칸 글자(A~T) */
      rows: SheetRow[];
      /** 마지막 값 있는 줄 번호(머리줄 포함 — 새 줄은 이 다음 줄부터, M10) */
      lastValueRow: number;
      /** 시트 R1 머리줄이 'MAC IP' 인지(2026-12-12) — false 면 앱이 R 을 읽지도 쓰지도 않음 */
      macReady: boolean;
    }
  | { ok: false; code: OverhaulSheetReadCode; message: string };

function statusOf(err: unknown): number | null {
  const e = (typeof err === 'object' && err !== null ? err : {}) as { status?: unknown; code?: unknown; response?: { status?: unknown } | null };
  for (const v of [e.response?.status, e.status, e.code]) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{3}$/.test(v) ? Number(v) : NaN;
    if (n >= 400 && n < 600) return n;
  }
  return null;
}

/** 구글 오류 → 코드·쉬운 말(원문 메시지·시트 ID 는 안 내보냄 — HTTP 상태만 봄) */
export function overhaulSheetFailure(err: unknown, what: '읽지' | '쓰지'): { code: OverhaulSheetReadCode; message: string; status: number | null } {
  const status = statusOf(err);
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (status === 429 || /quota|rate ?limit/i.test(raw)) {
    return { code: 'quota', status, message: `구글시트 1분 사용 한도에 걸려 오버홀 시트를 ${what} 못했어요 — 1분쯤 뒤 다시 해 주세요.` };
  }
  if (status === 401 || status === 403) {
    return { code: 'forbidden', status, message: `오버홀 시트를 ${what} 못했어요(권한) — 시트 공유 설정을 관리자에게 확인해 주세요.` };
  }
  if (status === 400 || status === 404) {
    return { code: 'not_found', status, message: `오버홀 시트·'오버홀사양' 탭을 찾지 못했어요 — 탭 이름이 바뀌지 않았는지 확인해 주세요.` };
  }
  return { code: 'unreachable', status, message: `오버홀 시트에 연결하지 못했어요 — 잠시 뒤 다시 해 주세요.` };
}

/**
 * 오버홀 시트 '오버홀사양' A1:S 를 한 번 읽음(values.get) + 머리줄 확인(V4★).
 * 환경값(시트 ID)·서비스계정이 없으면 not_configured. 머리줄이 다르면 header(들여오기·거울 멈춤 — 앱 저장은 됨).
 * 같은 요청 안 두 번째 읽기는 거울 쓰기 직전 확인(sheetMirror)뿐.
 */
export async function readOverhaulSheet(): Promise<OverhaulSheetRead> {
  const spreadsheetId = overhaulSheetId();
  if (!spreadsheetId || !isGoogleServiceAccountConfigured()) {
    return { ok: false, code: 'not_configured', message: '오버홀 시트 설정(환경값)이 없어 시트는 읽지 않아요.' };
  }
  let values: unknown[][];
  try {
    const res = await getSheetsClient().spreadsheets.values.get(
      { spreadsheetId, range: overhaulReadRange(), majorDimension: 'ROWS', valueRenderOption: 'FORMATTED_VALUE' },
      SHEET_READ_OPTS,
    );
    values = (res.data.values ?? []) as unknown[][];
  } catch (err) {
    const f = overhaulSheetFailure(err, '읽지');
    console.warn(`${OVERHAUL_LOG_TAG} sheet read 실패`, f.code, f.status ?? '-');
    return { ok: false, code: f.code, message: f.message };
  }
  const headerProblem = checkOverhaulHeader(values[0] ?? []);
  if (headerProblem) {
    console.warn(`${OVERHAUL_LOG_TAG} sheet 머리줄 다름 — 들여오기·거울 멈춤`);
    return { ok: false, code: 'header', message: headerProblem };
  }
  // 머리줄 뺀 모든 줄(중간 빈 줄 포함 — 새 줄 자리는 mirrorPlan.lastFilledRowNumber 가 "A~S 가 전부 빈 글자"로만 판단)
  const rows: SheetRow[] = sheetRowsFromValues(values);
  return { ok: true, rows, lastValueRow: Math.max(1, values.length), macReady: macColumnReady(values[0] ?? []) };
}

// ───────── ② IT재고 ─────────

export type OverhaulInventory = {
  /** 5탭 전부(읽은 것) — 추천 선반 계산 등 */
  assets: Asset[];
  /** 노트북·데스크탑 — 열쇠(overhaulAssetKey) → 줄(같은 번호가 둘이면 먼저 나온 것) */
  pcByKey: Map<string, Asset>;
  /** 노트북·데스크탑 탭에서 그 번호가 몇 줄인가(2026-12-18 자동 처리 — 겹친 번호는 보류, 같은 반복문 안에서 셈 — 읽기 0 추가) */
  pcKeyCount: Map<string, number>;
  /** 다른 탭(모니터 등)에 있는 번호 열쇠 */
  otherKeys: Set<string>;
  failed: TabReadFailure[];
  /** 못 읽은 탭 이름(화면 inventoryFailed) */
  failedTabs: string[];
  /** 노트북·데스크탑 중 못 읽은 탭이 있음 → 그 탭 기기는 read_failed(없음으로 안 봄) */
  pcFailed: Set<string>;
};

/**
 * IT재고 한 번 읽기. 설정 없음·시트 모드 아님 = 전부 못 읽음으로.
 * ③ W-E1 ⓓ(2026-12-19): 읽기 입구 한 곳으로 — 구글시트면 예전과 같은 5탭 batchGet 1번,
 * 앱 DB('overhaul' 스위치가 켜졌을 때)면 Supabase 한 번. 돌려주는 모양(pcByKey·pcKeyCount·otherKeys·failed…)은 그대로입니다.
 * 칸 묶음 'list' 로 넉넉합니다 — 쓰는 칸은 assetId·category·location·history·specLabel·serialNo·model·brand·gubunCode·screen
 * (화면 OverhaulStockView · 판정 apply.ts · 추천 선반 shelfHints · 이력 whatOf)이고 전부 'list' 안입니다.
 */
export async function readOverhaulInventory(): Promise<OverhaulInventory> {
  let assets: Asset[] = [];
  let failed: TabReadFailure[];
  if (DATA_SOURCE !== 'sheets' || !isInventorySheetConfigured()) {
    failed = failAllTabs(null, 'IT재고 시트 설정이 없어요');
  } else {
    try {
      const read = await readInventoryAssets('overhaul', { fields: 'list' });
      assets = read.assets;
      failed = read.failed;
    } catch (err) {
      const status = statusOf(err);
      console.warn(`${OVERHAUL_LOG_TAG} IT재고 읽기 실패`, status ?? 'unknown');
      failed = failAllTabs(status, err instanceof Error ? err.message.slice(0, 120) : 'read failed');
    }
  }
  const pcByKey = new Map<string, Asset>();
  const pcKeyCount = new Map<string, number>();
  const otherKeys = new Set<string>();
  for (const a of assets) {
    const key = overhaulAssetKey(a.assetId);
    if (!key) continue;
    if (PC_CATEGORIES.has(a.category)) {
      if (!pcByKey.has(key)) pcByKey.set(key, a);
      pcKeyCount.set(key, (pcKeyCount.get(key) ?? 0) + 1);
    } else otherKeys.add(key);
  }
  const failedTabs = [...new Set(failed.map((f) => f.tab))];
  const pcFailed = new Set(failedTabs.filter((t) => PC_CATEGORIES.has(t)));
  if (failed.length) console.warn(`${OVERHAUL_LOG_TAG} IT재고 못 읽은 탭`, failedTabs.length, failed.some(isQuotaFailure) ? 'quota' : '');
  return { assets, pcByKey, pcKeyCount, otherKeys, failed, failedTabs, pcFailed };
}

/** 자산번호 → IT재고 찾기(V9). 노트북·데스크탑 탭을 하나라도 못 읽었으면 그 밖 번호는 read_failed */
export function findOverhaulDevice(inv: OverhaulInventory, assetId: string): { find: OverhaulDeviceFind; asset?: Asset } {
  const key = overhaulAssetKey(assetId);
  if (!key) return { find: 'not_found' };
  const asset = inv.pcByKey.get(key);
  if (asset) return { find: 'found', asset };
  if (inv.otherKeys.has(key)) return { find: 'not_pc' };
  if (inv.pcFailed.size > 0) return { find: 'read_failed' };
  return { find: 'not_found' };
}

// ───────── ③ 반출 보고 ─────────

type PgErr = { code?: string | null; message?: string | null } | null | undefined;

function readFail(step: string, err: PgErr): Error {
  const code = String(err?.code ?? 'unknown');
  console.warn(`${OVERHAUL_LOG_TAG} ${step} 읽기 실패`, code);
  return Object.assign(new Error(`${step === 'withdrawal' ? '반출 보고' : '자산 이력'}를 못 읽었어요(${code}) — 잠시 뒤 다시 해 주세요.`), { code });
}

function kstYmdDaysAgo(days: number, nowMs = Date.now()): string {
  return new Date(nowMs + 9 * 3_600_000 - days * 86_400_000).toISOString().slice(0, 10);
}

async function readPages<R>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: PgErr }>, step: string): Promise<R[]> {
  const out: R[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw readFail(step, error);
    const rows = (Array.isArray(data) ? data : []) as R[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

const isVoidColumnMissing = (e: PgErr) =>
  (e?.code === '42703' || e?.code === 'PGRST204') && /(?:^|[^a-z_])voided_at(?![a-z_])/.test(String(e?.message ?? ''));

/**
 * 반출 보고 기기(보냄·시험 아님·취소 아님, 최근 WITHDRAWAL_WINDOW_DAYS 일 회수) — 칸은 report_date·units 만.
 * 반출 표가 없으면(42P01/PGRST205) 빈 목록(반출 기능 전). 그 밖 오류는 throw(판정이 틀어지지 않게 — 기준일이 빠지면 "오버홀 끝"으로 잘못 볼 수 있음).
 */
export async function readOverhaulWithdrawalUnits(): Promise<JudgeWithdrawalUnit[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = createAdminClient();
  const since = kstYmdDaysAgo(WITHDRAWAL_WINDOW_DAYS);
  const run = (withVoid: boolean) =>
    readPages<{ report_date: string | null; units: unknown }>((from, to) => {
      let q = supabase
        .from(WITHDRAWAL_REPORTS_TABLE)
        .select('id,report_date,units')
        .eq('is_test', false)
        .not('sent_at', 'is', null)
        .gte('report_date', since);
      if (withVoid) q = q.is('voided_at', null);
      return q.order('report_date', { ascending: true }).order('id', { ascending: true }).range(from, to);
    }, 'withdrawal');
  let rows: { report_date: string | null; units: unknown }[];
  try {
    rows = await run(true);
  } catch (err) {
    const e = err as PgErr;
    if (e?.code === '42P01' || e?.code === 'PGRST205') return [];
    if (!isVoidColumnMissing(e)) throw err;
    rows = await run(false); // 취소 칸(블록 D) 전 — 취소 개념이 없던 때
  }
  const out: JudgeWithdrawalUnit[] = [];
  for (const r of rows) {
    const reportDate = String(r.report_date ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(reportDate) || !Array.isArray(r.units)) continue;
    for (const u of r.units as unknown[]) {
      if (!u || typeof u !== 'object') continue;
      const o = u as Record<string, unknown>;
      const assetId = typeof o.assetId === 'string' ? o.assetId.trim() : '';
      const serial = typeof o.serial === 'string' ? o.serial.trim() : '';
      if (assetId || serial) out.push({ reportDate, assetId, serial });
    }
  }
  return out;
}

// ───────── ④ 자산 이력 ─────────

/**
 * 후보 기기 번호의 자산 이력(asset_movements — 칸 asset_number·moved_at·from_location·to_location·memo 만, 번호 100개씩 .in).
 * 번호는 IT재고 줄에 적힌 그대로(앱이 이력을 그 글자로 남김). 결과 = 열쇠(overhaulAssetKey) → 이력(오래된 순).
 * 표가 없으면 빈 Map. 그 밖 오류는 throw.
 */
export async function readOverhaulMovements(assetNumbers: readonly string[]): Promise<Map<string, JudgeMovement[]>> {
  const out = new Map<string, JudgeMovement[]>();
  const list = [...new Set(assetNumbers.map((s) => String(s ?? '').trim()).filter(Boolean))];
  if (!list.length || !isSupabaseConfigured()) return out;
  const supabase = createAdminClient();
  for (let i = 0; i < list.length; i += KEY_CHUNK) {
    const part = list.slice(i, i + KEY_CHUNK);
    let rows: { asset_number: string; moved_at: string; from_location: string | null; to_location: string | null; memo: string | null }[];
    try {
      rows = await readPages((from, to) =>
        supabase
          .from(ASSET_MOVEMENTS_TABLE)
          .select('asset_number,moved_at,from_location,to_location,memo')
          .in('asset_number', part)
          .order('moved_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to),
      'movements');
    } catch (err) {
      const e = err as PgErr;
      if (e?.code === '42P01' || e?.code === 'PGRST205') return out;
      throw err;
    }
    for (const r of rows) {
      const key = overhaulAssetKey(r.asset_number);
      if (!key) continue;
      const list2 = out.get(key) ?? [];
      list2.push({ movedAt: String(r.moved_at ?? ''), fromLocation: r.from_location, toLocation: r.to_location, memo: String(r.memo ?? '') });
      out.set(key, list2);
    }
  }
  return out;
}

/** 열쇠 → 반출 기기 목록(자산번호 열쇠로 묶음 — S/N 비교는 judge 가 전체 목록으로) */
export function withdrawalUnitsFor(units: readonly JudgeWithdrawalUnit[], assetId: string, serial: string, sameSerial: (a: string, b: string) => boolean): JudgeWithdrawalUnit[] {
  const key = overhaulAssetKey(assetId);
  return units.filter((u) => (key && overhaulAssetKey(u.assetId) === key) || (serial && u.serial && sameSerial(serial, u.serial)));
}
