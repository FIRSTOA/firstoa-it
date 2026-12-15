import AiSubHome from '@/components/aiSubscription/AiSubHome';
import Shell from '@/components/Shell';
import { getSessionUser } from '@/lib/auth/session';
import { kstTodayYmd } from '@/lib/contracts/renewal';

/**
 * AI 구독 결제(/ai-subscription) — 어사이드가 메일에서 모은 결제 영수증을 사람이 붙여넣어 저장하고 숫자로 봄.
 * 설계 docs/tasks/2026-12-15-ai-subscription-mail.md §7. 로그인한 사람만(시험 모드여도) — 사람이 없으면 데이터를 안 읽음.
 * 숫자는 화면이 열릴 때 서버 액션으로 1번 읽음(useAiSubscription) — 여기서는 오늘 날짜와 탭만 넘김.
 */
export const dynamic = 'force-dynamic';
// 미리보기·저장(서버 액션)도 이 화면 한도를 따름 — 영수증 500줄까지 DB 에서 찾고 넣음
export const maxDuration = 30;

const TABS = ['dash', 'list', 'import', 'settings'] as const;
type Tab = (typeof TABS)[number];

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const raw = (await searchParams).tab;
  const tab: Tab = TABS.find((t) => t === (Array.isArray(raw) ? raw[0] : raw)) ?? 'dash';
  const user = await getSessionUser();
  return (
    <Shell activeMenu="AI 구독 결제" title="AI 구독 결제" note="Claude·ChatGPT 같은 서비스의 결제 영수증을 모아 달마다 얼마 나가는지 봐요">
      {user ? (
        <AiSubHome today={kstTodayYmd()} initialTab={tab} />
      ) : (
        <div className="panel">
          <div className="empty-state">
            <div aria-hidden="true">🔒</div>
            <div>로그인한 사람만 볼 수 있어요</div>
            <a className="btn btn-primary" style={{ display: 'inline-flex', marginTop: 14 }} href={`/login?next=${encodeURIComponent('/ai-subscription')}`}>
              로그인하기
            </a>
          </div>
        </div>
      )}
    </Shell>
  );
}
