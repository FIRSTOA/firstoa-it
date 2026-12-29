'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getAssetSpec, updateAssetSpec, type AssetSpecRead } from '@/app/actions';
import type { SpecPatch } from '@/lib/inventory/specLabel';
import SpecSlotsEditor, { type SpecEditorResult } from './SpecSlotsEditor';
import { useOverlayClose } from '@/lib/useOverlayClose';

/**
 * 사양 바꾸기 창 — IT 재고 상세(✎ 사양 바꾸기)와 확인서 줄(⇄ IT재고 사양도 바꾸기)이 같이 씀.
 * 열 때 지금 시트 값을 새로 읽고(getAssetSpec), [IT재고에 저장] = updateAssetSpec(before = 연 때 label).
 * 저장이 성공하면 onSaved(label) 를 부르지만 창은 닫지 않음(주황 경고·결과를 보여 주려고) — 사용자가 [닫기] 를 누르면 onClose.
 */
type Props = {
  assetId: string;
  categoryHint?: string;
  /** 처음부터 넣어 둘 제안 값(확인서 출고 값 → stockLabelPatchFromSpec) */
  initialPatch?: SpecPatch;
  source: 'inventory' | 'confirm';
  /** 이력 메모 끝에 붙는 출처 글(예 '확인서 #12') */
  sourceNote?: string;
  onSaved: (label: string) => void;
  onClose: () => void;
};

type Saved = { label: string; change: string; warnings: string[] };

export default function SpecChangeDialog({
  assetId,
  categoryHint,
  initialPatch,
  source,
  sourceNote,
  onSaved,
  onClose,
}: Props) {
  const [read, setRead] = useState<AssetSpecRead | null>(null);
  const [loadNo, setLoadNo] = useState(0); // 다시 읽을 때마다 +1 (편집기를 새로 만들기 위해 key 로도 씀)
  const [edit, setEdit] = useState<SpecEditorResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const patchRef = useRef<SpecPatch | undefined>(initialPatch);
  // createPortal 은 브라우저에서만(서버 그리기 때 document 없음)
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const load = useCallback(() => {
    setRead(null);
    setEdit(null);
    setSaveError('');
    setConflict(null);
    let cancelled = false;
    getAssetSpec(assetId, categoryHint).then((r) => {
      if (!cancelled) {
        setRead(r);
        setLoadNo((n) => n + 1);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [assetId, categoryHint]);

  useEffect(() => load(), [load]);

  async function handleSave() {
    if (!read || !read.ok || !edit || saving) return;
    setSaving(true);
    setSaveError('');
    setConflict(null);
    try {
      const r = await updateAssetSpec({
        assetId: read.assetId,
        category: read.category,
        before: read.label,
        after: edit.label,
        source,
        sourceNote,
      });
      if (r.ok) {
        setSaved({ label: r.label, change: r.change, warnings: r.warnings ?? [] });
        onSaved(r.label);
      } else if (r.conflict) {
        setConflict(r.conflict.current);
      } else {
        setSaveError(r.error);
      }
    } catch {
      setSaveError('저장 중 연결이 끊겼어요 — 반영됐는지 다시 열어 확인해 주세요.');
    } finally {
      setSaving(false);
    }
  }

  // 제안 값은 첫 읽기에만 넣음(충돌 뒤 다시 읽으면 지금 값 그대로 시작)
  const patchForThisRead = loadNo === 1 ? patchRef.current : undefined;

  // 자산 상세 창(.modal 은 열림 애니메이션 transform 이 있음) 안에서 열리면 position:fixed 가 그 상자 안에 갇힘 →
  // 늘 document.body 로 빼서 그림(확인서 표 줄 안에서 열 때도 같음). 위층(z 60)은 globals.css .spec-dialog-overlay
  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!saving) {
      onClose();
    }
  });

  if (!mounted) return null;
  return createPortal(
    <div
      className="modal-overlay open spec-dialog-overlay"
      {...overlay}
    >
      <div className="modal spec-dialog" role="dialog" aria-label="사양 바꾸기">
        <h2>✎ 사양 바꾸기 — {assetId}</h2>
        <div className="sub">
          IT재고의 &apos;사양(PC라벨)&apos; 칸만 바뀌어요. 구분(등급)은 사양 글자로 저절로 다시 계산돼요 — 아래에 바뀔 구분이 미리 보여요.
        </div>

        {read === null && <div className="detail-empty">지금 값을 읽는 중…</div>}

        {read && !read.ok && (
          <>
            <div className="detail-empty" style={{ color: 'var(--red-600)' }}>
              {read.error}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-ghost" onClick={load}>
                다시 읽기
              </button>
              <button type="button" className="btn btn-primary" onClick={onClose}>
                닫기
              </button>
            </div>
          </>
        )}

        {read && read.ok && !saved && (
          <>
            <div className="sub" style={{ margin: '6px 0' }}>
              {read.category} · 지금 값: <b>{read.label.trim() ? read.label : '(비어 있음)'}</b>
              {read.gubun ? ` · 구분 ${read.gubun}` : ''}
            </div>
            {patchForThisRead && Object.keys(patchForThisRead).length > 0 && read.slots === null && (
              <div className="sub" style={{ color: '#9a3412' }}>
                칸 수가 달라 제안 값을 못 넣었어요 — 아래 글자를 직접 고쳐 주세요.
              </div>
            )}
            <SpecSlotsEditor
              key={loadNo}
              before={read.label}
              category={read.category}
              sheetGubun={read.gubun}
              initialPatch={patchForThisRead}
              disabled={saving}
              onChange={setEdit}
            />

            <details className="spec-overhaul">
              <summary>오버홀 때 잰 값(참고 · 앱에서 못 바꿈)</summary>
              <div className="sub">오버홀 기록에서 자동으로 오는 긴 글이에요. 사양을 바꿔도 이 글은 그대로예요.</div>
              <div className="detail-grid">
                <OverhaulField label="CPU" value={read.overhaul.cpu} />
                <OverhaulField label="메모리" value={read.overhaul.ram} />
                <OverhaulField label="SSD" value={read.overhaul.ssd} />
                <OverhaulField label="HDD" value={read.overhaul.hdd} />
                <OverhaulField label="그래픽카드" value={read.overhaul.gpu} />
              </div>
            </details>

            {conflict !== null && (
              <div className="detail-empty" style={{ color: 'var(--red-600)' }} role="alert">
                그 사이 IT재고에서 바뀌었어요(지금: {conflict || '(비어 있음)'}) — 저장 안 했어요. 지금 값으로 다시 열어서 고쳐 주세요.
                <div style={{ marginTop: '6px' }}>
                  <button type="button" className="btn btn-ghost" onClick={load}>
                    지금 값으로 다시 열기
                  </button>
                </div>
              </div>
            )}
            {saveError && (
              <div className="detail-empty" style={{ color: 'var(--red-600)' }} role="alert">
                {saveError}
              </div>
            )}

            <div className="modal-footer">
              <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
                취소
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSave}
                disabled={saving || !edit || edit.error !== null || !edit.changed || conflict !== null}
              >
                {saving ? '저장 중…' : 'IT재고에 저장'}
              </button>
            </div>
          </>
        )}

        {saved && (
          <>
            <div className="detail-empty" style={{ color: 'var(--green-600, #15803d)', fontWeight: 700 }}>
              저장했어요 — {saved.change}
            </div>
            <div className="sub">사양(PC라벨): {saved.label}</div>
            {saved.warnings.length > 0 && (
              <div className="toast-warn-inline" role="alert" style={{ background: '#ffedd5', color: '#9a3412', borderRadius: '8px', padding: '8px 10px', marginTop: '8px', fontSize: '13px', lineHeight: 1.5 }}>
                {saved.warnings.map((w, i) => (
                  <div key={i}>⚠ {w}</div>
                ))}
              </div>
            )}
            <div className="modal-footer">
              <button type="button" className="btn btn-primary" onClick={onClose}>
                닫기
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

function OverhaulField({ label, value }: { label: string; value: string }) {
  return (
    <div className="detail-field">
      <span className="detail-label">{label}</span>
      <span className="detail-value">{value || '-'}</span>
    </div>
  );
}
