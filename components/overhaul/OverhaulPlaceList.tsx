'use client';

import { useMemo, useState } from 'react';
import { parseLocationStatus_ } from '@/lib/inventory/status';
import { OVERHAUL_FIELD_MAX, OVERHAUL_SHELF_HINT_COUNT } from '@/lib/overhaulSpec/config';
import { OVERHAUL_HIDE_BATCH_MAX, OVERHAUL_HIDE_BUTTON } from '@/lib/overhaulSpec/hide';
import type { OverhaulOverrideCode, OverhaulSeenValues } from '@/lib/overhaulSpec/types';
import OverhaulConfirmDialog from './OverhaulConfirmDialog';
import './overhaulDiff.css';
import { OhBadge } from './OverhaulRowsTable';
import { canHideMode, hidable, shortDate, verdictShort, type DeviceView, type ListMode, type Tone } from './ohTypes';

/**
 * 한 대 보내기 — location 이 비면 위치는 안 쓰고 사양만(2026-12-17 `사양 다름`).
 * 2026-12-18 2차 — overrides·seen·fixSerial 은 `왜 다른지 보기` 창에서 사람이 확인했을 때만 붙음(안 붙으면 예전과 똑같이 막힘).
 */
export type PlaceItem = {
  assetId: string;
  location: string;
  spec: boolean;
  overrides?: OverhaulOverrideCode[];
  seen?: OverhaulSeenValues;
  fixSerial?: boolean;
};
/** 위치 적기 결과 한 대 — specNote·serialNote = IT재고 사양·시리얼 쪽 결과(요청했을 때만) */
export type PlaceOutcome = {
  assetId: string;
  ok: boolean;
  reason?: string;
  location?: string;
  specNote?: { text: string; tone: Tone };
  serialNote?: { text: string; tone: Tone };
};

/** 선반 칸이 "재고(상품화완료) 선반"인지 — 상태 규칙은 lib/inventory/status.ts 한 곳(정규식을 따로 만들지 않음) */
export function isStockShelf(loc: string, category: string): boolean {
  const v = loc.trim();
  if (!v || v.length > OVERHAUL_FIELD_MAX.placed_location) return false;
  return parseLocationStatus_(v, category, '').status === '상품화완료';
}

const EMPTY_TEXT: Record<ListMode, string> = {
  place: '지금 위치를 적을 기기가 없어요. 오버홀이 끝난 기기가 생기면 여기에 떠요.',
  specDiff: '앱에 저장된 사양과 IT재고 사양이 다른 기기가 없어요.',
  check: '확인이 필요한 기기가 없어요.',
  rented: '해당하는 기기가 없어요.',
};

/**
 * 기기 목록 — mode 'place' = 위치 지정 필요(선반 입력 + 추천 칩 + 저장), 나머지는 보기만.
 * 저장은 위(OverhaulPage)가 부름 → 서버가 선반 꼴·시리얼·임대중을 다시 검사. 저장된 기기는 이 화면 안에서만 "넣음 ✓"로 바뀜.
 *
 * 줄 치우기(2026-12-16): 세 목록(위치 적기·사양 다름·확인 필요) 줄마다 치우기 단추 + 줄 앞 체크칸 + `선택한 것 치우기`.
 * **목록에서만 숨김** — 치우기는 위(OverhaulPage)가 부르고, 이 화면은 단추만 보여 줍니다(기록·시트·IT재고는 그대로).
 */
export default function OverhaulPlaceList({
  mode,
  devices,
  stockWriteOn,
  onPlace,
  onHide,
  hideBusy = false,
  hideBlocked = '',
}: {
  mode: ListMode;
  devices: DeviceView[];
  stockWriteOn: boolean;
  onPlace?: (items: PlaceItem[]) => Promise<PlaceOutcome[] | { error: string }>;
  /** 고른 줄을 이 목록에서 치움 — 오류 글(없으면 null)을 돌려줌 */
  onHide?: (rows: DeviceView[]) => Promise<string | null>;
  hideBusy?: boolean;
  /** 치우기를 아직 못 할 때 보여 줄 한 줄(SQL 56번 전) — 있으면 단추 대신 이 글 */
  hideBlocked?: string;
}) {
  const [shelf, setShelf] = useState<Record<string, string>>({});
  const [spec, setSpec] = useState<Record<string, boolean>>({});
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<Record<string, string>>({});
  const [doneSpec, setDoneSpec] = useState<Record<string, { text: string; tone: Tone }>>({});
  const [doneSerial, setDoneSerial] = useState<Record<string, { text: string; tone: Tone }>>({});
  /** `왜 다른지 보기` 창에서 사람이 확인한 것(자산번호 → 뚫은 막이·시리얼 고치기·그때 본 값). 화면이 열려 있는 동안만 기억 */
  const [okd, setOkd] = useState<Record<string, { overrides: OverhaulOverrideCode[]; fixSerial: boolean; seen: OverhaulSeenValues }>>({});
  /** 창을 연 기기(한 대씩만 — D11) */
  const [askId, setAskId] = useState<string | null>(null);
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [topError, setTopError] = useState('');

  const isPlace = mode === 'place';
  const isSpecDiff = mode === 'specDiff';
  /** 사양·시리얼을 IT재고에 쓸 수 있는 목록(2026-12-18 2차 — `확인 필요`도 같이) */
  const canWrite = isSpecDiff || mode === 'check';
  const hideKind = canHideMode(mode) ? mode : null;
  // 치우기를 쓸 수 있는 목록인가(= 줄 앞 체크칸·치우기 단추를 보일 것인가)
  const canHide = !!onHide && !!hideKind;
  const specOf = (d: DeviceView) => spec[d.assetId] ?? d.specToStockDefault;
  const okOf = (d: DeviceView) => okd[d.assetId];
  /** 막이(시리얼 다름·판매·폐기·다시 나감)가 걸렸는데 아직 확인 창을 안 거친 줄 */
  const needAsk = (d: DeviceView) => d.serial.blocksStock && !okOf(d);
  const fixSerialOf = (d: DeviceView) => okOf(d)?.fixSerial === true;
  const canSave = (d: DeviceView) =>
    canWrite
      ? !done[d.assetId] && !needAsk(d) && (specOf(d) || fixSerialOf(d))
      : !done[d.assetId] && isStockShelf(shelf[d.assetId] ?? '', d.category) && !needAsk(d);
  // 사양 다름·확인 필요 목록에는 선반 칸이 없음 → 위치는 빈 글자(서버는 위치를 안 쓰고 사양·시리얼만 씀)
  const locOf = (d: DeviceView) => (canWrite ? '' : (shelf[d.assetId] ?? '').trim());
  /** 한 대 보낼 거리 — 확인한 줄만 막이 뚫기를 같이(서버가 seen 으로 한 번 더 봄) */
  const itemOf = (d: DeviceView): PlaceItem => {
    const ok = okOf(d);
    return {
      assetId: d.assetId,
      location: locOf(d),
      spec: specOf(d),
      ...(ok ? { overrides: ok.overrides, seen: ok.seen, fixSerial: ok.fixSerial } : {}),
    };
  };
  const rest = useMemo(() => devices.filter((d) => !done[d.assetId]), [devices, done]);

  const run = async (items: PlaceItem[]) => {
    if (!onPlace || busy || !items.length) return;
    setBusy(true);
    setTopError('');
    try {
      const out = await onPlace(items);
      if ('error' in out && !Array.isArray(out)) {
        setTopError(out.error);
        return;
      }
      const list = out as PlaceOutcome[];
      const nextDone: Record<string, string> = {};
      const nextFail: Record<string, string> = {};
      const nextSpec: Record<string, { text: string; tone: Tone }> = {};
      const nextSerial: Record<string, { text: string; tone: Tone }> = {};
      for (const r of list) {
        if (r.ok) {
          nextDone[r.assetId] = r.location || items.find((i) => i.assetId === r.assetId)?.location || '(사양만)';
          if (r.specNote) nextSpec[r.assetId] = r.specNote;
          if (r.serialNote) nextSerial[r.assetId] = r.serialNote;
        } else nextFail[r.assetId] = r.reason || '저장하지 못했어요';
      }
      setDone((p) => ({ ...p, ...nextDone }));
      setDoneSpec((p) => ({ ...p, ...nextSpec }));
      setDoneSerial((p) => ({ ...p, ...nextSerial }));
      setFailed((p) => {
        const n = { ...p, ...nextFail };
        for (const k of Object.keys(nextDone)) delete n[k];
        return n;
      });
      setPicked((p) => {
        const n = new Set(p);
        for (const k of Object.keys(nextDone)) n.delete(k);
        return n;
      });
    } catch {
      setTopError('저장 중에 끊겼어요. IT재고에 들어갔는지 확인하려면 🔄 다시 읽기를 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const saveOne = (d: DeviceView) => run([itemOf(d)]);
  const saveChecked = () => run(rest.filter((d) => picked.has(d.assetId) && canSave(d)).map(itemOf));
  const checkedReady = rest.filter((d) => picked.has(d.assetId) && canSave(d)).length;
  /** 고른 것 중 "확인 창을 한 대씩 거쳐야 하는" 줄 수(묶음에서는 건너뜀 — D11) */
  const checkedNeedAsk = rest.filter((d) => picked.has(d.assetId) && needAsk(d)).length;

  // ── 줄 치우기(목록에서만 숨김) ──
  const hidePicked = useMemo(() => rest.filter((d) => picked.has(d.assetId) && hidable(d)), [rest, picked]);
  const runHide = async (rows: DeviceView[]) => {
    if (!onHide || hideBusy || !rows.length) return;
    setTopError('');
    const err = await onHide(rows.slice(0, OVERHAUL_HIDE_BATCH_MAX));
    if (err) setTopError(err);
    else
      setPicked((p) => {
        const n = new Set(p);
        for (const d of rows) n.delete(d.assetId);
        return n;
      });
  };
  const hideButton = (d: DeviceView) =>
    canHide && hideKind ? (
      <button
        type="button"
        className="btn btn-ghost oh-btn oh-hide-btn"
        disabled={hideBusy || !hidable(d) || !!hideBlocked}
        title={hideBlocked || '이 줄을 목록에서만 치워요(기록은 그대로예요)'}
        onClick={() => void runHide([d])}
      >
        {OVERHAUL_HIDE_BUTTON[hideKind]}
      </button>
    ) : null;

  if (!devices.length) {
    return (
      <div className="empty-state">
        <div>{mode === 'place' ? '📦' : '✅'}</div>
        {EMPTY_TEXT[mode]}
      </div>
    );
  }

  const asking = askId === null ? null : (devices.find((d) => d.assetId === askId) ?? null);

  return (
    <div className="oh-place">
      {asking?.confirm ? (
        <OverhaulConfirmDialog
          row={asking.confirm}
          busy={busy}
          onConfirm={(overrides, fixSerial) => {
            // 창은 쓰지 않음 — 확인한 것만 이 줄에 적어 두고, 쓰는 것은 아래 [📥 IT재고에 사양 쓰기](서버가 seen 으로 다시 봄)
            setOkd((p) => ({ ...p, [asking.assetId]: { overrides, fixSerial, seen: asking.confirm!.seen } }));
            if (asking.specDiffers) setSpec((p) => ({ ...p, [asking.assetId]: true }));
            setAskId(null);
          }}
          onClose={() => setAskId(null)}
        />
      ) : null}
      {isPlace && !stockWriteOn ? (
        <div className="oh-band is-warn">
          미리보기 단계예요 — IT재고에 위치를 쓰는 기능이 아직 꺼져 있어서 [저장]은 눌러지지 않아요. 선반을 적어 두고 모양만 확인해 주세요.
        </div>
      ) : null}
      {topError ? <div className="oh-band is-bad">{topError}</div> : null}
      {canHide && hideBlocked ? <div className="oh-band is-warn">{hideBlocked}</div> : null}
      {isPlace || isSpecDiff || canHide ? (
        <div className="oh-place-bar">
          <span className="oh-sub">
            {isPlace
              ? '선반은 재고(상품화완료) 선반만 저장돼요. 서버가 한 번 더 확인해요.'
              : isSpecDiff
                ? 'IT재고 시트의 사양 칸만 바꿔요 — 위치·비고는 안 건드려요. 치우기는 이 목록에서만 숨겨요.'
                : '시리얼이 다르거나 비어 있으면 [왜 다른지 보기]에서 확인한 뒤 넣을 수 있어요. 치우기는 이 목록에서만 숨겨요.'}
          </span>
          <span className="oh-bar-btns">
            {canHide ? (
              <button
                type="button"
                className="btn btn-ghost oh-btn oh-hide-btn"
                disabled={hideBusy || hidePicked.length === 0 || !!hideBlocked}
                onClick={() => void runHide(hidePicked)}
              >
                {hideBusy ? '치우는 중…' : `선택한 것 치우기 (${hidePicked.length})`}
              </button>
            ) : null}
            {isPlace ? (
              <button type="button" className="btn btn-primary oh-btn" disabled={busy || !stockWriteOn || checkedReady === 0} onClick={saveChecked}>
                {busy ? '저장 중…' : `선택한 것 저장 (${checkedReady})`}
              </button>
            ) : null}
            {canWrite ? (
              <button type="button" className="btn btn-primary oh-btn" disabled={busy || !stockWriteOn || checkedReady === 0} onClick={saveChecked}>
                {busy ? '쓰는 중…' : `선택한 것 사양 쓰기 (${checkedReady})`}
              </button>
            ) : null}
          </span>
        </div>
      ) : null}
      {canWrite && checkedNeedAsk > 0 ? (
        <div className="oh-band is-warn">
          고른 것 중 {checkedNeedAsk}대는 시리얼·판정 때문에 확인이 필요해요 — 묶음에서는 건너뛰어요. 줄마다 [왜 다른지 보기]를 눌러 <b>한 대씩</b> 넣어 주세요.
        </div>
      ) : null}
      {canHide && hidePicked.length > OVERHAUL_HIDE_BATCH_MAX ? (
        <div className="oh-band is-warn">한 번에 {OVERHAUL_HIDE_BATCH_MAX}대까지 치워요 — 남은 {hidePicked.length - OVERHAUL_HIDE_BATCH_MAX}대는 한 번 더 눌러 주세요.</div>
      ) : null}

      <table className="m-cards oh-table oh-devices">
        <thead>
          <tr>
            {isPlace || canWrite || canHide ? (
              <th data-m="check" data-label="선택">
                선택
              </th>
            ) : null}
            <th data-m="title">자산번호</th>
            <th data-m="badge">판정</th>
            <th data-m="inline" data-label="기기">
              기기
            </th>
            <th data-m="inline" data-label="지금 위치">
              지금 위치
            </th>
            <th data-m="sub">오버홀 · 기준</th>
            <th data-m="inline" data-label="시리얼">
              시리얼
            </th>
            {mode === 'specDiff' ? (
              <th data-m="full" data-label="사양">
                앱 사양 ↔ IT재고 사양
              </th>
            ) : null}
            {mode === 'check' ? (
              <th data-m="full" data-label="확인할 것">
                확인할 것
              </th>
            ) : null}
            {isPlace ? (
              <th data-m="full nolabel" data-label="선반">
                선반 정하기
              </th>
            ) : null}
            {isPlace || canWrite || canHide ? (
              <th data-m="actions" data-label={isPlace ? '저장' : canWrite ? '사양 쓰기' : '치우기'}>
                {isPlace ? '저장' : canWrite ? '사양 쓰기 · 치우기' : '치우기'}
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {devices.map((d) => {
            const v = d.verdict;
            const s = d.serial;
            const base = d.base?.label ?? '';
            const placed = done[d.assetId];
            const value = shelf[d.assetId] ?? '';
            const valid = isStockShelf(value, d.category);
            const hints = (d.shelfHints ?? []).slice(0, OVERHAUL_SHELF_HINT_COUNT);
            const serialBad = d.serial.blocksStock;
            const ok = okd[d.assetId];
            const ask = needAsk(d);
            /** `왜 다른지 보기` 단추 — 막이가 걸렸거나 IT재고 시리얼을 고칠 수 있을 때(§3-3 — 추가 읽기 0) */
            const showWhy =
              canWrite &&
              !placed &&
              !!d.confirm &&
              // 시리얼뿐 아니라 판매·폐기·다시 나감 막이가 걸린 줄도 여기서 풀 수 있어야 함(2026-12-18 품질실)
              (serialBad || d.confirm.serialFix !== null || d.confirm.blockers.length > 0);
            /** `📥 … 쓰기` 단추 — 쓸 거리가 있을 때만(`확인 필요` 목록은 쓸 것이 없는 줄도 많음) */
            const showWrite = canWrite && (isSpecDiff || d.specDiffers || showWhy || !!ok);
            const whyBtn = showWhy ? (
              <button type="button" className="btn oh-btn" disabled={busy} onClick={() => setAskId(d.assetId)}>
                왜 다른지 보기
              </button>
            ) : null;
            return (
              <tr key={d.assetId} className={`oh-row${placed ? ' is-done' : ''}`}>
                {isPlace || canWrite || canHide ? (
                  <td className="oh-td-check">
                    {placed ? null : (
                      <input
                        type="checkbox"
                        aria-label={`${d.assetId} 선택`}
                        checked={picked.has(d.assetId)}
                        onChange={(e) =>
                          setPicked((p) => {
                            const n = new Set(p);
                            if (e.target.checked) n.add(d.assetId);
                            else n.delete(d.assetId);
                            return n;
                          })
                        }
                      />
                    )}
                  </td>
                ) : null}
                <td>
                  <b>{d.assetId}</b>
                </td>
                <td>
                  <OhBadge tone={v.tone} title={v.text}>
                    {verdictShort(v.state)}
                  </OhBadge>
                </td>
                <td>
                  {d.category}
                  {d.model ? ` · ${d.model}` : ''}
                  {d.gubun ? ` · ${d.gubun}` : ''}
                </td>
                <td>{d.location || '(비어 있음)'}</td>
                <td>
                  {d.overhaulDate ? `오버홀 ${shortDate(d.overhaulDate)}` : '오버홀 기록 없음'}
                  {base ? ` · 기준 ${base}` : ''}
                  {d.sheetBottomDiffers ? ' · IT재고 상세 사양은 시트의 다른 줄을 보여 줘요' : ''}
                </td>
                <td>
                  <OhBadge tone={s.tone}>{s.text}</OhBadge>
                  {doneSerial[d.assetId] ? (
                    <div className={`oh-hint ${doneSerial[d.assetId].tone === 'good' ? 'is-good' : 'is-warn'}`}>IT재고 시리얼: {doneSerial[d.assetId].text}</div>
                  ) : null}
                  {ok ? <div className="oh-line"><OhBadge tone="cyan">{ok.fixSerial ? '확인함 — 시리얼도 바꿔요' : '확인함 — 넣어요'}</OhBadge></div> : null}
                </td>
                {mode === 'specDiff' ? (
                  <td>
                    <div className="oh-spec">앱 {d.specLabel || '-'}</div>
                    <div className="oh-spec oh-dim">IT재고 {d.stockSpecLabel || '-'}</div>
                    {placed ? (
                      <div className="oh-hint is-good">IT재고 사양: {doneSpec[d.assetId]?.text ?? '바꿈'} ✓</div>
                    ) : (
                      <>
                        {ask ? <div className="oh-hint is-bad">시리얼이 달라요 — [왜 다른지 보기]에서 확인하면 넣을 수 있어요.</div> : null}
                        {failed[d.assetId] ? <div className="oh-hint is-bad">{failed[d.assetId]}</div> : null}
                        <label className="oh-check">
                          <input type="checkbox" checked={specOf(d)} onChange={(e) => setSpec((p) => ({ ...p, [d.assetId]: e.target.checked }))} />
                          <span>IT재고 사양도 바꾸기</span>
                        </label>
                      </>
                    )}
                  </td>
                ) : null}
                {mode === 'check' ? (
                  <td>
                    {d.checkReasons.length ? (
                      d.checkReasons.map((t, i) => (
                        <div key={i} className="oh-line">
                          {t}
                        </div>
                      ))
                    ) : (
                      <span className="oh-dim">-</span>
                    )}
                    {d.dupAsset ? (
                      // 같은 자산번호가 두 줄 — 앱이 어느 줄인지 못 골라 넣기를 잠갔습니다(2026-12-19 D2)
                      <a className="oh-df-fixlink" href={`/?asset=${encodeURIComponent(d.assetId)}`} target="_blank" rel="noopener noreferrer">
                        🔢 자산번호 바꾸기 열기 ↗
                      </a>
                    ) : null}
                    {placed ? (
                      <div className="oh-hint is-good">IT재고 사양: {doneSpec[d.assetId]?.text ?? '안 바꿈'} ✓</div>
                    ) : (
                      <>
                        {failed[d.assetId] ? <div className="oh-hint is-bad">{failed[d.assetId]}</div> : null}
                        {d.specDiffers ? (
                          <label className="oh-check">
                            <input type="checkbox" checked={specOf(d)} onChange={(e) => setSpec((p) => ({ ...p, [d.assetId]: e.target.checked }))} />
                            <span>IT재고 사양도 바꾸기 (앱 {d.specLabel || '-'} ↔ IT재고 {d.stockSpecLabel || '-'})</span>
                          </label>
                        ) : null}
                      </>
                    )}
                  </td>
                ) : null}
                {isPlace ? (
                  <td>
                    {placed ? (
                      <>
                        <span className="oh-good">
                          <b>{placed}</b> 에 넣음 ✓
                        </span>
                        {doneSpec[d.assetId] ? (
                          <div className={`oh-hint ${doneSpec[d.assetId].tone === 'good' ? 'is-good' : 'is-warn'}`}>IT재고 사양: {doneSpec[d.assetId].text}</div>
                        ) : null}
                      </>
                    ) : (
                      <div className="oh-shelf">
                        <input
                          className="oh-input oh-shelf-input"
                          value={value}
                          maxLength={OVERHAUL_FIELD_MAX.placed_location}
                          placeholder="선반 (예: C2)"
                          aria-label={`${d.assetId} 선반`}
                          autoCapitalize="characters"
                          autoCorrect="off"
                          spellCheck={false}
                          onChange={(e) => setShelf((p) => ({ ...p, [d.assetId]: e.target.value }))}
                        />
                        {hints.length ? (
                          <div className="oh-chips" aria-label="추천 선반">
                            {hints.map((h) => (
                              <button
                                key={h}
                                type="button"
                                className={`chip oh-chip${value.trim() === h ? ' active' : ''}`}
                                onClick={() => setShelf((p) => ({ ...p, [d.assetId]: h }))}
                              >
                                {h}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span className="oh-sub">추천할 선반이 없어요 — 직접 적어 주세요</span>
                        )}
                        {value.trim() && !valid ? <div className="oh-hint is-warn">재고 선반이 아니에요(예: C2). 이 위치로는 저장 안 돼요.</div> : null}
                        {serialBad ? <div className="oh-hint is-bad">시리얼이 달라서 이 기기는 IT재고에 쓰지 않아요.</div> : null}
                        {failed[d.assetId] ? <div className="oh-hint is-bad">{failed[d.assetId]}</div> : null}
                        {d.specDiffers ? (
                          <label className="oh-check">
                            <input type="checkbox" checked={specOf(d)} onChange={(e) => setSpec((p) => ({ ...p, [d.assetId]: e.target.checked }))} />
                            <span>IT재고 사양도 바꾸기</span>
                          </label>
                        ) : null}
                      </div>
                    )}
                  </td>
                ) : null}
                {isPlace || canWrite || canHide ? (
                  <td className="oh-td-act">
                    {placed ? null : (
                      <>
                        {isPlace ? (
                          <button
                            type="button"
                            className="btn btn-primary oh-btn"
                            disabled={busy || !stockWriteOn || !valid || serialBad}
                            onClick={() => saveOne(d)}
                          >
                            저장
                          </button>
                        ) : null}
                        {whyBtn}
                        {showWrite ? (
                          <button
                            type="button"
                            className="btn btn-primary oh-btn"
                            disabled={busy || !stockWriteOn || !canSave(d)}
                            title={
                              ask
                                ? '[왜 다른지 보기]에서 먼저 확인해 주세요'
                                : !specOf(d) && !fixSerialOf(d)
                                  ? "'IT재고 사양도 바꾸기'를 체크해야 써요"
                                  : !stockWriteOn
                                    ? 'IT재고 쓰기가 꺼져 있어요'
                                    : 'IT재고에 앱 사양을 써요'
                            }
                            onClick={() => saveOne(d)}
                          >
                            {fixSerialOf(d) && !specOf(d) ? '📥 IT재고에 시리얼 쓰기' : '📥 IT재고에 사양 쓰기'}
                          </button>
                        ) : null}
                        {hideButton(d)}
                      </>
                    )}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
      {isPlace && Object.keys(done).length > 0 && rest.length === 0 ? (
        <div className="oh-band is-good">모두 넣었어요 ✓ — 🔄 다시 읽기로 최신 목록을 볼 수 있어요.</div>
      ) : null}
    </div>
  );
}
