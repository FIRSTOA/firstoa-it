'use server';

/**
 * ITAS ⑥-a 점검표 액션 — 얇은 감싸기(설계 docs/tasks/2026-12-10-itas-stage3.md §7·S22). async 함수만 export('use server').
 * 로그인 전이라 누구나 부를 수 있음 → 같은 사이트 요청만(isSameSiteRequest). revalidatePath 없음(돌려준 값으로 화면이 갱신).
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부. (공개 /checklist 페이지는 링크 열쇠로 — 예외)
 */
import { headers } from 'next/headers';
import {
  confirmChecklist,
  createChecklist,
  getChecklist,
  listChecklists,
  pickChecklistsForTicket,
  updateChecklistHead,
  voidChecklist,
  type ChecklistFail,
  type ChecklistListResult,
  type ChecklistOneResult,
  type ChecklistPickResult,
} from '@/lib/itas/checklist';
import { CHECKLIST_TEMPLATES } from '@/lib/itas/checklists';
import type { ChecklistBody, ChecklistHead } from '@/lib/itas/checklists/types';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { requireUser } from '@/lib/auth/session';

const DENIED: ChecklistFail = { ok: false, code: 'invalid', error: '이 앱 화면에서만 할 수 있어요.' };

async function allowed(): Promise<boolean> {
  return isSameSiteRequest(await headers());
}
const s = (v: unknown): string => (typeof v === 'string' ? v : '');

/** 양식 전체 목록(전체 양식 보기 — 미리 보기용 body 포함, 코드 기본 양식이라 작음) */
export type ChecklistTemplateView = { key: string; rev: number; title: string; keywords: string[]; body: ChecklistBody };
export async function getChecklistTemplates(): Promise<ChecklistTemplateView[] | ChecklistFail> {
  await requireUser();
  if (!(await allowed())) return DENIED;
  return CHECKLIST_TEMPLATES.map((t) => ({ key: t.key, rev: t.rev, title: t.title, keywords: [...t.keywords], body: t.body }));
}

/** 접수 글로 양식 추천 3(못 고르면 빈 양식 하나) */
export async function getChecklistPicks(ticketId: string): Promise<ChecklistPickResult> {
  await requireUser();
  if (!(await allowed())) return DENIED;
  return pickChecklistsForTicket(s(ticketId));
}

/** 접수별 점검표 목록(최근 먼저) */
export async function listItasChecklists(ticketId: string): Promise<ChecklistListResult> {
  await requireUser();
  if (!(await allowed())) return DENIED;
  return listChecklists(s(ticketId));
}

/** 점검표 한 장 전체(미리 보기·인쇄 화면용) */
export async function getItasChecklist(id: string): Promise<ChecklistOneResult> {
  await requireUser();
  if (!(await allowed())) return DENIED;
  return getChecklist(s(id));
}

/** 만들기 → draft(양식 스냅숏) */
export async function createItasChecklist(input: { ticketId: string; templateKey: string; templateRev?: number; head?: Partial<ChecklistHead>; by?: string }): Promise<ChecklistOneResult> {
  await requireUser();
  if (!(await allowed())) return DENIED;
  return createChecklist({
    ticketId: s(input?.ticketId),
    templateKey: s(input?.templateKey),
    templateRev: typeof input?.templateRev === 'number' ? input.templateRev : undefined,
    head: input?.head,
    by: s(input?.by),
  });
}

/** 확정(draft 만 — 이름 필수) */
export async function confirmItasChecklist(input: { id: string; expectedUpdatedAt: string; by: string }): Promise<ChecklistOneResult> {
  await requireUser();
  if (!(await allowed())) return DENIED;
  return confirmChecklist({ id: s(input?.id), expectedUpdatedAt: s(input?.expectedUpdatedAt), by: s(input?.by) });
}

/** 지우기(void 표시 — 이름만) */
export async function voidItasChecklist(input: { id: string; expectedUpdatedAt: string; by: string }): Promise<ChecklistOneResult> {
  await requireUser();
  if (!(await allowed())) return DENIED;
  return voidChecklist({ id: s(input?.id), expectedUpdatedAt: s(input?.expectedUpdatedAt), by: s(input?.by) });
}

/** 머리(업체명·점검일·담당자) 고치기 — 확정 뒤에도 */
export async function updateItasChecklistHead(input: { id: string; expectedUpdatedAt: string; by: string; head: Partial<ChecklistHead> }): Promise<ChecklistOneResult> {
  await requireUser();
  if (!(await allowed())) return DENIED;
  return updateChecklistHead({ id: s(input?.id), expectedUpdatedAt: s(input?.expectedUpdatedAt), by: s(input?.by), head: input?.head ?? {} });
}
