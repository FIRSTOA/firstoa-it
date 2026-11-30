import Link from 'next/link';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import WithdrawalDetail from '@/components/withdrawal/WithdrawalDetail';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { parseWithdrawalId } from '@/lib/withdrawal/requestGuard';
import { getWithdrawalReport } from '../actions';

export const dynamic = 'force-dynamic';
// 카톡 다시 보내기(서버 액션)도 이 페이지의 시간 한도를 따름. ③부터 재고 다시 넣기(after())도 여기서 — 확인서 상세와 같게
export const maxDuration = 300;

const MENU = '반출 보고';

/** 반출 보고 상세 — Supabase 만 읽음(구글시트 읽기 없음). 없는 id 면 안내(아직 안 보낸 보고면 이어 쓰기) */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu={MENU} title="📥 반출 보고">
        <SetupGuide schemaFile="supabase/withdrawal_schema.sql" />
      </Shell>
    );
  }
  const res = await getWithdrawalReport(raw);
  if (res.ok) {
    const r = res.report;
    return (
      <Shell activeMenu={MENU} title={`📥 ${r.company || r.companyFull || '반출 보고'}`} note="반출 보고 상세 — 카톡 상태·기기·사진">
        <WithdrawalDetail key={r.id} initial={r} />
      </Shell>
    );
  }

  const id = parseWithdrawalId(raw);
  return (
    <Shell activeMenu={MENU} title="📥 반출 보고">
      <div className="app wd-page">
        <div className={res.missingTable ? 'wd-error' : 'panel wd-sec'} role={res.missingTable ? 'alert' : undefined}>
          <p style={{ margin: '0 0 10px' }}>
            {res.missingTable
              ? res.error
              : res.notFound
                ? '이 보고를 찾지 못했어요. 지운 보고이거나, 아직 보내지 않은(쓰던) 보고일 수 있어요.'
                : `보고를 못 읽었어요 — ${res.error}`}
          </p>
          <div className="wd-topbar" style={{ margin: 0 }}>
            <Link href="/withdrawal" className="btn btn-ghost wd-btn">
              ← 목록
            </Link>
            {res.notFound && id && (
              <Link href={`/withdrawal/new?id=${id}`} className="btn btn-primary wd-btn">
                쓰던 보고 이어 쓰기
              </Link>
            )}
          </div>
        </div>
      </div>
    </Shell>
  );
}
