'use client';

import { useCallback, useEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react';
import { normalizeWonInput } from '@/lib/currency';
import { PENDING_STATUS, RECEIVING_KINDS, type ReceivingEntry, type ReceivingInput } from '@/lib/receiving';
import { CATEGORIES } from '@/lib/types';

const STATUS_BADGE_CLASS: Record<string, string> = {
  입고완료: 'badge-상품화완료',
  입고대기: 'badge-상품화준비중',
  취소: 'badge-악성',
};

/** 오늘 날짜(YYYY-MM-DD, 로컬 기준) — ISO 형식 문자열끼리는 사전식 비교가 날짜 비교와 같습니다. */
function todayStr(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toInput(entry: ReceivingEntry): ReceivingInput {
  // batchId(같이 등록한 묶음)는 고치는 값이 아니라 ReceivingInput 에 없음 — 같이 빼냅니다
  const { id, seq, completedAt, createdAt, batchId, ...input } = entry;
  void id;
  void seq;
  void completedAt;
  void createdAt;
  void batchId;
  return input;
}

/** KST 고정 수동 포맷 — toLocaleString은 서버/클라이언트 환경 차이로 하이드레이션 불일치를
 * 일으킬 수 있어서(이 세션에서 실측) 타임존에 의존하지 않는 수동 포맷을 씁니다. */
function formatKstDate(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 9 * 60 * 60 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isSame(a: ReceivingInput, b: ReceivingInput): boolean {
  return (Object.keys(a) as (keyof ReceivingInput)[]).every((key) => a[key] === b[key]);
}

type RowProps = {
  entry: ReceivingEntry;
  today: string;
  disabled: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onInlineSave: (id: string, entry: ReceivingInput) => void;
  onEdit: (entry: ReceivingEntry) => void;
  onDelete: (id: string) => void;
  onComplete: (entry: ReceivingEntry) => void;
  /** 같이 등록한 묶음의 줄 수(2 이상일 때만 `같이 등록한 n건` 단추). 0·1 이면 단추를 아예 안 그림 */
  batchSize: number;
  onSelectBatch: (entry: ReceivingEntry) => void;
  /** 입고 보고(카톡)에 든 줄 — 상태 옆 📨 표시 */
  reported?: boolean;
  /** 세부 구분(글자만). undefined 면 구분 칸 자체를 안 그림 */
  detail?: { bucket: string; from: string };
  showDetail: boolean;
};

const DETAIL_FROM_LABEL: Record<string, string> = {
  spec: '입고 때 적은 사양으로 계산했어요',
  screen: '화면크기 칸에서 읽었어요',
  modelText: '모델명 글에서 읽었어요',
  stock: 'IT재고 같은 자산번호의 값이에요',
  stockModel: 'IT재고 같은 모델의 값이에요',
  model: '모델명으로 짐작했어요',
  none: '알 수 없어요',
};

function ReceivingRow({
  entry,
  today,
  disabled,
  selected,
  reported,
  detail,
  showDetail,
  batchSize,
  onToggleSelect,
  onInlineSave,
  onEdit,
  onDelete,
  onComplete,
  onSelectBatch,
}: RowProps) {
  const [form, setForm] = useState<ReceivingInput>(() => toInput(entry));

  useEffect(() => {
    setForm(toInput(entry));
  }, [entry]);

  function set<K extends keyof ReceivingInput>(key: K, value: ReceivingInput[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function commit(next: ReceivingInput) {
    if (isSame(next, toInput(entry))) return;
    onInlineSave(entry.id, next);
  }

  function handleBlur() {
    commit(form);
  }

  function handleSelectChange<K extends keyof ReceivingInput>(key: K, value: ReceivingInput[K]) {
    const next = { ...form, [key]: value };
    setForm(next);
    commit(next); // select는 blur를 안 거치므로 바로 반영
  }

  const overdue = entry.status === '입고대기' && !!entry.expectedDate && entry.expectedDate < today;

  return (
    <tr>
      <td>
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect(entry.id)}
          aria-label={`${entry.assetId || entry.seq} 선택`}
        />
      </td>
      <td className="rcv-g1">{entry.seq}</td>
      <td className="rcv-g1" style={{ fontSize: '12px', color: 'var(--ink-500)' }}>{formatKstDate(entry.createdAt)}</td>
      <td className="rcv-g4">
        <select
          className="inline-cell-input"
          title={form.kind}
          value={form.kind}
          onChange={(e) => handleSelectChange('kind', e.target.value)}
          disabled={disabled}
        >
          {RECEIVING_KINDS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </td>
      <td className="rcv-status">
        <span className={`badge ${STATUS_BADGE_CLASS[entry.status] ?? 'badge-기타'}`} style={{ whiteSpace: 'nowrap' }}>{entry.status}</span>
        {reported && (
          <span className="rr-mark" title="입고 보고(카톡)에 들어간 줄이에요">
            📨
          </span>
        )}
      </td>
      <td>
        <select
          className="inline-cell-input"
          title={form.category}
          value={form.category}
          onChange={(e) => handleSelectChange('category', e.target.value)}
          disabled={disabled}
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </td>
      {showDetail && (
        <td className="rcv-detail" title={detail ? (DETAIL_FROM_LABEL[detail.from] ?? detail.from) : undefined}>
          {detail?.bucket || '-'}
        </td>
      )}
      <td className="rcv-g3">
        <input
          className="inline-cell-input"
          value={form.brand}
          onChange={(e) => set('brand', e.target.value)}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder="브랜드"
        />
      </td>
      <td>
        <input
          className="inline-cell-input"
          value={form.model}
          onChange={(e) => set('model', e.target.value)}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder="모델명"
        />
      </td>
      <td>
        <input
          className="inline-cell-input"
          value={form.assetId}
          onChange={(e) => set('assetId', e.target.value)}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder="자산번호"
        />
      </td>
      <td>
        <input
          className="inline-cell-input"
          value={form.serialNumber}
          onChange={(e) => set('serialNumber', e.target.value)}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder="시리얼번호"
        />
      </td>
      <td className="rcv-g2">
        <input
          className="inline-cell-input"
          value={form.vendor}
          onChange={(e) => set('vendor', e.target.value)}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder="발주처"
        />
      </td>
      <td className="rcv-g2">
        <input
          className="inline-cell-input"
          value={form.purchasePrice}
          onChange={(e) => set('purchasePrice', e.target.value)}
          onBlur={() => {
            const normalized = normalizeWonInput(form.purchasePrice);
            setForm((prev) => ({ ...prev, purchasePrice: normalized }));
            commit({ ...form, purchasePrice: normalized });
          }}
          disabled={disabled}
          placeholder="매입가"
        />
      </td>
      <td className="rcv-g1" style={{ textAlign: 'center' }}>
        {entry.purchaseUrl ? (
          <a href={entry.purchaseUrl} target="_blank" rel="noreferrer" title="구매 링크 열기">
            🔗
          </a>
        ) : (
          '-'
        )}
      </td>
      <td className="rcv-g1">
        {entry.category === '기타주변기기' ? (
          <input
            className="inline-cell-input"
            type="number"
            min={1}
            value={form.quantity}
            onChange={(e) => set('quantity', Number(e.target.value) || 1)}
            onBlur={handleBlur}
            disabled={disabled}
          />
        ) : (
          <span style={{ color: 'var(--ink-400)' }}>{entry.quantity}</span>
        )}
      </td>
      <td style={{ fontSize: '12px', color: 'var(--ink-500)' }}>
        {/* 칸이 좁으면 '지연' 딱지는 날짜 아래 줄로(옆으로 밀리지 않게) */}
        <div className="rcv-date">
          <input
            className="inline-cell-input"
            type="date"
            value={form.expectedDate}
            onChange={(e) => handleSelectChange('expectedDate', e.target.value)}
            disabled={disabled}
          />
          {overdue && (
            <span className="badge badge-악성" style={{ flexShrink: 0 }}>
              지연
            </span>
          )}
        </div>
      </td>
      <td className="rcv-g2">
        <input
          className="inline-cell-input"
          value={form.manager}
          onChange={(e) => set('manager', e.target.value)}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder="담당자"
        />
      </td>
      <td>
        <input
          className="inline-cell-input"
          value={form.notes}
          onChange={(e) => set('notes', e.target.value)}
          onBlur={handleBlur}
          disabled={disabled}
          placeholder="예: 거래처로 직송"
        />
      </td>
      <td>
        {/* 단추가 둘 이상이면 칸(150px) 안에서 아랫줄로 — 표를 옆으로 밀지 않게 */}
        <div className="row-actions" style={{ flexWrap: 'wrap' }}>
          {/*
            같이 등록한 묶음(2026-12-17) — 한 전표·한 붙여넣기로 같이 넣은 줄이 2건 이상일 때만.
            이 줄 자체가 아직 `입고대기`일 때만 보입니다 — 이미 끝난 줄에 붙이면 눌러도
            "이미 모두 처리됐어요"만 뜨고(사진 일괄 등록은 등록과 동시에 전부 입고완료)
            줄 키만 46px → 78px 로 커집니다.
          */}
          {batchSize >= 2 && entry.status === PENDING_STATUS && (
            <button
              type="button"
              className="chip"
              title={`이 줄과 같이 등록한 ${batchSize}건 중 아직 입고대기인 줄을 한 번에 고릅니다`}
              disabled={disabled}
              onClick={() => onSelectBatch(entry)}
            >
              같이 등록한 {batchSize}건
            </button>
          )}
          {entry.status === '입고대기' && (
            <button type="button" className="chip" title="입고완료 처리" disabled={disabled} onClick={() => onComplete(entry)}>
              입고완료
            </button>
          )}
          <button type="button" className="icon-btn" title="수정" disabled={disabled} onClick={() => onEdit(entry)}>
            ✎
          </button>
          <button
            type="button"
            className="icon-btn danger"
            title="삭제"
            disabled={disabled}
            onClick={() => onDelete(entry.id)}
          >
            🗑
          </button>
        </div>
      </td>
    </tr>
  );
}

/** 흐르는 글 대상 — 글자 칸(날짜·숫자 칸 빼고) */
const FLOW_SELECTOR = 'input.inline-cell-input:not([type=date]):not([type=number]):not([type=checkbox])';
/** 흐르는 빠르기(px/초)·양 끝에서 멈추는 시간(ms) */
const FLOW_SPEED = 45;
const FLOW_HOLD_START = 600;
const FLOW_HOLD_END = 1000;

/**
 * 칸보다 긴 글 — 마우스를 올리면 글자가 옆으로 흘러 끝까지 보였다가 처음으로 돌아옴(표를 옆으로 밀지 않고 다 보이게, 2026-12-02 사용자 요청).
 * 표에 한 번만 다는 위임 처리(칸마다 훅 없음). 입력 중(포커스)인 칸·움직임 줄이기 설정이면 안 흐름. 글은 바꾸지 않고 칸의 scrollLeft 만 움직임.
 */
function useFlowingText() {
  const cur = useRef<{ el: HTMLElement; raf: number } | null>(null);

  const stop = useCallback((reset: boolean) => {
    const c = cur.current;
    if (!c) return;
    cancelAnimationFrame(c.raf);
    c.el.classList.remove('is-flowing');
    if (reset) c.el.scrollLeft = 0;
    cur.current = null;
  }, []);

  useEffect(() => () => stop(true), [stop]);

  const onMouseOver = useCallback(
    (e: MouseEvent<HTMLElement>) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(FLOW_SELECTOR);
      if (!el || cur.current?.el === el) return;
      stop(true);
      if (document.activeElement === el) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 2) return;
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      const go = (max / FLOW_SPEED) * 1000;
      const back = go / 3;
      const cycle = FLOW_HOLD_START + go + FLOW_HOLD_END + back;
      const t0 = performance.now();
      el.classList.add('is-flowing');
      const state = { el, raf: 0 };
      const tick = (now: number) => {
        const t = (now - t0) % cycle;
        let x = 0;
        if (t < FLOW_HOLD_START) x = 0;
        else if (t < FLOW_HOLD_START + go) x = ((t - FLOW_HOLD_START) / go) * max;
        else if (t < FLOW_HOLD_START + go + FLOW_HOLD_END) x = max;
        else x = max * (1 - (t - FLOW_HOLD_START - go - FLOW_HOLD_END) / back);
        el.scrollLeft = x;
        state.raf = requestAnimationFrame(tick);
      };
      state.raf = requestAnimationFrame(tick);
      cur.current = state;
    },
    [stop],
  );

  const onMouseOut = useCallback(
    (e: MouseEvent<HTMLElement>) => {
      const c = cur.current;
      if (!c) return;
      const to = e.relatedTarget as Node | null;
      if (to && c.el.contains(to)) return;
      if (e.target === c.el || c.el.contains(e.target as Node)) stop(true);
    },
    [stop],
  );

  // 칸을 눌러 고치기 시작하면 흐름을 멈추고 브라우저에 맡김(글자 위치를 되돌리지 않음 — 커서가 튀지 않게)
  const onFocus = useCallback(
    (e: FocusEvent<HTMLElement>) => {
      if (cur.current && cur.current.el === e.target) stop(false);
    },
    [stop],
  );

  return { onMouseOver, onMouseOut, onFocus };
}

type Props = {
  entries: ReceivingEntry[];
  disabled: boolean;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  onInlineSave: (id: string, entry: ReceivingInput) => void;
  onEdit: (entry: ReceivingEntry) => void;
  onDelete: (id: string) => void;
  onComplete: (entry: ReceivingEntry) => void;
  /** 같이 등록한 묶음 id → 그 묶음의 줄 수(화면이 가진 전체 줄로 셈 — 거르기를 걸어도 안 변함) */
  batchSizes?: Record<string, number>;
  onSelectBatch: (entry: ReceivingEntry) => void;
  reportedIds?: ReadonlySet<string>;
  /** 줄 id → 세부 구분(27인치·U5고사노 …). 안 넘기면 구분 칸이 없음 */
  detailById?: Record<string, { bucket: string; from: string }>;
};

export default function ReceivingTable({
  entries,
  disabled,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onInlineSave,
  onEdit,
  onDelete,
  onComplete,
  batchSizes,
  onSelectBatch,
  reportedIds,
  detailById,
}: Props) {
  const showDetail = !!detailById;
  const today = todayStr();
  const allSelected = entries.length > 0 && entries.every((e) => selectedIds.has(e.id));
  const flow = useFlowingText();
  return (
    <div className="panel rcv-panel" style={{ paddingTop: '6px', overflowX: 'auto' }} {...flow}>
      {/* PC: 화면 폭에 맞춤(가로 이동 없음) — 좁으면 덜 쓰는 칸부터 숨김(globals.css .rcv-g1~3), 칸보다 긴 글은 마우스를 올리면 흘러서 다 보임.
          핸드폰에선 카드(m-cards) — 자주 보는 칸만 남기고 나머지(발주처·매입가·담당자·비고 등)는 ✎ 수정 창에서 */}
      <div className="rcv-hidden-note">화면이 좁아 일부 칸(순번·등록일·수량·발주처·매입가·담당자·유형 등)은 숨겼어요 — 화면을 넓히면 다시 보이고, 값은 줄의 ✎ 수정에서 고칠 수 있어요.</div>
      <table className="receiving-table m-cards">
        <thead>
          <tr>
            <th className="rcv-w-check" data-m="check">
              <input type="checkbox" checked={allSelected} onChange={onToggleSelectAll} aria-label="전체 선택" />
            </th>
            <th className="rcv-g1 rcv-w-seq" data-m="hide">순번</th>
            <th className="rcv-g1 rcv-w-created" data-m="hide">등록일</th>
            <th className="rcv-g4 rcv-w-kind">유형</th>
            <th className="rcv-w-status" data-m="badge">상태</th>
            <th className="rcv-w-cat">품목</th>
            {showDetail && <th className="rcv-w-detail" data-m="inline">구분</th>}
            <th className="rcv-g3 rcv-w-brand">브랜드</th>
            <th data-m="title">모델명</th>
            <th className="rcv-w-asset">자산번호</th>
            <th>시리얼번호</th>
            <th className="rcv-g2" data-m="hide">발주처</th>
            <th className="rcv-g2 rcv-w-price" data-m="hide">매입가</th>
            <th className="rcv-g1 rcv-w-link" data-m="hide">🔗</th>
            <th className="rcv-g1 rcv-w-qty" data-m="hide">수량</th>
            <th className="rcv-w-date" data-m="full">예상입고일</th>
            <th className="rcv-g2 rcv-w-manager" data-m="hide">담당자</th>
            <th data-m="hide">비고</th>
            <th className="rcv-w-act" data-m="actions" />
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <ReceivingRow
              key={entry.id}
              entry={entry}
              today={today}
              disabled={disabled}
              selected={selectedIds.has(entry.id)}
              reported={reportedIds?.has(entry.id) ?? false}
              detail={detailById?.[entry.id]}
              showDetail={showDetail}
              batchSize={(entry.batchId && batchSizes?.[entry.batchId]) || 0}
              onToggleSelect={onToggleSelect}
              onInlineSave={onInlineSave}
              onEdit={onEdit}
              onDelete={onDelete}
              onComplete={onComplete}
              onSelectBatch={onSelectBatch}
            />
          ))}
        </tbody>
      </table>
      {entries.length === 0 && (
        <div className="empty-state">
          <div>📥</div>
          <div>조건에 맞는 입고 건이 없어요. 필터를 조정하거나 새로 등록해 보세요.</div>
        </div>
      )}
    </div>
  );
}
