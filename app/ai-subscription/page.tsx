import AiSubHome from '@/components/aiSubscription/AiSubHome';
import Shell from '@/components/Shell';
import { getSessionUser } from '@/lib/auth/session';
import { kstTodayYmd } from '@/lib/contracts/renewal';

/**
 * AI 구독 결제(/ai-subscription) — 어사이드가 메일에서 모은 결제 영수증을 사람이 붙여넣어 저장하고 숫자로 봄.
 * 설계 docs/tasks/2026-12-15-ai-subscription-mail.md §7. 로그인 없이 열림(2026-12-16 사용자 결정 — 로그인을 'on' 으로 켜면 문지기가 저절로 잠금).
 * 숫자는 화면이 열릴 때 서버 액션으로 1번 읽음(useAiSubscription) — 여기서는 오늘 날짜·탭·로그인 이름(있을 때)만 넘김.
 */
export const dynamic = 'force-dynamic';
// 미리보기·저장(서버 액션)도 이 화면 한도를 따름 — 영수증 500줄까지 DB 에서 찾고 넣음.
// 60 = 예상 설명 [다시 쓰기](AI 답을 최대 40초 기다림)
export const maxDuration = 60;

const TABS = ['dash', 'list', 'import', 'settings'] as const;
type Tab = (typeof TABS)[number];

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const raw = (await searchParams).tab;
  const tab: Tab = TABS.find((t) => t === (Array.isArray(raw) ? raw[0] : raw)) ?? 'dash';
  const user = await getSessionUser();
  return (
    <Shell activeMenu="AI 구독 결제" title="AI 구독 결제" note="Claude·ChatGPT 같은 서비스의 결제 영수증을 모아 달마다 얼마 나가는지 봐요">
      <AiSubHome today={kstTodayYmd()} initialTab={tab} userName={user?.name ?? ''} />
    </Shell>
  );
}
