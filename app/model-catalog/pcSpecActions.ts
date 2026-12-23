'use server';

/**
 * 품목항목 'PC 모델 사양' — 우리 노트북·데스크탑을 모델마다 모아 사양(CPU·RAM·SSD·HDD)·인치·대수를 보여 줌. 설계 2026-12-23 조각 B.
 * 읽기만 · 구글시트 호출 0 · revalidatePath 0 · throw 대신 { ok:false, code, message }.
 * 브라우저로 가는 값 = 모은 글자·숫자뿐(자산번호·시리얼·위치·비고 없음). 탭을 처음 누를 때 1번 + 🔄 만(폴링 0).
 * 로그인 붙일 때: 이 파일 전부(첫 줄 requireUser 는 이미 있음).
 */
import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isStockStoreError, readStockAssetsFields } from '@/lib/inventory/assetStore';
import { readModelDict } from '@/lib/inventory/modelDict';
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
    const [{ dict }, assets] = await Promise.all([
      readModelDict(),
      readStockAssetsFields(['category', 'model', 'brand', 'spec_label', 'gubun_code', 'screen', 'location'], {
        categories: ['노트북', '데스크탑'],
      }),
    ]);
    const dictKeys = new Set<string>(dict.loose.keys());
    for (const [k, v] of dict.app) if (v.state === 'use') dictKeys.add(k);

    // 칸 이름을 적어 옮겨 담음(펼치기 금지)
    const rows: PcModelInputRow[] = assets.map((a) => ({
      category: a.category,
      model: a.model ?? '',
      brand: a.brand ?? '',
      specLabel: a.spec_label ?? '',
      gubunCode: a.gubun_code ?? '',
      screen: a.screen ?? '',
      location: a.location ?? '',
    }));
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
