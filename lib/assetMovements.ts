/** 자산 이동 이력 (Supabase asset_movements 테이블) — 앱 안에서 쓰는 형태(camelCase) */
export type AssetMovement = {
  id: string;
  assetNumber: string;
  category: string;
  movedAt: string;
  fromLocation: string | null;
  toLocation: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  actor: string;
  memo: string;
  /** 기록 때 세부 구분·사양·모델(안 남은 옛 줄은 '') */
  detailCode: string;
  specLabel: string;
  model: string;
};

/** 화면 표 한 줄 — 구분·사양이 어디서 왔나(record 기록 / pair 같은 기기 10분 안 짝 줄 / none 없음 → 지금 값으로 채울 수 있음) */
export type HistoryRow = AssetMovement & { whatFrom: 'record' | 'pair' | 'none' };

/** Supabase `asset_movements` 테이블 행 (snake_case) — 새 3칸은 SQL 전엔 없음 */
export type AssetMovementRow = {
  id: string;
  asset_number: string;
  category: string;
  moved_at: string;
  from_location: string | null;
  to_location: string | null;
  from_status: string | null;
  to_status: string | null;
  actor: string;
  memo: string;
  detail_code?: string | null;
  spec_label?: string | null;
  model?: string | null;
};

export function rowToAssetMovement(row: AssetMovementRow): AssetMovement {
  return {
    id: row.id,
    assetNumber: row.asset_number,
    category: row.category,
    movedAt: row.moved_at,
    fromLocation: row.from_location,
    toLocation: row.to_location,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    actor: row.actor,
    memo: row.memo,
    detailCode: row.detail_code ?? '',
    specLabel: row.spec_label ?? '',
    model: row.model ?? '',
  };
}
