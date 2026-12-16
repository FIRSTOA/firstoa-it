import 'server-only';

/**
 * AI 구독 결제 — 날짜별 달러 환율(1달러 = 몇 원)을 밖에서 읽어 옴. 읽기만, 저장 안 함(2026-12-16 사용자 "환율은 그때그때마다 달라서 너가 그 날짜 기준으로").
 * 출처 = 유럽중앙은행 고시 환율(frankfurter.dev — 열쇠 없음, 무료). 나가는 것은 **기간과 통화 이름뿐**(금액·서비스·영수증은 안 보냄).
 * 영업일만 있음(주말·휴일은 앞 영업일 값 — money.dayRateOf). 그날 값은 한국 시각 자정 무렵 나옴 → 오늘 결제는 어제 환율로 보이다가 다음 날 바뀔 수 있음.
 * 못 읽으면 **던지지 않고 빈 것**({}) — 그때는 기본 환율로 계산하거나 "환율을 못 읽음"으로 보임.
 */
import { addDaysYmd } from '@/lib/contracts/renewal';
import { daysFromRates } from './money';

const API = 'https://api.frankfurter.dev/v1';
/** 화면이 읽는 24개월보다 조금 넉넉히(첫날이 휴일이어도 앞 영업일이 있게) */
const BACK_DAYS = 800;
const TIMEOUT_MS = 4_000;
const KEEP_MS = 3 * 60 * 60 * 1000;
/** 실패하면 잠깐은 다시 부르지 않음 — 저쪽이 멈춘 동안 화면을 열 때마다 기다리지 않게 */
const RETRY_MS = 2 * 60 * 1000;

let kept: { days: Record<string, number>; from: string; at: number } | null = null;
let failedAt = 0;

/** 날짜('YYYY-MM-DD') → 환율. today = 한국 오늘 */
export async function loadDailyUsdKrw(today: string): Promise<Record<string, number>> {
  const from = `${addDaysYmd(today, -BACK_DAYS).slice(0, 7)}-01`;
  const now = Date.now();
  if (kept && kept.from === from && now - kept.at < KEEP_MS) return kept.days;
  if (now - failedAt < RETRY_MS) return kept?.days ?? {};
  try {
    const res = await fetch(`${API}/${from}..?base=USD&symbols=KRW`, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`http_${res.status}`);
    const days = daysFromRates(await res.json());
    if (Object.keys(days).length === 0) throw new Error('empty');
    kept = { days, from, at: now };
    failedAt = 0;
    console.info(`[ai-receipts] 날짜 환율 code=ok 날=${Object.keys(days).length} ms=${Date.now() - now}`);
    return days;
  } catch (err) {
    failedAt = now;
    const code = err instanceof Error ? (/^(http_\d+|empty)$/.test(err.message) ? err.message : err.name) : 'error';
    console.warn(`[ai-receipts] 날짜 환율 실패 code=${code} ms=${Date.now() - now}`);
    return kept?.days ?? {};
  }
}
