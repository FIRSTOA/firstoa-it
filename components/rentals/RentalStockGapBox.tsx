'use client';

import { useEffect, useMemo, useState } from 'react';
import { checkRentalStockGap, registerRentalGapAssets } from '@/app/rentals/stockGapActions';
import { inventoryCreateToDb } from '@/lib/inventory/config';
import type { RentalGapRead } from '@/lib/inventory/rentalGapSource';
import {
  GAP_CATEGORIES,
  GAP_ISSUE_LABEL,
  GAP_LIST_PER_CATEGORY,
  GAP_REGISTER_STATUS_LABEL,
  registerBatchMax,
  registerCooldownSec,
  registerRestMs,
  canRegisterCategory,
  REGISTER_CATEGORY_TEXT,
  REGISTER_CONFIRM_TEXT,
  registerDoneKeys,
  REGISTER_REMARK,
  type GapCategory,
  type GapElsewhere,
  type GapReceivingRow,
  type GapRegisterRow,
  type GapRentalLine,
  type RentalGapRegisterOk,
  type RentalGapResult,
} from '@/lib/inventory/rentalGapRules';
import { useOverlayClose } from '@/lib/useOverlayClose';

/**
 * 한도·쉼·쿨다운은 **지금 길**(앱 DB ↔ 구글시트)에 따라 달라집니다 — 값은 rentalGapRules 한 곳이 고르고
 * 서버(rentalGapRegister)도 같은 함수를 봅니다. 스위치를 시트로 되돌리면 저절로 예전 값으로 돌아갑니다.
 */
const BATCH_MAX = registerBatchMax();
const REST_MS = registerRestMs();
const COOLDOWN_SEC = registerCooldownSec();
import './rentalGap.css';

const n = (v: number) => v.toLocaleString('ko-KR');

function readAtText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
  return `${parts} 기준`;
}

type Pick = { selected: Set<string>; onToggle: (key: string) => void; disabled: boolean };

function LineTable({
  lines,
  filter,
  pick,
}: {
  lines: GapRentalLine[];
  filter: GapCategory | '';
  pick?: Pick;
}) {
  const shown = filter ? lines.filter((l) => l.category === filter) : lines;
  if (shown.length === 0) return <div className="rg-none">해당하는 기기가 없어요.</div>;
  return (
    <div className="rg-table-wrap">
      <table className="rg-table m-cards">
        <thead>
          <tr>
            {pick && <th data-m="check" className="rg-check" aria-label="고르기" />}
            <th data-m="title">자산번호</th>
            <th data-m="badge">품목</th>
            <th data-m="inline">거래처</th>
            <th data-m="inline">순번</th>
            <th data-m="sub">모델</th>
            <th data-m="sub">S/N</th>
            <th data-m="sub">납품일</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((l, i) => (
            <tr key={`${l.assetId}-${l.seq}-${i}`}>
              {pick && (
                <td className="rg-check">
                  <input
                    type="checkbox"
                    aria-label={`${l.assetId} 고르기`}
                    disabled={pick.disabled || !l.key}
                    checked={!!l.key && pick.selected.has(l.key)}
                    onChange={() => l.key && pick.onToggle(l.key)}
                  />
                </td>
              )}
              <td>{l.assetId || '-'}</td>
              <td>{l.category || '-'}</td>
              <td>{l.name || '-'}</td>
              <td>{l.seq || '-'}</td>
              <td>{l.model || '-'}</td>
              <td>{l.serial || '-'}</td>
              <td>{l.delivery || '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ElsewhereTable({ rows, filter }: { rows: GapElsewhere[]; filter: GapCategory | '' }) {
  const shown = filter ? rows.filter((r) => r.line.category === filter) : rows;
  if (shown.length === 0) return <div className="rg-none">해당하는 기기가 없어요.</div>;
  return (
    <div className="rg-table-wrap">
      <table className="rg-table m-cards">
        <thead>
          <tr>
            <th data-m="title">자산번호</th>
            <th data-m="badge">품목</th>
            <th data-m="inline">거래처</th>
            <th data-m="inline">순번</th>
            <th data-m="sub">모델</th>
            <th data-m="full">IT재고 위치</th>
            <th data-m="sub">IT재고 상태</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={`${r.line.assetId}-${i}`}>
              <td>{r.line.assetId || '-'}</td>
              <td>{r.line.category || '-'}</td>
              <td>{r.line.name || '-'}</td>
              <td>{r.line.seq || '-'}</td>
              <td>{r.line.model || '-'}</td>
              <td>{r.location || '-'}</td>
              <td>{r.status || '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReceivingTable({ rows }: { rows: GapReceivingRow[] }) {
  return (
    <div className="rg-table-wrap">
      <table className="rg-table m-cards">
        <thead>
          <tr>
            <th data-m="inline">순번</th>
            <th data-m="title">자산번호</th>
            <th data-m="badge">품목</th>
            <th data-m="sub">모델</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.seq}</td>
              <td>{r.assetId || '-'}</td>
              <td>{r.category || '-'}</td>
              <td>{r.model || '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** ③ W-F1 — 앱 DB 길일 때의 한도 글(시트가 아니라 앱) */
const QUOTA_DB_TEXT = '사용량이 많아 멈췄어요 — 1분쯤 뒤 [🔁 못 한 것만 다시] 를 눌러 주세요.';

const STOP_NOTE: Record<'batch' | 'quota' | 'time', { cls: string; text: string }> = {
  quota: {
    cls: 'rg-band-amber',
    text: '시트가 바빠요 — 1분쯤 뒤 [🔁 못 한 것만 다시] 를 눌러 주세요.',
  },
  time: {
    cls: 'rg-band-amber',
    text: '시간이 다 돼서 멈췄어요 — 남은 기기는 [🔁 못 한 것만 다시] 로 이어서 만들어요.',
  },
  batch: {
    cls: 'rg-band-amber',
    text: `한 번에 ${BATCH_MAX}대까지만 만들어요 — 넘친 기기는 '남음' 이에요. [🔁 못 한 것만 다시] 로 이어서 만들어요.`,
  },
};

function statusClass(r: GapRegisterRow): string {
  if (r.status === 'created') return 'is-ok';
  if (r.status === 'failed') return 'is-bad';
  if (r.status === 'unknown') return 'is-warn';
  return 'is-gray';
}

function RegisterResult({
  res,
  toDb,
  retryCount,
  canRetry,
  onRetry,
  retryHint,
}: {
  res: RentalGapRegisterOk;
  /** ③ W-F1 — 이번 등록을 **앱 DB 에** 했나(= 시트가 아님). 안내에서 어디를 보라고 할지가 달라짐 */
  toDb: boolean;
  retryCount: number;
  canRetry: boolean;
  onRetry: () => void;
  retryHint: string;
}) {
  const [copied, setCopied] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(res.createdIds.join('\n'));
      setCopied('복사했어요');
    } catch {
      setCopied('복사가 안 돼요 — 아래 번호를 직접 선택해 주세요');
    }
  }
  const c = res.counts;
  return (
    <div className="rg-result rg-pc-only">
      <div className="rg-result-sum">
        <strong>이번에 만든 {n(c.created)}대</strong>
        {res.createdIds.length > 0 && (
          <button type="button" className="btn btn-ghost" onClick={copy}>
            📋 만든 번호 복사
          </button>
        )}
        {copied && <span className="rg-time">{copied}</span>}
      </div>
      <div className="rg-note">
        ⏭ 이미 있음 {n(c.exists)} · ⚠ 안 만들어짐 {n(c.failed)} · ❓ 모름 {n(c.unknown)} · 남음 {n(c.left)}
      </div>
      {res.stopped && (
        <div className={`rg-band ${STOP_NOTE[res.stopped].cls}`}>
          {res.stopped === 'quota' && toDb ? QUOTA_DB_TEXT : STOP_NOTE[res.stopped].text}
        </div>
      )}
      {c.unknown > 0 && (
        <div className="rg-band rg-band-amber">
          {toDb ? (
            <>
              ❓ 모름은 줄이 만들어졌는지 확실하지 않다는 뜻이에요. <strong>IT재고 목록에서 그 번호가 있는지 봐 주세요.</strong>{' '}
              있으면 그대로 두고, 없으면 그때 다시 만들어 주세요(바로 다시 누르면 두 줄이 될 수 있어요).
            </>
          ) : (
            <>
              ❓ 모름은 시트에 줄이 만들어졌는지 확실하지 않다는 뜻이에요. <strong>IT재고 시트를 열어 그 번호가 있는지 봐 주세요.</strong>{' '}
              있으면 그대로 두고, 없으면 그때 다시 만들어 주세요(바로 다시 누르면 두 줄이 될 수 있어요).
            </>
          )}
        </div>
      )}
      {res.warnings.length > 0 && (
        <details className="rg-details">
          <summary>알아 둘 것 {n(res.warnings.length)}건</summary>
          <ul className="rg-warn-list">
            {res.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="rg-table-wrap">
        <table className="rg-table">
          <thead>
            <tr>
              <th>결과</th>
              <th>자산번호</th>
              <th>거래처</th>
              <th>줄 번호 · 이유</th>
            </tr>
          </thead>
          <tbody>
            {res.rows.map((r, i) => (
              <tr key={`${r.key}-${i}`} className={`rg-res-row ${statusClass(r)}`}>
                <td>{GAP_REGISTER_STATUS_LABEL[r.status]}</td>
                <td>{r.assetId || r.key}</td>
                <td>{r.name || '-'}</td>
                <td>
                  {r.status === 'created' && r.rowNumber ? `${n(r.rowNumber)}번째 줄` : ''}
                  {r.message}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {retryCount > 0 && (
        <div className="rg-actions">
          <button type="button" className="btn" disabled={!canRetry} onClick={onRetry}>
            🔁 못 한 것만 다시 ({n(retryCount)}대)
          </button>
          {retryHint && <span className="rg-busy">{retryHint}</span>}
        </div>
      )}
      <div className="rg-note">숫자를 맞추려면 위의 <strong>🔄 다시 점검</strong> 을 눌러 새로 점검해 주세요.</div>
    </div>
  );
}

export default function RentalStockGapBox() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState<RentalGapRead | null>(null);
  const [filter, setFilter] = useState<GapCategory | ''>('');

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmKeys, setConfirmKeys] = useState<string[] | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [registering, setRegistering] = useState(false);
  const [regRes, setRegRes] = useState<RentalGapRegisterOk | null>(null);
  const [regError, setRegError] = useState('');
  const [coolUntil, setCoolUntil] = useState(0);
  const [now, setNow] = useState(0);
  // 등록이 끝난 기기 — 화면에서만 목록에서 뺌(🔄 다시 점검 하면 비움). 서버 숫자 카드는 그대로예요.
  const [doneKeys, setDoneKeys] = useState<Set<string>>(new Set());

  // 쿨다운 초읽기 — 이 상자를 접어도 상태는 그대로(컴포넌트가 살아 있는 동안)
  useEffect(() => {
    if (coolUntil <= 0) return;
    setNow(Date.now());
    const t = setInterval(() => {
      const cur = Date.now();
      setNow(cur);
      if (cur >= coolUntil) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [coolUntil]);
  const coolLeft = coolUntil > now ? Math.ceil((coolUntil - now) / 1000) : 0;

  function changeFilter(c: GapCategory | '') {
    setFilter(c);
    setSelected(new Set());
    // 지난 등록 결과도 닫음 — 남겨 두면 [🔁 못 한 것만 다시] 가 **다른 품목** 열쇠를 담은 채로 보임
    // (서버는 품목을 works 로 다시 정해 잘못 만들지는 않지만, 지금 보는 품목과 다른 기기가 같이 가서 놀람)
    setRegRes(null);
    setRegError('');
  }

  function toggleKey(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function doRegister(keys: string[]) {
    if (registering) return;
    setRegistering(true);
    setRegError('');
    try {
      const r = await registerRentalGapAssets({ keys, confirm: confirmText });
      if (r.ok) {
        setRegRes(r);
        setDoneKeys((prev) => {
          const next = new Set(prev);
          for (const k of registerDoneKeys(r.rows)) next.add(k);
          return next;
        });
        setSelected(new Set());
        setConfirmKeys(null);
        setConfirmText('');
        startCooldown();
      } else {
        setRegError(r.message);
      }
    } catch {
      setConfirmKeys(null);
      setConfirmText('');
      setRegError(
        inventoryCreateToDb(filter)
          ? '등록 결과를 못 받았어요. 줄이 만들어졌는지 IT재고 목록에서 먼저 확인해 주세요.'
          : '등록 결과를 못 받았어요. 시트에 줄이 만들어졌는지 IT재고 시트에서 먼저 확인해 주세요.',
      );
      startCooldown();
    } finally {
      setRegistering(false);
    }
  }

  function startCooldown() {
    setCoolUntil(Date.now() + COOLDOWN_SEC * 1000);
    setNow(Date.now());
  }

  async function run() {
    if (busy || registering) return;
    setBusy(true);
    try {
      setDoneKeys(new Set());
      setRead(await checkRentalStockGap());
    } catch {
      setRead({ ok: false, code: 'client', message: '점검을 못 했어요. 잠시 뒤 다시 눌러 주세요.' });
    } finally {
      setBusy(false);
    }
  }

  const result: RentalGapResult | null = read && read.ok ? read.result : null;
  const issueTotal = useMemo(() => (result ? result.issues.reduce((s, g) => s + g.lines.length, 0) : 0), [result]);
  const unsureTotal = result ? result.unsureByCategory.reduce((s, g) => s + g.n, 0) : 0;
  const missingTotal = result ? GAP_CATEGORIES.reduce((s, c) => s + result.missingByCategory[c], 0) : 0;

  // 등록은 **한 번에 한 품목씩** — 품목 칩을 골랐고 그 품목이 등록할 수 있는 품목일 때만(전체 칩에서는 안내만)
  const canRegister = canRegisterCategory(filter);
  // 방금 등록이 끝난 기기는 목록에서 바로 뺌 — 안 그러면 다음 100대를 고를 수가 없어요
  const shownLines = useMemo(
    () => (result ? result.missing.filter((l) => !(l.key && doneKeys.has(l.key))) : []),
    [result, doneKeys],
  );
  const hiddenDone = result ? result.missing.length - shownLines.length : 0;
  const shownKeys = useMemo(
    () =>
      canRegisterCategory(filter) ? shownLines.filter((l) => l.category === filter && l.key).map((l) => l.key) : [],
    [shownLines, filter],
  );
  const selCount = selected.size;
  const tooMany = selCount > BATCH_MAX;
  const retryKeys = regRes
    ? regRes.rows.filter((r) => r.status === 'failed' || r.status === 'unknown' || r.status === 'left').map((r) => r.key)
    : [];
  const locked = busy || registering;
  const confirmOk = confirmText.trim() === REGISTER_CONFIRM_TEXT;

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!registering) {
      setConfirmKeys(null);
    }
  });

  return (
    <div className="panel rg-box">
      <button type="button" className="rg-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="rg-caret">{open ? '▾' : '▸'}</span>
        <span className="rg-head-text">
          <strong>📦 IT재고에 없는 임대중 기기</strong>
          <small>
            임대리스트에 임대 중인데 IT재고에 줄이 없는 기기를 세어 봐요 — 점검은 보기만 하고 아무것도 바꾸지 않아요
          </small>
        </span>
      </button>

      {open && (
        <div className="rg-body">
          <div className="rg-actions">
            <button type="button" className="btn btn-primary" disabled={locked} onClick={run}>
              {result || (read && !read.ok) ? '🔄 다시 점검' : '점검하기'}
            </button>
            {busy && <span className="rg-busy">임대리스트와 IT재고를 읽고 있어요 — 20초쯤 걸려요</span>}
            {result && !busy && <span className="rg-time">{readAtText(result.readAt)}</span>}
          </div>

          {read && !read.ok && !busy && <div className="rg-band rg-band-red">{read.message}</div>}

          {result && (
            <>
              {result.failedTabs.length > 0 && (
                <div className="rg-band rg-band-amber">
                  IT재고 {result.failedTabs.join('·')} 탭을 못 읽었어요 — 그 품목은 &apos;없음&apos;인지 알 수 없어서 숫자에서
                  뺐어요({n(unsureTotal)}대). 1분쯤 뒤 다시 점검해 주세요.
                </div>
              )}

              <div className="rg-cards">
                {GAP_CATEGORIES.map((c) => (
                  <div key={c} className={`rg-card${result.missingByCategory[c] > 0 ? ' is-hot' : ''}`}>
                    <div className="rg-card-l">{c}</div>
                    <div className="rg-card-n">{n(result.missingByCategory[c])}</div>
                  </div>
                ))}
                <div className={`rg-card${issueTotal > 0 ? ' is-warn' : ''}`}>
                  <div className="rg-card-l">확인 필요</div>
                  <div className="rg-card-n">{n(issueTotal)}</div>
                </div>
              </div>
              <div className="rg-sub">임대 중인 IT 기기 {n(result.rentedTotal)}대 가운데</div>

              <div className="chip-group rg-chips">
                {(['', ...GAP_CATEGORIES] as const).map((c) => (
                  <button
                    type="button"
                    key={c || 'all'}
                    className={`chip${filter === c ? ' active' : ''}`}
                    disabled={registering}
                    onClick={() => changeFilter(c)}
                  >
                    {c || '전체'}
                  </button>
                ))}
              </div>

              {result.missing.length > 0 && !canRegister && (
                <div className="rg-note rg-pc-only">등록은 한 번에 한 품목씩이에요 — 위에서 {REGISTER_CATEGORY_TEXT} 가운데 하나를 눌러 주세요.</div>
              )}
              {result.missing.length > 0 && (
                <div className="rg-note rg-mobile-note">등록은 PC 에서 해 주세요.</div>
              )}
              {canRegister && shownKeys.length > 0 && (
                <div className="rg-pick-bar rg-pc-only">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={locked}
                    onClick={() => setSelected(new Set(shownKeys.slice(0, BATCH_MAX)))}
                  >
                    전체 선택 (앞 {BATCH_MAX}대까지)
                  </button>
                  <button type="button" className="btn btn-ghost" disabled={locked || selCount === 0} onClick={() => setSelected(new Set())}>
                    선택 해제
                  </button>
                  <span className="rg-pick-n">{n(selCount)}대 골랐어요</span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={locked || selCount === 0 || tooMany || coolLeft > 0}
                    onClick={() => {
                      setConfirmText('');
                      setRegError('');
                      setConfirmKeys(Array.from(selected));
                    }}
                  >
                    선택한 {n(selCount)}대 {filter} IT재고에 등록
                  </button>
                </div>
              )}
              {canRegister && tooMany && <div className="rg-band rg-band-amber rg-pc-only">한 번에 {BATCH_MAX}대까지예요. 몇 대를 빼 주세요.</div>}
              {coolLeft > 0 && (
                <div className="rg-note rg-pc-only">{inventoryCreateToDb(filter) ? '잠깐 쉬는 중이에요' : '시트를 쉬게 하는 중이에요'} — {coolLeft}초 뒤에 다시 등록할 수 있어요.</div>
              )}
              {registering && (
                <div className="rg-band rg-band-amber rg-pc-only">
                  만드는 중…{' '}
                  {REST_MS > 0 ? `한 대에 ${(REST_MS / 1000).toFixed(1)}초씩 쉬어요(${BATCH_MAX}대면 ${Math.round((BATCH_MAX * REST_MS) / 1000)}초쯤).` : `${BATCH_MAX}대면 20초쯤 걸려요.`}{' '}
                  <strong>창을 닫거나 새로 고침하지 마세요.</strong>
                </div>
              )}
              {regError && <div className="rg-band rg-band-red rg-pc-only">{regError}</div>}
              {shownLines.length === 0 ? (
                <div className="rg-none">
                  {hiddenDone > 0
                    ? `보여 줄 기기를 다 등록했어요 — 위의 🔄 다시 점검 을 누르면 다음 기기가 나와요.`
                    : 'IT재고에 줄이 없는 임대중 기기는 없어요.'}
                </div>
              ) : (
                <LineTable
                  lines={shownLines}
                  filter={filter}
                  pick={canRegister ? { selected, onToggle: toggleKey, disabled: locked } : undefined}
                />
              )}
              {regRes && (
                <RegisterResult
                  res={regRes}
                  toDb={inventoryCreateToDb(filter)}
                  retryCount={retryKeys.length}
                  canRetry={!locked && coolLeft === 0}
                  retryHint={coolLeft > 0 ? `${coolLeft}초 뒤에 누를 수 있어요` : ''}
                  onRetry={() => {
                    setConfirmText('');
                    setRegError('');
                    setConfirmKeys(retryKeys.slice(0, BATCH_MAX));
                  }}
                />
              )}
              {hiddenDone > 0 && (
                <div className="rg-note">
                  방금 등록을 마친 <strong>{n(hiddenDone)}대</strong> 는 목록에서 뺐어요(화면에서만) — 위 <strong>숫자 카드</strong> 와
                  남은 기기는 <strong>🔄 다시 점검</strong> 을 눌러야 새로 세어져요.
                </div>
              )}
              {missingTotal > result.missing.length && (
                <div className="rg-note">
                  목록은 품목마다 {n(GAP_LIST_PER_CATEGORY)}줄까지만 보여 줘요 — {BATCH_MAX}대씩 등록하고 <strong>🔄 다시 점검</strong> 을
                  누르면 다음 기기가 나와요.
                </div>
              )}

              {result.elsewhere.length > 0 && (
                <details className="rg-details">
                  <summary>임대리스트는 임대중이라는데 IT재고는 창고에 있다고 된 기기 {n(result.elsewhere.length)}대</summary>
                  <div className="rg-note">
                    {result.elsewhereByLocation.map((g) => `${g.location} ${n(g.n)}`).join(' · ')}
                  </div>
                  <div className="rg-note">
                    <strong>이번에는 바꾸지 않아요</strong> — 회수해 왔는데 임대리스트를 안 고쳤거나, 나갔는데 IT재고 위치를 안 바꿨거나 둘 중 하나예요. 한 대씩 사람이 봐야 해요.
                  </div>
                  <ElsewhereTable rows={result.elsewhere} filter={filter} />
                </details>
              )}

              {result.issues.length > 0 && (
                <details className="rg-details">
                  <summary>등록 대상이 못 되는 줄 {n(issueTotal)}줄</summary>
                  <div className="rg-note">임대리스트(works) 쪽을 사람이 고쳐야 해요.</div>
                  {result.issues.map((g) => (
                    <div key={g.kind} className="rg-issue">
                      <div className="rg-issue-t">
                        {GAP_ISSUE_LABEL[g.kind]} <span>{n(g.lines.length)}줄</span>
                      </div>
                      <LineTable lines={g.lines} filter={filter} />
                    </div>
                  ))}
                </details>
              )}

              {result.receiving.failed && <div className="rg-gray">입고 대장은 못 읽었어요.</div>}
              {result.receiving.n > 0 && (
                <>
                  <div className="rg-band rg-band-amber">
                    입고 대장에 &apos;입고완료&apos; 인데 IT재고에 줄이 없는 건이 {n(result.receiving.n)}건 있어요 — 그 줄을 &apos;입고대기&apos; 로
                    되돌린 뒤 [입고완료 처리] 를 다시 눌러 주세요.
                  </div>
                  <details className="rg-details">
                    <summary>입고 대장 건 목록 {n(result.receiving.rows.length)}건</summary>
                    <ReceivingTable rows={result.receiving.rows} />
                  </details>
                </>
              )}

              {result.statusCounts.length > 0 && (
                <details className="rg-details">
                  <summary>임대여부 글자별 줄 수</summary>
                  <div className="chip-group rg-status">
                    {result.statusCounts.map((s) => (
                      <span key={s.text} className="rg-pill">
                        {s.text} {n(s.n)}
                      </span>
                    ))}
                  </div>
                </details>
              )}
            </>
          )}

          <div className="rg-foot">
            점검은 <strong>세어 보기만</strong> 해요. 등록은 <strong>한 번에 한 품목씩</strong>({REGISTER_CATEGORY_TEXT}),
            한 번에 {BATCH_MAX}대까지, PC 에서만 할 수 있어요.
          </div>
        </div>
      )}

      {confirmKeys && (
        <div className="modal-overlay open rg-pc-only" {...overlay}>
          <div className="modal" style={{ width: '520px', maxWidth: '95%' }}>
            <h2>{n(confirmKeys.length)}대를 IT재고에 등록할까요?</h2>
            <div className="rg-confirm-text">
              <p>
                <strong>되돌리기가 없어요.</strong>
              </p>
              <p>
                {n(confirmKeys.length)}대에 IT재고 새 줄을 만들고 위치를 <code>임대중</code> 으로 적어요(임대 중 그대로예요).
                비고에는 <code>{REGISTER_REMARK} · 업체명</code> 을 적어요 — 어느 업체에 나가 있는지 알 수 있게요(업체명이
                없으면 <code>{REGISTER_REMARK}</code> 만).
              </p>
              <p>잘못 만든 줄은 IT 재고 리스트에서 한 줄씩 지워야 해요.</p>
              <label className="rg-confirm-label">
                계속하려면 <strong>{REGISTER_CONFIRM_TEXT}</strong> 을(를) 아래에 직접 쳐 주세요
                <input
                  type="text"
                  className="rg-confirm-input"
                  value={confirmText}
                  disabled={registering}
                  autoComplete="off"
                  onChange={(e) => setConfirmText(e.target.value)}
                />
              </label>
              {registering && (
                <div className="rg-band rg-band-amber">
                  만드는 중… 한 대에 1.2초씩 쉬어요. <strong>창을 닫지 말고 기다려 주세요.</strong>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-ghost" disabled={registering} onClick={() => setConfirmKeys(null)}>
                취소
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={registering || !confirmOk || confirmKeys.length === 0 || confirmKeys.length > BATCH_MAX}
                onClick={() => doRegister(confirmKeys)}
              >
                {registering ? '만드는 중…' : `${n(confirmKeys.length)}대 등록`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
