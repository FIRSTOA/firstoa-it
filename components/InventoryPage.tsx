'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  createAsset,
  deleteAsset,
  requestRepair,
  resetToSeed,
  updateAsset,
} from '@/app/actions';
import { bulkEditAssets } from '@/app/inventoryBulkEditActions';
import {
  cancelReservation,
  cancelReservations,
  reserveAssets,
  setReserveDue,
  setReserveDues,
  type ReserveBatchResult,
} from '@/app/inventoryReserveActions';
import {
  BULK_EDIT_MAX,
  BULK_EDIT_MAX_MOBILE,
  bulkEditConfirmText,
  bulkEditResultText,
  bulkEditView,
  type BulkEditValues,
} from '@/lib/inventory/bulkEdit';
import { RESERVE_IT_BATCH_MAX } from '@/lib/stockReserve/types';
import {
  batchKeyOf,
  batchLabelOf,
  countReserveBatches,
  pickReserveBatch,
  RESERVE_DUE_BATCH_MAX,
  type ReserveBatchLabel,
} from '@/lib/stockReserve/reserveBatch';
import type { DataSource } from '@/lib/dataSource';
import {
  filterAssets,
  INTERNAL_STOCK_STATUSES,
  INVENTORY_DEFAULT_FILTERS,
  toggleInternalStock,
  toggleMultiValue,
} from '@/lib/filters';
import { dupAssetKeySet, noIdDupKeySet } from '@/lib/inventory/assetIdDup';
import { countStaleRepair, RENTED_STATUS, REPAIR_STALE_DAYS } from '@/lib/inventory/repairPendingRules';
import type { InquiryResult } from '@/lib/inventoryInquiry';
import type { StocktakeConfirmation } from '@/lib/stocktake';
import { useFilterState } from '@/lib/useFilterState';
import type { Asset, ReserveDueMark } from '@/lib/types';
import ActiveFilters from './ActiveFilters';
import AssetDetailModal from './AssetDetailModal';
import AssetModal from './AssetModal';
import CategoryCards from './CategoryCards';
import ExcelActions from './ExcelActions';
import FilterPanel from './FilterPanel';
import InventoryTable from './InventoryTable';
import PrintLabelsArea from './PrintLabelsArea';
import SpecBreakdownPanels from './SpecBreakdownPanels';
import SpreadsheetLinkButton from './SpreadsheetLinkButton';
import StatsRow from './StatsRow';
import StockForecastBox from './StockForecastBox';
import StockInquiryModal from './StockInquiryModal';
import BulkEditDialog from './inventory/BulkEditDialog';
import DupAssetWarn from './inventory/DupAssetWarn';
import ScreenInchFix from './inventory/ScreenInchFix';
import ReserveDialog, {
  type ReserveDialogResult,
  type ReserveDialogState,
  type ReserveDialogValues,
} from './inventory/ReserveDialog';

const CPU_COUNT_ORDER = ['I7', 'I5', 'U7', 'U5', '미상'];

const CATEGORY_DASHBOARD_TITLES: Record<string, string> = {
  데스크탑: '데스크탑 현황',
  노트북: '노트북 현황',
  모니터: '모니터 현황',
  빔프로젝트: '빔프로젝터 현황',
  기타주변기기: '기타주변기기 현황',
};

type Props = {
  items: Asset[];
  dataSource: DataSource;
  spreadsheetUrl: string | null;
  stocktakeConfirmations: Record<string, StocktakeConfirmation>;
  initialAssetId: string | null;
  /** 못 읽은 탭(품목) — 출고 예정 상자가 빈 재고를 모자람으로 보이지 않게 */
  failedCategories?: string[];
};

const NO_FAILED: string[] = [];

/** 선택 열쇠 — 품목+자산번호(같은 자산번호가 다른 품목 탭에 있을 수 있음) */
function selectionKeyOf(category: string, assetId: string): string {
  return `${category}-${assetId}`;
}

function selectionKey(item: Asset): string {
  return selectionKeyOf(item.category, item.assetId);
}

/** 묶음 한 줄 — `OO상사 · 2026-12-26` (출고일이 없으면 `출고일 없음`) */
function batchHead(l: ReserveBatchLabel): string {
  return `${l.client} · ${l.due || '출고일 없음'}`;
}

/** 예약자가 둘 이상이면 ` · 예약자 2명 (홍길동 · 김철수)`, 한 명이면 빈 글자 */
function batchReservers(l: ReserveBatchLabel): string {
  return l.reservers.length > 1 ? ` · 예약자 ${l.reservers.length}명 (${l.reservers.join(' · ')})` : '';
}

/** 예약·취소 결과 → 알림 문구(설계 §6-2). verb = '예약' | '취소' */
function reserveResultToast(r: ReserveBatchResult, verb: '예약' | '취소'): { text: string; kind: 'default' | 'warn' | 'error' } {
  if (r.error) return { text: r.error, kind: 'error' };
  const total = r.done + r.unchanged + r.failed.length;
  const ok = r.done + r.unchanged;
  if (r.failed.length === 0) {
    if (r.done === 0 && r.unchanged > 0) {
      const already = verb === '예약' ? '이미 그 이름으로 예약돼 있어요.' : '이미 예약이 없는 기기예요.';
      return { text: ok === 1 ? already : `${ok}건은 ${already}`, kind: 'default' };
    }
    if (verb === '예약') return { text: `${ok}건 예약했어요.`, kind: 'default' };
    return { text: ok === 1 ? '예약을 취소했어요.' : `${ok}건 예약을 취소했어요.`, kind: 'default' };
  }
  if (total === 1 && r.failed.length === 1) return { text: r.failed[0].message, kind: 'error' };
  const first = r.failed.slice(0, 2).map((f) => `${f.assetId}: ${f.message}`).join(' / ');
  const stop = r.stoppedForQuota ? ` · 남은 ${r.notTried}건은 1분 뒤 다시 눌러 주세요` : '';
  return { text: `${r.done + r.unchanged}건 ${verb}, ${r.failed.length}건 못 함 — ${first}${stop}`, kind: 'warn' };
}

/**
 * `items` 는 서버 컴포넌트가 Supabase 에서 읽어 넘겨줍니다.
 * 쓰기 작업은 Server Action → revalidatePath('/') 로 이 prop 이 갱신되므로
 * 목록을 별도 state 로 복제하지 않습니다.
 */
export default function InventoryPage({ items: serverItems, dataSource, spreadsheetUrl, stocktakeConfirmations, initialAssetId, failedCategories = NO_FAILED }: Props) {
  // 주소 없이 메뉴로 들어오면 **내부재고**부터 보여 줍니다(2026-12-17 사용자 "기본화면이 내부재고로").
  // `?asset=`·`?q=`·`?status=` 링크로 들어오면 그 링크를 그대로 따릅니다.
  const { filters, searchTerm, debouncedSearchTerm, setSearchTerm, setFilter, setCategory, clearFilters, resetAll } =
    useFilterState(INVENTORY_DEFAULT_FILTERS);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Asset | null>(null);
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [detailAsset, setDetailAsset] = useState<Asset | null>(null);
  const [printAssets, setPrintAssets] = useState<Asset[] | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<{ msg: string; show: boolean; tone: 'default' | 'warn' | 'error' }>({
    msg: '',
    show: false,
    tone: 'default',
  });
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  // 예약 팝업 창 — 목록 줄·상세 창·일괄·✎ 네 자리가 이 상태 하나를 씀(null = 닫힘)
  const [reserveDialog, setReserveDialog] = useState<ReserveDialogState | null>(null);
  // ✎ 로 방금 고친 업체명·출고일 — 구글시트를 다시 읽지 않고 바로 보이게 덧씌움(서버에서 새 items 가 오면 비움)
  const [dueOverrides, setDueOverrides] = useState<Map<string, ReserveDueMark>>(new Map());
  // ✎ 한 번에 바꾸기 창 — null = 닫힘. 열 때마다 고른 줄을 그대로 담아 두고 값은 비웁니다
  const [bulkEdit, setBulkEdit] = useState<{ items: Asset[] } | null>(null);
  const [bulkValues, setBulkValues] = useState<BulkEditValues>({ location: '', brand: '', historyAppend: '' });
  // 서버가 요청째 거절한 까닭 — 창 안에 보여 줍니다(알림 띠는 창보다 아래라 안 보임)
  const [bulkError, setBulkError] = useState('');
  // 한 번에 바꿀 수 있는 대수 — PC 20 · 핸드폰 10(서버 상한은 늘 BULK_EDIT_MAX). 마운트 뒤에만 재서 하이드레이션이 안 깨지게
  const [bulkMax, setBulkMax] = useState(BULK_EDIT_MAX);
  const [pending, startTransition] = useTransition();
  const [refreshing, startRefresh] = useTransition();
  const router = useRouter();

  const items = useMemo(() => {
    if (dueOverrides.size === 0) return serverItems;
    return serverItems.map((it) => {
      const o = dueOverrides.get(selectionKey(it));
      return o && it.reservedBy ? { ...it, reserveDue: o } : it;
    });
  }, [serverItems, dueOverrides]);
  useEffect(() => setDueOverrides(new Map()), [serverItems]);

  // 핸드폰 폭이면 한 번에 10대까지(잘못 누르면 되돌릴 일이 많아서). 서버는 늘 BULK_EDIT_MAX 로 봅니다
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const apply = () => setBulkMax(mq.matches ? BULK_EDIT_MAX_MOBILE : BULK_EDIT_MAX);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  // 자산번호가 겹친 줄 — 전체 목록으로 한 번만 셈(서버 질의 0). 규칙은 lib/inventory/assetIdDup 한 곳.
  // 번호 대신 글자가 적힌 줄(미확인·없음)도 합침 — 그 기기들은 서버가 수정을 거절함(2026-12-30)
  const dupKeys = useMemo(() => new Set([...dupAssetKeySet(items), ...noIdDupKeySet(items)]), [items]);
  // 같은 업체·출고일로 예약된 대수 — **전체 items** 로 셈(거른 목록 아님 — 거르기를 걸어도 숫자가 안 바뀌게). 서버 질의 0.
  const reserveBatchSizes = useMemo(() => countReserveBatches(items), [items]);

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // warn(주황)·error(빨강)는 저절로 안 닫힘 — × 로 닫음(사용자가 꼭 알아야 하는 시트 경고·충돌)
  function showToast(msg: string, tone: 'default' | 'warn' | 'error' = 'default') {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ msg, show: true, tone });
    if (tone === 'default') {
      toastTimer.current = setTimeout(() => setToast((t) => ({ ...t, show: false })), 1800);
    }
  }

  function failureMessage(result: { error: string; conflict?: { field: string; current: string } }): string {
    return result.conflict
      ? `그 사이 시트에서 바뀌었어요(지금: ${result.conflict.current || '(비어 있음)'}) — 저장 안 했어요. 다시 열어 주세요.`
      : result.error;
  }

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  // 시트를 읽어 온 시각 — items 가 새로 올 때(처음·저장 뒤·🔄 다시 읽기)만 바뀜. 예전엔 30초마다 지금 시각으로 바뀌는 시계라
  // 오래 열어 둔 화면도 방금 읽은 것처럼 보였음(2026-12-09 반출 재고 신고). 하이드레이션이 깨지지 않도록 마운트 후에만 채웁니다.
  useEffect(() => {
    setLastUpdated(
      new Intl.DateTimeFormat('ko-KR', {
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(new Date()),
    );
  }, [serverItems]);

  const visibleItems = useMemo(
    () => filterAssets(items, filters, debouncedSearchTerm),
    [items, filters, debouncedSearchTerm],
  );

  // 수리 보낸 지 30일 넘은 기기 수 — 거르기와 상관없이 **전체** 기준(할 일 안내라 필터에 가려지면 안 됨)
  const staleRepairCount = useMemo(() => countStaleRepair(items), [items]);

  // 자산 수정 창 브랜드 추천 — 지금 IT재고에 있는 브랜드(많은 순, 빈칸·'-' 빼고)
  const knownBrands = useMemo(() => {
    const count = new Map<string, number>();
    for (const a of items) {
      const b = (a.brand ?? '').trim();
      if (b && b !== '-') count.set(b, (count.get(b) ?? 0) + 1);
    }
    return [...count.entries()].sort((x, y) => y[1] - x[1]).map(([b]) => b);
  }, [items]);

  const dashboardTitle = useMemo(() => {
    if (filters.category.length === 0) return '전체 자산';
    if (filters.category.length === 1) {
      return CATEGORY_DASHBOARD_TITLES[filters.category[0]] ?? `${filters.category[0]} 현황`;
    }
    return '선택 품목 현황';
  }, [filters.category]);

  // CPU 집계는 필터와 무관하게 전체 노트북 기준으로 보여줍니다.
  const cpuCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of items) {
      if (item.category === '노트북') counts[item.cpu] = (counts[item.cpu] ?? 0) + 1;
    }
    return CPU_COUNT_ORDER.filter((cpu) => counts[cpu]).map((cpu) => ({ cpu, count: counts[cpu] }));
  }, [items]);

  function handleSave(asset: Asset) {
    const target = editing;
    startTransition(async () => {
      // before = 수정 창을 열 때의 값(target) — 그 사이 시트에서 바뀌었으면 서버가 안 쓰고 conflict 를 돌려줌
      const result = target ? await updateAsset(target.assetId, asset, target) : await createAsset(asset);
      if (!result.ok) {
        if (result.conflict) {
          setModalOpen(false);
          setEditing(null);
        }
        showToast(failureMessage(result), result.conflict ? 'error' : 'default');
        return;
      }
      setModalOpen(false);
      setEditing(null);
      const done = target ? '수정했어요.' : '등록했어요.';
      if (result.warnings && result.warnings.length > 0) {
        showToast(`${done} 다만: ${result.warnings.join(' / ')}`, 'warn');
      } else {
        showToast(done);
      }
    });
  }

  function handleDelete(assetId: string, category: string) {
    if (!confirm(`자산번호 ${assetId}를 삭제할까요?`)) return;
    startTransition(async () => {
      const result = await deleteAsset(assetId, category);
      showToast(result.ok ? '삭제했어요.' : result.error);
    });
  }

  /** 예약 — 바로 걸지 않고 팝업 창을 엶(업체명·예약자·출고예상일). 보내기는 submitReserveDialog */
  function handleReserve(item: Asset) {
    setReserveDialog({ mode: 'reserve', items: [item] });
  }

  /** 예약된 줄의 ✎ — 업체명·출고예상일 고치기(구글시트는 안 건드림) */
  function handleEditReserve(item: Asset) {
    setReserveDialog({ mode: 'edit', items: [item] });
  }

  /** 예약 창의 [예약]·[저장] — 끝나야(성공) 창이 닫힘. 실패가 있으면 창에 남고, 끝난 기기는 창 목록에서 빠져 다시 눌러도 실패한 것만 보냄 */
  function submitReserveDialog(values: ReserveDialogValues): Promise<ReserveDialogResult> {
    const st = reserveDialog;
    if (!st) return Promise.resolve({ done: true });
    return new Promise((resolve) => {
      startTransition(async () => {
        try {
          if (st.mode === 'edit' && st.items.length > 1) {
            // 묶음 고치기 — 줄마다 지금 화면이 본 값(seen)을 보냄. 서버가 20대까지, 그 사이 바뀐 줄만 따로 실패시킴
            const lives = st.items.map((it) => items.find((x) => selectionKey(x) === selectionKey(it)) ?? it);
            const r = await setReserveDues(
              lives.map((live) => ({
                assetId: live.assetId,
                category: live.category,
                seenBy: live.reservedBy ?? '',
                seenReservedOn: live.reservedAt ?? '',
                seenUpdatedAt: live.reserveDue?.seenUpdatedAt ?? '',
              })),
              { client: values.client, due: values.due, by: values.by },
            );
            if (r.marks.length > 0) {
              setDueOverrides((prev) => {
                const next = new Map(prev);
                for (const m of r.marks) next.set(selectionKeyOf(m.category, m.assetId), m.mark);
                return next;
              });
            }
            dropHandled(r.handled); // 끝난 것만 선택에서 뺌
            if (r.error) {
              showToast(r.error, 'error');
              resolve({ done: false, note: r.error });
              return;
            }
            if (r.failed.length === 0) {
              showToast(`${r.done}대의 업체명·출고일을 고쳤어요.`);
              resolve({ done: true });
              return;
            }
            const first = r.failed
              .slice(0, 2)
              .map((f) => `${f.assetId}: ${f.message}`)
              .join(' / ');
            const msg = `${r.done}대 고쳤고 ${r.failed.length}대는 못 했어요 — 못 한 줄만 옛 업체명·출고일로 남아 묶음이 둘로 갈라졌어요. 다시 [저장]을 누르면 못 한 줄만 보내요. ${first}`;
            showToast(msg, 'warn');
            const doneKeys = new Set(r.handled.map((h) => selectionKeyOf(h.category, h.assetId)));
            setReserveDialog({ mode: 'edit', items: st.items.filter((it) => !doneKeys.has(selectionKey(it))) });
            resolve({ done: false, note: msg });
            return;
          }
          if (st.mode === 'edit') {
            // 가장 새 값으로(방금 ✎ 로 고쳤거나 그 사이 바뀐 표식) — 창을 열 때의 사본이 아니라 지금 화면의 줄
            const one = st.items[0];
            const live = items.find((it) => selectionKey(it) === selectionKey(one)) ?? one;
            const r = await setReserveDue({
              assetId: live.assetId,
              category: live.category,
              seenBy: live.reservedBy ?? '',
              seenReservedOn: live.reservedAt ?? '',
              seenUpdatedAt: live.reserveDue?.seenUpdatedAt ?? '',
              client: values.client,
              due: values.due,
              by: values.by,
            });
            if (r.ok) {
              setDueOverrides((prev) => new Map(prev).set(selectionKey(live), r.mark));
              showToast('업체명·출고일을 고쳤어요.');
              resolve({ done: true });
              return;
            }
            const fresh = r.mark;
            if (fresh) setDueOverrides((prev) => new Map(prev).set(selectionKey(live), fresh));
            showToast(r.message, 'error');
            resolve({ done: false, note: r.message });
            return;
          }
          const result = await reserveAssets(
            st.items.map((it) => ({ assetId: it.assetId, category: it.category })),
            values,
          );
          if (result.error) {
            showToast(result.error, 'error'); // 거절된 요청 — 선택·창 그대로
            resolve({ done: false, note: result.error });
            return;
          }
          dropHandled(result.handled); // 끝난 것만 선택에서 빼고 실패·남은 것은 둠
          const m = reserveResultToast(result, '예약');
          if (result.dueLost && result.dueLost > 0) {
            showToast(`${m.text} 다만 업체명·출고일은 아직 못 담았어요(SQL 순서표 64번을 먼저 실행해야 해요).`, 'warn');
          } else {
            showToast(m.text, m.kind);
          }
          if (result.failed.length === 0) {
            resolve({ done: true });
            return;
          }
          const handledKeys = new Set(result.handled.map((h) => selectionKeyOf(h.category, h.assetId)));
          const rest = st.items.filter((it) => !handledKeys.has(selectionKey(it)));
          setReserveDialog({ mode: st.mode, items: rest });
          resolve({ done: false, note: m.text });
        } catch {
          const msg = '저장하지 못했어요 — 화면을 새로 고친 뒤 다시 해 주세요.';
          showToast(msg, 'error');
          resolve({ done: false, note: msg });
        }
      });
    });
  }

  function handleCancelReservation(item: Asset) {
    if (!confirm(`${item.assetId}의 예약을 취소할까요?`)) return;
    startTransition(async () => {
      const result = await cancelReservation({ assetId: item.assetId, category: item.category, expectBy: item.reservedBy ?? '' });
      const m = reserveResultToast(result, '취소');
      showToast(m.text, m.kind);
    });
  }

  function handleRequestRepair(item: Asset) {
    const vendor = prompt(`"${item.assetId}"를 수리 보낼 업체명을 입력해주세요(모르면 빈 칸으로 확인).`);
    if (vendor === null) return; // 취소
    // 임대중 기기는 시트 위치를 안 바꿈(2026-12-17 사용자 답) — 무엇이 달라지는지 그대로 알려 줌
    const keep = item.status === RENTED_STATUS;
    const ask = keep
      ? `"${item.assetId}"를 수리입고예정으로 등록할까요?\n\n이 기기는 임대중이라 재고 위치는 그대로 둡니다 — 임대중과 수리중 두 칸에 같이 보여요.`
      : `"${item.assetId}"를 수리입고예정으로 등록하고 재고 상태를 수리중으로 바꿀까요?`;
    if (!confirm(ask)) return;
    startTransition(async () => {
      const result = await requestRepair(item, vendor);
      if (!result.ok) {
        showToast(failureMessage(result), result.conflict ? 'error' : 'default');
        return;
      }
      const done = keep
        ? '수리 요청으로 등록했어요 — 임대중은 그대로 두고 수리중에도 같이 보여요(입고 대장에서 확인).'
        : '수리 요청으로 등록했어요 — 입고 대장(수리입고예정)에서 확인할 수 있어요.';
      if (result.warnings && result.warnings.length > 0) {
        showToast(`${done} 다만: ${result.warnings.join(' / ')}`, 'warn');
      } else {
        showToast(done);
      }
    });
  }

  // 팝업이 열려 있는 동안 예약/수정 등으로 items가 바뀌면(서버 액션 → revalidatePath)
  // 팝업에 들고 있던 스냅샷도 최신 값으로 맞춰줍니다. 삭제돼서 더 이상 없으면 닫습니다.
  useEffect(() => {
    if (!detailAsset) return;
    const fresh = items.find((it) => selectionKey(it) === selectionKey(detailAsset));
    setDetailAsset(fresh ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  // /rentals·종료거래처의 자산코드 클릭(`/?asset=X8420`)으로 들어왔을 때 그 자산 상세를
  // 자동으로 엽니다. 최초 1회만 — 이후 모달을 직접 닫으면 다시 열리지 않습니다.
  useEffect(() => {
    if (!initialAssetId) return;
    const found = items.find((it) => it.assetId === initialAssetId);
    if (found) setDetailAsset(found);
    else showToast(`자산 ${initialAssetId}을(를) 현재 IT재고 목록에서 찾을 수 없어요.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handlePrint(assets: Asset[]) {
    setPrintAssets(assets);
  }

  function toggleSelect(item: Asset) {
    const key = selectionKey(item);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  /** 지금 보이는 줄만 켜고 끕니다 — 거르기에 가려 안 보이는 선택은 그대로 둡니다(2026-12-17) */
  function toggleSelectAll() {
    setSelectedKeys((prev) => {
      const visible = visibleItems.map(selectionKey);
      const allSelected = visible.length > 0 && visible.every((k) => prev.has(k));
      const next = new Set(prev);
      for (const k of visible) {
        if (allSelected) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  }

  function clearSelection() {
    setSelectedKeys(new Set());
  }

  /**
   * 고른 기기 — **거르기와 상관없이 전체(items)에서** 찾습니다(2026-12-17).
   * 예전엔 visibleItems(지금 화면에 보이는 줄)에서 찾아, 자산번호를 하나씩 검색해 체크하면
   * 마지막 검색 결과만 남아 "여러 개를 골랐는데 한 대만 예약됨"이 됐습니다.
   * 같은 자산번호가 시트에 두 줄 있으면 열쇠가 겹치므로 앞 한 줄만 담습니다(같은 기기를 두 번 보내지 않게).
   */
  const selectedItems = useMemo(() => {
    const out: Asset[] = [];
    const seen = new Set<string>();
    for (const it of items) {
      const key = selectionKey(it);
      if (!selectedKeys.has(key) || seen.has(key)) continue;
      seen.add(key);
      out.push(it);
    }
    return out;
  }, [items, selectedKeys]);
  const selectedUnreserved = selectedItems.filter((it) => !it.reservedBy);
  const selectedReserved = selectedItems.filter((it) => (it.reservedBy ?? '').trim() !== '');
  /** 고른 것 가운데 지금 거르기에 가려 안 보이는 수 — 화면 숫자와 실제 처리 수가 달라 보이지 않게 알려 줍니다 */
  const hiddenSelectedCount = useMemo(() => {
    const visible = new Set(visibleItems.map(selectionKey));
    return selectedItems.filter((it) => !visible.has(selectionKey(it))).length;
  }, [selectedItems, visibleItems]);

  /** 끝난 기기만 선택에서 뺍니다 — 실패·시도 못 한 것은 남겨 다시 누를 수 있게 */
  function dropHandled(handled: readonly { assetId: string; category: string }[]) {
    if (handled.length === 0) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const h of handled) next.delete(selectionKeyOf(h.category, h.assetId));
      return next;
    });
  }

  /** 한 번에 보낼 수 있는 만큼만 자르고, 넘치면 먼저 물어봅니다(나머지는 선택에 남음) */
  function askBatch(
    all: Asset[],
    what: '예약' | '예약 취소' | '출고일 고치기' | '한 번에 바꾸기',
    max: number = RESERVE_IT_BATCH_MAX,
  ): Asset[] | null {
    const batch = all.slice(0, max);
    if (all.length === batch.length) return batch;
    const rest = all.length - batch.length;
    const yes = confirm(
      `고른 ${all.length}대 가운데 한 번에 ${max}대까지만 할 수 있어요.\n\n` +
        `앞 ${batch.length}대를 먼저 ${what}할까요? 나머지 ${rest}대는 선택에 남아 있어요.`,
    );
    return yes ? batch : null;
  }

  function handleBulkReserve() {
    if (selectedUnreserved.length === 0) {
      showToast(
        selectedReserved.length > 0
          ? '고른 기기가 모두 이미 예약돼 있어요 — 풀려면 [예약 취소]를 눌러 주세요.'
          : '고른 것 중에 예약할 기기가 없어요.',
      );
      return;
    }
    // 10대 넘으면 **창보다 먼저** 물어봄(창 안에서 '10대만'이라고 적어 두면 나머지가 조용히 빠지므로)
    const batch = askBatch(selectedUnreserved, '예약');
    if (!batch) return;
    setReserveDialog({ mode: 'bulk', items: batch });
  }

  function handleBulkCancelReservation() {
    if (selectedReserved.length === 0) {
      showToast('고른 것 중에 예약된 기기가 없어요.');
      return;
    }
    const batch = askBatch(selectedReserved, '예약 취소');
    if (!batch) return;
    // 확인 창 글 — 보낼 것이 모두 한 묶음이면 업체명·출고일·대수(+예약자가 여럿이면 그것)를 보여 줌(D15)
    const keys = new Set(batch.map((it) => batchKeyOf(it)));
    const oneKey = keys.size === 1 ? [...keys][0] : '';
    const sentence = oneKey
      ? (() => {
          const l = batchLabelOf(batch);
          return `${batchHead(l)} · ${batch.length}대의 예약을 취소할까요?${batchReservers(l)}`;
        })()
      : `고른 ${batch.length}대의 예약을 취소할까요?`;
    if (batch.length === selectedReserved.length && !confirm(sentence)) return;
    startTransition(async () => {
      const result = await cancelReservations(
        batch.map((it) => ({ assetId: it.assetId, category: it.category, expectBy: it.reservedBy ?? '' })),
      );
      if (result.error) {
        showToast(result.error, 'error');
        return;
      }
      dropHandled(result.handled);
      const m = reserveResultToast(result, '취소');
      showToast(m.text, m.kind);
    });
  }

  /** 선택 막대 `✎ 출고일 바꾸기 n대` — 기존 예약 창을 묶음 모드로 엶(20대까지, 넘으면 앞 20대 먼저 물음) */
  function handleBulkEditDue() {
    if (selectedReserved.length === 0 || selectedUnreserved.length > 0) {
      showToast('예약된 기기만 골라야 출고일을 바꿀 수 있어요.');
      return;
    }
    const batch = askBatch(selectedReserved, '출고일 고치기', RESERVE_DUE_BATCH_MAX);
    if (!batch) return;
    setReserveDialog({ mode: 'edit', items: batch });
  }

  /**
   * 선택 막대 `✎ 한 번에 바꾸기 n대` — 고른 기기의 위치·제조사를 같은 값으로 바꾸고 비고 뒤에 한 줄 덧붙입니다.
   * 대수가 넘치면 **창보다 먼저** 물어봅니다(창 안에 "n대만"이라고 적어 두면 나머지가 조용히 빠지므로).
   */
  function handleBulkEdit() {
    if (selectedItems.length === 0) {
      showToast('고른 기기가 없어요.');
      return;
    }
    const batch = askBatch(selectedItems, '한 번에 바꾸기', bulkMax);
    if (!batch) return;
    setBulkValues({ location: '', brand: '', historyAppend: '' });
    setBulkError('');
    setBulkEdit({ items: batch });
  }

  /** 창이 보여 줄 "막는 까닭·미리 알림" — 화면·서버가 같은 순수 함수를 봅니다(서버 질의 0) */
  const bulkView = useMemo(
    () => bulkEditView(bulkEdit?.items ?? [], bulkValues, bulkMax, dupKeys),
    [bulkEdit, bulkValues, bulkMax, dupKeys],
  );

  function submitBulkEdit() {
    // 막는 까닭은 창 안(problem)에 이미 보이므로 알림 띠를 따로 띄우지 않습니다(띠가 창보다 아래라 안 보임)
    if (!bulkEdit || bulkView.problem || !bulkView.patch) return;
    if (!confirm(bulkEditConfirmText(bulkEdit.items, bulkView.patch, dupKeys))) return;
    const batch = bulkEdit.items;
    setBulkError('');
    startTransition(async () => {
      const result = await bulkEditAssets(batch, bulkValues);
      if (result.error) {
        setBulkError(result.error); // 요청째 거절 — 창은 열어 둡니다(값을 고쳐 다시)
        return;
      }
      dropHandled(result.handled); // 끝난 것만 선택에서 빼고 실패·안 한 것은 둠
      setBulkEdit(null);
      const m = bulkEditResultText(result);
      showToast(m.text, m.kind);
    });
  }

  /** 줄의 `같은 업체·출고일 n대` 칩 — 선택에 더하기만(서버 호출 0, 바로 취소하지 않음) + 무엇이 골라졌는지 알림 */
  function handleSelectReserveBatch(item: Asset) {
    const key = batchKeyOf(item);
    if (!key) return;
    const batch = pickReserveBatch(items, key);
    if (batch.length === 0) return;
    const l = batchLabelOf(batch);
    const alreadyAll = batch.every((it) => selectedKeys.has(selectionKey(it)));
    if (alreadyAll) {
      showToast(`이미 ${batch.length}대를 다 골랐어요.`);
      return;
    }
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const it of batch) next.add(selectionKey(it));
      return next;
    });
    const dueText = l.due ? `${l.due} 로` : '출고일 없음 으로';
    // 예약자가 여럿이면 저절로 안 닫는 주황 알림(꼭 읽게)
    showToast(
      `${l.client} · ${dueText} 예약된 ${batch.length}대를 골랐어요${batchReservers(l)}`,
      l.reservers.length > 1 ? 'warn' : 'default',
    );
  }

  /** 고른 것이 모두 한 묶음이면 그 글 재료(선택 막대 회색 한 줄) — 섞였으면 null */
  const selectedBatchLabel = useMemo<ReserveBatchLabel | null>(() => {
    if (selectedItems.length === 0) return null;
    const first = batchKeyOf(selectedItems[0]);
    if (!first) return null;
    for (const it of selectedItems) if (batchKeyOf(it) !== first) return null;
    return batchLabelOf(selectedItems);
  }, [selectedItems]);

  /**
   * 목록 줄의 `예약` 칩 — **그 줄을 체크해 뒀으면 체크한 것 전부**, 아니면 그 한 대만(2026-12-17 사용자 요청
   * "그냥 여러개 선택해서 예약 누르면 일괄예약으로 되게"). 체크 안 한 줄을 누르면 예전 그대로 한 대만이라
   * 체크해 둔 것이 엉뚱하게 같이 예약되지 않습니다.
   */
  function handleReserveFromRow(item: Asset) {
    if (selectedKeys.has(selectionKey(item)) && selectedUnreserved.length > 1) {
      handleBulkReserve();
      return;
    }
    handleReserve(item);
  }

  /** 목록 줄의 `취소` 칩 — 예약 걸기와 같은 규칙(체크해 둔 줄이면 체크한 것 전부) */
  function handleCancelFromRow(item: Asset) {
    if (selectedKeys.has(selectionKey(item)) && selectedReserved.length > 1) {
      handleBulkCancelReservation();
      return;
    }
    handleCancelReservation(item);
  }

  function handleApplyInquiryFilter(result: InquiryResult) {
    setCategory(result.category ? [result.category] : []);
    setFilter('status', [...INTERNAL_STOCK_STATUSES]); // 재고 문의는 내부재고(상품화준비중+상품화완료)만 봐야 함
    setFilter('gubunCode', result.gubunCode ? [result.gubunCode] : []);
    // gubunCode가 있으면 이미 CPU+사양을 정확히 담고 있어서 cpuType/spec을 따로 더 거는 건
    // 중복이자, 되려 && 조건이 겹쳐 화면에 아무것도 안 뜨는 원인이 될 수 있어 비워둡니다.
    setFilter('cpuType', !result.gubunCode && result.cpuType ? [result.cpuType] : []);
    setFilter('spec', !result.gubunCode && result.spec ? [result.spec] : []);
    setSearchTerm(result.screenInch !== null ? String(result.screenInch) : '');
    setInquiryOpen(false);
  }

  function handleReset() {
    if (!confirm('샘플 데이터로 초기화할까요? 현재 입력한 내용은 사라져요.')) return;
    startTransition(async () => {
      const result = await resetToSeed();
      if (!result.ok) {
        showToast(result.error);
        return;
      }
      resetAll();
      showToast('초기화했어요.');
    });
  }

  return (
    <div className="app">
      <div className="dashboard-title-block">
        <h2>{dashboardTitle}</h2>
        {filters.category.length > 0 && (
          <div className="dashboard-subtitle">{filters.category.join(' · ')}</div>
        )}
      </div>

      <div className="topbar" style={{ marginBottom: '14px' }}>
        <div className="meta" style={{ fontSize: '12.5px', color: 'var(--ink-500)' }}>
          재고 읽은 시각: {lastUpdated ?? '불러오는 중…'} · 표시 {visibleItems.length}건 / 전체{' '}
          {items.length}건
        </div>
        <div className="actions">
          {/* 홈 화면 앱(주소창 없음)에서도 시트를 다시 읽을 수 있게 — 누를 때만 5탭 batchGet 1번(InventoryReadWarning 과 같은 방식) */}
          <button
            type="button"
            className="btn btn-ghost"
            disabled={pending || refreshing}
            onClick={() => startRefresh(() => router.refresh())}
          >
            {refreshing ? '읽는 중…' : '🔄 다시 읽기'}
          </button>
          <SpreadsheetLinkButton url={spreadsheetUrl} />
          <ExcelActions items={items} disabled={pending} onToast={showToast} />
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => setInquiryOpen(true)}>
            📋 재고 문의
          </button>
          {dataSource === 'supabase' && (
            <button type="button" className="btn btn-ghost" onClick={handleReset} disabled={pending}>
              샘플 데이터로 초기화
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={pending}
            onClick={() => {
              setEditing(null);
              setModalOpen(true);
            }}
          >
            ＋ 재고입력
          </button>
        </div>
      </div>

      <StatsRow
        items={items}
        filters={filters}
        searchTerm={debouncedSearchTerm}
        onToggleStatus={(status) => setFilter('status', toggleMultiValue(filters.status, status))}
        onClearStatus={() => setFilter('status', [])}
        onToggleInternalStock={() => setFilter('status', toggleInternalStock(filters.status))}
        onToggleMalicious={() => setFilter('malicious', !filters.malicious)}
        onSelectConsumable={() => showToast('소모품가격표는 별도 화면에서 관리돼요.')}
      />

      {/* 수리 보낸 지 오래된 기기 안내(2026-12-17 사용자 답 ②) — '수리중' 카드 바로 아래라 그 숫자를 설명해요.
          새 CSS 없이 기존 .panel·.chip 만 씁니다. */}
      {staleRepairCount > 0 && (
        <div
          className="panel"
          style={{
            marginBottom: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap',
            background: 'var(--red-50)',
          }}
        >
          <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--red-600)' }}>
            🔧 수리 보낸 지 {REPAIR_STALE_DAYS}일 넘은 기기 {staleRepairCount}대
          </span>
          <span style={{ fontSize: '12.5px', color: 'var(--ink-500)' }}>
            돌아왔으면 입고 대장에서 「입고완료 처리」를 눌러 주세요 — 안 누르면 계속 수리중으로 세어요.
          </span>
          <Link className="chip" href="/receiving">
            입고 대장 열기
          </Link>
        </div>
      )}

      <CategoryCards
        items={items}
        filters={filters}
        searchTerm={debouncedSearchTerm}
        onToggle={(category) => setCategory(toggleMultiValue(filters.category, category))}
      />

      <FilterPanel
        items={items}
        filters={filters}
        searchTerm={searchTerm}
        filterSearchTerm={debouncedSearchTerm}
        onSearchChange={setSearchTerm}
        onSetFilter={setFilter}
        onCategoryChange={setCategory}
      />

      <ActiveFilters
        filters={filters}
        searchTerm={searchTerm}
        onSetFilter={setFilter}
        onCategoryChange={setCategory}
        onSetSearchTerm={setSearchTerm}
        onResetAll={resetAll}
      />

      <div className="count-row">
        <span>노트북</span>
        {cpuCounts.map(({ cpu, count }) => (
          <span key={cpu}>
            {cpu} <b>{count}대</b>
          </span>
        ))}
      </div>

      {/* 출고 예정 빼고 남는 재고(영업이 보는 상자) — 구분코드 패널 바로 위 */}
      <StockForecastBox
        items={items}
        failedCategories={failedCategories}
        filters={filters}
        onSetFilter={(key, value) => setFilter(key, value)}
        onSetScreen={(value) => setFilter('screenGroup', value)}
        onSetCategory={setCategory}
      />

      {/* 세부리스트 바로 위 — 사양그룹별/CPU종류별/세부 구분코드 집계 */}
      {/* 자산번호가 겹친 기기 — 앱이 어느 줄을 고칠지 못 고르는 위험이라 세부 구분보다 위 */}
      <DupAssetWarn
        items={items}
        onPick={(assetId) => {
          // 기본 거르기가 **내부재고**라 임대 중인 겹침 기기가 안 보입니다 — 거르기를 비우고 번호만.
          clearFilters();
          setSearchTerm(assetId);
        }}
      />

      <SpecBreakdownPanels
        items={items}
        filters={filters}
        searchTerm={debouncedSearchTerm}
        onToggle={(dimension, value) => setFilter(dimension, toggleMultiValue(filters[dimension], value))}
      />

      {/* 인치를 모르는 기기 — 급한 일이 아니라 숫자 상자·세부 구분 아래(2026-12-17 사용자 "이건 왜 젤위에 있는거야") */}
      {dataSource === 'sheets' && <ScreenInchFix items={items} />}

      {selectedKeys.size > 0 && (
        <div
          className="panel"
          style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px', flexWrap: 'wrap' }}
        >
          <span style={{ fontSize: '13px', fontWeight: 700 }}>{selectedItems.length}건 선택됨</span>
          {selectedBatchLabel && selectedItems.length >= 2 && (
            <span className="rsv-barline">
              {batchHead(selectedBatchLabel)}
              {batchReservers(selectedBatchLabel)}
            </span>
          )}
          {hiddenSelectedCount > 0 && (
            <span style={{ fontSize: '12px', color: '#6b7280' }}>
              지금 화면에 안 보이는 {hiddenSelectedCount}건도 같이 처리돼요
            </span>
          )}
          <button
            type="button"
            className="btn btn-ghost"
            disabled={pending || selectedUnreserved.length === 0}
            onClick={handleBulkReserve}
          >
            일괄 예약 {selectedUnreserved.length}대
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={pending || selectedReserved.length === 0}
            onClick={handleBulkCancelReservation}
          >
            예약 취소 {selectedReserved.length}대
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={pending || selectedReserved.length === 0 || selectedUnreserved.length > 0}
            title={selectedUnreserved.length > 0 ? '예약된 기기만 골랐을 때 쓸 수 있어요' : '고른 예약의 업체명·출고일을 한 번에 고쳐요'}
            onClick={handleBulkEditDue}
          >
            ✎ 출고일 바꾸기 {selectedReserved.length}대
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={pending || selectedItems.length === 0}
            title={`고른 기기의 위치·제조사를 한 번에 바꾸고, 비고 뒤에 한 줄 덧붙여요(한 번에 ${bulkMax}대)`}
            onClick={handleBulkEdit}
          >
            ✎ 한 번에 바꾸기 {selectedItems.length}대
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => handlePrint(selectedItems)}>
            🖨 선택 인쇄
          </button>
          <button type="button" className="btn btn-ghost" disabled={pending} onClick={clearSelection}>
            선택 해제
          </button>
        </div>
      )}

      <InventoryTable
        items={visibleItems}
        disabled={pending}
        selectedKeys={selectedKeys}
        onToggleSelect={toggleSelect}
        onToggleSelectAll={toggleSelectAll}
        onEdit={(item) => {
          setEditing(item);
          setModalOpen(true);
        }}
        onDelete={handleDelete}
        dupKeys={dupKeys}
        onReserve={handleReserveFromRow}
        onCancelReservation={handleCancelFromRow}
        onEditReserve={handleEditReserve}
        reserveBatchSize={(it) => reserveBatchSizes.get(batchKeyOf(it)) ?? 0}
        onSelectReserveBatch={handleSelectReserveBatch}
        onViewDetail={setDetailAsset}
        onRequestRepair={handleRequestRepair}
        stocktakeConfirmations={stocktakeConfirmations}
        onToast={showToast}
      />

      <AssetDetailModal
        open={detailAsset !== null}
        item={detailAsset}
        pending={pending}
        onClose={() => setDetailAsset(null)}
        onReserve={handleReserve}
        onCancelReservation={handleCancelReservation}
        onEditReserve={handleEditReserve}
        onPrint={handlePrint}
      />

      {reserveDialog && (
        <ReserveDialog state={reserveDialog} onSubmit={submitReserveDialog} onClose={() => setReserveDialog(null)} />
      )}

      {/* 열 때마다 새로 만들어 체크 상태가 남지 않게 */}
      {bulkEdit && (
        <BulkEditDialog
          open
          count={bulkEdit.items.length}
          max={bulkMax}
          values={bulkValues}
          problem={bulkError || bulkView.problem}
          notes={bulkView.notes}
          busy={pending}
          onChange={(v) => {
            setBulkError('');
            setBulkValues(v);
          }}
          onSave={submitBulkEdit}
          onClose={() => setBulkEdit(null)}
        />
      )}

      {printAssets && <PrintLabelsArea items={printAssets} onDone={() => setPrintAssets(null)} />}

      <StockInquiryModal
        open={inquiryOpen}
        items={items}
        onClose={() => setInquiryOpen(false)}
        onApplyFilter={handleApplyInquiryFilter}
      />

      <AssetModal
        open={modalOpen}
        editing={editing}
        pending={pending}
        dataSource={dataSource}
        knownBrands={knownBrands}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
        onSave={handleSave}
      />

      <div
        className={`toast${toast.show ? ' show' : ''}${toast.tone === 'warn' ? ' toast-warn' : ''}${toast.tone === 'error' ? ' toast-error' : ''}`}
        style={toast.tone === 'error' ? { background: 'var(--red-600)' } : undefined}
        role={toast.tone === 'default' ? undefined : 'alert'}
      >
        <span>{toast.msg}</span>
        {toast.tone !== 'default' && (
          <button
            type="button"
            className="toast-close"
            onClick={() => setToast((t) => ({ ...t, show: false }))}
            aria-label="닫기"
          >
            ×
          </button>
        )}
      </div>
    </div>
  );
}
