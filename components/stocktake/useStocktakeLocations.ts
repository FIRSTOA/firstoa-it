'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { unstable_isUnrecognizedActionError } from 'next/navigation';
import { loadStocktakeLocations } from '@/app/stocktake/actions';
import { isLoginRequiredMessage } from '@/lib/auth/rules';

export type StocktakeLocationsState = {
  /** 조사 대상 선반(선반 열쇠 shelfKeyOf — "B1수리중"은 "B1"에 포함) — 조사 시작·남은 위치·다음 후보 */
  shelves: string[];
  /** 시트에 있는 위치 이름 그대로 — "✎ 위치 수정"에서 사람이 고르는 목록 */
  names: string[];
  loading: boolean;
  /** 한 번이라도 답을 받았는지(성공·실패 상관없이) — 받기 전엔 "남은 위치 없음"으로 보이면 안 됨 */
  loaded: boolean;
  /** 못 읽은 게 있을 때 사람에게 보여 줄 문구('' = 없음) — 옆에 [다시 읽기]를 같이 보여 줄 것 */
  notice: string;
  /** 서버에 물어보지도 못함(연결 끊김·앱이 새로 배포돼 이 화면이 옛것) — [다시 읽기]보다 화면 새로 고침이 필요할 수 있음 */
  needsRefresh: boolean;
  reload: () => void;
};

/** 읽기 한도(429)로 못 읽었을 때 저절로 한 번 더 읽기까지 — 구글 한도는 1분 단위라 30초면 대개 풀림 */
const AUTO_RETRY_MS = 30_000;
/**
 * 서버 답을 못 받았을 때(연결 끊김) 저절로 한 번 더 읽기까지. 아이폰 홈 화면 앱은 카메라 등으로 잠깐 나갔다 오면 그동안 오가던
 * 요청이 끊김("Load failed") — 서버는 답했는데 화면은 못 받음. 타이머는 앱이 다시 앞에 오면 이어서 돌아 그때 다시 읽음(추측 — 실기기 미확인).
 */
const CONNECTION_RETRY_MS = 3_000;

/**
 * 서버 액션 호출 자체가 실패했을 때(응답을 못 받음) 사람에게 보여 줄 문구.
 * - 앱이 새로 배포된 뒤 오래 열어 둔 화면(특히 핸드폰 홈 화면 앱)은 옛 화면이라 서버가 그 요청을 못 알아봄(Next "Failed to find Server Action")
 *   → [다시 읽기]로는 안 풀리고 화면을 새로 고쳐야 함.
 * - 그 밖(와이파이 끊김·앱을 잠깐 내렸다 옴 등)은 다시 해 보면 되고, 그래도 안 되면 새로 고침.
 * 조사 화면의 다른 단추(재고 반영·다음 조사 시작)도 같이 씀.
 */
export function actionFailureMessage(err: unknown, what: string): string {
  // 로그인이 끊김(문지기가 서버 액션에 401 text/plain 으로 답함 → Next 가 그 글로 오류를 냄) — 그 글 그대로
  if (err instanceof Error && isLoginRequiredMessage(err.message)) {
    return `${what}. ${err.message}`;
  }
  if (unstable_isUnrecognizedActionError(err)) {
    return `${what} — 앱이 새로 바뀌어서 이 화면이 옛것이에요. 화면을 새로 고쳐 주세요(홈 화면 앱이면 앱을 닫았다가 다시 열기).`;
  }
  return `${what} — 인터넷 연결이 끊겼을 수 있어요. 다시 해 보고, 그래도 안 되면 화면을 새로 고쳐 주세요(홈 화면 앱이면 앱을 닫았다가 다시 열기).`;
}

/**
 * 조사 대상 선반 위치(IT재고 시트 5탭에서 뽑음)를 enabled 일 때 한 번 읽습니다(reload 로 다시).
 *
 * 예전엔 page 가 그릴 때마다 읽었는데, 조사 화면은 [확인] 한 번마다 서버 액션의 revalidatePath 로 page 가
 * 다시 그려져 시트를 5번씩 또 읽었음 → 구글 읽기 한도(서비스계정 분당 60회)를 다 쓰면 못 읽은 탭이 빈 목록이
 * 되어 [조사 종료] 직후 "남은 위치가 안 뜸"(2026-11-27 신고). 그래서 page 에선 안 읽고 화면이 필요할 때만.
 * 다시 읽기가 일부만 성공하면 이미 아는 위치는 지우지 않음(합침) — 못 읽은 탭 때문에 위치가 사라지지 않게.
 *
 * 2026-12-01: 서버가 시트를 못 읽으면 지난 조사 기록의 선반으로 대신 보내 줌(빈 목록 대신). 읽기 한도 때문이면(retrySoon)
 * 30초 뒤, 서버 답을 못 받았으면(연결 끊김) 3초 뒤 저절로 한 번 더 읽음(사람이 [다시 읽기]를 누르면 그 한 번이 다시 생김).
 * 서버 답을 못 받았으면 화면 새로 고침도 권함(needsRefresh — LocationsNotice 가 [화면 새로 고침] 단추를 보여 줌).
 */
export function useStocktakeLocations(enabled: boolean): StocktakeLocationsState {
  const [shelves, setShelves] = useState<string[]>([]);
  const [names, setNames] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState('');
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // 저절로 다시 읽기는 [다시 읽기] 한 번(또는 처음 열기)마다 한 번만 — 한도가 계속 막혀 있을 때 계속 두드리지 않게
  const autoRetryLeft = useRef(1);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    setLoading(true);
    loadStocktakeLocations()
      .then((res) => {
        if (!alive) return;
        setNeedsRefresh(false);
        const autoRetry = res.retrySoon && autoRetryLeft.current > 0;
        if (autoRetry) {
          autoRetryLeft.current -= 1;
          retryTimer = setTimeout(() => setAttempt((n) => n + 1), AUTO_RETRY_MS);
        }
        const retryNote = autoRetry ? ` (${AUTO_RETRY_MS / 1000}초 뒤에 저절로 한 번 더 읽어 볼게요.)` : '';
        if (!res.ok) {
          setNotice(res.error + retryNote);
          return;
        }
        setNotice(res.warning ? res.warning + retryNote : '');
        const merge = (prev: string[], next: string[]) => (res.warning ? Array.from(new Set([...prev, ...next])).sort() : next);
        setShelves((prev) => merge(prev, res.shelves));
        setNames((prev) => merge(prev, res.names));
      })
      .catch((err: unknown) => {
        console.error('[stocktake] 위치 목록 요청 실패:', err);
        if (!alive) return;
        // 옛 화면(새 배포)이면 다시 물어봐도 같음 → 새로 고침만. 연결 끊김이면 잠시 뒤 한 번 저절로.
        const autoRetry = !unstable_isUnrecognizedActionError(err) && autoRetryLeft.current > 0;
        if (autoRetry) {
          autoRetryLeft.current -= 1;
          retryTimer = setTimeout(() => setAttempt((n) => n + 1), CONNECTION_RETRY_MS);
        }
        setNeedsRefresh(true);
        setNotice(actionFailureMessage(err, '위치 목록을 못 읽었어요') + (autoRetry ? ' (잠시 뒤에 저절로 한 번 더 읽어 볼게요.)' : ''));
      })
      .finally(() => {
        if (!alive) return;
        setLoading(false);
        setLoaded(true);
      });
    return () => {
      alive = false;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [enabled, attempt]);

  const reload = useCallback(() => {
    autoRetryLeft.current = 1;
    setAttempt((n) => n + 1);
  }, []);
  return { shelves, names, loading, loaded, notice, needsRefresh, reload };
}
