'use server';

/**
 * IT 재고 리스트의 예약 걸기·풀기 서버 액션 — 설계 docs/tasks/2026-12-10-it-stock-reserve.md RS18 · 검사실 C12.
 * 예약 쓰기는 lib/stockReserve/apply.ts 한 길(source 'it')만 부름. 시트를 직접 쓰지 않음.
 * 'use server' 파일이라 async 함수만 export(타입은 허용).
 */
import { revalidatePath } from 'next/cache';
import { DATA_SOURCE } from '@/lib/dataSource';
import { applyReservation, type ApplyReservationFail } from '@/lib/stockReserve/apply';
import { RESERVE_IT_BATCH_MAX } from '@/lib/stockReserve/types';
import { requireUser } from '@/lib/auth/session';

export type ReserveItemFailure = { assetId: string; message: string };

export type ReserveBatchResult = {
  /** 하나도 안 틀리고 끝까지 갔나 */
  ok: boolean;
  /** 예약이 실제로 바뀐 건수 */
  done: number;
  /** 이미 그 상태라 바뀐 게 없던 건수(같은 사람 예약 / 이미 비어 있음) */
  unchanged: number;
  failed: ReserveItemFailure[];
  /** 시트 읽기·쓰기 한도(429)에 걸려 남은 건을 멈춤 */
  stoppedForQuota: boolean;
  /** 멈춰서 시도 못 한 건수 */
  notTried: number;
  /** 요청 자체를 거절한 이유(건마다가 아닌 전체) */
  error?: string;
};

const OFF_MESSAGE = '지금은 구글시트 연동 중이 아니라 예약 기능이 꺼져 있어요.';

function batchError(error: string): ReserveBatchResult {
  return { ok: false, done: 0, unchanged: 0, failed: [], stoppedForQuota: false, notTried: 0, error };
}

/** IT 화면용 실패 문구 — 값이 필요한 것(지금 예약자)은 여기서 붙임 */
function failMessage(r: ApplyReservationFail): string {
  const by = (r.reservedBy ?? '').trim();
  if (r.code === 'already_reserved') {
    return by ? `이미 ${by} 이름으로 예약돼 있어요 — 먼저 취소해 주세요.` : '이미 다른 이름으로 예약돼 있어요 — 먼저 취소해 주세요.';
  }
  if (r.code === 'cannot_release' && r.reason !== 'it_reservation') {
    return by ? `그 사이 예약이 바뀌었어요(지금: ${by}) — 🔄 뒤 다시 해 주세요.` : '그 사이 예약이 바뀌었어요 — 🔄 뒤 다시 해 주세요.';
  }
  if (r.code === 'bad_request' && r.field === 'by') return '예약자 이름을 확인해 주세요(50자까지, 줄바꿈 없이).';
  return r.message;
}

/** 예약 걸기 — 기기 한 대 이상(최대 RESERVE_IT_BATCH_MAX), 차례로. 바뀐 게 있을 때만 revalidatePath 한 번 */
export async function reserveAssets(items: { assetId: string; category: string }[], name: string): Promise<ReserveBatchResult> {
  await requireUser();
  if (DATA_SOURCE !== 'sheets') return batchError(OFF_MESSAGE);
  if (!Array.isArray(items) || items.length === 0) return batchError('예약할 기기가 없어요.');
  if (items.length > RESERVE_IT_BATCH_MAX) {
    return batchError(`한 번에 ${RESERVE_IT_BATCH_MAX}대까지 — 나눠서 눌러 주세요.`);
  }
  const by = typeof name === 'string' ? name.trim() : '';
  if (!by) return batchError('예약자 이름을 입력해주세요.');

  let done = 0;
  let unchanged = 0;
  let stoppedForQuota = false;
  let notTried = 0;
  const failed: ReserveItemFailure[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const assetId = typeof item?.assetId === 'string' ? item.assetId : '';
    const category = typeof item?.category === 'string' ? item.category : '';
    const r = await applyReservation({ source: 'it', request: { assetId, category, action: 'reserve', by } });
    if (r.ok) {
      if (r.changed) done++;
      else unchanged++;
      continue;
    }
    failed.push({ assetId, message: failMessage(r) });
    if (r.code === 'sheet_unavailable' && r.reason === 'quota') {
      stoppedForQuota = true;
      notTried = items.length - i - 1;
      break;
    }
  }

  if (done > 0) revalidatePath('/');
  return { ok: failed.length === 0, done, unchanged, failed, stoppedForQuota, notTried };
}

/** 예약 취소 — 화면에서 본 예약자(expectBy)가 지금 시트 이름일 때만 */
export async function cancelReservation(input: { assetId: string; category: string; expectBy: string }): Promise<ReserveBatchResult> {
  await requireUser();
  if (DATA_SOURCE !== 'sheets') return batchError(OFF_MESSAGE);
  const assetId = typeof input?.assetId === 'string' ? input.assetId : '';
  const category = typeof input?.category === 'string' ? input.category : '';
  const expectBy = typeof input?.expectBy === 'string' ? input.expectBy.trim() : '';
  if (!expectBy) return batchError('취소할 예약자를 알 수 없어요 — 🔄 뒤 다시 해 주세요.');

  const r = await applyReservation({ source: 'it', request: { assetId, category, action: 'release', expectBy } });
  if (!r.ok) {
    const quota = r.code === 'sheet_unavailable' && r.reason === 'quota';
    return { ok: false, done: 0, unchanged: 0, failed: [{ assetId, message: failMessage(r) }], stoppedForQuota: quota, notTried: 0 };
  }
  if (r.changed) revalidatePath('/');
  return { ok: true, done: r.changed ? 1 : 0, unchanged: r.changed ? 0 : 1, failed: [], stoppedForQuota: false, notTried: 0 };
}
