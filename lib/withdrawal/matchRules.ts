/**
 * 반출 보고 — 임대리스트 매칭 규칙(순수). 찾기(lib/withdrawal/rentalLookup.ts)·보내기 다시 확인(app/withdrawal/actions.ts)이 같이 씀.
 * import 는 같은 폴더 순수 파일만(serialKey) + 타입. 설계 W5·W7·§5-2·§5-3.
 */
import { sameSerialExact, sameSerialKey, serialKey } from './serialKey';
import type { RentalMatchedBy, WithdrawalCategory } from './types';

const CATEGORY_SET: ReadonlySet<string> = new Set<WithdrawalCategory>(['데스크탑', '노트북', '모니터', '빔프로젝트', '기타주변기기']);

/** 확인서 줄 전용 품목 셋 — 넓히지 말 것(복합기가 섞여 들어옴) */
const CONFIRM_LINE_SET: ReadonlySet<string> = new Set<WithdrawalCategory>(['데스크탑', '노트북', '모니터']);

/**
 * 확인서 줄 전용 — 넓히지 말 것(복합기가 섞여 들어옴).
 * 데스크탑·노트북·모니터만.
 */
export function isConfirmLineCategory(v: unknown): v is WithdrawalCategory {
  return typeof v === 'string' && CONFIRM_LINE_SET.has(v);
}

/** 반출 보고 기기 품목인지(데스크탑·노트북·모니터·빔프로젝트·기타주변기기) */
export function isWithdrawalCategory(v: unknown): v is WithdrawalCategory {
  return typeof v === 'string' && CATEGORY_SET.has(v);
}

/** 자산번호 비교용(앞뒤 공백 빼고 대문자) */
export function normalizeAssetId(v: string | null | undefined): string {
  return String(v ?? '').trim().toUpperCase();
}

/** 같은 자산번호인지(대소문자 무시, 둘 다 비어 있지 않을 때만 true) */
export function sameAssetId(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeAssetId(a);
  return x !== '' && x === normalizeAssetId(b);
}

/**
 * 입력(자산번호·S/N)과 기록이 어떻게 맞나 — 자산번호 같음 → S/N 같음 → S/N 표기 차이 무시(serialKey). 안 맞으면 null.
 */
export function matchedByOf(
  input: { assetId?: string | null; serial?: string | null },
  rec: { assetCode: string; serial: string },
): RentalMatchedBy | null {
  if (sameAssetId(input.assetId, rec.assetCode)) return 'assetId';
  if (sameSerialExact(input.serial, rec.serial)) return 'serial';
  if (sameSerialKey(input.serial, rec.serial)) return 'serialKey';
  return null;
}

const isRenting = (status: string) => /임대\s*중/.test(status ?? '');
const ymdOrEmpty = (v: string) => (/^\d{4}-\d{2}-\d{2}/.test(v ?? '') ? v.slice(0, 10) : '');

/** 후보 정렬 — 임대중 먼저 → 계약일 최근 먼저(날짜 없음은 뒤) → 기록 번호 큰 것 먼저(같으면 순서가 늘 같게) */
export function compareCandidates(
  a: { status: string; contractDate: string; rentalRow: number },
  b: { status: string; contractDate: string; rentalRow: number },
): number {
  const ra = isRenting(a.status) ? 0 : 1;
  const rb = isRenting(b.status) ? 0 : 1;
  if (ra !== rb) return ra - rb;
  const da = ymdOrEmpty(a.contractDate);
  const db = ymdOrEmpty(b.contractDate);
  if (da !== db) {
    if (!da) return 1;
    if (!db) return -1;
    return da < db ? 1 : -1;
  }
  return b.rentalRow - a.rentalRow;
}

export function sortCandidates<T extends { status: string; contractDate: string; rentalRow: number }>(list: readonly T[]): T[] {
  return [...list].sort(compareCandidates);
}

export type UnitRecordProblem = 'asset_differs' | 'serial_differs' | 'no_common';

/**
 * 보낼 때 서버 다시 확인(W7·§5-3 3번): 기기 값과 기록이 맞는지.
 * - 자산번호: 둘 다 있으면 같아야 함(한쪽이 비면 통과)
 * - S/N: 둘 다 있으면 serialKey 가 같아야 함(한쪽이 비면 통과)
 * - 그리고 적어도 하나(자산번호 같음 또는 S/N 열쇠 같음)는 실제로 맞아야 함 — 둘 다 "비어서 통과"면 이은 근거가 없음
 * 맞으면 null.
 */
export function checkUnitAgainstRecord(
  unit: { assetId: string; serial: string },
  rec: { assetCode: string; serial: string },
): UnitRecordProblem | null {
  const ua = normalizeAssetId(unit.assetId);
  const ra = normalizeAssetId(rec.assetCode);
  if (ua && ra && ua !== ra) return 'asset_differs';
  const us = serialKey(unit.serial);
  const rs = serialKey(rec.serial);
  if (us && rs && us !== rs) return 'serial_differs';
  if (!(ua && ua === ra) && !(us && us === rs)) return 'no_common';
  return null;
}

/**
 * 한 보고 안에서 같은 기기가 두 번 — 같은 자산번호 / 같은 S/N 열쇠 / 같은 임대리스트 기록. 뒤에 나온 기기 번호(0부터)와 이유.
 */
export function duplicateUnitProblems(
  units: readonly { assetId: string; serial: string; rentalRow: number | null }[],
): { index: number; message: string }[] {
  const out: { index: number; message: string }[] = [];
  const seenAsset = new Map<string, number>();
  const seenSerial = new Map<string, number>();
  const seenRow = new Map<number, number>();
  units.forEach((u, i) => {
    const a = normalizeAssetId(u.assetId);
    const s = serialKey(u.serial);
    if (a && seenAsset.has(a)) out.push({ index: i, message: `${seenAsset.get(a)! + 1}번 기기와 자산번호가 같아요(${a})` });
    else if (s && seenSerial.has(s)) out.push({ index: i, message: `${seenSerial.get(s)! + 1}번 기기와 S/N 이 같아요` });
    else if (u.rentalRow != null && seenRow.has(u.rentalRow))
      out.push({ index: i, message: `${seenRow.get(u.rentalRow)! + 1}번 기기와 같은 임대리스트 기록을 골랐어요` });
    if (a && !seenAsset.has(a)) seenAsset.set(a, i);
    if (s && !seenSerial.has(s)) seenSerial.set(s, i);
    if (u.rentalRow != null && !seenRow.has(u.rentalRow)) seenRow.set(u.rentalRow, i);
  });
  return out;
}
