import 'server-only';

/**
 * 오버홀 붙여넣기 조각 준비 · 새 기록 만들기(설계 docs/tasks/2026-12-15-overhaul-collect.md §1-5).
 * app/overhaul/actions.ts('use server' — async 함수만 export 가능)에 있던 것을 글자 그대로 옮김.
 * 화면 액션과 창구 라우트가 같은 결과를 내도록 여기 한 곳만 씀 — 사본을 만들지 말 것.
 */
import type { Asset } from '@/lib/types';
import {
  OVERHAUL_FIELD_MAX,
  overhaulAssetKey,
  type OverhaulCategory,
} from '@/lib/overhaulSpec/config';
import { isOverhaulPc } from '@/lib/overhaulSpec/judge';
import { macAddressText, parseOverhaulRaw } from '@/lib/overhaulSpec/parse';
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
  assetId: string;
  assetKey: string;
  find: OverhaulDeviceFind;
  stock?: Asset;
  category: OverhaulCategory;
  parts: OverhaulParts;
  summary: OverhaulSummary;
  serialRaw: string;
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
  const found = assetKey ? findOverhaulDevice(inv, assetId) : { find: 'not_found' as const };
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

  let problem: PasteBlockView['problem'] = '';
  if (block.format === 'headless') problem = 'headless';
  else if (block.tooLong) problem = 'too_long';
  else if (!assetKey || assetId.length > OVERHAUL_FIELD_MAX.asset_id) problem = 'no_asset_id';
  else if (parsed && !parsed.readable && !partsEdited) problem = 'unreadable';

  return {
    block,
    assetId,
    assetKey,
    find: found.find,
    stock,
    category,
    parts,
    summary,
    serialRaw: parsed ? serialText(parsed.serialRaw) : '',
    // MAC 은 부품을 못 읽는 판에서도 읽음(parse.ts). macAddressText 가 이미 200자 안이지만 서버에서 한 번 더 자름
    macAddress: parsed ? macAddressText(parsed.nics).slice(0, OVERHAUL_FIELD_MAX.mac_address) : '',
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
  return {
    asset_id: p.assetId,
    asset_key: p.assetKey,
    raw_asset_id: p.block.rawAssetId,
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
    serial_check: j.serial.state,
    raw_format: p.block.format === 'headless' ? 'other' : p.block.format,
    raw_hash: p.rawHash,
    parse_version: OVERHAUL_PARSE_VERSION,
    source: 'app',
    sheet_fingerprint: null,
    sheet_row_hint: null,
    mirror_state: mirrorOn ? 'pending' : 'off', // M14 — 꺼진 동안 만든 기록은 off(나중에 켜도 안 붙임)
    mirror_written: {},
    mirrored_at: null,
    created_by: worker,
  };
}
