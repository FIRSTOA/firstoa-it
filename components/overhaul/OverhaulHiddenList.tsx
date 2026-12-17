'use client';

import { OVERHAUL_HIDE_BATCH_MAX, OVERHAUL_HIDE_LABEL } from '@/lib/overhaulSpec/hide';
import type { OverhaulHiddenView } from '@/lib/overhaulSpec/types';
import { OhBadge } from './OverhaulRowsTable';
import { hiddenAtLabel, type DeviceView } from './ohTypes';

/** 치워 둔 줄 하나(기기 + 어느 칩에서 치웠나) */
export type HiddenRow = { device: DeviceView; note: OverhaulHiddenView };

/**
 * `숨긴 것` 목록(2026-12-16) — 치워 둔 줄을 자산번호 · 어느 칩 · 언제 · 누가 · 왜 로 보여 주고 `다시 보이기`.
 * 숨김은 **진짜 삭제가 아니에요** — 치운 까닭이 달라지거나 새 오버홀 기록이 들어오면 저절로 다시 떠요.
 */
export default function OverhaulHiddenList({
  rows,
  onUnhide,
  busy = false,
  blocked = '',
}: {
  rows: HiddenRow[];
  /** 고른 줄을 다시 보이게 — 오류 글(없으면 null)을 돌려줌 */
  onUnhide: (rows: HiddenRow[]) => Promise<string | null>;
  busy?: boolean;
  /** 아직 못 할 때 보여 줄 한 줄(SQL 56번 전) */
  blocked?: string;
}) {
  if (!rows.length) {
    return (
      <div className="empty-state">
        <div>🫥</div>
        치워 둔 줄이 없어요. 목록에서 `지금 안 할래요`·`그대로 둘래요`·`확인했어요` 를 누르면 여기로 와요.
      </div>
    );
  }

  return (
    <div className="oh-place">
      {blocked ? <div className="oh-band is-warn">{blocked}</div> : null}
      <p className="oh-hint">
        치운 줄은 <b>목록에서만</b> 숨긴 거예요 — 오버홀 기록·IT재고·시트는 그대로예요. 새 오버홀 기록이 들어오거나 치운 까닭이 달라지면(사양이 또 바뀜·위치가 바뀜·확인할 것이 늘어남) 저절로 다시 떠요.
      </p>
      <div className="oh-place-bar">
        <span className="oh-sub">
          치운 줄을 한 번에 되살릴 수 있어요 — 한 번에 {OVERHAUL_HIDE_BATCH_MAX}줄까지예요(더 있으면 다시 눌러 주세요).
        </span>
        <span className="oh-bar-btns">
          <button
            type="button"
            className="btn btn-primary oh-btn"
            disabled={busy || !!blocked}
            onClick={() => void onUnhide(rows.slice(0, OVERHAUL_HIDE_BATCH_MAX))}
          >
            {busy ? '되살리는 중…' : `전부 다시 보이기 (${Math.min(rows.length, OVERHAUL_HIDE_BATCH_MAX)})`}
          </button>
        </span>
      </div>
      <table className="m-cards oh-table oh-hidden-table">
        <thead>
          <tr>
            <th data-m="title">자산번호</th>
            <th data-m="badge">어느 목록</th>
            <th data-m="inline" data-label="기기">
              기기
            </th>
            <th data-m="inline" data-label="치운 때">
              치운 때
            </th>
            <th data-m="inline" data-label="치운 사람">
              치운 사람
            </th>
            <th data-m="sub">왜</th>
            <th data-m="actions" data-label="다시 보이기">
              다시 보이기
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.device.recordId}-${r.note.kind}`} className="oh-row">
              <td>
                <b>{r.device.assetId}</b>
              </td>
              <td>
                <OhBadge tone="muted">{OVERHAUL_HIDE_LABEL[r.note.kind]}</OhBadge>
              </td>
              <td>
                {r.device.category}
                {r.device.model ? ` · ${r.device.model}` : ''}
                {r.device.gubun ? ` · ${r.device.gubun}` : ''}
              </td>
              <td>{hiddenAtLabel(r.note.at) || '-'}</td>
              <td>{r.note.by || '-'}</td>
              <td>{r.note.why || '-'}</td>
              <td className="oh-td-act">
                <button
                  type="button"
                  className="btn btn-ghost oh-btn oh-unhide-btn"
                  disabled={busy || !!blocked}
                  onClick={() => void onUnhide([r])}
                >
                  다시 보이기
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
