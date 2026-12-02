/**
 * 보낸 반출 보고 취소·같은 사진으로 다시 쓰기 — 규칙(순수). 설계 docs/tasks/2026-12-02-withdrawal-edit-sent.md
 * (맨 위 "사용자 답" Q1~Q4 → V1~V18 → §7-연동 사전 검사 C1~C8).
 * import 는 같은 폴더 순수 파일(config·message·matchRules·serialKey)과 타입뿐 — 브라우저·서버·Node 시험 어디서나.
 *
 * - checkVoidInput : 취소 입력(이유 칩·글·취소하는 사람·업체명 확인) 서버 검사(V4) — 화면(VoidSheet)도 같은 규칙.
 * - carryDraft     : 다시 쓰기에 미리 채울 칸(V10) — 임대리스트 기록·확인서 줄·사진 칩은 안 옮김.
 * - correctionOf   : 카톡 정정 줄 재료(V12·C1) — 서버(보내기)와 화면(미리 보기, C3)이 같은 값을 쓰게 한 곳.
 * - voidNoticeText : `📋 취소 안내 글 복사`(V13 — 카톡 안 보냄).
 * - handoverOf     : 취소한 보고의 "📦 IT재고에서 바뀐 기기" 나눔(V15) — 새 보고가 이어받음 / 직접 확인.
 * - sameDevice     : 같은 기기(자산번호 같음 또는 S/N 열쇠 같음 — 5자 이상). stock.ts wasAppliedBefore(C5)와 같은 기준.
 */
import { SERIAL_KEY_MIN_LENGTH, WITHDRAWAL_REASON_CHIPS } from './config';
import { sameAssetId } from './matchRules';
import { correctionTarget, isValidYmd, type WithdrawalMessageReplaces } from './message';
import { sameSerialKey, serialKey } from './serialKey';
import type { WithdrawalCarryDraft, WithdrawalCarryUnit, WithdrawalCategory, WithdrawalCondition } from './types';

// ── 취소 입력(V4) ─────────────────────────────────────────────

/** 취소 이유 칩(화면 VoidSheet 의 VOID_REASON_CHIPS 와 같은 글자) */
export const VOID_REASON_CHIPS = ['다른 현장·업체를 잘못 고름', '기기를 잘못 적음', '두 번 올림', '기타'] as const;
export type VoidReasonChip = (typeof VOID_REASON_CHIPS)[number];
/** 업체를 잘못 고른 취소 — 다시 쓰기에서 업체·상호 전체·지역·순번을 비움(V10) */
export const VOID_CHIP_WRONG_SITE: VoidReasonChip = '다른 현장·업체를 잘못 고름';
/** 덧붙이는 글(기타면 필수) */
export const VOID_TEXT_MAX = 100;
/** 취소하는 사람 이름 */
export const VOID_BY_MAX = 20;
/** 저장하는 이유 글 '칩 — 글'(표 void_reason — 200자, 앱 검사) */
export const VOID_REASON_MAX = 200;
/** 고친 기록(edits)에 남기는 칸 이름(V16 — 값 없음) */
export const VOID_EDIT_FIELD = '취소';
export const RESTORE_EDIT_FIELD = '취소 되돌림';

export function isVoidReasonChip(v: unknown): v is VoidReasonChip {
  return typeof v === 'string' && (VOID_REASON_CHIPS as readonly string[]).includes(v);
}

/** 한 줄로(줄바꿈·여러 칸 공백 → 한 칸) */
const oneLine = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** 업체명 확인 칸에 적을 글 — 업체명(앞뒤 공백 뺌), 비면 '취소' */
export function voidConfirmWord(company: string): string {
  return String(company ?? '').trim() || '취소';
}

/** 확인 칸 비교 — 공백 전부 빼고 소문자(화면 VoidSheet 와 같은 규칙) */
const confirmNorm = (s: string) => String(s ?? '').replace(/\s+/g, '').toLowerCase();

/** 확인 칸에 업체명을 똑같이 적었는지(공백·대소문자 무시, 업체명이 비면 '취소') */
export function confirmWordMatches(input: unknown, company: string): boolean {
  if (typeof input !== 'string' || !input.trim()) return false;
  return confirmNorm(input) === confirmNorm(voidConfirmWord(company));
}

/** 저장할 이유 글 — '칩 — 글'(글이 없으면 칩만). 기타도 '기타 — 글'(V5) */
export function composeVoidReason(chip: VoidReasonChip, text: string): string {
  const t = oneLine(text);
  return t ? `${chip} — ${t}` : chip;
}

/** 저장된 이유 글에서 칩 찾기(앞이 칩과 같을 때만). 못 찾으면 null */
export function voidChipOf(reason: string | null | undefined): VoidReasonChip | null {
  const r = String(reason ?? '').trim();
  for (const c of VOID_REASON_CHIPS) if (r === c || r.startsWith(`${c} — `)) return c;
  return null;
}

/**
 * 취소 입력 서버 검사(V4) — 화면 값을 그대로 믿지 않음.
 * 이유 칩 필수(목록 안) · 글 100자(기타면 필수) · 취소하는 사람 1~20자 · 확인 칸 = 보고 업체명(비면 '취소').
 * 통과하면 저장할 값(reason = '칩 — 글', by = 한 줄로).
 */
export function checkVoidInput(input: {
  company: string;
  chip: unknown;
  text: unknown;
  by: unknown;
  confirm: unknown;
}): { ok: true; chip: VoidReasonChip; text: string; reason: string; by: string } | { ok: false; error: string } {
  const errors: string[] = [];
  const chip = isVoidReasonChip(input.chip) ? input.chip : null;
  if (!chip) errors.push('취소 이유를 골라 주세요.');
  if (input.text !== undefined && input.text !== null && typeof input.text !== 'string') errors.push('이유 글이 이상해요 — 화면을 새로 고쳐 주세요.');
  const text = oneLine(input.text);
  if (text.length > VOID_TEXT_MAX) errors.push(`이유 글은 ${VOID_TEXT_MAX}자까지예요.`);
  if (chip === '기타' && !text) errors.push("'기타'면 이유를 적어 주세요.");
  const by = oneLine(input.by);
  if (!by) errors.push('취소하는 사람 이름을 적어 주세요.');
  else if (by.length > VOID_BY_MAX) errors.push(`취소하는 사람 이름은 ${VOID_BY_MAX}자까지예요.`);
  if (!confirmWordMatches(input.confirm, input.company)) {
    errors.push(
      String(input.company ?? '').trim()
        ? '확인 칸에 업체명을 똑같이 적어 주세요.'
        : "업체명이 비어 있어요 — 확인 칸에 '취소'라고 적어 주세요.",
    );
  }
  if (errors.length || !chip) return { ok: false, error: errors.join('\n') };
  const reason = composeVoidReason(chip, text);
  if (reason.length > VOID_REASON_MAX) return { ok: false, error: `이유 글이 너무 길어요(${VOID_REASON_MAX}자까지).` };
  return { ok: true, chip, text, reason, by };
}

// ── 같은 기기(V15·C5) ─────────────────────────────────────────

/** 같은 기기 — 자산번호 같음(대소문자 무시) 또는 S/N 열쇠 같음(5자 이상 — 짧은 S/N 은 우연히 같을 수 있음) */
export function sameDevice(a: { assetId: string; serial: string }, b: { assetId: string; serial: string }): boolean {
  if (sameAssetId(a.assetId, b.assetId)) return true;
  return serialKey(a.serial).length >= SERIAL_KEY_MIN_LENGTH && sameSerialKey(a.serial, b.serial);
}

// ── 카톡 정정 줄·취소 안내 글(V12·V13·C1) ───────────────────────

/**
 * 정정 줄 재료(C1) — 옛 보고 줄의 값만: 날짜 = isValidYmd 통과한 회수일(아니면 ''), 업체 = 옛 company(비면 message 가 '(미입력)'),
 * 대수 = 옛 units.length(재고에 넣은 수 아님). 서버 보내기와 화면 미리 보기(C3)가 이 함수 하나로.
 */
export function correctionOf(old: { reportDate: string; company: string; unitCount: number }): WithdrawalMessageReplaces {
  return {
    date: isValidYmd(old.reportDate) ? old.reportDate : '',
    company: String(old.company ?? ''),
    count: Number.isFinite(old.unitCount) && old.unitCount > 0 ? Math.trunc(old.unitCount) : 0,
  };
}

/**
 * `📋 취소 안내 글 복사`(V13) — 카톡은 안 보냄(사람이 붙여 넣음). 이유는 한 줄로.
 * `[IT 반출 보고 취소] 12/2(화) OO상사 반출 보고(3대)는 잘못 올려 취소했어요(이유). 다시 올리면 '정정'으로 올라가요.`
 */
export function voidNoticeText(r: { reportDate: string; company: string; unitCount: number; voidReason: string }): string {
  const why = oneLine(r.voidReason);
  return `[IT 반출 보고 취소] ${correctionTarget(correctionOf(r))}는 잘못 올려 취소했어요${why ? `(${why})` : ''}. 다시 올리면 '정정'으로 올라가요.`;
}

// ── 다시 쓰기 미리 채우기(V10) ─────────────────────────────────

/** 저장된 회수사유 '칩 — 글'(화면 composeReason) → 칩·글. 칩이 아니면 글 전체 */
export function splitWithdrawalReason(reason: string | null | undefined): { chip: string; text: string } {
  const r = String(reason ?? '').trim();
  for (const c of WITHDRAWAL_REASON_CHIPS) {
    if (r === c) return { chip: c, text: '' };
    if (r.startsWith(`${c} — `)) return { chip: c, text: r.slice(c.length + 3).trim() };
  }
  return { chip: '', text: r };
}

type CarrySource = {
  id: string;
  reportDate: string;
  company: string;
  companyFull: string;
  region: string;
  leaseNo: string;
  requester: string;
  reason: string;
  note?: string;
  voidReason: string;
  units: readonly {
    category: WithdrawalCategory;
    model: string;
    assetId: string;
    serial: string;
    broken: boolean;
    condition?: WithdrawalCondition;
    accessories?: string[];
    note?: string;
    stock: { want: boolean; location?: string };
  }[];
};

/**
 * 다시 쓰기에 미리 채울 칸(V10). 기기마다 품목·모델·자산번호·S/N·상태·부속품·메모·재고(want·location) —
 * **임대리스트 기록(match)·확인서 줄(confirmLine·lineAck)·사진 칩은 안 옮김**(확인서는 처음부터 다시 고름 — flow 'pick').
 * 머리 = 회수일·요청자·회수사유·특이사항. 업체·상호 전체·지역·순번은 취소 이유가 "다른 현장·업체를 잘못 고름"이면 비움, 그 밖이면 옮김.
 * 업체를 잘못 고른 취소면 **요청자·회수사유도 비움**(잘못 고른 확인서에서 저절로 채워졌을 수 있음 — P15, 2026-12-02 팀장 결정).
 * 작성자는 '' (화면이 그 기기에 기억된 이름으로).
 */
export function carryDraft(r: CarrySource): WithdrawalCarryDraft {
  const companyCleared = voidChipOf(r.voidReason) === VOID_CHIP_WRONG_SITE;
  const reason = splitWithdrawalReason(r.reason);
  const units: WithdrawalCarryUnit[] = r.units.map((u) => {
    const condition: WithdrawalCondition = u.condition ?? (u.broken ? '고장' : '정상');
    const location = typeof u.stock?.location === 'string' ? u.stock.location.trim() : '';
    return {
      category: u.category,
      model: u.model,
      assetId: u.assetId,
      serial: u.serial,
      broken: condition !== '정상',
      condition,
      accessories: [...(u.accessories ?? [])],
      note: u.note ?? '',
      stockWant: u.stock?.want === true,
      ...(location ? { stockLocation: location } : {}),
    };
  });
  return {
    replacesId: r.id,
    flow: 'pick',
    companyCleared,
    head: {
      reportDate: r.reportDate,
      company: companyCleared ? '' : r.company,
      companyFull: companyCleared ? '' : r.companyFull,
      region: companyCleared ? '' : r.region,
      leaseNo: companyCleared ? '' : r.leaseNo,
      requester: companyCleared ? '' : r.requester,
      reasonChip: companyCleared ? '' : reason.chip,
      reasonText: companyCleared ? '' : reason.text,
      author: '',
      note: r.note ?? '',
    },
    units,
  };
}

// ── 취소한 보고의 IT재고 나눔(V15) ─────────────────────────────

/** "📦 IT재고에서 바뀐 기기" 한 줄(화면 VoidStockBox 의 VoidStockItem 과 같은 모양) */
export type VoidHandoverItem = { key: string; label: string; taken: boolean; assetId: string };

/**
 * 취소한 보고에서 IT재고를 바꿨던 기기(stock_applied)마다 — 대신 쓴 보고에 같은 기기(sameDevice)가 있으면 taken(새 보고가 이어받음),
 * 없으면 직접 확인(실제로 안 들어온 기기일 수 있음). 대신 쓴 보고가 없으면 전부 직접 확인. 기기 순서 그대로.
 */
export function handoverOf(
  report: { units: readonly { key: string; category: string; model: string; assetId: string; serial: string }[]; stockApplied: readonly string[] },
  replacement: { units: readonly { assetId: string; serial: string }[] } | null | undefined,
): VoidHandoverItem[] {
  const applied = new Set(report.stockApplied);
  const next = replacement?.units ?? [];
  return report.units
    .filter((u) => applied.has(u.key))
    .map((u) => ({
      key: u.key,
      label: `${u.category} ${u.assetId || u.serial || u.model || '(번호 없음)'}`,
      taken: next.some((n) => sameDevice(u, n)),
      assetId: u.assetId,
    }));
}
