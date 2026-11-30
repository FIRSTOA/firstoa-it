/**
 * 반출 보고 화면(components/withdrawal/*)이 같이 쓰는 표시용 작은 함수 — 브라우저 전용(값 import 없음, 타입만).
 * 서버 계약(lib/withdrawal/*)은 고치지 않고 화면 쪽에서만 씀.
 */
import type { RentalMatchedBy, WithdrawalKakaoState } from '@/lib/withdrawal/types';

/** 카톡 상태 → 배지 글자·색(class) */
export const KAKAO_BADGE: Record<WithdrawalKakaoState, { label: string; tone: 'muted' | 'good' | 'warn' | 'bad' }> = {
  test: { label: '시험', tone: 'muted' },
  sent: { label: '카톡 보냄', tone: 'good' },
  uncertain: { label: '확인 필요', tone: 'warn' },
  failed: { label: '카톡 실패', tone: 'bad' },
  pending: { label: '아직 안 보냄', tone: 'warn' },
};

export const MATCHED_BY_LABEL: Record<RentalMatchedBy, string> = {
  assetId: '자산번호가 같아요',
  serial: 'S/N 이 같아요',
  serialKey: 'S/N 이 비슷해요(표기 차이)',
};

/** ISO 시각 → 한국 시각 'MM/DD HH:mm'(서버·브라우저가 같은 글자 — toLocaleString 은 환경마다 달라 안 씀) */
export function kstStamp(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t + 9 * 3600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** 클립보드 복사 — 안 되면 false(화면이 "길게 눌러 복사" 안내) */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 아래 예전 방식으로
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
