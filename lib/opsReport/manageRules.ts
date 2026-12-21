/**
 * IT 운영 보고서 관리 — 상태·전송 규칙(순수, 화면·서버 공용). 화면은 단추를 고르는 데만 쓰고, 막는 건 서버(query.ts)와 DB 검사.
 * 순서(사용자 2026-12-16): 초안 → 검토 완료 → 확정 → 전송 대기 → 전송 완료. 확정 전에는 전송 쪽으로 못 감.
 */
import type { OpsReportStatus, OpsSendStatus } from './types';

/** 작성 상태에서 갈 수 있는 곳 — 확정은 검토 완료를 거쳐야, 확정에서 나오는 길은 '확정 풀기'(검토 완료로)뿐 */
export const OPS_NEXT_STATUS: Record<OpsReportStatus, readonly OpsReportStatus[]> = {
  draft: ['reviewed'],
  reviewed: ['draft', 'final'],
  final: ['reviewed'],
};

/** 전송 상태에서 갈 수 있는 곳 — 전송 완료는 되돌린(사유) 뒤에만 다시 적을 수 있음 */
export const OPS_NEXT_SEND: Record<OpsSendStatus, readonly OpsSendStatus[]> = {
  none: ['waiting'],
  waiting: ['sent', 'failed', 'none'],
  failed: ['sent', 'failed', 'waiting'],
  sent: ['waiting'],
};

function nameOf(v: string): string {
  return v.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

/**
 * 확정을 풀 수 있는 사람 — 그룹웨어 로그인 관리자(ADMIN·MANAGER), 또는 이름이 **확정한 사람·보고서 담당자**와 같은 사람.
 * 로그인이 시험 모드인 동안 이름은 적은 글자라 본인 확인까지는 못 함(사유와 함께 기록에 남김).
 */
export function canUnlock(input: { by: string; role: string; finalizedBy: string; manager: string }): boolean {
  if (input.role === 'ADMIN' || input.role === 'MANAGER') return true;
  const by = nameOf(input.by);
  return !!by && (by === nameOf(input.finalizedBy) || by === nameOf(input.manager));
}

/** 등록 업체를 지울 수 있는 사람 — 로그인한 관리자(ADMIN — 2026-12-21 부터 WORK 관리자 계정)만. 화면에 적은 이름으로는 안 됨(로그인이 시험 모드여도 같음) */
export function canDeleteCompany(role: string): boolean {
  return role === 'ADMIN';
}

/** 한국 시각 'YYYY-MM-DDTHH:mm' → ISO(UTC). 꼴이 틀리거나 없는 날이면 '' */
export function kstLocalToIso(v: unknown): string {
  const m = typeof v === 'string' ? /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(v) : null;
  if (!m) return '';
  const ms = Date.parse(`${m[1]}T${m[2]}:00+09:00`);
  if (!Number.isFinite(ms)) return '';
  return isoToKstLocal(new Date(ms).toISOString()) === v ? new Date(ms).toISOString() : '';
}

/** ISO → 한국 시각 'YYYY-MM-DDTHH:mm'(못 읽으면 '') */
export function isoToKstLocal(iso: string | null | undefined): string {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? new Date(ms + 9 * 3600_000).toISOString().slice(0, 16) : '';
}

/** 전송 시각 검사 — 앞날이면 'future', 확정한 날보다 앞이면 'before_final', 괜찮으면 '' (확정한 날 안의 시각 차이는 봐줌) */
export function sendTimeProblem(atIso: string, finalizedAt: string | null, nowMs: number): '' | 'future' | 'before_final' {
  if (Date.parse(atIso) > nowMs + 60_000) return 'future';
  const fin = isoToKstLocal(finalizedAt).slice(0, 10);
  return fin && isoToKstLocal(atIso).slice(0, 10) < fin ? 'before_final' : '';
}
