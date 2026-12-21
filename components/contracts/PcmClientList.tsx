'use client';

/**
 * 계약관리 › PC 유지보수 — 거래처 목록(읽기만). 2026-12-17 사용자 "PC유지보수 메뉴클릭시 2단계에서 열리지마 / 우선 PC유지보수 거래처를 나열해야지".
 * 값은 서버가 만든 overview(tab 'pcm' — works 임대리스트 품목 'PC유지보수' 줄을 거래처별로 묶음, lib/contracts/clients.ts buildContractsOverview) 그대로.
 * 이 화면은 아무것도 쓰지 않음(방문 기록·주기는 다음 단계). 대수 = 그 거래처의 works 'PC유지보수' 줄 수.
 */
import { useMemo, useState } from 'react';
import MobileFilterRows from '@/components/MobileFilterRows';
import type { ClientSummary, ContractsOverview } from '@/lib/contracts/types';
import './pcm.css';

type Filter = 'active' | 'ended' | 'all';

type Props = {
  overview: ContractsOverview;
  /** 목록을 다시 읽는 중(옛 목록을 그대로 보여 줌) */
  refreshing: boolean;
  /** 거래처 이름을 눌렀을 때(창 열기) */
  onOpen: (key: string) => void;
};

function kstToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** "마지막 점검 12-03 (18일 전)" / "점검 기록 없음" — 60일 넘으면 주황 */
function visitText(on: string | null, today: string): { text: string; cls: string } {
  if (!on) return { text: '점검 기록 없음', cls: ' none' };
  const ms = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${on}T00:00:00Z`);
  const days = Math.max(0, Math.round(ms / 86400000));
  return { text: `마지막 점검 ${on.slice(5)} (${days === 0 ? '오늘' : `${days}일 전`})`, cls: days > 60 ? ' late' : '' };
}

const SITE_SHOW = 3;

/** works 현장 칸이 '-' 같은 빈 표시면 뺌 */
function realSites(c: ClientSummary): string[] {
  return c.sites.map((x) => x.trim()).filter((x) => x && !/^[-–—.·\s]+$/.test(x));
}

function siteLine(c: ClientSummary): string {
  const sites = realSites(c);
  if (!sites.length) return '';
  const head = sites.slice(0, SITE_SHOW).join(' · ');
  return sites.length > SITE_SHOW ? `${head} 외 ${sites.length - SITE_SHOW}곳` : head;
}

function dateLine(c: ClientSummary): string {
  if (!c.firstContract) return '-';
  if (!c.lastContract || c.lastContract === c.firstContract) return c.firstContract;
  return `${c.firstContract} ~ ${c.lastContract}`;
}

export default function PcmClientList({ overview, refreshing, onOpen }: Props) {
  const today = useMemo(() => kstToday(), []);
  const [filter, setFilter] = useState<Filter>('active');
  const [search, setSearch] = useState('');
  const clients = overview.clients;

  const counts = useMemo(() => {
    const active = clients.filter((c) => c.state !== 'ended');
    return {
      active: active.length,
      ended: clients.length - active.length,
      all: clients.length,
      activeUnits: active.reduce((n, c) => n + c.activeLines, 0),
    };
  }, [clients]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return clients
      .filter((c) => {
        if (filter === 'active' && c.state === 'ended') return false;
        if (filter === 'ended' && c.state !== 'ended') return false;
        if (term && !`${c.name} ${c.worksName} ${c.sites.join(' ')} ${c.searchText}`.toLowerCase().includes(term)) return false;
        return true;
      })
      .sort((a, b) => Number(a.state === 'ended') - Number(b.state === 'ended') || a.name.localeCompare(b.name, 'ko'));
  }, [clients, filter, search]);

  const chips: { key: Filter; label: string }[] = [
    { key: 'active', label: '유지보수 중' },
    { key: 'ended', label: '계약 종료' },
    { key: 'all', label: '전체' },
  ];
  const visibleUnits = visible.reduce((n, c) => n + c.activeLines, 0);

  return (
    <>
      {overview.source !== 'works' && (
        <div className="ct-band warn">
          <span>주소는 임대리스트(works)를 읽을 때만 보여요.</span>
        </div>
      )}
      {overview.visitsMissing && (
        <div className="ct-band warn">
          <span>점검 기록은 SQL 70번을 실행한 뒤에 쓸 수 있어요.</span>
        </div>
      )}
      {overview.visitsError && (
        <div className="ct-band bad">
          <span>점검 기록을 못 읽었어요 — 아래 "점검 기록 없음"은 틀릴 수 있어요. 🔄 다시 읽어 주세요.</span>
        </div>
      )}
      <div className="panel ct-listbar">
        <MobileFilterRows>
          <div className="filter-row">
            <div className="chip-group">
              {chips.map((ch) => (
                <button
                  key={ch.key}
                  type="button"
                  // 처음 보기(유지보수 중)는 핸드폰 '필터 n개 적용' 에 안 세게 chip-on
                  className={filter === ch.key ? (ch.key === 'active' ? 'chip chip-on' : 'chip active') : 'chip'}
                  aria-pressed={filter === ch.key}
                  onClick={() => setFilter(ch.key)}
                >
                  {ch.label} {counts[ch.key]}
                </button>
              ))}
            </div>
          </div>
        </MobileFilterRows>
        <div className="search-row ct-search">
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="거래처 · 주소 · 현장 · 자산번호 검색" />
        </div>
        <div className="ct-count">
          {visible.length}곳 · 유지보수 {visibleUnits}대 보임
          {filter !== 'active' ? ` (유지보수 중 ${counts.active}곳 · ${counts.activeUnits}대)` : ''}
          {refreshing ? ' · 다시 읽는 중…' : ''}
        </div>
      </div>

      <table className={`m-cards ct-client-table${refreshing ? ' ct-refreshing' : ''}`}>
        <thead>
          <tr>
            <th data-m="title" data-label="거래처">
              거래처
            </th>
            <th data-m="badge" data-label="상태">
              상태
            </th>
            <th data-m="inline" data-label="유지보수">
              유지보수
            </th>
            <th data-m="sub" data-label="계약일">
              계약일(처음 ~ 마지막)
            </th>
            <th data-m="sub" data-label="점검">
              점검
            </th>
            <th data-m="hide">담당</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((c) => {
            const ended = c.state === 'ended';
            const sites = siteLine(c);
            return (
              <tr key={c.key}>
                <td>
                  <button type="button" className="pcm-name-btn" onClick={() => onOpen(c.key)}>
                    {c.name}
                  </button>
                  {c.addresses.length > 0 && (
                    <div className="pcm-addr" title={c.addresses.join('\n')}>
                      📍 {c.addresses[0]}
                      {c.addressCount > 1 ? ` 외 ${c.addressCount - 1}곳` : ''}
                    </div>
                  )}
                  {sites && <div className="ct-muted">{sites}</div>}
                  {c.notice && <div className="ct-warn">⚠ {c.notice}</div>}
                </td>
                <td>
                  <span className={`badge ${ended ? 'badge-미정' : 'badge-상품화완료'}`}>{ended ? '계약 종료' : '유지보수 중'}</span>
                </td>
                <td>
                  {c.activeLines}대
                  {c.endedLines > 0 && <span className="ct-muted"> · 끝난 {c.endedLines}대</span>}
                </td>
                <td>{dateLine(c)}</td>
                <td>
                  {(() => {
                    const v = visitText(c.lastVisitOn, today);
                    return <span className={`pcm-visit-line${v.cls}`}>{v.text}</span>;
                  })()}
                </td>
                <td>{[c.salesOwner && `영업 ${c.salesOwner}`, c.itOwner && `전산 ${c.itOwner}`].filter(Boolean).join(' · ') || '-'}</td>
              </tr>
            );
          })}
          {visible.length === 0 && (
            <tr>
              <td colSpan={6}className="empty-state">
                {clients.length === 0 ? (
                  <>
                    <div>🛠️</div>
                    {overview.source === 'none'
                      ? '거래처 목록을 못 읽었어요. 위의 [다시 읽기]를 눌러 보세요.'
                      : 'works 임대리스트에서 품목이 PC유지보수인 거래처를 찾지 못했어요.'}
                  </>
                ) : (
                  <>
                    <div>🔍</div>조건에 맞는 거래처가 없어요.
                  </>
                )}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="ct-muted" style={{ margin: '10px 2px 0' }}>
        works 임대리스트에서 품목이 <b>PC유지보수</b>인 줄을 거래처별로 묶었어요. 거래처 이름을 누르면 기기·주소를 보고 점검 날짜를 기록할 수 있어요.
      </div>
    </>
  );
}
