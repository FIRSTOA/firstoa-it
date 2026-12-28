'use server';

/**
 * '품목항목'(모델 사전) 보기 — 앱 DB 표 it_stock_model_screen 한 표만 읽습니다.
 * 읽기만 · 구글시트 호출 0 · revalidatePath 0 · throw 대신 { ok:false, code }.
 * 로그인 붙일 때: 이 파일 전부(첫 줄 requireUser 는 이미 있음).
 */
import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isStockStoreError, readModelScreenRows, readSyncState } from '@/lib/inventory/assetStore';
import { MODEL_DICT_USE_MIRROR } from '@/lib/inventory/itemCatalogConfig';
import { toCatalogLine, type CatalogLine } from '@/lib/inventory/modelCatalogView';

export type ModelCatalogResult =
  | {
      ok: true;
      lines: CatalogLine[];
      /** 마지막으로 시트에서 담은 시각(없으면 줄 갱신 시각 중 가장 늦은 것) — ISO */
      syncedAt: string | null;
      /**
       * ④ 거울 끊김(`MODEL_DICT_USE_MIRROR` false) — 이 표는 **더 안 담깁니다**(멈춘 옛 사본).
       * 화면이 "하루 한 번 담아요" 라고 말하면 거짓입니다.
       */
      mirrorOff: boolean;
    }
  | { ok: false; code: 'not_same_site' | 'not_configured' | 'no_table' | 'db_error'; message: string };

const TAG = '[model-catalog]';

export async function loadModelCatalog(): Promise<ModelCatalogResult> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  if (!isSupabaseConfigured()) {
    return { ok: false, code: 'not_configured', message: '앱 DB 설정이 없어 모델 사전을 읽지 못해요.' };
  }
  const t0 = Date.now();
  try {
    const rows = await readModelScreenRows();
    let syncedAt: string | null = null;
    // ④ 거울을 끊으면 담기 성공 시각은 **기기 줄** 시각이라 이 표와 상관없습니다
    //   (멈춘 사본에 오늘 시각이 붙어 "방금 담았다"로 보임) → 줄 갱신 시각 중 가장 늦은 것만 씁니다.
    if (MODEL_DICT_USE_MIRROR) {
      try {
        const st = await readSyncState();
        syncedAt = st?.last_success_at ?? null;
      } catch {
        syncedAt = null;
      }
    }
    if (!syncedAt) {
      for (const r of rows) {
        const at = r.imported_at ?? r.updated_at;
        if (at && (!syncedAt || at > syncedAt)) syncedAt = at;
      }
    }
    console.info(`${TAG} code=ok rows=${rows.length} ms=${Date.now() - t0}`);
    return { ok: true, lines: rows.map(toCatalogLine), syncedAt, mirrorOff: !MODEL_DICT_USE_MIRROR };
  } catch (err) {
    if (isStockStoreError(err)) {
      console.warn(`${TAG} code=${err.missingTable ? 'no_table' : 'db_error'} ms=${Date.now() - t0}`);
      // Supabase 오류 글(message·details)에는 표의 줄 값이 섞여 올 수 있어 화면에 그대로 내보내지 않습니다
      return {
        ok: false,
        code: err.missingTable ? 'no_table' : 'db_error',
        message: err.missingTable
          ? '아직 담기 표가 없어요 — 담당자가 SQL 순서표 57번을 먼저 실행해야 해요.'
          : '모델 사전을 읽지 못했어요 — 잠시 뒤 🔄 다시 읽기를 눌러 주세요.',
      };
    }
    console.warn(`${TAG} code=db_error ms=${Date.now() - t0}`);
    return { ok: false, code: 'db_error', message: '모델 사전을 읽지 못했어요 — 잠시 뒤 다시 눌러 주세요.' };
  }
}
