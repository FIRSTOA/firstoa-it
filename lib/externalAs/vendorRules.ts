/**
 * 외부AS이관 — 유지보수업체 판정·이름 맞추기 · 순수(import 는 같은 폴더 region·gap(타입)·vendorTypes(타입)만 — 화면·서버 공용).
 * 설계 docs/tasks/2026-12-14-external-as-vendors.md G4(PC 업체 판정)·G12(이름 맞추기).
 *  - pcCareOf: PC유지보수 칸 글 → 'yes' | 'no' | 'unknown' (한 곳 — 화면·업체 없는 지역 셈 모두 이것만)
 *  - coopStatusOf: 협력상태 글 → 'active' | 'stopped' | 'checking'
 *  - vendorKey·sameVendor·matchTransferVendors: 복합기 백오피스(backoffice/src/lib/externalAsVendors.ts, 커밋 c698524)와 **같은 답**이 나게 옮겨 적음
 *    (다른 저장소라 import 안 함 — 백오피스가 고치면 같이 고칠 것). "이관 n"·업체 더하기 "비슷한 이름" 경고가 이 함수만 씀.
 * ②에서 실제 글자 종류별 개수를 보고 PC_CARE_* · COOP_* 꼴 목록을 맞춤(설계 §7 ②).
 */
import type { GapVendorLike } from './gap';
import { coverProvinces } from './region';
import type { ExternalAsVendor } from './vendorTypes';

// ───────── PC유지보수(G4) ─────────

export type PcCare = 'yes' | 'no' | 'unknown';

/** 불가 꼴 — 글 안에 있으면 불가("불가능"·"PC 불가"·"취급 안 함"·"미취급" 포함). 가능 꼴보다 먼저 봄("불가능" 안에 "가능"이 있음) */
const PC_CARE_NO_WORDS = /불가|안\s*함|미취급|없음/;
/** 불가 꼴 — 글 전체가 이 기호 하나 */
const PC_CARE_NO_EXACT: ReadonlySet<string> = new Set(['X', '×', '✕', '✗', 'N', 'NO', '-', '–', '—']);
/** 가능 꼴(참고 — 그 밖 글도 가능으로 봄: 글을 적어 둔 건 보통 조건부 가능, 표에 글 그대로 보임) */
export const PC_CARE_YES_EXAMPLES: readonly string[] = ['O', '○', '◯', '가능', 'Y', 'YES', '예', '있음', '취급', '✓', 'V'];

/**
 * PC유지보수 칸 판정(G4) — 빈칸 = 모름 · 불가 꼴 = 불가 · 가능 꼴·그 밖 글 = 가능.
 * 백오피스가 옮길 때 '가능'·'불가'·빈칸으로 맞추면 이 함수는 그대로 맞음.
 */
export function pcCareOf(raw: string | null | undefined): PcCare {
  // eslint-disable-next-line no-control-regex
  const s = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return 'unknown';
  if (PC_CARE_NO_WORDS.test(s)) return 'no';
  if (PC_CARE_NO_EXACT.has(s.toUpperCase())) return 'no';
  return 'yes';
}

// ───────── 협력상태(G4) ─────────

export type CoopStatus = 'active' | 'stopped' | 'checking';

/** 끊긴 업체(셈에서 뺌) — 띄어쓰기 무시 */
const COOP_STOPPED = /중단|거래중지|사용불가|해지/;
/** 셈에 넣는 값(띄어쓰기 무시) — 빈칸도 셈 */
const COOP_ACTIVE: ReadonlySet<string> = new Set(['사용가능']);

/** 협력상태 판정 — 중단·거래중지·사용불가·해지 꼴 = stopped · '사용가능'·빈칸 = active · 그 밖(신규검증 등) = checking */
export function coopStatusOf(raw: string | null | undefined): CoopStatus {
  // eslint-disable-next-line no-control-regex
  const s = String(raw ?? '').replace(/[\u0000-\u001f\u007f\s]/g, '');
  if (!s) return 'active';
  if (COOP_STOPPED.test(s)) return 'stopped';
  if (COOP_ACTIVE.has(s)) return 'active';
  return 'checking';
}

/** 업체 줄 → 업체 없는 지역 셈에 필요한 것만(gap.ts) */
export function toGapVendor(v: Pick<ExternalAsVendor, 'region' | 'pcCare' | 'coopStatus'>): GapVendorLike {
  return { coverProvinces: coverProvinces(v.region ?? ''), pcCare: pcCareOf(v.pcCare), status: coopStatusOf(v.coopStatus) };
}

// ───────── 이름 맞추기(G12 — 백오피스와 같은 답) ─────────

/** 업체 이름 맞추기용 — 띄어쓰기·(주)·주식회사·괄호 안(지역 등) 뗌, '오에이' = OA, 대문자 */
export function vendorKey(s: string | null | undefined): string {
  return (s ?? '')
    .replace(/주식회사|㈜|\(주\)/g, '')
    .replace(/\(.*?\)|（.*?）/g, '')
    .replace(/오에이/g, 'OA')
    .replace(/[\s·.,\-_/]/g, '')
    .toUpperCase();
}

/** 이관 기록의 업체 이름이 이 업체인지 — 같거나, 짧은 쪽이 3글자 이상이고 긴 쪽이 품음 */
export function sameVendor(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = vendorKey(a);
  const y = vendorKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.length >= 3 && l.includes(s);
}

// 괄호 안 지역 힌트 → 업체 지역 글(도·광역시) — 예: 'OO상사(전라도)' 는 전남·전북·광주 쪽 OO상사.
// 백오피스 REGION_HINTS 와 글자까지 같게 둠('대전/세종' 포함 — 업체 지역 글에 그 꼴이 들어 있으면 맞게).
const REGION_HINTS: ReadonlyArray<[RegExp, readonly string[]]> = [
  [/전라|호남/, ['전남', '전북', '광주']],
  [/경상|영남/, ['경남', '경북', '대구', '부산', '울산']],
  [/충청/, ['충남', '충북', '대전', '대전/세종', '세종']],
  [/경기|수도권/, ['경기', '서울', '인천']],
];

function regionHit(hint: string, region: string): boolean {
  if (!hint || !region) return false;
  for (const [re, list] of REGION_HINTS) if (re.test(hint)) return list.some((r) => region.includes(r));
  return region.includes(hint) || hint.includes(region);
}

/**
 * 이관 기록의 업체 이름 → 업체 줄들(같은 이름이 여러 지역에 있으면 괄호 지역 힌트로 좁힘, 좁혀 0이면 좁히기 전 그대로).
 * 업체 줄은 name·region 만 봄(region null = 빈 글).
 */
export function matchTransferVendors<V extends { name: string | null; region: string | null }>(
  transferVendor: string | null | undefined,
  vendors: readonly V[],
): V[] {
  const hits = vendors.filter((v) => sameVendor(transferVendor, v.name));
  if (hits.length <= 1) return hits;
  const hint = (transferVendor ?? '').match(/\(([^)]*)\)/)?.[1]?.trim() ?? '';
  const narrowed = hint ? hits.filter((v) => regionHit(hint, v.region ?? '')) : [];
  return narrowed.length ? narrowed : hits;
}
