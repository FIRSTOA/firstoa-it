/**
 * 오버홀 사양 — **"우리 기기 / 남의 기기" 판정 한 곳**(설계 docs/tasks/2026-12-16-overhaul-foreign-device.md §6·§8-1).
 * 순수(실행 import 는 같은 폴더 config.ts 만 — 화면·서버·창구·Node 시험이 같이 읽음). 로그 없음(업체명·자산번호가 섞임).
 *
 * ── 왜 이 파일이 있나(사용자 답 Q4) ──
 *   남의 기기(유지보수 계약 거래처 PC)도 **자산번호를 가질 수 있고**(절대 버리지 않음), 그 번호가 **우리 IT재고 번호와 겹칠 수 있음**.
 *   그래서 "남의 기기"라는 표시는 `device_owner` 칸 **하나뿐**이고, 새어 나가지 않게 막는 일은 전부 아래 불변식 F 가 한다.
 *
 * ── ★ 불변식 F ──
 *   **`asset_key`(자산번호)로 찾는 읽기는 전부 `device_owner='ours'` 로 좁힌다.**
 *   안 좁히면 남의 사양이 ① 우리 기기 "가장 최근 기록"이 되어 판·IT재고 반영·MAC 표시에 섞이고
 *   ② 영업웹 기기 상세(it-device/1) 견적에 실리고 ③ 오버홀사양 시트에 붙어 IT재고 O~Y(번호로 XLOOKUP)에 뜬다.
 *
 *   좁혀야 하는 읽기(= `store.ts` 의 `oursOnly()` 한 줄을 거치는 다섯 곳 — §8-2 목록이 기준):
 *     1 readOverhaulActiveByKeys   (readOverhaulLatestByKeys·판·저장 같은 날 확인·위치 적기·자산 상세 MAC 이 이것을 씀)
 *     2 readOverhaulLatestForExport(영업웹 기기 상세 창구)
 *     3 readOverhaulMirrorTodo     (시트 거울 — runOverhaulMirror 와 🔁 가 둘 다 지나감)
 *     4 readOverhaulIndex          (시트 들여오기 계획)
 *     5 countOverhaulMirrorPending (판 머리 "시트에 아직 못 적은 n")
 *   **일부러 안 좁히는 읽기**: readOverhaulRecent(최근 기록 목록에 남의 기기도 보여야 함) ·
 *     searchOverhaulRecords(2026-12-17 기록 찾기 — 업체명으로 찾는 일 자체가 남의 기기를 보려는 것.
 *       **화면에 보여 주기 전용**: 판·IT재고 반영·시트 거울·영업웹 창구에 그 결과를 먹이지 말 것) ·
 *     readOverhaulByIds·readOverhaulWorkMinutes·voidOverhaulRecordRow(전부 **id 로** 읽어 섞일 수 없음) ·
 *     readOverhaulActiveByForeignKeys(남의 기기 전용) ·
 *     readOverhaulForPcmView(2026-12-21 PC 유지보수 거래처 창 — 고객 PC 는 대부분 남의 기기라 자산번호로 읽되 일부러 안 좁힘.
 *       새 타입 OverhaulPcmViewRow(OverhaulSpecRow 아님) · import 는 lib/contracts/pcmDetail.ts 하나 · 요약 칸만 · **화면에 보여 주기 전용**).
 *   → **새 읽기를 만들 때 `asset_key` 로 좁히면 반드시 `oursOnly` 를 거칠 것.**
 *
 * 예시 값은 전부 가짜(A0001 · OO상사).
 */
import { isGenericSerial, overhaulAssetKey } from './config';

// ───────── 칸 이름·값(SQL 블록 E — supabase/overhaul_specs_schema.sql 과 같아야 함) ─────────

/** 남의 기기 표시 칸 — **표시는 이 칸 하나뿐** */
export const OVERHAUL_OWNER_COL = 'device_owner';
/** 업체명 칸(남의 기기일 때만 값이 있음) */
export const OVERHAUL_VENDOR_NAME_COL = 'vendor_name';
/** 남의 기기 같은 날 중복 막기 열쇠 칸 */
export const OVERHAUL_FOREIGN_KEY_COL = 'foreign_key';

/** 우리 기기 */
export const OWNER_OURS = 'ours' as const;
/** 남의 기기(고객 소유 — 유지보수 계약 거래처 PC) */
export const OWNER_FOREIGN = 'foreign' as const;

/** DB 검사 `device_owner in ('ours','foreign')` 와 같은 목록 */
export const OVERHAUL_OWNERS = [OWNER_OURS, OWNER_FOREIGN] as const;
export type OverhaulOwner = (typeof OVERHAUL_OWNERS)[number];

/**
 * 글자 길이(SQL 블록 E 의 check 와 같은 값 — 고치면 둘 다).
 * config.OVERHAUL_FIELD_MAX 와 같은 역할이지만, 남의 기기 관련 글자·판정을 **이 파일 한 곳**에 모으려고 여기 둡니다.
 */
export const OVERHAUL_VENDOR_NAME_MAX = 60;
export const OVERHAUL_FOREIGN_KEY_MAX = 120;

/** 업체명이 비었을 때 사람에게 보여 줄 한 줄(화면·창구·서버가 같은 글자를 쓰게) */
export const OVERHAUL_VENDOR_REQUIRED_TEXT = '업체명을 적어 주세요';

// ───────── 판정 ─────────

/**
 * 업체명 정리 — 보이지 않는 글자 → 빈칸 · 겹친 띄어쓰기 하나로 · 앞뒤 공백 뗌 · 60자까지.
 * **업체명 한 칸만** — 사람 이름·연락처·주소를 적는 칸이 아닙니다(설계 §7-1).
 */
export function cleanVendorName(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, OVERHAUL_VENDOR_NAME_MAX);
}

/** DB·화면에서 온 글자를 owner 값으로 — 모르는 글자·빈 칸(블록 E 전 DB 포함)은 'ours' */
export function toOverhaulOwner(v: unknown): OverhaulOwner {
  return v === OWNER_FOREIGN ? OWNER_FOREIGN : OWNER_OURS;
}

/** 남의 기기 줄인지 — DB 줄(`device_owner`)·화면 값(`owner`) 둘 다 받음(한 판정으로 쓰려고) */
export function isForeignRecord(
  row: { device_owner?: string | null; owner?: string | null } | null | undefined,
): boolean {
  if (!row) return false;
  const v = typeof row.device_owner === 'string' ? row.device_owner : row.owner;
  return v === OWNER_FOREIGN;
}

export type OwnerDecisionInput = {
  /**
   * 자산번호 — **판정에 쓰지 않습니다**(사용자 답 Q4: 남의 기기여도 번호를 그대로 저장).
   * 부르는 쪽이 기기 한 대 값을 통째로 넘길 수 있게 받아만 둡니다.
   */
  assetId?: string | null;
  /** 원문 `[업체명]` 블록 값(창구·붙여넣기) 또는 화면 `🏢 업체명` 칸 */
  vendorName?: string | null;
  /** 화면 칩에서 사람이 고른 값 — 없으면(창구·원문 그대로) 업체명이 있는지로 판정 */
  editOwner?: string | null;
};

export type OwnerDecision = {
  owner: OverhaulOwner;
  /** `ours` 면 늘 ''(DB 검사 `업체명이 있다 ⟺ 남의 기기`) */
  vendorName: string;
  /** 남의 기기로 골랐는데 업체명이 비었음 — 부르는 쪽이 그 줄만 거절(OVERHAUL_VENDOR_REQUIRED_TEXT) */
  needsVendor: boolean;
};

/**
 * 우리 기기 / 남의 기기 가르기(§6-1 표) — **서버는 화면 말을 안 믿고 늘 이 함수로 다시 판정**.
 *  editOwner 없음      : 업체명이 있으면 foreign, 없으면 ours
 *  editOwner 'foreign' : foreign(업체명 필수 — 비면 needsVendor)
 *  editOwner 'ours'    : ours(업체명은 **비움** — "업체명이 있다 ⟺ 남의 기기"가 DB 에서 참이 되게)
 * 자산번호는 어느 경우에도 안 버립니다(Q4).
 */
export function decideOwner(input: OwnerDecisionInput | null | undefined): OwnerDecision {
  const vendor = cleanVendorName(input?.vendorName);
  const picked = input?.editOwner;
  if (picked === OWNER_OURS) return { owner: OWNER_OURS, vendorName: '', needsVendor: false };
  if (picked !== OWNER_FOREIGN && vendor === '') return { owner: OWNER_OURS, vendorName: '', needsVendor: false };
  return { owner: OWNER_FOREIGN, vendorName: vendor, needsVendor: vendor === '' };
}

/** `AA:BB:CC:DD:EE:FF` 첫 하나(mac_address 칸은 `이름 MAC · 이름 MAC` 꼴이라 글자에서 뽑음) */
const MAC_RE = /[0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5}/;

function firstMacOf(text: string | null | undefined): string {
  const m = MAC_RE.exec(String(text ?? ''));
  return m ? m[0].toUpperCase() : '';
}

/**
 * 남의 기기 "같은 날 하나" 열쇠(§6-2) — `업체열쇠|종류:값`.
 *  업체열쇠 = overhaulAssetKey(업체명)  · 값 고르는 차례 = 자산번호 `A:` → 시리얼 `S:` → 첫 MAC `M:`
 *  종류 글자를 붙여 **번호와 시리얼이 우연히 같아도 안 섞이게**.
 * 값이 없거나 열쇠가 너무 길면 '' = **중복 막기 없음**(덜 막는 쪽이 안전 — 23514 로 저장이 통째로 거절되지 않게).
 * 시리얼은 기본값(조립PC BIOS 글자)이면 버리고, 남은 글자는 자산번호와 **같은 규칙**(overhaulAssetKey)으로 정리합니다
 * (withdrawal/serialKey 는 첫 낱말만 보고 O→0 까지 바꿔 더 느슨 — 중복 막기는 좁은 쪽이 안전).
 */
export function foreignKeyOf(input: {
  vendorName?: string | null;
  assetKey?: string | null;
  serialRaw?: string | null;
  macAddress?: string | null;
}): string {
  const vendorKey = overhaulAssetKey(cleanVendorName(input?.vendorName));
  if (!vendorKey) return '';
  const assetKey = overhaulAssetKey(input?.assetKey);
  const serialKey = isGenericSerial(input?.serialRaw) ? '' : overhaulAssetKey(input?.serialRaw);
  const mac = firstMacOf(input?.macAddress);
  const part = assetKey ? `A:${assetKey}` : serialKey ? `S:${serialKey}` : mac ? `M:${mac}` : '';
  if (!part) return '';
  const key = `${vendorKey}|${part}`;
  return key.length <= OVERHAUL_FOREIGN_KEY_MAX ? key : '';
}

/**
 * 넣기 전 값 검사(SQL 블록 E 의 check 와 같은 기준) — 문제가 있으면 쉬운 말, 없으면 null.
 * `업체명이 있다 ⟺ 남의 기기` 를 코드에서도 못 박아, 잘못 만든 줄이 "우리 기기"로 섞이지 않게 합니다.
 */
export function ownerValueProblem(r: {
  device_owner?: string | null;
  vendor_name?: string | null;
  foreign_key?: string | null;
}): string | null {
  if (r.device_owner === undefined && r.vendor_name === undefined && r.foreign_key === undefined) return null;
  const owner = r.device_owner ?? OWNER_OURS;
  const vendor = r.vendor_name ?? '';
  const foreignKey = r.foreign_key ?? '';
  if (owner !== OWNER_OURS && owner !== OWNER_FOREIGN) return '기기 주인 값이 이상해요';
  if (vendor.length > OVERHAUL_VENDOR_NAME_MAX) return `업체명은 ${OVERHAUL_VENDOR_NAME_MAX}자까지예요`;
  if (foreignKey.length > OVERHAUL_FOREIGN_KEY_MAX) return '남의 기기 열쇠가 너무 길어요';
  if (owner === OWNER_FOREIGN && vendor === '') return OVERHAUL_VENDOR_REQUIRED_TEXT;
  if (owner === OWNER_OURS && vendor !== '') return '우리 기기에는 업체명을 적지 않아요';
  if (owner === OWNER_OURS && foreignKey !== '') return '우리 기기에는 남의 기기 열쇠를 넣지 않아요';
  return null;
}
