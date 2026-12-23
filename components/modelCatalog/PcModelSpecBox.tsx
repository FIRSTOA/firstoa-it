'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import MobileFilterRows from '@/components/MobileFilterRows';
import { loadPcModelSpec, type PcModelSpecView } from '@/app/model-catalog/pcSpecActions';
import type { PcModelLine, PcSpecVariant } from '@/lib/inventory/pcModelSpec';

type Chip = 'all' | 'laptop' | 'desktop' | 'multi' | 'noDict';
const SHOW_STEP = 200;

function counts(x: { stock: number; rented: number; other: number }): string {
  const s = `창고 ${x.stock} · 임대중 ${x.rented}`;
  return x.other > 0 ? `${s} · 그 밖 ${x.other}` : s;
}
function specText(v: PcSpecVariant | null): string {
  if (!v) return '사양 못 읽음';
  return [v.cpu, v.ram, v.ssd, v.hdd].map((p) => p || '-').join(' / ');
}

export default function PcModelSpecBox() {
  const [data, setData] = useState<PcModelSpecView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<Chip>('all');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [limit, setLimit] = useState(SHOW_STEP);

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const r = await loadPcModelSpec();
      if (r.ok) setData(r);
      else setError(r.message);
    } catch {
      setError('PC 모델 사양을 읽지 못했어요 — 새로 고친 뒤 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  }, []);

  // 이 상자는 탭을 처음 누를 때 화면에 나타남(부모가 그때 그림) — 그때 1번만 읽음
  useEffect(() => {
    void load();
  }, [load]);

  const lines = data?.lines ?? [];
  const n = useMemo(
    () => ({
      laptop: lines.filter((l) => l.category === '노트북').length,
      desktop: lines.filter((l) => l.category === '데스크탑').length,
      multi: lines.filter((l) => l.variantCount > 1).length,
      noDict: lines.filter((l) => l.inDict === false).length,
    }),
    [lines],
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return lines.filter((l) => {
      if (chip === 'laptop' && l.category !== '노트북') return false;
      if (chip === 'desktop' && l.category !== '데스크탑') return false;
      if (chip === 'multi' && l.variantCount <= 1) return false;
      if (chip === 'noDict' && l.inDict !== false) return false;
      if (q && !`${l.model} ${l.brand}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [lines, query, chip]);

  useEffect(() => {
    setLimit(SHOW_STEP);
  }, [query, chip]);

  const chips: { key: Chip; label: string; n: number | null }[] = [
    { key: 'all', label: '전체', n: data ? lines.length : null },
    { key: 'laptop', label: '노트북', n: data ? n.laptop : null },
    { key: 'desktop', label: '데스크탑', n: data ? n.desktop : null },
    { key: 'multi', label: '사양 여러 가지', n: data ? n.multi : null },
    { key: 'noDict', label: '사전에 없음 (노트북)', n: data ? n.noDict : null },
  ];

  return (
    <div className="mc-pc-box">
      <p className="mc-muted">
        우리 <b>노트북·데스크탑</b>을 모델마다 모아 <b>어떤 사양으로 몇 대</b> 있는지 보여 줘요. IT재고에 적힌 사양 글자 기준이고, 판매·폐기는 뺐어요.
      </p>

      {error ? <div className="mc-error">⚠ {error}</div> : null}

      <div className="mc-cards">
        <div className="mc-card"><span>노트북 모델</span><b>{data ? n.laptop : '-'}</b></div>
        <div className="mc-card"><span>데스크탑 모델</span><b>{data ? n.desktop : '-'}</b></div>
        <div className="mc-card"><span>뺀 조립PC·모델 없음</span><b>{data ? `${data.excludedAssembled}대` : '-'}</b></div>
        <div className={`mc-card${data && data.unreadableTotal > 0 ? ' mc-warn' : ''}`}>
          <span>사양 못 읽음</span>
          <b>{data ? `${data.unreadableTotal}대` : '-'}</b>
        </div>
      </div>

      <div className="mc-bar">
        <input
          className="mc-search"
          type="search"
          placeholder="모델명·제조사 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="button" className="mc-btn" onClick={() => void load()} disabled={busy}>
          {busy ? '읽는 중…' : '🔄 다시 읽기'}
        </button>
      </div>
      <MobileFilterRows>
        <div className="mc-chips">
          {chips.map((x) => (
            <button
              key={x.key}
              type="button"
              className={`mc-chip${chip === x.key ? ' on active' : ''}`}
              onClick={() => setChip(x.key)}
            >
              {x.label}
              {x.n != null ? ` ${x.n}` : ''}
            </button>
          ))}
        </div>
      </MobileFilterRows>

      {data === null && busy ? (
        <div className="mc-muted">읽는 중…</div>
      ) : (
        <>
          <div className="mc-count">{shown.length}줄</div>
          <table className="mc-table m-cards">
            <thead>
              <tr>
                <th data-m="badge">품목</th>
                <th data-m="title">모델명</th>
                <th data-m="inline">제조사</th>
                <th data-m="inline">구분</th>
                <th data-m="inline">CPU</th>
                <th data-m="inline">RAM</th>
                <th data-m="inline">SSD</th>
                <th data-m="inline">HDD</th>
                <th data-m="inline">인치</th>
                <th data-m="sub">대수</th>
                <th data-m="full">사양 가짓수</th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, limit).map((l) => (
                <PcRow key={l.id} l={l} open={!!open[l.id]} onToggle={() => setOpen((o) => ({ ...o, [l.id]: !o[l.id] }))} />
              ))}
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={11} className="mc-muted">{data ? '해당하는 줄이 없어요.' : '-'}</td>
                </tr>
              ) : null}
            </tbody>
          </table>
          {shown.length > limit ? (
            <button type="button" className="mc-btn" onClick={() => setLimit((x) => x + SHOW_STEP)}>
              더 보기 ({shown.length - limit}줄 남음)
            </button>
          ) : null}
          {data ? (
            <p className="mc-muted">
              조립PC·모델명 없는 기기 {data.excludedAssembled}대는 사양이 너무 여러 가지라 뺐어요. 판매·폐기 {data.excludedSoldOut}대도 세지 않았어요.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

function PcRow({ l, open, onToggle }: { l: PcModelLine; open: boolean; onToggle: () => void }) {
  const t = l.top;
  const extra = Math.max(0, l.variantCount - 1);
  return (
    <tr>
      <td>{l.category}</td>
      <td className="mc-model">
        {l.model}
        {l.inDict === false ? <span className="mc-tag mc-tag-w">사전에 없음</span> : null}
      </td>
      <td>{l.brand || '-'}</td>
      <td>{t?.gubun || '-'}</td>
      <td>{t?.cpu || '-'}</td>
      <td>{t?.ram || '-'}</td>
      <td>{t?.ssd || '-'}</td>
      <td>{t?.hdd || '-'}</td>
      <td>{l.category === '노트북' ? l.inch || '-' : '-'}</td>
      <td>
        {counts(l)}
        {l.unreadable > 0 ? <div className="mc-pc-warn">사양 못 읽음 {l.unreadable}대</div> : null}
      </td>
      <td>
        {extra > 0 ? (
          <button type="button" className="mc-pc-more" aria-expanded={open} onClick={onToggle}>
            외 {extra}가지 {open ? '▾' : '▸'}
          </button>
        ) : (
          <span className="mc-muted">{t ? '한 가지' : '-'}</span>
        )}
        {open ? (
          <div className="mc-pc-detail">
            {l.variants.map((v, i) => (
              <Fragment key={i}>
                <div className="mc-pc-var">
                  <b>{specText(v)}</b>
                  {v.gubun ? ` · ${v.gubun}` : ''}
                  {v.gpu ? ` · 그래픽 ${v.gpu}` : ''}
                  <span className="mc-muted"> · {v.count}대 ({counts(v)})</span>
                </div>
              </Fragment>
            ))}
            {l.variantCount > l.variants.length ? (
              <div className="mc-muted">그 밖 {l.variantCount - l.variants.length}가지는 줄였어요.</div>
            ) : null}
          </div>
        ) : null}
        <div>
          <Link className="mc-pc-link" href={`/?q=${encodeURIComponent(l.model)}`}>
            IT 재고 리스트에서 보기 →
          </Link>
        </div>
      </td>
    </tr>
  );
}
