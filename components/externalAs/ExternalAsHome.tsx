'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import AutoRefreshPausedNote from '@/components/AutoRefreshPausedNote';
import ExternalAsPage from '@/components/externalAs/ExternalAsPage';
import ExternalAsTabs, { type ExternalAsTab } from '@/components/externalAs/ExternalAsTabs';
import GapCustomerTable from '@/components/externalAs/GapCustomerTable';
import GapDiagBox from '@/components/externalAs/GapDiagBox';
import GapFilters from '@/components/externalAs/GapFilters';
import GapKpisCards from '@/components/externalAs/GapKpis';
import GapRegionTable from '@/components/externalAs/GapRegionTable';
import VendorPending from '@/components/externalAs/VendorPending';
import { useExternalAs } from '@/components/externalAs/useExternalAs';
import { useExternalAsGap } from '@/components/externalAs/useExternalAsGap';
import { buildCityRows, buildRegionRows, customersOf, gapKpis } from '@/lib/externalAs/gap';
import type { ProvinceOrUnknown } from '@/lib/externalAs/region';
import { DEFAULT_EXTERNAL_AS_FILTER, isOpen, type ExternalAsFilter } from '@/lib/externalAs/rules';

function tabOf(v: string | null): ExternalAsTab {
  return v === 'vendors' || v === 'gap' ? v : 'list';
}

/** 읽은 때 한국 시각 "12-15 09:30" (못 읽으면 '') */
function kstShort(iso: string | null): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '';
  const parts = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(t));
  const p = (k: string) => parts.find((x) => x.type === k)?.value ?? '';
  return `${p('month')}-${p('day')} ${p('hour')}:${p('minute')}`;
}

/**
 * 외부AS이관 — 탭 셋(이관 목록 · 유지보수업체 · 업체 없는 지역) + 주소 `?tab=`.
 * 목록 hook(useExternalAs, 5분 폴링)은 여기서 한 번만 불러 목록·업체 탭이 같이 씀.
 * 업체 없는 지역은 그 탭을 처음 열 때 1번 + 🔄 + [임대리스트 칸 점검]만(폴링 없음).
 * 탭을 바꿔도 주소 ?뒤만 history 로 바꿈(서버를 다시 부르지 않음 — 상태·hook 이 그대로 남음).
 */
export default function ExternalAsHome() {
  const params = useSearchParams();
  const [tab, setTab] = useState<ExternalAsTab>(() => tabOf(params.get('tab')));
  const ext = useExternalAs();
  const gap = useExternalAsGap();
  const [filter, setFilter] = useState<ExternalAsFilter>(DEFAULT_EXTERNAL_AS_FILTER);

  // 뒤로 가기·앞으로 가기로 주소만 바뀐 때 탭을 맞춤
  const paramTab = params.get('tab');
  useEffect(() => {
    setTab(tabOf(paramTab));
  }, [paramTab]);

  const { start: startGap } = gap;
  useEffect(() => {
    if (tab === 'gap') startGap();
  }, [tab, startGap]);

  const changeTab = useCallback((t: ExternalAsTab) => {
    setTab(t);
    const url = new URL(window.location.href);
    if (t === 'list') url.searchParams.delete('tab');
    else url.searchParams.set('tab', t);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);

  const rows = ext.rows;
  const vendorNames = useMemo(() => {
    const m = new Map<string, { name: string; total: number; open: number }>();
    for (const r of rows ?? []) {
      const name = (r.vendorName ?? '').trim();
      if (!name) continue;
      const cur = m.get(name) ?? { name, total: 0, open: 0 };
      cur.total += 1;
      if (isOpen(r)) cur.open += 1;
      m.set(name, cur);
    }
    return [...m.values()].sort((a, b) => b.open - a.open || b.total - a.total || a.name.localeCompare(b.name, 'ko'));
  }, [rows]);

  const tabs = <ExternalAsTabs tab={tab} counts={{ list: rows ? rows.length : null, vendors: rows ? vendorNames.length : null }} onTab={changeTab} />;

  if (tab === 'list') {
    return (
      <ExternalAsPage
        ext={ext}
        filter={filter}
        onFilterChange={setFilter}
        tabs={tabs}
        vendorNames={filter.vendorNames}
        onClearVendorNames={() => setFilter((f) => ({ ...f, vendorNames: [] }))}
      />
    );
  }

  if (tab === 'vendors') {
    return (
      <div className="app">
        {tabs}
        <AutoRefreshPausedNote paused={ext.paused} />
        {ext.error && (
          <div className="ct-band bad" role="alert">
            <span>{ext.error}</span>
            <button type="button" className="btn btn-ghost" disabled={ext.loading} onClick={() => void ext.reload()}>
              다시 시도
            </button>
          </div>
        )}
        <VendorPending
          names={vendorNames}
          onPick={(name) => {
            // 이름 하나 = 업체 고르기 칸 하나(여러 이름 묶음은 ②)
            setFilter({ ...DEFAULT_EXTERNAL_AS_FILTER, status: 'all', vendor: name });
            changeTab('list');
          }}
        />
      </div>
    );
  }

  return <GapTab tab={tabs} gap={gap} />;
}

function GapTab({ tab, gap }: { tab: ReactNode; gap: ReturnType<typeof useExternalAsGap> }) {
  const [includeHome, setIncludeHome] = useState(false);
  const [query, setQuery] = useState('');
  const [province, setProvince] = useState<ProvinceOrUnknown | null>(null);
  // 고른 시·도 안 시·군(사용자 2026-12-15 "도는 지역이 크니깐 세부 주소가 중요") — 시·도를 바꾸면 비움
  const [city, setCity] = useState<string | null>(null);
  const pickProvince = (p: ProvinceOrUnknown | null) => {
    setProvince(p);
    setCity(null);
  };
  const [menuOpen, setMenuOpen] = useState(false);
  const { customers, readAt, loading, error, diag, diagBusy, reload, runDiag } = gap;
  const [diagOpen, setDiagOpen] = useState(true);

  const list = customers ?? [];
  const kpis = useMemo(() => gapKpis(list, null), [list]);
  // 거래처가 없는 시·도(예 제주·전북)는 표·칩에서 숨김 — 사용자 2026-12-15 "없는곳은 표시하지마"
  const regionRows = useMemo(() => buildRegionRows(list, null, { includeHome }).filter((r) => r.customers > 0), [list, includeHome]);
  const regionList = useMemo(() => regionRows.map((r) => r.province), [regionRows]);
  const cityRows = useMemo(() => (province === null ? [] : buildCityRows(list, province)), [list, province]);
  const shown = useMemo(() => customersOf(list, province, { includeHome, query, city }), [list, province, includeHome, query, city]);
  const at = kstShort(readAt);

  return (
    <div className="app">
      {tab}
      <div className="ct-band muted" role="status">
        <span>
          충청(대전·세종·충북·충남)과 서울·경기·인천을 뺀 지역의 <strong>IT 거래처</strong>(데스크탑·노트북·모니터, 임대 중만)예요. 시·도를 누르면 시·군별로 나눠 보여요. 업체 칸은 복합기 쪽 업체 창구가 열리면 나와요.
          {at ? ` 임대리스트를 읽은 때 ${at}` : ''}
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
                <button
                  type="button"
                  disabled={diagBusy}
                  onClick={() => {
                    setMenuOpen(false);
                    setDiagOpen(true);
                    void runDiag();
                  }}
                >
                  🔎 임대리스트 칸 점검
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {loading && customers === null && (
        <div className="ct-band muted" role="status">
          <span>임대리스트 읽는 중… 처음엔 20초쯤 걸릴 수 있어요.</span>
        </div>
      )}
      {error && (
        <div className="ct-band bad" role="alert">
          <span>
            {error}
            {customers ? ' (아래는 마지막으로 읽은 목록이에요)' : ''}
          </span>
          <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => void reload()}>
            다시 시도
          </button>
        </div>
      )}
      {diagBusy && (
        <div className="ct-band muted" role="status">
          <span>임대리스트 칸을 점검하는 중이에요…</span>
        </div>
      )}
      {diag && !diagBusy && diagOpen ? (
        diag.ok ? (
          <GapDiagBox report={diag.report} onClose={() => setDiagOpen(false)} />
        ) : (
          <div className="ct-band bad" role="alert">
            <span>{diag.error}</span>
          </div>
        )
      ) : null}

      {customers !== null && (
        <>
          <GapKpisCards kpis={kpis} vendorsReady={false} />
          <GapFilters
            includeHome={includeHome}
            onIncludeHome={setIncludeHome}
            query={query}
            onQuery={setQuery}
            province={province}
            onProvince={pickProvince}
            available={regionList}
            vendorsReady={false}
          />
          <GapRegionTable
            rows={regionRows}
            selected={province}
            onSelect={(p) => pickProvince(province === p ? null : p)}
            cityRows={cityRows}
            selectedCity={city}
            onSelectCity={(c) => setCity((cur) => (cur === c ? null : c))}
          />
          <GapCustomerTable
            customers={shown}
            vendorsReady={false}
            scope={province === null ? '' : city === null ? province : `${province} ${city}`}
          />
        </>
      )}
    </div>
  );
}
