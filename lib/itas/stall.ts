import { isOpenForIt } from './rules';
import type { ItasStatus } from './types';

/*
 * ITAS 멈춘 이유 · 며칠째 — 순수 함수·상수(설계 docs/tasks/2026-12-11-stalled-reasons.md §5-1).
 * 'use client' 화면도 import 함. 이 값은 우리 DB(it_itas_stall)에만 — CS 보내기·붙일 값·카톡 보고·AI 는 이 파일을 모름.
 * 날짜는 모두 한국 'YYYY-MM-DD' 문자열(달력) — Date.now() 를 직접 UTC 날짜로 자르지 않음(오늘은 호출하는 쪽이 kstYmd 로 만들어 넘김).
 */

export const STALL_REASONS = [
  { key: 'parts', icon: '🔩', label: '부품 대기' },
  { key: 'customer', icon: '📞', label: '고객 연락 대기' },
  { key: 'vendor', icon: '🏢', label: '업체 대기' },
  { key: 'visit', icon: '📅', label: '방문 약속' },
  { key: 'swap', icon: '💻', label: '교체기 준비' },
  { key: 'other', icon: '✎', label: '그 밖' },
] as const;
export type StallReason = (typeof STALL_REASONS)[number]['key'];

export const STALE_DAYS = 7; // n ≥ 7 = 오래 멈춤(Q2)
export const STALE_WINDOW_DAYS = 90; // 홈 숫자·'7일 이상' 보기 범위
export const STALL_NOTE_MAX = 100;

export type ItasStallBrief = { reason: StallReason; promiseDate: string | null }; // 목록(메모 없음)
export type ItasStall = ItasStallBrief & { note: string; since: string | null; updatedAt: string; updatedBy: string }; // 상세만
export type ItasListRowStall = { receiptDate: string; stall: ItasStallBrief | null };
export type StallInput = { ticketId: string; reason: StallReason | ''; promiseDate: string; note: string; by: string };

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 'YYYY-MM-DD' → UTC 자정 ms(실제 있는 날이 아니면 null) */
function ymdMs(ymd: string): number | null {
  const m = YMD_RE.exec(ymd ?? '');
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return ms;
}

/** 접수일부터 오늘까지 달력 날수(접수 당일 0). 음수는 0, 꼴이 틀리면 null */
export function ageDays(receiptDate: string, today: string): number | null {
  const a = ymdMs(receiptDate);
  const b = ymdMs(today);
  if (a === null || b === null) return null;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

/** 오래 멈춤 = 미처리(isOpenForIt) && 접수 D+7 이상 */
export function isStale(
  row: { csDone: boolean; receiptDate: string; work: { status: ItasStatus; humanSaved: boolean } | null },
  today: string,
): boolean {
  if (!isOpenForIt({ csDone: row.csDone }, row.work)) return false;
  const n = ageDays(row.receiptDate, today);
  return n !== null && n >= STALE_DAYS;
}

/** 방문 약속 날짜 vs 오늘 — 날짜 없음·꼴 틀림은 '' */
export function promiseState(promiseDate: string | null, today: string): '' | 'past' | 'today' | 'future' {
  if (!promiseDate) return '';
  const p = ymdMs(promiseDate);
  const t = ymdMs(today);
  if (p === null || t === null) return '';
  return p < t ? 'past' : p === t ? 'today' : 'future';
}

export function stallMeta(reason: StallReason): { icon: string; label: string } {
  const r = STALL_REASONS.find((x) => x.key === reason);
  return r ? { icon: r.icon, label: r.label } : { icon: '', label: '' };
}

export function isStallReason(v: unknown): v is StallReason {
  return typeof v === 'string' && STALL_REASONS.some((r) => r.key === v);
}

/** 이름 다듬기(제어 문자 → 공백, 앞뒤 공백 제거) — 서버가 저장에 쓰는 값도 이 함수 */
export function cleanStallText(v: unknown, max: number): string {
  return (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max + 1);
}

/** 입력 검사 — 쉬운 말 한 줄, 통과면 null */
export function checkStallInput(input: StallInput, today: string): string | null {
  if (!input || typeof input !== 'object') return '입력이 올바르지 않아요';
  if (!UUID_RE.test(typeof input.ticketId === 'string' ? input.ticketId : '')) return '접수 번호가 올바르지 않아요';
  const reason = input.reason;
  if (reason !== '' && !isStallReason(reason)) return '멈춘 이유를 목록에서 골라 주세요';
  const by = cleanStallText(input.by, 20);
  if (by.length < 1 || by.length > 20) return '저장하는 사람 이름을 1~20자로 적어 주세요';
  if (reason === '') return null; // 지우기 — 날짜·메모는 서버가 비움
  const note = cleanStallText(input.note, STALL_NOTE_MAX);
  if (note.length > STALL_NOTE_MAX) return `메모는 ${STALL_NOTE_MAX}자까지 적을 수 있어요`;
  if (reason === 'other' && note === '') return "'그 밖'은 짧은 메모를 같이 적어 주세요";
  if (reason === 'visit') {
    const d = typeof input.promiseDate === 'string' ? input.promiseDate.trim() : '';
    if (!d) return '방문 약속은 날짜를 같이 적어 주세요';
    const dm = ymdMs(d);
    const tm = ymdMs(today);
    if (dm === null) return '방문 날짜가 올바르지 않아요';
    if (tm !== null && Math.abs(dm - tm) > 365 * 86_400_000) return '방문 날짜는 오늘 기준 앞뒤 1년 안으로 적어 주세요';
  }
  return null;
}
