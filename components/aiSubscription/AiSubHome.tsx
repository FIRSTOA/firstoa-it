'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { DEFAULT_RECEIPT_FILTER, type AiSubTab, type ReceiptFilter } from './aiSubShared';
import Dashboard from './Dashboard';
import ImportPanel from './ImportPanel';
import ReceiptList from './ReceiptList';
import SettingsPanel from './SettingsPanel';
import { useAiSubscription } from './useAiSubscription';

const TABS: { v: AiSubTab; icon: string; long: string; short: string }[] = [
  { v: 'dash', icon: '📊', long: '대시보드', short: '요약' },
  { v: 'list', icon: '🧾', long: '영수증', short: '영수증' },
  { v: 'import', icon: '📥', long: '영수증 넣기', short: '넣기' },
  { v: 'settings', icon: '⚙️', long: '설정', short: '설정' },
];
const tabOf = (v: string | null): AiSubTab => TABS.find((t) => t.v === v)?.v ?? 'dash';

/**
 * AI 구독 결제 — 탭 넷 + 주소 `?tab=`(history 로 주소만 바꿈 — 서버를 다시 부르지 않음).
 * 읽기(useAiSubscription)는 여기서 한 번만, 네 탭이 같이 씀. 탭은 숨기기만 하고 지우지 않음 — 붙여 넣던 글·미리보기가 안 사라지게.
 */
export default function AiSubHome({ today, initialTab }: { today: string; initialTab: AiSubTab }) {
  const data = useAiSubscription(today);
  const [tab, setTab] = useState<AiSubTab>(initialTab);
  const [filter, setFilter] = useState<ReceiptFilter>(DEFAULT_RECEIPT_FILTER);
  const rootRef = useRef<HTMLDivElement>(null);

  // 왼쪽 메뉴를 다시 누르거나 뒤로 가기로 주소만 바뀐 때 탭을 맞춤
  const paramTab = useSearchParams().get('tab');
  useEffect(() => {
    setTab(tabOf(paramTab));
  }, [paramTab]);

  const changeTab = useCallback((t: AiSubTab) => {
    setTab(t);
    const url = new URL(window.location.href);
    if (t === 'dash') url.searchParams.delete('tab');
    else url.searchParams.set('tab', t);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);
  /** 화면 안 단추로 옮길 때 — 아래쪽에서 눌러도 새 탭의 맨 위부터 보이게 */
  const go = useCallback(
    (t: AiSubTab) => {
      changeTab(t);
      rootRef.current?.scrollIntoView({ block: 'start' });
    },
    [changeTab],
  );
  const goCheck = useCallback(() => {
    setFilter({ ...DEFAULT_RECEIPT_FILTER, view: 'check' });
    go('list');
  }, [go]);

  const { load, rows } = data;
  const ready = load === 'ready';
  const checkCount = useMemo(() => rows.filter((r) => r.state === 'check').length, [rows]);

  return (
    <div className="app ais" ref={rootRef}>
      <div className="ais-tabbar">
        <div className="xa-tabs" role="tablist" aria-label="AI 구독 결제 보기">
          {TABS.map((t) => (
            <button
              key={t.v}
              type="button"
              role="tab"
              id={`ais-tab-${t.v}`}
              aria-selected={tab === t.v}
              aria-controls={`ais-panel-${t.v}`}
              className={`xa-tab${tab === t.v ? ' active' : ''}`}
              onClick={() => changeTab(t.v)}
            >
              <span className="xa-tab-icon" aria-hidden="true">
                {t.icon}
              </span>
              <span className="xa-tab-long">{t.long}</span>
              <span className="xa-tab-short">{t.short}</span>
              {t.v === 'list' && checkCount > 0 ? (
                <span className="xa-tab-n ais-tab-check" title={`확인 필요 ${checkCount}건`}>
                  {checkCount}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-ghost ais-reload" disabled={data.refreshing} onClick={() => void data.reload()}>
          {data.refreshing ? '읽는 중…' : '🔄 다시 읽기'}
        </button>
      </div>

      {load === 'loading' ? (
        <div className="panel">
          <div className="page-loading" role="status">
            <span className="nav-spinner" aria-hidden="true" />
            영수증을 읽는 중이에요…
          </div>
        </div>
      ) : null}
      {load === 'no_table' ? (
        <div className="ct-band warn" role="alert">
          <span>
            <b>AI 구독 결제 표가 아직 없어요.</b> 순서표 <b>48번</b> SQL 을 먼저 실행한 뒤 [다시 읽기]를 눌러 주세요.
          </span>
        </div>
      ) : null}
      {load === 'login' ? (
        <div className="ct-band warn" role="alert">
          <span>{data.error || '로그인한 사람만 볼 수 있어요.'}</span>
          <a className="btn btn-primary ais-login" href={`/login?next=${encodeURIComponent('/ai-subscription')}`}>
            로그인하기
          </a>
        </div>
      ) : null}
      {load === 'error' || (ready && data.error) ? (
        <div className="ct-band bad" role="alert">
          <span>
            {data.error || '읽지 못했어요.'}
            {ready ? ' (아래는 마지막으로 읽은 숫자예요)' : ''}
          </span>
          <button type="button" className="btn btn-ghost" disabled={data.refreshing} onClick={() => void data.reload()}>
            다시 읽기
          </button>
        </div>
      ) : null}

      <div role="tabpanel" id="ais-panel-dash" aria-labelledby="ais-tab-dash" hidden={!ready || tab !== 'dash'}>
        {ready ? <Dashboard data={data} onImport={() => go('import')} onSettings={() => go('settings')} onCheck={goCheck} /> : null}
      </div>
      <div role="tabpanel" id="ais-panel-list" aria-labelledby="ais-tab-list" hidden={!ready || tab !== 'list'}>
        {ready ? <ReceiptList data={data} filter={filter} onFilter={setFilter} /> : null}
      </div>
      {/* 넣기 탭은 늘 그려 둠 — 다시 읽기에 실패해도(로그인 끊김 등) 붙여 넣은 글이 안 사라지게 */}
      <div role="tabpanel" id="ais-panel-import" aria-labelledby="ais-tab-import" hidden={!ready || tab !== 'import'}>
        <ImportPanel data={data} onDash={() => go('dash')} onCheck={goCheck} />
      </div>
      <div role="tabpanel" id="ais-panel-settings" aria-labelledby="ais-tab-settings" hidden={!ready || tab !== 'settings'}>
        {ready ? <SettingsPanel data={data} /> : null}
      </div>
    </div>
  );
}
