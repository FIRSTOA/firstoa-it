'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getOverhaulSearchDiff,
  hideOverhaulDevices,
  importOverhaulSheet,
  loadOverhaulBoard,
  placeOverhaulDevices,
  previewOverhaulPaste,
  retryOverhaulMirror,
  saveOverhaulPaste,
  searchOverhaulRecordsAction,
  setOverhaulWorkTime,
  unhideOverhaulDevices,
  voidOverhaulRecord,
} from '@/app/overhaul/actions';
import {
  getOverhaulInboxDiff,
  listOverhaulInbox,
  markOverhaulInboxDone,
  resolveOverhaulInbox,
  takeOverhaulInbox,
  restoreOverhaulInbox,
  voidOverhaulInbox,
} from '@/app/overhaul/inboxActions';
import { parseWorkTime } from '@/lib/overhaulSpec/workTime';
import {
  OVERHAUL_PASTE_DATE_PAST_DAYS,
  OVERHAUL_SHEET_MIRROR,
  OVERHAUL_STOCK_WRITE,
} from '@/lib/overhaulSpec/config';
import type { OverhaulHideKind } from '@/lib/overhaulSpec/hide';
import type { OverhaulHideRow, OverhaulInboxListResult, OverhaulOverrideCode, OverhaulSeenValues } from '@/lib/overhaulSpec/types';
import OverhaulApplyDialog, { type ApplyPhase } from './OverhaulApplyDialog';
import OverhaulHiddenList, { type HiddenRow } from './OverhaulHiddenList';
import OverhaulInboxBox from './OverhaulInboxBox';
import OverhaulPasteBox from './OverhaulPasteBox';
import OverhaulPlaceList, { isStockShelf, type PlaceItem, type PlaceOutcome } from './OverhaulPlaceList';
import OverhaulRecentList, { type RecentDiffResult, type RecentWriteInput } from './OverhaulRecentList';
import OverhaulRowsTable, { OhBadge, blockSavable, specToStockDefault } from './OverhaulRowsTable';
import {
  WORKER_KEY,
  addDaysYmd,
  canHideMode,
  hideRowOf,
  inGroup,
  kstToday,
  stockInfo,
  stockOk,
  type BlockEdit,
  type BoardView,
  type DeviceGroup,
  type DeviceView,
  type PasteBlockView,
  type SaveRow,
} from './ohTypes';

const TABS: { key: DeviceGroup; label: string }[] = [
  { key: 'place', label: '위치 적기' },
  { key: 'specDiff', label: '사양 다름' },
  { key: 'check', label: '확인 필요' },
  { key: 'waiting', label: '오버홀 기다림' },
  { key: 'hidden', label: '숨긴 것' },
  // 2026-12-19 W-D(D17) — 예전엔 칩 줄 밖 접힌 <details> 라 사람도 화면 점검도 못 봤습니다.
  // 읽기만 하는 목록(단추 없음) — 흐린 칩으로 올려 숫자가 늘 보이게 합니다.
  { key: 'rented', label: '참고' },
];

/** 줄 치우기 칸(SQL 순서표 56번 = 오버홀 블록 F)이 아직 없을 때 — 단추 자리 안내 한 줄 */
const HIDE_NO_COLUMN_TEXT = 'SQL 56번 먼저 — 줄 치우기는 Supabase SQL 순서표 56번(오버홀 블록 F)을 실행한 뒤에 쓸 수 있어요. 목록·저장·위치 적기는 그대로 돼요.';

function timeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

/**
 * 오버홀 사양(/overhaul) — 원본 붙여넣기 → 미리보기 → 저장(앱 DB) + 위치 적기 목록 + 시트 옛 기록 들여오기.
 * 설계 docs/tasks/2026-12-10-spec-paste-overhaul.md §5. 열 때 판을 1번 읽고(🔄 로만 다시), 자동 새로 고침 없음.
 * PC = 작업대(붙여넣기 칸 항상 보임) / 핸드폰 = 창고(위치 적기가 먼저, 붙여넣기는 `＋ 원본 붙여넣기` 로 펼침).
 */
export default function OverhaulPage() {
  const today = useMemo(() => kstToday(), []);
  const minDate = useMemo(() => addDaysYmd(today, -OVERHAUL_PASTE_DATE_PAST_DAYS), [today]);

  // 붙여넣기 입력
  const [text, setText] = useState('');
  const [date, setDate] = useState(today);
  const [worker, setWorker] = useState('');
  const [pasteOpen, setPasteOpen] = useState(true);

  // 미리보기
  const [blocks, setBlocks] = useState<PasteBlockView[] | null>(null);
  const [previewKey, setPreviewKey] = useState('');
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [edits, setEdits] = useState<Record<number, BlockEdit>>({});
  const [skip, setSkip] = useState<Set<number>>(new Set());

  // 저장 창
  const [dlgOpen, setDlgOpen] = useState(false);
  const [phase, setPhase] = useState<ApplyPhase>('confirm');
  const [saveResults, setSaveResults] = useState<SaveRow[] | null>(null);
  const [saveError, setSaveError] = useState('');
  // 창을 연 순간의 저장 대상(저장 뒤 칸을 비워도 결과 표가 자산번호를 보여 주게)
  const [dlgRows, setDlgRows] = useState<{ index: number; assetId: string }[]>([]);

  // 판(위치 적기·시트 상태)
  const [board, setBoard] = useState<BoardView | null>(null);
  const [boardLoading, setBoardLoading] = useState(true);
  const [boardError, setBoardError] = useState('');
  const [tab, setTab] = useState<DeviceGroup>('place');
  const [placedCount, setPlacedCount] = useState(0);
  const [boardKey, setBoardKey] = useState(0);
  // 표가 없음(SQL 먼저) - 어느 액션 응답이든 missingTable 이면 글자를 담음
  const [sqlMissing, setSqlMissing] = useState('');
  const [retryBusy, setRetryBusy] = useState(false);
  const [retryMsg, setRetryMsg] = useState('');

  // 줄 치우기(목록에서만 숨김) — 치운 직후 초록 띠 + 되돌리기. SQL 56번 전이면 hideNoColumn 안내만
  const [hideBusy, setHideBusy] = useState(false);
  const [hideNoColumn, setHideNoColumn] = useState('');
  const [hideMsg, setHideMsg] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [undoRows, setUndoRows] = useState<{ recordId: string; kind: OverhaulHideKind; updatedAt: string }[]>([]);

  // 들여오기
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState('');
  const importLock = useRef(false);

  // 📥 CMD 로 받은 원문(열 때 1번 + 🔄 — 자동 새로 고침 없음)
  const [inbox, setInbox] = useState<OverhaulInboxListResult | null>(null);
  const [inboxLoading, setInboxLoading] = useState(true);
  const [inboxError, setInboxError] = useState('');
  const [inboxKey, setInboxKey] = useState(0);
  const [inboxBusy, setInboxBusy] = useState<string[]>([]);
  // [담기]로 붙여넣기 칸에 들어간 줄 — 저장이 끝나면 이 줄들을 '기록됨'으로(서버가 지문으로 다시 확인)
  const [takenIds, setTakenIds] = useState<string[]>([]);

  // 브라우저 기억(작업자) · 핸드폰은 붙여넣기 칸을 접어 둠
  useEffect(() => {
    try {
      setWorker(window.localStorage.getItem(WORKER_KEY) ?? '');
    } catch {
      // 저장소를 못 쓰는 브라우저 — 매번 적으면 됨
    }
    if (window.matchMedia('(max-width: 640px)').matches) setPasteOpen(false);
  }, []);

  const loadBoard = useCallback(async () => {
    setBoardLoading(true);
    setBoardError('');
    try {
      const res = await loadOverhaulBoard();
      if (res.ok) {
        setBoard(res);
        setPlacedCount(0);
        setSqlMissing('');
        // 줄 치우기 칸(SQL 56번)이 없으면 단추 자리에 안내만 — 목록·판정·저장·위치 적기는 그대로
        setHideNoColumn(res.hideColumn === 'no_column' ? HIDE_NO_COLUMN_TEXT : '');
      } else if ('missingTable' in res && res.missingTable) {
        setSqlMissing(res.error);
      } else {
        setBoardError(res.error || '목록을 못 읽었어요');
      }
    } catch {
      setBoardError('목록을 읽다가 끊겼어요. 잠시 뒤 🔄 다시 읽기를 눌러 주세요.');
    } finally {
      setBoardLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard, boardKey]);

  const loadInbox = useCallback(async () => {
    setInboxLoading(true);
    setInboxError('');
    try {
      const res = await listOverhaulInbox();
      setInbox(res);
      if (!res.ok && res.missingTable) setSqlMissing(res.error);
    } catch {
      setInboxError('받은 원문을 읽다가 끊겼어요. 🔄 를 눌러 주세요.');
    } finally {
      setInboxLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox, inboxKey]);

  const lockInbox = (ids: string[], on: boolean) =>
    setInboxBusy((p) => (on ? [...new Set([...p, ...ids])] : p.filter((id) => !ids.includes(id))));

  /** [담기] — 고른 줄의 원문을 붙여넣기 칸에 이어 붙임(그 뒤는 지금과 똑같이 미리보기 → 저장) */
  const takeInbox = async (ids: string[]) => {
    if (!ids.length) return;
    lockInbox(ids, true);
    setInboxError('');
    try {
      const res = await takeOverhaulInbox({ ids });
      if (!res.ok) {
        if (res.missingTable) setSqlMissing(res.error);
        setInboxError(res.error || '담지 못했어요');
        return;
      }
      const joined = res.items.map((i) => i.text.trim()).filter(Boolean).join('\n\n');
      if (!joined) {
        setInboxError('그 줄의 원문이 비어 있어요 — 🔄 로 다시 읽어 주세요.');
        return;
      }
      setText((prev) => (prev.trim() ? `${prev.replace(/\s+$/, '')}\n\n${joined}` : joined));
      setTakenIds((p) => [...new Set([...p, ...res.items.map((i) => i.id)])]);
      setPasteOpen(true);
      setBlocks(null);
      setPreviewError('');
    } catch {
      setInboxError('담다가 끊겼어요. 🔄 로 다시 읽은 뒤 해 주세요.');
    } finally {
      lockInbox(ids, false);
    }
  };

  /** [🗑 지우기] = 보관(진짜 삭제 없음 — 같은 글이 다시 올라와도 안 받아요. 되돌리려면 [↩ 되살리기]) */
  const voidInbox = async (ids: string[]) => {
    if (!ids.length) return;
    lockInbox(ids, true);
    setInboxError('');
    try {
      const res = await voidOverhaulInbox({ ids, by: worker.trim() });
      if (!res.ok) {
        if (res.missingTable) setSqlMissing(res.error);
        setInboxError(res.error || '치우지 못했어요');
        return;
      }
      setTakenIds((p) => p.filter((id) => !ids.includes(id)));
      setInboxKey((k) => k + 1);
    } catch {
      setInboxError('치우다가 끊겼어요. 🔄 로 치워졌는지 확인해 주세요.');
    } finally {
      lockInbox(ids, false);
    }
  };

  /** [↩ 되살리기] — 잘못 치운 줄을 다시 목록으로(기록이 됐던 줄은 '기록됨'으로) */
  const restoreInbox = async (ids: string[]) => {
    if (!ids.length) return;
    lockInbox(ids, true);
    setInboxError('');
    try {
      const res = await restoreOverhaulInbox({ ids });
      if (!res.ok) {
        if (res.missingTable) setSqlMissing(res.error);
        setInboxError(res.error || '되살리지 못했어요');
        return;
      }
      setInboxKey((k) => k + 1);
    } catch {
      setInboxError('되살리다가 끊겼어요. 🔄 로 되살아났는지 확인해 주세요.');
    } finally {
      lockInbox(ids, false);
    }
  };

  /** [이 번호로 저장](④단계) — 보류 줄을 그 자리에서. 끝나면 목록을 다시 읽음(줄이 사라지거나 이유가 바뀜) */
  const resolveInbox = async (
    id: string,
    assetId: string,
    confirmMac: boolean,
    overrides?: OverhaulOverrideCode[],
    seen?: OverhaulSeenValues,
    fixSerial?: boolean,
  ) => {
    lockInbox([id], true);
    setInboxError('');
    try {
      const res = await resolveOverhaulInbox({ id, assetId: assetId || undefined, confirmMac, by: worker.trim(), overrides, seen, fixSerial });
      if (!res.ok) {
        if (res.missingTable) setSqlMissing(res.error);
        return { ok: false, message: res.error || '처리하지 못했어요' };
      }
      setInboxKey((k) => k + 1);
      if (res.kind === 'done') {
        void loadBoard();
        return { ok: true, message: `저장했어요 — ${res.message}` };
      }
      return { ok: false, message: `아직 보류예요 — ${res.message}` };
    } catch {
      return { ok: false, message: '처리하다가 끊겼어요. 🔄 로 어떻게 됐는지 확인해 주세요.' };
    } finally {
      lockInbox([id], false);
    }
  };

  /** [왜 다른지 보기] — 누를 때만 그 줄 하나를 읽음(IT재고 1회). 목록·폴링에는 안 붙임 */
  const diffInbox = async (id: string, assetId: string) => {
    try {
      const res = await getOverhaulInboxDiff({ id, assetId: assetId || undefined });
      if (!res.ok) {
        if (res.missingTable) setSqlMissing(res.error);
        return { ok: false as const, error: res.error || '읽지 못했어요' };
      }
      return { ok: true as const, row: res.row };
    } catch {
      return { ok: false as const, error: '읽다가 끊겼어요 — 잠시 뒤 다시 눌러 주세요.' };
    }
  };

  /** 📍 위치 [넣기] — 기존 placeOverhaulDevices(위치만, 사양 안 씀) 한 길 */
  const placeFromInbox = async (assetId: string, location: string) => {
    try {
      const res = await placeOverhaulDevices({ devices: [{ assetId, location, spec: false }] });
      if (!res.ok) {
        if ('missingTable' in res && res.missingTable) setSqlMissing(res.error);
        return { ok: false, message: res.error || '위치를 못 적었어요' };
      }
      const r = res.results[0];
      const state = r?.location?.state;
      const ok = state === 'written' || state === 'same';
      if (ok) {
        setPlacedCount((n) => n + 1);
        void loadBoard();
      }
      return { ok, message: r?.location?.text || (ok ? '위치를 넣었어요' : '위치를 못 넣었어요') };
    } catch {
      return { ok: false, message: '위치를 적다가 끊겼어요. 잠시 뒤 다시 눌러 주세요.' };
    }
  };

  /** 저장이 끝난 뒤 — 담았던 줄을 '기록됨'으로(서버가 지문으로 다시 확인하므로 못 저장된 줄은 손볼 것으로 남음) */
  const markTaken = async (ids: string[]) => {
    try {
      const res = await markOverhaulInboxDone({ ids, by: worker.trim() });
      if (!res.ok && res.missingTable) setSqlMissing(res.error);
    } catch {
      // 표시만 못 한 것 — 기록은 저장됐어요. 🔄 로 다시 읽으면 맞춰져요
    } finally {
      setInboxKey((k) => k + 1);
    }
  };

  // 서버가 스위치 값을 안 보냄 - 상수(config)로 보고, 시트가 꺼져 있으면(sheet.state 'off') 거울도 꺼진 것으로
  const sheetOff = board?.sheet.state === 'off';
  const stockWriteOn = OVERHAUL_STOCK_WRITE;
  const mirrorOn = OVERHAUL_SHEET_MIRROR && !sheetOff;
  const tableMissing = !!sqlMissing;
  // 핸드폰 토글 배지 — 접혀 있어도 손볼 것이 몇 건인지 보이게
  const inboxTodo = inbox && inbox.ok ? inbox.newCount : 0;

  const inputKey = `${text}\u0001${date}\u0001${worker.trim()}`;
  const stale = !!blocks && previewKey !== inputKey;

  const runPreview = async () => {
    if (previewBusy) return;
    setPreviewBusy(true);
    setPreviewError('');
    try {
      const res = await previewOverhaulPaste({ text, date, worker: worker.trim() });
      if (res.ok) {
        if ('missingTable' in res && res.missingTable) setSqlMissing(res.error ?? 'SQL 먼저');
        setBlocks(res.blocks);
        setPreviewKey(inputKey);
        setEdits({});
        setSkip(new Set());
        try {
          window.localStorage.setItem(WORKER_KEY, worker.trim());
        } catch {
          // 무시
        }
      } else {
        if ('missingTable' in res && res.missingTable) setSqlMissing(res.error);
        setPreviewError(res.error || '읽지 못했어요');
      }
    } catch {
      setPreviewError('읽다가 끊겼어요. 다시 [미리보기]를 눌러 주세요.');
    } finally {
      setPreviewBusy(false);
    }
  };

  const patchEdit = (index: number, patch: BlockEdit) =>
    setEdits((p) => ({ ...p, [index]: { ...(p[index] ?? {}), ...patch } }));
  const toggleSkip = (index: number) =>
    setSkip((p) => {
      const n = new Set(p);
      if (n.has(index)) n.delete(index);
      else n.add(index);
      return n;
    });

  const savableRows = useMemo(
    () => (blocks ?? []).filter((b) => blockSavable(b, edits[b.index], skip.has(b.index))).map((b) => ({ index: b.index, assetId: (edits[b.index]?.assetId ?? b.assetId).trim() })),
    [blocks, edits, skip],
  );
  const replaceCount = (blocks ?? []).filter((b) => b.existing === 'different_raw' && edits[b.index]?.replaceSameDay && savableRows.some((r) => r.index === b.index)).length;
  // 소요시간을 못 읽은 기기(저장 대상 중) — 서버도 그 기기는 저장 안 함, 화면은 저장 단추를 막고 알려 줌
  const timeErrorCount = (blocks ?? []).filter((b) => savableRows.some((r) => r.index === b.index) && !parseWorkTime(edits[b.index]?.workTime ?? '').ok).length;
  const specCount = (blocks ?? []).filter(
    (b) => savableRows.some((r) => r.index === b.index) && (edits[b.index]?.specToStock ?? specToStockDefault(b, edits[b.index])),
  ).length;
  // 📍 위치를 적은 기기(저장 대상 중 · 위치 적기 대상만) — 서버가 선반 꼴·판정을 다시 봄
  const placeCount = (blocks ?? []).filter(
    (b) => savableRows.some((r) => r.index === b.index) && b.place.place && (edits[b.index]?.location ?? '').trim() !== '',
  ).length;

  const doSave = async () => {
    if (!blocks) return;
    setPhase('saving');
    setSaveError('');
    setSaveResults(null);
    const ok = new Set(savableRows.map((r) => r.index));
    try {
      const res = await saveOverhaulPaste({
        text,
        date,
        worker: worker.trim(),
        edits: blocks
          .filter((b) => ok.has(b.index))
          .map((b) => ({
            index: b.index,
            ...(edits[b.index] ?? {}),
            specToStock: edits[b.index]?.specToStock ?? specToStockDefault(b, edits[b.index]),
          })),
        skip: blocks.filter((b) => !ok.has(b.index)).map((b) => b.index),
      });
      if (res.ok) {
        const rows: SaveRow[] = res.results;
        setSaveResults(rows);
        if (rows.every((r) => r.saved !== 'failed')) {
          // 다 저장됨 — 다음 기기를 붙일 수 있게 칸을 비움(결과는 창에 남음)
          setText('');
          setBlocks(null);
          setEdits({});
          setSkip(new Set());
        }
        if (takenIds.length) {
          const ids = takenIds;
          setTakenIds([]);
          void markTaken(ids);
        }
        void loadBoard();
      } else {
        if ('missingTable' in res && res.missingTable) setSqlMissing(res.error);
        setSaveError(res.error || '저장하지 못했어요');
      }
    } catch {
      setSaveError('저장 중에 끊겼어요. 저장됐는지 모르니 [미리보기]를 다시 눌러 "이미 저장됨"인지 확인해 주세요.');
    } finally {
      setPhase('done');
    }
  };

  const place = async (items: PlaceItem[]): Promise<PlaceOutcome[] | { error: string }> => {
    const res = await placeOverhaulDevices({
      by: worker.trim(),
      // 2026-12-18 2차 — overrides·seen·fixSerial 은 `왜 다른지 보기` 창을 거친 줄에만 붙음(서버가 seen 으로 다시 봄)
      devices: items.map((i) => ({
        assetId: i.assetId,
        location: i.location,
        spec: i.spec,
        ...(i.overrides?.length ? { overrides: i.overrides } : {}),
        ...(i.seen ? { seen: i.seen } : {}),
        ...(i.fixSerial ? { fixSerial: true } : {}),
      })),
    });
    if (!res.ok) {
      if ('missingTable' in res && res.missingTable) setSqlMissing(res.error);
      return { error: res.error || '저장하지 못했어요' };
    }
    const out: PlaceOutcome[] = res.results.map((r) => {
      const sent = items.find((i) => i.assetId === r.assetId);
      // 위치를 안 보낸 줄(사양 다름·확인 필요 목록) = 사양 또는 시리얼 결과로 성공 여부를 봄
      const specOnly = !sent?.location;
      const ok = specOnly ? (sent?.spec ? stockOk(r.spec) : false) || (sent?.fixSerial ? stockOk(r.serial) : false) : stockOk(r.location);
      return {
        assetId: r.assetId,
        ok,
        reason: ok ? undefined : specOnly ? r.spec?.text || r.serial?.text || '사양을 쓰지 못했어요' : r.location.text,
        location: sent?.location,
        specNote: r.spec ? stockInfo(r.spec) : undefined,
        serialNote: r.serial ? stockInfo(r.serial) : undefined,
      };
    });
    setPlacedCount((n) => n + out.filter((o) => o.ok).length);
    return out;
  };

  /**
   * 🔎 기록 찾기 줄 [왜 다른지 보기](2026-12-19 W-B) — 누를 때만 그 기록 하나를 읽음(IT재고 1회·쓰기 0).
   * 서버로 보내는 것은 **기록 줄 id** 뿐입니다(자산번호가 아님 — ★ 불변식 F·D7).
   */
  const diffRecord = async (recordId: string): Promise<RecentDiffResult> => {
    try {
      const res = await getOverhaulSearchDiff({ recordId });
      if (!res.ok) {
        if (res.missingTable) setSqlMissing(res.error);
        return { ok: false, error: res.error || '읽지 못했어요' };
      }
      return { ok: true, row: res.row, absent: res.absent };
    } catch {
      return { ok: false, error: '읽다가 끊겼어요 — 잠시 뒤 다시 눌러 주세요.' };
    }
  };

  /**
   * 그 확인 창에서 켠 것으로 IT재고에 쓰기 — **기존 placeOverhaulDevices 한 길**(새 쓰기 길 없음).
   * 위치(J)는 안 보냄(`location: ''`) · 한 대씩 · `recordId` 를 같이 보내 서버가 "지금도 가장 새 기록인가"를 다시 봄(D11).
   */
  const writeFromRecord = async (i: RecentWriteInput): Promise<{ ok: boolean; message: string }> => {
    try {
      const res = await placeOverhaulDevices({
        by: worker.trim(),
        devices: [
          { assetId: i.assetId, location: '', spec: i.spec, overrides: i.overrides, seen: i.seen, fixSerial: i.fixSerial, recordId: i.recordId },
        ],
      });
      if (!res.ok) {
        if ('missingTable' in res && res.missingTable) setSqlMissing(res.error);
        return { ok: false, message: res.error || '쓰지 못했어요' };
      }
      const r = res.results[0];
      const ok = (i.spec ? stockOk(r?.spec) : false) || (i.fixSerial ? stockOk(r?.serial) : false);
      const parts = [i.spec ? `IT재고 사양: ${stockInfo(r?.spec).text}` : '', i.fixSerial ? `IT재고 시리얼: ${stockInfo(r?.serial).text}` : ''].filter(Boolean);
      const why = r?.spec?.text || r?.serial?.text || r?.location?.text || '';
      return { ok, message: ok ? `${parts.join(' · ')} ✓` : [parts.join(' · '), why].filter(Boolean).join(' — ') || '쓰지 못했어요' };
    } catch {
      return { ok: false, message: '쓰다가 끊겼어요 — 🔄 다시 읽기로 들어갔는지 확인해 주세요.' };
    }
  };

  /**
   * 치우기·되돌리기 결과를 화면 목록에 바로 반영(판을 다시 읽지 않음 — 전송량).
   * hide = 그 칩에서 빼고 쪽지 붙이기 / unhide = 쪽지 떼고 그 칩으로 되돌리기. updated_at 은 서버가 준 새 값으로.
   */
  const applyHideResults = (results: OverhaulHideRow[], mode: 'hide' | 'unhide') =>
    setBoard((b) => {
      if (!b) return b;
      const ok = new Map(results.filter((r) => r.state === 'ok').map((r) => [r.recordId, r]));
      if (!ok.size) return b;
      return {
        ...b,
        devices: b.devices.map((d) => {
          const r = ok.get(d.recordId);
          if (!r) return d;
          const rest = (d.hidden ?? []).filter((h) => h.kind !== r.kind);
          return {
            ...d,
            updatedAt: r.updatedAt ?? d.updatedAt,
            lists: { ...d.lists, [r.kind]: mode === 'unhide' },
            hidden: mode === 'hide' ? [...rest, r.note ?? { kind: r.kind, at: new Date().toISOString(), by: '', why: '' }] : rest,
          };
        }),
      };
    });

  /** 결과 줄 중 못 한 것이 있으면 한 줄로(값 없음) */
  const hideProblemText = (results: OverhaulHideRow[]): string => {
    const bad = results.filter((r) => r.state !== 'ok');
    if (!bad.length) return '';
    return `${bad.length}대는 못 했어요 — ${bad[0].text ?? '🔄 다시 읽기를 눌러 주세요.'}`;
  };

  /** 고른 줄을 그 목록에서 치움 — 오류 글(없으면 null) */
  const hideRows = async (kind: OverhaulHideKind, rows: DeviceView[]): Promise<string | null> => {
    if (hideBusy || !rows.length) return null;
    setHideBusy(true);
    setHideMsg(null);
    try {
      const res = await hideOverhaulDevices({ kind, rows: rows.map((d) => hideRowOf(d, kind)), by: worker.trim() });
      if (!res.ok) {
        if ('missingTable' in res && res.missingTable) setSqlMissing(res.error);
        if ('noColumn' in res && res.noColumn) setHideNoColumn(res.error);
        return res.error || '치우지 못했어요';
      }
      applyHideResults(res.results, 'hide');
      const okRows = res.results.filter((r) => r.state === 'ok');
      setUndoRows(okRows.map((r) => ({ recordId: r.recordId, kind: r.kind, updatedAt: r.updatedAt ?? '' })));
      const problem = hideProblemText(res.results);
      setHideMsg(
        okRows.length
          ? { tone: 'good', text: `${okRows.length}대 치웠어요 — 목록에서만 숨긴 거예요.${problem ? ` ${problem}` : ''}` }
          : { tone: 'bad', text: problem || '치우지 못했어요 — 🔄 다시 읽기를 눌러 주세요.' },
      );
      return okRows.length ? null : problem || '치우지 못했어요';
    } catch {
      return '치우다가 끊겼어요. 🔄 다시 읽기로 치워졌는지 확인해 주세요.';
    } finally {
      setHideBusy(false);
    }
  };

  /** `다시 보이기`·`되돌리기` — 그 칩 쪽지만 지움 */
  const unhideRows = async (rows: { recordId: string; kind: OverhaulHideKind; updatedAt: string }[]): Promise<string | null> => {
    if (hideBusy || !rows.length) return null;
    setHideBusy(true);
    setHideMsg(null);
    try {
      const res = await unhideOverhaulDevices({ rows });
      if (!res.ok) {
        if ('missingTable' in res && res.missingTable) setSqlMissing(res.error);
        if ('noColumn' in res && res.noColumn) setHideNoColumn(res.error);
        return res.error || '되돌리지 못했어요';
      }
      applyHideResults(res.results, 'unhide');
      const okRows = res.results.filter((r) => r.state === 'ok');
      setUndoRows((p) => p.filter((u) => !okRows.some((r) => r.recordId === u.recordId && r.kind === u.kind)));
      const problem = hideProblemText(res.results);
      setHideMsg(
        okRows.length
          ? { tone: 'good', text: `${okRows.length}대를 목록에 다시 보이게 했어요.${problem ? ` ${problem}` : ''}` }
          : { tone: 'bad', text: problem || '되돌리지 못했어요 — 🔄 다시 읽기를 눌러 주세요.' },
      );
      return okRows.length ? null : problem || '되돌리지 못했어요';
    } catch {
      return '되돌리다가 끊겼어요. 🔄 다시 읽기로 확인해 주세요.';
    } finally {
      setHideBusy(false);
    }
  };

  const runImport = async () => {
    if (importLock.current) return;
    importLock.current = true;
    setImporting(true);
    setImportMsg('');
    let total = 0;
    let linked = 0;
    let failedTotal = 0;
    const doneText = (remaining: number, conflicts: number) =>
      `${total}줄 옮겼어요${linked ? ` · 이미 있던 줄 ${linked}줄 이어 붙임` : ''}${remaining > 0 ? ` · 남은 ${remaining}줄` : ''}${
        failedTotal ? ` · 못 옮긴 줄 ${failedTotal}` : ''
      }${conflicts ? ` · 확인 필요 ${conflicts}줄(같은 날 다른 원문 — 옮기지 않았어요)` : ''}`;
    try {
      for (let round = 0; round < 12; round++) {
        const res = await importOverhaulSheet();
        if (!res.ok) {
          if ('missingTable' in res && res.missingTable) setSqlMissing(res.error);
          setImportMsg(`${total ? `${total}줄 옮긴 뒤 ` : ''}멈췄어요 — ${res.error || '시트를 못 읽었어요'}`);
          return;
        }
        total += res.imported;
        linked += res.linked;
        failedTotal += res.failed;
        if (res.remaining <= 0 || res.imported + res.linked === 0) {
          setImportMsg(`${res.remaining <= 0 ? '다 옮겼어요 ✓ 이번에 ' : '더는 못 옮겼어요 — '}${doneText(res.remaining, res.rawConflicts)}`);
          return;
        }
        setImportMsg(doneText(res.remaining, res.rawConflicts));
      }
      setImportMsg(`${total}줄 옮겼어요 — 아직 남았으니 한 번 더 눌러 주세요`);
    } catch {
      setImportMsg(`${total ? `${total}줄 옮긴 뒤 ` : ''}끊겼어요. 다시 눌러도 같은 줄이 두 번 들어가지 않아요.`);
    } finally {
      importLock.current = false;
      setImporting(false);
      void loadBoard();
    }
  };

  /** 시트에 다시 적기 - ids 없으면 못 적은 기록 전부. 결과 글을 돌려줌 */
  const retryMirror = async (ids?: string[]): Promise<string> => {
    try {
      const res = await retryOverhaulMirror({ ids });
      if (!res.ok) {
        if ('missingTable' in res && res.missingTable) setSqlMissing(res.error);
        return res.error;
      }
      void loadBoard();
      const rest = res.conflict + res.error + res.pending;
      return `시트에 ${res.done}건 적었어요${rest ? ` · 아직 못 적은 것 ${rest}건(칸이 달라 안 쓴 것 ${res.conflict})` : ''}.`;
    } catch {
      return '끊겼어요. 🔄 다시 읽기로 확인해 주세요.';
    }
  };

  const runRetryAll = async () => {
    if (retryBusy) return;
    setRetryBusy(true);
    setRetryMsg('');
    setRetryMsg(await retryMirror());
    setRetryBusy(false);
  };

  // 목록 나누기 - 서버가 준 lists 표시로(한 기기가 위치 적기와 사양 다름에 같이 들 수 있음). 기다림은 숫자만
  const groups = useMemo(() => {
    const g: Record<'place' | 'specDiff' | 'check', DeviceView[]> = { place: [], specDiff: [], check: [] };
    const rented: DeviceView[] = [];
    // 치워 둔 줄(칩마다 한 줄) — `숨긴 것` 목록. 서버가 "까닭이 그대로일 때만" 담아 줌
    const hidden: HiddenRow[] = [];
    for (const d of board?.devices ?? []) {
      for (const k of ['place', 'specDiff', 'check'] as const) if (inGroup(d, k)) g[k].push(d);
      if (d.lists.rentedLater) rented.push(d);
      for (const note of d.hidden ?? []) hidden.push({ device: d, note });
    }
    hidden.sort((a, b) => (a.note.at < b.note.at ? 1 : a.note.at > b.note.at ? -1 : 0));
    return { ...g, rented, hidden };
  }, [board]);
  const tabCount = (k: DeviceGroup) =>
    k === 'waiting'
      ? board?.counts.waiting ?? 0
      : k === 'hidden'
        ? groups.hidden.length
        : k === 'rented'
          ? groups.rented.length
        : k === 'place'
          ? Math.max(0, groups.place.length - placedCount)
          : groups[k].length;

  const sheet = board?.sheet;
  const importable = board?.counts.importable ?? sheet?.importable ?? 0;
  const importOn = !!sheet && !sheetOff;

  return (
    <div className="oh-page">
      {/* 시트 상태 띠 */}
      <section className="panel oh-sheetbar" aria-label="시트 상태">
        {tableMissing ? (
          <div className="oh-band is-bad">SQL 먼저 — {sqlMissing} 지금은 [미리보기]만 되고 저장·들여오기는 막혀 있어요.</div>
        ) : null}
        {sheet?.state === 'header' ? <div className="oh-band is-bad">{sheet.message || '오버홀 시트 머리줄이 달라서 시트 들여오기·거울을 멈췄어요.'}</div> : null}
        {sheet?.state === 'failed' ? (
          <div className="oh-band is-warn">{sheet.message || '오버홀 시트를 못 읽었어요'} — 시트 들여오기는 건너뛰었어요(앱에 붙여넣는 것은 돼요).</div>
        ) : null}
        {sheet?.state === 'ok' && sheet.message ? <div className="oh-band">{sheet.message}</div> : null}
        {sheet?.state === 'ok' && !sheet.message && sheet.rawConflicts > 0 ? (
          <div className="oh-band is-warn">시트와 앱에 같은 기기·같은 날 다른 원문이 {sheet.rawConflicts}줄 있어요 — 확인이 필요해요(들여오지 않았어요).</div>
        ) : null}
        {sheet?.state === 'ok' && sheet.imported > 0 ? <div className="oh-band is-good">시트 옛 기록 {sheet.imported}줄을 앱으로 저절로 옮겼어요.</div> : null}
        {board?.inventoryFailed?.length ? (
          <div className="oh-band is-warn">IT재고 {board.inventoryFailed.join('·')} 탭을 못 읽었어요 — 그 탭 기기는 "재고 못 읽음"으로 보여요. 🔄 다시 읽기로 한 번 더 읽어 보세요.</div>
        ) : null}
        <div className="oh-status">
          <OhBadge tone={importOn ? 'good' : 'muted'}>시트 들여오기 {sheet ? (importOn ? '켜짐' : '꺼짐') : '…'}</OhBadge>
          <OhBadge tone={mirrorOn ? 'good' : 'muted'}>시트 거울 {mirrorOn ? '켜짐' : '꺼짐'}</OhBadge>
          <OhBadge tone={stockWriteOn ? 'good' : 'muted'}>IT재고 쓰기 {stockWriteOn ? '켜짐' : '꺼짐'}</OhBadge>
          {/* 거울이 꺼져 있으면 다시 적을 길이 없어 숨김 — 켜면 다시 보임 */}
          {board && board.mirrorPending > 0 && mirrorOn ? <OhBadge tone="warn">시트에 아직 못 적은 기록 {board.mirrorPending}</OhBadge> : null}
          {board && board.mirrorPending > 0 && mirrorOn ? (
            <button type="button" className="btn btn-ghost oh-btn" onClick={runRetryAll} disabled={retryBusy || tableMissing}>
              {retryBusy ? '적는 중…' : '🔁 시트에 다시 적기'}
            </button>
          ) : null}
          <span className="oh-status-end">
            {board?.readAt ? <span className="oh-sub">{timeLabel(board.readAt)} 기준</span> : null}
            <button type="button" className="btn btn-ghost oh-btn" onClick={() => setBoardKey((k) => k + 1)} disabled={boardLoading}>
              {boardLoading ? '읽는 중…' : '🔄 다시 읽기'}
            </button>
          </span>
        </div>
        {!mirrorOn && !stockWriteOn && board ? (
          <p className="oh-hint">지금은 <b>미리보기 단계</b>예요 — 저장하면 앱에만 기록되고, 시트·IT재고엔 아직 안 써요.</p>
        ) : null}
        {importOn && sheet?.state === 'ok' && importable > 0 ? (
          <div className="oh-import">
            <button type="button" className="btn oh-btn oh-btn-cyan" onClick={runImport} disabled={importing || tableMissing}>
              {importing ? '옮기는 중…' : `📥 시트 옛 기록 들여오기 (${importable}줄)`}
            </button>
            <span className="oh-sub">시트는 안 바뀌고, 앱으로 복사만 해요. 여러 번 눌러도 중복되지 않아요.</span>
          </div>
        ) : null}
        {retryMsg ? <p className="oh-hint">{retryMsg}</p> : null}
        {importMsg ? <p className={`oh-hint${/멈췄|끊겼/.test(importMsg) ? ' is-bad' : ' is-good'}`}>{importMsg}</p> : null}
      </section>

      {/* 붙여넣기 */}
      <section className="panel oh-sec">
        <h2 className="oh-sec-title">
          <span className="oh-step">1</span> 원본 붙여넣기
          <button type="button" className="oh-paste-toggle" aria-expanded={pasteOpen} onClick={() => setPasteOpen((o) => !o)}>
            {pasteOpen ? '접기 ▴' : `＋ 원본 붙여넣기${inboxTodo > 0 ? ` (손볼 것 ${inboxTodo})` : ''}`}
          </button>
        </h2>
        <div className={`oh-paste-body${pasteOpen ? ' open' : ''}`}>
          <OverhaulInboxBox
            list={inbox}
            loading={inboxLoading}
            error={inboxError}
            onRefresh={() => setInboxKey((k) => k + 1)}
            onTake={(ids) => void takeInbox(ids)}
            onVoid={(ids) => void voidInbox(ids)}
            onRestore={(ids) => void restoreInbox(ids)}
            onResolve={resolveInbox}
            onDiff={diffInbox}
            onPlace={placeFromInbox}
            busyIds={inboxBusy}
          />
          <OverhaulPasteBox
            text={text}
            onText={setText}
            date={date}
            onDate={setDate}
            minDate={minDate}
            maxDate={today}
            worker={worker}
            onWorker={setWorker}
            busy={previewBusy}
            onPreview={runPreview}
            onClear={() => {
              setText('');
              setBlocks(null);
              setPreviewError('');
              setTakenIds([]); // 담아 둔 글을 지웠으니 '기록됨' 표시 대상도 비움(줄은 손볼 것으로 남아요)
            }}
          />
          {previewError ? <div className="oh-band is-bad">{previewError}</div> : null}
        </div>
      </section>

      {/* 미리보기 결과 */}
      {previewBusy && !blocks ? <div className="oh-loading">원문을 읽고 있어요…</div> : null}
      {blocks ? (
        <section className="panel oh-sec">
          <h2 className="oh-sec-title">
            <span className="oh-step">2</span> 읽은 결과 <span className="oh-sec-sub">{blocks.length}대 · 저장할 것 {savableRows.length}대</span>
          </h2>
          {stale ? <div className="oh-band is-warn">원문·날짜·작업자가 바뀌었어요 — [미리보기]를 다시 눌러야 저장할 수 있어요.</div> : null}
          {!mirrorOn && !stockWriteOn ? <div className="oh-band">미리보기 단계 — 시트·IT재고엔 아직 안 써요(앱에만 저장).</div> : null}
          <OverhaulRowsTable
            blocks={blocks}
            edits={edits}
            skip={skip}
            stockWriteOn={stockWriteOn}
            workTimeOn={board?.workTimeColumn !== 'no_column'}
            onEdit={patchEdit}
            onToggleSkip={toggleSkip}
          />
          <div className="oh-savebar">
            <span className={`oh-sub${timeErrorCount ? ' oh-bad' : ''}`}>
              {timeErrorCount ? `소요시간을 못 읽은 기기가 ${timeErrorCount}대 있어요 — 예: 40분 · 1시간 20분` : '저장 전에 자산번호·? 조각을 확인해 주세요. 소요시간은 비워 둬도 돼요.'}
            </span>
            <button
              type="button"
              className="btn btn-primary oh-btn"
              disabled={savableRows.length === 0 || stale || tableMissing || !worker.trim() || timeErrorCount > 0}
              onClick={() => {
                setPhase('confirm');
                setDlgRows(savableRows);
                setSaveResults(null);
                setSaveError('');
                setDlgOpen(true);
              }}
            >
              저장 ({savableRows.length}대)
            </button>
          </div>
        </section>
      ) : null}

      {/* 기기 목록 */}
      <section className="panel oh-sec">
        <h2 className="oh-sec-title">
          <span className="oh-step">3</span> 오버홀 기기 목록
        </h2>
        <div className="oh-tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              className={`chip oh-tab${tab === t.key ? ' active' : ''}${t.key === 'waiting' || t.key === 'hidden' || t.key === 'rented' ? ' is-muted' : ''}`}
              onClick={() => setTab(t.key)}
            >
              {t.label} <span className="oh-tab-n">{board ? tabCount(t.key) : '-'}</span>
            </button>
          ))}
        </div>
        {hideMsg ? (
          <div className={`oh-band oh-undo${hideMsg.tone === 'good' ? ' is-good' : ' is-bad'}`}>
            <span>{hideMsg.text}</span>
            <span className="oh-undo-btns">
              {undoRows.length ? (
                <button type="button" className="oh-link" disabled={hideBusy} onClick={() => void unhideRows(undoRows)}>
                  되돌리기
                </button>
              ) : null}
              <button
                type="button"
                className="oh-link"
                onClick={() => {
                  setHideMsg(null);
                  setUndoRows([]);
                }}
              >
                ✓ 확인
              </button>
            </span>
          </div>
        ) : null}
        {boardLoading && !board ? <div className="oh-loading">목록을 읽고 있어요…</div> : null}
        {boardError && !board ? (
          <div className="oh-band is-bad">
            {boardError}
            <button type="button" className="oh-link" onClick={() => setBoardKey((k) => k + 1)}>
              다시 읽기
            </button>
          </div>
        ) : null}
        {boardError && board ? <div className="oh-band is-warn">{boardError}</div> : null}
        {board && tab === 'rented' ? (
          // 읽기만 하는 참고 목록 — 아래 공용 갈래가 mode="rented" 로 그립니다(단추는 안 붙음)
          <p className="oh-hint">임대중인데 오버홀 기록이 더 늦은 기기예요 — 예전에 손으로 출고해 비고에 날짜가 없습니다. 할 일은 없고 보기만 하세요.</p>
        ) : null}
        {board && tab !== 'waiting' && tab !== 'hidden' ? (
          <OverhaulPlaceList
            key={`${tab}-${board.readAt}`}
            mode={tab}
            devices={groups[tab]}
            stockWriteOn={stockWriteOn}
            onPlace={tab === 'place' || tab === 'specDiff' || tab === 'check' ? place : undefined}
            onHide={canHideMode(tab) ? (rows) => hideRows(tab, rows) : undefined}
            hideBusy={hideBusy}
            hideBlocked={hideNoColumn}
          />
        ) : null}
        {board && tab === 'hidden' ? (
          <OverhaulHiddenList
            rows={groups.hidden}
            onUnhide={(rows) => unhideRows(rows.map((r) => ({ recordId: r.device.recordId, kind: r.note.kind, updatedAt: r.device.updatedAt ?? '' })))}
            busy={hideBusy}
            blocked={hideNoColumn}
          />
        ) : null}
        {board && tab === 'waiting' ? (
          <div className="empty-state">
            <div>⏳</div>
            오버홀을 기다리는 기기 <b>{board.counts.waiting}대</b> — 반출 뒤 아직 오버홀 기록이 안 맞는 기기예요. 숫자만 알려 드리고 할 일은 없어요.
          </div>
        ) : null}
      </section>

      {/* 최근 기록 */}
      {board ? (
        <section className="panel oh-sec">
          <h2 className="oh-sec-title">
            <span className="oh-step">4</span> 최근 기록
          </h2>
          <OverhaulRecentList
            records={board.recent}
            mirrorOn={mirrorOn}
            defaultName={worker}
            workTimeColumn={board.workTimeColumn}
            onSearch={async (q) => {
              try {
                const res = await searchOverhaulRecordsAction(q);
                if (!res.ok && res.code === 'missing_table') setSqlMissing(res.message);
                return res;
              } catch {
                return { ok: false as const, code: 'failed', message: '찾지 못했어요 — 잠시 뒤 다시 해 주세요.', rows: [], capped: false };
              }
            }}
            onSetWorkTime={async (input) => {
              try {
                const res = await setOverhaulWorkTime(input);
                if (!res.ok && 'missingTable' in res && res.missingTable) setSqlMissing(res.error);
                return res;
              } catch {
                return { ok: false as const, error: '끊겼어요. 🔄 다시 읽기로 적혔는지 확인해 주세요.' };
              }
            }}
            onVoid={async (input) => {
              try {
                const res = await voidOverhaulRecord(input);
                if (!res.ok && 'missingTable' in res && res.missingTable) setSqlMissing(res.error);
                return res;
              } catch {
                return { ok: false as const, error: '끊겼어요. 🔄 다시 읽기로 취소됐는지 확인해 주세요.' };
              }
            }}
            onRetry={(id) => retryMirror([id])}
            onChanged={() => setBoardKey((k) => k + 1)}
            onDiff={diffRecord}
            onWrite={writeFromRecord}
          />
        </section>
      ) : null}

      <OverhaulApplyDialog
        open={dlgOpen}
        phase={phase}
        rows={dlgRows}
        replaceCount={replaceCount}
        specCount={specCount}
        placeCount={placeCount}
        mirrorOn={mirrorOn}
        stockWriteOn={stockWriteOn}
        results={saveResults}
        error={saveError}
        onConfirm={doSave}
        onClose={() => setDlgOpen(false)}
      />
    </div>
  );
}
