'use client';

import { useState } from 'react';
import { autoHoldText, isAutoHoldReason } from '@/lib/overhaulSpec/autoRules';
import type { OverhaulInboxDiffView, OverhaulInboxListResult, OverhaulInboxRowView, OverhaulOverrideCode, OverhaulSeenValues } from '@/lib/overhaulSpec/types';
import OverhaulConfirmDialog from './OverhaulConfirmDialog';
import { OhBadge } from './OverhaulRowsTable';
import './overhaulInbox.css';

/** [이 번호로 저장]·[넣기] 가 돌려주는 한 줄(화면 맨 위에 띄움) */
export type InboxActionOutcome = { ok: boolean; message: string };

type Props = {
  /** null = 아직 안 읽음 */
  list: OverhaulInboxListResult | null;
  loading: boolean;
  /** '' = 오류 없음 */
  error: string;
  onRefresh: () => void;
  /** [원문 열기](부품을 못 읽은 줄만) — 원문을 아래 붙여넣기 칸으로 */
  onTake: (ids: string[]) => void;
  /** [🗑 지우기] — 손볼 것·기록됨 둘 다 목록에서 치움(저장된 기록은 그대로) */
  onVoid: (ids: string[]) => void;
  /** [↩ 되살리기] — 치운 줄을 다시 목록으로(잘못 치웠을 때) */
  onRestore: (ids: string[]) => void;
  /**
   * [이 번호로 저장] — 보류 줄을 그 자리에서(번호를 고쳤으면 그 번호로, confirmMac = "번호가 맞아요").
   * overrides·seen = 확인 창에서 사람이 체크한 막이와 그때 본 값(§7-3 — 서버가 방금 읽은 값과 견줌). 없으면 예전 그대로.
   * fixSerial = "IT재고 시리얼도 이 번호로"(값은 안 보냄 — 서버가 기록에서 가져옴).
   */
  onResolve: (
    id: string,
    assetId: string,
    confirmMac: boolean,
    overrides?: OverhaulOverrideCode[],
    seen?: OverhaulSeenValues,
    fixSerial?: boolean,
  ) => Promise<InboxActionOutcome>;
  /** [왜 다른지 보기] — 누를 때만 IT재고를 읽어 "바뀐 것"을 돌려줌(목록은 안 읽음) */
  onDiff: (id: string, assetId: string) => Promise<{ ok: true; row: OverhaulInboxDiffView } | { ok: false; error: string }>;
  /** 📍 위치 [넣기] — 기존 placeOverhaulDevices 한 길(위치만) */
  onPlace: (assetId: string, location: string) => Promise<InboxActionOutcome>;
  /** 이 줄들은 단추를 잠금 */
  busyIds: readonly string[];
};

/** 손볼 것 이유 → 쉬운 말 한 줄 — 자동 처리가 꺼져 있을 때(예전 [담기] 방식) */
const PROBLEM_TEXT_OLD: Record<string, string> = {
  no_asset_id: '자산번호를 못 읽었어요 — [담기] 후 자산번호를 적고 저장',
  unreadable: '부품을 못 읽었어요 — [담기] 후 부품 칸을 적고 저장',
  broken_text: '글자가 깨진 것 같아요 — .bat 를 UTF-8 로 저장해 다시 올려 주세요',
  too_long: '원문이 너무 길어요 — 줄여서 다시 올려 주세요',
  same_day: '같은 기기·같은 날 기록이 이미 있어요 — [담기] 후 "나중 것으로 바꾸기"를 골라 저장',
  stock_read_failed: 'IT재고를 못 읽었어요 — [담기] 후 미리보기를 누르고 저장',
  db_error: '저장에 실패했어요 — [담기] 후 다시 저장',
  no_vendor_column: '남의 기기 칸이 아직 없어요 — 담당자가 SQL 순서표 51번을 실행한 뒤 [담기] 후 저장해 주세요',
};

/** 같은 이유 — 자동 처리가 켜져 있을 때([이 번호로 저장]으로 그 자리에서 풂) */
const PROBLEM_TEXT_AUTO: Record<string, string> = {
  no_asset_id: '자산번호를 못 읽었어요 — 번호를 적고 [이 번호로 저장]',
  unreadable: '부품을 못 읽었어요 — [원문 열기]로 부품 칸을 적고 저장',
  broken_text: '글자가 깨진 것 같아요 — .bat 를 UTF-8 로 저장해 다시 올려 주세요',
  too_long: '원문이 너무 길어요 — 줄여서 다시 올려 주세요',
  same_day: '같은 기기·같은 날 기록이 이미 있어요 — [이 번호로 저장]을 누르면 나중 것으로 바꿔요',
  db_error: '저장에 실패했어요 — [이 번호로 저장]으로 다시',
  no_vendor_column: '남의 기기 칸이 아직 없어요 — 담당자가 SQL 순서표 51번을 실행한 뒤 [이 번호로 저장]',
};

function problemText(code: string, autoOn: boolean): string {
  if (autoOn) {
    const hold = autoHoldText(code);
    if (hold) return hold;
    return PROBLEM_TEXT_AUTO[code] ?? '확인이 필요해요 — [이 번호로 저장]';
  }
  if (!code) return '확인이 필요해요 — [담기] 후 미리보기';
  return PROBLEM_TEXT_OLD[code] ?? '확인이 필요해요 — [담기] 후 미리보기';
}

/** 받은 때 — 한국 시각 "12.15 14:03" */
function whenText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const p = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${g('month')}.${g('day')} ${g('hour')}:${g('minute')}`;
}

function stateBadge(r: OverhaulInboxRowView) {
  if (r.state === 'new') return <OhBadge tone="warn">손볼 것</OhBadge>;
  if (r.state === 'done') {
    return r.specId ? <OhBadge tone="good">기록됨</OhBadge> : <OhBadge tone="bad">기록이 지워짐</OhBadge>;
  }
  return <OhBadge tone="muted">치움</OhBadge>;
}

/**
 * 📥 CMD 로 받은 것 — ④단계(2026-12-18): 스크립트로 올리면 **저절로** 처리되므로 [담기]가 없고,
 * ✅ 바로 들어감(최근 24시간) · ⏸ 보류(골라 주세요) 두 묶음 + 접힌 "받은 것 전부".
 * 값은 전부 props(서버 액션은 위 OverhaulPage 가 부름). 원문 글자는 여기 오지 않음 — 번호·6조각 요약·시각·이유뿐.
 * 자동 처리가 꺼져 있으면(list.autoOn=false) 예전 [담기] 화면 그대로.
 */
export default function OverhaulInboxBox({ list, loading, error, onRefresh, onTake, onVoid, onRestore, onResolve, onDiff, onPlace, busyIds }: Props) {
  const busy = new Set(busyIds);
  /** 번호 칸(줄 id → 글) · 위치 칸(줄 id → 글) · 처리 중 줄 · 맨 위 알림 */
  const [assetEdits, setAssetEdits] = useState<Record<string, string>>({});
  const [placeEdits, setPlaceEdits] = useState<Record<string, string>>({});
  const [working, setWorking] = useState<string[]>([]);
  const [notice, setNotice] = useState<InboxActionOutcome | null>(null);
  /** [왜 다른지 보기] 창 — 누를 때만 읽어 둔 한 줄(열려 있는 동안만 기억) */
  const [diffRow, setDiffRow] = useState<OverhaulInboxDiffView | null>(null);
  const [diffBusy, setDiffBusy] = useState(false);

  const refreshBtn = (
    <button type="button" className="btn oh-btn" disabled={loading} onClick={onRefresh} aria-label="받은 원문 다시 읽기">
      {loading ? '읽는 중…' : '🔄'}
    </button>
  );
  const errorBand = error ? <div className="oh-band is-warn">{error}</div> : null;

  if (list && !list.ok && list.missingTable) {
    return (
      <div className="oh-inbox">
        <div className="oh-inbox-head">
          <b>📥 CMD 로 받은 원문</b>
          {refreshBtn}
        </div>
        <div className="oh-band is-warn">SQL 먼저 — 받은 원문함 표(47번)를 아직 안 만들었어요</div>
        {errorBand}
      </div>
    );
  }

  if (!list) {
    return (
      <div className="oh-inbox">
        <div className="oh-inbox-head">
          <b>📥 CMD 로 받은 원문</b>
          {refreshBtn}
        </div>
        {errorBand}
        <div className="oh-sub">{loading ? '받은 원문을 읽는 중이에요…' : '아직 읽지 않았어요. 🔄 를 눌러 주세요.'}</div>
      </div>
    );
  }

  if (!list.ok) {
    return (
      <div className="oh-inbox">
        <div className="oh-inbox-head">
          <b>📥 CMD 로 받은 원문</b>
          {refreshBtn}
        </div>
        <div className="oh-band is-bad">받은 원문을 읽지 못했어요 — {list.error || '잠시 뒤 🔄 를 눌러 주세요'}</div>
        {errorBand}
      </div>
    );
  }

  const autoOn = list.autoOn;
  const todo = list.rows.filter((r) => r.state === 'new');
  const todoIds = todo.map((r) => r.id);
  const allDisabled = todoIds.length === 0 || todoIds.some((id) => busy.has(id));
  // 최근 24시간(읽은 시각 기준 — 렌더마다 시계를 읽지 않음)
  const cutoff = Date.parse(list.readAt) - 24 * 3_600_000;
  const recentDone = list.rows.filter(
    (r) => r.state === 'done' && r.specId && r.doneVia === 'collect' && Date.parse(r.doneAt ?? r.receivedAt) >= cutoff,
  );

  const lock = (id: string, on: boolean) => setWorking((p) => (on ? [...new Set([...p, id])] : p.filter((x) => x !== id)));

  const resolve = async (
    r: OverhaulInboxRowView,
    confirmMac: boolean,
    overrides?: OverhaulOverrideCode[],
    seen?: OverhaulSeenValues,
    fixSerial?: boolean,
  ) => {
    lock(r.id, true);
    setNotice(null);
    try {
      const typed = (assetEdits[r.id] ?? '').trim();
      const res = await onResolve(r.id, typed, confirmMac, overrides, seen, fixSerial);
      setNotice(res);
      return res;
    } finally {
      lock(r.id, false);
    }
  };

  /** [왜 다른지 보기] — 그 줄만 한 번 읽어 창을 엶(목록은 그대로) */
  const openDiff = async (r: OverhaulInboxRowView) => {
    lock(r.id, true);
    setNotice(null);
    try {
      const res = await onDiff(r.id, (assetEdits[r.id] ?? '').trim());
      if (!res.ok) {
        setNotice({ ok: false, message: res.error });
        return;
      }
      setDiffRow(res.row);
    } finally {
      lock(r.id, false);
    }
  };

  /** 확인 창 [맞아요, 넣어요] — 체크한 막이·시리얼 고치기와 **그 창이 본 값**을 같이 보냄 */
  const confirmDiff = async (overrides: OverhaulOverrideCode[], fixSerial: boolean) => {
    const row = diffRow;
    if (!row) return;
    const target = list && list.ok ? list.rows.find((x) => x.id === row.id) : undefined;
    if (!target) {
      setDiffRow(null);
      setNotice({ ok: false, message: '그 줄이 목록에서 사라졌어요 — 🔄 로 다시 읽어 주세요.' });
      return;
    }
    setDiffBusy(true);
    try {
      const res = await resolve(target, false, overrides, row.seen, fixSerial);
      if (res.ok) setDiffRow(null);
    } finally {
      setDiffBusy(false);
    }
  };

  const place = async (r: OverhaulInboxRowView) => {
    const assetId = (r.recordAssetId || r.assetHint || '').trim();
    const loc = (placeEdits[r.id] ?? '').trim();
    if (!assetId || !loc) {
      setNotice({ ok: false, message: '위치를 적어 주세요.' });
      return;
    }
    lock(r.id, true);
    setNotice(null);
    try {
      setNotice(await onPlace(assetId, loc));
    } finally {
      lock(r.id, false);
    }
  };

  const placeCell = (r: OverhaulInboxRowView, locked: boolean) => (
    <div className="oh-ib-place">
      <input
        className="oh-ib-input"
        type="text"
        placeholder="선반 예: A1"
        aria-label="선반 위치"
        maxLength={30}
        value={placeEdits[r.id] ?? ''}
        disabled={locked}
        onChange={(e) => setPlaceEdits((p) => ({ ...p, [r.id]: e.target.value }))}
      />
      <button type="button" className="btn oh-btn" disabled={locked || !(placeEdits[r.id] ?? '').trim()} onClick={() => void place(r)}>
        넣기
      </button>
    </div>
  );

  // ───── 보류 표(자동 처리 켜짐) ─────
  const holdTable = (
    <table className="m-cards oh-table oh-inbox-table oh-ib-table">
      <thead>
        <tr>
          <th data-m="title" className="oh-ib-c-asset">
            자산번호
          </th>
          <th data-m="sub" data-label="요약 사양" className="oh-ib-c-spec">
            요약 사양
          </th>
          <th data-m="full" data-label="이유" className="oh-ib-c-why">
            이유
          </th>
          <th data-m="full" data-label="위치" className="oh-ib-c-place">
            위치
          </th>
          <th data-m="actions" data-label="처리" className="oh-ib-c-act">
            처리
          </th>
        </tr>
      </thead>
      <tbody>
        {todo.map((r) => {
          const locked = busy.has(r.id) || working.includes(r.id);
          const hasRecord = isAutoHoldReason(r.problem);
          const macHold = r.problem === 'mac_other' || r.problem === 'mac_many';
          const canResolve = r.problem !== 'broken_text' && r.problem !== 'too_long';
          return (
            <tr key={r.id} className="oh-row">
              <td>
                {canResolve && r.problem !== 'unreadable' ? (
                  <input
                    className="oh-ib-input"
                    type="text"
                    aria-label="자산번호"
                    maxLength={60}
                    placeholder={r.assetHint || '번호 없음'}
                    value={assetEdits[r.id] ?? r.assetHint}
                    disabled={locked}
                    onChange={(e) => setAssetEdits((p) => ({ ...p, [r.id]: e.target.value }))}
                  />
                ) : (
                  <b>{r.assetHint || '번호 없음'}</b>
                )}
              </td>
              <td className="oh-ib-spec" title={r.summary || ''}>
                {r.summary || '못 읽음'}
              </td>
              <td className="oh-ib-why">
                {problemText(r.problem, true)}
                <div className="oh-sub oh-ib-note">{whenText(r.receivedAt)} 받음</div>
              </td>
              <td>{hasRecord && (r.assetHint || r.recordAssetId) ? placeCell(r, locked) : <span className="oh-dim">-</span>}</td>
              <td>
                <div className="oh-ib-act">
                  {canResolve && r.problem !== 'unreadable' ? (
                    <button type="button" className="btn oh-btn btn-primary" disabled={locked} onClick={() => void resolve(r, false)}>
                      이 번호로 저장
                    </button>
                  ) : null}
                  {canResolve && r.problem !== 'unreadable' ? (
                    <button
                      type="button"
                      className="btn oh-btn"
                      disabled={locked}
                      onClick={() => void openDiff(r)}
                      title="IT재고·지난 기록과 무엇이 어떻게 다른지 보고, 넣을지 고릅니다"
                    >
                      왜 다른지 보기
                    </button>
                  ) : null}
                  {macHold ? (
                    <button
                      type="button"
                      className="btn oh-btn"
                      disabled={locked}
                      onClick={() => void resolve(r, true)}
                      title="번호가 맞다고 확인했어요 — MAC 이 다른 기기를 가리켜도 이 번호로 넣어요"
                    >
                      번호가 맞아요
                    </button>
                  ) : null}
                  {r.needsRaw ? (
                    <button type="button" className="btn oh-btn" disabled={locked} onClick={() => onTake([r.id])} title="원문을 아래 붙여넣기 칸으로 — 부품 칸을 적고 저장해요">
                      원문 열기
                    </button>
                  ) : null}
                  <button type="button" className="btn oh-btn" disabled={locked} onClick={() => onVoid([r.id])} title="저장 안 하고 목록에서 치워요">
                    🗑
                  </button>
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  // ───── 바로 들어감 표 ─────
  const doneTable = (
    <table className="m-cards oh-table oh-inbox-table oh-ib-table">
      <thead>
        <tr>
          <th data-m="title" className="oh-ib-c-asset">
            자산번호
          </th>
          <th data-m="sub" data-label="요약 사양" className="oh-ib-c-spec">
            요약 사양
          </th>
          <th data-m="badge" data-label="결과" className="oh-ib-c-why">
            결과
          </th>
          <th data-m="full" data-label="위치" className="oh-ib-c-place">
            위치
          </th>
          <th data-m="actions" data-label="처리" className="oh-ib-c-act">
            처리
          </th>
        </tr>
      </thead>
      <tbody>
        {recentDone.map((r) => {
          const locked = busy.has(r.id) || working.includes(r.id);
          return (
            <tr key={r.id} className="oh-row is-done">
              <td>
                <b>{r.recordAssetId || r.assetHint || '번호 없음'}</b>
              </td>
              <td className="oh-ib-spec" title={r.summary || ''}>
                {r.summary || '-'}
              </td>
              <td>
                {r.stockSpecAt ? <OhBadge tone="good">사양 넣음 {whenText(r.stockSpecAt)}</OhBadge> : <OhBadge tone="muted">기록만(IT재고는 그대로)</OhBadge>}
              </td>
              <td>{placeCell(r, locked)}</td>
              <td>
                <div className="oh-ib-act">
                  <button type="button" className="btn oh-btn" disabled={locked} onClick={() => onVoid([r.id])} title="목록에서만 치워요 — 저장된 기록은 그대로예요">
                    🗑
                  </button>
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  // ───── 받은 것 전부(접힘) — 상태 배지·시각·글자 수 ─────
  const allTable = (
    <table className="m-cards oh-table oh-inbox-table">
      <thead>
        <tr>
          <th data-m="title">자산번호</th>
          <th data-m="badge" data-label="상태">
            상태
          </th>
          <th data-m="sub">받은 시각</th>
          <th data-m="inline" data-label="글자">
            글자 수
          </th>
          <th data-m="full" data-label="이유">
            이유
          </th>
          <th data-m="actions" data-label="처리">
            처리
          </th>
        </tr>
      </thead>
      <tbody>
        {list.rows.map((r) => {
          const locked = busy.has(r.id);
          return (
            <tr key={r.id} className={`oh-row${r.state === 'new' ? '' : ' is-done'}`}>
              <td>
                <b>{r.recordAssetId || r.assetHint || '번호 없음'}</b>
              </td>
              <td>{stateBadge(r)}</td>
              <td>{whenText(r.receivedAt)}</td>
              <td>{r.textChars.toLocaleString('ko-KR')}자</td>
              <td>{r.state === 'new' ? problemText(r.problem, autoOn) : r.state === 'done' && !r.specId ? '기록이 지워졌어요' : '-'}</td>
              <td>
                {r.state === 'new' || r.state === 'done' ? (
                  <>
                    {!autoOn || (r.state === 'new' && r.needsRaw) ? (
                      <button type="button" className={`btn oh-btn${r.state === 'new' ? ' btn-primary' : ''}`} disabled={locked} onClick={() => onTake([r.id])}>
                        {autoOn ? '원문 열기' : '담기'}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn oh-btn"
                      disabled={locked}
                      onClick={() => onVoid([r.id])}
                      title={r.state === 'done' ? '목록에서만 치워요 — 저장된 기록은 그대로예요' : '저장 안 하고 목록에서 치워요'}
                    >
                      🗑 지우기
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn oh-btn"
                    disabled={locked}
                    onClick={() => onRestore([r.id])}
                    title="다시 목록으로 꺼내요 — 기록이 됐던 줄은 '기록됨'으로 돌아가요"
                  >
                    ↩ 되살리기
                  </button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const allDetails =
    list.rows.length > 0 ? (
      <details className="oh-recent oh-inbox-all">
        <summary>▸ 받은 것 전부 ({list.rows.length})</summary>
        {allTable}
      </details>
    ) : null;

  const noticeBand = notice ? <div className={`oh-band ${notice.ok ? 'is-good' : 'is-warn'} oh-ib-msg`}>{notice.message}</div> : null;

  // 확인 창 — createPortal 이라 어디에 두어도 화면 가운데에 뜸(한 대씩만)
  const confirmWin = diffRow ? (
    <OverhaulConfirmDialog
      row={diffRow}
      busy={diffBusy}
      onConfirm={(codes, fixSerial) => void confirmDiff(codes, fixSerial)}
      onFix={() => {
        setDiffRow(null);
        setNotice({ ok: false, message: '자산번호 칸에 맞는 번호를 적고 다시 눌러 주세요.' });
      }}
      onClose={() => setDiffRow(null)}
    />
  ) : null;

  // ───── 자동 처리 꺼짐: 예전 화면(담기 방식) 그대로 ─────
  if (!autoOn) {
    if (todo.length === 0) {
      return (
        <div className="oh-inbox is-empty">
          <div className="oh-inbox-head">
            <span className="oh-dim">CMD 로 받은 원문 — 손볼 것 없음</span>
            {refreshBtn}
          </div>
          {errorBand}
          {allDetails}
        </div>
      );
    }
    return (
      <div className="oh-inbox">
        <div className="oh-inbox-head">
          <b>📥 CMD 로 받은 원문 — 손볼 것 {list.newCount}건</b>
          {refreshBtn}
        </div>
        {errorBand}
        <div className="oh-inbox-bar">
          <span className="oh-sub">[담기]를 누르면 원문이 아래 붙여넣기 칸으로 들어가요. 저장해야 기록이 돼요. 안 올릴 거면 [🗑 지우기].</span>
          {todo.length > 1 ? (
            <button type="button" className="btn btn-primary oh-btn" disabled={allDisabled} onClick={() => onTake(todoIds)}>
              전부 담기 ({todo.length})
            </button>
          ) : null}
        </div>
        {list.newCount > todo.length ? (
          <div className="oh-band">손볼 것이 {list.newCount}건이라 앞의 {todo.length}건만 보여요. 처리하고 🔄 를 누르면 다음 건이 떠요.</div>
        ) : null}
        {allTable}
      </div>
    );
  }

  // ───── 자동 처리 켜짐 ─────
  if (todo.length === 0 && recentDone.length === 0) {
    return (
      <div className="oh-inbox is-empty">
        <div className="oh-inbox-head">
          <span className="oh-dim">CMD 로 받은 것 — 오늘 자동으로 들어간 {list.autoToday}대 · 보류 없음</span>
          {refreshBtn}
        </div>
        {errorBand}
        {noticeBand}
        {allDetails}
        {confirmWin}
      </div>
    );
  }

  return (
    <div className="oh-inbox">
      <div className="oh-inbox-head">
        <b>
          📥 CMD 로 받은 것 — 오늘 자동으로 들어간 {list.autoToday}대 · 보류 {list.newCount}건
        </b>
        {refreshBtn}
      </div>
      {errorBand}
      {noticeBand}
      <div className="oh-sub">스크립트로 올리면 저절로 IT재고 사양에 들어가요(위치는 안 바꿔요). 헷갈리는 것만 아래 보류에 남아요.</div>
      {todo.length ? (
        <>
          <div className="oh-ib-sec">
            ⏸ 보류 — 골라 주세요
            <span className="oh-dim">{todo.length}건</span>
          </div>
          {list.newCount > todo.length ? (
            <div className="oh-band">보류가 {list.newCount}건이라 앞의 {todo.length}건만 보여요. 처리하고 🔄 를 누르면 다음 건이 떠요.</div>
          ) : null}
          {holdTable}
        </>
      ) : null}
      {recentDone.length ? (
        <>
          <div className="oh-ib-sec">
            ✅ 바로 들어감 — 최근 24시간
            <span className="oh-dim">{recentDone.length}건</span>
          </div>
          {doneTable}
        </>
      ) : null}
      {allDetails}
      {confirmWin}
    </div>
  );
}
