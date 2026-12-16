import 'server-only';
/**
 * 수리 보냄 조회표 — 입고 대장(`it_receiving_log`)의 `수리입고예정 · 입고대기` 줄을 읽습니다.
 * 사용자 요청(2026-12-17) "입고대기에 수리입고 대기면 메인화면에 수리중에도 카운트가 되어야해".
 * 판정·상수는 순수 `lib/inventory/repairPendingRules.ts`(Node 로 바로 시험됨) — 이 파일은 읽기만.
 *
 * 지킬 것
 *  - **읽기만** — 쓰기 0 · 구글시트 0 · 네이버·카톡 0 · `revalidatePath` 0 · 폴링 0(화면을 그릴 때 한 번).
 *  - `select('*')` 금지 — `id,asset_id,created_at,vendor` 네 칸만(매입가·담당자·비고·발주 링크는 안 읽음).
 *  - Supabase 는 한 번에 1000줄 → **페이지로 끝까지**(잘리면 오래된 수리 건이 빠져 숫자가 모자람).
 *  - 표가 없거나 못 읽어도 **빈 표**를 돌려줌(화면을 죽이지 않음) — 대신 로그 `[repair-pending]` code·건수·ms 만.
 *  - 색인 `it_receiving_log_status_idx`·`it_receiving_log_kind_idx` 가 이미 있어 **새 SQL 없음**.
 *
 * 세 화면(IT 재고 리스트 `/` · 홈 IT 재고 카드 · 재고 현황판)이 **이 파일 + attachRepairPending** 하나를 같이 써서
 * 숫자가 갈라지지 않게 합니다.
 */
import { attachRepairPending, repairKeyOf, type RepairPendingMap } from './repairPendingRules';
import { createAdminClient, isSupabaseConfigured, RECEIVING_TABLE } from '@/lib/supabase/server';
import type { Asset } from '@/lib/types';

const LOG = '[repair-pending]';
const PENDING = '입고대기';
const KIND = '수리입고예정';
/** 브라우저로 가는 칸은 vendor 까지뿐 — 그 밖 칸은 읽지도 않음 */
const COLS = 'id,asset_id,created_at,vendor';
/** 1000줄씩 몇 쪽까지(실제 수리 입고대기가 이만큼 쌓이지는 않음) */
const MAX_PAGES = 20;
/** 수리처 글자 길이(배지 툴팁에만) */
const VENDOR_MAX = 40;

type Raw = { id: string; asset_id: string | null; created_at: string | null; vendor: string | null };

/**
 * 자산번호 열쇠 → 가장 **오래된**(먼저 보낸) `수리입고예정 · 입고대기` 줄.
 * 같은 번호가 여럿이면 먼저 보낸 것을 남겨 "30일 넘음" 판정이 안전한 쪽(더 오래된 쪽)으로 기울게 합니다.
 */
export async function loadRepairPendingMap(): Promise<RepairPendingMap> {
  if (!isSupabaseConfigured()) return {};
  const started = Date.now();
  const map: RepairPendingMap = {};
  let rows = 0;
  try {
    const supabase = createAdminClient();
    for (let page = 0; page < MAX_PAGES; page++) {
      const from = page * 1000;
      const { data, error } = await supabase
        .from(RECEIVING_TABLE)
        .select(COLS)
        .eq('status', PENDING)
        .eq('kind', KIND)
        // 오래된 것부터 — 먼저 온 줄이 열쇠를 차지합니다(아래 `if (!map[key])`)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + 999);
      if (error) {
        console.error(`${LOG} code=${error.code ?? 'db_error'} 건수=${rows} ms=${Date.now() - started}`);
        return {};
      }
      const got = (data ?? []) as unknown as Raw[];
      rows += got.length;
      for (const r of got) {
        const key = repairKeyOf(r.asset_id);
        if (!key) continue; // 자산번호 없는 줄(구매입고처럼 번호가 안 적힌 수리 건)은 IT재고와 못 이음
        if (map[key]) continue;
        map[key] = {
          sentAt: r.created_at ?? '',
          vendor: String(r.vendor ?? '').trim().slice(0, VENDOR_MAX),
        };
      }
      if (got.length < 1000) break;
    }
  } catch (err) {
    console.error(`${LOG} code=${(err as { code?: string } | null)?.code ?? 'throw'} ms=${Date.now() - started}`);
    return {};
  }
  console.log(`${LOG} code=ok 건수=${Object.keys(map).length}/${rows} ms=${Date.now() - started}`);
  return map;
}

/**
 * IT재고 목록에 "수리 보냄" 표시를 붙여 돌려줍니다(읽기 1번 + 순수 붙이기).
 * 홈 IT 재고 카드·재고 현황판처럼 목록을 다 읽은 뒤에 부르는 곳에서 씁니다 —
 * `/`(IT 재고 리스트)는 시트 읽기와 같이 돌리려고 `loadRepairPendingMap()` 을 Promise.all 에 넣고
 * `attachRepairPending` 을 직접 부릅니다(같은 두 함수).
 */
export async function withRepairPending(items: Asset[]): Promise<Asset[]> {
  const map = await loadRepairPendingMap();
  return attachRepairPending(items, map, Date.now());
}
