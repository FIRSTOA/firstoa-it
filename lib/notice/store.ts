import 'server-only';

/**
 * 공지·예약 규칙 읽고 쓰기 한 곳 — 표 it_notices · it_notice_rules (설계 docs/tasks/2026-12-11-notice-kakao.md §4 · §17, SQL 머리 주석 "앱이 지킬 약속").
 * - **lib/auth/session 을 import 하지 않음**(N2 — 깨움 경로엔 사람이 없음). 이름은 부르는 액션이 인자로 넘김.
 * - 오류는 던짐(noticeStoreError — code 만 담음, 행 값·details 금지). 표 없음 = 42P01/PGRST205 만(isNoticeMissingTable).
 * - 글 고치기 동시 수정 = DB 가 준 updated_at 문자열 그대로 .eq. 규칙 동시 수정 = rev(사람이 저장할 때만 +1) — updated_at 쓰지 않음(NT8).
 * - 끌 때(enabled=false)는 next_run_at·skip_at 을 같은 update 에서 null(DB 검사).
 * - 진짜 삭제는 deleteNoticeRows 한 곳(2026-12-14 사용자 — 시험 공지·카톡에 넣은 적 없는 공지만, 판정 message.noticeDeletable). 그 밖은 보관.
 * - 목록 select 는 본문(body)을 읽지 않음(N14).
 */
import { createAdminClient, NOTICES_TABLE, NOTICE_RULES_TABLE, NOTICE_SENDS_TABLE } from '@/lib/supabase/server';
import { parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { NOTICE_BY_MAX, noticeRoomByKey } from './config';
import { NOTICE_IN_FLIGHT_MS, noticeDeletable } from './message';
import { describeRule, type NoticeRuleSpec } from './schedule';
import type { NoticeDetail, NoticeListRow, NoticeRuleView } from './types';

type PgErr = { code?: string | null } | null | undefined;

/** 표가 아직 없음 — 42P01·PGRST205 만(권한 오류 등은 오류로) */
export function isNoticeMissingTable(err: unknown): boolean {
  const e = err as { code?: string | null; missingTable?: boolean } | null | undefined;
  return e?.missingTable === true || e?.code === '42P01' || e?.code === 'PGRST205';
}

/** 표 오류 → code 만 담은 Error(로그에도 code 만) */
export function noticeStoreError(what: string, err: PgErr): Error & { code: string; missingTable: boolean } {
  const code = String(err?.code ?? 'unknown').slice(0, 12);
  console.warn(`[notice-store] ${what}`, code);
  return Object.assign(new Error(`${what}(${code})`), { code, missingTable: isNoticeMissingTable(err) });
}

const cut = (s: string) => [...String(s ?? '')].slice(0, NOTICE_BY_MAX).join('');

/** 오늘 한국 날짜 'YYYY-MM-DD' */
export function kstTodayYmd(): string {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
}

const OVERDUE_MS = 10 * 60_000;
const ID_CHUNK = 100;

// ───────── 줄 → 화면 값 ─────────

const NOTICE_COLS = 'id,title,body,room_key,album_id,created_by,updated_by,archived_at,archived_by,created_at,updated_at';
const NOTICE_LIST_COLS = 'id,title,room_key,album_id,archived_at,updated_at'; // 본문 없음(N14)
const RULE_COLS = 'id,notice_id,enabled,days,at_time,starts_on,ends_on,next_run_at,skip_at,rev,updated_by';

type NoticeDb = {
  id: string;
  title: string;
  body: string;
  room_key: string;
  album_id: string;
  created_by: string;
  updated_by: string;
  archived_at: string | null;
  archived_by: string;
  created_at: string;
  updated_at: string;
};
type RuleDb = {
  id: string;
  notice_id: string;
  enabled: boolean;
  days: number;
  at_time: string;
  starts_on: string;
  ends_on: string | null;
  next_run_at: string | null;
  skip_at: string | null;
  rev: number;
  updated_by: string;
};

const isoOf = (v: string | null): string | null => {
  if (!v) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};

function specOf(r: RuleDb): NoticeRuleSpec {
  return { days: r.days, at: r.at_time, startsOn: String(r.starts_on).slice(0, 10), endsOn: r.ends_on ? String(r.ends_on).slice(0, 10) : '' };
}

/** 규칙 줄 → 화면 값. 저장된 규칙 id 는 화면에 안 필요(공지 id 로 다룸) */
function ruleView(r: RuleDb, nowMs: number): NoticeRuleView {
  const spec = specOf(r);
  const next = isoOf(r.next_run_at);
  return {
    noticeId: r.notice_id,
    spec,
    enabled: r.enabled === true,
    rev: r.rev,
    nextRunAt: next,
    skipAt: isoOf(r.skip_at),
    describe: describeRule(spec),
    overdue: r.enabled === true && next !== null && nowMs - Date.parse(next) > OVERDUE_MS,
  };
}

function detailOf(n: NoticeDb, rule: RuleDb | null, nowMs: number): NoticeDetail {
  return {
    id: n.id,
    title: n.title,
    body: n.body,
    roomKey: n.room_key,
    roomLabel: noticeRoomByKey(n.room_key)?.label ?? '',
    albumId: n.album_id,
    createdBy: n.created_by,
    updatedBy: n.updated_by,
    archivedAt: n.archived_at,
    archivedBy: n.archived_by,
    createdAt: n.created_at,
    updatedAt: n.updated_at, // DB 문자열 그대로(동시 수정 검사)
    rule: rule ? ruleView(rule, nowMs) : null,
  };
}

// ───────── 공지 읽기 ─────────

async function readRuleRow(noticeId: string): Promise<RuleDb | null> {
  const { data, error } = await createAdminClient().from(NOTICE_RULES_TABLE).select(RULE_COLS).eq('notice_id', noticeId).maybeSingle();
  if (error) throw noticeStoreError('예약 규칙을 못 읽었어요', error);
  return (data as RuleDb | null) ?? null;
}

/** 공지 한 개(본문 포함) + 규칙. 없으면 null. 오류는 throw */
export async function readNotice(id: string): Promise<NoticeDetail | null> {
  const nid = parseUuid(id);
  if (!nid) return null;
  const { data, error } = await createAdminClient().from(NOTICES_TABLE).select(NOTICE_COLS).eq('id', nid).maybeSingle();
  if (error) throw noticeStoreError('공지를 못 읽었어요', error);
  const n = data as NoticeDb | null;
  if (!n) return null;
  return detailOf(n, await readRuleRow(nid), Date.now());
}

/** 보내기 직전용 — title·body·room_key·album_id·archived_at 다섯 칸 + id 만(N14) */
export async function readNoticeForSend(
  id: string,
): Promise<{ id: string; title: string; body: string; roomKey: string; albumId: string; archivedAt: string | null } | null> {
  const nid = parseUuid(id);
  if (!nid) return null;
  const { data, error } = await createAdminClient()
    .from(NOTICES_TABLE)
    .select('id,title,body,room_key,album_id,archived_at')
    .eq('id', nid)
    .maybeSingle();
  if (error) throw noticeStoreError('공지를 못 읽었어요', error);
  const n = data as { id: string; title: string; body: string; room_key: string; album_id: string; archived_at: string | null } | null;
  return n ? { id: n.id, title: n.title, body: n.body, roomKey: n.room_key, albumId: n.album_id, archivedAt: n.archived_at } : null;
}

/** 목록(본문 없음) — 진행 중이면 보관 안 한 것, 보관함이면 보관한 것. 최근 고친 순 최대 500. lastSend 는 null(부르는 쪽이 채움) */
export async function listNoticeRows(opts: { archived: boolean }): Promise<NoticeListRow[]> {
  const sb = createAdminClient();
  let q = sb.from(NOTICES_TABLE).select(NOTICE_LIST_COLS);
  q = opts.archived ? q.not('archived_at', 'is', null) : q.is('archived_at', null);
  const { data, error } = await q.order('updated_at', { ascending: false }).limit(500);
  if (error) throw noticeStoreError('공지 목록을 못 읽었어요', error);
  const rows = (data ?? []) as Pick<NoticeDb, 'id' | 'title' | 'room_key' | 'album_id' | 'archived_at' | 'updated_at'>[];
  const rules = new Map<string, RuleDb>();
  for (let i = 0; i < rows.length; i += ID_CHUNK) {
    const ids = rows.slice(i, i + ID_CHUNK).map((r) => r.id);
    const { data: rd, error: re } = await sb.from(NOTICE_RULES_TABLE).select(RULE_COLS).in('notice_id', ids);
    if (re) throw noticeStoreError('예약 규칙을 못 읽었어요', re);
    for (const r of (rd ?? []) as RuleDb[]) rules.set(r.notice_id, r);
  }
  const now = Date.now();
  return rows.map((n) => ({
    id: n.id,
    title: n.title,
    roomKey: n.room_key,
    roomLabel: noticeRoomByKey(n.room_key)?.label ?? '',
    archivedAt: n.archived_at,
    updatedAt: n.updated_at,
    rule: rules.has(n.id) ? ruleView(rules.get(n.id)!, now) : null,
    lastSend: null,
    albumId: n.album_id,
    cover: null,
    photoCount: null,
    everSent: false,
  }));
}

/**
 * 카톡에 넣은 적(sent_at 있는 보내는 줄)이 있는 공지 id — 목록 카드의 [🗑 지우기] 단추를 보일지에만(판정은 deleteNoticeRows 가 다시).
 * 100개씩 notice_id 한 칸만 읽고, 한 묶음이 1000줄을 채우면(예약이 오래 돈 공지) 못 찾은 공지만 한 줄씩 다시 봄. 오류는 throw.
 */
export async function readEverSentNoticeIds(ids: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const want = [...new Set(ids.map((id) => parseUuid(id)).filter((v): v is string => !!v))];
  if (!want.length) return out;
  const sb = createAdminClient();
  const rest: string[] = [];
  for (let i = 0; i < want.length; i += ID_CHUNK) {
    const chunk = want.slice(i, i + ID_CHUNK);
    const { data, error } = await sb.from(NOTICE_SENDS_TABLE).select('notice_id').in('notice_id', chunk).not('sent_at', 'is', null).limit(1000);
    if (error) throw noticeStoreError('보낸 기록을 못 읽었어요', error);
    const rows = (data ?? []) as { notice_id: string }[];
    for (const r of rows) out.add(r.notice_id);
    if (rows.length >= 1000) rest.push(...chunk.filter((id) => !out.has(id)));
  }
  for (let i = 0; i < rest.length; i += 6) {
    const results = await Promise.all(
      rest.slice(i, i + 6).map((id) => sb.from(NOTICE_SENDS_TABLE).select('notice_id').eq('notice_id', id).not('sent_at', 'is', null).limit(1)),
    );
    for (const { data, error } of results) {
      if (error) throw noticeStoreError('보낸 기록을 못 읽었어요', error);
      for (const r of (data ?? []) as { notice_id: string }[]) out.add(r.notice_id);
    }
  }
  return out;
}

// ───────── 공지 쓰기 ─────────

/** 새 공지 → id. 검사(길이·방 열쇠)는 부르는 액션 */
export async function insertNotice(input: { title: string; body: string; roomKey: string; by: string }): Promise<string> {
  const { data, error } = await createAdminClient()
    .from(NOTICES_TABLE)
    .insert({ title: input.title, body: input.body, room_key: input.roomKey, created_by: cut(input.by), updated_by: cut(input.by) })
    .select('id')
    .single();
  if (error) throw noticeStoreError('공지를 못 만들었어요', error);
  const id = parseUuid((data as { id?: unknown } | null)?.id);
  if (!id) throw new Error('공지 번호가 이상해요');
  return id;
}

export type NoticeWriteResult =
  | { kind: 'ok'; notice: NoticeDetail }
  | { kind: 'not_found' }
  | { kind: 'archived' }
  | { kind: 'conflict'; notice: NoticeDetail };

/** 글 고치기 — 보관 안 한 줄이고 updated_at 이 본 값 그대로일 때만. 안 맞으면 지금 줄을 읽어 이유를 가림 */
export async function updateNoticeRow(input: {
  id: string;
  expectedUpdatedAt: string;
  title: string;
  body: string;
  roomKey: string;
  by: string;
}): Promise<NoticeWriteResult> {
  const nid = parseUuid(input.id);
  if (!nid) return { kind: 'not_found' };
  const sb = createAdminClient();
  const { data, error } = await sb
    .from(NOTICES_TABLE)
    .update({ title: input.title, body: input.body, room_key: input.roomKey, updated_by: cut(input.by) })
    .eq('id', nid)
    .eq('updated_at', input.expectedUpdatedAt)
    .is('archived_at', null)
    .select(NOTICE_COLS);
  if (error) throw noticeStoreError('공지를 못 저장했어요', error);
  const hit = ((data ?? []) as NoticeDb[])[0];
  if (hit) return { kind: 'ok', notice: detailOf(hit, await readRuleRow(nid), Date.now()) };
  const now = await readNotice(nid);
  if (!now) return { kind: 'not_found' };
  if (now.archivedAt) return { kind: 'archived' };
  return { kind: 'conflict', notice: now };
}

/** 예약을 끔 — enabled=false·next_run_at·skip_at null 을 같은 update 에서(DB 검사). 규칙 id 로. 깨움(bad_rule)·보관이 씀 */
export async function disableRule(ruleId: string): Promise<void> {
  const rid = parseUuid(ruleId);
  if (!rid) return;
  const { error } = await createAdminClient()
    .from(NOTICE_RULES_TABLE)
    .update({ enabled: false, next_run_at: null, skip_at: null })
    .eq('id', rid);
  if (error) throw noticeStoreError('예약을 못 껐어요', error);
}

/** 공지 보관 — archived_at·by 를 쓰고(이미 보관이면 그대로 둠) 그 공지 예약도 끔. 반환 = 지금 줄 */
export async function archiveNoticeRow(id: string, by: string): Promise<NoticeDetail | null> {
  const nid = parseUuid(id);
  if (!nid) return null;
  const sb = createAdminClient();
  const { error } = await sb
    .from(NOTICES_TABLE)
    .update({ archived_at: new Date().toISOString(), archived_by: cut(by) })
    .eq('id', nid)
    .is('archived_at', null);
  if (error) throw noticeStoreError('공지를 보관하지 못했어요', error);
  // 예약은 늘 끔(이미 꺼져 있어도 같은 값) — 보관과 같은 흐름
  const { error: re } = await sb
    .from(NOTICE_RULES_TABLE)
    .update({ enabled: false, next_run_at: null, skip_at: null })
    .eq('notice_id', nid);
  if (re) throw noticeStoreError('보관한 공지의 예약을 못 껐어요', re);
  return readNotice(nid);
}

export type NoticeDeleteResult =
  | { kind: 'ok'; albumId: string }
  | { kind: 'not_found' }
  | { kind: 'conflict' }
  | { kind: 'sent_keep' }
  | { kind: 'sending' };

/**
 * 공지 진짜 지우기(2026-12-14 사용자 "시험 공지와 안 보낸 공지만") — 이 파일의 유일한 delete.
 * 방금 읽은 공지 updated_at 이 화면이 본 값과 같고, noticeDeletable(제목, 카톡에 넣은 적) 일 때만.
 * 카톡으로 보내는 중(처리 중 표시가 2분 안)이면 sending. 순서 = 예약 끔(깨움이 새 줄을 못 넣게) → 보낸 기록 → 예약 → 공지
 * (표 연결이 on delete restrict 라 아래부터). 사진 파일은 부른 액션이 뒤에 정리(albumId 돌려줌). 오류는 throw.
 */
export async function deleteNoticeRows(id: string, expectedUpdatedAt: string): Promise<NoticeDeleteResult> {
  const nid = parseUuid(id);
  if (!nid) return { kind: 'not_found' };
  const sb = createAdminClient();
  const { data: n, error: ne } = await sb.from(NOTICES_TABLE).select('id,title,album_id,updated_at').eq('id', nid).maybeSingle();
  if (ne) throw noticeStoreError('지울 공지를 못 읽었어요', ne);
  const row = n as { id: string; title: string; album_id: string; updated_at: string } | null;
  if (!row) return { kind: 'not_found' };
  if (row.updated_at !== expectedUpdatedAt) return { kind: 'conflict' };

  // 카톡에 넣은 적(sent_at 있는 줄) — 가장 늦은 한 줄만
  const { data: sent, error: se } = await sb
    .from(NOTICE_SENDS_TABLE)
    .select('sent_at,kakao_error')
    .eq('notice_id', nid)
    .not('sent_at', 'is', null)
    .order('sent_at', { ascending: false })
    .limit(1);
  if (se) throw noticeStoreError('보낸 기록을 못 읽었어요', se);
  const last = ((sent ?? []) as { sent_at: string | null; kakao_error: string | null }[])[0];
  if (!noticeDeletable(row.title, !!last)) return { kind: 'sent_keep' };
  if (last && last.kakao_error === 'in_flight' && last.sent_at && Date.now() - Date.parse(last.sent_at) < NOTICE_IN_FLIGHT_MS) {
    return { kind: 'sending' };
  }

  const { error: offErr } = await sb
    .from(NOTICE_RULES_TABLE)
    .update({ enabled: false, next_run_at: null, skip_at: null })
    .eq('notice_id', nid);
  if (offErr) throw noticeStoreError('지울 공지의 예약을 못 껐어요', offErr);
  const { error: sdErr } = await sb.from(NOTICE_SENDS_TABLE).delete().eq('notice_id', nid);
  if (sdErr) throw noticeStoreError('보낸 기록을 못 지웠어요', sdErr);
  const { error: rdErr } = await sb.from(NOTICE_RULES_TABLE).delete().eq('notice_id', nid);
  if (rdErr) throw noticeStoreError('예약을 못 지웠어요', rdErr);
  const { data: gone, error: ndErr } = await sb.from(NOTICES_TABLE).delete().eq('id', nid).select('id');
  if (ndErr) throw noticeStoreError('공지를 못 지웠어요', ndErr);
  if (!gone || gone.length === 0) return { kind: 'not_found' };
  return { kind: 'ok', albumId: row.album_id };
}

/** 되살리기 — archived 만 비움(예약은 꺼진 채). 반환 = 지금 줄 */
export async function restoreNoticeRow(id: string, by: string): Promise<NoticeDetail | null> {
  const nid = parseUuid(id);
  if (!nid) return null;
  const { error } = await createAdminClient()
    .from(NOTICES_TABLE)
    .update({ archived_at: null, archived_by: '', updated_by: cut(by) })
    .eq('id', nid)
    .not('archived_at', 'is', null);
  if (error) throw noticeStoreError('공지를 되살리지 못했어요', error);
  return readNotice(nid);
}

// ───────── 예약 규칙 ─────────

/** 공지의 규칙 화면 값(없으면 null) */
export async function readRule(noticeId: string): Promise<NoticeRuleView | null> {
  const nid = parseUuid(noticeId);
  if (!nid) return null;
  const r = await readRuleRow(nid);
  return r ? ruleView(r, Date.now()) : null;
}

/**
 * 켜진 예약 수(공지 하나를 빼고 셀 수 있음 — 그 공지를 저장하는 중이면 자기 자신은 제외). count head.
 * 다음 보낼 때(next_run_at)가 있는 것만 — '한 번' 예약은 보낸 뒤 켜진 채 next 가 비므로, 세면 한 번짜리가 쌓일수록 새 예약을 못 켬(홈 카드와 같은 기준).
 */
export async function countActiveRules(exceptNoticeId?: string): Promise<number> {
  let q = createAdminClient()
    .from(NOTICE_RULES_TABLE)
    .select('id', { count: 'exact', head: true })
    .eq('enabled', true)
    .not('next_run_at', 'is', null);
  const ex = exceptNoticeId ? parseUuid(exceptNoticeId) : null;
  if (ex) q = q.neq('notice_id', ex);
  const { count, error } = await q;
  if (error) throw noticeStoreError('켜진 예약 수를 못 셌어요', error);
  return count ?? 0;
}

export type RuleSaveResult =
  | { kind: 'ok'; rule: NoticeRuleView }
  | { kind: 'conflict' }
  | { kind: 'busy' }
  | { kind: 'not_found' };

/**
 * 사람이 규칙을 저장 — 규칙이 없으면 insert(expectedRev 무시, 공지당 하나 유일이라 동시에 둘이 넣으면 23505 = busy),
 * 있으면 rev 가 expectedRev 일 때만 update(rev+1). nextRunAt 은 부르는 쪽이 계산한 값(끔·끝남이면 null).
 * enabled=false 면 next_run_at·skip_at 을 같은 update 에서 null. 건너뛰기(skip_at)는 저장 때 늘 비움.
 */
export async function saveRule(input: {
  noticeId: string;
  expectedRev: number | null;
  enabled: boolean;
  spec: NoticeRuleSpec;
  nextRunAt: string | null;
  by: string;
}): Promise<RuleSaveResult> {
  const nid = parseUuid(input.noticeId);
  if (!nid) return { kind: 'not_found' };
  const sb = createAdminClient();
  const fields = {
    enabled: input.enabled,
    days: input.spec.days,
    at_time: input.spec.at,
    starts_on: input.spec.startsOn,
    ends_on: input.spec.endsOn === '' ? null : input.spec.endsOn,
    next_run_at: input.enabled ? input.nextRunAt : null,
    skip_at: null,
    updated_by: cut(input.by),
  };
  const have = await readRuleRow(nid);
  if (!have) {
    const { data, error } = await sb.from(NOTICE_RULES_TABLE).insert({ notice_id: nid, ...fields }).select(RULE_COLS).single();
    if (error) {
      if (error.code === '23505') return { kind: 'busy' };
      throw noticeStoreError('예약을 못 저장했어요', error);
    }
    return { kind: 'ok', rule: ruleView(data as RuleDb, Date.now()) };
  }
  if (input.expectedRev === null || input.expectedRev !== have.rev) return { kind: 'conflict' };
  const { data, error } = await sb
    .from(NOTICE_RULES_TABLE)
    .update({ ...fields, rev: have.rev + 1 })
    .eq('id', have.id)
    .eq('rev', have.rev)
    .select(RULE_COLS);
  if (error) throw noticeStoreError('예약을 못 저장했어요', error);
  const hit = ((data ?? []) as RuleDb[])[0];
  return hit ? { kind: 'ok', rule: ruleView(hit, Date.now()) } : { kind: 'conflict' };
}

/** 켬/끔만 — rev 조건부, 켤 때 nextRunAt 은 부르는 쪽이 계산. 끌 때 next·skip 같이 null. rev+1 */
export async function setRuleEnabledRow(input: {
  noticeId: string;
  expectedRev: number;
  enabled: boolean;
  nextRunAt: string | null;
  by: string;
}): Promise<RuleSaveResult> {
  const nid = parseUuid(input.noticeId);
  if (!nid) return { kind: 'not_found' };
  const { data, error } = await createAdminClient()
    .from(NOTICE_RULES_TABLE)
    .update({
      enabled: input.enabled,
      next_run_at: input.enabled ? input.nextRunAt : null,
      skip_at: null,
      rev: input.expectedRev + 1,
      updated_by: cut(input.by),
    })
    .eq('notice_id', nid)
    .eq('rev', input.expectedRev)
    .select(RULE_COLS);
  if (error) throw noticeStoreError('예약을 못 바꿨어요', error);
  const hit = ((data ?? []) as RuleDb[])[0];
  if (hit) return { kind: 'ok', rule: ruleView(hit, Date.now()) };
  return (await readRuleRow(nid)) ? { kind: 'conflict' } : { kind: 'not_found' };
}

/** [다음 한 번 건너뛰기] — skip_at = 지금 next_run_at(화면이 본 값과 같을 때만, 켜진 규칙만). rev 는 안 올림 */
export async function skipRuleRow(noticeId: string, expectedNextIso: string): Promise<RuleSaveResult> {
  const nid = parseUuid(noticeId);
  if (!nid) return { kind: 'not_found' };
  const { data, error } = await createAdminClient()
    .from(NOTICE_RULES_TABLE)
    .update({ skip_at: expectedNextIso })
    .eq('notice_id', nid)
    .eq('enabled', true)
    .eq('next_run_at', expectedNextIso)
    .select(RULE_COLS);
  if (error) throw noticeStoreError('건너뛰기를 못 걸었어요', error);
  const hit = ((data ?? []) as RuleDb[])[0];
  if (hit) return { kind: 'ok', rule: ruleView(hit, Date.now()) };
  return (await readRuleRow(nid)) ? { kind: 'conflict' } : { kind: 'not_found' };
}

/** [건너뛰기 취소] — skip_at 비움(이미 비었으면 그대로 성공) */
export async function unskipRuleRow(noticeId: string): Promise<RuleSaveResult> {
  const nid = parseUuid(noticeId);
  if (!nid) return { kind: 'not_found' };
  const { data, error } = await createAdminClient().from(NOTICE_RULES_TABLE).update({ skip_at: null }).eq('notice_id', nid).select(RULE_COLS);
  if (error) throw noticeStoreError('건너뛰기를 못 풀었어요', error);
  const hit = ((data ?? []) as RuleDb[])[0];
  return hit ? { kind: 'ok', rule: ruleView(hit, Date.now()) } : { kind: 'not_found' };
}

// ───────── 깨움(dispatch)이 쓰는 것 ─────────

export type DueRule = { id: string; noticeId: string; spec: NoticeRuleSpec; nextRunAt: string; skipAt: string | null };

/** 켜져 있고 next_run_at 이 지난 규칙 — 오름차순 limit 줄, 필요한 칸만. 시각은 DB 가 준 값을 ISO 로 */
export async function readDueRules(nowIso: string, limit: number): Promise<DueRule[]> {
  const { data, error } = await createAdminClient()
    .from(NOTICE_RULES_TABLE)
    .select('id,notice_id,days,at_time,starts_on,ends_on,next_run_at,skip_at')
    .eq('enabled', true)
    .lte('next_run_at', nowIso)
    .order('next_run_at', { ascending: true })
    .limit(Math.max(1, Math.min(50, Math.floor(limit))));
  if (error) throw noticeStoreError('보낼 예약을 못 읽었어요', error);
  const out: DueRule[] = [];
  for (const r of (data ?? []) as Omit<RuleDb, 'enabled' | 'rev' | 'updated_by'>[]) {
    const next = isoOf(r.next_run_at);
    if (!next) continue;
    out.push({
      id: r.id,
      noticeId: r.notice_id,
      spec: specOf(r as RuleDb),
      nextRunAt: next,
      skipAt: isoOf(r.skip_at),
    });
  }
  return out;
}

/**
 * 규칙 옮기기 — next_run_at 이 읽은 값 그대로일 때만(조건부 — 0줄이면 다른 깨움이 이미 옮김). nextIso null = 끝남(켜진 채 비움).
 * clearSkip 이면 skip_at 도 null. 반드시 앞으로 가거나 비움(NT14 — 안 그러면 1분마다 다시 깨움).
 */
export async function advanceRule(
  ruleId: string,
  expectedNextIso: string,
  nextIso: string | null,
  clearSkip: boolean,
): Promise<{ ok: true; moved: boolean } | { ok: false; code: string }> {
  const rid = parseUuid(ruleId);
  if (!rid) return { ok: false, code: 'invalid' };
  const expMs = Date.parse(expectedNextIso);
  if (!Number.isFinite(expMs)) return { ok: false, code: 'invalid' };
  const patch: Record<string, string | null> = { next_run_at: nextIso };
  if (clearSkip) patch.skip_at = null;
  // 조건 = 읽은 값과 같은 1/1000초 안(앱이 쓴 값은 ms 단위라 정확히 같음. SQL 로 직접 넣은 µs 값도 맞게 — .eq 면 안 맞아 1분마다 깸)
  const { data, error } = await createAdminClient()
    .from(NOTICE_RULES_TABLE)
    .update(patch)
    .eq('id', rid)
    .eq('enabled', true)
    .gte('next_run_at', new Date(expMs).toISOString())
    .lt('next_run_at', new Date(expMs + 1).toISOString())
    .select('id');
  if (error) {
    console.warn('[notice-store] 규칙 옮기기 실패', String(error.code ?? 'unknown').slice(0, 12));
    return { ok: false, code: String(error.code ?? 'unknown').slice(0, 12) };
  }
  return { ok: true, moved: (data ?? []).length > 0 };
}
