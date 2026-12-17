'use server';

/**
 * 공지 화면 액션 — async 함수만 export('use server'). 설계 docs/tasks/2026-12-11-notice-kakao.md §6-4 · §17 · 검사실 N1.
 * - 전부 첫 줄 requireUser() — **로그인 없이도 씀**(2026-12-16 사용자, 로그인 보류라 처음의 NT3 을 바꿈). AUTH_MODE 가 'on' 이면 저절로 다시 로그인한 사람만(throw 는 잡지 않고 그대로).
 * - 같은 사이트 요청만(isSameSiteRequest), 화면 값을 믿지 않음(길이·방 열쇠·uuid·예약 값 서버가 다시 검사).
 * - 이름 칸 = 로그인 이름 → 화면에 적은 '쓰는 분 이름'(lib/notice/by.ts). 만들기·고치기·복사·예약 켜기는 이름이 있어야 함(name_needed), 끄기·보관·지우기는 없어도 됨.
 *   보내기·다시 보내기·확인함·미리 보기는 sendActions.ts(다른 파일).
 * - revalidatePath 없음, 로그·오류엔 code 만(글·방·이름 없음). 카톡·시트·네이버 호출 0 — 공지 표만 씀(지우기만 그 공지 사진 폴더도 정리).
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부(첫 줄 requireUser — 'on' 이면 저절로).
 */
import { headers } from 'next/headers';
import { requestOriginOf, siteOrigin } from '@/lib/auth/groupware';
import { requireUser } from '@/lib/auth/session';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { noticeByOf } from '@/lib/notice/by';
import { fitsWithDuty } from '@/lib/notice/compose';
import { readDutyForSend } from '@/lib/notice/dutyStore';
import {
  NOTICE_BODY_MAX,
  NOTICE_DUTY_ENABLED,
  NOTICE_RULES_ACTIVE_MAX,
  NOTICE_SCHEDULE_ENABLED,
  NOTICE_TITLE_MAX,
  noticeRoomByKey,
} from '@/lib/notice/config';
import { nextOccurrence, validateRuleSpec } from '@/lib/notice/schedule';
import { listNoticePhotos, removeNoticePhotos } from '@/lib/notice/photoStore';
import {
  archiveNoticeRow,
  countActiveRules,
  deleteNoticeRows,
  insertNotice,
  isNoticeMissingTable,
  kstTodayYmd,
  listNoticeRows,
  readEverSentNoticeIds,
  readNotice,
  readRule,
  restoreNoticeRow,
  saveRule,
  setRuleEnabledRow,
  skipRuleRow,
  unskipRuleRow,
  updateNoticeRow,
  type RuleSaveResult,
} from '@/lib/notice/store';
import { countProblemSends, countSendsToday, readLastSendByNotice } from '@/lib/notice/sendStore';
import type { NoticeActionFail, NoticeDetail, NoticeListRow, NoticeRuleSpec, NoticeRuleView } from '@/lib/notice/types';
import { isSameSiteRequest, parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';

type Fail = NoticeActionFail;

const TEXT: Record<string, string> = {
  name_needed: '쓰는 분 이름을 먼저 적어 주세요 — 누가 쓰고 보냈는지 기록에 남겨요(전화번호·메일 주소는 안 돼요).',
  denied: '이 앱 화면에서만 할 수 있어요.',
  no_table: '공지 표가 아직 없어요 — 순서표 43번 SQL 먼저 실행해 주세요.',
  invalid: '번호나 입력 모양이 이상해요 — 화면을 새로 고쳐 주세요.',
  not_found: '없는 공지예요 — 목록을 새로 고쳐 주세요.',
  title: `제목은 1~${NOTICE_TITLE_MAX}자로 적어 주세요.`,
  body: `본문은 ${NOTICE_BODY_MAX}자까지예요.`,
  duty_too_long: '담당표를 붙이면 카톡 글이 1,500자를 넘어요 — 본문을 줄이거나 담당 상자의 목록을 줄여 주세요.',
  room_unknown: '보낼 카톡방을 목록에서 골라 주세요.',
  archived: '보관한 공지예요 — 되살린 뒤 고쳐 주세요.',
  conflict: '다른 사람이 먼저 고쳤어요 — 새로 읽은 뒤 다시 해 주세요.',
  busy: '다른 사람이 방금 예약을 만들었어요 — 새로 읽은 뒤 다시 해 주세요.',
  switch_off: '예약 보내기는 아직 꺼져 있어요 — 저장은 되지만 켤 수 없어요.',
  too_many_rules: `켜진 예약은 ${NOTICE_RULES_ACTIVE_MAX}개까지예요 — 안 쓰는 예약을 먼저 꺼 주세요.`,
  at_range: '시각은 06:00~22:00(한국 시각)만 고를 수 있어요.',
  at: '시각을 HH:MM 으로 적어 주세요.',
  days: '요일을 하나 이상 골라 주세요.',
  starts: '시작일은 오늘이거나 앞날이어야 해요.',
  ends: '끝나는 날은 시작일 뒤 1년 안으로 정해 주세요.',
  once_day: '한 번 보내기는 고른 날의 요일과 맞아야 해요.',
  sent_keep: '카톡에 보낸 공지는 지울 수 없어요 — 시험 공지(제목에 시험·테스트)만 지울 수 있어요. 목록에서 빼려면 [보관하기]를 써 주세요.',
  sending: '지금 카톡으로 보내는 중이에요 — 2분쯤 뒤에 다시 해 주세요.',
  error: '처리하지 못했어요 — 잠시 뒤 다시 해 주세요.',
};

function fail(code: string, error?: string): Fail {
  return { ok: false, code, error: error ?? TEXT[code] ?? TEXT.error };
}

function failFrom(err: unknown, what: string): Fail {
  if (isNoticeMissingTable(err)) return fail('no_table');
  console.warn(`[notice-action] ${what}`, String((err as { code?: unknown } | null)?.code ?? 'exception').slice(0, 12));
  return fail('error');
}

/**
 * 로그인('on' 일 때만 막음) + 같은 사이트 + Supabase 설정 확인 — 통과하면 이름(로그인 이름 → 적은 이름 → ''), 아니면 실패 값.
 * needName = 이름이 비면 거절 — 글을 만들거나 고치거나 예약을 켤 때(카톡방에 나갈 글이라 누가 했는지 남김).
 */
async function gate(typed?: unknown, needName = false): Promise<{ ok: true; by: string } | Fail> {
  const u = await requireUser(); // 'on' 의 throw 는 잡지 않음
  if (!isSameSiteRequest(await headers())) return fail('denied');
  if (!isSupabaseConfigured()) return fail('error', 'Supabase 설정이 없어요.');
  const by = noticeByOf(u, typed);
  return needName && !by ? fail('name_needed') : { ok: true, by };
}

const isFail = (g: { ok: true; by: string } | Fail): g is Fail => g.ok === false;

/** 제목·본문·방 검사(코드포인트 길이) — 통과하면 다듬은 값 */
function checkText(input: { title?: unknown; body?: unknown; roomKey?: unknown }): { ok: true; title: string; body: string; roomKey: string } | Fail {
  const title = typeof input.title === 'string' ? input.title.replace(/[\r\n]+/g, ' ').replace(/ {2,}/g, ' ').trim() : '';
  if ([...title].length < 1 || [...title].length > NOTICE_TITLE_MAX) return fail('title');
  const body = typeof input.body === 'string' ? input.body.replace(/\r\n?/g, '\n') : '';
  if ([...body].length > NOTICE_BODY_MAX) return fail('body');
  const roomKey = typeof input.roomKey === 'string' ? input.roomKey : '';
  if (!noticeRoomByKey(roomKey)) return fail('room_unknown');
  return { ok: true, title, body, roomKey };
}

// ───────── 목록·상세 ─────────

/**
 * 갤러리 카드의 첫 사진·장 수(2026-12-15) — 공지마다 사진 폴더 목록 1번(6개씩 동시). 한 공지 폴더를 못 읽어도 목록은 그대로
 * (그 카드만 photoCount null). 사진 파일은 안 읽음 — 공개 주소 글자만.
 */
async function fillCovers(rows: NoticeListRow[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 6) {
    await Promise.all(
      rows.slice(i, i + 6).map(async (r) => {
        try {
          const photos = await listNoticePhotos(r.albumId);
          r.photoCount = photos.length;
          r.cover = photos[0]?.url ?? null;
        } catch (err) {
          console.warn('[notice-action] 목록 사진 읽기 실패', String((err as { code?: unknown } | null)?.code ?? 'exception').slice(0, 12));
          r.photoCount = null;
          r.cover = null;
        }
      }),
    );
  }
}

export async function listNotices(input: {
  archived: boolean;
}): Promise<{ ok: true; rows: NoticeListRow[]; counts: { rulesOn: number; sentToday: number; problems: number } } | Fail> {
  const g = await gate();
  if (isFail(g)) return g;
  try {
    const rows = await listNoticeRows({ archived: input?.archived === true });
    const ids = rows.map((r) => r.id);
    const [last, everSent] = rows.length
      ? await Promise.all([readLastSendByNotice(ids), readEverSentNoticeIds(ids)])
      : [new Map(), new Set<string>()];
    for (const r of rows) {
      r.lastSend = last.get(r.id) ?? null;
      r.everSent = everSent.has(r.id);
    }
    await fillCovers(rows);
    const [rulesOn, sentToday, problems] = await Promise.all([countActiveRules(), countSendsToday(), countProblemSends()]);
    return { ok: true, rows, counts: { rulesOn, sentToday, problems } };
  } catch (err) {
    return failFrom(err, '목록 실패');
  }
}

export async function getNotice(id: string): Promise<{ ok: true; notice: NoticeDetail } | Fail> {
  const g = await gate();
  if (isFail(g)) return g;
  const nid = parseUuid(id);
  if (!nid) return fail('invalid');
  try {
    const notice = await readNotice(nid);
    return notice ? { ok: true, notice } : fail('not_found');
  } catch (err) {
    return failFrom(err, '상세 실패');
  }
}

// ───────── 공지 만들기·고치기·복사·보관 ─────────

export async function createNotice(input: { title: string; body: string; roomKey: string; by?: string }): Promise<{ ok: true; id: string } | Fail> {
  const g = await gate(input?.by, true);
  if (isFail(g)) return g;
  const t = checkText(input ?? {});
  if (!t.ok) return t;
  try {
    return { ok: true, id: await insertNotice({ title: t.title, body: t.body, roomKey: t.roomKey, by: g.by }) };
  } catch (err) {
    return failFrom(err, '만들기 실패');
  }
}

export async function updateNotice(input: {
  id: string;
  expectedUpdatedAt: string;
  title: string;
  body: string;
  roomKey: string;
  by?: string;
}): Promise<{ ok: true; notice: NoticeDetail } | (Fail & { notice?: NoticeDetail })> {
  const g = await gate(input?.by, true);
  if (isFail(g)) return g;
  const nid = parseUuid(input?.id);
  if (!nid || typeof input.expectedUpdatedAt !== 'string' || !input.expectedUpdatedAt) return fail('invalid');
  const t = checkText(input);
  if (!t.ok) return t;
  try {
    // 담당이 켜진 공지는 가장 긴 담당표를 붙여도 1,500자 안인지 미리 봄(그날 아침 조용히 빠지지 않게 — 설계 2026-12-17-duty-rotation C6). 스위치가 꺼져 있으면 안 읽음
    const duty = NOTICE_DUTY_ENABLED ? await readDutyForSend(nid) : null;
    if (duty?.enabled && duty.spec && !fitsWithDuty(t, duty.spec, siteOrigin(requestOriginOf(await headers()) ?? ''))) return fail('duty_too_long');
    const r = await updateNoticeRow({ id: nid, expectedUpdatedAt: input.expectedUpdatedAt, title: t.title, body: t.body, roomKey: t.roomKey, by: g.by });
    if (r.kind === 'ok') return { ok: true, notice: r.notice };
    if (r.kind === 'conflict') return { ...fail('conflict'), notice: r.notice };
    return fail(r.kind);
  } catch (err) {
    return failFrom(err, '저장 실패');
  }
}

/** 글·방만 복사(사진·예약은 안 옮김) */
export async function copyNotice(id: string, by?: string): Promise<{ ok: true; id: string } | Fail> {
  const g = await gate(by, true);
  if (isFail(g)) return g;
  const nid = parseUuid(id);
  if (!nid) return fail('invalid');
  try {
    const n = await readNotice(nid);
    if (!n) return fail('not_found');
    return { ok: true, id: await insertNotice({ title: n.title, body: n.body, roomKey: n.roomKey, by: g.by }) };
  } catch (err) {
    return failFrom(err, '복사 실패');
  }
}

export async function archiveNotice(id: string, by?: string): Promise<{ ok: true; notice: NoticeDetail } | Fail> {
  const g = await gate(by);
  if (isFail(g)) return g;
  const nid = parseUuid(id);
  if (!nid) return fail('invalid');
  try {
    const notice = await archiveNoticeRow(nid, g.by);
    return notice ? { ok: true, notice } : fail('not_found');
  } catch (err) {
    return failFrom(err, '보관 실패');
  }
}

/**
 * 공지 진짜 지우기(2026-12-14 사용자 "시험 공지와 안 보낸 공지만") — 판정·지우기는 store.deleteNoticeRows 한 곳(방금 읽은 값으로).
 * 공지·예약·보낸 기록을 지운 뒤 사진 파일을 정리(실패해도 공지는 지운 것 — photoWarning 만). 카톡·시트·네이버 호출 0.
 */
export async function deleteNotice(input: { id: string; expectedUpdatedAt: string }): Promise<{ ok: true; photoWarning: string } | Fail> {
  const g = await gate();
  if (isFail(g)) return g;
  const nid = parseUuid(input?.id);
  const expected = typeof input?.expectedUpdatedAt === 'string' ? input.expectedUpdatedAt : '';
  if (!nid || !expected || expected.length > 64) return fail('invalid');
  try {
    const r = await deleteNoticeRows(nid, expected);
    if (r.kind !== 'ok') return fail(r.kind);
    let photoWarning = '';
    try {
      const photos = await listNoticePhotos(r.albumId);
      await removeNoticePhotos(
        r.albumId,
        photos.map((p) => p.path),
      );
    } catch (err) {
      console.warn('[notice-action] 지운 공지 사진 정리 실패', String((err as { code?: unknown } | null)?.code ?? 'exception').slice(0, 12));
      photoWarning = '공지는 지웠는데 사진 파일 일부를 못 지웠어요(화면엔 안 보여요).';
    }
    console.info('[notice-action] 공지 지움');
    return { ok: true, photoWarning };
  } catch (err) {
    return failFrom(err, '지우기 실패');
  }
}

export async function restoreNotice(id: string, by?: string): Promise<{ ok: true; notice: NoticeDetail } | Fail> {
  const g = await gate(by);
  if (isFail(g)) return g;
  const nid = parseUuid(id);
  if (!nid) return fail('invalid');
  try {
    const notice = await restoreNoticeRow(nid, g.by);
    return notice ? { ok: true, notice } : fail('not_found');
  } catch (err) {
    return failFrom(err, '되살리기 실패');
  }
}

// ───────── 예약 ─────────

type RuleOk = { ok: true; rule: NoticeRuleView };

function ruleResult(r: RuleSaveResult): RuleOk | Fail {
  return r.kind === 'ok' ? { ok: true, rule: r.rule } : fail(r.kind);
}

/** 켤 수 있는지(스위치·보관·켜진 예약 수) — 켜는 저장·켬 전환에만 */
async function checkCanEnable(noticeId: string): Promise<Fail | null> {
  if (!NOTICE_SCHEDULE_ENABLED) return fail('switch_off');
  const n = await readNotice(noticeId);
  if (!n) return fail('not_found');
  if (n.archivedAt) return fail('archived');
  if ((await countActiveRules(noticeId)) >= NOTICE_RULES_ACTIVE_MAX) return fail('too_many_rules');
  return null;
}

const nextIsoOf = (spec: NoticeRuleSpec): string | null => {
  const ms = nextOccurrence(spec, Date.now());
  return ms === null ? null : new Date(ms).toISOString();
};

export async function saveNoticeRule(input: {
  noticeId: string;
  expectedRev: number | null;
  enabled: boolean;
  spec: NoticeRuleSpec;
  by?: string;
}): Promise<RuleOk | Fail> {
  const g = await gate(input?.by, input?.enabled === true);
  if (isFail(g)) return g;
  const nid = parseUuid(input?.noticeId);
  if (!nid) return fail('invalid');
  const expectedRev = typeof input.expectedRev === 'number' && Number.isInteger(input.expectedRev) ? input.expectedRev : null;
  const enabled = input.enabled === true;
  try {
    // 저장된 규칙을 시작일 그대로 다시 저장할 때는 과거 시작일도 통과(allowPastStart)
    const have = await readRule(nid);
    const raw = (input.spec && typeof input.spec === 'object' ? input.spec : {}) as Record<string, unknown>;
    const v = validateRuleSpec(raw, kstTodayYmd(), { allowPastStart: have !== null && have.spec.startsOn === raw.startsOn });
    if (!v.ok) return fail(v.code);
    const n = await readNotice(nid);
    if (!n) return fail('not_found');
    if (n.archivedAt && enabled) return fail('archived');
    if (enabled) {
      const no = await checkCanEnable(nid);
      if (no) return no;
    }
    // next_run_at = 켜짐이면 지금 뒤 첫 회차(null = 이미 끝난 예약 — 화면이 "끝났어요"로 보임), 끔이면 null. skip_at 은 저장 때 비움
    return ruleResult(
      await saveRule({ noticeId: nid, expectedRev, enabled, spec: v.spec, nextRunAt: enabled ? nextIsoOf(v.spec) : null, by: g.by }),
    );
  } catch (err) {
    return failFrom(err, '예약 저장 실패');
  }
}

export async function setNoticeRuleEnabled(input: {
  noticeId: string;
  expectedRev: number;
  enabled: boolean;
  by?: string;
}): Promise<RuleOk | Fail> {
  const g = await gate(input?.by, input?.enabled === true); // 끄기는 이름 없이도(급할 때 막히지 않게)
  if (isFail(g)) return g;
  const nid = parseUuid(input?.noticeId);
  if (!nid || typeof input.expectedRev !== 'number' || !Number.isInteger(input.expectedRev)) return fail('invalid');
  const enabled = input.enabled === true;
  try {
    const rule = await readRule(nid);
    if (!rule) return fail('not_found');
    if (enabled) {
      const no = await checkCanEnable(nid);
      if (no) return no;
    }
    return ruleResult(
      await setRuleEnabledRow({ noticeId: nid, expectedRev: input.expectedRev, enabled, nextRunAt: enabled ? nextIsoOf(rule.spec) : null, by: g.by }),
    );
  } catch (err) {
    return failFrom(err, '예약 켬/끔 실패');
  }
}

export async function skipNextNotice(input: { noticeId: string; expectedNext: string }): Promise<RuleOk | Fail> {
  const g = await gate();
  if (isFail(g)) return g;
  const nid = parseUuid(input?.noticeId);
  const ms = typeof input?.expectedNext === 'string' ? Date.parse(input.expectedNext) : NaN;
  if (!nid || !Number.isFinite(ms)) return fail('invalid');
  try {
    return ruleResult(await skipRuleRow(nid, new Date(ms).toISOString()));
  } catch (err) {
    return failFrom(err, '건너뛰기 실패');
  }
}

export async function unskipNotice(noticeId: string): Promise<RuleOk | Fail> {
  const g = await gate();
  if (isFail(g)) return g;
  const nid = parseUuid(noticeId);
  if (!nid) return fail('invalid');
  try {
    return ruleResult(await unskipRuleRow(nid));
  } catch (err) {
    return failFrom(err, '건너뛰기 취소 실패');
  }
}
