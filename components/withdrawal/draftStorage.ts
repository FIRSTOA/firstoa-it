/**
 * 반출 보고 쓰던 칸을 그 기기 브라우저에 임시로 기억(설계 W13 — 현장 핸드폰은 화면이 자주 끊김).
 * 보내면 지움. 사진은 여기 없음(저장소 withdrawal/<id>/ 를 화면이 다시 읽음). 실패해도 화면은 그대로 씀(try/catch).
 * 키맨·전화는 원래 없음 — 고른 임대리스트 기록(W30 칸만)과 사람이 적은 칸뿐.
 *
 * v2(2026-12-01 영업 철수·교체 확인서 먼저 — docs/tasks/2026-12-01-withdrawal-pull-confirm.md §5-3):
 *   + flow(고르기 단계·확인서·확인서 없이) · confirms(불러온 확인서 사본 — 머리 + 줄, 연락처·임대료·주소 칸은 원래 없음) · missing(안 들어온 줄 이유)
 *   + units[] 의 confirmLine·lineAck·condition·accessories·note, head.note(특이사항).
 *   **v1 으로 저장된 기기에서 열어도 안 깨짐** — loadDraft 가 v1 을 읽어 빈 칸은 기본값(flow 'none' = 예전 흐름)으로 채움.
 * v2 선택 칸(2026-12-02 반출 ③): units[] 의 stockWant·stockLocation·locationTouched — 없으면(옛 기억) 화면이 상태로 기본값을 채움.
 * v2 선택 칸(2026-12-02 사진으로 기기 채우기 — docs/tasks/2026-12-02-withdrawal-photo-autofill.md §3-4):
 *   + photoReads(사진 경로 → 읽은 결과, 40장까지 — 새로 고쳐도 다시 읽지 않게: 비용) · readUploadBase(읽으며 올리는 중이던 때의 사진 경로 —
 *     그 사이 닫히면 되살릴 때 결과를 못 받은 사진을 'lost'(다시 읽기)로)
 *   + units[] 의 fromPhotos(사진 경로)·autoLinked·photoTyped·categoryGuessed. 없으면(옛 기억) 손으로 쓴 카드로 봄.
 *   읽는 중(reading)이던 사진은 되살릴 때 'lost'.
 */
import { readStoredConfirms, readStoredMissing } from '@/lib/withdrawal/confirmLines';
import { WITHDRAWAL_OCR_DEVICES_MAX, WITHDRAWAL_PHOTO_FOLDER, WITHDRAWAL_PHOTO_MAX_COUNT } from '@/lib/withdrawal/config';
import { cleanAccessories, isWithdrawalCondition } from '@/lib/withdrawal/confirmMatch';
import { isWithdrawalCategory } from '@/lib/withdrawal/matchRules';
import type { PhotoReadView } from '@/lib/withdrawal/photoPlace';
import type {
  ConfirmLineRef,
  MissingUnit,
  PhotoLabelDevice,
  RentalCandidate,
  ReturnConfirm,
  WithdrawalCategory,
  WithdrawalCondition,
} from '@/lib/withdrawal/types';

const PREFIX = 'withdrawal-draft:';
const AUTHOR_KEY = 'withdrawal-author';
/** 이보다 오래된 쓰던 보고는 목록에서 지움(사진은 저장소에 남음 — 설계 §9-8) */
const KEEP_MS = 14 * 24 * 3600_000;

export type StoredUnit = {
  category: WithdrawalCategory | '';
  model: string;
  assetId: string;
  serial: string;
  broken: boolean;
  notInList: boolean;
  chosen: RentalCandidate | null;
  // ── v2 ──
  /** 이 기기가 들어온 확인서 줄(확인서 밖 기기는 null) */
  confirmLine: ConfirmLineRef | null;
  lineAck: boolean;
  condition: WithdrawalCondition;
  accessories: string[];
  note: string;
  // ── 2026-12-02 ③ IT재고 위치(선택 칸 — 옛 기억엔 없음 → 화면이 상태로 기본값을 채움) ──
  stockWant?: boolean;
  stockLocation?: string;
  /** 사람이 위치를 직접 고름 — 켜져 있으면 상태를 바꿔도 위치가 안 따라감 */
  locationTouched?: boolean;
  // ── 2026-12-02 사진으로 기기 채우기(선택 칸 — 옛 기억엔 없음 = 손으로 쓴 카드) ──
  /** 이 카드를 만든·채운 사진 경로(사진으로 만든 카드만) */
  fromPhotos?: string[];
  /** 사진으로 저절로 이은 기록(chosen 이 있을 때만 뜻 있음) */
  autoLinked?: boolean;
  /** 사진 카드의 번호를 사람이 고침 → 저절로 잇기·묶음 찾기 제외(예전처럼 하나씩) */
  photoTyped?: boolean;
  /** 품목이 사진에서 짐작한 값(사람이 칩으로 안 고름) */
  categoryGuessed?: boolean;
};

export type StoredHead = {
  reportDate: string;
  company: string;
  companyFull: string;
  region: string;
  leaseNo: string;
  requester: string;
  reasonChip: string;
  reasonText: string;
  author: string;
  /** v2 — 보고 전체 특이사항 */
  note: string;
};

/** 새 보고 화면 흐름 — 고르기 단계 / 확인서 체크표 / 확인서 없이 쓰기(예전 흐름) */
export type StoredFlow = 'pick' | 'confirm' | 'none';

export type StoredDraft = {
  v: 2;
  id: string;
  savedAt: number;
  photoCount: number;
  head: StoredHead;
  units: StoredUnit[];
  flow: StoredFlow;
  /** 불러온 확인서(고른 순서) — 열 때 서버에서 다시 읽어 바꿈(못 읽으면 이 사본으로 보여 줌) */
  confirms: ReturnConfirm[];
  missing: MissingUnit[];
  // ── 2026-12-02 사진으로 기기 채우기(선택 칸) ──
  /** 읽으려고 올린 사진의 읽은 결과(사진 경로 → 결과) */
  photoReads?: Record<string, PhotoReadView>;
  /** 읽으며 올리는 중일 때만 — 시작할 때 있던 사진 경로(끝나면 없음) */
  readUploadBase?: string[];
};

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

const str = (v: unknown, max = 400): string => (typeof v === 'string' ? v.slice(0, max) : '');

function readHead(v: unknown): StoredHead | null {
  if (!v || typeof v !== 'object') return null;
  const h = v as Record<string, unknown>;
  return {
    reportDate: str(h.reportDate, 10),
    company: str(h.company),
    companyFull: str(h.companyFull),
    region: str(h.region),
    leaseNo: str(h.leaseNo),
    requester: str(h.requester),
    reasonChip: str(h.reasonChip),
    reasonText: str(h.reasonText),
    author: str(h.author),
    note: str(h.note, 1000),
  };
}

function readLineRef(v: unknown): ConfirmLineRef | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  return typeof r.confirmId === 'string' && r.confirmId && typeof r.lineKey === 'string' && r.lineKey
    ? { confirmId: r.confirmId, lineKey: r.lineKey }
    : null;
}

/** v1·v2 기기 한 대 → v2 모양(빠진 칸은 기본값, 모양이 다른 값은 버림) */
function readUnit(v: unknown): StoredUnit | null {
  if (!v || typeof v !== 'object') return null;
  const u = v as Record<string, unknown>;
  const category = isWithdrawalCategory(u.category) ? u.category : '';
  const broken = u.broken === true;
  const chosen = u.chosen && typeof u.chosen === 'object' && typeof (u.chosen as RentalCandidate).rentalRow === 'number' ? (u.chosen as RentalCandidate) : null;
  return {
    category,
    model: str(u.model),
    assetId: str(u.assetId),
    serial: str(u.serial),
    broken,
    notInList: u.notInList === true,
    chosen,
    confirmLine: readLineRef(u.confirmLine),
    lineAck: u.lineAck === true,
    // v1 은 condition 이 없음 → 고장 체크였으면 '고장'
    condition: isWithdrawalCondition(u.condition) ? u.condition : broken ? '고장' : '정상',
    accessories: cleanAccessories(category, u.accessories),
    note: str(u.note, 400),
    // 선택 칸은 있을 때만 키를 둠(undefined 키가 화면 기본값을 덮어쓰지 않게)
    ...(typeof u.stockWant === 'boolean' ? { stockWant: u.stockWant } : {}),
    ...(typeof u.stockLocation === 'string' ? { stockLocation: u.stockLocation.slice(0, 60) } : {}),
    ...(u.locationTouched === true ? { locationTouched: true } : {}),
    ...(Array.isArray(u.fromPhotos) ? { fromPhotos: readPaths(u.fromPhotos) } : {}),
    ...(u.autoLinked === true ? { autoLinked: true } : {}),
    ...(u.photoTyped === true ? { photoTyped: true } : {}),
    ...(u.categoryGuessed === true ? { categoryGuessed: true } : {}),
  };
}

/** 사진 경로 — 이 앱 반출 폴더 모양의 글자만, 40개까지 */
const isPhotoPathLike = (v: unknown): v is string => typeof v === 'string' && v.length <= 300 && v.startsWith(`${WITHDRAWAL_PHOTO_FOLDER}/`);
function readPaths(v: readonly unknown[]): string[] {
  return [...new Set(v.filter(isPhotoPathLike))].slice(0, WITHDRAWAL_PHOTO_MAX_COUNT);
}

function readDevice(v: unknown): PhotoLabelDevice | null {
  if (!v || typeof v !== 'object') return null;
  const d = v as Record<string, unknown>;
  return {
    assetId: str(d.assetId, 30),
    serial: str(d.serial, 60),
    model: str(d.model, 100),
    maker: str(d.maker, 50),
    category: isWithdrawalCategory(d.category) ? d.category : '',
    assetSure: d.assetSure === true,
    serialSure: d.serialSure === true,
  };
}

/** 사진 읽은 결과 한 장 — 모양이 다르면 버림. 읽는 중(reading)이던 것은 결과를 못 받은 것 → lost(다시 읽기) */
function readOneRead(v: unknown): PhotoReadView | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const message = str(r.message, 200);
  switch (r.state) {
    case 'done': {
      const kind = r.kind === 'label' || r.kind === 'paper' || r.kind === 'other' ? r.kind : 'other';
      const devices = Array.isArray(r.devices)
        ? r.devices
            .slice(0, WITHDRAWAL_OCR_DEVICES_MAX)
            .map(readDevice)
            .filter((d): d is PhotoLabelDevice => d !== null)
        : [];
      return { state: 'done', kind, devices };
    }
    case 'limit':
    case 'error':
    case 'off':
      return { state: r.state, message };
    case 'lost':
    case 'reading':
      return message ? { state: 'lost', message } : { state: 'lost' };
    default:
      return null;
  }
}

function readPhotoReads(v: unknown): Record<string, PhotoReadView> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, PhotoReadView> = {};
  let n = 0;
  for (const [path, raw] of Object.entries(v as Record<string, unknown>)) {
    if (n >= WITHDRAWAL_PHOTO_MAX_COUNT) break;
    if (!isPhotoPathLike(path)) continue;
    const r = readOneRead(raw);
    if (!r) continue;
    out[path] = r;
    n++;
  }
  return out;
}

export function loadDraft(id: string): StoredDraft | null {
  try {
    const raw = storage()?.getItem(PREFIX + id);
    if (!raw) return null;
    const d = JSON.parse(raw) as Record<string, unknown> | null;
    if (!d || (d.v !== 1 && d.v !== 2) || d.id !== id || !Array.isArray(d.units)) return null;
    const head = readHead(d.head);
    if (!head) return null;
    const units = (d.units as unknown[]).map(readUnit).filter((u): u is StoredUnit => u !== null);
    // v1 = 예전 흐름(확인서 없이) 그대로
    const flow: StoredFlow = d.v === 2 && (d.flow === 'pick' || d.flow === 'confirm' || d.flow === 'none') ? d.flow : 'none';
    const confirms = d.v === 2 ? readStoredConfirms(d.confirms) : [];
    const missing = d.v === 2 ? readStoredMissing(d.missing) : [];
    const photoReads = d.v === 2 ? readPhotoReads(d.photoReads) : {};
    const readUploadBase = d.v === 2 && Array.isArray(d.readUploadBase) ? readPaths(d.readUploadBase) : null;
    return {
      v: 2,
      id,
      savedAt: typeof d.savedAt === 'number' && Number.isFinite(d.savedAt) ? d.savedAt : 0,
      photoCount: typeof d.photoCount === 'number' && Number.isFinite(d.photoCount) ? d.photoCount : 0,
      head,
      units,
      flow: flow === 'confirm' && !confirms.length ? 'none' : flow,
      confirms,
      missing,
      // 선택 칸은 있을 때만 키를 둠(옛 기억과 같은 모양)
      ...(Object.keys(photoReads).length ? { photoReads } : {}),
      ...(readUploadBase ? { readUploadBase } : {}),
    };
  } catch {
    return null;
  }
}

export function saveDraft(d: StoredDraft): void {
  try {
    storage()?.setItem(PREFIX + d.id, JSON.stringify(d));
  } catch {
    // 꽉 찼거나 막힌 브라우저 — 기억만 못 함
  }
}

export function removeDraft(id: string): void {
  try {
    storage()?.removeItem(PREFIX + id);
  } catch {
    // 무시 — 다음에 열면 서버가 "이미 저장됨"으로 상세로 보냄
  }
}

/** 쓰던 보고 목록(최근 것부터). 오래된 것은 지움 */
export function listDrafts(): StoredDraft[] {
  const s = storage();
  if (!s) return [];
  const out: StoredDraft[] = [];
  try {
    const keys: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && k.startsWith(PREFIX)) keys.push(k);
    }
    for (const k of keys) {
      const d = loadDraft(k.slice(PREFIX.length));
      if (!d) continue;
      if (Date.now() - d.savedAt > KEEP_MS) {
        s.removeItem(k);
        continue;
      }
      out.push(d);
    }
  } catch {
    return out;
  }
  return out.sort((a, b) => b.savedAt - a.savedAt);
}

export function loadAuthor(): string {
  try {
    return storage()?.getItem(AUTHOR_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveAuthor(name: string): void {
  try {
    if (name.trim()) storage()?.setItem(AUTHOR_KEY, name.trim());
  } catch {
    // 무시
  }
}
