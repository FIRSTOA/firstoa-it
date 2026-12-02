import { redirect } from 'next/navigation';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import WithdrawalForm, { type RewriteHeadState } from '@/components/withdrawal/WithdrawalForm';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isConfirmId } from '@/lib/withdrawal/confirmMatch';
import { parseWithdrawalId } from '@/lib/withdrawal/requestGuard';
import { createWithdrawalId, isMissingTableError, readWithdrawalReport } from '@/lib/withdrawal/store';
import { listPrepPeople } from '@/app/shipment-prep/actions';
import { getWithdrawalRewriteHead } from '../actions';

export const dynamic = 'force-dynamic';
// 보내기(서버 액션)는 이 페이지의 시간 한도를 따름 — works 읽기·카톡 넣기, ③부터는 응답 뒤 IT재고 넣기(after())까지(설계 §5-5)
export const maxDuration = 300;

const MENU = '반출 보고';

/**
 * 새 반출 보고 — 주소에 id 가 없으면 서버가 정해 `?id=` 로 보냄(사진 폴더·공개 앨범 키, 설계 §5-1·W13).
 * 이미 저장된 id 면 상세로. 구글시트는 읽지 않음.
 * `?confirm=<확인서 id>`(상세의 `같은 확인서로 나머지 보고 쓰기`) — 꼴이 맞을 때만(isConfirmId) 화면에 넘겨 그 확인서를 바로 불러옴.
 * id 를 새로 정해 보낼 때도 confirm 은 그대로 붙여 둠.
 * `?replaces=<취소된 보고 id>`(2026-12-02 — 상세의 `✍ 같은 사진으로 다시 쓰기`): uuid 꼴이면 옛 보고 머리(회수일·업체·대수·취소됨)를
 * 읽어 화면 파란 띠·미리 보기 정정 줄로(읽기만 — DB 한 줄). 보낼 때 서버가 다시 확인(V11). id 를 새로 정해 보낼 때도 그대로 붙여 둠.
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
  const confirmId = typeof sp.confirm === 'string' && isConfirmId(sp.confirm) ? sp.confirm : undefined;
  const replacesRaw = parseWithdrawalId(typeof sp.replaces === 'string' ? sp.replaces : '');
  const id = parseWithdrawalId(typeof sp.id === 'string' ? sp.id : '');
  if (!id) {
    redirect(
      `/withdrawal/new?id=${createWithdrawalId()}${confirmId ? `&confirm=${encodeURIComponent(confirmId)}` : ''}${replacesRaw ? `&replaces=${replacesRaw}` : ''}`,
    );
  }
  const replacesId = replacesRaw && replacesRaw !== id ? replacesRaw : undefined;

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

  // 대신하는 옛 보고 머리 — 못 읽으면 화면이 띠에 이유 + 🔄 다시 읽기(보내기는 막힘)
  let rewrite: RewriteHeadState | undefined;
  if (replacesId && !missingTable) {
    try {
      const r = await getWithdrawalRewriteHead(replacesId);
      rewrite = r.ok ? { status: 'done', id: replacesId, head: r.head } : { status: 'error', id: replacesId, message: r.error };
    } catch {
      rewrite = { status: 'error', id: replacesId, message: '대신할(취소한) 보고를 못 읽었어요 — 잠시 뒤 다시 읽어 주세요.' };
    }
  }

  return (
    <Shell
      activeMenu={MENU}
      title="📥 새 반출 보고"
      note="어떤 회수인가요?(영업 철수·교체 확인서 고르기 / 확인서 없이) → 사진 → 기기 → 업체·사람 → 보낼 글 확인 → 보내기"
    >
      {/* key: 주소의 ?id 만 바뀌면 Next 가 화면을 새로 만들지 않음 → 다른 보고의 칸·결과가 남지 않게 */}
      <WithdrawalForm
        key={id}
        id={id}
        people={people}
        missingTable={missingTable}
        initialConfirmId={confirmId}
        initialReplacesId={replacesId}
        initialRewrite={rewrite}
        notice={
          readError
            ? `이 보고가 이미 저장됐는지 확인하지 못했어요(${readError}) — 써도 되지만, 보낼 때 이미 저장된 보고면 그 보고를 보여 줘요.`
            : undefined
        }
      />
    </Shell>
  );
}
