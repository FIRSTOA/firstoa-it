import OverhaulPage from '@/components/overhaul/OverhaulPage';
import SetupGuide from '@/components/SetupGuide';
import Shell from '@/components/Shell';
import { isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
/** [저장]·위치 적기가 IT재고에 기기마다 쓰고(12대 넘으면 3초씩) 시트 거울도 같은 요청 — apply.ts·actions.ts FUNCTION_MAX_MS 와 맞춤 */
export const maxDuration = 300;

const MENU = '오버홀 사양';
const TITLE = '🧰 오버홀 사양';
const NOTE = '오버홀 때 PC 정보 원문을 붙여 넣으면 부품·사양을 읽어 앱에 기록 — 시리얼 대조·오버홀 끝 판정·선반 위치 적기';

/**
 * 오버홀 사양 — 틀만(설계 docs/tasks/2026-12-10-spec-paste-overhaul.md V1·V3★).
 * page 에서는 시트·DB 를 읽지 않음(CLAUDE.md 속도 절) — 화면(OverhaulPage)이 열 때 loadOverhaulBoard 액션으로 읽음.
 * 로그인 붙일 때 같이 막을 곳: 이 화면 · app/overhaul/actions.ts(V22).
 */
export default function Page() {
  if (!isSupabaseConfigured()) {
    return (
      <Shell activeMenu={MENU} title={TITLE} note={NOTE}>
        <SetupGuide schemaFile="supabase/overhaul_specs_schema.sql" />
      </Shell>
    );
  }
  return (
    <Shell activeMenu={MENU} title={TITLE} note={NOTE}>
      <OverhaulPage />
    </Shell>
  );
}
