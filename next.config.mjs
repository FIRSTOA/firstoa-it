/**
 * IT 업무일지 ②(설계 docs/tasks/2026-12-15-it-worklog-embed.md WL3) — 우리 주소 /gw·/gw/… 를 **IT용 그룹웨어 /gw 배포**로 넘겨 붙임
 * (works 와 같은 길 — 같은 출처라야 iframe 안 그룹웨어 로그인 쿠키가 실림). 주의: '/gw' 는 그룹웨어 자리 — 우리 화면 주소로 쓰지 말 것.
 * 목적지 = 환경값 GW_EMBED_URL(이 파일 한 곳만 읽음 · **빌드 때** 읽힘 → 넣거나 바꾸면 재배포). 비면 넘겨주기 없음(= 기능 꺼짐, 빌드는 그대로).
 * 검사 = lib/auth/groupware.ts checkGroupwareUrl 과 같은 규칙(.mjs 라 TS 를 import 못 해 여기 몇 줄로):
 *   https · 사용자/비밀번호/포트/?/# 없음 · 경로 '' 또는 '/' — 통과하면 'https://<호스트>'(출처만), 아니면 null.
 * 주소 값은 로그·저장소에 쓰지 말 것(값이 틀렸을 때도 빌드 로그엔 주소 없이 한 줄만).
 */
function gwEmbedOrigin() {
  const s = (process.env.GW_EMBED_URL ?? '').trim();
  if (!s) return null;
  let u;
  try {
    u = new URL(s);
  } catch {
    u = null;
  }
  const ok =
    u !== null &&
    u.protocol === 'https:' &&
    u.username === '' &&
    u.password === '' &&
    u.port === '' &&
    u.search === '' &&
    u.hash === '' &&
    (u.pathname === '' || u.pathname === '/') &&
    !!u.hostname &&
    !u.hostname.startsWith('.');
  if (!ok) {
    console.warn('[worklog] GW_EMBED_URL 꼴이 달라 /gw 넘겨주기를 껐어요(https 출처만 — 경로·포트·?·# 없이)');
    return null;
  }
  return `https://${u.hostname.toLowerCase()}`;
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // 홈 화면 앱(PWA) — Next 15.2+는 일반 브라우저에 메타데이터를 <body>로 늦게 흘려보내는데(streaming metadata),
  // 그러면 Chrome이 <link rel="manifest">를 무시해 설치가 안 되고 아이폰 apple-* 태그도 못 읽음.
  // 모든 브라우저를 "HTML 제한 봇"으로 쳐서 메타데이터를 <head>에 바로 넣게 함. 이 설정은 메타데이터 위치만
  // 바꾸고 화면의 Suspense 스트리밍(틀 먼저 띄우기)은 그대로. 우리 메타데이터는 고정값이라 기다릴 것도 없음.
  htmlLimitedBots: /.*/,
  experimental: {
    // 기본 1MB라 사진 OCR(실재고 조사/판매/입고/반출확인서)이 전부 바로 막혔음(실측: "Body
    // exceeded 1 MB limit"). 클라이언트에서 lib/imageResize.ts로 먼저 줄여 보내지만, 여유를
    // 두기 위해 서버 쪽 한도도 같이 올려둠.
    serverActions: { bodySizeLimit: '8mb' },
  },
  // IT 업무일지 ② — 위 gwEmbedOrigin 머리 주석. 환경값이 없거나 틀리면 빈 목록(넘겨주기 없음)
  async rewrites() {
    const origin = gwEmbedOrigin();
    if (!origin) return [];
    return [
      { source: '/gw', destination: `${origin}/gw` },
      { source: '/gw/:path*', destination: `${origin}/gw/:path*` },
    ];
  },
};

export default nextConfig;
