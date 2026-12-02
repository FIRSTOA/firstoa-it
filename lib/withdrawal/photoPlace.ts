/**
 * 반출 보고 · 사진으로 기기 채우기(확인서 없이 쓰기) — 순수 규칙.
 * 설계 docs/tasks/2026-12-02-withdrawal-photo-autofill.md (맨 위 "사용자 답" Q1~Q4·L2' → L1~L20 → §4 가 기준).
 *
 * - deviceKeyOf / mergeReads : 사진 판독 → 기기(자산번호·S/N 열쇠로 묶음, 종이 사진은 빼고 — L15)
 * - placePhotoDevices        : 기기 → 카드(L7 ①~④ — 빈 칸만 채움, 처음 볼 때 한 번만)
 * - planAutoLinks            : 임대리스트 찾기 결과 → 저절로 잇기(L8 ①~⑥ 전부일 때만, Q1) / 안 잇는 이유
 * - vendorKey / sameVendor   : 업체 같음(L8⑥·L10)
 * - ocrFixSuggestion         : 헷갈리는 글자만 다른 자산번호 고치기 제안(L11)
 * - photoReadSummary         : 읽기 결과 상자 숫자·못 읽은 사진·사진 딱지
 * - autoHeadFill             : 저절로 이은 뒤 비어 있는 머리 칸(업체·상호·지역·순번) 채울 값(L19)
 *
 * 지키는 것
 * - 사람이 친 값은 어떤 함수도 덮지 않음(빈 칸만 — 채울 값은 이 파일이 계산, 카드에 넣는 건 부르는 쪽 콜백).
 * - 같은 입력 = 같은 결과. 입력(배열·카드·판독 결과)을 바꾸지 않고 새 값을 돌려줌 → setUnits(prev => …) 안에서 불러도 됨
 *   (StrictMode 가 두 번 불러도 같음 — CLAUDE.md 입고 스캔 교훈).
 * - "오늘"은 인자로 받음(Date.now 안 씀 — 화면은 message.ts kstToday()).
 * - import 는 같은 폴더 순수 파일(config·matchRules·serialKey) + 타입만 — 서버·DB·브라우저 코드 없음(Node 24 로 바로 시험).
 */
import { SERIAL_KEY_MIN_LENGTH, WITHDRAWAL_FIELD_MAX, WITHDRAWAL_MAX_UNITS, WITHDRAWAL_OCR_DEVICES_MAX } from './config';
import { checkUnitAgainstRecord, isWithdrawalCategory, normalizeAssetId, sameAssetId } from './matchRules';
import { sameSerialExact, sameSerialKey, serialKey } from './serialKey';
import type { PhotoLabelDevice, PhotoReadResult, RentalCandidate, RentalLookupResult, WithdrawalCategory } from './types';

// ═════════════════════════════════════════════════════════════════════════════════════════════
// 사진 읽기 상태(화면이 들고 있는 모양)
// ═════════════════════════════════════════════════════════════════════════════════════════════

/**
 * 사진 한 장의 읽기 상태 — 서버 결과(types.ts PhotoReadResult: done·limit·error·off) + 화면 상태 두 개:
 * - reading: 올리고 읽는 중(응답 기다림)
 * - lost   : 읽으려고 올렸는데 결과를 못 받음(앱이 닫힘·끊김 — 되살린 뒤 reading 이었던 사진). `다시 읽기` 대상
 * 받는 쪽은 느슨한 모양(PhotoReadLike) — 브라우저 기억(localStorage)에서 되살린 값도 그대로 넣을 수 있게(이상한 값은 안에서 버림).
 */
export type PhotoReadView =
  | PhotoReadResult
  | { state: 'reading' }
  | { state: 'lost'; message?: string };

/** 함수들이 받는 읽기 상태(느슨한 모양 — PhotoReadView·draft 기억 값 둘 다 들어감) */
export type PhotoReadLike = { state: string; kind?: string; devices?: readonly unknown[] | null; message?: string };

/**
 * 읽으려고 올린 사진 한 장(사진 순서대로 넘김).
 * no = 사진 줄(PhotoStrip)에서 몇 번째(1부터) — 빼면 이 목록 순서+1. 보통: photos.map((p, i) => ({path, no: i+1, read: photoReads[p.path]})).filter(e => e.read)
 */
export type PhotoReadEntry = { path: string; no?: number; read: PhotoReadLike | null | undefined };

// ═════════════════════════════════════════════════════════════════════════════════════════════
// 기기 열쇠 · 사진 기기 묶기
// ═════════════════════════════════════════════════════════════════════════════════════════════

/** 자산번호 꼴(lookupRental 과 같은 글자 — 그 밖은 버림) */
const ASSET_PATTERN = /^[A-Z0-9._-]{1,30}$/;
/** 제조사 글자 상한(모델 칸에 붙여 씀) */
const MAKER_MAX = 50;

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** S/N 열쇠 — SERIAL_KEY_MIN_LENGTH(5) 글자 미만이면 ''(짧은 열쇠는 우연히 겹침) */
function serialKeyOf(serial: string | null | undefined): string {
  const k = serialKey(serial);
  return k.length >= SERIAL_KEY_MIN_LENGTH ? k : '';
}

/**
 * 기기 열쇠 — 'A:'+자산번호(대문자) | 'S:'+serialKey(5자 이상) | ''(둘 다 없음 = 버림).
 * 자산번호가 있으면 늘 자산번호 열쇠.
 */
export function deviceKeyOf(d: { assetId?: string | null; serial?: string | null }): string {
  const a = normalizeAssetId(d.assetId);
  if (a) return `A:${a}`;
  const s = serialKeyOf(d.serial);
  return s ? `S:${s}` : '';
}

/** 기기가 가진 열쇠 전부(자산번호 열쇠·S/N 열쇠 둘 다 — "처음 봄" 판정용) */
function keysOf(d: { assetId?: string | null; serial?: string | null }): string[] {
  const out: string[] = [];
  const a = normalizeAssetId(d.assetId);
  if (a) out.push(`A:${a}`);
  const s = serialKeyOf(d.serial);
  if (s) out.push(`S:${s}`);
  return out;
}

/** 판독 한 대 정리 — 모양이 이상하면 null. 자산번호는 꼴 검사, 칸 길이는 기기 칸 상한(WITHDRAWAL_FIELD_MAX) */
function cleanDevice(raw: unknown): PhotoLabelDevice | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const a = normalizeAssetId(str(o.assetId));
  const assetId = ASSET_PATTERN.test(a) ? a : '';
  const serial = str(o.serial).slice(0, WITHDRAWAL_FIELD_MAX.serial);
  return {
    assetId,
    serial,
    model: str(o.model).slice(0, WITHDRAWAL_FIELD_MAX.model),
    maker: str(o.maker).slice(0, MAKER_MAX),
    category: isWithdrawalCategory(o.category) ? o.category : '',
    assetSure: assetId !== '' && o.assetSure === true,
    serialSure: serial !== '' && o.serialSure === true,
  };
}

/**
 * 사진 한 장에서 카드로 갈 기기 — 읽음(done)이고 종이가 아닐 때만(L15 — 종이 사진은 기기 카드 안 만듦),
 * 한 장 최대 WITHDRAWAL_OCR_DEVICES_MAX(10)대, 열쇠 없는 기기(자산번호·5자 이상 S/N 둘 다 없음)는 버림.
 */
function devicesOf(read: PhotoReadLike | null | undefined): PhotoLabelDevice[] {
  if (!read || read.state !== 'done' || read.kind === 'paper' || !Array.isArray(read.devices)) return [];
  const out: PhotoLabelDevice[] = [];
  for (const raw of read.devices.slice(0, WITHDRAWAL_OCR_DEVICES_MAX)) {
    const d = cleanDevice(raw);
    if (d && deviceKeyOf(d)) out.push(d);
  }
  return out;
}

/** 묶은 기기 칸 — 값이 사진마다 달랐던 칸(먼저 본 값을 남김) */
export type PhotoDeviceField = 'assetId' | 'serial' | 'model' | 'category';

/** 사진 여러 장에서 읽은 같은 기기를 하나로 묶은 것(mergeReads 결과) */
export type PhotoDevice = PhotoLabelDevice & {
  /** deviceKeyOf(남긴 값) */
  key: string;
  /** 묶인 판독에 나온 열쇠 전부(사진마다 달랐던 값의 열쇠까지) — placePhotoDevices 의 "처음 봄" 판정용 */
  keys: string[];
  /** 이 기기가 찍힌 사진 경로(사진 순서) */
  paths: string[];
  /** 그 사진 번호(paths 와 같은 순서, 1부터) — 카드 머리 `📷 3번 사진` */
  photoNos: number[];
  /** 사진마다 값이 달랐던 칸. 자산번호·S/N 이 다르면 그 칸의 Sure 는 false(흐린 판독으로 봄) */
  conflicts: PhotoDeviceField[];
};

/** 모델 비교용(대문자·영문숫자·한글만) */
const modelNorm = (s: string) => s.normalize('NFKC').toUpperCase().replace(/[^0-9A-Z가-힣]/g, '');
const sameSerialLoose = (a: string, b: string) => sameSerialExact(a, b) || sameSerialKey(a, b);

type Work = {
  /** 처음 본 순서(사진 순서 → 사진 안 순서) */
  order: number;
  d: PhotoLabelDevice;
  keys: Set<string>;
  /** path → { no, at(사진 순서) } — 넣은 순서 유지 */
  shots: Map<string, { no: number; at: number }>;
  conflicts: Set<PhotoDeviceField>;
};

/** later 판독 값을 base 에 더함 — 빈 칸만 채우고, 다르면 base 값 + conflict. Sure 는 글자까지 같은 판독끼리만 OR */
function absorb(base: Work, later: PhotoLabelDevice): void {
  const b = base.d;
  if (later.assetId) {
    if (!b.assetId) {
      b.assetId = later.assetId;
      b.assetSure = later.assetSure;
    } else if (sameAssetId(b.assetId, later.assetId)) b.assetSure = b.assetSure || later.assetSure;
    else base.conflicts.add('assetId');
  }
  if (later.serial) {
    if (!b.serial) {
      b.serial = later.serial;
      b.serialSure = later.serialSure;
    } else if (sameSerialExact(b.serial, later.serial)) b.serialSure = b.serialSure || later.serialSure;
    else if (!sameSerialKey(b.serial, later.serial)) base.conflicts.add('serial');
    // 표기만 다름(serialKey 같음) — 먼저 본 글자·Sure 그대로(다른 글자의 Sure 를 옮기지 않음)
  }
  if (later.model) {
    if (!b.model) b.model = later.model;
    else {
      const x = modelNorm(b.model);
      const y = modelNorm(later.model);
      if (x && y && !x.includes(y) && !y.includes(x)) base.conflicts.add('model');
    }
  }
  if (later.maker && !b.maker) b.maker = later.maker;
  if (later.category) {
    if (!b.category) b.category = later.category;
    else if (b.category !== later.category) base.conflicts.add('category');
  }
}

/** 두 묶음을 하나로(먼저 본 쪽이 바탕) — 바탕 Work 를 돌려줌 */
function mergeWorks(x: Work, y: Work): Work {
  const [base, later] = x.order <= y.order ? [x, y] : [y, x];
  absorb(base, later.d);
  for (const k of later.keys) base.keys.add(k);
  for (const c of later.conflicts) base.conflicts.add(c);
  for (const [p, v] of later.shots) if (!base.shots.has(p)) base.shots.set(p, v);
  return base;
}

/** 자산번호·S/N 이 서로 안 어긋남(한쪽이 비면 통과) — 다리 묶기(absorb 끼리)는 어긋나지 않을 때만 */
function compatible(a: PhotoLabelDevice, b: PhotoLabelDevice): boolean {
  if (a.assetId && b.assetId && !sameAssetId(a.assetId, b.assetId)) return false;
  const ka = serialKeyOf(a.serial);
  const kb = serialKeyOf(b.serial);
  return !(ka && kb && ka !== kb);
}

/** 남긴 값끼리 같은 기기 열쇠가 있나(자산번호 같음 또는 S/N 열쇠 같음) */
function shareKey(a: PhotoLabelDevice, b: PhotoLabelDevice): boolean {
  if (a.assetId && sameAssetId(a.assetId, b.assetId)) return true;
  const ka = serialKeyOf(a.serial);
  return ka !== '' && ka === serialKeyOf(b.serial);
}

/**
 * 사진 판독 → 기기 목록(사진 순서대로). 자산번호 같거나 S/N 열쇠(serialKey, 5자 이상) 같으면 한 기기로 묶음:
 * 사진 경로를 모으고, 빈 칸은 뒤 사진 값으로 채우고, 값이 다르면 먼저 본 값 + conflicts 표시,
 * Sure 는 같은 글자를 읽은 판독 중 하나라도 true 면 true(단 그 칸이 사진마다 달랐으면 false).
 * 새 판독이 기존 두 기기에 다 걸리면(한 사진은 자산번호만·다른 사진은 S/N 만, 셋째 사진에 둘 다) 서로 안 어긋날 때만 하나로 합침.
 * 종이 사진·읽는 중·실패 사진은 기기 0.
 */
export function mergeReads(entries: readonly PhotoReadEntry[]): PhotoDevice[] {
  let works: Work[] = [];
  let seq = 0;
  entries.forEach((e, at) => {
    const no = typeof e.no === 'number' && Number.isFinite(e.no) ? e.no : at + 1;
    for (const raw of devicesOf(e.read)) {
      const d = { ...raw };
      const order = seq++;
      const byAsset = d.assetId ? works.find((w) => sameAssetId(w.d.assetId, d.assetId)) : undefined;
      const sk = serialKeyOf(d.serial);
      const target = byAsset ?? (sk ? works.find((w) => serialKeyOf(w.d.serial) === sk) : undefined);
      let cur: Work;
      if (target) {
        absorb(target, d);
        for (const k of keysOf(d)) target.keys.add(k);
        if (!target.shots.has(e.path)) target.shots.set(e.path, { no, at });
        cur = target;
      } else {
        cur = { order, d, keys: new Set(keysOf(d)), shots: new Map([[e.path, { no, at }]]), conflicts: new Set() };
        works.push(cur);
      }
      // 다리 묶기 — 지금 기기와 열쇠가 같고 어긋나지 않는 다른 묶음을 흡수(바뀐 값으로 또 걸릴 수 있어 끝까지)
      for (;;) {
        const other = works.find((w) => w !== cur && shareKey(cur.d, w.d) && compatible(cur.d, w.d));
        if (!other) break;
        const merged = mergeWorks(cur, other);
        const drop = merged === cur ? other : cur;
        works = works.filter((w) => w !== drop);
        cur = merged;
      }
    }
  });
  return works
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((w) => {
      const shots = [...w.shots.entries()].sort((a, b) => a[1].at - b[1].at);
      const conflicts = (['assetId', 'serial', 'model', 'category'] as const).filter((c) => w.conflicts.has(c));
      return {
        ...w.d,
        assetSure: w.d.assetSure && !w.conflicts.has('assetId'),
        serialSure: w.d.serialSure && !w.conflicts.has('serial'),
        key: deviceKeyOf(w.d),
        keys: [...w.keys],
        paths: shots.map(([p]) => p),
        photoNos: shots.map(([, v]) => v.no),
        conflicts,
      };
    });
}

/**
 * 지금까지 읽은 사진에 든 기기 열쇠 전부(§3-4 "처음 봄" 판정 — 따로 저장 안 함).
 * 새 사진 결과를 넣기 **전** 목록으로 만들어 placePhotoDevices 의 seenKeys 로 넘김(새 사진 자신이 들어가면 다 건너뜀).
 */
export function seenDeviceKeys(entries: readonly PhotoReadEntry[]): Set<string> {
  const out = new Set<string>();
  for (const e of entries) for (const d of devicesOf(e.read)) for (const k of keysOf(d)) out.add(k);
  return out;
}

/** 카드 모델 칸에 넣을 글 — 제조사 + 모델(모델에 제조사가 이미 있으면 모델만), 100자 */
export function deviceModelText(d: { model: string; maker: string }): string {
  const model = d.model.trim();
  const maker = d.maker.trim();
  const text = maker && !model.toUpperCase().includes(maker.toUpperCase()) ? [maker, model].filter(Boolean).join(' ') : model;
  return text.slice(0, WITHDRAWAL_FIELD_MAX.model);
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// 카드 넣기(L7)
// ═════════════════════════════════════════════════════════════════════════════════════════════

/** 이 파일이 읽는 카드 칸(화면 Unit 은 이것보다 큼 — WithdrawalForm 의 UnitFields 와 같은 이름) */
export type PhotoCardFields = { assetId: string; serial: string; model: string; category: WithdrawalCategory | '' };

/** 카드의 **빈** 칸에 넣을 사진 값(있는 칸만) */
export type PhotoFill = { assetId?: string; serial?: string; model?: string; category?: WithdrawalCategory };

/** 카드에 이미 적힌 값과 사진 값이 다름(덮지 않음 — 알리기만). 문구는 photoDiffNotes */
export type PhotoDiff = { field: 'assetId' | 'serial'; photo: string; card: string };

export type PlaceOptions<U extends PhotoCardFields> = {
  /** 기기 카드 최대(빼면 WITHDRAWAL_MAX_UNITS 50) — 차면 noRoom */
  maxUnits?: number;
  /** 지금까지 읽은 사진의 기기 열쇠(seenDeviceKeys — 이번 사진은 빼고). 이 안의 기기는 다시 카드를 만들지 않음 */
  seenKeys: ReadonlySet<string>;
  /** 빈 카드인지(WithdrawalForm isBlankUnit) — 빈 카드가 있으면 새 카드 대신 위에서부터 씀 */
  isBlank: (u: U) => boolean;
  /** 새 카드 만들기 — fills = 사진 값 전부(빈 카드 기준) */
  makeUnit: (d: PhotoDevice, fills: PhotoFill) => U;
  /**
   * 그 카드(빈 카드 또는 같은 기기 카드)에 fills 만 넣은 **새 객체**를 돌려줌(u 를 바꾸지 말 것).
   * fills 는 이미 빈 칸만 — 그대로 넣으면 됨. 사진 경로(d.paths)를 카드에 붙이는 것도 여기서.
   * 바꿀 게 없으면 u 그대로 돌려줘도 됨.
   */
  fillBlank: (u: U, d: PhotoDevice, fills: PhotoFill, differs: readonly PhotoDiff[]) => U;
};

/**
 * 기기마다 결과(devices 와 같은 순서·길이). unitIndex = 돌려준 units 안의 자리.
 * - created: 새 카드  · blank: 빈 카드에 넣음  — 둘 다 "사진으로 만든 카드"
 * - matched: 같은 자산번호·S/N 열쇠 카드가 있어 그 카드의 빈 칸만 채움(그 카드가 사진 카드가 된 건 아님 — 손으로 친 카드일 수 있음)
 * - seen   : 전에 읽은 기기인데 맞는 카드가 없음(사람이 지웠거나 번호를 고침) → 다시 안 만듦
 * - noRoom : 카드가 maxUnits 장 다 참
 * - noKey  : 자산번호·S/N 열쇠가 없는 기기(mergeReads 결과엔 없음)
 */
export type PlaceOutcome =
  | { kind: 'created' | 'blank'; key: string; paths: string[]; unitIndex: number; fills: PhotoFill }
  | { kind: 'matched'; key: string; paths: string[]; unitIndex: number; fills: PhotoFill; differs: PhotoDiff[] }
  | { kind: 'seen' | 'noRoom' | 'noKey'; key: string; paths: string[] };

/** 카드(없으면 빈 카드)의 빈 칸에 넣을 사진 값 */
function fillsFor(card: PhotoCardFields | null, d: PhotoDevice): PhotoFill {
  const f: PhotoFill = {};
  if (d.assetId && !card?.assetId.trim()) f.assetId = d.assetId.slice(0, WITHDRAWAL_FIELD_MAX.assetId);
  if (d.serial && !card?.serial.trim()) f.serial = d.serial.slice(0, WITHDRAWAL_FIELD_MAX.serial);
  const model = deviceModelText(d);
  if (model && !card?.model.trim()) f.model = model;
  if (d.category && !card?.category) f.category = d.category;
  return f;
}

function differsFor(card: PhotoCardFields, d: PhotoDevice): PhotoDiff[] {
  const out: PhotoDiff[] = [];
  if (card.assetId.trim() && d.assetId && !sameAssetId(card.assetId, d.assetId)) out.push({ field: 'assetId', photo: d.assetId, card: card.assetId.trim() });
  if (card.serial.trim() && d.serial && !sameSerialLoose(card.serial, d.serial)) out.push({ field: 'serial', photo: d.serial, card: card.serial.trim() });
  return out;
}

/** ① 같은 기기 카드 — 자산번호 같음 먼저, 없으면 S/N 열쇠(5자 이상) 같음. 없으면 -1 */
function findSameCard(units: readonly PhotoCardFields[], d: PhotoDevice): number {
  if (d.assetId) {
    const i = units.findIndex((u) => sameAssetId(u.assetId, d.assetId));
    if (i >= 0) return i;
  }
  const k = serialKeyOf(d.serial);
  return k ? units.findIndex((u) => serialKeyOf(u.serial) === k) : -1;
}

/**
 * 사진 기기 → 카드(L7). 기기마다 위에서부터:
 *  ① 지금 카드 중 같은 자산번호 또는 같은 S/N 열쇠 → 새 카드 안 만듦, 그 카드의 **빈 칸만** 채움(다르면 differs — 덮지 않음)
 *  ② 빈 카드(isBlank)가 있으면 위에서부터 거기
 *  ③ 새 카드(makeUnit)
 *  ④ maxUnits 장이 다 찼으면 noRoom
 * "처음 볼 때 한 번만": 기기의 열쇠가 **전부** seenKeys 에 있으면 아무것도 안 함(seen — 같은 사진 결과를 또 넘겨도 그대로).
 * 일부만 있으면(전에 자산번호만 읽었는데 이번엔 S/N 도) ① 만 함 — 맞는 카드가 없으면(사람이 지웠거나 번호를 고침) seen, 다시 안 만듦.
 * units·카드는 바꾸지 않음. 아무것도 안 바뀌면 받은 units 배열을 그대로 돌려줌.
 */
export function placePhotoDevices<U extends PhotoCardFields>(
  units: readonly U[],
  devices: readonly PhotoDevice[],
  opts: PlaceOptions<U>,
): { units: U[]; outcomes: PlaceOutcome[] } {
  const maxUnits = opts.maxUnits ?? WITHDRAWAL_MAX_UNITS;
  let work: U[] | null = null; // 처음 바꿀 때 복사
  const cur = (): readonly U[] => work ?? units;
  const set = (i: number, u: U) => {
    if (u === cur()[i]) return;
    work = work ?? units.slice();
    work[i] = u;
  };
  const usedBlank = new Set<number>();
  const outcomes: PlaceOutcome[] = [];

  for (const d of devices) {
    const key = d.key || deviceKeyOf(d);
    const paths = [...d.paths];
    const keys = d.keys?.length ? d.keys : keysOf(d);
    if (!key || !keys.length) {
      outcomes.push({ kind: 'noKey', key: '', paths });
      continue;
    }
    const seenCount = keys.filter((k) => opts.seenKeys.has(k)).length;
    if (seenCount === keys.length) {
      outcomes.push({ kind: 'seen', key, paths });
      continue;
    }
    // ①
    const same = findSameCard(cur(), d);
    if (same >= 0) {
      const card = cur()[same];
      const fills = fillsFor(card, d);
      const differs = differsFor(card, d);
      set(same, opts.fillBlank(card, d, fills, differs));
      outcomes.push({ kind: 'matched', key, paths, unitIndex: same, fills, differs });
      continue;
    }
    if (seenCount > 0) {
      outcomes.push({ kind: 'seen', key, paths });
      continue;
    }
    // ②
    const blank = cur().findIndex((u, i) => !usedBlank.has(i) && opts.isBlank(u));
    if (blank >= 0) {
      usedBlank.add(blank);
      const card = cur()[blank];
      const fills = fillsFor(card, d);
      set(blank, opts.fillBlank(card, d, fills, []));
      outcomes.push({ kind: 'blank', key, paths, unitIndex: blank, fills });
      continue;
    }
    // ③ · ④
    if (cur().length >= maxUnits) {
      outcomes.push({ kind: 'noRoom', key, paths });
      continue;
    }
    const fills = fillsFor(null, d);
    work = work ?? units.slice();
    work.push(opts.makeUnit(d, fills));
    usedBlank.add(work.length - 1); // 방금 만든 카드는 빈 카드로 다시 쓰지 않음
    outcomes.push({ kind: 'created', key, paths, unitIndex: work.length - 1, fills });
  }
  return { units: work ?? (units as U[]), outcomes };
}

/** 카드 값과 사진 값이 다른 칸 → 노란 줄 글(UnitCard photoNotes) */
export function photoDiffNotes(differs: readonly PhotoDiff[]): string[] {
  return differs.map((x) => `사진의 ${x.field === 'assetId' ? '자산번호' : 'S/N'}: ${x.photo} (적은 값과 다름)`);
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// 업체 같음
// ═════════════════════════════════════════════════════════════════════════════════════════════

/** 업체 비교 열쇠 — 전각→반각, (주)·㈜·주식회사·(유)·유한회사·공백·기호를 떼고 소문자 */
export function vendorKey(s: string | null | undefined): string {
  return String(s ?? '')
    .normalize('NFKC') // ㈜ → (주)
    .replace(/\(\s*[주유]\s*\)/g, '')
    .replace(/주식회사|유한회사/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** 같은 업체 — 둘 다 열쇠가 2자 이상이고 한쪽이 다른 쪽을 품음(지점·본사 꼬리 차이 허용) */
export function sameVendor(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = vendorKey(a);
  const y = vendorKey(b);
  return x.length >= 2 && y.length >= 2 && (x.includes(y) || y.includes(x));
}

/** 업체 묶음(첫 이름 기준 — 같은 순서면 늘 같은 묶음) */
function groupVendors(items: readonly { i: number; vendor: string }[]): { name: string; indexes: number[] }[] {
  const groups: { name: string; indexes: number[] }[] = [];
  for (const it of items) {
    const g = groups.find((x) => sameVendor(x.name, it.vendor) || (vendorKey(x.name) === '' && vendorKey(it.vendor) === ''));
    if (g) g.indexes.push(it.i);
    else groups.push({ name: it.vendor, indexes: [it.i] });
  }
  return groups;
}

/** 과반(절반 넘음) 묶음 — 없으면(반반·셋 이상 갈림) null */
function majorityOf(groups: readonly { name: string; indexes: number[] }[]): { name: string } | null {
  const total = groups.reduce((n, g) => n + g.indexes.length, 0);
  return groups.find((g) => g.indexes.length * 2 > total) ?? null;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// 살아 있는 임대 기록(L8②)
// ═════════════════════════════════════════════════════════════════════════════════════════════

/**
 * 끝난 뒤 이 날 수 안이면 "살아 있음". components/withdrawal/ui/RentalMatchBox.tsx staleRentalNotice 의 30일(P22)과 **같은 숫자** —
 * 바꾸면 둘 다(그쪽은 "> 30일 지남 = 오래됨", 여기는 "≤ 30일 = 살아 있음" — 경계가 서로 맞물림).
 */
export const RECENT_END_DAYS = 30;

/** 임대중 — matchRules compareCandidates·RentalMatchBox 와 같은 글(임대 중 띄어쓰기 허용, '임대종료'는 아님) */
const isRenting = (status: string) => /임대\s*중/.test(status ?? '');

/** 오늘 − 종료일(날 수). 종료일·오늘 모양이 낯설면 null — RentalMatchBox staleRentalNotice 와 같은 읽기 */
function daysSinceEnd(endDate: string, today: string): number | null {
  const t = Date.parse(`${today}T00:00:00Z`);
  const m = /(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(endDate || '');
  if (!Number.isFinite(t) || !m) return null;
  return Math.round((t - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 86_400_000);
}

/** 살아 있는 기록 — 임대중, 또는 종료일이 오늘 기준 30일 안(앞으로 끝날 날짜 포함). today = 'YYYY-MM-DD'(한국 날짜) */
export function isAliveRental(c: { status: string; endDate: string }, today: string): boolean {
  if (isRenting(c.status)) return true;
  const days = daysSinceEnd(c.endDate, today);
  return days !== null && days <= RECENT_END_DAYS;
}

/** 오래 끝난 기록 — 상태에 '종료'가 있고 종료일이 30일 넘게 지남(RentalMatchBox P22 와 같은 판정) */
function isStaleRental(c: { status: string; endDate: string }, today: string): boolean {
  if (isRenting(c.status) || !/종료/.test(c.status ?? '')) return false;
  const days = daysSinceEnd(c.endDate, today);
  return days !== null && days > RECENT_END_DAYS;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// 오타 고치기 제안(L11)
// ═════════════════════════════════════════════════════════════════════════════════════════════

/** 사진 글자에서 헷갈리는 짝 — 이 표 한 곳(O↔0, I·L↔1, S↔5, B↔8, Z↔2). 순서 상관없음 */
export const OCR_CONFUSABLE_PAIRS: readonly (readonly [string, string])[] = [
  ['O', '0'],
  ['I', '1'],
  ['L', '1'],
  ['S', '5'],
  ['B', '8'],
  ['Z', '2'],
];

const confusable = (a: string, b: string) => OCR_CONFUSABLE_PAIRS.some(([x, y]) => (a === x && b === y) || (a === y && b === x));

export type OcrFix = { field: 'assetId'; from: string; to: string };

/**
 * 카드가 S/N **정확히 같음**으로 그 기록을 찾았는데 자산번호만 다르고, 다른 글자가 전부 헷갈리는 짝(OCR_CONFUSABLE_PAIRS)이면
 * `사진 글자 from → 기록 to 로 고치고 잇기` 제안. 아니면 null. 저절로는 안 고침(누를 때만).
 */
export function ocrFixSuggestion(
  card: { assetId: string; serial: string },
  candidate: { assetCode: string; serial: string },
): OcrFix | null {
  if (!sameSerialExact(card.serial, candidate.serial)) return null;
  const from = normalizeAssetId(card.assetId);
  const to = normalizeAssetId(candidate.assetCode);
  if (!from || !to || from === to || from.length !== to.length) return null;
  for (let i = 0; i < from.length; i++) {
    if (from[i] !== to[i] && !confusable(from[i], to[i])) return null;
  }
  return { field: 'assetId', from, to };
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// 저절로 잇기(L8·L9 — Q1 "확실할 때만")
// ═════════════════════════════════════════════════════════════════════════════════════════════

/**
 * 판정할 카드 — 보고의 **모든** 카드를 화면 순서대로(이은 카드도 — ⑤ 같은 기록·⑥ 이미 이은 업체를 여기서 셈).
 * assetSure·serialSure 는 photoSureFor(카드, mergeReads(…)) 로.
 */
export type AutoLinkCard = PhotoCardFields & {
  /** 사진으로 만든 카드(placePhotoDevices 의 created·blank) */
  fromPhoto: boolean;
  /** 사진 카드의 번호 칸(자산번호·S/N)을 사람이 그 뒤 고침 */
  photoTyped: boolean;
  /** 품목이 사진에서 짐작한 값(사람이 칩으로 안 고름) — 기록 품목으로 조용히 바꿈. false 인데 기록 품목과 다르면 안 이음 */
  categoryGuessed: boolean;
  notInList: boolean;
  /** 이미 이은 기록(사람이 고름·저절로 이음) — 없으면 null */
  linked: { rentalRow: number; vendor: string } | null;
  /** 사진에서 자산번호·S/N 을 또렷하게 읽음(지금 카드 값과 같은 글자일 때만 true) */
  assetSure: boolean;
  serialSure: boolean;
};

export type AutoLinkContext = {
  /** 업체 칸(업체명) */
  headCompany: string;
  /** 상호 전체 칸 */
  headCompanyFull: string;
  /** 오늘 'YYYY-MM-DD'(한국 날짜 — kstToday()) */
  today: string;
};

export type AutoLinkVia = 'assetId' | 'serial';

/**
 * 안 이은 이유(카드에 한 줄 — autoLinkSkipText)
 * - not_found   : 임대리스트에 없음(none)
 * - pick        : 고를 수 있는(데스크탑·노트북·모니터) 살아 있는 기록이 0건 또는 2건 이상(alive·selectable 숫자 같이 줌)
 * - stale       : 고를 수 있는 기록이 전부 끝난 지 30일 넘음
 * - fuzzy       : S/N 표기 차이(serialKey)로만 맞음
 * - unsure      : 번호는 같은데 사진 글자가 흐림(assetSure/serialSure false)
 * - differs     : 카드의 다른 번호가 기록과 어긋남(checkUnitAgainstRecord) — fix 가 있으면 오타 고치기 단추
 * - taken       : 같은 기록을 이 보고의 다른 카드가 씀(이은 카드 또는 이번 묶음 앞 카드)
 * - other_vendor: 기준 업체와 다름
 * - mixed       : 기준 업체를 못 정함(반반) — 이번 묶음은 하나도 안 이음
 * - category    : 사람이 고른 품목이 기록 품목과 다름
 */
export type AutoLinkSkipReason =
  | 'not_found'
  | 'pick'
  | 'stale'
  | 'fuzzy'
  | 'unsure'
  | 'differs'
  | 'taken'
  | 'other_vendor'
  | 'mixed'
  | 'category';

/** 저절로 이을 때 카드의 **빈** 칸에 넣을 기록 값(품목은 비었거나 사진 짐작일 때 기록 품목으로) */
export type AutoLinkFills = PhotoFill;

/**
 * 카드마다 결정(cards 와 같은 순서·길이)
 * - link: 이음(카드 chosen = candidate, fills 를 빈 칸에, autoLinked 표시)
 * - skip: 안 이음 — 지금처럼 후보 + `이 기록이 맞아요`, 이유 한 줄. candidate = 살아 있는 기록이 딱 하나였으면 그 기록
 * - none: 대상 아님(손으로 친 카드·고친 카드·이미 이음·없는 기기 체크·아직 못 찾음/찾기 실패) — 화면은 지금 그대로
 */
export type AutoLinkDecision =
  | { action: 'link'; candidate: RentalCandidate; via: AutoLinkVia; fills: AutoLinkFills }
  | {
      action: 'skip';
      reason: AutoLinkSkipReason;
      candidate?: RentalCandidate;
      /** pick·stale 일 때 — 살아 있는 기록 수 / 고를 수 있는 기록 수 */
      alive?: number;
      selectable?: number;
      fix?: OcrFix;
      /** other_vendor·mixed 일 때 그 기록 업체 */
      vendor?: string;
    }
  | { action: 'none'; why: 'linked' | 'not_photo' | 'typed' | 'not_in_list' | 'no_result' };

/** 업체 묶음(L10 노란 상자 — VendorMixBox vendors 와 같은 name·count). indexes = 그 업체 카드 자리(cards 순서) */
export type VendorGroup = { name: string; count: number; indexes: number[]; anchor: boolean };

export type AutoLinkPlan = {
  decisions: AutoLinkDecision[];
  /** 기준 업체(업체 칸 글 또는 기록 업체 이름) — 못 정하면 null */
  anchorVendor: string | null;
  /** 기준을 어디서 정했나 — 업체 칸 / 이미 이은 기록 과반 / 이번 묶음 확실한 후보 과반 */
  anchorFrom: 'head' | 'linked' | 'batch' | null;
  /** 이은 카드 + 이번에 확실한 후보 카드의 업체(많은 순). 2곳 이상이면 노란 상자 */
  vendorGroups: VendorGroup[];
};

type Sure = { i: number; cand: RentalCandidate; via: AutoLinkVia };

/** 카드 하나 — ①~④ + 품목. 통과하면 Sure, 아니면 결정 */
function judgeCard(card: AutoLinkCard, i: number, result: RentalLookupResult | null | undefined, today: string): Sure | AutoLinkDecision {
  // ①
  if (card.linked) return { action: 'none', why: 'linked' };
  if (!card.fromPhoto) return { action: 'none', why: 'not_photo' };
  if (card.photoTyped) return { action: 'none', why: 'typed' };
  if (card.notInList) return { action: 'none', why: 'not_in_list' };
  if (!result || result.state === 'input' || result.state === 'error') return { action: 'none', why: 'no_result' };
  if (result.state === 'none' || !result.candidates.length) return { action: 'skip', reason: 'not_found' };
  // ②
  const selectable = result.candidates.filter((c) => c.selectable);
  const alive = selectable.filter((c) => isAliveRental(c, today));
  if (alive.length !== 1) {
    const stale = alive.length === 0 && selectable.length > 0 && selectable.every((c) => isStaleRental(c, today));
    return { action: 'skip', reason: stale ? 'stale' : 'pick', alive: alive.length, selectable: selectable.length };
  }
  const cand = alive[0];
  const fix = ocrFixSuggestion(card, cand);
  const skip = (reason: AutoLinkSkipReason): AutoLinkDecision => ({ action: 'skip', reason, candidate: cand, ...(fix ? { fix } : {}) });
  // ③ 자산번호 같음(또렷) 또는 S/N 정확히 같음(또렷)으로 찾음
  const assetEq = sameAssetId(card.assetId, cand.assetCode);
  const serialEq = sameSerialExact(card.serial, cand.serial);
  let via: AutoLinkVia;
  if (assetEq && card.assetSure) via = 'assetId';
  else if (serialEq && card.serialSure) via = 'serial';
  else if (assetEq || serialEq) return skip('unsure');
  else if (sameSerialKey(card.serial, cand.serial)) return skip('fuzzy');
  else return skip('differs');
  // ④ 다른 번호도 안 어긋남
  if (checkUnitAgainstRecord(card, cand)) return skip('differs');
  // 품목(L9) — 사람이 고른 품목이 기록과 다르면 안 이음
  if (card.category && !card.categoryGuessed && cand.category && card.category !== cand.category) return skip('category');
  return { i, cand, via };
}

const isSure = (x: Sure | AutoLinkDecision): x is Sure => 'cand' in x;

/** 저절로 이을 때 빈 칸에 넣을 기록 값(chooseRecord 와 같은 모양 — 자산번호 대문자, 모델 = 제조사 + 모델) */
function linkFills(card: AutoLinkCard, cand: RentalCandidate): AutoLinkFills {
  const f: AutoLinkFills = {};
  if (!card.assetId.trim() && cand.assetCode) f.assetId = normalizeAssetId(cand.assetCode).slice(0, WITHDRAWAL_FIELD_MAX.assetId);
  if (!card.serial.trim() && cand.serial) f.serial = cand.serial.slice(0, WITHDRAWAL_FIELD_MAX.serial);
  if (!card.model.trim()) {
    const m = [cand.maker, cand.model].filter(Boolean).join(' ').trim();
    if (m) f.model = m.slice(0, WITHDRAWAL_FIELD_MAX.model);
  }
  if (cand.category && (!card.category || (card.categoryGuessed && card.category !== cand.category))) f.category = cand.category;
  return f;
}

/**
 * 묶음 찾기 결과 → 카드마다 저절로 이을지(L8 ①~⑥ **전부**일 때만).
 *  ① 사진으로 만든 카드·그 뒤 번호 안 고침·아직 기록 없음·"임대리스트에 없는 기기" 체크 안 함
 *  ② 고를 수 있는 기록 중 살아 있는 기록(임대중, 또는 종료일이 오늘 기준 30일 안)이 딱 1건
 *  ③ 그 기록을 자산번호 같음(assetSure) 또는 S/N 정확히 같음(serialSure)으로 찾음 — serialKey 로만 찾은 건 안 함
 *  ④ 카드의 다른 번호도 기록과 안 어긋남(checkUnitAgainstRecord = null)  + 사람이 고른 품목이 기록과 같음(L9)
 *  ⑤ 같은 기록을 이 보고의 다른 카드가 안 씀(이은 카드 + 이번 묶음은 앞 카드 먼저)
 *  ⑥ 업체가 기준 업체와 같음 — 기준 = 업체 칸(상호 전체 → 업체명) → (칸이 비면) 이미 이은 기록 과반 → (이은 게 없으면) 이번 묶음 확실한 후보 과반.
 *     과반이 없으면(반반) 기준 없음 → 이번 묶음은 하나도 안 이음(mixed). 이은 기록이 반반이면 묶음 과반으로 넘어가지 않음.
 * results[i] = cards[i] 의 찾기 결과(없으면 null — 그 카드는 none).
 */
export function planAutoLinks(
  cards: readonly AutoLinkCard[],
  results: readonly (RentalLookupResult | null | undefined)[],
  ctx: AutoLinkContext,
): AutoLinkPlan {
  const decisions: AutoLinkDecision[] = [];
  const sure: Sure[] = [];
  cards.forEach((card, i) => {
    const r = judgeCard(card, i, results[i], ctx.today);
    if (isSure(r)) {
      sure.push(r);
      decisions.push({ action: 'none', why: 'no_result' }); // 아래에서 바꿈
    } else decisions.push(r);
  });

  // ⑤ 같은 기록 — 이미 이은 카드 + 이번 묶음 앞 카드(같은 기록이면 업체도 같아 ⑥ 결과가 같음 → 앞 카드만 남김)
  const used = new Set<number>();
  cards.forEach((c) => {
    if (c.linked) used.add(c.linked.rentalRow);
  });
  const kept: Sure[] = [];
  for (const s of sure) {
    if (used.has(s.cand.rentalRow)) decisions[s.i] = { action: 'skip', reason: 'taken', candidate: s.cand };
    else {
      used.add(s.cand.rentalRow);
      kept.push(s);
    }
  }

  // ⑥ 기준 업체
  const linkedItems = cards.flatMap((c, i) => (c.linked ? [{ i, vendor: c.linked.vendor }] : []));
  const keptItems = kept.map((s) => ({ i: s.i, vendor: s.cand.vendor }));
  const full = (ctx.headCompanyFull ?? '').trim();
  const short = (ctx.headCompany ?? '').trim();
  let anchorVendor: string | null = null;
  let anchorFrom: AutoLinkPlan['anchorFrom'] = null;
  if (vendorKey(full).length >= 2) {
    anchorVendor = full;
    anchorFrom = 'head';
  } else if (vendorKey(short).length >= 2) {
    anchorVendor = short;
    anchorFrom = 'head';
  } else if (linkedItems.length) {
    const maj = majorityOf(groupVendors(linkedItems));
    if (maj) {
      anchorVendor = maj.name;
      anchorFrom = 'linked';
    }
  } else if (keptItems.length) {
    const maj = majorityOf(groupVendors(keptItems));
    if (maj) {
      anchorVendor = maj.name;
      anchorFrom = 'batch';
    }
  }

  for (const s of kept) {
    if (anchorVendor === null) decisions[s.i] = { action: 'skip', reason: 'mixed', candidate: s.cand, vendor: s.cand.vendor };
    else if (!sameVendor(anchorVendor, s.cand.vendor))
      decisions[s.i] = { action: 'skip', reason: 'other_vendor', candidate: s.cand, vendor: s.cand.vendor };
    else decisions[s.i] = { action: 'link', candidate: s.cand, via: s.via, fills: linkFills(cards[s.i], s.cand) };
  }

  const all = [...linkedItems, ...keptItems].sort((a, b) => a.i - b.i);
  const vendorGroups = groupVendors(all)
    .map((g) => ({
      name: g.name,
      count: g.indexes.length,
      indexes: g.indexes,
      anchor: anchorVendor !== null && sameVendor(anchorVendor, g.name),
    }))
    .sort((a, b) => b.count - a.count || a.indexes[0] - b.indexes[0]);

  return { decisions, anchorVendor, anchorFrom, vendorGroups };
}

/**
 * 카드 값이 사진에서 또렷하게 읽은 글자와 같은지(AutoLinkCard.assetSure·serialSure) — devices = mergeReads(지금 읽은 사진 전부).
 * 자산번호: 같은 자산번호를 assetSure 로 읽은 기기가 있음 / S/N: 글자까지 같은 S/N 을 serialSure 로 읽은 기기가 있음.
 */
export function photoSureFor(card: { assetId: string; serial: string }, devices: readonly PhotoDevice[]): { assetSure: boolean; serialSure: boolean } {
  return {
    assetSure: !!card.assetId.trim() && devices.some((d) => d.assetSure && sameAssetId(d.assetId, card.assetId)),
    serialSure: !!card.serial.trim() && devices.some((d) => d.serialSure && sameSerialExact(d.serial, card.serial)),
  };
}

/** 저절로 이은 카드 머리 글(RentalMatchBox autoHead) — "✅ 사진으로 저절로 이었어요 · 자산번호 같음 · 임대중 1건" */
export function autoLinkedLabel(card: { assetId: string; serial: string }, chosen: { assetCode: string; serial: string; status: string; endDate: string }): string {
  const via = sameAssetId(card.assetId, chosen.assetCode) ? '자산번호 같음' : 'S/N 같음';
  const life = isRenting(chosen.status) ? '임대중 1건' : `${RECENT_END_DAYS}일 안에 끝난 기록 1건`;
  return `✅ 사진으로 저절로 이었어요 · ${via} · ${life}`;
}

/** 안 이은 이유 한 줄(RentalMatchBox skipReason — 화면이 앞에 📷 를 붙임). skip 이 아니면 null */
export function autoLinkSkipText(d: AutoLinkDecision | null | undefined): string | null {
  if (!d || d.action !== 'skip') return null;
  switch (d.reason) {
    case 'not_found':
      return '임대리스트에서 못 찾았어요';
    case 'pick':
      if (!d.selectable) return '데스크탑·노트북·모니터 기록이 없어요';
      if (!d.alive) return '임대중인 기록이 없어서 골라 주세요';
      return `임대 기록이 ${d.alive}건이라 골라 주세요`;
    case 'stale':
      return `끝난 지 ${RECENT_END_DAYS}일 넘은 기록뿐이라 골라 주세요`;
    case 'fuzzy':
      return 'S/N 표기가 조금 달라서 골라 주세요';
    case 'unsure':
      return '사진 글자가 흐려서 골라 주세요';
    case 'differs':
      return '사진의 다른 번호가 기록과 달라서 골라 주세요';
    case 'taken':
      return '다른 기기가 이미 이 기록과 이어졌어요';
    case 'other_vendor':
      return '업체가 달라서 저절로 안 이었어요 — 맞으면 눌러 주세요';
    case 'mixed':
      return '업체가 섞여 있어 저절로 안 이었어요 — 맞으면 눌러 주세요';
    case 'category':
      return '고른 품목이 기록과 달라서 저절로 안 이었어요';
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// 머리 칸 저절로 채우기(L19)
// ═════════════════════════════════════════════════════════════════════════════════════════════

export type HeadFillFields = { company: string; companyFull: string; region: string; leaseNo: string };

/**
 * 저절로 이은 뒤 **비어 있는** 머리 칸만 채울 값(지금 `채우기` 단추 fillFromRecord 와 같은 값·길이).
 * 기준 = 기준 업체(anchorVendor)의 첫 기록(카드 순서) — 기준이 없으면 이은 기록이 전부 같은 업체일 때만 첫 기록.
 * 순번은 이은 기록들의 순번이 **모두 같을 때만**. 채울 게 없으면 {}.
 * linked = 이은 기록(사람이 고른 것 + 저절로 이은 것, 카드 순서).
 */
export function autoHeadFill(
  head: HeadFillFields,
  linked: readonly { vendor: string; region: string; seq: string }[],
  anchorVendor: string | null,
): Partial<HeadFillFields> {
  if (!linked.length) return {};
  const first =
    anchorVendor !== null
      ? linked.find((r) => sameVendor(anchorVendor, r.vendor))
      : groupVendors(linked.map((r, i) => ({ i, vendor: r.vendor }))).length === 1
        ? linked[0]
        : undefined;
  if (!first) return {};
  const out: Partial<HeadFillFields> = {};
  const vendor = first.vendor.trim();
  if (!head.company.trim() && vendor) out.company = vendor.slice(0, WITHDRAWAL_FIELD_MAX.company);
  if (!head.companyFull.trim() && vendor) out.companyFull = vendor.slice(0, WITHDRAWAL_FIELD_MAX.companyFull);
  if (!head.region.trim() && first.region.trim()) out.region = first.region.trim().slice(0, WITHDRAWAL_FIELD_MAX.region);
  const seqs = linked.map((r) => r.seq.trim());
  if (!head.leaseNo.trim() && seqs[0] && seqs.every((s) => s === seqs[0])) out.leaseNo = seqs[0].slice(0, WITHDRAWAL_FIELD_MAX.leaseNo);
  return out;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// 읽기 결과 요약 · 사진 딱지
// ═════════════════════════════════════════════════════════════════════════════════════════════

/** 사진 딱지(PhotoStrip marks — 같은 tone 이름) */
export type PhotoMark = { tone: 'info' | 'good' | 'warn' | 'bad' | 'muted'; text: string };

/** 못 읽은 사진 한 장(PhotoReadBox failed — no·path·reason 같은 이름) */
export type PhotoReadFailure = {
  no: number;
  path: string;
  /** 쉬운 말 한 줄(서버 message, 없으면 기본 문구) */
  reason: string;
  state: 'error' | 'limit' | 'off' | 'lost';
  /** `다시 읽기` 를 보여 줄지(못 읽음·한도·끊김 — L2'. off = 키 없음·표 오류는 다시 읽어도 같아서 false) */
  canRetry: boolean;
};

/** 요약에 쓰는 카드 칸(화면 Unit 이 그대로 들어감 — chosen·lookup·notInList 는 지금 칸, fromPhotos·autoLinked 는 새 선택 칸) */
export type PhotoSummaryCard = {
  fromPhotos?: readonly string[];
  autoLinked?: boolean;
  chosen: object | null;
  notInList: boolean;
  lookup: { status: string; result?: { state: string } };
};

/**
 * 읽기 결과 상자 숫자(PhotoReadBox summary 의 photos·devices·auto·confirm·notFound 와 같은 이름 + 더 자세한 숫자).
 * 카드 숫자는 사진 카드(fromPhotos 가 있는 카드)만 셈.
 */
export type PhotoReadSummary = {
  /** 읽으려고 올린 사진 수 */
  photos: number;
  /** 올리고 읽는 중 */
  reading: number;
  /** 사진에서 읽은 기기(같은 기기는 하나로 — mergeReads) */
  devices: number;
  /** 📄 종이 / 번호 없음 사진 수 */
  paper: number;
  empty: number;
  /** 사진 카드 수 */
  photoCards: number;
  /** 저절로 이음 */
  auto: number;
  /** 사람이 `이 기록이 맞아요` 로 이음 */
  linkedByHand: number;
  /** 눌러서 확인(후보 있음, 아직 안 이음) */
  confirm: number;
  /** 못 찾음(임대리스트 없음, 아직 체크 안 함) */
  notFound: number;
  /** "임대리스트에 없는 기기" 체크 */
  notInList: number;
  /** 아직 안 찾음·찾는 중 */
  looking: number;
  /** 찾기 실패·입력 문제(다시 찾기) */
  lookupError: number;
  /** 못 읽은 사진(사진 번호 순) */
  failed: PhotoReadFailure[];
  /** 사진 경로 → 딱지 */
  marks: Record<string, PhotoMark>;
};

const DEFAULT_FAIL: Record<PhotoReadFailure['state'], string> = {
  error: '글자를 못 읽었어요',
  limit: '오늘 사진 읽기 한도를 넘었어요',
  off: '사진 읽기를 쓸 수 없어요',
  lost: '읽는 중에 끊겼어요',
};

/** 사진 한 장 딱지 — 읽는 중… / A0001 / 2대 / 번호 없음 / 📄 종이 / ⚠ 못 읽음 */
function markOf(read: PhotoReadLike): PhotoMark | null {
  switch (read.state) {
    case 'reading':
      return { tone: 'info', text: '읽는 중…' };
    case 'done': {
      if (read.kind === 'paper') return { tone: 'muted', text: '📄 종이' };
      const devs = devicesOf(read);
      if (!devs.length) return { tone: 'muted', text: '번호 없음' };
      if (devs.length > 1) return { tone: 'good', text: `${devs.length}대` };
      const one = devs[0].assetId || `S/N ${devs[0].serial}`;
      return { tone: 'good', text: one.length > 14 ? `${one.slice(0, 13)}…` : one };
    }
    case 'limit':
      return { tone: 'warn', text: '⚠ 한도' };
    case 'error':
    case 'lost':
    case 'off':
      return { tone: 'bad', text: '⚠ 못 읽음' };
    default:
      return null;
  }
}

/** 읽기 결과 요약 + 못 읽은 사진 + 사진 딱지. entries = 읽으려고 올린 사진(사진 순서), units = 지금 카드 전부 */
export function photoReadSummary(entries: readonly PhotoReadEntry[], units: readonly PhotoSummaryCard[]): PhotoReadSummary {
  const marks: Record<string, PhotoMark> = {};
  const failed: PhotoReadFailure[] = [];
  let reading = 0;
  let paper = 0;
  let empty = 0;
  let photos = 0;
  entries.forEach((e, at) => {
    const r = e.read;
    if (!r) return;
    photos++;
    const no = typeof e.no === 'number' && Number.isFinite(e.no) ? e.no : at + 1;
    const mark = markOf(r);
    if (mark) marks[e.path] = mark;
    if (r.state === 'reading') reading++;
    else if (r.state === 'done') {
      if (r.kind === 'paper') paper++;
      else if (!devicesOf(r).length) empty++;
    } else if (r.state === 'error' || r.state === 'limit' || r.state === 'off' || r.state === 'lost') {
      const message = typeof r.message === 'string' && r.message.trim() ? r.message.trim() : DEFAULT_FAIL[r.state];
      failed.push({ no, path: e.path, reason: message, state: r.state, canRetry: r.state !== 'off' });
    }
  });
  failed.sort((a, b) => a.no - b.no);

  let photoCards = 0;
  let auto = 0;
  let linkedByHand = 0;
  let confirm = 0;
  let notFound = 0;
  let notInList = 0;
  let looking = 0;
  let lookupError = 0;
  for (const u of units) {
    if (!u.fromPhotos?.length) continue;
    photoCards++;
    if (u.chosen) {
      if (u.autoLinked) auto++;
      else linkedByHand++;
    } else if (u.notInList) notInList++;
    else if (u.lookup.status !== 'done' || !u.lookup.result) looking++;
    else if (u.lookup.result.state === 'found') confirm++;
    else if (u.lookup.result.state === 'none') notFound++;
    else lookupError++;
  }

  return {
    photos,
    reading,
    devices: mergeReads(entries).length,
    paper,
    empty,
    photoCards,
    auto,
    linkedByHand,
    confirm,
    notFound,
    notInList,
    looking,
    lookupError,
    failed,
    marks,
  };
}
