/**
 * 확인서 부품(ConfirmPicker·ConfirmChecklist·ConfirmSummaryBox …)이 같이 쓰는 표시용 작은 함수 — 값 import 없음.
 */

/** 'YYYY-MM-DD' → '12/1'(못 읽으면 원문) */
export function ymdShort(ymd: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd ?? '');
  return m ? `${Number(m[2])}/${Number(m[3])}` : ymd ?? '';
}

/** 'YYYY-MM-DD' → '12/1(화)' */
export function ymdWithDow(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const dow = ['일', '월', '화', '수', '목', '금', '토'][new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
  return `${Number(m[2])}/${Number(m[3])}(${dow})`;
}
