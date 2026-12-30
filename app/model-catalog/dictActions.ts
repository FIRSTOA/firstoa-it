'use server';

/**
 * 모델 사전 — ① 계산값과 지금 값 견주기(loadScreenCompare, 읽기만) + ③ 앱 사전 줄 보기·고치기(loadModelDictRows·saveModelDict).
 * **구글시트에는 한 글자도 쓰지 않습니다**(쓰는 곳은 앱 DB it_model_dict 한 표) · revalidatePath 0 · throw 대신 { ok:false, code }.
 * 브라우저로 가는 값 = 숫자 + 예시 20줄(자산번호·모델명·지금 값·계산값·까닭) — 업체명·시리얼·비고·금액은 안 읽음.
 * 로그인 붙일 때: 이 파일 전부(첫 줄 requireUser 는 이미 있음).
 */
import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import {
  isStockStoreError,
  readModelDictRows,
  readStockAssetsFields,
  readSyncState,
  type ModelDictRow,
} from '@/lib/inventory/assetStore';
import { MODEL_DICT_LOG_TAG } from '@/lib/inventory/itemCatalogConfig';
import { MODEL_DICT_PASTE_MAX } from '@/lib/inventory/modelDictPaste';
import { readModelDict, saveModelDictRow, type SaveModelDictResult } from '@/lib/inventory/modelDict';
import {
  diffScreen,
  sameSpec,
  screenOf,
  type ScreenDiff,
  type ScreenReason,
} from '@/lib/inventory/modelScreen';

export type CompareCounts = { total: number; same: number; gain: number; loss: number; change: number };

export type CompareExample = {
  assetId: string;
  category: string;
  model: string;
  current: string;
  computed: string;
  reason: ScreenReason;
  diff: ScreenDiff;
};

export type ScreenCompareResult =
  | {
      ok: true;
      byCategory: { category: string; counts: CompareCounts }[];
      byReason: { reason: ScreenReason; counts: CompareCounts }[];
      /** 모니터 사양(B) 글자가 계산값과 다른 줄 수(화면크기가 같은 줄만) */
      specMismatch: number;
      examples: CompareExample[];
      /** 시트 사본(it_stock_model_screen) 줄 수 — `mirrorOff` 면 **안 읽어서 0** 입니다(담기 실패가 아님) */
      dictRows: number;
      /** 사전 담은 때 어림(ISO) */
      dictAt: string | null;
      /** ④ 거울 끊김 — 사전은 앱 표만 봤습니다(`dictRows` 0 · `dictAt` null 을 "못 읽음"으로 보이지 않게) */
      mirrorOff: boolean;
      /** 합격선: 사라짐 0 · 바뀜 0 */
      pass: boolean;
    }
  | { ok: false; code: 'not_same_site' | 'not_configured' | 'no_table' | 'db_error'; message: string };

const TAG = '[model-screen-compare]';
const EXAMPLE_MAX = 20;
const MODEL_SHOW_MAX = 80;
const VALUE_SHOW_MAX = 40;
/** 예시로 먼저 보여 줄 차례 — 합격선을 깨는 것(바뀜·사라짐) 먼저 */
const DIFF_ORDER: Record<ScreenDiff, number> = { change: 0, loss: 1, gain: 2, same: 3 };
const REASON_ORDER: Record<ScreenReason, number> = {
  conflict: 0,
  loose_gain: 1,
  app: 2,
  not_in_dict: 3,
  sheet_exact: 4,
  item_text: 5,
  no_model: 6,
  not_target: 7,
};

function zero(): CompareCounts {
  return { total: 0, same: 0, gain: 0, loss: 0, change: 0 };
}
function add(c: CompareCounts, d: ScreenDiff) {
  c.total += 1;
  c[d] += 1;
}
function cut(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

export async function loadScreenCompare(): Promise<ScreenCompareResult> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  if (!isSupabaseConfigured()) {
    return { ok: false, code: 'not_configured', message: '앱 DB 설정이 없어 견주지 못해요.' };
  }
  const t0 = Date.now();
  try {
    const [{ dict, mirrorRows, latestAt, mirrorOff }, assets] = await Promise.all([
      readModelDict(),
      readStockAssetsFields(['category', 'sheet_row', 'asset_id', 'model', 'brand', 'screen', 'spec_label'], {
        categories: ['모니터', '노트북'],
      }),
    ]);
    let dictAt = latestAt;
    // ④ 거울을 끊으면 "담은 때" 가 뜻이 없습니다(사전이 앱 표) — 기기 줄 담기 시각을 사전 시각처럼 보이지 않게 건너뜁니다
    if (!mirrorOff) {
      try {
        const st = await readSyncState();
        if (st?.last_success_at) dictAt = st.last_success_at;
      } catch {
        /* 담은 때 어림만 못 읽음 — 견주기는 계속 */
      }
    }

    const cat = new Map<string, CompareCounts>();
    const rea = new Map<ScreenReason, CompareCounts>();
    const picks: CompareExample[] = [];
    let specMismatch = 0;

    for (const a of assets) {
      const input = {
        category: a.category,
        model: a.model ?? '',
        brand: a.brand ?? '',
        screen: a.screen ?? '',
        specLabel: a.spec_label ?? '',
      };
      const r = screenOf(input, dict);
      const d = diffScreen(input.screen, r.screen);
      add(cat.get(a.category) ?? cat.set(a.category, zero()).get(a.category)!, d);
      add(rea.get(r.reason) ?? rea.set(r.reason, zero()).get(r.reason)!, d);
      if (a.category === '모니터' && d === 'same' && r.reason !== 'item_text' && !sameSpec(input.specLabel, r.specLabel)) {
        specMismatch += 1;
      }
      if (d !== 'same' || r.reason === 'conflict') {
        // 칸 이름을 적어 옮겨 담음(펼치기 금지)
        picks.push({
          assetId: a.asset_id ?? '',
          category: a.category,
          model: cut(input.model, MODEL_SHOW_MAX),
          current: cut(input.screen.trim() === '' ? '(빈칸)' : input.screen, VALUE_SHOW_MAX),
          computed: cut(r.screen === '' ? '(빈칸)' : r.screen, VALUE_SHOW_MAX),
          reason: r.reason,
          diff: d,
        });
      }
    }
    picks.sort(
      (x, y) =>
        DIFF_ORDER[x.diff] - DIFF_ORDER[y.diff] ||
        REASON_ORDER[x.reason] - REASON_ORDER[y.reason] ||
        x.model.localeCompare(y.model),
    );

    const byCategory = [...cat.entries()].map(([category, counts]) => ({ category, counts }));
    const byReason = [...rea.entries()]
      .map(([reason, counts]) => ({ reason, counts }))
      .sort((x, y) => REASON_ORDER[x.reason] - REASON_ORDER[y.reason]);
    const pass = byCategory.every((c) => c.counts.loss === 0 && c.counts.change === 0);
    console.info(`${TAG} code=ok assets=${assets.length} dict=${mirrorRows} ms=${Date.now() - t0}`);
    return {
      ok: true,
      byCategory,
      byReason,
      specMismatch,
      examples: picks.slice(0, EXAMPLE_MAX),
      dictRows: mirrorRows,
      dictAt,
      mirrorOff,
      pass,
    };
  } catch (err) {
    const missing = isStockStoreError(err) && err.missingTable;
    console.warn(`${TAG} code=${missing ? 'no_table' : 'db_error'} ms=${Date.now() - t0}`);
    // Supabase 오류 글에는 줄 값이 섞여 올 수 있어 고정 문구만
    return {
      ok: false,
      code: missing ? 'no_table' : 'db_error',
      message: missing
        ? '아직 담기 표가 없어요 — 담당자가 SQL 순서표 57번을 먼저 실행해야 해요.'
        : '견주지 못했어요 — 잠시 뒤 다시 눌러 주세요.',
    };
  }
}

// ───────── 앱 사전 줄(it_model_dict · SQL 순서표 72번) — 보기 · 고치기(③단계) ─────────
//
// 구글시트·works·영업웹 호출 0 · revalidatePath 0 · throw 대신 { ok:false, code }.
// 브라우저로 가는 값 = 모델명·품목·인치·제조사·까닭·적은 사람 이름(그 표에 든 것 그대로).
// Supabase 오류 글(message·details)에는 줄 값이 섞여 올 수 있어 **고정 문구만** 내보냅니다.

const DICT_TAG = MODEL_DICT_LOG_TAG;

function txt(v: unknown): string {
  return typeof v === 'string' ? v : '';
}
function intOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : null;
}

export type ModelDictRowsResult =
  | {
      ok: true;
      rows: ModelDictRow[];
      /** 아직 SQL 순서표 72번 전(표 없음) — 화면은 고치기 단추 자리에 안내만 */
      noTable: boolean;
      /** 스위치 MODEL_DICT_APP_ROWS 가 꺼져 있음 — 보기만 */
      off: boolean;
    }
  | { ok: false; code: 'not_same_site' | 'not_configured' | 'db_error'; message: string };

/**
 * 앱 사전 줄 목록 — 목록 배지·고치기 창이 씁니다.
 * `readModelDict()`(시트 사본까지 합쳐 읽음)를 부르지 않고 **앱 표 한 번만** 읽습니다.
 */
export async function loadModelDictRows(): Promise<ModelDictRowsResult> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  if (!isSupabaseConfigured()) {
    return { ok: false, code: 'not_configured', message: '앱 DB 설정이 없어 앱 사전을 읽지 못해요.' };
  }
  const t0 = Date.now();
  // readModelDictRows 는 예외를 안 던집니다(스위치 꺼짐·표 없음·읽기 실패를 kind 로 돌려줌)
  const r = await readModelDictRows();
  const ms = Date.now() - t0;
  if (r.kind === 'ok') {
    console.info(`${DICT_TAG} code=ok rows=${r.rows.length} ms=${ms}`);
    return { ok: true, rows: r.rows, noTable: false, off: false };
  }
  if (r.kind === 'off' || r.kind === 'no_table') {
    console.info(`${DICT_TAG} code=${r.kind} rows=0 ms=${ms}`);
    return { ok: true, rows: [], noTable: r.kind === 'no_table', off: r.kind === 'off' };
  }
  console.warn(`${DICT_TAG} code=db_error rows=0 ms=${ms}`);
  return { ok: false, code: 'db_error', message: '앱 사전 줄을 읽지 못했어요 — 잠시 뒤 🔄 다시 읽기를 눌러 주세요.' };
}

/** 화면이 보내는 값 — 열쇠·인치·품목은 **서버(modelDict.saveModelDictRow)가 다시 만들고 검사**합니다 */
export type ModelDictSaveInput = {
  model: string;
  item: string;
  /** '24'·'23.8' 처럼 글자 그대로 — state 가 'off' 면 안 봅니다 */
  inch: string;
  maker: string;
  state: 'use' | 'off';
  why: string;
  /** 겹친 모델에서 고른 '품목항목' 시트 줄 번호(근거) — 없으면 null */
  decidedFrom: number | null;
  /** 화면 '쓰는 분 이름' — 로그인 이름이 있으면 서버가 그것을 씁니다 */
  by: string;
  /** 고치기면 화면이 본 updated_at(새 줄이면 빈 글자) */
  seenUpdatedAt?: string;
};

export type ModelDictSaveResult =
  | SaveModelDictResult
  | { ok: false; code: 'not_same_site' | 'not_configured'; message: string };

/** 앱 사전 한 줄 넣기·고치기 — 구글시트에는 한 글자도 쓰지 않습니다 */
export async function saveModelDict(input: ModelDictSaveInput): Promise<ModelDictSaveResult> {
  const user = await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  if (!isSupabaseConfigured()) {
    return { ok: false, code: 'not_configured', message: '앱 DB 설정이 없어 저장하지 못해요.' };
  }
  // 이름 = 로그인 이름 → 없으면 화면 '쓰는 분 이름'(본인 확인이 아닙니다 — 권한 판단에 쓰지 말 것)
  const by = txt(user?.name).trim() || txt(input?.by);
  try {
    return await saveModelDictRow({
      model: txt(input?.model),
      item: txt(input?.item),
      inch: txt(input?.inch),
      maker: txt(input?.maker),
      state: input?.state === 'off' ? 'off' : 'use',
      why: txt(input?.why),
      decidedFrom: intOrNull(input?.decidedFrom),
      by,
      seenUpdatedAt: txt(input?.seenUpdatedAt),
    });
  } catch {
    console.warn(`${DICT_TAG} code=db_error rows=0 step=save`);
    return { ok: false, code: 'db_error', message: '저장하지 못했어요 — 잠시 뒤 다시 눌러 주세요.' };
  }
}

// ───────── 여러 줄 붙여넣기 저장(모델명·품목·인치 — 줄마다 saveModelDictRow 를 차례로 부름) ─────────
//
// 새 DB 쓰기 길 0 — 열쇠 만들기·검사·updated_at 조건은 전부 saveModelDictRow 가 합니다.
// 동시 실행 금지(차례로) · 한 요청 60줄 · 시간 벽 50초 · 구글시트 0 · revalidatePath 0.

export type ModelDictBatchLine = { model: string; item: string; inch: string };

export type ModelDictBatchOutcome =
  | { status: 'ok' }
  | { status: 'exists' }
  | { status: 'failed'; message: string }
  | { status: 'left' };

export type ModelDictBatchResult =
  | { ok: true; outcomes: ModelDictBatchOutcome[]; tooMany: boolean }
  | { ok: false; code: 'not_same_site' | 'not_configured' | 'no_name' | 'empty'; message: string };

const BATCH_WALL_MS = 50_000;

export async function saveModelDictBatch(input: { lines: ModelDictBatchLine[]; by: string }): Promise<ModelDictBatchResult> {
  const user = await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  if (!isSupabaseConfigured()) {
    return { ok: false, code: 'not_configured', message: '앱 DB 설정이 없어 저장하지 못해요.' };
  }
  const by = txt(user?.name).trim() || txt(input?.by).trim().slice(0, 50);
  if (by === '') return { ok: false, code: 'no_name', message: '쓰는 분 이름을 적어 주세요.' };
  const all = Array.isArray(input?.lines) ? input.lines : [];
  if (all.length === 0) return { ok: false, code: 'empty', message: '저장할 줄이 없어요.' };
  const lines = all.slice(0, MODEL_DICT_PASTE_MAX);

  const t0 = Date.now();
  const outcomes: ModelDictBatchOutcome[] = [];
  let okN = 0;
  for (const ln of lines) {
    if (Date.now() - t0 > BATCH_WALL_MS) {
      outcomes.push({ status: 'left' });
      continue;
    }
    try {
      const r = await saveModelDictRow({
        model: txt(ln?.model),
        item: txt(ln?.item),
        inch: txt(ln?.inch),
        maker: '',
        state: 'use',
        why: '여러 줄 붙여넣기',
        decidedFrom: null,
        by,
      });
      if (r.ok) {
        okN += 1;
        outcomes.push({ status: 'ok' });
      } else if (r.code === 'exists') {
        outcomes.push({ status: 'exists' });
      } else {
        outcomes.push({ status: 'failed', message: r.message });
      }
    } catch {
      outcomes.push({ status: 'failed', message: '저장하지 못했어요 — 잠시 뒤 다시 눌러 주세요.' });
    }
  }
  console.info(`${DICT_TAG} code=batch rows=${lines.length} ok=${okN} ms=${Date.now() - t0}`);
  return { ok: true, outcomes, tooMany: all.length > MODEL_DICT_PASTE_MAX };
}
