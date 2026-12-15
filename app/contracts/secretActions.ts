'use server';

import { revalidatePath } from 'next/cache';
import {
  UnlockRequired,
  cleanSeatIds,
  countSeatSecrets,
  deleteSeatRow,
  deleteSeatRows,
  logSecretEvent,
  parseSecretField,
  parseSecretOwner,
  readSecretLog,
  requireUnlock,
  secretOwnerContext,
  writeSecret,
} from '@/lib/contracts/secrets';
import type { ActionResult, SecretField, SecretLogRow, SecretOwner } from '@/lib/contracts/types';
import { requireUser } from '@/lib/auth/session';

/*
 * 계약 관리 — 소프트웨어 탭 비밀 칸 서버 액션. 이름·인자는 lib/contracts/types.ts 맨 아래 주석 그대로.
 * 2026-12-15 사용자 결정으로 비밀번호 잠금을 없앰 → 비밀번호 정하기·열기·잠그기·바꾸기 액션도 지움(requireUnlock 은 늘 통과).
 * 비밀 값은 오류 문구·서버 로그에 넣지 않는다. 이 파일은 'use server' — async 함수만 export.
 */

type Fail = { ok: false; error: string; needUnlock?: boolean };

/** 쓰는 사람 이름(그룹웨어 로그인 이름 → 없으면 화면이 넘긴 "쓰는 분 이름" → 없으면 '') */
async function guard(actor?: unknown): Promise<{ ok: true; name: string } | Fail> {
  try {
    const { name } = await requireUnlock(actor);
    return { ok: true, name };
  } catch (err) {
    return failFrom(err, '잠금 상태를 확인하지 못했어요. 화면을 새로 고쳐 주세요.');
  }
}

/** 던진 오류 → 화면 문구 */
function failFrom(err: unknown, fallback: string): Fail {
  if (err instanceof UnlockRequired) return { ok: false, error: err.message, needUnlock: true };
  const message = err instanceof Error && err.message ? err.message : fallback;
  return { ok: false, error: message };
}

/** 비밀 한 칸 저장(빈 값 = 삭제). 기록(edit / delete — 값 없이) */
export async function saveSecret(owner: SecretOwner, field: SecretField, value: string, actor?: string): Promise<ActionResult> {
  await requireUser();
  const g = await guard(actor);
  if (!g.ok) return g;
  const o = parseSecretOwner(owner);
  const f = parseSecretField(field);
  if (!o || !f) return { ok: false, error: '어느 칸인지 알 수 없어요. 화면을 새로 고쳐 주세요.' };
  if (typeof value !== 'string') return { ok: false, error: '값이 올바르지 않아요.' };
  try {
    const result = await writeSecret(o, f, value, g.name);
    if (result !== 'nothing') {
      const ctx = await secretOwnerContext(o);
      await logSecretEvent({
        action: result === 'deleted' ? 'delete' : 'edit',
        actor: g.name,
        clientId: ctx.clientId,
        contractId: ctx.contractId,
        seatId: ctx.seatId,
        clientName: ctx.clientName,
        field: f,
      });
      revalidatePath('/contracts');
    }
    return { ok: true };
  } catch (err) {
    return failFrom(err, '비밀 칸을 저장하지 못했어요.');
  }
}

/** 좌석 삭제(좌석 삭제는 여기로 일원화). 비밀 칸은 cascade 로 같이 지워지고, 있었으면 기록 */
export async function deleteSwSeat(id: string, actor?: string): Promise<ActionResult> {
  await requireUser();
  const g = await guard(actor);
  if (!g.ok) return g;
  const o = parseSecretOwner({ seatId: id });
  if (!o) return { ok: false, error: '어느 좌석인지 알 수 없어요. 화면을 새로 고쳐 주세요.' };
  try {
    const secretCount = await countSeatSecrets(o.id);
    const ctx = secretCount > 0 ? await secretOwnerContext(o) : null;
    const deleted = await deleteSeatRow(o.id);
    if (!deleted) return { ok: false, error: '이미 지워졌거나 없는 좌석이에요. 화면을 새로 고쳐 주세요.' };
    if (ctx) {
      await logSecretEvent({
        action: 'delete',
        actor: g.name,
        clientId: ctx.clientId,
        contractId: ctx.contractId,
        seatId: o.id,
        clientName: ctx.clientName,
        count: secretCount,
        note: `좌석 삭제(비밀 칸 ${secretCount}개 함께)`,
      });
    }
    revalidatePath('/contracts');
    revalidatePath('/home');
    return { ok: true };
  } catch (err) {
    return failFrom(err, '좌석을 지우지 못했어요.');
  }
}

/**
 * 여러 좌석 한꺼번에 지우기(최대 500, 비밀 칸 함께) — "선택한 좌석 지우기"·"이 상품 지우기"(→ 이어서 deleteSwContract).
 * 없는 id 는 무시하고 실제 지운 수를 돌려줌. 지웠으면 기록 한 줄(값 없이 개수만).
 */
export async function deleteSwSeats(ids: string[], actor?: string): Promise<ActionResult<{ deleted: number }>> {
  await requireUser();
  const g = await guard(actor);
  if (!g.ok) return g;
  const cleaned = cleanSeatIds(ids);
  if (!cleaned.ok) return { ok: false, error: cleaned.error };
  try {
    const res = await deleteSeatRows(cleaned.ids);
    if (res.deleted > 0) {
      // 좌석들이 한 상품 것이면 상품·거래처까지 기록
      const ctx =
        res.contractIds.length === 1
          ? await secretOwnerContext({ kind: 'contract', id: res.contractIds[0], column: 'contract_id' })
          : null;
      const several = res.contractIds.length > 1 ? ` · 상품 ${res.contractIds.length}개` : '';
      await logSecretEvent({
        action: 'delete',
        actor: g.name,
        contractId: ctx?.contractId,
        clientId: ctx?.clientId,
        clientName: ctx?.clientName,
        count: res.deleted,
        note: `좌석 ${res.deleted}개 삭제(비밀 칸 ${res.secretCount}개 함께)${several}`,
      });
      revalidatePath('/contracts');
      revalidatePath('/home');
    }
    if (res.error) return { ok: false, error: res.error };
    return { ok: true, deleted: res.deleted };
  } catch (err) {
    return failFrom(err, '좌석을 지우지 못했어요.');
  }
}

/** 기록(최근 limit 건, 최대 500) */
export async function listSecretLog(limit: number = 200): Promise<ActionResult<{ rows: SecretLogRow[] }>> {
  await requireUser();
  const g = await guard();
  if (!g.ok) return g;
  try {
    const { rows } = await readSecretLog(limit);
    return { ok: true, rows };
  } catch (err) {
    return failFrom(err, '기록을 못 읽었어요.');
  }
}
