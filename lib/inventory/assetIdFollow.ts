import 'server-only';
/**
 * 자산번호 바꾸기 ③ — 시트를 바꾼 **뒤에** 앱 DB(Supabase)만 새 번호로 따라 옮김
 * (설계 docs/tasks/2026-12-17-asset-id-change.md §3-2 "따라감" 여섯, A18).
 *
 * 규칙:
 *  - 구글시트·바깥에는 한 글자도 안 씀. 예외를 던지지 않음(시트 바꾸기는 이미 끝난 뒤) — 실패한 항목만 null.
 *  - targets 가 false 인 항목은 건드리지 않고 null.
 *  - **새 번호 줄이 이미 있으면 그 항목은 통째로 건너뜀**(덮어쓰지 않음 — 남의 기기 기록과 섞이면 되돌릴 수 없음). 결과 0.
 *  - 표 없음(42P01/PGRST205)·칸 없음(42703/PGRST204)이면 그 항목만 null.
 *  - 로그 `[asset-id-change]` + 항목 이름·code·건수·ms 만. 자산번호·업체명 금지. Supabase 오류는 code 만.
 */
import {
  ASSET_PURCHASE_INFO_TABLE,
  RENTAL_ASSET_ASSIGNMENTS_TABLE,
  STOCK_RESERVE_MARKS_TABLE,
  SW_SEATS_TABLE,
  ZONE_STATUS_TABLE,
  createAdminClient,
  isSupabaseConfigured,
} from '@/lib/supabase/server';
import { moveOverhaulAssetKey } from '@/lib/overhaulSpec/store';

export type FollowTargets = {
  purchase: boolean;
  zone: boolean;
  assign: boolean;
  reserveMark: boolean;
  overhaul: boolean;
  swSeat: boolean;
};
/** 숫자 = 옮긴 줄 수(새 번호 줄이 있어 건너뛰면 0), null = 안 함·표 없음·실패 */
export type FollowResult = Record<keyof FollowTargets, number | null>;

const TAG = '[asset-id-change]';

type Spec = { table: string; col: string; oldVals: string[]; newVals: string[]; setVal: Record<string, string> };

/** 새 번호 줄이 하나라도 있으면 건너뜀 → 0. 없으면 옛 번호 줄을 옮김 → 줄 수. 실패·표 없음·칸 없음 → null */
async function moveColumn(name: string, s: Spec): Promise<number | null> {
  const t0 = Date.now();
  try {
    const sb = createAdminClient();
    const ex = await sb.from(s.table).select('*', { count: 'exact', head: true }).in(s.col, s.newVals);
    if (ex.error) {
      console.warn(TAG, name, 'exists', ex.error.code);
      return null;
    }
    if ((ex.count ?? 0) > 0) {
      console.log(TAG, name, 'skip_new_exists', `${Date.now() - t0}ms`);
      return 0;
    }
    const up = await sb.from(s.table).update(s.setVal).in(s.col, s.oldVals).select(s.col);
    if (up.error) {
      console.warn(TAG, name, 'update', up.error.code);
      return null;
    }
    const n = (up.data ?? []).length;
    console.log(TAG, name, 'moved', n, `${Date.now() - t0}ms`);
    return n;
  } catch (e) {
    console.warn(TAG, name, 'throw', (e as { code?: string } | null)?.code ?? 'unknown');
    return null;
  }
}

const uniq = (a: string[]) => [...new Set(a.filter((v) => v !== ''))];

export async function followAssetId(args: {
  oldKey: string;
  oldAssetId: string;
  newKey: string;
  newAssetId: string;
  category: string;
  targets: FollowTargets;
}): Promise<FollowResult> {
  const out: FollowResult = { purchase: null, zone: null, assign: null, reserveMark: null, overhaul: null, swSeat: null };
  const oldKey = String(args.oldKey ?? '');
  const newKey = String(args.newKey ?? '');
  const oldId = String(args.oldAssetId ?? '').trim();
  const newId = String(args.newAssetId ?? '').trim();
  if (!oldKey || !newKey || !oldId || !newId || oldKey === newKey) return out;
  if (!isSupabaseConfigured()) return out;
  const t = args.targets;
  const idOld = uniq([oldId, oldKey]);
  const idNew = uniq([newId, newKey]);

  if (t.purchase) {
    out.purchase = await moveColumn('purchase', {
      table: ASSET_PURCHASE_INFO_TABLE, col: 'asset_id', oldVals: idOld, newVals: idNew, setVal: { asset_id: newId },
    });
  }
  if (t.zone) {
    out.zone = await moveColumn('zone', {
      table: ZONE_STATUS_TABLE, col: 'asset_id', oldVals: idOld, newVals: idNew, setVal: { asset_id: newId },
    });
  }
  if (t.assign) {
    out.assign = await moveColumn('assign', {
      table: RENTAL_ASSET_ASSIGNMENTS_TABLE, col: 'asset_id', oldVals: idOld, newVals: idNew, setVal: { asset_id: newId },
    });
  }
  if (t.reserveMark) {
    out.reserveMark = await moveColumn('reserve_mark', {
      table: STOCK_RESERVE_MARKS_TABLE, col: 'asset_key', oldVals: [oldKey], newVals: [newKey],
      setVal: { asset_key: newKey, asset_id: newId },
    });
  }
  if (t.swSeat) {
    // 좌석의 pc_asset_code 는 앱이 대문자·공백 제거해 저장(= 열쇠 꼴)
    out.swSeat = await moveColumn('sw_seat', {
      table: SW_SEATS_TABLE, col: 'pc_asset_code', oldVals: [oldKey], newVals: [newKey], setVal: { pc_asset_code: newKey },
    });
  }
  if (t.overhaul) {
    const t0 = Date.now();
    try {
      const r = await moveOverhaulAssetKey({ oldKey, newKey, newAssetId: newId });
      out.overhaul = r.failed > 0 ? null : r.moved;
      console.log(TAG, 'overhaul', `moved=${r.moved} skipped=${r.skipped} failed=${r.failed}`, `${Date.now() - t0}ms`);
    } catch (e) {
      console.warn(TAG, 'overhaul', 'throw', (e as { code?: string } | null)?.code ?? 'unknown');
      out.overhaul = null;
    }
  }
  return out;
}
