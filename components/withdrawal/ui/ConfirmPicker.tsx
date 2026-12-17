'use client';

import Link from 'next/link';
import { useState } from 'react';
import { WITHDRAWAL_CONFIRM_MAX, WITHDRAWAL_TODO_PAST_DAYS } from '@/lib/withdrawal/config';
import { itLines } from '@/lib/withdrawal/confirmLines';
import { addDaysYmd, confirmWindow, earlierByLine } from '@/lib/withdrawal/confirmMatch';
import type { ReturnDone } from '@/lib/withdrawal/returnProgress';
import type { ConfirmLookupResult, ReturnConfirmView } from '@/lib/withdrawal/types';
import type { SpecCell } from '@/lib/withdrawal/specView';
import { ymdShort, ymdWithDow } from './cfFormat';
import SpecText from './SpecText';

const SPEC_LINES_MAX = 4;

/**
 * "어떤 회수인가요?"(설계 P8·P20·P21) — 날짜 칩 · 지역 칩 · 검색칸 · 확인서 카드 · `확인서 없이 쓰기`. 보여 주기만.
 * 날짜를 고르면 부모가 mode 'day', 검색칸에 글이 있으면 mode 'find' 로 찾고 그 결과를 result 로 넘김(글 입력 딜레이도 부모).
 *
 * props
 * - today          : 'YYYY-MM-DD'(한국 오늘) — 어제·오늘·내일 칩과 "다른 날" 범위(오늘 −60 ~ +30)
 * - date           : 고른 날짜('YYYY-MM-DD')
 * - onDateChange   : (date)
 * - region         : 고른 지역('' = 전체) / onRegionChange(region)  — 지역 칩은 result 의 확인서에서 뽑음
 * - query          : 검색칸 글 / onQueryChange(text)
 * - loading        : 찾는 중
 * - result         : ConfirmLookupResult | null (null = 아직 안 찾음)
 * - selectedIds    : 이미 고른 확인서 id(카드가 "고름"으로 바뀌고 눌러도 안 됨, 최대 WITHDRAWAL_CONFIRM_MAX)
 * - pickDisabled   : true 면 카드를 못 누름(블록 C SQL 전·보내는 중). 이유는 result.confirmColumnsMissing 띠가 말함
 * - refreshing     : `🔄 영업 확인서 다시 받기` 진행 중
 * - onPick(confirm, from): 카드를 눌러 확인서를 고름(영업에서 지운 확인서는 못 누름). from = 'open'(📌 묶음) | 'list'(날짜·찾기 목록)
 * - openResult?     : (2026-12-03) mode 'open' 결과 — 맨 위 "📌 아직 다 안 들어온 확인서 n장"(검색 글이 없을 때만, 날짜·60일 창과 상관없음).
 *                     null/none = 묶음 없음, error = 작은 주황 한 줄 + onOpenRetry. openLoading = 읽는 중
 * - todoOn / onTodoChange(on) / todoResult / todoLoading / onTodoRetry : (2026-12-18) `📝 보고 안 쓴 것` 칩 — 지난 10일 철수·교체 확인서 중 반출 보고를 한 번도
 *                     안 쓴 것(mode 'unreported', 오래된 날짜 먼저). 칩을 누를 때만 부모가 읽음. 날짜 칩·다른 날을 누르면 onTodoChange(false)
 * - onSkip()       : `확인서 없이 쓰기`
 * - onRetry()      : 에러일 때 `다시 찾기`
 * - onRefreshImport(): `🔄 영업 확인서 다시 받기`(부모가 POST /api/sales-confirms/import trigger 'page')
 * - skipLabel?     : 맨 아래 단추 글(기본 '확인서 없이 쓰기')
 * - specOf?         : (자산번호) → IT재고 간단 사양 칸(카드 IT 줄마다 `노트북 A0001 · I5/12/16/500/2/1660S` — 최대 4줄, 넘으면 외 n대)
 * - specUnread?     : 못 읽은 번호가 있음 → 주황 한 줄 + onSpecRetry(`🔄 사양 다시 읽기`)
 */
export default function ConfirmPicker({
  today,
  date,
  onDateChange,
  region,
  onRegionChange,
  query,
  onQueryChange,
  loading,
  result,
  selectedIds,
  pickDisabled = false,
  refreshing = false,
  onPick,
  onSkip,
  onRetry,
  onRefreshImport,
  skipLabel = '확인서 없이 쓰기',
  specOf,
  specUnread = false,
  onSpecRetry,
  openResult = null,
  openLoading = false,
  onOpenRetry,
  todoOn = false,
  onTodoChange,
  todoResult = null,
  todoLoading = false,
  onTodoRetry,
}: {
  today: string;
  date: string;
  onDateChange: (date: string) => void;
  region: string;
  onRegionChange: (region: string) => void;
  query: string;
  onQueryChange: (text: string) => void;
  loading: boolean;
  result: ConfirmLookupResult | null;
  selectedIds: string[];
  pickDisabled?: boolean;
  refreshing?: boolean;
  onPick: (c: ReturnConfirmView, from: 'open' | 'list' | 'todo') => void;
  onSkip: () => void;
  onRetry: () => void;
  onRefreshImport: () => void;
  skipLabel?: string;
  specOf?: (assetId: string) => SpecCell;
  specUnread?: boolean;
  onSpecRetry?: () => void;
  openResult?: ConfirmLookupResult | null;
  openLoading?: boolean;
  onOpenRetry?: () => void;
  todoOn?: boolean;
  onTodoChange?: (on: boolean) => void;
  todoResult?: ConfirmLookupResult | null;
  todoLoading?: boolean;
  onTodoRetry?: () => void;
}) {
  const yesterday = addDaysYmd(today, -1);
  const tomorrow = addDaysYmd(today, 1);
  const quick = [date === yesterday, date === today, date === tomorrow].some(Boolean);
  // 'YYYY-MM-DD' 두 날짜의 차(일) — 📅 n일 지남
  const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
  const [otherOpen, setOtherOpen] = useState(false);
  const otherOn = otherOpen || !quick;
  const win = confirmWindow(today);
  const searching = query.trim().length > 0;

  const found = result?.state === 'found' ? result : null;
  const regions = found ? [...new Set(found.confirms.map((c) => c.region).filter(Boolean))].sort() : [];
  const list = found ? found.confirms.filter((c) => !region || c.region === region) : [];
  const locks = found ? earlierByLine(found.confirms, found.earlier) : null;
  const fresh = result && result.state !== 'input' ? result.fresh : undefined;
  const full = selectedIds.length >= WITHDRAWAL_CONFIRM_MAX;

  // ── 반출 끝(R9 — 2026-12-03 끝 = IT 줄 전부 들어옴만): progress 가 없는 옛 응답이면 예전처럼 ──
  const progress: Record<string, ReturnDone> | null = found?.progress ?? null;
  const isDone = (id: string) => progress?.[id]?.state === 'done';
  // 날짜 보기에서만 끝난 확인서를 아래 접힌 줄로(찾기·번호 검색은 보통 자리 + 배지)
  const doneList = !searching && progress ? list.filter((c) => isDone(c.id)) : [];
  const mainList = doneList.length ? list.filter((c) => !isDone(c.id)) : list;

  // ── 📌 아직 다 안 들어온 확인서(2026-12-03 — mode 'open', 검색 글이 없을 때만 맨 위) ──
  const openFound = openResult?.state === 'found' ? openResult : null;
  const openLocks = openFound ? earlierByLine(openFound.confirms, openFound.earlier) : null;
  const openProgress: Record<string, ReturnDone> | null = openFound?.progress ?? null;
  // ── 📝 보고 안 쓴 확인서(2026-12-18 — mode 'unreported', 검색 글이 없고 칩이 켜졌을 때 날짜 목록 자리에) ──
  const showTodo = !searching && todoOn;
  const todoFound = todoResult?.state === 'found' ? todoResult : null;
  const todoLocks = todoFound ? earlierByLine(todoFound.confirms, todoFound.earlier) : null;
  const showOpen = !searching && (openLoading || !!openFound?.confirms.length || openResult?.state === 'error');

  const renderCard = (
    c: ReturnConfirmView,
    from: 'open' | 'list' | 'todo' = 'list',
    ctx: {
      locks: typeof locks;
      progress: Record<string, ReturnDone> | null;
      noLine: NonNullable<typeof found>['noLineReports'] | null;
    } = { locks, progress, noLine: found?.noLineReports ?? null },
  ) => {
    const it = itLines(c);
    const inCount = it.filter((l) => ctx.locks?.get(`${c.id}/${l.lineKey}`)?.locked).length;
    const picked = selectedIds.includes(c.id);
    const cancelled = c.workStatus === '취소';
    const dim = c.salesDeleted || cancelled;
    const blocked = pickDisabled || c.salesDeleted || picked || (full && !picked);
    const p = ctx.progress?.[c.id];
    const finished = p?.state === 'done';
    const specLines = specOf ? it.filter((l) => l.assetId) : [];
    const inner = (
      <>
        <span className="wd-cf-card-top">
          <b className="wd-cf-doc">{c.docNo || '확인서'}</b>
          <span className={`wd-badge ${c.type === '교체' ? 'tone-warn' : 'tone-cat'}`}>{c.type}</span>
          {c.region && <span className="wd-badge tone-region">{c.region}</span>}
          {c.lines.length === 0 && <span className="wd-badge tone-warn">회수 기기 안 적힘</span>}
          {picked && <span className="wd-badge tone-good">고름</span>}
        </span>
        <span className="wd-cf-card-co">{c.company || '(업체 없음)'}</span>
        <span className="wd-cf-card-meta">
          {c.date && <span>{ymdShort(c.date)}</span>}
          {c.lines.length > 0 && <span>IT {it.length}대</span>}
          {from === 'todo' && c.date && daysBetween(c.date, today) > 0 && <span className="wd-cf-miss-k">📅 {daysBetween(c.date, today)}일 지남</span>}
          {p ? (
            <>
              <span className={finished ? 'wd-cf-done-k' : 'wd-cf-in-k'}>
                {finished ? `📥 반출 끝 ${ymdShort(p.reportDate)}` : `📥 반출 ${p.done}/${p.total}`}
              </span>
              {!finished && p.missing > 0 && <span className="wd-cf-miss-k">미회수 {p.missing}</span>}
            </>
          ) : (
            !ctx.progress && inCount > 0 && <span className="wd-cf-in-k">이미 들어옴 {inCount}대</span>
          )}
          {c.otherLineCount > 0 && <span className="wd-cf-sub">복합기 등 {c.otherLineCount}</span>}
        </span>
        {specOf && specLines.length > 0 && (
          <span className="wd-cf-spec-list">
            {specLines.slice(0, SPEC_LINES_MAX).map((l) => (
              <span key={l.lineKey} className="wd-cf-spec-line">
                <span className="wd-cf-spec-k">{l.category || l.item || '기기'} {l.assetId}</span>
                <SpecText cell={specOf(l.assetId)} lineCategory={l.category} />
              </span>
            ))}
            {specLines.length > SPEC_LINES_MAX && <span className="wd-cf-spec-m">외 {specLines.length - SPEC_LINES_MAX}대</span>}
          </span>
        )}
        {ctx.noLine?.[c.id] && (
          <span className="wd-cf-card-flag info">
            이미 반출 보고 {ctx.noLine[c.id].reports}건에 들어 있어요{ctx.noLine[c.id].reportDate ? ` (${ymdShort(ctx.noLine[c.id].reportDate)})` : ''} — 같은 건을 또 쓰지 않게 확인해 주세요
          </span>
        )}
        {from === 'open' && p && <span className="wd-cf-sub">마지막 반출 보고 {ymdShort(p.reportDate)}</span>}
        {c.salesDeleted && (
          <span className="wd-cf-card-flag bad">
            영업에서 지운 확인서예요{from === 'open' ? ' — 남은 기기가 들어오면 확인서 없이 써 주세요' : ''}
          </span>
        )}
        {!c.salesDeleted && cancelled && <span className="wd-cf-card-flag">처리여부가 &lsquo;취소&rsquo;예요</span>}
        {c.headMatch === 'seq' && <span className="wd-cf-card-flag info">순번이 같아요</span>}
      </>
    );
    if (finished && p) {
      // 끝난 확인서 — 카드 전체가 단추가 아니라(안에 링크를 못 넣음) 위는 정보, 아래 두 동작
      return (
        <li key={c.id}>
          <div className={`wd-cf-card wd-cf-card-done${dim ? ' dim' : ''}${picked ? ' picked' : ''}`}>
            {inner}
            <span className="wd-cf-done-acts">
              <Link className="btn btn-ghost wd-btn wd-cf-done-view" href={`/withdrawal/${encodeURIComponent(p.reportId)}`}>
                보고 보기
              </Link>
              <button type="button" className="wd-link wd-cf-done-again" disabled={blocked} onClick={() => onPick(c, from)}>
                이 확인서로 다시 쓰기
              </button>
            </span>
          </div>
        </li>
      );
    }
    return (
      <li key={c.id}>
        <button type="button" className={`wd-cf-card${dim ? ' dim' : ''}${picked ? ' picked' : ''}`} disabled={blocked} onClick={() => onPick(c, from)}>
          {inner}
        </button>
      </li>
    );
  };

  const dateChip = (label: string, ymd: string) => (
    <button
      key={label}
      type="button"
      className={`chip${!searching && !todoOn && date === ymd && !otherOpen ? ' active' : ''}`}
      onClick={() => {
        onTodoChange?.(false);
        setOtherOpen(false);
        onDateChange(ymd);
      }}
    >
      {label}
      <small className="wd-cf-chip-sub">{ymdShort(ymd)}</small>
    </button>
  );

  return (
    <div className="wd-cf-picker">
      <div className="wd-cf-chips" role="group" aria-label="날짜">
        {dateChip('어제', yesterday)}
        {dateChip('오늘', today)}
        {dateChip('내일', tomorrow)}
        {onTodoChange && (
          <button type="button" className={`chip${!searching && todoOn ? ' active' : ''}`} onClick={() => onTodoChange(!todoOn)}>
            📝 보고 안 쓴 것
          </button>
        )}
        <button
          type="button"
          className={`chip${!searching && !todoOn && otherOn ? ' active' : ''}`}
          onClick={() => {
            onTodoChange?.(false);
            setOtherOpen(true);
          }}
        >
          다른 날
        </button>
        {otherOn && !todoOn && (
          <input
            type="date"
            className="wd-cf-date-input"
            value={date}
            min={win.from}
            max={win.to}
            aria-label="다른 날 고르기"
            onChange={(e) => e.target.value && onDateChange(e.target.value)}
          />
        )}
      </div>

      {regions.length > 1 && !showTodo && (
        <div className="wd-cf-chips" role="group" aria-label="지역">
          <button type="button" className={`chip${!region ? ' active' : ''}`} onClick={() => onRegionChange('')}>
            지역 전체
          </button>
          {regions.map((r) => (
            <button key={r} type="button" className={`chip${region === r ? ' active' : ''}`} onClick={() => onRegionChange(r)}>
              {r}
            </button>
          ))}
        </div>
      )}

      <input
        className="wd-cf-search"
        type="search"
        value={query}
        placeholder="업체 · 순번 · 자산번호 · S/N 으로 찾기"
        autoCapitalize="characters"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onQueryChange(e.target.value)}
      />

      {fresh?.stale && (
        <div className="wd-match-warn wd-cf-fresh" role="status">
          <span>⚠ {fresh.message ?? '영업 확인서를 최근에 못 받았어요 — 방금 만든 확인서는 안 보일 수 있어요.'}</span>
          <button type="button" className="btn btn-ghost wd-btn" onClick={onRefreshImport} disabled={refreshing}>
            {refreshing ? '받는 중…' : '🔄 영업 확인서 다시 받기'}
          </button>
        </div>
      )}
      {found?.confirmColumnsMissing && (
        <div className="wd-match-warn" role="status">
          ⚠ 표(SQL 블록 C)를 먼저 실행해야 확인서를 불러올 수 있어요. 지금은 &lsquo;확인서 없이 쓰기&rsquo;만 돼요.
        </div>
      )}
      {found?.earlierError && <div className="wd-match-warn">⚠ 이미 보고된 줄을 못 읽었어요. 목록의 &lsquo;이미 들어옴&rsquo; 숫자가 맞지 않을 수 있어요.</div>}

      {specUnread && onSpecRetry && (
        <div className="wd-cf-spec-warn" role="status">
          IT재고 사양을 다 못 읽었어요(보내기·체크는 그대로 돼요){' '}
          <button type="button" className="wd-link" onClick={onSpecRetry}>
            🔄 사양 다시 읽기
          </button>
        </div>
      )}

      {showOpen && (
        <section className="wd-cf-open" aria-label="아직 다 안 들어온 확인서">
          <div className="wd-cf-open-head">
            📌 아직 다 안 들어온 확인서{openFound ? ` ${openFound.confirms.length}장` : ''}
            <small>이미 보낸 반출 보고에서 &lsquo;안 들어옴&rsquo;으로 남은 기기가 있는 확인서예요 — 날짜와 상관없이 다 들어올 때까지 보여요.</small>
          </div>
          {openLoading && !openFound && <div className="wd-match-note wd-cf-loading">🔎 남은 확인서를 읽는 중…</div>}
          {!openLoading && openResult?.state === 'error' && (
            <div className="wd-match-warn" role="status">
              ⚠ 아직 다 안 들어온 확인서를 못 읽었어요(아래 날짜 목록·찾기는 그대로 돼요){' '}
              {onOpenRetry && (
                <button type="button" className="wd-link" onClick={onOpenRetry}>
                  🔁 다시 읽기
                </button>
              )}
            </div>
          )}
          {openFound?.earlierError && <div className="wd-match-warn">⚠ 이미 보고된 줄을 다 못 읽었어요. 숫자가 맞지 않을 수 있어요.</div>}
          {openFound && openFound.confirms.length > 0 && (
            <ul className="wd-cf-cards">{openFound.confirms.map((c) => renderCard(c, 'open', { locks: openLocks, progress: openProgress, noLine: openFound.noLineReports ?? null }))}</ul>
          )}
          {openFound?.omitted ? <div className="wd-match-note">남은 확인서가 많아 {openFound.omitted}장은 안 보여요 — 검색칸에 업체·순번으로 찾아 주세요.</div> : null}
        </section>
      )}

      {showTodo && (
        <section className="wd-cf-open" aria-label="반출 보고를 안 쓴 확인서">
          <div className="wd-cf-open-head">
            📝 아직 반출 보고를 안 쓴 확인서{todoFound ? ` ${todoFound.confirms.length}장` : ''}
            <small>
              지난 {WITHDRAWAL_TODO_PAST_DAYS}일 철수·교체 확인서 중 반출 보고를 한 번도 안 쓴 것이에요. 상대방(위탁사)이 가져갔거나 직송이면 안 써도 돼요.
            </small>
          </div>
          {todoLoading && !todoFound && <div className="wd-match-note wd-cf-loading">🔎 보고 안 쓴 확인서를 읽는 중…</div>}
          {!todoLoading && todoResult?.state === 'error' && (
            <div className="wd-match-warn" role="status">
              ⚠ 보고 안 쓴 확인서를 못 읽었어요(날짜 목록·찾기는 그대로 돼요){' '}
              {onTodoRetry && (
                <button type="button" className="wd-link" onClick={onTodoRetry}>
                  🔁 다시 읽기
                </button>
              )}
            </div>
          )}
          {!todoLoading && todoResult?.state === 'none' && <div className="wd-cf-empty">{todoResult.message}</div>}
          {!todoLoading && todoResult?.state === 'input' && <div className="wd-match-note">{todoResult.message}</div>}
          {todoFound?.earlierError && <div className="wd-match-warn">⚠ 이미 보고된 줄을 다 못 읽었어요. 이미 쓴 확인서가 섞여 보일 수 있어요.</div>}
          {todoFound && todoFound.confirms.length > 0 && (
            <ul className="wd-cf-cards">
              {todoFound.confirms.map((c) => renderCard(c, 'todo', { locks: todoLocks, progress: todoFound.progress ?? null, noLine: todoFound.noLineReports ?? null }))}
            </ul>
          )}
          {todoFound?.omitted ? <div className="wd-match-note">많아서 {todoFound.omitted}장은 안 보여요 — 검색칸에 업체·순번으로 찾아 주세요.</div> : null}
        </section>
      )}

      {!showTodo && loading && <div className="wd-match-note wd-cf-loading">🔎 영업 확인서를 찾는 중…</div>}

      {!showTodo && !loading && result?.state === 'error' && (
        <div className="wd-match bad" role="alert">
          <div>❌ 확인서를 못 읽었어요 — {result.error}</div>
          <div className="wd-match-sub">확인서가 없는 게 아니라 읽기에 실패한 거예요. 다시 찾거나 &lsquo;{skipLabel}&rsquo;로 쓸 수 있어요.</div>
          <button type="button" className="btn btn-ghost wd-btn" onClick={onRetry}>
            🔁 다시 찾기
          </button>
        </div>
      )}

      {!showTodo && !loading && result?.state === 'input' && <div className="wd-match-note">{result.message}</div>}

      {!showTodo && !loading && result?.state === 'none' && (
        <div className="wd-cf-empty">
          {result.message || (searching ? '이 글·번호가 든 철수·교체 확인서가 없어요.' : `${ymdWithDow(date)} 앞뒤 하루에 철수·교체 확인서가 없어요.`)}
          <small>영업 확인서 메뉴의 &lsquo;철수·이전·판매&rsquo;가 비어 있다면 영업 쪽 확인이 필요해요.</small>
        </div>
      )}

      {!showTodo && !loading && found && (
        <>
          <div className="wd-cf-listhead">
            {searching ? '찾은 확인서' : `${ymdWithDow(date)} 앞뒤 하루`} · {list.length}장
            {full && <span className="wd-cf-sub"> · 한 보고에 확인서는 {WITHDRAWAL_CONFIRM_MAX}장까지예요</span>}
          </div>
          {list.length === 0 ? (
            <div className="wd-cf-empty">이 지역에는 확인서가 없어요. 지역을 &lsquo;전체&rsquo;로 바꿔 보세요.</div>
          ) : (
            <>
              {mainList.length > 0 ? (
                <ul className="wd-cf-cards">{mainList.map((c) => renderCard(c))}</ul>
              ) : (
                <div className="wd-cf-empty">이 날 반출 보고가 남은 확인서가 없어요. 아래 &lsquo;반출 보고 끝&rsquo;을 열어 보세요.</div>
              )}
              {doneList.length > 0 && (
                <details className="wd-cf-done">
                  <summary className="wd-cf-done-sum">✅ 반출 보고 끝 {doneList.length}장</summary>
                  <ul className="wd-cf-cards wd-cf-done-list">{doneList.map((c) => renderCard(c))}</ul>
                </details>
              )}
            </>
          )}
        </>
      )}

      <button type="button" className="btn btn-ghost wd-btn wd-cf-skip" onClick={onSkip}>
        {skipLabel}
      </button>
    </div>
  );
}
