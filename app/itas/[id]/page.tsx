import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { listStaffNames } from '@/app/actions';
import ItasDetailView from '@/components/itas/ItasDetailView';
import PageLoading from '@/components/PageLoading';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { loadItasDetail } from '@/lib/itas/work';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
/**
 * 이 page 의 서버 액션·after() 시간 한도(M36·C7): 저장 뒤 CS 로 보내기 = 잠금 기다림 ≤ 50초 + 키 조회 25초 + R2 30초,
 * 단추 보내기 = 키 + R2. lib/itas/push.ts RUN_BUDGET_MS 와 같이 볼 것.
 */
export const maxDuration = 120;

const MENU = 'ITAS 접수·처리';

/**
 * ITAS 상세 — 주소 /itas/<우리 접수 id>. 같은 접수로 합쳐진(흡수된) 줄의 옛 주소는 남은 줄로 넘김(K13).
 * 읽기만 — 처리 줄은 화면이 열린 뒤 openItasTicket 이 만듦.
 */
async function Body({ id }: { id: string }) {
  const [res, names] = await Promise.all([loadItasDetail(id), listStaffNames()]);
  if (res && 'redirectTo' in res) redirect(res.redirectTo);
  if (res && 'failed' in res) {
    if (res.failed.code === 'no_table') return <SetupGuide schemaFile="supabase/itas_schema.sql" />;
    return (
      <div className="app itas-page">
        <div className="itas-band is-warn" role="alert">
          <span>{res.failed.error}</span>
        </div>
      </div>
    );
  }
  if (!res) {
    return (
      <div className="app itas-page">
        <div className="itas-band is-warn" role="alert">
          <span>접수를 찾을 수 없어요 — 주소가 틀렸거나 지워졌어요.</span>
        </div>
      </div>
    );
  }
  return <ItasDetailView initialTicket={res.ticket} initialWork={res.work} staffNames={names} />;
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu={MENU} title="🛠 ITAS 접수">
        <SetupGuide schemaFile="supabase/itas_schema.sql" />
      </Shell>
    );
  }
  return (
    <Shell activeMenu={MENU} title="🛠 ITAS 접수">
      <Suspense fallback={<PageLoading />}>
        <Body id={id} />
      </Suspense>
    </Shell>
  );
}
