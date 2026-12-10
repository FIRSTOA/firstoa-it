/**
 * 영업웹 창구 — 진행 중 읽기를 "정한 시각까지만" 기다리기(순수, import 없음 — 목록 serve.ts·기기 deviceServe.ts 가 같이 씀).
 * 2026-12-10 18:44~18:46: 구글 읽기 하나가 66·80초 걸렸는데 기다림에 끝이 없어 같이 붙은 요청이 전부 60초 504 → 영업웹 20초 시간 초과.
 * 기다림만 끊고 읽기 자체는 끊지 않음(다음 요청이 그 결과를 재사용). 담아 둔 사본은 여기 없음(두 창구가 사본을 나눠 쓰지 않음).
 */

export const TIMED_OUT: unique symbol = Symbol('timed_out');

/** p 를 deadline(Date.now() 기준 시각)까지만 기다림 — 넘으면 TIMED_OUT(p 는 끊지 않음). p 의 예외는 그대로 던짐 */
export async function waitUntilDeadline<T>(p: Promise<T>, deadline: number): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), Math.max(0, deadline - Date.now()));
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 답한 뒤 after() 에서 부름 — 진행 중 읽기가 끝나거나 deadline 이 될 때까지만 함수를 살려 둠.
 * 읽기 결과·예외 처리(담기·로그)는 읽기를 시작한 쪽이 이미 붙여 둠 — 여기선 기다리기만.
 */
export async function keepAliveUntil(pending: Promise<unknown>, deadline: number): Promise<void> {
  await waitUntilDeadline(
    pending.then(
      () => undefined,
      () => undefined,
    ),
    deadline,
  );
}
