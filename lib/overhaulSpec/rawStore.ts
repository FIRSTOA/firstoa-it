import 'server-only';
/**
 * 오버홀 사양 원문 표(it_overhaul_spec_raw)를 읽고 쓰는 **유일한 곳**(설계 docs/tasks/2026-12-10-spec-paste-overhaul.md M15).
 * 원문엔 직원 이름·컴퓨터 이름이 섞일 수 있음 → 여기서 읽은 글자는 브라우저 응답·로그·오류 문구·mirror_note 에 넣지 않음.
 * 쓰는 곳: 기록을 새로 만든 직후(같은 id 로 한 번) · "나중 것으로 바꾸기"(M6 — spec_id 로 upsert).
 * 읽는 곳: 시트 거울 새 줄의 N 칸(sheetMirror.ts)만.
 * 로그 = `[overhaul-spec]` + 단계·code·건수만(값·details 없음 — details 에 행 값이 들어감).
 */
import { createHash } from 'node:crypto';
import { createAdminClient, OVERHAUL_SPEC_RAW_TABLE } from '@/lib/supabase/server';
import { OVERHAUL_FIELD_MAX, OVERHAUL_LOG_TAG, overhaulRawCanonical } from './config';

const T = OVERHAUL_SPEC_RAW_TABLE;
const ID_CHUNK = 100;

type PgErr = { code?: string | null; message?: string | null } | null | undefined;

/** 원문 표 오류 — message 는 쉬운 말(값 없음), code 는 DB code 만 */
export class OverhaulRawError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'OverhaulRawError';
    this.code = code;
  }
}

function rawFail(step: string, err: PgErr): OverhaulRawError {
  const code = String(err?.code ?? 'unknown');
  console.warn(`${OVERHAUL_LOG_TAG} raw ${step} 실패`, code);
  return new OverhaulRawError(code, `오버홀 원문을 ${step === 'read' ? '읽지' : '저장하지'} 못했어요(${code}) — 잠시 뒤 다시 해 주세요.`);
}

/** 정리한 원문의 sha256(hex 64) — 기록 raw_hash. 빈 원문은 '' */
export function overhaulRawHash(text: string): string {
  const canon = overhaulRawCanonical(text);
  return canon ? createHash('sha256').update(canon, 'utf8').digest('hex') : '';
}

/** 시트 줄 지문 sha256(hex) — 재료 글자는 config overhaulFingerprintInput 이 만든 것 */
export function sha256Hex(input: string): string {
  return createHash('sha256').update(String(input ?? ''), 'utf8').digest('hex');
}

/** 넣을 수 있는 원문인지(정리 뒤 1~20,000자). 아니면 쉬운 말 */
export function rawTextProblem(text: string): string | null {
  const canon = overhaulRawCanonical(text);
  if (!canon) return '원문이 비었어요';
  if (canon.length > OVERHAUL_FIELD_MAX.raw_text) return `원문이 너무 길어요(${OVERHAUL_FIELD_MAX.raw_text.toLocaleString()}자까지)`;
  return null;
}

/**
 * 원문 여러 개 넣기(기록을 넣은 직후 — spec_id = 기록 id). 정리한 글자(overhaulRawCanonical)로 넣음.
 * 빈 원문은 넣지 않음(원문 없는 시트 줄 — raw_format 'none'). 실패하면 throw(부른 쪽이 방금 만든 기록을 되돌림).
 */
export async function insertOverhaulRaws(items: readonly { specId: string; text: string }[]): Promise<void> {
  const rows = items
    .map((it) => ({ spec_id: it.specId, raw_text: overhaulRawCanonical(it.text) }))
    .filter((r) => r.raw_text.length > 0);
  if (!rows.length) return;
  for (const r of rows) {
    if (r.raw_text.length > OVERHAUL_FIELD_MAX.raw_text) throw new OverhaulRawError('too_long', '원문이 너무 길어요');
  }
  const supabase = createAdminClient();
  for (let i = 0; i < rows.length; i += ID_CHUNK) {
    const { error } = await supabase.from(T).insert(rows.slice(i, i + ID_CHUNK));
    if (error) throw rawFail('insert', error);
  }
}

/** "나중 것으로 바꾸기"(M6) — 그 기록의 원문을 새 글자로(spec_id 기본 열쇠라 on conflict 됨) */
export async function replaceOverhaulRaw(specId: string, text: string): Promise<void> {
  const raw = overhaulRawCanonical(text);
  if (!raw) throw new OverhaulRawError('empty', '원문이 비었어요');
  if (raw.length > OVERHAUL_FIELD_MAX.raw_text) throw new OverhaulRawError('too_long', '원문이 너무 길어요');
  const { error } = await createAdminClient().from(T).upsert({ spec_id: specId, raw_text: raw }, { onConflict: 'spec_id' });
  if (error) throw rawFail('upsert', error);
}

/**
 * 기록 id → 원문(정리한 글자). 시트 거울 새 줄의 N 칸에만 씀(서버 안에서만 — 응답·로그 금지).
 * 원문이 없는 기록은 Map 에 없음.
 */
export async function readOverhaulRaws(specIds: readonly string[]): Promise<Map<string, string>> {
  const ids = [...new Set(specIds.filter(Boolean))];
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const supabase = createAdminClient();
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error } = await supabase.from(T).select('spec_id,raw_text').in('spec_id', ids.slice(i, i + ID_CHUNK));
    if (error) throw rawFail('read', error);
    for (const r of (data ?? []) as { spec_id: string; raw_text: string }[]) out.set(String(r.spec_id), String(r.raw_text ?? ''));
  }
  return out;
}
