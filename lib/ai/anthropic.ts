import 'server-only';
import Anthropic from '@anthropic-ai/sdk';

/*
 * Claude API 부르기 공통부(server-only) — 2026-12-16 lib/itas/ai.ts 에서 옮김(설계 docs/tasks/2026-12-16-ai-subscription-auto.md §5-3).
 *  - **`@anthropic-ai/sdk` import 는 저장소 전체에서 이 파일 하나.** 글 하나 보내고 정해진 모양(json_schema)의 글 하나를 받는 일만 함.
 *    (lib/ocr.ts·lib/priceSearch.ts 는 예전부터 fetch 로 따로 부름 — 여기로 옮기지 않았음)
 *  - 부르는 곳 = ITAS AI 안내(lib/itas/ai.ts) · AI 구독 결제 예상 설명(lib/aiSubscription/outlookRun.ts). 모델·effort·시간·글자 한도는 **부르는 쪽이** 정함.
 *  - thinking·temperature·top_p·미리 채우기 없음, 자동 재시도 0(한 번 누름 = 요금 한 번). 거절되면 다른 모델로 넘기는 서버 쪽 fallback 만 켬.
 *    이 요청의 칸을 바꾸면 ITAS 안내도 같이 바뀜 — 한쪽만 바꾸려면 입력 칸으로 받을 것.
 *  - 예외를 던지지 않음 — 실패는 code 로. 로그·한도·저장·답 검사는 부르는 쪽이(여기서는 아무것도 안 적음).
 *  - 'use client' 파일이 이 파일을 import 하지 말 것(server-only 라 빌드가 멈춤).
 */

export type ClaudeCall = {
  model: string;
  maxTokens: number;
  effort: 'low' | 'medium';
  timeoutMs: number;
  system: string;
  user: string;
  /** 답 모양(JSON Schema) — 모양은 지켜지지만 글자 수·개수·내용은 부르는 쪽이 다시 검사 */
  schema: Record<string, unknown>;
};

export type ClaudeFailCode = 'timeout' | 'overloaded' | 'api_error';

export type ClaudeReply =
  | { kind: 'ok'; text: string; stop: string | null; model: string; inTok: number | null; outTok: number | null }
  | { kind: 'err'; code: ClaudeFailCode; http: number | null };

function apiKey(): string {
  return (process.env.ANTHROPIC_API_KEY ?? '').trim();
}
/** 열쇠(ANTHROPIC_API_KEY)가 들어 있는지 — 값은 밖으로 안 나감 */
export function hasClaudeKey(): boolean {
  return apiKey() !== '';
}

/** 모델 이름 글자 정리 — DB 검사 ^[a-z0-9.\-]{0,80}$ 에 맞춤 */
function cleanModel(v: unknown): string {
  return (typeof v === 'string' ? v : '').toLowerCase().replace(/[^a-z0-9.-]/g, '-').slice(0, 80);
}
const tokenCount = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);

/** SDK 오류 → code(문구 비교 없음 — 타입 클래스로) */
function failOf(err: unknown): { code: ClaudeFailCode; http: number | null } {
  if (err instanceof Anthropic.APIConnectionTimeoutError) return { code: 'timeout', http: null };
  if (err instanceof Anthropic.APIConnectionError) return { code: 'api_error', http: null };
  if (err instanceof Anthropic.RateLimitError) return { code: 'overloaded', http: 429 };
  if (err instanceof Anthropic.OverloadedError) return { code: 'overloaded', http: 529 };
  if (err instanceof Anthropic.InternalServerError && err.type === 'overloaded_error') {
    return { code: 'overloaded', http: typeof err.status === 'number' ? err.status : null };
  }
  if (err instanceof Anthropic.APIError) {
    const http = typeof err.status === 'number' ? err.status : null;
    return { code: http === 529 ? 'overloaded' : 'api_error', http };
  }
  return { code: 'api_error', http: null };
}

/** Claude 한 번. 답 글은 JSON 이어야 하지만 여기서는 풀지 않음(stop 이 refusal·max_tokens 인지 부르는 쪽이 먼저 봄) */
export async function callClaude(c: ClaudeCall): Promise<ClaudeReply> {
  try {
    const client = new Anthropic({ apiKey: apiKey() });
    const msg = await client.beta.messages.create(
      {
        model: c.model,
        max_tokens: c.maxTokens,
        system: c.system,
        messages: [{ role: 'user', content: c.user }],
        output_config: { effort: c.effort, format: { type: 'json_schema', schema: c.schema } },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      },
      { timeout: c.timeoutMs, maxRetries: 0 },
    );
    // 글 블록만 이어 붙임(생각·fallback 등 다른 블록은 건너뜀)
    const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    return {
      kind: 'ok',
      text,
      stop: msg.stop_reason ?? null,
      model: cleanModel(msg.model),
      inTok: tokenCount(msg.usage?.input_tokens),
      outTok: tokenCount(msg.usage?.output_tokens),
    };
  } catch (err) {
    return { kind: 'err', ...failOf(err) };
  }
}
