'use server';

/**
 * IT 재고 리스트의 예약 걸기·풀기 서버 액션 — 설계 docs/tasks/2026-12-10-it-stock-reserve.md RS18 · 검사실 C12.
 * 예약 쓰기는 lib/stockReserve/apply.ts 한 길(source 'it')만 부름. 시트를 직접 쓰지 않음.
 * 걸기·풀기 둘 다 **기기 여러 대**(최대 RESERVE_IT_BATCH_MAX)를 차례로 — 루프는 runBatch 한 곳.
 * 'use server' 파일이라 async 함수만 export(타입은 허용).
 */
import { revalidatePath } from 'next/cache';
import { DATA_SOURCE } from '@/lib/dataSource';
import { applyReservation, type ApplyReservationFail } from '@/lib/stockReserve/apply';
import { cleanClientName, dueStateOf, kstTodayNow, parseDueDate, ymdFromSheetText } from '@/lib/stockReserve/due';
import { assetKeyOf } from '@/lib/stockReserve/rules';
import { writeDueMark } from '@/lib/stockReserve/store';
import { RESERVE_BY_MAX_IT, RESERVE_IT_BATCH_MAX } from '@/lib/stockReserve/types';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import type { ReserveDueMark } from '@/lib/types';
import { requireUser } from '@/lib/auth/session';

export type ReserveItemFailure = { assetId: string; message: string };

/** 기기 하나를 가리키는 값 — 화면이 선택 목록에서 빼는 데 씀(품목+자산번호) */
export type ReserveItemRef = { assetId: string; category: string };

export type ReserveBatchResult = {
  /** 하나도 안 틀리고 끝까지 갔나 */
  ok: boolean;
  /** 예약이 실제로 바뀐 건수 */
  done: number;
  /** 이미 그 상태라 바뀐 게 없던 건수(같은 사람 예약 / 이미 비어 있음) */
  unchanged: number;
  failed: ReserveItemFailure[];
  /**
   * 끝난 기기(바뀜 + 이미 그 상태) — 화면이 **이것만** 선택에서 뺍니다.
   * 실패·시도 못 한 기기는 선택에 남아 다시 누를 수 있어야 하므로 여기 안 넣습니다.
   */
  handled: ReserveItemRef[];
  /** 시트 읽기·쓰기 한도(429)에 걸려 남은 건을 멈춤 */
  stoppedForQuota: boolean;
  /** 멈춰서 시도 못 한 건수 */
  notTried: number;
  /** 요청 자체를 거절한 이유(건마다가 아닌 전체) */
  error?: string;
  /** 예약은 걸렸지만 SQL 블록 A 전이라 업체명·출고일은 못 담은 건수(IT 화면 안내용) */
  dueLost?: number;
};

const OFF_MESSAGE = '지금은 구글시트 연동 중이 아니라 예약 기능이 꺼져 있어요.';
const OVER_MESSAGE = `한 번에 ${RESERVE_IT_BATCH_MAX}대까지 — 나눠서 눌러 주세요.`;

function batchError(error: string): ReserveBatchResult {
  return { ok: false, done: 0, unchanged: 0, failed: [], handled: [], stoppedForQuota: false, notTried: 0, error };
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

type ReserveJob = ReserveItemRef & { request: Record<string, unknown> };

const textOf = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * 기기 여러 대를 **차례로** — 걸기·풀기 공용. 바뀐 게 있을 때만 revalidatePath 한 번(루프 밖).
 * 한도(429)에 걸리면 남은 건은 시도하지 않고 멈춥니다(한도를 더 쓰지 않으려고).
 */
async function runBatch(jobs: readonly ReserveJob[], preFailed: readonly ReserveItemFailure[] = []): Promise<ReserveBatchResult> {
  let done = 0;
  let unchanged = 0;
  let stoppedForQuota = false;
  let notTried = 0;
  let dueLost = 0;
  const failed: ReserveItemFailure[] = [...preFailed];
  const handled: ReserveItemRef[] = [];

  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i];
    const r = await applyReservation({ source: 'it', request: job.request });
    if (r.ok) {
      if (r.changed) done++;
      else unchanged++;
      if (r.dueLost) dueLost++;
      handled.push({ assetId: job.assetId, category: job.category });
      continue;
    }
    failed.push({ assetId: job.assetId, message: failMessage(r) });
    if (r.code === 'sheet_unavailable' && r.reason === 'quota') {
      stoppedForQuota = true;
      notTried = jobs.length - i - 1;
      break;
    }
  }

  if (done > 0) revalidatePath('/');
  const out: ReserveBatchResult = { ok: failed.length === 0, done, unchanged, failed, handled, stoppedForQuota, notTried };
  if (dueLost > 0) out.dueLost = dueLost;
  return out;
}

/** 예약 창에서 받은 세 칸 — 일괄이면 같은 값이 모든 기기에 들어감 */
export type ReserveInput = { by: string; client: string; /** 'YYYY-MM-DD' 또는 '' (비워도 됨) */ due: string };

/**
 * 예약 걸기 — 기기 한 대 이상(최대 RESERVE_IT_BATCH_MAX), 차례로.
 * 업체명·예약자 필수, 출고예상일은 비워도 됨(2026-12-18). 시트에 쓰는 칸은 예전 그대로 예약자·예약일 둘뿐이고
 * 업체명·출고일은 시트 쓰기가 끝난 뒤 앱 DB 표식에 묻어 들어감(applyReservation 안 — 시트 호출 수 불변).
 */
export async function reserveAssets(items: ReserveItemRef[], input: ReserveInput): Promise<ReserveBatchResult> {
  await requireUser();
  if (DATA_SOURCE !== 'sheets') return batchError(OFF_MESSAGE);
  if (!Array.isArray(items) || items.length === 0) return batchError('예약할 기기가 없어요.');
  if (items.length > RESERVE_IT_BATCH_MAX) return batchError(OVER_MESSAGE);
  const by = typeof input?.by === 'string' ? input.by.trim() : '';
  if (!by) return batchError('예약자 이름을 입력해주세요.');
  if (by.length > RESERVE_BY_MAX_IT) return batchError('예약자 이름을 확인해 주세요(50자까지, 줄바꿈 없이).');
  const client = cleanClientName(input?.client);
  if (!client.ok) return batchError('업체명을 입력해 주세요(60자까지, 줄바꿈 없이).');
  const due = parseDueDate(input?.due, kstTodayNow(), { allowPast: false });
  if (!due.ok) return batchError('출고예상일은 오늘부터 1년 안의 날짜로 적어 주세요(비워도 돼요).');

  const jobs: ReserveJob[] = items.map((item) => {
    const assetId = textOf(item?.assetId);
    const category = textOf(item?.category);
    return { assetId, category, request: { assetId, category, action: 'reserve', by, client: client.value, due: due.value } };
  });
  return runBatch(jobs);
}

/**
 * 예약 취소 — 기기 한 대 이상(최대 RESERVE_IT_BATCH_MAX), 차례로.
 * 기기마다 화면에서 본 예약자(expectBy)가 지금 시트 이름일 때만 풉니다(그 사이 바뀌었으면 그 건만 실패).
 */
export async function cancelReservations(items: (ReserveItemRef & { expectBy: string })[]): Promise<ReserveBatchResult> {
  await requireUser();
  if (DATA_SOURCE !== 'sheets') return batchError(OFF_MESSAGE);
  if (!Array.isArray(items) || items.length === 0) return batchError('예약을 취소할 기기가 없어요.');
  if (items.length > RESERVE_IT_BATCH_MAX) return batchError(OVER_MESSAGE);

  const jobs: ReserveJob[] = [];
  const preFailed: ReserveItemFailure[] = [];
  for (const item of items) {
    const assetId = textOf(item?.assetId);
    const category = textOf(item?.category);
    const expectBy = textOf(item?.expectBy).trim();
    // 예약자를 모르면 그 기기만 건너뜀(시트는 안 건드림) — 나머지는 그대로 진행
    if (!expectBy) {
      preFailed.push({ assetId, message: '취소할 예약자를 알 수 없어요 — 🔄 뒤 다시 해 주세요.' });
      continue;
    }
    jobs.push({ assetId, category, request: { assetId, category, action: 'release', expectBy } });
  }
  return runBatch(jobs, preFailed);
}

/** 예약 취소(기기 한 대) — 목록 줄·상세 창 단추용. 여러 대와 같은 길 */
export async function cancelReservation(input: ReserveItemRef & { expectBy: string }): Promise<ReserveBatchResult> {
  return cancelReservations([input]);
}

// ───────── 업체명·출고예상일 고치기(구글시트 안 건드림) ─────────

export type SetReserveDueInput = {
  assetId: string;
  category: string;
  /** 화면이 본 시트 예약자 · 예약일(시트에 보이는 글자 그대로) · 표식 줄의 updated_at 글자 그대로(줄이 없으면 '') */
  seenBy: string;
  seenReservedOn: string;
  seenUpdatedAt: string;
  client: string;
  /** 'YYYY-MM-DD' 또는 '' (비우면 출고일 없음으로) */
  due: string;
  /** 바꾸는 분 이름 */
  by: string;
};

export type SetReserveDueResult =
  | { ok: true; mark: ReserveDueMark }
  | { ok: false; code: 'bad_value' | 'changed' | 'no_due_column' | 'no_table' | 'no_reserved_on' | 'off' | 'error'; message: string; mark?: ReserveDueMark | null };

function dueMarkOf(row: { clientName: string; dueDate: string; dueBy: string; dueAt: string; updatedAt: string }): ReserveDueMark {
  const st = dueStateOf(row.dueDate, kstTodayNow());
  return { client: row.clientName, due: row.dueDate, state: st.state, days: st.days, by: row.dueBy, at: row.dueAt, seenUpdatedAt: row.updatedAt };
}

/**
 * 예약의 업체명·출고예상일 바꾸기 — **구글시트를 전혀 안 읽고 안 씀**(sheets.ts·writeReservation·잠금 import 0).
 * 앱 DB 표식 줄 하나만. source·by_name·reserved_on 은 줄이 이미 있으면 안 건드림(영업웹이 건 예약 표시 불변).
 * 예약자는 시트 칸이라 못 고침(취소하고 다시 걸기).
 */
export async function setReserveDue(input: SetReserveDueInput): Promise<SetReserveDueResult> {
  await requireUser();
  const bad = (message: string): SetReserveDueResult => ({ ok: false, code: 'bad_value', message });
  if (DATA_SOURCE !== 'sheets' || !isSupabaseConfigured()) {
    return { ok: false, code: 'off', message: '지금은 예약 기능이 꺼져 있어요.' };
  }
  const assetId = textOf(input?.assetId).trim();
  const category = textOf(input?.category).trim();
  const seenBy = textOf(input?.seenBy).trim();
  if (!assetId || !category || !seenBy) return bad('예약 정보를 알 수 없어요 — 🔄 뒤 다시 해 주세요.');
  const by = textOf(input?.by).trim();
  if (!by || by.length > RESERVE_BY_MAX_IT) return bad('바꾸는 분 이름을 적어 주세요(50자까지).');
  const client = cleanClientName(input?.client);
  if (!client.ok) return bad('업체명을 입력해 주세요(60자까지, 줄바꿈 없이).');
  // 고치기는 이미 지난 날짜도 그대로 둘 수 있게 과거 허용(업체명만 고칠 때) — 위쪽 한도(1년)는 그대로
  const due = parseDueDate(input?.due, kstTodayNow(), { allowPast: true });
  if (!due.ok) return bad('출고예상일은 1년 안의 날짜로 적어 주세요(비워도 돼요).');
  const seenUpdatedAt = textOf(input?.seenUpdatedAt);
  const reservedOn = ymdFromSheetText(input?.seenReservedOn);

  const r = await writeDueMark(
    {
      assetKey: assetKeyOf(assetId),
      assetId,
      category,
      byName: seenBy,
      // 표식 줄이 없을 때만 새 줄에 쓰임 — 시트 예약일을 화면이 본 값으로(시트를 다시 읽지 않음). 날짜 꼴이 아니면 줄을 못 만듦
      reservedOn,
      clientName: client.value,
      dueDate: due.value,
      dueBy: by,
    },
    seenUpdatedAt,
    reservedOn !== '',
  );
  if (r.kind === 'ok') return { ok: true, mark: dueMarkOf(r.row) };
  if (r.kind === 'changed') {
    return {
      ok: false,
      code: 'changed',
      message: '그 사이 예약이 바뀌었어요 — 🔄 뒤 다시 해 주세요.',
      mark: r.row ? dueMarkOf(r.row) : null,
    };
  }
  if (r.kind === 'no_reserved_on') {
    return { ok: false, code: 'no_reserved_on', message: '이 예약은 예약일을 알 수 없어요. 예약을 취소하고 다시 걸어 주세요.' };
  }
  if (r.kind === 'no_column' || r.kind === 'no_table') {
    return { ok: false, code: 'no_due_column', message: '업체명·출고일을 담을 칸이 아직 없어요 — SQL 순서표 64번 실행 뒤에 쓸 수 있어요.' };
  }
  return { ok: false, code: 'error', message: '저장하지 못했어요 — 잠시 뒤 다시 해 주세요.' };
}
