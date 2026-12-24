'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getWithdrawalRewriteHead,
  listWithdrawalLocations,
  lookupWithdrawalSpecs,
  previewWithdrawalStock,
  submitWithdrawalReport,
} from '@/app/withdrawal/actions';
import PasteDropZone from '@/components/PasteDropZone';
import PhotoLightbox from '@/components/PhotoLightbox';
import { resizeImageFile } from '@/lib/imageResize';
import type { SalesImportRouteResult } from '@/lib/salesConfirms/types';
import {
  WITHDRAWAL_CONFIRM_MAX,
  WITHDRAWAL_FIELD_MAX,
  WITHDRAWAL_KAKAO_ENABLED,
  WITHDRAWAL_KAKAO_ROOM,
  WITHDRAWAL_LOOKUP_MANY_MAX,
  WITHDRAWAL_MAX_UNITS,
  WITHDRAWAL_MISSING_BULK_REASON,
  WITHDRAWAL_MISSING_TEXT_MAX,
  WITHDRAWAL_NOTE_MAX,
  WITHDRAWAL_PHOTO_MAX_BYTES,
  WITHDRAWAL_PHOTO_MAX_COUNT,
  WITHDRAWAL_PHOTO_MAX_DIM,
  WITHDRAWAL_PHOTO_QUALITY,
  WITHDRAWAL_REASON_CHIPS,
  WITHDRAWAL_STOCK_ENABLED,
  WITHDRAWAL_STOCK_LOCATION_MAX,
  WITHDRAWAL_UNIT_NOTE_MAX,
} from '@/lib/withdrawal/config';
import {
  autoMatchLine,
  checkUnitLines,
  cleanAccessories,
  confirmLineStatuses,
  confirmProgress,
  earlierMissingByLine,
  lineLabel,
  lineRefKey,
  messageConfirmParts,
  remainingLineProblems,
  resolveLineRef,
  resolveMissing,
} from '@/lib/withdrawal/confirmMatch';
import { companyAckSig, companyOtherLabel, companyOthers, type CompanyOther } from '@/lib/withdrawal/companyCheck';
import { confirmNoLines, itLines } from '@/lib/withdrawal/confirmLines';
import { entriesFromResponse, idsToLookup, specCellFor, type SpecEntry } from '@/lib/withdrawal/specView';
import { checkUnitAgainstRecord, duplicateUnitProblems, normalizeAssetId, sameAssetId } from '@/lib/withdrawal/matchRules';
import { buildWithdrawalMessage, correctionTarget, isValidYmd, kstToday } from '@/lib/withdrawal/message';
import {
  autoHeadFill,
  autoLinkedLabel,
  autoLinkSkipText,
  mergeReads,
  photoReadSummary,
  photoSureFor,
  placePhotoDevices,
  planAutoLinks,
  seenDeviceKeys,
  type AutoLinkCard,
  type AutoLinkContext,
  type AutoLinkDecision,
  type OcrFix,
  type PhotoDevice,
  type PhotoFill,
  type PhotoReadView,
} from '@/lib/withdrawal/photoPlace';
import { sameSerialKey } from '@/lib/withdrawal/serialKey';
import { defaultStockLocation, isPcCategory, STOCK_LOCATION_REQUIRED_MESSAGE } from '@/lib/withdrawal/stockRules';
import type {
  ConfirmEarlierLine,
  ConfirmEarlierMissing,
  ConfirmLine,
  ConfirmLineRef,
  ConfirmLineView,
  ConfirmLookupRequest,
  ConfirmLookupResult,
  MissingReason,
  MissingUnit,
  RentalCandidate,
  RentalLookupManyResult,
  RentalLookupResult,
  ReturnConfirm,
  ReturnConfirmView,
  WithdrawalCategory,
  WithdrawalCondition,
  WithdrawalDraft,
  WithdrawalPhoto,
  WithdrawalReport,
  WithdrawalStockPreviewRow,
  WithdrawalSubmitFail,
} from '@/lib/withdrawal/types';
import { loadAuthor, loadDraft, removeDraft, saveAuthor, saveDraft, type StoredFlow, type StoredHead, type StoredRewrite } from './draftStorage';
import WithdrawalDetail, { type WithdrawalNotice } from './WithdrawalDetail';
import ConfirmChecklist, { type ChecklistActual, type ChecklistRow } from './ui/ConfirmChecklist';
import ConfirmImageCard from './ui/ConfirmImageCard';
import ConfirmMatchBox from './ui/ConfirmMatchBox';
import ConfirmPicker from './ui/ConfirmPicker';
import { useConfirmImages } from './useConfirmImages';
import { ymdShort } from './ui/cfFormat';
import PhotoReadBox from './ui/PhotoReadBox';
import PhotoStrip from './ui/PhotoStrip';
import { staleRentalNotice, type LookupView } from './ui/RentalMatchBox';
import SendPreview, { TestModeBand } from './ui/SendPreview';
import { StockPreviewRows } from './ui/StockBox';
import UnitCard, { type UnitFields } from './ui/UnitCard';
import VendorMixBox from './ui/VendorMixBox';
import { photoNotesFor, readEntriesOf, toReadView, usePhotoReads } from './usePhotoReads';
import { lineModel, lookupRequestKey, pickerFindRequest, reasonFromLabel, unitFindRequest } from './wdFormat';

/** 입력 멈추고 이만큼 뒤에 찾기(임대리스트·확인서 — 설계 W5, 전송량) */
const LOOKUP_DELAY_MS = 450;
const PHOTO_PARALLEL = 3;
const MSG_MISSING_TABLE =
  '반출 보고 표가 아직 없어요 — Supabase SQL Editor 에서 supabase/withdrawal_schema.sql 을 먼저 실행해 주세요. 실행하기 전엔 사진도 올릴 수 없어요.';
const MSG_BLOCK_C =
  '표(SQL 블록 C)를 아직 실행하지 않아 영업 확인서로는 보낼 수 없어요. 지금은 ‘확인서 없이 쓰기’만 돼요 — Supabase SQL Editor 에서 supabase/withdrawal_schema.sql 맨 끝 블록 C 를 먼저 실행해 주세요.';

type CfLookupView = { status: 'idle' } | { status: 'loading' } | { status: 'done'; result: ConfirmLookupResult };

/** (2026-12-02 대신 쓰기) getWithdrawalRewriteHead 성공 머리 — 옛 보고 회수일·업체·대수·취소됨·정정 줄 재료(correction) */
export type RewriteHead = Extract<Awaited<ReturnType<typeof getWithdrawalRewriteHead>>, { ok: true }>['head'];
/** 새 보고 화면 파란 띠(대신하는 취소된 보고) — page 가 처음 값을 읽어 넘김, 없으면 화면이 1번 읽음. id = 옛 보고 id */
export type RewriteHeadState =
  | { status: 'loading'; id: string }
  | { status: 'done'; id: string; head: RewriteHead }
  | { status: 'error'; id: string; message: string };

type Unit = UnitFields & {
  /** 화면 안에서만 쓰는 열쇠(서버 기기 열쇠와 다름) */
  uid: string;
  chosen: RentalCandidate | null;
  lookup: LookupView;
  /** 이 찾기 결과가 어떤 입력으로 나온 것인지(늦게 온 응답 버리기) */
  lookupQ: string;
  showNoMatch: boolean;
  /** 보내기 때 서버가 돌려준 이 기기 문제(badUnits·needRecheck) — 칸을 고치면 지움 */
  serverMsg: string;
  // ── 2026-12-01 확인서 먼저 ──
  /** 이 기기가 들어온 확인서 줄(확인서 밖 기기는 null) — lineKey 는 늘 지금 확인서의 열쇠 */
  confirmLine: ConfirmLineRef | null;
  /** 확인서 값과 다른데 ☑ 확인(P11) — 번호를 바꾸면 풀림 */
  lineAck: boolean;
  condition: WithdrawalCondition;
  accessories: string[];
  note: string;
  /** 확인서 밖 기기의 영업 확인서 찾기(ConfirmMatchBox) */
  cf: CfLookupView;
  /** cf 결과가 어떤 요청으로 나온 것인지(같은 값이면 다시 안 부름) */
  cfQ: string;
  /** 칸 위 안내 한 줄(확인서에서 옮겨 옴 등) */
  info: string;
  // ── 2026-12-02 ③ IT재고 위치 ──
  /** IT재고에 넣을지(false = `재고 안 바꿈`) */
  stockWant: boolean;
  /** 넣을 위치 — 데스크탑·노트북은 칩 값, 모니터는 사람이 적은 선반 위치(정상이면 빈 칸으로 시작) */
  stockLocation: string;
  /** 사람이 위치를 직접 골랐음 — true 면 상태를 바꿔도 위치가 안 따라감 */
  locationTouched: boolean;
  // ── 2026-12-02 사진으로 기기 채우기(확인서 없이 쓰기 — 없으면 손으로 쓴 카드) ──
  /** 이 카드를 만든·채운 사진 경로(사진으로 만든 카드만 — 손으로 친 카드에 빈 칸만 채운 경우는 없음) */
  fromPhotos?: string[];
  /** 사진으로 저절로 이은 기록(L8·L18 — 보낼 때 via 'photo_auto') */
  autoLinked?: boolean;
  /** 사진 카드의 번호를 사람이 고침(또는 저절로/손으로 이은 기록을 `다시 고르기`) → 그 뒤로는 예전처럼 하나씩 찾기 */
  photoTyped?: boolean;
  /** 품목이 사진(또는 ＋ 때 앞 카드)에서 짐작한 값 — 사람이 칩으로 고르면 false */
  categoryGuessed?: boolean;
};

type SectionKey = 'photos' | 'confirm' | 'units' | 'people' | 'preview';
type Problem = { sec: SectionKey; text: string; target?: string };
type Flash = { tone: 'info' | 'warn'; text: string };

let uidSeq = 0;
const newUid = () => `u${Date.now().toString(36)}${(uidSeq++).toString(36)}`;
/** 모니터 위치 칸의 <datalist> id — Form 이 한 번만 그림 */
const LOCATION_LIST_ID = 'wd-stock-locations';
/** 상태로 정해지는 기본 위치(정상 PC = 오버홀대기, 고장·파손 = 수리대기, 정상 모니터 = 빈 칸 — 사람이 적음) */
const autoLocation = (category: UnitFields['category'], condition: WithdrawalCondition): string => (category ? defaultStockLocation(category, condition) : '');
const blankUnit = (category: UnitFields['category'] = '', uid: string = newUid()): Unit => ({
  uid,
  category,
  model: '',
  assetId: '',
  serial: '',
  broken: false,
  notInList: false,
  chosen: null,
  lookup: { status: 'idle' },
  lookupQ: '',
  showNoMatch: false,
  serverMsg: '',
  confirmLine: null,
  lineAck: false,
  condition: '정상',
  accessories: [],
  note: '',
  cf: { status: 'idle' },
  cfQ: '',
  info: '',
  stockWant: true,
  stockLocation: autoLocation(category, '정상'),
  locationTouched: false,
});

/** 사람이 위치를 안 골랐으면 상태·품목에 맞는 기본값으로(고른 뒤엔 그대로) */
function syncLoc(u: Unit): Unit {
  if (u.locationTouched) return u;
  const loc = autoLocation(u.category, u.condition);
  return u.stockWant && u.stockLocation === loc ? u : { ...u, stockWant: true, stockLocation: loc };
}
/** 품목이 PC ↔ 모니터로 바뀌면 직접 고른 위치는 의미가 없으니 기본값부터 다시 */
function relocate(prevCategory: UnitFields['category'], u: Unit): Unit {
  const groupChanged = prevCategory !== u.category && (!prevCategory || !u.category || isPcCategory(prevCategory) !== isPcCategory(u.category));
  return syncLoc(groupChanged ? { ...u, locationTouched: false } : u);
}
/** 사람이 위치 칸을 눌렀을 때 — 직접 고침 표시 */
function applyStockPatch(u: Unit, patch: { stockWant?: boolean; stockLocation?: string }): Unit {
  if (patch.stockWant === undefined && patch.stockLocation === undefined) return u;
  return {
    ...u,
    stockWant: patch.stockWant ?? u.stockWant,
    stockLocation: (patch.stockLocation ?? u.stockLocation).slice(0, WITHDRAWAL_STOCK_LOCATION_MAX),
    locationTouched: true,
  };
}
const isBlankUnit = (u: Unit) =>
  !u.confirmLine && !u.assetId.trim() && !u.serial.trim() && !u.model.trim() && !u.chosen && !u.notInList && !u.note.trim() && !u.accessories.length;
const queryOf = (assetId: string, serial: string) => `${assetId.trim().toUpperCase()}|${serial.trim()}`;
const blankHead = (): StoredHead => ({
  reportDate: kstToday(),
  company: '',
  companyFull: '',
  region: '',
  leaseNo: '',
  requester: '',
  reasonChip: '',
  reasonText: '',
  author: '',
  note: '',
});

/** 사유 = 칩 + 글(서버엔 한 칸) */
const composeReason = (h: Pick<StoredHead, 'reasonChip' | 'reasonText'>) => [h.reasonChip, h.reasonText.trim()].filter(Boolean).join(' — ');

const CHOSEN_PROBLEM: Record<NonNullable<ReturnType<typeof checkUnitAgainstRecord>>, string> = {
  asset_differs: '적은 자산번호가 고른 기록과 달라요 — 번호를 고치거나 다시 골라 주세요.',
  serial_differs: '적은 S/N 이 고른 기록과 달라요 — S/N 을 고치거나 다시 골라 주세요.',
  no_common: '자산번호·S/N 이 고른 기록과 이어지지 않아요 — 다시 골라 주세요.',
};

function chosenProblemOf(u: Unit): string | null {
  if (!u.chosen) return null;
  const p = checkUnitAgainstRecord({ assetId: u.assetId, serial: u.serial }, u.chosen);
  return p ? CHOSEN_PROBLEM[p] : null;
}

const approxBytes = (base64: string) => Math.floor((base64.length * 3) / 4);
const stripUnitNo = (m: string) => m.replace(/^\d+번 기기:\s*/, '');
const rowDomId = (confirmId: string, lineKey: string) => `wd-cf-row-${confirmId}-${lineKey}`;

/** 이 보고의 기기가 차지한 확인서 줄 — lineRefKey(지금 열쇠) → 기기 순서 */
function takenMap(list: readonly Unit[], confirms: readonly ReturnConfirm[]): Map<string, number> {
  const out = new Map<string, number>();
  list.forEach((u, i) => {
    const hit = resolveLineRef(confirms, u.confirmLine);
    if (!hit) return;
    const k = lineRefKey({ confirmId: hit.confirm.id, lineKey: hit.line.lineKey });
    if (!out.has(k)) out.set(k, i);
  });
  return out;
}

/**
 * 기기를 확인서 줄로(P10) — 비었거나 예전 줄에서 미리 채운 값 그대로인 칸만 새 줄 값으로, 사람이 친 값은 그대로.
 * 임대리스트 고른 기록·없음 체크는 뗌(확인서 줄 기기는 서버가 순번으로 붙임 — P12·P13).
 */
function retarget(u: Unit, old: ConfirmLine | null, confirmId: string, line: ConfirmLine): Unit {
  const lineAsset = normalizeAssetId(line.assetId).slice(0, WITHDRAWAL_FIELD_MAX.assetId);
  const lineSerial = line.serial.slice(0, WITHDRAWAL_FIELD_MAX.serial);
  const assetId = !u.assetId.trim() || (old && sameAssetId(u.assetId, old.assetId)) ? lineAsset : u.assetId;
  const serial = !u.serial.trim() || (old && sameSerialKey(u.serial, old.serial)) ? lineSerial : u.serial;
  const model = !u.model.trim() || (old && u.model === lineModel(old)) ? lineModel(line) || u.model : u.model;
  const category = line.category || u.category;
  return relocate(u.category, {
    ...u,
    category,
    model,
    assetId,
    serial,
    confirmLine: { confirmId, lineKey: line.lineKey },
    lineAck: false,
    accessories: cleanAccessories(category, u.accessories),
    chosen: null,
    notInList: false,
    showNoMatch: false,
    lookup: { status: 'idle' },
    lookupQ: '',
    cf: { status: 'idle' },
    cfQ: '',
    serverMsg: '',
  });
}

/** 확인서 줄 → 새 기기(확인서 값으로 미리 채움 — P14) */
function unitFromLine(confirmId: string, line: ConfirmLine): Unit {
  return retarget(blankUnit(line.category), null, confirmId, line);
}

/** POST /api/withdrawal/confirms — 응답을 못 읽으면 error(none 아님 — P20). 끊김·취소는 throw */
async function postConfirmLookup(req: ConfirmLookupRequest, signal?: AbortSignal): Promise<ConfirmLookupResult> {
  const res = await fetch('/api/withdrawal/confirms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
    signal,
    cache: 'no-store',
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (body && typeof body === 'object' && 'state' in body) return body as ConfirmLookupResult;
  return { state: 'error', error: `확인서 찾기 응답을 못 읽었어요(HTTP ${res.status}) — 다시 찾아 주세요.` };
}

/** 지난 보고의 안 들어온 이유(2026-12-03 — 체크표 흐린 표시만) — 같은 (확인서·줄·보고)는 한 번만, 순서(저장된 순서) 유지 */
function mergeEarlierMissing(a: readonly ConfirmEarlierMissing[], b: readonly ConfirmEarlierMissing[]): ConfirmEarlierMissing[] {
  const seen = new Set(a.map((e) => `${e.confirmId}/${e.lineKey}/${e.reportId}`));
  const out = [...a];
  for (const e of b) {
    const k = `${e.confirmId}/${e.lineKey}/${e.reportId}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push(e);
    }
  }
  return out;
}

/** 같은 (확인서·줄·보고) 은 한 번만 */
function mergeEarlier(a: readonly ConfirmEarlierLine[], b: readonly ConfirmEarlierLine[]): ConfirmEarlierLine[] {
  const seen = new Set(a.map((e) => `${e.confirmId}/${e.lineKey}/${e.reportId}`));
  const out = [...a];
  for (const e of b) {
    const k = `${e.confirmId}/${e.lineKey}/${e.reportId}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push(e);
    }
  }
  return out;
}

// ── 2026-12-02 사진으로 기기 채우기(확인서 없이 쓰기) — docs/tasks/2026-12-02-withdrawal-photo-autofill.md ──
// 아래 함수는 전부 순수(받은 카드를 바꾸지 않고 새 값) — setUnits(prev => …) 안에서 불러도 됨(StrictMode 두 번 = 같은 결과).

const hasNumber = (u: Pick<UnitFields, 'assetId' | 'serial'>) => !!(u.assetId.trim() || u.serial.trim());
/** 사진으로 만든 카드 */
const isPhotoCard = (u: Unit) => !!u.fromPhotos?.length;

/**
 * 묶어서 찾을 사진 카드(L12) — 사람이 번호를 안 고친 사진 카드 중 아직 지금 번호로 안 찾은 것.
 * 이 카드들은 칸마다 0.45초 단건 찾기·영업 확인서 찾기를 안 부름(L12·L20) — 대기열이 비면 묶어서 1번.
 */
function needsBatch(u: Unit): boolean {
  return (
    !u.confirmLine &&
    isPhotoCard(u) &&
    !u.photoTyped &&
    !u.chosen &&
    hasNumber(u) &&
    u.lookup.status !== 'loading' &&
    (u.lookup.status === 'idle' || u.lookupQ !== queryOf(u.assetId, u.serial))
  );
}

/** 사진 경로 합치기(새 경로가 없으면 받은 배열 그대로) */
function withPaths(a: readonly string[] | undefined, b: readonly string[]): string[] | undefined {
  const add = b.filter((p) => !a?.includes(p));
  return add.length ? [...(a ?? []), ...add] : a ? [...a] : undefined;
}

/** placePhotoDevices makeUnit — 사진 기기 → 새 카드(uid 는 부르는 쪽이 미리 만들어 줌) */
function photoUnit(d: PhotoDevice, f: PhotoFill, uid: string): Unit {
  return {
    ...blankUnit(f.category ?? '', uid),
    assetId: f.assetId ?? '',
    serial: f.serial ?? '',
    model: f.model ?? '',
    fromPhotos: [...d.paths],
    categoryGuessed: !!f.category,
  };
}

/**
 * placePhotoDevices fillBlank — 빈 카드(②) 또는 같은 기기 카드(①)의 빈 칸에 사진 값.
 * 빈 카드·이미 사진 카드면 사진 카드가 됨(fromPhotos), 손으로 친 카드는 빈 칸만 채우고 사진 카드로 안 바꿈(B 메모 ②).
 */
function fillFromPhoto(u: Unit, d: PhotoDevice, f: PhotoFill): Unit {
  const photoCard = isBlankUnit(u) || isPhotoCard(u);
  const paths = photoCard ? withPaths(u.fromPhotos, d.paths) : u.fromPhotos;
  const pathsChanged = (paths?.length ?? 0) !== (u.fromPhotos?.length ?? 0);
  if (!pathsChanged && f.assetId === undefined && f.serial === undefined && f.model === undefined && f.category === undefined) return u;
  const next: Unit = { ...u, fromPhotos: paths };
  if (f.assetId !== undefined) next.assetId = f.assetId;
  if (f.serial !== undefined) next.serial = f.serial;
  if (f.model !== undefined) next.model = f.model;
  if (!f.category) return next;
  return relocate(u.category, { ...next, category: f.category, categoryGuessed: true, accessories: cleanAccessories(f.category, u.accessories) });
}

/** 저절로 잇기 판정용 카드(planAutoLinks) — 또렷함은 지금 카드 값과 같은 글자를 또렷하게 읽은 사진이 있을 때만 */
function autoCardOf(u: Unit, devices: readonly PhotoDevice[]): AutoLinkCard {
  return {
    assetId: u.assetId,
    serial: u.serial,
    model: u.model,
    category: u.category,
    fromPhoto: isPhotoCard(u),
    photoTyped: !!u.photoTyped,
    categoryGuessed: !!u.categoryGuessed,
    notInList: u.notInList,
    linked: u.chosen ? { rentalRow: u.chosen.rentalRow, vendor: u.chosen.vendor } : null,
    ...photoSureFor(u, devices),
  };
}

function planFor(manual: readonly Unit[], devices: readonly PhotoDevice[], ctx: AutoLinkContext) {
  return planAutoLinks(
    manual.map((u) => autoCardOf(u, devices)),
    manual.map((u) => (u.lookup.status === 'done' ? u.lookup.result : null)),
    ctx,
  );
}

type LinkDecision = Extract<AutoLinkDecision, { action: 'link' }>;

/** 저절로 이음(L9) — 확인 창 없이 빈 칸만 기록 값으로, 사진 짐작 품목은 기록 품목으로 */
function linkCard(u: Unit, d: LinkDecision): Unit {
  const f = d.fills;
  const assetId = f.assetId ?? u.assetId;
  const serial = f.serial ?? u.serial;
  const category = f.category ?? u.category;
  return relocate(u.category, {
    ...u,
    assetId,
    serial,
    model: f.model ?? u.model,
    category,
    categoryGuessed: f.category ? false : u.categoryGuessed,
    accessories: f.category ? cleanAccessories(category, u.accessories) : u.accessories,
    chosen: d.candidate,
    autoLinked: true,
    notInList: false,
    showNoMatch: false,
    serverMsg: '',
    // 채운 번호로 다시 찾지 않음(전송량 — 고른 기록은 지금 결과 안에 있음)
    lookupQ: queryOf(assetId, serial),
  });
}

/**
 * 묶음 찾기 결과 넣기 + (확인서 없이 쓰기면) 저절로 잇기. 결과는 그 카드 lookupQ 가 요청 때와 같을 때만(늦은 응답 버림),
 * 잇기는 이 묶음에 든 카드 중 번호가 요청 때와 그대로인 카드만(L8·§4 끝). 판정은 보고의 모든 카드로(⑤ 같은 기록·⑥ 기준 업체).
 */
function applyBatchResults(
  prev: Unit[],
  results: ReadonlyMap<string, RentalLookupResult>,
  qOf: ReadonlyMap<string, string>,
  auto: { ctx: AutoLinkContext; devices: readonly PhotoDevice[] } | null,
): Unit[] {
  let changed = false;
  const next = prev.map((u) => {
    const r = results.get(u.uid);
    if (!r || u.lookupQ !== qOf.get(u.uid)) return u;
    changed = true;
    return { ...u, lookup: { status: 'done' as const, result: r } };
  });
  if (!changed) return prev;
  if (!auto) return next;
  const manual = next.filter((u) => !u.confirmLine);
  const plan = planFor(manual, auto.devices, auto.ctx);
  const links = new Map<string, LinkDecision>();
  plan.decisions.forEach((d, i) => {
    const u = manual[i];
    const q = qOf.get(u.uid);
    if (d.action === 'link' && q !== undefined && results.has(u.uid) && u.lookupQ === q && queryOf(u.assetId, u.serial) === q) links.set(u.uid, d);
  });
  return links.size ? next.map((u) => (links.has(u.uid) ? linkCard(u, links.get(u.uid)!) : u)) : next;
}

/** 사진 기기 카드의 `📷 n번 사진`(사진 줄 번호, 지운 사진은 뺌) */
function photoNosOf(u: Unit, indexOf: ReadonlyMap<string, number>): number[] {
  const out: number[] = [];
  for (const p of u.fromPhotos ?? []) {
    const i = indexOf.get(p);
    if (i !== undefined && !out.includes(i + 1)) out.push(i + 1);
  }
  return out.sort((a, b) => a - b);
}

/**
 * 새 반출 보고(/withdrawal/new?id=) — 어떤 회수인가요?(영업 철수·교체 확인서 고르기 / 확인서 없이 쓰기) → 사진 → 기기 → 업체·사람 → 확인 → 보내기 → 결과(상세 화면 그대로).
 * - id 는 서버가 정해 주소에 둠 → 새로 고쳐도 올린 사진은 저장소에서 다시 읽고, 칸은 이 기기 브라우저 기억에서 되살림.
 * - 확인서(설계 docs/tasks/2026-12-01-withdrawal-pull-confirm.md §8): 고르면 IT 줄이 체크표(ConfirmChecklist), 번호를 치면 맞는 줄로(autoMatchLine),
 *   확인서 밖 기기는 예전 기기 카드(임대리스트 찾기). 확인서 찾기·임대리스트 찾기 = 입력 멈추고 0.45초 뒤 한 번(같은 값이면 다시 안 부름, 앞 요청 취소).
 *   주기적으로 다시 읽기 없음(전송량) — 영업 가져오기는 고르기 단계 열 때 1번 + `🔄` 누를 때만.
 * - 보내기 = submitWithdrawalReport 하나(시험 여부·카톡 글·매칭·확인서 다시 확인은 서버가 정함). 남은 줄·다름 확인 검사는 서버와 같은 함수.
 */
export default function WithdrawalForm({
  id,
  people,
  notice,
  missingTable: missingTableAtStart = false,
  initialConfirmId,
  initialReplacesId,
  initialRewrite,
}: {
  id: string;
  people: string[];
  notice?: string;
  /** 페이지가 보고 표를 읽어 보니 표가 없음(SQL 전) */
  missingTable?: boolean;
  /** `?confirm=<id>` — 그 확인서를 불러와 바로 체크표(상세의 `같은 확인서로 나머지 보고 쓰기`) */
  initialConfirmId?: string;
  /** (2026-12-02) `?replaces=<취소된 보고 id>` — 이 보고가 그 보고를 대신함(브라우저 기억의 replacesId 가 있으면 그게 먼저) */
  initialReplacesId?: string;
  /** page 가 읽어 둔 옛 보고 머리(initialReplacesId 와 같은 id 일 때만 씀) */
  initialRewrite?: RewriteHeadState;
}) {
  const router = useRouter();
  const [head, setHead] = useState<StoredHead>(blankHead);
  const [units, setUnits] = useState<Unit[]>(() => [blankUnit()]);
  const [restored, setRestored] = useState(false);
  const [restoredNote, setRestoredNote] = useState('');
  const [origin, setOrigin] = useState('');

  // ── 대신 쓰기(2026-12-02 보낸 보고 취소·같은 사진으로 다시 쓰기 — V11·C1·C3) ──
  /** 이 보고가 대신하는 취소된 보고 id — 보낼 때 draft.replacesId 로(서버가 옛 보고를 다시 읽어 확인) */
  const [replacesId, setReplacesId] = useState<string | null>(initialReplacesId ?? null);
  /** 옛 보고 머리(파란 띠·미리 보기 정정 줄) */
  const [rewrite, setRewrite] = useState<RewriteHeadState | null>(
    initialRewrite && initialReplacesId && initialRewrite.id === initialReplacesId ? initialRewrite : null,
  );
  /** 사진 옮긴 결과(못 옮긴 장이 있으면 안내) — × 로 닫으면 null */
  const [rewritePhotos, setRewritePhotos] = useState<StoredRewrite | null>(null);

  const [photos, setPhotos] = useState<WithdrawalPhoto[]>([]);
  const [photosLoading, setPhotosLoading] = useState(true);
  const [photoErrors, setPhotoErrors] = useState<string[]>([]);
  /** read = `🔢 사진으로 기기 채우기` 로 올리며 읽는 중(2026-12-02) */
  const [uploading, setUploading] = useState<{ done: number; total: number; read?: true } | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [missingTable, setMissingTable] = useState(missingTableAtStart);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  /** 확인서 그림이 다 만들어지길 기다리는 중(보내기를 눌렀을 때 — 최대 30초) */
  const [waitingImages, setWaitingImages] = useState(false);
  const [result, setResult] = useState<{ report: WithdrawalReport; notice: WithdrawalNotice } | null>(null);

  // ── 확인서(2026-12-01) ──
  const [flow, setFlow] = useState<StoredFlow>('pick');
  const [confirms, setConfirms] = useState<ReturnConfirm[]>([]);
  const [earlier, setEarlier] = useState<ConfirmEarlierLine[]>([]);
  /** (2026-12-03) 지난 보고에 적힌 안 들어온 이유 — 체크표 흐린 "지난 보고 12/1: 고객 보관"만(상태·보내기·카톡에 안 씀) */
  const [earlierMissing, setEarlierMissing] = useState<ConfirmEarlierMissing[]>([]);
  const [earlierError, setEarlierError] = useState(false);
  const [missing, setMissing] = useState<MissingUnit[]>([]);
  /** 확인서마다 서버가 준 문제(지움·없음·못 읽음) — block = 그 확인서를 빼거나 다시 불러야 보낼 수 있음(못 읽음은 안 막음 — 다시 보내기) */
  const [confirmMsgs, setConfirmMsgs] = useState<Record<string, { text: string; block: boolean }>>({});
  /** 줄마다 서버가 준 "이유 없음"(missingLines) — lineRefKey → 글 */
  const [lineMsgs, setLineMsgs] = useState<Record<string, string>>({});
  /** 남은 줄 빨간 글을 줄마다 보여 줄지(다음 ↓·보내기 실패 뒤) */
  const [revealLines, setRevealLines] = useState(false);
  /** 블록 C 전(confirmColumnsMissing) — 확인서 불러오기 끔 */
  const [confirmBlocked, setConfirmBlocked] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState('');
  const [flash, setFlash] = useState<Flash | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickDate, setPickDate] = useState(() => kstToday());
  const [pickRegion, setPickRegion] = useState('');
  const [pickQuery, setPickQuery] = useState('');
  const [pickResult, setPickResult] = useState<ConfirmLookupResult | null>(null);
  const [pickLoading, setPickLoading] = useState(false);
  /** (2026-12-03) 📌 아직 다 안 들어온 확인서(mode 'open') — 고르기 단계를 처음 열 때 1번만(폴링 없음) */
  const [openResult, setOpenResult] = useState<ConfirmLookupResult | null>(null);
  const [openLoading, setOpenLoading] = useState(false);
  /** (2026-12-18) 📝 보고 안 쓴 확인서(mode 'unreported') — 칩을 누를 때 1번(화면 동안 기억, 🔄 로 새로 받으면 비움). 폴링·열 때 자동 읽기 없음(전송량) */
  const [todoOn, setTodoOn] = useState(false);
  const [todoResult, setTodoResult] = useState<ConfirmLookupResult | null>(null);
  const [todoLoading, setTodoLoading] = useState(false);
  const todoOnRef = useRef(false);
  todoOnRef.current = todoOn;
  const [importing, setImporting] = useState(false);
  const [importNote, setImportNote] = useState<Flash | null>(null);
  const [initLoading, setInitLoading] = useState(false);
  const [initError, setInitError] = useState('');

  // ── ③ IT재고 위치 ──
  /** 모니터 위치 칸의 제안 목록(재고 현황판 위치 — 화면 열 때 1번, 시트 안 읽음) */
  const [locations, setLocations] = useState<string[]>([]);
  /** 📦 IT재고 미리 보기(누를 때만) */
  const [stockPrev, setStockPrev] = useState<
    | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'done'; key: string; labels: string[]; rows: WithdrawalStockPreviewRow[]; failedTabs: number }
    | { status: 'error'; message: string }
  >({ status: 'idle' });

  // ── 사진으로 기기 채우기(2026-12-02 — 확인서 없이 쓰기만) ──
  /** 읽으며 올리는 중일 때 시작 순간의 사진 경로(브라우저 기억에도 — 닫히면 되살릴 때 결과 못 받은 사진을 'lost'로) */
  const [readUploadBase, setReadUploadBase] = useState<string[] | null>(null);
  /** 진행 중인 임대리스트 묶음 찾기 수 */
  const [batchCount, setBatchCount] = useState(0);
  /** 마지막 묶음 찾기가 (일부라도) 실패 — 읽기 상자의 `🔁 다시 찾기` */
  const [batchFailed, setBatchFailed] = useState(false);
  /** 저절로 이은 뒤 머리 칸 채우기(L19)를 돌릴 때마다 +1 */
  const [autoTick, setAutoTick] = useState(0);
  /** 머리 칸을 사진으로 이은 기록에서 채웠음 */
  const [headAutoNote, setHeadAutoNote] = useState(false);
  /** (2026-12-23) '업체가 달라도 맞아요' ☑ — 체크한 때의 업체명·다른 업체 지문(companyAckSig). 둘 중 하나라도 바뀌면 다시 체크 */
  const [companyAckAt, setCompanyAckAt] = useState('');
  /** 기기 카드가 다 차서 못 넣은 사진 기기 안내 */
  const [placeNote, setPlaceNote] = useState('');
  const batchCtrls = useRef(new Set<AbortController>());
  /** 되살린 기억의 readUploadBase — 사진 목록을 처음 읽은 뒤 한 번 씀 */
  const pendingLost = useRef<string[] | null>(null);

  const camRef = useRef<HTMLInputElement>(null);
  const albumRef = useRef<HTMLInputElement>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const aborts = useRef(new Map<string, AbortController>());
  const cfAborts = useRef(new Map<string, AbortController>());
  const pickAbort = useRef<AbortController | null>(null);
  const pickKey = useRef('');
  const dayCache = useRef(new Map<string, ConfirmLookupResult>());
  const importingRef = useRef(false);
  const importedOnce = useRef(false);
  const openOnce = useRef(false);
  const sentOrder = useRef<string[]>([]);
  const alive = useRef(true);

  // 타이머·늦게 온 응답이 지금 값을 읽게(렌더마다 갱신)
  const unitsRef = useRef(units);
  unitsRef.current = units;
  const confirmsRef = useRef(confirms);
  confirmsRef.current = confirms;
  const earlierRef = useRef(earlier);
  earlierRef.current = earlier;
  const missingRef = useRef(missing);
  missingRef.current = missing;
  const flowRef = useRef(flow);
  flowRef.current = flow;
  const blockedRef = useRef(confirmBlocked);
  blockedRef.current = confirmBlocked;
  const pickStateRef = useRef({ date: pickDate, query: pickQuery, result: pickResult });
  pickStateRef.current = { date: pickDate, query: pickQuery, result: pickResult };
  const photosRef = useRef(photos);
  photosRef.current = photos;
  const headRef = useRef(head);
  headRef.current = head;

  // ── 사진으로 기기 채우기(2026-12-02) — 읽은 결과 상태·다시 읽기 대기열(결과는 acceptRead 로) ──
  const photoReads = usePhotoReads({
    reportId: id,
    onResult: (path, view) => acceptRead(path, view),
    onSaved: () => void loadPhotos(),
  });
  useEffect(() => {
    const set = batchCtrls.current;
    return () => {
      set.forEach((c) => c.abort());
      set.clear();
    };
  }, []);

  // ── 확인서 그림(2026-12-02) — 고른 확인서마다 영업 양식을 그림으로 만들어 이 보고 사진 폴더에 올려 둠 ──
  const confirmIdsKey = confirms.map((c) => c.id).join(',');
  const confirmIdList = useMemo(() => (confirmIdsKey ? confirmIdsKey.split(',') : []), [confirmIdsKey]);
  const {
    states: imageStates,
    registerFrame,
    remake: remakeImage,
    waitUntilIdle,
    makingCount,
  } = useConfirmImages({
    reportId: id,
    confirmIds: confirmIdList,
    enabled: restored && !result && !missingTable && !confirmBlocked && flow === 'confirm',
  });

  useEffect(() => {
    alive.current = true;
    const t = timers.current;
    const a = aborts.current;
    const c = cfAborts.current;
    return () => {
      alive.current = false;
      t.forEach((x) => clearTimeout(x));
      a.forEach((x) => x.abort());
      c.forEach((x) => x.abort());
      pickAbort.current?.abort();
    };
  }, []);

  // ── IT재고 간단 사양(카드·체크표에 같이 — 매입할지 회수를 기다릴지 볼 때) ──
  // 확인서 목록·고른 확인서의 IT 줄 자산번호를 모아 아직 모르는 것만 한 번에(IT재고 batchGet 1번). 이 화면 안에서만 기억(다시 열면 새로 읽음).
  const [specInfo, setSpecInfo] = useState<Record<string, SpecEntry>>({});
  const specInfoRef = useRef(specInfo);
  specInfoRef.current = specInfo;
  const specInflight = useRef(new Set<string>());
  const specWanted = useMemo(() => {
    const ids: string[] = [];
    for (const c of confirms) for (const l of itLines(c)) if (l.assetId) ids.push(l.assetId);
    if (pickResult?.state === 'found') for (const c of pickResult.confirms) for (const l of itLines(c)) if (l.assetId) ids.push(l.assetId);
    if (openResult?.state === 'found') for (const c of openResult.confirms) for (const l of itLines(c)) if (l.assetId) ids.push(l.assetId);
    if (todoResult?.state === 'found') for (const c of todoResult.confirms) for (const l of itLines(c)) if (l.assetId) ids.push(l.assetId);
    return Array.from(new Set(ids));
  }, [confirms, pickResult, openResult, todoResult]);
  const specWantedKey = specWanted.join(',');
  useEffect(() => {
    if (idsToLookup(specWanted, specInfoRef.current, specInflight.current).length === 0) return;
    const timer = setTimeout(async () => {
      const ask = idsToLookup(specWanted, specInfoRef.current, specInflight.current);
      if (ask.length === 0) return;
      ask.forEach((id) => specInflight.current.add(id));
      let next: Record<string, SpecEntry>;
      try {
        const r = await lookupWithdrawalSpecs(ask);
        next = r.ok ? entriesFromResponse(ask, r.specs, r.failedTabs) : entriesFromResponse(ask, {}, ['*']);
      } catch {
        next = entriesFromResponse(ask, {}, ['*']);
      }
      ask.forEach((id) => specInflight.current.delete(id));
      if (!alive.current) return;
      setSpecInfo((prev) => ({ ...prev, ...next }));
    }, LOOKUP_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specWantedKey, specInfo]);
  const specUnread = specWanted.some((id) => specInfo[id]?.state === 'unread');
  const specOf = useCallback((id: string) => specCellFor(id, specInfo), [specInfo]);
  const retrySpecs = () =>
    setSpecInfo((prev) => {
      const keep: Record<string, SpecEntry> = {};
      for (const [k, v] of Object.entries(prev)) if (v.state !== 'unread') keep[k] = v;
      return keep;
    });

  // ── 임대리스트 찾기 ────────────────────────────────────────
  const runLookup = useCallback(async (uid: string, assetId: string, serial: string) => {
    const q = queryOf(assetId, serial);
    aborts.current.get(uid)?.abort();
    if (!assetId.trim() && !serial.trim()) {
      setUnits((prev) => prev.map((u) => (u.uid === uid ? { ...u, lookup: { status: 'idle' }, lookupQ: q } : u)));
      return;
    }
    const ctrl = new AbortController();
    aborts.current.set(uid, ctrl);
    setUnits((prev) => prev.map((u) => (u.uid === uid ? { ...u, lookup: { status: 'loading' }, lookupQ: q } : u)));
    let result: RentalLookupResult;
    try {
      const res = await fetch('/api/withdrawal/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId: assetId.trim(), serial: serial.trim() }),
        signal: ctrl.signal,
        cache: 'no-store',
      });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      result =
        body && typeof body === 'object' && 'state' in body
          ? (body as RentalLookupResult)
          : { state: 'error', error: `임대리스트 찾기 응답을 못 읽었어요(HTTP ${res.status}) — 다시 찾아 주세요.` };
    } catch {
      if (ctrl.signal.aborted) return; // 새 입력으로 바뀜
      result = { state: 'error', error: '연결이 끊겨 임대리스트를 못 찾았어요 — 다시 찾아 주세요.' };
    }
    if (aborts.current.get(uid) === ctrl) aborts.current.delete(uid);
    if (!alive.current) return;
    setUnits((prev) => prev.map((u) => (u.uid === uid && u.lookupQ === q ? { ...u, lookup: { status: 'done', result } } : u)));
  }, []);

  // ── 확인서 밖 기기의 영업 확인서 찾기(ConfirmMatchBox — §8-1 끝) ───────────────
  const runConfirmFind = useCallback(async (uid: string, assetId: string, serial: string, force = false) => {
    cfAborts.current.get(uid)?.abort();
    const req = blockedRef.current ? null : unitFindRequest(assetId, serial);
    if (!req) {
      setUnits((prev) => prev.map((u) => (u.uid === uid && (u.cf.status !== 'idle' || u.cfQ) ? { ...u, cf: { status: 'idle' }, cfQ: '' } : u)));
      return;
    }
    const key = lookupRequestKey(req);
    const cur = unitsRef.current.find((u) => u.uid === uid);
    // 같은 값이면 다시 안 부름(전송량)
    if (!force && cur && cur.cfQ === key && cur.cf.status === 'done' && cur.cf.result.state !== 'error') return;
    const ctrl = new AbortController();
    cfAborts.current.set(uid, ctrl);
    setUnits((prev) => prev.map((u) => (u.uid === uid ? { ...u, cf: { status: 'loading' }, cfQ: key } : u)));
    let result: ConfirmLookupResult;
    try {
      result = await postConfirmLookup(req, ctrl.signal);
    } catch {
      if (ctrl.signal.aborted) return;
      result = { state: 'error', error: '연결이 끊겨 확인서를 못 찾았어요.' };
    }
    if (cfAborts.current.get(uid) === ctrl) cfAborts.current.delete(uid);
    if (!alive.current) return;
    if ((result.state === 'found' || result.state === 'none') && result.confirmColumnsMissing) setConfirmBlocked(true);
    setUnits((prev) => prev.map((u) => (u.uid === uid && u.cfQ === key ? { ...u, cf: { status: 'done', result } } : u)));
  }, []);

  // ── 임대리스트 묶어서 찾기(2026-12-02 L12 — 사진 카드·되살리기) ─────────────────
  /**
   * POST /api/withdrawal/lookup {items}(50개씩) — 결과는 카드마다 lookup 에(lookupQ 로 늦은 응답 버림).
   * 확인서 없이 쓰기면 결과를 넣으면서 저절로 잇기(applyBatchResults). 묶음이 실패하면 그 카드들은 찾기 실패(error — none 아님)라
   * 카드마다 `🔁 다시 찾기`(단건)·읽기 상자 `🔁 다시 찾기`(묶음).
   * opts 없이 = 묶어서 찾을 사진 카드(needsBatch) / uids = 그 카드들(번호 있는 확인서 밖 기기만) / base = 아직 그려지지 않은 목록(되살리기).
   */
  async function runBatchLookup(opts?: { uids?: string[]; base?: Unit[] }) {
    const list = opts?.base ?? unitsRef.current;
    const want = opts?.uids ? new Set(opts.uids) : null;
    const targets = list.filter((u) => (want ? want.has(u.uid) && !u.confirmLine && hasNumber(u) : needsBatch(u)));
    if (!targets.length) return;
    const qOf = new Map(targets.map((u) => [u.uid, queryOf(u.assetId, u.serial)] as const));
    setUnits((prev) => prev.map((u) => (qOf.has(u.uid) ? { ...u, lookup: { status: 'loading' }, lookupQ: qOf.get(u.uid)! } : u)));
    const ctrl = new AbortController();
    batchCtrls.current.add(ctrl);
    setBatchCount((n) => n + 1);
    const results = new Map<string, RentalLookupResult>();
    let failed = false;
    try {
      for (let i = 0; i < targets.length; i += WITHDRAWAL_LOOKUP_MANY_MAX) {
        const chunk = targets.slice(i, i + WITHDRAWAL_LOOKUP_MANY_MAX);
        let many: RentalLookupResult[] | null = null;
        let error = '';
        try {
          const res = await fetch('/api/withdrawal/lookup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: chunk.map((u) => ({ assetId: u.assetId.trim(), serial: u.serial.trim() })) }),
            signal: ctrl.signal,
            cache: 'no-store',
          });
          let body: unknown = null;
          try {
            body = await res.json();
          } catch {
            body = null;
          }
          const b = body as RentalLookupManyResult | { state: 'input'; message: string } | null;
          if (b && b.state === 'many' && Array.isArray(b.results) && b.results.length === chunk.length) many = b.results;
          else if (b && b.state === 'error' && typeof b.error === 'string') error = b.error;
          else if (b && b.state === 'input' && typeof b.message === 'string') error = b.message;
          else error = `임대리스트 찾기 응답을 못 읽었어요(HTTP ${res.status}) — 다시 찾아 주세요.`;
        } catch {
          if (ctrl.signal.aborted) return;
          error = '연결이 끊겨 임대리스트를 못 찾았어요 — 다시 찾아 주세요.';
        }
        if (!many) failed = true;
        chunk.forEach((u, k) => results.set(u.uid, many ? many[k] : { state: 'error', error }));
      }
    } finally {
      batchCtrls.current.delete(ctrl);
      if (alive.current) setBatchCount((n) => Math.max(0, n - 1));
    }
    if (!alive.current) return;
    setBatchFailed(failed);
    const auto =
      flowRef.current === 'none'
        ? {
            ctx: { headCompany: headRef.current.company, headCompanyFull: headRef.current.companyFull, today: kstToday() },
            devices: devicesNow(),
          }
        : null;
    setUnits((prev) => applyBatchResults(prev, results, qOf, auto));
    if (auto) setAutoTick((t) => t + 1);
  }

  /** 읽기 상자의 `🔁 다시 찾기` — 찾기 실패한 확인서 밖 기기를 다시 묶어서 */
  function retryBatchLookup() {
    const uids = unitsRef.current
      .filter((u) => !u.confirmLine && hasNumber(u) && u.lookup.status === 'done' && u.lookup.result.state === 'error')
      .map((u) => u.uid);
    if (uids.length) void runBatchLookup({ uids });
    else setBatchFailed(false);
  }

  // 대기열(올리고 읽기·다시 읽기)이 비면 0.45초 뒤 아직 안 찾은 사진 카드만 묶어 1번(L12)
  const batchPendingKey = units
    .filter(needsBatch)
    .map((u) => `${u.uid}|${queryOf(u.assetId, u.serial)}`)
    .join(',');
  const photoQueueBusy = !!uploading || photoReads.rereading > 0;
  useEffect(() => {
    if (!restored || result || !batchPendingKey || photoQueueBusy) return;
    const t = setTimeout(() => void runBatchLookup(), LOOKUP_DELAY_MS);
    return () => clearTimeout(t);
    // runBatchLookup 은 ref 로 지금 값을 읽음
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored, result, batchPendingKey, photoQueueBusy]);

  // 저절로 이은 뒤 비어 있는 머리 칸(업체·상호 전체·지역·순번)만 기준 업체 기록 값으로(L19 — 사람이 적은 칸은 안 덮음)
  useEffect(() => {
    if (!autoTick || flowRef.current !== 'none') return;
    const manual = unitsRef.current.filter((u) => !u.confirmLine);
    if (!manual.some((u) => u.chosen && u.autoLinked)) return;
    const plan = planFor(manual, devicesNow(), { headCompany: headRef.current.company, headCompanyFull: headRef.current.companyFull, today: kstToday() });
    const linked = manual.flatMap((u) => (u.chosen ? [{ vendor: u.chosen.vendor, region: u.chosen.region, seq: u.chosen.seq }] : []));
    const fill = autoHeadFill(headRef.current, linked, plan.anchorVendor);
    const keys = (Object.keys(fill) as (keyof typeof fill)[]).filter((k) => !!fill[k]);
    if (!keys.length) return;
    setHead((h) => {
      let next = h;
      for (const k of keys) if (!h[k].trim()) next = { ...next, [k]: fill[k]! };
      return next;
    });
    setHeadAutoNote(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTick]);

  // ── 기기를 확인서 줄로 옮기기·떼기 ───────────────────────────
  function cancelUnitWork(uid: string) {
    const t = timers.current.get(uid);
    if (t) clearTimeout(t);
    timers.current.delete(uid);
    aborts.current.get(uid)?.abort();
    aborts.current.delete(uid);
    cfAborts.current.get(uid)?.abort();
    cfAborts.current.delete(uid);
  }

  /** 기기를 그 확인서 줄로(지금 확인서 목록 기준). 그 줄의 '안 들어옴' 이유는 지움 */
  function moveUnitToLine(uid: string, ref: ConfirmLineRef, text: string) {
    const list = confirmsRef.current;
    const target = resolveLineRef(list, ref);
    if (!target) return;
    cancelUnitWork(uid);
    setUnits((prev) =>
      prev.map((x) => (x.uid === uid ? { ...retarget(x, resolveLineRef(list, x.confirmLine)?.line ?? null, target.confirm.id, target.line), info: '' } : x)),
    );
    const k = lineRefKey({ confirmId: target.confirm.id, lineKey: target.line.lineKey });
    setMissing((prev) => prev.filter((m) => lineRefKey({ confirmId: m.confirmId, lineKey: resolveLineRef(list, m)?.line.lineKey ?? m.lineKey }) !== k));
    setLineMsgs((prev) => {
      if (!(k in prev)) return prev;
      const next = { ...prev };
      delete next[k];
      return next;
    });
    setFlash({ tone: 'info', text });
  }

  /** 입력이 멈춘 뒤: 확인서 줄 기기 = 다른 줄에 맞으면 그 줄로 / 확인서 밖 기기 = 불러온 확인서 줄에 맞으면 그 줄로, 아니면 임대리스트·확인서 찾기 */
  function settle(uid: string) {
    timers.current.delete(uid);
    const list = unitsRef.current;
    const selfIndex = list.findIndex((x) => x.uid === uid);
    const u = list[selfIndex];
    if (!u) return;
    const cs = confirmsRef.current;
    const hasNumber = !!(u.assetId.trim() || u.serial.trim());
    if (cs.length && hasNumber) {
      const m = autoMatchLine({ assetId: u.assetId, serial: u.serial }, cs, { taken: takenMap(list, cs), selfIndex, earlier: earlierRef.current });
      const cur = resolveLineRef(cs, u.confirmLine);
      const label = (ref: ConfirmLineRef) => {
        const hit = resolveLineRef(cs, ref);
        return hit ? `${hit.confirm.docNo || '확인서'} ${lineLabel(hit.line)}` : '확인서 줄';
      };
      if (m.state === 'one') {
        if (cur && cur.confirm.id === m.ref.confirmId && cur.line.lineKey === m.ref.lineKey) return;
        moveUnitToLine(uid, m.ref, `✅ 번호가 맞는 줄(${label(m.ref)})로 체크했어요.`);
        return;
      }
      if (u.confirmLine) {
        const typed = u.assetId.trim() || u.serial.trim();
        if (m.state === 'taken') setFlash({ tone: 'warn', text: `${typed} 은(는) 이미 다른 줄(${label(m.ref)})에 체크한 기기와 번호가 같아요 — 같은 기기를 두 번 넣었는지 확인해 주세요.` });
        else if (m.state === 'locked') setFlash({ tone: 'warn', text: `${typed} 은(는) ${ymdShort(m.earlier.reportDate)} 보고에 이미 들어온 기기(${label(m.ref)})예요.` });
        else if (m.state === 'many' && !(cur && m.refs.some((r) => r.confirmId === cur.confirm.id && r.lineKey === cur.line.lineKey))) {
          setFlash({ tone: 'warn', text: `${typed} 이(가) 확인서 여러 줄에 있어요 — 맞는 줄인지 확인해 주세요.` });
        }
        return;
      }
      if (m.state === 'locked') {
        setUnits((prev) => prev.map((x) => (x.uid === uid ? { ...x, info: `⚠ 이 번호는 ${ymdShort(m.earlier.reportDate)} 보고에 이미 들어온 기기(${label(m.ref)})예요.` } : x)));
      }
    }
    if (u.confirmLine) return;
    void runLookup(uid, u.assetId, u.serial);
    void runConfirmFind(uid, u.assetId, u.serial);
  }

  function scheduleSettle(uid: string) {
    const old = timers.current.get(uid);
    if (old) clearTimeout(old);
    aborts.current.get(uid)?.abort();
    cfAborts.current.get(uid)?.abort();
    timers.current.set(
      uid,
      setTimeout(() => settle(uid), LOOKUP_DELAY_MS),
    );
  }

  /** 확인서 줄 기기를 확인서 밖 기기로(그 확인서를 뺐거나 줄을 못 찾음) — 입력이 멈춘 뒤처럼 다시 찾음 */
  function detachUnits(uids: string[], msg: string) {
    if (!uids.length) return;
    const set = new Set(uids);
    setUnits((prev) => prev.map((u) => (set.has(u.uid) ? { ...u, confirmLine: null, lineAck: false, serverMsg: msg } : u)));
    for (const uid of uids) scheduleSettle(uid);
  }

  // ── 사진으로 기기 채우기(2026-12-02) — 읽은 결과 받기 ──────────
  /** 지금 읽은 사진 전부(사진 목록에 아직 없는 결과 포함) → 사진 기기 */
  const devicesNow = () => mergeReads(readEntriesOf(photosRef.current, photoReads.readsRef.current, true));

  /**
   * 사진 한 장의 읽은 결과 받기(올리면서 읽기·다시 읽기 공통) — 넣기 **전** 목록으로 "처음 봄" 열쇠를 센 뒤 결과를 넣고,
   * 확인서 없이 쓰기일 때만 카드에(placePhotoDevices — setUnits 안에서 순수 함수로만, L7).
   */
  function acceptRead(path: string, view: PhotoReadView) {
    const before = readEntriesOf([], photoReads.readsRef.current, true).filter((e) => e.path !== path);
    const seenKeys = seenDeviceKeys(before);
    photoReads.put(path, view);
    if (view.state !== 'done' || flowRef.current !== 'none') return;
    const devices = devicesNow();
    if (!devices.length) return;
    const uids = devices.map(() => newUid());
    const place = (list: Unit[]) =>
      placePhotoDevices(list, devices, {
        maxUnits: WITHDRAWAL_MAX_UNITS,
        seenKeys,
        isBlank: isBlankUnit,
        makeUnit: (d, f) => photoUnit(d, f, uids[devices.indexOf(d)] ?? newUid()),
        fillBlank: fillFromPhoto,
      });
    // 알림·손으로 친 카드 다시 찾기만 지금 값으로 미리 셈(같은 함수) — 화면 반영은 setUnits 안에서 prev 로
    const preview = place(unitsRef.current);
    setUnits((prev) => place(prev).units);
    const noRoom = preview.outcomes.filter((o) => o.kind === 'noRoom').length;
    if (noRoom) setPlaceNote(`기기 카드가 ${WITHDRAWAL_MAX_UNITS}대라 사진에서 읽은 기기 ${noRoom}대는 못 넣었어요 — 나머지는 다음 보고에 써 주세요.`);
    // 손으로 친 카드의 빈 번호를 사진 값으로 채웠으면 그 카드는 예전처럼 다시 찾음(사진 카드는 묶음 찾기가 함)
    for (const o of preview.outcomes) {
      if (o.kind !== 'matched' || (o.fills.assetId === undefined && o.fills.serial === undefined)) continue;
      const u = preview.units[o.unitIndex];
      if (u && !isPhotoCard(u)) scheduleSettle(u.uid);
    }
  }

  // ── 처음: 브라우저 기억 되살리기 + 사진 목록 ──────────────────
  const loadPhotos = useCallback(async () => {
    setPhotosLoading(true);
    try {
      const res = await fetch(`/api/withdrawal/photo?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
      const body = (await res.json().catch(() => null)) as
        | { ok: true; photos: WithdrawalPhoto[]; saved: boolean }
        | { ok: false; error: string; missingTable?: true; saved?: true }
        | null;
      if (!alive.current) return;
      if (!body) {
        setPhotoErrors([`사진 목록을 못 읽었어요(HTTP ${res.status}) — 🔄 사진 다시 읽기를 눌러 주세요.`]);
      } else if (body.ok) {
        if (body.saved) {
          // 그 사이 이 보고가 저장됨(다른 창 등) → 상세로
          removeDraft(id);
          router.replace(`/withdrawal/${id}`);
          return;
        }
        setPhotos(body.photos);
        setPhotoErrors([]);
        // 읽으며 올리던 중에 닫혔던 보고 — 그때 새로 생긴 사진 중 결과가 없는 것 = 결과를 못 받음('lost' → 다시 읽기)
        const base = pendingLost.current;
        if (base) {
          pendingLost.current = null;
          setReadUploadBase(null);
          const had = new Set(base);
          const reads = photoReads.readsRef.current;
          for (const p of body.photos) if (!had.has(p.path) && !reads[p.path]) photoReads.put(p.path, { state: 'lost' });
        }
      } else if (body.missingTable) {
        setMissingTable(true);
      } else {
        setPhotoErrors([body.error]);
      }
    } catch {
      if (alive.current) setPhotoErrors(['연결이 끊겨 사진 목록을 못 읽었어요 — 🔄 사진 다시 읽기를 눌러 주세요.']);
    } finally {
      if (alive.current) setPhotosLoading(false);
    }
  }, [id, router]);

  // ── 사진 ───────────────────────────────────────────────────
  /** 보통 올리기(`📷 찍기`·`🖼 앨범`·붙여넣기) — 판독 호출 없음(L2') */
  function onFiles(files: File[]) {
    return uploadFiles(files, false);
  }

  /**
   * 사진 올리기 한 길(크기 조정·2MB·40장·동시 3장). read = `🔢 사진으로 기기 채우기` 로 고른 사진 — 올리는 요청 안에서 읽음(L3),
   * 결과는 acceptRead 로. read 가 아니면 요청 본문·동작이 예전과 같음.
   */
  async function uploadFiles(files: File[], read: boolean) {
    if (!files.length || missingTable) return;
    const room = WITHDRAWAL_PHOTO_MAX_COUNT - photos.length;
    const errs: string[] = [];
    let list = files;
    if (room <= 0) {
      setPhotoErrors([`사진은 한 보고에 ${WITHDRAWAL_PHOTO_MAX_COUNT}장까지예요.`]);
      return;
    }
    if (list.length > room) {
      errs.push(`사진은 한 보고에 ${WITHDRAWAL_PHOTO_MAX_COUNT}장까지라 앞의 ${room}장만 올려요.`);
      list = list.slice(0, room);
    }
    let done = 0;
    let savedElsewhere = false;
    if (read) {
      setReadUploadBase(photosRef.current.map((p) => p.path));
      setPlaceNote('');
    }
    setUploading({ done: 0, total: list.length, ...(read ? { read: true } : {}) });
    const one = async (file: File, n: number) => {
      try {
        let img = await resizeImageFile(file, WITHDRAWAL_PHOTO_MAX_DIM, WITHDRAWAL_PHOTO_QUALITY);
        if (approxBytes(img.base64) > WITHDRAWAL_PHOTO_MAX_BYTES) img = await resizeImageFile(file, 1400, 0.7);
        const res = await fetch('/api/withdrawal/photo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            read ? { id, base64: img.base64, mediaType: 'image/jpeg', read: true } : { id, base64: img.base64, mediaType: 'image/jpeg' },
          ),
        });
        const body = (await res.json().catch(() => null)) as
          | { ok: true; photo: WithdrawalPhoto; read?: unknown }
          | { ok: false; error: string; missingTable?: true; saved?: true }
          | null;
        if (body?.ok) {
          setPhotos((prev) =>
            [...prev.filter((p) => p.path !== body.photo.path), body.photo].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
          );
          if (read && alive.current) {
            acceptRead(body.photo.path, toReadView(body.read) ?? { state: 'error', message: '글자 읽기 결과를 못 받았어요 — 다시 읽기를 눌러 주세요.' });
          }
        } else if (body && !body.ok) {
          if (body.missingTable) setMissingTable(true);
          if (body.saved) savedElsewhere = true;
          errs.push(`${n}번째 사진: ${body.error}`);
        } else errs.push(`${n}번째 사진: 올리기 응답을 못 읽었어요(HTTP ${res.status}).`);
      } catch (err) {
        errs.push(`${n}번째 사진을 못 올렸어요 — ${err instanceof Error ? err.message : '연결이 끊겼어요'}`);
      }
      done++;
      if (alive.current) setUploading({ done, total: list.length, ...(read ? { read: true } : {}) });
    };
    for (let i = 0; i < list.length; i += PHOTO_PARALLEL) {
      await Promise.all(list.slice(i, i + PHOTO_PARALLEL).map((f, k) => one(f, i + k + 1)));
    }
    if (!alive.current) return;
    setUploading(null);
    if (read) setReadUploadBase(null);
    setPhotoErrors(errs);
    if (savedElsewhere) void loadPhotos(); // 저장된 보고면 상세로 보냄
  }

  async function removePhoto(path: string) {
    if (!confirm('이 사진을 지울까요?')) return;
    try {
      const res = await fetch('/api/withdrawal/photo', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, paths: [path] }),
      });
      const body = (await res.json().catch(() => null)) as
        | { ok: true; photos: WithdrawalPhoto[] }
        | { ok: false; error: string; saved?: true }
        | null;
      if (body?.ok) {
        setPhotos(body.photos);
        setPhotoErrors([]);
        // 그 사진의 읽은 결과만 지움 — 카드는 그대로(L16)
        photoReads.remove([path]);
      } else setPhotoErrors([body?.error ?? `사진을 못 지웠어요(HTTP ${res.status}).`]);
    } catch {
      setPhotoErrors(['연결이 끊겨 사진을 못 지웠어요 — 다시 해 주세요.']);
    }
  }

  useEffect(() => {
    setOrigin(window.location.origin);
    const d = loadDraft(id);
    if (d) {
      setHead({ ...blankHead(), ...d.head, reportDate: isValidYmd(d.head.reportDate) ? d.head.reportDate : kstToday() });
      const restoredUnits: Unit[] = d.units
        .slice(0, WITHDRAWAL_MAX_UNITS)
        .map((s) => syncLoc({ ...blankUnit(), ...s, chosen: s.chosen ?? null, ...(s.autoLinked && !s.chosen ? { autoLinked: false } : {}) }));
      const flowNow: StoredFlow = d.flow === 'confirm' && d.confirms.length ? 'confirm' : d.flow === 'pick' ? 'pick' : 'none';
      const keepUnits = flowNow === 'none' && !restoredUnits.some((u) => !u.confirmLine) ? [...restoredUnits, blankUnit()] : restoredUnits;
      const finalUnits = flowNow === 'pick' && !keepUnits.length ? [blankUnit()] : keepUnits;
      setUnits(finalUnits);
      setFlow(flowNow);
      setConfirms(flowNow === 'confirm' ? d.confirms : []);
      setMissing(flowNow === 'confirm' ? d.missing : []);
      // 사진 읽은 결과(새로 고쳐도 다시 읽지 않음 — 비용). 읽으며 올리던 중에 닫혔으면 사진 목록을 읽은 뒤 'lost' 로
      photoReads.replaceAll(d.photoReads ?? {});
      pendingLost.current = d.readUploadBase ?? null;
      setReadUploadBase(d.readUploadBase ?? null); // 사진 목록을 읽기 전에 또 닫혀도 기억이 남게
      // 고른 기록은 그대로, 후보 목록은 다시 찾음(확인서 밖 기기만 — 확인서 찾기는 칸을 고칠 때만: 전송량).
      // 2026-12-02 L12: 기기마다 1번 → 묶어서 1번(50대씩). 실패하면 카드마다 `🔁 다시 찾기`
      void runBatchLookup({ base: finalUnits, uids: finalUnits.filter((u) => !u.confirmLine && hasNumber(u)).map((u) => u.uid) });
      if (flowNow === 'confirm') void reloadConfirms({ confirms: d.confirms, units: finalUnits, missing: d.missing });
      else if (flowNow === 'pick' && initialConfirmId) void loadInitialConfirm(initialConfirmId);
      // (2026-12-02) 대신 쓰기 — 기억의 값이 주소 값보다 먼저(같은 보고의 기록)
      if (d.replacesId) setReplacesId(d.replacesId);
      setRewritePhotos(d.rewrite ?? null);
      setRestoredNote(
        d.carried
          ? '취소한 보고의 기기 번호·사진을 옮겨 왔어요 — 영업 확인서부터 다시 골라 주세요(확인서가 없는 회수면 맨 아래 ‘확인서 없이 쓰기’).'
          : '이 기기에서 쓰던 내용을 되살렸어요.',
      );
    } else {
      const remembered = loadAuthor();
      if (remembered) setHead((h) => ({ ...h, author: remembered }));
      if (initialConfirmId) void loadInitialConfirm(initialConfirmId);
    }
    setRestored(true);
    void loadPhotos();
    // 제안 목록일 뿐 — 못 읽어도 직접 적을 수 있으니 조용히 빈 목록(보내기를 막지 않음)
    void listWithdrawalLocations()
      .then((l) => {
        if (alive.current && Array.isArray(l)) setLocations(l.filter((x): x is string => typeof x === 'string'));
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // 칸이 바뀌면 브라우저에 기억(보내면 지움)
  useEffect(() => {
    if (!restored || result) return;
    const t = setTimeout(() => {
      saveAuthor(head.author);
      const readsNow = photoReads.reads;
      const hasContent =
        photos.length > 0 ||
        Object.keys(readsNow).length > 0 ||
        confirms.length > 0 ||
        !!replacesId ||
        [head.company, head.companyFull, head.region, head.leaseNo, head.requester, head.reasonChip, head.reasonText, head.note].some((v) => v.trim()) ||
        units.some((u) => u.assetId.trim() || u.serial.trim() || u.model.trim() || u.category || u.chosen || u.notInList || u.broken || u.note.trim());
      if (!hasContent) {
        removeDraft(id); // 빈 새 보고는 "쓰던 보고"로 남기지 않음
        return;
      }
      saveDraft({
        v: 2,
        id,
        savedAt: Date.now(),
        photoCount: photos.length,
        head,
        flow,
        confirms,
        missing,
        units: units.map((u) => ({
          category: u.category,
          model: u.model,
          assetId: u.assetId,
          serial: u.serial,
          broken: u.broken,
          notInList: u.notInList,
          chosen: u.chosen,
          confirmLine: u.confirmLine,
          lineAck: u.lineAck,
          condition: u.condition,
          accessories: u.accessories,
          note: u.note,
          stockWant: u.stockWant,
          stockLocation: u.stockLocation,
          locationTouched: u.locationTouched,
          // 사진 칸(선택 — 있을 때만)
          ...(u.fromPhotos?.length ? { fromPhotos: u.fromPhotos } : {}),
          ...(u.autoLinked && u.chosen ? { autoLinked: true } : {}),
          ...(u.photoTyped ? { photoTyped: true } : {}),
          ...(u.categoryGuessed ? { categoryGuessed: true } : {}),
        })),
        ...(Object.keys(readsNow).length ? { photoReads: { ...readsNow } } : {}),
        ...(readUploadBase ? { readUploadBase } : {}),
        // 대신 쓰기(선택 — 있을 때만). carried 는 안 넣음(처음 한 번만 안내)
        ...(replacesId ? { replacesId } : {}),
        ...(rewritePhotos ? { rewrite: rewritePhotos } : {}),
      });
    }, 400);
    return () => clearTimeout(t);
  }, [restored, result, id, head, units, photos.length, flow, confirms, missing, photoReads.reads, readUploadBase, replacesId, rewritePhotos]);

  // ── 대신 쓰기: 옛 보고 머리 읽기(page 가 안 읽었거나 기억의 id 가 다를 때 1번 · 🔄 다시 읽기 · 보내기 거절 뒤) ──
  const loadRewriteHead = useCallback(async (rid: string) => {
    setRewrite({ status: 'loading', id: rid });
    let next: RewriteHeadState;
    try {
      const res = await getWithdrawalRewriteHead(rid);
      next = res.ok ? { status: 'done', id: rid, head: res.head } : { status: 'error', id: rid, message: res.error };
    } catch {
      next = { status: 'error', id: rid, message: '연결이 끊겨 대신할(취소한) 보고를 못 읽었어요.' };
    }
    if (!alive.current) return;
    setRewrite((cur) => (cur && cur.id === rid ? next : cur));
  }, []);
  useEffect(() => {
    if (!replacesId || (rewrite && rewrite.id === replacesId)) return;
    void loadRewriteHead(replacesId);
  }, [replacesId, rewrite, loadRewriteHead]);
  /** 지금 대신하는 보고의 머리(id 가 맞을 때만) */
  const rewriteNow = replacesId && rewrite && rewrite.id === replacesId ? rewrite : null;
  const rewriteDone = rewriteNow?.status === 'done' ? rewriteNow.head : null;
  /** 보낼 수 없는 대신 쓰기 이유(옛 보고가 취소 안 됨·시험·이미 다른 대신 보고) — 서버도 같은 것을 거절 */
  const rewriteBlock = !rewriteDone
    ? null
    : rewriteDone.isTest || !rewriteDone.voided
      ? '그 보고가 지금 취소돼 있지 않아요 — 그 보고를 먼저 🚫 취소해야 이 보고를 보낼 수 있어요.'
      : rewriteDone.replacement && rewriteDone.replacement.id !== id
        ? `그 보고를 대신한 보고가 이미 있어요(${ymdShort(rewriteDone.replacement.reportDate)} ${rewriteDone.replacement.company || '업체 미입력'}) — 같은 보고를 두 번 대신할 수 없어요. 목록에서 이 쓰던 보고를 버려 주세요.`
        : null;

  // ── 확인서 고르기(P8·P20·P21) ─────────────────────────────────
  // `?confirm=` 로 바로 불러오는 동안은 목록을 안 읽음(불러오면 고르기 단계를 안 거침 — 전송량)
  const pickerVisible = restored && !result && !initLoading && (flow === 'pick' || pickerOpen);

  const runPick = useCallback(async (req: ConfirmLookupRequest, force = false) => {
    const key = lookupRequestKey(req);
    if (!force && key === pickKey.current) {
      // 같은 값이면 다시 안 부름(진행 중이면 그 응답을 기다림)
      if (!pickAbort.current) setPickLoading(false);
      return;
    }
    if (!force && req.mode === 'day') {
      const hit = dayCache.current.get(req.date);
      if (hit) {
        pickAbort.current?.abort();
        pickAbort.current = null;
        pickKey.current = key;
        setPickLoading(false);
        setPickResult(hit);
        return;
      }
    }
    pickAbort.current?.abort();
    const ctrl = new AbortController();
    pickAbort.current = ctrl;
    pickKey.current = key;
    setPickLoading(true);
    let res: ConfirmLookupResult;
    try {
      res = await postConfirmLookup(req, ctrl.signal);
    } catch {
      if (ctrl.signal.aborted) return;
      res = { state: 'error', error: '연결이 끊겨 확인서를 못 찾았어요 — 다시 찾아 주세요.' };
    }
    if (pickAbort.current !== ctrl || !alive.current) return;
    pickAbort.current = null;
    if (res.state === 'error') pickKey.current = ''; // 다시 찾기가 되게
    else if (req.mode === 'day') dayCache.current.set(req.date, res);
    if ((res.state === 'found' || res.state === 'none') && res.confirmColumnsMissing) setConfirmBlocked(true);
    setPickLoading(false);
    setPickResult(res);
  }, []);

  /** 지금 고르기 화면이 보여 줄 요청(검색 글이 있으면 find, 없으면 그 날) */
  const currentPickRequest = useCallback((): ConfirmLookupRequest | null => {
    const s = pickStateRef.current;
    const q = s.query.trim();
    return q ? pickerFindRequest(q) : { mode: 'day', date: s.date };
  }, []);

  useEffect(() => {
    if (!pickerVisible) return;
    const q = pickQuery.trim();
    if (!q) {
      void runPick({ mode: 'day', date: pickDate });
      return;
    }
    setPickLoading(true);
    const t = setTimeout(() => {
      const req = pickerFindRequest(q);
      if (!req) {
        pickAbort.current?.abort();
        pickAbort.current = null;
        pickKey.current = '';
        setPickLoading(false);
        setPickResult({ state: 'input', message: '두 글자 이상 적어 주세요(업체·순번·자산번호·S/N).' });
        return;
      }
      void runPick(req);
    }, LOOKUP_DELAY_MS);
    return () => clearTimeout(t);
  }, [pickerVisible, pickQuery, pickDate, runPick]);

  const pickerVisibleRef = useRef(pickerVisible);
  pickerVisibleRef.current = pickerVisible;

  /** 📝 보고 안 쓴 확인서 읽기(2026-12-18) — 칩을 누를 때만. 실패는 error 로 두고 사람이 `🔁 다시 읽기` */
  const loadTodo = useCallback(async () => {
    setTodoLoading(true);
    let res: ConfirmLookupResult;
    try {
      res = await postConfirmLookup({ mode: 'unreported' });
    } catch {
      res = { state: 'error', error: '연결이 끊겨 보고 안 쓴 확인서를 못 읽었어요.' };
    }
    if (!alive.current) return;
    if ((res.state === 'found' || res.state === 'none') && res.confirmColumnsMissing) setConfirmBlocked(true);
    setTodoLoading(false);
    setTodoResult(res);
  }, []);
  /** 영업 확인서 다시 받기 — 기존 POST /api/sales-confirms/import(trigger 'page', 겹침 막기는 가져오기가 함). manual = `🔄` 누름 */
  const runImport = useCallback(
    async (manual: boolean) => {
      if (importingRef.current) return;
      importingRef.current = true;
      setImporting(true);
      if (manual) setImportNote(null);
      try {
        const res = await fetch('/api/sales-confirms/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trigger: 'page' }),
        });
        let json: SalesImportRouteResult | null = null;
        try {
          json = (await res.json()) as SalesImportRouteResult;
        } catch {
          json = null;
        }
        if (!alive.current) return;
        if (!json || typeof json.ok !== 'boolean') {
          if (manual) setImportNote({ tone: 'warn', text: `영업 확인서를 다시 받지 못했어요(응답 ${res.status}) — 잠시 뒤 다시 눌러 주세요.` });
          return;
        }
        const okNow = json.ok && !json.errorCode && !json.skippedRecent;
        if (manual) {
          if (json.skippedRecent) setImportNote({ tone: 'info', text: '방금 받았어요 — 1분쯤 뒤에 다시 눌러 주세요.' });
          else if (!okNow) setImportNote({ tone: 'warn', text: json.error || '영업 확인서를 다시 받지 못했어요 — 잠시 뒤 다시 눌러 주세요.' });
          else setImportNote({ tone: 'info', text: json.changed > 0 ? `영업 확인서를 새로 받았어요(${json.changed}건 새로·바뀜).` : '영업 확인서를 새로 받았어요. 바뀐 건 없어요.' });
        }
        // 새로 받은 게 있거나, 주황 띠(오래됨)를 띄워 둔 채 방금 성공했으면 지금 목록만 한 번 다시
        const r = pickStateRef.current.result;
        const staleShown = !!r && r.state !== 'input' && !!r.fresh?.stale;
        if (json.changed > 0 || (okNow && (manual || staleShown))) {
          dayCache.current.clear();
          // 보고 안 쓴 목록도 낡았으니 비움 — 켜져 있으면 지금 한 번만 다시 읽음
          setTodoResult(null);
          if (todoOnRef.current) void loadTodo();
          const req = currentPickRequest();
          if (req && pickerVisibleRef.current) void runPick(req, true);
          else pickKey.current = '';
        }
      } catch {
        if (manual && alive.current) setImportNote({ tone: 'warn', text: '연결이 끊겨 영업 확인서를 다시 받지 못했어요 — 잠시 뒤 다시 눌러 주세요.' });
      } finally {
        importingRef.current = false;
        if (alive.current) setImporting(false);
      }
    },
    [currentPickRequest, runPick, loadTodo],
  );

  // 고르기 단계를 열 때 영업 가져오기 1번(P21 — 화면 한 번에 한 번)
  useEffect(() => {
    if (!pickerVisible || importedOnce.current) return;
    importedOnce.current = true;
    void runImport(false);
  }, [pickerVisible, runImport]);

  /**
   * 📌 아직 다 안 들어온 확인서(2026-12-03, mode 'open') — 고르기 단계를 처음 열 때 1번만(폴링·자동 다시 읽기 없음 — 전송량).
   * 실패는 error 로 두고 사람이 `🔁 다시 읽기`. 날짜 목록·찾기와 따로(그쪽은 그대로).
   */
  const loadOpen = useCallback(async () => {
    setOpenLoading(true);
    let res: ConfirmLookupResult;
    try {
      res = await postConfirmLookup({ mode: 'open' });
    } catch {
      res = { state: 'error', error: '연결이 끊겨 남은 확인서를 못 읽었어요.' };
    }
    if (!alive.current) return;
    if ((res.state === 'found' || res.state === 'none') && res.confirmColumnsMissing) setConfirmBlocked(true);
    setOpenLoading(false);
    setOpenResult(res);
  }, []);
  useEffect(() => {
    if (!pickerVisible || openOnce.current) return;
    openOnce.current = true;
    void loadOpen();
  }, [pickerVisible, loadOpen]);

  const onTodoChange = useCallback(
    (on: boolean) => {
      setTodoOn(on);
      if (on) {
        setPickQuery('');
        // 이미 읽어 둔 게 있으면(성공·없음) 다시 안 읽음 — 실패·아직 안 읽음만
        if (!todoLoading && (!todoResult || todoResult.state === 'error')) void loadTodo();
      }
    },
    [todoLoading, todoResult, loadTodo],
  );

  /** 머리 칸 채우기(P15) — 사람이 이미 적은 칸은 안 덮음 */
  function fillHeadFrom(c: ReturnConfirm) {
    setHead((h) => {
      const next = { ...h };
      const put = (k: 'company' | 'companyFull' | 'region' | 'leaseNo' | 'requester', v: string) => {
        const val = v.replace(/\s+/g, ' ').trim();
        if (!h[k].trim() && val) next[k] = val.slice(0, WITHDRAWAL_FIELD_MAX[k]);
      };
      put('company', c.company);
      put('companyFull', c.company);
      put('region', c.region);
      put('leaseNo', c.leaseNo);
      put('requester', c.requester);
      if (!h.reasonChip && !h.reasonText.trim() && c.reasonLabel) {
        const r = reasonFromLabel(c.reasonLabel);
        next.reasonChip = r.chip;
        next.reasonText = r.text.slice(0, Math.max(0, WITHDRAWAL_FIELD_MAX.reason - (r.chip ? r.chip.length + 3 : 0)));
      }
      return next;
    });
  }

  /**
   * (2026-12-23) 확인서를 뺐을 때 — 그 확인서가 채운 값과 **글자가 같은** 위 칸만 비우고(사람이 고친 칸은 그대로), 남은 확인서로 빈 칸을 다시 채움.
   * 예전엔 빼도 위 칸이 남아, 다른 업체 확인서를 붙이면 업체·요청자·사유가 앞 업체 것인 채로 보내졌음(12/21 보고).
   */
  function clearHeadFrom(gone: readonly ReturnConfirm[], rest: readonly ReturnConfirm[]) {
    const norm = (v: string) => v.replace(/\s+/g, ' ').trim();
    const next = { ...head };
    let cleared = false;
    for (const c of gone) {
      const vals = { company: c.company, companyFull: c.company, region: c.region, leaseNo: c.leaseNo, requester: c.requester };
      for (const k of Object.keys(vals) as (keyof typeof vals)[]) {
        const v = norm(vals[k]).slice(0, WITHDRAWAL_FIELD_MAX[k]);
        if (v && norm(next[k]) === v) {
          next[k] = '';
          cleared = true;
        }
      }
      if (c.reasonLabel && (next.reasonChip || next.reasonText.trim())) {
        const r = reasonFromLabel(c.reasonLabel);
        const text = r.text.slice(0, Math.max(0, WITHDRAWAL_FIELD_MAX.reason - (r.chip ? r.chip.length + 3 : 0)));
        if (next.reasonChip === r.chip && norm(next.reasonText) === norm(text)) {
          next.reasonChip = '';
          next.reasonText = '';
          cleared = true;
        }
      }
    }
    if (!cleared) return;
    setHead(next);
    for (const c of rest) fillHeadFrom(c);
    setFlash({ tone: 'info', text: rest.length ? '뺀 확인서에서 채운 위 칸(업체·요청자·사유 등)을 남은 확인서 값으로 바꿨어요 — ③ 업체·사람을 확인해 주세요.' : '뺀 확인서에서 채운 위 칸(업체·요청자·사유 등)을 비웠어요 — ③ 업체·사람을 다시 적어 주세요.' });
  }

  /** (2026-12-23) 위 칸을 그 확인서·기록 값으로 바꾸기(업체가 다를 때 경고의 단추) — 비어 있지 않아도 덮음, 작성자·회수일·특이사항은 그대로 */
  function replaceHeadFrom(o: CompanyOther) {
    if (o.from === 'confirm') {
      const c = confirms.find((x) => x.id === o.confirmId);
      if (!c) return;
      const cut = (v: string, k: 'company' | 'companyFull' | 'region' | 'leaseNo' | 'requester') => v.replace(/\s+/g, ' ').trim().slice(0, WITHDRAWAL_FIELD_MAX[k]);
      const r = c.reasonLabel ? reasonFromLabel(c.reasonLabel) : { chip: '', text: '' };
      setH({
        company: cut(c.company, 'company'),
        companyFull: cut(c.company, 'companyFull'),
        region: cut(c.region, 'region'),
        leaseNo: cut(c.leaseNo, 'leaseNo'),
        requester: cut(c.requester, 'requester'),
        reasonChip: r.chip,
        reasonText: r.text.slice(0, Math.max(0, WITHDRAWAL_FIELD_MAX.reason - (r.chip ? r.chip.length + 3 : 0))),
      });
      setFlash({ tone: 'info', text: `위 칸을 확인서 ${c.docNo || ''} 값(업체·지역·순번·요청자·사유)으로 바꿨어요 — 확인해 주세요.` });
    } else {
      setH({
        company: o.name.slice(0, WITHDRAWAL_FIELD_MAX.company),
        companyFull: o.name.slice(0, WITHDRAWAL_FIELD_MAX.companyFull),
        region: o.region.slice(0, WITHDRAWAL_FIELD_MAX.region),
        leaseNo: o.seq.slice(0, WITHDRAWAL_FIELD_MAX.leaseNo),
      });
    }
    setCompanyAckAt('');
  }

  /**
   * 확인서 하나 붙이기 — 체크표로, 머리 칸 채움, 확인서 밖 기기 중 번호가 맞는 기기는 그 줄로(§8-1 끝 "불러오면 그 기기가 ✅로 옮겨 감").
   * 지금 값은 ref 로 읽음(늦게 온 응답에서 불러도 맞게).
   */
  function addConfirm(
    c: ReturnConfirm,
    found: { earlier: ConfirmEarlierLine[]; earlierError?: string; earlierMissing?: ConfirmEarlierMissing[] },
    focusUid?: string,
  ) {
    if (blockedRef.current) return;
    const cur = confirmsRef.current;
    if (cur.some((x) => x.id === c.id)) return;
    if (cur.length >= WITHDRAWAL_CONFIRM_MAX) {
      setFlash({ tone: 'warn', text: `확인서는 한 보고에 ${WITHDRAWAL_CONFIRM_MAX}장까지예요.` });
      return;
    }
    const nextConfirms = [...cur, c];
    const nextEarlier = mergeEarlier(earlierRef.current, found.earlier.filter((e) => e.confirmId === c.id));
    if (found.earlierError) setEarlierError(true);
    // 확인서로 가면 빈 기기 카드는 뺌(확인서 밖 기기는 선택)
    let list = flowRef.current === 'confirm' ? [...unitsRef.current] : unitsRef.current.filter((u) => !isBlankUnit(u));
    const moved: string[] = [];
    list.forEach((u, i) => {
      if (u.confirmLine || !(u.assetId.trim() || u.serial.trim())) return;
      const m = autoMatchLine({ assetId: u.assetId, serial: u.serial }, [c], { taken: takenMap(list, nextConfirms), selfIndex: i, earlier: nextEarlier });
      if (m.state !== 'one') return;
      const t = resolveLineRef(nextConfirms, m.ref);
      if (!t) return;
      cancelUnitWork(u.uid);
      list = list.map((x, j) => (j === i ? { ...retarget(x, null, c.id, t.line), info: '' } : x));
      moved.push(lineLabel(t.line));
    });
    // (2026-12-18) 회수 기기가 안 적힌 확인서 — 손으로 적을 카드가 하나도 없으면 빈 카드 1장(없으면 화면이 비어 보임)
    if (confirmNoLines(c) && !list.some((u) => !u.confirmLine)) list = [...list, blankUnit()];
    setConfirms(nextConfirms);
    setEarlier(nextEarlier);
    setEarlierMissing((prev) => mergeEarlierMissing(prev, (found.earlierMissing ?? []).filter((e) => e.confirmId === c.id)));
    setUnits(list);
    setFlow('confirm');
    setPickerOpen(false);
    setPickQuery('');
    fillHeadFrom(c);
    const focusMoved = focusUid ? !list.some((u) => u.uid === focusUid && !u.confirmLine) : true;
    if (moved.length) setFlash({ tone: 'info', text: `✅ 확인서 ${c.docNo || ''}를 불러왔어요 — 적어 둔 기기 ${moved.length}대를 맞는 줄로 체크했어요(${moved.join(', ')}).` });
    else if (focusUid && !focusMoved)
      setFlash({ tone: 'warn', text: `확인서 ${c.docNo || ''}를 불러왔어요 — 이 기기의 줄을 하나로 못 정했어요. 맞는 줄의 ‘이 줄로 들어옴’을 누르고 이 기기 카드는 빼 주세요.` });
    else setFlash(null);
    setTimeout(() => document.getElementById(`wd-cf-${c.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }

  function onPick(c: ReturnConfirmView, from: 'open' | 'list' | 'todo' = 'list') {
    const r = from === 'open' ? openResult : from === 'todo' ? todoResult : pickResult;
    addConfirm(c, r && r.state === 'found' ? { earlier: r.earlier, earlierError: r.earlierError, earlierMissing: r.earlierMissing } : { earlier: [] });
  }

  /** `?confirm=<id>` — 그 확인서를 불러와 바로 체크표 */
  async function loadInitialConfirm(cid: string) {
    setInitLoading(true);
    setInitError('');
    let res: ConfirmLookupResult;
    try {
      res = await postConfirmLookup({ mode: 'ids', ids: [cid] });
    } catch {
      res = { state: 'error', error: '연결이 끊겨 확인서를 못 불러왔어요.' };
    }
    if (!alive.current) return;
    setInitLoading(false);
    if (res.state === 'error') {
      setInitError(`확인서를 못 불러왔어요 — ${res.error} 아래 목록에서 골라 주세요.`);
      return;
    }
    if (res.state === 'input') {
      setInitError(res.message);
      return;
    }
    if (res.confirmColumnsMissing) {
      setConfirmBlocked(true);
      return;
    }
    const c = res.state === 'found' ? res.confirms.find((x) => x.id === cid) : undefined;
    if (!c) {
      setInitError('그 확인서를 찾지 못했어요(영업에서 종류가 바뀌었거나 IT 기기 줄이 없어요) — 아래 목록에서 골라 주세요.');
      return;
    }
    if (c.salesDeleted) {
      setInitError(`${c.docNo || '그 확인서'}는 영업에서 지운 확인서예요 — 아래 목록에서 다른 확인서를 고르거나 확인서 없이 써 주세요.`);
      return;
    }
    if (flowRef.current !== 'pick' || confirmsRef.current.length) return; // 그 사이 사람이 먼저 고름
    addConfirm(c, res.state === 'found' ? { earlier: res.earlier, earlierError: res.earlierError, earlierMissing: res.earlierMissing } : { earlier: [] });
  }

  /**
   * 불러온 확인서를 서버에서 다시 읽기(되살리기·보내기 실패 confirm_changed/changed 뒤) — mode 'ids' 1번.
   * 기기·안 들어옴 이유를 지금 줄 열쇠로 다시 맞춤(지문으로 못 찾으면 번호로 자동 맞춤, 그래도 안 되면 확인서 밖 기기로).
   */
  async function reloadConfirms(base?: { confirms: ReturnConfirm[]; units: Unit[]; missing: MissingUnit[] }) {
    const oldConfirms = base?.confirms ?? confirmsRef.current;
    const ids = oldConfirms.map((c) => c.id);
    if (!ids.length) return;
    setReloading(true);
    setReloadError('');
    let res: ConfirmLookupResult;
    try {
      res = await postConfirmLookup({ mode: 'ids', ids });
    } catch {
      res = { state: 'error', error: '연결이 끊겼어요.' };
    }
    if (!alive.current) return;
    setReloading(false);
    if (res.state === 'error' || res.state === 'input') {
      setReloadError(
        `확인서를 다시 못 읽었어요(${res.state === 'error' ? res.error : res.message}) — 지금 보이는 건 이 기기에 기억해 둔 내용이에요. 보낼 때 서버가 다시 확인해요.`,
      );
      return;
    }
    if (res.confirmColumnsMissing) setConfirmBlocked(true);
    const fresh = res.state === 'found' ? res.confirms : [];
    const byId = new Map(fresh.map((c) => [c.id, c] as const));
    const nextConfirms = oldConfirms.map((c) => byId.get(c.id) ?? c);
    const msgs: Record<string, { text: string; block: boolean }> = {};
    for (const c of oldConfirms) {
      if (!byId.has(c.id)) msgs[c.id] = { text: '이 확인서를 다시 못 찾았어요(영업에서 종류가 바뀌었거나 IT 기기 줄이 없어짐) — 이 확인서를 빼 주세요.', block: true };
    }
    for (const c of fresh) if (c.salesDeleted) msgs[c.id] = { text: '영업에서 지운 확인서예요 — 이 확인서를 빼고 보내 주세요.', block: true };
    const nextEarlier = res.state === 'found' ? res.earlier : [];
    setEarlierMissing(res.state === 'found' ? (res.earlierMissing ?? []) : []);
    setEarlierError(res.state === 'found' && !!res.earlierError);

    // 기기 줄 다시 맞추기
    const list = [...(base?.units ?? unitsRef.current)];
    const taken = new Map<string, number>();
    const lost: number[] = [];
    list.forEach((u, i) => {
      if (!u.confirmLine) return;
      const hit = resolveLineRef(nextConfirms, u.confirmLine);
      if (hit) {
        const ref = { confirmId: hit.confirm.id, lineKey: hit.line.lineKey };
        const k = lineRefKey(ref);
        if (!taken.has(k)) {
          taken.set(k, i);
          list[i] = { ...u, confirmLine: ref };
          return;
        }
      }
      lost.push(i);
    });
    const detached: string[] = [];
    let rematched = 0;
    for (const i of lost) {
      const u = list[i];
      const m = autoMatchLine({ assetId: u.assetId, serial: u.serial }, nextConfirms, { taken, selfIndex: i, earlier: nextEarlier });
      const t = m.state === 'one' ? resolveLineRef(nextConfirms, m.ref) : null;
      if (t) {
        list[i] = { ...retarget(u, resolveLineRef(oldConfirms, u.confirmLine)?.line ?? null, t.confirm.id, t.line), info: '' };
        taken.set(lineRefKey({ confirmId: t.confirm.id, lineKey: t.line.lineKey }), i);
        rematched++;
      } else {
        list[i] = {
          ...u,
          confirmLine: null,
          lineAck: false,
          serverMsg: '확인서가 바뀌어 이 기기의 줄을 못 찾았어요 — 확인서 밖 기기로 옮겼어요. 맞는 줄이 있으면 이 카드를 빼고 그 줄의 ‘이 줄로 들어옴’을 눌러 주세요.',
        };
        detached.push(u.uid);
      }
    }
    const { resolved, gone } = resolveMissing(base?.missing ?? missingRef.current, nextConfirms);
    setConfirms(nextConfirms);
    setEarlier(nextEarlier);
    setUnits(list);
    setMissing(resolved);
    setConfirmMsgs(msgs);
    for (const uid of detached) scheduleSettle(uid);
    // 영업이 확인서를 고쳐 판(ver)이 바뀌었으면 그림도 새로 만듦(I17 — 만드는 중이면 훅이 무시)
    for (const c of nextConfirms) {
      const was = oldConfirms.find((o) => o.id === c.id);
      if (was && byId.has(c.id) && was.ver !== c.ver) remakeImage(c.id);
    }
    const notes = [
      rematched ? `확인서가 바뀌어 기기 ${rematched}대를 번호로 다시 맞췄어요 — 확인해 주세요.` : '',
      detached.length ? `기기 ${detached.length}대는 맞는 줄을 못 찾아 확인서 밖 기기로 옮겼어요.` : '',
      gone.length ? `안 들어온 이유 ${gone.length}개는 확인서가 바뀌어 다시 골라야 해요.` : '',
    ].filter(Boolean);
    if (notes.length) setFlash({ tone: 'warn', text: notes.join(' ') });
  }

  /** 확인서 빼기 — 그 줄로 들어온 기기는 확인서 밖 기기로 */
  function removeConfirm(cid: string, ask = true) {
    const c = confirms.find((x) => x.id === cid);
    if (!c) return;
    const on = units.filter((u) => u.confirmLine?.confirmId === cid);
    if (ask && !confirm(`${c.docNo || '이'} 확인서를 뺄까요?${on.length ? `\n이 확인서 줄로 들어온 기기 ${on.length}대는 ‘확인서에 없는 기기’로 옮겨요.` : ''}`)) return;
    const rest = confirms.filter((x) => x.id !== cid);
    setConfirms(rest);
    setMissing((prev) => prev.filter((m) => m.confirmId !== cid));
    setEarlier((prev) => prev.filter((e) => e.confirmId !== cid));
    setEarlierMissing((prev) => prev.filter((e) => e.confirmId !== cid));
    setConfirmMsgs((prev) => {
      const next = { ...prev };
      delete next[cid];
      return next;
    });
    setLineMsgs((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith(`${cid}/`))));
    detachUnits(
      on.map((u) => u.uid),
      '',
    );
    clearHeadFrom([c], rest);
    if (!rest.length) {
      setFlow('none');
      if (on.length === 0 && !units.some((u) => !u.confirmLine)) setUnits((prev) => [...prev, blankUnit()]);
    }
  }

  /** 확인서 전부 빼고 확인서 없이 쓰기(블록 C 전 등) — 체크한 기기는 확인서 밖 기기로 */
  function removeAllConfirms() {
    if (!confirms.length) return;
    const on = units.filter((u) => u.confirmLine);
    if (!confirm(`확인서 ${confirms.length}장을 빼고 확인서 없이 쓸까요?${on.length ? `\n체크한 기기 ${on.length}대는 ‘확인서에 없는 기기’로 옮겨요(임대리스트에서 찾아 이어 주세요).` : ''}`)) return;
    setConfirms([]);
    setMissing([]);
    setEarlier([]);
    setEarlierMissing([]);
    setConfirmMsgs({});
    setLineMsgs({});
    setFlash(null);
    setPickerOpen(false);
    setFlow('none');
    detachUnits(
      on.map((u) => u.uid),
      '',
    );
    clearHeadFrom(confirms, []);
    if (!on.length && !units.some((u) => !u.confirmLine)) setUnits((prev) => [...prev, blankUnit()]);
  }

  // ── 체크표 칸(ConfirmChecklist 콜백) ─────────────────────────
  const statusesByConfirm = useMemo(
    () => new Map(confirms.map((c) => [c.id, confirmLineStatuses(c, units, missing, earlier)] as const)),
    [confirms, units, missing, earlier],
  );
  const viewOf = (cid: string, lineKey: string): ConfirmLineView | undefined => statusesByConfirm.get(cid)?.find((v) => v.line.lineKey === lineKey);
  /** 지난 보고의 안 들어온 이유(줄마다 가장 늦은 것) — 체크표 흐린 표시만 */
  const earlierMissingMap = useMemo(() => earlierMissingByLine(confirms, earlierMissing), [confirms, earlierMissing]);

  function clearLineMsg(cid: string, lineKey: string) {
    const k = lineRefKey({ confirmId: cid, lineKey });
    setLineMsgs((prev) => {
      if (!(k in prev)) return prev;
      const next = { ...prev };
      delete next[k];
      return next;
    });
  }

  function dropMissing(cid: string, lineKey: string) {
    setMissing((prev) => prev.filter((m) => !(m.confirmId === cid && (m.lineKey === lineKey || resolveLineRef(confirms, m)?.line.lineKey === lineKey))));
  }

  function onActualChange(cid: string, lineKey: string, patch: Partial<ChecklistActual>) {
    const v = viewOf(cid, lineKey);
    if (!v || v.status.state === 'locked' || v.status.state === 'not_target') return;
    const numbers = patch.assetId !== undefined || patch.serial !== undefined;
    clearLineMsg(cid, lineKey);
    if (v.status.state === 'in') {
      const u = units[v.status.unitIndex];
      if (!u) return;
      const p: Partial<Unit> = { serverMsg: '', info: '' };
      if (patch.assetId !== undefined) p.assetId = patch.assetId;
      if (patch.serial !== undefined) p.serial = patch.serial;
      if (numbers) p.lineAck = false; // 번호가 바뀌면 다름 확인을 다시
      if (patch.lineAck !== undefined) p.lineAck = patch.lineAck;
      if (patch.condition !== undefined) {
        p.condition = patch.condition;
        p.broken = patch.condition !== '정상';
      }
      if (patch.accessories !== undefined) p.accessories = cleanAccessories(u.category, patch.accessories);
      if (patch.note !== undefined) p.note = patch.note.slice(0, WITHDRAWAL_UNIT_NOTE_MAX);
      setUnits((prev) => prev.map((x) => (x.uid === u.uid ? syncLoc(applyStockPatch({ ...x, ...p }, patch)) : x)));
      if (numbers) scheduleSettle(u.uid);
      return;
    }
    // 안 정한 줄에 번호를 치기 시작 = 들어옴(확인서 값으로 미리 채운 뒤 친 칸만 바꿈)
    if (!numbers) return;
    if (units.length >= WITHDRAWAL_MAX_UNITS) {
      setFlash({ tone: 'warn', text: `기기는 한 보고에 ${WITHDRAWAL_MAX_UNITS}대까지예요 — 나머지는 같은 확인서로 다음 보고에 써 주세요.` });
      return;
    }
    const nu: Unit = { ...unitFromLine(cid, v.line) };
    if (patch.assetId !== undefined) nu.assetId = patch.assetId;
    if (patch.serial !== undefined) nu.serial = patch.serial;
    setUnits((prev) => [...prev, nu]);
    dropMissing(cid, lineKey);
    scheduleSettle(nu.uid);
  }

  function onMarkIn(cid: string, lineKey: string) {
    const v = viewOf(cid, lineKey);
    if (!v || v.status.state === 'in' || v.status.state === 'locked' || v.status.state === 'not_target') return;
    if (units.length >= WITHDRAWAL_MAX_UNITS) {
      setFlash({ tone: 'warn', text: `기기는 한 보고에 ${WITHDRAWAL_MAX_UNITS}대까지예요 — 나머지는 같은 확인서로 다음 보고에 써 주세요.` });
      return;
    }
    clearLineMsg(cid, lineKey);
    setUnits((prev) => [...prev, unitFromLine(cid, v.line)]);
    dropMissing(cid, lineKey);
  }

  function onUndoIn(cid: string, lineKey: string) {
    const v = viewOf(cid, lineKey);
    if (!v || v.status.state !== 'in') return;
    const u = units[v.status.unitIndex];
    if (!u) return;
    if ((u.note.trim() || u.accessories.length || u.condition !== '정상') && !confirm('이 줄을 "안 들어옴"으로 돌릴까요? 적은 상태·부속품·메모가 지워져요.')) return;
    cancelUnitWork(u.uid);
    setUnits((prev) => prev.filter((x) => x.uid !== u.uid));
  }

  function onMissingChange(cid: string, lineKey: string, reason: MissingReason | null, text: string) {
    clearLineMsg(cid, lineKey);
    setMissing((prev) => {
      const rest = prev.filter((m) => !(m.confirmId === cid && (m.lineKey === lineKey || resolveLineRef(confirms, m)?.line.lineKey === lineKey)));
      return reason ? [...rest, { confirmId: cid, lineKey, reason, text: text.slice(0, WITHDRAWAL_MISSING_TEXT_MAX) }] : rest;
    });
  }

  function onBulkMissing(cid: string) {
    const open = (statusesByConfirm.get(cid) ?? []).filter((v) => v.status.state === 'open');
    if (!open.length) return;
    setMissing((prev) => [
      ...prev,
      ...open.map((v): MissingUnit => ({ confirmId: cid, lineKey: v.line.lineKey, reason: WITHDRAWAL_MISSING_BULK_REASON, text: '' })),
    ]);
    setLineMsgs((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !open.some((v) => k === lineRefKey({ confirmId: cid, lineKey: v.line.lineKey })))));
  }

  // 안전망: 확인서 줄을 가리키는데 체크표에 안 보이는 기기(같은 줄 두 번·없어진 줄)는 확인서 밖 기기로
  useEffect(() => {
    if (!restored || reloading) return;
    const shown = new Set<number>();
    for (const views of statusesByConfirm.values()) for (const v of views) if (v.status.state === 'in') shown.add(v.status.unitIndex);
    const orphans = units.filter((u, i) => u.confirmLine && !shown.has(i)).map((u) => u.uid);
    if (orphans.length) detachUnits(orphans, '확인서 줄을 못 찾아 확인서 밖 기기로 옮겼어요 — 맞는 줄이 있으면 이 카드를 빼고 그 줄의 ‘이 줄로 들어옴’을 눌러 주세요.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored, reloading, statusesByConfirm, units]);

  // ── 확인서 밖 기기(기기 카드) ─────────────────────────────────
  function patchUnit(uid: string, patch: Partial<UnitFields>) {
    const cur = units.find((u) => u.uid === uid);
    if (!cur) return;
    const idChanged = patch.assetId !== undefined || patch.serial !== undefined;
    const extra: Partial<Unit> = {};
    if (patch.category !== undefined) extra.accessories = cleanAccessories(patch.category, cur.accessories);
    setUnits((prev) =>
      prev.map((u) =>
        u.uid === uid
          ? relocate(u.category, {
              ...u,
              ...patch,
              ...extra,
              serverMsg: '',
              info: idChanged ? '' : u.info,
              // 번호를 바꾸면 "맞는 기록이 없어요" 펼침은 접음
              showNoMatch: idChanged ? false : u.showNoMatch,
              // 사진 카드 번호를 사람이 고침 → 그 뒤로는 예전처럼(단건 찾기·확인서 찾기·확인 창, 저절로 잇기 없음)
              ...(idChanged && isPhotoCard(u) && !u.photoTyped ? { photoTyped: true } : {}),
              // 품목 칩을 사람이 고름
              ...(patch.category !== undefined && u.categoryGuessed ? { categoryGuessed: false } : {}),
            })
          : u,
      ),
    );
    // 같은 값으로 되돌아와도 다시 찾음 — 앞 글자로 잡아 둔 찾기(타이머)가 늦게 돌아 엉뚱한 결과를 남기지 않게
    if (idChanged) scheduleSettle(uid);
  }

  function patchManual(
    uid: string,
    patch: Partial<{ condition: WithdrawalCondition; accessories: string[]; note: string; stockWant: boolean; stockLocation: string }>,
  ) {
    setUnits((prev) =>
      prev.map((u) => {
        if (u.uid !== uid) return u;
        const next = { ...u, serverMsg: '' };
        if (patch.condition !== undefined) {
          next.condition = patch.condition;
          next.broken = patch.condition !== '정상';
        }
        if (patch.accessories !== undefined) next.accessories = cleanAccessories(u.category, patch.accessories);
        if (patch.note !== undefined) next.note = patch.note.slice(0, WITHDRAWAL_UNIT_NOTE_MAX);
        // 상태가 바뀌면(직접 안 골랐을 때만) 위치가 따라감, 위치 칸을 눌렀으면 그 값이 우선
        return syncLoc(applyStockPatch(next, patch));
      }),
    );
  }

  function chooseRecord(uid: string, c: RentalCandidate) {
    const u = units.find((x) => x.uid === uid);
    if (!u) return;
    // 사진 카드(확인서 없이 쓰기): 사진에서 짐작한 품목은 빈 것처럼(확인 창 '품목' 줄에 안 넣고 기록 품목으로), 번호를 채워도 단건 다시 찾기 안 함(L12·L20)
    const photoFlow = flowRef.current === 'none' && isPhotoCard(u);
    const guessed = photoFlow && !!u.categoryGuessed;
    const quiet = photoFlow && !u.photoTyped;
    const fills: string[] = [];
    const patch: Partial<Unit> = {};
    if (!u.assetId.trim() && c.assetCode) {
      fills.push(`· 자산번호: ${c.assetCode}`);
      patch.assetId = c.assetCode.toUpperCase().slice(0, WITHDRAWAL_FIELD_MAX.assetId);
    }
    if (!u.serial.trim() && c.serial) {
      fills.push(`· S/N: ${c.serial}`);
      patch.serial = c.serial.slice(0, WITHDRAWAL_FIELD_MAX.serial);
    }
    if (u.category && c.category && u.category !== c.category && !guessed) {
      fills.push(`· 품목: ${c.category} (지금 ${u.category})`);
      patch.category = c.category;
    }
    // 비어 있는 칸을 기록 값으로 채울 때는 한 번 더 확인(설계 W6). 아니요 = 채우지 않고 기록만 붙임
    const fill = fills.length === 0 || confirm(`이 기록의 값으로 칸을 채울까요?\n${fills.join('\n')}\n\n[취소]를 누르면 칸은 그대로 두고 기록만 이어요.`);
    const apply: Partial<Unit> = fill ? patch : {};
    if (!u.category && c.category) apply.category = c.category;
    if (guessed && c.category && u.category !== c.category) {
      apply.category = c.category;
      apply.categoryGuessed = false;
    }
    if (apply.category) apply.accessories = cleanAccessories(apply.category, u.accessories);
    if (!u.model.trim()) {
      const m = [c.maker, c.model].filter(Boolean).join(' ').trim();
      if (m) apply.model = m.slice(0, WITHDRAWAL_FIELD_MAX.model);
    }
    const next = { ...u, ...apply };
    const nextQ = queryOf(next.assetId, next.serial);
    if (quiet && nextQ !== u.lookupQ) apply.lookupQ = nextQ; // 고른 기록은 지금 결과 안에 있음 — 묶음 찾기가 다시 부르지 않게
    setUnits((prev) =>
      prev.map((x) =>
        x.uid === uid
          ? relocate(x.category, {
              ...x,
              ...apply,
              chosen: c,
              notInList: false,
              showNoMatch: false,
              serverMsg: '',
              ...(x.autoLinked ? { autoLinked: false } : {}),
            })
          : x,
      ),
    );
    if (!quiet && nextQ !== u.lookupQ) scheduleSettle(uid);
  }

  /** 사진 글자 오타 고치고 잇기(L11) — 누를 때만. 자산번호를 기록 글자로, 빈 칸은 기록 값으로(확인 창 없음 — 단추 글에 바뀌는 값이 보임) */
  function fixAndLink(uid: string, fix: OcrFix, c: RentalCandidate) {
    setUnits((prev) =>
      prev.map((u) => {
        if (u.uid !== uid || u.chosen || !sameAssetId(u.assetId, fix.from)) return u;
        const assetId = fix.to.slice(0, WITHDRAWAL_FIELD_MAX.assetId);
        const serial = u.serial.trim() ? u.serial : c.serial.slice(0, WITHDRAWAL_FIELD_MAX.serial);
        const maker = [c.maker, c.model].filter(Boolean).join(' ').trim();
        const model = u.model.trim() || !maker ? u.model : maker.slice(0, WITHDRAWAL_FIELD_MAX.model);
        const category = c.category && (!u.category || u.categoryGuessed) ? c.category : u.category;
        return relocate(u.category, {
          ...u,
          assetId,
          serial,
          model,
          category,
          ...(category !== u.category ? { categoryGuessed: false, accessories: cleanAccessories(category, u.accessories) } : {}),
          chosen: c,
          autoLinked: false,
          notInList: false,
          showNoMatch: false,
          serverMsg: '',
          lookupQ: queryOf(assetId, serial),
        });
      }),
    );
  }

  function unchoose(uid: string) {
    setUnits((prev) =>
      prev.map((u) =>
        u.uid === uid
          ? {
              ...u,
              chosen: null,
              serverMsg: '',
              // 저절로 이은 것을 풀면 표시도 풂. 사진 카드는 사람이 손댄 카드로(다시 저절로 잇지 않게 — 되살리기 묶음 찾기 포함)
              ...(u.autoLinked ? { autoLinked: false } : {}),
              ...(flowRef.current === 'none' && isPhotoCard(u) && !u.photoTyped ? { photoTyped: true } : {}),
            }
          : u,
      ),
    );
  }

  function retryLookup(uid: string) {
    const u = units.find((x) => x.uid === uid);
    if (u) void runLookup(uid, u.assetId, u.serial);
  }

  function retryConfirmFind(uid: string) {
    const u = units.find((x) => x.uid === uid);
    if (u) void runConfirmFind(uid, u.assetId, u.serial, true);
  }

  function addUnit() {
    if (units.length >= WITHDRAWAL_MAX_UNITS) return;
    const manualNow = units.filter((u) => !u.confirmLine);
    const last = manualNow[manualNow.length - 1];
    const cat = last?.category ?? '';
    // 확인서 없이 쓰기: 앞 카드에서 가져온 품목은 사람이 고른 게 아님(사진이 이 카드를 채우면 기록 품목으로 바뀔 수 있게 — B 메모 ③)
    setUnits((prev) => [...prev, flow === 'none' && cat ? { ...blankUnit(cat), categoryGuessed: true } : blankUnit(cat)]);
    setTimeout(() => document.getElementById(`wd-unit-${manualNow.length}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  }

  function removeUnit(uid: string) {
    const u = units.find((x) => x.uid === uid);
    if (!u) return;
    const has = u.assetId.trim() || u.serial.trim() || u.model.trim() || u.chosen || u.note.trim();
    if (has && !confirm('이 기기를 빼까요? 적은 내용이 지워져요.')) return;
    cancelUnitWork(uid);
    // 확인서 없이 쓰기에선 기기 카드가 늘 한 장은 있게(예전 흐름 그대로)
    setUnits((prev) => (flow === 'confirm' || prev.filter((x) => !x.confirmLine).length > 1 ? prev.filter((x) => x.uid !== uid) : prev));
  }

  function loadConfirmForUnit(uid: string, c: ReturnConfirmView) {
    const u = units.find((x) => x.uid === uid);
    const r = u && u.cf.status === 'done' && u.cf.result.state === 'found' ? u.cf.result : null;
    addConfirm(c, r ? { earlier: r.earlier, earlierError: r.earlierError, earlierMissing: r.earlierMissing } : { earlier: [] }, uid);
  }

  function skipConfirm() {
    setFlow('none');
    setPickerOpen(false);
    setPickQuery('');
    setUnits((prev) => (prev.some((u) => !u.confirmLine) ? prev : [...prev, blankUnit()]));
  }

  // ── 업체·사람 ─────────────────────────────────────────────
  const setH = (patch: Partial<StoredHead>) => setHead((h) => ({ ...h, ...patch }));
  const manualUnits = useMemo(() => units.filter((u) => !u.confirmLine), [units]);
  const firstRecord = manualUnits.find((u) => u.chosen)?.chosen ?? null;
  const fillFromRecord = firstRecord
    ? {
        company: head.company.trim() ? head.company : firstRecord.vendor.slice(0, WITHDRAWAL_FIELD_MAX.company),
        companyFull: firstRecord.vendor.slice(0, WITHDRAWAL_FIELD_MAX.companyFull),
        region: firstRecord.region.slice(0, WITHDRAWAL_FIELD_MAX.region),
        leaseNo: firstRecord.seq.slice(0, WITHDRAWAL_FIELD_MAX.leaseNo),
      }
    : null;
  const fillDiffers =
    !!fillFromRecord &&
    flow !== 'confirm' &&
    (fillFromRecord.company !== head.company ||
      fillFromRecord.companyFull !== head.companyFull ||
      fillFromRecord.region !== head.region ||
      fillFromRecord.leaseNo !== head.leaseNo);
  const peopleChoices = useMemo(() => [...new Set(people.filter(Boolean))], [people]);
  const reason = composeReason(head);
  const reasonTextMax = Math.max(0, WITHDRAWAL_FIELD_MAX.reason - (head.reasonChip ? head.reasonChip.length + 3 : 0));
  const companyMismatch = new Set(confirms.map((c) => c.company.replace(/\s+/g, '')).filter(Boolean)).size > 1;
  // (2026-12-23) 위 칸 업체명 ↔ 붙인 확인서 업체·확인서 밖 기기의 임대 기록 거래처(companyCheck.ts — 서버도 같은 함수로 다시 봄)
  const companyOthersNow = useMemo(
    () =>
      companyOthers(
        { company: head.company, companyFull: head.companyFull },
        flow === 'confirm' ? confirms : [],
        manualUnits.flatMap((u) => (u.chosen ? [{ vendor: u.chosen.vendor, region: u.chosen.region, seq: u.chosen.seq }] : [])),
      ),
    [head.company, head.companyFull, flow, confirms, manualUnits],
  );
  const companyAcked = companyOthersNow.length > 0 && companyAckAt === companyAckSig(head, companyOthersNow);

  // ── 사진으로 기기 채우기 — 화면에 보일 것(확인서 없이 쓰기만, 그릴 때마다 계산 — 저장 안 함) ──
  const photoFlow = flow === 'none';
  const todayYmd = kstToday();
  /** 읽으려고 올린 사진(사진 줄에 있는 것만 — 숫자·딱지) */
  const readEntries = useMemo(() => readEntriesOf(photos, photoReads.reads), [photos, photoReads.reads]);
  /** 사진 기기(사진 목록에 아직 없는 결과 포함 — 또렷함·사진 값 다름) */
  const photoDevices = useMemo(() => mergeReads(readEntriesOf(photos, photoReads.reads, true)), [photos, photoReads.reads]);
  const photoIndex = useMemo(() => new Map(photos.map((p, i) => [p.path, i] as const)), [photos]);
  const hasPhotoCards = manualUnits.some(isPhotoCard);
  /** 지금 카드로 다시 판정 — 안 이은 이유·오타 고치기·업체 섞임 표시만(잇기는 묶음 찾기 결과가 올 때만 — 사람이 `다시 고르기`한 것을 다시 잇지 않게) */
  const livePlan = useMemo(
    () =>
      photoFlow && hasPhotoCards
        ? planFor(manualUnits, photoDevices, { headCompany: head.company, headCompanyFull: head.companyFull, today: todayYmd })
        : null,
    [photoFlow, hasPhotoCards, manualUnits, photoDevices, head.company, head.companyFull, todayYmd],
  );
  const readSummary = useMemo(
    () => (photoFlow && readEntries.length ? photoReadSummary(readEntries, manualUnits) : null),
    [photoFlow, readEntries, manualUnits],
  );
  /** 업체 섞임(L10) — 2곳 이상일 때만, 기준 업체가 아닌 카드에 업체 딱지(기준을 못 정했으면 가장 많은 곳 말고 전부) */
  const vendorGroups = livePlan && livePlan.vendorGroups.length >= 2 ? livePlan.vendorGroups : [];
  const vendorBadgeAt = new Map<number, string>();
  vendorGroups.forEach((g, gi) => {
    const odd = livePlan?.anchorVendor != null ? !g.anchor : gi > 0;
    if (odd) for (const i of g.indexes) vendorBadgeAt.set(i, g.name || '(업체 없음)');
  });
  const autoLinkedCount = manualUnits.filter((u) => u.chosen && u.autoLinked).length;

  // ── 보낼 순서: 확인서(고른 순서)·줄 순서대로 들어온 기기 → 확인서 밖 기기 ─────────────
  const ordered = useMemo(() => {
    const out: Unit[] = [];
    const used = new Set<string>();
    for (const c of confirms) {
      for (const v of statusesByConfirm.get(c.id) ?? []) {
        if (v.status.state !== 'in') continue;
        const u = units[v.status.unitIndex];
        if (u && !used.has(u.uid)) {
          out.push(u);
          used.add(u.uid);
        }
      }
    }
    for (const u of units) if (!used.has(u.uid)) out.push(u);
    return out;
  }, [confirms, statusesByConfirm, units]);

  const unitLabel = useCallback(
    (u: Unit): string => {
      if (u.confirmLine) {
        const hit = resolveLineRef(confirms, u.confirmLine);
        return hit ? `${hit.confirm.docNo || '확인서'} ${lineLabel(hit.line)}` : '확인서 기기';
      }
      const k = manualUnits.indexOf(u);
      return flow === 'confirm' ? `확인서 밖 ${k + 1}번 기기` : `${k + 1}번 기기`;
    },
    [confirms, manualUnits, flow],
  );
  const unitTarget = useCallback(
    (u: Unit): string => {
      if (u.confirmLine) {
        const hit = resolveLineRef(confirms, u.confirmLine);
        return hit ? rowDomId(hit.confirm.id, hit.line.lineKey) : 'wd-sec-confirm';
      }
      return `wd-unit-${manualUnits.indexOf(u)}`;
    },
    [confirms, manualUnits],
  );

  // ── 보내기 전에 고칠 것(서버와 같은 함수 — checkUnitLines·remainingLineProblems·duplicateUnitProblems) ──
  const lineCheck = useMemo(() => checkUnitLines(ordered, confirms), [ordered, confirms]);
  const unitProblems = useMemo(() => {
    const byUid = new Map<string, string[]>(units.map((u) => [u.uid, [] as string[]]));
    ordered.forEach((u, i) => {
      const p = byUid.get(u.uid)!;
      if (u.serverMsg) p.push(u.serverMsg);
      if (!u.category) p.push('품목(데스크탑·노트북·모니터·빔프로젝트·기타주변기기)을 골라 주세요.');
      if (u.category && u.stockWant) {
        const loc = u.stockLocation.trim();
        if (!isPcCategory(u.category) && !loc) p.push(STOCK_LOCATION_REQUIRED_MESSAGE);
        else if (loc === '임대중') p.push('재고 위치에 "임대중"은 쓸 수 없어요.');
      }
      if (!u.assetId.trim() && !u.serial.trim()) {
        p.push(u.confirmLine ? '실제 자산번호나 S/N 을 적어 주세요(라벨을 보고).' : '자산번호나 S/N 을 적어 주세요.');
        return;
      }
      if (u.confirmLine) {
        if (lineCheck.gone.some((g) => g.index === i)) p.push('확인서 줄을 못 찾았어요 — 확인서를 다시 불러와 주세요.');
        for (const b of lineCheck.bad) if (b.index === i) p.push(stripUnitNo(b.message));
        return;
      }
      const cp = chosenProblemOf(u);
      if (u.chosen && cp) p.push(cp);
      else if (!u.chosen && !u.notInList) {
        // needsBatch = 사진 카드가 묶음 찾기를 기다림(대기열이 비면 0.45초 뒤 — L17)
        if (u.lookup.status === 'loading' || timers.current.has(u.uid) || needsBatch(u)) p.push('임대리스트에서 찾는 중이에요.');
        else if (u.lookup.status === 'done' && u.lookup.result.state === 'error') p.push('임대리스트를 못 찾았어요 — 🔁 다시 찾기를 눌러 주세요.');
        else p.push("임대리스트 기록의 '이 기록이 맞아요'를 누르거나, 없는 기기면 '임대리스트에 없는 기기예요'를 체크해 주세요.");
      }
    });
    const dups = duplicateUnitProblems(
      ordered.map((u) => ({ assetId: u.assetId, serial: u.serial, rentalRow: !u.confirmLine && u.chosen ? u.chosen.rentalRow : null })),
    );
    for (const d of dups) {
      const u = ordered[d.index];
      const msg = d.message.replace(/^(\d+)번 기기와/, (_m, n: string) => `${ordered[Number(n) - 1] ? unitLabel(ordered[Number(n) - 1]) : `${n}번 기기`}과(와)`);
      if (u) byUid.get(u.uid)?.push(`${msg}.`);
    }
    return byUid;
    // timers.current 는 렌더마다 읽음(찾는 중 표시)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units, ordered, lineCheck, unitLabel]);

  const lineProblems = useMemo(
    () => (flow === 'confirm' ? remainingLineProblems(confirms, units, missing, earlier) : []),
    [flow, confirms, units, missing, earlier],
  );
  const lineProblemByKey = useMemo(() => new Map(lineProblems.map((p) => [lineRefKey(p), p.message] as const)), [lineProblems]);

  const problems: Problem[] = [];
  if (missingTable) problems.push({ sec: 'photos', text: '반출 보고 표(SQL)를 먼저 실행해야 해요.' });
  // (2026-12-02 대신 쓰기) 옛 보고 머리를 읽어야 정정 줄 미리 보기 = 실제 글(C3). 보낼 수 없는 대신 쓰기는 서버도 거절(V11)
  if (replacesId) {
    const band = { sec: 'preview' as const, target: 'wd-replaces-band' };
    if (!rewriteNow || rewriteNow.status === 'loading') problems.push({ ...band, text: '대신할(취소한) 보고를 읽는 중이에요.' });
    else if (rewriteNow.status === 'error') problems.push({ ...band, text: '대신할(취소한) 보고를 못 읽었어요 — 맨 위 파란 띠의 🔄 다시 읽기를 눌러 주세요.' });
    else if (rewriteBlock) problems.push({ ...band, text: rewriteBlock });
  }
  if (photosLoading) problems.push({ sec: 'photos', text: '사진 목록을 읽는 중이에요.' });
  else if (uploading)
    problems.push({
      sec: 'photos',
      text: uploading.read ? `사진을 올리고 읽는 중이에요(${uploading.done}/${uploading.total}).` : `사진을 올리는 중이에요(${uploading.done}/${uploading.total}).`,
    });
  else if (!photos.length) problems.push({ sec: 'photos', text: '사진을 1장 이상 올려 주세요.' });
  // 사진 읽는 중·묶어 찾는 중엔 보내지 않음(L17 — 반쯤 채워진 채 보내지 않게)
  if (photoReads.rereading > 0) problems.push({ sec: 'photos', text: `사진 글자를 다시 읽는 중이에요(${photoReads.rereading}장).` });
  // (확인서 흐름의 되살리기 묶음 찾기는 카드마다 "찾는 중" 줄로 막힘 — 예전 화면 그대로)
  if (batchCount > 0 && flow === 'none') problems.push({ sec: 'units', text: '임대리스트에서 기기를 한 번에 찾는 중이에요.' });
  if (flow === 'confirm') {
    if (confirmBlocked && confirms.length) problems.push({ sec: 'confirm', text: "표(SQL 블록 C)를 먼저 실행해야 확인서로 보낼 수 있어요 — '확인서 빼고 쓰기'로 지금 보낼 수 있어요." });
    if (reloading) problems.push({ sec: 'confirm', text: '확인서를 다시 불러오는 중이에요.' });
    for (const c of confirms) {
      const m = confirmMsgs[c.id];
      if (m?.block) problems.push({ sec: 'confirm', text: `${c.docNo || '확인서'}: ${m.text}`, target: `wd-cf-${c.id}` });
    }
    if (!units.length) problems.push({ sec: 'confirm', text: "들어온 기기가 없어요 — 체크표에서 들어온 줄을 체크하거나 '＋ 확인서에 없는 기기'를 넣어 주세요." });
  }
  if (units.length > WITHDRAWAL_MAX_UNITS)
    problems.push({ sec: 'units', text: `기기는 한 보고에 ${WITHDRAWAL_MAX_UNITS}대까지예요 — 나눠서 보내 주세요(같은 확인서로 다음 보고).` });
  ordered.forEach((u) => {
    const list = unitProblems.get(u.uid) ?? [];
    const label = unitLabel(u);
    list.forEach((text) => problems.push({ sec: u.confirmLine ? 'confirm' : 'units', target: unitTarget(u), text: `${label}: ${text}` }));
  });
  if (flow === 'confirm') {
    for (const c of confirms) {
      const mine = lineProblems.filter((p) => p.confirmId === c.id);
      const open = mine.filter((p) => viewOf(c.id, p.lineKey)?.status.state === 'open');
      if (open.length) {
        problems.push({
          sec: 'confirm',
          target: rowDomId(c.id, open[0].lineKey),
          text: `${c.docNo || '확인서'}: 안 들어온 기기 ${open.length}개 — 이유를 골라 주세요('남은 것 전부: 다음에 회수' 한 번에 가능).`,
        });
      }
      for (const p of mine) if (!open.includes(p)) problems.push({ sec: 'confirm', target: rowDomId(c.id, p.lineKey), text: p.message });
    }
  }
  if (head.reportDate && (!isValidYmd(head.reportDate) || head.reportDate > kstToday()))
    problems.push({ sec: 'people', text: '회수일은 오늘이나 그 전 날짜여야 해요.' });
  if (reason.length > WITHDRAWAL_FIELD_MAX.reason)
    problems.push({ sec: 'people', text: `회수사유가 너무 길어요(칩 포함 ${WITHDRAWAL_FIELD_MAX.reason}자까지).` });
  if (head.note.trim().length > WITHDRAWAL_NOTE_MAX) problems.push({ sec: 'people', text: `특이사항은 ${WITHDRAWAL_NOTE_MAX}자까지예요.` });
  if (companyOthersNow.length && !companyAcked)
    problems.push({
      sec: 'people',
      target: 'wd-company-check',
      text: `업체명이 ${companyOthersNow.map(companyOtherLabel).join(', ')} 업체와 달라요 — 위 칸을 고치거나 '업체가 달라도 맞아요'를 체크해 주세요.`,
    });

  /** 화면의 "안 들어옴" = 체크표 상태가 missing 인 줄만(들어온 줄·잠긴 줄의 옛 이유는 안 보냄), 열쇠는 지금 것 */
  const draftMissing = useMemo((): MissingUnit[] => {
    if (flow !== 'confirm') return [];
    const out: MissingUnit[] = [];
    for (const c of confirms) {
      for (const v of statusesByConfirm.get(c.id) ?? []) {
        if (v.status.state === 'missing') out.push({ confirmId: c.id, lineKey: v.line.lineKey, reason: v.status.reason, text: v.status.text.trim() });
      }
    }
    return out;
  }, [flow, confirms, statusesByConfirm]);

  const message = useMemo(() => {
    const withConfirm = flow === 'confirm' && confirms.length > 0;
    const parts = withConfirm ? messageConfirmParts(confirms, units, missing, earlier) : null;
    return buildWithdrawalMessage({
      date: isValidYmd(head.reportDate) ? head.reportDate : kstToday(),
      company: head.company,
      requester: head.requester,
      reason,
      author: head.author,
      units: ordered.map((u) => ({
        category: u.category,
        model: u.model.trim(),
        serial: u.serial.trim(),
        assetId: u.assetId.trim().toUpperCase(),
        broken: u.condition !== '정상',
        notInList: !u.confirmLine && !u.chosen && u.notInList,
        condition: u.condition,
        onConfirm: !!u.confirmLine,
      })),
      photoCount: photos.length,
      albumUrl: `${origin || ''}/album?id=${id}`,
      ...(parts ? { confirms: parts.confirms, missing: parts.missing } : {}),
      note: head.note,
      // (2026-12-02 C3) 대신 쓰기 — 서버 보내기와 같은 정정 줄 재료(옛 보고 줄에서 읽은 값). 없으면 예전 글 그대로
      ...(rewriteDone ? { replaces: rewriteDone.correction } : {}),
    });
  }, [flow, confirms, units, missing, earlier, head, reason, ordered, photos.length, origin, id, rewriteDone]);
  // 📦 IT재고 미리 보기 — 누를 때만 시트를 읽음(안 눌러도 보내짐). 누른 뒤 칸이 바뀌면 "다시 눌러 주세요"
  const stockPreviewKey = useMemo(
    () => JSON.stringify(ordered.map((u) => [u.category, u.assetId.trim().toUpperCase(), u.serial.trim(), u.condition, u.stockWant, u.stockLocation.trim()])),
    [ordered],
  );
  const stockPreviewList = useMemo(() => ordered.filter((u) => u.category && (u.assetId.trim() || u.serial.trim())), [ordered]);
  async function runStockPreview() {
    if (!stockPreviewList.length || stockPrev.status === 'loading') return;
    const key = stockPreviewKey;
    const labels = stockPreviewList.map(unitLabel);
    setStockPrev({ status: 'loading' });
    try {
      const res = await previewWithdrawalStock(
        stockPreviewList.map((u) => ({
          category: u.category as WithdrawalCategory,
          assetId: u.assetId.trim().toUpperCase(),
          serial: u.serial.trim(),
          condition: u.condition,
          stockWant: u.stockWant,
          stockLocation: u.stockLocation.trim(),
        })),
      );
      if (!alive.current) return;
      if (res.ok) setStockPrev({ status: 'done', key, labels, rows: res.rows, failedTabs: res.failedTabs.length });
      else setStockPrev({ status: 'error', message: (res as { error?: string }).error || 'IT재고를 읽지 못했어요 — 잠시 뒤 다시 눌러 주세요.' });
    } catch {
      if (alive.current) setStockPrev({ status: 'error', message: '연결이 끊겨 IT재고를 읽지 못했어요 — 다시 눌러 주세요.' });
    }
  }
  const notInListCount = manualUnits.filter((u) => !u.chosen && u.notInList).length;
  const confirmUnitCount = units.length - manualUnits.length;

  function scrollToSection(sec: SectionKey, target?: string) {
    if (sec === 'confirm' || target?.startsWith('wd-cf-row-')) setRevealLines(true);
    const el = document.getElementById(target ?? `wd-sec-${sec}`) ?? document.getElementById(`wd-sec-${sec}`);
    el?.scrollIntoView({ behavior: 'smooth', block: target ? 'center' : 'start' });
  }

  // ── 보내기 ────────────────────────────────────────────────
  function applyFail(res: WithdrawalSubmitFail) {
    if (res.missingTable) setMissingTable(true);
    if (res.confirmColumnsMissing) setConfirmBlocked(true);
    const order = sentOrder.current;
    const msgs = new Map<string, string>();
    for (const b of res.badUnits ?? []) {
      const uid = order[b.index];
      if (uid) msgs.set(uid, stripUnitNo(b.message));
    }
    const recheck = new Set<string>();
    let confirmChanged = false;
    for (const r of res.needRecheck ?? []) {
      const uid = order[r.index];
      if (!uid) continue;
      msgs.set(uid, stripUnitNo(r.message));
      if (r.reason === 'confirm_changed') confirmChanged = true;
      else recheck.add(uid);
    }
    if (msgs.size) {
      setUnits((prev) => prev.map((u) => (msgs.has(u.uid) ? { ...u, serverMsg: msgs.get(u.uid)!, chosen: recheck.has(u.uid) ? null : u.chosen } : u)));
      // 다시 고를 기기는 후보를 새로 찾음
      for (const u of units) if (recheck.has(u.uid)) void runLookup(u.uid, u.assetId, u.serial);
    }
    let reload = confirmChanged;
    if (res.confirmProblems?.length) {
      setConfirmMsgs((prev) => {
        const next = { ...prev };
        for (const p of res.confirmProblems!) next[p.confirmId] = { text: p.message, block: p.reason !== 'unreadable' };
        return next;
      });
      if (res.confirmProblems.some((p) => p.reason === 'changed')) reload = true;
    }
    if (res.missingLines?.length) {
      setLineMsgs((prev) => {
        const next = { ...prev };
        for (const p of res.missingLines!) next[lineRefKey(p)] = p.message;
        return next;
      });
    }
    if (res.missingLines?.length || res.confirmProblems?.length || msgs.size) setRevealLines(true);
    if (reload) void reloadConfirms();
    // (2026-12-02) 대신 쓰기를 서버가 안 받음 — 옛 보고 머리를 다시 읽어 띠·고칠 것을 지금 값으로
    if ((res.replacesRejected || res.voidColumnsMissing) && replacesId) void loadRewriteHead(replacesId);
    setSubmitError(res.error);
    // 첫 문제 자리로
    setTimeout(() => {
      const firstUid = order.find((uid) => msgs.has(uid));
      const u = firstUid ? unitsRef.current.find((x) => x.uid === firstUid) : undefined;
      const p = res.missingLines?.[0];
      const c = res.confirmProblems?.[0];
      const target = u ? unitTarget(u) : p ? rowDomId(p.confirmId, p.lineKey) : c ? `wd-cf-${c.confirmId}` : null;
      if (target) document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  }

  async function send() {
    if (problems.length || submitting || waitingImages) return;
    const withConfirm = flow === 'confirm' && confirms.length > 0;
    // 확인서 그림이 만들어지는 중이면 끝날 때까지(최대 30초) — 반쯤 올라간 채로 보내지 않게(I13)
    let imageFailed: string[] = [];
    if (withConfirm) {
      setWaitingImages(true);
      const w = await waitUntilIdle(30000);
      if (!alive.current) return;
      setWaitingImages(false);
      if (!w.done) {
        setSubmitError('확인서 그림을 아직 만드는 중이에요 — 잠시 뒤 보내기를 다시 눌러 주세요. 오래 걸리면 확인서 카드의 🔄 다시 만들기를 눌러 보세요.');
        return;
      }
      imageFailed = w.failed;
    }
    const imageLines = withConfirm
      ? confirms.map((c) => {
          if (imageFailed.includes(c.id)) return `확인서 그림: ${c.docNo || '확인서'} 못 만듦(그림 없이 보내요)`;
          const n = imageStates[c.id]?.total ?? 0; // 기다리는 동안 끝난 것은 아직 모를 수 있어 0 이면 장 수를 안 적음
          return `확인서 그림: ${c.docNo || '확인서'}${n > 0 ? ` ${n}장` : ''}`;
        })
      : [];
    const empty = [
      !head.company.trim() && '업체명',
      !head.requester.trim() && '요청자',
      !reason && '회수사유',
      !head.author.trim() && '작성자',
    ].filter(Boolean) as string[];
    const confirmLines = withConfirm
      ? confirms.map((c) => {
          const p = confirmProgress(c.id, statusesByConfirm.get(c.id) ?? []);
          return `확인서 ${c.docNo || ''} ${c.type} — IT ${p.total}대 중 ${p.inNow}대 들어옴${p.inEarlier ? ` · 이전 보고 ${p.inEarlier}대` : ''}${p.missing ? ` · 안 들어옴 ${p.missing}대` : ''}`;
        })
      : [];
    const ask = [
      WITHDRAWAL_KAKAO_ENABLED
        ? `카톡방 "${WITHDRAWAL_KAKAO_ROOM}" 으로 반출 보고를 보낼까요?`
        : '시험 모드예요 — 카톡·IT재고에는 아무것도 안 쓰고 보고만 저장할까요?',
      ...(replacesId && rewriteDone ? [`정정 — 취소한 ${correctionTarget(rewriteDone.correction)}를 대신해요(카톡 맨 위에 정정 한 줄).`] : []),
      ...confirmLines,
      ...imageLines,
      `기기 ${units.length}대 · 사진 ${photos.length}장${withConfirm && manualUnits.length ? ` · 확인서 밖 ${manualUnits.length}대` : ''}${notInListCount ? ` · 임대리스트 없음 ${notInListCount}대` : ''}`,
      empty.length ? `\n비어 있는 칸: ${empty.join(', ')} — 글에 "(미입력)"으로 가요.` : '',
      // 사진으로 저절로 이은 기기(설계 §8-1 — 오독이 같은 업체의 다른 번호가 되는 남은 위험)
      autoLinkedCount ? `\n사진으로 저절로 이은 기기 ${autoLinkedCount}대 — 카드의 📷 사진과 번호를 한 번 훑어 주세요.` : '',
      '\n보낸 뒤에는 사진을 지울 수 없어요.',
    ].join('\n');
    if (!confirm(ask)) return;

    sentOrder.current = ordered.map((u) => u.uid);
    const draft: WithdrawalDraft = {
      reportDate: head.reportDate || undefined,
      company: head.company,
      companyFull: head.companyFull,
      region: head.region,
      leaseNo: head.leaseNo,
      requester: head.requester,
      reason,
      author: head.author,
      units: ordered.map((u) => ({
        category: u.category as Exclude<UnitFields['category'], ''>,
        model: u.model,
        assetId: u.assetId,
        serial: u.serial,
        broken: u.condition !== '정상',
        rentalRow: !u.confirmLine && u.chosen ? u.chosen.rentalRow : null,
        // L18 — 저절로 이은 것만(서버는 via 'photo_auto' 로 적기만, 재확인은 그대로). 아니면 칸 자체가 없음(예전 본문 그대로)
        ...(!u.confirmLine && u.chosen && u.autoLinked ? { autoLinked: true } : {}),
        notInList: !u.confirmLine && !u.chosen && u.notInList,
        confirmLine: u.confirmLine,
        lineAck: u.confirmLine ? u.lineAck : false,
        condition: u.condition,
        accessories: cleanAccessories(u.category, u.accessories),
        note: u.note.trim(),
        stockWant: u.stockWant,
        ...(u.stockWant && u.stockLocation.trim() ? { stockLocation: u.stockLocation.trim() } : {}),
      })),
      photoPaths: photos.map((p) => p.path),
      ...(withConfirm ? { confirmIds: confirms.map((c) => c.id), missing: draftMissing } : {}),
      note: head.note.trim(),
      // (2026-12-02 V11) 대신 쓰기 — id 하나만(정정 줄 값·취소됨 확인은 서버가 옛 보고 줄에서). 없으면 칸 자체가 없음(예전 본문 그대로)
      ...(replacesId ? { replacesId } : {}),
      // (2026-12-23) 업체가 다른데 ☑ 했을 때만(같으면 칸 자체가 없음)
      ...(companyOthersNow.length && companyAcked ? { companyAck: true } : {}),
    };

    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await submitWithdrawalReport(id, draft);
      if (!alive.current) return;
      if (res.ok) {
        removeDraft(id);
        saveAuthor(head.author);
        setResult({
          report: res.report,
          notice: { kakaoMessage: res.kakaoMessage, warning: res.warning, alreadySaved: res.alreadySaved, confirmWarnings: res.confirmWarnings },
        });
        // 새로 고치거나 뒤로 가도 이 보고의 상세가 열리게(Next 라우터와 같이 움직임)
        window.history.replaceState(null, '', `/withdrawal/${id}`);
        document.querySelector('.content-scroll')?.scrollTo({ top: 0 });
      } else {
        applyFail(res);
      }
    } catch {
      if (alive.current)
        setSubmitError(
          '보내는 중 연결이 끊겼어요. 저장됐는지 모르니 보내기를 한 번 더 눌러 주세요 — 이미 저장됐으면 두 번 저장되지 않고 그 보고를 보여 줘요.',
        );
    } finally {
      if (alive.current) setSubmitting(false);
    }
  }

  // ── 보낸 뒤: 상세 화면 그대로 ───────────────────────────────
  if (result) return <WithdrawalDetail initial={result.report} notice={result.notice} justSaved />;

  const busy = submitting || waitingImages;
  const firstProblem = problems[0];
  const readyUnits = units.filter((u) => (unitProblems.get(u.uid) ?? []).length === 0).length;
  const today = kstToday();
  const found = pickResult?.state === 'found' ? pickResult : null;

  const topBands = (
    <>
      <div className="wd-topbar">
        <Link href="/withdrawal" className="btn btn-ghost wd-btn">
          ← 목록
        </Link>
        <span className="wd-topbar-note">쓰는 내용은 이 기기에 임시로 기억돼요 — 끊겨도 다시 열면 이어 써요.</span>
      </div>

      {!WITHDRAWAL_KAKAO_ENABLED && <TestModeBand compact />}
      {notice && (
        <div className="wd-error" role="alert">
          {notice}
        </div>
      )}
      {missingTable && (
        <div className="wd-error" role="alert">
          {MSG_MISSING_TABLE}
        </div>
      )}
      {replacesId && (
        // 대신 쓰기 파란 띠(§5-2 3번) — 옛 보고 회수일·업체·대수 + 정정 줄 안내, 못 보내는 이유
        <div className="wd-fill" id="wd-replaces-band" role="status">
          <span>
            {rewriteDone ? (
              <>
                ✍ 취소한 <b>{correctionTarget(rewriteDone.correction)}</b>를 대신하는 보고예요 — 보내면 카톡 맨 위에 &lsquo;정정&rsquo; 한 줄이 붙어요.
                {rewritePhotos && rewritePhotos.photoTotal > 0 && rewritePhotos.photoFailed === 0 ? ` 사진 ${rewritePhotos.photoTotal}장은 옮겨 왔어요.` : ''}
                {rewriteBlock && <b className="wd-cf-note-warn"> ⚠ {rewriteBlock}</b>}
              </>
            ) : rewriteNow?.status === 'error' ? (
              <>⚠ 대신할(취소한) 보고를 못 읽었어요 — {rewriteNow.message}</>
            ) : (
              <>✍ 대신할(취소한) 보고를 읽는 중…</>
            )}
          </span>
          <span>
            {rewriteNow?.status === 'error' && (
              <button type="button" className="wd-link" onClick={() => void loadRewriteHead(replacesId)}>
                🔄 다시 읽기
              </button>
            )}{' '}
            <Link className="wd-link" href={`/withdrawal/${replacesId}`} prefetch={false}>
              취소한 보고 보기 →
            </Link>
          </span>
        </div>
      )}
      {rewritePhotos && rewritePhotos.photoFailed > 0 && (
        <div className="pr-warn" role="alert">
          ⚠ 취소한 보고의 사진 {rewritePhotos.photoTotal}장 중 {rewritePhotos.photoFailed}장을 못 옮겼어요 — 취소한 보고 상세에서 사진을 보고 여기에 직접
          올려 주세요.
          <button type="button" className="pr-warn-x" onClick={() => setRewritePhotos(null)} aria-label="알림 닫기">
            ×
          </button>
        </div>
      )}
      {restoredNote && (
        <div className="wd-info">
          {restoredNote}
          <button type="button" className="pr-warn-x" onClick={() => setRestoredNote('')} aria-label="알림 닫기">
            ×
          </button>
        </div>
      )}
    </>
  );

  const picker = (skipLabel: string, onSkip: () => void) => (
    <>
      {/* 고르기 결과에 블록 C 전 표시가 있으면 ConfirmPicker 가 같은 띠를 그림 */}
      {confirmBlocked && !found?.confirmColumnsMissing && (
        <div className="wd-match-warn" role="status">
          ⚠ {MSG_BLOCK_C}
        </div>
      )}
      <ConfirmPicker
        today={today}
        date={pickDate}
        onDateChange={(d) => {
          setPickQuery('');
          setPickRegion('');
          setTodoOn(false);
          setPickDate(d);
        }}
        region={pickRegion}
        onRegionChange={setPickRegion}
        query={pickQuery}
        onQueryChange={setPickQuery}
        loading={pickLoading}
        result={pickResult}
        selectedIds={confirms.map((c) => c.id)}
        pickDisabled={busy || confirmBlocked}
        refreshing={importing}
        onPick={onPick}
        openResult={openResult}
        openLoading={openLoading}
        onOpenRetry={() => void loadOpen()}
        todoOn={todoOn}
        onTodoChange={onTodoChange}
        todoResult={todoResult}
        todoLoading={todoLoading}
        onTodoRetry={() => void loadTodo()}
        onSkip={onSkip}
        onRetry={() => {
          const req = currentPickRequest();
          if (req) void runPick(req, true);
        }}
        onRefreshImport={() => void runImport(true)}
        skipLabel={skipLabel}
        specOf={specOf}
        specUnread={specUnread}
        onSpecRetry={retrySpecs}
      />
      {found?.omitted ? (
        <div className="wd-match-note">확인서가 많아 {found.omitted}장은 안 보여요 — 검색칸에 업체·순번으로 좁혀 찾아 주세요.</div>
      ) : null}
      {!(pickResult && pickResult.state !== 'input' && pickResult.fresh?.stale) && (
        <div className="wd-match-sub">
          방금 영업에서 만든 확인서가 안 보이면{' '}
          <button type="button" className="wd-link" onClick={() => void runImport(true)} disabled={importing}>
            {importing ? '받는 중…' : '🔄 영업 확인서 다시 받기'}
          </button>
        </div>
      )}
      {importNote && (
        <div className={importNote.tone === 'warn' ? 'wd-match-warn' : 'wd-match-note'} role="status">
          {importNote.text}
        </div>
      )}
    </>
  );

  // ── 첫 단계: 어떤 회수인가요?(P8 · Q1) ─────────────────────────
  if (flow === 'pick') {
    return (
      <div className="app wd-page wd-form">
        {topBands}
        <section className="panel wd-sec" id="wd-sec-confirm">
          <h3 className="wd-sec-title">📋 어떤 회수인가요?</h3>
          <div className="wd-match-sub" style={{ marginBottom: 10 }}>
            영업 <b>철수·교체 확인서</b>를 고르면 그 확인서의 기기 목록이 체크표로 나와요. 확인서가 없는 회수(서비스팀 교체·택배 반납 등)는 맨 아래{' '}
            <b>확인서 없이 쓰기</b>.
          </div>
          {!restored ? (
            <div className="wd-match-note">불러오는 중…</div>
          ) : (
            <>
              {initLoading && <div className="wd-match-note">📋 확인서를 불러오는 중…</div>}
              {initError && (
                <div className="wd-match-warn" role="alert">
                  ⚠ {initError}
                  {initialConfirmId && (
                    <>
                      {' '}
                      <button type="button" className="wd-link" onClick={() => void loadInitialConfirm(initialConfirmId)} disabled={initLoading}>
                        다시 불러오기
                      </button>
                    </>
                  )}
                </div>
              )}
              {!initLoading && picker('확인서 없이 쓰기', skipConfirm)}
            </>
          )}
        </section>
      </div>
    );
  }

  /** 사진으로 기기 채우기 카드 props(확인서 없이 쓰기만 — 확인서 흐름 카드는 예전 모양 그대로) */
  const photoPropsOf = (u: Unit, i: number) => {
    if (!photoFlow) return {};
    const d = livePlan?.decisions[i];
    const skip = d && d.action === 'skip' ? d : null;
    const fix = skip?.fix && skip.candidate ? skip.fix : null;
    const cand = skip?.candidate;
    return {
      photoNos: photoNosOf(u, photoIndex),
      onZoomPhoto: (no: number) => setZoom(no - 1),
      photoNotes: photoNotesFor(u, photoDevices),
      vendorBadge: vendorBadgeAt.get(i),
      autoHead: u.chosen && u.autoLinked ? autoLinkedLabel(u, u.chosen) : null,
      skipReason: autoLinkSkipText(d),
      fix,
      onFix: fix && cand ? () => fixAndLink(u.uid, fix, cand) : undefined,
    };
  };

  const unitCards = manualUnits.map((u, i) => (
    <UnitCard
      key={u.uid}
      {...photoPropsOf(u, i)}
      index={i}
      unit={u}
      lookup={u.lookup}
      chosen={u.chosen}
      chosenProblem={chosenProblemOf(u)}
      showNoMatch={u.showNoMatch}
      problems={unitProblems.get(u.uid) ?? []}
      canRemove={flow === 'confirm' || manualUnits.length > 1}
      disabled={busy}
      onChange={(patch) => patchUnit(u.uid, patch)}
      onRemove={() => removeUnit(u.uid)}
      onChoose={(c) => chooseRecord(u.uid, c)}
      onUnchoose={() => unchoose(u.uid)}
      onRetry={() => retryLookup(u.uid)}
      onShowNoMatch={() => setUnits((prev) => prev.map((x) => (x.uid === u.uid ? { ...x, showNoMatch: true } : x)))}
      manual={{
        value: { condition: u.condition, accessories: u.accessories, note: u.note, stockWant: u.stockWant, stockLocation: u.stockLocation },
        onChange: (p) => patchManual(u.uid, p),
      }}
      locationListId={LOCATION_LIST_ID}
      staleNotice={u.lookup.status === 'done' ? staleRentalNotice(u.lookup.result, today) : null}
      confirmNote={flow === 'confirm' ? '확인서에 없는 기기' : undefined}
      aboveSlot={
        <>
          {u.info && <div className="wd-match-note">{u.info}</div>}
          <ConfirmMatchBox
            result={u.cf.status === 'done' ? u.cf.result : null}
            loading={u.cf.status === 'loading'}
            selectedIds={confirms.map((c) => c.id)}
            disabled={busy || confirmBlocked || confirms.length >= WITHDRAWAL_CONFIRM_MAX}
            onLoad={(c) => loadConfirmForUnit(u.uid, c)}
            onRetry={() => retryConfirmFind(u.uid)}
          />
        </>
      }
    />
  ));

  const checklistRows = (c: ReturnConfirm): ChecklistRow[] =>
    (statusesByConfirm.get(c.id) ?? []).map((view) => {
      const k = lineRefKey({ confirmId: c.id, lineKey: view.line.lineKey });
      const st = view.status;
      if (st.state === 'in') {
        const u = units[st.unitIndex];
        const probs = u ? unitProblems.get(u.uid) ?? [] : [];
        const shown = revealLines ? probs : probs.filter((p) => p === u?.serverMsg || /같아요|같은 확인서 줄/.test(p));
        return {
          view,
          actual: u
            ? {
                assetId: u.assetId,
                serial: u.serial,
                lineAck: u.lineAck,
                condition: u.condition,
                accessories: u.accessories,
                note: u.note,
                stockWant: u.stockWant,
                stockLocation: u.stockLocation,
              }
            : undefined,
          problem: shown.length ? shown.join(' · ') : undefined,
        };
      }
      const etcEmpty = st.state === 'missing' && st.reason === '기타' && !st.text.trim();
      const problem = lineMsgs[k] ?? (revealLines || etcEmpty ? lineProblemByKey.get(k) : undefined);
      const prev = st.state === 'open' || st.state === 'missing' ? earlierMissingMap.get(k) : undefined;
      return {
        view,
        missingReason: st.state === 'missing' ? st.reason : null,
        missingText: st.state === 'missing' ? st.text : '',
        problem,
        ...(prev ? { prevMissing: { reason: prev.reason, text: prev.text, reportDate: prev.reportDate } } : {}),
      };
    });

  return (
    <div className="app wd-page wd-form">
      {/* 모니터 재고 위치 칸의 제안 목록 — 기기마다 그리지 않고 한 번만 */}
      <datalist id={LOCATION_LIST_ID}>
        {locations.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      {topBands}

      <div className="wd-form-grid">
        {/* ① 사진 */}
        <section className="panel wd-sec wd-sec-photos" id="wd-sec-photos">
          <h3 className="wd-sec-title">
            <span className="wd-step">1</span> 사진 {photos.length ? `${photos.length}장` : ''}
            <button type="button" className="wd-link" onClick={() => void loadPhotos()} disabled={photosLoading || !!uploading}>
              🔄 사진 다시 읽기
            </button>
          </h3>
          <div className="wd-photo-btns">
            <button type="button" className="btn btn-primary wd-btn" onClick={() => camRef.current?.click()} disabled={!!uploading || missingTable || busy}>
              📷 찍기
            </button>
            <button type="button" className="btn btn-ghost wd-btn" onClick={() => albumRef.current?.click()} disabled={!!uploading || missingTable || busy}>
              🖼 앨범에서 고르기
            </button>
            <input
              ref={camRef}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={(e) => {
                void onFiles(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
            <input
              ref={albumRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                void onFiles(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
          </div>
          {photoFlow && (
            <PhotoReadBox
              onPick={(files) => void uploadFiles(files, true)}
              disabled={!!uploading || missingTable || busy || photosLoading}
              progress={uploading?.read ? uploading : null}
              summary={
                readSummary
                  ? { photos: readSummary.photos, devices: readSummary.devices, auto: readSummary.auto, confirm: readSummary.confirm, notFound: readSummary.notFound }
                  : null
              }
              failed={readSummary?.failed.filter((f) => f.canRetry).map((f) => ({ no: f.no, path: f.path, reason: f.reason }))}
              onReread={photoReads.reread}
              limitNote={readSummary?.failed.find((f) => !f.canRetry)?.reason ?? null}
              lookupBusy={batchCount > 0}
              lookupFailed={batchFailed && manualUnits.some((u) => u.lookup.status === 'done' && u.lookup.result.state === 'error')}
              onRetryLookup={retryBatchLookup}
            />
          )}
          {photoFlow && placeNote && (
            <div className="wd-match-warn" role="status">
              ⚠ {placeNote}
            </div>
          )}
          <div className="wd-paste">
            <PasteDropZone
              multiple
              disabled={!!uploading || missingTable || busy}
              status={uploading ? `사진 올리는 중… ${uploading.done}/${uploading.total}` : undefined}
              onFiles={(files) => void onFiles(files)}
            />
          </div>
          {uploading && !uploading.read && <div className="wd-uploading">사진 올리는 중… {uploading.done}/{uploading.total}</div>}
          {photosLoading && !photos.length && <div className="wd-match-note">사진 목록 읽는 중…</div>}
          <PhotoStrip
            photos={photos}
            onZoom={setZoom}
            onRemove={busy ? undefined : removePhoto}
            disabled={!!uploading}
            marks={photoFlow && readSummary ? readSummary.marks : undefined}
          />
          {!photosLoading && !photos.length && !uploading && (
            <div className="wd-match-note">회수한 기기·라벨(자산번호·S/N)·회수 확인서가 보이게 찍어 주세요. 1장 이상이어야 보내져요.</div>
          )}
          {photoErrors.map((e) => (
            <div key={e} className="wd-error">
              {e}
            </div>
          ))}
          {flow === 'confirm' && confirms.length > 0 && (
            <div className="wd-match-sub">영업 확인서는 앱이 그림으로 넣어요 — 서명 받은 종이가 있으면 그건 찍어 주세요.</div>
          )}
          <div className="wd-match-sub">보낸 뒤에는 사진을 지울 수 없어요(카톡의 사진 주소가 깨지지 않게).</div>
        </section>

        <div className="wd-form-main">
          {flow === 'confirm' ? (
            <>
              {/* ② 확인서 기기(체크표) */}
              <section className="panel wd-sec" id="wd-sec-confirm">
                <h3 className="wd-sec-title">
                  <span className="wd-step">2</span> 확인서 기기
                  <span className="wd-sec-sub">
                    들어옴 {confirmUnitCount}대{manualUnits.length ? ` · 확인서 밖 ${manualUnits.length}대` : ''}
                  </span>
                </h3>
                <div className="wd-match-sub" style={{ marginBottom: 8 }}>
                  가져온 기기의 자산번호·S/N 을 치면 맞는 줄이 <b>✅ 들어옴</b>으로 바뀌어요. 번호가 안 적힌 줄은 <b>이 줄로 들어옴</b>, 안 가져온 줄은 이유를
                  골라 주세요.
                </div>
                {confirmBlocked && (
                  <div className="wd-match-warn" role="alert" style={{ marginBottom: 8 }}>
                    ⚠ {MSG_BLOCK_C}{' '}
                    <button type="button" className="wd-link" onClick={removeAllConfirms} disabled={busy}>
                      확인서 빼고 쓰기
                    </button>
                  </div>
                )}
                {flash && (
                  <div className={flash.tone === 'warn' ? 'pr-warn' : 'wd-info'} role="status">
                    {flash.text}
                    <button type="button" className="pr-warn-x" onClick={() => setFlash(null)} aria-label="알림 닫기">
                      ×
                    </button>
                  </div>
                )}
                {reloading && <div className="wd-match-note">📋 확인서를 다시 불러오는 중…</div>}
                {reloadError && (
                  <div className="wd-match-warn" role="status" style={{ marginBottom: 8 }}>
                    ⚠ {reloadError}{' '}
                    <button type="button" className="wd-link" onClick={() => void reloadConfirms()} disabled={reloading}>
                      다시 불러오기
                    </button>
                  </div>
                )}
                {earlierError && (
                  <div className="wd-match-warn" style={{ marginBottom: 8 }}>
                    ⚠ 이 확인서로 이미 보낸 보고를 못 읽었어요 — 이미 들어온 줄이 🔒 로 안 보일 수 있어요. 보낼 때 서버가 다시 확인해요.
                  </div>
                )}
                {companyMismatch && (
                  <div className="wd-match-warn" style={{ marginBottom: 8 }}>
                    ⚠ 고른 확인서들의 업체가 달라요 — 같은 회수가 맞는지 확인해 주세요.
                  </div>
                )}
                {specUnread && (
                  <div className="wd-cf-spec-warn" role="status">
                    IT재고 사양을 다 못 읽었어요(보내기·체크는 그대로 돼요){' '}
                    <button type="button" className="wd-link" onClick={retrySpecs}>
                      🔄 사양 다시 읽기
                    </button>
                  </div>
                )}
                <div className="wd-units">
                  {confirms.map((c) => (
                    <div key={c.id} id={`wd-cf-${c.id}`}>
                      {confirmMsgs[c.id] && (
                        <div className={confirmMsgs[c.id].block ? 'wd-error' : 'wd-match-warn'} role="alert">
                          {confirmMsgs[c.id].text}
                        </div>
                      )}
                      <ConfirmImageCard
                        confirmId={c.id}
                        docNo={c.docNo}
                        state={imageStates[c.id]}
                        registerFrame={registerFrame}
                        onRemake={() => remakeImage(c.id)}
                        disabled={busy}
                      />
                      <ConfirmChecklist
                        confirm={c}
                        rows={checklistRows(c)}
                        progress={confirmProgress(c.id, statusesByConfirm.get(c.id) ?? [])}
                        disabled={busy}
                        onActualChange={(lineKey, patch) => onActualChange(c.id, lineKey, patch)}
                        onMarkIn={(lineKey) => onMarkIn(c.id, lineKey)}
                        onUndoIn={(lineKey) => onUndoIn(c.id, lineKey)}
                        onMissingChange={(lineKey, r, text) => onMissingChange(c.id, lineKey, r, text)}
                        onBulkMissing={() => onBulkMissing(c.id)}
                        onRemoveConfirm={() => removeConfirm(c.id)}
                        locationListId={LOCATION_LIST_ID}
                        specOf={specOf}
                      />
                    </div>
                  ))}
                </div>
                {pickerOpen ? (
                  <div className="wd-field-block">{picker('닫기', () => setPickerOpen(false))}</div>
                ) : (
                  confirms.length < WITHDRAWAL_CONFIRM_MAX &&
                  !confirmBlocked && (
                    <button type="button" className="btn btn-ghost wd-btn wd-add-unit" onClick={() => setPickerOpen(true)} disabled={busy}>
                      ＋ 확인서 더 (같은 회수에 확인서가 여러 장일 때)
                    </button>
                  )
                )}
              </section>

              {/* 확인서에 없는 기기(P17) */}
              <section className="panel wd-sec" id="wd-sec-units">
                <h3 className="wd-sec-title">
                  확인서에 없는 기기 {manualUnits.length ? `${manualUnits.length}대` : ''}
                  {manualUnits.length > 0 && (
                    <span className="wd-sec-sub">
                      준비됨 {manualUnits.filter((u) => (unitProblems.get(u.uid) ?? []).length === 0).length}/{manualUnits.length}
                    </span>
                  )}
                </h3>
                <div className="wd-match-sub">
                  확인서에 없는데 가져온 기기만 넣어 주세요 — 자산번호·S/N 을 적으면 임대리스트에서 찾아요. 맞는 기록의 <b>이 기록이 맞아요</b> 를 눌러야 이어져요.
                </div>
                {manualUnits.length > 0 && <div className="wd-units">{unitCards}</div>}
                <button
                  type="button"
                  className="btn btn-ghost wd-btn wd-add-unit"
                  onClick={addUnit}
                  disabled={busy || units.length >= WITHDRAWAL_MAX_UNITS}
                >
                  ＋ 확인서에 없는 기기 {units.length >= WITHDRAWAL_MAX_UNITS ? `(최대 ${WITHDRAWAL_MAX_UNITS}대)` : ''}
                </button>
              </section>
            </>
          ) : (
            /* ② 기기(확인서 없이 쓰기 — 예전 흐름) */
            <section className="panel wd-sec" id="wd-sec-units">
              <h3 className="wd-sec-title">
                <span className="wd-step">2</span> 기기 {units.length}대
                <span className="wd-sec-sub">
                  준비됨 {readyUnits}/{units.length}
                </span>
              </h3>
              <VendorMixBox vendors={vendorGroups.map((g) => ({ name: g.name, count: g.count }))} />
              <div className="wd-match-sub">
                자산번호나 S/N 을 적으면 임대리스트에서 찾아요. 맞는 기록의 <b>이 기록이 맞아요</b> 를 눌러야 이어져요.{' '}
                {hasPhotoCards && (
                  <>
                    사진으로 채운 기기는 <b>확실할 때만</b> 저절로 이어요.{' '}
                  </>
                )}
                {!pickerOpen && !confirmBlocked && (
                  <button type="button" className="wd-link" onClick={() => setPickerOpen(true)} disabled={busy}>
                    📋 영업 확인서에서 고르기
                  </button>
                )}
              </div>
              {pickerOpen && <div className="wd-field-block">{picker('닫기', () => setPickerOpen(false))}</div>}
              {flash && (
                <div className={flash.tone === 'warn' ? 'pr-warn' : 'wd-info'} role="status">
                  {flash.text}
                  <button type="button" className="pr-warn-x" onClick={() => setFlash(null)} aria-label="알림 닫기">
                    ×
                  </button>
                </div>
              )}
              <div className="wd-units">{unitCards}</div>
              <button
                type="button"
                className="btn btn-ghost wd-btn wd-add-unit"
                onClick={addUnit}
                disabled={busy || units.length >= WITHDRAWAL_MAX_UNITS}
              >
                ＋ 기기 더 {units.length >= WITHDRAWAL_MAX_UNITS ? `(최대 ${WITHDRAWAL_MAX_UNITS}대)` : ''}
              </button>
            </section>
          )}

          {/* ③ 업체·사람 */}
          <section className="panel wd-sec" id="wd-sec-people">
            <h3 className="wd-sec-title">
              <span className="wd-step">3</span> 업체·사람
            </h3>
            {flow === 'confirm' && confirms.length > 0 && (
              <div className="wd-match-sub" style={{ marginBottom: 8 }}>
                비어 있던 칸은 확인서 값으로 채웠어요. 고쳐도 돼요.
              </div>
            )}
            {photoFlow && headAutoNote && (
              <div className="wd-match-sub" style={{ marginBottom: 8 }}>
                비어 있던 칸은 사진으로 이은 기록에서 채웠어요. 고쳐도 돼요.
              </div>
            )}
            {fillFromRecord && fillDiffers && (
              <div className="wd-fill">
                <span>
                  첫 기록: <b>{firstRecord!.vendor || '(업체 없음)'}</b>
                  {firstRecord!.region ? ` · ${firstRecord!.region}` : ''}
                  {firstRecord!.seq ? ` · 순번 ${firstRecord!.seq}` : ''}
                </span>
                <button type="button" className="btn btn-ghost wd-btn" disabled={busy} onClick={() => setH(fillFromRecord)}>
                  채우기
                </button>
              </div>
            )}
            {companyOthersNow.length > 0 && (
              <div className="wd-error" id="wd-company-check" role="alert">
                <b>⚠ 업체명 &apos;{head.company || head.companyFull}&apos;이(가) 아래 업체와 달라요</b>
                {'\n'}한 보고에는 한 현장만 넣어요. 다른 현장 확인서를 붙였거나, 확인서를 바꾸면서 위 칸이 앞 업체로 남았을 수 있어요.
                {companyOthersNow.map((o) => (
                  <div key={`${o.from}:${o.name}`} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6, whiteSpace: 'normal' }}>
                    <span>· {companyOtherLabel(o)}</span>
                    <button type="button" className="btn btn-ghost wd-btn" disabled={busy} onClick={() => replaceHeadFrom(o)}>
                      {o.from === 'confirm' ? '이 확인서 값으로 위 칸 바꾸기' : '이 기록 업체로 바꾸기'}
                    </button>
                  </div>
                ))}
                <label className="wd-check" style={{ marginTop: 6, whiteSpace: 'normal' }}>
                  <input
                    type="checkbox"
                    checked={companyAcked}
                    disabled={busy}
                    onChange={(e) => setCompanyAckAt(e.target.checked ? companyAckSig(head, companyOthersNow) : '')}
                  />
                  <span>
                    업체가 달라도 맞아요
                    <small>같은 업체를 다른 이름(영문·약칭)으로 적은 것일 때만 체크해 주세요.</small>
                  </span>
                </label>
              </div>
            )}
            <div className="wd-fields">
              <label className="wd-field">
                <span>업체명(짧게 — 카톡에 나감)</span>
                <input
                  value={head.company}
                  maxLength={WITHDRAWAL_FIELD_MAX.company}
                  placeholder="예: OO상사"
                  disabled={busy}
                  onChange={(e) => setH({ company: e.target.value })}
                />
              </label>
              <label className="wd-field">
                <span>상호 전체</span>
                <input
                  value={head.companyFull}
                  maxLength={WITHDRAWAL_FIELD_MAX.companyFull}
                  placeholder="임대리스트 거래처명"
                  disabled={busy}
                  onChange={(e) => setH({ companyFull: e.target.value })}
                />
              </label>
              <label className="wd-field">
                <span>지역</span>
                <input
                  value={head.region}
                  maxLength={WITHDRAWAL_FIELD_MAX.region}
                  placeholder="예: 수도권A"
                  disabled={busy}
                  onChange={(e) => setH({ region: e.target.value })}
                />
              </label>
              <label className="wd-field">
                <span>순번</span>
                <input
                  value={head.leaseNo}
                  maxLength={WITHDRAWAL_FIELD_MAX.leaseNo}
                  disabled={busy}
                  onChange={(e) => setH({ leaseNo: e.target.value })}
                />
              </label>
              <label className="wd-field">
                <span>회수일</span>
                <input
                  type="date"
                  value={head.reportDate}
                  max={kstToday()}
                  disabled={busy}
                  onChange={(e) => setH({ reportDate: e.target.value })}
                />
              </label>
              <label className="wd-field">
                <span>요청자</span>
                <input
                  value={head.requester}
                  maxLength={WITHDRAWAL_FIELD_MAX.requester}
                  placeholder="예: 홍길동"
                  disabled={busy}
                  onChange={(e) => setH({ requester: e.target.value })}
                />
              </label>
            </div>

            <div className="wd-field wd-field-block">
              <span>회수사유</span>
              <div className="chip-group wd-chips">
                {WITHDRAWAL_REASON_CHIPS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`chip${head.reasonChip === c ? ' active' : ''}`}
                    disabled={busy}
                    onClick={() => setH({ reasonChip: head.reasonChip === c ? '' : c })}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <input
                value={head.reasonText}
                maxLength={reasonTextMax}
                placeholder="더 적을 말(없으면 비워 두세요)"
                disabled={busy}
                onChange={(e) => setH({ reasonText: e.target.value })}
              />
            </div>

            <div className="wd-field wd-field-block">
              <span>작성자</span>
              {peopleChoices.length > 0 && (
                <div className="chip-group wd-chips">
                  {peopleChoices.map((p) => (
                    <button
                      key={p}
                      type="button"
                      className={`chip${head.author === p ? ' active' : ''}`}
                      disabled={busy}
                      onClick={() => setH({ author: head.author === p ? '' : p })}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              )}
              <input
                value={head.author}
                maxLength={WITHDRAWAL_FIELD_MAX.author}
                placeholder={peopleChoices.length ? '명단에 없으면 직접 적기' : '이름'}
                disabled={busy}
                onChange={(e) => setH({ author: e.target.value })}
              />
            </div>

            <label className="wd-field wd-field-block">
              <span>
                특이사항(보고 전체 — 있을 때만) {head.note.length > 0 && <small className="wd-cf-count-note">{head.note.length}/{WITHDRAWAL_NOTE_MAX}</small>}
              </span>
              <textarea
                value={head.note}
                maxLength={WITHDRAWAL_NOTE_MAX}
                rows={2}
                placeholder="예: 고객 요청으로 모니터 1대는 다음 주에 회수"
                disabled={busy}
                onChange={(e) => setH({ note: e.target.value })}
              />
            </label>
          </section>

          {/* ④ 확인 */}
          <section className="panel wd-sec" id="wd-sec-preview">
            <h3 className="wd-sec-title">
              <span className="wd-step">4</span> 보낼 글 확인
            </h3>
            <SendPreview
              message={message}
              testMode={!WITHDRAWAL_KAKAO_ENABLED}
              notes={[
                ...(flow === 'confirm' && manualUnits.length
                  ? [`확인서에 없는 기기 ${manualUnits.length}대는 글에 '(확인서 없음)'(어디에도 없으면 '(어디에도 없음)')이 붙어요.`]
                  : []),
                ...(flow !== 'confirm' && notInListCount ? [`임대리스트에 없는 기기 ${notInListCount}대는 글에 '(임대리스트 없음)'이 붙어요.`] : []),
                '사진 모아보기 주소는 보낼 때 서버가 붙여요.',
              ]}
            />
            <div className="wd-stock-preview">
              <div className="wd-stock-preview-bar">
                <button
                  type="button"
                  className="btn btn-ghost wd-btn"
                  onClick={() => void runStockPreview()}
                  disabled={busy || stockPrev.status === 'loading' || stockPreviewList.length === 0}
                >
                  {stockPrev.status === 'loading' ? '읽는 중…' : '📦 IT재고 미리 보기'}
                </button>
                <span className="wd-cf-hint">
                  누를 때만 IT재고를 읽어요 — 안 눌러도 보내져요.
                  {!WITHDRAWAL_STOCK_ENABLED && ' 지금은 IT재고에 쓰지 않고 위치만 저장해 둬요(IT재고 반영은 곧 켜져요).'}
                </span>
              </div>
              {stockPrev.status === 'error' && <div className="wd-match-warn">⚠ {stockPrev.message}</div>}
              {stockPrev.status === 'done' && (
                <StockPreviewRows
                  labels={stockPrev.labels}
                  rows={stockPrev.rows}
                  failedTabs={stockPrev.failedTabs}
                  stale={stockPrev.key !== stockPreviewKey}
                />
              )}
            </div>
            {problems.length > 0 && (
              <div className="wd-problems" role="status">
                <b>보내기 전에 고칠 것 {problems.length}가지</b>
                <ul>
                  {problems.slice(0, 8).map((p, i) => (
                    <li key={`${p.text}-${i}`}>
                      {/* 긴 글이 점 옆에서 자연스럽게 줄바꿈되게 단추 대신 글 안 링크 */}
                      <a
                        className="wd-link"
                        href={`#${p.target ?? `wd-sec-${p.sec}`}`}
                        onClick={(e) => {
                          e.preventDefault();
                          scrollToSection(p.sec, p.target);
                        }}
                      >
                        {p.text}
                      </a>
                    </li>
                  ))}
                  {problems.length > 8 && <li>… 그 밖에 {problems.length - 8}가지</li>}
                </ul>
              </div>
            )}
          </section>
        </div>
      </div>

      {submitError && (
        <div className="wd-error wd-submit-error" role="alert" style={{ whiteSpace: 'pre-line' }}>
          {submitError}
        </div>
      )}

      <div className="wd-sendbar">
        <div className="wd-sendbar-status">
          {submitting
            ? '보내는 중… 창을 닫지 마세요.'
            : firstProblem
              ? `고칠 것 ${problems.length}가지 — ${firstProblem.text}`
              : makingCount > 0
                ? `확인서 그림 ${makingCount}장 만드는 중 — 끝나면 보낼 수 있어요(눌러 두면 기다렸다 보내요).`
                : `사진 ${photos.length}장 · 기기 ${units.length}대 — 보낼 준비가 됐어요.`}
        </div>
        {firstProblem && !submitting && (
          <button type="button" className="btn btn-ghost wd-btn" onClick={() => scrollToSection(firstProblem.sec, firstProblem.target)}>
            다음 ↓
          </button>
        )}
        <button type="button" className="btn btn-primary wd-btn wd-send" onClick={() => void send()} disabled={problems.length > 0 || busy}>
          {submitting
            ? '보내는 중…'
            : waitingImages || makingCount > 0
              ? '확인서 그림 만드는 중…'
              : WITHDRAWAL_KAKAO_ENABLED
                ? '📨 보내기'
                : '📨 보내기(시험)'}
        </button>
      </div>

      {zoom !== null && photos.length > 0 && (
        <PhotoLightbox
          photos={photos.map((p) => ({ url: p.url }))}
          startIndex={Math.min(zoom, photos.length - 1)}
          title={head.company || '반출 보고'}
          onClose={() => setZoom(null)}
        />
      )}
    </div>
  );
}
