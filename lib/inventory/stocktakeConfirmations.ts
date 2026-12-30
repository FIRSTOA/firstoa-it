import 'server-only';
import {
  buildConfirmationMapFromRows,
  buildStocktakeVerdictMap,
  readAllStocktakePages,
  STOCKTAKE_CONFIRMATION_COLUMNS,
  STOCKTAKE_VERDICT_COLUMNS,
  type StocktakeConfirmation,
  type StocktakeConfirmationSourceRow,
  type StocktakeVerdict,
  type StocktakeVerdictSourceRow,
} from '@/lib/stocktake';
import { createAdminClient, isSupabaseConfigured, STOCKTAKE_TABLE } from '@/lib/supabase/server';

/**
 * 실재고조사(/stocktake) 결과로 "실재고체크완료" 배지(IT재고 리스트)와 "1차 수량 체크"
 * (재고 현황판)가 공유하는 조회표. 조사 세션은 DATA_SOURCE(시트/Supabase) 설정과 무관하게
 * 항상 Supabase에 있으므로, Supabase가 설정돼 있을 때만 시도합니다.
 *
 * 조사 기록은 페이지로 끝까지 읽음 — 예전 select('*') 는 순서 없이 1000줄에서 잘려서, 기록이 1000건을 넘으면
 * (2026-11-27 834건, 하루 약 14건) 무작위로 일부 조사의 확인 기록이 빠져 배지·2차 검증이 사라졌을 것.
 * 칸은 쓰는 것만, 순번 오름차순(읽는 사이 새 줄이 생겨도 안 밀림).
 * 못 읽으면 예전처럼 빈 표(화면 전체를 죽이지 않음) — 대신 서버 로그에 남김(예전엔 아무 기록 없이 비었음).
 */
export async function loadStocktakeConfirmations(): Promise<Record<string, StocktakeConfirmation>> {
  if (!isSupabaseConfigured()) return {};
  const supabase = createAdminClient();
  const { rows, error } = await readAllStocktakePages<StocktakeConfirmationSourceRow>((from, to) =>
    supabase
      .from(STOCKTAKE_TABLE)
      .select(STOCKTAKE_CONFIRMATION_COLUMNS)
      .order('seq', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to)
      .returns<StocktakeConfirmationSourceRow[]>(),
  );
  if (error) {
    console.error('[stocktake] 실재고체크 조회표 읽기 실패:', error.code ?? '-', error.message);
    return {};
  }
  return buildConfirmationMapFromRows(rows);
}

export type StocktakeVerdictLoad = {
  /** 장비(자산번호 원문)마다 가장 최근 조사 사건 — 못 읽으면 빈 표 */
  verdicts: Record<string, StocktakeVerdict>;
  /** 조사 기록을 못 읽었음 — 화면이 "숫자가 전부 '조사 안 함'으로 보일 수 있어요" 띠를 띄움(빈 표를 성공처럼 넘기지 않게) */
  failed: boolean;
};

/**
 * 재고 현황판(2026-12-30 — 실재고 조사 기준 타일 판)이 쓰는 조사 결과 — 장비마다 **가장 최근 사건 하나**(봄·못 봄).
 * 설계 docs/tasks/2026-12-30-inventory-status-stocktake.md §4-1. 위 loadStocktakeConfirmations(IT 재고 리스트 ✅ 배지)는
 * 그대로 두고 옆에 따로 — 칸 2개(status·started_at)만 더 읽음, 페이지로 끝까지·순번 오름차순은 같음.
 * 못 읽으면 빈 표 + failed(로그는 code 만).
 */
export async function loadStocktakeVerdicts(): Promise<StocktakeVerdictLoad> {
  if (!isSupabaseConfigured()) return { verdicts: {}, failed: false };
  const supabase = createAdminClient();
  const { rows, error } = await readAllStocktakePages<StocktakeVerdictSourceRow>((from, to) =>
    supabase
      .from(STOCKTAKE_TABLE)
      .select(STOCKTAKE_VERDICT_COLUMNS)
      .order('seq', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to)
      .returns<StocktakeVerdictSourceRow[]>(),
  );
  if (error) {
    console.error('[stocktake] 재고 현황판 조사 결과 읽기 실패 code=', error.code ?? '-');
    return { verdicts: {}, failed: true };
  }
  return { verdicts: buildStocktakeVerdictMap(rows), failed: false };
}
