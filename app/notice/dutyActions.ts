'use server';

/**
 * 공지 담당 돌아가기 액션 — async 함수만 export('use server'). 설계 docs/tasks/2026-12-17-duty-rotation.md §3-3 · §7-1 · §15 C6·C9.
 * - app/notice/actions.ts 와 같은 관례: 첫 줄 requireUser()(AUTH_MODE 'on' 이면 저절로 로그인한 사람만) → 같은 사이트 요청 → 이름(저장·켜기는 꼭, **끄기는 이름 없이도**).
 * - 화면 값을 믿지 않음 — 서버가 다시 다듬고(cleanDuty) 전화·메일·주소 꼴을 거름(기준 = lib/notice/by.ts 한 곳).
 * - 명단 저장은 오늘 회차의 안내 시각 ~ 팝업 끝 사이 거절(카톡과 팝업 담당이 달라지지 않게), 화면이 본 주와 지금 기준 주가 다르면 week_changed, 1,500자를 넘을 담당표는 duty_too_long.
 * - 두 스위치가 다 꺼져 있으면 담당 표를 안 읽음(duty_off). 쓰는 표 = it_notice_duties 하나. revalidatePath 없음, 카톡·시트·네이버 호출 0, 로그엔 code 만.
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부(첫 줄 requireUser — 'on' 이면 저절로).
 */
import { headers } from 'next/headers';
import { requestOriginOf, siteOrigin } from '@/lib/auth/groupware';
import { requireUser } from '@/lib/auth/session';
import { noticeByOf, typedNoticeBy } from '@/lib/notice/by';
import { fitsWithDuty } from '@/lib/notice/compose';
import { NOTICE_DUTY_ENABLED, NOTICE_DUTY_POPUP_ENABLED } from '@/lib/notice/config';
import {
  cleanDuty,
  DUTY_ERROR_TEXT,
  dutyDefaults,
  dutyEditOccurrence,
  dutyLockedUntil,
  dutyWeekOf,
  dutyYmd,
  rebaseDuty,
  startTimeText,
  type DutyErrorCode,
  type DutyFields,
  type DutySpec,
} from '@/lib/notice/duty';
import { isDutyMissingTable, readDuty, saveDuty, setDutyEnabled, type DutySaveResult, type StoredDuty } from '@/lib/notice/dutyStore';
import { isNoticeMissingTable, readNoticeForSend, readRule } from '@/lib/notice/store';
import type { NoticeActionFail, NoticeDutyView, NoticeRuleView } from '@/lib/notice/types';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isSameSiteRequest, parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';

type Fail = NoticeActionFail;
/** 실패여도 지금 값을 같이 줌(conflict·week_changed — 화면이 새 명단으로 바꿀 수 있게) */
type DutyFail = Fail & { duty?: NoticeDutyView };
type DutyOk = { ok: true; duty: NoticeDutyView };

const TEXT: Record<string, string> = {
  ...DUTY_ERROR_TEXT,
  name_needed: '쓰는 분 이름을 먼저 적어 주세요 — 누가 담당을 정했는지 기록에 남겨요(전화번호·메일 주소는 안 돼요).',
  denied: '이 앱 화면에서만 할 수 있어요.',
  duty_off: '담당 구역은 아직 준비 중이에요 — 켜지면 쓸 수 있어요.',
  no_duty_table: '담당 표가 아직 없어요 — 순서표 59번 SQL 먼저 실행해 주세요.',
  no_rotate_column: "'늘 같은 장소'는 순서표 62번 SQL 을 먼저 실행해야 저장돼요 — 그 전에는 '매주 한 칸씩'으로만 저장할 수 있어요.",
  no_table: '공지 표가 아직 없어요 — 순서표 43번 SQL 먼저 실행해 주세요.',
  invalid: '번호나 입력 모양이 이상해요 — 화면을 새로 고쳐 주세요.',
  not_found: '없는 공지이거나 아직 담당을 저장하지 않았어요 — 화면을 새로 고쳐 주세요.',
  archived: '보관한 공지예요 — 되살린 뒤 고쳐 주세요.',
  conflict: '다른 사람이 먼저 고쳤어요 — 새로 읽은 뒤 다시 해 주세요.',
  week_changed: '그 사이 다음 회차가 바뀌었어요 — 새로 읽은 명단을 보고 다시 저장해 주세요.',
  duty_no_rule: '담당표를 붙일 날짜가 없어요 — 예약(요일·시각)을 먼저 정해 주세요.',
  duty_invalid: '저장된 담당표가 이상해요 — 구역·사람을 다시 넣고 저장해 주세요.',
  duty_too_long: '담당표를 붙이면 카톡 글이 1,500자를 넘어요 — 본문이나 구역·사람·할 일 목록을 줄여 주세요.',
  error: '처리하지 못했어요 — 잠시 뒤 다시 해 주세요.',
};

function fail(code: string, error?: string): Fail {
  return { ok: false, code, error: error ?? TEXT[code] ?? TEXT.error };
}

function failFrom(err: unknown, what: string): Fail {
  if (isDutyMissingTable(err)) return fail('no_duty_table');
  if (isNoticeMissingTable(err)) return fail('no_table');
  console.warn(`[notice-duty] ${what}`, String((err as { code?: unknown } | null)?.code ?? 'exception').slice(0, 12));
  return fail('error');
}

/** 로그인('on' 일 때만 막음) + 같은 사이트 + 설정 + 스위치 — 통과하면 이름(로그인 이름 → 적은 이름 → '')과 앨범 주소 앞부분 */
async function gate(typed?: unknown, needName = false): Promise<{ ok: true; by: string; origin: string } | Fail> {
  const u = await requireUser(); // 'on' 의 throw 는 잡지 않음
  const h = await headers();
  if (!isSameSiteRequest(h)) return fail('denied');
  if (!isSupabaseConfigured()) return fail('error', 'Supabase 설정이 없어요.');
  if (!NOTICE_DUTY_ENABLED && !NOTICE_DUTY_POPUP_ENABLED) return fail('duty_off');
  const by = noticeByOf(u, typed);
  return needName && !by ? fail('name_needed') : { ok: true, by, origin: siteOrigin(requestOriginOf(h) ?? '') };
}

/** 전화·메일·주소(URL) 꼴이 아닌가 — 이름 거르기(by.ts)와 같은 기준. 앞에 글자 하나를 붙여 "글자가 있어야 함" 조건만 비켜 감(구역 이름이 숫자뿐일 수 있음) */
const isSafeText = (s: string): boolean => typedNoticeBy(`가 ${s}`) !== '';

const skipMsOf = (rule: NoticeRuleView | null): number | null => (rule?.skipAt ? Date.parse(rule.skipAt) : null);

/** 명단의 기준 회차와 그 주 — 예약이 없거나 끝났으면 이번 주 */
function anchorOf(rule: NoticeRuleView | null, startAt: string, nowMs: number): { nextMs: number | null; week: string } {
  const nextMs = rule ? dutyEditOccurrence(rule.spec, { startAt }, skipMsOf(rule), nowMs) : null;
  return { nextMs, week: dutyWeekOf(dutyYmd(nextMs ?? nowMs)) };
}

/** 저장을 막는 중이면 풀리는 때 — 예약이 켜져 있고 이미 저장된 담당이 있을 때만(처음 저장은 나간 담당표가 없음) */
function lockOf(rule: NoticeRuleView | null, have: StoredDuty | null, nowMs: number): number | null {
  return rule?.enabled && have ? dutyLockedUntil(rule.spec, { startAt: startAtOf(have) }, nowMs) : null;
}

const startAtOf = (have: StoredDuty | null): string => have?.spec?.startAt ?? dutyDefaults().startAt;

function viewOf(noticeId: string, have: StoredDuty | null, rule: NoticeRuleView | null, nowMs: number): NoticeDutyView {
  const a = anchorOf(rule, startAtOf(have), nowMs);
  const lock = lockOf(rule, have, nowMs);
  return {
    noticeId,
    exists: have !== null,
    enabled: have?.enabled ?? false,
    rev: have?.rev ?? null,
    spec: have?.spec ? rebaseDuty(have.spec, a.week) : { ...dutyDefaults(), baseWeek: a.week },
    invalid: have !== null && have.spec === null,
    nextAt: a.nextMs === null ? null : new Date(a.nextMs).toISOString(),
    ruleEnabled: rule?.enabled ?? false,
    lockedUntil: lock === null ? null : new Date(lock).toISOString(),
    updatedBy: have?.updatedBy ?? '',
    updatedAt: have?.updatedAt ?? null,
  };
}

/** 쓰기 결과 → 화면 값. conflict 면 지금 줄을 다시 읽어 같이 줌 */
async function resultOf(noticeId: string, r: DutySaveResult, rule: NoticeRuleView | null): Promise<DutyOk | DutyFail> {
  if (r.kind === 'ok') return { ok: true, duty: viewOf(noticeId, r.duty, rule, Date.now()) };
  if (r.kind === 'not_found') return fail('not_found');
  if (r.kind === 'no_rotate_column') return fail('no_rotate_column');
  return { ...fail('conflict'), duty: viewOf(noticeId, await readDuty(noticeId), rule, Date.now()) };
}

// ───────── 액션 ─────────

/** 담당 설정 읽기 — 저장한 적 없으면 처음 값(exists false). 쓰기 0 */
export async function getNoticeDuty(noticeId: string): Promise<DutyOk | Fail> {
  const g = await gate();
  if (!g.ok) return g;
  const nid = parseUuid(noticeId);
  if (!nid) return fail('invalid');
  try {
    const [have, rule] = await Promise.all([readDuty(nid), readRule(nid)]);
    return { ok: true, duty: viewOf(nid, have, rule, Date.now()) };
  } catch (err) {
    return failFrom(err, '담당 읽기 실패');
  }
}

/**
 * 담당 저장 — week = 화면이 보여 준 명단의 주(받은 duty.spec.baseWeek 그대로), 명단은 **보이는 그 순서**. 기준 주가 week 로 다시 잡힘(담당은 안 바뀜).
 * enabled 를 안 넘기면 켬/끔은 그대로(처음이면 끔).
 */
export async function saveNoticeDuty(input: {
  noticeId: string;
  /** 받은 duty.rev 그대로(처음이면 null) */
  expectedRev: number | null;
  week: string;
  duty: DutyFields;
  enabled?: boolean;
  by?: string;
}): Promise<DutyOk | DutyFail> {
  const g = await gate(input?.by, true);
  if (!g.ok) return g;
  const nid = parseUuid(input?.noticeId);
  const expectedRev = input?.expectedRev ?? null;
  const week = typeof input?.week === 'string' ? input.week : '';
  if (!nid || (expectedRev !== null && !(Number.isInteger(expectedRev) && expectedRev > 0)) || !week || dutyWeekOf(week) !== week) return fail('invalid');
  const c = cleanDuty(input.duty, isSafeText);
  if (!c.ok) return fail(c.code satisfies DutyErrorCode);
  try {
    const [notice, rule, have] = await Promise.all([readNoticeForSend(nid), readRule(nid), readDuty(nid)]);
    if (!notice) return fail('not_found');
    if (notice.archivedAt) return fail('archived');
    const now = Date.now();
    if ((have?.rev ?? null) !== expectedRev) return { ...fail('conflict'), duty: viewOf(nid, have, rule, now) };
    const lock = lockOf(rule, have, now);
    if (lock !== null) {
      const hm = new Date(lock + 9 * 3600_000).toISOString().slice(11, 16); // 한국 시각
      return { ...fail('duty_locked', `오늘 안내가 이미 나갔어요 — ${startTimeText(hm)} 뒤에 고쳐 주세요.`), duty: viewOf(nid, have, rule, now) };
    }
    const anchor = anchorOf(rule, startAtOf(have), now);
    if (anchor.week !== week) return { ...fail('week_changed'), duty: viewOf(nid, have, rule, now) };
    const enabled = typeof input.enabled === 'boolean' ? input.enabled : (have?.enabled ?? false);
    if (enabled && !have?.enabled && anchor.nextMs === null) return fail('duty_no_rule');
    const spec: DutySpec = { ...c.duty, baseWeek: week };
    if (!fitsWithDuty(notice, spec, g.origin)) return fail('duty_too_long');
    return await resultOf(nid, await saveDuty({ noticeId: nid, expectedRev, enabled, spec, by: g.by }), rule);
  } catch (err) {
    return failFrom(err, '담당 저장 실패');
  }
}

/** 담당표·팝업 켬/끔만 — 명단은 저장된 그대로. 끄기는 이름 없이도, 안내가 나간 뒤에도 됨(급할 때 막히지 않게) */
export async function setNoticeDutyEnabled(input: { noticeId: string; expectedRev: number; enabled: boolean; by?: string }): Promise<DutyOk | DutyFail> {
  const enabled = input?.enabled === true;
  const g = await gate(input?.by, enabled);
  if (!g.ok) return g;
  const nid = parseUuid(input?.noticeId);
  if (!nid || !Number.isInteger(input.expectedRev) || input.expectedRev < 1) return fail('invalid');
  try {
    const [rule, have] = await Promise.all([readRule(nid), readDuty(nid)]);
    if (!have) return fail('not_found');
    if (enabled) {
      const notice = await readNoticeForSend(nid);
      if (!notice) return fail('not_found');
      if (notice.archivedAt) return fail('archived');
      if (!have.spec) return fail('duty_invalid');
      if (anchorOf(rule, have.spec.startAt, Date.now()).nextMs === null) return fail('duty_no_rule');
      if (!fitsWithDuty(notice, have.spec, g.origin)) return fail('duty_too_long');
    }
    return await resultOf(nid, await setDutyEnabled({ noticeId: nid, expectedRev: input.expectedRev, enabled, by: g.by }), rule);
  } catch (err) {
    return failFrom(err, '담당 켬/끔 실패');
  }
}
