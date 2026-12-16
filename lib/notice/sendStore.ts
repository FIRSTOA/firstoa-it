import 'server-only';

/**
 * 공지 보낸 기록(it_notice_sends) 읽기·쓰기 한 곳 + 카톡 넣기 한 길 — 설계 docs/tasks/2026-12-11-notice-kakao.md §6-2 · §10 NT1·NT5~NT12 · §16 N2~N5·N8 · §17.
 * ITAS lib/itas/reportStore.ts deliverItasReportKakao 와 **같은 규칙으로 새로 씀**(공유·일반화 없음).
 * - **공지에서 enqueueOutbox 를 import 하는 곳은 이 파일 하나**(NT1). `lib/auth/session` 은 import 하지 않음(N2 — 깨움 요청엔 사람이 없음,
 *   이름은 부르는 액션이 인자로 넘김, 예약은 '예약').
 * - 방 글자는 lib/notice/config.ts NOTICE_ROOMS 한 곳(NT9). 카톡에 넣기 전 줄의 room(보낸 순간 글자)이 지금 공지 방 상수와 다르면 안 보냄(N3).
 * - 카톡: 줄 읽기 → `sent_at is null` 조건부 차지(kakao_error 'in_flight') → 차지 update 가 돌려준 room·message 그대로 outbox 1번 →
 *   확실한 거절(408 뺀 4xx·키 없음)만 **내가 차지한 sent_at 문자열(.eq)** 일 때 되돌림 → 시간 초과·끊김·5xx = 모름(되돌리지 않음).
 *   차지한 뒤 sent_at 은 다시 안 씀(되돌림만 예외 — NT7). 자동 재시도 0(NT11).
 * - 하루 한도 셈 = 오늘(한국 0시 이후) 만든 **보내는 줄(outcome '')** — 대기·실패 줄도 셈(N5·N8), 건너뜀·놓침은 안 셈. count head 만.
 * - 로그·오류엔 Supabase code·HTTP 상태만(글·방·제목·이름·details 없음 — NT16).
 */
import { enqueueOutbox } from '@/lib/messengerOutbox';
import { createAdminClient, NOTICE_SENDS_TABLE } from '@/lib/supabase/server';
import { parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { NOTICE_BY_MAX, NOTICE_KAKAO_ENABLED, noticeRoomByKey } from './config';
import { noticeSendState } from './message';
import { readNoticeForSend } from './store';
import type { NoticeLastSend, NoticeSendKind, NoticeSendRow } from './types';

const T = NOTICE_SENDS_TABLE;
const IN_FLIGHT = 'in_flight';
const KST_MS = 9 * 3600_000;
/** 보내는 줄의 글 상한(DB 검사 1~2000 — 앱은 1,500자 안) */
const MESSAGE_DB_MAX = 2000;
const ROOM_DB_MAX = 60;
const PHOTO_COUNT_DB_MAX = 20;
const MISSED_COUNT_DB_MAX = 400;

const codeOf = (err: unknown) => String((err as { code?: unknown } | null)?.code ?? 'unknown').slice(0, 12);
const logCode = (what: string, err: unknown) => console.warn(`[notice-send] ${what}`, codeOf(err));

/** 표 오류 → code 만 담은 Error(행 값·details 없음). 표 없음이면 missingTable(store.isNoticeMissingTable 이 읽음) */
function sendStoreError(what: string, err: unknown): Error & { code: string; missingTable: boolean } {
  const code = codeOf(err);
  return Object.assign(new Error(`${what}(${code})`), { code, missingTable: code === '42P01' || code === 'PGRST205' });
}

const cpLen = (s: string) => Array.from(s).length;
const cutBy = (s: unknown) => Array.from(String(s ?? '').trim()).slice(0, NOTICE_BY_MAX).join('');

/** 오늘 한국 0시의 UTC ISO(하루 한도 경계 — N8) */
function kstDayStartIso(nowMs: number): string {
  const k = new Date(nowMs + KST_MS);
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - KST_MS).toISOString();
}

// ───────── 줄 → 화면 모양 ─────────

type SendDb = {
  id: string;
  notice_id: string;
  kind: string;
  scheduled_for: string | null;
  outcome: string;
  skip_reason: string;
  missed_count: number;
  room: string;
  photo_count: number;
  sent_at: string | null;
  kakao_error: string;
  kakao_confirmed_at: string | null;
  kakao_confirmed_by: string;
  sent_by: string;
  created_at: string;
};
/** 기록 줄 칸(message 없음 — 글은 펼칠 때만 readNoticeSendMessage) */
const SEND_COLS =
  'id,notice_id,kind,scheduled_for,outcome,skip_reason,missed_count,room,photo_count,sent_at,kakao_error,kakao_confirmed_at,kakao_confirmed_by,sent_by,created_at';
const LAST_COLS = 'notice_id,kind,outcome,sent_at,kakao_error,created_at';

const kindOf = (k: string): NoticeSendKind => (k === 'schedule' ? 'schedule' : 'now');
const outcomeOf = (o: string): '' | 'skipped' | 'missed' => (o === 'skipped' ? 'skipped' : o === 'missed' ? 'missed' : '');

function rowOf(r: SendDb, nowMs: number): NoticeSendRow {
  const outcome = outcomeOf(r.outcome ?? '');
  const kakaoError = r.kakao_error ?? '';
  return {
    id: r.id,
    noticeId: r.notice_id,
    kind: kindOf(r.kind),
    scheduledFor: r.scheduled_for ?? null,
    outcome,
    state: noticeSendState({ outcome, sentAt: r.sent_at ?? null, kakaoError, createdAt: r.created_at }, nowMs),
    skipReason: r.skip_reason ?? '',
    missedCount: r.missed_count ?? 0,
    room: r.room ?? '',
    photoCount: r.photo_count ?? 0,
    sentAt: r.sent_at ?? null,
    kakaoError,
    confirmedAt: r.kakao_confirmed_at ?? null,
    confirmedBy: r.kakao_confirmed_by ?? '',
    sentBy: r.sent_by ?? '',
    createdAt: r.created_at,
  };
}

// ───────── 읽기 ─────────

/** 공지 하나의 보낸 기록(최근 순, message 없음). 표 없음·실패는 throw */
export async function readNoticeSends(noticeId: string, limit: number): Promise<NoticeSendRow[]> {
  const nid = parseUuid(noticeId);
  if (!nid) return [];
  const { data, error } = await createAdminClient()
    .from(T)
    .select(SEND_COLS)
    .eq('notice_id', nid)
    .order('created_at', { ascending: false })
    .limit(Math.max(1, Math.min(100, Math.floor(limit) || 30)));
  if (error) {
    logCode('기록 읽기 실패', error);
    throw sendStoreError('보낸 기록을 못 읽었어요', error);
  }
  const now = Date.now();
  return ((data ?? []) as unknown as SendDb[]).map((r) => rowOf(r, now));
}

/** 기록 한 줄(message 없음) — 없으면 null. 표 없음·실패는 throw */
export async function readNoticeSend(sendId: string): Promise<NoticeSendRow | null> {
  const sid = parseUuid(sendId);
  if (!sid) return null;
  const { data, error } = await createAdminClient().from(T).select(SEND_COLS).eq('id', sid).maybeSingle();
  if (error) {
    logCode('기록 한 줄 읽기 실패', error);
    throw sendStoreError('보낸 기록을 못 읽었어요', error);
  }
  return data ? rowOf(data as unknown as SendDb, Date.now()) : null;
}

/** 기록 한 줄의 보낸 글(펼쳐 볼 때만) — 없으면 null. 표 없음·실패는 throw */
export async function readNoticeSendMessage(sendId: string): Promise<string | null> {
  const sid = parseUuid(sendId);
  if (!sid) return null;
  const { data, error } = await createAdminClient().from(T).select('message').eq('id', sid).maybeSingle();
  if (error) {
    logCode('보낸 글 읽기 실패', error);
    throw sendStoreError('보낸 글을 못 읽었어요', error);
  }
  return data ? String((data as { message: string | null }).message ?? '') : null;
}

/**
 * 공지마다 마지막 기록(건너뜀·놓침 포함 — 목록 '마지막 보냄' 칩). 100개씩 묶어 최근 1000줄을 읽고,
 * 그 묶음이 1000줄로 꽉 찼을 때만 못 찾은 공지를 하나씩(6개 동시, limit 1) 더 읽음. 표 없음·실패는 throw.
 */
export async function readLastSendByNotice(ids: readonly string[]): Promise<Map<string, NoticeLastSend>> {
  const out = new Map<string, NoticeLastSend>();
  const want = [...new Set(ids.map((id) => parseUuid(id)).filter((v): v is string => !!v))];
  if (!want.length) return out;
  const supabase = createAdminClient();
  const now = Date.now();
  type LastDb = { notice_id: string; kind: string; outcome: string; sent_at: string | null; kakao_error: string; created_at: string };
  const put = (r: LastDb) => {
    if (out.has(r.notice_id)) return;
    const outcome = outcomeOf(r.outcome ?? '');
    out.set(r.notice_id, {
      state: noticeSendState({ outcome, sentAt: r.sent_at ?? null, kakaoError: r.kakao_error ?? '', createdAt: r.created_at }, now),
      at: r.sent_at ?? r.created_at,
      kind: kindOf(r.kind),
    });
  };
  const rest: string[] = [];
  for (let i = 0; i < want.length; i += 100) {
    const chunk = want.slice(i, i + 100);
    const { data, error } = await supabase
      .from(T)
      .select(LAST_COLS)
      .in('notice_id', chunk)
      .order('created_at', { ascending: false })
      .limit(1000);
    if (error) {
      logCode('마지막 기록 읽기 실패', error);
      throw sendStoreError('보낸 기록을 못 읽었어요', error);
    }
    const rows = (data ?? []) as unknown as LastDb[];
    for (const r of rows) put(r);
    // 1000줄 미만이면 이 묶음의 줄을 다 본 것 — 못 찾은 공지는 보낸 적이 없음
    if (rows.length >= 1000) rest.push(...chunk.filter((id) => !out.has(id)));
  }
  for (let i = 0; i < rest.length; i += 6) {
    const results = await Promise.all(
      rest.slice(i, i + 6).map((id) =>
        supabase.from(T).select(LAST_COLS).eq('notice_id', id).order('created_at', { ascending: false }).limit(1),
      ),
    );
    for (const { data, error } of results) {
      if (error) {
        logCode('마지막 기록 읽기 실패', error);
        throw sendStoreError('보낸 기록을 못 읽었어요', error);
      }
      for (const r of (data ?? []) as unknown as LastDb[]) put(r);
    }
  }
  return out;
}

/**
 * 오늘(한국 0시 이후) 만든 **보내는 줄** 수(N8 — outcome '' 만, 대기·실패 포함, 건너뜀·놓침 제외). count head.
 * noticeId·kind 로 좁힘('이 공지 오늘 바로' = { noticeId, kind:'now' }), excludeId = 이 줄은 빼고(다시 보내기). 실패는 throw.
 */
export async function countSendsToday(opts: { noticeId?: string; kind?: NoticeSendKind; excludeId?: string; nowMs?: number } = {}): Promise<number> {
  const now = typeof opts.nowMs === 'number' && Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  let q = createAdminClient()
    .from(T)
    .select('id', { count: 'exact', head: true })
    .eq('outcome', '')
    .gte('created_at', kstDayStartIso(now));
  if (opts.noticeId !== undefined) {
    const nid = parseUuid(opts.noticeId);
    if (!nid) return 0;
    q = q.eq('notice_id', nid);
  }
  if (opts.kind) q = q.eq('kind', opts.kind);
  if (opts.excludeId !== undefined) {
    const xid = parseUuid(opts.excludeId);
    if (xid) q = q.neq('id', xid);
  }
  const { count, error } = await q;
  if (error) {
    logCode('오늘 보낸 수 세기 실패', error);
    throw sendStoreError('오늘 보낸 수를 못 셌어요', error);
  }
  return count ?? 0;
}

/**
 * 실패·모름 줄 수(홈·목록 숫자) — 보내는 줄 중 kakao_error 가 남은 것(부분 색인 it_notice_sends_attention_idx),
 * 단 2분 안의 in_flight(보내는 중)는 뺌. count head. 실패는 throw.
 */
export async function countProblemSends(): Promise<number> {
  const inFlightCut = new Date(Date.now() - 2 * 60_000).toISOString();
  const { count, error } = await createAdminClient()
    .from(T)
    .select('id', { count: 'exact', head: true })
    .eq('outcome', '')
    .neq('kakao_error', '')
    .or(`kakao_error.neq.${IN_FLIGHT},sent_at.lt."${inFlightCut}"`);
  if (error) {
    logCode('실패·모름 세기 실패', error);
    throw sendStoreError('실패·모름 수를 못 셌어요', error);
  }
  return count ?? 0;
}

/**
 * 이 공지에 "갔는지 모름"(보내는 중 포함)이 남았나 — sent_at 있고 kakao_error 가 남은 보내는 줄.
 * 남아 있으면 지금 보내기·예약 회차·다시 보내기를 막음(uncertain_open — N9). 실패는 throw.
 */
export async function hasUncertainOpen(noticeId: string): Promise<boolean> {
  const nid = parseUuid(noticeId);
  if (!nid) return false;
  const { count, error } = await createAdminClient()
    .from(T)
    .select('id', { count: 'exact', head: true })
    .eq('notice_id', nid)
    .eq('outcome', '')
    .not('sent_at', 'is', null)
    .neq('kakao_error', '');
  if (error) {
    logCode('모름 확인 실패', error);
    throw sendStoreError('앞 기록을 확인하지 못했어요', error);
  }
  return (count ?? 0) > 0;
}

/**
 * 같은 공지·같은 방에 minutes 분 안에 넣은(sent_at 있는 — 보냄·모름·보내는 중) 보내는 줄의 가장 늦은 sent_at — 없으면 null.
 * 지금 보내기의 too_soon(한 번 더 확인) 판정. 실패는 throw.
 */
export async function lastSentWithin(noticeId: string, room: string, minutes: number): Promise<string | null> {
  const nid = parseUuid(noticeId);
  if (!nid || !room) return null;
  const since = new Date(Date.now() - Math.max(1, minutes) * 60_000).toISOString();
  const { data, error } = await createAdminClient()
    .from(T)
    .select('sent_at')
    .eq('notice_id', nid)
    .eq('outcome', '')
    .eq('room', room)
    .gte('sent_at', since)
    .order('sent_at', { ascending: false })
    .limit(1);
  if (error) {
    logCode('최근 보낸 것 확인 실패', error);
    throw sendStoreError('최근 보낸 기록을 확인하지 못했어요', error);
  }
  const r = ((data ?? []) as { sent_at: string | null }[])[0];
  return r?.sent_at ?? null;
}

// ───────── 쓰기 ─────────

export type NoticeSendInsert = {
  noticeId: string;
  kind: NoticeSendKind;
  /** 바로 = 'now:<소문자 uuid>' · 예약 = schedule.occKey(rule id, 회차) */
  occKey: string;
  ruleId?: string | null;
  /** 예약 회차 시각(DB 가 준 next_run_at 그대로) */
  scheduledFor?: string | null;
  outcome: '' | 'skipped' | 'missed';
  skipReason?: string;
  missedCount?: number;
  room?: string;
  message?: string;
  photoCount?: number;
  /** 바로 = 누른 사람(로그인 이름 또는 적은 이름, 20자), 예약 = '예약' */
  sentBy: string;
};

const OCC_NOW_RE = /^now:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REASON_RE = /^[a-z0-9_]{0,24}$/;

/**
 * 기록 줄 하나(회차 하나 = 줄 하나 — occ_key 유일, NT6). 23505 = 다른 요청·깨움이 이미 맡음(already — 보내지 않음).
 * 건너뜀·놓침 줄은 message ''·sent_at null·kakao_error ''(DB 검사). 예외를 던지지 않음(깨움이 실패해도 규칙 옮기기를 하게).
 */
export async function insertNoticeSend(row: NoticeSendInsert): Promise<{ ok: true; id: string } | { ok: false; code: 'already' | 'error' }> {
  try {
    const nid = parseUuid(row.noticeId);
    const kind = row.kind === 'schedule' ? 'schedule' : row.kind === 'now' ? 'now' : null;
    const outcome = row.outcome === 'skipped' || row.outcome === 'missed' ? row.outcome : row.outcome === '' ? '' : null;
    const sending = outcome === '';
    const message = sending ? String(row.message ?? '') : '';
    const room = String(row.room ?? '');
    const skipReason = sending ? '' : String(row.skipReason ?? '');
    const photoCount = sending ? Math.max(0, Math.min(PHOTO_COUNT_DB_MAX, Math.floor(Number(row.photoCount) || 0))) : 0;
    const missedCount = outcome === 'missed' ? Math.max(0, Math.min(MISSED_COUNT_DB_MAX, Math.floor(Number(row.missedCount) || 0))) : 0;
    const ruleId = kind === 'schedule' ? parseUuid(row.ruleId) : null;
    const occ = String(row.occKey ?? '');
    const bad =
      !nid ||
      !kind ||
      outcome === null ||
      (kind === 'now' && !OCC_NOW_RE.test(occ)) ||
      (kind === 'schedule' && (!ruleId || !row.scheduledFor || !occ.startsWith(`${ruleId}@`))) ||
      (sending && (cpLen(message) < 1 || cpLen(message) > MESSAGE_DB_MAX || cpLen(room) < 1)) ||
      cpLen(room) > ROOM_DB_MAX ||
      !REASON_RE.test(skipReason) ||
      (outcome === 'skipped' && !skipReason);
    if (bad) {
      console.warn('[notice-send] 기록 값이 이상해요', 'bad_input');
      return { ok: false, code: 'error' };
    }
    const { data, error } = await createAdminClient()
      .from(T)
      .insert({
        notice_id: nid,
        rule_id: ruleId,
        kind,
        occ_key: occ,
        scheduled_for: kind === 'schedule' ? row.scheduledFor : null,
        outcome,
        skip_reason: skipReason,
        missed_count: missedCount,
        room,
        message,
        photo_count: photoCount,
        sent_by: cutBy(row.sentBy),
      })
      .select('id')
      .single();
    if (error) {
      if (error.code === '23505') return { ok: false, code: 'already' };
      logCode('기록 넣기 실패', error);
      return { ok: false, code: 'error' };
    }
    return { ok: true, id: (data as { id: string }).id };
  } catch (err) {
    logCode('기록 넣기 중단', err);
    return { ok: false, code: 'error' };
  }
}

// ───────── 카톡 한 길 ─────────

/** 이미 차지한 줄(지금은 부르는 곳 없음 — 약속 모양. DB 가 돌려준 값 그대로) */
export type NoticeSendClaim = { sentAt: string; message: string; room: string };

export type NoticeKakaoDelivery =
  | { kakao: 'sent' }
  | { kakao: 'already' }
  | { kakao: 'failed'; code: string }
  | { kakao: 'uncertain'; code: string }
  | {
      kakao: 'not_started';
      code: 'off' | 'not_found' | 'not_sending' | 'empty' | 'room_unknown' | 'room_changed' | 'read_failed' | 'claim_failed';
    };

type OutboxFailure = { outboxStatus?: number; outboxMaybeQueued?: boolean; message?: string };

/** 시간 초과·끊김·5xx 등 "들어갔을 수도" → kakao_error code(ITAS 와 같은 낱말 — message.ts kakaoErrorText) */
function uncertainCode(f: OutboxFailure): string {
  const status = typeof f.outboxStatus === 'number' ? f.outboxStatus : null;
  if (status !== null) return status >= 500 ? 'uncertain_http_5xx' : status === 408 ? 'uncertain_timeout' : 'uncertain_unknown';
  if (f.message === '시간 초과') return 'uncertain_timeout';
  if (f.message === '연결 끊김') return 'uncertain_disconnected';
  return 'uncertain_unknown';
}

/** 내가 차지한 값일 때만 차지 되돌림(카톡을 넣기 전에 멈출 때 — 꺼짐·방 바뀜). 실패는 로그만(줄은 2분 뒤 '모름'으로 보임) */
async function releaseClaim(id: string, claimedAt: string, what: string): Promise<void> {
  const { error } = await createAdminClient().from(T).update({ sent_at: null, kakao_error: '' }).eq('id', id).eq('sent_at', claimedAt);
  if (error) logCode(`${what} — 차지 되돌림 실패`, error);
}

/**
 * 차지한 줄의 outbox 넣기 + 결과 표시(ITAS sendClaimed 와 같음).
 * claimedAt = DB 가 준 sent_at 문자열 그대로 — 되돌림·표시 정리는 늘 .eq('sent_at', claimedAt).
 */
async function sendClaimed(id: string, claimedAt: string, room: string, message: string): Promise<NoticeKakaoDelivery> {
  const supabase = createAdminClient();
  try {
    await enqueueOutbox(room, message);
  } catch (err) {
    const f = (err ?? {}) as OutboxFailure;
    const maybeQueued = f.outboxMaybeQueued !== false; // 모양을 모르면 "들어갔을 수도"(되돌리지 않음)
    const status = typeof f.outboxStatus === 'number' ? f.outboxStatus : '';

    if (maybeQueued) {
      // 큐에 들어갔을 수도 → 되돌리지 않음(두 번 갈 수 있어서). 표시만 모름 code
      const code = uncertainCode(f);
      console.warn('[notice-send] 카톡 넣기 — 갔는지 모름', code, status);
      const { error: markErr } = await supabase.from(T).update({ kakao_error: code }).eq('id', id).eq('sent_at', claimedAt);
      if (markErr) logCode('카톡 — 모름 표시 실패(처리 중 표시가 남음)', markErr);
      return { kakao: 'uncertain', code };
    }

    // 확실한 거절 → 내가 차지한 값일 때만 되돌림(NT10)
    const code = typeof f.outboxStatus === 'number' ? 'rejected_http_4xx' : 'rejected_no_key';
    console.warn('[notice-send] 카톡 넣기 — 거절', code, status);
    const { data: undone, error: undoErr } = await supabase
      .from(T)
      .update({ sent_at: null, kakao_error: code })
      .eq('id', id)
      .eq('sent_at', claimedAt)
      .select('id');
    // 되돌림이 confirm_has_sent(23514 — 보내는 중에 [확인함])에 걸리거나 0줄이면 revert_failed + 모름(사람이 [확인함]). 카톡은 안 갔음.
    if (undoErr || !(undone ?? []).length) {
      if (undoErr) logCode('카톡 — 보냄 표시 되돌림 실패', undoErr);
      else console.warn('[notice-send] 카톡 — 보냄 표시 되돌림 0줄(그 사이 바뀜)');
      const { error: markErr } = await supabase.from(T).update({ kakao_error: 'revert_failed' }).eq('id', id).not('sent_at', 'is', null);
      if (markErr) logCode('카톡 — 되돌림 실패 표시도 실패', markErr);
      return { kakao: 'uncertain', code: 'revert_failed' };
    }
    return { kakao: 'failed', code };
  }

  // 성공 — sent_at 은 다시 안 씀. 처리 중 표시만 지움(같은 차지 값일 때만)
  const { error: doneErr } = await supabase
    .from(T)
    .update({ kakao_error: '', kakao_tried_at: new Date().toISOString() })
    .eq('id', id)
    .eq('sent_at', claimedAt);
  if (doneErr) logCode('카톡 — 넣은 뒤 표시 정리 실패(모름으로 보임)', doneErr);
  return { kakao: 'sent' };
}

/**
 * 기록 한 줄의 카톡 넣기 — 지금 보내기·🔁 다시 보내기·예약 회차가 모두 이 함수 하나(요청 안에서 — after() 아님, NT19).
 * - 첫 줄에서 스위치 NOTICE_KAKAO_ENABLED 확인(NT12 — 꺼져 있으면 차지·outbox 0, 이미 차지한 claim 이면 내 값일 때 되돌림).
 * - 줄 읽기(보내는 줄만 — 건너뜀·놓침은 not_sending) → 지금 공지의 방 열쇠 → 방 상수(목록에 없으면 room_unknown)
 *   → 줄의 room 과 다르면 room_changed(N3 — 안 보냄) → sent_at 빈 줄만 조건부 차지(room 도 같을 때만) → 돌려받은 room·message 로 outbox 1번.
 * 줄당 outbox INSERT 최대 1번(sent_at 차지). 표 없음은 throw, 그 밖 읽기·차지 실패는 not_started.
 */
export async function deliverNoticeKakao(sendId: string, claim?: NoticeSendClaim): Promise<NoticeKakaoDelivery> {
  const sid = parseUuid(sendId);
  if (!NOTICE_KAKAO_ENABLED) {
    if (sid && claim) await releaseClaim(sid, claim.sentAt, '카톡 꺼짐');
    return { kakao: 'not_started', code: 'off' };
  }
  if (!sid) return { kakao: 'not_started', code: 'not_found' };

  const supabase = createAdminClient();
  // 1) 줄 읽기
  const { data: cur, error: readErr } = await supabase.from(T).select('id,notice_id,outcome,sent_at,room,message').eq('id', sid).maybeSingle();
  if (readErr) {
    logCode('카톡 — 기록 읽기 실패', readErr);
    if (claim) await releaseClaim(sid, claim.sentAt, '카톡 — 기록 읽기 실패');
    if (readErr.code === '42P01' || readErr.code === 'PGRST205') throw sendStoreError('보낸 기록을 못 읽었어요', readErr);
    return { kakao: 'not_started', code: 'read_failed' };
  }
  const row = cur as { id: string; notice_id: string; outcome: string; sent_at: string | null; room: string; message: string } | null;
  if (!row) return { kakao: 'not_started', code: 'not_found' };
  if ((row.outcome ?? '') !== '') return { kakao: 'not_started', code: 'not_sending' };

  // 2) 지금 방 상수(N3) — 공지의 방 열쇠로. 줄의 room 과 다르면 안 보냄
  let roomNow: string | null = null;
  try {
    const notice = await readNoticeForSend(row.notice_id);
    roomNow = notice ? (noticeRoomByKey(notice.roomKey)?.room ?? null) : null;
  } catch (err) {
    logCode('카톡 — 공지 읽기 실패', err);
    if (claim) await releaseClaim(sid, claim.sentAt, '카톡 — 공지 읽기 실패');
    return { kakao: 'not_started', code: 'read_failed' };
  }
  if (!roomNow) {
    if (claim) await releaseClaim(sid, claim.sentAt, '카톡 — 방 없음');
    return { kakao: 'not_started', code: 'room_unknown' };
  }
  if ((row.room ?? '') !== roomNow || (claim && claim.room !== roomNow)) {
    if (claim) await releaseClaim(sid, claim.sentAt, '카톡 — 방 바뀜');
    return { kakao: 'not_started', code: 'room_changed' };
  }

  if (claim) {
    if (!claim.message.trim()) {
      await releaseClaim(sid, claim.sentAt, '카톡 — 빈 글');
      return { kakao: 'not_started', code: 'empty' };
    }
    return sendClaimed(sid, claim.sentAt, claim.room, claim.message);
  }
  if (row.sent_at) return { kakao: 'already' };
  if (!(row.message ?? '').trim()) return { kakao: 'not_started', code: 'empty' };

  // 3) 차지 — sent_at 빈 보내는 줄이고 방이 그대로일 때만. DB 가 준 sent_at·room·message 를 그대로 씀(NT7)
  const now = new Date().toISOString();
  const { data: claimed, error: claimErr } = await supabase
    .from(T)
    .update({ sent_at: now, kakao_tried_at: now, kakao_error: IN_FLIGHT })
    .eq('id', sid)
    .eq('outcome', '')
    .eq('room', roomNow)
    .is('sent_at', null)
    .select('sent_at,room,message');
  if (claimErr) {
    logCode('카톡 — 보냄 표시(차지) 실패', claimErr);
    return { kakao: 'not_started', code: 'claim_failed' };
  }
  const got = (claimed ?? []) as { sent_at: string | null; room: string; message: string }[];
  if (!got.length || !got[0].sent_at) return { kakao: 'already' };
  const g = got[0];
  const claimedAt = g.sent_at as string;
  if ((g.room ?? '') !== roomNow) {
    // 조건으로 막았으므로 오지 않음 — 혹시 와도 보내지 않고 내 차지를 되돌림(N3)
    await releaseClaim(sid, claimedAt, '카톡 — 방 바뀜(차지 뒤)');
    return { kakao: 'not_started', code: 'room_changed' };
  }
  if (!(g.message ?? '').trim()) {
    await releaseClaim(sid, claimedAt, '카톡 — 빈 글(차지 뒤)');
    return { kakao: 'not_started', code: 'empty' };
  }
  return sendClaimed(sid, claimedAt, g.room, g.message);
}

/**
 * [확인함] — 사람이 카톡방을 본 뒤(outbox 안 부름 — N4, ITAS confirmItasReportKakaoManually 두 갈래 그대로).
 * - 모름(uncertain): expectedSentAt = 화면이 본 sentAt → kakao_error 만 지움(그 sent_at·kakao_error 가 있을 때만)
 * - 실패·대기(failed/pending)인데 📋 글 복사로 직접 보냄: expectedSentAt = null → sent_at 을 지금으로(빈 줄일 때만 — 이후 🔁 막힘)
 * 둘 다 보내는 줄만(outcome ''), kakao_confirmed_at·_by(20자) 기록. 바뀐 줄이 없으면 false(그 사이 상태가 바뀜). 실패는 throw.
 */
export async function confirmNoticeSendManually(sendId: string, expectedSentAt: string | null, by: string): Promise<boolean> {
  const sid = parseUuid(sendId);
  if (!sid) return false;
  const who = cutBy(by);
  const now = new Date().toISOString();
  const supabase = createAdminClient();
  const q =
    expectedSentAt === null
      ? supabase
          .from(T)
          .update({ sent_at: now, kakao_error: '', kakao_confirmed_at: now, kakao_confirmed_by: who })
          .eq('id', sid)
          .eq('outcome', '')
          .is('sent_at', null)
      : supabase
          .from(T)
          .update({ kakao_error: '', kakao_confirmed_at: now, kakao_confirmed_by: who })
          .eq('id', sid)
          .eq('outcome', '')
          .eq('sent_at', expectedSentAt)
          .neq('kakao_error', '');
  const { data, error } = await q.select('id');
  if (error) {
    logCode('카톡 확인함 실패', error);
    throw sendStoreError('표시를 못 바꿨어요', error);
  }
  return (data ?? []).length > 0;
}
