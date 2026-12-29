'use client';

import { useEffect, useRef, useState } from 'react';
import SpecSlotsEditor, { type SpecEditorResult } from '@/components/inventory/SpecSlotsEditor';
import { resizeImageFile } from '@/lib/imageResize';
import { gubunFromLabel } from '@/lib/inventory/gubunRule';
import { scanLabelImage } from '@/lib/ocrClient';
import {
  blankFillFields,
  checkFillValue,
  RECEIVING_MODEL_MAX,
  type CompleteFillField,
  type CompleteFills,
  type ReceivingEntry,
} from '@/lib/receiving';
import { reportUnitFrom } from '@/lib/receivingReport/message';
import { applyPhotoScans, assetKey, type PhotoOutcome, type PhotoScan } from '@/lib/receivingScan';
import { isLikelyAssetId } from '@/lib/stocktake';
import { BRAND_MAX, BRANDS, CATEGORIES } from '@/lib/types';
import ReceivingReportBox from './ReceivingReportBox';
import { useReceivingPhotos } from './useReceivingPhotos';
import { useOverlayClose } from '@/lib/useOverlayClose';

type Row = {
  id: string;
  seq: number;
  category: string;
  brand: string;
  model: string;
  quantity: number;
  originalLocation: string;
  assetId: string;
  serialNumber: string;
  /** 입고 줄에 이미 적힌 사양(PC라벨) — 있으면 이 창 사양은 이 줄에 안 들어감 */
  specLabel: string;
  /** 창을 열 때 입고 줄에 비어 있던 품목·브랜드·모델명 — 이 칸만 창에서 적고(category·brand·model 에), 보낼 때 fills 로 */
  blank: CompleteFillField[];
};

/**
 * specLabel = 이 창 PC 사양을 이 줄에 같이 넣을 때만(빈 줄의 노트북·데스크탑). 없으면 줄에 저장된 사양 그대로.
 * fills = 입고 줄에 비어 있던 필수값을 이 창에서 적은 것(그런 줄만 — 빈 칸 없는 줄은 칸 자체가 없음, 예전과 같음)
 */
export type CompleteUpdate = {
  id: string;
  location: string;
  assetId: string;
  serialNumber: string;
  specLabel?: string;
  fills?: CompleteFills;
};

const isPcCategory = (c: string) => c === '노트북' || c === '데스크탑';

type Props = {
  open: boolean;
  entries: ReceivingEntry[];
  locations: string[];
  pending: boolean;
  onClose: () => void;
  /** report = 카톡 보고를 켠 경우만(사진 폴더 id·작성자·특이사항) — 보내기는 부른 쪽이 입고완료 뒤에 */
  onSubmit: (updates: CompleteUpdate[], report: CompleteReport | null) => void;
};

export type CompleteReport = { id: string; author: string; note: string };

/** 마지막 사진 스캔 결과 — 사진마다 어디에 들어갔는지·왜 못 넣었는지(lib/receivingScan.ts) */
type ScanReport = { outcomes: PhotoOutcome[]; names: string[]; multiModel: boolean };

const SCAN_OPTIONS = {
  isAssetId: isLikelyAssetId,
  needsAsset: (r: Row) => r.category !== '기타주변기기',
};

/** 화면에 보일 "못 넣은 이유" — 줄에 들어간 사진(filled·already)은 null */
function outcomeProblem(o: PhotoOutcome): string | null {
  switch (o.kind) {
    case 'filled':
    case 'already':
      return null;
    case 'error':
      return `읽기 실패 — ${o.error.slice(0, 120)}`;
    case 'unreadable':
      return o.raw
        ? `자산번호 꼴이 아니에요(읽은 글자 "${o.raw.slice(0, 30)}") — 직접 입력하거나 다시 찍어 주세요.`
        : '자산번호 스티커를 못 읽었어요 — 직접 입력하거나 다시 찍어 주세요.';
    case 'duplicate':
      return `${o.samePhoto}번째 사진과 같은 번호(${o.assetId})라 한 번만 넣었어요.`;
    case 'noRoom':
      return `${o.assetId} — 넣을 빈 줄이 없어요(고른 건보다 사진이 많아요).`;
  }
}

function rowsFromEntries(entries: ReceivingEntry[]): Row[] {
  return entries.map((e) => {
    const blank = blankFillFields(e);
    return {
      id: e.id,
      seq: e.seq,
      // 빈 칸으로 연 칸은 '' 에서 시작(공백만 있던 값이 입력칸에 남지 않게)
      category: blank.includes('category') ? '' : e.category,
      brand: blank.includes('brand') ? '' : e.brand,
      model: blank.includes('model') ? '' : e.model,
      quantity: e.quantity,
      originalLocation: e.location,
      assetId: e.assetId,
      serialNumber: e.serialNumber,
      specLabel: e.specLabel ?? '',
      blank,
    };
  });
}

/** 빈 칸을 채울 줄의 이름 — 창을 열 때 입고 줄 값(순번 · 품목 · 브랜드 모델 · 자산번호/수량) */
function fillRowName(e: ReceivingEntry | undefined, r: Row): string {
  const category = e?.category.trim() || '품목 빈칸';
  const name = [e?.brand.trim(), e?.model.trim()].filter(Boolean).join(' ') || '모델명 빈칸';
  const tail = r.category === '기타주변기기' ? ` · ${r.quantity}개` : e?.assetId.trim() ? ` · ${e.assetId.trim()}` : '';
  return `순번 ${r.seq} · ${category} · ${name}${tail}`;
}

export default function ReceivingCompleteModal({ open, entries, locations, pending, onClose, onSubmit }: Props) {
  const [location, setLocation] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [scanProgress, setScanProgress] = useState<{ done: number; total: number } | null>(null);
  const [scanReport, setScanReport] = useState<ScanReport | null>(null);
  // 이 창 PC 사양(G6) — 사양이 빈 노트북·데스크탑 줄에 같이 들어감. 비워도 입고완료는 됨
  const [pcSpec, setPcSpec] = useState<SpecEditorResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // 스캔 한 번마다 번호 — 창을 닫거나 다시 열면 바뀌어, 돌던 스캔이 새 창의 줄을 덮어쓰지 않고 멈춤
  const scanRunRef = useRef(0);
  // 창을 연 순간의 값 — 사람이 뭔가 적었는지(dirty) 보려고 담아 둠(2026-12-29)
  const openedSnap = useRef('');
  // 입고 보고 카톡 상자 — 창을 열 때 보고 id 를 받고 닫으면 정리(사진 폴더는 [취소]·카톡 끄고 [확인]일 때만 지움)
  const rr = useReceivingPhotos();
  const { begin: beginReport, end: endReport } = rr;
  useEffect(() => {
    if (open) void beginReport();
    else endReport();
  }, [open, beginReport, endReport]);

  useEffect(() => {
    scanRunRef.current++;
    if (open) {
      const nextRows = rowsFromEntries(entries);
      const nextLoc = entries.find((e) => e.location.trim())?.location ?? '';
      setRows(nextRows);
      setLocation(nextLoc);
      setScanReport(null);
      setScanProgress(null);
      setPcSpec(null);
      openedSnap.current = JSON.stringify([nextRows, nextLoc]);
    }
    // entries는 매 렌더 새 배열이라 open에만 반응 — 모달이 열릴 때 한 번만 초기화합니다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  /**
   * 적던 값·올린 사진이 있으면 바깥을 눌러도 안 닫음 — 닫으면 handleCancel() 이 사진 폴더까지 지우던
   * 신고(2026-12-29). 닫으려면 창 아래 `취소`(또는 `닫기`).
   */
  const dirty =
    JSON.stringify([rows, location]) !== openedSnap.current ||
    Boolean(pcSpec?.changed) ||
    rr.photos.length > 0;
  const overlay = useOverlayClose(() => {
    if (!pending && !dirty) handleCancel();
  });

  if (!open || entries.length === 0) return null;

  const allConsumable = entries.every((e) => e.category === '기타주변기기');
  const neededRows = rows.filter((r) => r.category !== '기타주변기기');
  const blankPcRows = rows.filter((r) => isPcCategory(r.category) && r.specLabel.trim() === '');
  const filledPcRows = rows.filter((r) => isPcCategory(r.category) && r.specLabel.trim() !== '');
  const blankPcCategories = Array.from(new Set(blankPcRows.map((r) => r.category)));
  const pcSpecLabel = pcSpec && !pcSpec.error ? pcSpec.label : '';

  function setRowField(id: string, field: 'assetId' | 'serialNumber' | CompleteFillField, value: string) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
  }

  // 입고 줄에 비어 있던 필수값(품목·브랜드·모델명) — 이 창에서 적어야 [확인](서버도 같은 검사 checkFillValue 로 다시)
  const fillRows = rows.filter((r) => r.blank.length > 0);
  const fillProblems = fillRows.flatMap((r) =>
    r.blank.flatMap((f) => {
      const checked = checkFillValue(f, r[f]);
      if (!checked.ok) return [checked.error];
      return checked.value ? [] : [''];
    }),
  );
  const fillEmptyCount = fillProblems.filter((p) => p === '').length;
  const fillErrors = Array.from(new Set(fillProblems.filter((p) => p !== '')));
  const entryById = new Map(entries.map((e) => [e.id, e]));

  /**
   * 사진을 한 장씩 읽고, 읽을 때마다 "시작 때 줄 + 지금까지 읽은 사진 전부"로 자리를 처음부터 다시 정함
   * (lib/receivingScan.ts applyPhotoScans — 규칙·예전 문제는 그 파일 맨 위). 스캔 중엔 줄 입력칸·확인을 잠가
   * 시작 때 줄(base)이 그대로임. 못 넣은 사진은 번호·이유를 남김(예전엔 숫자만 → 어느 기기가 빠졌는지 몰랐음).
   */
  async function handleScanFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    void rr.addFiles(files); // 스캔한 사진은 입고 보고 사진으로도 올림(글자 읽기와 따로 — 아래 스캔 로직은 그대로)
    const run = ++scanRunRef.current;
    const base = rows;
    const names = files.map((f) => f.name);
    const scans: PhotoScan[] = [];
    setScanProgress({ done: 0, total: files.length });
    setScanReport(null);

    try {
      for (let i = 0; i < files.length; i++) {
        let scan: PhotoScan;
        try {
          const { base64, mediaType } = await resizeImageFile(files[i]);
          const result = await scanLabelImage(base64, mediaType);
          scan = result.ok
            ? {
                photo: i + 1,
                ok: true,
                assetId: result.fields.assetId,
                serialNumber: result.fields.serialNumber,
                model: result.fields.model,
              }
            : { photo: i + 1, ok: false, error: result.error };
        } catch (err) {
          scan = { photo: i + 1, ok: false, error: err instanceof Error ? err.message : '사진을 처리하지 못했어요.' };
        }
        if (scanRunRef.current !== run) return; // 창을 닫았거나 다시 열었음 — 남은 사진은 안 읽음
        scans.push(scan);
        const applied = applyPhotoScans(base, scans, SCAN_OPTIONS);
        setRows(applied.rows);
        setScanReport({ outcomes: applied.outcomes, names, multiModel: applied.multiModel });
        setScanProgress({ done: i + 1, total: files.length });
      }
    } finally {
      if (scanRunRef.current === run) setScanProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  const filledCount = neededRows.filter((r) => r.assetId.trim()).length;
  const missingCount = neededRows.length - filledCount;
  // 품목이 비어 있던 줄을 이 창에서 전부 기타주변기기로 고르면 위치가 필요 없음(기타주변기기는 원래 위치 그대로 — buildUpdates)
  const locationReady =
    allConsumable || location.trim() !== '' || (rows.length > 0 && rows.every((r) => r.category === '기타주변기기'));
  const scanning = scanProgress !== null;
  const reportOn = rr.phase === 'ready' && rr.enabled && entries.length <= rr.maxUnits;
  const reportReady = !reportOn || (rr.author.trim() !== '' && rr.uploading === null);
  const pcSpecOk = blankPcRows.length === 0 || !pcSpec?.error;
  const fillsReady = fillProblems.length === 0;
  const canSubmit = !pending && !scanning && locationReady && missingCount === 0 && reportReady && pcSpecOk && fillsReady;

  // 줄마다 "몇 번째 사진으로 채웠나" — 사람이 그 뒤 번호를 고쳤으면(번호가 달라지면) 표시 안 함
  const photoByRow = new Map<string, { photo: number; checkModel: boolean }>();
  for (const o of scanReport?.outcomes ?? []) {
    if (o.kind !== 'filled' && o.kind !== 'already') continue;
    const row = rows.find((r) => r.id === o.rowId);
    if (!row || assetKey(row.assetId) !== assetKey(o.assetId)) continue;
    photoByRow.set(o.rowId, {
      photo: o.photo,
      checkModel: o.kind === 'filled' && o.by === 'order' && !!scanReport?.multiModel,
    });
  }
  const scanProblems = (scanReport?.outcomes ?? []).flatMap((o) => {
    const reason = outcomeProblem(o);
    return reason ? [{ photo: o.photo, name: scanReport?.names[o.photo - 1] ?? '', reason }] : [];
  });
  const scanPlaced = (scanReport?.outcomes.length ?? 0) - scanProblems.length;

  function buildUpdates(): CompleteUpdate[] {
    return rows.map((r): CompleteUpdate => {
      // 비어 있던 칸만 보냄(빈 칸 없는 줄은 fills 자체가 없음 — 예전과 같은 요청)
      const fills: CompleteFills | undefined =
        r.blank.length > 0 ? Object.fromEntries(r.blank.map((f) => [f, r[f].trim()])) : undefined;
      if (r.category === '기타주변기기') {
        const consumable: CompleteUpdate = { id: r.id, location: r.originalLocation, assetId: r.assetId, serialNumber: r.serialNumber };
        if (fills) consumable.fills = fills;
        return consumable;
      }
      const base: CompleteUpdate = { id: r.id, location, assetId: r.assetId.trim(), serialNumber: r.serialNumber.trim() };
      // 이 창 사양은 사양이 빈 노트북·데스크탑 줄에만(이미 사양 있는 줄·다른 품목은 안 건드림)
      if (isPcCategory(r.category) && r.specLabel.trim() === '' && pcSpecLabel) base.specLabel = pcSpecLabel;
      if (fills) base.fills = fills;
      return base;
    });
  }

  function handleSubmit() {
    const updates = buildUpdates();
    if (reportOn && rr.reportId) {
      onSubmit(updates, { id: rr.reportId, author: rr.author.trim(), note: rr.note.trim() });
      return;
    }
    rr.discardFolder(); // 카톡 보고를 안 하면 올려 둔 사진은 쓸 곳이 없음 — 폴더 정리
    onSubmit(updates, null);
  }

  function handleCancel() {
    rr.cancel(); // 올린 사진 폴더 지움(안 보낸 보고)
    onClose();
  }

  /** 미리보기용 기기 사본 — 창에 적힌 위치·자산번호 기준(서버는 저장된 값으로 다시 만듦) */
  function previewUnits() {
    return entries.map((e) => {
      const r = rows.find((x) => x.id === e.id);
      // 이 창에서 채운 빈 칸(품목·브랜드·모델명)도 미리 보기에 — 빈 칸 없는 줄은 {} 라 예전 그대로
      const filled: CompleteFills = r ? Object.fromEntries(r.blank.map((f) => [f, r[f].trim()])) : {};
      const consumable = (filled.category ?? e.category) === '기타주변기기';
      return reportUnitFrom({
        ...e,
        ...filled,
        location: consumable ? e.location : location,
        assetId: r?.assetId.trim() ?? e.assetId,
        serialNumber: r?.serialNumber.trim() ?? e.serialNumber,
      });
    });
  }

  return (
    <div className="modal-overlay open" {...overlay}>
      <div className="modal" style={{ width: '620px' }}>
        <h2>입고완료 처리</h2>
        <div className="sub">
          {allConsumable
            ? `선택한 ${entries.length}건을 재고에 반영(입고완료 처리)하시겠습니까?`
            : `위치와 자산번호를 입력하고 재고에 반영(입고완료 처리)하시겠습니까?`}
        </div>

        {/* 입고 줄에 비어 있던 필수값 — 그런 줄이 있을 때만(없으면 이 상자 자체가 없음 — 예전 화면 그대로) */}
        {fillRows.length > 0 && (
          <div className="rcv-fix" role="group" aria-label="입고 대장에 비어 있는 칸 채우기">
            <div className="rcv-fix-title">
              입고 대장에 비어 있는 칸이 있어요{' '}
              <span className="rcv-fix-sub">— 여기 적으면 입고 대장에 저장되고, IT재고에 새로 들어가는 기기는 이 값으로 들어가요</span>
            </div>
            {fillRows.map((r) => (
              <div key={r.id} className="rcv-fix-row">
                <div className="rcv-fix-name">{fillRowName(entryById.get(r.id), r)}</div>
                <div className="rcv-fix-fields">
                  {r.blank.includes('category') && (
                    <div className="form-field">
                      <label>
                        품목 <span className="required">*</span>
                      </label>
                      <select
                        value={r.category}
                        onChange={(e) => setRowField(r.id, 'category', e.target.value)}
                        disabled={pending || scanning}
                      >
                        <option value="">품목 선택</option>
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {r.blank.includes('brand') && (
                    <div className="form-field">
                      <label>
                        브랜드 <span className="required">*</span>
                      </label>
                      <input
                        value={r.brand}
                        list="rcv-fix-brand-options"
                        maxLength={BRAND_MAX}
                        autoComplete="off"
                        placeholder="예: 삼성 · 조립PC"
                        onChange={(e) => setRowField(r.id, 'brand', e.target.value)}
                        disabled={pending || scanning}
                      />
                    </div>
                  )}
                  {r.blank.includes('model') && (
                    <div className="form-field">
                      <label>
                        모델명 <span className="required">*</span>
                      </label>
                      <input
                        value={r.model}
                        maxLength={RECEIVING_MODEL_MAX}
                        autoComplete="off"
                        placeholder="예: EliteBook 840 G7"
                        onChange={(e) => setRowField(r.id, 'model', e.target.value)}
                        disabled={pending || scanning}
                      />
                    </div>
                  )}
                </div>
              </div>
            ))}
            <datalist id="rcv-fix-brand-options">
              {BRANDS.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
            {fillEmptyCount > 0 && <div className="rcv-fix-hint">빈 칸 {fillEmptyCount}개를 적어야 [확인]을 누를 수 있어요.</div>}
            {fillErrors.map((msg) => (
              <div key={msg} className="rcv-fix-hint rcv-fix-error">
                {msg}
              </div>
            ))}
          </div>
        )}

        {allConsumable ? (
          <div style={{ marginTop: '14px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {rows.map((r) => (
              <div
                key={r.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '13px',
                  padding: '6px 8px',
                  background: 'var(--ink-50)',
                  borderRadius: '6px',
                }}
              >
                <span>
                  {r.brand} {r.model}
                </span>
                <span style={{ color: 'var(--ink-500)' }}>{r.quantity}개</span>
              </div>
            ))}
          </div>
        ) : (
          <>
            <div className="form-grid" style={{ marginTop: '10px' }}>
              <div className="form-field full">
                <label>
                  위치 <span className="required">*</span>
                </label>
                <select value={location} onChange={(e) => setLocation(e.target.value)}>
                  <option value="">위치 선택</option>
                  {locations.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {blankPcRows.length > 0 && (
              <div className="rcv-pcspec" style={{ margin: '10px 0 4px' }}>
                <div style={{ fontSize: '12.5px', fontWeight: 700, marginBottom: '4px' }}>
                  이 창 PC 사양 <span style={{ fontWeight: 400, color: 'var(--ink-400)' }}>(사양이 빈 {blankPcRows.length}대에 같이 들어가요)</span>
                </div>
                <SpecSlotsEditor
                  before=""
                  category={blankPcCategories[0]}
                  allowBlank
                  disabled={pending}
                  onChange={setPcSpec}
                />
                {blankPcCategories.length > 1 && pcSpec && !pcSpec.error && (
                  <div style={{ fontSize: '12.5px', color: 'var(--ink-700, #334155)', marginTop: '2px' }}>
                    구분({blankPcCategories[1]}):{' '}
                    <b>{gubunFromLabel(blankPcCategories[1] as '노트북' | '데스크탑', pcSpec.label) || '(비어 있음)'}</b>{' '}
                    <span style={{ color: 'var(--ink-400)' }}>(사양으로 자동 계산)</span>
                  </div>
                )}
                {pcSpecLabel === '' && (
                  <div
                    role="status"
                    style={{ background: '#ffedd5', color: '#9a3412', borderRadius: '8px', padding: '7px 10px', marginTop: '6px', fontSize: '12.5px', lineHeight: 1.5 }}
                  >
                    사양을 안 적어도 입고완료는 돼요. 다만 IT재고 구분이 비어요(노트북) / &apos;확인필요&apos;(데스크탑) — 나중에 IT 재고 수정에서 적어도 돼요.
                  </div>
                )}
                <div style={{ fontSize: '11.5px', color: 'var(--ink-400)', marginTop: '4px' }}>
                  IT재고에 이미 있는 자산(귀환 기기)은 사양을 바꾸지 않아요.
                  {filledPcRows.length > 0 && ` 사양이 이미 적힌 ${filledPcRows.length}대는 그 값 그대로예요.`}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '12px 0' }}>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={handleScanFiles}
              />
              <button
                type="button"
                className="btn btn-ghost"
                disabled={scanning}
                onClick={() => fileInputRef.current?.click()}
              >
                {scanProgress ? `인식 중… (${scanProgress.done}/${scanProgress.total})` : '📷 사진으로 스캔해서 채우기'}
              </button>
              <span style={{ fontSize: '11.5px', color: 'var(--ink-400)' }}>
                스티커 사진 한 장에 기기 하나씩 — 빈 칸에 위에서부터 채우고, 못 넣은 사진은 번호로 알려 드려요
              </span>
            </div>
            {scanReport && scanReport.outcomes.length > 0 && (
              <div
                className={scanProblems.length > 0 ? 'setup-alert' : undefined}
                style={
                  scanProblems.length > 0
                    ? { marginBottom: '10px' }
                    : { marginBottom: '10px', fontSize: '12.5px', color: 'var(--ink-500)' }
                }
              >
                사진 {scanReport.outcomes.length}장 중 {scanPlaced}장을 넣었어요
                {scanProblems.length > 0 ? ` · 못 넣은 사진 ${scanProblems.length}장:` : '.'}
                {scanProblems.length > 0 && (
                  <ul style={{ margin: '4px 0 0', paddingLeft: '18px', fontWeight: 500 }}>
                    {scanProblems.map((p) => (
                      <li key={p.photo}>
                        {p.photo}번째 사진{p.name ? ` (${p.name.slice(0, 40)})` : ''} — {p.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {missingCount > 0 && (
              <div className="setup-alert" style={{ marginBottom: '10px' }}>
                ⚠️ {neededRows.length}대 중 {filledCount}대만 입력됐어요. {missingCount}대 더 입력해주세요.
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '40vh', overflowY: 'auto' }}>
              {rows.map((r) =>
                r.category === '기타주변기기' ? (
                  <div key={r.id} style={{ fontSize: '12.5px', color: 'var(--ink-500)', padding: '6px 2px' }}>
                    {r.brand} {r.model} — 소모성 재고라 자산번호/위치 입력 없이 완료돼요.
                  </div>
                ) : (
                  // 핸드폰(≤640px)에선 모델이 위 한 줄, 자산번호·시리얼이 아래 두 칸(.rcv-scan-row — globals.css)
                  <div key={r.id} className="rcv-scan-row">
                    <span className="rcv-scan-label">
                      {r.brand} {r.model}
                      {isPcCategory(r.category) && r.specLabel.trim() !== '' && (
                        <span style={{ display: 'block', fontSize: '11px', color: 'var(--ink-400)', opacity: 0.8 }}>
                          사양 {r.specLabel}
                        </span>
                      )}
                      {photoByRow.has(r.id) && (
                        <span style={{ display: 'block', fontSize: '11px', color: 'var(--ink-400)' }}>
                          📷 {photoByRow.get(r.id)?.photo}번째 사진
                          {photoByRow.get(r.id)?.checkModel && (
                            <span style={{ color: 'var(--red-600)' }}> · 모델 확인</span>
                          )}
                        </span>
                      )}
                    </span>
                    <input
                      value={r.assetId}
                      onChange={(e) => setRowField(r.id, 'assetId', e.target.value)}
                      placeholder="자산번호 *"
                      disabled={scanning}
                    />
                    <input
                      value={r.serialNumber}
                      onChange={(e) => setRowField(r.id, 'serialNumber', e.target.value)}
                      placeholder="시리얼번호"
                      disabled={scanning}
                    />
                  </div>
                ),
              )}
            </div>
          </>
        )}

        <ReceivingReportBox rr={rr} disabled={pending} showToggle unitCount={entries.length} getUnits={previewUnits} />
        {reportOn && rr.author.trim() === '' && (
          <div className="rr-hint" style={{ marginTop: '6px' }}>카톡 보고를 보내려면 작성자를 적어 주세요(안 보내려면 위 체크를 끄세요).</div>
        )}

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={handleCancel} disabled={pending}>
            취소
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSubmit} disabled={!canSubmit}>
            {pending ? '처리 중…' : reportOn ? '확인 · 재고 반영 + 카톡' : '확인'}
          </button>
        </div>
      </div>
    </div>
  );
}
