/**
 * 입고 대장 (구매입고예정 / 렌탈입고예정). 기본은 1행 = 1대 기준이라, 여러 대를 구매할 땐
 * 등록 화면에서 수량만큼 행을 여러 개 만듭니다. **기타주변기기만 예외** — 케이블/어댑터처럼
 * 소모성 재고라 개별 자산번호로 관리할 이유가 없어서, 수량만큼 행을 늘리지 않고 1행에
 * quantity(수량) 필드로 그대로 담습니다(예: 랜선 10M 50개 → 1행, quantity=50). 입고완료
 * 처리도 이 경우엔 IT재고 시트에 개별 자산을 만들지 않고 입고 기록만 완료 처리합니다.
 * lib/dispatch.ts(출고/접수 대장)와 동일한 구조입니다.
 */

import { BRAND_MAX, CATEGORIES } from '@/lib/types';

export const RECEIVING_KINDS = ['구매입고예정', '렌탈입고예정', '수리입고예정'] as const;
export const RECEIVING_STATUSES = ['입고대기', '입고완료', '취소'] as const;

export type ReceivingEntry = {
  id: string;
  seq: number;
  kind: string;
  status: string;
  category: string;
  brand: string;
  model: string;
  cpu: string;
  spec: string;
  ram: string;
  storage: string;
  screen: string;
  vendor: string;
  purchasePrice: string;
  purchaseUrl: string;
  expectedDate: string;
  manager: string;
  notes: string;
  assetId: string;
  serialNumber: string;
  location: string;
  quantity: number;
  completedAt: string | null;
  createdAt: string;
  calendarEventId: string | null;
  /** 입고 때 적은 사양(PC라벨 CPU/세대/RAM/SSD/HDD/그래픽). DB 에 spec_label 칸이 없으면(SQL 전) 늘 '' */
  specLabel: string;
  /**
   * 같이 등록한 묶음(SQL 순서표 58 = receiving_schema.sql 블록 G). 한 번의 등록(수량 n·붙여넣기·구매입력·사진 일괄)으로
   * 같이 만든 줄에 같은 값. null = 묶음 모름(이 칸 전 줄, 한 줄씩 생기는 길 — 수리 발주·반출 넘기기).
   * 쓰는 곳은 목록의 `같이 등록한 n건` 고르기 하나뿐 — 재고·시트·카톡과 무관합니다.
   */
  batchId: string | null;
};

export type ReceivingRow = {
  id: string;
  seq: number;
  kind: string;
  status: string;
  category: string;
  brand: string;
  model: string;
  cpu: string;
  spec: string;
  ram: string;
  storage: string;
  screen: string;
  vendor: string;
  purchase_price: string;
  purchase_url: string;
  expected_date: string | null;
  manager: string;
  notes: string;
  asset_id: string;
  serial_number: string;
  location: string;
  quantity: number;
  completed_at: string | null;
  created_at: string;
  calendar_event_id: string | null;
  spec_label?: string | null;
  /** 블록 G 전 DB 에서는 칸 자체가 없음 → 선택 */
  batch_id?: string | null;
};

export function rowToReceiving(row: ReceivingRow): ReceivingEntry {
  return {
    id: row.id,
    seq: row.seq,
    kind: row.kind,
    status: row.status,
    category: row.category,
    brand: row.brand,
    model: row.model,
    cpu: row.cpu,
    spec: row.spec,
    ram: row.ram,
    storage: row.storage,
    screen: row.screen,
    vendor: row.vendor,
    purchasePrice: row.purchase_price,
    purchaseUrl: row.purchase_url ?? '',
    expectedDate: row.expected_date ?? '',
    manager: row.manager,
    notes: row.notes,
    assetId: row.asset_id,
    serialNumber: row.serial_number,
    location: row.location,
    quantity: row.quantity ?? 1,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    calendarEventId: row.calendar_event_id ?? null,
    specLabel: row.spec_label ?? '',
    batchId: row.batch_id ?? null,
  };
}

/** spec_label 칸이 아직 없는 DB(SQL 전)에서 난 오류인지 — 42703/PGRST204 + 칸 이름 낱말일 때만(권한 오류 등은 아님) */
export function isMissingSpecLabelColumn(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.code !== '42703' && err.code !== 'PGRST204') return false;
  return /\bspec_label\b/.test(err.message ?? '');
}

/** batch_id 칸이 아직 없는 DB(순서표 58 = 블록 G 전)에서 난 오류인지 — isMissingSpecLabelColumn 과 같은 기준 */
export function isMissingBatchIdColumn(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.code !== '42703' && err.code !== 'PGRST204') return false;
  return /\bbatch_id\b/.test(err.message ?? '');
}

/**
 * specLabel 은 선택 — 안 넘기면 insert/update 에 칸을 보내지 않음(SQL 전에도 다른 길이 안 깨지게).
 * batchId 는 **일부러 뺍니다** — 묶음은 새 줄을 만들 때 서버가 정하고, 고치기(updateReceiving·일괄 수정·줄 고치기)는
 * 이 타입만 받으므로 묶음을 건드릴 길이 구조적으로 없습니다.
 */
export type ReceivingInput = Omit<
  ReceivingEntry,
  'id' | 'seq' | 'completedAt' | 'createdAt' | 'calendarEventId' | 'specLabel' | 'batchId'
> & { specLabel?: string };

export function receivingInputToRow(entry: ReceivingInput) {
  return {
    kind: entry.kind,
    status: entry.status,
    category: entry.category,
    brand: entry.brand,
    model: entry.model,
    cpu: entry.cpu,
    spec: entry.spec,
    ram: entry.ram,
    storage: entry.storage,
    screen: entry.screen,
    vendor: entry.vendor,
    purchase_price: entry.purchasePrice,
    purchase_url: entry.purchaseUrl,
    expected_date: entry.expectedDate || null,
    manager: entry.manager,
    notes: entry.notes,
    asset_id: entry.assetId,
    serial_number: entry.serialNumber,
    location: entry.location,
    quantity: entry.quantity,
    // 사양(PC라벨) — 넘긴 때만 칸을 보냄(SQL 전 DB 에서도 다른 길이 안 깨지게). 검사·품목별 정리는 app/receiving/actions.ts 가 먼저 함
    ...(entry.specLabel !== undefined ? { spec_label: entry.specLabel } : {}),
  };
}

// ── 같이 등록한 묶음(batch_id) — 2026-12-17 ─────────────────────────────────
// 사용자 요청: "한 번에 여러 개 같은 업체에서 들어오는 걸 등록하는 건 입고완료 등록을 할 때도 한 번에 선택할 수 있게".
// 사용자 답은 **업체 기준이 아니라 "같이 등록한 묶음"** — 전표·붙여넣기로 한 번에 넣은 줄끼리만 묶입니다.
// 아래 둘은 순수 함수(import 없음) — 화면이 이미 들고 있는 줄로만 세고 고릅니다(서버 질의 0번).

/** 아직 안 들어온 줄의 상태 글자 — 묶음 고르기·단추 보이기가 이 값 하나를 봅니다(글자 사본 금지 — RECEIVING_STATUSES 에서 가져옴) */
export const PENDING_STATUS: string = RECEIVING_STATUSES[0];

/** 묶음(batchId)별 줄 수. null(묶음 모름)은 세지 않습니다 — 단추가 뜰지 정하는 값 */
export function countBatchSizes(entries: readonly { batchId: string | null }[]): Record<string, number> {
  const sizes: Record<string, number> = {};
  for (const e of entries) {
    if (!e.batchId) continue;
    sizes[e.batchId] = (sizes[e.batchId] ?? 0) + 1;
  }
  return sizes;
}

export type BatchPick = {
  /** 같이 등록한 줄 수(상태를 가리지 않음 — 이미 입고완료·취소된 줄도 셈) */
  total: number;
  /** 그중 아직 `입고대기`인 줄 id(고를 수 있는 줄) */
  pendingIds: string[];
};

/**
 * 같이 등록한 묶음에서 아직 `입고대기`인 줄만 고릅니다 — 묶음에는 이미 입고완료·취소된 줄이 섞여 있을 수 있어서,
 * 고르는 것은 `입고대기`뿐(기존 handleBulkComplete 와 같은 규칙)이고 total 로 "n건 중 m건은 이미 처리됐어요"를 알립니다.
 */
export function pickBatchPending(
  entries: readonly { id: string; status: string; batchId: string | null }[],
  batchId: string | null,
): BatchPick {
  if (!batchId) return { total: 0, pendingIds: [] };
  let total = 0;
  const pendingIds: string[] = [];
  for (const e of entries) {
    if (e.batchId !== batchId) continue;
    total++;
    if (e.status === PENDING_STATUS) pendingIds.push(e.id);
  }
  return { total, pendingIds };
}

export type ReceivingFilters = {
  kind: string | null;
  status: string | null;
  category: string | null;
};

export const EMPTY_RECEIVING_FILTERS: ReceivingFilters = { kind: null, status: null, category: null };

export function filterReceivingEntries(
  entries: ReceivingEntry[],
  filters: ReceivingFilters,
  searchTerm: string,
): ReceivingEntry[] {
  const term = searchTerm.trim().toLowerCase();
  return entries.filter((e) => {
    if (filters.kind && e.kind !== filters.kind) return false;
    if (filters.status && e.status !== filters.status) return false;
    if (filters.category && e.category !== filters.category) return false;
    if (term) {
      const hay = `${e.assetId} ${e.model} ${e.brand} ${e.vendor}`.toLowerCase();
      if (!hay.includes(term)) return false;
    }
    return true;
  });
}

/**
 * 입고완료 처리에 필요한 필수값이 다 채워졌는지 확인합니다 (품목/브랜드/모델명/자산번호/위치).
 * 기타주변기기는 케이블/마우스처럼 개별 자산번호를 안 붙이는 품목도 섞여 있어서(때로는 거래처로
 * 바로 직송돼 우리 창고에 아예 안 들어오기도 함) 자산번호를 필수에서 뺐습니다 — 비워두면
 * 입고완료 처리 시 자동으로 번호를 만들어서 등록합니다(app/receiving/actions.ts).
 */
export function missingRequiredFields(entry: ReceivingEntry): string[] {
  const missing: string[] = [];
  if (!entry.category.trim()) missing.push('품목');
  if (!entry.brand.trim()) missing.push('브랜드');
  if (!entry.model.trim()) missing.push('모델명');
  // 기타주변기기는 소모성 재고라 개별 자산번호/위치 없이도 입고완료 처리할 수 있게 둡니다.
  if (entry.category !== '기타주변기기') {
    if (!entry.assetId.trim()) missing.push('자산번호');
    if (!entry.location.trim()) missing.push('위치');
  }
  return missing;
}

/**
 * 입고완료 창에서 바로 채울 수 있는 필수값 — missingRequiredFields 의 품목·브랜드·모델명(2026-12-11 신고 "다음 항목을 먼저 입력해주세요: 브랜드").
 * 구매입력은 브랜드를 늘 빈 칸으로 만들고(PurchaseEntryModal), 직접 등록·붙여넣기(목록 밖 브랜드)·사진 일괄도 브랜드가 선택이라
 * 브랜드 없는 입고 줄이 생기는데, 예전 창엔 그 칸이 없어 창 안에서 끝낼 길이 없었음. 화면(칸 보이기)·서버(빈 칸만 채움)가 이 기준 하나를 씀.
 */
export const COMPLETE_FILL_FIELDS = ['category', 'brand', 'model'] as const;
export type CompleteFillField = (typeof COMPLETE_FILL_FIELDS)[number];
export type CompleteFills = Partial<Record<CompleteFillField, string>>;
export const COMPLETE_FILL_LABELS: Record<CompleteFillField, string> = { category: '품목', brand: '브랜드', model: '모델명' };
/** 모델명 글자 길이 한도(입고완료 창에서 채울 때) — 브랜드는 IT재고 제조사 칸 한도 BRAND_MAX 그대로 */
export const RECEIVING_MODEL_MAX = 100;

/** 입고 줄에서 비어 있는(앞뒤 공백만 있는 것 포함) 품목·브랜드·모델명 — missingRequiredFields 와 같은 판정 */
export function blankFillFields(entry: { category?: string | null; brand?: string | null; model?: string | null }): CompleteFillField[] {
  return COMPLETE_FILL_FIELDS.filter((f) => !String(entry[f] ?? '').trim());
}

/**
 * 입고완료 창에서 채운 값 하나 검사 — 앞뒤 공백 정리, 빈 글자는 ''(안 채움 → 서버 기존 필수값 검사가 막음).
 * 품목은 CATEGORIES 중 하나, 브랜드 BRAND_MAX·모델명 RECEIVING_MODEL_MAX 글자까지.
 */
export function checkFillValue(field: CompleteFillField, raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  if (typeof raw !== 'string') return { ok: false, error: `${COMPLETE_FILL_LABELS[field]} 글자가 올바르지 않아요.` };
  const value = raw.trim();
  if (!value) return { ok: true, value: '' };
  if (field === 'category' && !(CATEGORIES as readonly string[]).includes(value)) {
    return { ok: false, error: `품목은 ${CATEGORIES.join('·')} 중에서 골라 주세요.` };
  }
  if (field === 'brand' && value.length > BRAND_MAX) return { ok: false, error: `브랜드는 ${BRAND_MAX}자까지 적을 수 있어요.` };
  if (field === 'model' && value.length > RECEIVING_MODEL_MAX) {
    return { ok: false, error: `모델명은 ${RECEIVING_MODEL_MAX}자까지 적을 수 있어요.` };
  }
  return { ok: true, value };
}
