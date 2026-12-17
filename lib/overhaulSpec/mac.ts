/**
 * 오버홀 사양 — MAC 주소로 "같은 기기인가" 보기(순수 — Node 로 바로 시험 가능).
 * 설계 docs/tasks/2026-12-18-overhaul-auto-collect.md §4-2(Q2·Q3).
 *
 *  - 글자(`it_overhaul_specs.mac_address` — 예 `이더넷 2 58:11:22:D3:EE:7B · Wi-Fi 00:11:22:33:44:55`)에서 MAC 꼴만 뽑음.
 *    이름·`·`·`…` 는 버림. 정규식은 parse.ts 의 MAC_RE **를 가져다 씀**(사본 금지).
 *  - **열쇠에서 빼는 MAC**: ① 가상 랜카드(VMware·Hyper-V·VirtualBox 등 알려진 앞 3토막) ② 랜덤·임시 MAC(첫 토막 둘째 글자가 2·6·A·E —
 *    윈도우 "임의 하드웨어 주소"·와이파이 랜덤화). 복제 이미지로 만든 PC 끼리 가상 MAC 이 같아 서로 같은 기기로 보이는 것을 막으려고.
 *  - 남은 MAC 이 **하나라도 겹치면 같은 기기**(사용자 말 그대로). 겹치는 기기가 둘 이상이거나 번호가 다르면 판정은 autoRules.ts 가 보류로.
 * `owner.ts firstMacOf` 는 남의 기기 열쇠(foreign_key) 글자라 **안 건드림**.
 */
import { MAC_RE } from './parse';

/** 알려진 가상 랜카드 앞 3토막(대문자, 콜론 꼴) */
export const VIRTUAL_MAC_PREFIXES: readonly string[] = [
  '00:05:69', // VMware
  '00:0C:29', // VMware
  '00:1C:14', // VMware
  '00:50:56', // VMware
  '00:15:5D', // Microsoft Hyper-V
  '08:00:27', // VirtualBox
  '00:16:3E', // Xen
  '00:1C:42', // Parallels
  '52:54:00', // QEMU/KVM
  '0A:00:27', // VirtualBox Host-Only
];

const MAC_GLOBAL = new RegExp(MAC_RE.source, 'g');

/** 글자 → MAC 목록(대문자·콜론, 순서 그대로, 겹침 뺌) — 가상·랜덤도 그대로 담김 */
export function macListOf(text: string | null | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const src = String(text ?? '');
  for (const m of src.matchAll(MAC_GLOBAL)) {
    const mac = m[0].replace(/-/g, ':').toUpperCase();
    if (seen.has(mac)) continue;
    seen.add(mac);
    out.push(mac);
  }
  return out;
}

/** 랜덤·임시(로컬 관리) MAC — 첫 토막의 둘째 글자가 2·6·A·E */
export function isRandomMac(mac: string): boolean {
  const c = String(mac ?? '').charAt(1).toUpperCase();
  return c === '2' || c === '6' || c === 'A' || c === 'E';
}

/** 알려진 가상 랜카드 */
export function isVirtualMac(mac: string): boolean {
  const head = String(mac ?? '').toUpperCase().slice(0, 8);
  return VIRTUAL_MAC_PREFIXES.includes(head);
}

/** 같은 기기 판정에 쓸 MAC(가상·랜덤 뺌) */
export function macKeysOf(text: string | null | undefined): string[] {
  return macListOf(text).filter((m) => !isVirtualMac(m) && !isRandomMac(m));
}

/** 두 글자의 열쇠 MAC 이 하나라도 겹치면 같은 기기 */
export function sameDeviceByMac(a: string | null | undefined, b: string | null | undefined): boolean {
  const ka = new Set(macKeysOf(a));
  if (!ka.size) return false;
  return macKeysOf(b).some((m) => ka.has(m));
}

/** MAC 이 가리키는 기기 판정 */
export type MacMatch =
  /** 열쇠 MAC 이 없음(옛 판 원문·가상 랜카드뿐)이거나 지난 기록에 겹치는 것이 없음 — MAC 으로는 아무 말도 안 함 */
  | { kind: 'none' }
  /** 겹치는 기록이 전부 이 번호의 기기 */
  | { kind: 'same' }
  /** 겹치는 기록이 다른 번호 하나를 가리킴(번호가 틀렸을 수 있음) */
  | { kind: 'other'; otherKey: string }
  /** 겹치는 기록이 번호 둘 이상을 가리킴(도킹·USB 랜을 돌려 씀 등) */
  | { kind: 'many' };

/**
 * 이 기기의 MAC 글자와 지난 기록들(자산번호 열쇠 + MAC 글자)을 견줌.
 * `past` 는 **우리 기기 기록만**(store.readOverhaulByMacKeys 가 oursOnly) — 남의 기기를 섞으면 안 됨(불변식 F).
 */
export function matchByMac(
  ownMacText: string | null | undefined,
  ownAssetKey: string,
  past: readonly { assetKey: string; macAddress: string }[],
): MacMatch {
  const own = new Set(macKeysOf(ownMacText));
  if (!own.size) return { kind: 'none' };
  const keys = new Set<string>();
  for (const r of past) {
    if (!r.assetKey) continue;
    if (macKeysOf(r.macAddress).some((m) => own.has(m))) keys.add(r.assetKey);
  }
  if (!keys.size) return { kind: 'none' };
  if (keys.size >= 2) return { kind: 'many' };
  const only = [...keys][0];
  return only === ownAssetKey ? { kind: 'same' } : { kind: 'other', otherKey: only };
}
