'use client';

import { useRef, useState } from 'react';
import { copyElementAsImage } from '@/lib/captureImage';
import type { StockCheckBoard as Board, BoardGroup, BoardTile, BoardAssetRef } from '@/lib/inventory/stockCheckBoard';
import './stockCheckBoard.css';

type Mode = 'checked' | 'unchecked' | 'offsite';

type Props = {
  board: Board;
  onOpen: (title: string, refs: BoardAssetRef[], mode: Mode) => void;
  onToast: (msg: string) => void;
};

function fmtLast(iso: string | null): string {
  if (!iso) return '조사 기록 없음';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '조사 기록 없음';
  // 한국 시각으로 표시
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Seoul',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${g('month')}-${g('day')} ${g('hour')}:${g('minute')}`;
}

export default function StockCheckBoard({ board, onOpen, onToast }: Props) {
  const [cat, setCat] = useState<string>('all');
  const [onlyUnchecked, setOnlyUnchecked] = useState(false);
  const [capturing, setCapturing] = useState<string | null>(null);
  const allRef = useRef<HTMLDivElement>(null);
  const groupRefs = useRef<Record<string, HTMLDivElement | null>>({});

  async function copyImage(key: string, el: HTMLElement | null, name: string) {
    if (!el || capturing) return;
    setCapturing(key);
    const result = await copyElementAsImage(el, name);
    setCapturing(null);
    if (!result.ok) {
      onToast(result.error);
    } else {
      onToast(
        result.downloaded
          ? '이미지를 다운로드했어요 (클립보드 복사를 지원 안 하는 브라우저예요).'
          : '이미지를 복사했어요 — 카톡에 붙여넣어 주세요.',
      );
    }
  }

  const t = board.totals;
  const visibleGroups = board.groups.filter((g) => cat === 'all' || g.category === cat);

  function tilesOf(g: BoardGroup): BoardTile[] {
    return onlyUnchecked ? g.tiles.filter((x) => x.unchecked.length > 0) : g.tiles;
  }

  return (
    <div className="scb" ref={allRef}>
      <div className="scb-summary">
        <div className="scb-sum-main">
          <div className="scb-sum-big">
            <span className="scb-sum-label">실재고</span>
            <span className="scb-sum-num">{t.checked.toLocaleString()}</span>
            <span className="scb-sum-unit">대</span>
          </div>
          <div className="scb-sum-line">
            <span>전산 {t.system.toLocaleString()}</span>
            <span className="scb-sep">·</span>
            <span>
              미확인 {t.unchecked.toLocaleString()}
              {t.missed > 0 ? <b className="scb-red">(못 찾음 {t.missed})</b> : null}
            </span>
            {t.offsite > 0 ? (
              <>
                <span className="scb-sep">·</span>
                <span>🔧 업체 수리 {t.offsite.toLocaleString()}</span>
              </>
            ) : null}
          </div>
          <div className="scb-sum-base">
            기준: 최근 {board.validDays}일 실재고 조사 · 마지막 조사 {fmtLast(board.lastCheckedAt)}
          </div>
        </div>
        <button
          type="button"
          className="btn no-capture scb-copy"
          disabled={capturing !== null}
          onClick={() => copyImage('all', allRef.current, '재고현황판')}
        >
          {capturing === 'all' ? '캡처 중…' : '📋 전체 복사'}
        </button>
      </div>

      <div className="scb-filters no-capture">
        <div className="scb-chips">
          <button type="button" className={`chip${cat === 'all' ? ' active' : ''}`} onClick={() => setCat('all')}>
            전체
          </button>
          {board.groups.map((g) => (
            <button
              key={g.category}
              type="button"
              className={`chip${cat === g.category ? ' active' : ''}`}
              onClick={() => setCat(g.category)}
            >
              {g.category}
            </button>
          ))}
        </div>
        <label className="scb-toggle">
          <input type="checkbox" checked={onlyUnchecked} onChange={(e) => setOnlyUnchecked(e.target.checked)} />
          <span>⚠ 미확인 있는 것만</span>
        </label>
      </div>

      {visibleGroups.length === 0 ? <div className="scb-empty">보여 줄 재고가 없어요.</div> : null}

      {visibleGroups.map((g) => {
        const tiles = tilesOf(g);
        if (onlyUnchecked && tiles.length === 0) return null;
        return (
          <div key={g.category} className="scb-group" ref={(el) => { groupRefs.current[g.category] = el; }}>
            <div className="scb-group-head">
              <div className="scb-group-title">
                <b>{g.category}</b>
                <span> · 실재고 {g.totals.checked.toLocaleString()}</span>
                <span className="scb-dim">
                  {' / '}전산 {g.totals.system.toLocaleString()} · 미확인 {g.totals.unchecked.toLocaleString()}
                  {g.totals.missed > 0 ? <b className="scb-red">(못 찾음 {g.totals.missed})</b> : null}
                  {g.totals.offsite > 0 ? ` · 업체 수리 ${g.totals.offsite}` : ''}
                </span>
              </div>
              <button
                type="button"
                className="btn no-capture scb-copy"
                disabled={capturing !== null}
                onClick={() => copyImage(`g:${g.category}`, groupRefs.current[g.category] ?? null, `재고현황판_${g.category}`)}
              >
                {capturing === `g:${g.category}` ? '캡처 중…' : '📋 이미지 복사'}
              </button>
            </div>

            {tiles.length === 0 ? (
              <div className="scb-empty">이 품목은 보여 줄 구분이 없어요.</div>
            ) : (
              <div className="scb-grid">
                {tiles.map((tile) => (
                  <Tile key={tile.key} g={g} tile={tile} onOpen={onOpen} />
                ))}
              </div>
            )}

            {g.hiddenZero > 0 ? (
              <div className="scb-hidden">재고 0인 구분 {g.hiddenZero}개는 아래 「상태별 상세 표」에 있어요.</div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function Tile({
  g,
  tile,
  onOpen,
}: {
  g: BoardGroup;
  tile: BoardTile;
  onOpen: (title: string, refs: BoardAssetRef[], mode: Mode) => void;
}) {
  const checkedN = tile.checked.length;
  const uncheckedN = tile.unchecked.length;
  const offsiteN = tile.offsite.length;
  // 업체 수리만 있는 타일(실재고 0)은 "모두 확인"이 아님 — 본 기기가 하나라도 있어야 ✓
  const allDone = uncheckedN === 0 && checkedN > 0;
  const shortage = tile.safety != null ? Math.max(0, tile.safety - checkedN) : 0;
  const base = `${g.category} · ${tile.key}`;
  const denom = Math.max(1, checkedN + uncheckedN);
  const pctOk = (checkedN / denom) * 100;
  const pctMiss = (tile.missed / denom) * 100;
  const pctWarn = Math.max(0, (uncheckedN / denom) * 100 - pctMiss);
  const cs = tile.checkedByStatus;

  return (
    <div className={`scb-tile${allDone ? ' is-done' : ''}${tile.noCode ? ' is-nocode' : ''}`}>
      <div className="scb-tile-name">
        <span>{tile.key}</span>
        {allDone ? <span className="scb-check">✓</span> : null}
      </div>
      {checkedN > 0 ? (
        <button
          type="button"
          className="scb-big scb-btn"
          onClick={() => onOpen(`${base} · 실재고 ${checkedN}대`, tile.checked, 'checked')}
        >
          {checkedN.toLocaleString()}
        </button>
      ) : (
        <div className="scb-big">0</div>
      )}
      <div className="scb-row">
        <span>전산 {tile.system}</span>
        {shortage > 0 ? <span className="scb-short">부족 {shortage}</span> : null}
      </div>
      <div className="scb-row">
        {uncheckedN > 0 ? (
          <button
            type="button"
            className="scb-btn scb-warn"
            onClick={() => onOpen(`${base} · 미확인 ${uncheckedN}대`, tile.unchecked, 'unchecked')}
          >
            미확인 {uncheckedN}
          </button>
        ) : tile.system > 0 ? (
          <span className="scb-ok">모두 확인</span>
        ) : null}
        {tile.missed > 0 ? <span className="scb-miss" title="마지막 조사에서 못 찾음">●{tile.missed}</span> : null}
        {offsiteN > 0 ? (
          <button
            type="button"
            className="scb-btn scb-off"
            onClick={() => onOpen(`${base} · 업체 수리 ${offsiteN}대`, tile.offsite, 'offsite')}
          >
            🔧 {offsiteN}
          </button>
        ) : null}
      </div>
      {tile.noCode ? <div className="scb-nocode-note">사양을 적어 주세요</div> : null}
      <div className="scb-bar" aria-hidden="true">
        <i className="scb-bar-ok" style={{ width: `${pctOk}%` }} />
        <i className="scb-bar-warn" style={{ width: `${pctWarn}%` }} />
        <i className="scb-bar-miss" style={{ width: `${pctMiss}%` }} />
      </div>
      <div className="scb-status">
        완료{cs.상품화완료} 준비{cs.상품화준비중} 수리{cs.수리중}
      </div>
    </div>
  );
}
