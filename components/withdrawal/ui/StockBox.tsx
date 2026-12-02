'use client';

import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import type { WithdrawalStockIssue, WithdrawalStockPreviewRow, WithdrawalStockView, WithdrawalUnit } from '@/lib/withdrawal/types';

/** 결과가 안 온 기기를 "끊김"으로 보는 시간(설계 S14) — 실행이 시작된 뒤 */
const DROPPED_AFTER_MS = 5 * 60_000;

const unitText = (u: Pick<WithdrawalUnit, 'category' | 'assetId' | 'serial'>) => `${u.category} ${u.assetId || u.serial || '번호 없음'}`;

// ─────────────────────────────────────────────────────────────────────────────
// 보내기 전 미리 보기(📦 IT재고 미리 보기 결과) — 새 보고 화면
// ─────────────────────────────────────────────────────────────────────────────

const PREVIEW_ICON: Record<WithdrawalStockPreviewRow['result'], string> = {
  will_apply: '✅',
  no_change: '✅',
  skipped: '⏸',
  not_found: '❓',
  no_asset_id: '⚠',
  conflict: '⚠',
  need_location: '📍',
  error: '⚠',
};

function previewFallback(r: WithdrawalStockPreviewRow): string {
  switch (r.result) {
    case 'will_apply':
      return `지금 ${r.currentLocation || '빈 칸'} → ${r.target} 로 바뀔 거예요`;
    case 'no_change':
      return `이미 ${r.target || '그 위치'} 라 그대로예요`;
    case 'skipped':
      return r.currentLocation ? `지금 위치 ${r.currentLocation} — 안 바꿀 거예요` : '안 바꿀 거예요';
    case 'not_found':
      return 'IT재고에 없어요 — 보낸 뒤 상세에서 입고 대장으로 넘길 수 있어요';
    case 'no_asset_id':
      return 'IT재고 줄에 자산번호가 비어 있어 못 넣어요';
    case 'conflict':
      return 'IT재고의 자산번호가 달라서 못 넣어요';
    case 'need_location':
      return '위치를 적어 주세요';
    default:
      return 'IT재고를 읽지 못했어요';
  }
}

/**
 * `📦 IT재고 미리 보기` 결과 줄들 — 보여 주기만. rows[].index 는 미리 보기를 부를 때 넘긴 기기 목록의 순서(labels 와 같은 순서).
 * stale = 누른 뒤 기기·위치 칸이 바뀜 → "다시 눌러 주세요".
 */
export function StockPreviewRows({ labels, rows, failedTabs, stale }: { labels: string[]; rows: WithdrawalStockPreviewRow[]; failedTabs: number; stale: boolean }) {
  return (
    <div className={`wd-stock-prows${stale ? ' stale' : ''}`} role="status">
      {stale && <div className="wd-match-note">기기나 위치를 바꿨어요 — 아래는 바꾸기 전 결과예요. 📦 IT재고 미리 보기를 다시 눌러 주세요.</div>}
      {failedTabs > 0 && <div className="wd-match-warn">⚠ IT재고 탭 {failedTabs}곳을 못 읽었어요 — 그 탭의 기기는 결과가 정확하지 않을 수 있어요.</div>}
      <ul className="wd-stock-plist">
        {rows.map((r) => (
          <li key={`${r.index}-${r.assetId}`} className={`wd-stock-prow ${r.result}`}>
            <span className="wd-stock-ico" aria-hidden="true">
              {PREVIEW_ICON[r.result]}
            </span>
            <b className="wd-stock-who">{labels[r.index] ?? `${r.index + 1}번째 기기`}</b>
            <span className="wd-stock-text">{r.message || previewFallback(r)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 상세 "📦 IT재고 반영" 상자
// ─────────────────────────────────────────────────────────────────────────────

type UnitState =
  | { kind: 'not_wanted' }
  | { kind: 'applied' }
  | { kind: 'pending' }
  | { kind: 'dropped' }
  | { kind: 'issue'; issue: WithdrawalStockIssue };

/**
 * 상세 "📦 IT재고 반영" — 기기마다 결과 한 줄 + `🔁 재고 다시 넣기`. 보여 주기만(서버 호출은 부모 WithdrawalDetail).
 *
 * props
 * - units / stock : 보고의 기기 · 지금 재고 결과(WithdrawalStockView — 부모가 getWithdrawalStock 으로 갱신)
 * - enabled       : false 면 "곧 켜져요" 안내만(위치는 이미 저장돼 있음 — 켜진 뒤 🔁 로 넣음)
 * - watching      : 부모가 방금 보낸·🔁 뒤 90초 동안 3초마다 읽는 중
 * - busy          : 다른 서버 일 하는 중(단추 꺼짐)
 * - sentAt/createdAt : 실행 시작 시각이 없을 때 "끊김" 계산의 기준
 * - locations     : 모니터 위치 칸의 제안 목록
 * - onRetry(locations?) : 🔁 / `넣기`(위치 필요 기기 — 기기 열쇠 → 위치)
 * - onHandoff(unitKey)  : 📦 입고 대장으로 넘기기
 */
export default function StockBox({
  units,
  stock,
  enabled,
  watching,
  busy,
  sentAt,
  createdAt,
  locations,
  onRetry,
  onHandoff,
}: {
  units: WithdrawalUnit[];
  stock: WithdrawalStockView;
  enabled: boolean;
  watching: boolean;
  busy: boolean;
  sentAt: string | null;
  createdAt: string;
  locations: readonly string[];
  onRetry: (locations?: Record<string, string>) => void;
  onHandoff: (unitKey: string) => void;
}) {
  const listId = useId();
  const [locDraft, setLocDraft] = useState<Record<string, string>>({});
  const [now, setNow] = useState(() => Date.now());

  const applied = new Set(stock.applied);
  const wanted = units.filter((u) => u.stock.want);
  const refMs = Date.parse(stock.startedAt ?? sentAt ?? createdAt);
  const cut = Number.isFinite(refMs) && now - refMs > DROPPED_AFTER_MS;

  const stateOf = (u: WithdrawalUnit): UnitState => {
    if (!u.stock.want) return { kind: 'not_wanted' };
    if (applied.has(u.key)) return { kind: 'applied' };
    const issue = stock.issues[u.key];
    if (issue) return { kind: 'issue', issue };
    return cut ? { kind: 'dropped' } : { kind: 'pending' };
  };
  const states = units.map((u) => [u, stateOf(u)] as const);
  const appliedCount = wanted.filter((u) => applied.has(u.key)).length;
  const hasPending = states.some(([, st]) => st.kind === 'pending');
  const hasDropped = states.some(([, st]) => st.kind === 'dropped');
  const notDone = wanted.length - appliedCount;

  // 시계만 갱신(서버·DB 를 부르지 않음) — "끊김" 판정용. 결과가 새로 오면 바로 다시 계산
  useEffect(() => {
    setNow(Date.now());
  }, [stock]);
  useEffect(() => {
    if (!hasPending) return;
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, [hasPending]);

  // 실행 중(결과 기다리는 기기가 있고 5분 안) = 🔁 꺼짐 — 두 번 겹쳐 돌지 않게(서버도 막음)
  const running = hasPending;
  const canRetry = enabled && notDone > 0;

  if (!enabled) {
    return (
      <section className="panel wd-sec wd-stock-box" aria-label="IT재고 반영">
        <h3 className="wd-sec-title">📦 IT재고 반영</h3>
        <div className="wd-stock-note">IT재고 반영은 곧 켜져요. 지금은 IT재고를 바꾸지 않고, 고른 위치만 이 보고에 저장해 뒀어요.</div>
        <ul className="wd-stock-list">
          {units.map((u) => (
            <li key={u.key} className="wd-stock-item plan">
              <span className="wd-stock-ico" aria-hidden="true">
                📝
              </span>
              <div className="wd-stock-main">
                <b className="wd-stock-who">{unitText(u)}</b>
                <span className="wd-stock-text">{u.stock.want ? (u.stock.location ? `넣을 위치: ${u.stock.location}` : '넣을 위치: 상태에 맞게 정해져요') : '재고 안 바꿈'}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <section className="panel wd-sec wd-stock-box" aria-label="IT재고 반영">
      <h3 className="wd-sec-title">
        📦 IT재고 반영
        {wanted.length > 0 && (
          <span className={`wd-badge ${notDone === 0 ? 'tone-good' : hasDropped ? 'tone-warn' : 'tone-muted'}`} aria-live="polite">
            {appliedCount}/{wanted.length}
          </span>
        )}
        {watching && running && <span className="wd-stock-live">넣는 중…</span>}
      </h3>

      {wanted.length === 0 ? (
        <div className="wd-stock-note">이 보고의 기기는 모두 ‘재고 안 바꿈’으로 보냈어요.</div>
      ) : (
        <>
          <ul className="wd-stock-list">
            {states.map(([u, st]) => {
              const link = stock.receivingLinks[u.key];
              const assetForLink = (st.kind === 'issue' && st.issue.sheetAssetId) || u.assetId;
              return (
                <li key={u.key} className={`wd-stock-item ${st.kind === 'issue' ? `issue-${st.issue.reason}` : st.kind}`}>
                  {st.kind === 'applied' && (
                    <>
                      <span className="wd-stock-ico" aria-hidden="true">
                        ✅
                      </span>
                      <div className="wd-stock-main">
                        <b className="wd-stock-who">{unitText(u)}</b>
                        <span className="wd-stock-text">{u.stock.location ? `${u.stock.location}(으)로 넣음` : 'IT재고에 넣음'}</span>
                      </div>
                    </>
                  )}
                  {st.kind === 'not_wanted' && (
                    <>
                      <span className="wd-stock-ico" aria-hidden="true">
                        ➖
                      </span>
                      <div className="wd-stock-main">
                        <b className="wd-stock-who">{unitText(u)}</b>
                        <span className="wd-stock-text">재고 안 바꿈으로 보냈어요</span>
                      </div>
                    </>
                  )}
                  {st.kind === 'pending' && (
                    <>
                      <span className="wd-stock-ico" aria-hidden="true">
                        ⏳
                      </span>
                      <div className="wd-stock-main">
                        <b className="wd-stock-who">{unitText(u)}</b>
                        <span className="wd-stock-text">넣는 중이에요 — 몇 초에서 1분쯤 걸려요</span>
                      </div>
                    </>
                  )}
                  {st.kind === 'dropped' && (
                    <>
                      <span className="wd-stock-ico" aria-hidden="true">
                        ⚠
                      </span>
                      <div className="wd-stock-main">
                        <b className="wd-stock-who">{unitText(u)}</b>
                        <span className="wd-stock-text">끊김 — 결과가 안 왔어요. 🔁 재고 다시 넣기를 눌러 주세요</span>
                      </div>
                    </>
                  )}
                  {st.kind === 'issue' && st.issue.reason === 'skipped' && (
                    <>
                      <span className="wd-stock-ico" aria-hidden="true">
                        ⏸
                      </span>
                      <div className="wd-stock-main">
                        <b className="wd-stock-who">{unitText(u)}</b>
                        <span className="wd-stock-text">
                          {st.issue.currentLocation ? `지금 위치 ${st.issue.currentLocation} — 안 바꿈` : st.issue.message || '안 바꿈'}
                        </span>
                      </div>
                      {assetForLink && (
                        <div className="wd-stock-acts">
                          <a className="wd-link" href={`/?asset=${encodeURIComponent(assetForLink)}`} target="_blank" rel="noopener noreferrer">
                            IT 재고에서 보기 ↗
                          </a>
                        </div>
                      )}
                    </>
                  )}
                  {st.kind === 'issue' && st.issue.reason === 'not_found' && (
                    <>
                      <span className="wd-stock-ico" aria-hidden="true">
                        ❓
                      </span>
                      <div className="wd-stock-main">
                        <b className="wd-stock-who">{unitText(u)}</b>
                        <span className="wd-stock-text">{link ? 'IT재고에 없어서 입고 대장으로 넘겼어요' : st.issue.message || 'IT재고에 없음'}</span>
                      </div>
                      <div className="wd-stock-acts">
                        {link ? (
                          <Link className="wd-link" href="/receiving">
                            입고 대장 보기
                          </Link>
                        ) : (
                          <button type="button" className="btn btn-ghost wd-btn" onClick={() => onHandoff(u.key)} disabled={busy}>
                            📦 입고 대장으로 넘기기
                          </button>
                        )}
                      </div>
                    </>
                  )}
                  {st.kind === 'issue' && st.issue.reason === 'need_location' && (
                    <>
                      <span className="wd-stock-ico" aria-hidden="true">
                        📍
                      </span>
                      <div className="wd-stock-main">
                        <b className="wd-stock-who">{unitText(u)}</b>
                        <span className="wd-stock-text">위치 필요(모니터) — 선반 위치를 적고 넣어 주세요</span>
                      </div>
                      <div className="wd-stock-acts wd-stock-locform">
                        <input
                          className="wd-stock-loc-input"
                          value={locDraft[u.key] ?? ''}
                          list={`${listId}-locs`}
                          maxLength={30}
                          placeholder="예: A1"
                          aria-label={`${unitText(u)} IT재고 위치`}
                          autoCapitalize="characters"
                          autoCorrect="off"
                          autoComplete="off"
                          spellCheck={false}
                          disabled={busy || running}
                          onChange={(e) => setLocDraft((d) => ({ ...d, [u.key]: e.target.value }))}
                        />
                        <button
                          type="button"
                          className="btn btn-primary wd-btn"
                          onClick={() => onRetry({ [u.key]: (locDraft[u.key] ?? '').trim() })}
                          disabled={busy || running || !(locDraft[u.key] ?? '').trim()}
                        >
                          넣기
                        </button>
                      </div>
                    </>
                  )}
                  {st.kind === 'issue' && (st.issue.reason === 'no_asset_id' || st.issue.reason === 'conflict' || st.issue.reason === 'error') && (
                    <>
                      <span className="wd-stock-ico" aria-hidden="true">
                        ⚠
                      </span>
                      <div className="wd-stock-main">
                        <b className="wd-stock-who">{unitText(u)}</b>
                        <span className="wd-stock-text">못 씀 — {st.issue.message || '이유를 알 수 없어요'}</span>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          <datalist id={`${listId}-locs`}>
            {locations.map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
          {canRetry && (
            <div className="wd-stock-foot">
              <button type="button" className="btn btn-ghost wd-btn" onClick={() => onRetry()} disabled={busy || running}>
                🔁 재고 다시 넣기
              </button>
              <span className="wd-cf-hint">{running ? '넣는 중이라 잠깐 꺼 뒀어요.' : '카톡은 다시 안 가요. 아직 못 넣은 기기만 다시 시도해요.'}</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}
