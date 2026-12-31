'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MobileFilterRows from '@/components/MobileFilterRows';
import { loadStockModelList, type StockModelListView } from '@/app/model-catalog/stockListActions';
import type { ModelDictRow } from '@/lib/inventory/assetStore';
import { catalogModelKey, isItemCatalogCategory } from '@/lib/inventory/itemCatalog';
import { searchText } from '@/lib/inventory/modelCatalogView';
import { findRenameGroups } from '@/lib/inventory/modelRename';
import type { DictOnlyLine, InchFrom, StockModelLine } from '@/lib/inventory/modelStockList';
import { CATEGORIES } from '@/lib/types';
import { saveModelDictBatch } from '@/app/model-catalog/dictActions';
import { previewModelRename, renameModels } from '@/app/model-catalog/renameActions';
import ModelDictDialog, { type ModelDictSeed } from './ModelDictDialog';
import ModelDictPasteDialog from './ModelDictPasteDialog';
import ModelRenameDialog from './ModelRenameDialog';

/**
 * 품목항목 '품목 목록' 탭 — IT 재고에 있는 모델을 모아 인치(어디서 왔나)·대수·구분을 보여 줌.
 * 설계 docs/tasks/2026-12-30-model-catalog-from-stock.md §3. 값은 서버 액션 `loadStockModelList`(앱 DB 만 — 구글시트 0).
 * 열 때 1번 + 🔄 + ✎ 저장 뒤 창을 닫을 때 1번(폴링 0). 고치기(✎·＋)는 PC 만 — 핸드폰은 보기·검색만.
 */

type ViewChip = 'all' | 'newModel' | 'diff' | 'app' | 'sheet' | 'dictOnly';
type CatChip = 'all' | (typeof CATEGORIES)[number];

const SHOW_STEP = 200;

const SRC_LABEL: Record<Exclude<InchFrom, 'na'>, string> = {
  app: '앱에서 정함',
  app_moved: '시트에서 옮김',
  app_off: '인치 없음(앱)',
  sheet: '시트 사본',
  none: '사전에 없음',
  unknown: '사전 못 읽음',
};
const SRC_CLASS: Record<Exclude<InchFrom, 'na'>, string> = {
  app: 'mc-src-app',
  app_moved: 'mc-src-moved',
  app_off: 'mc-src-off',
  sheet: 'mc-src-sheet',
  none: 'mc-src-none',
  unknown: 'mc-src-unknown',
};

function counts(x: { stock: number; rented: number; other: number }): string {
  const s = `창고 ${x.stock} · 임대중 ${x.rented}`;
  return x.other > 0 ? `${s} · 그 밖 ${x.other}` : s;
}

/** 'NN인치' → 'NN'(✎ 창 미리 채움) */
function inchNumber(inch: string): string {
  const m = /^(\d{1,3}(?:\.\d)?)인치$/.exec(inch.trim());
  return m ? m[1] : '';
}

type DialogState = { isNew: boolean; appRow: ModelDictRow | null; seed: ModelDictSeed };

type Props = {
  /** 바뀌면 1번 다시 읽음 — 옆(옛 시트 사본) 창에서 저장했을 때 부모가 올림 */
  refreshToken?: number;
  /** 이 탭 ✎ 창에서 저장한 줄 — 부모가 옛 시트 사본 표의 배지를 맞출 때 씀 */
  onDictSaved?: (row: ModelDictRow) => void;
};

export default function StockModelList({ refreshToken = 0, onDictSaved }: Props) {
  const [data, setData] = useState<StockModelListView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<CatChip>('all');
  const [view, setView] = useState<ViewChip>('all');
  const [limit, setLimit] = useState(SHOW_STEP);
  const [appRows, setAppRows] = useState<ModelDictRow[]>([]);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  /** 📋 여러 줄 붙여넣기 창 — 저장이 하나라도 됐으면 닫을 때 목록을 1번 다시 읽음 */
  const [pasteOpen, setPasteOpen] = useState(false);
  const pasteSavedRef = useRef(false);
  /** ✏️ 모델명 통일 창 — 하나라도 바뀌었으면 닫을 때 목록을 1번 다시 읽음(붙여넣기 창과 같은 결) */
  const [renameOpen, setRenameOpen] = useState(false);
  const renameSavedRef = useRef(false);
  /** 창에서 한 번이라도 저장했나 — 창을 닫을 때 목록을 1번만 다시 읽음 */
  const savedRef = useRef(false);

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const r = await loadStockModelList();
      if (r.ok) {
        setData(r);
        setAppRows(r.appRows);
      } else {
        setError(r.message);
      }
    } catch {
      setError('품목 목록을 읽지 못했어요 — 새로 고친 뒤 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 부모가 올리면(옛 시트 사본 창에서 저장) 1번 다시 읽음 — 처음 값(0)은 건너뜀
  const firstToken = useRef(refreshToken);
  useEffect(() => {
    if (refreshToken === firstToken.current) return;
    firstToken.current = refreshToken;
    void load();
  }, [refreshToken, load]);

  useEffect(() => {
    setLimit(SHOW_STEP);
  }, [query, cat, view]);

  const lines = useMemo(() => data?.lines ?? [], [data]);
  const dictOnly = useMemo(() => data?.dictOnly ?? [], [data]);
  const dictFailed = data?.dictFailed ?? false;
  const mirrorOn = data?.mirrorOn ?? false;
  const canEdit = !!data && !data.appNoTable && !data.appOff;
  const appByKey = useMemo(() => new Map(appRows.map((r) => [r.modelKey, r])), [appRows]);

  const isDictOnly = view === 'dictOnly';
  const q = searchText(query);

  const catCount = useMemo(() => {
    const m = new Map<string, number>();
    const src: { category: string }[] = isDictOnly ? dictOnly.map((d) => ({ category: d.item })) : lines;
    for (const l of src) m.set(l.category, (m.get(l.category) ?? 0) + 1);
    return m;
  }, [lines, dictOnly, isDictOnly]);

  const shownLines = useMemo(() => {
    if (isDictOnly) return [];
    return lines.filter((l) => {
      if (cat !== 'all' && l.category !== cat) return false;
      if (view === 'newModel' && !l.flags.newModel) return false;
      if (view === 'diff' && !l.flags.diff) return false;
      if (view === 'app' && !l.flags.app) return false;
      if (view === 'sheet' && l.inchFrom !== 'sheet') return false;
      if (q && !searchText(l.category).includes(q) && !searchText(l.model).includes(q) && !searchText(l.brand).includes(q)) {
        return false;
      }
      return true;
    });
  }, [lines, cat, view, q, isDictOnly]);

  const shownDict = useMemo(() => {
    if (!isDictOnly) return [];
    return dictOnly.filter((d) => {
      if (cat !== 'all' && d.item !== cat) return false;
      if (q && !searchText(d.item).includes(q) && !searchText(d.model).includes(q) && !searchText(d.maker).includes(q)) {
        return false;
      }
      return true;
    });
  }, [dictOnly, cat, q, isDictOnly]);

  const openLine = useCallback(
    (l: StockModelLine) => {
      setDialog({
        isNew: false,
        appRow: appByKey.get(catalogModelKey(l.model)) ?? null,
        seed: { model: l.model.trim(), item: l.category, maker: l.brand, inch: inchNumber(l.inch), decidedFrom: null },
      });
    },
    [appByKey],
  );

  const openDict = useCallback(
    (d: DictOnlyLine) => {
      setDialog({
        isNew: false,
        appRow: appByKey.get(catalogModelKey(d.model)) ?? null,
        seed: { model: d.model.trim(), item: d.item, maker: d.maker, inch: d.seedInch, decidedFrom: d.decidedFrom },
      });
    },
    [appByKey],
  );

  const onSaved = useCallback(
    (row: ModelDictRow) => {
      savedRef.current = true;
      setAppRows((rows) => {
        const at = rows.findIndex((x) => x.modelKey === row.modelKey);
        if (at < 0) return [...rows, row].sort((a, b) => a.modelKey.localeCompare(b.modelKey));
        const next = rows.slice();
        next[at] = row;
        return next;
      });
      onDictSaved?.(row);
    },
    [onDictSaved],
  );

  const onClose = useCallback(() => {
    setDialog(null);
    // 저장했으면 1번만 다시 읽어 그 줄이 '앱에서 정함'으로 바뀌게(설계 §3-3 5)
    if (savedRef.current) {
      savedRef.current = false;
      void load();
    }
  }, [load]);

  const c = data?.counts;
  /** 사전에 기대는 숫자 — 사전을 못 읽으면 '-'(M10) */
  const dn = (n: number | undefined): string | number => (!c || dictFailed || n == null ? '-' : n);
  const excludedTotal = c ? c.excludedAssembled + c.excludedNoModel + c.excludedSoldOut : 0;

  const catChips: { key: CatChip; label: string }[] = [
    { key: 'all', label: '전체' },
    ...CATEGORIES.map((x) => ({ key: x, label: x })),
  ];
  const viewChips: { key: ViewChip; label: string; n: string | number | null }[] = [
    { key: 'all', label: '전부', n: null },
    { key: 'newModel', label: '⚠ 새 모델', n: data ? dn(c?.newModel) : null },
    { key: 'diff', label: '다른 인치', n: data ? dn(c?.diff) : null },
    { key: 'app', label: '🖊 앱에서 정함', n: data ? dn(c?.app) : null },
    ...(mirrorOn ? [{ key: 'sheet' as const, label: '시트 사본', n: data ? dn(c?.sheetOnly) : null }] : []),
    { key: 'dictOnly', label: '📕 재고에 없는 사전 줄', n: data ? dn(c?.dictOnly) : null },
  ];

  const total = isDictOnly ? shownDict.length : shownLines.length;

  return (
    <div className="mc-page mc-sl">
      <div className="mc-intro">
        <p>
          지금 <b>IT 재고에 있는 기기</b>를 모델마다 모았어요(판매·폐기 빼고, 임대중 포함).
        </p>
        <p>
          인치는 <b>모델 사전</b>에서 붙여요 — IT 재고 리스트에 보이는 인치와 같은 계산이에요. <b>✎</b> 로 고치면 <b>앱에만</b>{' '}
          저장돼요(구글시트에는 안 써요).
        </p>
      </div>

      {error ? <div className="mc-error">⚠ {error}</div> : null}
      {dictFailed ? (
        <div className="mc-error">
          ⚠ 모델 사전을 읽지 못해 인치와 &lsquo;새 모델&rsquo; 표시를 못 해요 — 🔄 다시 읽기를 눌러 주세요. (인치가 &lsquo;사전에 없음&rsquo;이라는
          뜻이 아니에요.)
        </div>
      ) : null}

      <div className="mc-cards">
        <div className="mc-card">
          <span>재고 모델</span>
          <b>{c ? c.models : '-'}</b>
        </div>
        <div className={`mc-card${c && !dictFailed && c.newModel > 0 ? ' mc-warn' : ''}`}>
          <span>⚠ 인치 없는 새 모델</span>
          <b>{dn(c?.newModel)}</b>
        </div>
        <div className={`mc-card${c && !dictFailed && c.diff > 0 ? ' mc-warn' : ''}`}>
          <span>기기에 다른 인치</span>
          <b>{c && !dictFailed ? `${c.diff}모델` : '-'}</b>
        </div>
        <div className="mc-card">
          <span>🖊 앱에서 정함</span>
          <b>{dn(c?.app)}</b>
        </div>
        <div className="mc-card">
          <span>재고에 없는 사전 줄</span>
          <b>{dn(c?.dictOnly)}</b>
        </div>
        {mirrorOn ? (
          <div className={`mc-card${c && !dictFailed && c.sheetOnly > 0 ? ' mc-warn' : ''}`}>
            <span>시트 사본에서만 오는 인치</span>
            <b>{dn(c?.sheetOnly)}</b>
          </div>
        ) : (
          <div className="mc-card">
            <span>뺀 기기</span>
            <b>{c ? `${excludedTotal}대` : '-'}</b>
          </div>
        )}
      </div>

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
        {data ? (
          canEdit ? (
            <>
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
            <button type="button" className="mc-btn mc-pc-only" onClick={() => setPasteOpen(true)}>
              📋 여러 줄 붙여넣기
            </button>
            <button type="button" className="mc-btn mc-pc-only" onClick={() => setRenameOpen(true)}>
              ✏️ 모델명 통일
            </button>
            </>
          ) : (
            <span className="mc-nosql mc-pc-only">
              {data.appNoTable ? 'SQL 72번 먼저 — 그 전에는 못 고쳐요' : '앱 사전이 꺼져 있어요 — 보기만 돼요'}
            </span>
          )
        ) : null}
      </div>

      <MobileFilterRows>
        <div className="mc-chips mc-sl-chips">
          <span className="mc-sl-chiplabel">품목</span>
          {catChips.map((x) => {
            const n = x.key === 'all' ? (isDictOnly ? dictOnly.length : lines.length) : (catCount.get(x.key) ?? 0);
            return (
              <button
                key={x.key}
                type="button"
                className={`mc-chip${cat === x.key ? ' on active' : ''}`}
                onClick={() => setCat(x.key)}
              >
                {x.label}
                {data ? ` ${n}` : ''}
              </button>
            );
          })}
        </div>
        <div className="mc-chips mc-sl-chips">
          <span className="mc-sl-chiplabel">보기</span>
          {viewChips.map((x) => (
            <button
              key={x.key}
              type="button"
              className={`mc-chip${view === x.key ? ' on active' : ''}${x.key === 'dictOnly' ? ' mc-sl-chip-dict' : ''}`}
              onClick={() => setView(x.key)}
            >
              {x.label}
              {x.n != null ? ` ${x.n}` : ''}
            </button>
          ))}
        </div>
      </MobileFilterRows>

      {view === 'diff' ? (
        <p className="mc-muted">
          사전 인치와 다른 인치가 이미 적힌 기기가 있는 모델이에요. <b>✎</b> 로 사전을 고쳐도 <b>이미 적힌 기기 값은 안 바뀌어요</b>(비어 있는 기기만 채워져요) — 기기마다 IT 재고 리스트에서 고쳐 주세요.
        </p>
      ) : null}
      {isDictOnly ? (
        <p className="mc-muted">
          모델 사전에는 있는데 지금 IT 재고(판매·폐기 뺌)에는 없는 모델이에요. 지우지 않고 남겨 둬요 — 반출·회수로 다시 들어오면 인치가 바로 붙어요.
          {data?.mirrorFailed ? ' (시트 사본 줄을 못 읽어 시트에만 있는 줄은 빠졌어요.)' : ''}
        </p>
      ) : null}

      {data === null && busy ? (
        <div className="mc-muted">읽는 중…</div>
      ) : (
        <>
          <div className="mc-count">{total}줄</div>
          {isDictOnly ? (
            <table className="mc-table m-cards mc-sl-table">
              <thead>
                <tr>
                  <th data-m="badge">출처</th>
                  <th data-m="inline">품목</th>
                  <th data-m="title">모델명</th>
                  <th data-m="inline">제조사</th>
                  <th data-m="inline">인치</th>
                  <th data-m="sub">시트 줄 수</th>
                  <th data-m="hide" className="mc-act">
                    고치기
                  </th>
                </tr>
              </thead>
              <tbody>
                {shownDict.slice(0, limit).map((d) => (
                  <tr key={d.id}>
                    <td>
                      <span className={`mc-src ${SRC_CLASS[d.source]}`}>{SRC_LABEL[d.source]}</span>
                    </td>
                    <td>{d.item || '-'}</td>
                    <td className="mc-model">{d.model || '(모델명 없음)'}</td>
                    <td>{d.maker || '-'}</td>
                    <td>{dictFailed ? '-' : d.inch || '-'}</td>
                    <td>{d.sheetRows > 0 ? `${d.sheetRows}줄` : '-'}</td>
                    <td className="mc-act">
                      {canEdit && isItemCatalogCategory(d.item) ? (
                        <button type="button" className="mc-edit mc-pc-only" onClick={() => openDict(d)}>
                          ✎
                        </button>
                      ) : (
                        '-'
                      )}
                    </td>
                  </tr>
                ))}
                {shownDict.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="mc-muted">
                      {data ? '해당하는 줄이 없어요.' : '-'}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          ) : (
            <table className="mc-table m-cards mc-sl-table">
              <thead>
                <tr>
                  <th data-m="badge">품목</th>
                  <th data-m="title">모델명</th>
                  <th data-m="inline">제조사</th>
                  <th data-m="inline">구분</th>
                  <th data-m="inline">인치</th>
                  <th data-m="sub">대수</th>
                  <th data-m="sub">표시</th>
                  <th data-m="hide" className="mc-act">
                    고치기
                  </th>
                </tr>
              </thead>
              <tbody>
                {shownLines.slice(0, limit).map((l) => (
                  <LineRow key={l.id} l={l} canEdit={canEdit} onEdit={openLine} />
                ))}
                {shownLines.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="mc-muted">
                      {data ? '해당하는 줄이 없어요.' : '-'}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          )}
          {total > limit ? (
            <button type="button" className="mc-btn" onClick={() => setLimit((n) => n + SHOW_STEP)}>
              더 보기 ({total - limit}줄 남음)
            </button>
          ) : null}
          {c ? (
            <p className="mc-muted">
              조립PC·모델명 없는 기기 {c.excludedAssembled + c.excludedNoModel}대 · 판매·폐기 {c.excludedSoldOut}대는 세지 않았어요.
            </p>
          ) : null}
        </>
      )}

      {pasteOpen ? (
        <ModelDictPasteDialog
          onSaved={() => {
            pasteSavedRef.current = true;
          }}
          onClose={() => {
            setPasteOpen(false);
            if (pasteSavedRef.current) {
              pasteSavedRef.current = false;
              void load();
            }
          }}
        />
      ) : null}
      {renameOpen ? (
        <ModelRenameDialog
          onSaved={() => {
            renameSavedRef.current = true;
          }}
          onClose={() => {
            setRenameOpen(false);
            if (renameSavedRef.current) {
              renameSavedRef.current = false;
              void load();
            }
          }}
          // 비슷한 이름 후보는 화면이 이미 가진 목록으로 — 서버 호출 0
          findGroups={(wide) => findRenameGroups(lines, { wide })}
          onPreview={async (pairsText) => {
            const r = await previewModelRename({ pairs: pairsText });
            return r.ok ? { ok: true as const, preview: r.preview } : { ok: false as const, error: r.message };
          }}
          onSave={async ({ pairsText, ack, by }) => {
            const r = await renameModels({ pairs: pairsText, ack, by });
            return r.ok ? { ok: true as const, result: r.result } : { ok: false as const, error: r.message };
          }}
          // 사전에 먼저 넣기 = 기존 여러 줄 붙여넣기 액션 그대로(새 쓰기 길 0)
          onAddToDict={async ({ lines: dictLines, by }) => {
            const r = await saveModelDictBatch({ lines: dictLines, by });
            if (!r.ok) return { ok: false, message: r.message };
            const n = (s: string) => r.outcomes.filter((o) => o.status === s).length;
            const [okN, exN, failN, leftN] = [n('ok'), n('exists'), n('failed'), n('left')];
            const parts = [`사전에 ${okN}종 넣었어요`];
            if (exN > 0) parts.push(`${exN}종은 이미 있어요`);
            if (failN > 0) parts.push(`${failN}종 실패`);
            if (leftN > 0) parts.push(`${leftN}종 남음`);
            return { ok: failN === 0 && leftN === 0, message: parts.join(' · ') };
          }}
        />
      ) : null}
      {dialog ? (
        <ModelDictDialog isNew={dialog.isNew} appRow={dialog.appRow} seed={dialog.seed} onClose={onClose} onSaved={onSaved} />
      ) : null}
    </div>
  );
}

function LineRow({ l, canEdit, onEdit }: { l: StockModelLine; canEdit: boolean; onEdit: (l: StockModelLine) => void }) {
  const from = l.inchFrom;
  // 화면크기 칸이 전부 품목 글자(모니터암 등)인 묶음 — '사전에 없음' 대신 '인치 안 씀'(M8)
  const noInchUse = from === 'none' && l.itemText >= l.total;
  return (
    <tr>
      <td>{l.category}</td>
      <td className="mc-model">{l.model}</td>
      <td>{l.brand || '-'}</td>
      <td>{l.gubun || '-'}</td>
      <td>
        {from === 'na' ? (
          '-'
        ) : (
          <>
            {l.inch || '-'}{' '}
            {noInchUse ? (
              <span className="mc-src mc-src-na">인치 안 씀</span>
            ) : (
              <span className={`mc-src ${SRC_CLASS[from]}`}>{SRC_LABEL[from]}</span>
            )}
          </>
        )}
      </td>
      <td>{counts(l)}</td>
      <td>
        {l.flags.newModel ? <span className="mc-tag mc-tag-w">⚠ 새 모델</span> : null}
        {l.flags.diff ? <span className="mc-tag mc-tag-w">기기에 다른 인치 {l.inchDiff}대</span> : null}
        {l.inchSplit ? <span className="mc-tag mc-tag-w">글자가 달라 갈림</span> : null}
      </td>
      <td className="mc-act">
        {/* 사전은 모니터·노트북만 써요 — 그 밖 품목 줄에는 단추를 안 붙입니다 */}
        {canEdit && isItemCatalogCategory(l.category) ? (
          <button type="button" className="mc-edit mc-pc-only" onClick={() => onEdit(l)}>
            ✎
          </button>
        ) : (
          '-'
        )}
      </td>
    </tr>
  );
}
