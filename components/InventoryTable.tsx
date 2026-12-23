'use client';

import { startTransition, useEffect, useState } from 'react';
import { parseHistoryEntries } from '@/lib/inventory/history';
import { showNewTag, showStocktakeCheck } from '@/lib/inventory/outboundClear';
import { STATUS_ICON_LEGEND, STOCKTAKE_ICON, statusIconOf } from '@/lib/inventory/statusIcon';
import { formatKstDateTime, type StocktakeConfirmation } from '@/lib/stocktake';
import { kstTodayNow, shortYmd, ymdFromSheetText } from '@/lib/stockReserve/due';
import { dupAssetKey } from '@/lib/inventory/assetIdDup';
import type { Asset, RepairPendingMark } from '@/lib/types';
import './inventory/statusIcon.css';
import './inventory/dupAsset.css';
import './inventory/gubunCol.css';
import { gubunLabelOf } from '@/lib/inventory/gubunLabel';

/** 구분 칸 — 노트북·데스크탑은 저장된 구분 코드, 코드가 없으면 흐린 `구분 없음` */
function GubunCell({ item }: { item: Asset }) {
  const g = gubunLabelOf(item);
  if (g.kind === 'none') {
    return (
      <span className="gbc-none" title="사양을 적으면 저절로 정해져요">
        구분 없음
      </span>
    );
  }
  return <>{g.text}</>;
}

// 2,800줄 가까이를 한 번에 그리면 화면이 1초쯤 멈춰서, 처음엔 앞부분만 그려 바로 보여 주고
// 나머지는 이어서(startTransition — 그리는 동안에도 스크롤·클릭이 막히지 않게) 그립니다.
// 필터·검색·전체 선택은 items(전체 데이터) 기준이라 영향 없음.
const FIRST_PAINT_ROWS = 120;

const SPEC_TAG_CLASS: Record<string, string> = {
  사무용: 'tag-spec-office',
  설계용: 'tag-spec-desc',
  저사양: 'tag-spec-low',
  확인필요: 'tag-spec-check',
};

function SpecCell({ item }: { item: Asset }) {
  // 시트 B열("사양(PC라벨)"/"사양") 원문을 그대로 보여줍니다 — cpu/ram/storage를 길게 이어붙인
  // 문구보다 간략해서 읽기 쉽습니다. 새로 등록해서 아직 그 칸이 비어있는 자산만 예전 방식으로
  // 대체 표시합니다.
  const detail = item.specLabel || [item.cpu, item.ram, item.storage].filter(Boolean).join('/');
  // 모니터 사양(B)은 시트에서 "제조사 + 화면크기" 수식으로 만들어져 인치가 이미 들어 있어요(예 `삼성 27인치`).
  // 같은 값이 화면크기 꼬리표로 또 붙지 않게, 사양 글 조각 하나와 정확히 같으면 꼬리표를 숨깁니다.
  // (노트북 사양은 'I5/11/8/256/X/내장' 꼴이라 인치가 없어 꼬리표가 그대로 보여요.)
  const showScreen = Boolean(item.screen) && item.screen !== '-' && !detail.split(/\s+/).includes(item.screen);
  return (
    <div className="spec-cell">
      {detail && <span className="spec-code">{detail}</span>}
      {item.spec && (
        <span className={`tag ${SPEC_TAG_CLASS[item.spec] ?? 'tag-spec-office'}`}>{item.spec}</span>
      )}
      {showScreen && <span className="tag tag-screen">{item.screen}</span>}
      {showNewTag(item) && <span className="tag tag-new">새기기</span>}
    </div>
  );
}

/**
 * 이력(비고)을 긴 원문 그대로 보여주지 않고 "이력 N건"으로 접어둡니다 — 여러 건이 이어붙어
 * 있으면 표 가독성이 떨어져서, 클릭했을 때만 원문 전체(건별로 한 줄씩)를 펼쳐 보여줍니다.
 * deriveIsNew/deriveMalicious(lib/inventory/status.ts)와 동일하게 "/"를 건 구분자로 씁니다.
 */
function HistoryCell({ history }: { history: string }) {
  const [expanded, setExpanded] = useState(false);
  const entries = parseHistoryEntries(history);

  if (entries.length === 0) return <span>-</span>;

  if (!expanded) {
    return (
      <button type="button" className="chip" onClick={() => setExpanded(true)}>
        이력 {entries.length}건
      </button>
    );
  }

  return (
    <div className="history-expanded" onClick={() => setExpanded(false)} title="클릭하면 접어요">
      {entries.map((entry, i) => (
        <div key={i}>{entry}</div>
      ))}
    </div>
  );
}

/** 줄 앞 칸 — 예약이 있으면 `🔒 예약`, 출고일이 지났으면 빨강 `⏰ 지남 n일` */
function ReserveFlag({ item }: { item: Asset }) {
  if (!item.reservedBy) return null;
  const d = item.reserveDue;
  if (d?.state === 'overdue') {
    return (
      <span className="rsv-flag rsv-flag-over" title={`출고예상일(${d.due})이 ${d.days}일 지났어요`}>
        ⏰ 지남 {d.days}일
      </span>
    );
  }
  if (d?.state === 'today') {
    return (
      <span className="rsv-flag rsv-flag-today" title="출고예상일이 오늘이에요">
        🔒 예약 · 오늘
      </span>
    );
  }
  return <span className="rsv-flag">🔒 예약</span>;
}

/** 예약 칸 — 업체명 · 예약자 / 출고일 · 예약일 (없는 값은 `—`). 영업웹이 건 예약은 업체명·출고일이 비어 있고 ✎ 로 채움 */
function ReserveCell({
  item,
  disabled,
  onReserve,
  onCancelReservation,
  onEditReserve,
  batchSize,
  onSelectBatch,
}: {
  item: Asset;
  disabled: boolean;
  onReserve: (item: Asset) => void;
  onCancelReservation: (item: Asset) => void;
  onEditReserve: (item: Asset) => void;
  /** 같은 업체·출고일로 예약된 대수(이 줄 포함) — 2 이상일 때만 셋째 칩 */
  batchSize: number;
  onSelectBatch?: (item: Asset) => void;
}) {
  if (!item.reservedBy) {
    return (
      <button type="button" className="chip" disabled={disabled} onClick={() => onReserve(item)}>
        예약
      </button>
    );
  }
  const d = item.reserveDue;
  const today = kstTodayNow();
  const reservedOn = ymdFromSheetText(item.reservedAt);
  const dueClass = d?.state === 'overdue' ? 'rsv-over' : d?.state === 'today' ? 'rsv-today' : '';
  const full = `업체명 ${d?.client || '—'} · 예약자 ${item.reservedBy} · 출고일 ${d?.due || '—'} · 예약일 ${item.reservedAt || '—'}`;
  return (
    <div className="rsv-cell" title={full}>
      <span className="rsv-line">
        {d?.client ? <span className="rsv-client">{d.client}</span> : <span className="rsv-dash">업체명 —</span>}
        {' · '}
        {item.reservedBy}
      </span>
      <span className="rsv-line">
        <span className={dueClass}>출고일 {d?.due ? shortYmd(d.due, today) : <span className="rsv-dash">—</span>}</span>
        {' · '}예약일 {reservedOn ? shortYmd(reservedOn, today) : item.reservedAt || '—'}
      </span>
      <div className="rsv-cell-actions">
        <button type="button" className="chip" title="예약 취소" disabled={disabled} onClick={() => onCancelReservation(item)}>
          취소
        </button>
        <button type="button" className="chip" title="업체명·출고일 고치기" disabled={disabled} onClick={() => onEditReserve(item)}>
          ✎
        </button>
        {batchSize >= 2 && onSelectBatch && (
          <button
            type="button"
            className="chip rsv-chip-batch"
            title={`같은 업체·출고일로 예약된 ${batchSize}대를 한 번에 고릅니다`}
            disabled={disabled}
            onClick={() => onSelectBatch(item)}
          >
            같은 업체·출고일 {batchSize}대
          </button>
        )}
      </div>
    </div>
  );
}

/** 🔧 배지 툴팁 — 수리처(업체명)까지만 보여 줍니다(매입가·담당자·비고는 애초에 안 읽음) */
function repairBadgeTitle(mark: RepairPendingMark): string {
  const days = mark.days !== null ? `${mark.days}일째` : '날짜 모름';
  const vendor = mark.vendor ? ` · ${mark.vendor}` : '';
  return `수리 보냄(입고 대장 수리입고예정·입고대기) — ${days}${vendor}. 돌아왔으면 입고 대장에서 '입고완료 처리' 를 눌러 주세요.`;
}

/**
 * 상태 칸 — 2026-12-18 부터 상품화완료는 파란 '상', 상품화준비중은 노란 '오',
 * 실재고 확인은 '✓' 아이콘입니다(글자·설명은 lib/inventory/statusIcon.ts 한 곳).
 * 그 밖 상태(임대중·수리중·판매·폐기·기타·미정)는 예전처럼 글자 배지 그대로.
 */
function StatusCell({
  item,
  stocktakeConfirmations,
  onToast,
}: {
  item: Asset;
  stocktakeConfirmations: Record<string, StocktakeConfirmation>;
  onToast: (msg: string) => void;
}) {
  const icon = statusIconOf(item.status);
  // 나간 기기(임대중·출고 뒤)는 ✓ 를 안 보여 줌 — 화면에서만, 조사 기록은 그대로(outboundClear §3-5·§6-3)
  const confirmed = stocktakeConfirmations[item.assetId];
  const showCheck = showStocktakeCheck({
    location: item.location,
    history: item.history,
    scannedAt: confirmed?.scannedAt,
  });
  const checkTitle = confirmed
    ? `실재고체크완료 — ${formatKstDateTime(confirmed.scannedAt)} (${confirmed.location})`
    : STOCKTAKE_ICON.label;
  return (
    <span className="sti-cell">
      {icon ? (
        <span className={`sti-icon sti-${icon.tone}`} title={icon.label} aria-label={icon.label}>
          {icon.mark}
        </span>
      ) : (
        <span className={`badge badge-${item.status}`}>{item.status}</span>
      )}
      {item.malicious && <span className="badge badge-악성">악성</span>}
      {/* 수리 보냄 — 입고 대장 `수리입고예정 · 입고대기`(2026-12-17). 상태 칸은 그대로 두고 덧붙인 표시라
          임대중 기기에도 붙음. 30일 넘으면 진한 빨강. 날짜가 붙어 뜻이 통하므로 글자 배지 그대로 둡니다. */}
      {item.repairPending && (
        <span
          className="badge badge-수리중"
          style={item.repairPending.stale ? { background: 'var(--red-600)', color: '#fff' } : undefined}
          title={repairBadgeTitle(item.repairPending)}
        >
          🔧 수리 보냄{item.repairPending.days !== null ? ` ${item.repairPending.days}일` : ''}
        </span>
      )}
      {showCheck && (
        <button
          type="button"
          className={`sti-icon sti-${STOCKTAKE_ICON.tone} sti-btn`}
          title={checkTitle}
          aria-label={checkTitle}
          onClick={() => onToast(checkTitle)}
        >
          {STOCKTAKE_ICON.mark}
        </button>
      )}
    </span>
  );
}

type Props = {
  items: Asset[];
  disabled: boolean;
  selectedKeys: Set<string>;
  onToggleSelect: (item: Asset) => void;
  onToggleSelectAll: () => void;
  onEdit: (item: Asset) => void;
  onDelete: (assetId: string, category: string) => void;
  /** 자산번호가 겹친 줄에 ⚠ 를 붙임 — 열쇠는 전체 목록으로 만든 것(lib/inventory/assetIdDup) */
  dupKeys?: ReadonlySet<string>;
  onReserve: (item: Asset) => void;
  onCancelReservation: (item: Asset) => void;
  onEditReserve: (item: Asset) => void;
  /** 이 줄이 속한 "같은 업체·출고일" 예약 묶음 대수(전체 목록 기준, 없으면 0) */
  reserveBatchSize?: (item: Asset) => number;
  onSelectReserveBatch?: (item: Asset) => void;
  onViewDetail: (item: Asset) => void;
  onRequestRepair: (item: Asset) => void;
  stocktakeConfirmations: Record<string, StocktakeConfirmation>;
  onToast: (msg: string) => void;
};

function selectionKey(item: Asset): string {
  return `${item.category}-${item.assetId}`;
}

export default function InventoryTable({
  items,
  disabled,
  selectedKeys,
  onToggleSelect,
  onToggleSelectAll,
  onEdit,
  onDelete,
  dupKeys,
  onReserve,
  onCancelReservation,
  onEditReserve,
  reserveBatchSize,
  onSelectReserveBatch,
  onViewDetail,
  onRequestRepair,
  stocktakeConfirmations,
  onToast,
}: Props) {
  const allSelected = items.length > 0 && items.every((it) => selectedKeys.has(selectionKey(it)));
  const [renderAll, setRenderAll] = useState(false);
  useEffect(() => {
    if (renderAll) return;
    const id = window.setTimeout(() => startTransition(() => setRenderAll(true)), 0);
    return () => window.clearTimeout(id);
  }, [renderAll]);
  const rows = renderAll ? items : items.slice(0, FIRST_PAINT_ROWS);
  return (
    <div className="panel" style={{ paddingTop: '6px' }}>
      {/* 상태 아이콘 설명 — 아이콘 글자·설명은 lib/inventory/statusIcon.ts 한 곳 */}
      <div className="sti-legend">
        <span>상태 표시</span>
        {STATUS_ICON_LEGEND.map((ic) => (
          <span key={ic.mark} className="sti-legend-item">
            <span className={`sti-icon sti-${ic.tone}`} aria-hidden="true">
              {ic.mark}
            </span>
            {ic.label}
          </span>
        ))}
        <span>그 밖 상태는 글자 그대로</span>
      </div>
      {/* 핸드폰에선 카드(m-cards) — data-m 은 components/MobileTableCards.tsx 참고 */}
      <table className="m-cards">
        <thead>
          <tr>
            <th style={{ width: '32px' }} data-m="check">
              <input type="checkbox" checked={allSelected} onChange={onToggleSelectAll} aria-label="전체 선택" />
            </th>
            <th style={{ width: '78px' }} data-m="badge">예약</th>
            <th style={{ width: '27%' }} data-m="full nolabel">사양</th>
            <th data-m="title">자산번호</th>
            <th data-m="inline">브랜드</th>
            <th data-m="inline">모델명</th>
            <th data-m="inline">구분</th>
            {/* 좁으면 `오버홀대기` 가 한 글자씩 세로로 쪼개져서 최소 폭을 줍니다(2026-12-18) */}
            <th style={{ minWidth: '76px' }}>위치</th>
            {/* 아이콘 둘(상·✓)이 한 줄에 들어갈 만큼 — 악성·수리 배지가 있는 줄만 아래로 접힙니다 */}
            <th style={{ minWidth: '58px' }} data-m="badge">
              상태
            </th>
            <th>이력</th>
            <th>예약 정보</th>
            <th style={{ width: '70px' }} data-m="actions" />
          </tr>
        </thead>
        <tbody>
          {rows.map((item, index) => (
            // 자산번호가 시트에 중복 입력돼 있거나("P1024"가 두 카테고리에 걸쳐 있는 등) 비어있는
            // 경우("없음" 같은 오입력 포함)가 실제로 있어서, index까지 합쳐 항상 고유한 key로 만듭니다.
            <tr key={`${item.category}-${item.assetId}-${index}`}>
              <td>
                <input
                  type="checkbox"
                  checked={selectedKeys.has(selectionKey(item))}
                  onChange={() => onToggleSelect(item)}
                  aria-label={`${item.assetId} 선택`}
                />
              </td>
              <td>
                <ReserveFlag item={item} />
              </td>
              <td>
                <SpecCell item={item} />
              </td>
              <td>
                <button
                  type="button"
                  className="asset-id asset-id-link"
                  onClick={() => onViewDetail(item)}
                  title="상세 보기"
                >
                  {item.assetId}
                </button>
                {dupKeys?.has(dupAssetKey(item.assetId)) && (
                  <span className="dup-tag" title="같은 자산번호가 두 줄이에요 — 앱에서 고치면 다른 기기가 바뀔 수 있어요">
                    번호 겹침
                  </span>
                )}
              </td>
              <td>{item.brand}</td>
              <td>{item.model}</td>
              <td className="gbc-cell">
                <GubunCell item={item} />
              </td>
              <td>{item.location || '-'}</td>
              <td>
                <StatusCell item={item} stocktakeConfirmations={stocktakeConfirmations} onToast={onToast} />
              </td>
              <td>
                <HistoryCell history={item.history} />
              </td>
              <td style={{ fontSize: '12px' }}>
                <ReserveCell
                  item={item}
                  disabled={disabled}
                  onReserve={onReserve}
                  onCancelReservation={onCancelReservation}
                  onEditReserve={onEditReserve}
                  batchSize={item.reservedBy ? (reserveBatchSize?.(item) ?? 0) : 0}
                  onSelectBatch={onSelectReserveBatch}
                />
              </td>
              <td>
                <div className="row-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    title="수리요청"
                    disabled={disabled}
                    onClick={() => onRequestRepair(item)}
                  >
                    🔧
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="수정"
                    disabled={disabled}
                    onClick={() => onEdit(item)}
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    title="삭제"
                    disabled={disabled}
                    onClick={() => onDelete(item.assetId, item.category)}
                  >
                    🗑
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {items.length === 0 && (
        <div className="empty-state">
          <div>🗄️</div>
          <div>조건에 맞는 자산이 없어요. 필터를 조정하거나 새 자산을 등록해 보세요.</div>
        </div>
      )}
    </div>
  );
}
