import type { Metadata } from 'next';
import AutoIntake from '@/components/aiSubscription/AutoIntake';

/**
 * AI 결제 자동 넣기(어사이드 전용) — 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §3-2.
 * 일부러 Shell·메뉴·링크 없음, 단추는 [저장] 하나. 값은 화면이 열린 뒤 서버 액션으로 1번 읽음(같은 사이트 확인 때문에 여기서 부르지 않음).
 */
export const dynamic = 'force-dynamic';
// 저장(서버 액션)이 이 화면 한도를 따름
export const maxDuration = 60;
export const metadata: Metadata = { title: 'AI 결제 자동 넣기', robots: { index: false, follow: false } };

export default function Page() {
  return <AutoIntake />;
}
