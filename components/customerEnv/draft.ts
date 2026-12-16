/** 고객 환경 파악 — 화면에서 고치는 중인 모양(저장 전 사진 포함)과 저장 모양 사이 바꾸기. 순수 */
import { cePhotoUrl, isEmptyDevice } from '@/lib/customerEnv/rules';
import { CE_AREA_KEYS, type CeAnswers, type CeAreaInput, type CeAreaKey, type CeAreaRecord, type CeDevice, type CeStatus } from '@/lib/customerEnv/types';

/** path 가 비었으면 아직 안 올린 사진(base64 를 들고 있다가 [저장] 때 올림) */
export type DraftPhoto = { id: string; path: string; caption: string; url: string; base64: string };
export type DraftDevice = Omit<CeDevice, 'photos' | 'quantity'> & { quantity: string; photos: DraftPhoto[] };
export type AreaDraft = {
  answers: CeAnswers;
  content: string;
  checkedOn: string;
  checker: string;
  devices: DraftDevice[];
  override: { status: CeStatus; reason: string } | null;
};
export type Drafts = Record<CeAreaKey, AreaDraft>;
export type Base = Partial<Record<CeAreaKey, CeAreaRecord>>;

let seq = 0;
export function newId(): string {
  seq += 1;
  return `${Date.now().toString(36)}-${seq.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function blankDevice(): DraftDevice {
  return { id: newId(), vendor: '', model: '', note: '', license: '', quantity: '', expiresOn: '', photos: [] };
}

/** 저장된 것 → 고치는 모양. 장비가 없으면 빈 칸 하나를 보여 줌(비운 채로는 저장 안 됨) */
export function draftOf(r: CeAreaRecord | undefined): AreaDraft {
  const devices = (r?.devices ?? []).map((d) => ({
    ...d,
    quantity: d.quantity === null ? '' : String(d.quantity),
    photos: d.photos.map((p) => ({ id: p.path, path: p.path, caption: p.caption, url: cePhotoUrl(p.path), base64: '' })),
  }));
  return {
    answers: { ...(r?.answers ?? {}) },
    content: r?.content ?? '',
    checkedOn: r?.checkedOn ?? '',
    checker: r?.checker ?? '',
    devices: devices.length ? devices : [blankDevice()],
    override: r?.override ? { status: r.override.status, reason: r.override.reason } : null,
  };
}

export function draftsOf(base: Base): Drafts {
  return Object.fromEntries(CE_AREA_KEYS.map((k) => [k, draftOf(base[k])])) as Drafts;
}

/** 저장 모양 — 빈 장비는 뺌. 안 올린 사진은 'local:…' 로 남음(저장 전에 올려서 바꿈) */
export function toInput(d: AreaDraft): CeAreaInput {
  return {
    answers: d.answers,
    content: d.content.trim(),
    checkedOn: d.checkedOn,
    checker: d.checker.trim(),
    devices: d.devices
      .map((x) => ({
        id: x.id,
        vendor: x.vendor.trim(),
        model: x.model.trim(),
        note: x.note.trim(),
        license: x.license,
        quantity: x.quantity.trim() === '' ? null : /^\d{1,9}$/.test(x.quantity.trim()) ? Number(x.quantity.trim()) : -1,
        expiresOn: x.expiresOn,
        photos: x.photos.map((p) => ({ path: p.path || `local:${p.id}`, caption: p.caption.trim() })),
      }))
      .filter((x) => !isEmptyDevice(x)),
    override: d.override ? { status: d.override.status, reason: d.override.reason.trim() } : null,
  };
}

/** 저장된 것과 달라졌나(질문 순서대로 비교해 답을 고른 순서는 상관없음) */
export function isDirty(d: AreaDraft, r: CeAreaRecord | undefined): boolean {
  const print = (x: AreaDraft) => {
    const v = toInput(x);
    return JSON.stringify({ ...v, answers: Object.entries(v.answers).sort(([a], [b]) => (a < b ? -1 : 1)) });
  };
  return print(d) !== print(draftOf(r));
}
