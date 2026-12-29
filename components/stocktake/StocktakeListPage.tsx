'use client';

import { useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  STOCKTAKE_HISTORY_MAX,
  STOCKTAKE_LOCATION_MAX,
  formatDateTabLabel,
  formatKstDateTime,
  remainingShelves,
  shelfKeyOf,
  toKstDateKey,
  type StocktakeListRow,
} from '@/lib/stocktake';
import { addStaffNameIfNew } from '@/app/actions';
import { deleteStocktakeSession, readMissingAssetForEdit, relocateMissingAsset, startStocktake } from '@/app/stocktake/actions';
import { LocationsNotice } from './LocationsNotice';
import { actionFailureMessage, useStocktakeLocations } from './useStocktakeLocations';
import { useOverlayClose } from '@/lib/useOverlayClose';

const STARTED_BY_KEY = 'firstoa_stocktake_started_by';
const CUSTOM_OPTION = '__custom__';
/** 날짜 칩은 최근 며칠만 펼쳐 두고 나머지는 "지난 날짜" 아래 달별로 접음(조사가 매일이라 칩이 끝없이 늘어남 — 2026-12-01 사용자 요청) */
const RECENT_DATE_TABS = 7;

/** 'YYYY-MM' → "11월"(올해) / "2025년 11월"(다른 해) */
function monthLabel(monthKey: string, thisYear: string): string {
  const [y, m] = monthKey.split('-');
  return y === thisYear ? `${Number(m)}월` : `${y}년 ${Number(m)}월`;
}

export default function StocktakeListPage({
  sessions,
  staffNames,
}: {
  /** 목록 줄(확인 현황·미확인 자산만) — 조사 결과 전체는 안 옴(lib/stocktake.ts buildStocktakeListRows) */
  sessions: StocktakeListRow[];
  staffNames: string[];
}) {
  // 선반 위치는 IT재고 시트에서 — page 가 아니라 화면이 한 번 읽음(useStocktakeLocations 설명)
  const locs = useStocktakeLocations(true);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [location, setLocation] = useState('');
  const [startedBy, setStartedBy] = useState('');
  const [customMode, setCustomMode] = useState(false);
  /** 위치를 목록에서 안 고르고 직접 치는 중 — K·I 로 시작하는 자리는 목록에 아예 안 나옵니다(2026-12-21) */
  const [locCustom, setLocCustom] = useState(false);
  const [error, setError] = useState('');
  const todayKey = toKstDateKey(new Date().toISOString());
  const [dateFilter, setDateFilter] = useState<string | null>(() =>
    sessions.some((s) => toKstDateKey(s.startedAt) === todayKey) ? todayKey : null,
  );
  const [pending, startTransition] = useTransition();
  const [toast, setToast] = useState({ msg: '', show: false });
  const rememberedOnOpen = useRef(false);

  function showToast(msg: string) {
    setToast({ msg, show: true });
  }

  const dateTabs = useMemo(() => {
    const keys = Array.from(new Set(sessions.map((s) => toKstDateKey(s.startedAt))));
    return keys.sort((a, b) => b.localeCompare(a));
  }, [sessions]);
  const [showOlderDates, setShowOlderDates] = useState(false);
  const recentDateTabs = useMemo(() => dateTabs.slice(0, RECENT_DATE_TABS), [dateTabs]);
  const olderDateTabs = useMemo(() => dateTabs.slice(RECENT_DATE_TABS), [dateTabs]);
  // 접어 둔 날짜를 골랐으면(펼쳤다가 고르고 접음) 그 칩은 접혀 있어도 보이게 — 지금 무엇을 보고 있는지 안 사라지게
  const pickedOlderDate = dateFilter && olderDateTabs.includes(dateFilter) ? dateFilter : null;
  const olderByMonth = useMemo(() => {
    const groups: [string, string[]][] = [];
    for (const key of olderDateTabs) {
      const month = key.slice(0, 7);
      const last = groups[groups.length - 1];
      if (last && last[0] === month) last[1].push(key);
      else groups.push([month, [key]]);
    }
    return groups;
  }, [olderDateTabs]);

  // 오늘 이미 "완료"된 선반은 새 조사 시작 드롭다운에서 빼서, 끝난 곳을 또 찾아 헤매지
  // 않게 합니다(같은 위치를 또 조사하고 싶으면 목록에서 그 세션을 열어 계속 쓰면 됨).
  // 선반 단위 — 옛 기록 "B1수리중"을 끝냈어도 B1 선반은 끝난 것으로(remainingShelves).
  const completedTodayLocations = useMemo(
    () =>
      sessions.filter((s) => s.status === '완료' && toKstDateKey(s.startedAt) === todayKey).map((s) => s.location),
    [sessions, todayKey],
  );
  const completedTodayShelfCount = useMemo(
    () => new Set(completedTodayLocations.map(shelfKeyOf)).size,
    [completedTodayLocations],
  );
  const availableLocations = useMemo(
    () => remainingShelves(locs.shelves, completedTodayLocations),
    [locs.shelves, completedTodayLocations],
  );

  const visibleSessions = dateFilter ? sessions.filter((s) => toKstDateKey(s.startedAt) === dateFilter) : sessions;

  // 선택된 날짜(기본: 오늘) 조사 세션들을 통틀어서 아직 "미확인"인 자산을 한눈에 모아 보여줍니다.
  // 완료된 세션/진행중인 세션 둘 다 포함 — "오늘 돌아본 곳 중 아직 못 찾은 게 뭐지?"에 바로 답하는 용도.
  const missingItems = useMemo(
    () =>
      visibleSessions.flatMap((s) =>
        s.missing.map((r) => ({ ...r, sessionId: s.id, location: s.location, originalLocation: r.location })),
      ),
    [visibleSessions],
  );

  /** shelf = "오늘 남은 선반"에서 누른 선반 — 위치가 채워진 채로 열려 [조사 시작]만 누르면 됨 */
  function openModal(shelf?: string) {
    if (shelf) {
      setLocation(shelf);
      setLocCustom(false);
      setError('');
    }
    if (!rememberedOnOpen.current) {
      rememberedOnOpen.current = true;
      try {
        const saved = localStorage.getItem(STARTED_BY_KEY);
        if (saved) {
          setStartedBy(saved);
          // 저장된 이름이 공용 목록에 아직 없으면(다른 기기에서 막 추가했거나 동기화 전)
          // 드롭다운에 안 보일 수 있어서 직접입력 모드로 보여줍니다.
          if (!staffNames.includes(saved)) setCustomMode(true);
        }
      } catch {
        // 프라이빗 모드 등으로 localStorage를 못 쓰면 그냥 빈 칸으로 둡니다.
      }
    }
    setOpen(true);
  }

  function handleStart() {
    if (!location.trim()) {
      setError('위치를 선택해주세요.');
      return;
    }
    setError('');
    startTransition(async () => {
      let result: Awaited<ReturnType<typeof startStocktake>>;
      try {
        result = await startStocktake(location, startedBy);
      } catch (err) {
        // 답을 못 받음(연결 끊김·배포 뒤 옛 화면) — 오류 화면 대신 창 안에 안내
        console.error('[stocktake] 조사 시작 요청 실패:', err);
        result = { ok: false, error: actionFailureMessage(err, '조사를 시작하지 못했어요') };
      }
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const trimmedName = startedBy.trim();
      try {
        localStorage.setItem(STARTED_BY_KEY, trimmedName);
      } catch {
        // 무시 — 다음에 또 직접 입력하면 됨
      }
      // 드롭다운에 없던 새 이름이면 공용 목록에 추가해서 다음부터 다른 사람 드롭다운에도 뜨게 함.
      if (trimmedName && !staffNames.includes(trimmedName)) {
        addStaffNameIfNew(trimmedName).catch(() => {});
      }
      router.push(`/stocktake/${result.id}`);
    });
  }

  function handleDelete(id: string, location: string) {
    if (!confirm(`"${location}" 조사 기록을 삭제할까요?`)) return;
    startTransition(async () => {
      try {
        const result = await deleteStocktakeSession(id);
        if (!result.ok) showToast(result.error);
      } catch (err) {
        console.error('[stocktake] 조사 기록 삭제 요청 실패:', err);
        showToast(actionFailureMessage(err, '삭제하지 못했어요'));
      }
    });
  }

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    setOpen(false);
  });

  return (
    <div className="app">
      <div className="topbar" style={{ marginBottom: '14px' }}>
        <div className="meta" style={{ fontSize: '12.5px', color: 'var(--ink-500)' }}>
          총 {sessions.length}건
        </div>
        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={() => openModal()}>
            ＋ 새 조사 시작
          </button>
        </div>
      </div>

      {dateTabs.length > 1 && (
        <div className="st-dates">
          <div className="chip-group">
            <button type="button" className={`chip${!dateFilter ? ' active' : ''}`} onClick={() => setDateFilter(null)}>
              전체
            </button>
            {recentDateTabs.map((key) => (
              <DateChip key={key} dateKey={key} active={dateFilter === key} onPick={setDateFilter} />
            ))}
            {!showOlderDates && pickedOlderDate && (
              <DateChip dateKey={pickedOlderDate} active onPick={setDateFilter} />
            )}
            {olderDateTabs.length > 0 && (
              <button
                type="button"
                className="chip st-dates-toggle"
                aria-expanded={showOlderDates}
                onClick={() => setShowOlderDates((v) => !v)}
              >
                {showOlderDates ? '▴ 지난 날짜 접기' : `▾ 지난 날짜 ${olderDateTabs.length}일`}
              </button>
            )}
          </div>
          {showOlderDates && olderByMonth.length > 0 && (
            <div className="st-dates-older">
              {olderByMonth.map(([month, keys]) => (
                <div key={month} className="st-dates-month">
                  <span className="st-dates-month-label">{monthLabel(month, todayKey.slice(0, 4))}</span>
                  <div className="chip-group">
                    {keys.map((key) => (
                      <DateChip key={key} dateKey={key} active={dateFilter === key} onPick={setDateFilter} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <LocationsNotice state={locs} />

      {availableLocations.length > 0 && (
        <div className="panel" style={{ marginBottom: '12px' }}>
          <div style={{ fontWeight: 700, marginBottom: '8px' }}>
            📍 오늘 남은 선반 위치 {availableLocations.length}곳
          </div>
          <div className="sub" style={{ marginBottom: '8px' }}>
            선반을 누르면 그 위치로 새 조사를 바로 시작할 수 있어요.
          </div>
          <div className="chip-group">
            {availableLocations.map((loc) => (
              <button
                key={loc}
                type="button"
                className="chip st-shelf-chip"
                title={`${loc} 조사 시작`}
                onClick={() => openModal(loc)}
              >
                {loc}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 미확인 자산 — 기본은 접어 두고 숫자만(2026-12-02 사용자: "다 보이는 게 아니라 펴서 볼 수 있게") */}
      {missingItems.length > 0 && (
        <details className="panel st-missing">
          <summary className="st-missing-summary">
            <span>
              ⚠️ {dateFilter ? formatDateTabLabel(dateFilter) : '전체 기간'} 미확인 자산 {missingItems.length}건
            </span>
            <span className="st-missing-hint" aria-hidden="true" />
          </summary>
          <div className="st-missing-list">
            {missingItems.map((item) => (
              <MissingAssetRow
                key={`${item.sessionId}-${item.assetId}`}
                item={item}
                locations={locs.names}
                onOpenSession={() => router.push(`/stocktake/${item.sessionId}`)}
                onToast={showToast}
              />
            ))}
          </div>
        </details>
      )}

      <div className="panel" style={{ paddingTop: '6px' }}>
        {/* 핸드폰에선 카드(m-cards) — data-m 은 components/MobileTableCards.tsx 참고 */}
        <table className="m-cards">
          <thead>
            <tr>
              <th className="hide-mobile" data-m="hide">순번</th>
              <th data-m="title">위치</th>
              <th data-m="badge">상태</th>
              <th data-m="full">담당자·시작일시</th>
              <th data-m="full">확인 현황</th>
              <th data-m="actions" />
            </tr>
          </thead>
          <tbody>
            {visibleSessions.map((s) => {
              const sum = s.summary;
              return (
                <tr key={s.id}>
                  <td className="hide-mobile">{s.seq}</td>
                  <td>{s.location}</td>
                  <td>
                    <span className={`badge badge-${s.status === '완료' ? '상품화완료' : '상품화준비중'}`}>
                      {s.status}
                    </span>
                  </td>
                  <td style={{ fontSize: '12px' }}>
                    <div>{s.startedBy || '-'}</div>
                    <div style={{ color: 'var(--ink-400)' }}>{formatKstDateTime(s.startedAt)}</div>
                  </td>
                  <td style={{ fontSize: '12px' }}>
                    확인 {sum.confirmed} / 전체 {sum.total}
                    {sum.unexpected > 0 && <span style={{ color: 'var(--red-600)' }}> · 목록외 {sum.unexpected}</span>}
                  </td>
                  <td>
                    <div className="row-actions">
                      <button type="button" className="btn btn-ghost" onClick={() => router.push(`/stocktake/${s.id}`)}>
                        열기
                      </button>
                      <button
                        type="button"
                        className="icon-btn danger"
                        title="삭제"
                        disabled={pending}
                        onClick={() => handleDelete(s.id, s.location)}
                      >
                        🗑
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {visibleSessions.length === 0 && (
              <tr>
                <td colSpan={6} className="empty-state">
                  <div>📋</div>
                  {sessions.length === 0 ? '아직 조사 기록이 없어요.' : '이 날짜엔 조사 기록이 없어요.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className={`modal-overlay${open ? ' open' : ''}`} {...overlay}>
        <div className="modal" style={{ width: '420px' }}>
          <h2>새 실재고 조사 시작</h2>
          <div className="sub">위치를 고르면 그 위치에 전산상 있어야 할 자산 목록으로 조사를 시작해요.</div>
          <div className="form-grid">
            <div className="form-field full">
              <label>위치 *</label>
              {locCustom ? (
                <input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="예: K1"
                  maxLength={STOCKTAKE_LOCATION_MAX}
                  autoFocus
                />
              ) : (
                <select
                  value={availableLocations.includes(location) ? location : ''}
                  onChange={(e) => {
                    if (e.target.value === CUSTOM_OPTION) {
                      setLocCustom(true);
                      setLocation('');
                    } else {
                      setLocation(e.target.value);
                    }
                  }}
                >
                  <option value="">위치 선택</option>
                  {availableLocations.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                  <option value={CUSTOM_OPTION}>➕ 직접 입력(K1 같은 자리)</option>
                </select>
              )}
              {locCustom && (
                <>
                  <div style={{ fontSize: '11px', color: 'var(--ink-400)', marginTop: '4px' }}>
                    목록에 없는 자리도 적을 수 있어요(K·I 로 시작하는 자리는 목록에 안 나와요).
                  </div>
                  <button
                    type="button"
                    className="chip"
                    style={{ marginTop: '4px', alignSelf: 'flex-start' }}
                    onClick={() => {
                      setLocCustom(false);
                      setLocation('');
                    }}
                  >
                    목록에서 선택
                  </button>
                </>
              )}
              {completedTodayShelfCount > 0 && (
                <div style={{ fontSize: '11px', color: 'var(--ink-400)', marginTop: '4px' }}>
                  오늘 완료된 위치 {completedTodayShelfCount}곳은 목록에서 뺐어요.
                </div>
              )}
              <LocationsNotice state={locs} compact />
            </div>
            <div className="form-field full">
              <label>담당자</label>
              {customMode || staffNames.length === 0 ? (
                <input value={startedBy} onChange={(e) => setStartedBy(e.target.value)} placeholder="이름 입력" />
              ) : (
                <select
                  value={staffNames.includes(startedBy) ? startedBy : ''}
                  onChange={(e) => {
                    if (e.target.value === CUSTOM_OPTION) {
                      setCustomMode(true);
                      setStartedBy('');
                    } else {
                      setStartedBy(e.target.value);
                    }
                  }}
                >
                  <option value="">담당자 선택</option>
                  {staffNames.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                  <option value={CUSTOM_OPTION}>➕ 새 이름 입력</option>
                </select>
              )}
              {customMode && staffNames.length > 0 && (
                <button
                  type="button"
                  className="chip"
                  style={{ marginTop: '4px', alignSelf: 'flex-start' }}
                  onClick={() => {
                    setCustomMode(false);
                    setStartedBy('');
                  }}
                >
                  목록에서 선택
                </button>
              )}
            </div>
          </div>
          {error && <div className="setup-alert" style={{ marginTop: '10px' }}>{error}</div>}
          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)} disabled={pending}>
              취소
            </button>
            <button type="button" className="btn btn-primary" onClick={handleStart} disabled={pending}>
              {pending ? '시작 중…' : location ? `${location} 조사 시작` : '조사 시작'}
            </button>
          </div>
        </div>
      </div>

      <div className={`toast${toast.show ? ' show' : ''}`}>
        <span>{toast.msg}</span>
        <button type="button" className="toast-close" onClick={() => setToast((t) => ({ ...t, show: false }))} aria-label="닫기">
          ×
        </button>
      </div>
    </div>
  );
}

/** 날짜 칩 하나 — 다시 누르면 고른 날짜 풀림(전체) */
function DateChip({
  dateKey,
  active,
  onPick,
}: {
  dateKey: string;
  active: boolean;
  onPick: (key: string | null) => void;
}) {
  return (
    <button type="button" className={`chip${active ? ' active' : ''}`} onClick={() => onPick(active ? null : dateKey)}>
      {formatDateTabLabel(dateKey)}
    </button>
  );
}

type MissingItem = {
  assetId: string;
  category: string;
  model: string;
  brand: string;
  sessionId: string;
  /** 조사한 선반(조사 기록의 위치) */
  location: string;
  /** 전산상 원래 위치 이름(2026-11-27 이후 시작한 조사만) — 선반과 다르면 같이 보여 줌 */
  originalLocation?: string;
};

function MissingAssetRow({
  item,
  locations,
  onOpenSession,
  onToast,
}: {
  item: MissingItem;
  /** 시트에 있는 위치 이름 그대로 — 사람이 고른 이름으로만 시트에 씀 */
  locations: string[];
  onOpenSession: () => void;
  onToast: (msg: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [newLocation, setNewLocation] = useState('');
  /** 위치를 목록에서 안 고르고 직접 치는 중 — K·I 로 시작하는 자리는 목록에 아예 안 나옵니다(2026-12-21) */
  const [locCustom, setLocCustom] = useState(false);
  /** 기기 비고 — 창을 열 때 지금 값을 한 번 읽어 채웁니다. null 이면 아직 못 읽음(그땐 비고를 안 건드립니다) */
  const [history, setHistory] = useState<string | null>(null);
  const [historyBase, setHistoryBase] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  /** ✎ 를 누를 때만 그 기기의 지금 위치·비고를 한 번 읽습니다(목록을 그릴 때는 안 읽음). */
  async function handleOpen() {
    setEditing(true);
    setNewLocation('');
    setLocCustom(false);
    setHistory(null);
    setHistoryBase('');
    setLoading(true);
    try {
      const got = await readMissingAssetForEdit(item.assetId);
      if (got.ok) {
        setHistory(got.history);
        setHistoryBase(got.history);
      } else {
        onToast(got.error);
      }
    } catch (err) {
      console.error('[stocktake] 기기 정보 읽기 실패:', err);
      onToast(actionFailureMessage(err, '그 기기의 지금 값을 못 읽었어요 — 위치만 고칠 수 있어요'));
    }
    setLoading(false);
  }

  async function handleSave() {
    if (!newLocation.trim()) {
      onToast('위치를 적어 주세요.');
      return;
    }
    setSaving(true);
    // 비고는 읽어 온 뒤 사람이 바꿨을 때만 보냅니다 — 못 읽었으면(null) 아예 안 건드립니다.
    const sendHistory = history !== null && history !== historyBase ? history : undefined;
    let result: Awaited<ReturnType<typeof relocateMissingAsset>>;
    try {
      result = await relocateMissingAsset(item.sessionId, item.assetId, newLocation, sendHistory);
    } catch (err) {
      console.error('[stocktake] 위치 수정 요청 실패:', err);
      result = { ok: false, error: actionFailureMessage(err, '고치지 못했어요(반영됐을 수도 있으니 새로 고친 뒤 확인해 주세요)') };
    }
    setSaving(false);
    if (!result.ok) {
      onToast(result.error);
      return;
    }
    const noteTail = result.historyChanged ? ' · 비고도 고쳤어요' : '';
    onToast(
      (result.moved === false
        ? `${item.assetId} — 제자리에서 찾은 것으로 기록했어요(위치 "${newLocation}" 그대로).`
        : `${item.assetId} 위치를 "${newLocation}"(으)로 수정했어요.`) + noteTail,
    );
    setEditing(false);
  }

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: editing ? 'flex-start' : 'center',
        gap: '8px',
        padding: '6px 8px',
        borderBottom: '1px solid var(--ink-100)',
        fontSize: '12.5px',
      }}
    >
      <button
        type="button"
        onClick={onOpenSession}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-700)', textAlign: 'left', flex: 1 }}
      >
        <b>{item.location}</b>
        {item.originalLocation && item.originalLocation !== item.location && (
          <span style={{ color: 'var(--ink-400)' }}> (위치 이름 {item.originalLocation})</span>
        )}{' '}
        · <span className="asset-id">{item.assetId}</span> · {item.category} {item.brand} {item.model}
      </button>
      {editing ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: '1 1 260px', minWidth: 0 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
            {locCustom ? (
              <input
                value={newLocation}
                onChange={(e) => setNewLocation(e.target.value)}
                placeholder="예: K1"
                maxLength={STOCKTAKE_LOCATION_MAX}
                autoFocus
                style={{ fontSize: '12px', flex: '1 1 120px', minWidth: 0 }}
              />
            ) : (
              <select
                value={locations.includes(newLocation) ? newLocation : ''}
                onChange={(e) => {
                  if (e.target.value === CUSTOM_OPTION) {
                    setLocCustom(true);
                    setNewLocation('');
                  } else {
                    setNewLocation(e.target.value);
                  }
                }}
                style={{ fontSize: '12px', flex: '1 1 120px', minWidth: 0 }}
              >
                <option value="">새 위치 선택</option>
                {locations.map((l) => (
                  <option key={l} value={l}>
                    {l}
                    {l === item.originalLocation ? ' (조사 때 위치)' : ''}
                  </option>
                ))}
                <option value={CUSTOM_OPTION}>➕ 직접 입력(K1 같은 자리)</option>
              </select>
            )}
            {locCustom && (
              <button
                type="button"
                className="chip"
                disabled={saving}
                onClick={() => {
                  setLocCustom(false);
                  setNewLocation('');
                }}
              >
                목록에서
              </button>
            )}
            <button type="button" className="chip" disabled={saving} onClick={handleSave}>
              {saving ? '저장 중…' : '저장'}
            </button>
            <button type="button" className="chip" disabled={saving} onClick={() => setEditing(false)}>
              취소
            </button>
          </div>
          <label style={{ fontSize: '11px', color: 'var(--ink-400)' }}>
            비고(기기에 적히는 글) — 날짜로 시작하는 토막(25.12.21 …)은 출고 기록으로 읽혀요
            {loading ? (
              <div style={{ marginTop: '2px' }}>지금 값을 읽는 중…</div>
            ) : history === null ? (
              <div style={{ marginTop: '2px' }}>지금 값을 못 읽어서 비고는 그대로 둬요(위치만 고칠 수 있어요).</div>
            ) : (
              <textarea
                value={history}
                onChange={(e) => setHistory(e.target.value)}
                rows={2}
                maxLength={STOCKTAKE_HISTORY_MAX}
                style={{ width: '100%', fontSize: '12px', marginTop: '2px' }}
              />
            )}
          </label>
        </div>
      ) : (
        <button type="button" className="chip" onClick={handleOpen}>
          ✎ 고치기
        </button>
      )}
    </div>
  );
}
