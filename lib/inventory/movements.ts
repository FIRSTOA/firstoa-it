import 'server-only';
import { ASSET_MOVEMENTS_TABLE, createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { AssetWhat } from './assetWhat';

export type AssetMovementInput = {
  assetNumber: string;
  category: string;
  fromLocation: string | null;
  toLocation: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  actor?: string;
  memo?: string;
  /** 기록 때 그 기기가 무엇인지(구분·사양·모델) — 안 넘기면 예전과 같은 칸만 넣음. 반출·손 메모는 안 넘김 */
  what?: AssetWhat;
};

/**
 * asset_movements 새 칸(detail_code·spec_label·model — SQL 블록) 이 아직 없어서 난 오류인가.
 * 오류 code 42703/PGRST204 **이면서** 문구에 그 칸 이름이 있을 때만(권한 오류 등은 아님).
 */
export function isMissingWhatColumns(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  if (code !== '42703' && code !== 'PGRST204') return false;
  return /(?:^|[^a-z_])(detail_code|spec_label|model)(?![a-z_])/i.test(error.message ?? '');
}

/**
 * 자산 이동 이력을 Supabase asset_movements에 기록합니다.
 *
 * 구글시트가 실제 마스터 데이터라서, 이 로깅이 실패하거나 Supabase가 아직 설정 안 돼 있어도
 * 본 작업(자산 등록/수정/삭제)이 실패하면 안 됩니다 — 그래서 예외를 던지지 않고 콘솔에 남깁니다.
 * 대신 남겼는지를 true/false 로 돌려줌(2026-11-30, 설계 pc-spec-edit §3-2-10) — 사양 바꾸기처럼
 * 이력이 중요한 곳은 false 면 화면에 주황 경고("시트는 바뀌었는데 자산 이력에 못 남겼어요"). 예전 호출부는 무시해도 됨.
 *
 * 2026-12-02: what(구분·사양·모델)을 같이 저장. 새 칸이 아직 없으면(SQL 전) 그 칸 없이 한 번만 다시 넣음 — 기록이 빠지지 않게.
 */
export async function logAssetMovement(input: AssetMovementInput): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;

  try {
    const supabase = createAdminClient();
    const base: Record<string, string | null> = {
      asset_number: input.assetNumber,
      category: input.category,
      from_location: input.fromLocation,
      to_location: input.toLocation,
      from_status: input.fromStatus,
      to_status: input.toStatus,
      actor: input.actor ?? '',
      memo: input.memo ?? '',
    };
    const what = input.what;
    const first = await supabase
      .from(ASSET_MOVEMENTS_TABLE)
      .insert(
        what
          ? { ...base, detail_code: what.detailCode ?? '', spec_label: what.specLabel ?? '', model: what.model ?? '' }
          : base,
      );
    let error = first.error;
    if (error && what && isMissingWhatColumns(error)) {
      // SQL 전 — 새 칸 없이 예전처럼(최대 1번)
      error = (await supabase.from(ASSET_MOVEMENTS_TABLE).insert(base)).error;
    }
    if (error) {
      // 오류 details 에 행 값이 들어올 수 있어 code·message 만
      console.error('[asset_movements] 이력 기록 실패:', error.code ?? '', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[asset_movements] 이력 기록 중 오류:', err);
    return false;
  }
}
