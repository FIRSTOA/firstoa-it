import { NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { confirmPickable } from '@/lib/withdrawal/confirmLines';
import { cleanConfirmLookupRequest } from '@/lib/withdrawal/confirmMatch';
import {
  earlierReportsByConfirm,
  findReturnConfirms,
  importFreshness,
  listPendingReturnConfirms,
  listReturnConfirms,
  readReturnConfirmsByIds,
  type ConfirmReadStats,
} from '@/lib/withdrawal/confirmSource';
import { listUnreportedReturnConfirms } from '@/lib/withdrawal/confirmTodo';
import { kstToday, reportDateLabel } from '@/lib/withdrawal/message';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { computeReturnProgress, earlierMissingLines, type ReturnDone } from '@/lib/withdrawal/returnProgress';
import type { ConfirmEarlierLine, ConfirmEarlierMissing, ConfirmLookupResult, ReturnConfirmView } from '@/lib/withdrawal/types';
import { WITHDRAWAL_TODO_PAST_DAYS } from '@/lib/withdrawal/config';
import { requireApiUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const NO_STORE = { 'Cache-Control': 'no-store' };

function reply(body: ConfirmLookupResult, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

/** '2026-11-30'~'2026-12-02' → '11/30(월)~12/2(수)' */
const rangeLabel = (r: { from: string; to: string }) => `${reportDateLabel(r.from)}~${reportDateLabel(r.to)}`;

/**
 * 반출 보고 — 영업 철수·교체 확인서 고르기·찾기(설계 docs/tasks/2026-12-01-withdrawal-pull-confirm.md §6-1·P1~P4·P7·P16·P20).
 * 본문 ConfirmLookupRequest({mode:'day',date} | {mode:'find',assetId?,serial?,seq?,text?} | {mode:'ids',ids} | {mode:'open'}) → ConfirmLookupResult.
 * - 같은 사이트 요청만(isSameSiteRequest). 읽기만(우리 DB ①③⑤ + 반출 표) — 쓰기 없음, 영업 서버 안 부름.
 * - 응답 = lib/withdrawal/types.ts ReturnConfirmView 칸만 — 연락처(contacts·custRequester·siteManager)·임대료(rent)·주소 없음.
 * - 못 읽음은 state 'error'(none 아님 — P20). 이전 보고를 못 읽으면 earlier [] + earlierError(잠금을 못 셈).
 * - (2026-12-01 확인서 그림 R9·R10 ⓐ) found 에 progress(확인서 id → 📥 반출 끝/일부, 시험 아닌 보고만) — earlier 를 읽는 같은 요청의 결과로 계산(추가 요청 0).
 * - (2026-12-03) mode 'open' = 아직 다 안 들어온 확인서(기간 없음 — listPendingReturnConfirms 후보 → 같은 요청의 progress 로 'partial' 만 남김).
 *   found 에 earlierMissing(시험 아닌 보고에 적힌 안 들어온 이유 — 체크표 흐린 표시만)도 같이(earlier 를 읽는 같은 결과로, 추가 요청 0).
 * - 로그는 code 와 읽은 양(장 수·바이트 — 값 없음)만. 서버 쪽 반복 읽기 없음.
 */
export async function POST(req: Request) {
  const gate = await requireApiUser();
  if (!gate.ok) return gate.response;
  if (!isSameSiteRequest(req.headers)) return reply({ state: 'error', error: '이 앱 화면에서만 찾을 수 있어요.' }, 403);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return reply({ state: 'input', message: '찾을 내용이 비어 있어요.' }, 400);
  }
  if (!isSupabaseConfigured()) return reply({ state: 'error', error: 'Supabase 설정이 없어 영업 확인서를 찾을 수 없어요.' });

  const today = kstToday();
  const clean = cleanConfirmLookupRequest(body, today);
  if (!clean.ok) return reply({ state: 'input', message: clean.message });
  const req2 = clean.req;

  const freshP = importFreshness();
  let confirms: ReturnConfirmView[];
  let omitted = 0;
  let missingIds: string[] | undefined;
  let stats: ConfirmReadStats;
  let openColumnsMissing = false;
  try {
    if (req2.mode === 'open') {
      const r = await listPendingReturnConfirms();
      ({ confirms, omitted, stats } = r);
      openColumnsMissing = r.columnsMissing;
    } else if (req2.mode === 'unreported') {
      const r = await listUnreportedReturnConfirms(clean.range!);
      ({ confirms, omitted, stats } = r);
      openColumnsMissing = r.columnsMissing;
    } else if (req2.mode === 'day') {
      const r = await listReturnConfirms(clean.range!, today);
      ({ confirms, omitted, stats } = r);
    } else if (req2.mode === 'find') {
      const r = await findReturnConfirms(clean.query!, clean.range!, today);
      ({ confirms, omitted, stats } = r);
    } else {
      const r = await readReturnConfirmsByIds(req2.ids);
      // 고르기에 쓸 수 없는 확인서(IT 줄 0)도 "못 찾음"으로 — 지운 확인서는 salesDeleted 로 그대로(흐리게)
      const usable = r.confirms.filter((c) => confirmPickable(c));
      missingIds = [...r.missingIds, ...r.confirms.filter((c) => !confirmPickable(c)).map((c) => c.id)];
      confirms = usable;
      stats = r.stats;
    }
  } catch (err) {
    console.warn('[withdrawal] 확인서 찾기 중단', (err as { code?: string } | null)?.code ?? 'unknown');
    return reply({ state: 'error', error: '영업 확인서를 못 읽었어요 — 잠시 뒤 다시 찾아 주세요.', fresh: await freshP });
  }
  const fresh = await freshP;
  const common = {
    fresh,
    ...(clean.range ? { range: clean.range } : {}),
  };

  let earlier: ConfirmEarlierLine[] = [];
  let earlierMissing: ConfirmEarlierMissing[] = [];
  let earlierError: string | undefined;
  let confirmColumnsMissing = openColumnsMissing;
  let progress: Record<string, ReturnDone> = {};
  const noLineReports: NonNullable<Extract<ConfirmLookupResult, { state: 'found' }>['noLineReports']> = {};
  if (confirms.length) {
    try {
      const e = await earlierReportsByConfirm(confirms.map((c) => c.id));
      earlier = e.lines;
      confirmColumnsMissing = confirmColumnsMissing || e.columnsMissing;
      // 반출 진행(R9) — 지금 확인서 줄(응답과 같은 것)에 시험 아닌 보고를 맞춤. 쓰기·추가 읽기 없음
      progress = computeReturnProgress(
        confirms.map((c) => ({ id: c.id, lines: c.lines })),
        e.progressReports,
      );
      earlierMissing = earlierMissingLines(e.progressReports);
      // 아직 다 안 들어온 확인서: 후보 중 지금 줄로 다시 셌을 때 정말 남은 것(일부)만 — 그 사이 다 들어온 것은 뺌
      if (req2.mode === 'open') confirms = confirms.filter((c) => progress[c.id]?.state === 'partial');
      // (2026-12-18) 보고 안 쓴 확인서: 읽는 사이 보고가 생긴 것은 뺌 — progress 는 줄 0 확인서를 안 담으므로 보고 목록(confirmIds)으로 직접 봄
      if (req2.mode === 'unreported') {
        const reported = new Set(e.progressReports.flatMap((r) => r.confirmIds));
        confirms = confirms.filter((c) => !reported.has(c.id));
      }
      // (2026-12-18) 줄 0 확인서가 이미 든 보고 — 가장 늦게 저장된 보고(progressReports 는 저장 순서), 고르기 카드 표시만
      for (const c of confirms) {
        if (c.lines.length > 0) continue;
        const mine = e.progressReports.filter((r) => r.confirmIds.includes(c.id));
        if (mine.length) noLineReports[c.id] = { reportId: mine[mine.length - 1].id, reportDate: mine[mine.length - 1].reportDate, reports: mine.length };
      }
    } catch {
      earlierError = '이미 보낸 반출 보고를 못 읽어서 "이미 들어옴" 잠금을 못 셌어요 — 잠시 뒤 다시 불러 주세요.';
    }
  }

  let body2: ConfirmLookupResult;
  if (!confirms.length) {
    const message =
      req2.mode === 'day'
        ? `${rangeLabel(clean.range!)} 철수·교체 확인서가 없어요 — 영업 확인서 메뉴의 '철수·이전·판매'도 비어 있으면 영업 쪽 확인이 필요해요.`
        : req2.mode === 'find'
          ? `이 번호·글이 든 철수·교체 확인서가 없어요(${rangeLabel(clean.range!)}).`
          : req2.mode === 'open'
            ? '아직 다 안 들어온 확인서가 없어요.'
            : req2.mode === 'unreported'
              ? `지난 ${WITHDRAWAL_TODO_PAST_DAYS}일 안에 반출 보고를 안 쓴 철수·교체 확인서가 없어요.`
              : '고른 확인서를 찾지 못했어요(없어졌거나 반출 보고 대상 기기가 없어요).';
    body2 = {
      state: 'none',
      message,
      ...(missingIds?.length ? { missingIds } : {}),
      ...common,
      ...(confirmColumnsMissing ? { confirmColumnsMissing: true as const } : {}),
    };
  } else {
    body2 = {
      state: 'found',
      confirms,
      earlier,
      ...(earlierError ? { earlierError } : {}),
      ...(missingIds?.length ? { missingIds } : {}),
      ...(omitted ? { omitted } : {}),
      ...(Object.keys(progress).length ? { progress } : {}),
      ...(Object.keys(noLineReports).length ? { noLineReports } : {}),
      ...(earlierMissing.length ? { earlierMissing: earlierMissing.filter((m) => confirms.some((c) => c.id === m.confirmId)) } : {}),
      ...common,
      ...(confirmColumnsMissing ? { confirmColumnsMissing: true as const } : {}),
    };
  }
  // 읽은 양(전송량 확인용 — 값 없음): ① 읽은 장 수·2차(doc) 장 수·받은 KB → 응답 장 수·KB
  const outBytes = Buffer.byteLength(JSON.stringify(body2), 'utf8');
  console.info(
    `[withdrawal] 확인서 ${req2.mode}${stats.prefilter ? `(거르기 ${stats.prefilter})` : ''} — ① ${stats.rows}장(+기기 표 ${stats.docRows}) ` +
      `${(stats.bytes / 1024).toFixed(1)}KB → 응답 ${confirms.length}장 ${(outBytes / 1024).toFixed(1)}KB`,
  );
  return reply(body2);
}
