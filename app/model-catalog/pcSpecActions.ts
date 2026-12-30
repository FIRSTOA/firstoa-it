'use server';

/**
 * 품목항목 'PC 모델 사양' — 우리 노트북·데스크탑을 모델마다 모아 사양(CPU·RAM·SSD·HDD)·인치·대수를 보여 줌. 설계 2026-12-23 조각 B.
 * 읽기만 · 구글시트 호출 0 · revalidatePath 0 · throw 대신 { ok:false, code, message }.
 * 브라우저로 가는 값 = 모은 글자·숫자뿐(자산번호·시리얼·위치·비고 없음). 탭을 처음 누를 때 1번 + 🔄 만(폴링 0).
 * 로그인 붙일 때: 이 파일 전부(첫 줄 requireUser 는 이미 있음).
 *
 * 2026-12-30(설계 docs/tasks/2026-12-30-model-catalog-from-stock.md M12): 노트북 **인치·`사전에 없음`** 을
 * 옆 탭 '품목 목록'·IT 재고 리스트와 **같은 계산기**로 — 사전 `readModelScreenEntries()`(앱 줄 맨 앞) +
 * `derive.fillBlankScreen`(보이는 인치)·`deriveScreenInch`(사전 인치). 예전엔 느슨한 열쇠 사전(`readModelDict`)을 봐서
 * 같은 화면 두 탭이 같은 모델에 다른 답을 낼 수 있었음. `pcModelSpec.ts` 입력 모양은 안 바꿈.
 */
import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import {
  isStockStoreError,
  readModelDictRows,
  readModelScreenEntries,
  readStockAssetsFields,
} from '@/lib/inventory/assetStore';
import { deriveScreenInch, fillBlankScreen } from '@/lib/inventory/derive';
import { catalogModelKey } from '@/lib/inventory/itemCatalog';
import { appRowsByMatchKey, inchFromOf } from '@/lib/inventory/modelStockList';
import { buildPcModelSpec, type PcModelInputRow, type PcModelLine } from '@/lib/inventory/pcModelSpec';

export type PcModelSpecView = {
  ok: true;
  lines: PcModelLine[];
  excludedAssembled: number;
  excludedSoldOut: number;
  counted: number;
  unreadableTotal: number;
};
export type PcModelSpecResult =
  | PcModelSpecView
  | { ok: false; code: 'not_same_site' | 'not_configured' | 'no_table' | 'db_error'; message: string };

const TAG = '[model-catalog-pc]';

export async function loadPcModelSpec(): Promise<PcModelSpecResult> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  if (!isSupabaseConfigured()) {
    return { ok: false, code: 'not_configured', message: '앱 DB 설정이 없어 읽지 못해요.' };
  }
  const t0 = Date.now();
  try {
    const [ent, app, assets] = await Promise.all([
      readModelScreenEntries(),
      readModelDictRows(),
      readStockAssetsFields(['category', 'model', 'brand', 'spec_label', 'gubun_code', 'screen', 'location'], {
        categories: ['노트북', '데스크탑'],
      }),
    ]);
    // 사전을 못 읽으면 '사전에 없음'으로 보이지 않게 — 탭 전체를 "못 읽음"으로(M10). 예전에도 사전 사본을 못 읽으면 이 탭이 오류였음.
    if (ent.kind !== 'ok' || app.kind === 'failed') {
      console.warn(`${TAG} code=dict_failed ms=${Date.now() - t0}`);
      return {
        ok: false,
        code: 'db_error',
        message: '모델 사전을 읽지 못해 인치를 맞출 수 없어요 — 잠시 뒤 🔄 다시 읽기를 눌러 주세요.',
      };
    }
    const entries = ent.entries;
    const appByMatch = appRowsByMatchKey(app.kind === 'ok' ? app.rows : []);

    // 칸 이름을 적어 옮겨 담음(펼치기 금지). 화면크기는 **IT 재고 리스트가 보여 주는 값**(빈 칸만 사전으로 채움)
    const rows: PcModelInputRow[] = [];
    // `사전에 없음` 이 아닌 노트북 모델 열쇠 — '품목 목록'과 같은 판정(inchFromOf 가 'none' 이 아닌 것)
    const dictKeys = new Set<string>();
    for (const a of assets) {
      const category = a.category;
      const model = a.model ?? '';
      const brand = a.brand ?? '';
      const specLabel = a.spec_label ?? '';
      const stored = a.screen ?? '';
      let screen = stored;
      if (category === '노트북') {
        const fill = fillBlankScreen({ category, model, brand, screen: stored, specLabel }, entries);
        if (fill) screen = fill.screen;
        if (inchFromOf(model, deriveScreenInch(model, entries), entries, appByMatch) !== 'none') {
          dictKeys.add(catalogModelKey(model));
        }
      }
      rows.push({
        category,
        model,
        brand,
        specLabel,
        gubunCode: a.gubun_code ?? '',
        screen,
        location: a.location ?? '',
      });
    }
    const r = buildPcModelSpec(rows, dictKeys);
    console.info(`${TAG} code=ok assets=${assets.length} models=${r.lines.length} ms=${Date.now() - t0}`);
    return {
      ok: true,
      lines: r.lines,
      excludedAssembled: r.excludedAssembled,
      excludedSoldOut: r.excludedSoldOut,
      counted: r.counted,
      unreadableTotal: r.unreadableTotal,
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
        : '읽지 못했어요 — 잠시 뒤 다시 눌러 주세요.',
    };
  }
}
