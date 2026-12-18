'use server';

import { headers } from 'next/headers';
import { EXTERNAL_AS_WRITE_ENABLED } from '@/lib/externalAs/config';
import {
  canDelete,
  changedFieldsFromBefore,
  cleanBy,
  cleanWriteValue,
  isBeforeValue,
  isCheckField,
  isKnownStatus,
  isWriteField,
  kstToday,
  statusPatch,
  valueProblemOf,
  withDoneDateOnSave,
  writeProblemText,
  type ExternalAsValueProblem,
} from '@/lib/externalAs/rules';
import {
  EXTERNAL_AS_FIELD_LABEL,
  EXTERNAL_AS_WRITE_FIELDS,
  type ExternalAsCheckInput,
  type ExternalAsCode,
  type ExternalAsCreateInput,
  type ExternalAsDeleteInput,
  type ExternalAsDeviceInput,
  type ExternalAsDeviceResult,
  type ExternalAsDeviceSuggest,
  type ExternalAsDiag,
  type ExternalAsListResult,
  type ExternalAsOneResult,
  type ExternalAsSeenValues,
  type ExternalAsSetValues,
  type ExternalAsStatusInput,
  type ExternalAsUpdateInput,
  type ExternalAsWriteFail,
  type ExternalAsWriteField,
  type ExternalAsWriteResult,
  type ExternalAsWriteValue,
} from '@/lib/externalAs/types';
import { diagExternalAsWindow, externalAsFailText, fetchExternalAsList, fetchExternalAsOne, postWrite } from '@/lib/externalAs/window';
import { findInventoryAssets } from '@/lib/inventory/readSource';
import { isInventorySheetConfigured } from '@/lib/inventory/sheets';
import { failedEveryTab, isQuotaFailure } from '@/lib/inventory/tabRead';
import { lookupRental } from '@/lib/withdrawal/rentalLookup';
import { isSameSiteRequest, parseWithdrawalId } from '@/lib/withdrawal/requestGuard';
import { cleanSpecIds } from '@/lib/withdrawal/specView';
import { requireUser } from '@/lib/auth/session';

/**
 * 외부AS이관 서버 액션 — ① 읽기·한 건·진단 + ② 쓰기(등록·고치기·상태·체크·지우기)·기기 찾기. async 함수만 export('use server').
 * - 쓰기는 전부 lib/externalAs/window.ts `postWrite` 한 길(쓰기 스위치 EXTERNAL_AS_WRITE_ENABLED 를 그 첫 줄에서 확인 — false 면 'write_off', 창구 안 부름).
 * - 서버는 화면 값을 하나도 그대로 믿지 않음(검사실 조건 Y5): 이름 cleanBy(1~20자) · id·clientKey uuid 꼴 · set 칸 isWriteField · 값 cleanWriteValue ·
 *   set 이 비면 안 부름 · 오늘 = 서버 kstToday() · 팀·만든 곳·등록한 사람(team·created_via·handled_by_name)은 보내지 않음(창구가 정함).
 * - 고치기·상태·체크는 미리 읽지 않음(부르기 1번) — IT 건인지는 복합기 쓰기 함수가 줄 잠금 안에서 확인하는 403 not_ours 가 최후 방어(K7·Y10).
 *   지우기만 예외로 한 건을 먼저 읽어 canDelete·updatedAt 을 확인(Y9).
 * - 자동 재시도 없음, revalidatePath 없음(돌려준 줄로 화면이 그 줄만 바꿈). 로그는 window.ts 의 '[external-as]' code·HTTP·ms 만 — 여기선 값·id·이름을 안 남김.
 * 로그인 붙일 때 이 파일 전부 같이 막을 것(두 팀 연락처가 나감 · IT 건을 쓰고 지움 · 기기 찾기가 자산번호·거래처를 돌려줌).
 */

async function siteGuard(): Promise<string | null> {
  const h = await headers();
  return isSameSiteRequest(h) ? null : '이 앱 화면에서만 할 수 있어요.';
}

function bad(error: string): { ok: false; code: 'bad_request'; error: string } {
  return { ok: false, code: 'bad_request', error };
}

/** 목록 읽기 — 열 때·다시 읽기·5분 폴링. team 은 화면 거름이라 늘 전체를 읽음(숫자 카드·팀 칩을 화면에서 계산) */
export async function loadExternalAs(): Promise<ExternalAsListResult> {
  await requireUser();
  const g = await siteGuard();
  if (g) return bad(g);
  try {
    return await fetchExternalAsList('all');
  } catch {
    return { ok: false, code: 'internal', error: externalAsFailText('internal') };
  }
}

/** 한 건 다시 읽기(수정 창 열 때·저장됐는지 확인) */
export async function getExternalAsOne(id: string): Promise<ExternalAsOneResult> {
  await requireUser();
  const g = await siteGuard();
  if (g) return bad(g);
  const uuid = parseWithdrawalId(id);
  if (!uuid) return bad('건 번호가 올바르지 않아요.');
  try {
    return await fetchExternalAsOne(uuid);
  } catch {
    return { ok: false, code: 'internal', error: externalAsFailText('internal') };
  }
}

/** 첫 연결 진단(⋯ 메뉴, 사람이 누를 때만) — 값 없이 칸 이름·종류·건수·HTTP·code */
export async function diagExternalAs(): Promise<{ ok: true; diag: ExternalAsDiag } | { ok: false; error: string }> {
  await requireUser();
  const g = await siteGuard();
  if (g) return { ok: false, error: g };
  try {
    return { ok: true, diag: await diagExternalAsWindow() };
  } catch {
    return { ok: false, error: '진단을 하지 못했어요.' };
  }
}

// ───────── ② 쓰기 — 공통 검사(내보내지 않음) ─────────

const MSG_BY = '이름을 1~20자로 적어 주세요.';
const MSG_REOPEN = '창을 연 때 정보가 이상해요 — 창을 닫고 다시 열어 주세요.';
const MSG_ID = '건 번호가 올바르지 않아요 — 목록을 다시 읽어 주세요.';
const MSG_UNKNOWN_FIELD = '알 수 없는 칸이 있어요 — 창을 닫고 다시 열어 주세요.';

/** 우리 서버가 부르기 전에 거절(확실히 안 씀). error 를 안 주면 우리 상수 글 */
function stop(code: ExternalAsCode, error?: string, more: Partial<Omit<ExternalAsWriteFail, 'ok' | 'code' | 'error'>> = {}): ExternalAsWriteFail {
  return { ok: false, code, error: error ?? externalAsFailText(code), uncertain: false, ...more };
}

/** 칸 하나가 문제 — 칸 이름표와 같이 */
function fieldStop(field: ExternalAsWriteField, problem: ExternalAsValueProblem | 'no_before'): ExternalAsWriteFail {
  return stop('bad_input', writeProblemText(field, problem), { fields: [field], fieldsLabel: [EXTERNAL_AS_FIELD_LABEL[field]] });
}

/** 예외(우리 코드가 던짐) — 창구에 보냈는지 알 수 없으니 모름으로(다시 읽어 확인이 안전). 값·err.message 는 안 남김 */
function thrown(action: 'create' | 'update' | 'delete'): ExternalAsWriteFail {
  console.warn(`[external-as] ${action} 예외`);
  return {
    ok: false,
    code: 'internal',
    error: '처리 중 오류가 났어요 — [다시 읽어 확인]으로 저장됐는지 확인해 주세요.',
    uncertain: true,
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** X-n 숫자(선택) — 정수만 */
function transferNoOf(v: unknown): number | null {
  return typeof v === 'number' && Number.isSafeInteger(v) ? v : null;
}

/** set 의 칸 이름이 전부 쓰기 칸인지(팀·만든 곳·등록한 사람 등은 여기서 걸림) */
function allWriteFields(o: Record<string, unknown>): boolean {
  return Object.keys(o).every((k) => isWriteField(k));
}

/** 빈 값(정리하면 null) */
function isBlank(v: unknown): boolean {
  // eslint-disable-next-line no-control-regex
  return v === null || v === undefined || (typeof v === 'string' && v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() === '');
}

/** before·seen 에서 받은 값 → 그 칸 값(정리 안 함). 꼴이 틀리면 undefined */
function seenOf(seen: Record<string, unknown>, f: ExternalAsWriteField): ExternalAsWriteValue | undefined {
  if (!Object.prototype.hasOwnProperty.call(seen, f)) return undefined;
  const v = seen[f];
  return isBeforeValue(v) ? v : undefined;
}

// ───────── ② 쓰기 액션 ─────────

/**
 * 등록(K11·K12·Y6). 기본값: 요청부서 'IT' · 요청일 = 서버 한국 오늘 · 상태 접수대기 — 화면이 값을 줬으면 그 값(비면 기본값).
 * 증상·거래처가 비면 부르기 전에 거절. 상태 '완료'인데 처리일이 비면 오늘(K9 창 저장). 빈 칸은 보내지 않음(복합기 기본값 null·false).
 * 응답 duplicate = 같은 clientKey 로 이미 등록된 줄(이번 내용은 안 씀) → 화면이 "이미 등록된 건이에요".
 */
export async function createExternalAs(input: ExternalAsCreateInput): Promise<ExternalAsWriteResult> {
  await requireUser();
  const g = await siteGuard();
  if (g) return stop('bad_input', g);
  try {
    const by = cleanBy(input?.by);
    if (!by) return stop('bad_input', MSG_BY);
    const clientKey = parseWithdrawalId(input?.clientKey);
    if (!clientKey) return stop('bad_input', MSG_REOPEN);
    const raw = input?.set;
    if (!isObj(raw)) return stop('bad_input', MSG_REOPEN);
    if (!allWriteFields(raw)) return stop('bad_input', MSG_UNKNOWN_FIELD);

    const today = kstToday();
    const defaults: Partial<Record<ExternalAsWriteField, string>> = { request_dept: 'IT', request_date: today, status: '접수대기' };
    const set: ExternalAsSetValues = {};
    for (const f of EXTERNAL_AS_WRITE_FIELDS) {
      let v: unknown = raw[f];
      const d = defaults[f];
      if (d !== undefined && isBlank(v)) v = d;
      if (v === undefined) continue;
      const c = cleanWriteValue(f, v);
      if (!c.ok) return fieldStop(f, valueProblemOf(f, v) ?? 'bad_type');
      if (c.value === null) continue; // 빈 칸은 안 보냄
      set[f] = c.value;
    }
    if (set.symptom === undefined) return fieldStop('symptom', 'required_empty');
    if (set.customer_name === undefined) return fieldStop('customer_name', 'required_empty');
    if (set.status === '완료' && set.done_date === undefined) set.done_date = today; // K9 — 창 저장: 완료인데 처리일 비면 오늘

    return await postWrite({ action: 'create', clientKey, by, set });
  } catch {
    return thrown('create');
  }
}

/**
 * 고치기(창 [저장] — K8·K9·Y7). set = 창의 지금 값, before = 창을 연 때 본 값(`seenValuesOf(row)` 24칸 그대로 주면 됨).
 * 서버가 다시 거름: 칸 이름 24개 안 · 값 정리 · 정리한 값끼리 같은 칸은 뺌 · 증상·거래처·상태·요청일을 비우려 하면 거절("비울 수 없어요").
 * 바뀐 칸이 없으면 안 부름(no_change). 저장 뒤 상태가 완료인데 처리일이 비면 오늘(K9).
 * 미리 읽지 않음(Y10) — 복합기 팀 건이면 창구가 줄 잠금 안에서 403 not_ours(최후 방어).
 *
 * before 는 **정리하지 않은 원래 값 그대로** 보냄(복합기가 NULLIF(글자,'') 로 그대로 비교 — 정리하면 공백만 다른 줄이 늘 409).
 * 주의(Y7): 복합기는 자산번호를 대문자로 바꿔 저장하므로 읽기 값도 대문자라 보통 같음. 다만 대문자 가공 전에 들어간 옛 줄 등으로
 * 읽기 값과 DB 값 글자가 다르면 asset_number 를 보낼 때마다 영구 409 가 날 수 있음 — E3 첫 시험에서 확인할 것.
 */
export async function updateExternalAs(input: ExternalAsUpdateInput): Promise<ExternalAsWriteResult> {
  await requireUser();
  const g = await siteGuard();
  if (g) return stop('bad_input', g);
  try {
    const by = cleanBy(input?.by);
    if (!by) return stop('bad_input', MSG_BY);
    const id = parseWithdrawalId(input?.id);
    if (!id) return stop('bad_input', MSG_ID);
    const set = input?.set;
    const before = input?.before;
    if (!isObj(set) || !isObj(before)) return stop('bad_input', MSG_REOPEN);
    if (!allWriteFields(set)) return stop('bad_input', MSG_UNKNOWN_FIELD);

    const plan = changedFieldsFromBefore(before as ExternalAsSeenValues, set as ExternalAsSetValues);
    if (!plan.ok) return fieldStop(plan.badField, plan.reason);
    if (Object.keys(plan.set).length === 0) return stop('no_change');
    const sent = withDoneDateOnSave(plan, before as ExternalAsSeenValues, kstToday());

    return await postWrite({ action: 'update', id, by, set: sent.set, before: sent.before }, { transferNo: transferNoOf(input?.transferNo) });
  } catch {
    return thrown('update');
  }
}

/**
 * 표에서 상태 바꾸기(K9·Y8) — statusPatch 로 자동 칸(업체 접수일·처리일 = 서버 한국 오늘, 체크자 = by)을 같이 보냄(비어 있을 때만).
 * seen = 화면이 본 줄 값 — status·sent_date·done_date·checker_name 네 칸이 꼭 있어야 함(자동 칸의 before 도 여기서 — 안 채우면 복합기 400 before.<칸>).
 */
export async function setExternalAsStatus(input: ExternalAsStatusInput): Promise<ExternalAsWriteResult> {
  await requireUser();
  const g = await siteGuard();
  if (g) return stop('bad_input', g);
  try {
    const by = cleanBy(input?.by);
    if (!by) return stop('bad_input', MSG_BY);
    const id = parseWithdrawalId(input?.id);
    if (!id) return stop('bad_input', MSG_ID);
    const status = input?.status;
    if (!isKnownStatus(status)) return fieldStop('status', 'bad_status');
    const seenRaw = input?.seen;
    if (!isObj(seenRaw)) return stop('bad_input', MSG_REOPEN);

    const seen: Partial<Record<'status' | 'sent_date' | 'done_date' | 'checker_name', string | null>> = {};
    for (const f of ['status', 'sent_date', 'done_date', 'checker_name'] as const) {
      const v = seenOf(seenRaw, f);
      if (v === undefined || typeof v === 'boolean') return stop('bad_input', MSG_REOPEN);
      seen[f] = v;
    }
    if (seen.status === status) return stop('no_change');

    const blankToNull = (v: string | null | undefined) => (isBlank(v) ? null : (v as string));
    const patch = statusPatch(
      { sentDate: blankToNull(seen.sent_date), doneDate: blankToNull(seen.done_date), checkerName: blankToNull(seen.checker_name) },
      status,
      kstToday(),
      by,
    );
    const set: ExternalAsSetValues = {};
    const before: ExternalAsSeenValues = {};
    for (const f of EXTERNAL_AS_WRITE_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(patch, f)) continue;
      const c = cleanWriteValue(f, patch[f]);
      if (!c.ok) return fieldStop(f, valueProblemOf(f, patch[f]) ?? 'bad_type');
      set[f] = c.value;
      before[f] = (seen as Record<string, string | null | undefined>)[f] ?? null;
    }

    return await postWrite({ action: 'update', id, by, set, before }, { transferNo: transferNoOf(input?.transferNo) });
  } catch {
    return thrown('update');
  }
}

/** 해피콜·이카운트·세금계산서 체크 하나(Y21) — set 그 칸 하나 · before 그 칸 하나(본 값) */
export async function toggleExternalAsCheck(input: ExternalAsCheckInput): Promise<ExternalAsWriteResult> {
  await requireUser();
  const g = await siteGuard();
  if (g) return stop('bad_input', g);
  try {
    const by = cleanBy(input?.by);
    if (!by) return stop('bad_input', MSG_BY);
    const id = parseWithdrawalId(input?.id);
    if (!id) return stop('bad_input', MSG_ID);
    const field = input?.field;
    if (!isCheckField(field)) return stop('bad_input', MSG_UNKNOWN_FIELD);
    const next = input?.next;
    const seen = input?.seen;
    if (typeof next !== 'boolean' || typeof seen !== 'boolean') return stop('bad_input', MSG_REOPEN);
    if (next === seen) return stop('no_change');

    const set: ExternalAsSetValues = { [field]: next };
    const before: ExternalAsSeenValues = { [field]: seen };
    return await postWrite({ action: 'update', id, by, set, before }, { transferNo: transferNoOf(input?.transferNo) });
  } catch {
    return thrown('update');
  }
}

/**
 * 지우기(K13·E2·Y9) — IT 가 만든 접수대기 건만, 확인 칸 '삭제' + 이름. 지우기만 예외로 한 건을 먼저 읽음:
 * 읽은 줄이 canDelete 통과 + 읽은 updatedAt === 화면이 보낸 expectUpdatedAt(글자 그대로 — Date 로 바꾸지 않음, 64자까지)일 때만 지움.
 * 읽기 실패·모름 = 안 지움 / 없는 건(gone) = "이미 지워졌어요"(지우기 안 부름). 복합기 쪽엔 흔적이 남지 않음(진짜 삭제).
 * 성공 결과 deleted:true · row = 지우기 직전 줄 → 화면은 그 줄을 목록에서 뺌(바꿔 끼우지 않음).
 */
export async function deleteExternalAs(input: ExternalAsDeleteInput): Promise<ExternalAsWriteResult> {
  await requireUser();
  const g = await siteGuard();
  if (g) return stop('bad_input', g);
  try {
    const by = cleanBy(input?.by);
    if (!by) return stop('bad_input', MSG_BY);
    const id = parseWithdrawalId(input?.id);
    if (!id) return stop('bad_input', MSG_ID);
    if (typeof input?.confirmText !== 'string' || input.confirmText.trim() !== '삭제') {
      return stop('bad_input', "확인 칸에 '삭제'를 적어 주세요.");
    }
    const expect = input?.expectUpdatedAt;
    if (typeof expect !== 'string' || expect === '' || expect.length > 64) return stop('bad_input', MSG_REOPEN);
    // 스위치가 꺼져 있으면 미리 읽기도 안 함(창구를 아예 안 부름) — 실제로 막는 곳은 postWrite 첫 줄
    if (!EXTERNAL_AS_WRITE_ENABLED) return stop('write_off');

    const r = await fetchExternalAsOne(id);
    if (!r.ok) return stop(r.code, `지우기 전 확인을 못 해서 안 지웠어요 — ${r.error}`);
    if (r.kind === 'gone') return stop('not_found', '이미 지워졌어요(복합기에 그 건이 없어요).', { gone: true });
    const row = r.row;
    if (!canDelete(row)) {
      const text =
        row.team !== 'it' || row.createdVia !== 'it'
          ? '복합기에서 만든 건은 여기서 지울 수 없어요.'
          : "업체에 넘긴 뒤(접수대기 아님)엔 지우지 말고 상태를 '취소'로 바꿔 주세요.";
      return stop('cannot_delete', text, { current: row });
    }
    if (row.updatedAt !== expect) {
      return stop('conflict', '그 사이 다른 곳에서 바뀌어 안 지웠어요 — 새 값을 보고 다시 해 주세요.', {
        current: row,
        fields: ['updatedAt'],
        fieldsLabel: [EXTERNAL_AS_FIELD_LABEL.updatedAt],
      });
    }

    return await postWrite({ action: 'delete', id, by, expectUpdatedAt: expect });
  } catch {
    return thrown('delete');
  }
}

// ───────── ② 기기 찾기(K16·Y17) — 쓰기 0, 캐시 없음 ─────────

type StockPart = Extract<ExternalAsDeviceResult, { ok: true }>['stock'];
type RentalPart = Extract<ExternalAsDeviceResult, { ok: true }>['rental'];

const cut = (v: unknown, n = 200) => String(v ?? '').trim().slice(0, n);
const isRenting = (status: string) => /임대\s*중/.test(status);

/**
 * IT재고 — 읽기 입구 1회만(쓰기 0). 못 읽은 탭이 있으면 못 찾음 = '모름'.
 *
 * **②단계 M3(2026-12-18)**: `findInventoryAssets('external-as')` — 구글시트면 예전처럼 batchGet 1회,
 * 앱 DB 면 **그 자산번호 줄만** 읽습니다(고르는 규칙·글자 비교는 같음). 칸 묶음 'list' = 품목·제조사·모델·시리얼.
 * 앱 DB 를 못 읽으면 다섯 탭 전부 실패로 와서 지금처럼 'error'(= 모름)가 됩니다 — "재고에 없음"으로 안 보입니다.
 */
async function readStock(assetNo: string): Promise<{ part: StockPart; quota: boolean }> {
  if (!assetNo || !isInventorySheetConfigured()) return { part: { state: 'skip' }, quota: false };
  try {
    const { found, failed } = await findInventoryAssets('external-as', [assetNo], { fields: 'list' });
    const quota = failed.some(isQuotaFailure);
    const a = found.get(assetNo);
    if (a) return { part: { state: 'found', category: cut(a.category), maker: cut(a.brand), model: cut(a.model), serial: cut(a.serialNo) }, quota };
    if (failedEveryTab(failed)) return { part: { state: 'error' }, quota };
    return { part: failed.length > 0 ? { state: 'unknown' } : { state: 'none' }, quota };
  } catch {
    return { part: { state: 'error' }, quota: false };
  }
}

/** 임대리스트 — lookupRental(works 실시간 → 못 읽으면 사본)만. 키맨·전화·기록 id 는 안 돌려줌 */
async function readRental(
  assetNo: string,
  serial: string,
): Promise<{ part: RentalPart; pick: { vendor: string; model: string; serial: string; assetCode: string } | null; liveCount: number }> {
  if (!assetNo && !serial) return { part: { state: 'skip' }, pick: null, liveCount: 0 };
  try {
    const r = await lookupRental({ assetId: assetNo, serial });
    if (r.state === 'found') {
      const top = r.candidates[0];
      const live = r.candidates.filter((c) => isRenting(c.status));
      // 거래처를 채울 만큼 확실한 기록 = 임대중 기록이 딱 하나 / 임대중이 없고 기록이 하나뿐(모델·S/N 만)
      const sure = live.length === 1 ? live[0] : live.length === 0 && r.candidates.length === 1 ? r.candidates[0] : null;
      return {
        part: {
          state: 'found',
          customerName: cut(top.vendor),
          site: cut(top.site),
          model: cut(top.model),
          serial: cut(top.serial),
          assetNo: cut(top.assetCode, 60),
          rentalStatus: cut(top.status, 40),
          others: Math.max(0, r.candidates.length - 1),
          fromCopy: r.source === 'rental_copy',
        },
        pick: sure ? { vendor: isRenting(sure.status) ? cut(sure.vendor) : '', model: cut(sure.model), serial: cut(sure.serial), assetCode: cut(sure.assetCode, 60) } : null,
        liveCount: live.length,
      };
    }
    if (r.state === 'none') return { part: { state: 'none', fromCopy: r.source === 'rental_copy' }, pick: null, liveCount: 0 };
    if (r.state === 'input') return { part: { state: 'skip' }, pick: null, liveCount: 0 };
    return { part: { state: 'error' }, pick: null, liveCount: 0 };
  } catch {
    return { part: { state: 'error' }, pick: null, liveCount: 0 };
  }
}

/**
 * [기기 찾기] — 누를 때만. 자산번호 → IT재고(모델명·S/N·제조사), 자산번호·S/N → 임대리스트(거래처 이름·현장).
 * 시트·works·우리 DB 에 쓰기 0, 결과를 보관하지 않음. 스위치와 상관없이 동작(읽기만). suggest = 화면이 **빈 칸에만** 넣을 값.
 * 둘 다 못 읽었으면 ok:false(없음으로 보지 않음).
 */
export async function lookupExternalAsDevice(input: ExternalAsDeviceInput): Promise<ExternalAsDeviceResult> {
  await requireUser();
  const g = await siteGuard();
  if (g) return { ok: false, code: 'bad_input', error: g };
  const assetRaw = typeof input?.assetNo === 'string' ? input.assetNo.trim() : '';
  const assetNo = cleanSpecIds([assetRaw])[0] ?? '';
  const serial = typeof input?.serial === 'string' ? input.serial.trim().slice(0, 120) : '';
  if (!assetNo && !serial) {
    return {
      ok: false,
      code: 'bad_input',
      error: assetRaw ? '자산번호는 영문·숫자로 적어 주세요(40자까지).' : '자산번호나 S/N 을 적어 주세요.',
    };
  }

  const t0 = Date.now();
  try {
    const [stock, rental] = await Promise.all([readStock(assetNo), readRental(assetNo, serial)]);
    console.warn(`[external-as] device stock=${stock.part.state} rental=${rental.part.state} ms=${Date.now() - t0}`);

    const okParts = [stock.part.state, rental.part.state].filter((s) => s !== 'error' && s !== 'skip');
    if (okParts.length === 0 && (stock.part.state === 'error' || rental.part.state === 'error')) {
      return {
        ok: false,
        code: 'error',
        error: stock.quota
          ? 'IT재고·임대리스트를 못 읽었어요(구글시트 읽기 한도) — 1분쯤 뒤 다시 찾아 주세요.'
          : 'IT재고·임대리스트를 못 읽었어요 — 잠시 뒤 다시 찾아 주세요.',
      };
    }

    const suggest: ExternalAsDeviceSuggest = {};
    const sp = stock.part;
    const pick = rental.pick;
    const model = sp.state === 'found' && sp.model ? sp.model : pick?.model ?? '';
    const sn = sp.state === 'found' && sp.serial ? sp.serial : pick?.serial ?? '';
    if (model) suggest.model_name = model;
    if (sn) suggest.serial_number = sn;
    if (!assetNo && pick?.assetCode) suggest.asset_number = pick.assetCode.toUpperCase();
    if (pick?.vendor) suggest.customer_name = pick.vendor;

    const notes: string[] = [];
    if (sp.state === 'unknown') notes.push('IT재고 일부 탭을 못 읽어 "없음"이라고 할 수 없어요');
    if (sp.state === 'error') notes.push('IT재고 시트를 못 읽었어요');
    if (stock.quota) notes.push('구글시트 읽기 한도 — 1분쯤 뒤 다시 찾으면 돼요');
    const rp = rental.part;
    if (rp.state === 'error') notes.push('임대리스트를 못 읽었어요');
    if ((rp.state === 'found' || rp.state === 'none') && rp.fromCopy) notes.push('임대리스트는 사본 기준이에요(늦을 수 있어요)');
    if (rp.state === 'found' && rental.liveCount > 1) notes.push('임대중 기록이 여러 건이라 거래처는 직접 적어 주세요');
    if (rp.state === 'found' && rental.liveCount === 0) notes.push('지금 임대중인 기록이 없어요 — 거래처는 직접 적어 주세요');

    return { ok: true, stock: sp, rental: rp, suggest, note: notes.join(' · ') };
  } catch {
    console.warn(`[external-as] device 예외 ms=${Date.now() - t0}`);
    return { ok: false, code: 'error', error: '기기를 찾지 못했어요 — 잠시 뒤 다시 찾아 주세요.' };
  }
}
