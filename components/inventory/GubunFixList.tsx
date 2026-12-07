'use client';

import { useMemo, useState } from 'react';
import { INTERNAL_STOCK_STATUSES } from '@/lib/filters';
import { gubunFromLabel, isGubunCode, type GubunCategory } from '@/lib/inventory/gubunRule';
import type { Asset } from '@/lib/types';
import SpecChangeDialog from './SpecChangeDialog';

/*
 * 구분 없는 PC(노트북·데스크탑 내부재고) 사양 적기 목록 — 출고 예정 상자 안에서 열림.
 * 열 때 한 번 뽑아 둠(저장 뒤 화면이 다시 그려져도 줄이 안 사라짐). 쓰기는 SpecChangeDialog(updateAssetSpec)뿐 —
 * 목록을 여는 것만으론 시트를 안 읽음(사양 창을 열 때 그 기기만 읽음). 업체명 등 개인 정보 칸 없음.
 */
type Row = { assetId: string; category: string; model: string; location: string; status: string; gubun: string; spec: string };

/** 대상 = 내부재고 노트북·데스크탑 중 구분이 우리 꼴이 아닌 기기. cat·code 를 주면 그 상자 줄만 */
export function pickGubunFixRows(items: Asset[], opts?: { category?: string; code?: string }): Row[] {
  const internal = new Set<string>(INTERNAL_STOCK_STATUSES);
  const out: Row[] = [];
  for (const a of items) {
    if (a.category !== '노트북' && a.category !== '데스크탑') continue;
    if (!internal.has(a.status)) continue;
    if (opts?.category && a.category !== opts.category) continue;
    if (isGubunCode(a.gubunCode)) continue;
    if (opts?.code !== undefined) {
      const bucket = a.gubunCode.trim() || a.model.trim() || '(미상)';
      if (bucket !== opts.code.trim()) continue;
    }
    out.push({
      assetId: a.assetId,
      category: a.category,
      model: a.model.trim(),
      location: a.location.trim(),
      status: a.status,
      gubun: a.gubunCode.trim(),
      spec: a.specLabel.trim(),
    });
  }
  const rank = (s: string) => (s === '상품화완료' ? 0 : 1);
  out.sort((x, y) => rank(x.status) - rank(y.status) || x.model.localeCompare(y.model, 'ko') || x.assetId.localeCompare(y.assetId));
  return out;
}

type Props = {
  /** 지금 화면의 전체 기기(저장 뒤 새로 와도 됨 — 줄 목록은 처음 것 그대로, 시트 구분 확인에만 씀) */
  items: Asset[];
  category?: string;
  code?: string;
  title: string;
  onClose: () => void;
};

export default function GubunFixList({ items, category, code, title, onClose }: Props) {
  // 열 때 한 번만 뽑음
  const [rows] = useState<Row[]>(() => pickGubunFixRows(items, { category, code }));
  const [saved, setSaved] = useState<Record<string, string>>({}); // assetId → 저장한 사양 글
  const [editing, setEditing] = useState<Row | null>(null);

  const liveById = useMemo(() => new Map(items.map((a) => [a.assetId, a])), [items]);

  const modelCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.model, (m.get(r.model) ?? 0) + 1);
    return m;
  }, [rows]);

  function resultOf(r: Row): { kind: 'none' } | { kind: 'ok' | 'wait'; gubun: string } | { kind: 'empty' } {
    const label = saved[r.assetId];
    if (label === undefined) return { kind: 'none' };
    const live = liveById.get(r.assetId);
    // 화면이 저장 뒤 새로 와서 사양 글이 같아졌을 때만 시트가 계산한 구분을 믿고 봄
    if (live && live.specLabel.trim() === label.trim()) {
      return isGubunCode(live.gubunCode) ? { kind: 'ok', gubun: live.gubunCode.trim() } : { kind: 'empty' };
    }
    return { kind: 'wait', gubun: gubunFromLabel(r.category as GubunCategory, label, { assetId: r.assetId }) };
  }

  return (
    <div className="sf-list sf-fix" role="region" aria-label={title}>
      <div className="sf-list-head">
        <b>{title}</b>
        <button type="button" className="btn btn-ghost sf-list-close" onClick={onClose}>
          닫기
        </button>
      </div>
      {rows.length === 0 ? (
        <div className="sf-empty">사양을 적을 기기가 없어요.</div>
      ) : (
        <table className="m-cards sf-fix-table">
          <thead>
            <tr>
              <th data-m="title">자산번호</th>
              <th data-m="badge">지금 구분</th>
              <th data-m="inline">품목</th>
              <th data-m="inline">모델</th>
              <th data-m="inline">위치</th>
              <th data-m="sub">지금 사양</th>
              <th data-m="actions">사양 적기</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const res = resultOf(r);
              const same = modelCount.get(r.model) ?? 0;
              return (
                <tr key={r.assetId}>
                  <td>{r.assetId}</td>
                  <td>{r.gubun || '(비어 있음)'}</td>
                  <td>{r.category}</td>
                  <td>
                    {r.model || '-'}
                    {same > 1 && r.model && <small className="sf-fix-same"> · 같은 모델 {same}대</small>}
                  </td>
                  <td>{r.location || '-'}</td>
                  <td>{r.spec || '-'}</td>
                  <td>
                    {res.kind === 'ok' && <span className="sf-fix-done">✓ 적음 → 구분 {res.gubun}</span>}
                    {res.kind === 'wait' && (
                      <span className="sf-fix-done">✓ 적음{res.gubun ? ` → 구분 ${res.gubun}(자동 계산)` : ''}</span>
                    )}
                    {res.kind === 'empty' && (
                      <span className="sf-fix-warn" role="alert">
                        ⚠ 시트 구분이 아직 비어 있어요 — 시트 자동 계산이 멈춘 줄일 수 있어요(팀장에게)
                      </span>
                    )}
                    <button type="button" className="btn btn-ghost sf-fix-btn" onClick={() => setEditing(r)}>
                      {res.kind === 'none' ? '✎ 사양 적기' : '✎ 다시 적기'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {editing && (
        <SpecChangeDialog
          key={editing.assetId}
          assetId={editing.assetId}
          categoryHint={editing.category}
          source="inventory"
          onSaved={(label) => setSaved((p) => ({ ...p, [editing.assetId]: label }))}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
