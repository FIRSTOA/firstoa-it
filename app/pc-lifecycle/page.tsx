import { after } from 'next/server';
import { Suspense } from 'react';
import InventoryReadWarning from '@/components/InventoryReadWarning';
import PageLoading from '@/components/PageLoading';
import PcLifecyclePage from '@/components/pcLifecycle/PcLifecyclePage';
import Shell from '@/components/Shell';
import { wakeInventoryImport } from '@/lib/inventory/importFromSheets';
import { loadPcLifecycle } from '@/lib/pcLifecycle/load';
import { criteriaFromParams } from '@/lib/pcLifecycle/view';

/**
 * PC 세대·교체 검토(/pc-lifecycle) — 읽기만(시트·works·DB 쓰기 0). 설계 docs/tasks/2026-12-15-pc-generation-lifecycle.md.
 * 열 때 1번 + [다시 읽기](router.refresh) — 자동 새로 고침 없음, 시트 결과 보관 안 함.
 * 교체 기준 골라 보기는 주소 ?years=&gen= 에만(저장 안 함 — 화면이 replaceState).
 */
export const dynamic = 'force-dynamic';
// IT재고 batchGet + works(최대 15초) + 입고 대장 — 나란히
export const maxDuration = 30;

const MENU = 'PC 세대·교체 검토';
const TITLE = '🖥️ PC 세대·교체 검토';
const NOTE = '노트북·데스크탑을 CPU 세대·상태·사용 기간으로 묶어 봐요. 이 화면은 보기만 해요 — 시트·DB 어디에도 쓰지 않아요.';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const criteria = criteriaFromParams(first(sp.years), first(sp.gen));
  // 화면을 보낸 뒤 "시트 → 앱 DB 담기"를 한 번 깨웁니다(마지막 성공이 10분 안이면 아무것도 안 함).
  // 홈을 안 거치고 바로 들어와도 값이 오래되지 않게 — 실패해도 화면은 그대로 뜹니다.
  after(wakeInventoryImport);
  // 메뉴·제목은 바로 보내고, 시트·임대리스트를 읽는 동안 본문 자리에 "불러오는 중"
  return (
    <Shell activeMenu={MENU} title={TITLE} note={NOTE}>
      <Suspense fallback={<PageLoading label="IT 재고와 임대리스트를 읽는 중이에요" />}>
        <Content years={criteria.years} gen={criteria.gen} />
      </Suspense>
    </Shell>
  );
}

async function Content({ years, gen }: { years: number | null; gen: number | null }) {
  const data = await loadPcLifecycle();
  return (
    <>
      <InventoryReadWarning failed={data.inventoryFailed} consequence="이 화면의 PC 대수가 모자랄 수 있어요." />
      <PcLifecyclePage data={data} initialYears={years} initialGen={gen} />
    </>
  );
}
