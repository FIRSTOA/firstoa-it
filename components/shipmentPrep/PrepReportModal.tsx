'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { PrepEventRow } from '@/app/shipment-prep/actions';
import { salesConfirmHref, type LinkedReportSource } from '@/lib/salesConfirms/types';
import {
  addPhotoItem,
  deletePhotoItem,
  deletePrepPhotos,
  getPrepReport,
  getPrepStock,
  lookupUnitByAsset,
  markPrepReportSent,
  retryPrepStock,
  savePrepReport,
  sendPrepReport,
  appendPrepPhotos,
  type CheckItem,
} from '@/app/shipment-prep/reportActions';
import DeliveryBadges from '@/components/DeliveryBadges';
import PhotoLightbox from '@/components/PhotoLightbox';
import { whoGoes, type ConsignPrepState, type DeliveryHints } from '@/lib/salesConfirms/deliveryMode';
import { resizeImageFile } from '@/lib/imageResize';
import {
  countUnits,
  KAKAO_ROOM,
  prepStockView,
  shortDateLabel,
  type PrepPhoto,
  type PrepReport,
  type PrepReportAckKind,
  type PrepReportSaved,
  type PrepStockDrift,
  type PrepStockIssues,
  type PrepUnit,
} from '@/lib/shipmentPrep';
import { useOverlayClose } from '@/lib/useOverlayClose';

/** 확인서 모드 안내 문구용 — 뺀 확인서 이유 */
const EXCLUDED_TEXT: Record<'deleted' | 'cancelled' | 'other', string> = {
  deleted: '영업에서 지운 확인서예요',
  cancelled: '처리여부가 \'취소\'예요',
  other: '철수·이전·판매 확인서라 따로 봐요',
};

/** 닫을 수 없는 확인 창에 띄울 내용(서버가 needAck 로 돌려준 것) */
type AckAsk = {
  mode: 'save' | 'send' | 'resend' | 'fix';
  need: PrepReportAckKind[];
  error: string;
  dropped: { assetId: string; serial: string }[];
};

/** 저장된 보고의 재고 반영 기록(창에서 고치는 중인 기기 목록이 아니라 서버에 저장된 것 기준) */
type StockRecord = { units: PrepUnit[]; applied: string[]; issues: PrepStockIssues; updatedAt: string | null };
const toStockRecord = (r: PrepReport): StockRecord => ({ units: r.units, applied: r.stockApplied, issues: r.stockIssues, updatedAt: r.updatedAt });

type Props = {
  event: PrepEventRow;
  people: string[];
  onClose: () => void;
  /** 확인서 상세에서 연 경우 그 확인서 id — 그 확인서의 [확인서에서 고치기]는 창을 닫기만 함 */
  currentConfirmId?: string;
  /** 저장·발송 결과로 확인서가 'auto' 로 굳었을 때(③ updated_at 이 바뀜) — 열린 확인서 상세가 값을 갱신하게 */
  onAutoLinked?: (list: PrepReportSaved['autoLinked']) => void;
};

const blankUnit = (): PrepUnit => ({ serial: '', assetId: '', grade: '' });

export default function PrepReportModal({ event, people, onClose, currentConfirmId, onAutoLinked }: Props) {
  // 택배·위탁 맨 위 띠용(DM17) — 서버가 일정 줄에 실어 준 값. 값이 없으면(옛 응답) 띠 없음
  const { delivery, consignPrep } = event as PrepEventRow & { delivery?: DeliveryHints; consignPrep?: ConsignPrepState };
  const who = delivery ? whoGoes(delivery, consignPrep?.value ?? '') : undefined;
  // 4-2 확인서 모드: 연결된 확인서의 기기를 보기만(고치기는 확인서에서)
  const [linked, setLinked] = useState<LinkedReportSource | null>(null);
  const confirmMode = linked?.mode === 'confirm';
  // 저절로 안 닫히는 주황 알림(확인서·IT재고를 못 읽음 등)
  const [warns, setWarns] = useState<string[]>([]);
  const [ackAsk, setAckAsk] = useState<AckAsk | null>(null);
  const [alreadySent, setAlreadySent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [company, setCompany] = useState(event.company);
  const [model, setModel] = useState(event.items.join(', '));
  const [author, setAuthor] = useState('');
  const [units, setUnits] = useState<PrepUnit[]>([]);
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<PrepPhoto[]>([]);
  const [photoItems, setPhotoItems] = useState<CheckItem[]>([]);
  const [newGrp, setNewGrp] = useState('데스크탑&노트북');
  // 일정 품목에 맞는 묶음만 보여줌(모니터만 나가는 건이면 PC 항목 제외). '기타'는 항상.
  const itemText = `${event.title} ${event.items.join(' ')}`;
  const showPc = /노트북|데스크|PC|사노|사데|설노|설데|맥북|갤럭시북/i.test(itemText);
  const showMon = /모니터/.test(itemText);
  const visibleItems = photoItems.filter(
    (it) =>
      (it.grp === '데스크탑&노트북' && showPc) || (it.grp === '모니터' && showMon) || !['데스크탑&노트북', '모니터'].includes(it.grp),
  );
  const visibleLabels = visibleItems.map((it) => it.label);
  const [checked, setChecked] = useState<string[]>([]);
  const [newItem, setNewItem] = useState('');
  const [editItems, setEditItems] = useState(false);
  const [uploading, setUploading] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [zoom, setZoom] = useState<PrepPhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentAt, setSentAt] = useState<string | null>(null);
  const [serialChoices, setSerialChoices] = useState<Record<number, string[]>>({});
  const fileRef = useRef<HTMLInputElement>(null);
  const touchedSerial = useRef<Set<number>>(new Set());
  // IT재고 반영 결과 — 발송 뒤 응답 뒤(after)에 돌아서, 창이 몇 초마다 다시 읽어 보여 줌
  const [stock, setStock] = useState<StockRecord | null>(null);
  const [stockWatching, setStockWatching] = useState(false);
  const [stockWatched, setStockWatched] = useState(false);
  const [stockRetrying, setStockRetrying] = useState('');
  // 다시 반영 결과 중 서버에 못 적은 것(SQL 실행 전 등) — 화면에서만 이유를 보여 주려고
  const [retryIssues, setRetryIssues] = useState<PrepStockIssues>({});
  const [stockNotes, setStockNotes] = useState<string[]>([]);
  const [stockReadError, setStockReadError] = useState('');
  // 반영한 뒤 **위치가 되돌려진 기기** — 서버가 찾아 줌(지금 위치·상태·비고를 봐야 해서 판정은 서버에서).
  // 창을 열 때 1번 + [재고 다시 반영]·[이 기기 다시 반영] 뒤에만 읽음(폴링 금지)
  const [drifts, setDrifts] = useState<PrepStockDrift[]>([]);
  const [driftsFailed, setDriftsFailed] = useState(false);
  const [refixing, setRefixing] = useState('');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const stockView = stock
    ? prepStockView({
        kind: event.kind,
        units: stock.units,
        applied: stock.applied,
        issues: { ...retryIssues, ...stock.issues },
        // 보냈거나 · 이 창에서 "고치기만"으로 반영을 돌렸거나 · 반영 기록이 있으면
        attempted:
          !!sentAt ||
          stockWatching ||
          stockWatched ||
          stock.applied.length > 0 ||
          Object.keys(stock.issues).length > 0 ||
          Object.keys(retryIssues).length > 0,
        updatedAt: stock.updatedAt,
      })
    : null;

  /** 창을 열 때 한 번, "이미 보냈어요"를 받았을 때 한 번 더 — 서버에 저장된 모습으로 다시 채움 */
  async function loadReport() {
    const res = await getPrepReport(event.id);
    if (!alive.current) return;
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setPhotoItems(res.photoItems);
    const r = res.report;
    const lk = res.linked;
    setLinked(lk);
    const w: string[] = [];
    if (res.linkWarning) w.push(res.linkWarning);
    if (lk?.inventoryWarning) w.push(lk.inventoryWarning);
    setWarns(w);
    const doneBy = Object.entries(event.prepChecks).find(([, e]) => e?.completed_at && !e.handed_off)?.[0] ?? '';
    if (r) {
      setCompany(r.company || event.company);
      setModel(r.model || event.items.join(', '));
      setAuthor((cur) => cur || r.author || doneBy);
      setUnits(
        lk?.mode === 'confirm' ? lk.units : r.units.length ? r.units : Array.from({ length: countUnits(event.items) }, blankUnit),
      );
      setNote(r.note);
      setPhotos(r.photos);
      setChecked(r.checkedItems);
      setSentAt(r.sentAt);
      setStock(toStockRecord(r));
      // 반영한 기기가 있으면 **창을 열 때 한 번만** 지금 위치도 읽어 봄(되돌려진 기기 알리기 — 폴링엔 안 붙임)
      if (r.stockApplied.length > 0) void refreshStock({ withLocations: true });
    } else {
      setAuthor((cur) => cur || doneBy);
      setUnits(lk?.mode === 'confirm' ? lk.units : Array.from({ length: countUnits(event.items) }, blankUnit));
    }
  }
  useEffect(() => {
    void loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event]);

  const draft = () => ({ company, model, author, units, checkedItems: checked.filter((c) => visibleLabels.includes(c)), note });

  function setUnit(i: number, patch: Partial<PrepUnit>) {
    setUnits((prev) => prev.map((u, k) => (k === i ? { ...u, ...patch } : u)));
  }

  const lookedUp = useRef<Record<number, string>>({});
  async function onAssetBlur(i: number, value?: string) {
    const id = (value ?? units[i]?.assetId ?? '').trim().toUpperCase();
    if (!id || lookedUp.current[i] === id) return;
    lookedUp.current[i] = id;
    setInfo(`${id} 조회 중…`);
    const found = await lookupUnitByAsset(id, `${event.title} ${event.items.join(' ')}`);
    // 보내기 전에 미리 — IT재고에서 못 찾은 번호는 발송해도 재고 위치가 안 바뀜(철수는 원래 안 바꿈)
    const stockNote = event.kind !== '철수' && found.source !== 'inventory' ? ' ⚠️ IT재고에서 못 찾은 번호라 보고를 보내도 IT재고 위치는 안 바뀔 수 있어요.' : '';
    if (!found.source) {
      setInfo(`${id}: IT재고·임대리스트에서 못 찾았어요 — 직접 입력해주세요.${stockNote}`);
      return;
    }
    // 빈 칸만 채움 — 직접 친 값은 덮어쓰지 않음
    setUnits((prev) =>
      prev.map((u, k) =>
        k === i
          ? {
              ...u,
              serial: !u.serial.trim() && !touchedSerial.current.has(i) && (found.serials.length === 1 || found.source === 'inventory') && found.serials[0]
                    ? found.serials[0] // IT재고 시트 시리얼 우선(구글시트 출고 탭과 같은 값)
                    : u.serial,
              model: u.model?.trim() ? u.model : found.model,
              gubun: u.gubun?.trim() ? u.gubun : found.gubun,
              spec: u.spec?.trim() ? u.spec : found.spec,
              category: found.category || u.category,
            }
          : u,
      ),
    );
    if (found.serials.length > 1) setSerialChoices((prev) => ({ ...prev, [i]: found.serials }));
    setInfo(
      `${id}: ${found.source === 'inventory' ? `IT재고(${found.category})` : '임대리스트'}에서 불러왔어요.` +
        (found.duplicates?.length ? ` ⚠️ 같은 자산번호가 ${found.duplicates.join(', ')}에도 있어요 — 일정 품목에 맞는 쪽으로 채웠어요.` : '') +
        stockNote,
    );
  }

  // 사진은 저장만(OCR 없음) — 3장씩 동시에 올리고, 목록 저장은 끝에 한 번.
  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setError('');
    const list = Array.from(files);
    const added: PrepPhoto[] = [];
    let done = 0;
    setUploading(`사진 올리는 중… 0/${list.length}`);
    const one = async (file: File) => {
      try {
        const { base64, mediaType } = await resizeImageFile(file, 1600, 0.85);
        const res = await fetch('/api/shipment-prep/photo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ eventId: event.id, base64, mediaType }),
        });
        const up = (await res.json()) as { ok: true; photo: PrepPhoto } | { ok: false; error: string };
        if (up.ok) {
          added.push(up.photo);
          setPhotos((prev) => [...prev, up.photo]);
        } else setError(up.error);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      done++;
      setUploading(`사진 올리는 중… ${done}/${list.length}`);
    };
    for (let i = 0; i < list.length; i += 3) await Promise.all(list.slice(i, i + 3).map(one));
    if (added.length) {
      const saved = await appendPrepPhotos(event.id, added);
      if (saved.ok) setPhotos(saved.photos);
      else setError(saved.error);
    }
    setUploading('');
    if (fileRef.current) fileRef.current.value = '';
  }

  async function removePhotos(paths: string[]) {
    if (!paths.length || !confirm(`사진 ${paths.length}장을 삭제할까요?`)) return;
    const res = await deletePrepPhotos(event.id, paths);
    if (res.ok) {
      setPhotos(res.photos);
      setSelected(new Set());
    } else setError(res.error);
  }

  /** 저장·발송 성공 때 같이 온 것을 창에 반영. 주황 알림이 있으면 true(창을 닫지 않고 보여 줌) */
  function applySaved(res: PrepReportSaved): boolean {
    if (res.unitsFrom === 'confirm') setUnits(res.units);
    const w: string[] = [];
    if (res.linkWarning) w.push(res.linkWarning);
    if (res.inventoryWarning) w.push(res.inventoryWarning);
    setWarns(w);
    if (res.autoLinked?.length) onAutoLinked?.(res.autoLinked);
    return w.length > 0;
  }

  /** 저장 안 함 실패 처리 — 확인이 필요하면 확인 창, 이미 보냈으면 안내. 처리했으면 true */
  function handleFail(
    res: { error: string; needAck?: PrepReportAckKind[]; dropped?: { assetId: string; serial: string }[]; alreadySent?: true },
    mode: AckAsk['mode'],
  ): boolean {
    if (res.needAck?.length) {
      setAckAsk({ mode, need: res.needAck, error: res.error, dropped: res.dropped ?? [] });
      return true;
    }
    if (res.alreadySent) {
      setAlreadySent(true);
      setError('');
      setInfo('');
      void loadReport(); // 보낸 시각을 다시 읽어 [수정해서 다시 보내기]가 켜지게
      return true;
    }
    return false;
  }

  async function saveDraft(ack?: PrepReportAckKind[]) {
    setBusy(true);
    setError('');
    try {
      const res = await savePrepReport(event.id, draft(), ack ? { ack } : undefined);
      if (res.ok) {
        applySaved(res);
        setInfo('임시 저장했어요.');
      } else if (!handleFail(res, 'save')) setError(res.error);
    } catch (err) {
      setError(`저장 중 오류가 났어요: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function send(mode: 'send' | 'resend' | 'fix') {
    if (!author.trim()) {
      setError('작성자를 골라주세요.');
      return;
    }
    const stockNote = event.kind !== '철수' ? '\n(자산번호가 있는 기기는 IT재고 위치가 임대중으로 바뀌어요)' : '';
    const ask =
      mode === 'fix'
        ? '수정한 내용만 저장할까요? (카톡은 보내지 않아요)'
        : mode === 'resend'
          ? `수정한 내용을 "[수정]" 표시로 "${KAKAO_ROOM}" 카톡방에 다시 보낼까요?`
          : `"${KAKAO_ROOM}" 카톡방으로 보고를 보낼까요?`;
    if (!confirm(ask + stockNote)) return;
    await runSend(mode);
  }

  /** 서버 호출 한 번. 확인 창에서 "예"를 누르면 같은 호출을 ack 를 넣어 다시 부름 */
  async function runSend(mode: 'send' | 'resend' | 'fix', ack?: PrepReportAckKind[]) {
    setBusy(true);
    setError('');
    try {
      const res = await sendPrepReport(event.id, draft(), visibleItems.length, mode, ack ? { ack } : undefined);
      if (!res.ok) {
        if (!handleFail(res, mode)) setError(res.error);
        return;
      }
      const hasWarn = applySaved(res);
      if (mode === 'fix') {
        setInfo('수정 내용을 저장했어요(카톡은 안 보냈어요).');
        if (res.stockPending > 0) void watchStock();
        else void refreshStock();
        return;
      }
      setSentAt(new Date().toISOString());
      // 재고 위치 변경은 뒤에서 처리됨 — 바꿀 기기가 있으면 창을 닫지 않고 결과를 보여 줌(닫아도 계속됨)
      if (res.stockPending > 0) {
        setInfo('카톡 보고를 보냈어요.');
        void watchStock();
        return;
      }
      if (hasWarn) {
        // 주황 알림은 저절로 안 닫혀야 해서 창을 닫지 않음
        setInfo('카톡 보고를 보냈어요. 아래 주황 알림을 확인해 주세요.');
        return;
      }
      onClose();
    } catch (err) {
      setError(`처리 중 오류가 났어요: ${err instanceof Error ? err.message : String(err)} — 카톡이 이미 나갔는지 확인해주세요.`);
    } finally {
      setBusy(false);
    }
  }

  /**
   * 저장된 재고 반영 기록을 다시 읽음. 못 읽으면 상자 안에 이유를 띄우고(다음에 읽히면 사라짐) null.
   *
   * `withLocations` = **되돌려진 기기**(drifts)까지 서버가 찾아 줌(2026-12-29).
   * ★ **창을 열 때 1번 · [재고 다시 반영]·[이 기기 다시 반영]을 누른 뒤에만** 켭니다 — 발송 직후 3초마다 도는 watchStock 폴링에는 켜지 마세요.
   * 안 켜면 drifts 는 **지우지 않고 그대로 둡니다**(열 때 읽어 둔 것이 사라져 경고가 깜빡이지 않게).
   */
  async function refreshStock(opts?: { withLocations?: boolean }): Promise<StockRecord | null> {
    let res: Awaited<ReturnType<typeof getPrepStock>>;
    try {
      res = await getPrepStock(event.id, opts?.withLocations ? { withLocations: true } : undefined);
    } catch (err) {
      if (alive.current) setStockReadError(err instanceof Error ? err.message : String(err));
      return null;
    }
    if (!alive.current) return null;
    if (!res.ok) {
      setStockReadError(res.error);
      return null;
    }
    setStockReadError('');
    if (res.drifts) {
      setDrifts(res.drifts);
      setDriftsFailed(!!res.driftsFailed);
    }
    if (!res.report) return null;
    const rec = toStockRecord(res.report);
    setStock(rec);
    return rec;
  }

  /** 발송 직후 — 응답 뒤에 도는 재고 반영을 3초마다 다시 읽어 진행·결과를 보여 줌(최대 90초). */
  async function watchStock() {
    setStockWatching(true);
    setStockWatched(false);
    setRetryIssues({});
    setStockNotes([]);
    const until = Date.now() + 90_000;
    try {
      while (alive.current && Date.now() < until) {
        await new Promise((r) => setTimeout(r, 3000));
        const rec = await refreshStock();
        if (!rec) continue;
        const v = prepStockView({ kind: event.kind, units: rec.units, applied: rec.applied, issues: rec.issues, attempted: true, updatedAt: rec.updatedAt });
        if (!v.pending.length) break;
      }
    } finally {
      if (alive.current) {
        setStockWatching(false);
        setStockWatched(true);
      }
    }
  }

  /** [재고 다시 반영] — 아직 안 된 기기만 다시(카톡 안 보냄). 서버가 한 번에 6대씩, 남으면 이어서 부름. */
  async function retryStock() {
    setError('');
    setStockNotes([]);
    const tried: string[] = [];
    const notes: string[] = [];
    const failed: PrepStockIssues = {};
    const total = stockView ? stockView.issues.length + stockView.pending.length : 0;
    setStockRetrying(`재고 다시 반영 중… 0/${total}`);
    setBusy(true); // 도는 동안 다른 발송·고치기와 겹치지 않게
    try {
      for (let round = 0; round < 30; round++) {
        const res = await retryPrepStock(event.id, tried);
        if (!res.ok) {
          setError(`재고 다시 반영을 못 했어요: ${res.error}`);
          break;
        }
        for (const o of res.outcomes) {
          tried.push(o.id);
          if (o.result !== 'applied') failed[o.id] = { reason: o.result, message: o.message, at: new Date().toISOString() };
          if (o.recordError) notes.push(`${o.id}: 처리 결과를 보고에 못 적었어요(${o.recordError}) — IT 재고 리스트에서 직접 확인해 주세요.`);
        }
        if (alive.current) setStockRetrying(`재고 다시 반영 중… ${tried.length}/${Math.max(total, tried.length + res.remaining)}`);
        if (!res.remaining || !res.outcomes.length || !alive.current) break;
      }
    } catch (err) {
      setError(`재고 다시 반영 중 오류가 났어요: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      // 사람이 누른 뒤 한 번 — 지금 위치까지 다시 읽어 "되돌려진 기기" 경고를 갱신
      await refreshStock({ withLocations: true });
      if (alive.current) {
        setRetryIssues(failed);
        setStockNotes(notes);
        setStockRetrying('');
        setStockWatched(true);
        setBusy(false);
      }
    }
  }

  /**
   * [이 기기 다시 반영] — 반영한 뒤 사람이 되돌린 기기 **한 대만** 위치를 임대중으로 되돌림(카톡 안 보냄).
   * 비고 꼬리는 다시 안 붙이고(서버 locationOnly), 서버가 지금 위치를 다시 읽어 정말 되돌려졌을 때만 씁니다.
   */
  async function refixStock(id: string) {
    if (!confirm(`${id} 의 IT재고 위치를 다시 '임대중'으로 바꿀까요?\n(카톡은 안 보내고, 비고는 안 건드려요)`)) return;
    setError('');
    setStockNotes([]);
    setRefixing(id);
    setBusy(true);
    const notes: string[] = [];
    try {
      const res = await retryPrepStock(event.id, [], { refix: [id] });
      if (!res.ok) setError(`다시 반영을 못 했어요: ${res.error}`);
      else {
        const o = res.outcomes.find((x) => x.id === id);
        if (o) {
          if (o.result !== 'applied') notes.push(`${id}: ${o.message}`);
          if (o.recordError) notes.push(`${id}: 처리 결과를 보고에 못 적었어요(${o.recordError}) — IT 재고 리스트에서 직접 확인해 주세요.`);
        } else if (res.refixSkipped?.includes(id)) {
          // 서버가 다시 보니 바꿀 상태가 아니었음(이미 임대중 / 판매·폐기 / 정상 회수 / 보낸 지 오래됨)
          notes.push(`${id}: 지금은 바꿀 게 없었어요 — 이미 임대중이거나, 판매·폐기·정상 회수된 기기이거나, 보낸 지 14일이 지난 보고예요.`);
        } else if (res.remaining > 0) {
          notes.push(`${id}: 이번엔 차례가 안 왔어요 — 한 번 더 눌러 주세요.`);
        } else {
          notes.push(`${id}: 바뀌었는지 확실하지 않아요 — 아래 숫자를 확인하고 IT 재고 리스트에서도 봐 주세요.`);
        }
      }
    } catch (err) {
      setError(`다시 반영 중 오류가 났어요: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      await refreshStock({ withLocations: true });
      if (alive.current) {
        setStockNotes(notes);
        setRefixing('');
        setBusy(false);
      }
    }
  }

  async function addItem() {
    const label = newItem.trim();
    const r = await addPhotoItem(label, newGrp);
    if (!r.ok) return setError(r.error);
    setPhotoItems((p) => (p.some((x) => x.label === label) ? p : [...p, { label, grp: newGrp }]));
    setNewItem('');
  }
  async function removeItem(label: string) {
    if (!confirm(`체크리스트에서 "${label}" 항목을 뺄까요? (모든 보고에 적용)`)) return;
    const r = await deletePhotoItem(label);
    if (!r.ok) return setError(r.error);
    setPhotoItems((p) => p.filter((x) => x.label !== label));
    setChecked((c) => c.filter((x) => x !== label));
  }

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!busy && !uploading) {
      onClose();
    }
  });

  return (
    <div className="modal-overlay open" {...overlay}>
      <div className="modal pr-modal" style={{ width: 760, maxWidth: '96vw', maxHeight: '92vh', overflowY: 'auto' }}>
        <h2>📷 완료 보고</h2>
        <div className="sub">
          {shortDateLabel(event.date)} {event.kind} · {event.title}
        </div>
        {/* 2026-12-10 택배·위탁 띠(띠만 — 보내기·저장 길은 그대로) */}
        {delivery && who?.notOurs && (
          <div className="dlv-warnband" role="alert">
            ⚠️ 상대방이 가는 건으로 되어 있어요 — 우리 기기가 나가는 게 아니면 보내지 마세요(보내면 IT재고가 &apos;임대중&apos;으로 바뀌어요).
          </div>
        )}
        {delivery?.parcel === '택배' && !who?.notOurs && <div className="dlv-infoband">📦 택배로 보내는 건이에요.</div>}
        {delivery?.parcel === '퀵' && !who?.notOurs && <div className="dlv-infoband">🛵 퀵으로 보내는 건이에요.</div>}
        {delivery && <DeliveryBadges hints={delivery} who={who} showHead />}
        {loading ? (
          <div className="empty-state">불러오는 중…</div>
        ) : (
          <>
            <div className="form-grid">
              <div className="form-field">
                <label>업체명</label>
                <input value={company} onChange={(e) => setCompany(e.target.value)} />
              </div>
              <div className="form-field">
                <label>작성자</label>
                <select value={author} onChange={(e) => setAuthor(e.target.value)}>
                  <option value="">선택</option>
                  {[...new Set([author, ...people].filter(Boolean))].map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field full">
                <label>모델명</label>
                <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="예: 15Z90S-GP7YK 2대" />
              </div>
            </div>

            {warns.length > 0 && (
              <div className="pr-warn" role="alert">
                {warns.map((w) => (
                  <div key={w}>⚠️ {w}</div>
                ))}
                <button type="button" className="pr-warn-x" onClick={() => setWarns([])} aria-label="알림 닫기">
                  ×
                </button>
              </div>
            )}

            <div className="detail-section-title">
              기기 {units.length}대
              {!confirmMode && (
                <button type="button" className="chip" style={{ marginLeft: 8 }} onClick={() => setUnits([...units, blankUnit()])}>
                  + 줄 추가
                </button>
              )}
            </div>
            {confirmMode && linked && (
              <ConfirmUnits
                linked={linked}
                units={units}
                sentAt={sentAt}
                currentConfirmId={currentConfirmId}
                onClose={onClose}
              />
            )}
            <div style={{ display: confirmMode ? 'none' : 'grid', gap: 6 }}>
              {units.map((u, i) => (
                <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', paddingBottom: 8, borderBottom: '1px dashed var(--ink-100)' }}>
                  <span style={{ width: 22, color: 'var(--ink-400)' }}>{i + 1})</span>
                  <input
                    style={{ flex: '1 1 110px', minWidth: 0 }}
                    placeholder="자산번호"
                    value={u.assetId}
                    onChange={(e) => {
                      const v = e.target.value.toUpperCase();
                      setUnit(i, { assetId: v });
                      if (/^[A-Z]\d{4}$/.test(v)) void onAssetBlur(i, v);
                    }}
                    onBlur={() => onAssetBlur(i)}
                    onKeyDown={(e) => e.key === 'Enter' && onAssetBlur(i)}
                  />
                  <input
                    style={{ flex: '2 1 160px', minWidth: 0 }}
                    placeholder="시리얼"
                    value={u.serial}
                    onChange={(e) => {
                      touchedSerial.current.add(i);
                      setUnit(i, { serial: e.target.value });
                    }}
                    list={serialChoices[i] ? `serials-${i}` : undefined}
                  />
                  {serialChoices[i] && (
                    <datalist id={`serials-${i}`}>
                      {serialChoices[i].map((s) => (
                        <option key={s} value={s} />
                      ))}
                    </datalist>
                  )}
                  <button type="button" className="icon-btn danger" onClick={() => setUnits(units.filter((_, k) => k !== i))} title="줄 삭제">
                    ×
                  </button>
                  <div style={{ width: '100%', display: 'flex', gap: 6, paddingLeft: 28, flexWrap: 'wrap' }}>
                    <input style={{ flex: '2 1 160px', minWidth: 0 }} placeholder="모델명" value={u.model ?? ''} onChange={(e) => setUnit(i, { model: e.target.value })} />
                    <input style={{ flex: '1 1 100px', minWidth: 0 }} placeholder="구분(예: I5고사노)" value={u.gubun ?? ''} onChange={(e) => setUnit(i, { gubun: e.target.value })} />
                    <input style={{ flex: '3 1 200px', minWidth: 0 }} placeholder="사양(예: I7/12/16/512/X/4050)" value={u.spec ?? ''} onChange={(e) => setUnit(i, { spec: e.target.value })} />
                  </div>
                  {serialChoices[i] && !u.serial && (
                    <div style={{ width: '100%', fontSize: 11.5, color: 'var(--ink-400)', paddingLeft: 28 }}>
                      시리얼 후보 {serialChoices[i].length}개 — 시리얼 칸을 눌러 골라주세요.
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="detail-section-title">
              사진 {photos.length}장
              <button type="button" className="btn btn-primary" style={{ marginLeft: 8 }} disabled={!!uploading} onClick={() => fileRef.current?.click()}>
                {uploading || '📷 사진 올리기'}
              </button>
              {selected.size > 0 && (
                <button type="button" className="btn btn-ghost" style={{ marginLeft: 6 }} onClick={() => removePhotos([...selected])}>
                  선택 {selected.size}장 삭제
                </button>
              )}
              <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => onFiles(e.target.files)} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 6 }}>
              {photos.map((p, i) => (
                <div key={p.path} style={{ position: 'relative' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={p.url}
                    alt={`사진 ${i + 1}`}
                    onClick={() => setZoom(p)}
                    style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 6, cursor: 'zoom-in', border: selected.has(p.path) ? '3px solid var(--indigo-600)' : '1px solid var(--ink-200)' }}
                  />
                  <span style={{ position: 'absolute', top: 3, left: 3, background: 'rgba(0,0,0,.6)', color: '#fff', fontSize: 11, padding: '0 5px', borderRadius: 4 }}>{i + 1}</span>
                  <input
                    type="checkbox"
                    checked={selected.has(p.path)}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(p.path);
                      else next.delete(p.path);
                      setSelected(next);
                    }}
                    style={{ position: 'absolute', top: 4, right: 26 }}
                  />
                  <button
                    type="button"
                    onClick={() => removePhotos([p.path])}
                    style={{ position: 'absolute', top: 2, right: 2, border: 'none', background: 'rgba(220,38,38,.9)', color: '#fff', borderRadius: 4, cursor: 'pointer', fontSize: 11 }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            <div className="detail-section-title">
              출고 체크리스트 {checked.filter((c) => visibleLabels.includes(c)).length}/{visibleItems.length}
              <button type="button" className="chip" style={{ marginLeft: 8 }} onClick={() => setEditItems(!editItems)}>
                {editItems ? '편집 끝' : '항목 편집'}
              </button>
            </div>
            {[...new Set(['데스크탑&노트북', '모니터', '기타', ...visibleItems.map((x) => x.grp)])].map((grp) => {
              const items = visibleItems.filter((x) => x.grp === grp);
              if (!items.length) return null;
              const done = items.filter((x) => checked.includes(x.label)).length;
              return (
                <div key={grp} style={{ marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, margin: '4px 0 6px' }}>
                    {grp}
                    <span style={{ color: 'var(--ink-400)', fontWeight: 500 }}>
                      {done}/{items.length}
                    </span>
                    <button
                      type="button"
                      className="chip"
                      onClick={() =>
                        setChecked(
                          done === items.length
                            ? checked.filter((c) => !items.some((x) => x.label === c))
                            : [...new Set([...checked, ...items.map((x) => x.label)])],
                        )
                      }
                    >
                      {done === items.length ? '모두 해제' : '모두 체크'}
                    </button>
                  </div>
                  <div style={{ display: 'grid', gap: 4 }}>
                    {items.map(({ label }) => {
                      const on = checked.includes(label);
                      return (
                        <label
                          key={label}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            fontSize: 13,
                            padding: '5px 8px',
                            borderRadius: 6,
                            background: on ? '#f0fdf4' : 'var(--ink-50, #f8fafc)',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() => setChecked(on ? checked.filter((c) => c !== label) : [...checked, label])}
                          />
                          <span style={{ flex: 1 }}>{label}</span>
                          {editItems && (
                            <button
                              type="button"
                              className="icon-btn danger"
                              onClick={(e) => {
                                e.preventDefault();
                                removeItem(label);
                              }}
                              title="항목 삭제"
                            >
                              ×
                            </button>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {editItems && (
              <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                <select value={newGrp} onChange={(e) => setNewGrp(e.target.value)}>
                  <option>데스크탑&노트북</option>
                  <option>모니터</option>
                  <option>기타</option>
                </select>
                <input
                  value={newItem}
                  onChange={(e) => setNewItem(e.target.value)}
                  placeholder="새 체크 항목 (예: 바이오스 비밀번호 해제)"
                  style={{ flex: 1, minWidth: 180 }}
                />
                <button type="button" className="btn btn-ghost" onClick={addItem} disabled={!newItem.trim()}>
                  + 항목 추가
                </button>
              </div>
            )}

            <div className="form-field full" style={{ marginTop: 10 }}>
              <label>비고</label>
              <input value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </>
        )}

        {stockView && stockView.targets.length > 0 && (() => {
          const v = stockView;
          const pendingShown = v.pending.length > 0 && (v.pendingStale || stockWatched);
          // 예전부터 있던 [🔁 재고 다시 반영] 조건은 그대로 — 되돌려진 기기는 줄마다 따로 단추를 둠
          const needRetry = v.issues.length > 0 || pendingShown;
          const problem = needRetry || drifts.length > 0;
          const idle = !stockWatching && !stockRetrying && !refixing;
          return (
            <div
              role={problem && idle ? 'alert' : undefined}
              style={{
                marginTop: 10,
                padding: '10px 12px',
                borderRadius: 8,
                fontSize: 12.5,
                lineHeight: 1.55,
                border: `1px solid ${problem ? '#fdba74' : '#bbf7d0'}`,
                background: problem ? '#fff7ed' : '#f0fdf4',
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: 2 }}>
                📦 IT재고 반영 — {v.targets.length}대 중 {v.applied.length}대 임대중으로 바꿈
              </div>
              {stockWatching && <div>IT재고 위치를 바꾸는 중… {v.applied.length}/{v.targets.length} (창을 닫아도 계속돼요)</div>}
              {stockRetrying && <div>{stockRetrying}</div>}
              {refixing && <div>{refixing} 위치를 다시 임대중으로 바꾸는 중…</div>}
              {/* 되돌려진 기기가 있거나 **확인을 못 했으면** "모두 바꿨어요" 초록 글을 띄우지 않음 — 거짓말이 됨(2026-12-29) */}
              {idle && v.applied.length === v.targets.length && drifts.length === 0 && !driftsFailed && (
                <div style={{ color: '#166534' }}>✅ {v.targets.length}대 모두 IT재고 위치를 임대중으로 바꿨어요.</div>
              )}
              {drifts.map((d) => (
                <div key={`drift-${d.id}`} style={{ color: '#b45309', marginTop: 4 }}>
                  ⚠️ {d.id} — 반영한 뒤 위치가 바뀌었어요 (지금 {d.now || '빈칸'})
                  {idle && (
                    <button
                      type="button"
                      className="chip"
                      style={{ marginLeft: 6 }}
                      onClick={() => void refixStock(d.id)}
                      disabled={busy}
                    >
                      이 기기 다시 반영
                    </button>
                  )}
                </div>
              ))}
              {driftsFailed && (
                <div style={{ color: 'var(--ink-500)' }}>
                  지금 IT재고를 다 못 읽어서 되돌려진 기기가 있는지는 확인 못 했어요(위 숫자는 보고에 적힌 것이에요).
                </div>
              )}
              {v.issues.map((i) => (
                <div key={i.id} style={{ color: '#b45309' }}>
                  ⚠️ {i.id}: {i.message}
                </div>
              ))}
              {idle && v.pending.length > 0 && (
                <div style={{ color: pendingShown ? '#b45309' : 'var(--ink-500)' }}>
                  {pendingShown
                    ? `⚠️ 결과가 안 남은 기기 ${v.pending.length}대(${v.pending.join(', ')}) — 처리 중에 끊겼거나 IT재고에 없는 번호일 수 있어요.`
                    : `⏳ ${v.pending.length}대(${v.pending.join(', ')}) 처리 중이에요 — 잠시 뒤 창을 다시 열어 보세요.`}
                </div>
              )}
              {stockNotes.map((n) => (
                <div key={n} style={{ color: '#b45309' }}>
                  ⚠️ {n}
                </div>
              ))}
              {stockReadError && (
                <div style={{ color: 'var(--red-600)' }}>
                  반영 상태를 다시 읽지 못했어요({stockReadError}) — 위 숫자는 마지막으로 읽은 것이에요. 창을 닫았다 다시 열어 보세요.
                </div>
              )}
              {idle && needRetry && (
                <div style={{ marginTop: 6, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-ghost" onClick={retryStock} disabled={busy}>
                    🔁 재고 다시 반영
                  </button>
                  <span style={{ color: 'var(--ink-500)' }}>
                    카톡은 다시 안 보내요. 자산번호가 틀렸으면 위 기기 칸을 고친 뒤 [✏️ 고치기만(카톡 안 보냄)]을 눌러요.
                  </span>
                </div>
              )}
            </div>
          );
        })()}
        {alreadySent && (
          <div className="pr-warn" role="alert" style={{ marginTop: 8 }}>
            ⚠️ 이미 보냈어요 — 카톡을 또 보내지 않았어요. 고칠 게 있으면 [🔁 수정해서 다시 보내기]를 눌러 주세요.
          </div>
        )}
        {info && <div style={{ whiteSpace: 'pre-wrap', fontSize: 12.5, color: '#166534', marginTop: 8 }}>{info}</div>}
        {error && <div style={{ whiteSpace: 'pre-wrap', fontSize: 12.5, color: 'var(--red-600)', marginTop: 8 }}>{error}</div>}

        {!sentAt && !loading && (
          <div style={{ textAlign: 'right', marginTop: 8 }}>
            <button
              type="button"
              className="chip"
              disabled={busy}
              onClick={async () => {
                if (!confirm('카톡은 이미 나갔는데 표시만 안 된 경우에 써요.\n카톡은 다시 보내지 않고 "카톡 발송됨"으로만 표시할까요?')) return;
                setBusy(true);
                const r = await markPrepReportSent(event.id);
                setBusy(false);
                if (r.ok) onClose();
                else setError(r.error);
              }}
            >
              이미 카톡 보냄 → 발송됨으로 표시
            </button>
          </div>
        )}
        <div className="modal-footer" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy || !!uploading}>
            닫기
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => void saveDraft()} disabled={busy || loading}>
            임시 저장
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => send('fix')}
            disabled={busy || loading || !!uploading || stockWatching}
          >
            ✏️ 고치기만(카톡 안 보냄)
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => send('resend')}
            disabled={busy || loading || !!uploading || !sentAt || stockWatching}
            title={sentAt ? '' : '발송한 뒤에 쓸 수 있어요'}
          >
            🔁 수정해서 다시 보내기
          </button>
          <button
            type="button"
            className="btn btn-primary pr-send"
            onClick={() => send('send')}
            disabled={busy || loading || !!uploading || !!sentAt}
            title={sentAt ? '이미 발송했어요 — 수정해서 다시 보내기를 써주세요' : ''}
          >
            {busy ? '처리 중…' : sentAt ? '✅ 발송 완료' : '✅ 완료 · 카톡 발송'}
          </button>
        </div>
      </div>

      {ackAsk && (
        // 닫을 수 없는 확인 창 — 바깥을 눌러도 안 닫히고, [예]나 [취소]로만
        <div className="modal-overlay open pcb-overlay" role="alertdialog" aria-modal="true">
          <div className="modal pr-ack">
            <h2>한 번 확인해 주세요</h2>
            <div className="pr-ack-text">{ackAsk.error}</div>
            {ackAsk.need.includes('dropUnits') && ackAsk.dropped.length > 0 && (
              <ul className="pr-ack-list">
                {ackAsk.dropped.map((d, i) => (
                  <li key={`${d.assetId}-${d.serial}-${i}`}>
                    {d.assetId || '(자산번호 없음)'}
                    {d.serial ? ` · 시리얼 ${d.serial}` : ''}
                  </li>
                ))}
              </ul>
            )}
            <div className="modal-footer">
              <button type="button" className="btn btn-ghost" onClick={() => setAckAsk(null)}>
                취소
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const a = ackAsk;
                  setAckAsk(null);
                  if (a.mode === 'save') void saveDraft(a.need);
                  else void runSend(a.mode, a.need);
                }}
              >
                예, 이대로
              </button>
            </div>
          </div>
        </div>
      )}

      {zoom && (
        <PhotoLightbox
          photos={photos.map((p) => ({ url: p.url }))}
          startIndex={Math.max(0, photos.findIndex((p) => p.path === zoom.path))}
          title={company}
          onClose={() => setZoom(null)}
        />
      )}
    </div>
  );
}

/** 확인서 모드의 기기 목록 — 보기만. 고치기는 확인서에서 */
function ConfirmUnits({
  linked,
  units,
  sentAt,
  currentConfirmId,
  onClose,
}: {
  linked: LinkedReportSource;
  units: PrepUnit[];
  sentAt: string | null;
  currentConfirmId?: string;
  onClose: () => void;
}) {
  const sources = linked.confirms.filter((c) => c.unitCount > 0 || c.deviceSlots > 0);
  const sk = linked.skipped;
  return (
    <div className="pr-cu">
      <div className="pr-cu-head">
        📋 확인서 {sources.map((c) => c.docNo || '(순번 없음)').join(', ')}의 기기 {units.length}대를 보내요
        <span className="pr-cu-sub"> — 기기는 확인서에서 적고, 여기서는 보기만 해요.</span>
      </div>
      <div className="pr-cu-btns">
        {sources.map((c) =>
          c.confirmId === currentConfirmId ? (
            <button key={c.confirmId} type="button" className="btn btn-ghost pr-btn" onClick={onClose}>
              닫고 확인서에서 고치기
            </button>
          ) : (
            <Link key={c.confirmId} href={salesConfirmHref(c.confirmId)} className="btn btn-ghost pr-btn">
              확인서에서 고치기{sources.length > 1 ? ` (${c.docNo || '순번 없음'})` : ''} →
            </Link>
          ),
        )}
      </div>

      {units.length === 0 ? (
        <div className="empty-state">확인서에 기기가 없어요. 확인서에서 자산번호·시리얼을 먼저 적어 주세요.</div>
      ) : (
        <ol className="pr-cu-list">
          {units.map((u, i) => (
            <li key={`${u.assetId}-${u.serial}-${i}`} className="pr-cu-item">
              <div className="pr-cu-line">
                <span className="pr-cu-no">{i + 1})</span>
                <b>{u.assetId || '자산번호 없음'}</b>
                <span className="pr-cu-serial">{u.serial ? `시리얼 ${u.serial}` : '시리얼 없음'}</span>
              </div>
              {(u.model || u.gubun || u.spec) && (
                <div className="pr-cu-sub2">{[u.model, u.gubun, u.spec].filter(Boolean).join(' · ')}</div>
              )}
            </li>
          ))}
        </ol>
      )}

      {linked.reportOnly.length > 0 && (
        <div className="pr-warn" role="alert">
          ⚠️ 보고에만 적혀 있는 기기 {linked.reportOnly.length}대(
          {linked.reportOnly.map((r) => r.assetId || r.serial).join(', ')})는 확인서에 없어요. 이대로 저장·발송하면 이 기기는 빠져요.
          확인서 화면 &lsquo;출고 준비&rsquo; 상자의 [보고 기기를 확인서로 옮기기]를 먼저 눌러 주세요.
        </div>
      )}
      {linked.copyReports.map((c) => (
        <div key={c.eventId} className="pr-warn" role="alert">
          ⚠️ 같은 확인서의 다른 일정({c.date} {c.title})에서 이미 보고를 보냈어요. 또 보내면 카톡이 두 번 가요.
        </div>
      ))}
      {sentAt && linked.changedSinceSent && (
        <div className="pr-warn" role="alert">
          ⚠️ 보고를 보낸 뒤 확인서의 기기가 바뀌었어요. 카톡·IT재고는 저절로 안 바뀌어요 — 다시 알리려면 [🔁 수정해서 다시 보내기]를 눌러 주세요.
        </div>
      )}
      {linked.excluded.map((x) => (
        <div key={x.confirmId} className="pr-note">
          확인서 {x.docNo || '(순번 없음)'}는 보고 기기에서 빠져요 — {EXCLUDED_TEXT[x.reason]}.
        </div>
      ))}
      {sk.orphan > 0 && <div className="pr-note">{sk.orphan}칸은 영업에서 빠진 칸이라 안 넣었어요.</div>}
      {sk.empty > 0 && <div className="pr-note">{sk.empty}칸은 아직 자산번호·시리얼이 비어 있어서 안 넣었어요.</div>}
      {sk.dupe > 0 && <div className="pr-note">같은 기기가 {sk.dupe}번 더 적혀 있어서 한 번만 넣었어요.</div>}
      {sk.svc > 0 && <div className="pr-note">유지보수·소프트웨어 {sk.svc}칸은 완료 보고에 안 넣어요.</div>}
    </div>
  );
}
