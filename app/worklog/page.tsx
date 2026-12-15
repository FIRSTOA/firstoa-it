import Shell from '@/components/Shell';
import WorklogFrame from '@/components/worklog/WorklogFrame';
import { WORKLOG_EMBED_ENABLED } from '@/lib/worklog/config';
import { WORKLOG_LINKS } from '@/lib/worklog/links';
import { safeWorklogPath } from '@/lib/worklog/rules';
import { worksGroupwareUrl } from '@/lib/works/appUrl';

export const dynamic = 'force-dynamic';

type SP = { p?: string | string[] };

export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.p) ? sp.p[0] : sp.p;
  const path = safeWorklogPath(raw);
  const activeMenu = WORKLOG_LINKS.find((l) => l.path === path)?.label ?? '홈';

  return (
    <Shell activeMenu={activeMenu} title="📝 업무일지">
      {WORKLOG_EMBED_ENABLED ? (
        <WorklogFrame path={path} />
      ) : (
        <div className="app">
          <div className="panel wl-off">
            <p className="wl-off-msg">
              업무일지를 이 화면 안에서 여는 연결을 준비 중이에요. 지금은 ERP(works) 새 창으로 열려요.
            </p>
            <div className="wl-off-links">
              {WORKLOG_LINKS.map((l) => (
                <a
                  key={l.path}
                  className="btn"
                  href={worksGroupwareUrl(l.path)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {l.label} ↗
                </a>
              ))}
            </div>
          </div>
        </div>
      )}
    </Shell>
  );
}
