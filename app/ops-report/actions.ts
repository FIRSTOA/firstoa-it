'use server';

/**
 * IT 운영 보고서 화면 액션 — 얇은 감싸기. async 함수만 export('use server').
 * 쓰는 곳 = 우리 표(it_ops_reports·it_ops_report_runs·it_ops_companies)뿐 — ITAS 표·works·시트·카톡·메일에 안 씀(전송은 사람이, 여기는 결과만 적음). revalidatePath 안 부름(돌려준 값으로 화면 갱신).
 * 이름 = 그룹웨어 로그인 이름 → 없으면 화면이 보낸 "쓰는 분 이름"(20자). 등록·설정·저장·상태·전송 기록·초안 만들기는 이름이 있어야 함.
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부 · /ops-report · /ops-report/view · /ops-report/print(업체명·AS 내용이 나감).
 */
import { requireUser } from '@/lib/auth/session';
import { generateOpsDrafts } from '@/lib/opsReport/generate';
import { LINE_ID } from '@/lib/opsReport/lines';
import { isValidPeriod } from '@/lib/opsReport/period';
import { loadPriceList } from '@/lib/opsReport/prices';
import {
  changeOpsGroup,
  checkOpsCompanyDelete,
  createOpsBlankReport,
  createOpsReport,
  deleteOpsCompany,
  loadOpsCandidates,
  loadOpsCompany,
  loadOpsDetail,
  loadOpsHistory,
  loadOpsList,
  makeOpsGroup,
  recordOpsSend,
  refreshOpsAuto,
  registerOpsCompanies,
  registerOpsManualCompany,
  saveOpsAssets,
  saveOpsSaving,
  saveOpsCompany,
  saveOpsLines,
  saveOpsManual,
  saveOpsManualCompany,
  saveOpsProposals,
  setOpsStatus,
  type OpsActor,
} from '@/lib/opsReport/query';
import { cleanName } from '@/lib/opsReport/store';
import {
  OPS_ASSET_KEYS,
  OPS_SAVING_KEYS,
  OPS_FIXES_MAX,
  OPS_LINE_KINDS,
  OPS_PROPOSALS_MAX,
  OPS_SEND_STATUSES,
  type OpsAssetEdits,
  type OpsSavingEdits,
  type OpsCandidatesResult,
  type OpsCompanyResult,
  type OpsDeleteResult,
  type OpsDetailResult,
  type OpsFixOp,
  type OpsGenerateResult,
  type OpsGroupResult,
  type OpsHistoryResult,
  type OpsListResult,
  type OpsManualCompanyResult,
  type OpsProfileInput,
  type OpsPriceListResult,
  type OpsProposalEdits,
  type OpsRegisterResult,
  type OpsReportStatus,
  type OpsSendInput,
  type OpsWriteResult,
} from '@/lib/opsReport/types';

/** 로그인한 사람이면 그 이름·권한, 아니면 적은 이름(권한 없음) */
async function actorOf(typed: unknown): Promise<OpsActor> {
  const user = await requireUser();
  const name = cleanName(user?.name || '');
  return name ? { by: name, role: user?.role ?? '' } : { by: cleanName(typed), role: '' };
}
async function actorName(typed: unknown): Promise<string> {
  return (await actorOf(typed)).by;
}
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const revOf = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : -1);

function cleanKey(v: unknown): string {
  return typeof v === 'string' ? v.slice(0, 80) : '';
}

const NO_NAME = { ok: false as const, code: 'no_name' as const, error: '이름을 적어 주세요(누가 했는지 남겨요)' };

export async function getOpsReportList(input: { period: string }): Promise<OpsListResult> {
  await requireUser();
  return loadOpsList(str(input?.period));
}

/** 등록창 업체 목록(ITAS 접수 이력 전체 — 읽기만) */
export async function getOpsCandidates(): Promise<OpsCandidatesResult> {
  await requireUser();
  return loadOpsCandidates();
}

/** 고른 업체 등록(중지된 업체면 다시 사용) */
export async function registerOpsCompanyList(input: { keys: string[]; by?: string }): Promise<OpsRegisterResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  const keys = Array.isArray(input?.keys) ? input.keys.slice(0, 3000).map(cleanKey).filter(Boolean) : [];
  return registerOpsCompanies(keys, by);
}

/** 화면이 보낸 지점 목록 — 열쇠·이름만(그 밖의 칸은 버림) */
const picksOf = (v: unknown): { key: string; name: string }[] =>
  Array.isArray(v) ? v.slice(0, 60).map((x) => ({ key: cleanKey((x as { key?: unknown })?.key), name: str((x as { name?: unknown })?.name).slice(0, 120) })) : [];

/** 통합 보고서 만들기 — 체크한 지점(2곳 이상) + 대표 1곳 + 대표 계약 업체명(SQL 69 전에는 서버가 막고 안내) */
export async function makeOpsReportGroup(input: { name: string; rep: string; branches: { key: string; name: string }[]; by?: string }): Promise<OpsGroupResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  return makeOpsGroup({ name: str(input?.name), rep: cleanKey(input?.rep), branches: picksOf(input?.branches) }, by);
}

/** 통합 보고서 바꾸기 — 지점 목록 전체(대표 포함) · 대표 계약 업체명. 대표만 남기면 통합 풂 */
export async function changeOpsReportGroup(input: { key: string; rev: number; name: string; branches: { key: string; name: string }[]; by?: string }): Promise<OpsGroupResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  return changeOpsGroup({ key: cleanKey(input?.key), rev: revOf(input?.rev), name: str(input?.name), branches: picksOf(input?.branches) }, by);
}

export async function getOpsCompany(input: { key: string }): Promise<OpsCompanyResult> {
  await requireUser();
  return loadOpsCompany(cleanKey(input?.key));
}

/** 화면이 보낸 신규 업체 정보 — 정해 둔 글 칸만(길이·꼴은 서버 manualCompany.checkProfileInput 이 봄 — 몰래 자르지 않음) */
const profileOf = (v: unknown): OpsProfileInput => {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const s = (x: unknown): string => str(x).slice(0, 1000);
  return { base: s(o.base), branch: s(o.branch), contact: s(o.contact), phone: s(o.phone), since: s(o.since), note: s(o.note) };
};

/** [+ 신규 업체 수동 등록] — ITAS 접수 이력이 없는 업체(SQL 71 전에는 서버가 막고 안내). confirmSimilar = 비슷한 이름이 있어도 등록 */
export async function registerOpsManualCompanyAction(input: { profile: OpsProfileInput; confirmSimilar?: boolean; by?: string }): Promise<OpsManualCompanyResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  return registerOpsManualCompany(profileOf(input?.profile), input?.confirmSimilar === true, by);
}

/** 손으로 등록한 업체 정보 고치기(업체명·지점명은 보고서가 없을 때만) */
export async function saveOpsManualCompanyAction(input: { key: string; rev: number; profile: OpsProfileInput; confirmSimilar?: boolean; by?: string }): Promise<OpsManualCompanyResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  return saveOpsManualCompany(cleanKey(input?.key), revOf(input?.rev), profileOf(input?.profile), input?.confirmSimilar === true, by);
}

/** 업체 설정 저장·등록 중지·다시 사용 */
export async function saveOpsCompanySettings(input: { key: string; rev: number; patch: unknown; by?: string }): Promise<OpsCompanyResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  return saveOpsCompany(cleanKey(input?.key), revOf(input?.rev), input?.patch, by);
}

/** 업체 삭제 전 확인(지우지 않음) — 권한은 그룹웨어 로그인 쿠키로만 봄(화면이 보낸 이름·값을 안 믿음) */
export async function checkOpsCompanyDeletable(input: { key: string }): Promise<OpsDeleteResult> {
  return checkOpsCompanyDelete(cleanKey(input?.key), (await requireUser())?.role ?? '');
}

/** 잘못 등록한 업체 삭제 — 관리자 · 이어진 AS 이력과 보고서가 없을 때만(서버가 지우기 직전에 다시 봄) */
export async function deleteOpsCompanyReg(input: { key: string; rev: number }): Promise<OpsDeleteResult> {
  return deleteOpsCompany(cleanKey(input?.key), revOf(input?.rev), (await requireUser())?.role ?? '');
}

/** 전송 기록·변경 이력 */
export async function getOpsReportHistory(input: { id: string }): Promise<OpsHistoryResult> {
  await requireUser();
  return loadOpsHistory(str(input?.id));
}

/** 전송 상태 바꾸기·전송 결과 적기(보내지 않음) */
export async function recordOpsReportSend(input: { id: string; rev: number; send: OpsSendInput; by?: string }): Promise<OpsWriteResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  const s = input?.send;
  if (!OPS_SEND_STATUSES.includes(s?.to)) return { ok: false, code: 'invalid', error: '전송 상태를 골라 주세요' };
  const clean: OpsSendInput = { to: s.to, method: s.method, at: str(s.at), fail: str(s.fail), note: str(s.note), confirmed: s.confirmed === true, reason: str(s.reason) };
  return recordOpsSend(str(input?.id), revOf(input?.rev), clean, by);
}

export async function getOpsReportDetail(input: { companyKey: string; period: string }): Promise<OpsDetailResult> {
  await requireUser();
  return loadOpsDetail(cleanKey(input?.companyKey), typeof input?.period === 'string' ? input.period : '');
}

/** `월간 보고서 생성` — 그 기간 등록 업체(또는 고른 업체)의 초안 만들기. 확정·검토 완료는 그대로, 담당자 칸은 안 건드림 */
export async function createOpsReportDrafts(input: { period: string; companyKey?: string; by?: string }): Promise<OpsGenerateResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  const period = typeof input?.period === 'string' ? input.period : '';
  if (!isValidPeriod(period)) return { ok: false, code: 'bad_period', error: '기간이 맞지 않아요' };
  const key = cleanKey(input?.companyKey);
  return generateOpsDrafts({ period, trigger: 'manual', by, ...(key ? { companyKey: key } : {}) });
}

/** 상세에서 이 업체 초안 하나 만들기(이미 있으면 그 보고서) */
export async function createOneOpsReport(input: { companyKey: string; period: string; by?: string }): Promise<OpsWriteResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  return createOpsReport(cleanKey(input?.companyKey), typeof input?.period === 'string' ? input.period : '', by);
}

/** [빈 양식으로 작성] — ITAS 없이 같은 디자인의 빈 보고서(같은 업체·같은 달이 이미 있으면 안 만듦) */
export async function createBlankOpsReport(input: { companyKey: string; period: string; by?: string }): Promise<OpsWriteResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  return createOpsBlankReport(cleanKey(input?.companyKey), typeof input?.period === 'string' ? input.period : '', by);
}

/** 담당자 칸 저장 */
export async function saveOpsReport(input: { id: string; rev: number; manual: unknown; by?: string }): Promise<OpsWriteResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  const rev = typeof input?.rev === 'number' && Number.isInteger(input.rev) && input.rev >= 0 ? input.rev : -1;
  if (typeof input?.id !== 'string' || rev < 0) return { ok: false, code: 'invalid', error: '보고서를 다시 열어 주세요' };
  return saveOpsManual(input.id, rev, input.manual, by);
}

/** 관리 자산 변동 현황 고치기(편집 창) — 손으로 적은 값은 사유 필수, value null = 자동 집계로 */
export async function saveOpsReportAssets(input: { id: string; rev: number; edits: OpsAssetEdits; by?: string }): Promise<OpsWriteResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  const rev = revOf(input?.rev);
  if (typeof input?.id !== 'string' || rev < 0) return { ok: false, code: 'invalid', error: '보고서를 다시 열어 주세요' };
  const edits: OpsAssetEdits = {};
  for (const k of OPS_ASSET_KEYS) {
    const e = input.edits?.[k];
    if (e && typeof e === 'object') edits[k] = { value: e.value === null ? null : Number(e.value ?? NaN), reason: str(e.reason) };
  }
  return saveOpsAssets(input.id, rev, edits, by);
}

/** 업무시간·비용 절감 추정 산정 고치기 — 값 검사·사유·이력은 서버(saving.applySaving) */
export async function saveOpsReportSaving(input: { id: string; rev: number; edits: OpsSavingEdits; by?: string }): Promise<OpsWriteResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  const rev = revOf(input?.rev);
  if (typeof input?.id !== 'string' || rev < 0) return { ok: false, code: 'invalid', error: '보고서를 다시 열어 주세요' };
  const edits: OpsSavingEdits = {};
  for (const k of OPS_SAVING_KEYS) {
    const e = input.edits?.[k];
    if (e && typeof e === 'object') edits[k] = { value: e.value === null ? null : Number(e.value ?? NaN), reason: str(e.reason) };
  }
  return saveOpsSaving(input.id, rev, edits, by);
}

function cleanFixOp(v: unknown): OpsFixOp | null {
  const x = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const id = str(x.id);
  if (!LINE_ID.test(id)) return null;
  const why = str(x.why);
  const vals = (x.vals && typeof x.vals === 'object' ? x.vals : {}) as Extract<OpsFixOp, { op: 'edit' }>['vals'];
  if (x.op === 'drop' || x.op === 'restore' || x.op === 'keep') return { op: x.op, id, why };
  if (x.op === 'edit') return { op: 'edit', id, vals, why };
  const kind = OPS_LINE_KINDS.find((k) => k === x.kind);
  // 새로 더한 줄의 이름표는 'm…' 만 — 자동 줄의 이름표를 흉내 내지 못하게
  return x.op === 'add' && kind && id.startsWith('m') ? { op: 'add', id, kind, vals, why, twin: x.twin === true } : null;
}

/** 상세 이력 보정(추가·수정·제외·복원·원본 변경 확인) — seenAt = 화면이 보던 자동 취합의 때(auto.computedAt) */
export async function saveOpsReportLines(input: { id: string; rev: number; seenAt: string; ops: OpsFixOp[]; by?: string }): Promise<OpsWriteResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  const rev = revOf(input?.rev);
  if (typeof input?.id !== 'string' || rev < 0) return { ok: false, code: 'invalid', error: '보고서를 다시 열어 주세요' };
  const raw = Array.isArray(input.ops) ? input.ops : [];
  const ops = raw.slice(0, OPS_FIXES_MAX * 2).map(cleanFixOp);
  if (!ops.length || raw.length > ops.length || ops.some((x) => !x)) return { ok: false, code: 'invalid', error: '보정 내용이 맞지 않아요 — 창을 닫았다가 다시 열어 주세요' };
  return saveOpsLines(input.id, rev, str(input.seenAt), ops as OpsFixOp[], by);
}

/** 고객 맞춤 IT 개선 제안 고치기(편집 창) — 바뀐 상품·뺀 상품만 */
export async function saveOpsReportProposals(input: { id: string; rev: number; edits: OpsProposalEdits; by?: string }): Promise<OpsWriteResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  const rev = revOf(input?.rev);
  if (typeof input?.id !== 'string' || rev < 0) return { ok: false, code: 'invalid', error: '보고서를 다시 열어 주세요' };
  const e = input.edits;
  const max = OPS_PROPOSALS_MAX * 2;
  return saveOpsProposals(
    input.id,
    rev,
    {
      upserts: Array.isArray(e?.upserts) ? e.upserts.slice(0, max) : [],
      removed: Array.isArray(e?.removed) ? e.removed.slice(0, max).filter((x): x is string => typeof x === 'string') : [],
      reset: e?.reset === true,
    },
    by,
  );
}

/** 개선 제안 금액을 고를 소모품 가격표(품목 이름·판매단가만 — 읽기만) */
export async function getOpsPriceList(): Promise<OpsPriceListResult> {
  await requireUser();
  return loadPriceList();
}

/** 상태 바꾸기(검토 완료·확정·초안으로 · 확정 풀기는 reason 필수) */
export async function setOpsReportStatus(input: { id: string; rev: number; to: OpsReportStatus; by?: string; reason?: string }): Promise<OpsWriteResult> {
  const actor = await actorOf(input?.by);
  if (!actor.by) return NO_NAME;
  const to = input?.to === 'draft' || input?.to === 'reviewed' || input?.to === 'final' ? input.to : null;
  const rev = typeof input?.rev === 'number' && Number.isInteger(input.rev) && input.rev >= 0 ? input.rev : -1;
  if (typeof input?.id !== 'string' || !to || rev < 0) return { ok: false, code: 'invalid', error: '보고서를 다시 열어 주세요' };
  return setOpsStatus(input.id, rev, to, actor, str(input?.reason));
}

/** 자동 집계 다시 하기(초안·검토 완료만) */
export async function refreshOpsReport(input: { id: string }): Promise<OpsWriteResult> {
  await requireUser();
  if (typeof input?.id !== 'string') return { ok: false, code: 'invalid', error: '보고서를 다시 열어 주세요' };
  return refreshOpsAuto(input.id);
}
