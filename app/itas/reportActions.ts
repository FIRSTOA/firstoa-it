'use server';

/**
 * ITAS 처리 보고 카톡 액션 — async 함수만 export('use server', 상수·타입은 lib/itas/report*). 설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md
 * N25~N36 · §5-5 + 검사실 구현 전 조건 K12~K20.
 * - 로그인 전이라 누구나 부를 수 있음 → 전부 같은 사이트 요청만(isSameSiteRequest), 화면 값을 믿지 않음:
 *   글은 서버가 DB(접수·저장된 처리 줄·사진 폴더)로 다시 만들고(K5), 화면이 본 글(seenMessage)은 **비교에만** 씀(N26).
 * - 카톡은 [📨 카톡 보내기] 단추로만(QA4) — 요청 안에서 lib/itas/reportStore.ts deliverItasReportKakao 한 길(after() 아님 — K11, 자동 재시도 0).
 * - 스위치(ITAS_REPORT_KAKAO_ENABLED)가 꺼져 있으면 보내기·다시 보내기 거절(보고 줄·outbox 0 — K6), 미리 보기·목록·[확인함]은 됨(K19).
 * - **revalidatePath 를 부르지 않음**(돌려준 값으로 화면이 갱신). 로그·오류 문구엔 code 만(글·방 이름·업체명 없음 — K8).
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부(N36).
 */
import { headers } from 'next/headers';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isItasMissingTableError } from '@/lib/itas/photoStore';
import { ITAS_REPORT_KAKAO_ENABLED, ITAS_REPORT_KAKAO_ROOM, ITAS_REPORT_MAX_PER_TICKET, ITAS_REPORT_SEEN_MAX } from '@/lib/itas/reportConfig';
import { buildItasReportDraft } from '@/lib/itas/reportDraft';
import {
  cleanReportBy,
  itasReportBlock,
  nextItasReportSeq,
  type ItasKakaoDelivery,
  type ItasReportActionOk,
  type ItasReportChanged,
  type ItasReportConfirmOk,
  type ItasReportFail,
  type ItasReportFailCode,
  type ItasReportListOk,
  type ItasReportPreviewOk,
  type ItasReportSendOk,
  type ItasReportView,
} from '@/lib/itas/reportMessage';
import {
  confirmItasReportKakaoManually,
  deliverItasReportKakao,
  readItasReport,
  readItasReports,
  upsertItasReportForSend,
} from '@/lib/itas/reportStore';
import { isSameSiteRequest, parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { requireUser } from '@/lib/auth/session';

const TEXT: Record<ItasReportFailCode, string> = {
  off: '카톡 보내기는 준비 중이에요 — 📋 글 복사로 카톡방에 붙여 주세요.',
  no_table: '처리 보고 표가 아직 없어요 — 순서표 40번 SQL 먼저 실행해 주세요.',
  not_found: '접수나 보고를 찾지 못했어요 — 화면을 새로 고쳐 주세요.',
  merged: '같은 접수로 합쳐졌어요 — 남은 접수에서 다시 열어 주세요.',
  no_work: '처리 칸을 먼저 열고 저장해 주세요.',
  no_name: '이름을 먼저 적어 주세요(20자까지).',
  empty: '처리내용이나 사진이 있어야 보내요.',
  uncertain_open: '앞 보고가 갔는지 몰라요 — 카톡방을 보고 [확인함]을 먼저 눌러 주세요.',
  same: '이미 보낸 글과 같아요 — 바뀐 게 없어 보내지 않았어요.',
  busy: '다른 사람이 방금 보냈어요 — 보고 목록을 다시 열어 확인해 주세요.',
  too_many: `한 접수에 카톡 보고는 ${ITAS_REPORT_MAX_PER_TICKET}번까지예요.`,
  db_error: '처리 보고를 다루지 못했어요 — 잠시 뒤 다시 해 주세요.',
  denied: '이 앱 화면에서만 할 수 있어요.',
  invalid: '번호나 입력 모양이 이상해요 — 화면을 새로 고쳐 주세요.',
};

function fail(code: ItasReportFailCode, extra: { redirectTo?: string; error?: string } = {}): ItasReportFail {
  return { ok: false, code, error: extra.error ?? TEXT[code], ...(extra.redirectTo ? { redirectTo: extra.redirectTo } : {}) };
}

/** lib 가 던진 오류 → 표 없음 / 입력 모양 / 그 밖(code 로그 — 행 값 없음) */
function failFrom(err: unknown, what: string): ItasReportFail {
  if (isItasMissingTableError(err)) return fail('no_table');
  const code = String((err as { code?: unknown } | null)?.code ?? 'exception').slice(0, 12);
  console.warn(`[itas-report] ${what}`, code);
  if (code === 'bad_input') return fail('invalid');
  return fail('db_error', { error: `처리 보고를 다루지 못했어요(오류 ${code}) — 잠시 뒤 다시 해 주세요.` });
}

type ReqHeaders = Awaited<ReturnType<typeof headers>>;

async function guard(): Promise<{ h: ReqHeaders } | { fail: ItasReportFail }> {
  const h = await headers();
  if (!isSameSiteRequest(h)) return { fail: fail('denied') };
  if (!isSupabaseConfigured()) return { fail: fail('db_error', { error: 'Supabase 설정이 없어 처리 보고를 쓸 수 없어요.' }) };
  return { h };
}

/** 앨범 링크 앞부분 — NEXT_PUBLIC_SITE_URL → x-forwarded-host(입고 siteOrigin 과 같은 꼴 — 비공개 사본). 모양이 이상하면 '' */
function siteOrigin(h: ReqHeaders): string {
  const env = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim();
  if (/^https?:\/\/[a-z0-9.-]+(?::\d{1,5})?\/*$/i.test(env)) return env.replace(/\/+$/, '');
  const host = (h.get('x-forwarded-host') || h.get('host') || '').split(',')[0].trim();
  if (!/^[a-z0-9.-]+(?::\d{1,5})?$/i.test(host)) return '';
  const proto = (h.get('x-forwarded-proto') || 'https').split(',')[0].trim().toLowerCase() === 'http' ? 'http' : 'https';
  return `${proto}://${host}`;
}

const DRAFT_FAIL = (code: 'not_found' | 'merged' | 'no_work' | 'empty' | 'no_table' | 'db_error', redirectTo?: string) =>
  fail(code, redirectTo ? { redirectTo } : {});

/** 보고 한 줄 + 접수 id → 화면 모양(접수 id 는 안 돌려줌) */
function viewOf(r: ItasReportView & { ticketId: string }): ItasReportView {
  return {
    id: r.id,
    seq: r.seq,
    sentAt: r.sentAt,
    state: r.state,
    kakaoError: r.kakaoError,
    before: r.before,
    after: r.after,
    author: r.author,
    createdAt: r.createdAt,
    message: r.message,
  };
}

/** 넣은 뒤 줄을 다시 읽어 돌려줌 — 못 읽으면 결과만으로 만든 모양 */
async function reportAfter(reportId: string, fallback: Omit<ItasReportView, 'state'>, d: ItasKakaoDelivery): Promise<ItasReportView> {
  try {
    const fresh = await readItasReport(reportId);
    if (fresh) return viewOf(fresh);
  } catch {
    // 아래로 — 줄을 다시 못 읽어도 카톡 결과는 알려 줌(로그는 readItasReport 가 code 로 남김)
  }
  const state = d.kakao === 'sent' || d.kakao === 'already' ? 'sent' : d.kakao === 'uncertain' ? 'uncertain' : 'failed';
  return { ...fallback, state };
}

/**
 * 미리 보기(N25) — 서버가 저장된 값으로 만든 글 + 방 이름 + 막는 이유. 쓰기 0.
 * 번째 = nextItasReportSeq(안 간 줄이 있으면 그 seq, 없으면 마지막 + 1) — 보내기와 같은 규칙이라 글 머리가 같음(K12).
 */
export async function previewItasReport(ticketId: string): Promise<ItasReportPreviewOk | ItasReportFail> {
  await requireUser();
  const g = await guard();
  if ('fail' in g) return g.fail;
  const tid = parseUuid(ticketId);
  if (!tid) return fail('invalid');
  try {
    const rows = await readItasReports(tid);
    const seqRows = rows.map((r) => ({ seq: r.seq, sentAt: r.sentAt, kakaoError: r.kakaoError, message: r.message }));
    const nextSeq = nextItasReportSeq(seqRows);
    const lastSentAt = rows.filter((r) => r.sentAt).sort((a, b) => b.seq - a.seq)[0]?.sentAt ?? null;
    const base = { room: ITAS_REPORT_KAKAO_ROOM, enabled: ITAS_REPORT_KAKAO_ENABLED, nextSeq, lastSentAt };
    const draft = await buildItasReportDraft(tid, siteOrigin(g.h), nextSeq);
    if (!draft.ok) {
      if (draft.code === 'empty') return { ok: true, message: '', before: 0, after: 0, block: 'empty', ...base };
      return DRAFT_FAIL(draft.code, draft.redirectTo);
    }
    return {
      ok: true,
      message: draft.message,
      before: draft.before,
      after: draft.after,
      block: itasReportBlock(seqRows, draft.message),
      ...base,
    };
  } catch (err) {
    return failFrom(err, '미리 보기 실패');
  }
}

/**
 * 보내기(§5-5 순서): 같은 사이트 → 스위치(꺼짐 = off, 줄·outbox 0) → 이름 1~20자 → 지금 보고들 → 번째 → 서버가 글 →
 * seenMessage 와 글자까지 다르면 changed(새 글 돌려줌 — 보내는 글은 늘 서버 글) → upsertItasReportForSend(N29 ⓐ~ⓓ, 차지 전 막기 — K19)
 * → deliverItasReportKakao(한 길) → 그 줄 다시 읽어 돌려줌.
 */
export async function sendItasReport(input: {
  ticketId: string;
  by: string;
  seenMessage: string;
}): Promise<ItasReportSendOk | ItasReportChanged | ItasReportFail> {
  await requireUser();
  const g = await guard();
  if ('fail' in g) return g.fail;
  if (!ITAS_REPORT_KAKAO_ENABLED) return fail('off');
  const by = cleanReportBy(input?.by);
  if (!by) return fail('no_name');
  const tid = parseUuid(input?.ticketId);
  if (!tid) return fail('invalid');
  const seen = input?.seenMessage;
  if (typeof seen !== 'string' || !seen || Array.from(seen).length > ITAS_REPORT_SEEN_MAX) return fail('invalid');

  try {
    const rows = await readItasReports(tid);
    const seq = nextItasReportSeq(rows.map((r) => ({ seq: r.seq, sentAt: r.sentAt })));
    const draft = await buildItasReportDraft(tid, siteOrigin(g.h), seq);
    if (!draft.ok) return DRAFT_FAIL(draft.code, draft.redirectTo);
    if (draft.message !== seen) {
      return { ok: false, code: 'changed', message: draft.message, error: '그 사이 내용이 바뀌었어요 — 확인하고 다시 눌러 주세요.' };
    }

    const up = await upsertItasReportForSend({
      ticketId: tid,
      seq,
      message: draft.message,
      photoPaths: draft.photoPaths,
      before: draft.before,
      after: draft.after,
      workUpdatedAt: draft.workUpdatedAt,
      author: by,
    });
    if (!up.ok) return fail(up.code);

    let delivery: ItasKakaoDelivery;
    try {
      delivery = await deliverItasReportKakao(up.id, up.claim ?? undefined);
    } catch (err) {
      console.warn('[itas-report] 카톡 넣기 중단', String((err as { code?: unknown } | null)?.code ?? 'unknown').slice(0, 12));
      delivery = { kakao: 'not_started', code: 'read_failed' };
    }
    const report = await reportAfter(
      up.id,
      { id: up.id, seq, sentAt: up.claim?.sentAt ?? null, kakaoError: '', before: draft.before, after: draft.after, author: by, createdAt: '', message: draft.message },
      delivery,
    );
    return { ok: true, report, delivery };
  } catch (err) {
    return failFrom(err, '보내기 실패');
  }
}

/**
 * 🔁 다시 보내기(N30) — **실패(failed·pending) 줄만, 저장된 글 그대로**(다시 만들지 않음). 스위치 꺼짐이면 거절(K19).
 * 이미 보낸 줄은 outbox 없이 지금 상태(already), 모름 줄은 거절([확인함]으로만 — outbox 0).
 */
export async function retryItasReportKakao(input: { reportId: string; by: string }): Promise<ItasReportActionOk | ItasReportFail> {
  await requireUser();
  const g = await guard();
  if ('fail' in g) return g.fail;
  if (!ITAS_REPORT_KAKAO_ENABLED) return fail('off');
  if (!cleanReportBy(input?.by)) return fail('no_name');
  const rid = parseUuid(input?.reportId);
  if (!rid) return fail('invalid');
  try {
    const cur = await readItasReport(rid);
    if (!cur) return fail('not_found');
    const view = viewOf(cur);
    if (cur.state === 'sent') return { ok: true, report: view, delivery: { kakao: 'already' } };
    if (cur.state === 'uncertain') return fail('uncertain_open');
    let delivery: ItasKakaoDelivery;
    try {
      delivery = await deliverItasReportKakao(rid);
    } catch (err) {
      console.warn('[itas-report] 다시 보내기 중단', String((err as { code?: unknown } | null)?.code ?? 'unknown').slice(0, 12));
      delivery = { kakao: 'not_started', code: 'read_failed' };
    }
    return { ok: true, report: await reportAfter(rid, view, delivery), delivery };
  } catch (err) {
    return failFrom(err, '다시 보내기 실패');
  }
}

/**
 * [확인함] — 사람이 카톡방을 본 뒤(outbox 안 부름). 스위치와 상관없이 됨(K19).
 * - 모름(uncertain): expectedSentAt = 화면이 본 report.sentAt 그대로 → 모름 표시만 지움
 * - 실패(failed·pending)인데 📋 글 복사로 직접 보냄: expectedSentAt = null → '보냄'으로(이후 🔁 막힘)
 */
export async function confirmItasReportKakao(input: {
  reportId: string;
  expectedSentAt: string | null;
  by: string;
}): Promise<ItasReportConfirmOk | ItasReportFail> {
  await requireUser();
  const g = await guard();
  if ('fail' in g) return g.fail;
  const by = cleanReportBy(input?.by);
  if (!by) return fail('no_name');
  const rid = parseUuid(input?.reportId);
  if (!rid) return fail('invalid');
  const exp = input?.expectedSentAt ?? null;
  if (exp !== null && (typeof exp !== 'string' || !exp || exp.length > 64)) return fail('invalid');
  try {
    const changed = await confirmItasReportKakaoManually(rid, exp, by);
    const cur = await readItasReport(rid);
    if (!cur) return fail('not_found');
    if (!changed) return fail('busy', { error: '그 사이 카톡 상태가 바뀌었어요 — 보고 목록을 다시 열어 확인해 주세요.' });
    return { ok: true, report: viewOf(cur) };
  } catch (err) {
    return failFrom(err, '확인함 실패');
  }
}

/** 접수의 보고 목록(seq 내림, 20줄 이하 — 글 포함, 연락처 없음). 상자를 열 때 1번 + 보낸 뒤만(자동 새로 고침 없음) */
export async function listItasReports(ticketId: string): Promise<ItasReportListOk | ItasReportFail> {
  await requireUser();
  const g = await guard();
  if ('fail' in g) return g.fail;
  const tid = parseUuid(ticketId);
  if (!tid) return fail('invalid');
  try {
    return { ok: true, reports: await readItasReports(tid) };
  } catch (err) {
    return failFrom(err, '보고 목록 실패');
  }
}
