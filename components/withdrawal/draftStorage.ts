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
 */
import { readStoredConfirms, readStoredMissing } from '@/lib/withdrawal/confirmLines';
import { cleanAccessories, isWithdrawalCondition } from '@/lib/withdrawal/confirmMatch';
import { isWithdrawalCategory } from '@/lib/withdrawal/matchRules';
import type {
  ConfirmLineRef,
  MissingUnit,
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
  };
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
