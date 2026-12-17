'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import StockFreshnessBand from '@/components/inventory/StockFreshnessBand';
import MobileFilterRows from '@/components/MobileFilterRows';
import { worksDeliveryColumn } from '@/lib/pcLifecycle/config';
import { genLabel } from '@/lib/pcLifecycle/gens';
import type { PcLifecycleData, PcRow } from '@/lib/pcLifecycle/types';
import {
  AGE_BUCKETS,
  DEFAULT_CRITERIA,
  STATUS_GROUP_LABEL,
  criteriaDecided,
  filterRows,
  genLines,
  goneCount,
  kpisOf,
  sortRows,
  type CategoryFilter,
  type ReplaceCriteria,
  type StatusFilter,
} from '@/lib/pcLifecycle/view';
import CheckBox from './CheckBox';
import DeviceTable from './DeviceTable';
import GenAgeTable, { type AgePick } from './GenAgeTable';
import GenStatusTable, { type StatusPick } from './GenStatusTable';
import ReplaceBox from './ReplaceBox';
import WorksDiagBox from './WorksDiagBox';

const CATEGORY_CHIPS: { v: CategoryFilter; label: string }[] = [
  { v: 'all', label: '전체' },
  { v: '노트북', label: '노트북' },
  { v: '데스크탑', label: '데스크탑' },
];

const STATUS_CHIPS: { v: StatusFilter; label: string }[] = [
  { v: 'all', label: '전체' },
  { v: 'rented', label: '임대중' },
  { v: 'stock', label: '재고' },
  { v: 'repair', label: '수리중' },
  { v: 'other', label: '기타' },
];

type Pick = ({ table: 'status' } & StatusPick) | ({ table: 'age' } & AgePick);

/** 고른 칸의 기기·제목 */
function pickRows(rows: readonly PcRow[], p: Pick): { title: string; rows: PcRow[] } {
  const genOk = (r: PcRow) => p.gen === '*' || (r.genKey ?? '') === p.gen;
  const genName = p.gen === '*' ? '전체 세대' : p.gen === '' ? '세대 정보 확인 필요' : genLabel(p.gen);
  if (p.table === 'status') {
    const list = rows.filter(
      (r) => genOk(r) && (p.group === '*' || (p.group === 'recovered' ? r.statusGroup === 'stock' && r.recovered : r.statusGroup === p.group)),
    );
    const what = p.group === '*' ? '전체 상태' : p.group === 'recovered' ? '재고 중 회수 뒤 대기' : STATUS_GROUP_LABEL[p.group];
    return { title: `${genName} · ${what}`, rows: sortRows(list) };
  }
  const list = rows.filter((r) => genOk(r) && (p.bucket === '*' || r.ageBucket === p.bucket));
  const what = p.bucket === '*' ? '전체 기간' : (AGE_BUCKETS.find((b) => b.key === p.bucket)?.label ?? '');
  return { title: `${genName} · ${what}`, rows: sortRows(list) };
}

function Card({ num, label, sub, tone }: { num: number; label: string; sub?: string; tone?: 'warn' }) {
  return (
    <div className={`stat-card pcl-kpi${tone ? ` tone-${tone}` : ''}`}>
      <div className="stat-num">{num}</div>
      <div className="stat-label">{label}</div>
      {sub ? <div className="pcl-kpi-sub">{sub}</div> : null}
    </div>
  );
}

function PickedList({ title, rows, onClose }: { title: string; rows: PcRow[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [title]);
  return (
    <div className="pcl-picked" ref={ref}>
      <div className="pcl-picked-head">
        <strong>
          {title} — {rows.length}대
        </strong>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          닫기
        </button>
      </div>
      <DeviceTable key={title} rows={rows} />
    </div>
  );
}

/**
 * PC 세대·교체 검토 화면 본문(설계 §6). 서버가 준 기기 줄(PcRow[])로만 계산 — 칩·기준을 바꿔도 서버를 다시 부르지 않음.
 * [다시 읽기] = router.refresh(시트·임대리스트·입고 대장을 한 번 더 읽음). 자동 새로 고침 없음. 이 화면은 아무것도 쓰지 않음.
 */
export default function PcLifecyclePage({ data, initialYears, initialGen }: { data: PcLifecycleData; initialYears: number | null; initialGen: number | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [includeGone, setIncludeGone] = useState(false);
  const [criteria, setCriteria] = useState<ReplaceCriteria>({ years: initialYears, gen: initialGen });
  const [pick, setPick] = useState<Pick | null>(null);

  const rows = useMemo(() => filterRows(data.rows, { category, status, includeGone }), [data.rows, category, status, includeGone]);
  const kpis = useMemo(() => kpisOf(rows), [rows]);
  const lines = useMemo(() => genLines(rows), [rows]);
  const gone = useMemo(() => goneCount(data.rows, category), [data.rows, category]);
  const picked = useMemo(() => (pick ? pickRows(rows, pick) : null), [rows, pick]);
  const configured = worksDeliveryColumn();

  // 기준은 주소에만(저장 안 함) — 코드 기본값과 같으면 뺌, 미확정은 'none'
  function changeCriteria(c: ReplaceCriteria) {
    setCriteria(c);
    const url = new URL(window.location.href);
    const put = (name: string, v: number | null, def: number | null) => {
      if (v === def) url.searchParams.delete(name);
      else url.searchParams.set(name, v === null ? 'none' : String(v));
    };
    put('years', c.years, DEFAULT_CRITERIA.years);
    put('gen', c.gen, DEFAULT_CRITERIA.gen);
    window.history.replaceState(null, '', `${url.pathname}${url.search}`);
  }

  const togglePick = (p: Pick) =>
    setPick((cur) => (cur && JSON.stringify(cur) === JSON.stringify(p) ? null : p));

  const startTotal = lines.reduce((s, g) => s + g.fromPurchase + g.fromDelivery, 0);
  const fromPurchase = lines.reduce((s, g) => s + g.fromPurchase, 0);

  return (
    <div className="app pcl">
      <div className="pcl-top">
        <span>
          기준일 <b>{data.today}</b> (오늘 · 한국)
        </span>
        <span className="pcl-sub">읽은 시각 {data.readAtText}</span>
        <span className={`pcl-src ${data.rental.source}`}>
          임대리스트 {data.rental.source === 'works' ? 'works 실시간' : data.rental.source === 'copy' ? '사본' : '못 읽음'}
        </span>
        <button type="button" className="btn btn-ghost pcl-reload" disabled={pending} onClick={() => startTransition(() => router.refresh())}>
          {pending ? '읽는 중…' : '🔄 다시 읽기'}
        </button>
      </div>
      {/* 앱 DB(담아 둔 사본)를 읽었을 때만 — 구글시트에서 바로 읽으면 아무것도 안 그림 */}
      <StockFreshnessBand view={data.stock} />
      {data.rental.note ? <div className={`ct-band ${data.rental.source === 'none' ? 'bad' : 'warn'}`}>⚠️ {data.rental.note}</div> : null}
      {data.rental.deliveryNote ? <div className="ct-band warn">⚠️ {data.rental.deliveryNote}</div> : null}
      {data.purchase.note ? <div className="ct-band warn">⚠️ {data.purchase.note}</div> : null}

      <div className="panel pcl-filters">
        <MobileFilterRows>
          <div className="filter-row">
            <span className="filter-label">품목</span>
            <div className="chip-group">
              {CATEGORY_CHIPS.map((c) => (
                <button key={c.v} type="button" className={`chip${category === c.v ? ' active' : ''}`} aria-pressed={category === c.v} onClick={() => setCategory(c.v)}>
                  {c.label}
                </button>
              ))}
            </div>
          </div>
          <div className="filter-row">
            <span className="filter-label">상태</span>
            <div className="chip-group">
              {STATUS_CHIPS.map((c) => (
                <button key={c.v} type="button" className={`chip${status === c.v ? ' active' : ''}`} aria-pressed={status === c.v} onClick={() => setStatus(c.v)}>
                  {c.label}
                </button>
              ))}
              <button
                type="button"
                className={`chip${includeGone ? ' active' : ''}`}
                aria-pressed={includeGone}
                disabled={status !== 'all'}
                title={status !== 'all' ? '상태가 전체일 때만 같이 볼 수 있어요' : undefined}
                onClick={() => setIncludeGone((v) => !v)}
              >
                판매·폐기 포함
              </button>
            </div>
          </div>
        </MobileFilterRows>
      </div>

      <div className="pcl-kpis" role="group" aria-label="숫자 카드">
        <Card
          num={kpis.total}
          label={includeGone && status === 'all' ? 'PC (판매·폐기 포함)' : '지금 가진 PC'}
          sub={`노트북 ${kpis.laptop} · 데스크탑 ${kpis.desktop}`}
        />
        <Card num={kpis.rented} label="임대중" />
        <Card num={kpis.stock} label="재고(상품화완료·준비중)" sub={`그중 회수 뒤 대기 ${kpis.recovered}`} />
        <Card
          num={kpis.checkDevices}
          label="정보 확인 필요"
          sub={`세대 ${kpis.checkGen} · 임대리스트 ${kpis.checkRental} · 날짜 ${kpis.checkDate}${kpis.checkAsset ? ` · 번호 ${kpis.checkAsset}` : ''} · 날짜 없음 ${kpis.dateNone} 따로`}
          tone={kpis.checkDevices > 0 ? 'warn' : undefined}
        />
      </div>
      {!includeGone && status === 'all' && gone > 0 ? (
        <p className="pcl-gone">판매·폐기 {gone}대는 위 숫자에서 뺐어요 — 상태 칩의 <span className="pcl-pill">판매·폐기 포함</span>을 켜면 같이 보여요.</p>
      ) : null}

      <section className="panel pcl-panel" aria-label="CPU 세대별 상태">
        <div className="pcl-head">
          <h2>① CPU 세대 × 상태</h2>
          <span className="pcl-hint">숫자를 누르면 아래에 그 기기 목록이 나와요. 세대 = IT재고 사양(B칸) 앞 두 조각(오버홀 CPU 와 다르면 &lsquo;정보 확인 필요&rsquo;).</span>
        </div>
        <GenStatusTable
          lines={lines}
          includeGone={includeGone && status === 'all'}
          pick={pick?.table === 'status' ? pick : null}
          onPick={(p) => togglePick({ table: 'status', ...p })}
        />
        {pick?.table === 'status' && picked ? <PickedList title={picked.title} rows={picked.rows} onClose={() => setPick(null)} /> : null}
      </section>

      <section className="panel pcl-panel" aria-label="사용 기간별 세대">
        <div className="pcl-head">
          <h2>② 사용 기간 × 세대</h2>
          <span className="pcl-hint">
            시작일 = 구매일(입고 대장 구매입고 입고완료일) → 없으면 처음 나간 날(임대리스트 납품/교체일 중 가장 이른 날). 지금 {startTotal}대(구매일 {fromPurchase})만 날짜가 있어요.
          </span>
        </div>
        {data.rental.delivery !== 'ok' ? (
          <p className="pcl-note pcl-warnnote">
            {data.rental.delivery === 'off'
              ? '임대리스트 납품/교체일 칸을 아직 확인하지 않아서, 지금은 입고 대장에 구매일이 있는 기기만 사용 기간이 나와요(나머지는 날짜 없음). 맨 아래 🔍 임대리스트 칸 점검으로 칸 이름을 확인하면 채워져요.'
              : '임대리스트 납품/교체일을 못 읽어서, 지금은 구매일이 있는 기기만 사용 기간이 나와요.'}
          </p>
        ) : null}
        <p className="pcl-note pcl-dim">처음 나간 날은 실제보다 늦을 수 있어요(교체되면 임대리스트에서 옛 기록이 사라짐) — 기기가 이보다 오래됐을 수 있어요. 계약일로는 세지 않아요.</p>
        <GenAgeTable lines={lines} pick={pick?.table === 'age' ? pick : null} onPick={(p) => togglePick({ table: 'age', ...p })} />
        {pick?.table === 'age' && picked ? <PickedList title={picked.title} rows={picked.rows} onClose={() => setPick(null)} /> : null}
      </section>

      <ReplaceBox rows={rows} criteria={criteria} onCriteria={changeCriteria} />

      <CheckBox rows={rows} delivery={data.rental.delivery} criteriaSet={criteriaDecided(criteria)} />

      <WorksDiagBox configured={configured} />
    </div>
  );
}

