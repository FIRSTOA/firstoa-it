'use server';

/**
 * AI 구독 결제 › 예상 — 저장된 설명 읽기·[다시 쓰기]. async 함수만 export('use server'). 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §5 · §7-4 ②.
 * 입출력 모양은 lib/aiSubscription/outlookTypes.ts, DB 는 outlookStore.ts 만, 만들기는 outlookRun.ts 한 길.
 * - 첫 줄 requireUser()(로그인이 'on' 이면 로그인한 사람만 — 그 throw 는 잡지 않음) + 같은 사이트 요청만. revalidatePath 없음.
 * - 예상 **숫자**는 화면이 forecast.buildForecast 로 바로 계산 — 이 액션이 실패해도(표 없음 등) 숫자는 보여 줄 것.
 * - [다시 쓰기]는 AI 를 부름(요금) — 하루(한국 날짜) AI_OUTLOOK_MAX_TRIES 번까지 서버가 막음.
 * - AI 답을 최대 40초 기다림 → 이 액션을 부르는 page 의 maxDuration 은 60 이상이어야 함.
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부('on' 이면 저절로).
 */
import { headers } from 'next/headers';
import { AI_OUTLOOK_MAX_TRIES } from '@/lib/aiSubscription/outlookConfig';
import { runOutlook } from '@/lib/aiSubscription/outlookRun';
import { listOutlookMoves, readLatestOutlook } from '@/lib/aiSubscription/outlookStore';
import type { AiOutlookLoadResult, AiOutlookRewriteResult } from '@/lib/aiSubscription/outlookTypes';
import { isAiMissingTable } from '@/lib/aiSubscription/store';
import type { AiActionFail } from '@/lib/aiSubscription/types';
import { requireUser } from '@/lib/auth/session';
import { kstTodayYmd } from '@/lib/contracts/renewal';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

const TEXT = {
  denied: '이 앱 화면에서만 할 수 있어요.',
  no_table: '설명 글을 저장할 표가 아직 없어요 — 순서표 54번 SQL 먼저 실행해 주세요. 예상 금액은 그대로 볼 수 있어요.',
  limit: '오늘은 설명을 더 다시 쓸 수 없어요 — 내일 다시 쓸 수 있어요.',
  busy: '지금 설명을 쓰고 있어요 — 1분쯤 뒤에 다시 읽어 주세요.',
  no_rows: '최근 결제 기록이 없어서 예상을 만들지 못했어요.',
  no_fx: '달러 환율을 못 읽어서 예상을 만들지 못했어요 — 조금 뒤 다시 해 보거나 환율을 직접 적어 주세요.',
  error: '처리하지 못했어요 — 잠시 뒤 다시 해 주세요.',
} as const;

const fail = (code: keyof typeof TEXT, as: string = code): AiActionFail => ({ ok: false, code: as, error: TEXT[code] });

async function refused(): Promise<AiActionFail | null> {
  if (!isSameSiteRequest(await headers())) return fail('denied');
  return isSupabaseConfigured() ? null : fail('error');
}

/** 저장된 최신 설명 + 최근 31일 움직임. 아무것도 안 만듦 */
export async function loadAiOutlook(): Promise<AiOutlookLoadResult> {
  await requireUser();
  const no = await refused();
  if (no) return no;
  try {
    const today = kstTodayYmd();
    const [latest, moves] = await Promise.all([readLatestOutlook(today), listOutlookMoves(today)]);
    return { ok: true, today, latest, moves, canRewrite: latest?.day !== today || latest.tries < AI_OUTLOOK_MAX_TRIES };
  } catch (err) {
    return fail(isAiMissingTable(err) ? 'no_table' : 'error');
  }
}

/** [다시 쓰기] — 오늘 줄이 없으면 새로 만듦 */
export async function rewriteAiOutlook(): Promise<AiOutlookRewriteResult> {
  await requireUser();
  const no = await refused();
  if (no) return no;
  const r = await runOutlook('manual');
  if (r.code === 'ok') return { ok: true, row: r.row, fellBack: r.fellBack };
  if (r.code === 'no_rows' || r.code === 'no_fx') return fail(r.code, 'blocked');
  return fail(r.code === 'exists' ? 'busy' : r.code);
}
