'use client';

import { useMemo, useRef, useState } from 'react';
import { setSafetyStock } from '@/app/inventoryStatus/actions';
import { copyElementAsImage } from '@/lib/captureImage';
import { assetHasStatus } from '@/lib/filters';
import {
  boardRefWhy,
  buildStockCheckBoard,
  checkOfVerdict,
  foldVerdicts,
  isStaleCheck,
  sortUncheckedRefs,
  verdictOf,
  type BoardAssetRef,
} from '@/lib/inventory/stockCheckBoard';
import { formatKstDateTime, type StocktakeVerdict } from '@/lib/stocktake';
import {
  AVAILABLE_BREAKDOWN_STATUSES,
  BREAKDOWN_STATUSES,
  buildCategoryBreakdown,
  buildLocationCheckTables,
  type CategoryBreakdownAssetRef,
  type SafetyStock,
} from '@/lib/zoneStatus';
import { STATUSES, type Asset } from '@/lib/types';
import { DonutChart, StatusLegend, statusColor } from './charts';
import StockCheckBoard from './StockCheckBoard';
import { useOverlayClose } from '@/lib/useOverlayClose';

/** 세부표시 표는 한 화면에 들어오도록 임대중 열은 빼요(총재고/상단 요약엔 그대로 포함돼요).
 * 판매는 buildCategoryBreakdown에서 아예 집계 대상에서 빠지므로(더 이상 회사 재고가
 * 아님) 항상 0이라 열 자체를 안 보여줍니다. */
const DETAIL_STATUSES = BREAKDOWN_STATUSES.filter((s) => s !== '임대중' && s !== '판매');

type Props = {
  assets: Asset[];
  /** 장비(자산번호 원문)마다 가장 최근 조사 사건 — lib/inventory/stocktakeConfirmations.ts loadStocktakeVerdicts */
  stocktakeVerdicts: Record<string, StocktakeVerdict>;
  /** 조사 기록을 못 읽음 — 위에 빨간 띠(실재고가 전부 '조사 안 함'으로 보일 수 있음) */
  stocktakeFailed: boolean;
  /** 오늘 한국 날짜 'YYYY-MM-DD' — 서버가 한 번 만들어 넘김(브라우저 시계를 안 씀, 설계 §4-4) */
  todayKst: string;
  safetyStock: SafetyStock[];
};

type BoardMode = 'checked' | 'unchecked' | 'offsite';

/** 숫자 누르면 뜨는 목록 — table = 접힌 상세 표(예전 그대로), board = 위 타일 판(위치·까닭 칸) */
type Drilldown =
  | { kind: 'table'; title: string; assets: CategoryBreakdownAssetRef[] }
  | { kind: 'board'; title: string; refs: BoardAssetRef[]; mode: BoardMode }
  | null;

/** 접어 둔 두 영역의 머리 줄(globals.css 를 안 건드리려고 인라인) */
const FOLD_SUMMARY_STYLE: React.CSSProperties = {
  cursor: 'pointer',
  fontWeight: 700,
  fontSize: '14px',
  padding: '12px 16px',
  background: '#fff',
  border: '1px solid var(--ink-200)',
  borderRadius: 'var(--radius)',
  marginBottom: '8px',
};

function safetyKey(category: string, detailCode: string): string {
  return `${category}\u0000${detailCode}`;
}

export default function InventoryStatusPage({ assets, stocktakeVerdicts, stocktakeFailed, todayKst, safetyStock }: Props) {
  const [safety, setSafety] = useState(safetyStock);
  const [drilldown, setDrilldown] = useState<Drilldown>(null);
  const [toast, setToast] = useState({ msg: '', show: false });
  const [capturing, setCapturing] = useState<string | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const verificationRef = useRef<HTMLDivElement>(null);

  // 실재고 타일 판 — 판정은 lib/inventory/stockCheckBoard.ts 한 곳(안전재고를 고치면 타일 '부족'도 바로 따라옴)
  const board = useMemo(
    () => buildStockCheckBoard(assets, stocktakeVerdicts, todayKst, safety),
    [assets, stocktakeVerdicts, todayKst, safety],
  );
  // 위치별 비교의 '실재고체크' = 타일과 같은 판정(checkOfVerdict — 3~7단계만, 상태와 무관)
  const foldedVerdicts = useMemo(() => foldVerdicts(stocktakeVerdicts), [stocktakeVerdicts]);
  const checkTables = useMemo(
    () =>
      buildLocationCheckTables(assets, (asset) => {
        const v = verdictOf(foldedVerdicts, asset.assetId);
        return { checked: checkOfVerdict(asset, v, todayKst).kind === 'checked', eventAt: v?.at ?? null, by: v?.by ?? '' };
      }),
    [assets, foldedVerdicts, todayKst],
  );
  const breakdown = useMemo(() => buildCategoryBreakdown(assets), [assets]);
  const grandTotal = breakdown.reduce((sum, g) => sum + g.total, 0);
  const safetyByKey = useMemo(() => new Map(safety.map((s) => [safetyKey(s.category, s.detailCode), s.safetyCount])), [safety]);

  function showToast(msg: string) {
    setToast({ msg, show: true });
  }

  function openDrilldown(title: string, assetList: CategoryBreakdownAssetRef[]) {
    setDrilldown({ kind: 'table', title, assets: assetList });
  }

  /** 타일 판에서 온 목록 — 제목은 컴포넌트가 `품목 · 구분 · 실재고|미확인|업체 수리 n대` 로 다 만들어 넘김(다시 안 붙임) */
  function openBoardDrilldown(title: string, refs: BoardAssetRef[], mode: BoardMode) {
    setDrilldown({ kind: 'board', title, refs: mode === 'unchecked' ? sortUncheckedRefs(refs) : refs, mode });
  }

  async function handleSetSafetyStock(category: string, detailCode: string, count: number) {
    setSafety((prev) => [...prev.filter((s) => !(s.category === category && s.detailCode === detailCode)), { category, detailCode, safetyCount: count }]);
    const result = await setSafetyStock(category, detailCode, count);
    if (!result.ok) showToast(result.error);
  }

  /**
   * 가용재고 목록 — 상품화준비중·상품화완료·수리중. '수리중' 은 "수리 보냄"(입고 대장 수리입고예정·입고대기)까지
   * 합집합이라 IT 재고 리스트 '수리중' 카드와 같은 기준(판정은 lib/filters.ts assetHasStatus 한 곳).
   */
  function availableAssets(assetList: CategoryBreakdownAssetRef[]): CategoryBreakdownAssetRef[] {
    return assetList.filter((a) => AVAILABLE_BREAKDOWN_STATUSES.some((s) => assetHasStatus(a, s)));
  }

  /**
   * 가용재고 숫자 = 위 목록 길이(**기기당 한 번**). 예전처럼 byStatus 세 칸을 더하면,
   * 선반에 있는데(상품화완료) 수리 보냄 줄도 남아 있는 기기가 두 칸에 걸려 두 번 세어집니다.
   * 숫자와 목록이 늘 같아야 해서 합계 대신 목록을 셉니다.
   */
  function availableCount(assetList: CategoryBreakdownAssetRef[]): number {
    return availableAssets(assetList).length;
  }

  /** 상태 칸 하나의 목록 — 그 칸 숫자(byStatus)와 같은 기준 */
  function statusAssets(assetList: CategoryBreakdownAssetRef[], status: string): CategoryBreakdownAssetRef[] {
    return assetList.filter((a) => assetHasStatus(a, status));
  }

  async function handleCopyImage(key: string, ref: React.RefObject<HTMLDivElement | null>, name: string) {
    if (!ref.current || capturing) return;
    setCapturing(key);
    const result = await copyElementAsImage(ref.current, name);
    setCapturing(null);
    if (!result.ok) {
      showToast(result.error);
    } else {
      showToast(result.downloaded ? '이미지를 다운로드했어요 (클립보드 복사를 지원 안 하는 브라우저예요).' : '이미지를 복사했어요 — 카톡에 붙여넣어 주세요.');
    }
  }

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    setDrilldown(null);
  });

  return (
    <div className="app">
      {stocktakeFailed && (
        <div className="ct-band bad" role="alert" style={{ marginBottom: '12px' }}>
          <span>
            실재고 조사 기록을 못 읽었어요 — 아래 실재고가 0으로, 재고가 전부 &lsquo;조사 안 함&rsquo;(미확인)으로 보일 수 있어요.
            잠시 뒤 새로 고쳐 주세요.
          </span>
        </div>
      )}

      {/* 맨 위 = 실재고 조사 기준 구분코드 타일 판(2026-12-30 사용자 "구분코드로된 대시보드") */}
      <StockCheckBoard board={board} onOpen={openBoardDrilldown} onToast={showToast} />

      {/* 예전 맨 위 「회사 총 재고 + 도넛 + 품목별 표」 — 지우지 않고 접어 둠(안전재고 입력은 여기 그대로). 처음엔 닫힘 */}
      <details style={{ marginBottom: '4px' }}>
        <summary style={FOLD_SUMMARY_STYLE}>📋 상태별 상세 표 (임대중·폐기 포함 · 안전재고 입력)</summary>
      <div className="panel" style={{ marginBottom: '12px' }}>
        <div ref={summaryRef} style={{ background: '#fff' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '8px', marginBottom: '4px' }}>
            <div style={{ fontWeight: 700, fontSize: '14px' }}>회사 총 재고: {grandTotal}대</div>
            <StatusLegend />
          </div>
          <div className="sub" style={{ marginBottom: '14px' }}>
            품목별로 구분코드(또는 모델명)별 대수와 재고상태를 보여줘요(임대중 포함). 가용재고는
            상품화준비중·상품화완료·수리중 합계예요. 수리 보냈는데 아직 「입고완료 처리」를 안 누른
            기기(입고 대장 수리입고예정·입고대기)도 수리중에 같이 세어요 — 그 기기가 임대중이면
            임대중에도 남아서 상태별 합이 총재고보다 클 수 있어요. 안전재고를 입력하면 부족재고가
            자동으로 계산돼요(이 표의 부족재고는 <b>가용재고</b> 기준 — 위 타일의 &lsquo;부족&rsquo;은 <b>실재고</b> 기준이에요).
            숫자를 누르면 해당 자산번호/스펙을 볼 수 있어요.
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', marginBottom: '10px' }}>
            {breakdown.map(({ category, total, totalByStatus }) => (
              <div
                key={category}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '10px 14px',
                  border: '1px solid var(--ink-100)',
                  borderRadius: '12px',
                  minWidth: '220px',
                  flex: '1 1 220px',
                }}
              >
                <DonutChart segments={STATUSES.map((s) => ({ label: s, value: totalByStatus[s] ?? 0, color: statusColor(s) }))} />
                <div>
                  <div style={{ fontWeight: 700, fontSize: '13px' }}>{category}</div>
                  <div style={{ fontSize: '11.5px', color: 'var(--ink-500)', display: 'flex', flexDirection: 'column', gap: '1px' }}>
                    {STATUSES.filter((s) => (totalByStatus[s] ?? 0) > 0).map((s) => (
                      <span key={s}>
                        <span style={{ color: statusColor(s), fontWeight: 700 }}>●</span> {s} {totalByStatus[s]}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-ghost no-capture"
          style={{ marginBottom: '18px' }}
          disabled={capturing === 'summary'}
          onClick={() => handleCopyImage('summary', summaryRef, '회사총재고')}
        >
          {capturing === 'summary' ? '캡처 중…' : '📋 이미지 복사 (카톡 보고용)'}
        </button>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px' }}>
          {breakdown.map(({ category, rows, total, totalByStatus }) => {
            const categoryAssets = rows.flatMap((r) => r.assets);
            const totalAvailable = availableCount(categoryAssets);
            let totalSafety = 0;
            let totalShortage = 0;
            for (const r of rows) {
              const s = safetyByKey.get(safetyKey(category, r.detailCode)) ?? 0;
              totalSafety += s;
              totalShortage += Math.max(0, s - availableCount(r.assets));
            }

            return (
              <div key={category} className="inv-status-block" style={{ minWidth: '660px', flex: '1 1 660px' }}>
                <div style={{ fontWeight: 700, fontSize: '13px', marginBottom: '6px' }}>
                  {category} ({total}대)
                </div>
                <div style={{ overflowX: 'auto' }}>
                  {/* 핸드폰에선 구분코드마다 카드(m-cards) — data-m 은 components/MobileTableCards.tsx 참고 */}
                  <table className="m-cards" style={{ fontSize: '12.5px', whiteSpace: 'nowrap' }}>
                    <thead>
                      <tr>
                        <th data-m="title">구분코드</th>
                        <th>총재고</th>
                        {DETAIL_STATUSES.map((s) => (
                          <th key={s}>{s}</th>
                        ))}
                        <th>가용재고</th>
                        <th>안전재고</th>
                        <th>부족재고</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => {
                        const available = availableCount(r.assets);
                        const safetyCount = safetyByKey.get(safetyKey(category, r.detailCode)) ?? 0;
                        const shortage = Math.max(0, safetyCount - available);
                        return (
                          <tr key={r.detailCode}>
                            <td style={{ fontWeight: 700 }}>{r.detailCode}</td>
                            <td>
                              <button type="button" className="chip" style={{ fontWeight: 700 }} onClick={() => openDrilldown(`${category} · ${r.detailCode} · 총재고`, r.assets)}>
                                {r.total}
                              </button>
                            </td>
                            {DETAIL_STATUSES.map((s) => {
                              const count = r.byStatus[s] ?? 0;
                              return (
                                <td key={s}>
                                  {count > 0 ? (
                                    <button
                                      type="button"
                                      className="chip"
                                      onClick={() => openDrilldown(`${category} · ${r.detailCode} · ${s}`, statusAssets(r.assets, s))}
                                    >
                                      {count}
                                    </button>
                                  ) : (
                                    '-'
                                  )}
                                </td>
                              );
                            })}
                            <td>
                              {available > 0 ? (
                                <button
                                  type="button"
                                  className="chip"
                                  style={{ fontWeight: 700 }}
                                  onClick={() => openDrilldown(`${category} · ${r.detailCode} · 가용재고`, availableAssets(r.assets))}
                                >
                                  {available}
                                </button>
                              ) : (
                                '0'
                              )}
                            </td>
                            <td>
                              <SafetyStockInput value={safetyCount} onSave={(n) => handleSetSafetyStock(category, r.detailCode, n)} />
                            </td>
                            <td style={{ fontWeight: 700, color: shortage > 0 ? 'var(--red-600)' : 'var(--ink-400)' }}>{shortage}</td>
                          </tr>
                        );
                      })}
                      <tr>
                        <td style={{ fontWeight: 700 }}>총계</td>
                        <td>
                          <button type="button" className="chip" style={{ fontWeight: 700 }} onClick={() => openDrilldown(`${category} · 총재고`, categoryAssets)}>
                            {total}
                          </button>
                        </td>
                        {DETAIL_STATUSES.map((s) => {
                          const count = totalByStatus[s] ?? 0;
                          return (
                            <td key={s} style={{ fontWeight: 700 }}>
                              {count > 0 ? (
                                <button
                                  type="button"
                                  className="chip"
                                  onClick={() => openDrilldown(`${category} · ${s}`, statusAssets(categoryAssets, s))}
                                >
                                  {count}
                                </button>
                              ) : (
                                '-'
                              )}
                            </td>
                          );
                        })}
                        <td style={{ fontWeight: 700 }}>
                          {totalAvailable > 0 ? (
                            <button type="button" className="chip" style={{ fontWeight: 700 }} onClick={() => openDrilldown(`${category} · 가용재고`, availableAssets(categoryAssets))}>
                              {totalAvailable}
                            </button>
                          ) : (
                            '0'
                          )}
                        </td>
                        <td style={{ fontWeight: 700 }}>{totalSafety}</td>
                        <td style={{ fontWeight: 700, color: totalShortage > 0 ? 'var(--red-600)' : 'var(--ink-400)' }}>{totalShortage}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
        {breakdown.length === 0 && (
          <div className="empty-state">
            <div>📊</div>자산이 없어요.
          </div>
        )}
      </div>
      </details>

      {/* 2차 검증(위치별 비교) — 접어 둠. '실재고체크' 세는 법은 위 타일과 같은 판정(checkOfVerdict). 처음엔 닫힘 */}
      <details style={{ marginBottom: '4px' }}>
        <summary style={FOLD_SUMMARY_STYLE}>📍 위치별 비교 (2차 검증)</summary>
      <div className="panel" style={{ marginBottom: '12px' }} ref={verificationRef}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '4px' }}>
          <div style={{ fontWeight: 700, fontSize: '14px' }}>2차 검증 — 실재고조사 비교</div>
          <button
            type="button"
            className="btn btn-ghost no-capture"
            disabled={capturing === 'verification'}
            onClick={() => handleCopyImage('verification', verificationRef, '2차검증')}
          >
            {capturing === 'verification' ? '캡처 중…' : '📋 이미지 복사 (카톡 보고용)'}
          </button>
        </div>
        <div className="sub" style={{ marginBottom: '10px' }}>
          위치별 시스템 수량과 실재고조사(자산번호 단위 스캔)로 실제 확인된 수량을 비교해요.
          &lsquo;실재고체크&rsquo;는 위 타일과 같은 기준이에요 — 최근 {board.validDays}일 안에 봤고, 그 뒤 조사에서 못 찾지 않았고,
          조사 뒤 나갔다 들어오지 않은 기기만 세요. 업데이트는 그 위치의 마지막 조사 시각이고, {board.validDays}일이 넘으면
          &lsquo;오래됨&rsquo;이라고 붙어요. 실재고조사를 아직 안 한 위치는 표시 안 해요 — 일치/불일치만 보여줘요.
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px' }}>
          {checkTables.map(({ category, rows: allRows, total }) => {
            const rows = allRows.filter((r) => !(r.confirmedCount === 0 && r.lastScannedAt === null));
            if (rows.length === 0) return null;
            return (
              <div key={category} className="inv-status-block" style={{ minWidth: '320px', flex: '1 1 320px' }}>
                <div style={{ fontWeight: 700, fontSize: '13px', marginBottom: '6px' }}>{category}</div>
                <table className="m-cards" style={{ fontSize: '12.5px' }}>
                  <thead>
                    <tr>
                      <th data-m="title">위치</th>
                      <th data-label="시스템">{category}</th>
                      <th>실재고체크</th>
                      <th data-m="full">업데이트</th>
                      <th>담당자</th>
                      <th data-m="badge">비고</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.location} style={r.mismatch ? { background: 'var(--red-50, #fef2f2)' } : undefined}>
                        <td>{r.location}</td>
                        <td>{r.systemCount}</td>
                        <td>{r.confirmedCount}</td>
                        <td style={{ fontSize: '11px', color: 'var(--ink-500)' }}>
                          {r.lastScannedAt ? formatKstDateTime(r.lastScannedAt) : '-'}
                          {r.lastScannedAt && isStaleCheck(r.lastScannedAt, todayKst) ? ' · 오래됨' : ''}
                        </td>
                        <td>{r.verifiedBy || '-'}</td>
                        <td style={{ fontWeight: 700, color: r.mismatch ? 'var(--red-600)' : 'var(--green-600)' }}>
                          {r.mismatch ? '불일치' : '일치'}
                        </td>
                      </tr>
                    ))}
                    <tr>
                      <td style={{ fontWeight: 700 }}>총계</td>
                      <td style={{ fontWeight: 700 }}>{total.system}</td>
                      <td style={{ fontWeight: 700 }}>{total.confirmed}</td>
                      <td />
                      <td />
                      <td />
                    </tr>
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
        {checkTables.every(
          ({ rows }) => rows.filter((r) => !(r.confirmedCount === 0 && r.lastScannedAt === null)).length === 0,
        ) && (
          <div className="empty-state">
            <div>📋</div>아직 실재고조사로 확인된 위치가 없어요.
          </div>
        )}
      </div>
      </details>

      {drilldown && drilldown.kind === 'board' && (
        <div className="modal-overlay open" {...overlay}>
          <div className="modal scb-dd-modal">
            {/* 제목에 품목·구분·대수가 이미 들어 있음(StockCheckBoard 가 만듦) — 대수 줄을 따로 두지 않음 */}
            <h2>{drilldown.title}</h2>
            <div className="scb-dd-list">
              {drilldown.refs.map((r, i) => {
                const why = boardRefWhy(r, todayKst);
                return (
                  <div key={`${r.assetId}-${i}`} className="scb-dd-row">
                    <a className="scb-dd-id" href={`/?asset=${encodeURIComponent(r.assetId)}`} target="_blank" rel="noopener noreferrer">
                      {r.assetId}
                    </a>
                    <span className="scb-dd-model">{r.model || '-'}</span>
                    <span className="scb-dd-spec">{r.specLabel || '-'}</span>
                    <span className="scb-dd-loc">{r.location || '-'}</span>
                    <span className={`scb-dd-why${why.tone === 'bad' ? ' is-bad' : why.tone === 'ok' ? ' is-ok' : ''}`}>{why.text}</span>
                  </div>
                );
              })}
              {drilldown.refs.length === 0 && <div className="sub">해당하는 자산이 없어요.</div>}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-primary" onClick={() => setDrilldown(null)}>
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {drilldown && drilldown.kind === 'table' && (
        <div className="modal-overlay open" {...overlay}>
          <div className="modal" style={{ width: '480px' }}>
            <h2>{drilldown.title}</h2>
            <div className="sub" style={{ marginBottom: '10px' }}>{drilldown.assets.length}대</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '420px', overflowY: 'auto' }}>
              {drilldown.assets.map((a) => (
                <div key={a.assetId} style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '12.5px', padding: '4px 0', borderBottom: '1px solid var(--ink-100)' }}>
                  <span className="asset-id">{a.assetId}</span>
                  <span style={{ color: 'var(--ink-500)' }}>{a.model || '-'}</span>
                  <span style={{ color: 'var(--ink-400)', marginLeft: 'auto', fontSize: '11.5px' }}>{a.specLabel || '-'}</span>
                </div>
              ))}
              {drilldown.assets.length === 0 && <div className="sub">해당하는 자산이 없어요.</div>}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-primary" onClick={() => setDrilldown(null)}>
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      <div className={`toast${toast.show ? ' show' : ''}`}>
        <span>{toast.msg}</span>
        <button type="button" className="toast-close" onClick={() => setToast((t) => ({ ...t, show: false }))} aria-label="닫기">
          ×
        </button>
      </div>
    </div>
  );
}

function SafetyStockInput({ value, onSave }: { value: number; onSave: (count: number) => void }) {
  const [text, setText] = useState(String(value));

  function commit() {
    const n = Number(text);
    if (text.trim() === '' || !Number.isFinite(n) || n < 0) {
      setText(String(value));
      return;
    }
    if (n !== value) onSave(n);
  }

  return (
    <input
      type="number"
      min="0"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      style={{ width: '64px' }}
    />
  );
}
