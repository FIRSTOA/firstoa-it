import { redirect } from 'next/navigation';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import WithdrawalForm from '@/components/withdrawal/WithdrawalForm';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { parseWithdrawalId } from '@/lib/withdrawal/requestGuard';
import { createWithdrawalId, isMissingTableError, readWithdrawalReport } from '@/lib/withdrawal/store';
import { listPrepPeople } from '@/app/shipment-prep/actions';

export const dynamic = 'force-dynamic';
// 보내기(서버 액션)는 이 페이지의 시간 한도를 따름 — works 읽기·카톡 넣기, ③부터는 응답 뒤 IT재고 넣기(after())까지(설계 §5-5)
export const maxDuration = 300;

const MENU = '반출 보고';

/**
 * 새 반출 보고 — 주소에 id 가 없으면 서버가 정해 `?id=` 로 보냄(사진 폴더·공개 앨범 키, 설계 §5-1·W13).
 * 이미 저장된 id 면 상세로. 구글시트는 읽지 않음.
 */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu={MENU} title="📥 새 반출 보고">
        <SetupGuide schemaFile="supabase/withdrawal_schema.sql" />
      </Shell>
    );
  }
  const sp = await searchParams;
  const id = parseWithdrawalId(typeof sp.id === 'string' ? sp.id : '');
  if (!id) redirect(`/withdrawal/new?id=${createWithdrawalId()}`);

  // 이미 저장된 보고면 상세로. 표가 없으면(SQL 전) 화면이 "SQL 먼저" 안내 + 보내기·사진 막음
  let saved = false;
  let readError = '';
  let missingTable = false;
  try {
    saved = (await readWithdrawalReport(id)) !== null;
  } catch (err) {
    if (isMissingTableError(err)) missingTable = true;
    else readError = err instanceof Error ? err.message : '보고를 못 읽었어요';
  }
  if (saved) redirect(`/withdrawal/${id}`);

  // 작성자 명단(출고 준비 👥 담당자 관리) — 못 읽어도 직접 적을 수 있어서 화면은 그대로
  let people: string[] = [];
  try {
    people = (await listPrepPeople()).filter((p) => p.isActive).map((p) => p.name);
  } catch {
    people = [];
  }

  return (
    <Shell activeMenu={MENU} title="📥 새 반출 보고" note="사진 → 기기(자산번호·S/N) → 업체·사람 → 보낼 글 확인 → 보내기">
      {/* key: 주소의 ?id 만 바뀌면 Next 가 화면을 새로 만들지 않음 → 다른 보고의 칸·결과가 남지 않게 */}
      <WithdrawalForm
        key={id}
        id={id}
        people={people}
        missingTable={missingTable}
        notice={
          readError
            ? `이 보고가 이미 저장됐는지 확인하지 못했어요(${readError}) — 써도 되지만, 보낼 때 이미 저장된 보고면 그 보고를 보여 줘요.`
            : undefined
        }
      />
    </Shell>
  );
}
