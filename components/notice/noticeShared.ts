/**
 * 공지 화면 공용 — 서버 액션 부르기(예외를 글로 바꿈) · 한국 시각 글 · 상태 칩 이름 · 복사.
 * 액션 반환 모양은 설계 docs/tasks/2026-12-11-notice-kakao.md §17 (B = app/notice/actions.ts, C = app/notice/sendActions.ts).
 * 화면은 {ok:true,…} | {ok:false, code, error(쉬운 말)} 만 봄. 서버 전용 파일(store·sendStore·dispatch·compose)은 import 하지 않음.
 */
import {
  archiveNotice,
  copyNotice,
  createNotice,
  deleteNotice,
  getNotice,
  listNotices,
  restoreNotice,
  saveNoticeRule,
  setNoticeRuleEnabled,
  skipNextNotice,
  unskipNotice,
  updateNotice,
} from '@/app/notice/actions';
import { getNoticeDuty, saveNoticeDuty, setNoticeDutyEnabled } from '@/app/notice/dutyActions';
import { confirmNoticeSend, getNoticeSendMessage, listNoticeSends, previewNotice, retryNoticeSend, sendNoticeNow } from '@/app/notice/sendActions';
import { readNoticeBy } from './noticeBy';
import type { DutyFields } from '@/lib/notice/duty';
import type { NoticeDetail, NoticeDutyView, NoticeListRow, NoticeRuleSpec, NoticeRuleView, NoticeSendRow, NoticeSendState } from '@/lib/notice/types';

export type Fail = { ok: false; code: string; error: string; message?: string; notice?: NoticeDetail; duty?: NoticeDutyView };
export type Res<T extends object> = ({ ok: true } & T) | Fail;

async function run<T extends object>(p: () => Promise<unknown>): Promise<Res<T>> {
  try {
    const r = await p();
    if (r && typeof r === 'object' && 'ok' in r) return r as Res<T>;
    return { ok: false, code: 'bad_response', error: '서버 답을 읽지 못했어요 — 다시 해 주세요.' };
  } catch {
    return { ok: false, code: 'network', error: '연결이 끊겼거나 서버가 답하지 않았어요 — 잠시 뒤 다시 해 주세요.' };
  }
}

// 액션 함수 모양이 약속(§17)과 조금 달라도 이 화면이 깨지지 않게 한 곳에서만 느슨하게 받음
type AnyFn = (...args: unknown[]) => Promise<unknown>;
const f = (fn: unknown): AnyFn => fn as AnyFn;

export type PreviewOk = { message: string; photoCount: number; roomLabel: string; room: string; kakaoEnabled: boolean };
export type SendNowOk = { state: NoticeSendState; sendId: string };

// 이름(by)은 여기서만 붙임 — 화면마다 따로 넘기지 않음(서버가 로그인 이름을 먼저 씀)
export const noticeApi = {
  list: (archived: boolean) =>
    run<{ rows: NoticeListRow[]; counts: { rulesOn: number; sentToday: number; problems: number } }>(() => f(listNotices)({ archived })),
  get: (id: string) => run<{ notice: NoticeDetail }>(() => f(getNotice)(id)),
  create: (a: { title: string; body: string; roomKey: string }) => run<{ id: string }>(() => f(createNotice)({ ...a, by: readNoticeBy() })),
  update: (a: { id: string; expectedUpdatedAt: string; title: string; body: string; roomKey: string }) =>
    run<{ notice: NoticeDetail }>(() => f(updateNotice)({ ...a, by: readNoticeBy() })),
  copy: (id: string) => run<{ id: string }>(() => f(copyNotice)(id, readNoticeBy())),
  archive: (id: string) => run<{ notice: NoticeDetail }>(() => f(archiveNotice)(id, readNoticeBy())),
  restore: (id: string) => run<{ notice: NoticeDetail }>(() => f(restoreNotice)(id, readNoticeBy())),
  remove: (a: { id: string; expectedUpdatedAt: string }) => run<{ photoWarning: string }>(() => f(deleteNotice)(a)),
  saveRule: (a: { noticeId: string; expectedRev: number; enabled: boolean; spec: NoticeRuleSpec }) =>
    run<{ rule: NoticeRuleView }>(() => f(saveNoticeRule)({ ...a, by: readNoticeBy() })),
  setRuleEnabled: (a: { noticeId: string; expectedRev: number; enabled: boolean }) =>
    run<{ rule: NoticeRuleView }>(() => f(setNoticeRuleEnabled)({ ...a, by: readNoticeBy() })),
  skipNext: (a: { noticeId: string; expectedNext: string }) => run<{ rule: NoticeRuleView }>(() => f(skipNextNotice)(a)),
  unskip: (noticeId: string) => run<{ rule: NoticeRuleView }>(() => f(unskipNotice)(noticeId)),
  preview: (id: string) => run<PreviewOk>(() => f(previewNotice)(id)),
  sendNow: (a: { noticeId: string; seenMessage: string; nonce: string; again?: boolean }) => 
    run<SendNowOk>(() => f(sendNoticeNow)({ ...a, by: readNoticeBy() })),
  sends: (noticeId: string) => run<{ rows: NoticeSendRow[] }>(() => f(listNoticeSends)(noticeId)),
  sendMessage: (sendId: string) => run<{ message: string }>(() => f(getNoticeSendMessage)(sendId)),
  retry: (sendId: string) => run<{ state: NoticeSendState }>(() => f(retryNoticeSend)({ sendId })),
  confirm: (a: { sendId: string; expectedSentAt: string | null }) => 
    run<{ state: NoticeSendState }>(() => f(confirmNoticeSend)({ ...a, by: readNoticeBy() })),
  // 담당 돌아가기(설계 docs/tasks/2026-12-17-duty-rotation.md) — 실패에 duty(지금 값)가 같이 올 수 있음(conflict·week_changed·duty_locked)
  getDuty: (noticeId: string) => run<{ duty: NoticeDutyView }>(() => f(getNoticeDuty)(noticeId)),
  saveDuty: (a: { noticeId: string; expectedRev: number | null; week: string; duty: DutyFields; enabled: boolean }) =>
    run<{ duty: NoticeDutyView }>(() => f(saveNoticeDuty)({ ...a, by: readNoticeBy() })),
  setDutyEnabled: (a: { noticeId: string; expectedRev: number; enabled: boolean }) =>
    run<{ duty: NoticeDutyView }>(() => f(setNoticeDutyEnabled)({ ...a, by: readNoticeBy() })),
};

/** 목록·상세 맨 위 띠에 쓸 실패 분류 */
export function failKind(code: string): 'no_table' | 'other' {
  return code === 'no_table' ? 'no_table' : 'other';
}

export const NO_TABLE_TEXT = '공지 표가 아직 없어요 — 순서표 43번 SQL 먼저';

// ── 한국 시각 글(UTC+9 고정, 로컬 Date 안 씀) ──
const KST_MS = 9 * 3600_000;
const p2 = (n: number) => String(n).padStart(2, '0');

export function kstYmd(ms: number): string {
  const t = new Date(ms + KST_MS);
  return `${t.getUTCFullYear()}-${p2(t.getUTCMonth() + 1)}-${p2(t.getUTCDate())}`;
}
export function kstHm(ms: number): string {
  const t = new Date(ms + KST_MS);
  return `${p2(t.getUTCHours())}:${p2(t.getUTCMinutes())}`;
}
/** 'M/D HH:MM' */
export function fmtKst(iso: string | number | null | undefined): string {
  if (iso === null || iso === undefined || iso === '') return '';
  const ms = typeof iso === 'number' ? iso : Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const t = new Date(ms + KST_MS);
  return `${t.getUTCMonth() + 1}/${t.getUTCDate()} ${kstHm(ms)}`;
}
/** 'YYYY-MM-DD' → 그 날 요일 비트(월=1 … 일=64) */
export function dayBitOfYmd(ymd: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return 0;
  const dow = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  return 1 << ((dow + 6) % 7);
}

// ── 보낸 기록 상태 칩 ──
export const STATE_LABEL: Record<NoticeSendState, string> = {
  sent: '보냄',
  pending: '대기',
  failed: '실패',
  uncertain: '모름',
  skipped: '건너뜀',
  missed: '놓침',
};
export const STATE_CLASS: Record<NoticeSendState, string> = {
  sent: 'is-sent',
  pending: 'is-pending',
  failed: 'is-fail',
  uncertain: 'is-unsure',
  skipped: 'is-skip',
  missed: 'is-miss',
};

/** 복사 — 안 되는 기기(아이폰 홈 화면 앱 등)는 false(부르는 쪽이 글 칸을 보여 줌) */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function charLen(s: string): number {
  return [...s].length;
}
