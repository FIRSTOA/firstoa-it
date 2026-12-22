/**
 * 예약의 업체명·출고예상일 — 순수 규칙 (설계 docs/tasks/2026-12-18-reserve-fields.md §6~§9, 사용자 답: 출고예상일은 비워도 됨).
 * import 는 judge.ts 의 한국 날짜 함수(kstTodayOf) 하나뿐 — 사본 금지. 저장소 밖 Node 시험이 바로 돌림. DB·시트 호출 없음.
 *
 * 화면 글자 ↔ 코드: 출고일 = due(앱 DB due_date) · 예약일 = 시트 `예약일`(예약을 건 날, reservedAt) — **섞지 말 것**.
 */
import { kstTodayOf } from '@/lib/overhaulSpec/judge';
import { RESERVE_CLIENT_MAX, RESERVE_DUE_MAX_AHEAD_DAYS } from './types';

export type DueState = 'none' | 'overdue' | 'today' | 'later';

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** DB 검사(it_stock_reserve_marks_due_range)와 같은 아래 한도 */
const DUE_FLOOR = '2020-01-01';

export type CleanResult = { ok: true; value: string } | { ok: false };

/** 업체명 — 앞뒤 공백 뗌, 비면 거절, 60자 넘거나 줄바꿈·제어문자가 있으면 거절 */
/**
 * 예약 업체명 정리. `required: false`(영업웹 — 설계 2026-12-21 S10)면 **안 보냈거나 빈 글자**를 통과시켜 `''` 로 둡니다.
 * 기본은 `true`(IT 화면 — 업체명 필수) 라 **기존 호출 세 곳은 동작이 한 글자도 안 바뀝니다**.
 * 길이·제어문자 검사는 두 경우 모두 그대로(값을 보냈는데 꼴이 틀리면 거절).
 */
export function cleanClientName(raw: unknown, opts: { required?: boolean } = {}): CleanResult {
  const required = opts.required !== false;
  if (!required && (raw === undefined || raw === null || raw === '')) return { ok: true, value: '' };
  if (typeof raw !== 'string') return { ok: false };
  if (!required && !raw.trim()) return { ok: true, value: '' };
  const v = raw.normalize('NFC').trim();
  if (!v || v.length > RESERVE_CLIENT_MAX || CONTROL_RE.test(v)) return { ok: false };
  return { ok: true, value: v };
}

/** 'YYYY-MM-DD' 가 실제 달력 날짜인가 */
export function isValidYmd(v: string): boolean {
  const m = YMD_RE.exec(v);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function dayNumber(ymd: string): number {
  const m = YMD_RE.exec(ymd)!;
  return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000);
}

/** 두 한국 날짜 사이 날 수(b − a) */
export function daysBetween(a: string, b: string): number {
  return dayNumber(b) - dayNumber(a);
}

/** `today` 에서 `n` 일 뒤 날짜 */
export function addDays(today: string, n: number): string {
  return new Date((dayNumber(today) + n) * 86_400_000).toISOString().slice(0, 10);
}

/**
 * 출고예상일 — 비워도 됨('' → ok ''). 값이 있으면 실제 날짜이고 위 한도 안이어야 함.
 * 새 예약은 오늘부터(allowPast=false), 고치기는 이미 지난 날짜도 그대로 두고 업체명만 고칠 수 있게 과거를 허용(allowPast=true).
 */
export function parseDueDate(raw: unknown, today: string, opts: { allowPast: boolean }): CleanResult {
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  if (typeof raw !== 'string') return { ok: false };
  const v = raw.trim();
  if (v === '') return { ok: true, value: '' };
  if (!isValidYmd(v)) return { ok: false };
  const floor = opts.allowPast ? DUE_FLOOR : today;
  if (v < floor) return { ok: false };
  if (v > addDays(today, RESERVE_DUE_MAX_AHEAD_DAYS)) return { ok: false };
  return { ok: true, value: v };
}

/** 지남 판정 — 날짜 없음 → none(지남도 안 지남도 아님) · 오늘보다 앞 → overdue · 같음 → today · 뒤 → later. 오늘 = 한국 날짜 */
export function dueStateOf(due: string, today: string): { state: DueState; days: number | null } {
  if (!due || !isValidYmd(due)) return { state: 'none', days: null };
  if (due < today) return { state: 'overdue', days: daysBetween(due, today) };
  if (due === today) return { state: 'today', days: null };
  return { state: 'later', days: null };
}

export function kstTodayNow(nowMs: number = Date.now()): string {
  return kstTodayOf(nowMs);
}

/** 화면 날짜 — 올해면 `MM-DD`, 아니면 `YY-MM-DD`(전체는 title). 빈 값은 '—' */
export function shortYmd(ymd: string, today: string): string {
  if (!isValidYmd(ymd)) return '—';
  return ymd.slice(0, 4) === today.slice(0, 4) ? ymd.slice(5) : ymd.slice(2);
}

/**
 * 시트 `예약일` 보이는 글자 → 'YYYY-MM-DD'. `2026-12-10` · `2026. 12. 10.` · `2026/12/10` · `2026.12.10` 꼴만 읽고 그 밖은 ''.
 * (고치기가 표식 줄이 없는 옛 예약에 새 줄을 만들 때 reserved_on 으로 씀 — 시트를 다시 읽지 않으려고 화면이 본 글자를 받음)
 */
export function ymdFromSheetText(text: unknown): string {
  const m = /^\s*(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})\s*\.?\s*$/.exec(String(text ?? ''));
  if (!m) return '';
  const v = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return isValidYmd(v) ? v : '';
}
