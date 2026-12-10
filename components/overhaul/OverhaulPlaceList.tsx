'use client';

import { useMemo, useState } from 'react';
import { parseLocationStatus_ } from '@/lib/inventory/status';
import { OVERHAUL_FIELD_MAX, OVERHAUL_SHELF_HINT_COUNT } from '@/lib/overhaulSpec/config';
import { OhBadge } from './OverhaulRowsTable';
import { shortDate, verdictShort, type DeviceView, type ListMode, type Tone } from './ohTypes';

export type PlaceItem = { assetId: string; location: string; spec: boolean };
/** 위치 적기 결과 한 대 — specNote = IT재고 사양 쪽 결과(요청했을 때만) */
export type PlaceOutcome = { assetId: string; ok: boolean; reason?: string; location?: string; specNote?: { text: string; tone: Tone } };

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
 */
export default function OverhaulPlaceList({
  mode,
  devices,
  stockWriteOn,
  onPlace,
}: {
  mode: ListMode;
  devices: DeviceView[];
  stockWriteOn: boolean;
  onPlace?: (items: PlaceItem[]) => Promise<PlaceOutcome[] | { error: string }>;
}) {
  const [shelf, setShelf] = useState<Record<string, string>>({});
  const [spec, setSpec] = useState<Record<string, boolean>>({});
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<Record<string, string>>({});
  const [doneSpec, setDoneSpec] = useState<Record<string, { text: string; tone: Tone }>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [topError, setTopError] = useState('');

  const isPlace = mode === 'place';
  const specOf = (d: DeviceView) => spec[d.assetId] ?? d.specToStockDefault;
  const canSave = (d: DeviceView) => !done[d.assetId] && isStockShelf(shelf[d.assetId] ?? '', d.category) && !d.serial.blocksStock;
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
      for (const r of list) {
        if (r.ok) {
          nextDone[r.assetId] = r.location ?? items.find((i) => i.assetId === r.assetId)?.location ?? '';
          if (r.specNote) nextSpec[r.assetId] = r.specNote;
        } else nextFail[r.assetId] = r.reason || '저장하지 못했어요';
      }
      setDone((p) => ({ ...p, ...nextDone }));
      setDoneSpec((p) => ({ ...p, ...nextSpec }));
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

  const saveOne = (d: DeviceView) => run([{ assetId: d.assetId, location: (shelf[d.assetId] ?? '').trim(), spec: specOf(d) }]);
  const saveChecked = () =>
    run(
      rest
        .filter((d) => picked.has(d.assetId) && canSave(d))
        .map((d) => ({ assetId: d.assetId, location: (shelf[d.assetId] ?? '').trim(), spec: specOf(d) })),
    );
  const checkedReady = rest.filter((d) => picked.has(d.assetId) && canSave(d)).length;

  if (!devices.length) {
    return (
      <div className="empty-state">
        <div>{mode === 'place' ? '📦' : '✅'}</div>
        {EMPTY_TEXT[mode]}
      </div>
    );
  }

  return (
    <div className="oh-place">
      {isPlace && !stockWriteOn ? (
        <div className="oh-band is-warn">
          미리보기 단계예요 — IT재고에 위치를 쓰는 기능이 아직 꺼져 있어서 [저장]은 눌러지지 않아요. 선반을 적어 두고 모양만 확인해 주세요.
        </div>
      ) : null}
      {topError ? <div className="oh-band is-bad">{topError}</div> : null}
      {isPlace ? (
        <div className="oh-place-bar">
          <span className="oh-sub">선반은 재고(상품화완료) 선반만 저장돼요. 서버가 한 번 더 확인해요.</span>
          <button type="button" className="btn btn-primary oh-btn" disabled={busy || !stockWriteOn || checkedReady === 0} onClick={saveChecked}>
            {busy ? '저장 중…' : `선택한 것 저장 (${checkedReady})`}
          </button>
        </div>
      ) : null}

      <table className="m-cards oh-table oh-devices">
        <thead>
          <tr>
            {isPlace ? (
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
            {isPlace ? (
              <th data-m="actions" data-label="저장">
                저장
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
            return (
              <tr key={d.assetId} className={`oh-row${placed ? ' is-done' : ''}`}>
                {isPlace ? (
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
                </td>
                {mode === 'specDiff' ? (
                  <td>
                    <div className="oh-spec">앱 {d.specLabel || '-'}</div>
                    <div className="oh-spec oh-dim">IT재고 {d.stockSpecLabel || '-'}</div>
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
                {isPlace ? (
                  <td>
                    {placed ? null : (
                      <button
                        type="button"
                        className="btn btn-primary oh-btn"
                        disabled={busy || !stockWriteOn || !valid || serialBad}
                        onClick={() => saveOne(d)}
                      >
                        저장
                      </button>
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
