import 'server-only';

/**
 * 모델 사전 — **앱 줄(it_model_dict)과 시트 사본(it_stock_model_screen)을 합쳐 읽고, 앱 줄을 쓰는 한 곳**.
 * SQL 순서표 72번 = `supabase/model_dict_schema.sql`.
 * 설계 docs/tasks/2026-12-18-item-catalog-app-source.md §4-3.
 *
 * 지킬 것
 *  - **구글시트에는 한 글자도 쓰지 않습니다**(`itemCatalogSheet.ts` 를 import 하지 말 것).
 *  - 두 열쇠는 **서버가 모델명 원문에서 다시 만듭니다** — 화면이 보낸 열쇠를 믿지 않습니다.
 *    규칙은 `itemCatalog.ts` 한 곳(정규식 사본 금지).
 *  - 인치는 `checkInch`(10~110·소수 한 자리), 품목은 `isItemCatalogCategory`(모니터·노트북)로 서버가 다시 검사합니다.
 *  - 고치기는 **방금 읽은 `updated_at` 이 같을 때만**(동시 수정은 DB 가 준 글자 그대로).
 *  - 로그는 `[model-dict] code=· rows=· ms=` 만 — 모델명·사람 이름·Supabase 오류 글을 찍지 말 것.
 *  - 진짜 삭제 없음 — 안 쓰는 줄은 `state='off'`(이 모델은 인치 없음).
 */
import { tidySpace } from '@/lib/inventory/derive';
import {
  readModelDictRows,
  readModelScreenRows,
  upsertModelDictRow,
  type ModelDictRow,
  type ModelScreenRow,
} from '@/lib/inventory/assetStore';
import {
  catalogModelKey,
  checkInch,
  formatInch,
  guessInchFromModel,
  isItemCatalogCategory,
  sheetMatchKey,
  type CatalogRowView,
  type ItemCatalogCategory,
  type ItemCatalogView,
} from '@/lib/inventory/itemCatalog';
import {
  ITEM_CATALOG_SOURCE,
  MODEL_DICT_LOG_TAG,
  MODEL_DICT_USE_MIRROR,
  MODEL_DICT_WHY_MAX,
} from '@/lib/inventory/itemCatalogConfig';
import {
  buildModelDict,
  dictRowFromApp,
  dictRowFromSheet,
  type DictSourceRow,
  type ModelDict,
} from '@/lib/inventory/modelScreen';

export type { ModelDictRow };

export type LoadedModelDict = {
  dict: ModelDict;
  /** 사본 줄 수(모델명이 빈 줄 포함) */
  mirrorRows: number;
  /** 줄 갱신 시각 중 가장 늦은 것(담은 때 어림) — ISO */
  latestAt: string | null;
  /** 앱에서 정한 줄 — 화면 배지·고치기 창이 씁니다(스위치 꺼짐·SQL 72번 전이면 빈 목록) */
  appRows: ModelDictRow[];
  /** 앱 표를 못 읽었나(읽기 실패 — 'off'·'no_table' 은 false) */
  appFailed: boolean;
  /** 앱 표가 아직 없나(SQL 72번 전) */
  appNoTable: boolean;
  /**
   * ④ 거울 끊김(`MODEL_DICT_USE_MIRROR` false) — 시트 사본을 **읽지 않았습니다**.
   * 그래서 `mirrorRows` 0 · `latestAt` null 이 **담기 실패가 아닙니다** — 화면 글을 이 칸으로 가르세요.
   */
  mirrorOff: boolean;
};

export async function readModelDict(): Promise<LoadedModelDict> {
  // ④ 거울이 끊기면 시트 사본 표를 **부르지 않습니다**(Supabase 왕복 1번 줄어듦)
  const [rows, app] = await Promise.all([
    MODEL_DICT_USE_MIRROR ? readModelScreenRows() : Promise.resolve([] as ModelScreenRow[]),
    readModelDictRows(),
  ]);

  const src: DictSourceRow[] = [];
  let latestAt: string | null = null;
  for (const r of rows) {
    const s = dictRowFromSheet(r.model_raw, r.screen, Number(r.sheet_row));
    if (s) src.push(s);
    const at = r.imported_at ?? r.updated_at;
    if (at && (!latestAt || at > latestAt)) latestAt = at;
  }

  const appRows = app.kind === 'ok' ? app.rows : [];
  for (const a of appRows) {
    const s = dictRowFromApp(a.modelRaw, a.inch, a.state);
    if (s) src.push(s);
  }

  return {
    dict: buildModelDict(src),
    mirrorRows: rows.length,
    latestAt,
    appRows,
    appFailed: app.kind === 'failed',
    appNoTable: app.kind === 'no_table',
    mirrorOff: !MODEL_DICT_USE_MIRROR,
  };
}

// ───────── 등록 창이 보는 '지금 적혀 있는 값'(④ 거울 끊은 뒤) ─────────
//
// 거울이 켜져 있는 동안은 `itemCatalogSheet.readItemCatalogView`(구글시트 1회)가 같은 모양을 만듭니다.
// 끊은 뒤에는 **앱 사전 한 번**만 읽어 같은 모양으로 채웁니다 — 구글 호출 0.
// 시트 줄 번호가 없으므로 `rowNumber`·`nextRow` 는 0 이고, 화면은 줄 번호를 글에 쓰지 않습니다.

/** 앱 사전으로 만든 뷰의 탭 이름 — 사람에게는 '시트 품목항목' 이 아니라 '모델 사전' 입니다 */
export const DICT_VIEW_TAB = '모델 사전';

export type DictCatalogViewResult = { ok: true; view: ItemCatalogView } | { ok: false; code: 'db_error' };

function viewRowOf(r: ModelDictRow): CatalogRowView {
  return {
    rowNumber: 0, // 앱 사전 줄 — 시트 줄 번호가 없습니다(화면 글에 쓰지 말 것)
    item: r.item,
    maker: r.maker,
    gubun: '',
    inchText: r.state === 'use' && r.inch != null ? formatInch(r.inch) : '',
    inchFormula: false,
    model: r.modelRaw,
    source: ITEM_CATALOG_SOURCE,
    note: r.why,
    appRow: true,
  };
}

/**
 * 그 모델이 **앱 사전**에 있는지(있으면 인치가 적혀 있는지 · 글자만 다른 줄이 있는지)를 등록 창 모양으로.
 * 읽기만 — 구글시트·다른 표 호출 0.
 * 'off'·'no_table'(SQL 72번 전)은 **빈 사전**으로 보고 뷰를 만듭니다(등록 자체는 그쪽 가드가 막습니다).
 */
export async function buildDictCatalogView(input: {
  model: string;
  category: ItemCatalogCategory;
}): Promise<DictCatalogViewResult> {
  const r = await readModelDictRows();
  if (r.kind === 'failed') return { ok: false, code: 'db_error' };
  const all = r.kind === 'ok' ? r.rows : [];

  // 담기·조회(`deriveScreenInch`)와 **같은 열쇠**로 찾습니다
  const model = tidySpace(text(input.model, MODEL_MAX));
  const matchKey = sheetMatchKey(model);
  const looseKey = catalogModelKey(model);

  const rows = matchKey === '' ? [] : all.filter((x) => x.matchKey === matchKey);
  const hit = new Set(rows.map((x) => x.id));
  // '글자만 다른 같은 모델' = 유일 열쇠(`model_key`)가 같은 줄 → 그대로 새로 넣으면 서버가 'exists' 로 거절합니다.
  //   저장된 열쇠를 그대로 봅니다(그 열쇠가 겹침 막기의 기준이라 — 다시 계산하지 않음).
  const similar = looseKey === '' ? [] : all.filter((x) => !hit.has(x.id) && x.modelKey === looseKey);

  let sample: ModelDictRow | null = null;
  for (const x of all) {
    if (x.item !== input.category) continue;
    if (x.state !== 'use' || x.inch == null) continue;
    if (!sample || x.updatedAt > sample.updatedAt) sample = x;
  }

  return {
    ok: true,
    view: {
      tab: DICT_VIEW_TAB,
      headerRow: 1,
      headerError: null,
      headerDetail: '',
      rows: rows.map(viewRowOf),
      similar: similar.map(viewRowOf),
      sample: sample ? viewRowOf(sample) : null,
      nextRow: 0,
      rowCount: all.length,
      suggestInch: guessInchFromModel(model, input.category),
    },
  };
}

// ───────── 쓰기 ─────────

export type SaveModelDictInput = {
  /** 사람이 적은 모델명 원문 — 서버가 여기서 두 열쇠를 만듭니다 */
  model: string;
  item: string;
  /** '24'·'23.8' 처럼 글자 그대로 — `state` 가 'off' 면 안 봅니다 */
  inch: string;
  maker: string;
  state: 'use' | 'off';
  why: string;
  /** 겹친 모델에서 고른 '품목항목' 시트 줄 번호(근거). 없으면 null */
  decidedFrom: number | null;
  by: string;
  /** 고치기면 화면이 본 `updated_at`(새 줄이면 비움) */
  seenUpdatedAt?: string;
};

export type SaveModelDictResult =
  | { ok: true; row: ModelDictRow }
  | {
      ok: false;
      code:
        | 'off'
        | 'no_table'
        | 'no_model'
        | 'bad_item'
        | 'bad_inch'
        | 'why_long'
        | 'no_name'
        | 'exists'
        | 'changed'
        | 'db_error';
      message: string;
    };

const MODEL_MAX = 200;
const MAKER_MAX = 100;
const BY_MAX = 50;

function text(v: unknown, max: number): string {
  return String(v ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * 앱 사전 한 줄 넣기·고치기. 화면 값을 믿지 않고 **서버가 열쇠·인치·품목을 다시 만들고 검사**합니다.
 * 구글시트 호출 0 · 다른 표 변경 0.
 */
export async function saveModelDictRow(input: SaveModelDictInput): Promise<SaveModelDictResult> {
  const t0 = Date.now();
  // ★ `tidySpace` 로 다듬고 그 글자에서 두 열쇠를 만듭니다 — 담기(`importFromSheets`)·조회(`deriveScreenInch`)가
  //   `sheetMatchKey(tidySpace(모델))` 로 찾기 때문입니다. trim 만 하면 **가운데 공백이 두 칸인 모델**의
  //   `match_key` 가 조회 열쇠와 영영 안 맞습니다(= 적어도 안 채워짐).
  const model = tidySpace(text(input.model, MODEL_MAX));
  if (model === '') {
    return { ok: false, code: 'no_model', message: '모델명을 적어 주세요.' };
  }
  const modelKey = catalogModelKey(model);
  const matchKey = sheetMatchKey(model);
  if (modelKey === '' || matchKey === '') {
    return { ok: false, code: 'no_model', message: '모델명에 글자나 숫자가 있어야 해요.' };
  }
  if (!isItemCatalogCategory(input.item)) {
    return { ok: false, code: 'bad_item', message: '품목은 모니터·노트북만 돼요.' };
  }
  const state: 'use' | 'off' = input.state === 'off' ? 'off' : 'use';
  let inch: number | null = null;
  if (state === 'use') {
    const c = checkInch(input.inch);
    if (!c.ok) {
      return {
        ok: false,
        code: 'bad_inch',
        message:
          c.reason === 'empty'
            ? '인치를 적어 주세요(예: 24).'
            : c.reason === 'decimals'
              ? '인치는 소수 한 자리까지만 돼요(예: 23.8).'
              : c.reason === 'range'
                ? '인치는 10~110 사이여야 해요.'
                : '인치는 숫자로 적어 주세요(예: 24).',
      };
    }
    inch = c.inch;
  }
  const why = text(input.why, MODEL_DICT_WHY_MAX + 1);
  if (why.length > MODEL_DICT_WHY_MAX) {
    return { ok: false, code: 'why_long', message: `까닭은 ${MODEL_DICT_WHY_MAX}자까지 적을 수 있어요.` };
  }
  const by = text(input.by, BY_MAX);
  if (by === '') {
    return { ok: false, code: 'no_name', message: '적는 분 이름을 넣어 주세요.' };
  }

  const r = await upsertModelDictRow(
    {
      modelKey,
      matchKey,
      modelRaw: model,
      item: input.item,
      inch,
      maker: text(input.maker, MAKER_MAX),
      state,
      why,
      decidedFrom:
        input.decidedFrom != null && Number.isFinite(input.decidedFrom) && input.decidedFrom > 0
          ? Math.floor(input.decidedFrom)
          : null,
      by,
    },
    input.seenUpdatedAt,
  );

  const ms = Date.now() - t0;
  if (r.kind === 'ok') {
    console.info(`${MODEL_DICT_LOG_TAG} code=ok rows=1 ms=${ms}`);
    return { ok: true, row: r.row };
  }
  console.warn(`${MODEL_DICT_LOG_TAG} code=${r.kind} rows=0 ms=${ms}`);
  if (r.kind === 'off') {
    return { ok: false, code: 'off', message: '지금은 앱 사전 고치기가 꺼져 있어요.' };
  }
  if (r.kind === 'no_table') {
    return { ok: false, code: 'no_table', message: '아직 표가 없어요 — 담당자가 SQL 순서표 72번을 먼저 실행해야 해요.' };
  }
  if (r.kind === 'exists') {
    return { ok: false, code: 'exists', message: '이미 있는 모델이에요 — 목록에서 그 줄을 고쳐 주세요.' };
  }
  if (r.kind === 'changed') {
    return { ok: false, code: 'changed', message: '그 사이 누가 고쳤어요 — 다시 읽고 고쳐 주세요.' };
  }
  return { ok: false, code: 'db_error', message: '저장하지 못했어요 — 잠시 뒤 다시 눌러 주세요.' };
}
