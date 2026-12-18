import 'server-only';

/**
 * 오버홀 붙여넣기 조각 준비 · 새 기록 만들기(설계 docs/tasks/2026-12-15-overhaul-collect.md §1-5).
 * app/overhaul/actions.ts('use server' — async 함수만 export 가능)에 있던 것을 글자 그대로 옮김.
 * 화면 액션과 창구 라우트가 같은 결과를 내도록 여기 한 곳만 씀 — 사본을 만들지 말 것.
 *
 * 남의 기기(2026-12-16, 설계 docs/tasks/2026-12-16-overhaul-foreign-device.md §8-3):
 *   업체명이 있으면 `foreign` → **findOverhaulDevice 를 아예 안 부름**(find 'foreign' · stock 없음 · category '')
 *   → 번호가 우리 IT재고 번호와 겹쳐도 "우리 기기 정보"가 섞이지 않음. 기록은 **늘 mirror_state 'off'**(시트에 영영 안 붙음).
 */
import type { Asset } from '@/lib/types';
import {
  OVERHAUL_FIELD_MAX,
  overhaulAssetKey,
  type OverhaulCategory,
} from '@/lib/overhaulSpec/config';
import { isOverhaulPc } from '@/lib/overhaulSpec/judge';
import { decideOwner, foreignKeyOf, OWNER_FOREIGN, type OverhaulOwner } from '@/lib/overhaulSpec/owner';
import { macAddressText, parseOverhaulRaw } from '@/lib/overhaulSpec/parse';
import { rawVendorOf } from '@/lib/overhaulSpec/paste';
import { overhaulRawHash } from '@/lib/overhaulSpec/rawStore';
import { OVERHAUL_PARSE_VERSION } from '@/lib/overhaulSpec/sheetSource';
import { findOverhaulDevice, type OverhaulInventory } from '@/lib/overhaulSpec/source';
import type { NewOverhaulRecord } from '@/lib/overhaulSpec/store';
import { parseWorkTime } from '@/lib/overhaulSpec/workTime';
import { applySlotEdits, cleanPartText, emptyParts, OVERHAUL_PART_FIELDS, serialText, summarizeOverhaul, summaryFromSlots } from '@/lib/overhaulSpec/summary';
import type {
  DeviceJudgement,
  OverhaulDeviceFind,
  OverhaulParts,
  OverhaulSaveEdit,
  OverhaulSlots,
  OverhaulSummary,
  PasteBlock,
  PasteBlockView,
} from '@/lib/overhaulSpec/types';

export const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

export type Prepared = {
  block: PasteBlock;
  /** 자산번호 — **남의 기기도 그대로 가짐**(사용자 답 Q4 — 어느 경우에도 안 버림) */
  assetId: string;
  assetKey: string;
  /** 우리 기기 / 남의 기기(owner.ts decideOwner — 화면 칩이 없으면 원문 `[업체명]`) */
  owner: OverhaulOwner;
  /** 업체명 — 남의 기기일 때만(우리 기기는 늘 '') */
  vendorName: string;
  /** 남의 기기 같은 날 열쇠(§6-2) — 우리 기기는 늘 '' */
  foreignKey: string;
  /** 남의 기기면 늘 'foreign'(IT재고를 안 봄) */
  find: OverhaulDeviceFind;
  stock?: Asset;
  category: OverhaulCategory;
  parts: OverhaulParts;
  summary: OverhaulSummary;
  serialRaw: string;
  /**
   * 원문 `[시리얼]` 토막의 **둘째 줄부터**(§11-3, 2026-12-18) — 저장은 안 하고 judge 에만 같이 넘김.
   * 메인보드 S/N·`BIOS` 말고 다른 자리에 적힌 번호가 IT재고와 맞는 경우가 있어서. 비면 예전과 똑같이 serialRaw 하나로만 봄.
   */
  serialAlts: string[];
  /** MAC 주소 한 칸 글자(원문 `[MAC 주소]` 토막 — 2026-12-12). 없으면 '' */
  macAddress: string;
  power: string;
  caseName: string;
  /** 소요시간(분) — null = 안 적음 */
  workMinutes: number | null;
  /** 소요시간 글을 못 읽음(그 기기는 저장 안 함) */
  workTimeError: string;
  rawHash: string;
  problem: PasteBlockView['problem'];
  slotErrors: string[];
};

export function prepareBlock(block: PasteBlock, inv: OverhaulInventory, edit: OverhaulSaveEdit | undefined): Prepared {
  const parsed = block.format === 'headless' ? null : parseOverhaulRaw(block.text);
  const editedId = edit && typeof edit.assetId === 'string' ? str(edit.assetId, OVERHAUL_FIELD_MAX.asset_id + 1) : undefined;
  const assetId = (editedId ?? block.rawAssetId).normalize('NFKC').trim();
  const assetKey = overhaulAssetKey(assetId);

  // 우리 기기 / 남의 기기 — 화면 칩(edit.owner)이 있으면 그 뜻대로, 없으면 원문 [업체명] 으로.
  // **화면 말을 그대로 믿지 않고 늘 decideOwner 로 다시 판정**(§6-1) — 'ours' 를 고르면 업체명이 비워짐.
  const rawVendor = block.format === 'headless' ? '' : rawVendorOf(block.text, block.format);
  const picked = decideOwner({
    assetId,
    vendorName: typeof edit?.vendorName === 'string' ? edit.vendorName : rawVendor,
    editOwner: edit?.owner,
  });
  const foreign = picked.owner === OWNER_FOREIGN;

  // 남의 기기는 IT재고를 **아예 안 봄**(§8-3) — 번호가 우리 번호와 겹쳐도 우리 기기 사양·위치·시리얼이 섞이지 않게
  const found = foreign
    ? { find: 'foreign' as const }
    : assetKey
      ? findOverhaulDevice(inv, assetId)
      : { find: 'not_found' as const };
  const stock = found.find === 'found' ? found.asset : undefined;
  const category: OverhaulCategory = stock && isOverhaulPc(stock.category) ? stock.category : '';

  // 부품: 읽은 값 위에 사람이 고친 칸(✎)만
  const base = parsed ? summarizeOverhaul(parsed, category) : null;
  const parts: OverhaulParts = base ? { ...base.parts } : emptyParts();
  let partsEdited = false;
  if (edit?.parts && typeof edit.parts === 'object') {
    for (const f of OVERHAUL_PART_FIELDS) {
      const v = (edit.parts as Record<string, unknown>)[f.key];
      if (typeof v === 'string') {
        parts[f.key] = cleanPartText(f.key, v);
        if (parts[f.key]) partsEdited = true;
      }
    }
  }
  const baseSlots: OverhaulSlots = base ? base.slots : ['?', '?', '?', '?', '?', '?'];
  const edited = Array.isArray(edit?.slots) ? edit.slots.slice(0, 6).map((s) => (typeof s === 'string' ? s : undefined)) : undefined;
  const { slots, errors } = applySlotEdits(baseSlots, edited);
  const summary = summaryFromSlots(parts, slots, category);

  const wt = parseWorkTime(edit?.workTime);

  const serialRaw = parsed ? serialText(parsed.serialRaw) : '';
  // 다른 자리에서 읽은 시리얼(§11-3) — serialText 로 같이 다듬되 빈 값·serialRaw 와 같은 값은 뺌
  const serialAlts = parsed
    ? parsed.serialAlts.map((v) => serialText(v)).filter((v, i, a) => v !== '' && v !== serialRaw && a.indexOf(v) === i)
    : [];
  // MAC 은 부품을 못 읽는 판에서도 읽음(parse.ts). macAddressText 가 이미 200자 안이지만 서버에서 한 번 더 자름
  const macAddress = parsed ? macAddressText(parsed.nics).slice(0, OVERHAUL_FIELD_MAX.mac_address) : '';

  let problem: PasteBlockView['problem'] = '';
  if (block.format === 'headless') problem = 'headless';
  else if (block.tooLong) problem = 'too_long';
  // 번호 없음은 **우리 기기만** 막음 — 남의 기기는 번호가 없어도 업체명으로 기록함(§3 상황 3)
  else if (assetId.length > OVERHAUL_FIELD_MAX.asset_id || (!assetKey && !foreign)) problem = 'no_asset_id';
  else if (picked.needsVendor) problem = 'no_vendor';
  else if (parsed && !parsed.readable && !partsEdited) problem = 'unreadable';

  return {
    block,
    assetId,
    assetKey,
    owner: picked.owner,
    vendorName: picked.vendorName,
    // 남의 기기 같은 날 중복 막기 열쇠(§6-2) — 우리 기기는 늘 ''(DB 검사)
    foreignKey: foreign ? foreignKeyOf({ vendorName: picked.vendorName, assetKey, serialRaw, macAddress }) : '',
    find: found.find,
    stock,
    category,
    parts,
    summary,
    serialRaw,
    serialAlts,
    macAddress,
    power: cleanPartText('power', str(edit?.power, OVERHAUL_FIELD_MAX.power + 10)),
    caseName: cleanPartText('case_name', str(edit?.caseName, OVERHAUL_FIELD_MAX.case_name + 10)),
    workMinutes: wt.ok ? wt.minutes : null,
    workTimeError: wt.ok ? '' : wt.error,
    rawHash: overhaulRawHash(block.text),
    problem,
    slotErrors: errors,
  };
}

export function newRecordOf(p: Prepared, date: string, worker: string, j: DeviceJudgement, mirrorOn: boolean): NewOverhaulRecord {
  const foreign = p.owner === OWNER_FOREIGN;
  return {
    asset_id: p.assetId,
    asset_key: p.assetKey,
    raw_asset_id: p.block.rawAssetId,
    device_owner: p.owner,
    vendor_name: p.vendorName,
    foreign_key: p.foreignKey,
    overhaul_date: date,
    category: p.category,
    gubun: p.summary.gubun,
    os: p.parts.os,
    cpu: p.parts.cpu,
    board: p.parts.board,
    memory: p.parts.memory,
    gpu: p.parts.gpu,
    ssd: p.parts.ssd,
    hdd: p.parts.hdd,
    power: p.power,
    case_name: p.caseName,
    worker,
    spec_label: p.summary.specLabel,
    spec_unknown: p.summary.unknown,
    serial_raw: p.serialRaw,
    mac_address: p.macAddress,
    // 남의 기기는 IT재고를 안 봐서 시리얼을 대조할 상대가 없음 → 판정 안 함('')
    serial_check: foreign ? '' : j.serial.state,
    raw_format: p.block.format === 'headless' ? 'other' : p.block.format,
    raw_hash: p.rawHash,
    parse_version: OVERHAUL_PARSE_VERSION,
    source: 'app',
    sheet_fingerprint: null,
    sheet_row_hint: null,
    // M14 — 거울이 꺼진 동안 만든 기록은 off(나중에 켜도 안 붙임).
    // **남의 기기는 거울이 켜져 있어도 늘 off**(§8-3 — 오버홀사양 시트에 영영 안 붙임). 이 분기는 여기 한 곳.
    mirror_state: foreign || !mirrorOn ? 'off' : 'pending',
    mirror_written: {},
    mirrored_at: null,
    created_by: worker,
  };
}
