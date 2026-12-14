import NoticeListView from '@/components/notice/NoticeListView';
import Shell from '@/components/Shell';

export const dynamic = 'force-dynamic';

export default function Page() {
  return (
    <Shell activeMenu="공지·카톡 예약" title="공지" note="글·사진을 카톡방에 지금 보내거나 매일·매주 예약으로 보내요">
      <NoticeListView />
    </Shell>
  );
}
