'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import MobileFilterRows from '@/components/MobileFilterRows';
import {
  getMigrationCompare,
  getMigrationDerivedCompare,
  getMigrationIssues,
  getMigrationOverview,
  runMigrationImportNow,
} from '@/app/inventory-migration/actions';
import type {
  MigrationCompare,
  MigrationCountRow,
  MigrationDiffRow,
  MigrationIssueKind,
  MigrationIssueRow,
  MigrationIssues,
} from '@/lib/inventory/compare';
import { DERIVE_FIELD_LABEL, type DeriveResult } from '@/lib/inventory/deriveCompare';
import './migration.css';

const n = (v: number) => v.toLocaleString('ko-KR');

/** 모든 액션 공통 머리 — throw 하지 않고 이 모양으로 돌아옴 */
type Head = { ok: boolean; code: string; message: string };

/** 숫자 카드·마지막 담기 — 액션 계약에 칸 이름이 없어 여러 이름을 너그럽게 읽음 */
type Loose = Record<string, unknown>;
function pickNum(o: Loose, ...names: string[]): number | null {
  for (const k of names) {
    const v = o[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}
function pickStr(o: Loose, ...names: string[]): string {
  for (const k of names) {
    const v = o[k];
    if (typeof v === 'string' && v) return v;
  }
  return '';
}
function pickList(o: Loose, ...names: string[]): string[] {
  for (const k of names) {
    const v = o[k];
    if (Array.isArray(v)) return v.map((x) => String(x));
  }
  return [];
}

function atText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

const KIND_LABEL = { only_sheet: '시트에만', only_db: 'DB에만', diff: '칸이 달라요' } as const;
const KIND_CLASS = { only_sheet: 'is-amber', only_db: 'is-amber', diff: 'is-red' } as const;

const ISSUE_ORDER: MigrationIssueKind[] = ['dup_asset_id', 'blank_asset_id', 'blank_model', 'blank_spec', 'dup_model_key'];

function failMessage(r: Head): string {
  if (r.code === 'no_table') return 'SQL 순서표 57번을 먼저 실행해 주세요. 표가 아직 없어요.';
  if (r.code === 'import_off') return '지금은 담기가 꺼져 있어요.';
  return r.message || '읽지 못했어요. 잠시 뒤 다시 눌러 주세요.';
}

function Band({ tone, children }: { tone: 'red' | 'amber'; children: ReactNode }) {
  return <div className={`mg-band mg-band-${tone}`}>{children}</div>;
}

function Card({ label, value, tone }: { label: string; value: string; tone?: 'hot' | 'warn' }) {
  return (
    <div className={`mg-card${tone ? ` is-${tone}` : ''}`}>
      <div className="mg-card-l">{label}</div>
      <div className="mg-card-n">{value}</div>
    </div>
  );
}

function CountTable({ rows }: { rows: MigrationCountRow[] }) {
  if (rows.length === 0) return <div className="mg-none">품목별 숫자가 없어요.</div>;
  return (
    <div className="mg-table-wrap">
      <table className="mg-table m-cards">
        <thead>
          <tr>
            <th data-m="title">품목</th>
            <th data-m="inline">시트</th>
            <th data-m="inline">앱 DB</th>
            <th data-m="inline">시트에만</th>
            <th data-m="inline">DB에만</th>
            <th data-m="inline">다름</th>
            <th data-m="inline">같음</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.category} className={r.tabFailed ? 'mg-row-warn' : undefined}>
              <td>
                {r.category}
                {r.tabFailed && <span className="mg-warn-tag">못 읽음 · 숫자를 믿지 마세요</span>}
              </td>
              <td className="mg-num">{r.tabFailed ? '?' : n(r.sheet)}</td>
              <td className="mg-num">{n(r.db)}</td>
              <td className="mg-num">{r.tabFailed ? '?' : n(r.onlySheet)}</td>
              <td className="mg-num">{r.tabFailed ? '?' : n(r.onlyDb)}</td>
              <td className="mg-num">{r.tabFailed ? '?' : n(r.diff)}</td>
              <td className="mg-num">{r.tabFailed ? '?' : n(r.same)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AssetLink({ id }: { id: string }) {
  if (!id) return <>-</>;
  return (
    <Link href={`/asset-history?q=${encodeURIComponent(id)}`} className="mg-link">
      {id}
    </Link>
  );
}

function DiffTable({ rows }: { rows: MigrationDiffRow[] }) {
  if (rows.length === 0) return <div className="mg-none">다른 줄이 없어요.</div>;
  return (
    <div className="mg-table-wrap">
      <table className="mg-table m-cards">
        <thead>
          <tr>
            <th data-m="title">자산번호</th>
            <th data-m="badge">종류</th>
            <th data-m="inline">품목</th>
            <th data-m="inline">시트 줄</th>
            <th data-m="full">다른 칸 (시트 → DB)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.key}-${i}`}>
              <td>
                <AssetLink id={r.assetId} />
              </td>
              <td>
                <span className={`mg-kind ${KIND_CLASS[r.kind]}`}>{KIND_LABEL[r.kind]}</span>
              </td>
              <td>{r.category}</td>
              <td>{r.sheetRow ? `${r.sheetRow}행` : '-'}</td>
              <td>
                {r.fields.length === 0 ? (
                  '-'
                ) : (
                  <ul className="mg-fields">
                    {r.fields.map((f) => (
                      <li key={f.field}>
                        <b>{f.field}</b> <span className="mg-v">{f.sheet || '(빈칸)'}</span> → <span className="mg-v">{f.db || '(빈칸)'}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function IssueTable({ row }: { row: MigrationIssueRow }) {
  return (
    <div className="mg-issue">
      <div className="mg-issue-t">
        {row.label} <span>· {n(row.count)}건</span>
      </div>
      {row.samples.length === 0 ? (
        <div className="mg-none">보여 줄 줄이 없어요.</div>
      ) : (
        <div className="mg-table-wrap">
          <table className="mg-table m-cards">
            <thead>
              <tr>
                <th data-m="title">자산번호</th>
                <th data-m="badge">품목</th>
                <th data-m="inline">시트 줄</th>
                <th data-m="sub">모델</th>
              </tr>
            </thead>
            <tbody>
              {row.samples.map((s, i) => (
                <tr key={`${s.assetId}-${s.sheetRow}-${i}`}>
                  <td>
                    <AssetLink id={s.assetId} />
                  </td>
                  <td>{s.category}</td>
                  <td>{s.sheetRow ? `${s.sheetRow}행` : '-'}</td>
                  <td>{s.model || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {row.count > row.samples.length && (
        <div className="mg-note">처음 {n(row.samples.length)}줄만 보여요.</div>
      )}
    </div>
  );
}

type View = '' | 'compare' | 'issues' | 'derived';

export default function MigrationPage() {
  const [ov, setOv] = useState<(Head & Loose) | null>(null);
  const [ovLoading, setOvLoading] = useState(true);

  const [view, setView] = useState<View>('');
  const [cmp, setCmp] = useState<(Head & Partial<MigrationCompare>) | null>(null);
  const [cmpLoading, setCmpLoading] = useState(false);
  const [cat, setCat] = useState('');

  const [iss, setIss] = useState<(Head & Partial<MigrationIssues>) | null>(null);
  const [issLoading, setIssLoading] = useState(false);
  const [kind, setKind] = useState<MigrationIssueKind | ''>('');

  const [drv, setDrv] = useState<DeriveResult | null>(null);
  const [drvLoading, setDrvLoading] = useState(false);

  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<{ tone: 'red' | 'amber'; text: string } | null>(null);

  const loadOverview = useCallback(async () => {
    setOvLoading(true);
    try {
      setOv((await getMigrationOverview()) as Head & Loose);
    } catch {
      setOv({ ok: false, code: 'error', message: '읽지 못했어요. 잠시 뒤 다시 눌러 주세요.' });
    } finally {
      setOvLoading(false);
    }
  }, []);

  const loadCompare = useCallback(async () => {
    setCmpLoading(true);
    try {
      setCmp((await getMigrationCompare()) as Head & Partial<MigrationCompare>);
    } catch {
      setCmp({ ok: false, code: 'error', message: '시트를 읽지 못했어요. 잠시 뒤 다시 눌러 주세요.' });
    } finally {
      setCmpLoading(false);
    }
  }, []);

  const loadIssues = useCallback(async () => {
    setIssLoading(true);
    try {
      setIss((await getMigrationIssues()) as Head & Partial<MigrationIssues>);
    } catch {
      setIss({ ok: false, code: 'error', message: '시트를 읽지 못했어요. 잠시 뒤 다시 눌러 주세요.' });
    } finally {
      setIssLoading(false);
    }
  }, []);

  const loadDerived = useCallback(async () => {
    setDrvLoading(true);
    try {
      setDrv(await getMigrationDerivedCompare());
    } catch {
      setDrv({ ok: false, code: 'error', message: '읽지 못했어요. 잠시 뒤 다시 눌러 주세요.' });
    } finally {
      setDrvLoading(false);
    }
  }, []);

  // 열 때 1번 — 숫자 카드·마지막 담기만 (자동 새로 고침 없음)
  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  function pickView(v: View) {
    setView(v);
    if (v === 'compare' && !cmp && !cmpLoading) void loadCompare();
    if (v === 'issues' && !iss && !issLoading) void loadIssues();
    if (v === 'derived' && !drv && !drvLoading) void loadDerived();
  }

  async function refreshAll() {
    void loadOverview();
    if (view === 'compare') void loadCompare();
    if (view === 'issues') void loadIssues();
    if (view === 'derived') void loadDerived();
  }

  async function importNow() {
    if (importing) return;
    if (!window.confirm('시트를 읽어 앱 DB 에 담아요. 재고 화면·숫자는 바뀌지 않아요. 담을까요?')) return;
    setImporting(true);
    setImportMsg(null);
    try {
      const r = (await runMigrationImportNow()) as Head & Loose;
      if (r.ok) {
        const failed = pickList(r, 'failedTabs', 'failed', 'tabsFailed');
        if (failed.length > 0) {
          setImportMsg({ tone: 'amber', text: `담았지만 못 읽은 탭이 있어요: ${failed.join(', ')}. 그 품목 숫자는 믿지 마세요.` });
        } else {
          setImportMsg(null);
        }
      } else {
        setImportMsg({ tone: 'red', text: failMessage(r) });
      }
      void loadOverview();
      if (view === 'compare') void loadCompare();
      if (view === 'issues') void loadIssues();
    } catch {
      setImportMsg({ tone: 'red', text: '담지 못했어요. 시트에서 읽은 것이 있는지 알 수 없어요. 숫자를 다시 읽어 확인해 주세요.' });
    } finally {
      setImporting(false);
    }
  }

  const busy = importing || ovLoading || cmpLoading || issLoading || drvLoading;

  // 숫자 카드
  // 시트 줄·다른 줄은 **구글시트를 읽어야** 나오는 값이라 [대조]를 누른 뒤에만 채웁니다
  // (화면을 열 때마다 시트를 읽으면 분당 60회 한도를 다른 화면과 같이 씁니다).
  const sheetN = cmp?.counts ? cmp.counts.reduce((t, c) => t + c.sheet, 0) : null;
  const dbN = ov ? pickNum(ov, 'dbRows', 'db', 'dbCount', 'dbTotal') : null;
  const diffN = cmp?.counts ? cmp.counts.reduce((t, c) => t + c.onlySheet + c.onlyDb + c.diff, 0) : null;
  const dupN = ov ? pickNum(ov, 'dupAssetIds', 'dupAssetId', 'dupCount', 'dup') : null;
  const lastAt = ov ? pickStr(ov, 'lastAt', 'lastImportAt', 'importedAt', 'lastRunAt', 'finishedAt') : '';
  const lastFailed = ov ? pickList(ov, 'failedTabs', 'lastFailedTabs', 'tabsFailed') : [];
  const lastErr = ov ? pickStr(ov, 'lastError', 'lastMessage') : '';
  const lastOk = ov ? ov.lastOk : undefined;
  const cardVal = (v: number | null) => (v === null ? '-' : n(v));
  // 대조를 누르기 전에는 숫자 대신 안내 글자('-' 는 0 처럼 보여 헷갈립니다)
  const cmpVal = (v: number | null) => (cmpLoading ? '…' : v === null ? '대조를 눌러요' : n(v));

  const cmpRows = cmp?.rows ?? [];
  const cmpCounts = cmp?.counts ?? [];
  const shownDiff = useMemo(() => (cat ? cmpRows.filter((r) => r.category === cat) : cmpRows), [cmpRows, cat]);
  const cats = useMemo(() => cmpCounts.map((c) => c.category), [cmpCounts]);

  const issRows = iss?.rows ?? [];
  const shownIssues = kind ? issRows.filter((r) => r.kind === kind) : issRows;

  return (
    <div className="mg-page">
      <div className="mg-intro">
        지금은 <b>담아 두기만</b> 해요. 재고 화면·숫자는 하나도 바뀌지 않아요. 시트와 앱 DB 가 같은지 눈으로 확인하는 화면이에요.
      </div>

      {ov && !ov.ok && ov.code === 'no_table' && <Band tone="amber">{failMessage(ov)}</Band>}
      {ov && !ov.ok && ov.code === 'import_off' && <Band tone="amber">{failMessage(ov)}</Band>}
      {ov && !ov.ok && ov.code !== 'no_table' && ov.code !== 'import_off' && <Band tone="red">{failMessage(ov)}</Band>}

      <div className="mg-cards">
        <Card label="시트 줄" value={cmpVal(sheetN)} />
        <Card label="앱 DB 줄" value={ovLoading && !ov ? '…' : cardVal(dbN)} />
        <Card label="다른 줄" value={cmpVal(diffN)} tone={diffN ? 'warn' : undefined} />
        <Card label="중복 자산번호" value={ovLoading && !ov ? '…' : cardVal(dupN)} tone={dupN ? 'hot' : undefined} />
      </div>

      <div className="mg-last">
        <div className="mg-last-text">
          {ovLoading && !ov ? (
            <span className="mg-busy">불러오는 중…</span>
          ) : lastAt ? (
            <>
              마지막 담기 <b>{atText(lastAt)}</b> ·{' '}
              {lastOk === false ? <span className="mg-bad">실패</span> : <span className="mg-good">성공</span>}
              {lastErr && <span className="mg-note"> — {lastErr}</span>}
            </>
          ) : (
            <span>아직 담은 적이 없어요.</span>
          )}
          {lastFailed.length > 0 && <div className="mg-warn-line">못 읽은 탭: {lastFailed.join(', ')} — 그 품목 숫자는 믿지 마세요.</div>}
        </div>
        <div className="mg-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={refreshAll}>
            🔄 다시 읽기
          </button>
          <button type="button" className="btn btn-primary mg-import" disabled={busy} onClick={importNow}>
            {importing ? '담는 중…' : '지금 담기'}
          </button>
        </div>
      </div>
      {importMsg && <Band tone={importMsg.tone}>{importMsg.text}</Band>}
      <div className="mg-note mg-mobile-note">담기는 PC 에서 해 주세요.</div>

      <div className="mg-views">
        <MobileFilterRows>
          <div className="filter-row">
            <div className="chip-group">
              <button type="button" className={`chip${view === 'compare' ? ' active' : ''}`} onClick={() => pickView(view === 'compare' ? '' : 'compare')}>
                품목별 대조
              </button>
              <button type="button" className={`chip${view === 'issues' ? ' active' : ''}`} onClick={() => pickView(view === 'issues' ? '' : 'issues')}>
                점검 목록
              </button>
              <button type="button" className={`chip${view === 'derived' ? ' active' : ''}`} onClick={() => pickView(view === 'derived' ? '' : 'derived')}>
                앱 계산 대조
              </button>
            </div>
          </div>
        </MobileFilterRows>
        {!view && <div className="mg-note">위 칩을 누르면 시트를 읽어 보여 줘요(시트를 읽는 데 몇 초 걸려요).</div>}
      </div>

      {view === 'compare' && (
        <section className="panel mg-section">
          <h3 className="mg-h">품목별 대조</h3>
          {cmpLoading && !cmp && <div className="mg-busy">시트를 읽는 중이에요…</div>}
          {cmp && !cmp.ok && <Band tone={cmp.code === 'no_table' || cmp.code === 'import_off' ? 'amber' : 'red'}>{failMessage(cmp)}</Band>}
          {cmp && cmp.ok && (
            <>
              {cmpCounts.some((c) => c.tabFailed) && (
                <Band tone="amber">못 읽은 탭이 있어요. 주황으로 표시한 품목의 숫자는 믿지 마세요.</Band>
              )}
              <CountTable rows={cmpCounts} />

              <h3 className="mg-h">다른 줄 목록</h3>
              <MobileFilterRows>
                <div className="filter-row">
                  <div className="chip-group">
                    {['', ...cats].map((c) => (
                      <button type="button" key={c || 'all'} className={`chip${cat === c ? ' active' : ''}`} onClick={() => setCat(c)}>
                        {c || '전체'}
                      </button>
                    ))}
                  </div>
                </div>
              </MobileFilterRows>
              {cmp.rowsCapped && <div className="mg-note">줄이 너무 많아 처음 {n(cmpRows.length)}줄만 보여요.</div>}
              <DiffTable rows={shownDiff} />
            </>
          )}
        </section>
      )}

      {view === 'derived' && (
        <section className="panel mg-section">
          <h3 className="mg-h">앱 계산 ↔ 시트 값</h3>
          <div className="mg-note">구분·모니터 사양·화면크기를 앱이 계산한 값과, 담겨 있는(= 지금 시트) 값을 견줘요. 앱 DB 만 읽어요. 다른 칸이 0 이어야 쓰기를 앱으로 옮길 수 있어요.</div>
          {drvLoading && !drv && <div className="mg-busy">읽는 중이에요…</div>}
          {drv && !drv.ok && <Band tone="red">{drv.message}</Band>}
          {drv && drv.ok && (
            <>
              <div className={`mg-card${drv.result.totalDiff ? ' is-warn' : ' is-ok'}`}>
                <div className="mg-card-l">다른 칸 합계 (살펴본 줄 {n(drv.result.rowsChecked)} · 모델 사전 {n(drv.result.modelEntries)})</div>
                <div className="mg-card-n">{n(drv.result.totalDiff)}</div>
              </div>
              <div className="mg-table-wrap">
                <table className="mg-table m-cards">
                  <thead>
                    <tr>
                      <th data-m="title">품목</th>
                      <th data-m="inline">견준 칸</th>
                      <th data-m="inline">다른 칸</th>
                      <th data-m="inline">구분</th>
                      <th data-m="inline">모니터 사양</th>
                      <th data-m="inline">화면크기</th>
                      <th data-m="inline">둘 다 빔</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drv.result.counts.map((c) => (
                      <tr key={c.category} className={c.diff ? 'mg-row-warn' : ''}>
                        <td>{c.category}</td>
                        <td className="mg-num">{n(c.compared)}</td>
                        <td className="mg-num">{n(c.diff)}</td>
                        <td className="mg-num">{n(c.byField.gubun)}</td>
                        <td className="mg-num">{n(c.byField.monitorSpec)}</td>
                        <td className="mg-num">{n(c.byField.screen)}</td>
                        <td className="mg-num">{n(c.bothEmpty)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {drv.result.samples.length > 0 && (
                <div className="mg-table-wrap">
                  <table className="mg-table m-cards">
                    <thead>
                      <tr>
                        <th data-m="title">자산번호</th>
                        <th data-m="inline">품목</th>
                        <th data-m="inline">칸</th>
                        <th data-m="sub">시트 값</th>
                        <th data-m="sub">앱 계산 값</th>
                      </tr>
                    </thead>
                    <tbody>
                      {drv.result.samples.map((s, i) => (
                        <tr key={`${s.assetId}-${s.field}-${i}`}>
                          <td>
                            <AssetLink id={s.assetId} />
                          </td>
                          <td>{s.category}</td>
                          <td>{DERIVE_FIELD_LABEL[s.field]}</td>
                          <td>{s.sheetValue || '(빔)'}</td>
                          <td>{s.appValue || '(빔)'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {drv.result.totalDiff > drv.result.samples.length && (
                <div className="mg-note">처음 {n(drv.result.samples.length)}줄만 보여요.</div>
              )}
            </>
          )}
        </section>
      )}

      {view === 'issues' && (
        <section className="panel mg-section">
          <h3 className="mg-h">점검 목록</h3>
          <div className="mg-note">지금은 다른 화면에서 볼 수 없는 것들이에요. 시트를 고칠지는 사람이 정해요.</div>
          {issLoading && !iss && <div className="mg-busy">시트를 읽는 중이에요…</div>}
          {iss && !iss.ok && <Band tone={iss.code === 'no_table' || iss.code === 'import_off' ? 'amber' : 'red'}>{failMessage(iss)}</Band>}
          {iss && iss.ok && (
            <>
              <MobileFilterRows>
                <div className="filter-row">
                  <div className="chip-group">
                    <button type="button" className={`chip${kind === '' ? ' active' : ''}`} onClick={() => setKind('')}>
                      전체
                    </button>
                    {ISSUE_ORDER.map((k) => {
                      const label = issRows.find((r) => r.kind === k)?.label ?? k;
                      const total = iss.totals?.[k] ?? 0;
                      return (
                        <button type="button" key={k} className={`chip${kind === k ? ' active' : ''}`} onClick={() => setKind(k)}>
                          {label} {n(total)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </MobileFilterRows>
              {shownIssues.length === 0 ? (
                <div className="mg-none">걸린 줄이 없어요.</div>
              ) : (
                shownIssues.map((r) => <IssueTable key={r.kind} row={r} />)
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
