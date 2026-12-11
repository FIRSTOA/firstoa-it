import ExternalAsPage from '@/components/externalAs/ExternalAsPage';
import Shell from '@/components/Shell';

export const dynamic = 'force-dynamic';

const MENU = '외부AS이관';
const TITLE = '🔧 외부AS이관';
const NOTE = '유지보수업체에 넘긴 고객 AS 목록이에요(복합기 백오피스와 같은 목록). 지금은 보기만 돼요. 고객 담당자 연락처가 보이니 주소를 아무에게나 주지 마세요.';

export default function Page() {
  return (
    <Shell activeMenu={MENU} title={TITLE} note={NOTE}>
      <ExternalAsPage />
    </Shell>
  );
}
