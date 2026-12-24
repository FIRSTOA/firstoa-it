import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import WithdrawalListPage from '@/components/withdrawal/WithdrawalListPage';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { listWithdrawalReports } from './actions';

export const dynamic = 'force-dynamic';

const MENU = '반출 보고';
const TITLE = '📥 반출 보고';
const NOTE = '현장에서 회수한 IT 기기(데스크탑·노트북·모니터·빔프로젝트·기타주변기기)를 사진·자산번호로 보고 — 임대리스트와 이어 카톡방에 알림';

/**
 * 반출(회수) 보고 목록 — Supabase 만 읽음(구글시트 읽기 없음 — CLAUDE.md 속도 절).
 * 설계 docs/tasks/2026-11-30-it-withdrawal-report.md §6 PC 목록.
 */
export default async function Page() {
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu={MENU} title={TITLE} note={NOTE}>
        <SetupGuide schemaFile="supabase/withdrawal_schema.sql" />
      </Shell>
    );
  }
  const initial = await listWithdrawalReports();
  return (
    <Shell activeMenu={MENU} title={TITLE} note={NOTE}>
      <WithdrawalListPage initial={initial} />
    </Shell>
  );
}
