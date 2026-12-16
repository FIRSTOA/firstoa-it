'use server';

/**
 * IT 운영 보고서 화면 액션 — 얇은 감싸기. async 함수만 export('use server').
 * 쓰는 곳 = 우리 표(it_ops_reports·it_ops_report_runs)뿐 — ITAS 표·works·시트·카톡에 안 씀. revalidatePath 안 부름(돌려준 값으로 화면 갱신).
 * 이름 = 그룹웨어 로그인 이름 → 없으면 화면이 보낸 "쓰는 분 이름"(20자). 저장·상태·초안 만들기는 이름이 있어야 함.
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부 · /ops-report · /ops-report/view · /ops-report/print(업체명·AS 내용이 나감).
 */
import { requireUser } from '@/lib/auth/session';
import { generateOpsDrafts } from '@/lib/opsReport/generate';
import { isValidPeriod } from '@/lib/opsReport/period';
import { createOpsReport, loadOpsDetail, loadOpsList, refreshOpsAuto, saveOpsManual, setOpsStatus } from '@/lib/opsReport/query';
import { cleanName } from '@/lib/opsReport/store';
import type { OpsDetailResult, OpsGenerateResult, OpsListResult, OpsReportStatus, OpsWriteResult } from '@/lib/opsReport/types';

async function actorName(typed: unknown): Promise<string> {
  const user = await requireUser();
  return cleanName(user?.name || '') || cleanName(typed);
}

function cleanKey(v: unknown): string {
  return typeof v === 'string' ? v.slice(0, 80) : '';
}

const NO_NAME = { ok: false as const, code: 'no_name' as const, error: '이름을 적어 주세요(누가 했는지 남겨요)' };

export async function getOpsReportList(input: { period: string; companyKey?: string }): Promise<OpsListResult> {
  await requireUser();
  const period = typeof input?.period === 'string' ? input.period : '';
  return loadOpsList(period, cleanKey(input?.companyKey));
}

export async function getOpsReportDetail(input: { companyKey: string; period: string }): Promise<OpsDetailResult> {
  await requireUser();
  return loadOpsDetail(cleanKey(input?.companyKey), typeof input?.period === 'string' ? input.period : '');
}

/** `보고서 초안 생성` — 그 기간(또는 고른 업체) 초안 만들기. 확정·검토 완료는 그대로, 담당자 칸은 안 건드림 */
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

/** 담당자 칸 저장 */
export async function saveOpsReport(input: { id: string; rev: number; manual: unknown; by?: string }): Promise<OpsWriteResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  const rev = typeof input?.rev === 'number' && Number.isInteger(input.rev) && input.rev >= 0 ? input.rev : -1;
  if (typeof input?.id !== 'string' || rev < 0) return { ok: false, code: 'invalid', error: '보고서를 다시 열어 주세요' };
  return saveOpsManual(input.id, rev, input.manual, by);
}

/** 상태 바꾸기(검토 완료·확정·확정 풀기·초안으로) */
export async function setOpsReportStatus(input: { id: string; rev: number; to: OpsReportStatus; by?: string }): Promise<OpsWriteResult> {
  const by = await actorName(input?.by);
  if (!by) return NO_NAME;
  const to = input?.to === 'draft' || input?.to === 'reviewed' || input?.to === 'final' ? input.to : null;
  const rev = typeof input?.rev === 'number' && Number.isInteger(input.rev) && input.rev >= 0 ? input.rev : -1;
  if (typeof input?.id !== 'string' || !to || rev < 0) return { ok: false, code: 'invalid', error: '보고서를 다시 열어 주세요' };
  return setOpsStatus(input.id, rev, to, by);
}

/** 자동 집계 다시 하기(초안·검토 완료만) */
export async function refreshOpsReport(input: { id: string }): Promise<OpsWriteResult> {
  await requireUser();
  if (typeof input?.id !== 'string') return { ok: false, code: 'invalid', error: '보고서를 다시 열어 주세요' };
  return refreshOpsAuto(input.id);
}
