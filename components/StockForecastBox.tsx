'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getIncomingForecastData, getStockForecastData } from '@/app/forecastActions';
import type { Filters } from '@/lib/filters';
import { INTERNAL_STOCK_STATUSES } from '@/lib/filters';
import GubunFixList, { pickGubunFixRows } from '@/components/inventory/GubunFixList';
import { isGubunCode } from '@/lib/inventory/gubunRule';
import { salesConfirmHref } from '@/lib/salesConfirms/types';
import { bucketOf, whatOf } from '@/lib/inventory/assetWhat';
import { buildStockForecast, codeKey, countConfirmBands } from '@/lib/stockForecast/forecast';
import {
  buildIncoming,
  mergeIncoming,
  type IncomingConfirmRef,
  type IncomingData,
  type IncomingExcluded,
  type IncomingWarning,
} from '@/lib/stockForecast/incoming';
import type { ForecastData } from '@/lib/stockForecast/types';
import type { Asset } from '@/lib/types';

/*
 * 📦 출고 예정 빼고 남는 재고 (IT 재고 리스트 상자, 설계 Y14~Y16).
 * 쓰기 0 · 자동 새로 고침 없음 · 펼쳐 있을 때만 읽음.
 *
 * 개발실 계약에 기대는 칸(아래 View 타입 = buildStockForecast 반환값에서 화면이 읽는 칸 — 이름이 다르면 adapt() 한 곳만 고칠 것).
 */
type Cat = '데스크탑' | '노트북' | '모니터';
const CATS: Cat[] = ['데스크탑', '노트북', '모니터'];

type ConfirmRef = {
  id: string;
  company: string;
  deliveryDate: string | null;
  type: string;
  count: number;
  how: 'assigned' | 'guess' | 'new'; // 배정 / 짐작 / 새기기
};
type View = {
  categories: {
    category: Cat;
    stock: number; // 내부재고
    sure: number; // 확실 예정(구분 못 함 포함해 품목 합계에서 빠지는 수)
    remaining: number; // 예약 빼기 전 남음
    reserved: number; // 예약 걸린 내부재고
    free: number; // 남음(예약까지 뺀 값) — 화면에 보이는 '남음'
    newPending: number; // 새기기 미정
    unknown: number; // 구분 못 함
    unreadable?: boolean; // 그 탭을 못 읽음
    incoming: number; // 들어올 예정(구분 모름 포함)
    incomingUnknown: number;
    afterIncoming: number; // 들어오면 = free + incoming
    incomingUnknownRefs: IncomingConfirmRef[];
  }[];
  rows: {
    category: Cat;
    code: string; // 구분
    stock: number;
    today: number;
    next: number;
    later: number;
    remaining: number;
    reserved: number;
    free: number;
    reservedNames: string[]; // 예약자 이름(기기마다)
    newPending: number;
    confirms: ConfirmRef[];
    incoming: number;
    afterIncoming: number;
    incomingRefs: IncomingConfirmRef[];
    incomingOnly: boolean; // 들어옴만 있는 구분
  }[];
  incomingReady: boolean;
  incomingExcluded: IncomingExcluded[];
  incomingWarnings: IncomingWarning[];
  unsure: { category: Cat; label: string; count: number; remaining: number; reserved: number; free: number; confirms: ConfirmRef[] }[];
  excluded: { label: string; count: number; unit?: '건' | '대' }[];
  confirms: { id: string; deliveryDate: string | null }[]; // 숫자에 넣은 확인서
  selfCheck: string;
};

function adapt(raw: unknown): View {
  return raw as View;
}

const CACHE_KEY = 'sf-forecast-v2'; // 모양이 바뀜(출고 예정 + 들어올 예정) — v1 은 안 읽음
const OPEN_KEY = 'sf-open';
const VIEW_KEY = 'sf-view';
const CACHE_MS = 3 * 60 * 1000;
const STALE_MS = 10 * 60 * 1000;

type Load =
  | { s: 'idle' | 'loading' }
  | { s: 'ok'; data: ForecastData; incoming: IncomingData | null; importFailed: boolean }
  | { s: 'error'; error: string }
  | { s: 'notable' };

function hhmm(iso: string | null): string {
  if (!iso) return '아직 못 받음';
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '알 수 없음';
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(t);
}

function readCache(): { data: ForecastData; incoming: IncomingData } | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { at: number; data: ForecastData; incoming: IncomingData };
    if (!v || typeof v.at !== 'number' || Date.now() - v.at > CACHE_MS || !v.data || !v.incoming) return null;
    return { data: v.data, incoming: v.incoming };
  } catch {
    return null;
  }
}
/** 둘 다 읽었을 때만 기억(들어올 예정을 못 읽은 채 3분 기억하지 않음 — 다시 열면 다시 읽음) */
function writeCache(data: ForecastData, incoming: IncomingData) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data, incoming }));
  } catch {
    // 저장 못 해도 화면은 그대로
  }
}

/** 예약 숫자 title — 예약자 이름 최대 10명(같은 이름은 ×n) + 외 n */
function reservedTitle(names: string[]): string {
  if (names.length === 0) return '';
  const cnt = new Map<string, number>();
  for (const n of names) cnt.set(n, (cnt.get(n) ?? 0) + 1);
  const all = [...cnt.entries()];
  const shown = all.slice(0, 10).map(([n, c]) => (c > 1 ? `${n} ×${c}` : n));
  const more = all.length - 10;
  return `예약자: ${shown.join(', ')}${more > 0 ? ` 외 ${more}명` : ''}`;
}

const HOW_LABEL: Record<ConfirmRef['how'], string> = { assigned: '배정', guess: '짐작', new: '새기기' };

type Props = {
  items: Asset[];
  failedCategories: string[];
  filters: Filters;
  onSetFilter: (key: 'status' | 'gubunCode', value: string[]) => void;
  /** 모니터 구분(화면크기 + 부가기능, 예 `27인치 높이조절`)으로 좁히기 — 모니터는 gubunCode 가 비어 있어 화면크기 필터(screenGroup)를 씀. null = 풀기 */
  onSetScreen: (value: string | null) => void;
  onSetCategory: (value: string[]) => void;
};

export default function StockForecastBox({ items, failedCategories, filters, onSetFilter, onSetScreen, onSetCategory }: Props) {
  const [open, setOpen] = useState(true);
  // 기억해 둔 접힘을 읽기 전엔 아무것도 안 읽음 — 접어 둔 사람이 화면을 열 때 영업 확인서를 한 번 읽던 것(QA)
  const [openKnown, setOpenKnown] = useState(false);
  const [load, setLoad] = useState<Load>({ s: 'idle' });
  // refs = 출고 예정 확인서 · inRefs = 들어올 예정 확인서(둘 중 하나)
  const [list, setList] = useState<{ title: string; refs?: ConfirmRef[]; inRefs?: IncomingConfirmRef[] } | null>(null);
  const [fix, setFix] = useState<{ category: string; code: string; title: string } | null>(null);
  const [openRest, setOpenRest] = useState<Record<string, boolean>>({});
  // 보기 고르기: 처음 그릴 땐 '전체'(서버 그림과 같게), 기억해 둔 값은 effect 에서
  const [pick, setPick] = useState<'all' | Cat>('all');
  const startedRef = useRef(false);
  const seqRef = useRef(0);

  useEffect(() => {
    try {
      if (localStorage.getItem(OPEN_KEY) === '0') setOpen(false);
      const v = localStorage.getItem(VIEW_KEY);
      if (v && (CATS as string[]).includes(v)) setPick(v as Cat);
    } catch {
      // 기억 못 해도 기본 펼침·전체
    }
    setOpenKnown(true);
  }, []);

  function choose(next: 'all' | Cat) {
    setPick(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // 무시
    }
  }

  const fetchData = useCallback(async (askImport: boolean) => {
    const seq = ++seqRef.current;
    setLoad({ s: 'loading' });
    let importFailed = false;
    // 출고 예정 + 들어올 예정을 나란히 1번(들어올 예정이 실패해도 출고 예정은 그대로 — 못 읽으면 null → 상자에 띠)
    const readIncoming = async (): Promise<IncomingData | null> => {
      try {
        const r = await getIncomingForecastData();
        return r.ok ? r.data : null;
      } catch {
        return null; // 화면에 "들어올 예정을 못 읽었어요" 띠로 알림(view.incomingReady === false)
      }
    };
    try {
      let [first, incoming] = await Promise.all([getStockForecastData(), readIncoming()]);
      if (seq !== seqRef.current) return;
      if (!first.ok) {
        setLoad(first.missingTable ? { s: 'notable' } : { s: 'error', error: first.error });
        return;
      }
      const importedMs = first.data.importedAt ? new Date(first.data.importedAt).getTime() : 0;
      const stale = !importedMs || Date.now() - importedMs > STALE_MS;
      if (askImport || stale) {
        try {
          const res = await fetch('/api/sales-confirms/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ trigger: 'page' }),
          });
          const body = (await res.json().catch(() => null)) as { ok?: boolean } | null;
          importFailed = !res.ok || body?.ok === false;
        } catch {
          importFailed = true;
        }
        if (seq !== seqRef.current) return;
        // 새로 받은 뒤라 둘 다 다시 읽음
        const [second, incoming2] = await Promise.all([getStockForecastData(), readIncoming()]);
        if (seq !== seqRef.current) return;
        if (second.ok) {
          first = second;
          incoming = incoming2;
        } else {
          setLoad({ s: 'error', error: second.error });
          return;
        }
      }
      if (incoming) writeCache(first.data, incoming);
      setLoad({ s: 'ok', data: first.data, incoming, importFailed });
    } catch {
      if (seq === seqRef.current) setLoad({ s: 'error', error: '영업 확인서를 읽다가 끊겼어요. 잠시 뒤 다시 시도해 주세요.' });
    }
  }, []);

  // 펼쳐 있을 때만, 처음 한 번 읽음(3분 안에 돌아왔으면 기억해 둔 자료를 다시 씀)
  useEffect(() => {
    if (!openKnown || !open || startedRef.current) return;
    startedRef.current = true;
    const cached = readCache();
    if (cached) setLoad({ s: 'ok', data: cached.data, incoming: cached.incoming, importFailed: false });
    else void fetchData(false);
  }, [openKnown, open, fetchData]);

  function toggleOpen() {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(OPEN_KEY, next ? '1' : '0');
    } catch {
      // 무시
    }
  }

  const data = load.s === 'ok' ? load.data : null;
  const incomingData = load.s === 'ok' ? load.incoming : null;
  const failedKey = failedCategories.join('|');
  // items 가 바뀌어도(예약·수정 뒤) 확인서는 다시 안 읽고 계산만 다시
  const view = useMemo<View | null>(() => {
    if (!data) return null;
    try {
      const fc = buildStockForecast({ assets: items, failedCategories, data });
      let inc: ReturnType<typeof buildIncoming> | null = null;
      if (incomingData) {
        try {
          inc = buildIncoming({ assets: items, failedCategories, data: incomingData, forecastData: data });
        } catch {
          inc = null; // 들어올 예정 계산만 실패 — 출고 예정은 그대로, 띠로 알림
        }
      }
      return adapt(mergeIncoming(fc, inc));
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, failedKey, data, incomingData]);

  const band = useMemo(() => {
    if (!data || !view) return null;
    return countConfirmBands(view.confirms, data.today, data.nextBusinessDay);
  }, [data, view]);

  const singleCat = filters.category.length === 1 && (CATS as string[]).includes(filters.category[0]) ? (filters.category[0] as Cat) : null;
  const shortages = view
    ? view.rows.filter((r) => r.free < 0).sort((x, y) => x.free - y.free)
    : [];

  // 좁힐 수 있는 구분인가 — 좁히면 내부재고만 보이므로, **내부재고에** 그 구분 기기가 있어야 함.
  // 열쇠는 상자 줄 글자와 같은 기준(bucketOf) — 모니터 구분이 '27인치 높이조절'처럼 부가기능까지 붙어도 필터가 그대로 걸림.
  // '24인치(재고 0)'·구분이 빈 PC(모델명 묶음)·내부재고 0대(전부 임대중 등) 줄은 누르면 빈 목록이라 누를 수 없게 함
  const narrowable = useMemo(() => {
    const keys = new Set<string>();
    const internal = new Set<string>(INTERNAL_STOCK_STATUSES);
    for (const a of items) {
      if (!internal.has(a.status)) continue;
      if (a.category === '모니터') {
        const code = bucketOf('모니터', whatOf(a));
        if (code && code !== '(미상)') keys.add(`모니터/${codeKey(code)}`);
      } else if (a.gubunCode.trim()) keys.add(`${a.category}/${codeKey(a.gubunCode)}`);
    }
    return keys;
  }, [items]);
  const canNarrow = (cat: Cat, code: string) => narrowable.has(`${cat}/${codeKey(code)}`);

  function narrowTo(cat: Cat, code: string) {
    if (!canNarrow(cat, code)) return;
    onSetCategory([cat]);
    onSetFilter('status', [...INTERNAL_STOCK_STATUSES]);
    if (cat === '모니터') {
      onSetFilter('gubunCode', []);
      onSetScreen(code.trim());
    } else {
      onSetScreen(null);
      onSetFilter('gubunCode', [code.trim()]);
    }
  }

  // 구분 없는 PC(내부재고) 대수 — 상자 줄 글자(bucketOf 와 같은 식)별로. 줄 글자가 우리 구분 꼴이 아닌 줄에만 단추
  const fixCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of pickGubunFixRows(items)) {
      const key = `${a.category}/${a.gubun || a.model || '(미상)'}`;
      m.set(key, (m.get(key) ?? 0) + 1);
    }
    return m;
  }, [items]);

  const refsOfCategory =(cat: Cat): ConfirmRef[] => (view ? view.rows.filter((r) => r.category === cat).flatMap((r) => r.confirms) : []);

  // 구분 한 줄 그리기 — 나중에 이 줄에 단추(사양 적기 등)를 붙일 때 여기만 고치면 됨
  function renderLine(r: View['rows'][number], isPlan: boolean) {
    const plan = r.today + r.next + r.later;
    const noGubun = r.category !== '모니터' && !isGubunCode(r.code);
    const fixN = noGubun ? (fixCounts.get(`${r.category}/${r.code.trim()}`) ?? 0) : 0;
    const hasIn = !!view?.incomingReady;
    return (
      <div key={r.code} className={`sf-line${hasIn ? ' has-in' : ''}${r.incomingOnly ? ' sf-in-only' : ''}`}>
        <span className="sf-ln-code">
          {canNarrow(r.category, r.code) ? (
            <button type="button" className="sf-code" onClick={() => narrowTo(r.category, r.code)}>
              {r.code}
            </button>
          ) : (
            r.code
          )}
          {r.newPending > 0 && <small> 새기기 미정 {r.newPending}</small>}
          {r.reserved > 0 && (
            <small title={reservedTitle(r.reservedNames)}> 예약 {r.reserved}</small>
          )}
          {noGubun && <small className="sf-fix-tag"> 구분 없음</small>}
          {fixN > 0 && (
            <button
              type="button"
              className="sf-fix-open"
              onClick={() => setFix({ category: r.category, code: r.code, title: `${r.category} · ${r.code} — 사양 적기 (구분 없음 ${fixN}대)` })}
            >
              ✎ 사양 적기 {fixN}
            </button>
          )}
          {r.category === '모니터' && r.code === '(미상)' && (
            <small className="sf-fix-note"> 모델이 시트 &apos;품목항목&apos; 탭에 없어 인치를 몰라요 — 탭에 모델 한 줄 넣으면 생겨요</small>
          )}
          {r.incomingOnly && <small className="sf-in-only-tag">들어옴만</small>}
        </span>
        <span className="sf-ln-n">{r.stock}</span>
        <span className="sf-ln-n">
          {isPlan && plan > 0 ? (
            <button type="button" className="sf-num" onClick={() => setList({ title: `${r.code} 출고 예정 확인서`, refs: r.confirms })}>
              −{plan}
            </button>
          ) : (
            '-'
          )}
        </span>
        {hasIn && (
          <span className="sf-ln-in">
            {r.incoming > 0 ? (
              <button type="button" className="sf-in-num" onClick={() => setList({ title: `${r.code} 들어올 확인서`, inRefs: r.incomingRefs })}>
                +{r.incoming}
              </button>
            ) : (
              '-'
            )}
          </span>
        )}
        <span className={`sf-ln-n sf-ln-left${r.free < 0 ? ' bad' : ''}`}>{r.free < 0 ? `모자람 ${-r.free}` : r.free}</span>
      </div>
    );
  }

  return (
    <section className="panel sf-box" aria-label="출고 예정 빼고 남는 재고">
      <button type="button" className="sf-head" aria-expanded={open} onClick={toggleOpen}>
        <span className="sf-title">📦 출고 예정 빼고 남는 재고 · 내부재고 기준</span>
        <span className="sf-caret" aria-hidden>
          {open ? '▾' : '▸'}
        </span>
      </button>

      {open && (
        <div className="sf-body">
          <div className="ct-band sf-band">
            {load.s === 'ok' && band ? (
              <span>
                영업 확인서 <b>{band.total}건</b>(오늘 {band.a} · 다음 영업일 {band.b} · 그 뒤 {band.c})대로 다 나가면 · 마지막으로 받은 때 {hhmm(load.data.importedAt)}
              </span>
            ) : load.s === 'loading' || load.s === 'idle' ? (
              <span>영업 확인서를 불러오는 중이에요…</span>
            ) : load.s === 'notable' ? (
              <span>영업 확인서 표가 아직 없어요 — 만든 뒤에 보여요.</span>
            ) : load.s === 'error' ? (
              <span>{load.error}</span>
            ) : (
              <span>영업 확인서를 읽는 중이에요…</span>
            )}
            <button type="button" className="btn btn-ghost sf-refresh" disabled={load.s === 'loading'} onClick={() => void fetchData(true)}>
              {load.s === 'error' ? '다시 시도' : '🔄 다시 받기'}
            </button>
          </div>

          {load.s === 'ok' && load.importFailed && (
            <div className="ct-band warn sf-band">
              <span>영업 확인서를 새로 받지 못했어요 — 마지막으로 받아 둔 것 기준이에요.</span>
            </div>
          )}
          {load.s === 'ok' && load.data.modesFailed && (
            <div className="ct-band warn sf-band">
              <span>직송 여부를 못 읽었어요 — 직송 건이 숫자에 섞였을 수 있어요.</span>
            </div>
          )}
          {load.s === 'ok' && !load.data.unitsReady && (
            <div className="ct-band warn sf-band">
              <span>기기 칸(자산번호) 정보를 못 읽어서, 이미 배정한 기기도 확인서 글로 짐작해 셌어요.</span>
            </div>
          )}

          {view && view.incomingWarnings.map((w) => (
            <div key={w.key} className="ct-band warn sf-band sf-in-band">
              <span>{w.text}</span>
            </div>
          ))}
          {view && !view.incomingReady && (
            <div className="ct-band warn sf-band sf-in-band">
              <span>들어올 예정을 못 읽었어요. 위 [다시 받기]를 눌러 보세요.</span>
            </div>
          )}

          {load.s === 'loading' && !view && <div className="sf-skeleton" aria-hidden />}

          {view && (
            <>
              <div className="sf-views" role="group" aria-label="보고 싶은 품목 고르기">
                {(['all', ...CATS] as const).map((v) => (
                  <button key={v} type="button" className={`chip${pick === v ? ' active' : ''}`} aria-pressed={pick === v} onClick={() => choose(v)}>
                    {v === 'all' ? '전체' : v}
                  </button>
                ))}
              </div>
              <div className={`sf-cards${pick !== 'all' ? ' one' : ''}`}>
                {CATS.map((cat) => {
                  if (pick !== 'all' && pick !== cat) return null;
                  const detail = pick === cat;
                  const c = view.categories.find((x) => x.category === cat);
                  if (!c) return null;
                  const failed = c.unreadable || failedCategories.includes(cat);
                  const out = c.stock - c.remaining;
                  const short = c.free < 0;
                  const afterNew = c.free - c.newPending;
                  const resTitle = reservedTitle(view.rows.filter((r) => r.category === cat).flatMap((r) => r.reservedNames));
                  return (
                    <div key={cat} className={`sf-card${short && !failed ? ' short' : ''}${detail ? ' on' : ''}`}>
                      <button
                        type="button"
                        className="sf-card-name"
                        aria-pressed={detail}
                        onClick={() => choose(detail ? 'all' : cat)}
                        title={detail ? '누르면 전체 보기로 돌아가요' : '누르면 이 품목만 크게 보여요'}
                      >
                        {cat}
                      </button>
                      {failed ? (
                        <div className="sf-failed">{cat} 탭을 못 읽어 계산 못 해요. 위 [다시 읽기]를 눌러 보세요.</div>
                      ) : (
                        <>
                          <div className="sf-flow">
                            <span className="sf-flow-item">
                              <small>내부재고</small>
                              <b>{c.stock}</b>
                            </span>
                            <span className="sf-arrow" aria-hidden>→</span>
                            <button
                              type="button"
                              className="sf-flow-item sf-flow-btn"
                              disabled={out <= 0}
                              onClick={() => setList({ title: `${cat} 출고 예정 확인서`, refs: refsOfCategory(cat) })}
                            >
                              <small>출고 예정</small>
                              <b>−{out}</b>
                            </button>
                            <span className="sf-arrow" aria-hidden>→</span>
                            <span className={`sf-flow-item sf-left${short ? ' bad' : ''}`}>
                              <small>{short ? '모자람' : '남음'}</small>
                              <b>{short ? -c.free : c.free}</b>
                            </span>
                          </div>
                          {view.incomingReady && c.incoming > 0 && (
                            <div className="sf-in">
                              📥 들어올 예정 <b>+{c.incoming}</b> → 들어오면 <b>{c.afterIncoming < 0 ? `모자람 ${-c.afterIncoming}` : c.afterIncoming}</b>
                              {c.incomingUnknown > 0 && (
                                <span className="sf-in-sub">
                                  {' '}
                                  · 그중 구분 모름 {c.incomingUnknown}
                                  {c.incomingUnknownRefs.length > 0 && (
                                    <>
                                      {' '}
                                      <button
                                        type="button"
                                        className="sf-in-btn"
                                        onClick={() => setList({ title: `${cat} 구분 모름 들어올 확인서`, inRefs: c.incomingUnknownRefs })}
                                      >
                                        확인서 보기
                                      </button>
                                    </>
                                  )}
                                </span>
                              )}
                            </div>
                          )}
                          {c.reserved > 0 && (
                            <div className="sf-sub" title={resTitle}>
                              예약 {c.reserved}대 포함해서 뺀 값이에요
                            </div>
                          )}
                          {c.newPending > 0 && (
                            <div className="sf-sub">
                              새기기 요청 {c.newPending}대(창고/구매 미정) — 새기기까지 나가면 {afterNew < 0 ? `${-afterNew}대 모자람` : `${afterNew}대 남음`}
                            </div>
                          )}
                          {(() => {
                            const catRows = view.rows.filter((r) => r.category === cat);
                            const planned = catRows
                              .filter((r) => r.today + r.next + r.later > 0)
                              .sort((x, y) => y.today + y.next + y.later - (x.today + x.next + x.later));
                            const rest = catRows.filter((r) => r.today + r.next + r.later <= 0 && (r.stock > 0 || r.incoming > 0));
                            if (detail) rest.sort((x, y) => y.stock - x.stock);
                            const unsureHere = view.unsure.filter((u) => u.category === cat);
                            const restOpen = detail || !!openRest[cat];
                            const headLine = (k: string, cls: string) => (
                              <div key={k} className={`sf-line sf-line-head${view.incomingReady ? ' has-in' : ''}${cls}`} aria-hidden>
                                <span>구분</span>
                                <span className="sf-ln-n">내부재고</span>
                                <span className="sf-ln-n">예정</span>
                                {view.incomingReady && <span className="sf-ln-n">들어옴</span>}
                                <span className="sf-ln-n">남음</span>
                              </div>
                            );
                            return (
                              <div className={`sf-lines${detail ? ' cols' : ''}`}>
                                {catRows.length === 0 && unsureHere.length === 0 ? (
                                  <div className="sf-empty">보여 줄 구분이 없어요.</div>
                                ) : (
                                  <>
                                    {(planned.length > 0 || (restOpen && rest.length > 0)) && headLine('h1', '')}
                                    {detail && (planned.length > 0 || rest.length > 0) && catRows.length > 1 && headLine('h2', ' sf-head2')}
                                    {planned.length === 0 && <div className="sf-empty">출고 예정인 구분이 없어요.</div>}
                                    {planned.map((r) => renderLine(r, true))}
                                    {!detail && rest.length > 0 && (
                                      <>
                                        <button type="button" className="sf-rest-btn" aria-expanded={restOpen} onClick={() => setOpenRest((p) => ({ ...p, [cat]: !restOpen }))}>
                                          {restOpen ? '− 예정 없는 구분 접기' : `+ 예정 없는 구분 ${rest.length}개 보기`}
                                        </button>
                                        {restOpen && rest.map((r) => renderLine(r, false))}
                                      </>
                                    )}
                                    {detail && rest.map((r) => renderLine(r, false))}
                                    {unsureHere.map((u, i) => (
                                      <div key={`${u.label}-${i}`} className="sf-unsure">
                                        구분 못 함 {u.count}대 — 후보 {u.label}
                                        {u.confirms.length > 0 && (
                                          <button type="button" className="sf-num" onClick={() => setList({ title: `${u.label} 확인서`, refs: u.confirms })}>
                                            확인서 보기
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </>
                                )}
                              </div>
                            );
                          })()}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>

              {shortages.length > 0 && (
                <div className="sf-short">
                  <span className="sf-short-label">모자라는 구분</span>
                  <div className="sf-short-chips">
                    {shortages.map((r) => (
                      <button
                        key={`${r.category}-${r.code}`}
                        type="button"
                        className={`chip sf-chip-bad${view.incomingReady && r.incoming > 0 && r.afterIncoming >= 0 ? ' sf-in-chip' : ''}`}
                        onClick={() => narrowTo(r.category, r.code)}
                        disabled={!canNarrow(r.category, r.code)}
                        title={canNarrow(r.category, r.code) ? '누르면 목록이 이 구분의 내부재고로 좁혀져요' : '내부재고에 이 구분 기기가 0대예요(보여 줄 목록 없음)'}
                      >
                        {r.code} {r.remaining}
                        {!canNarrow(r.category, r.code) && ' · 재고 0'}
                        {view.incomingReady && r.incoming > 0 && (
                          <span className="sf-in-chip-n"> 들어오면 {r.afterIncoming < 0 ? `모자람 ${-r.afterIncoming}` : r.afterIncoming}</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {shortages.length === 0 && band && band.total > 0 && <div className="sf-ok">모자라는 구분은 없어요.</div>}

              {singleCat && (
                <div className="sf-table-wrap">
                  <div className="sf-table-title">{singleCat} 날짜별로 나눠 보기 (오늘 · 다음 영업일 · 그 뒤 · 예약)</div>
                  <table className="m-cards sf-table">
                    <thead>
                      <tr>
                        <th data-m="title">구분</th>
                        <th data-m="inline">내부재고</th>
                        <th data-m="inline">오늘</th>
                        <th data-m="inline">다음 영업일</th>
                        <th data-m="inline">그 뒤</th>
                        <th data-m="inline">예약</th>
                        {view.incomingReady && (
                          <th data-m="inline" data-label="들어옴">
                            들어옴
                          </th>
                        )}
                        <th data-m="badge">남음</th>
                        <th data-m="sub">새기기 미정</th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.rows
                        .filter((r) => r.category === singleCat)
                        .map((r) => {
                          const show = (n: number) =>
                            n > 0 ? (
                              <button type="button" className="sf-num" onClick={() => setList({ title: `${r.code} 출고 예정 확인서`, refs: r.confirms })}>
                                {n}
                              </button>
                            ) : (
                              '-'
                            );
                          return (
                            <tr key={r.code}>
                              <td>
                                {canNarrow(r.category, r.code) ? (
                                  <button type="button" className="sf-code" onClick={() => narrowTo(r.category, r.code)}>
                                    {r.code}
                                  </button>
                                ) : (
                                  r.code
                                )}
                              </td>
                              <td>{r.stock}</td>
                              <td>{show(r.today)}</td>
                              <td>{show(r.next)}</td>
                              <td>{show(r.later)}</td>
                              <td>{r.reserved > 0 ? <span title={reservedTitle(r.reservedNames)}>{r.reserved}</span> : '-'}</td>
                              {view.incomingReady && (
                                <td>
                                  {r.incoming > 0 ? (
                                    <button type="button" className="sf-in-num" onClick={() => setList({ title: `${r.code} 들어올 확인서`, inRefs: r.incomingRefs })}>
                                      +{r.incoming}
                                    </button>
                                  ) : (
                                    '-'
                                  )}
                                </td>
                              )}
                              <td className={r.free < 0 ? 'sf-left bad' : 'sf-left'}>{r.free < 0 ? `모자람 ${-r.free}` : r.free}</td>
                              <td>{r.newPending > 0 ? r.newPending : '-'}</td>
                            </tr>
                          );
                        })}
                      {view.rows.filter((r) => r.category === singleCat).length === 0 && (
                        <tr>
                          <td colSpan={view.incomingReady ? 9 : 8} className="sf-empty">
                            이 품목은 보여 줄 구분이 없어요.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {list && (
                <div className="sf-list" role="region" aria-label={list.title}>
                  <div className="sf-list-head">
                    <b>{list.title}</b>
                    <button type="button" className="btn btn-ghost sf-list-close" onClick={() => setList(null)}>
                      닫기
                    </button>
                  </div>
                  {(list.refs?.length ?? 0) + (list.inRefs?.length ?? 0) === 0 ? (
                    <div className="sf-empty">해당하는 확인서가 없어요.</div>
                  ) : list.inRefs ? (
                    <ul>
                      {list.inRefs.map((r, i) => (
                        <li key={`${r.id}-${r.when}-${i}`}>
                          <span className="sf-list-date">{r.deliveryDate ?? '날짜 없음'}</span>
                          <Link href={salesConfirmHref(r.id)} className="sf-list-co">
                            {r.company || '(업체 없음)'}
                          </Link>
                          <span className="sf-list-meta">
                            {r.type} {r.count}대
                          </span>
                          {r.when === 'late' && <span className="sf-in-tag late">늦음</span>}
                          {r.when === 'nextTime' && <span className="sf-in-tag next">다음에 회수</span>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <ul>
                      {(list.refs ?? []).map((r, i) => (
                        <li key={`${r.id}-${r.how}-${i}`}>
                          <span className="sf-list-date">{r.deliveryDate ?? '납품일 없음'}</span>
                          <Link href={salesConfirmHref(r.id)} className="sf-list-co">
                            {r.company || '(업체 없음)'}
                          </Link>
                          <span className="sf-list-meta">
                            {r.type || '납품'} · {r.count}대 · {HOW_LABEL[r.how]}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {fix && (
                <GubunFixList
                  key={`${fix.category}/${fix.code}`}
                  items={items}
                  category={fix.category}
                  code={fix.code}
                  title={fix.title}
                  onClose={() => setFix(null)}
                />
              )}

              <p className="sf-note">
                목록 필터와 상관없이 전체 내부재고(상품화준비중 + 상품화완료) 기준이에요. 남음 = 내부재고 − 나갈 예정 − 예약(확인서에 이미 붙은 기기는 한 번만 셈).
              </p>
              {view.incomingReady && (
                <p className="sf-note">
                  들어올 예정 = 철수·교체로 회수하는데 아직 IT재고로 안 들어온 기기예요. 들어온 PC 는 오버홀대기(내부재고)로 잡히지만 바로 나갈 수 있는 상태는 아니고, 철수 날짜도 밀릴 수 있어요.
                </p>
              )}

              <details className="sf-more">
                <summary>
                  구분 못 함 {view.unsure.reduce((s, u) => s + u.count, 0)}대 · 숫자에 안 넣은 것 {view.excluded.length}가지
                  {view.incomingReady ? ` · 들어올 예정에 안 넣은 것 ${view.incomingExcluded.length}가지` : ''} · 맞춤 검사
                </summary>
                <div className="sf-more-body">
                  <div className="sf-more-h">구분 못 함 (영업 글만으로 구분을 하나로 못 정한 것)</div>
                  {view.unsure.length === 0 ? (
                    <div className="sf-empty">없어요.</div>
                  ) : (
                    <ul className="sf-plain">
                      {view.unsure.map((u, i) => (
                        <li key={`${u.category}-${u.label}-${i}`}>
                          {u.category} · {u.label} — {u.count}대 (후보 구분 남는 수 {u.free < 0 ? `모자람 ${-u.free}` : u.free})
                          {u.confirms.length > 0 && (
                            <button type="button" className="sf-num" onClick={() => setList({ title: `${u.label} 확인서`, refs: u.confirms })}>
                              확인서 보기
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="sf-more-h">숫자에 안 넣은 것</div>
                  {view.excluded.length === 0 ? (
                    <div className="sf-empty">없어요.</div>
                  ) : (
                    <ul className="sf-plain">
                      {view.excluded.map((e, i) => (
                        <li key={`${e.label}-${i}`}>
                          {e.label} — {e.count}
                          {e.unit ?? '건'}
                        </li>
                      ))}
                    </ul>
                  )}
                  {view.incomingReady && (
                    <>
                      <div className="sf-more-h">들어올 예정에 안 넣은 것</div>
                      {view.incomingExcluded.length === 0 ? (
                        <div className="sf-empty">없어요.</div>
                      ) : (
                        <ul className="sf-plain">
                          {view.incomingExcluded.map((e, i) => (
                            <li key={`${e.label}-${i}`}>
                              {e.label} — {e.count}
                              {e.unit}
                              {e.details && e.details.length > 0 && (
                                <details>
                                  <summary>자세히 {e.details.length}줄</summary>
                                  <ul className="sf-plain">
                                    {e.details.map((d, j) => (
                                      <li key={`${d}-${j}`}>{d}</li>
                                    ))}
                                  </ul>
                                </details>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                  <div className="sf-more-h">맞춤 검사</div>
                  <div className="sf-plain">{view.selfCheck || '검사할 배정 기기가 아직 없어요.'}</div>
                </div>
              </details>
            </>
          )}

          {load.s === 'ok' && !view && (
            <div className="ct-band warn sf-band">
              <span>계산 중 문제가 생겼어요. 위 [다시 받기]를 눌러 보세요.</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
