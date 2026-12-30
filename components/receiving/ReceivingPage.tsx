'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import {
  completeReceivingWithDetails,
  createReceiving,
  createReceivingBatch,
  deleteReceiving,
  fillReceivedFormulas,
  updateReceiving,
} from '@/app/receiving/actions';
import { findPendingDuplicates, loadReceivingEntriesForComplete } from '@/app/receiving/dupActions';
import { loadReceivingInventory } from '@/app/receiving/inventoryActions';
import { findUnreportedReceivingIds, listReceivingReports, sendReceivingReport } from '@/app/receiving/reportActions';
import InventoryReadWarning from '@/components/InventoryReadWarning';
import { gubunFromLabel } from '@/lib/inventory/gubunRule';
import { failAllTabs } from '@/lib/inventory/tabRead';
import type { ReceivingReportListItem } from '@/lib/receivingReport/types';
import {
  countBatchSizes,
  EMPTY_RECEIVING_FILTERS,
  pickBatchPending,
  type ReceivingEntry,
  type ReceivingInput,
} from '@/lib/receiving';
import {
  countReceivingExcluding,
  DETAIL_FROM_LABEL,
  filterReceiving,
  hasOddReceivingAssetId,
  pendingReceivingFirst,
  receivingDetailOf,
  UNKNOWN_BUCKET,
  unitsOf,
  type ReceivingDetail,
  type ReceivingLive,
  type ReceivingView,
} from '@/lib/receivingDetail';
import { buildDupCandidates, dupCandidatesCapped, type DupGroup } from '@/lib/receivingDuplicate';
import { expandParsedGroup, type ParsedReceivingGroup } from '@/lib/receivingParser';
import type { TabReadFailure } from '@/lib/stocktake';
import { CATEGORIES } from '@/lib/types';
import BulkEditModal from './BulkEditModal';
import PasteImportModal from './PasteImportModal';
import PhotoBatchImportModal from './PhotoBatchImportModal';
import PurchaseEntryModal from './PurchaseEntryModal';
import ReceivingCategoryCards from './ReceivingCategoryCards';
import ReceivingCompleteModal, { type CompleteReport, type CompleteUpdate } from './ReceivingCompleteModal';
import ReceivingDetailChips from './ReceivingDetailChips';
import ReceivingDupDialog, { type DupAnswer } from './ReceivingDupDialog';
import ReceivingFilters from './ReceivingFilters';
import ReceivingInOutBox from './ReceivingInOutBox';
import ReceivingModal from './ReceivingModal';
import ReceivingReportModal from './ReceivingReportModal';
import ReceivingReportsPanel, { type ReceivingReportsStatus } from './ReceivingReportsPanel';
import ReceivingStats from './ReceivingStats';
import ReceivingTable from './ReceivingTable';
import { describeSendResult, discardReceivingPhotoFolder } from './useReceivingPhotos';

const EMPTY_LOCATIONS: string[] = [];

/**
 * 여러 건을 한꺼번에 처리할 때 하나씩 순서대로 기다리면(특히 구글시트 API 호출이 끼면) 너무
 * 느려서, limit개씩 동시에 돌립니다. 개별 호출이 실패/타임아웃나도 catch로 감싸서 나머지
 * 항목 처리가 끊기지 않게 합니다(기존엔 for..await라 하나가 오래 걸리면 전체가 멈췄음).
 */
async function runWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const MAX_LIVE_IDS = 2000;

/** 입고대기 중복 조회가 실패했을 때 — 등록은 막지 않고(설계 §8 S6) 등록 알림 뒤에 덧붙이는 안내 */
const DUP_CHECK_FAILED =
  '입고대기에 같은 모델이 있는지는 확인하지 못했어요 — 입고 대장 목록에서 겹치는 줄이 없는지 한 번 봐 주세요.';

/** 서로 다른 기기가 너무 많아 앞쪽만 물어봤을 때 — 등록은 막지 않고 덧붙이는 안내 */
const DUP_CHECK_PARTIAL =
  '한 번에 넣는 기기가 아주 많아 앞쪽만 확인했어요 — 입고 대장 목록에서 겹치는 줄이 없는지 한 번 봐 주세요.';

/** completeReceivingWithDetails 결과 — warnings(주황 안내)·created(IT재고에 새 줄을 만들었을 때 탭·줄 번호) */
type DetailResult =
  | { ok: true; warnings?: string[]; created?: { category: string; rowNumber: number | null } }
  | { ok: false; error: string };

/** 구분 계산 — 노트북·데스크탑만(시트 A 수식 사본, lib/inventory/gubunRule.ts) */
const gubunOf = (cat: '노트북' | '데스크탑', label: string) => gubunFromLabel(cat, label);

type InventoryState = { live: ReceivingLive | undefined; locations: string[]; failed: TabReadFailure[] };

function wantedAssetIds(entries: readonly ReceivingEntry[]): string[] {
  const ids = new Set<string>();
  for (const e of entries) {
    const id = e.assetId.trim();
    if (id) ids.add(id);
    if (ids.size >= MAX_LIVE_IDS) break;
  }
  return Array.from(ids);
}

export default function ReceivingPage({
  entries,
  totalCount,
}: {
  entries: ReceivingEntry[];
  /** 입고 대장 전체 줄 수(entries 는 서버가 1000줄까지만 읽음) */
  totalCount: number;
}) {
  // IT재고(위치 목록·구분 채우기) — 화면이 열릴 때 1번 + 🔄·다시 읽기 때만. 입고 대장이 바뀌어도(액션 뒤 page 다시 그림) 다시 안 부름(I3).
  const [inventory, setInventory] = useState<InventoryState>({ live: undefined, locations: EMPTY_LOCATIONS, failed: [] });
  const locations = inventory.locations;
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const inventoryStarted = useRef(false);
  const [filters, setFilters] = useState(EMPTY_RECEIVING_FILTERS);
  const [categories, setCategories] = useState<string[]>([]);
  const [details, setDetails] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [editing, setEditing] = useState<ReceivingEntry | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [completeTargets, setCompleteTargets] = useState<ReceivingEntry[]>([]);
  const [toast, setToast] = useState({ msg: '', show: false, warn: false });
  const [pending, startTransition] = useTransition();
  /** 입고대기 중복 확인을 묻는 중(조회 + 확인 창) — 같은 등록이 두 번 가지 않게 단추를 잠금 */
  const [checking, setChecking] = useState(false);
  // 입고 보고(카톡) 목록 — 화면 열 때 1번 + 보낸·다시 보낸·확인한 뒤만(자동 새로 고침 없음)
  const [reports, setReports] = useState<{ status: ReceivingReportsStatus; items: ReceivingReportListItem[]; errorText: string }>({
    status: 'loading',
    items: [],
    errorText: '',
  });
  const [reportModal, setReportModal] = useState<{ entries: ReceivingEntry[]; skippedNote: string } | null>(null);
  // 입고대기 중복 확인 창 — [저장]을 누를 때 한 번만 조회(폴링 없음). 답은 약속(promise)으로 기다림
  const [dupReq, setDupReq] = useState<{
    mode: 'single' | 'batch';
    groups: DupGroup[];
    totalInputs: number;
    truncated: boolean;
    resolve: (answer: DupAnswer) => void;
  } | null>(null);

  function showToast(msg: string, warn = false) {
    setToast({ msg, show: true, warn });
  }

  function closeToast() {
    setToast((t) => ({ ...t, show: false }));
  }

  const reloadReports = useCallback(async () => {
    try {
      const res = await listReceivingReports();
      if (res.ok) setReports({ status: 'ready', items: res.items, errorText: '' });
      else if (res.missingTable) setReports({ status: 'missingTable', items: [], errorText: '' });
      else setReports((p) => ({ ...p, status: 'error', errorText: res.error }));
    } catch {
      setReports((p) => ({ ...p, status: 'error', errorText: '연결이 끊겨 입고 보고 목록을 못 읽었어요.' }));
    }
  }, []);

  useEffect(() => {
    void reloadReports();
  }, [reloadReports]);

  const reloadInventory = useCallback(async () => {
    try {
      const res = await loadReceivingInventory(wantedAssetIds(entriesRef.current));
      if (res.ok) setInventory({ live: res.live, locations: res.locations, failed: res.failed });
      else setInventory((p) => ({ ...p, failed: failAllTabs(null, res.error) }));
    } catch {
      setInventory((p) => ({ ...p, failed: failAllTabs(null, '연결이 끊겨 IT재고를 못 읽었어요') }));
    }
  }, []);

  useEffect(() => {
    if (inventoryStarted.current) return;
    inventoryStarted.current = true;
    void reloadInventory();
  }, [reloadInventory]);

  const reportedIds = useMemo(() => new Set(reports.items.flatMap((r) => r.receivingIds)), [reports.items]);

  // 줄마다 세부구분(K3) — IT재고 값이 도착하면 다시 계산(화면 안에서만, 시트는 안 부름)
  const detailById = useMemo(() => {
    const out: Record<string, ReceivingDetail> = {};
    for (const e of entries) out[e.id] = receivingDetailOf(e, inventory.live, gubunOf);
    return out;
  }, [entries, inventory.live]);
  const detailOf = useCallback((e: ReceivingEntry) => detailById[e.id], [detailById]);
  // 2026-12-30 사용자 "자산번호 영문1글자숫자4개 아닌 … 대기중에서 지워" — 보기만 거르고, 지우기는 기존 [선택 삭제]
  const [oddOnly, setOddOnly] = useState(false);
  const tableDetailById = useMemo(() => {
    const out: Record<string, { bucket: string; from: string }> = {};
    for (const [id, d] of Object.entries(detailById)) out[id] = { bucket: d.bucket, from: DETAIL_FROM_LABEL[d.from] };
    return out;
  }, [detailById]);

  const view: ReceivingView = useMemo(
    () => ({ kind: filters.kind, status: filters.status, categories, details, term: searchTerm, oddAsset: oddOnly }),
    [filters.kind, filters.status, categories, details, searchTerm, oddOnly],
  );
  // 입고대기인데 자산번호 꼴이 이상한 줄 — 다른 거르기와 상관없이 전체에서 셈(몇 건인지 알아야 하니까)
  const oddCount = useMemo(() => entries.filter(hasOddReceivingAssetId).length, [entries]);
  // 거른 뒤 **아직 입고 안 된 줄(입고대기)을 맨 위로** — 사용자 2026-12-17.
  // 같은 상태끼리 차례는 서버가 준 등록 최신순 그대로입니다(pendingReceivingFirst 가 안정 정렬).
  const visible = useMemo(() => pendingReceivingFirst(filterReceiving(entries, view, detailOf)), [entries, view, detailOf]);

  // K1 품목 카드 — 다른 필터는 그대로 두고 품목만 바꿨을 때 대수(기타주변기기는 수량 합)
  const categoryCards = useMemo(
    () => CATEGORIES.map((category) => ({ category, units: countReceivingExcluding(entries, view, detailOf, 'categories', category) })),
    [entries, view, detailOf],
  );

  // K2 세부 칩 — 품목이 하나일 때만. 대수 많은 순, (미상) 은 맨 끝
  const detailChips = useMemo(() => {
    if (categories.length !== 1) return [];
    const cat = categories[0];
    const buckets = new Set<string>();
    for (const e of entries) if (e.category === cat) buckets.add(detailById[e.id]?.bucket ?? UNKNOWN_BUCKET);
    return Array.from(buckets)
      .map((bucket) => ({ bucket, units: countReceivingExcluding(entries, view, detailOf, 'details', bucket) }))
      .sort((a, b) => {
        if ((a.bucket === UNKNOWN_BUCKET) !== (b.bucket === UNKNOWN_BUCKET)) return a.bucket === UNKNOWN_BUCKET ? 1 : -1;
        return b.units - a.units || a.bucket.localeCompare(b.bucket, 'ko');
      });
  }, [categories, entries, detailById, view, detailOf]);

  // 같이 등록한 묶음(2026-12-17) — 줄 수는 **거른 목록(visible)이 아니라 전체 entries** 로 셈(거르기를 걸어도 단추가 사라지지 않게).
  // 서버 질의 0번 — 화면이 이미 들고 있는 줄로만 셉니다.
  const batchSizes = useMemo(() => countBatchSizes(entries), [entries]);

  // K4 표 위 합계 — 보이는 줄 수 + 상태별 대수
  const statusUnits = useMemo(() => {
    const units: Record<string, number> = {};
    for (const e of visible) units[e.status] = (units[e.status] ?? 0) + unitsOf(e);
    return units;
  }, [visible]);

  function toggleCategory(category: string) {
    setCategories((prev) => (prev.includes(category) ? prev.filter((c) => c !== category) : [...prev, category]));
    setDetails([]); // 품목을 바꾸면 세부는 비움(K6)
  }

  function clearCategories() {
    setCategories([]);
    setDetails([]);
  }

  function toggleDetail(bucket: string) {
    setDetails((prev) => (prev.includes(bucket) ? prev.filter((b) => b !== bucket) : [...prev, bucket]));
  }

  /**
   * 새 줄을 만들기 **직전**에 "입고대기에 같은 기기가 있나" 한 번 묻습니다(설계 2026-12-17-receiving-duplicate-check).
   *  - 걸린 것이 없으면 그냥 'proceed' — 예전과 똑같이 바로 등록(창도 안 뜨고 느려지지도 않음)
   *  - **조회가 실패하면 등록을 막지 않습니다**(S6) — 주황 안내만 띄우고 'proceed'
   *  - 걸리면 확인 창을 띄우고 사람이 고른 답을 그대로 돌려줍니다(서버에 아무것도 안 씀)
   */
  async function checkDuplicates(inputs: ReceivingInput[], mode: 'single' | 'batch'): Promise<DupAnswer> {
    const candidates = buildDupCandidates(inputs);
    // 서로 다른 기기가 상한을 넘으면 뒤쪽은 못 물어봄 → 걸린 게 없어도 사람에게 알림
    const capped = dupCandidatesCapped(inputs);
    if (candidates.length === 0) return capped ? { action: 'proceed', warn: DUP_CHECK_PARTIAL } : { action: 'proceed' };
    let found: Awaited<ReturnType<typeof findPendingDuplicates>>;
    try {
      found = await findPendingDuplicates(candidates);
    } catch {
      return { action: 'proceed', warn: DUP_CHECK_FAILED };
    }
    if (!found.ok) return { action: 'proceed', warn: DUP_CHECK_FAILED };
    if (found.groups.length === 0) return capped ? { action: 'proceed', warn: DUP_CHECK_PARTIAL } : { action: 'proceed' };
    const groups = found.groups;
    const truncated = found.truncated || capped;
    return new Promise<DupAnswer>((resolve) => setDupReq({ mode, groups, totalInputs: inputs.length, truncated, resolve }));
  }

  /** 확인 창에서 [이 줄을 입고완료 처리] — 그 줄을 서버에서 다시 읽어(그때도 입고대기인 줄만) 기존 입고완료 창을 엶 */
  async function openCompleteForIds(ids: string[]): Promise<void> {
    let res: Awaited<ReturnType<typeof loadReceivingEntriesForComplete>>;
    try {
      res = await loadReceivingEntriesForComplete(ids);
    } catch {
      showToast('연결이 끊겨 입고 줄을 읽지 못했어요 — 목록에서 그 줄의 [입고완료 처리]를 눌러 주세요.', true);
      return;
    }
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    if (res.entries.length === 0) {
      showToast('고른 줄이 그사이 처리됐어요 — 목록을 새로 보고 다시 해 주세요.', true);
      return;
    }
    setModalOpen(false);
    setEditing(null);
    setCompleteTargets(res.entries);
    if (res.skipped > 0) showToast(`그사이 처리된 ${res.skipped}건은 뺐어요.`, true);
  }

  /**
   * 중복 확인을 먼저 하고 'proceed' 일 때만 실제 등록(run)을 시작합니다.
   * 확인·창이 떠 있는 동안은 `checking` 으로 단추를 잠가 같은 등록이 두 번 가지 않게 합니다
   * (등록 자체는 예전 그대로 startTransition 안에서 — 창을 기다리는 동안 transition 을 붙잡지 않음).
   */
  async function createAfterDupCheck(
    inputs: ReceivingInput[],
    mode: 'single' | 'batch',
    run: (warn?: string) => void,
  ): Promise<void> {
    setChecking(true);
    try {
      const answer = await checkDuplicates(inputs, mode);
      if (answer.action === 'complete') {
        await openCompleteForIds(answer.ids);
        return;
      }
      if (answer.action === 'proceed') run(answer.warn);
    } finally {
      setChecking(false);
    }
  }

  /** 등록 알림 글 뒤에 "확인 못 했어요" 안내를 덧붙임(조회 실패 때만) */
  function doneToast(msg: string, warn?: string) {
    showToast(warn ? `${msg} ⚠ ${warn}` : msg, Boolean(warn));
  }

  function handleSave(entry: ReceivingInput, quantity: number) {
    const target = editing;
    const save = (warn?: string) =>
      startTransition(async () => {
        const result = target ? await updateReceiving(target.id, entry) : await createReceiving(entry, quantity);
        if (!result.ok) {
          showToast(result.error);
          return;
        }
        setModalOpen(false);
        setEditing(null);
        const isConsumable = entry.category === '기타주변기기';
        doneToast(
          target
            ? '수정했어요.'
            : isConsumable
              ? '등록했어요.'
              : quantity > 1
                ? `${quantity}건 등록했어요.`
                : '등록했어요.',
          warn,
        );
      });
    // 고치기는 새 줄이 안 생기므로 중복 확인을 하지 않음(예전 그대로)
    if (target) {
      save();
      return;
    }
    const count = entry.category === '기타주변기기' ? 1 : Math.min(Math.max(Math.trunc(quantity) || 1, 1), 50);
    void createAfterDupCheck(Array.from({ length: count }, () => entry), 'single', save);
  }

  function handleDelete(id: string) {
    if (!confirm('이 입고 건을 삭제할까요?')) return;
    startTransition(async () => {
      const result = await deleteReceiving(id);
      showToast(result.ok ? '삭제했어요.' : result.error);
    });
  }

  function handlePasteImport(groups: ParsedReceivingGroup[]) {
    const entries: ReceivingInput[] = groups.flatMap(expandParsedGroup);
    // 여러 줄은 한 줄이라도 걸리면 **아무것도 등록하지 않고 멈춤**(사용자 답 A4)
    void createAfterDupCheck(entries, 'batch', (warn) =>
      startTransition(async () => {
        const result = await createReceivingBatch(entries);
        if (!result.ok) {
          showToast(result.error);
          return;
        }
        setPasteModalOpen(false);
        doneToast(`${entries.length}건 등록했어요.`, warn);
      }),
    );
  }

  function handlePurchaseEntrySave(entries: ReceivingInput[]) {
    void createAfterDupCheck(entries, 'batch', (warn) =>
      startTransition(async () => {
        const result = await createReceivingBatch(entries);
        if (!result.ok) {
          showToast(result.error);
          return;
        }
        setPurchaseModalOpen(false);
        doneToast(`${entries.length}건 등록했어요. (구매입고예정으로 자동 생성)`, warn);
      }),
    );
  }

  function handleInlineSave(id: string, entry: ReceivingInput) {
    startTransition(async () => {
      const result = await updateReceiving(id, entry);
      showToast(result.ok ? '수정했어요.' : result.error);
    });
  }

  // 입고완료 처리는 더 이상 confirm()으로 바로 처리하지 않고, 위치/자산번호/시리얼을
  // 채우는 팝업(ReceivingCompleteModal)을 먼저 띄웁니다. 자세한 이유: 1) 이 값들이 아직 안
  // 채워진 건이 많아서 바로 처리하면 "필수값 누락"으로 조용히 실패했었고, 2) confirm()은
  // 카카오톡 인앱 브라우저 등에서 무시될 수 있어 이 앱 전반에서 피하는 패턴입니다.
  function handleComplete(entry: ReceivingEntry) {
    setCompleteTargets([entry]);
  }

  /**
   * `같이 등록한 n건`(2026-12-17 사용자 요청) — 한 전표·한 붙여넣기로 **같이 등록한 줄**(batch_id)을 한 번에 고릅니다.
   * 업체 기준이 아니라 묶음 기준이라, 같은 업체여도 따로 등록했으면 따로입니다.
   * 묶음에는 이미 입고완료·취소된 줄이 섞일 수 있어 **고르는 것은 `입고대기`뿐**(기존 [입고완료 처리] 와 같은 규칙).
   * 고른 뒤 [입고완료 처리]는 사람이 누릅니다 — 여기서는 화면 선택만 바꾸고 서버에 아무것도 안 씁니다.
   */
  function handleSelectBatch(entry: ReceivingEntry) {
    const { total, pendingIds } = pickBatchPending(entries, entry.batchId);
    if (pendingIds.length === 0) {
      showToast(`같이 등록한 ${total}건은 이미 모두 처리됐어요.`, true);
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of pendingIds) next.add(id);
      return next;
    });
    const done = total - pendingIds.length;
    showToast(
      done > 0
        ? `같이 등록한 ${total}건 중 입고대기 ${pendingIds.length}건을 골랐어요 — 이미 처리된 ${done}건은 뺐어요.`
        : `같이 등록한 ${pendingIds.length}건을 골랐어요 — [입고완료 처리]를 눌러 주세요.`,
      done > 0,
    );
  }

  function handleCompleteSubmit(updates: CompleteUpdate[], report: CompleteReport | null) {
    startTransition(async () => {
      const results = await runWithConcurrency(updates, 3, async (u): Promise<DetailResult> => {
        try {
          return await completeReceivingWithDetails(u.id, {
            location: u.location,
            assetId: u.assetId,
            serialNumber: u.serialNumber,
            specLabel: u.specLabel,
            ...(u.fills ? { fills: u.fills } : {}),
          });
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : '처리 중 오류가 났어요(시간 초과일 수 있어요).' };
        }
      });
      let success = 0;
      const failures: string[] = [];
      const successIds: string[] = [];
      const createdIds: string[] = []; // IT재고에 새 줄을 만든 입고 줄 — 시트 자동 계산 칸(구분·업체명 …)을 나중에 한 번에 채울 대상
      const warnings: string[] = [];
      // 실패 줄 이름 — 자산번호가 없으면(기타주변기기 등) 입고 줄 id 대신 순번·모델명(2026-12-11 신고: 토스트에 긴 id 만 보였음)
      const failLabel = (u: CompleteUpdate) => {
        if (u.assetId) return u.assetId;
        const e = completeTargets.find((t) => t.id === u.id);
        if (!e) return u.id;
        const model = e.model.trim() || u.fills?.model || '';
        return `순번 ${e.seq}${model ? ` ${model}` : ''}`;
      };
      updates.forEach((u, i) => {
        const r = results[i];
        if (r.ok) {
          success++;
          successIds.push(u.id);
          if (r.created) createdIds.push(u.id);
          for (const w of r.warnings ?? []) if (!warnings.includes(w)) warnings.push(w);
        } else failures.push(`${failLabel(u)}: ${r.error}`);
      });

      // 새 줄 시트 수식 채우기 — 입고완료 창이 다 끝난 뒤 한 번(줄마다 부르면 시트 쓰기 한도에 닿음). 실패해도 입고완료는 그대로, 주황 안내만
      if (createdIds.length > 0) {
        try {
          const fill = await fillReceivedFormulas(createdIds);
          if (fill.ok) {
            for (const w of fill.warnings) if (!warnings.includes(w)) warnings.push(w);
          } else {
            warnings.push(`IT재고 새 줄의 자동 계산 칸(구분·업체명 등)을 못 채웠어요 — ${fill.error}`);
          }
        } catch {
          warnings.push('IT재고 새 줄의 자동 계산 칸(구분·업체명 등)을 못 채웠어요(연결이 끊겼어요) — 시트에서 위 줄의 수식을 끌어 내려 주세요.');
        }
      }

      // 입고 보고 카톡 — 입고완료에 성공한 줄만 한 보고로(R1). 입고완료 결과는 이미 정해졌으니 보고가 안 돼도 입고완료는 그대로
      let reportText = '';
      let reportWarn = false;
      if (report && successIds.length > 0) {
        try {
          const res = await sendReceivingReport({ id: report.id, receivingIds: successIds, author: report.author, note: report.note });
          const d = describeSendResult(res);
          reportText = d.text;
          reportWarn = d.warn;
        } catch {
          reportText = '카톡 보고가 끊겼어요 — 📨 입고 보고 목록을 새로 열어 확인하고, 없으면 줄을 골라 📨 입고 보고 보내기로 보내 주세요.';
          reportWarn = true;
        }
        void reloadReports();
      } else if (report) {
        void discardReceivingPhotoFolder(report.id); // 입고완료가 하나도 안 됨 — 쓸 곳 없는 사진 폴더 정리
      }

      setCompleteTargets([]);
      clearSelection();
      const base =
        failures.length === 0
          ? `${success}건 입고완료 처리했어요. 재고에 반영됐어요.`
          : `${success}건 처리, ${failures.length}건 실패 — ${failures.slice(0, 2).join(' / ')}`;
      const warnText = warnings.length > 0 ? ` ⚠ ${warnings.slice(0, 3).join(' / ')}${warnings.length > 3 ? ` 외 ${warnings.length - 3}건` : ''}` : '';
      showToast(`${reportText ? `${base} ${reportText}` : base}${warnText}`, failures.length > 0 || reportWarn || warnings.length > 0);
    });
  }

  /** 📨 입고 보고 보내기(R4) — 고른 줄 중 입고완료이고 아직 어느 보고에도 안 든 줄만 */
  function handleOpenReportModal() {
    const picked = selectedEntries;
    if (picked.length === 0) return;
    if (picked.length > 200) {
      showToast('한 번에 200줄까지 골라 주세요.', true);
      return;
    }
    startTransition(async () => {
      try {
        const res = await findUnreportedReceivingIds(picked.map((e) => e.id));
        if (!res.ok) {
          showToast(res.error, true);
          return;
        }
        const ok = new Set(res.eligible);
        const list = picked.filter((e) => ok.has(e.id));
        const notes: string[] = [];
        if (res.skipped.alreadyReported.length) notes.push(`이미 입고 보고에 든 ${res.skipped.alreadyReported.length}건은 뺐어요.`);
        if (res.skipped.notCompleted.length) notes.push(`입고완료가 아닌 ${res.skipped.notCompleted.length}건은 뺐어요.`);
        if (res.skipped.notFound.length) notes.push(`대장에 없는 ${res.skipped.notFound.length}건은 뺐어요.`);
        if (list.length === 0) {
          showToast(`보낼 입고완료 줄이 없어요. ${notes.join(' ')}`.trim(), true);
          return;
        }
        setReportModal({ entries: list, skippedNote: notes.join(' ') });
      } catch {
        showToast('연결이 끊겨 입고 줄을 확인하지 못했어요 — 잠시 뒤 다시 해 주세요.', true);
      }
    });
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelectedIds((prev) => {
      const allSelected = visible.length > 0 && visible.every((e) => prev.has(e.id));
      if (allSelected) return new Set();
      return new Set(visible.map((e) => e.id));
    });
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  const selectedEntries = entries.filter((e) => selectedIds.has(e.id));
  /** 등록 단추를 잠그는 기준 — 저장 중(pending) + 입고대기 중복을 묻는 중(checking) */
  const busy = pending || checking;

  function handleBulkComplete() {
    const targets = selectedEntries.filter((e) => e.status === '입고대기');
    if (targets.length === 0) {
      showToast('선택한 건 중에 입고대기 상태가 없어요.');
      return;
    }
    setCompleteTargets(targets);
  }

  function handleBulkDelete() {
    if (selectedEntries.length === 0) return;
    if (!confirm(`선택한 ${selectedEntries.length}건을 삭제할까요?`)) return;
    startTransition(async () => {
      let success = 0;
      const failures: string[] = [];
      for (const entry of selectedEntries) {
        const result = await deleteReceiving(entry.id);
        if (result.ok) success++;
        else failures.push(`${entry.assetId || entry.model || entry.seq}: ${result.error}`);
      }
      clearSelection();
      if (failures.length === 0) {
        showToast(`${success}건 삭제했어요.`);
      } else {
        showToast(`${success}건 삭제, ${failures.length}건 실패 — ${failures.slice(0, 2).join(' / ')}`);
      }
    });
  }

  function handleBulkEditSave(patch: Partial<ReceivingInput>) {
    if (selectedEntries.length === 0) return;
    startTransition(async () => {
      let success = 0;
      const failures: string[] = [];
      for (const entry of selectedEntries) {
        // batchId(같이 등록한 묶음)는 고치는 값이 아니라 ReceivingInput 에 없음 — 같이 빼냅니다
        const { id, seq, completedAt, batchId, ...base } = entry;
        void id;
        void seq;
        void completedAt;
        void batchId;
        const result = await updateReceiving(entry.id, { ...base, ...patch });
        if (result.ok) success++;
        else failures.push(`${entry.assetId || entry.model || entry.seq}: ${result.error}`);
      }
      setBulkEditOpen(false);
      clearSelection();
      if (failures.length === 0) {
        showToast(`${success}건 일괄 수정했어요.`);
      } else {
        showToast(`${success}건 수정, ${failures.length}건 실패 — ${failures.slice(0, 2).join(' / ')}`);
      }
    });
  }

  return (
    <div className="app">
      <div className="topbar" style={{ marginBottom: '14px' }}>
        <div className="meta" style={{ fontSize: '12.5px', color: 'var(--ink-500)' }}>
          총 {entries.length}건
        </div>
        <div className="actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setPasteModalOpen(true)}>
            📋 붙여넣기로 등록
          </button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setPhotoModalOpen(true)}>
            📷 사진으로 일괄 등록
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => {
              setEditing(null);
              setModalOpen(true);
            }}
          >
            ＋ 입고 등록
          </button>
        </div>
      </div>

      <InventoryReadWarning
        failed={inventory.failed}
        consequence="입고 창의 위치 고르기 목록·세부 구분이 모자랄 수 있어요(위치는 직접 적어도 돼요)."
        onRetry={reloadInventory}
      />

      {totalCount > entries.length && (
        <div className="ct-band warn" role="status">
          최근 {entries.length}건만 보여요(전체 {totalCount}건) — 아래 카드·칩 숫자는 이 {entries.length}건 기준이에요. 📊 통계는 기간 안 전부 셈.
        </div>
      )}

      <ReceivingStats
        entries={entries}
        statusFilter={filters.status}
        onSelectStatus={(value) => setFilters((prev) => ({ ...prev, status: value }))}
      />

      {oddCount > 0 && (
        <div className="ct-band warn" role="status">
          <span>
            입고대기 중 <strong>자산번호 꼴이 이상한 줄 {oddCount}건</strong> 이 있어요 — <code>A0001</code> 처럼 영문 1글자 + 숫자 4개가
            아닌 값이에요(보기 <code>AUTO-261021-A7M1</code>). 번호가 <strong>비어 있는 줄은 안 세요</strong>(나중에 붙여도 되는 정상
            줄이에요).
            {oddOnly && ' 체크해서 아래 [선택 삭제] 로 지우세요 — 되돌릴 수 없어요.'}
          </span>
          <button type="button" className="btn btn-ghost" onClick={() => setOddOnly((v) => !v)}>
            {oddOnly ? '전체 보기' : '그 줄만 보기'}
          </button>
        </div>
      )}

      <ReceivingCategoryCards cards={categoryCards} selected={categories} onToggle={toggleCategory} onClear={clearCategories} />

      {categories.length === 1 && (
        <ReceivingDetailChips
          category={categories[0]}
          chips={detailChips}
          selected={details}
          onToggle={toggleDetail}
          onClear={() => setDetails([])}
        />
      )}

      <ReceivingFilters
        filters={filters}
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        onKindChange={(value) => setFilters((prev) => ({ ...prev, kind: value }))}
        onOpenPurchaseEntry={() => setPurchaseModalOpen(true)}
      />

      <ReceivingInOutBox />

      {selectedIds.size > 0 && (
        <div className="panel" style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
          <span style={{ fontSize: '13px', fontWeight: 700 }}>{selectedIds.size}건 선택됨</span>
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={handleBulkComplete}>
            입고완료 처리
          </button>
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={handleOpenReportModal}>
            📨 입고 보고 보내기
          </button>
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => setBulkEditOpen(true)}>
            일괄 수정
          </button>
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={handleBulkDelete}>
            선택 삭제
          </button>
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={clearSelection}>
            선택 해제
          </button>
        </div>
      )}

      <ReceivingReportsPanel
        items={reports.items}
        status={reports.status}
        errorText={reports.errorText}
        onReload={() => void reloadReports()}
        onToast={showToast}
      />

      <div className="rcv-sumline" style={{ fontSize: '12.5px', color: 'var(--ink-500)', margin: '0 0 8px' }}>
        표시 <strong>{visible.length}건</strong> · 입고완료 {statusUnits['입고완료'] ?? 0}대 · 입고대기 {statusUnits['입고대기'] ?? 0}대 · 취소{' '}
        {statusUnits['취소'] ?? 0}대
      </div>

      <ReceivingTable
        detailById={tableDetailById}
        reportedIds={reportedIds}
        batchSizes={batchSizes}
        onSelectBatch={handleSelectBatch}
        entries={visible}
        disabled={pending}
        selectedIds={selectedIds}
        onToggleSelect={toggleSelect}
        onToggleSelectAll={toggleSelectAll}
        onInlineSave={handleInlineSave}
        onEdit={(entry) => {
          setEditing(entry);
          setModalOpen(true);
        }}
        onDelete={handleDelete}
        onComplete={handleComplete}
      />

      <BulkEditModal
        open={bulkEditOpen}
        pending={pending}
        count={selectedIds.size}
        locations={locations}
        onClose={() => setBulkEditOpen(false)}
        onSave={handleBulkEditSave}
      />

      <ReceivingModal
        open={modalOpen}
        editing={editing}
        pending={busy}
        locations={locations}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
        onSave={handleSave}
      />

      <PasteImportModal
        open={pasteModalOpen}
        pending={busy}
        onClose={() => setPasteModalOpen(false)}
        onImport={handlePasteImport}
      />

      <PurchaseEntryModal
        open={purchaseModalOpen}
        pending={busy}
        onClose={() => setPurchaseModalOpen(false)}
        onSave={handlePurchaseEntrySave}
      />

      <PhotoBatchImportModal
        open={photoModalOpen}
        locations={locations}
        onClose={() => setPhotoModalOpen(false)}
        onDone={showToast}
        onReportChanged={() => void reloadReports()}
      />

      <ReceivingCompleteModal
        open={completeTargets.length > 0}
        entries={completeTargets}
        locations={locations}
        pending={pending}
        onClose={() => setCompleteTargets([])}
        onSubmit={handleCompleteSubmit}
      />

      {dupReq && (
        <ReceivingDupDialog
          mode={dupReq.mode}
          groups={dupReq.groups}
          totalInputs={dupReq.totalInputs}
          truncated={dupReq.truncated}
          onDone={(answer) => {
            // 창을 먼저 닫고 답을 넘김(등록 뒤 revalidatePath 로 목록이 다시 그려질 때 창이 깜빡이지 않게)
            setDupReq(null);
            dupReq.resolve(answer);
          }}
        />
      )}

      <ReceivingReportModal
        open={reportModal !== null}
        entries={reportModal?.entries ?? []}
        skippedNote={reportModal?.skippedNote ?? ''}
        onClose={() => setReportModal(null)}
        onDone={(msg, warn) => {
          showToast(msg, warn);
          void reloadReports();
        }}
      />

      <div className={`toast${toast.show ? ' show' : ''}${toast.warn ? ' toast-warn' : ''}`} role={toast.warn ? 'alert' : undefined}>
        <span>{toast.msg}</span>
        <button type="button" className="toast-close" onClick={closeToast} aria-label="닫기">
          ×
        </button>
      </div>
    </div>
  );
}
