import type { Metadata } from 'next';
import { readSessionSecret } from '@/lib/auth/config';
import { safeNext } from '@/lib/auth/rules';
import LoginForm from '@/components/auth/LoginForm';

export const metadata: Metadata = {
  title: '로그인 · FIRSTOA ERP',
  robots: { index: false, follow: false },
};

type SP = Record<string, string | string[] | undefined>;

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** 주소로 오는 글 code(err·why·bye) — 아는 글자만 넘김(나머지는 무시) */
const CODE_RE = /^[a-z_]{1,20}$/;

/**
 * 로그인 화면 — WORK(ERP)와 같은 사번·이름·비밀번호로 들어옴(사용자 결정 2026-12-21 "다른웹앱과 똑같이 바꿔").
 * 칸·제출은 components/auth/LoginForm.tsx → POST /auth/work. 세션 비밀(IT_SESSION_SECRET)이 없으면 칸을 막고 안내.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const err = one(sp.err);
  const why = one(sp.why);
  const bye = one(sp.bye);
  const next = safeNext(one(sp.next));
  const raw = err ?? why ?? (bye === '1' ? 'bye' : undefined);
  const initialCode = raw && CODE_RE.test(raw) ? raw : null;
  const configured = readSessionSecret() !== null;

  return (
    <main className="login-page">
      <div className="login-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="login-logo" src="/icons/icon-192.png" alt="" width={72} height={72} />
        <h1 className="login-title">퍼스트전산 IT ERP</h1>
        <p className="login-sub">WORK(ERP) 계정으로 들어와요</p>

        <LoginForm next={next} initialCode={initialCode} disabled={!configured} />

        <p className="login-note">WORK 에 로그인할 때와 같은 사번·이름·비밀번호를 넣어요. 비밀번호는 WORK 에 확인만 하고 이 앱에 저장하지 않아요.</p>
        <a className="login-manual" href="/manual">
          📖 사용설명서
        </a>
      </div>
    </main>
  );
}
