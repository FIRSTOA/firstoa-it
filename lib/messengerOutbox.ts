import 'server-only';

/**
 * 메신저 Supabase outbox 에 { room, text } 한 줄 → 카톡봇이 polling 해서 그 방으로 보냄.
 * 출고 준비(app/shipment-prep/reportActions.ts 안 비공개 enqueueOutbox)와 같은 요청·같은 환경값 — 그쪽은 안 바꾸고 안 씀
 * ('use server' 파일에서 꺼내 export 하면 누구나 부르는 서버 액션이 되므로 새 server-only 파일, 설계 W10).
 * 지금 부르는 곳: 반출 보고 lib/withdrawal/store.ts deliverWithdrawalKakao, 입고 보고 lib/receivingReport/store.ts deliverReceivingKakao(2026-12-02),
 * ITAS 처리 보고 lib/itas/reportStore.ts deliverItasReportKakao(2026-12-11 — 스위치 ITAS_REPORT_KAKAO_ENABLED, 같은 날 켬),
 * 공지 lib/notice/sendStore.ts deliverNoticeKakao(2026-12-14 — 지금 보내기·다시 보내기·예약 깨움, 스위치 NOTICE_KAKAO_ENABLED 12-14 켬·NOTICE_SCHEDULE_ENABLED 12-15 켬),
 * 자산기번 발번 lib/assetNo/kakaoStore.ts deliverAssetNoKakao(2026-12-18 — 번호를 뽑으면 '자산기번 출력방'에, 스위치 ASSET_NO_KAKAO_ENABLED),
 * AI 구독 결제 자동 받기 멈춤 알림 lib/aiSubscription/watchStore.ts deliverAiWatchKakao(2026-12-30 — 평일 10:40·11:40 점검, 'IT 공지방'에 하루 한 통,
 *   스위치 lib/aiSubscription/watchConfig.ts AI_WATCH_MODE — 'test' 로 배포, 'on' 은 사용자 "켜" + integration-rules 뒤) — 여섯 곳.
 *
 * 규칙(설계 §8 A 보강): 호출 1번 = INSERT 1줄 · 재시도 없음 · 8초 시간 제한 · 응답 본문은 읽지 않음(로그·오류 문구에도 안 실음).
 * 실패하면 throw — 오류 객체에 판정용 값을 붙임(형식은 export 하지 않음 — 부르는 쪽이 이 두 칸만 읽음):
 *   outboxStatus?: number      받은 HTTP 상태(받았을 때만)
 *   outboxMaybeQueued: boolean true = 큐에 들어갔을 수도 있음(시간 초과·연결 끊김·5xx) → 되돌리지 말 것
 *                              false = 확실히 안 들어감(설정 없음·4xx 거절)
 */

const MESSENGER_URL = (process.env.MESSENGER_SUPABASE_URL || 'https://kkdiihazgzesbqxjytqv.supabase.co').replace(/\/+$/, '');
const TIMEOUT_MS = 8000;

function outboxError(message: string, info: { status?: number; maybeQueued: boolean }): Error {
  return Object.assign(new Error(message), { outboxStatus: info.status, outboxMaybeQueued: info.maybeQueued });
}

export async function enqueueOutbox(room: string, text: string): Promise<void> {
  const key = process.env.MESSENGER_SUPABASE_ANON_KEY;
  if (!key) throw outboxError('카톡 발송 설정(MESSENGER_SUPABASE_ANON_KEY)이 없어요.', { maybeQueued: false });

  let res: Response;
  try {
    res = await fetch(`${MESSENGER_URL}/rest/v1/outbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}`, Prefer: 'return=minimal' },
      body: JSON.stringify({ room, text }),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const timedOut = name === 'TimeoutError' || name === 'AbortError';
    throw outboxError(timedOut ? '시간 초과' : '연결 끊김', { maybeQueued: true });
  }
  // 본문은 읽지 않음(값·원문이 오류 문구·로그로 새지 않게 — return=minimal 이라 성공 본문도 비어 있음)
  if (res.ok) return;
  // 4xx = PostgREST 가 받지 않음(확실한 거절). 408(요청 시간 초과)은 애매해서 "들어갔을 수도"로 봄. 5xx·그 밖도 "들어갔을 수도".
  const definite = res.status >= 400 && res.status < 500 && res.status !== 408;
  throw outboxError(`HTTP ${res.status}`, { status: res.status, maybeQueued: !definite });
}
