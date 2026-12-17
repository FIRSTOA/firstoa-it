import 'server-only';

/**
 * 담당 돌아가기 설정 읽고 쓰기 한 곳 — 표 it_notice_duties(SQL 순서표 59번, 공지당 하나). 설계 docs/tasks/2026-12-17-duty-rotation.md §4 · §6 · §10 · §15 C8~C11.
 * - **lib/auth/session 을 import 하지 않음**(깨움 경로 — 사람이 없음). 이름은 부르는 액션이 인자로 넘김. 카톡·시트·네이버 호출 0.
 * - 표 없음 = 42P01/PGRST205 **만**(isDutyMissingTable). 권한 오류 등 그 밖은 오류로 — "담당 없음"으로 보지 않음.
 * - 담당 결과는 저장하지 않음(계산 = duty.ts). 동시 수정 = rev(사람이 저장할 때만 +1).
 * - 로그·오류엔 code 만(이름·구역·줄 값·details 없음).
 * - rotate 칸(늘 같은 장소 — SQL 순서표 62번 = notice_duty_schema.sql 블록 B)이 아직 없으면(42703/PGRST204 + 칸 이름) 그 칸만 빼고 한 번 다시 —
 *   읽기는 '돌아감'으로 보고, 쓰기는 돌아감이면 칸 없이 저장 · **늘 같은 장소면 저장하지 않음**(no_rotate_column — 돌아감으로 몰래 저장되면 담당이 매주 바뀜).
 */
import { createAdminClient, NOTICE_DUTIES_TABLE, NOTICE_RULES_TABLE, NOTICE_SENDS_TABLE, NOTICES_TABLE } from '@/lib/supabase/server';
import { parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { NOTICE_BY_MAX } from './config';
import { cleanDuty, dutyDay, dutyPopupWindow, dutyWeekOf, dutyYmd, todayOccurrence, type DutySpec } from './duty';
import { nextOccurrence, occKey, validateRuleSpec } from './schedule';
import { noticeStoreError } from './store';
import type { DutyPopupItem } from './types';

const T = NOTICE_DUTIES_TABLE;
const COLS_BASE =
  'notice_id,enabled,start_at,minutes,zones,people,deep_on,deep_minutes,deep_items,desk_items,lead,base_week,rev,updated_by,updated_at';
const COLS = `${COLS_BASE},rotate`;
/** 오늘 팝업에서 한 번에 보는 켜진 담당 수(켜진 예약 한도보다 넉넉히) */
const TODAY_MAX = 50;
/** 이 이유로 건너뛴 회차만 팝업도 안 띄움 — 카톡 실패·한도·스위치 꺼짐은 팝업과 상관없음(설계 §6-1) */
const NO_POPUP_REASONS = new Set(['skip_once', 'archived', 'bad_rule']);

type DutyDb = {
  notice_id: string;
  enabled: boolean;
  start_at: string;
  minutes: number;
  zones: unknown;
  people: unknown;
  deep_on: boolean;
  deep_minutes: number;
  deep_items: unknown;
  desk_items: unknown;
  lead: string;
  base_week: string;
  rev: number;
  updated_by: string;
  updated_at: string;
  /** SQL 62번 전이면 없음(= 돌아감) */
  rotate?: boolean;
};

/** 저장된 담당 설정 한 줄 — spec null = 저장된 값이 이상함(duty_invalid) */
export type StoredDuty = {
  noticeId: string;
  enabled: boolean;
  rev: number;
  spec: DutySpec | null;
  updatedBy: string;
  updatedAt: string;
};

/** 담당 표가 아직 없음(순서표 59번 전) */
export function isDutyMissingTable(err: unknown): boolean {
  return (err as { dutyMissing?: boolean } | null | undefined)?.dutyMissing === true;
}

function dutyStoreError(what: string, err: { code?: string | null } | null): Error & { code: string; dutyMissing: boolean } {
  const code = String(err?.code || 'unknown').slice(0, 12);
  const dutyMissing = code === '42P01' || code === 'PGRST205';
  if (!dutyMissing) console.warn(`[notice-duty] ${what}`, code);
  return Object.assign(new Error(`${what}(${code})`), { code, dutyMissing });
}

/** rotate 칸(SQL 62번)이 아직 없다는 오류인가 — 코드 + 칸 이름 낱말로 좁게 */
function isMissingRotate(err: { code?: string | null; message?: string | null } | null): boolean {
  const code = String(err?.code ?? '');
  return (code === '42703' || code === 'PGRST204') && /\brotate\b/.test(String(err?.message ?? ''));
}

type DbErr = { code?: string | null; message?: string | null };
/** 읽기 — rotate 칸까지 읽고, 그 칸이 없으면 빼고 한 번 다시 */
async function readCols<R extends { error: DbErr | null }>(run: (cols: string) => PromiseLike<R>): Promise<R> {
  const r = await run(COLS);
  return r.error && isMissingRotate(r.error) ? run(COLS_BASE) : r;
}

function rowOf(r: DutyDb): StoredDuty {
  const c = cleanDuty({
    startAt: r.start_at,
    minutes: r.minutes,
    zones: r.zones,
    people: r.people,
    deepOn: r.deep_on,
    deepMinutes: r.deep_minutes,
    deepItems: r.deep_items,
    deskItems: r.desk_items,
    lead: r.lead,
    rotate: r.rotate !== false,
  });
  const base = String(r.base_week ?? '').slice(0, 10);
  const weekOk = base !== '' && dutyWeekOf(base) === base; // 기준 주는 꼭 월요일
  return {
    noticeId: r.notice_id,
    enabled: r.enabled === true,
    rev: r.rev,
    spec: c.ok && weekOk ? { ...c.duty, baseWeek: base } : null,
    updatedBy: String(r.updated_by ?? ''),
    updatedAt: r.updated_at,
  };
}

// ───────── 읽기 ─────────

/** 공지 하나의 담당 설정(없으면 null). 표 없음·실패는 throw(isDutyMissingTable 로 가름) */
export async function readDuty(noticeId: string): Promise<StoredDuty | null> {
  const nid = parseUuid(noticeId);
  if (!nid) return null;
  const sb = createAdminClient();
  const { data, error } = await readCols((cols) => sb.from(T).select(cols).eq('notice_id', nid).maybeSingle());
  if (error) throw dutyStoreError('담당을 못 읽었어요', error);
  return data ? rowOf(data as unknown as DutyDb) : null;
}

/** 카톡 글을 만들 때(C9) — 표 없음 = 담당 없음(null), 그 밖 오류는 **한 번만 바로 다시** 읽고 그래도 실패면 throw */
export async function readDutyForSend(noticeId: string): Promise<StoredDuty | null> {
  try {
    return await readDuty(noticeId);
  } catch (err) {
    if (isDutyMissingTable(err)) return null;
  }
  try {
    return await readDuty(noticeId);
  } catch (err) {
    if (isDutyMissingTable(err)) return null;
    throw err;
  }
}

// ───────── 쓰기 ─────────

export type DutySaveResult = { kind: 'ok'; duty: StoredDuty } | { kind: 'conflict' } | { kind: 'not_found' } | { kind: 'no_rotate_column' };

/**
 * 사람이 담당을 저장 — expectedRev null = 처음(insert, 23505 = 그 사이 다른 사람이 만듦 → conflict, 23503 = 공지가 지워짐),
 * 숫자 = 그 rev 일 때만 update(rev+1). 값 검사(cleanDuty)·기준 주·글자 수는 부르는 액션이 끝낸 것.
 */
export async function saveDuty(input: { noticeId: string; expectedRev: number | null; enabled: boolean; spec: DutySpec; by: string }): Promise<DutySaveResult> {
  const nid = parseUuid(input.noticeId);
  if (!nid) return { kind: 'not_found' };
  const s = input.spec;
  const fields = {
    enabled: input.enabled,
    start_at: s.startAt,
    minutes: s.minutes,
    zones: s.zones.map((z) => ({ zone: z.zone, todo: z.todo })),
    people: s.people,
    deep_on: s.deepOn,
    deep_minutes: s.deepMinutes,
    deep_items: s.deepItems,
    desk_items: s.deskItems,
    lead: s.lead,
    base_week: s.baseWeek,
    updated_by: cutBy(input.by),
  };
  const sb = createAdminClient();
  // rotate 칸 없음(SQL 62번 전): 돌아감이면 칸 없이 한 번 다시, 늘 같은 장소면 저장하지 않음
  const retry = (error: DbErr | null): 'again' | 'refuse' | null => (error && isMissingRotate(error) ? (s.rotate === false ? 'refuse' : 'again') : null);
  if (input.expectedRev === null) {
    const insertWith = (withRotate: boolean) =>
      sb
        .from(T)
        .insert({ notice_id: nid, ...fields, ...(withRotate ? { rotate: s.rotate !== false } : {}) })
        .select(withRotate ? COLS : COLS_BASE)
        .single();
    let { data, error } = await insertWith(true);
    const r1 = retry(error);
    if (r1 === 'refuse') return { kind: 'no_rotate_column' };
    if (r1 === 'again') ({ data, error } = await insertWith(false));
    if (error) {
      if (error.code === '23505') return { kind: 'conflict' };
      if (error.code === '23503') return { kind: 'not_found' };
      throw dutyStoreError('담당을 못 저장했어요', error);
    }
    return { kind: 'ok', duty: rowOf(data as unknown as DutyDb) };
  }
  const rev = input.expectedRev;
  const updateWith = (withRotate: boolean) =>
    sb
      .from(T)
      .update({ ...fields, ...(withRotate ? { rotate: s.rotate !== false } : {}), rev: rev + 1 })
      .eq('notice_id', nid)
      .eq('rev', rev)
      .select(withRotate ? COLS : COLS_BASE);
  let { data, error } = await updateWith(true);
  const r2 = retry(error);
  if (r2 === 'refuse') return { kind: 'no_rotate_column' };
  if (r2 === 'again') ({ data, error } = await updateWith(false));
  if (error) throw dutyStoreError('담당을 못 저장했어요', error);
  const hit = ((data ?? []) as unknown as DutyDb[])[0];
  return hit ? { kind: 'ok', duty: rowOf(hit) } : { kind: 'conflict' };
}

/** 켬/끔만 — rev 조건부(+1) */
export async function setDutyEnabled(input: { noticeId: string; expectedRev: number; enabled: boolean; by: string }): Promise<DutySaveResult> {
  const nid = parseUuid(input.noticeId);
  if (!nid) return { kind: 'not_found' };
  const sb = createAdminClient();
  const { data, error } = await readCols((cols) =>
    sb
      .from(T)
      .update({ enabled: input.enabled, rev: input.expectedRev + 1, updated_by: cutBy(input.by) })
      .eq('notice_id', nid)
      .eq('rev', input.expectedRev)
      .select(cols),
  );
  if (error) throw dutyStoreError('담당을 못 켜거나 껐어요', error);
  const hit = ((data ?? []) as unknown as DutyDb[])[0];
  return hit ? { kind: 'ok', duty: rowOf(hit) } : { kind: 'conflict' };
}

function cutBy(s: string): string {
  return [...String(s ?? '').trim()].slice(0, NOTICE_BY_MAX).join('');
}

// ───────── 오늘 담당(팝업·홈 띠) ─────────

type TodayRule = {
  id: string;
  notice_id: string;
  days: number;
  at_time: string;
  starts_on: string;
  ends_on: string | null;
  skip_at: string | null;
};

/**
 * 오늘(한국) 회차가 있고 건너뛰지 않은 담당 — 회차 전이라도 줌(브라우저가 from 에 띄움). 읽기만.
 * **읽는 순서를 바꾸지 말 것**: 켜진 담당 → 그 공지의 켜진 규칙 → 그다음에 오늘 회차의 기록 한 줄(occ_key).
 * 깨움은 기록을 먼저 넣고 skip_at 을 지우므로(dispatch c → d), 규칙을 먼저 읽어야 "건너뛰기 표시도 없고 기록도 없는" 틈이 안 생김.
 * 표 없음·실패는 throw.
 */
export async function readTodayDuties(nowMs: number): Promise<DutyPopupItem[]> {
  const sb = createAdminClient();
  const { data: dd, error: de } = await readCols((cols) => sb.from(T).select(cols).eq('enabled', true).limit(TODAY_MAX));
  if (de) throw dutyStoreError('오늘 담당을 못 읽었어요', de);
  const duties = ((dd ?? []) as unknown as DutyDb[]).map(rowOf);
  if (!duties.length) return [];

  const { data: rd, error: re } = await sb
    .from(NOTICE_RULES_TABLE)
    .select('id,notice_id,days,at_time,starts_on,ends_on,skip_at')
    .eq('enabled', true)
    .in(
      'notice_id',
      duties.map((d) => d.noticeId),
    );
  if (re) throw noticeStoreError('담당의 예약을 못 읽었어요', re);
  const rules = new Map(((rd ?? []) as unknown as TodayRule[]).map((r) => [r.notice_id, r]));

  const ymd = dutyYmd(nowMs);
  const today: { spec: DutySpec; noticeId: string; occ: number; key: string; next: string | null }[] = [];
  for (const d of duties) {
    const r = rules.get(d.noticeId);
    if (!r) continue;
    const v = validateRuleSpec(
      { days: r.days, at: r.at_time, startsOn: String(r.starts_on).slice(0, 10), endsOn: r.ends_on ? String(r.ends_on).slice(0, 10) : '' },
      ymd,
      { allowPastStart: true },
    );
    if (!v.ok) continue;
    const occ = todayOccurrence(v.spec, nowMs);
    if (occ === null || (r.skip_at && Date.parse(r.skip_at) === occ)) continue;
    if (!d.spec) {
      console.warn('[notice-duty] 오늘 담당 건너뜀', 'duty_invalid');
      continue;
    }
    // 다음 회차(건너뛰기 무시) — 집중 청소를 그 달 마지막 회차로(isDeepDay)
    const nx = nextOccurrence(v.spec, occ);
    today.push({ spec: d.spec, noticeId: d.noticeId, occ, key: occKey(r.id, occ), next: nx === null ? null : dutyYmd(nx) });
  }
  if (!today.length) return [];

  const [notices, skipped] = await Promise.all([
    sb
      .from(NOTICES_TABLE)
      .select('id,title,archived_at')
      .in(
        'id',
        today.map((t) => t.noticeId),
      ),
    Promise.all(
      today.map(async (t) => {
        const { data, error } = await sb.from(NOTICE_SENDS_TABLE).select('outcome,skip_reason').eq('occ_key', t.key).maybeSingle();
        if (error) throw noticeStoreError('오늘 회차 기록을 못 읽었어요', error);
        const s = data as { outcome: string | null; skip_reason: string | null } | null;
        return s?.outcome === 'skipped' && NO_POPUP_REASONS.has(String(s.skip_reason ?? ''));
      }),
    ),
  ]);
  if (notices.error) throw noticeStoreError('담당의 공지를 못 읽었어요', notices.error);
  const titles = new Map(
    ((notices.data ?? []) as { id: string; title: string; archived_at: string | null }[]).filter((n) => !n.archived_at).map((n) => [n.id, n.title]),
  );

  return today
    .flatMap((t, i): DutyPopupItem[] => {
      const title = titles.get(t.noticeId);
      if (title === undefined || skipped[i]) return [];
      const w = dutyPopupWindow(t.spec, t.occ);
      return [{ key: `${t.noticeId}@${ymd}`, title, from: w.from, until: w.until, ...dutyDay(t.spec, ymd, t.next) }];
    })
    .sort((a, b) => a.from - b.from);
}
