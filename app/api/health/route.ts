import { loadSystemStatus, type Tone } from '@/lib/homeDashboard';

/**
 * 공개 상태 창구(로그인 없이 GET) — 배포 확인·운영 점검용(그룹웨어 로그인 설계 G21).
 * 값만: 오류 글·이름·업체·주소·키 없음(detail 은 보내지 않음), 구글시트는 안 읽음.
 * 서버 인스턴스마다 60초 재사용 + 진행 중 읽기 Promise 공유.
 */
export const dynamic = 'force-dynamic';

type HealthTile = { key: string; tone: Tone; value: string };
type HealthBody = { ok: boolean; commit: string; checkedAt: string; tiles: HealthTile[] };

const REUSE_MS = 60_000;
let cached: { at: number; body: HealthBody } | null = null;
let inflight: Promise<HealthBody> | null = null;

async function build(): Promise<HealthBody> {
  const all = await loadSystemStatus({ sheet: false });
  const tiles: HealthTile[] = all.filter((t) => t.key !== 'deploy').map((t) => ({ key: t.key, tone: t.tone, value: t.value }));
  return {
    ok: !tiles.some((t) => t.tone === 'bad'),
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? 'local',
    checkedAt: new Date().toISOString(),
    tiles,
  };
}

const HEADERS = { 'Cache-Control': 'no-store' } as const;

export async function GET(): Promise<Response> {
  try {
    if (cached && Date.now() - cached.at < REUSE_MS) return Response.json(cached.body, { headers: HEADERS });
    if (!inflight) {
      inflight = build()
        .then((body) => {
          cached = { at: Date.now(), body };
          return body;
        })
        .finally(() => {
          inflight = null;
        });
    }
    const body = await inflight;
    return Response.json(body, { headers: HEADERS });
  } catch {
    return Response.json({ ok: false, code: 'status_unavailable' }, { status: 500, headers: HEADERS });
  }
}

function notAllowed(): Response {
  return new Response(null, { status: 405, headers: { ...HEADERS, Allow: 'GET' } });
}
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
