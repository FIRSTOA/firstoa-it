'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadModelCatalog } from '@/app/model-catalog/actions';
import { loadModelDictRows } from '@/app/model-catalog/dictActions';
import type { ModelDictRow } from '@/lib/inventory/assetStore';
import { catalogModelKey, formatInch, isItemCatalogCategory } from '@/lib/inventory/itemCatalog';
import { MODEL_DICT_USE_MIRROR } from '@/lib/inventory/itemCatalogConfig';
import {
  buildCatalogView,
  filterByChip,
  filterBySearch,
  inchKindOf,
  type CatalogChip,
  type CatalogItem,
  type CatalogLine,
} from '@/lib/inventory/modelCatalogView';
import ScreenCompareBox from './ScreenCompareBox';
import PcModelSpecBox from './PcModelSpecBox';
import ModelDictDialog, { type ModelDictSeed } from './ModelDictDialog';
import StockModelList from './StockModelList';
import './modelCatalog.css';

const SHOW_STEP = 200;
const APP_SHOW_MAX = 200;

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

/** 앱 줄 인치 글자 — '인치 없음'으로 정한 줄은 빈칸이 아니라 그렇게 적습니다 */
function appInchText(r: ModelDictRow): string {
  if (r.state === 'off') return '인치 없음';
  return r.inch != null ? `${formatInch(r.inch)}인치` : '-';
}

type DialogState = { isNew: boolean; appRow: ModelDictRow | null; seed: ModelDictSeed };

export default function ModelCatalogPage() {
  const [lines, setLines] = useState<CatalogLine[] | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  // ④ 거울 끊김 — 아래 표가 **멈춘 옛 사본**이라 "하루 한 번 담아요" 가 거짓이 됩니다
  const [mirrorOff, setMirrorOff] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<CatalogChip>('all');
  const [limit, setLimit] = useState(SHOW_STEP);
  // 첫 탭 = 품목 목록(IT 재고에 있는 모델 — 2026-12-30 설계 M1). 옛 시트 사본 표는 그 아래 접기 안(M11)
  const [tab, setTab] = useState<'list' | 'pc'>('list');
  // PC 모델 사양은 처음 누를 때 그리기 시작(그때 1번 읽음) — 그 뒤엔 숨기기만 해서 상태 유지
  const [pcOpened, setPcOpened] = useState(false);
  // 옛 시트 사본 접기 — **처음 펼칠 때 1번** 읽음(열 때 자동으로 안 읽음)
  const [foldOpened, setFoldOpened] = useState(false);
  // 접기 안 ✎ 창에서 저장하면 창을 닫을 때 품목 목록을 1번 다시 읽게 올림
  const [listToken, setListToken] = useState(0);
  const foldSavedRef = useRef(false);
  // 앱에서 정한 줄(it_model_dict) — 옛 시트 사본 접기 안 배지·고치기 창용. 접기를 처음 펼칠 때 1번 + 🔄 + 저장 뒤만(폴링 없음)
  const [appRows, setAppRows] = useState<ModelDictRow[]>([]);
  const [appNoTable, setAppNoTable] = useState(false);
  const [appOff, setAppOff] = useState(false);
  const [appError, setAppError] = useState('');
  const [dialog, setDialog] = useState<DialogState | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    setAppError('');
    try {
      const [cat, app] = await Promise.all([loadModelCatalog(), loadModelDictRows()]);
      if (cat.ok) {
        setLines(cat.lines);
        setSyncedAt(cat.syncedAt);
        setMirrorOff(cat.mirrorOff);
      } else {
        setError(cat.message);
      }
      if (app.ok) {
        setAppRows(app.rows);
        setAppNoTable(app.noTable);
        setAppOff(app.off);
      } else {
        setAppError(app.message);
      }
    } catch {
      setError('모델 사전을 읽지 못했어요 — 새로 고친 뒤 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  }, []);

  const view = useMemo(() => (lines ? buildCatalogView(lines) : null), [lines]);
  const shown = useMemo(() => {
    if (!view) return [];
    return filterByChip(filterBySearch(view.items, query), chip);
  }, [view, query, chip]);
  /** 모델 열쇠 → 앱 줄(목록 배지·고치기 창이 같이 씁니다) */
  const appByKey = useMemo(() => new Map(appRows.map((r) => [r.modelKey, r])), [appRows]);

  useEffect(() => {
    setLimit(SHOW_STEP);
  }, [query, chip]);

  /** 앱 줄을 넣거나 고칠 수 있나 — SQL 72번 전이거나 스위치가 꺼져 있으면 보기만 */
  const canEdit = !appNoTable && !appOff;

  const openEditLine = useCallback(
    (i: CatalogItem) => {
      const key = catalogModelKey(i.model);
      setDialog({
        isNew: false,
        appRow: appByKey.get(key) ?? null,
        seed: {
          model: i.model.trim(),
          item: i.item,
          maker: i.maker,
          inch: inchKindOf(i.screen) === 'number' ? i.screen.trim() : '',
          decidedFrom: i.sheetRow > 0 ? i.sheetRow : null,
        },
      });
    },
    [appByKey],
  );

  const openEditApp = useCallback((r: ModelDictRow) => {
    setDialog({
      isNew: false,
      appRow: r,
      seed: {
        model: r.modelRaw,
        item: isItemCatalogCategory(r.item) ? r.item : '모니터',
        maker: r.maker,
        inch: r.inch != null ? formatInch(r.inch) : '',
        decidedFrom: r.decidedFrom,
      },
    });
  }, []);

  /** 앱 줄 하나를 이 화면 목록에 맞춰 넣기(접기 안 표 배지·앱 줄 표) — 품목 목록 ✎ 창에서 저장해도 부름 */
  const mergeAppRow = useCallback((row: ModelDictRow) => {
    setAppRows((rows) => {
      const at = rows.findIndex((x) => x.modelKey === row.modelKey);
      if (at < 0) return [...rows, row].sort((a, b) => a.modelKey.localeCompare(b.modelKey));
      const next = rows.slice();
      next[at] = row;
      return next;
    });
  }, []);

  /** 접기 안 ✎ 창에서 저장 — 창을 닫을 때 품목 목록도 1번 다시 읽음 */
  const onSaved = useCallback(
    (row: ModelDictRow) => {
      foldSavedRef.current = true;
      mergeAppRow(row);
    },
    [mergeAppRow],
  );

  const onDialogClose = useCallback(() => {
    setDialog(null);
    if (foldSavedRef.current) {
      foldSavedRef.current = false;
      setListToken((n) => n + 1);
    }
  }, []);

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
        <button type="button" role="tab" aria-selected={tab === 'list'} className={`mc-tab${tab === 'list' ? ' on' : ''}`} onClick={() => setTab('list')}>
          품목 목록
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
      <div hidden={tab !== 'list'} className="mc-page">
      <StockModelList refreshToken={listToken} onDictSaved={mergeAppRow} />

      <ScreenCompareBox />

      <details
        className="mc-fold"
        onToggle={(e) => {
          if (e.currentTarget.open && !foldOpened) {
            setFoldOpened(true);
            void load();
          }
        }}
      >
        <summary className="mc-fold-head">
          📄 옛 시트 사본 그대로 보기
          {lines ? ` (${lines.length}줄)` : ''}
          <span className="mc-fold-sub">
            {MODEL_DICT_USE_MIRROR ? '하루 한 번 담는 옛 사본' : '멈춘 옛 사본'}이에요 — 기기 인치는 위 목록과 같은 계산을 써요
          </span>
        </summary>
        <div className="mc-fold-body mc-page">
      <div className="mc-intro">
        <p>
          <b>모델 이름으로 인치를 찾아 주는 사전</b>이에요. IT재고의 <b>모니터 화면크기·사양</b>과 <b>노트북 화면크기</b>가 여기서 계산돼요.
        </p>
        <p>
          인치를 고치거나 새 모델을 넣으면 <b>앱에만</b> 저장돼요(구글시트에는 안 써요). 앱에서 정한 값이 시트 사본을 이겨요.
        </p>
        <p className="mc-muted">
          {mirrorOff ? (
            <>
              아래 표는 구글시트에서 담아 뒀던 <b>옛 사본</b>이에요 — 이제 더 담지 않아요(사전은 <b>앱에서 정한 줄</b>이 원본이에요) · 마지막으로
              담은 때: <b>{fmtTime(syncedAt)}</b>
            </>
          ) : (
            <>
              아래 표는 하루 한 번 시트에서 담아 둔 <b>사본</b>이에요 · 마지막으로 담은 때: <b>{fmtTime(syncedAt)}</b>
            </>
          )}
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

      {appError || appNoTable || appOff || appRows.length > 0 ? (
        <div className="mc-apps">
          <div className="mc-apps-head">
            <b>🖊 앱에서 정한 줄 {appRows.length}</b>
            <span className="mc-muted">앱 줄이 시트 사본을 이겨요 — 여기 값이 기기 화면크기에 바로 쓰여요.</span>
          </div>
          {appError ? <div className="mc-error">⚠ {appError}</div> : null}
          {appNoTable ? (
            <div className="mc-warnbox">아직 표가 없어요 — 담당자가 <b>SQL 순서표 72번</b>을 먼저 실행해야 해요. 그 전에는 보기만 돼요.</div>
          ) : null}
          {appOff ? <div className="mc-warnbox">지금은 앱 사전이 꺼져 있어요 — 보기만 돼요.</div> : null}
          {appRows.length > 0 ? (
            <table className="mc-table m-cards">
              <thead>
                <tr>
                  <th data-m="badge">품목</th>
                  <th data-m="title">모델명</th>
                  <th data-m="inline">인치</th>
                  <th data-m="inline">제조사</th>
                  <th data-m="sub">까닭</th>
                  <th data-m="sub">고친 사람</th>
                  <th data-m="hide" className="mc-act">고치기</th>
                </tr>
              </thead>
              <tbody>
                {appRows.slice(0, APP_SHOW_MAX).map((r) => (
                  <tr key={r.id || r.modelKey}>
                    <td>{r.item || '-'}</td>
                    <td className="mc-model">{r.modelRaw === '' ? '(모델명 없음)' : r.modelRaw}</td>
                    <td>{appInchText(r)}</td>
                    <td>{r.maker || '-'}</td>
                    <td className="mc-note">{r.why || '-'}</td>
                    <td>{r.updatedBy || '-'}</td>
                    <td className="mc-act">
                      {canEdit ? (
                        <button type="button" className="mc-edit mc-pc-only" onClick={() => openEditApp(r)}>
                          ✎
                        </button>
                      ) : (
                        '-'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {appRows.length > APP_SHOW_MAX ? (
            <div className="mc-muted">앞 {APP_SHOW_MAX}줄만 보여 줘요 (모두 {appRows.length}줄).</div>
          ) : null}
        </div>
      ) : null}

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
        {canEdit ? (
          <button
            type="button"
            className="mc-btn mc-pc-only"
            onClick={() =>
              setDialog({
                isNew: true,
                appRow: null,
                seed: { model: '', item: '모니터', maker: '', inch: '', decidedFrom: null },
              })
            }
          >
            ＋ 새 모델
          </button>
        ) : (
          <span className="mc-nosql mc-pc-only">
            {appNoTable ? 'SQL 72번 먼저 — 그 전에는 못 고쳐요' : '앱 사전이 꺼져 있어요 — 보기만 돼요'}
          </span>
        )}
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
        <p className="mc-muted">같은 모델이 여러 줄이면 시트는 맨 위 줄만 써요. 같은 모델끼리 붙어서 보여요 — ✎ 로 쓸 줄을 정하면 앱 값이 이겨요.</p>
      ) : null}
      {chip === 'textInch' ? (
        <p className="mc-muted">인치 칸에 숫자 대신 글자가 적힌 줄이에요(예: 24인치) — 시트가 &quot;인치&quot;를 한 번 더 붙일 수 있어요.</p>
      ) : null}

      {lines === null && !error ? (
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
                <th data-m="hide" className="mc-act">고치기</th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, limit).map((i) => {
                const app = appByKey.get(catalogModelKey(i.model));
                return (
                <tr key={i.id || i.sheetRow} className={i.flags.dup ? 'mc-dup' : undefined}>
                  <td>{i.item || '-'}</td>
                  <td className="mc-model">{i.model === '' ? '(모델명 없음)' : i.model}</td>
                  <td>{i.maker || '-'}</td>
                  <td>{i.gubun || '-'}</td>
                  <td>{i.screen === '' ? '-' : i.screen}</td>
                  <td>
                    {app ? <span className="mc-tag mc-tag-a">앱에서 고침 · {appInchText(app)}</span> : null}
                    {i.flags.dup ? <span className="mc-tag mc-tag-w">겹침 {i.groupSize}줄</span> : null}
                    {i.flags.noInch ? <span className="mc-tag mc-tag-w">인치 비었음</span> : null}
                    {i.flags.textInch ? <span className="mc-tag mc-tag-w">인치 숫자 아님</span> : null}
                    {i.flags.space ? <span className="mc-tag mc-tag-w">앞뒤 공백</span> : null}
                  </td>
                  <td>{i.origin || '-'}</td>
                  <td className="mc-note">{i.note || '-'}</td>
                  <td className="mc-act">
                    {/* 사전은 모니터·노트북만 써요 — 그 밖 품목 줄에는 단추를 안 붙입니다(＋ 새 모델 로는 됩니다) */}
                    {canEdit && isItemCatalogCategory(i.item) ? (
                      <button type="button" className="mc-edit mc-pc-only" onClick={() => openEditLine(i)}>
                        ✎
                      </button>
                    ) : (
                      '-'
                    )}
                  </td>
                </tr>
                );
              })}
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={9} className="mc-muted">{lines ? '해당하는 줄이 없어요.' : '-'}</td>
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
      </details>
      </div>
      {dialog ? (
        <ModelDictDialog
          isNew={dialog.isNew}
          appRow={dialog.appRow}
          seed={dialog.seed}
          onClose={onDialogClose}
          onSaved={onSaved}
        />
      ) : null}
    </div>
  );
}
