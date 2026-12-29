'use client';

import { useEffect, useState } from 'react';
import { createAndCompleteReceivingBatch } from '@/app/receiving/actions';
import { sendReceivingReport } from '@/app/receiving/reportActions';
import PasteDropZone from '@/components/PasteDropZone';
import { normalizeWonInput } from '@/lib/currency';
import { resizeImageFile } from '@/lib/imageResize';
import { scanLabelImage } from '@/lib/ocrClient';
import { RECEIVING_KINDS, type ReceivingInput } from '@/lib/receiving';
import { buildDupCandidates, dupCandidatesCapped, type DupGroup } from '@/lib/receivingDuplicate';
import { reportUnitFrom } from '@/lib/receivingReport/message';
import { CATEGORIES } from '@/lib/types';
import { findPendingDuplicates } from '@/app/receiving/dupActions';
import ReceivingDupDialog, { type DupAnswer } from './ReceivingDupDialog';
import ReceivingReportBox from './ReceivingReportBox';
import { describeSendResult, useReceivingPhotos } from './useReceivingPhotos';
import { useOverlayClose } from '@/lib/useOverlayClose';

type Row = { assetId: string; serialNumber: string };

type Header = {
  kind: string;
  category: string;
  brand: string;
  model: string;
  vendor: string;
  purchasePrice: string;
  location: string;
  manager: string;
};

const BLANK_HEADER: Header = {
  kind: '구매입고예정',
  category: CATEGORIES[0],
  brand: '',
  model: '',
  vendor: '',
  purchasePrice: '',
  location: '',
  manager: '',
};

/** 입고대기 중복 조회가 실패했을 때 — 등록은 막지 않고(설계 §8 S6) 등록 알림 뒤에 덧붙이는 안내 */
const DUP_CHECK_FAILED =
  '입고대기에 같은 모델이 있는지는 확인하지 못했어요 — 입고 대장 목록에서 겹치는 줄이 없는지 한 번 봐 주세요.';

/** 서로 다른 기기가 너무 많아 앞쪽만 물어봤을 때 — 등록은 막지 않고 덧붙이는 안내 */
const DUP_CHECK_PARTIAL =
  '한 번에 넣는 기기가 아주 많아 앞쪽만 확인했어요 — 입고 대장 목록에서 겹치는 줄이 없는지 한 번 봐 주세요.';

/** "P3613  0YR6HNCL803630H" 같은 줄들을 자산번호/시리얼 쌍으로 파싱합니다. */
function parsePairsFromText(text: string): Row[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const tokens = line.split(/\s+/);
      return { assetId: tokens[0] ?? '', serialNumber: tokens[1] ?? '' };
    })
    .filter((r) => r.assetId);
}

export default function PhotoBatchImportModal({
  open,
  locations,
  onClose,
  onDone,
  onReportChanged,
}: {
  open: boolean;
  locations: string[];
  onClose: () => void;
  onDone: (msg: string, warn?: boolean) => void;
  /** 입고 보고(카톡)가 저장된 뒤 — 부른 쪽이 📨 목록을 새로 읽음 */
  onReportChanged?: () => void;
}) {
  const [header, setHeader] = useState<Header>(BLANK_HEADER);
  const [rows, setRows] = useState<Row[]>([]);
  const [pastedText, setPastedText] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // 입고대기 중복 확인 창 — [등록]을 누를 때 한 번만 조회(이 길은 등록과 동시에 입고완료되어 IT재고 시트에 바로 쓰므로
  // **등록을 시작하기 전에** 묻고 멈춥니다 — 사용자 답 A5)
  const [dupReq, setDupReq] = useState<{ groups: DupGroup[]; totalInputs: number; truncated: boolean; resolve: (a: DupAnswer) => void } | null>(
    null,
  );
  // 입고 보고 카톡 상자 — 스캔한 사진이 보고 사진으로도 올라감
  const rr = useReceivingPhotos();
  const { begin: beginReport, end: endReport } = rr;
  useEffect(() => {
    if (open) void beginReport();
    else endReport();
  }, [open, beginReport, endReport]);

  /**
   * 적은 값·읽은 줄·올린 사진이 있으면 바깥을 눌러도 안 닫음 — 닫으면 handleCancel() 이
   * 사진 폴더까지 지우던 신고(2026-12-29). 닫으려면 창 아래 `취소`(또는 `닫기`).
   */
  const dirty =
    rows.length > 0 ||
    pastedText.trim() !== '' ||
    JSON.stringify(header) !== JSON.stringify(BLANK_HEADER) ||
    rr.photos.length > 0;
  const overlay = useOverlayClose(() => {
    if (!submitting && !dirty) handleCancel();
  });

  if (!open) return null;

  const reportOn = rr.phase === 'ready' && rr.enabled && rows.length <= rr.maxUnits;
  const reportReady = !reportOn || (rr.author.trim() !== '' && rr.uploading === null);

  function setHeaderField<K extends keyof Header>(key: K, value: Header[K]) {
    setHeader((prev) => ({ ...prev, [key]: value }));
  }

  async function scanFiles(files: File[]) {
    void rr.addFiles(files); // 입고 보고 사진으로도 올림(글자 읽기와 따로)
    setProgress({ done: 0, total: files.length });
    const next: Row[] = [];
    for (let i = 0; i < files.length; i++) {
      try {
        const { base64, mediaType } = await resizeImageFile(files[i]);
        const result = await scanLabelImage(base64, mediaType);
        if (result.ok) {
          next.push({ assetId: result.fields.assetId, serialNumber: result.fields.serialNumber });
        }
      } catch {
        // 한 장 실패해도 나머지는 계속 진행 — 실패분은 빈 행으로 추가해 사람이 직접 채우게 함
        next.push({ assetId: '', serialNumber: '' });
      }
      setProgress({ done: i + 1, total: files.length });
    }
    setRows((prev) => [...prev, ...next]);
    setProgress(null);
  }

  function applyPastedText() {
    const parsed = parsePairsFromText(pastedText);
    if (parsed.length === 0) return;
    setRows((prev) => [...prev, ...parsed]);
    setPastedText('');
  }

  function updateRow(i: number, patch: Partial<Row>) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  function removeRow(i: number) {
    setRows((prev) => prev.filter((_, idx) => idx !== i));
  }

  function handleClose() {
    setHeader(BLANK_HEADER);
    setRows([]);
    setPastedText('');
    onClose();
  }

  /** [취소]·바깥 누름 — 올린 사진 폴더도 지움(안 보낸 보고) */
  function handleCancel() {
    rr.cancel();
    handleClose();
  }

  /** 미리보기용 기기 사본 — 위 공통 정보 + 줄(서버는 입고완료 뒤 저장된 값으로 다시 만듦) */
  function previewUnits() {
    const now = new Date().toISOString();
    return rows.map((r) =>
      reportUnitFrom({
        id: '',
        kind: header.kind,
        category: header.category,
        brand: header.brand,
        model: header.model,
        assetId: r.assetId.trim(),
        serialNumber: r.serialNumber.trim(),
        location: header.location,
        vendor: header.vendor,
        quantity: 1,
        manager: header.manager,
        createdAt: now,
      }),
    );
  }

  /** 등록 직전 "입고대기에 같은 기기가 있나" 한 번. 없거나 조회 실패면 'proceed'(등록을 막지 않음 — S6) */
  async function askDuplicates(entries: ReceivingInput[]): Promise<DupAnswer> {
    const candidates = buildDupCandidates(entries);
    // 서로 다른 기기가 상한을 넘으면 뒤쪽은 못 물어봄 → 걸린 게 없어도 사람에게 알림
    const capped = dupCandidatesCapped(entries);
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
    return new Promise<DupAnswer>((resolve) => setDupReq({ groups, totalInputs: entries.length, truncated, resolve }));
  }

  async function handleSubmit() {
    if (!header.location.trim()) {
      onDone('위치를 입력해주세요.');
      return;
    }
    if (rows.length === 0) {
      onDone('등록할 품목이 없어요.');
      return;
    }
    setSubmitting(true);
    try {
      const entries: ReceivingInput[] = rows.map((r) => ({
        kind: header.kind,
        status: '입고대기',
        category: header.category,
        brand: header.brand,
        model: header.model,
        cpu: '',
        spec: '',
        ram: '',
        storage: '',
        screen: '',
        vendor: header.vendor,
        purchasePrice: header.purchasePrice,
        purchaseUrl: '',
        expectedDate: '',
        manager: header.manager,
        notes: '사진 일괄 등록',
        assetId: r.assetId.trim(),
        serialNumber: r.serialNumber.trim(),
        location: header.location,
        quantity: 1,
      }));

      // 입고대기에 같은 기기가 있으면 **등록·입고완료를 시작하기 전에** 멈춤(A5 — 시작한 뒤 되돌리는 길은 없음).
      // 조회가 실패하면 막지 않고 주황 안내만(S6).
      const answer = await askDuplicates(entries);
      if (answer.action !== 'proceed') return;
      const dupWarn = answer.warn;

      const result = await createAndCompleteReceivingBatch(entries);
      if (!result.ok) {
        onDone(result.error);
        return;
      }
      const base =
        result.failures.length === 0
          ? `${result.successCount}건 입고완료 처리했어요.`
          : `${result.successCount}건 처리, ${result.failures.length}건 실패 — ${result.failures.slice(0, 2).join(' / ')}`;

      // 입고 보고 카톡 — 입고완료에 성공한 줄만 한 보고로. 보고가 안 돼도 입고완료는 그대로
      let reportText = '';
      let reportWarn = false;
      if (reportOn && rr.reportId && result.successIds.length > 0) {
        try {
          const res = await sendReceivingReport({
            id: rr.reportId,
            receivingIds: result.successIds,
            author: rr.author.trim(),
            note: rr.note.trim(),
          });
          const d = describeSendResult(res);
          reportText = d.text;
          reportWarn = d.warn;
        } catch {
          reportText = '카톡 보고가 끊겼어요 — 📨 입고 보고 목록을 확인하고, 없으면 줄을 골라 📨 입고 보고 보내기로 보내 주세요.';
          reportWarn = true;
        }
        onReportChanged?.();
      } else {
        rr.discardFolder(); // 카톡 보고를 안 하거나 입고완료가 하나도 안 됨 — 쓸 곳 없는 사진 폴더 정리
      }
      // 새 줄 자동 계산 수식을 못 넣음·사양 SQL 전 등 서버 안내(warnings) — 입고완료는 됐으니 주황으로만 덧붙임
      const serverWarns = [...new Set(result.warnings ?? [])];
      const warnText = serverWarns.length
        ? ` ⚠ ${serverWarns.slice(0, 3).join(' / ')}${serverWarns.length > 3 ? ` 외 ${serverWarns.length - 3}건` : ''}`
        : '';
      // 입고대기 중복을 못 물어본 경우(조회 실패)도 같이 알림 — 등록은 그대로 됐음
      const doneText = `${base}${warnText}${dupWarn ? ` ⚠ ${dupWarn}` : ''}`;
      onDone(reportText ? `${doneText} ${reportText}` : doneText, reportWarn || serverWarns.length > 0 || Boolean(dupWarn));
      handleClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
    <div className="modal-overlay open" {...overlay}>
      <div className="modal" style={{ width: '680px' }}>
        <h2>📷 사진으로 일괄 등록</h2>
        <div className="sub">공통 정보를 한 번만 입력하고, 자산 스티커 사진 여러 장을 넣으면 자산번호/시리얼을 순서대로 읽어 행을 만들어요. 위치까지 입력하고 등록하면 바로 입고완료 처리돼요.</div>

        <div className="form-grid" style={{ marginTop: '12px' }}>
          <div className="form-field">
            <label>유형</label>
            <select value={header.kind} onChange={(e) => setHeaderField('kind', e.target.value)}>
              {RECEIVING_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label>품목</label>
            <select value={header.category} onChange={(e) => setHeaderField('category', e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label>브랜드</label>
            <input value={header.brand} onChange={(e) => setHeaderField('brand', e.target.value)} />
          </div>
          <div className="form-field">
            <label>모델명</label>
            <input value={header.model} onChange={(e) => setHeaderField('model', e.target.value)} />
          </div>
          <div className="form-field">
            <label>발주처</label>
            <input value={header.vendor} onChange={(e) => setHeaderField('vendor', e.target.value)} />
          </div>
          <div className="form-field">
            <label>매입가</label>
            <input
              value={header.purchasePrice}
              onChange={(e) => setHeaderField('purchasePrice', e.target.value)}
              onBlur={() => setHeaderField('purchasePrice', normalizeWonInput(header.purchasePrice))}
              placeholder="예: 121,000원 (VAT포함가)"
            />
          </div>
          <div className="form-field">
            <label>위치 *</label>
            <select value={header.location} onChange={(e) => setHeaderField('location', e.target.value)}>
              <option value="">위치 선택</option>
              {locations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label>담당자</label>
            <input value={header.manager} onChange={(e) => setHeaderField('manager', e.target.value)} />
          </div>
        </div>

        <div style={{ marginTop: '12px' }}>
          <PasteDropZone
            multiple
            onFiles={scanFiles}
            disabled={!!progress}
            status={progress ? `인식 중… (${progress.done}/${progress.total})` : undefined}
          />
        </div>

        <div className="form-field full" style={{ marginTop: '10px' }}>
          <label>또는 텍스트로 자산번호/시리얼 붙여넣기 (한 줄에 하나씩, 예: "P3613  0YR6HNCL803630H")</label>
          <textarea
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
            rows={3}
            style={{
              width: '100%',
              fontFamily: 'inherit',
              fontSize: '13px',
              padding: '10px',
              border: '1px solid var(--ink-200)',
              borderRadius: '8px',
              resize: 'vertical',
            }}
          />
          <button type="button" className="btn btn-ghost" onClick={applyPastedText} style={{ marginTop: '6px', alignSelf: 'flex-start' }}>
            목록에 추가
          </button>
        </div>

        {rows.length > 0 && (
          <table style={{ marginTop: '12px' }}>
            <thead>
              <tr>
                <th>#</th>
                <th>자산번호</th>
                <th>시리얼번호</th>
                <th style={{ width: '50px' }} />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td>
                    <input
                      className="inline-cell-input"
                      value={r.assetId}
                      onChange={(e) => updateRow(i, { assetId: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      className="inline-cell-input"
                      value={r.serialNumber}
                      onChange={(e) => updateRow(i, { serialNumber: e.target.value })}
                    />
                  </td>
                  <td>
                    <button type="button" className="icon-btn danger" title="삭제" onClick={() => removeRow(i)}>
                      🗑
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <ReceivingReportBox rr={rr} disabled={submitting} showToggle unitCount={rows.length} getUnits={previewUnits} />
        {reportOn && rr.author.trim() === '' && (
          <div className="rr-hint" style={{ marginTop: '6px' }}>카톡 보고를 보내려면 작성자를 적어 주세요(안 보내려면 위 체크를 끄세요).</div>
        )}

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={handleCancel} disabled={submitting}>
            취소
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSubmit} disabled={submitting || rows.length === 0 || !reportReady}>
            {submitting ? '등록 중…' : `${rows.length}건 등록하고 입고완료 처리${reportOn ? ' + 카톡' : ''}`}
          </button>
        </div>
      </div>
    </div>
    {dupReq && (
      <ReceivingDupDialog
        mode="batch"
        groups={dupReq.groups}
        totalInputs={dupReq.totalInputs}
        truncated={dupReq.truncated}
        onDone={(answer) => {
          setDupReq(null);
          dupReq.resolve(answer);
        }}
      />
    )}
    </>
  );
}
