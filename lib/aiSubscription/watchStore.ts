import 'server-only';

/**
 * AI 구독 결제 — 자동 받기 멈춤 점검 기록 표(it_ai_auto_watch)를 읽고 쓰는 **유일한 곳** + **카톡 한 길 deliverAiWatchKakao**.
 * 설계 docs/tasks/2026-12-30-ai-auto-stop-kakao.md §4 C-① · D8. SQL supabase/ai_subscription_schema.sql 블록 C(순서표 74번).
 *
 *  - **`enqueueOutbox` 를 import 하는 곳은 이 파일 하나입니다**(outbox 를 부르는 여섯째 파일 — lib/messengerOutbox.ts 머리 주석·CLAUDE.md 목록과 같게).
 *  - 반출 lib/withdrawal/store.ts · 공지 lib/notice/sendStore.ts · 자산기번 lib/assetNo/kakaoStore.ts 와 **같은 규칙으로 새로 씀**(공유·일반화 없음):
 *    줄 읽기(시험 줄이면 끝) → `sent_at is null` **조건부 차지**(kakao_error 'in_flight') → 차지가 돌려준 **그 글 그대로** outbox 1번(8초, 자동 재시도 0)
 *    → **확실한 거절**(408 뺀 4xx·키 없음)만 **내가 차지한 값일 때** 되돌림 → 시간 초과·끊김·5xx = **모름**(안 되돌림, 사람이 방을 보고 [확인함]).
 *    차지 성공 뒤 sent_at 은 다시 안 씀. 글은 저장된 것 그대로(다시 만들지 않음).
 *  - **'test'·'off' 에서는 outbox 에 닿지 않음**: 함수 첫 줄에서 스위치가 'on' 이 아니면 끝 + 읽은 줄이 시험 줄이면 차지도 안 함(C3) + DB 검사(시험 줄 ⇒ sent_at null).
 *  - 하루 한 통 = 기본 열쇠 day(insert 23505 = 다른 깨움이 맡음 → 'already').
 *  - 방 글자는 watchConfig.AI_WATCH_ROOM(= lib/notice/config.ts NOTICE_IT_ROOM import) — 줄에 적힌 방과 지금 값이 다르면 안 보냄(C7).
 *  - 오류는 code 만(**Supabase 오류의 message·details 는 로그·응답에 쓰지 않음** — 줄 값이 들어 있음). 로그 `[ai-watch]` code·숫자만(글·방 글자·별명 금지).
 *  - delete 없음(service_role 에 delete 권한도 없음). lib/auth/session import 금지(깨움 경로 — 사람이 없음).
 *
 * **새 결제 카톡 보고 표(it_ai_report_sends)도 이 파일 한 곳**(2026-12-30 — 설계 docs/tasks/2026-12-30-ai-new-payment-kakao.md N9·N10, SQL 블록 D 순서표 75번).
 *  - 카톡 한 길 = **deliverAiReportKakao**(두 번째 함수 — outbox 를 부르는 **파일**은 이 파일 그대로 하나, R16). 규칙은 deliverAiWatchKakao 와 같고
 *    차지·되돌림·표시 함수는 표가 달라 따로 씀(멈춤 알림 쪽 함수는 한 글자도 안 바꿈).
 *  - 스위치 AI_REPORT_MODE(멈춤 알림 AI_WATCH_MODE 와 따로 — R13), 방 AI_REPORT_ROOM(R15), 로그 `[ai-report]` code·숫자만(R21).
 */
import { watchReasonsOf, type AiWatchReason, type AiWatchRecord } from './autoWatch';
import type { AiReportRecord } from './reportKakao';
import {
  AI_REPORT_COUNT_MAX,
  AI_REPORT_LOG,
  AI_REPORT_MESSAGE_MAX,
  AI_REPORT_MODE,
  AI_REPORT_ROOM,
  AI_WATCH_LOG,
  AI_WATCH_MODE,
  AI_WATCH_ROOM,
  type AiReportMode,
  type AiWatchMode,
} from './watchConfig';
import { enqueueOutbox } from '@/lib/messengerOutbox';
import { AI_AUTO_WATCH_TABLE, AI_REPORT_SENDS_TABLE, createAdminClient } from '@/lib/supabase/server';

type PgErr = { code?: string | null } | null | undefined;
type Db = Record<string, unknown>;

const IN_FLIGHT = 'in_flight';
/** [확인함] 이름 최대(DB 검사 it_ai_auto_watch_kakao_confirmed_by_len) */
const CONFIRMED_BY_MAX = 20;

const COLS =
  'day,mode,outcome,skip_reason,reasons,message,room,sent_at,kakao_tried_at,kakao_error,kakao_confirmed_at,kakao_confirmed_by,created_at,updated_at';

/** 표 오류 → code 만 담은 Error(로그에도 code 만) */
function watchError(what: string, err: PgErr): Error & { code: string } {
  const code = String(err?.code || 'unknown').slice(0, 12);
  console.warn(`${AI_WATCH_LOG} ${what} 실패 code=${code}`);
  return Object.assign(new Error(`${what}(${code})`), { code });
}

/** 표 없음(순서표 74번 전) — 42P01/PGRST205 만 */
export function isWatchMissingTable(err: unknown): boolean {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  return code === '42P01' || code === 'PGRST205';
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);

function recordOf(r: Db): AiWatchRecord {
  return {
    day: str(r.day).slice(0, 10),
    mode: r.mode === 'on' ? 'on' : 'test',
    outcome: r.outcome === 'alert' ? 'alert' : r.outcome === 'skipped' ? 'skipped' : 'ok',
    skipReason: str(r.skip_reason),
    reasons: watchReasonsOf(r.reasons),
    message: str(r.message),
    room: str(r.room),
    sentAt: strOrNull(r.sent_at),
    kakaoTriedAt: strOrNull(r.kakao_tried_at),
    kakaoError: str(r.kakao_error),
    kakaoConfirmedAt: strOrNull(r.kakao_confirmed_at),
    kakaoConfirmedBy: str(r.kakao_confirmed_by),
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  };
}

const isYmd = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

// ───────── 읽기 ─────────

/** 그날 점검 줄 — 없으면 null. 표가 없으면 던짐(isWatchMissingTable) */
export async function readWatch(day: string): Promise<AiWatchRecord | null> {
  if (!isYmd(day)) return null;
  const { data, error } = await createAdminClient().from(AI_AUTO_WATCH_TABLE).select(COLS).eq('day', day).maybeSingle();
  if (error) throw watchError('점검 줄 읽기', error);
  return data ? recordOf(data as unknown as Db) : null;
}

/** 가장 최근 점검 줄 — 없으면 null */
export async function readLatestWatch(): Promise<AiWatchRecord | null> {
  const { data, error } = await createAdminClient().from(AI_AUTO_WATCH_TABLE).select(COLS).order('day', { ascending: false }).limit(1);
  if (error) throw watchError('최근 점검 줄 읽기', error);
  const hit = ((data ?? []) as unknown as Db[])[0];
  return hit ? recordOf(hit) : null;
}

// ───────── 넣기(하루 한 줄) ─────────

export type AiWatchInsert =
  | { day: string; mode: 'test' | 'on'; outcome: 'ok' }
  | { day: string; mode: 'test' | 'on'; outcome: 'skipped'; skipReason: string }
  | { day: string; mode: 'test' | 'on'; outcome: 'alert'; reasons: readonly AiWatchReason[]; message: string };

/**
 * 그날 줄 넣기 — 'inserted' 또는 이미 그날 줄이 있음('already' — 23505, 다른 깨움이 맡음 → **보내지 않음**). 그 밖 오류는 던짐.
 * 알림 줄은 글·그때 방 글자를 같이 적음. 카톡 칸은 비운 채(차지는 deliverAiWatchKakao 에서만).
 */
export async function insertWatch(input: AiWatchInsert): Promise<'inserted' | 'already'> {
  if (!isYmd(input.day)) throw watchError('점검 줄 넣기', { code: 'bad_day' });
  const row: Db = {
    day: input.day,
    mode: input.mode,
    outcome: input.outcome,
    skip_reason: input.outcome === 'skipped' ? String(input.skipReason).replace(/[^a-z_]/g, '').slice(0, 24) : '',
    reasons: input.outcome === 'alert' ? [...input.reasons] : [],
    message: input.outcome === 'alert' ? input.message : '',
    room: input.outcome === 'alert' ? AI_WATCH_ROOM : '',
  };
  const { error } = await createAdminClient().from(AI_AUTO_WATCH_TABLE).insert(row);
  if (error) {
    if (error.code === '23505') return 'already';
    throw watchError('점검 줄 넣기', error);
  }
  return 'inserted';
}

// ───────── 카톡 한 길 ─────────

export type AiWatchDelivery =
  | { kakao: 'sent' }
  /** 이미 보냄(또는 남이 먼저 차지) — 두 번 보내지 않음 */
  | { kakao: 'already' }
  /** 갔는지 **모름** — 되돌리지 않았습니다. 사람이 방을 보고 [확인함] */
  | { kakao: 'uncertain'; code: string }
  /** **확실히 안 감** — 되돌렸습니다(그날은 다시 안 보냄 — 다음 점검일이 새 글로) */
  | { kakao: 'failed'; code: string }
  /** 보내기 전에 멈춤 */
  | { kakao: 'not_started'; code: 'off' | 'test_row' | 'not_found' | 'not_alert' | 'room_changed' | 'empty' | 'has_error' | 'read_failed' | 'claim_failed' };

type OutboxFailure = { outboxStatus?: number; outboxMaybeQueued?: boolean; message?: string };

/** 시간 초과·끊김·5xx 등 "들어갔을 수도" → kakao_error code(반출·공지·자산기번과 같은 낱말) */
function uncertainCode(f: OutboxFailure): string {
  const status = typeof f.outboxStatus === 'number' ? f.outboxStatus : null;
  if (status !== null) return status >= 500 ? 'uncertain_http_5xx' : status === 408 ? 'uncertain_timeout' : 'uncertain_unknown';
  if (f.message === '시간 초과') return 'uncertain_timeout';
  if (f.message === '연결 끊김') return 'uncertain_disconnected';
  return 'uncertain_unknown';
}

/** DB 검사 `^[a-z0-9_]{0,40}$` 를 넘지 않게(우리 code 만) */
const safeCode = (v: unknown) =>
  String(v ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .slice(0, 40);
const codeOf = (err: PgErr) => String(err?.code || 'unknown').slice(0, 12);

/** 차지 — 켜진(on) 알림 줄이고 아직 안 보냈고 오류 표시가 없고 방이 지금 값과 같을 때만. DB 가 준 sent_at·message 그대로 */
async function claimWatch(day: string): Promise<{ sentAt: string; message: string } | null> {
  const now = new Date().toISOString();
  const { data, error } = await createAdminClient()
    .from(AI_AUTO_WATCH_TABLE)
    .update({ sent_at: now, kakao_tried_at: now, kakao_error: IN_FLIGHT })
    .eq('day', day)
    .eq('mode', 'on')
    .eq('outcome', 'alert')
    .eq('room', AI_WATCH_ROOM)
    .eq('kakao_error', '')
    .is('sent_at', null)
    .select('sent_at,message');
  if (error) throw watchError('카톡 차지', error);
  const hit = ((data ?? []) as unknown as Db[])[0];
  const sentAt = hit ? strOrNull(hit.sent_at) : null;
  return hit && sentAt ? { sentAt, message: str(hit.message) } : null;
}

/** 넣기 전에 멈출 때(빈 글) — 내가 차지한 값일 때만 되돌림. 실패는 로그만 */
async function releaseClaim(day: string, claimedAt: string): Promise<void> {
  const { error } = await createAdminClient()
    .from(AI_AUTO_WATCH_TABLE)
    .update({ sent_at: null, kakao_tried_at: null, kakao_error: '' })
    .eq('day', day)
    .eq('sent_at', claimedAt);
  if (error) console.warn(`${AI_WATCH_LOG} kakao_release code=${codeOf(error)}`);
}

/** 보낸 뒤 표시만 바꾸기(차지 값 그대로일 때만) — sent_at 은 다시 안 씀 */
async function markError(day: string, claimedAt: string, errCode: string): Promise<void> {
  const { error } = await createAdminClient().from(AI_AUTO_WATCH_TABLE).update({ kakao_error: safeCode(errCode) }).eq('day', day).eq('sent_at', claimedAt);
  if (error) console.warn(`${AI_WATCH_LOG} kakao_mark code=${codeOf(error)}`);
}

/** **확실한 거절**일 때만 — 내가 차지한 값이면 보냄 표시를 되돌리고 까닭 code. 0줄(그 사이 바뀜)이면 false → '모름'으로 */
async function revertClaim(day: string, claimedAt: string, errCode: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from(AI_AUTO_WATCH_TABLE)
    .update({ sent_at: null, kakao_error: safeCode(errCode) })
    .eq('day', day)
    .eq('sent_at', claimedAt)
    .select('day');
  if (error) {
    console.warn(`${AI_WATCH_LOG} kakao_revert code=${codeOf(error)}`);
    return false;
  }
  return (data ?? []).length > 0;
}

/** 넣기 성공 — 처리 중 표시만 지움(같은 차지 값일 때만) */
async function clearError(day: string, claimedAt: string): Promise<void> {
  const { error } = await createAdminClient().from(AI_AUTO_WATCH_TABLE).update({ kakao_error: '' }).eq('day', day).eq('sent_at', claimedAt);
  if (error) console.warn(`${AI_WATCH_LOG} kakao_clear code=${codeOf(error)}`);
}

/** 차지한 줄의 outbox 넣기 + 결과 표시. claimedAt = DB 가 준 sent_at 글자 그대로 */
async function sendClaimed(day: string, claimedAt: string, message: string): Promise<AiWatchDelivery> {
  try {
    await enqueueOutbox(AI_WATCH_ROOM, message);
  } catch (err) {
    const f = (err ?? {}) as OutboxFailure;
    const maybeQueued = f.outboxMaybeQueued !== false; // 모양을 모르면 "들어갔을 수도"(되돌리지 않음)
    const status = typeof f.outboxStatus === 'number' ? f.outboxStatus : '';
    if (maybeQueued) {
      const code = uncertainCode(f);
      console.warn(`${AI_WATCH_LOG} kakao code=${code} status=${status}`);
      await markError(day, claimedAt, code);
      return { kakao: 'uncertain', code };
    }
    const code = typeof f.outboxStatus === 'number' ? 'rejected_http_4xx' : 'rejected_no_key';
    console.warn(`${AI_WATCH_LOG} kakao code=${code} status=${status}`);
    if (!(await revertClaim(day, claimedAt, code))) {
      // 그 사이 줄이 바뀜 — 카톡은 안 갔지만 표시를 못 돌렸으므로 '모름'으로
      console.warn(`${AI_WATCH_LOG} kakao code=revert_failed`);
      await markError(day, claimedAt, 'revert_failed');
      return { kakao: 'uncertain', code: 'revert_failed' };
    }
    return { kakao: 'failed', code };
  }
  await clearError(day, claimedAt);
  console.info(`${AI_WATCH_LOG} kakao code=sent`);
  return { kakao: 'sent' };
}

/**
 * 그날 알림 줄을 IT 공지방에 넣기 — **카톡 한 길**(처음 보내기와 같은 날 11:40 이어받기가 같은 길). 예외를 던지지 않음.
 * 'on' 이 아니면 첫 줄에서 끝(outbox·DB 0). 시험 줄이면 차지도 안 함.
 */
export async function deliverAiWatchKakao(day: string): Promise<AiWatchDelivery> {
  const mode: AiWatchMode = AI_WATCH_MODE;
  if (mode !== 'on') return { kakao: 'not_started', code: 'off' };

  // 1) 줄 읽기
  let row: AiWatchRecord | null;
  try {
    row = await readWatch(day);
  } catch {
    return { kakao: 'not_started', code: 'read_failed' };
  }
  if (!row) return { kakao: 'not_started', code: 'not_found' };
  if (row.mode !== 'on') return { kakao: 'not_started', code: 'test_row' };
  if (row.outcome !== 'alert') return { kakao: 'not_started', code: 'not_alert' };
  if (row.sentAt) return { kakao: 'already' };
  if (row.kakaoError !== '') return { kakao: 'not_started', code: 'has_error' }; // 확실히 안 감(거절)으로 끝난 줄은 그날 다시 안 보냄
  if (row.room !== AI_WATCH_ROOM) return { kakao: 'not_started', code: 'room_changed' };
  if (!row.message.trim()) return { kakao: 'not_started', code: 'empty' };

  // 2) 차지
  let claim: { sentAt: string; message: string } | null;
  try {
    claim = await claimWatch(day);
  } catch {
    return { kakao: 'not_started', code: 'claim_failed' };
  }
  if (!claim) return { kakao: 'already' };
  if (!claim.message.trim()) {
    await releaseClaim(day, claim.sentAt);
    return { kakao: 'not_started', code: 'empty' };
  }

  // 3) 넣기(한 번 — 자동 재시도 0)
  return sendClaimed(day, claim.sentAt, claim.message);
}

/**
 * [확인함] — 사람이 카톡방을 보고(outbox 안 부름). 보낸 줄(sent_at 있음)이고 화면이 본 updated_at 그대로일 때만 오류 표시를 지우고 누가·언제.
 * 바뀐 줄이 없으면 false(그 사이 상태가 바뀜). 표가 없으면 던짐.
 */
export async function confirmAiWatch(day: string, expectedUpdatedAt: string, by: string): Promise<boolean> {
  if (!isYmd(day) || !expectedUpdatedAt) return false;
  const now = new Date().toISOString();
  const who = [...String(by ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim()].slice(0, CONFIRMED_BY_MAX).join('');
  const { data, error } = await createAdminClient()
    .from(AI_AUTO_WATCH_TABLE)
    .update({ kakao_error: '', kakao_confirmed_at: now, kakao_confirmed_by: who })
    .eq('day', day)
    .eq('updated_at', expectedUpdatedAt)
    .eq('mode', 'on')
    .not('sent_at', 'is', null)
    .select('day');
  if (error) throw watchError('카톡 확인함', error);
  return (data ?? []).length > 0;
}

// ═════════════════════════ 새 결제 카톡 보고(it_ai_report_sends) ═════════════════════════

const REPORT_COLS =
  'day,mode,receipt_count,since_at,until_at,message,room,sent_at,kakao_tried_at,kakao_error,kakao_confirmed_at,kakao_confirmed_by,created_at,updated_at';

/** 보고 표 오류 → code 만 담은 Error(로그에도 code 만) */
function reportError(what: string, err: PgErr): Error & { code: string } {
  const code = String(err?.code || 'unknown').slice(0, 12);
  console.warn(`${AI_REPORT_LOG} ${what} 실패 code=${code}`);
  return Object.assign(new Error(`${what}(${code})`), { code });
}

/** 보고 표 없음(순서표 75번 전) — 42P01/PGRST205 만 */
export function isReportMissingTable(err: unknown): boolean {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  return code === '42P01' || code === 'PGRST205';
}

function reportRecordOf(r: Db): AiReportRecord {
  const n = Number(r.receipt_count);
  return {
    day: str(r.day).slice(0, 10),
    mode: r.mode === 'on' ? 'on' : 'test',
    receiptCount: Number.isFinite(n) ? n : 0,
    sinceAt: str(r.since_at),
    untilAt: str(r.until_at),
    message: str(r.message),
    room: str(r.room),
    sentAt: strOrNull(r.sent_at),
    kakaoTriedAt: strOrNull(r.kakao_tried_at),
    kakaoError: str(r.kakao_error),
    kakaoConfirmedAt: strOrNull(r.kakao_confirmed_at),
    kakaoConfirmedBy: str(r.kakao_confirmed_by),
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  };
}

/** 그날 보고 줄 — 없으면 null. 표가 없으면 던짐(isReportMissingTable) */
export async function readReport(day: string): Promise<AiReportRecord | null> {
  if (!isYmd(day)) return null;
  const { data, error } = await createAdminClient().from(AI_REPORT_SENDS_TABLE).select(REPORT_COLS).eq('day', day).maybeSingle();
  if (error) throw reportError('보고 줄 읽기', error);
  return data ? reportRecordOf(data as unknown as Db) : null;
}

/** 가장 최근 보고 줄(시험 줄 포함 — 다음 구간 시작은 mode 와 상관없이 이 줄의 until_at, N15) — 없으면 null */
export async function readLatestReport(): Promise<AiReportRecord | null> {
  const { data, error } = await createAdminClient().from(AI_REPORT_SENDS_TABLE).select(REPORT_COLS).order('day', { ascending: false }).limit(1);
  if (error) throw reportError('최근 보고 줄 읽기', error);
  const hit = ((data ?? []) as unknown as Db[])[0];
  return hit ? reportRecordOf(hit) : null;
}

export type AiReportInsert = { day: string; mode: 'test' | 'on'; receiptCount: number; sinceAt: string; untilAt: string; message: string };

/**
 * 그날 보고 줄 넣기(R1 — upsert 아님) — 'inserted' 또는 이미 그날 줄이 있음('already' — 23505, 다른 깨움이 맡음 → **보내지 않음**). 그 밖 오류는 던짐.
 * 구간·글·방은 여기서 한 번 정하고 다시 안 바꿈(R5). 카톡 칸은 비운 채(차지는 deliverAiReportKakao 에서만).
 */
export async function insertReport(input: AiReportInsert): Promise<'inserted' | 'already'> {
  const message = input.message.replace(/[@＠]/g, '');
  if (!isYmd(input.day) || !input.sinceAt || !input.untilAt || !message.trim() || [...message].length > AI_REPORT_MESSAGE_MAX || !(input.receiptCount >= 1)) {
    throw reportError('보고 줄 넣기', { code: 'bad_input' });
  }
  const row: Db = {
    day: input.day,
    mode: input.mode,
    receipt_count: Math.min(Math.floor(input.receiptCount), AI_REPORT_COUNT_MAX),
    since_at: input.sinceAt,
    until_at: input.untilAt,
    message,
    room: AI_REPORT_ROOM,
  };
  const { error } = await createAdminClient().from(AI_REPORT_SENDS_TABLE).insert(row);
  if (error) {
    if (error.code === '23505') return 'already';
    throw reportError('보고 줄 넣기', error);
  }
  return 'inserted';
}

export type AiReportDelivery =
  | { kakao: 'sent' }
  /** 이미 보냄(또는 남이 먼저 차지) — 두 번 보내지 않음 */
  | { kakao: 'already' }
  /** 갔는지 **모름** — 되돌리지 않았습니다. 사람이 방을 보고 [확인함] */
  | { kakao: 'uncertain'; code: string }
  /** **확실히 안 감** — 되돌렸습니다(그날은 다시 안 보냄 — 이 구간 건은 다음 보고에 다시 안 들어감) */
  | { kakao: 'failed'; code: string }
  /** 보내기 전에 멈춤 */
  | { kakao: 'not_started'; code: 'off' | 'test_row' | 'not_found' | 'room_changed' | 'empty' | 'has_error' | 'read_failed' | 'claim_failed' };

/** R2 차지 — 켜진(on) 줄이고 방이 지금 값과 같고 오류 표시가 없고 아직 안 보냈을 때만, 한 문장. 영향 0줄 = null(already). DB 가 준 sent_at·message 그대로 */
async function claimReport(day: string): Promise<{ sentAt: string; message: string } | null> {
  const now = new Date().toISOString();
  const { data, error } = await createAdminClient()
    .from(AI_REPORT_SENDS_TABLE)
    .update({ sent_at: now, kakao_tried_at: now, kakao_error: IN_FLIGHT })
    .eq('day', day)
    .eq('mode', 'on')
    .eq('room', AI_REPORT_ROOM)
    .eq('kakao_error', '')
    .is('sent_at', null)
    .select('sent_at,message');
  if (error) throw reportError('카톡 차지', error);
  const hit = ((data ?? []) as unknown as Db[])[0];
  const sentAt = hit ? strOrNull(hit.sent_at) : null;
  return hit && sentAt ? { sentAt, message: str(hit.message) } : null;
}

/** 넣기 전에 멈출 때(빈 글) — 내가 차지한 값일 때만 되돌림. 실패는 로그만 */
async function releaseReportClaim(day: string, claimedAt: string): Promise<void> {
  const { error } = await createAdminClient()
    .from(AI_REPORT_SENDS_TABLE)
    .update({ sent_at: null, kakao_tried_at: null, kakao_error: '' })
    .eq('day', day)
    .eq('sent_at', claimedAt);
  if (error) console.warn(`${AI_REPORT_LOG} kakao_release code=${codeOf(error)}`);
}

/** 보낸 뒤 표시만 바꾸기(차지 값 그대로일 때만) — sent_at 은 다시 안 씀 */
async function markReportError(day: string, claimedAt: string, errCode: string): Promise<void> {
  const { error } = await createAdminClient().from(AI_REPORT_SENDS_TABLE).update({ kakao_error: safeCode(errCode) }).eq('day', day).eq('sent_at', claimedAt);
  if (error) console.warn(`${AI_REPORT_LOG} kakao_mark code=${codeOf(error)}`);
}

/** **확실한 거절**일 때만 — 내가 차지한 값이면 보냄 표시를 되돌리고 까닭 code. 0줄(그 사이 바뀜)이면 false → '모름'으로 */
async function revertReportClaim(day: string, claimedAt: string, errCode: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from(AI_REPORT_SENDS_TABLE)
    .update({ sent_at: null, kakao_error: safeCode(errCode) })
    .eq('day', day)
    .eq('sent_at', claimedAt)
    .select('day');
  if (error) {
    console.warn(`${AI_REPORT_LOG} kakao_revert code=${codeOf(error)}`);
    return false;
  }
  return (data ?? []).length > 0;
}

/** 넣기 성공 — 처리 중 표시만 지움(같은 차지 값일 때만) */
async function clearReportError(day: string, claimedAt: string): Promise<void> {
  const { error } = await createAdminClient().from(AI_REPORT_SENDS_TABLE).update({ kakao_error: '' }).eq('day', day).eq('sent_at', claimedAt);
  if (error) console.warn(`${AI_REPORT_LOG} kakao_clear code=${codeOf(error)}`);
}

/** 차지한 보고 줄의 outbox 넣기 + 결과 표시. claimedAt = DB 가 준 sent_at 글자 그대로. 글은 저장된 것 그대로(다시 만들지 않음) */
async function sendReportClaimed(day: string, claimedAt: string, message: string): Promise<AiReportDelivery> {
  try {
    await enqueueOutbox(AI_REPORT_ROOM, message);
  } catch (err) {
    const f = (err ?? {}) as OutboxFailure;
    const maybeQueued = f.outboxMaybeQueued !== false; // 모양을 모르면 "들어갔을 수도"(되돌리지 않음)
    const status = typeof f.outboxStatus === 'number' ? f.outboxStatus : '';
    if (maybeQueued) {
      const code = uncertainCode(f);
      console.warn(`${AI_REPORT_LOG} kakao code=${code} status=${status}`);
      await markReportError(day, claimedAt, code);
      return { kakao: 'uncertain', code };
    }
    const code = typeof f.outboxStatus === 'number' ? 'rejected_http_4xx' : 'rejected_no_key';
    console.warn(`${AI_REPORT_LOG} kakao code=${code} status=${status}`);
    if (!(await revertReportClaim(day, claimedAt, code))) {
      // 그 사이 줄이 바뀜 — 카톡은 안 갔지만 표시를 못 돌렸으므로 '모름'으로
      console.warn(`${AI_REPORT_LOG} kakao code=revert_failed`);
      await markReportError(day, claimedAt, 'revert_failed');
      return { kakao: 'uncertain', code: 'revert_failed' };
    }
    return { kakao: 'failed', code };
  }
  await clearReportError(day, claimedAt);
  console.info(`${AI_REPORT_LOG} kakao code=sent`);
  return { kakao: 'sent' };
}

/**
 * 그날 새 결제 보고 줄을 AI_REPORT_ROOM 에 넣기 — **카톡 한 길**(처음 보내기와 같은 날 11:40 이어받기가 같은 길). 예외를 던지지 않음.
 * **첫 줄에서 AI_REPORT_MODE 가 'on' 이 아니면 끝**(DB·outbox·Supabase 클라이언트 0 — R11). 시험 줄이면 차지도 안 함(R12).
 */
export async function deliverAiReportKakao(day: string): Promise<AiReportDelivery> {
  const mode: AiReportMode = AI_REPORT_MODE;
  if (mode !== 'on') return { kakao: 'not_started', code: 'off' };

  // 1) 줄 읽기
  let row: AiReportRecord | null;
  try {
    row = await readReport(day);
  } catch {
    return { kakao: 'not_started', code: 'read_failed' };
  }
  if (!row) return { kakao: 'not_started', code: 'not_found' };
  if (row.mode !== 'on') return { kakao: 'not_started', code: 'test_row' };
  if (row.sentAt) return { kakao: 'already' };
  if (row.kakaoError !== '') return { kakao: 'not_started', code: 'has_error' }; // 확실히 안 감(거절)으로 끝난 줄은 그날 다시 안 보냄(R3)
  if (row.room !== AI_REPORT_ROOM) return { kakao: 'not_started', code: 'room_changed' };
  if (!row.message.trim()) return { kakao: 'not_started', code: 'empty' };

  // 2) 차지(R2)
  let claim: { sentAt: string; message: string } | null;
  try {
    claim = await claimReport(day);
  } catch {
    return { kakao: 'not_started', code: 'claim_failed' };
  }
  if (!claim) return { kakao: 'already' };
  if (!claim.message.trim()) {
    await releaseReportClaim(day, claim.sentAt);
    return { kakao: 'not_started', code: 'empty' };
  }

  // 3) 넣기(한 번 — 자동 재시도 0)
  return sendReportClaimed(day, claim.sentAt, claim.message);
}

/**
 * [확인함](R22) — 사람이 카톡방을 보고(outbox 안 부름). 보낸 줄(sent_at 있음)이고 화면이 본 updated_at 그대로일 때만 오류 표시를 지우고 누가·언제.
 * 바뀐 줄이 없으면 false(그 사이 상태가 바뀜). 표가 없으면 던짐.
 */
export async function confirmAiReport(day: string, expectedUpdatedAt: string, by: string): Promise<boolean> {
  if (!isYmd(day) || !expectedUpdatedAt) return false;
  const now = new Date().toISOString();
  const who = [...String(by ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim()].slice(0, CONFIRMED_BY_MAX).join('');
  const { data, error } = await createAdminClient()
    .from(AI_REPORT_SENDS_TABLE)
    .update({ kakao_error: '', kakao_confirmed_at: now, kakao_confirmed_by: who })
    .eq('day', day)
    .eq('updated_at', expectedUpdatedAt)
    .eq('mode', 'on')
    .not('sent_at', 'is', null)
    .select('day');
  if (error) throw reportError('카톡 확인함', error);
  return (data ?? []).length > 0;
}
