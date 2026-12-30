/**
 * 임대리스트 사본(`it_rental_list`)이 **언제 것인지** 보여 주는 글 — 순수(import 0).
 * `node --experimental-strip-types` 로 바로 돌려 볼 수 있습니다.
 *
 * ★ `synced_at` 의 최댓값은 **"마지막으로 값이 바뀐 때"** 입니다 — "마지막으로 대조·반영을 누른 때"가
 *   아닙니다. 반영(`app/rentals/actions.ts buildSyncPlan`)이 **바뀐 줄만** upsert 하므로,
 *   아무것도 안 바뀐 반영은 이 시각을 안 올립니다. 글에도 그렇게 적습니다.
 *
 * 사본은 **저절로 갱신되지 않습니다** — 사람이 `firstoa-works 대조` → `반영` 을 눌러야 들어옵니다.
 */

/** 제목 줄 아래 기본 안내(사본이 비었거나 시각을 못 읽었을 때도 이것만) */
export const RENTAL_NOTE_BASE = 'firstoa-works 의 로컬 사본 — firstoa-works 대조로 동기화해요';

const KST_WHEN = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const KST_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });

/** 한국 날짜 YYYY-MM-DD — 로컬 Date 로 세지 말 것(서버가 UTC 라 하루 어긋남) */
function kstDay(ms: number): string {
  return KST_DAY.format(new Date(ms));
}

/** 두 한국 날짜 사이 일수(달력 기준 — 시분은 안 봄) */
function daysBetween(fromYmd: string, toYmd: string): number {
  const a = Date.parse(`${fromYmd}T00:00:00Z`);
  const b = Date.parse(`${toYmd}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

/**
 * `12-29 14:30` 꼴(한국). ko-KR 의 `format` 은 `12. 29. 14:30` 처럼 점을 넣어 글자를 바꿔 치면
 * 날짜와 시각이 붙어 버립니다(`12-29-14:30`) — 조각을 **직접 꺼내** 조립합니다.
 */
export function rentalSyncWhen(syncedAt: string | null | undefined): string {
  const t = Date.parse(String(syncedAt ?? ''));
  if (!Number.isFinite(t)) return '';
  const part: Record<string, string> = {};
  for (const p of KST_WHEN.formatToParts(new Date(t))) part[p.type] = p.value;
  const { month, day, hour, minute } = part;
  if (!month || !day || !hour || !minute) return '';
  return `${month}-${day} ${hour}:${minute}`;
}

/**
 * 제목 줄 아래 한 줄. 시각을 못 읽으면 기본 글만(거짓말하지 않게).
 * @param now 시험용 — 안 넘기면 지금
 */
export function rentalSyncNote(syncedAt: string | null | undefined, now: number = Date.now()): string {
  const t = Date.parse(String(syncedAt ?? ''));
  if (!Number.isFinite(t)) return RENTAL_NOTE_BASE;
  const when = rentalSyncWhen(syncedAt);
  if (!when) return RENTAL_NOTE_BASE;
  const days = daysBetween(kstDay(t), kstDay(now));
  const ago = days <= 0 ? '오늘' : days === 1 ? '어제' : `${days}일 전`;
  return `firstoa-works 의 로컬 사본 · 마지막으로 값이 바뀐 때 ${when}(${ago}) — 대조 → 반영을 눌러야 들어와요`;
}
