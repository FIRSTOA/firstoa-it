import 'server-only';

/**
 * ITAS 처리 보고 표(it_itas_reports) 읽기·쓰기 한 곳 + 카톡 넣기 한 길 — 설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md N28~N32 · §5-4
 * + 검사실 구현 전 조건 K12~K14·K19. 입고 lib/receivingReport/store.ts deliverReceivingKakao 와 **같은 규칙으로 새로 씀**(공유·일반화 없음).
 * - **ITAS 에서 enqueueOutbox 를 import 하는 곳은 이 파일 하나**(K1). 방 이름은 reportConfig.ts 상수만(K2).
 * - 보고 한 줄 = 카톡 한 번(seq 1,2,…). 보내기 전 막기(모름 → 같은 글 → 안 간 줄 → 새 줄)는 전부 차지 **전에**(K7·K19).
 * - 카톡: 차지(sent_at 빈 줄만 조건부 — kakao_error 'in_flight') → outbox 1줄(8초·재시도 없음) →
 *   확실한 거절(408 뺀 4xx·키 없음)만 **내가 차지한 sent_at 문자열(.eq)** 일 때 되돌림 → 시간 초과·끊김·5xx = 모름(되돌리지 않음).
 *   차지한 뒤 sent_at 은 다시 안 씀. 모름 줄은 사람이 카톡방을 보고 [확인함](outbox 안 부름).
 * - 상태 칸 kakao_error 엔 code 만(DB 검사 ^[a-z0-9_]{0,40}$ — 쉬운 말은 reportMessage.kakaoErrorText).
 * - 로그·오류 문구엔 code·HTTP 상태만(글·방 이름·업체명·details 없음 — K8).
 */
import { enqueueOutbox } from '@/lib/messengerOutbox';
import { createAdminClient, ITAS_REPORTS_TABLE } from '@/lib/supabase/server';
import { parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { itasStoreError } from './photoStore';
import {
  ITAS_PHOTO_MAX_PER_KIND,
  ITAS_REPORT_KAKAO_ENABLED,
  ITAS_REPORT_KAKAO_ROOM,
  ITAS_REPORT_MAX_PER_TICKET,
  ITAS_REPORT_MESSAGE_MAX,
  ITAS_REPORT_PHOTO_PATHS_MAX,
} from './reportConfig';
import { cleanReportBy, itasKakaoState, itasReportBlock, nextItasReportSeq, type ItasKakaoDelivery, type ItasReportView } from './reportMessage';

export type { ItasKakaoDelivery, ItasReportView } from './reportMessage';

const T = ITAS_REPORTS_TABLE;
const IN_FLIGHT = 'in_flight';

const logCode = (what: string, code: unknown) => console.warn(`[itas-report] ${what}`, String(code ?? 'unknown').slice(0, 12));

// ───────── 줄 → 화면 모양 ─────────

type ReportRow = {
  id: string;
  ticket_id: string;
  seq: number;
  sent_at: string | null;
  kakao_error: string;
  photo_before: number;
  photo_after: number;
  author: string;
  created_at: string;
  updated_at: string;
  message: string;
};
const COLS = 'id,ticket_id,seq,sent_at,kakao_error,photo_before,photo_after,author,created_at,updated_at,message';

function toView(r: ReportRow): ItasReportView {
  return {
    id: r.id,
    seq: r.seq,
    sentAt: r.sent_at,
    state: itasKakaoState({ sentAt: r.sent_at, kakaoError: r.kakao_error ?? '' }),
    kakaoError: r.kakao_error ?? '',
    before: r.photo_before ?? 0,
    after: r.photo_after ?? 0,
    author: r.author ?? '',
    createdAt: r.created_at,
    message: r.message ?? '',
  };
}

/** 접수의 보고 줄 전부(seq 내림 — DB 검사로 20줄 이하). 표 없음·실패는 throw(itasStoreError) */
async function readRows(ticketId: string): Promise<ReportRow[]> {
  const tid = parseUuid(ticketId);
  if (!tid) return [];
  const { data, error } = await createAdminClient()
    .from(T)
    .select(COLS)
    .eq('ticket_id', tid)
    .order('seq', { ascending: false })
    .limit(ITAS_REPORT_MAX_PER_TICKET * 2);
  if (error) {
    logCode('보고 읽기 실패', error.code);
    throw itasStoreError('처리 보고를 못 읽었어요', error);
  }
  return (data ?? []) as unknown as ReportRow[];
}

const blockRowOf = (r: ReportRow) => ({ seq: r.seq, sentAt: r.sent_at, kakaoError: r.kakao_error ?? '', message: r.message ?? '' });

/** 접수의 보고(seq 내림, 20줄 이하) — 상세 카톡 상자 */
export async function readItasReports(ticketId: string): Promise<ItasReportView[]> {
  return (await readRows(ticketId)).map(toView);
}

/** 보고 한 줄(+ 접수 id) — 없으면 null. 표 없음·실패는 throw */
export async function readItasReport(reportId: string): Promise<(ItasReportView & { ticketId: string }) | null> {
  const rid = parseUuid(reportId);
  if (!rid) return null;
  const { data, error } = await createAdminClient().from(T).select(COLS).eq('id', rid).maybeSingle();
  if (error) {
    logCode('보고 한 줄 읽기 실패', error.code);
    throw itasStoreError('처리 보고를 못 읽었어요', error);
  }
  if (!data) return null;
  const r = data as unknown as ReportRow;
  return { ...toView(r), ticketId: r.ticket_id };
}

/**
 * 카톡 보고 줄(보냄·모름·실패 — 상태 무관)의 photo_paths 합집합 = 못 지우는 사진(N23·K18).
 * 잘못 올린 잠긴 사진은 앱에서 못 지움 — 사람이 Supabase Storage 에서 직접 지움. 표 없음·실패는 throw.
 */
export async function lockedPhotoPaths(ticketId: string): Promise<Set<string>> {
  const tid = parseUuid(ticketId);
  const out = new Set<string>();
  if (!tid) return out;
  const { data, error } = await createAdminClient().from(T).select('photo_paths').eq('ticket_id', tid).limit(ITAS_REPORT_MAX_PER_TICKET * 2);
  if (error) {
    logCode('잠긴 사진 읽기 실패', error.code);
    throw itasStoreError('카톡에 든 사진을 확인하지 못했어요', error);
  }
  for (const r of (data ?? []) as { photo_paths: unknown }[]) {
    if (!Array.isArray(r.photo_paths)) continue;
    for (const p of r.photo_paths) if (typeof p === 'string') out.add(p);
  }
  return out;
}

// ───────── 보내기 전 저장(N29 ⓐ~ⓓ) ─────────

/** 차지까지 끝낸 줄(ⓒ) — 카톡에 넣을 글은 DB 가 돌려준 값 */
export type ItasReportClaim = { sentAt: string; message: string };

export type ItasReportUpsertInput = {
  ticketId: string;
  /** 부르는 쪽이 글을 만들 때 쓴 번째(nextItasReportSeq) — 저장 직전 다시 계산한 값과 다르면 busy(그 사이 누가 보냄) */
  seq: number;
  message: string;
  photoPaths: string[];
  before: number;
  after: number;
  workUpdatedAt: string;
  author: string;
};

const badInput = (what: string) => Object.assign(new Error(`보고 값이 이상해요(${what})`), { code: 'bad_input' });
const intIn = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

/**
 * 보내기 직전 보고 줄 정하기(N29) — **모든 막기가 차지 전**(K19):
 *   스위치 꺼짐 → off(줄 0 — K6) → 지금 줄들을 다시 읽어 ⓐ 모름 줄 있음 → uncertain_open ⓑ 마지막으로 보낸 글과 머리줄 뺀 본문이 같음 → same(K12)
 *   · 상한 → too_many · 다시 계산한 번째 ≠ 글을 만든 번째 → busy
 *   ⓒ 안 간 줄(sent_at 비어 있음 — 실패)이 있으면 **글 교체와 차지를 한 update 로**(K13: sent_at is null + 읽은 updated_at 조건) → 0줄이면 busy(outbox 안 부름)
 *      → claim 을 돌려줌(deliverItasReportKakao(id, claim) 이 바로 outbox)
 *   ⓓ 아니면 seq 새 줄 insert(sent_at 비움) — (ticket_id, seq) 유일·안 간 줄 하나 부분 유일에 걸리면(23505) busy → claim null(deliver 가 차지)
 * 표 없음·그 밖 DB 오류는 throw(itasStoreError), 값 모양이 이상하면 throw(code 'bad_input').
 */
export async function upsertItasReportForSend(
  input: ItasReportUpsertInput,
): Promise<
  { ok: true; id: string; claim: ItasReportClaim | null } | { ok: false; code: 'off' | 'uncertain_open' | 'same' | 'busy' | 'too_many' }
> {
  if (!ITAS_REPORT_KAKAO_ENABLED) return { ok: false, code: 'off' };
  const tid = parseUuid(input.ticketId);
  if (!tid) throw badInput('ticket');
  const msgLen = Array.from(input.message ?? '').length;
  if (msgLen < 1 || msgLen > ITAS_REPORT_MESSAGE_MAX) throw badInput('message');
  // 번째 상한(20)은 아래 itasReportBlock 이 too_many 로 먼저 돌려줌(여기서 막으면 too_many 대신 bad_input 이 됨)
  if (!Number.isInteger(input.seq) || input.seq < 1) throw badInput('seq');
  if (!Array.isArray(input.photoPaths) || input.photoPaths.length > ITAS_REPORT_PHOTO_PATHS_MAX || !input.photoPaths.every((p) => typeof p === 'string')) {
    throw badInput('photos');
  }
  if (!intIn(input.before, 0, ITAS_PHOTO_MAX_PER_KIND) || !intIn(input.after, 0, ITAS_PHOTO_MAX_PER_KIND)) throw badInput('count');
  const author = cleanReportBy(input.author);
  if (!author) throw badInput('author');
  const workUpdatedAt = typeof input.workUpdatedAt === 'string' ? input.workUpdatedAt.slice(0, 40) : '';

  const rows = await readRows(tid);
  const block = itasReportBlock(rows.map(blockRowOf), input.message);
  if (block) return { ok: false, code: block };
  if (nextItasReportSeq(rows.map(blockRowOf)) !== input.seq) return { ok: false, code: 'busy' };

  const content = {
    message: input.message,
    photo_paths: [...input.photoPaths],
    photo_before: input.before,
    photo_after: input.after,
    work_updated_at: workUpdatedAt,
    author,
    room: ITAS_REPORT_KAKAO_ROOM,
  };
  const supabase = createAdminClient();

  const unsent = rows.find((r) => !r.sent_at);
  if (unsent) {
    // ⓒ 한 번도 안 간 줄 — 글 교체 + 차지를 한 update 로(K13). 읽은 뒤 누가 고쳤거나 차지했으면 0줄 → busy
    const now = new Date().toISOString();
    const { data, error } = await supabase
      .from(T)
      .update({ ...content, sent_at: now, kakao_tried_at: now, kakao_error: IN_FLIGHT })
      .eq('id', unsent.id)
      .is('sent_at', null)
      .eq('updated_at', unsent.updated_at)
      .select('id,sent_at,message');
    if (error) {
      logCode('안 간 보고 다시 쓰기 실패', error.code);
      throw itasStoreError('처리 보고를 저장하지 못했어요', error);
    }
    const got = (data ?? []) as { id: string; sent_at: string | null; message: string }[];
    if (!got.length || !got[0].sent_at) return { ok: false, code: 'busy' };
    return { ok: true, id: got[0].id, claim: { sentAt: got[0].sent_at, message: got[0].message } };
  }

  // ⓓ 새 줄(차지는 deliverItasReportKakao 가 — sent_at is null 조건부)
  const { data, error } = await supabase
    .from(T)
    .insert({ ticket_id: tid, seq: input.seq, ...content })
    .select('id')
    .single();
  if (error) {
    if (error.code === '23505') return { ok: false, code: 'busy' };
    logCode('보고 저장 실패', error.code);
    throw itasStoreError('처리 보고를 저장하지 못했어요', error);
  }
  return { ok: true, id: (data as { id: string }).id, claim: null };
}

// ───────── 카톡 한 길 ─────────

type OutboxFailure = { outboxStatus?: number; outboxMaybeQueued?: boolean; message?: string };

/** 시간 초과·끊김·5xx 등 "들어갔을 수도" → kakao_error code */
function uncertainCode(f: OutboxFailure): string {
  const status = typeof f.outboxStatus === 'number' ? f.outboxStatus : null;
  if (status !== null) return status >= 500 ? 'uncertain_http_5xx' : status === 408 ? 'uncertain_timeout' : 'uncertain_unknown';
  if (f.message === '시간 초과') return 'uncertain_timeout';
  if (f.message === '연결 끊김') return 'uncertain_disconnected';
  return 'uncertain_unknown';
}

/**
 * 차지한 줄의 outbox 넣기 + 결과 표시(입고 deliverReceivingKakao 3)·4) 단계와 같음).
 * claimedAt = DB 가 준 sent_at 문자열 그대로 — 되돌림·표시 정리는 늘 .eq('sent_at', claimedAt).
 */
async function sendClaimed(id: string, claimedAt: string, message: string): Promise<ItasKakaoDelivery> {
  const supabase = createAdminClient();
  try {
    await enqueueOutbox(ITAS_REPORT_KAKAO_ROOM, message);
  } catch (err) {
    const f = (err ?? {}) as OutboxFailure;
    const maybeQueued = f.outboxMaybeQueued !== false; // 모양을 모르면 "들어갔을 수도"(되돌리지 않음)
    const status = typeof f.outboxStatus === 'number' ? f.outboxStatus : '';

    if (maybeQueued) {
      // 큐에 들어갔을 수도 → 되돌리지 않음(두 번 갈 수 있어서). 표시만 모름 code
      const code = uncertainCode(f);
      console.warn('[itas-report] 카톡 넣기 — 갔는지 모름', code, status);
      const { error: markErr } = await supabase.from(T).update({ kakao_error: code }).eq('id', id).eq('sent_at', claimedAt);
      if (markErr) logCode('카톡 — 모름 표시 실패(처리 중 표시가 남음)', markErr.code);
      return { kakao: 'uncertain', code };
    }

    // 확실한 거절 → 내가 차지한 값일 때만 되돌림
    const code = typeof f.outboxStatus === 'number' ? 'rejected_http_4xx' : 'rejected_no_key';
    console.warn('[itas-report] 카톡 넣기 — 거절', code, status);
    const { data: undone, error: undoErr } = await supabase
      .from(T)
      .update({ sent_at: null, kakao_error: code })
      .eq('id', id)
      .eq('sent_at', claimedAt)
      .select('id');
    // K14: 되돌림이 안 간 줄 하나 부분 유일(23505 — it_itas_reports_one_unsent_uq)이나 confirm_has_sent(23514 — 보내는 중에 [확인함])에 걸려도
    // 입고 undoErr 가지처럼 revert_failed + 모름(사람이 [확인함]). 카톡은 안 갔음.
    if (undoErr || !(undone ?? []).length) {
      if (undoErr) logCode('카톡 — 보냄 표시 되돌림 실패', undoErr.code);
      else console.warn('[itas-report] 카톡 — 보냄 표시 되돌림 0줄(그 사이 바뀜)');
      const { error: markErr } = await supabase.from(T).update({ kakao_error: 'revert_failed' }).eq('id', id);
      if (markErr) logCode('카톡 — 되돌림 실패 표시도 실패', markErr.code);
      return { kakao: 'uncertain', code: 'revert_failed' };
    }
    return { kakao: 'failed', code };
  }

  // 성공 — sent_at 은 다시 안 씀. 처리 중 표시만 지움.
  // 보내는 중(차지~outbox 8초)에 누가 [확인함]을 눌러도 이 정리는 .eq('sent_at', claimedAt) 이라 같은 줄만 — 안전(K14).
  const { error: doneErr } = await supabase
    .from(T)
    .update({ kakao_error: '', kakao_tried_at: new Date().toISOString() })
    .eq('id', id)
    .eq('sent_at', claimedAt);
  if (doneErr) logCode('카톡 — 넣은 뒤 표시 정리 실패(모름으로 보임)', doneErr.code);
  return { kakao: 'sent' };
}

/**
 * 보고 하나의 카톡 넣기 — 보내기(sendItasReport)·🔁 다시 보내기(retry) 둘 다 이 함수 하나(요청 안에서 — after() 아님, K11).
 * - 첫 줄에서 스위치 확인(K19 이중 방어 — 꺼져 있으면 차지·outbox 0, 이미 차지한 claim 이면 내가 차지한 값일 때 되돌림).
 * - claim 없음(ⓓ 새 줄·다시 보내기): 줄 읽기 → sent_at 빈 줄만 조건부 차지(kakao_error 'in_flight', room = 지금 상수) → 저장된 글 그대로 outbox.
 *   차지 update 가 돌려준 message 를 보냄(읽은 뒤 바뀐 글이 섞이지 않게).
 * - claim 있음(ⓒ — upsert 가 글 교체와 차지를 한 update 로 끝냄): 바로 outbox.
 * 보고당 outbox INSERT 최대 1번(sent_at 차지). 표 없음은 throw, 그 밖 읽기·차지 실패는 not_started.
 */
export async function deliverItasReportKakao(reportId: string, claim?: ItasReportClaim): Promise<ItasKakaoDelivery> {
  const rid = parseUuid(reportId);
  if (!ITAS_REPORT_KAKAO_ENABLED) {
    if (rid && claim) {
      const { error } = await createAdminClient().from(T).update({ sent_at: null, kakao_error: '' }).eq('id', rid).eq('sent_at', claim.sentAt);
      if (error) logCode('카톡 꺼짐 — 차지 되돌림 실패', error.code);
    }
    return { kakao: 'not_started', code: 'off' };
  }
  if (!rid) return { kakao: 'not_started', code: 'not_found' };
  if (claim) {
    if (!claim.message.trim()) return { kakao: 'not_started', code: 'empty' };
    return sendClaimed(rid, claim.sentAt, claim.message);
  }

  const supabase = createAdminClient();
  // 1) 차지 전에 줄을 먼저 읽음
  const { data: cur, error: readErr } = await supabase.from(T).select('id,sent_at,message').eq('id', rid).maybeSingle();
  if (readErr) {
    logCode('카톡 — 보고 읽기 실패', readErr.code);
    if (readErr.code === '42P01' || readErr.code === 'PGRST205') throw itasStoreError('처리 보고를 못 읽었어요', readErr);
    return { kakao: 'not_started', code: 'read_failed' };
  }
  const row = cur as { id: string; sent_at: string | null; message: string } | null;
  if (!row) return { kakao: 'not_started', code: 'not_found' };
  if (row.sent_at) return { kakao: 'already' };
  if (!(row.message ?? '').trim()) return { kakao: 'not_started', code: 'empty' };

  // 2) 차지 — sent_at 빈 줄만. DB 가 준 sent_at·message 를 그대로 씀
  const now = new Date().toISOString();
  const { data: claimed, error: claimErr } = await supabase
    .from(T)
    .update({ sent_at: now, kakao_tried_at: now, kakao_error: IN_FLIGHT, room: ITAS_REPORT_KAKAO_ROOM })
    .eq('id', rid)
    .is('sent_at', null)
    .select('sent_at,message');
  if (claimErr) {
    logCode('카톡 — 보냄 표시(차지) 실패', claimErr.code);
    return { kakao: 'not_started', code: 'claim_failed' };
  }
  const got = (claimed ?? []) as { sent_at: string | null; message: string }[];
  if (!got.length || !got[0].sent_at) return { kakao: 'already' };
  return sendClaimed(rid, got[0].sent_at, got[0].message ?? '');
}

/**
 * [확인함] — 사람이 카톡방을 본 뒤(outbox 안 부름 — 카톡이 새로 가는 길 없음).
 * - 모름(uncertain): expectedSentAt = 화면이 본 sentAt → kakao_error 만 지움(그 sent_at·kakao_error 가 있을 때만)
 * - 실패·아직(failed/pending)인데 📋 글 복사로 직접 보냄: expectedSentAt = null → sent_at 을 지금으로(빈 줄일 때만 — 이후 🔁 막힘)
 * 둘 다 kakao_confirmed_at·_by 기록. 바뀐 줄이 없으면 false(그 사이 상태가 바뀜). 실패는 throw.
 */
export async function confirmItasReportKakaoManually(reportId: string, expectedSentAt: string | null, by: string): Promise<boolean> {
  const rid = parseUuid(reportId);
  if (!rid) return false;
  const who = cleanReportBy(by);
  const now = new Date().toISOString();
  const supabase = createAdminClient();
  const q =
    expectedSentAt === null
      ? supabase.from(T).update({ sent_at: now, kakao_error: '', kakao_confirmed_at: now, kakao_confirmed_by: who }).eq('id', rid).is('sent_at', null)
      : supabase
          .from(T)
          .update({ kakao_error: '', kakao_confirmed_at: now, kakao_confirmed_by: who })
          .eq('id', rid)
          .eq('sent_at', expectedSentAt)
          .neq('kakao_error', '');
  const { data, error } = await q.select('id');
  if (error) {
    logCode('카톡 확인함 실패', error.code);
    throw itasStoreError('표시를 못 바꿨어요', error);
  }
  return (data ?? []).length > 0;
}
