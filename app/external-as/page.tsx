import { Suspense } from 'react';
import ExternalAsHome from '@/components/externalAs/ExternalAsHome';
import Shell from '@/components/Shell';
import { EXTERNAL_AS_WRITE_ENABLED } from '@/lib/externalAs/config';

export const dynamic = 'force-dynamic';
// 지우기 = 한 건 읽기(8초) + 쓰기(9초) — 서버 액션도 이 화면 한도를 따름
export const maxDuration = 30;

const MENU = '외부AS이관';
const TITLE = '🔧 외부AS이관';
const NOTE = EXTERNAL_AS_WRITE_ENABLED
  ? '유지보수업체에 넘긴 고객 AS 목록이에요(복합기 백오피스와 같은 목록). IT 건은 여기서 등록·고치기, 복합기 건은 보기만 돼요. 고객 담당자 연락처가 보이니 주소를 아무에게나 주지 마세요.'
  : '유지보수업체에 넘긴 고객 AS 목록이에요(복합기 백오피스와 같은 목록). 지금은 보기만 돼요. 고객 담당자 연락처가 보이니 주소를 아무에게나 주지 마세요.';

export default function Page() {
  return (
    <Shell activeMenu={MENU} title={TITLE} note={NOTE}>
      <Suspense fallback={null}>
        <ExternalAsHome />
      </Suspense>
    </Shell>
  );
}
