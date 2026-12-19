import { Suspense } from 'react';
import ConsumablesPage from '@/components/consumables/ConsumablesPage';
import PageLoading from '@/components/PageLoading';
import Shell from '@/components/Shell';
import { listConsumables } from '@/lib/consumablesStore';

export const dynamic = 'force-dynamic';

export default async function Page() {
  // 메뉴·제목은 바로 보내고, 앱 DB 를 읽는 동안 본문 자리에 "불러오는 중"을 보여 줍니다.
  return (
    <Shell activeMenu="소모품 가격표" title="🧰 소모품 가격표" note="IT 소모품 판매 단가 기준표 — 이 화면(앱 DB)이 원본이에요">
      <Suspense fallback={<PageLoading label="소모품 가격표를 읽는 중이에요" />}>
        <ConsumablesContent />
      </Suspense>
    </Shell>
  );
}

async function ConsumablesContent() {
  const read = await listConsumables();
  if (!read.ok) {
    return (
      <div className="app">
        <div className="panel setup" style={{ paddingBottom: '20px' }}>
          <h2>{read.code === 'no_table' ? '🗄️ SQL 68번을 먼저 실행해 주세요' : '⚠️ 소모품 가격표를 못 읽었어요'}</h2>
          <div className="setup-alert">{read.error}</div>
          {read.code === 'no_table' && (
            <p>
              `supabase/consumables_schema.sql` 전체를 IT 웹앱 Supabase 의 SQL Editor 에서 한 번 실행한 뒤 이 화면을 새로 고쳐 주세요.
            </p>
          )}
        </div>
      </div>
    );
  }
  return <ConsumablesPage items={read.items} notice={read.notice} />;
}
