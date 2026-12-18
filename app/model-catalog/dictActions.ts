'use server';

/**
 * 모델 사전으로 계산한 화면크기와 지금 값을 **견주기만** 합니다(①단계).
 * 읽기만 · 구글시트 호출 0 · revalidatePath 0 · throw 대신 { ok:false, code }.
 * 브라우저로 가는 값 = 숫자 + 예시 20줄(자산번호·모델명·지금 값·계산값·까닭) — 업체명·시리얼·비고·금액은 안 읽음.
 * 로그인 붙일 때: 이 파일 전부(첫 줄 requireUser 는 이미 있음).
 */
import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isStockStoreError, readStockAssetsFields, readSyncState } from '@/lib/inventory/assetStore';
import { readModelDict } from '@/lib/inventory/modelDict';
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
      dictRows: number;
      /** 사전 담은 때 어림(ISO) */
      dictAt: string | null;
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
    const [{ dict, mirrorRows, latestAt }, assets] = await Promise.all([
      readModelDict(),
      readStockAssetsFields(['category', 'sheet_row', 'asset_id', 'model', 'brand', 'screen', 'spec_label'], {
        categories: ['모니터', '노트북'],
      }),
    ]);
    let dictAt = latestAt;
    try {
      const st = await readSyncState();
      if (st?.last_success_at) dictAt = st.last_success_at;
    } catch {
      /* 담은 때 어림만 못 읽음 — 견주기는 계속 */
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
