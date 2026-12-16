import 'server-only';

/**
 * AI 구독 결제 — 글을 읽은 것 → 판정 → 저장(묶음 → 영수증 → 묶음 마무리). **사람 붙여넣기와 자동 받기가 같이 쓰는 한 길**.
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §2 · §4-1. 원래 app/ai-subscription/actions.ts 안에 있던 것을 옮김(순서·글자 그대로).
 * - 여기는 로그인·같은 사이트 확인을 안 함 — 부르는 액션이. 오류는 던지거나(판정) 어디서 멈췄는지와 같이 돌려줌(저장).
 * - 로그 없음(부르는 쪽이 code·건수만). 글 원문은 받지 않음.
 */
import { createHash } from 'node:crypto';
import { assignDedupKeys, batchCounts, canonicalBatchText, judgeRows, lookupPlan, type AiSavePlan } from './dedup';
import { applyUpdatePlan, finishBatch, insertBatch, insertReceipts, lookupExisting } from './store';
import type { AiMailbox, AiParsedBatch, AiPreviewCounts, AiPreviewRow } from './types';
import { senderOk } from './vendors';

/** 정리한 내용의 지문(sha256) — "이미 올린 묶음" 안내와 미리보기 ↔ 저장 대조용 */
export const fingerprintOf = (b: AiParsedBatch) => createHash('sha256').update(canonicalBatchText(b), 'utf8').digest('hex');

/** 글을 읽은 것 → 판정한 줄들(이미 있는 줄은 세 갈래를 다 읽음 — 하나라도 실패하면 throw) */
export async function judgeImport(parsed: AiParsedBatch): Promise<AiPreviewRow[]> {
  const keyed = assignDedupKeys(parsed.rows);
  return markSenders(judgeRows(keyed, await lookupExisting(lookupPlan(keyed))));
}

/**
 * 보낸 곳이 그 서비스의 주소가 아니면 확인 필요(sender_mismatch) — 서비스 이름만 맞으면 아무 표시 없이 '새로'로 보던 구멍.
 * 보낸 곳을 모르는 줄(ChatGPT 결제 화면)·모르는 서비스(unknown_vendor 가 이미 알림)·같음·못 읽음은 그대로. ☑ 는 안 끔.
 */
export function markSenders(rows: readonly AiPreviewRow[]): AiPreviewRow[] {
  return rows.map((r) => {
    const x = r.receipt;
    if (!x || !x.vendorKey || !x.fromDomain || r.verdict === 'same' || r.verdict === 'unreadable' || senderOk(x.vendorKey, x.fromDomain)) return r;
    return { ...r, verdict: r.verdict === 'new' ? 'check' : r.verdict, reasons: [...r.reasons, 'sender_mismatch'] };
  });
}

export type IntakeInput = {
  fingerprint: string;
  mailboxes: AiMailbox[];
  period: { from: string | null; to: string | null };
  collectedAt: string | null;
  asideSession: string;
  /** 판정 숫자(저장 전) */
  preview: AiPreviewCounts;
  plan: Pick<AiSavePlan, 'inserts' | 'updates'>;
  /** 어사이드가 끝까지 못 한 답 — 묶음을 "모았음"으로 안 셈 */
  incomplete: boolean;
  by: string;
};

/** 실패하면 어디서 멈췄는지 — start 묶음 줄도 못 넣음(아무것도 안 들어감) · rows 영수증을 넣다가 · finish 영수증은 다 넣었는데 묶음 마무리만 */
export type IntakeResult =
  | { ok: true; batchId: string; inserted: number; updated: number; conflicted: number }
  | { ok: false; stage: 'start' | 'rows' | 'finish'; err: unknown; batchId: string | null; inserted: number; updated: number };

/**
 * 저장 — 묶음 줄을 **먼저** 넣되 "끝까지 못 함"(incomplete 1)으로, 영수증을 다 넣은 뒤에야 진짜 숫자로 고침.
 * 중간에 멈추면 그 묶음은 "모았음"으로 안 세어져 "지난달 아직 안 모음" 알림이 꺼지지 않음. 넣을 줄이 0개여도 묶음은 남김.
 */
export async function storeIntake(input: IntakeInput): Promise<IntakeResult> {
  const { preview, plan, by } = input;
  let batchId: string | null = null;
  let inserted = 0;
  let updated = 0;
  let conflicted = 0;
  const stop = (stage: 'start' | 'rows' | 'finish', err: unknown): IntakeResult => ({ ok: false, stage, err, batchId, inserted, updated });
  try {
    batchId = await insertBatch({
      fingerprint: input.fingerprint,
      mailboxes: input.mailboxes,
      periodFrom: input.period.from,
      periodTo: input.period.to,
      collectedAt: input.collectedAt,
      asideSession: input.asideSession,
      counts: batchCounts(preview, { inserted: 0, updated: 0 }, true),
      by,
    });
  } catch (err) {
    return stop('start', err);
  }
  try {
    inserted = await insertReceipts(plan.inserts, batchId, by);
    for (const one of plan.updates) {
      if (await applyUpdatePlan(one)) updated++;
      else conflicted++;
    }
  } catch (err) {
    return stop('rows', err);
  }
  try {
    await finishBatch(batchId, batchCounts(preview, { inserted, updated }, input.incomplete));
  } catch (err) {
    return stop('finish', err);
  }
  return { ok: true, batchId, inserted, updated, conflicted };
}
