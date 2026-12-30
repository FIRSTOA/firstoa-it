'use server';

/**
 * 품목항목 '품목 목록' — IT 재고에 있는 모델을 모아 인치(어디서 왔나)·대수·구분을 보여 줌.
 * 설계 docs/tasks/2026-12-30-model-catalog-from-stock.md §5 (결정 표 M1~M14).
 * 읽기만 · **앱 DB 만**(구글시트 호출 0) · revalidatePath 0 · throw 대신 { ok:false, code, message }.
 * 브라우저로 가는 값 = 모은 글자·숫자 + 앱 사전 줄(✎ 창이 씀 — loadModelDictRows 와 같은 모양).
 * 자산번호·시리얼·위치·비고는 안 나감. 탭을 열 때 1번 + 🔄 + ✎ 저장 뒤 1번(폴링 0).
 * 로그인 붙일 때: 이 파일 전부(첫 줄 requireUser 는 이미 있음).
 */
import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import {
  isStockStoreError,
  readModelDictRows,
  readModelScreenEntries,
  readModelScreenRows,
  readStockAssetsFields,
  type ModelDictRow,
  type ModelScreenRow,
  type StockReadColumn,
} from '@/lib/inventory/assetStore';
import { MODEL_DICT_USE_MIRROR } from '@/lib/inventory/itemCatalogConfig';
import {
  buildStockModelList,
  type DictOnlyLine,
  type StockModelCounts,
  type StockModelInputRow,
  type StockModelLine,
  type StockModelMirrorRow,
} from '@/lib/inventory/modelStockList';

export type StockModelListView = {
  ok: true;
  lines: StockModelLine[];
  dictOnly: DictOnlyLine[];
  counts: StockModelCounts;
  /** 사전을 못 읽음 — 인치 칸 '사전 못 읽음' + 빨간 띠, '새 모델'·사전 숫자는 '-'(M10) */
  dictFailed: boolean;
  /** 시트 사본(거울)을 보는 중인가 — 꺼지면 '시트 사본에서만 오는 인치' 카드 대신 '뺀 기기' */
  mirrorOn: boolean;
  /** 시트 사본 줄을 못 읽음 — '재고에 없는 사전 줄'에 시트에만 있는 줄이 빠졌을 수 있음 */
  mirrorFailed: boolean;
  /** 앱 사전 줄(✎ 창) — 스위치 꺼짐·SQL 72번 전·읽기 실패면 빈 목록 */
  appRows: ModelDictRow[];
  appNoTable: boolean;
  appOff: boolean;
};
export type StockModelListResult =
  | StockModelListView
  | { ok: false; code: 'not_same_site' | 'not_configured' | 'no_table' | 'db_error'; message: string };

const TAG = '[model-catalog-stock]';

/** 읽는 칸 — 필요한 것만(비고는 모니터 질의에만) */
const BASE_COLS: readonly StockReadColumn[] = [
  'category',
  'model',
  'brand',
  'location',
  'screen',
  'spec_label',
  'gubun_code',
  'sub_item',
];

export async function loadStockModelList(): Promise<StockModelListResult> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  if (!isSupabaseConfigured()) {
    return { ok: false, code: 'not_configured', message: '앱 DB 설정이 없어 읽지 못해요.' };
  }
  const t0 = Date.now();
  try {
    // 시트 사본 줄은 '재고에 없는 사전 줄' 표시용 — 못 읽어도 목록은 보여 줌(그 칸만 안내)
    let mirrorFailed = false;
    const mirrorRead: Promise<ModelScreenRow[]> = MODEL_DICT_USE_MIRROR
      ? readModelScreenRows().catch((err: unknown) => {
          mirrorFailed = true;
          const code = isStockStoreError(err) ? err.code : 'unknown';
          console.warn(`${TAG} code=mirror_read_fail pg=${code}`);
          return [] as ModelScreenRow[];
        })
      : Promise.resolve([] as ModelScreenRow[]);

    const [others, monitors, ent, app, mirror] = await Promise.all([
      readStockAssetsFields(BASE_COLS, { categories: ['노트북', '데스크탑', '빔프로젝트', '기타주변기기'] }),
      // 비고는 **모니터만** — 파손 메모가 상태를 '기타'로 바꾸는 갈래가 모니터에만 있음(IT 재고 리스트 상태와 같게)
      readStockAssetsFields([...BASE_COLS, 'history'], { categories: ['모니터'] }),
      readModelScreenEntries(),
      readModelDictRows(),
      mirrorRead,
    ]);

    // 앱 사전을 못 읽었으면 사전 전체를 "못 읽음"으로 — 앱 줄 없이 계산하면 앱에서 정한 인치가 시트 값으로 보입니다
    const entries = ent.kind === 'ok' && app.kind !== 'failed' ? ent.entries : null;
    const appRows = app.kind === 'ok' ? app.rows : [];

    // 칸 이름을 적어 옮겨 담음(펼치기 금지)
    const rows: StockModelInputRow[] = [];
    for (const a of others) {
      rows.push({
        category: a.category,
        model: a.model ?? '',
        brand: a.brand ?? '',
        location: a.location ?? '',
        screen: a.screen ?? '',
        specLabel: a.spec_label ?? '',
        gubunCode: a.gubun_code ?? '',
        subItem: a.sub_item ?? '',
        history: '',
      });
    }
    for (const a of monitors) {
      rows.push({
        category: a.category,
        model: a.model ?? '',
        brand: a.brand ?? '',
        location: a.location ?? '',
        screen: a.screen ?? '',
        specLabel: a.spec_label ?? '',
        gubunCode: a.gubun_code ?? '',
        subItem: a.sub_item ?? '',
        history: a.history ?? '',
      });
    }
    const mirrorRows: StockModelMirrorRow[] = mirror.map((m) => ({
      modelRaw: m.model_raw ?? '',
      item: m.item ?? '',
      maker: m.maker ?? '',
      screen: m.screen ?? '',
      sheetRow: Number(m.sheet_row) || 0,
    }));

    const r = buildStockModelList(rows, entries, appRows, mirrorRows, { mirrorOn: MODEL_DICT_USE_MIRROR });
    const dictCode = entries ? 'ok' : ent.kind === 'failed' ? `failed_${ent.code}` : 'app_failed';
    console.info(
      `${TAG} code=ok assets=${rows.length} models=${r.lines.length} dictOnly=${r.dictOnly.length} dict=${dictCode} ms=${Date.now() - t0}`,
    );
    return {
      ok: true,
      lines: r.lines,
      dictOnly: r.dictOnly,
      counts: r.counts,
      dictFailed: r.dictFailed,
      mirrorOn: MODEL_DICT_USE_MIRROR,
      mirrorFailed,
      appRows,
      appNoTable: app.kind === 'no_table',
      appOff: app.kind === 'off',
    };
  } catch (err) {
    const missing = isStockStoreError(err) && err.missingTable;
    console.warn(`${TAG} code=${missing ? 'no_table' : 'db_error'} ms=${Date.now() - t0}`);
    // Supabase 오류 글(message·details)에는 줄 값이 섞여 올 수 있어 고정 문구만
    return {
      ok: false,
      code: missing ? 'no_table' : 'db_error',
      message: missing
        ? '아직 담기 표가 없어요 — 담당자가 SQL 순서표 57번을 먼저 실행해야 해요.'
        : '품목 목록을 읽지 못했어요 — 잠시 뒤 🔄 다시 읽기를 눌러 주세요.',
    };
  }
}
