import 'server-only';

/**
 * 반출 보고 사진 읽기(OCR)의 하루·보고당 한도 + 판독 한 길(설계 docs/tasks/2026-12-02-withdrawal-photo-autofill.md L13·L14·§3-1·§5-1).
 * 올리면서 읽기(app/api/withdrawal/photo)와 다시 읽기(app/api/withdrawal/ocr)가 **이 함수 하나**(readWithdrawalPhoto)를 씀.
 *
 * - 부르기 전에 it_ocr_usage 에 한 줄 {feature:'withdrawal', ref:<보고 id>} (id 는 DB 가 매김 — 보내지 말 것, 428C9)
 *   → 오늘(한국 0시~) 줄 수 > OCR_DAILY_LIMIT(환경값, 기본 300) 또는 그 보고 줄 수 > 보고당 상한이면 안 읽음(limit).
 * - 키 없음·표 없음·표 오류 = off(읽지 않음 — 부르는 쪽은 사진 저장을 성공으로 둠). 건수는 count head(행을 안 가져옴).
 * - 끝나면 그 줄 ok 를 true/false 로(실패해도 무시). 기존 OCR(판매·실재고·입고·간단 등록·글 붙여넣기)은 이 파일을 안 씀.
 * - 로그·응답에 Supabase details·Anthropic 응답 글·읽은 번호 없음 — code·HTTP 상태·글자 수만.
 */
import { extractWithdrawalLabels, isOcrConfigured } from '@/lib/ocr';
import { createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { WITHDRAWAL_OCR_PER_REPORT_MAX } from '@/lib/withdrawal/config';
import type { PhotoReadResult } from '@/lib/withdrawal/types';

const TABLE = 'it_ocr_usage';
const DEFAULT_DAILY_LIMIT = 300;

const MSG_OFF = '사진 글자 읽기를 지금 쓸 수 없어요 — 손으로 적어 주세요.';
const MSG_DAY = '오늘 사진 읽기 한도를 넘었어요 — 손으로 적어 주세요(내일 다시 돼요).';
const MSG_REPORT = '이 보고에서 사진을 읽을 수 있는 횟수를 다 썼어요 — 손으로 적어 주세요.';
const MSG_ERROR = '글자를 못 읽었어요 — 다시 읽기를 눌러 주세요';

function dailyLimit(): number {
  const n = Number(process.env.OCR_DAILY_LIMIT);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_DAILY_LIMIT;
}

/** 한국 오늘 0시(ISO, UTC 표기) — Intl Asia/Seoul 로 날짜를 얻음(서버 로컬 시간대 무관) */
export function kstMidnightIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return new Date(`${get('year')}-${get('month')}-${get('day')}T00:00:00+09:00`).toISOString();
}

const codeOf = (e: unknown) => (e as { code?: string } | null)?.code ?? 'unknown';

type Reserved = { ok: true; rowId: number } | { ok: false; result: Extract<PhotoReadResult, { state: 'limit' | 'off' }> };

/** 부르기 전 한 줄 적고 한도 확인. 표·키 문제면 off, 한도 넘으면 limit(그 줄은 ok=false 로 표시) */
async function reserveOcr(ref: string): Promise<Reserved> {
  if (!isOcrConfigured() || !isSupabaseConfigured()) return { ok: false, result: { state: 'off', message: MSG_OFF } };
  const supabase = createAdminClient();
  const ins = await supabase.from(TABLE).insert({ feature: 'withdrawal', ref }).select('id').single();
  if (ins.error || !ins.data) {
    console.warn('[ocr-guard] 한도 기록 실패', codeOf(ins.error));
    return { ok: false, result: { state: 'off', message: MSG_OFF } };
  }
  const rowId = Number((ins.data as { id: number | string }).id);
  const [day, rep] = await Promise.all([
    supabase.from(TABLE).select('id', { count: 'exact', head: true }).gte('at', kstMidnightIso()),
    supabase.from(TABLE).select('id', { count: 'exact', head: true }).eq('ref', ref),
  ]);
  if (day.error || rep.error || day.count === null || rep.count === null) {
    console.warn('[ocr-guard] 한도 세기 실패', codeOf(day.error ?? rep.error));
    await finishOcr(rowId, false);
    return { ok: false, result: { state: 'off', message: MSG_OFF } };
  }
  if (day.count > dailyLimit()) {
    await finishOcr(rowId, false);
    return { ok: false, result: { state: 'limit', message: MSG_DAY } };
  }
  if (rep.count > WITHDRAWAL_OCR_PER_REPORT_MAX) {
    await finishOcr(rowId, false);
    return { ok: false, result: { state: 'limit', message: MSG_REPORT } };
  }
  return { ok: true, rowId };
}

/** 그 줄 ok 표시 — 실패해도 무시(한도 셈엔 ok 가 상관없음) */
async function finishOcr(rowId: number, ok: boolean): Promise<void> {
  if (!Number.isFinite(rowId)) return;
  try {
    const { error } = await createAdminClient().from(TABLE).update({ ok }).eq('id', rowId);
    if (error) console.warn('[ocr-guard] 한도 기록 마무리 실패', codeOf(error));
  } catch {
    // 무시 — ok 칸은 선택
  }
}

/**
 * 반출 사진 한 장 판독(한도 → 판독 → 기록). 예외를 던지지 않음 — 항상 PhotoReadResult.
 * jpeg = 저장한(또는 저장소에서 내려받은) 바로 그 바이트. ref = 보고 id.
 */
export async function readWithdrawalPhoto(ref: string, jpeg: Buffer): Promise<PhotoReadResult> {
  let reserved: Reserved;
  try {
    reserved = await reserveOcr(ref);
  } catch (err) {
    console.warn('[ocr-guard] 한도 확인 중단', codeOf(err));
    return { state: 'off', message: MSG_OFF };
  }
  if (!reserved.ok) return reserved.result;
  try {
    const read = await extractWithdrawalLabels(jpeg.toString('base64'));
    await finishOcr(reserved.rowId, true);
    return { state: 'done', kind: read.kind, devices: read.devices };
  } catch (err) {
    // 오류 문구엔 HTTP 상태만 들어 있음(lib/ocr.ts) — 응답 글·번호 없음
    console.warn('[ocr-guard] 사진 판독 실패', err instanceof Error ? err.message.slice(0, 60) : 'unknown');
    await finishOcr(reserved.rowId, false);
    return { state: 'error', message: MSG_ERROR };
  }
}
