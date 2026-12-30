/**
 * 자산번호 겹침 띠 — 임대리스트 확인 결과 모양(브라우저로 가는 값). import 0 — 화면·서버가 같이 씁니다.
 * 설계 docs/tasks/2026-12-30-dup-asset-rental.md §3-3. 칸은 순번·거래처명·임대중 여부 셋뿐(펼치기 금지).
 */

/** 한 번에 물어보는 번호 상한(D8) */
export const DUP_RENTAL_LOOKUP_MAX = 10;
/** 번호 하나에 화면으로 보내는 줄 상한 */
export const DUP_RENTAL_LINES_MAX = 5;

export type DupRentalLine = { seq: string; vendor: string; renting: boolean };

export type DupRentalGroup = {
  /** 물어본 자산번호(원문) */
  no: string;
  /** 임대리스트에서 '임대중' 인 줄 수 */
  renting: number;
  lines: DupRentalLine[];
  state: 'found' | 'none' | 'skipped' | 'error';
};

export type DupRentalRead = {
  source: 'works' | 'rental_copy';
  /** 사본일 때만 '12-29 14:30' */
  syncedWhen: string;
  /** 사본 기준 주황 한 줄('' 이면 없음) */
  warning: string;
  groups: DupRentalGroup[];
};

export type DupRentalResult = { ok: true; read: DupRentalRead } | { ok: false; error: string };
