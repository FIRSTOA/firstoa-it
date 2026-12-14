import Link from 'next/link';
import NoticeDetailView from '@/components/notice/NoticeDetailView';
import Shell from '@/components/Shell';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ok = UUID_RE.test(id);
  return (
    <Shell activeMenu="공지·카톡 예약" title="공지 상세" note="글·사진을 고치고 카톡방에 보내거나 예약해요">
      {ok ? (
        <NoticeDetailView id={id.toLowerCase()} />
      ) : (
        <div className="app">
          <div className="empty-state">
            <div>📭</div>
            <div>없는 공지예요</div>
          </div>
          <p>
            <Link className="btn btn-ghost" href="/notice">
              ← 공지 목록
            </Link>
          </p>
        </div>
      )}
    </Shell>
  );
}
