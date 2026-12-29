'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ASSET_NO_MISSING_TABLE_MESSAGE,
  ASSET_NO_ISSUING_STALE_MS,
  ASSET_NO_PURPOSE_MAX,
  ASSET_NO_BY_MAX,
  ISSUE_MAX,
  ISSUE_PIECES_MAX,
  LOW_REMAIN,
} from '@/lib/assetNo/config';
import { takeNumbers } from '@/lib/assetNo/ranges';
import { formatAssetNo, pieceLine, rangeText } from '@/lib/assetNo/rules';
import { typedAssetNoBy } from '@/lib/assetNo/by';
import AdjustDialog from './AdjustDialog';
import { allSeriesText, BY_STORAGE_KEY, copyText, fmtKst, parseNoText, seriesCalc, seriesState } from './helpers';
import IssueConfirmDialog from './IssueConfirmDialog';
import { KakaoStatus, PieceLines } from './IssueParts';
import SeriesDialog from './SeriesDialog';
import type { AssetNoIssueRow, AssetNoPageProps, AssetNoSeriesRow } from './types';
import './assetNo.css';
import { useOverlayClose } from '@/lib/useOverlayClose';

const COUNT_CHIPS = [10, 50, 100];
const RECENT_STEP = 30;

function isMobileNow(): boolean {
  try {
    return window.matchMedia('(max-width: 640px)').matches;
  } catch {
    return false;
  }
}

/** 자산기번 발번 화면 본체 — 값은 전부 props, 서버 액션은 콜백으로만 부름. 폴링 없음(🔄 만). */
export default function AssetNoPage(props: AssetNoPageProps) {
  const { kakaoEnabled } = props;

  // 화면 안에서 바로 반영하려고 사본을 들고 있음 — 서버 값이 다시 오면(🔄·새로 고침) 그것으로 갈아 끼움
  const [seriesList, setSeriesList] = useState<AssetNoSeriesRow[]>(props.series);
  const [issues, setIssues] = useState<AssetNoIssueRow[]>(props.issues);
  useEffect(() => setSeriesList(props.series), [props.series]);
  useEffect(() => setIssues(props.issues), [props.issues]);

  const [selectedId, setSelectedId] = useState('');
  const [countText, setCountText] = useState('100');
  const [by, setBy] = useState('');
  const [purpose, setPurpose] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [seriesDlg, setSeriesDlg] = useState<{ editing: AssetNoSeriesRow | null } | null>(null);
  const [adjustId, setAdjustId] = useState('');
  const [copyMsg, setCopyMsg] = useState('');
  const [recentLimit, setRecentLimit] = useState(RECENT_STEP);
  const [now, setNow] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      setBy(typedAssetNoBy(window.localStorage.getItem(BY_STORAGE_KEY) ?? ''));
    } catch {
      // 기억 못 해도 화면은 열림
    }
  }, []);
  useEffect(() => setNow(Date.now()), [issues]);

  const sorted = useMemo(() => [...seriesList].sort((a, b) => a.slotNo - b.slotNo), [seriesList]);
  const states = useMemo(() => new Map(sorted.map((s) => [s.id, seriesState(s)])), [sorted]);
  const selected = sorted.find((s) => s.id === selectedId) ?? null;
  const selState = selected ? states.get(selected.id) ?? null : null;
  const adjusting = sorted.find((s) => s.id === adjustId) ?? null;

  const countP = parseNoText(countText);
  const count = countP.value;
  const countOk = !countP.bad && count !== null && count >= 1 && count <= ISSUE_MAX;
  const byClean = typedAssetNoBy(by);

  const preview = useMemo(() => {
    if (!selected || !countOk || count === null) return null;
    return takeNumbers(seriesCalc(selected), count, { maxPieces: ISSUE_PIECES_MAX });
  }, [selected, countOk, count]);

  // 뽑기를 못 누르는 까닭 — 한 줄로 알려 줌
  let blockReason = '';
  if (!selected) blockReason = '위 표에서 줄을 하나 골라 주세요.';
  else if (!selected.active) blockReason = '이 줄은 쉬는 중이라 뽑을 수 없어요.';
  else if (selState?.error) blockReason = '줄 값을 봐 주세요 — 지금은 뽑을 수 없어요.';
  else if (selState && selState.remaining === 0) blockReason = '이 줄은 번호를 다 썼어요. 새 구간을 받아 끝을 늘리거나 새 줄을 만들어 주세요.';
  else if (!countOk) blockReason = `개수는 1~${ISSUE_MAX} 사이 숫자로 적어 주세요.`;
  else if (!byClean) blockReason = '쓰는 분 이름을 적어 주세요(전화번호·메일은 이름으로 못 써요).';
  else if (preview && !preview.ok) {
    blockReason =
      preview.code === 'short'
        ? `이 줄은 ${preview.short}개 남았어요.`
        : preview.code === 'pieces'
          ? '토막이 너무 많이 나뉘어요 — 개수를 줄여 주세요.'
          : '줄 값을 봐 주세요.';
  }
  const canOpenConfirm = !blockReason;

  function rememberBy() {
    try {
      window.localStorage.setItem(BY_STORAGE_KEY, byClean);
    } catch {
      // 기억 못 해도 진행
    }
  }

  function pickSeries(s: AssetNoSeriesRow, forIssue: boolean) {
    setSelectedId(s.id);
    if (forIssue) {
      if (isMobileNow()) setSheetOpen(true);
      else boxRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  function applyIssued(issue: AssetNoIssueRow, series: AssetNoSeriesRow) {
    rememberBy();
    setSeriesList((xs) => xs.map((x) => (x.id === series.id ? series : x)));
    setIssues((xs) => [issue, ...xs.filter((x) => x.id !== issue.id)]);
  }
  function applyIssueChanged(issue: AssetNoIssueRow) {
    setIssues((xs) => xs.map((x) => (x.id === issue.id ? issue : x)));
  }
  function applySeries(series: AssetNoSeriesRow) {
    setSeriesList((xs) => (xs.some((x) => x.id === series.id) ? xs.map((x) => (x.id === series.id ? series : x)) : [...xs, series]));
  }

  async function copyAll() {
    const ok = await copyText(allSeriesText(sorted));
    setCopyMsg(ok ? '전체 줄 목록을 복사했어요' : '복사가 안 됐어요');
    window.setTimeout(() => setCopyMsg(''), 3000);
  }

  const lowRemain = (n: number) => n < LOW_REMAIN;

  // ───────── 본문 ─────────

  if (props.noTable) {
    return (
      <div className="ano-page">
        <div className="ano-note ano-warn" role="alert">
          {ASSET_NO_MISSING_TABLE_MESSAGE}
        </div>
      </div>
    );
  }

  const issueBox = (
    <IssueBox
      selected={selected}
      state={selState}
      countText={countText}
      setCountText={setCountText}
      countOk={countOk}
      by={by}
      setBy={setBy}
      purpose={purpose}
      setPurpose={setPurpose}
      preview={preview}
      blockReason={blockReason}
      canOpenConfirm={canOpenConfirm}
      onOpenConfirm={() => {
        rememberBy();
        setConfirmOpen(true);
      }}
    />
  );

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    setSheetOpen(false);
  });

  return (
    <div className="ano-page">
      <div className="ano-intro">
        <p>
          번호를 <b>카톡에 붙여넣지 않고 여기서 뽑아요</b>. 두 분이 같은 때 눌러도 같은 번호가 두 번 나가지 않고, <b>쓰면 안 되는 번호대는 저절로 건너뛰어요</b>.
        </p>
        <p className="ano-muted">
          한 번 뽑은 번호는 되돌리지 않아요. 안 쓰게 된 번호는 각 부서에서 관리해 주세요.
          {kakaoEnabled ? ' 뽑으면 카톡방에도 기록이 가요.' : ' 카톡 자동 기록은 아직 꺼져 있어요 — 결과를 복사해서 카톡방에 붙여 주세요.'}
        </p>
      </div>

      {props.loadError ? (
        <div className="ano-note ano-bad" role="alert">
          ⚠ {props.loadError}
        </div>
      ) : null}

      <div className="ano-bar">
        <button type="button" className="btn btn-ghost" disabled={props.reloading} onClick={props.onReload}>
          {props.reloading ? '읽는 중…' : '🔄 다시 읽기'}
        </button>
        <span className="ano-pc-only ano-bar-right">
          <button type="button" className="btn btn-ghost" disabled={sorted.length === 0} onClick={() => void copyAll()}>
            📋 전체 줄 목록 복사
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setSeriesDlg({ editing: null })}>
            + 줄 추가
          </button>
        </span>
        {copyMsg ? (
          <span className="ano-copy-msg" role="status">
            {copyMsg}
          </span>
        ) : null}
      </div>

      {/* ───── 줄 표 ───── */}
      {props.loading && sorted.length === 0 ? (
        <div className="ano-empty">번호 줄을 읽는 중…</div>
      ) : sorted.length === 0 ? (
        <div className="ano-empty">
          <b>아직 번호 줄이 없어요.</b>
          <div className="ano-pc-only">위 [+ 줄 추가] 로 첫 줄을 만들어 주세요. 접두 글자·자리수·쓸 수 있는 구간·마지막으로 쓴 번호를 적어요.</div>
          <div className="ano-m-only-block">줄은 PC 에서 먼저 만들어 주세요.</div>
        </div>
      ) : (
        <div className="panel ano-tablewrap">
          <table className="ano-table m-cards">
            <thead>
              <tr>
                <th data-m="badge">번호</th>
                <th data-m="hide">접두</th>
                <th data-m="title">다음 번호</th>
                <th data-m="inline">남은 개수</th>
                <th data-m="hide">구간</th>
                <th data-m="hide">건너뛸 구간</th>
                <th data-m="sub">쓰임</th>
                <th data-m="sub">부서</th>
                <th data-m="hide">창구</th>
                <th data-m="inline">상태</th>
                <th data-m="actions">관리</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((s) => {
                const st = states.get(s.id) ?? seriesState(s);
                const canIssue = s.active && !st.error && st.remaining > 0;
                const remainClass = st.error ? 'ano-remain ano-bad-text' : st.remaining === 0 ? 'ano-remain ano-red' : lowRemain(st.remaining) ? 'ano-remain ano-amber' : 'ano-remain';
                return (
                  <tr
                    key={s.id}
                    className={`ano-row${s.id === selectedId ? ' ano-sel' : ''}${s.active ? '' : ' ano-rest'}`}
                    onClick={() => pickSeries(s, false)}
                  >
                    <td className="ano-slot">{s.slotNo}번</td>
                    <td className="ano-mono">{s.prefix || '-'}</td>
                    <td>
                      {st.error ? (
                        <div className="ano-bad-text">
                          <b>줄 값을 봐 주세요</b>
                          <div className="ano-err-detail">{st.error}</div>
                        </div>
                      ) : st.next === null ? (
                        <span className="ano-next ano-red">다 썼어요</span>
                      ) : (
                        <span className="ano-next">{st.nextText}</span>
                      )}
                    </td>
                    <td className={remainClass}>
                      <span className="ano-m-only">남은 </span>
                      {st.error ? '-' : st.remaining.toLocaleString('ko-KR')}
                      {st.error ? '' : <span className="ano-m-only">개</span>}
                    </td>
                    <td className="ano-mono ano-range">{rangeText(s.prefix, s.digits, { from: s.rangeStart, to: s.rangeEnd }) || '-'}</td>
                    <td className="ano-mono ano-range">
                      {s.blocks.length === 0 ? (
                        <span className="ano-dim">없음</span>
                      ) : (
                        s.blocks.map((b, i) => <div key={`${b.from}-${i}`}>{rangeText(s.prefix, s.digits, b)}</div>)
                      )}
                    </td>
                    <td>{s.label || '-'}</td>
                    <td>{s.ownerTeam || '-'}</td>
                    <td>{s.allowApi ? '허용' : '-'}</td>
                    <td>
                      {!s.active ? <span className="ano-tag ano-tag-off">쉼</span> : st.error ? <span className="ano-tag ano-tag-bad">값 확인</span> : st.remaining === 0 ? <span className="ano-tag ano-tag-bad">다 씀</span> : <span className="ano-tag ano-tag-ok">사용 중</span>}
                    </td>
                    <td>
                      <div className="ano-actions" onClick={(e) => e.stopPropagation()}>
                        <button type="button" className="btn btn-primary ano-btn" disabled={!canIssue} onClick={() => pickSeries(s, true)}>
                          뽑기
                        </button>
                        <button type="button" className="btn btn-ghost ano-btn ano-pc-only" onClick={() => setSeriesDlg({ editing: s })}>
                          ✎ 고치기
                        </button>
                        <button type="button" className="btn btn-ghost ano-btn ano-pc-only" onClick={() => setAdjustId(s.id)}>
                          ✎ 마지막 번호
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ───── 뽑기 상자(PC 는 여기, 핸드폰은 아래 시트) ───── */}
      <div className="ano-pc-box" ref={boxRef}>
        {issueBox}
      </div>

      {/* ───── 최근 기록 ───── */}
      <div className="ano-h2">최근 기록</div>
      {issues.length === 0 ? (
        <div className="ano-empty ano-empty-sm">아직 뽑은 기록이 없어요.</div>
      ) : (
        <div className="panel ano-tablewrap">
          <table className="ano-table ano-recent m-cards">
            <thead>
              <tr>
                <th data-m="badge">시각</th>
                <th data-m="title">줄</th>
                <th data-m="inline">개수</th>
                <th data-m="full">번호 범위</th>
                <th data-m="inline">요청자</th>
                <th data-m="sub">무엇에 쓰려고</th>
                <th data-m="full">상태</th>
              </tr>
            </thead>
            <tbody>
              {issues.slice(0, recentLimit).map((i) => {
                const stale = i.state === 'issuing' && now !== null && now - new Date(i.createdAt).getTime() > ASSET_NO_ISSUING_STALE_MS;
                return (
                  <tr key={i.id} className={stale ? 'ano-row ano-stale' : 'ano-row'}>
                    <td className="ano-nowrap">{fmtKst(i.createdAt)}</td>
                    <td className="ano-slot">{i.slotNo}번 줄</td>
                    <td>{i.kind === 'adjust' ? '-' : `${i.count}개`}</td>
                    <td className="ano-mono">
                      {i.kind === 'adjust' ? (
                        <span>
                          마지막 번호 고침 {i.adjust?.from === null || i.adjust?.from === undefined ? '없음' : formatAssetNo(i.prefix, i.digits, i.adjust.from)} →{' '}
                          {i.adjust?.to === null || i.adjust?.to === undefined ? '없음' : formatAssetNo(i.prefix, i.digits, i.adjust.to)}
                          {i.adjust?.reason ? ` · ${i.adjust.reason}` : ''}
                        </span>
                      ) : i.state === 'failed' ? (
                        <span className="ano-dim">번호가 나가지 않았어요</span>
                      ) : i.pieces.length === 0 ? (
                        '-'
                      ) : (
                        <PieceLines issue={i} />
                      )}
                    </td>
                    <td>{i.byName || '-'}{i.source === 'api' ? ` (창구${i.sourceTeam ? ` · ${i.sourceTeam}` : ''})` : ''}</td>
                    <td>{i.purpose || '-'}</td>
                    <td>
                      {stale ? (
                        <span className="ano-tag ano-tag-bad">확인 필요 — 번호는 나갔을 수 있어요. 범위를 확인해 주세요</span>
                      ) : i.state === 'issuing' ? (
                        <span className="ano-tag ano-tag-warn">처리 중</span>
                      ) : i.state === 'failed' ? (
                        <span className="ano-tag ano-tag-off">안 나감(실패)</span>
                      ) : i.kind === 'adjust' ? (
                        <span className="ano-tag ano-tag-off">고침 기록</span>
                      ) : (
                        <KakaoStatus
                          issue={i}
                          kakaoEnabled={kakaoEnabled}
                          by={byClean}
                          onChange={applyIssueChanged}
                          onResend={props.onResendKakao}
                          onConfirm={props.onConfirmKakao}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {issues.length > recentLimit ? (
        <button type="button" className="btn btn-ghost" onClick={() => setRecentLimit((n) => n + RECENT_STEP)}>
          더 보기 ({issues.length - recentLimit}건 남음)
        </button>
      ) : null}

      {/* ───── 핸드폰 아래 시트 ───── */}
      {sheetOpen && selected
        ? createPortal(
            <div
              className="modal-overlay open ano-overlay ano-sheet-overlay"
              {...overlay}
            >
              <div className="modal ano-modal" role="dialog" aria-label="번호 뽑기">
                {issueBox}
                <div className="modal-footer">
                  <button type="button" className="btn btn-ghost" onClick={() => setSheetOpen(false)}>
                    닫기
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* ───── 확인 창 → 결과 ───── */}
      {confirmOpen && selected && count !== null ? (
        <IssueConfirmDialog
          series={selected}
          count={count}
          by={byClean}
          purpose={purpose.trim()}
          kakaoEnabled={kakaoEnabled}
          onIssue={props.onIssue}
          onResendKakao={props.onResendKakao}
          onConfirmKakao={props.onConfirmKakao}
          onIssued={applyIssued}
          onIssueChanged={applyIssueChanged}
          onReload={props.onReload}
          onClose={() => {
            setConfirmOpen(false);
            setSheetOpen(false);
          }}
        />
      ) : null}

      {seriesDlg ? (
        <SeriesDialog
          editing={seriesDlg.editing}
          all={sorted}
          defaultBy={byClean}
          onSave={props.onSaveSeries}
          onSaved={(s, name) => {
            applySeries(s);
            setBy(name);
            setSeriesDlg(null);
          }}
          onClose={() => setSeriesDlg(null)}
        />
      ) : null}

      {adjusting ? (
        <AdjustDialog
          series={adjusting}
          defaultBy={byClean}
          onAdjust={props.onAdjust}
          onDone={(s, name) => {
            applySeries(s);
            setBy(name);
            setAdjustId('');
          }}
          onReload={props.onReload}
          onClose={() => setAdjustId('')}
        />
      ) : null}
    </div>
  );
}

// ───────── 뽑기 상자 ─────────

function IssueBox(p: {
  selected: AssetNoSeriesRow | null;
  state: ReturnType<typeof seriesState> | null;
  countText: string;
  setCountText: (v: string) => void;
  countOk: boolean;
  by: string;
  setBy: (v: string) => void;
  purpose: string;
  setPurpose: (v: string) => void;
  preview: ReturnType<typeof takeNumbers> | null;
  blockReason: string;
  canOpenConfirm: boolean;
  onOpenConfirm: () => void;
}) {
  const { selected, state } = p;
  return (
    <div className="panel ano-box">
      <div className="ano-box-title">번호 뽑기</div>
      {selected ? (
        <div className="ano-box-head">
          <b>{selected.slotNo}번 줄</b>
          {selected.label ? ` (${selected.label})` : ''} · 다음{' '}
          <b className="ano-mono">{state && !state.error && state.nextText ? state.nextText : '-'}</b>
          {state && !state.error ? ` · 남은 ${state.remaining.toLocaleString('ko-KR')}개` : ''}
        </div>
      ) : (
        <div className="ano-hint">위 표에서 줄을 골라 주세요. (핸드폰은 카드의 [뽑기])</div>
      )}

      <div className="ano-label">몇 개</div>
      <div className="ano-chips">
        {COUNT_CHIPS.map((n) => (
          <button key={n} type="button" className={`ano-chip${p.countText.trim() === String(n) ? ' on' : ''}`} onClick={() => p.setCountText(String(n))}>
            {n}개
          </button>
        ))}
        <input
          className="ano-input ano-count"
          inputMode="numeric"
          aria-label="개수 직접 입력"
          value={p.countText}
          placeholder="직접"
          onChange={(e) => p.setCountText(e.target.value)}
        />
      </div>

      <div className="ano-grid ano-gap">
        <label className="ano-field">
          <span>쓰는 분 이름</span>
          <input
            className="ano-input"
            value={p.by}
            maxLength={ASSET_NO_BY_MAX}
            autoComplete="off"
            placeholder="이름 (이 기기에 기억해 둬요)"
            onChange={(e) => p.setBy(e.target.value)}
          />
        </label>
        <label className="ano-field ano-span2">
          <span>무엇에 쓰려고 <span className="ano-muted">(안 적어도 돼요)</span></span>
          <input
            className="ano-input"
            value={p.purpose}
            maxLength={ASSET_NO_PURPOSE_MAX}
            autoComplete="off"
            onChange={(e) => p.setPurpose(e.target.value)}
          />
        </label>
      </div>

      {p.preview && p.preview.ok && selected ? (
        <div className="ano-box-preview">
          예상: {p.preview.pieces.map((x) => pieceLine(selected.prefix, selected.digits, x)).join('  +  ')}
          {p.preview.pieces.length > 1 ? <b className="ano-amber"> (두 토막 이상으로 나뉘어요)</b> : null}
        </div>
      ) : null}
      {p.blockReason && selected ? <div className="ano-hint ano-hint-bad">{p.blockReason}</div> : null}

      <div className="ano-box-foot">
        <button type="button" className="btn btn-primary ano-go" disabled={!p.canOpenConfirm} onClick={p.onOpenConfirm}>
          번호 뽑기
        </button>
      </div>
    </div>
  );
}
