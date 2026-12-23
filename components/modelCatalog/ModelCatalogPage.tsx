'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadModelCatalog } from '@/app/model-catalog/actions';
import {
  buildCatalogView,
  filterByChip,
  filterBySearch,
  type CatalogChip,
  type CatalogLine,
} from '@/lib/inventory/modelCatalogView';
import ScreenCompareBox from './ScreenCompareBox';
import PcModelSpecBox from './PcModelSpecBox';
import './modelCatalog.css';

const SHOW_STEP = 200;

function fmtTime(iso: string | null): string {
  if (!iso) return '알 수 없음';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '알 수 없음';
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export default function ModelCatalogPage() {
  const [lines, setLines] = useState<CatalogLine[] | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<CatalogChip>('all');
  const [limit, setLimit] = useState(SHOW_STEP);
  const [tab, setTab] = useState<'dict' | 'pc'>('dict');
  // PC 모델 사양은 처음 누를 때 그리기 시작(그때 1번 읽음) — 그 뒤엔 숨기기만 해서 상태 유지
  const [pcOpened, setPcOpened] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const r = await loadModelCatalog();
      if (r.ok) {
        setLines(r.lines);
        setSyncedAt(r.syncedAt);
      } else {
        setError(r.message);
      }
    } catch {
      setError('모델 사전을 읽지 못했어요 — 새로 고친 뒤 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const view = useMemo(() => (lines ? buildCatalogView(lines) : null), [lines]);
  const shown = useMemo(() => {
    if (!view) return [];
    return filterByChip(filterBySearch(view.items, query), chip);
  }, [view, query, chip]);

  useEffect(() => {
    setLimit(SHOW_STEP);
  }, [query, chip]);

  const c = view?.counts;
  const chips: { key: CatalogChip; label: string; n: number | null }[] = [
    { key: 'all', label: '전체', n: c?.total ?? null },
    { key: 'dup', label: '겹친 모델', n: c?.dupRows ?? null },
    { key: 'noInch', label: '인치 비었음 (모니터·노트북)', n: c?.noInch ?? null },
    { key: 'textInch', label: '인치가 숫자가 아님 (모니터·노트북)', n: c?.textInch ?? null },
    { key: 'space', label: '앞뒤 공백', n: c?.space ?? null },
  ];

  return (
    <div className="mc-page">
      <div className="mc-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'dict'} className={`mc-tab${tab === 'dict' ? ' on' : ''}`} onClick={() => setTab('dict')}>
          모델 사전(인치)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'pc'}
          className={`mc-tab${tab === 'pc' ? ' on' : ''}`}
          onClick={() => {
            setTab('pc');
            setPcOpened(true);
          }}
        >
          PC 모델 사양
        </button>
      </div>
      {pcOpened ? (
        <div hidden={tab !== 'pc'}>
          <PcModelSpecBox />
        </div>
      ) : null}
      <div hidden={tab !== 'dict'} className="mc-page">
      <div className="mc-intro">
        <p>
          <b>모델 이름으로 인치를 찾아 주는 사전</b>이에요. IT재고의 <b>모니터 화면크기·사양</b>과 <b>노트북 화면크기</b>가 여기서 계산돼요.
        </p>
        <p>
          지금은 <b>보기만</b> 돼요. 고치는 건 아직 구글시트에서 해야 해요(다음 단계에서 앱에서도 됩니다).
        </p>
        <p className="mc-muted">
          하루 한 번 시트에서 담아 둔 <b>사본</b>이에요 · 마지막으로 담은 때: <b>{fmtTime(syncedAt)}</b>
        </p>
      </div>

      {error ? <div className="mc-error">⚠ {error}</div> : null}

      <div className="mc-cards">
        <div className="mc-card"><span>전체 줄</span><b>{c ? c.total : '-'}</b></div>
        <div className="mc-card"><span>인치 있음</span><b>{c ? c.withInch : '-'}</b></div>
        <div className={`mc-card${c && c.noInch > 0 ? ' mc-warn' : ''}`}><span>인치 비었음(모니터·노트북)</span><b>{c ? c.noInch : '-'}</b></div>
        <div className={`mc-card${c && c.dupGroups > 0 ? ' mc-warn' : ''}`}><span>겹친 모델</span><b>{c ? c.dupGroups : '-'}</b></div>
        <div className={`mc-card${c && c.textInch > 0 ? ' mc-warn' : ''}`}><span>숫자 아님(모니터·노트북)</span><b>{c ? c.textInch : '-'}</b></div>
        <div className={`mc-card${c && c.space > 0 ? ' mc-warn' : ''}`}><span>앞뒤 공백</span><b>{c ? c.space : '-'}</b></div>
      </div>

      <ScreenCompareBox />

      <div className="mc-bar">
        <input
          className="mc-search"
          type="search"
          placeholder="품목·모델명·제조사 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="button" className="mc-btn" onClick={() => void load()} disabled={busy}>
          {busy ? '읽는 중…' : '🔄 다시 읽기'}
        </button>
      </div>
      <div className="mc-chips">
        {chips.map((x) => (
          <button
            key={x.key}
            type="button"
            className={`mc-chip${chip === x.key ? ' on' : ''}`}
            onClick={() => setChip(x.key)}
          >
            {x.label}
            {x.n != null ? ` ${x.n}` : ''}
          </button>
        ))}
      </div>

      {chip === 'dup' ? (
        <p className="mc-muted">같은 모델이 여러 줄이면 시트는 맨 위 줄만 써요. 같은 모델끼리 붙어서 보여요.</p>
      ) : null}
      {chip === 'textInch' ? (
        <p className="mc-muted">인치 칸에 숫자 대신 글자가 적힌 줄이에요(예: 24인치) — 시트가 &quot;인치&quot;를 한 번 더 붙일 수 있어요.</p>
      ) : null}

      {lines === null && busy ? (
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
                <th data-m="inline">인치</th>
                <th data-m="sub">표시</th>
                <th data-m="hide">출처</th>
                <th data-m="hide">비고</th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, limit).map((i) => (
                <tr key={i.id || i.sheetRow} className={i.flags.dup ? 'mc-dup' : undefined}>
                  <td>{i.item || '-'}</td>
                  <td className="mc-model">{i.model === '' ? '(모델명 없음)' : i.model}</td>
                  <td>{i.maker || '-'}</td>
                  <td>{i.gubun || '-'}</td>
                  <td>{i.screen === '' ? '-' : i.screen}</td>
                  <td>
                    {i.flags.dup ? <span className="mc-tag mc-tag-w">겹침 {i.groupSize}줄</span> : null}
                    {i.flags.noInch ? <span className="mc-tag mc-tag-w">인치 비었음</span> : null}
                    {i.flags.textInch ? <span className="mc-tag mc-tag-w">인치 숫자 아님</span> : null}
                    {i.flags.space ? <span className="mc-tag mc-tag-w">앞뒤 공백</span> : null}
                  </td>
                  <td>{i.origin || '-'}</td>
                  <td className="mc-note">{i.note || '-'}</td>
                </tr>
              ))}
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={8} className="mc-muted">{lines ? '해당하는 줄이 없어요.' : '-'}</td>
                </tr>
              ) : null}
            </tbody>
          </table>
          {shown.length > limit ? (
            <button type="button" className="mc-btn" onClick={() => setLimit((n) => n + SHOW_STEP)}>
              더 보기 ({shown.length - limit}줄 남음)
            </button>
          ) : null}
        </>
      )}
      </div>
    </div>
  );
}
