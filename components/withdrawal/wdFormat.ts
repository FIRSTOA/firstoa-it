/**
 * 반출 보고 화면(components/withdrawal/*)이 같이 쓰는 표시용 작은 함수 — 브라우저 전용.
 * 서버 계약(lib/withdrawal/*)은 고치지 않고 화면 쪽에서만 씀(값 import 는 순수 파일만 — config·serialKey).
 */
import { WITHDRAWAL_CONFIRM_FIND_MAX, WITHDRAWAL_FIELD_MAX, WITHDRAWAL_REASON_CHIPS } from '@/lib/withdrawal/config';
import { serialKey } from '@/lib/withdrawal/serialKey';
import type {
  ConfirmLine,
  ConfirmLookupRequest,
  RentalMatchedBy,
  WithdrawalConfirmSummary,
  WithdrawalKakaoState,
} from '@/lib/withdrawal/types';

// ── 2026-12-01 영업 철수·교체 확인서 먼저(docs/tasks/2026-12-01-withdrawal-pull-confirm.md) ──

/** 자산번호로 확인서를 찾는 최소 글자(전송량 — 짧으면 안 부름) */
export const CONFIRM_FIND_MIN_ASSET = 3;
/** S/N 으로 확인서를 찾는 최소 serialKey 글자 */
export const CONFIRM_FIND_MIN_SERIAL = 5;

/**
 * 기기 칸(자산번호·S/N) → 확인서 찾기 요청(mode 'find'). 자산번호 3글자 미만·S/N 열쇠 5글자 미만이면 그 칸은 안 넣고,
 * 둘 다 없으면 null(안 부름). 길이 상한을 넘는 칸도 안 넣음(서버가 요청 전체를 'input' 으로 돌려보내지 않게).
 */
export function unitFindRequest(assetId: string, serial: string): ConfirmLookupRequest | null {
  const a = assetId.trim().toUpperCase();
  const s = serial.trim();
  const useA = a.length >= CONFIRM_FIND_MIN_ASSET && a.length <= WITHDRAWAL_CONFIRM_FIND_MAX.assetId;
  const useS = serialKey(s).length >= CONFIRM_FIND_MIN_SERIAL && s.length <= WITHDRAWAL_CONFIRM_FIND_MAX.serial;
  if (!useA && !useS) return null;
  return { mode: 'find', ...(useA ? { assetId: a } : {}), ...(useS ? { serial: s } : {}) };
}

/**
 * 고르기 단계 검색칸 글 하나 → 확인서 찾기 요청(서버는 맞는 것 아무거나 — OR). 글(상호·확인서 번호)은 2글자 이상,
 * 숫자만이면 순번도, 자산번호·S/N 꼴이면 그 칸도. 아무것도 못 넣으면 null(안 부름).
 */
export function pickerFindRequest(text: string): ConfirmLookupRequest | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length < 2) return null;
  const a = t.toUpperCase();
  const useText = t.length <= WITHDRAWAL_CONFIRM_FIND_MAX.text;
  const useSeq = /^\d{2,12}$/.test(t);
  const useA = !/\s/.test(t) && a.length >= CONFIRM_FIND_MIN_ASSET && a.length <= WITHDRAWAL_CONFIRM_FIND_MAX.assetId;
  const useS = !/\s/.test(t) && serialKey(t).length >= CONFIRM_FIND_MIN_SERIAL && t.length <= WITHDRAWAL_CONFIRM_FIND_MAX.serial;
  if (!useText && !useSeq && !useA && !useS) return null;
  return {
    mode: 'find',
    ...(useA ? { assetId: a } : {}),
    ...(useS ? { serial: t } : {}),
    ...(useSeq ? { seq: t } : {}),
    ...(useText ? { text: t } : {}),
  };
}

/** 요청을 같은 값인지 견주는 열쇠(같으면 다시 안 부름) */
export function lookupRequestKey(req: ConfirmLookupRequest): string {
  return JSON.stringify(req);
}

/** 확인서 줄의 모델명 칸 값(제조사 + 모델) */
export function lineModel(line: Pick<ConfirmLine, 'maker' | 'model'>): string {
  return [line.maker, line.model].filter(Boolean).join(' ').trim().slice(0, WITHDRAWAL_FIELD_MAX.model);
}

const squash = (s: string) => s.replace(/\s+/g, '');

/**
 * 확인서 회수사유(reasonLabel — '계약종료 — 계약기간 만료' · '교체 — 기기고장') → 사유 칩 + 글(P15).
 * 앞 토막이 칩과 같으면(띄어쓰기 무시) 칩으로, 아니면 통째로 글.
 */
export function reasonFromLabel(label: string): { chip: string; text: string } {
  const s = label.replace(/\s+/g, ' ').trim();
  if (!s) return { chip: '', text: '' };
  const [first, ...rest] = s.split(/\s*[—–-]\s+|\s+[—–-]\s*/);
  const chip = WITHDRAWAL_REASON_CHIPS.find((c) => squash(c) === squash(first ?? ''));
  if (chip) return { chip, text: rest.join(' — ').trim() };
  return { chip: '', text: s };
}

/** 목록 칸 `확인서` — 'R-000000-01 외 1 · 2/3' */
export function confirmSummaryText(s: WithdrawalConfirmSummary): string {
  const docs = s.docNos.filter(Boolean);
  const head = docs.length ? `${docs[0]}${docs.length > 1 ? ` 외 ${docs.length - 1}` : ''}` : '확인서';
  return `${head} · ${s.inCount}/${s.total}`;
}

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
