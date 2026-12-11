import type { Metadata } from 'next';
import { groupwareHomeUrl, isGroupwareConfigured } from '@/lib/auth/groupware';
import { loginMessage, safeNext } from '@/lib/auth/rules';

export const metadata: Metadata = {
  title: '로그인 · FIRSTOA ERP',
  robots: { index: false, follow: false },
};

type SP = Record<string, string | string[] | undefined>;

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const err = one(sp.err);
  const why = one(sp.why);
  const bye = one(sp.bye);
  const next = safeNext(one(sp.next));

  const configured = isGroupwareConfigured();
  const gwUrl = groupwareHomeUrl();
  const msg = loginMessage(err) ?? loginMessage(why) ?? (bye === '1' ? loginMessage('bye') : null);
  const configMsg = configured ? null : loginMessage('config');
  const shown = configMsg ?? msg;

  return (
    <main className="login-page">
      <div className="login-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="login-logo" src="/icons/icon-192.png" alt="" width={72} height={72} />
        <h1 className="login-title">퍼스트전산 IT ERP</h1>
        <p className="login-sub">그룹웨어 계정으로 들어와요</p>

        {shown && (
          <div className={`login-msg login-msg-${shown.tone}`} role="status">
            {shown.text}
            {err === 'must_change' && gwUrl && (
              <a className="login-msg-link" href={gwUrl} target="_blank" rel="noopener noreferrer">
                그룹웨어 열기 ↗
              </a>
            )}
          </div>
        )}

        {configured ? (
          <a className="btn btn-primary login-btn" href={'/auth/login?next=' + encodeURIComponent(next)}>
            그룹웨어로 로그인
          </a>
        ) : (
          <span className="btn btn-primary login-btn login-btn-off" aria-disabled="true">
            그룹웨어로 로그인
          </span>
        )}

        <p className="login-note">비밀번호는 그룹웨어에서만 넣어요. 이 앱은 비밀번호를 받지 않아요.</p>
        <a className="login-manual" href="/manual">
          📖 사용설명서
        </a>
      </div>
    </main>
  );
}
