/**
 * IT 운영 보고서 — 기간 다루기(순수, import 없음 — 화면·서버 공용).
 * 기간 글자 = 'YYYY-MM'(월간) 또는 'YYYY'(연간). 날짜는 전부 한국 날짜 글자('YYYY-MM-DD').
 */

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const YEAR_RE = /^(\d{4})$/;
const MIN_YEAR = 2020;
const MAX_YEAR = 2100;

export function isMonthPeriod(p: string): boolean {
  return MONTH_RE.test(p);
}

export function isValidPeriod(p: unknown): p is string {
  if (typeof p !== 'string') return false;
  const m = MONTH_RE.exec(p) ?? YEAR_RE.exec(p);
  if (!m) return false;
  const y = Number(m[1]);
  return y >= MIN_YEAR && y <= MAX_YEAR;
}

function lastDay(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** 기간 → 첫날·끝날(둘 다 포함) */
export function periodRange(p: string): { from: string; to: string } {
  const mm = MONTH_RE.exec(p);
  if (mm) {
    const y = Number(mm[1]);
    const m = Number(mm[2]);
    return { from: `${mm[1]}-${mm[2]}-01`, to: `${mm[1]}-${mm[2]}-${String(lastDay(y, m)).padStart(2, '0')}` };
  }
  return { from: `${p}-01-01`, to: `${p}-12-31` };
}

/** 바로 앞 기간(월간 = 지난달, 연간 = 지난해) */
export function prevPeriod(p: string): string {
  const mm = MONTH_RE.exec(p);
  if (mm) {
    const y = Number(mm[1]);
    const m = Number(mm[2]);
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  }
  return String(Number(p) - 1);
}

/** 화면 글자 — '2026년 11월' · '2026년(연간)' */
export function periodLabel(p: string): string {
  const mm = MONTH_RE.exec(p);
  if (mm) return `${mm[1]}년 ${Number(mm[2])}월`;
  return `${p}년(연간)`;
}

/** 보고서 이름 — 월간 IT 운영 상태 보고서 / 연간 IT 운영 상태 보고서 */
export function reportKindLabel(p: string): string {
  return isMonthPeriod(p) ? '월간 IT 운영 상태 보고서' : '연간 IT 운영 상태 보고서';
}

/** 오늘(한국 'YYYY-MM-DD') 기준 빠른 고르기 */
export function periodPresets(today: string): { thisMonth: string; lastMonth: string; thisYear: string } {
  const thisMonth = today.slice(0, 7);
  return { thisMonth, lastMonth: prevPeriod(thisMonth), thisYear: today.slice(0, 4) };
}

/** 고르기 칸에 보일 해(올해부터 거꾸로 n 해, 2020 아래로는 안 감) */
export function yearOptions(today: string, n = 4): string[] {
  const y = Number(today.slice(0, 4));
  const out: string[] = [];
  for (let i = 0; i < n && y - i >= MIN_YEAR; i += 1) out.push(String(y - i));
  return out;
}

/** 파일 이름에 못 쓰는 글자 빼기(\ / : * ? " < > | 와 제어 문자) — 앞뒤 공백·점 자름, 60자 */
export function safeFileName(s: string): string {
  // eslint-disable-next-line no-control-regex
  const t = s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '');
  return Array.from(t).slice(0, 60).join('') || '업체';
}

/** PDF 파일 이름(확장자 없이 — 브라우저가 .pdf 를 붙임): 업체명_월간IT운영보고서_YYYY-MM · 업체명_연간IT운영보고서_YYYY */
export function reportFileName(companyName: string, p: string): string {
  return `${safeFileName(companyName)}_${isMonthPeriod(p) ? '월간' : '연간'}IT운영보고서_${p}`;
}
