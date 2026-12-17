import {
  OVERHAUL_COLLECT_ENABLED,
  OVERHAUL_COLLECT_KEY_ENV,
  OVERHAUL_COLLECT_LOG_TAG,
  OVERHAUL_COLLECT_MAX_BYTES,
  OVERHAUL_COLLECT_OTHER_KEY_ENVS,
  OVERHAUL_COLLECT_RETRY_AFTER_SEC,
  OVERHAUL_COLLECT_SCHEMA,
} from '@/lib/overhaulSpec/config';
import { buildCollectReply, collectFailReply, decodeCollectBody, splitCollectBody, type CollectFailCode } from '@/lib/overhaulSpec/collect';
import { runOverhaulCollect } from '@/lib/overhaulSpec/collectRun';
import { exportKeyConfigured, keyMatchesEnv, sameKeyValue } from '@/lib/stockExport/keyCheck';
import { isSupabaseConfigured } from '@/lib/supabase/server';

/**
 * 오버홀 사양 올리기 창구 — POST /api/export/overhaul/collect (설계 docs/tasks/2026-12-15-overhaul-collect.md §0 1·2 · §2).
 * 오버홀한 PC 의 수집 스크립트(CMD)가 사양 **원문 글자 그대로**(text/plain, JSON 아님) 보냅니다 — 그 PC 에는 파일을 안 남김(파이프).
 *
 * **방향만 반대** — 영업웹 창구들은 내보내기지만 이건 받는 창구입니다. 그래도 **열쇠로만 막는 바깥 창구**라 /api/export 아래에 둡니다
 *   (lib/auth/rules.ts 가 /api/export 아래를 로그인 예외로 둠 — middleware.ts·rules.ts 는 한 글자도 안 고침).
 * **requireApiUser 를 안 붙이는 자리**(CLAUDE.md 예외 — 키로만 막음). 헤더 x-export-key = 환경값 IT_OVERHAUL_COLLECT_KEY(32자 이상,
 *   다른 창구 키와 같은 값이면 안 켜짐 — 503). 비상 끄기 = config OVERHAUL_COLLECT_ENABLED=false 또는 환경값 지우고 재배포.
 *
 * 이 길은 **네이버·카톡·오버홀 시트에 안 씁니다**. IT재고는 listAllAssets 읽기 1회 + (2026-12-18 ④단계, config OVERHAUL_COLLECT_AUTO_STOCK 가 켜졌을 때만)
 * **사양(B) 한 칸**을 apply.ts 한 길로 씀 — 위치(J)·비고·수식 칸은 안 씀. 끄면 예전처럼 읽기만.
 * 응답은 읽는 쪽이 사람 눈(검은 창)이라 **text/plain 한국어** — 첫 낱말은 ASCII OK/FAIL, 기계용 신호는 HTTP 상태 + 머리 x-it-collect.
 * no-store · **CORS 헤더 없음** · POST 만(그 밖 405).
 * 로그 = `[overhaul-collect] <HTTP> <code> blocks=… saved=… …` 만(원문·자산번호·호스트네임·키 없음).
 */
export const dynamic = 'force-dynamic';
// 2026-12-18 ④단계 — 자동 처리(IT재고 사양 쓰기 왕복)가 붙어 60 → 120초. 자동 스위치가 꺼져 있으면 예전처럼 몇 초에 끝남
export const maxDuration = 120;

function reply(text: string, status: number, code: string, extra?: Record<string, string>): Response {
  return new Response(`${text}\n`, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'x-it-collect': code,
      'x-it-collect-schema': OVERHAUL_COLLECT_SCHEMA,
      ...(extra ?? {}),
    },
  });
}

function failReply(code: CollectFailCode, status: number, extra?: Record<string, string>): Response {
  return reply(collectFailReply(code, status), status, code, extra);
}

/** 본문 바이트 — 실제로 읽은 바이트가 한도를 넘으면 거기서 멈춤(Content-Length 를 믿지 않음) */
async function readBody(request: Request): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; code: 'too_big' | 'empty' }> {
  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > OVERHAUL_COLLECT_MAX_BYTES) return { ok: false, code: 'too_big' };
  if (!request.body) return { ok: false, code: 'empty' };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > OVERHAUL_COLLECT_MAX_BYTES) {
      try {
        await reader.cancel();
      } catch {
        /* 끊기 실패는 응답과 상관없음 */
      }
      return { ok: false, code: 'too_big' };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  return { ok: true, bytes };
}

/** 창구 켜짐 — 스위치 · 키 32자↑ · 다른 창구 키와 다른 값 · Supabase 설정 */
function windowState(): 'ok' | 'off' | 'not_configured' {
  if (!OVERHAUL_COLLECT_ENABLED) return 'off';
  if (!exportKeyConfigured(OVERHAUL_COLLECT_KEY_ENV)) return 'not_configured';
  if (OVERHAUL_COLLECT_OTHER_KEY_ENVS.some((other) => sameKeyValue(OVERHAUL_COLLECT_KEY_ENV, other))) return 'not_configured';
  if (!isSupabaseConfigured()) return 'not_configured';
  return 'ok';
}

export async function POST(request: Request): Promise<Response> {
  const started = Date.now();
  let http = 500;
  let code: string = 'internal';
  let detail = '';
  try {
    const state = windowState();
    if (state !== 'ok') {
      http = 503;
      code = state;
      return failReply(state, http);
    }
    if (!keyMatchesEnv(request.headers.get('x-export-key'), OVERHAUL_COLLECT_KEY_ENV)) {
      http = 401;
      code = 'unauthorized';
      return failReply('unauthorized', http);
    }

    const body = await readBody(request);
    if (!body.ok) {
      http = 400;
      code = body.code;
      return failReply(body.code, http);
    }
    detail = `bytes=${body.bytes.byteLength}`;

    const decoded = decodeCollectBody(body.bytes);
    if (!decoded.ok) {
      http = 400;
      code = decoded.code;
      return failReply(decoded.code, http);
    }
    const split = splitCollectBody(decoded.text);
    if (!split.ok) {
      http = 400;
      code = split.code;
      return failReply(split.code, http);
    }
    detail = `blocks=${split.blocks.length} charset=${decoded.charset} ${detail}`;

    const run = await runOverhaulCollect({ blocks: split.blocks, charset: decoded.charset, broken: decoded.broken });
    if (!run.ok) {
      http = run.code === 'inbox_full' || run.code === 'rate_limited' ? 429 : 503;
      code = run.code;
      return failReply(run.code, http, { 'Retry-After': String(OVERHAUL_COLLECT_RETRY_AFTER_SEC) });
    }
    http = 200;
    code = 'ok';
    const c = run.counts;
    // 건수만 — 업체명(foreign 은 **수만**)·자산번호·호스트네임·원문은 로그에 쓰지 않음
    detail = `blocks=${c.blocks} saved=${c.saved} already=${c.already} pending=${c.pending} rejected=${c.rejected} foreign=${c.foreign} auto=${c.autoOn ? `on written=${c.autoWritten} held=${c.autoHeld}` : 'off'} charset=${decoded.charset} bytes=${body.bytes.byteLength}`;
    return reply(buildCollectReply(run.lines, { broken: decoded.broken }), http, code);
  } catch {
    // runOverhaulCollect 는 던지지 않음 — 여기는 본문 받기가 끊긴 때 등. 로그는 아래 한 줄(HTTP·code)만
    http = 500;
    code = 'internal';
    return failReply('internal', http);
  } finally {
    console.log(`${OVERHAUL_COLLECT_LOG_TAG} ${http} ${code}${detail ? ` ${detail}` : ''} ${Date.now() - started}ms`);
  }
}

/** POST 말고는 405(no-store, CORS 없음) */
function methodNotAllowed(): Response {
  return reply(collectFailReply('method_not_allowed', 405), 405, 'method_not_allowed', { Allow: 'POST' });
}

export async function GET(): Promise<Response> {
  return methodNotAllowed();
}
export async function PUT(): Promise<Response> {
  return methodNotAllowed();
}
export async function PATCH(): Promise<Response> {
  return methodNotAllowed();
}
export async function DELETE(): Promise<Response> {
  return methodNotAllowed();
}
export async function OPTIONS(): Promise<Response> {
  return methodNotAllowed();
}
