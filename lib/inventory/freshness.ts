/**
 * "이 재고 숫자는 **언제 것인가**" — 화면 위 한 줄 띠의 글자를 만드는 **순수 파일**(import 0줄).
 * 설계 docs/tasks/2026-12-17-inventory-read-from-db.md §6(화면 흐름) · §8(담기가 멈춘 줄 모름).
 *
 * 왜 필요한가: ②단계부터 몇몇 화면은 구글시트가 아니라 **앱 DB(하루~10분에 한 번 담은 사본)** 를 읽습니다.
 * 앱에서 고친 것은 바로 보이지만, **누군가 구글시트를 직접 열어 고친 값**은 다음 담기까지 안 보입니다
 * → 사용자 결정(2026-12-17 Q1): "10분 전 재고로 봐도 된다. 다만 **언제 것인지는 보여야 한다**."
 *
 * 글자는 **서버에서 한 번 만들어** 화면으로 넘깁니다(브라우저가 시계로 다시 세지 않음 — 되돌아 그릴 때 글자가
 * 달라지지 않게. 기존 `readAtText` 와 같은 방식). 그래서 `now` 를 밖에서 받습니다 → Node 로 바로 시험할 수 있습니다.
 */

/** 읽기 입구(readSource)가 돌려주는 꼬리표 중 띠에 필요한 것만 */
export type StockFreshness = {
  /** 어디서 읽었나 */
  from: 'sheets' | 'db';
  /** 이 목록이 언제 것인가(ISO). 앱 DB = 마지막 담기 성공 때, '' = 모름 */
  readAt: string;
  /** 앱 DB 를 못 읽었을 때만 쉬운 말 한 줄('' = 괜찮음) */
  error: string;
};

/** 화면이 그대로 그리는 모양 — 글자·색만(값·자산번호 없음) */
export type StockFreshnessView = {
  tone: 'muted' | 'warn' | 'bad';
  text: string;
};

/** 담은 지 이보다 오래되면 주황(한 시간) */
export const STOCK_FRESH_WARN_MS = 60 * 60 * 1000;
/** 담은 지 이보다 오래되면 빨강(하루) — 담기가 멈춘 것일 수 있음 */
export const STOCK_FRESH_BAD_MS = 24 * 60 * 60 * 1000;

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** '방금' · 'n분 전' · 'n시간 전' · 'n일 전' */
function agoText(ms: number): string {
  if (ms < MIN) return '방금';
  if (ms < HOUR) return `${Math.floor(ms / MIN)}분 전`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}시간 전`;
  return `${Math.floor(ms / DAY)}일 전`;
}

/** 한국 시각 'MM-DD HH:MM'(Intl 없이 — 이 파일은 import 0) */
function kstStamp(ms: number): string {
  const d = new Date(ms + 9 * 3600_000).toISOString();
  return `${d.slice(5, 10)} ${d.slice(11, 16)}`;
}

/**
 * 띠에 보일 글자·색. `null` = 띠를 아예 안 그림(구글시트에서 읽은 화면 — 지금과 똑같이).
 *
 * @param now 서버가 화면을 그리는 때(ms)
 */
export function stockFreshnessView(f: StockFreshness, now: number): StockFreshnessView | null {
  if (f.error) {
    return {
      tone: 'bad',
      text: `재고를 못 읽었어요 — ${f.error} 🔄 를 눌러 보시고, 계속 그러면 IT팀에 알려 주세요(화면이 "0대"로 보일 수 있어요).`,
    };
  }
  if (f.from !== 'db') return null;
  const at = f.readAt ? Date.parse(f.readAt) : NaN;
  if (!f.readAt || Number.isNaN(at)) {
    return {
      tone: 'warn',
      text: '📦 앱에 담아 둔 재고로 보고 있어요 — 언제 담았는지는 못 읽었어요. 앱에서 고친 것은 바로 보여요 · 구글시트에서 바로 고친 것은 조금 늦게 보여요.',
    };
  }
  const age = Math.max(0, now - at);
  const tone: StockFreshnessView['tone'] = age >= STOCK_FRESH_BAD_MS ? 'bad' : age >= STOCK_FRESH_WARN_MS ? 'warn' : 'muted';
  const tail =
    age >= STOCK_FRESH_BAD_MS
      ? ' 하루가 넘었어요 — 재고 DB 옮기기 화면에서 [지금 담기]를 눌러 주세요.'
      : ' 앱에서 고친 것은 바로 보여요 · 구글시트에서 바로 고친 것은 다음에 담을 때 보여요.';
  return { tone, text: `📦 ${agoText(age)} 재고 기준(${kstStamp(at)} 담음).${tail}` };
}
