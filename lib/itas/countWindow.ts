import 'server-only';
import { ITAS_COUNT_ENABLED } from './config';
import { kstYmd } from './normalize';
import {
  csRemoteBlockOf,
  csTabLooksMissing,
  isYmd,
  monthStartOf,
  weekMondayOf,
  type CsCountRow,
  type CsRemoteBlock,
  type CsRemoteOneView,
  type CsRemoteView,
} from './stats';
import { checkedBase, checkedToken } from './window';

/**
 * FIRSTOA CS **통계 전용 읽기 창구**를 부르는 **유일한 파일**(server-only).
 * 사용자 2026-12-29: "원격 담당자별 표만 CS 로" — `원격 IT 통계`(/itas-stats) 화면의 `📡 원격 담당자별` 표 **하나만**
 * 이 창구 숫자로 그립니다. 나머지 표·카드·그래프·흐름은 그대로 우리 DB(`lib/itas/statsQuery.ts`) 기준입니다.
 *
 *   GET <주소>/functions/v1/it-as-count?from=YYYY-MM-DD&to=YYYY-MM-DD&tabs=remote
 *   머리 x-itas-count-key: <환경값 FIELD_ITAS_COUNT_KEY>
 *
 * 지키는 것(받기 창구 `lib/itas/window.ts` 와 같은 규칙)
 *  - 주소 = 환경값 **FIELD_ITAS_BASE_URL**(받기 창구와 같은 값 — 새 주소 환경값을 만들지 않음).
 *    검사는 `window.ts checkedBase` 를 **그대로 가져다 씀**(사본 금지 — https · 사용자/비밀번호/포트/?/# 없음 · 경로 없음 · .supabase.co).
 *  - 열쇠 = 환경값 **FIELD_ITAS_COUNT_KEY** — 이 파일 한 곳에서만 읽고, **주소 검사를 통과한 뒤에야** 머리에 실음.
 *    모양 검사는 `window.ts checkedToken` 을 **그대로 가져다 씀**(사본 금지 — 값만 다른 같은 규칙).
 *    열쇠·주소가 없거나 모양이 틀리면 **부르지 않고** no_key.
 *  - **비상 끄기 = `config.ts ITAS_COUNT_ENABLED = false` 한 줄** — 환경값을 **읽기도 전에** 멈춤(off).
 *  - fetch: redirect 'error' · cache 'no-store' · 시간 한도 10초 · **자동 재시도 0**.
 *  - 응답은 **칸 이름을 적어 하나씩** 옮겨 담음(펼치기 금지 — 창구에 칸이 늘어도 우리 쪽으로 안 샘).
 *  - CS 오류 글(error·message)은 **버리고 code 만**. 로그 `[itas-count]` 에 이름·업체명·열쇠·주소 금지.
 *  - 한 번에 **최대 100일**(창구 제한) · **5,000줄 넘으면 거절**(우리 statsQuery 와 같은 생각).
 *
 * ★ 못 읽으면 "없음"으로 보지 말 것 — 실패하면 화면이 **우리 DB 값으로 그 표를 그대로 그리고** 왜 CS 기준이 아닌지 한 줄 적습니다.
 * ★ 시트 내용은 **최대 1시간 늦게** 반영됩니다 — 응답 `syncedAt`(맞춘 시각)을 한국 시각 글자로 바꿔 표 아래에 적습니다.
 */

const COUNT_PATH = '/functions/v1/it-as-count';
/** 사람이 🔄 를 누르고 기다리는 화면이라 짧게 — 우리 DB 12개월 읽기와 나란히 돌아 page maxDuration 60 안에 들게 */
const COUNT_TIMEOUT_MS = 10_000;
/** 29일치 실측 780KB — 넉넉히(넘으면 모양 다름으로 봄) */
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
/** 창구가 한 번에 받는 최대 기간(날) */
export const CS_COUNT_MAX_DAYS = 100;
/** 줄 상한 — 넘으면 숫자를 아예 안 보여 줌(틀린 숫자가 뜨지 않게) */
const ROW_MAX = 5000;

export type CsCountFailCode =
  | 'off'
  | 'no_key'
  | 'forbidden'
  | 'cs_off'
  | 'bad_request'
  | 'unreachable'
  | 'bad_shape'
  | 'too_many'
  | 'too_long';

const FAIL_TEXT: Record<CsCountFailCode, string> = {
  off: '창구를 쓰지 않도록 꺼 뒀어요',
  no_key: 'FIRSTOA CS 통계 창구 열쇠가 아직 없어요',
  forbidden: 'FIRSTOA CS 통계 창구 열쇠가 맞지 않아요',
  cs_off: 'FIRSTOA CS 통계 창구가 꺼져 있어요',
  bad_request: 'FIRSTOA CS 통계 창구에 보낸 요청이 잘못됐어요',
  unreachable: 'FIRSTOA CS 통계 창구가 응답하지 않아요',
  bad_shape: 'FIRSTOA CS 통계 창구가 보낸 모양이 달라요',
  too_many: '그 기간 접수가 너무 많아요',
  too_long: `기간이 너무 길어요(최대 ${CS_COUNT_MAX_DAYS}일)`,
};

export type CsRemoteFail = { ok: false; code: CsCountFailCode; error: string };
export type CsRemoteStatsResult = { ok: true; view: CsRemoteView } | CsRemoteFail;
export type CsRemoteOneResult = { ok: true; view: CsRemoteOneView } | CsRemoteFail;

function fail(code: CsCountFailCode): CsRemoteFail {
  return { ok: false, code, error: FAIL_TEXT[code] };
}

// ───────── 주소·열쇠 ─────────

function checkedBaseUrl(): string | null {
  return checkedBase(process.env.FIELD_ITAS_BASE_URL);
}

// ───────── 맞춘 시각(한국) ─────────

/** ★ 로컬 Date 금지 — 한국 시각으로 보여 줄 때는 늘 Intl(Asia/Seoul) */
const SYNC_FMT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  hourCycle: 'h23',
});

/** ISO → '12-29 16:16'(못 읽으면 '') */
function syncedTextOf(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const p: Record<string, string> = {};
  for (const part of SYNC_FMT.formatToParts(new Date(ms))) p[part.type] = part.value;
  if (!p.month || !p.day || !p.hour || !p.minute) return '';
  return `${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

// ───────── 창구 한 번 부르기 ─────────

type Parsed = { rows: CsCountRow[]; syncedText: string; extraFrom: string; count: number };

/** 글자 하나 — 숫자로 와도 글자로(창구 extraCount 는 숫자일 수 있음). 그 밖 종류는 '' */
function text(v: unknown, max: number): string {
  if (typeof v === 'string') return v.slice(0, max);
  if (typeof v === 'number' && Number.isFinite(v)) return String(v).slice(0, max);
  return '';
}

/** 응답 → 우리 줄. 칸 이름을 적어 하나씩 옮겨 담음(펼치기 금지). 모양이 다르면 null */
function parseCountReply(json: unknown): Parsed | 'too_many' | null {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const o = json as Record<string, unknown>;
  if (o.ok === false) return null;
  const raw = o.rows;
  if (!Array.isArray(raw)) return null;
  if (raw.length > ROW_MAX) return 'too_many';
  const rows: CsCountRow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const r = item as Record<string, unknown>;
    // ★ 세기에 쓰는 여섯 칸만 — kind·receiver·route·result·vendor(업체명)·id 는 **받지 않음**(stats.ts CsCountRow 머리 주석)
    rows.push({
      date: text(r.date, 10),
      tab: text(r.tab, 50),
      handler: text(r.handler, 50),
      status: text(r.status, 20),
      extraCount: text(r.extraCount, 20),
      grade: text(r.grade, 20),
    });
  }
  return { rows, syncedText: syncedTextOf(text(o.syncedAt, 40)), extraFrom: text(o.extraCountFrom, 20), count: rows.length };
}

/** HTTP 숫자 → 우리 code(window.ts failCodeOf 와 같은 기준) */
function failCodeOf(status: number): CsCountFailCode {
  if (status === 401 || status === 403) return 'forbidden';
  if (status === 503) return 'cs_off';
  if (status === 408 || status === 429 || status >= 500) return 'unreachable';
  return 'bad_request';
}

/** 창구 한 번 — 이 파일의 fetch 는 여기 하나. 주소·열쇠 검사를 통과해야만 부름 */
async function fetchCount(from: string, to: string): Promise<Parsed | CsRemoteFail> {
  if (!ITAS_COUNT_ENABLED) return fail('off'); // ★ 환경값을 읽기도 전에 멈춤(비상 끄기 한 줄)
  const base = checkedBaseUrl();
  const key = base ? checkedToken(process.env.FIELD_ITAS_COUNT_KEY) : null;
  if (!base || !key) return fail('no_key');
  const url = new URL(COUNT_PATH, base);
  url.search = new URLSearchParams({ from, to, tabs: 'remote' }).toString();
  const t0 = Date.now();
  let status = 0;
  let json: unknown;
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { 'x-itas-count-key': key, Accept: 'application/json' },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(COUNT_TIMEOUT_MS),
    });
    status = res.status;
    const buf = await res.arrayBuffer();
    if (buf.byteLength > 0 && buf.byteLength <= MAX_RESPONSE_BYTES) {
      try {
        json = JSON.parse(new TextDecoder().decode(buf));
      } catch {
        json = undefined; // JSON 아님(게이트웨이 글 등) — 아래에서 모양 다름
      }
    }
  } catch (err) {
    // err.message 는 안 남김(주소가 섞일 수 있음)
    const name = err instanceof Error ? err.name : '';
    const timeout = name === 'TimeoutError' || name === 'AbortError';
    console.warn(`[itas-count] 실패(${timeout ? '시간 초과' : name || '연결'}) ms=${Date.now() - t0}`);
    return fail('unreachable');
  }
  if (status !== 200) {
    const code = failCodeOf(status);
    console.warn(`[itas-count] ${status} → ${code} ms=${Date.now() - t0}`);
    return fail(code);
  }
  const parsed = parseCountReply(json);
  if (parsed === 'too_many') {
    console.warn(`[itas-count] too_many ms=${Date.now() - t0}`);
    return fail('too_many');
  }
  if (!parsed) {
    console.warn(`[itas-count] 200 모양 다름 ms=${Date.now() - t0}`);
    return fail('bad_shape');
  }
  console.info(`[itas-count] ok rows=${parsed.count} ms=${Date.now() - t0}`);
  return parsed;
}

function isFail(v: Parsed | CsRemoteFail): v is CsRemoteFail {
  return 'ok' in v && v.ok === false;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

// ───────── 화면이 쓰는 두 길 ─────────

/**
 * 덩이 셋(오늘·이번 주·이번 달) — **창구는 한 번만** 부르고 세 덩이를 그 안에서 걸러 셈.
 * ★ 읽는 기간은 `이번 달 1일` 과 `이번 주 월요일` 중 **이른 쪽**부터 오늘까지 —
 *   달이 바뀐 주(예: 1일이 수요일)에 `이번 주` 앞부분이 빠지지 않게. **가장 길어야 31일**(1,461일 전수 확인, 100일 안).
 */
export async function readCsRemoteStats(): Promise<CsRemoteStatsResult> {
  const today = kstYmd(Date.now());
  const monthFrom = monthStartOf(today);
  const weekFrom = weekMondayOf(today);
  const from = monthFrom <= weekFrom ? monthFrom : weekFrom;
  const got = await fetchCount(from, today);
  if (isFail(got)) return got;
  const meta = { syncedText: got.syncedText, extraFrom: got.extraFrom };
  const blocks = {
    today: csRemoteBlockOf(got.rows, { from: today, to: today }, meta),
    thisWeek: csRemoteBlockOf(got.rows, { from: weekFrom, to: today }, meta),
    thisMonth: csRemoteBlockOf(got.rows, { from: monthFrom, to: today }, meta),
  };
  const all: CsRemoteBlock[] = [blocks.today, blocks.thisWeek, blocks.thisMonth];
  return { ok: true, view: { count: got.count, tabMissing: csTabLooksMissing(got.count, all), blocks } };
}

/**
 * '기간을 직접 골라 보기' 한 장 — 화면 값을 안 믿고 서버가 날짜 꼴·길이를 다시 검사.
 * ★ 100일을 넘으면 **창구를 안 부르고** too_long(창구가 거절할 요청을 보내지 않음).
 */
export async function readCsRemoteFlow(from: string, to: string): Promise<CsRemoteOneResult> {
  // 꺼져 있으면 기간 탓("너무 길어요")으로 보이지 않게 먼저 — fetchCount 첫 줄에도 같은 확인이 있음
  if (!ITAS_COUNT_ENABLED) return fail('off');
  if (!isYmd(from) || !isYmd(to) || from > to) return fail('bad_request');
  if (daysBetween(from, to) > CS_COUNT_MAX_DAYS) return fail('too_long');
  const got = await fetchCount(from, to);
  if (isFail(got)) return got;
  const block = csRemoteBlockOf(got.rows, { from, to }, { syncedText: got.syncedText, extraFrom: got.extraFrom });
  return { ok: true, view: { count: got.count, tabMissing: csTabLooksMissing(got.count, [block]), block } };
}
