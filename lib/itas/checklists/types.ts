/*
 * ITAS ⑥-a 점검표 — 양식 데이터 모양(순수 — import 없음). 설계 docs/tasks/2026-12-10-itas-stage3.md §7-1.
 * 글 안 꾸밈은 `**굵게**` · `!!빨강!!` 두 가지만(HTML 아님 — 화면은 checklistBody.parseRich 조각으로 그림).
 */
export type CkLine = { k: 'bullet' | 'text' | 'code' | 'note' | 'head' | 'quote'; t: string };
export type CkOutcome = { when: string; then: string; tone: 'ok' | 'bad' | 'warn' }; // "열림 → SMB1 문제 아님"
export type CkBox = { title: string; lines: CkLine[]; outcomes: CkOutcome[]; foot: { t: string; tone: 'info' | 'bad' } | null };
export type CkCell = { label: string; kind: 'blank' | 'check'; options: string[]; other: boolean }; // other = "☐ 기타: ____"
export type ChecklistBody = {
  v: 1;
  title: string;
  subtitle: string;
  warning: string;
  boxes: CkBox[];
  flow: string[];
  record: CkCell[][]; // 한 줄 = 칸 1개(전체 폭) 또는 2개
  principle: string;
  shortName: string;
};
export type ChecklistHead = { vendor: string; date: string; person: string };
export type ChecklistTemplate = { key: string; rev: number; title: string; keywords: string[]; body: ChecklistBody; origin: 'builtin' | 'db' };

/** 점검표 한 장의 출처 */
export type ChecklistSource = 'builtin' | 'template' | 'ai' | 'blank';
export type ChecklistState = 'draft' | 'confirmed' | 'void';

/** 접수별 목록 한 줄(본문 body 는 안 실음 — 한 장 열 때 getChecklist) */
export type ChecklistListRow = {
  id: string;
  source: ChecklistSource;
  templateKey: string;
  templateRev: number;
  title: string;
  state: ChecklistState;
  head: ChecklistHead;
  confirmedAt: string | null;
  confirmedBy: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

/** 한 장 전체(상세·미리 보기·인쇄용) */
export type ChecklistFull = ChecklistListRow & { ticketId: string; body: ChecklistBody };

/** 공개 링크가 읽는 칸 — 이 여섯 칸뿐(접수 표 join 0) */
export type PublicChecklist = { id: string; title: string; body: ChecklistBody; head: ChecklistHead; confirmedAt: string };
