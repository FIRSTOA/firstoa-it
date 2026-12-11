'use client';

import { useMemo, useState } from 'react';
import { diagExternalAs } from '@/app/external-as/actions';
import AutoRefreshPausedNote from '@/components/AutoRefreshPausedNote';
import ExternalAsFilters from '@/components/externalAs/ExternalAsFilters';
import ExternalAsKpiCards from '@/components/externalAs/ExternalAsKpis';
import ExternalAsTable from '@/components/externalAs/ExternalAsTable';
import { useExternalAs } from '@/components/externalAs/useExternalAs';
import { computeKpis, DEFAULT_EXTERNAL_AS_FILTER, filterRows, kstToday, vendorOptions, type ExternalAsFilter } from '@/lib/externalAs/rules';
import type { ExternalAsDiag } from '@/lib/externalAs/types';

type DiagState = { ok: true; diag: ExternalAsDiag } | { ok: false; error: string } | null;

function yn(v: boolean | null): string {
  return v === null ? '-' : v ? 'OK' : '아님';
}

function DiagBox({ state }: { state: NonNullable<DiagState> }) {
  if (!state.ok) {
    return (
      <div className="ct-band bad" role="alert">
        <span>{state.error}</span>
      </div>
    );
  }
  const d = state.diag;
  const c = d.configured;
  return (
    <div className="panel" style={{ padding: 14, marginBottom: 12, fontSize: 13, lineHeight: 1.7 }}>
      <strong>🔌 연결 확인 (값은 보이지 않아요)</strong>
      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
        <li>
          환경값 — 주소 {c.url ? '있음' : '없음'}({c.urlShape}) · 읽기 키 {c.readKey ? '있음' : '없음'} · 쓰기 키 {c.writeKey ? '있음' : '없음'} · 두 키 서로 다름 {yn(c.keysDiffer)}
        </li>
        <li>
          읽기 — HTTP {d.read.http ?? '-'} · 결과 {d.read.code ?? 'OK'} · {d.read.ms}ms · 모양(schema) {yn(d.read.schemaOk)}
        </li>
        <li>
          건수 — IT {d.read.countIt ?? '-'} · 전체 {d.read.countAll ?? '-'} · 모르는 상태 {d.read.unknownStatusCount}
        </li>
        <li>빠진 칸 {d.read.missingFields.length ? d.read.missingFields.join(', ') : '없음'} · 모르는 칸 {d.read.extraFields.length ? d.read.extraFields.join(', ') : '없음'}</li>
        <li>
          쓰기 열쇠 확인 — HTTP {d.write.http ?? '-'} · 결과 {d.write.code ?? '-'} · {d.write.ms}ms · 키 맞음 {d.write.keyOk ? 'OK' : '아님'} (아무것도 쓰지 않아요)
        </li>
      </ul>
    </div>
  );
}

export default function ExternalAsPage() {
  const { rows, readAt, badRows, loading, error, paused, reload } = useExternalAs();
  const [filter, setFilter] = useState<ExternalAsFilter>(DEFAULT_EXTERNAL_AS_FILTER);
  const [menuOpen, setMenuOpen] = useState(false);
  const [diag, setDiag] = useState<DiagState>(null);
  const [diagBusy, setDiagBusy] = useState(false);

  const today = kstToday();
  const all = rows ?? [];
  const kpis = useMemo(() => computeKpis(all, { team: filter.team, vendor: filter.vendor, today }), [all, filter.team, filter.vendor, today]);
  const vendors = useMemo(() => vendorOptions(all), [all]);
  const shown = useMemo(() => filterRows(all, filter, today), [all, filter, today]);

  async function runDiag() {
    setMenuOpen(false);
    setDiagBusy(true);
    try {
      setDiag(await diagExternalAs());
    } catch {
      setDiag({ ok: false, error: '진단을 하지 못했어요.' });
    } finally {
      setDiagBusy(false);
    }
  }

  const emptyText = rows === null ? (loading ? '불러오는 중이에요…' : '목록을 아직 읽지 못했어요.') : '조건에 맞는 건이 없어요.';

  return (
    <div className="app">
      <AutoRefreshPausedNote paused={paused} />

      <div className="ct-band muted" role="status">
        <span>
          유지보수업체에 넘긴 고객 AS 목록이에요(복합기 백오피스와 같은 목록). 지금은 <strong>보기만</strong> 돼요 — 고치기·등록은 준비 중이에요.
          {readAt ? ` 마지막으로 읽은 때 ${readAt}` : ''}
        </span>
        <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => void reload()}>
          {loading ? '읽는 중…' : '🔄 다시 읽기'}
        </button>
        <div className="ct-menu-wrap">
          <button type="button" className="btn btn-ghost" aria-label="더보기" onClick={() => setMenuOpen((v) => !v)}>
            ⋯
          </button>
          {menuOpen && (
            <>
              <div className="ct-menu-backdrop" onClick={() => setMenuOpen(false)} />
              <div className="ct-menu">
                <button type="button" onClick={() => void runDiag()}>
                  🔌 연결 확인
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="ct-band bad" role="alert">
          <span>
            {error}
            {rows ? ' (아래는 마지막으로 읽은 목록이에요)' : ''}
          </span>
          <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => void reload()}>
            다시 시도
          </button>
        </div>
      )}
      {badRows > 0 && (
        <div className="ct-band warn" role="status">
          <span>모양이 달라 읽지 못한 줄이 {badRows}건 있어요.</span>
        </div>
      )}
      {diagBusy && (
        <div className="ct-band muted" role="status">
          <span>연결을 확인하는 중이에요…</span>
        </div>
      )}
      {diag && !diagBusy && <DiagBox state={diag} />}

      <ExternalAsKpiCards kpis={kpis} active={filter.card} onPick={(card) => setFilter((f) => ({ ...f, card: f.card === card ? '' : card }))} />
      <ExternalAsFilters filter={filter} vendors={vendors} onChange={setFilter} disabled={rows === null} />
      <ExternalAsTable rows={shown} today={today} emptyText={emptyText} />
    </div>
  );
}
