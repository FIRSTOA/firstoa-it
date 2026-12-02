import 'server-only';

/**
 * 입고 보고 표(it_receiving_reports) 읽기·쓰기 한 곳 + 카톡 넣기 한 길(설계 docs/tasks/2026-12-02-receiving-kakao.md R6·R7·R8·R11·§8 A,
 * 검사실 구현 전 보강 2026-12-02). 반출 deliverWithdrawalKakao 와 **같은 규칙으로 새로 씀**(일반화·공유 없음 — R9).
 * - 보고 저장 = INSERT 한 줄(같은 id 두 번 = 23505 → "이미 저장됨"). id 는 서버가 정함(createReceivingReportId).
 * - 카톡 = deliverReceivingKakao 하나(보내기·🔁 다시 보내기 둘 다) — **enqueueOutbox 를 import 하는 곳은 여기뿐**.
 *   줄 읽기 → sent_at 이 빈 줄만 조건부 update 로 차지(DB 가 준 sent_at 문자열 기억, kakao_error 에 처리 중 표시) → outbox 1줄 →
 *   확실한 거절(설정 없음·408 뺀 4xx)만 "내가 차지한 값일 때" 되돌림, 시간 초과·연결 끊김·5xx 는 되돌리지 않고 "발송 여부 확인 필요".
 *   차지한 뒤엔 sent_at 을 다시 쓰지 않음. 처리 중에 끊긴 줄은 화면에 uncertain → [확인함]으로만(자동 재시도·되돌림 없음).
 *   스위치(RECEIVING_KAKAO_ENABLED)가 꺼져 있으면 차지도 outbox 도 안 함.
 * - 입고 대장(it_receiving_log)은 **읽기만**, 필요한 칸만(매입가·구매 링크·비고 안 읽음), status = '입고완료' 인 줄만 사본으로.
 * - 표가 없으면(42P01/PGRST205 만) missingTable 오류. 로그·오류 문구엔 code 만(details 에 행 값이 들어감).
 * - 화면·앨범으로 가는 값엔 units(요청자 이름)·message 를 싣지 않음(T7) — 글은 readReceivingReportMessage 로 한 건씩.
 */
import { randomUUID } from 'node:crypto';
import { enqueueOutbox } from '@/lib/messengerOutbox';
import { createAdminClient, RECEIVING_REPORTS_TABLE, RECEIVING_TABLE } from '@/lib/supabase/server';
import { RECEIVING_KAKAO_ENABLED, RECEIVING_KAKAO_ROOM, RECEIVING_REPORT_LIST_DAYS } from './config';
import { kstDaysAgo, receivingKakaoState, type ReceivingUnitSource } from './message';
import type { ReceivingReportListItem, ReceivingReportPhoto, ReceivingReportUnit, ReceivingReportView } from './types';

const T = RECEIVING_REPORTS_TABLE;

// ── 오류 ─────────────────────────────────────────────────────

type PgErr = { code?: string; message?: string } | null | undefined;

/** 표가 아직 없음 — 42P01(undefined_table)·PGRST205(스키마에 표 없음) 만. 권한 오류 등은 오류로 */
export function isMissingReceivingReportTable(err: PgErr): boolean {
  return err?.code === '42P01' || err?.code === 'PGRST205';
}

/** 표 오류 → code 만 담은 Error(missingTable 표시). 메시지·details(행 값) 버림 */
function storeError(what: string, err: PgErr): Error & { code: string; missingTable: boolean } {
  const code = err?.code ?? 'unknown';
  return Object.assign(new Error(`${what}(${code})`), { code, missingTable: isMissingReceivingReportTable(err) });
}

/** storeError 로 던진 오류가 "표 없음"인지(액션이 missingTable 로 돌려줄 때) */
export function isMissingTableError(err: unknown): boolean {
  return Boolean((err as { missingTable?: boolean } | null)?.missingTable);
}

const logCode = (what: string, err: PgErr) => console.warn(`[receiving-report] ${what}`, err?.code ?? 'unknown');

// ── 줄 → 화면 모양 ──────────────────────────────────────────

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strs = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === 'string');

/** 단건 보기 칸(units·message·note 안 읽음 — photos 는 장 수만 세려고) */
const VIEW_COLS = 'id,report_date,receiving_ids,photos,author,sent_at,kakao_error,created_at';

type ViewRow = {
  id: string;
  report_date: string;
  receiving_ids: unknown;
  photos: unknown;
  author: string;
  sent_at: string | null;
  kakao_error: string;
  created_at: string;
};

function toView(r: ViewRow): ReceivingReportView {
  const receivingIds = strs(r.receiving_ids);
  return {
    id: r.id,
    reportDate: r.report_date,
    receivingIds,
    unitCount: receivingIds.length,
    photoCount: arr(r.photos).length,
    author: r.author,
    kakao: receivingKakaoState({ sentAt: r.sent_at, kakaoError: r.kakao_error }),
    kakaoError: r.kakao_error,
    sentAt: r.sent_at,
    createdAt: r.created_at,
  };
}

// ── id ───────────────────────────────────────────────────────

/** 새 보고 id(입고완료 창을 열 때) — 사진 폴더·공개 앨범 키 */
export function createReceivingReportId(): string {
  return randomUUID();
}

// ── 보고 읽기 ────────────────────────────────────────────────

/** 보고 하나(좁게 — 없으면 null). 표 없음·읽기 실패는 throw(storeError — isMissingTableError 로 구분) */
export async function readReceivingReportView(id: string): Promise<ReceivingReportView | null> {
  const { data, error } = await createAdminClient().from(T).select(VIEW_COLS).eq('id', id).maybeSingle();
  if (error) {
    logCode('보고 읽기 실패', error);
    throw storeError('입고 보고를 못 읽었어요', error);
  }
  return data ? toView(data as unknown as ViewRow) : null;
}

/** 그 id 의 보고 줄이 있는지(사진 올리기·지우기 — 저장된 보고는 사진을 안 바꿈 R14). 표 없음·실패는 throw */
export async function receivingReportExists(id: string): Promise<boolean> {
  const { data, error } = await createAdminClient().from(T).select('id').eq('id', id).maybeSingle();
  if (error) {
    logCode('보고 있음 확인 실패', error);
    throw storeError('입고 보고를 못 읽었어요', error);
  }
  return Boolean(data);
}

/** 카톡 글 한 건(📋 글 복사 — 목록엔 글을 안 실음). 없으면 null */
export async function readReceivingReportMessage(
  id: string,
): Promise<{ message: string; sentAt: string | null; kakaoError: string } | null> {
  const { data, error } = await createAdminClient().from(T).select('message,sent_at,kakao_error').eq('id', id).maybeSingle();
  if (error) {
    logCode('카톡 글 읽기 실패', error);
    throw storeError('카톡 글을 못 읽었어요', error);
  }
  if (!data) return null;
  const r = data as { message: string; sent_at: string | null; kakao_error: string };
  return { message: r.message, sentAt: r.sent_at, kakaoError: r.kakao_error };
}

/** 목록 칸(R19 — units·message·photos 원문 안 읽음, 첫 사진 경로만으로 사진 있음 판단) */
const LIST_COLS = 'id,report_date,receiving_ids,author,sent_at,kakao_error,created_at,first_photo:photos->0->>path';

type ListRow = Omit<ViewRow, 'photos'> & { first_photo: string | null };

/**
 * 최근 보고(오늘 포함 RECEIVING_REPORT_LIST_DAYS 일, 한국 날짜 report_date 기준 · 최근 것부터).
 * 1000줄 넘으면 페이지로 이어 읽음(.range). 표 없음·실패는 throw.
 */
export async function readReceivingReportList(nowMs: number = Date.now()): Promise<ReceivingReportListItem[]> {
  const since = kstDaysAgo(RECEIVING_REPORT_LIST_DAYS - 1, nowMs);
  const supabase = createAdminClient();
  const out: ReceivingReportListItem[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from(T)
      .select(LIST_COLS)
      .gte('report_date', since)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + 999);
    if (error) {
      logCode('목록 읽기 실패', error);
      throw storeError('입고 보고 목록을 못 읽었어요', error);
    }
    const rows = (data ?? []) as unknown as ListRow[];
    for (const r of rows) {
      const receivingIds = strs(r.receiving_ids);
      out.push({
        id: r.id,
        reportDate: r.report_date,
        receivingIds,
        unitCount: receivingIds.length,
        hasPhotos: typeof r.first_photo === 'string' && r.first_photo !== '',
        author: r.author,
        kakao: receivingKakaoState({ sentAt: r.sent_at, kakaoError: r.kakao_error }),
        kakaoError: r.kakao_error,
        sentAt: r.sent_at,
        createdAt: r.created_at,
      });
    }
    if (rows.length < 1000) break;
  }
  return out;
}

// ── 겹침(R7 + 검사실 보강 1) ───────────────────────────────────

/** 겹치는 보고 하나(보냄·안 보냄·처리 중·실패 모두) */
export type OverlapReport = { id: string; receivingIds: string[]; createdAt: string };

/**
 * receiving_ids && ids 인 보고 전부(상태와 상관없이 — 안 보낸·처리 중·실패 보고에 든 줄도 "이미 보고에 있음", 그 보고의 🔁 로만).
 * excludeId 는 빼고. 표 없음·실패는 throw.
 */
export async function readOverlappingReports(ids: readonly string[], excludeId?: string): Promise<OverlapReport[]> {
  if (!ids.length) return [];
  const supabase = createAdminClient();
  const out: OverlapReport[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from(T).select('id,receiving_ids,created_at').overlaps('receiving_ids', [...ids]);
    if (excludeId) q = q.neq('id', excludeId);
    const { data, error } = await q.order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, from + 999);
    if (error) {
      logCode('겹침 확인 실패', error);
      throw storeError('입고 보고 겹침을 확인하지 못했어요', error);
    }
    const rows = (data ?? []) as { id: string; receiving_ids: unknown; created_at: string }[];
    for (const r of rows) out.push({ id: r.id, receivingIds: strs(r.receiving_ids), createdAt: r.created_at });
    if (rows.length < 1000) break;
  }
  return out;
}

/** timestamptz 문자열의 소수점 아래 자리(µs 까지 — Date.parse 는 ms 에서 자름) */
function fracMicros(ts: string): string {
  const m = /\.(\d+)/.exec(ts);
  return (m ? m[1] : '').padEnd(6, '0').slice(0, 6);
}

/**
 * a 가 b 보다 먼저 만든 보고인지(created_at → 같으면 id 글자 순). 동시에 둘이 같은 줄을 넣었을 때 늦은 쪽이 카톡 전에 포기하는 기준.
 * 비교는 DB 가 준 문자열로(µs 까지).
 */
export function isEarlierReport(a: { id: string; createdAt: string }, b: { id: string; createdAt: string }): boolean {
  const ta = Date.parse(a.createdAt);
  const tb = Date.parse(b.createdAt);
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta < tb;
  const fa = fracMicros(a.createdAt);
  const fb = fracMicros(b.createdAt);
  if (fa !== fb) return fa < fb;
  return a.id < b.id;
}

// ── 입고 대장 읽기(쓰기 없음) ─────────────────────────────────

/** 사본에 필요한 칸만 — 매입가(purchase_price)·구매 링크(purchase_url)·비고(notes) 안 읽음 */
const RECEIVING_COLS = 'id,kind,category,brand,model,asset_id,serial_number,location,vendor,quantity,manager,created_at';

type ReceivingLiteRow = {
  id: string;
  kind: string;
  category: string;
  brand: string;
  model: string;
  asset_id: string;
  serial_number: string;
  location: string;
  vendor: string;
  quantity: number | null;
  manager: string;
  created_at: string;
};

/**
 * 고른 입고 대장 줄 중 **status = '입고완료'** 인 줄만 사본 재료로(ids 순서대로). 화면 값은 안 씀(서버가 DB 에서 다시 읽음 — R16).
 * 안 나온 줄은 상태만 한 번 더 읽어 notCompleted(입고대기·취소) / notFound(지워짐)로 나눔. 실패는 throw(code 만).
 */
export async function readCompletedReceivingRows(
  ids: readonly string[],
): Promise<{ rows: ReceivingUnitSource[]; notCompleted: string[]; notFound: string[] }> {
  if (!ids.length) return { rows: [], notCompleted: [], notFound: [] };
  const supabase = createAdminClient();
  const { data, error } = await supabase.from(RECEIVING_TABLE).select(RECEIVING_COLS).in('id', [...ids]).eq('status', '입고완료');
  if (error) {
    logCode('입고 대장 읽기 실패', error);
    throw Object.assign(new Error(`입고 대장을 못 읽었어요(${error.code ?? 'unknown'})`), { code: error.code ?? 'unknown' });
  }
  const byId = new Map(((data ?? []) as unknown as ReceivingLiteRow[]).map((r) => [r.id, r] as const));
  const rows: ReceivingUnitSource[] = [];
  const rest: string[] = [];
  for (const id of ids) {
    const r = byId.get(id);
    if (!r) {
      rest.push(id);
      continue;
    }
    rows.push({
      id: r.id,
      kind: r.kind ?? '',
      category: r.category ?? '',
      brand: r.brand ?? '',
      model: r.model ?? '',
      assetId: r.asset_id ?? '',
      serialNumber: r.serial_number ?? '',
      location: r.location ?? '',
      vendor: r.vendor ?? '',
      quantity: r.quantity ?? 1,
      manager: r.manager ?? '',
      createdAt: r.created_at ?? '',
    });
  }
  if (!rest.length) return { rows, notCompleted: [], notFound: [] };
  const { data: st, error: stErr } = await supabase.from(RECEIVING_TABLE).select('id').in('id', rest);
  if (stErr) {
    logCode('입고 대장 상태 읽기 실패', stErr);
    throw Object.assign(new Error(`입고 대장을 못 읽었어요(${stErr.code ?? 'unknown'})`), { code: stErr.code ?? 'unknown' });
  }
  const exists = new Set(((st ?? []) as { id: string }[]).map((r) => r.id));
  return { rows, notCompleted: rest.filter((id) => exists.has(id)), notFound: rest.filter((id) => !exists.has(id)) };
}

// ── 저장(INSERT 한 줄) · 포기(지우기) ───────────────────────────

/** INSERT 할 칸(서버가 만든 값만) */
export type ReceivingReportInsertRow = {
  id: string;
  report_date: string;
  receiving_ids: string[];
  units: ReceivingReportUnit[];
  photos: ReceivingReportPhoto[];
  author: string;
  note: string;
  message: string;
};

/**
 * 보고 한 줄 INSERT. 같은 id 가 이미 있으면(23505) duplicate(아무것도 안 씀 — 부르는 쪽이 그 줄을 읽어 "이미 저장됨").
 * 그 밖 오류는 code 로그 + throw(storeError — 표 없음은 missingTable).
 */
export async function insertReceivingReport(
  row: ReceivingReportInsertRow,
): Promise<{ inserted: true; view: ReceivingReportView } | { inserted: false; duplicate: true }> {
  const { data, error } = await createAdminClient().from(T).insert(row).select(VIEW_COLS).single();
  if (error) {
    if (error.code === '23505') return { inserted: false, duplicate: true };
    logCode('보고 저장 실패', error);
    throw storeError('입고 보고를 저장하지 못했어요', error);
  }
  return { inserted: true, view: toView(data as unknown as ViewRow) };
}

/**
 * 안 보낸 보고 줄 지우기(sent_at 이 빈 줄만) — 동시에 같은 입고 줄을 넣은 늦은 쪽이 카톡 전에 포기할 때만 씀(검사실 보강 1).
 * 사진 폴더는 안 지움(같은 id 로 다시 저장할 수 있게). 지웠으면 true. 실패는 throw.
 */
export async function deleteUnsentReceivingReport(id: string): Promise<boolean> {
  const { data, error } = await createAdminClient().from(T).delete().eq('id', id).is('sent_at', null).select('id');
  if (error) {
    logCode('보고 포기(지우기) 실패', error);
    throw storeError('입고 보고를 정리하지 못했어요', error);
  }
  return (data ?? []).length > 0;
}

// ── 카톡 한 길 ───────────────────────────────────────────────

/** 차지할 때 먼저 적어 두는 표시 — 성공하면 지움. 처리 중 끊기면 이 글이 남아 "확인 필요"(uncertain)로 보임 */
const KAKAO_ERR_IN_FLIGHT = '발송 여부 확인 필요(처리 중 끊김)';
const kakaoErrUncertain = (why: string) => `발송 여부 확인 필요(${why})`;
const kakaoErrRejected = (why: string) => `카톡 요청 거절(${why})`;
const kakaoErrRevertFailed = (why: string) => `되돌림 실패 — 카톡은 안 감(${why})`;

const ROOM_LABEL = `"${RECEIVING_KAKAO_ROOM}"`;

export type ReceivingKakaoDelivery =
  /** 카톡 넣음(note: 넣었는데 표시 정리를 못 함 — 화면엔 '확인 필요'로 보일 수 있음) */
  | { kakao: 'sent'; note?: string }
  /** 이미 보냄(또는 다른 요청이 먼저 차지) — outbox 안 부름 */
  | { kakao: 'already' }
  /** 확실히 안 감(보냄 표시도 되돌림) → 🔁 다시 보내기 가능 */
  | { kakao: 'failed'; message: string }
  /** 갔는지 모름 / 안 갔는데 되돌리지 못함 → 사람이 카톡방 확인 후 [확인함] */
  | { kakao: 'uncertain'; message: string }
  /** 줄 읽기·차지 단계에서 멈춤(또는 스위치 꺼짐) — outbox 안 부름, 줄 안 바뀜 */
  | { kakao: 'not_started'; message: string };

type OutboxFailure = { outboxStatus?: number; outboxMaybeQueued?: boolean; message?: string };

/**
 * 보고 하나의 카톡 넣기 — sendReceivingReport·retryReceivingKakao 가 둘 다 이 함수 하나만 부름(요청 안에서 — after() 아님).
 * 저장된 message 를 그대로 보냄(글을 다시 만들지 않음). 보고당 outbox INSERT 최대 1번(sent_at 차지).
 * 표 없음은 throw(storeError), 그 밖 읽기 실패는 not_started.
 */
export async function deliverReceivingKakao(id: string): Promise<ReceivingKakaoDelivery> {
  if (!RECEIVING_KAKAO_ENABLED) return { kakao: 'not_started', message: '입고 보고 카톡이 꺼져 있어요 — 관리자에게 알려 주세요.' };
  const supabase = createAdminClient();

  // 1) 차지하기 전에 줄을 먼저 읽음
  const { data: cur, error: readErr } = await supabase.from(T).select('id,sent_at,message').eq('id', id).maybeSingle();
  if (readErr) {
    logCode('카톡 — 보고 읽기 실패', readErr);
    if (isMissingReceivingReportTable(readErr)) throw storeError('입고 보고를 못 읽었어요', readErr);
    return { kakao: 'not_started', message: `보고를 못 읽어서 카톡을 보내지 않았어요(${readErr.code ?? 'unknown'}) — 잠시 뒤 🔁 다시 보내기를 눌러 주세요.` };
  }
  const row = cur as { id: string; sent_at: string | null; message: string } | null;
  if (!row) return { kakao: 'not_started', message: '보고를 찾지 못했어요.' };
  if (row.sent_at) return { kakao: 'already' };
  if (!row.message.trim()) return { kakao: 'not_started', message: '보낼 카톡 글이 비어 있어요.' };

  // 2) 차지 — sent_at 빈 줄만. DB 가 준 sent_at 문자열을 그대로 기억(되돌림·표시 정리에 .eq 로)
  const now = new Date().toISOString();
  const { data: claimed, error: claimErr } = await supabase
    .from(T)
    .update({ sent_at: now, kakao_tried_at: now, kakao_error: KAKAO_ERR_IN_FLIGHT })
    .eq('id', id)
    .is('sent_at', null)
    .select('sent_at');
  if (claimErr) {
    logCode('카톡 — 보냄 표시(차지) 실패', claimErr);
    return { kakao: 'not_started', message: `보냄 표시를 못 해서 카톡을 보내지 않았어요(${claimErr.code ?? 'unknown'}) — 잠시 뒤 🔁 다시 보내기를 눌러 주세요.` };
  }
  const got = (claimed ?? []) as { sent_at: string | null }[];
  if (!got.length || !got[0].sent_at) return { kakao: 'already' };
  const claimedAt = got[0].sent_at;

  // 3) outbox 한 줄(재시도 없음 · 8초 — 페이지 maxDuration 60초 안)
  try {
    await enqueueOutbox(RECEIVING_KAKAO_ROOM, row.message);
  } catch (err) {
    const f = (err ?? {}) as OutboxFailure;
    const maybeQueued = f.outboxMaybeQueued !== false; // 모양을 모르면 "들어갔을 수도"(되돌리지 않음)
    const why = typeof f.outboxStatus === 'number' ? `HTTP ${f.outboxStatus}` : maybeQueued ? (f.message === '시간 초과' ? '시간 초과' : '연결 끊김') : '설정 없음';
    console.warn('[receiving-report] 카톡 넣기 실패', why);

    if (maybeQueued) {
      // 큐에 들어갔을 수도 있음 → 되돌리지 않음(두 번 갈 수 있어서). 표시만 "발송 여부 확인 필요(이유)"
      const { error: markErr } = await supabase.from(T).update({ kakao_error: kakaoErrUncertain(why) }).eq('id', id).eq('sent_at', claimedAt);
      if (markErr) logCode('카톡 — 확인 필요 표시 실패(처리 중 표시가 남음)', markErr);
      return {
        kakao: 'uncertain',
        message: `카톡에 들어갔는지 확실하지 않아요(${why}). 카톡방 ${ROOM_LABEL}에 글이 왔는지 봐 주세요 — 안 왔으면 📋 글 복사로 직접 보내고 [확인함]을 눌러 주세요.`,
      };
    }

    // 확실한 거절 → 내가 차지한 값일 때만 되돌림
    const { data: undone, error: undoErr } = await supabase
      .from(T)
      .update({ sent_at: null, kakao_error: kakaoErrRejected(why) })
      .eq('id', id)
      .eq('sent_at', claimedAt)
      .select('id');
    if (undoErr || !(undone ?? []).length) {
      if (undoErr) logCode('카톡 — 보냄 표시 되돌림 실패', undoErr);
      else console.warn('[receiving-report] 카톡 — 보냄 표시 되돌림 0줄(그 사이 바뀜)');
      const { error: markErr } = await supabase.from(T).update({ kakao_error: kakaoErrRevertFailed(why) }).eq('id', id);
      if (markErr) logCode('카톡 — 되돌림 실패 표시도 실패', markErr);
      return {
        kakao: 'uncertain',
        message: `카톡은 안 갔는데(${why}) '보냄' 표시를 되돌리지 못했어요 — 📋 글 복사로 카톡방 ${ROOM_LABEL}에 직접 보내고 [확인함]을 눌러 주세요.`,
      };
    }
    return {
      kakao: 'failed',
      message: `카톡을 못 보냈어요(${why}) — 입고완료와 보고는 저장됐어요. 🔁 카톡 다시 보내기나 📋 글 복사로 보내 주세요.`,
    };
  }

  // 4) 성공 — sent_at 은 다시 안 씀. 처리 중 표시만 지움
  const { error: doneErr } = await supabase
    .from(T)
    .update({ kakao_error: '', kakao_tried_at: new Date().toISOString() })
    .eq('id', id)
    .eq('sent_at', claimedAt);
  if (doneErr) {
    logCode('카톡 — 넣은 뒤 표시 정리 실패', doneErr);
    return { kakao: 'sent', note: "카톡은 넣었는데 표시를 정리하지 못해 '확인 필요'로 보일 수 있어요 — 카톡방을 보고 [확인함]을 눌러 주세요." };
  }
  return { kakao: 'sent' };
}

/**
 * 사람이 카톡방을 확인한 뒤 [확인함] — outbox 는 부르지 않음(카톡이 새로 가는 길 없음).
 * - 확인 필요(uncertain: sent_at 있음 + kakao_error): expectedSentAt = 화면이 본 sentAt → kakao_error 만 지움
 * - 실패·아직(failed/pending: sent_at 없음): expectedSentAt = null → "직접 보냈어요" = sent_at 을 지금으로(빈 줄일 때만 — 이후 🔁 막힘)
 * 바뀐 줄이 없으면 false(그 사이 상태가 바뀜 — 화면이 다시 읽기). 실패는 throw.
 */
export async function confirmReceivingKakaoManually(id: string, expectedSentAt: string | null): Promise<boolean> {
  const supabase = createAdminClient();
  const q =
    expectedSentAt === null
      ? supabase.from(T).update({ sent_at: new Date().toISOString(), kakao_error: '' }).eq('id', id).is('sent_at', null)
      : supabase.from(T).update({ kakao_error: '' }).eq('id', id).eq('sent_at', expectedSentAt).neq('kakao_error', '');
  const { data, error } = await q.select('id');
  if (error) {
    logCode('카톡 확인함 실패', error);
    throw storeError('표시를 못 바꿨어요', error);
  }
  return (data ?? []).length > 0;
}
