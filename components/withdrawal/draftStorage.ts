/**
 * 반출 보고 쓰던 칸을 그 기기 브라우저에 임시로 기억(설계 W13 — 현장 핸드폰은 화면이 자주 끊김).
 * 보내면 지움. 사진은 여기 없음(저장소 withdrawal/<id>/ 를 화면이 다시 읽음). 실패해도 화면은 그대로 씀(try/catch).
 * 키맨·전화는 원래 없음 — 고른 임대리스트 기록(W30 칸만)과 사람이 적은 칸뿐.
 */
import type { RentalCandidate, WithdrawalCategory } from '@/lib/withdrawal/types';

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
};

export type StoredDraft = {
  v: 1;
  id: string;
  savedAt: number;
  photoCount: number;
  head: StoredHead;
  units: StoredUnit[];
};

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadDraft(id: string): StoredDraft | null {
  try {
    const raw = storage()?.getItem(PREFIX + id);
    if (!raw) return null;
    const d = JSON.parse(raw) as StoredDraft;
    if (!d || d.v !== 1 || d.id !== id || !Array.isArray(d.units) || !d.head) return null;
    return d;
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
