'use client';

import { useState, type ReactNode } from 'react';
import { confirmAiReportKakao, confirmAiWatchKakao, saveAutoBox } from '@/app/ai-subscription/autoActions';
import {
  AI_AUTO_WHY_TEXT,
  AI_BOX_ALIAS_MAX,
  AI_HOLD_REASON_TEXT,
  type AiAutoBoxView,
  type AiAutoRun,
  type AiAutoStatus,
  type AiAutoTone,
  type AiReportView,
  type AiWatchLine,
  type AiWatchView,
} from '@/lib/aiSubscription/autoTypes';
import { callAction, kstFull, mdText, typedBy } from './aiSubShared';

/** 못 본 칸인가 — 못 봤거나 밀린 날이 있음 */
const isMissed = (b: AiAutoBoxView) => b.done === false || b.late !== null || (b.why !== '' && b.done !== true);

function boxLine(b: AiAutoBoxView): { tone: 'good' | 'warn' | 'bad' | 'muted'; mark: string; text: string } {
  if (b.done === null && b.late === null) return { tone: 'muted', mark: '…', text: '아직 실행이 없어요' };
  if (!isMissed(b)) return { tone: 'good', mark: '✓', text: b.readTo ? `${mdText(b.readTo)}까지` : '다 봤어요' };
  // 이번에 시킨 날은 다 봤지만 밀린 날이 더 남음 — 다음 실행이 이어서 메우는 중이라 '못 봤어요'가 아님
  if (b.done === true && b.late) return { tone: 'warn', mark: '…', text: `밀린 날을 메우는 중 — ${mdText(b.late.from)}부터 남음` };
  const why = b.why ? AI_AUTO_WHY_TEXT[b.why] : '다 못 봤어요';
  const late = b.late ? ` — ${mdText(b.late.from)}부터 밀림` : '';
  return { tone: b.daysMissed !== null && b.daysMissed > 3 ? 'bad' : 'warn', mark: '✕', text: `${why}${late}` };
}

function BoxRow({ b, onChanged }: { b: AiAutoBoxView; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [alias, setAlias] = useState(b.alias);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const line = boxLine(b);

  async function run(input: { alias?: string; retired?: boolean }, doneText: string) {
    if (busy) return;
    setBusy(true);
    setNote(null);
    const r = await callAction(() => saveAutoBox({ box: b.box, expectedUpdatedAt: b.updatedAt, ...input }), '저장됐는지 알 수 없어요');
    setBusy(false);
    if (!r.ok) {
      setNote({ tone: 'bad', text: r.error });
      return;
    }
    setNote({ tone: 'good', text: doneText });
    await onChanged();
  }

  function saveAlias() {
    const v = alias.trim();
    if (v.includes('@')) {
      setNote({ tone: 'bad', text: '메일 주소는 적지 마세요 — 알아보기 쉬운 별명만 적어 주세요.' });
      return;
    }
    void run({ alias: v }, '✓ 별명을 저장했어요.');
  }
  function retire(retired: boolean) {
    if (retired && !window.confirm(`${b.box}을(를) 이제 안 볼까요?\n다음 실행부터 이 메일함을 못 봤다고 알리지 않아요. 나중에 되돌릴 수 있어요.`)) return;
    void run({ retired }, retired ? '✓ 이제 안 봐요.' : '✓ 다시 봐요.');
  }

  return (
    <li className={`ais-box tone-${line.tone}${line.tone === 'good' ? ' is-ok' : ''}${b.retired ? ' is-retired' : ''}`}>
      <div className="ais-box-main">
        <span className="ais-box-mark" aria-hidden="true">
          {line.mark}
        </span>
        <b>{b.box}</b>
        {b.alias ? <span className="ais-box-alias">({b.alias})</span> : null}
        <span className="ais-box-text">{b.retired ? '이제 안 봐요' : line.text}</span>
        <button type="button" className="ais-box-edit" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? '닫기' : '고치기'}
        </button>
      </div>
      {open ? (
        <div className="ais-box-form">
          <label>
            <span>별명(메일 주소는 적지 마세요)</span>
            <input type="text" value={alias} maxLength={AI_BOX_ALIAS_MAX} disabled={busy} autoComplete="off" placeholder="예: 총무용" onChange={(e) => setAlias(e.target.value)} />
          </label>
          <div className="ais-box-btns">
            <button type="button" className="btn btn-primary" disabled={busy || alias.trim() === b.alias} onClick={saveAlias}>
              별명 저장
            </button>
            {b.retired ? (
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => retire(false)}>
                되돌리기
              </button>
            ) : (
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => retire(true)}>
                이제 안 봄
              </button>
            )}
          </div>
          {note ? (
            <p className={note.tone === 'bad' ? 'ais-bad' : 'ais-ok'} role={note.tone === 'bad' ? 'alert' : 'status'}>
              {note.text}
            </p>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

const WATCH_MARK: Record<AiAutoTone, string> = { good: '✓', warn: '!', bad: '✕', muted: '…' };

/**
 * 멈춤 카톡 알림 두 줄(설계 docs/tasks/2026-12-30-ai-auto-stop-kakao.md D11) — "카톡 멈춤 알림: …" · "어사이드 로그인: …까지".
 * 글·색은 서버(autoWatch.watchView)가 만든 것 그대로. 카톡이 갔는지 모를 때만 [확인함](outbox 안 부름 — 카톡방을 보고 누름).
 * 시험이면 "보냈을 글", 켜졌으면 "보낸 글"을 접어 둠. 새 CSS 없음(이미 있는 .ais-* 만).
 */
function WatchLines({ watch, onChanged }: { watch: AiWatchView; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);

  async function confirm() {
    const c = watch.confirm;
    if (!c || busy) return;
    if (!window.confirm('IT 공지방에 멈춤 알림 카톡이 왔는지 보셨나요?\n왔으면 [확인]을 눌러 주세요. 안 왔으면 [취소]를 누르고 그대로 두세요.')) return;
    setBusy(true);
    setNote(null);
    const r = await callAction(() => confirmAiWatchKakao({ day: c.day, expectedUpdatedAt: c.updatedAt, by: typedBy() }), '확인했는지 알 수 없어요');
    setBusy(false);
    if (!r.ok) {
      setNote({ tone: 'bad', text: r.error });
      return;
    }
    setNote({ tone: 'good', text: '✓ 확인했어요.' });
    await onChanged();
  }

  const row = (key: 'kakao' | 'login', l: AiWatchLine, extra?: ReactNode) => (
    <li key={key} className={`ais-box tone-${l.tone}`}>
      <div className="ais-box-main">
        <span className="ais-box-mark" aria-hidden="true">
          {WATCH_MARK[l.tone]}
        </span>
        <span className="ais-box-text">{l.text}</span>
        {extra}
      </div>
      {key === 'kakao' && note ? (
        <p className={`ais-help ${note.tone === 'bad' ? 'ais-bad' : 'ais-ok'}`} role={note.tone === 'bad' ? 'alert' : 'status'}>
          {note.text}
        </p>
      ) : null}
    </li>
  );

  return (
    <>
      <ul className="ais-auto-alerts" aria-label="멈춤 카톡 알림">
        {row(
          'kakao',
          watch.kakao,
          watch.confirm ? (
            <button type="button" className="ais-box-edit" disabled={busy} onClick={() => void confirm()}>
              {busy ? '확인하는 중…' : '확인함'}
            </button>
          ) : null,
        )}
        {watch.login ? row('login', watch.login) : null}
      </ul>
      {watch.message ? (
        <details className="ct-details ais-runsbox">
          <summary>{watch.mode === 'on' ? '오늘 카톡 글 보기' : '보냈을 카톡 글 보기(시험 — 카톡은 안 갔어요)'}</summary>
          <pre className="ais-pre">{watch.message}</pre>
        </details>
      ) : null}
    </>
  );
}

/**
 * 새 결제 카톡 보고 한 줄(설계 docs/tasks/2026-12-30-ai-new-payment-kakao.md N12) — "새 결제 카톡 보고(시험 — 카톡 안 감): 오늘 10:40 — 2건 …".
 * 글·색은 서버(reportKakao.reportView)가 만든 것 그대로. 카톡이 갔는지 모를 때만 [확인함](outbox 안 부름 — 카톡방을 보고 누름).
 * 시험이면 "보냈을 글", 켜졌으면 "보낸 글"을 접어 둠. 새 CSS 없음(멈춤 알림 줄과 같은 .ais-* 만).
 */
function ReportLine({ report, onChanged }: { report: AiReportView; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);

  async function confirm() {
    const c = report.confirm;
    if (!c || busy) return;
    if (!window.confirm('새 결제 보고 카톡방에 글이 왔는지 보셨나요?\n왔으면 [확인]을 눌러 주세요. 안 왔으면 [취소]를 누르고, 아래 글을 복사해 직접 붙여 넣어 주세요.')) return;
    setBusy(true);
    setNote(null);
    const r = await callAction(() => confirmAiReportKakao({ day: c.day, expectedUpdatedAt: c.updatedAt, by: typedBy() }), '확인했는지 알 수 없어요');
    setBusy(false);
    if (!r.ok) {
      setNote({ tone: 'bad', text: r.error });
      return;
    }
    setNote({ tone: 'good', text: '✓ 확인했어요.' });
    await onChanged();
  }

  const l = report.line;
  return (
    <>
      <ul className="ais-auto-alerts" aria-label="새 결제 카톡 보고">
        <li className={`ais-box tone-${l.tone}`}>
          <div className="ais-box-main">
            <span className="ais-box-mark" aria-hidden="true">
              {WATCH_MARK[l.tone]}
            </span>
            <span className="ais-box-text">{l.text}</span>
            {report.confirm ? (
              <button type="button" className="ais-box-edit" disabled={busy} onClick={() => void confirm()}>
                {busy ? '확인하는 중…' : '확인함'}
              </button>
            ) : null}
          </div>
          {note ? (
            <p className={`ais-help ${note.tone === 'bad' ? 'ais-bad' : 'ais-ok'}`} role={note.tone === 'bad' ? 'alert' : 'status'}>
              {note.text}
            </p>
          ) : null}
        </li>
      </ul>
      {report.message ? (
        <details className="ct-details ais-runsbox">
          <summary>{report.mode === 'on' ? '새 결제 보고 카톡 글 보기' : '새 결제 보고 — 보냈을 카톡 글 보기(시험 — 카톡은 안 갔어요)'}</summary>
          <pre className="ais-pre">{report.message}</pre>
        </details>
      ) : null}
    </>
  );
}

/** 실행 한 줄의 구분 — 실패·멈춤·통째로 남김이 '저장'으로 보이지 않게 */
function runBadge(r: AiAutoRun): { cls: string; text: string } {
  if (r.status === 'failed') return { cls: 'tone-bad', text: '실패' };
  if (r.status === 'running') return { cls: 'tone-warn', text: '끝 안 남' };
  if (r.status === 'held_all') return { cls: 'tone-warn', text: r.mode === 'test' ? '시험 · 통째로 남김' : '통째로 남김' };
  return r.mode === 'test' ? { cls: 'tone-info', text: '시험' } : { cls: 'tone-good', text: '저장' };
}

function runCounts(r: AiAutoRun) {
  const c = r.counts;
  return { fresh: c.new, same: c.same, check: c.check, hold: c.hold, missed: r.missed, unseen: c.unseen };
}

/** 최근 실행 — 시험 결과를 눈으로 맞춰 보는 표(날짜·시각·숫자·남겨 둠 까닭별 개수) */
function RunTable({ runs }: { runs: AiAutoRun[] }) {
  return (
    <table className="m-cards ais-table ais-runs">
      <thead>
        <tr>
          <th data-m="title">실행한 때</th>
          <th data-m="badge">구분</th>
          <th data-m="inline">새로</th>
          <th data-m="inline">같음</th>
          <th data-m="inline">확인 필요</th>
          <th data-m="inline">남겨 둠</th>
          <th data-m="inline">못 본 곳</th>
          <th data-m="inline">빠진 것</th>
          <th data-m="full">남겨 둔 까닭</th>
        </tr>
      </thead>
      <tbody>
        {runs.map((r) => {
          const n = runCounts(r);
          return (
            <tr key={r.id}>
              <td className="ais-num">{kstFull(r.createdAt)}</td>
              <td>
                <span className={`badge ais-badge ${runBadge(r).cls}`}>{runBadge(r).text}</span>
              </td>
              <td className="ais-n">{n.fresh}</td>
              <td className="ais-n">{n.same}</td>
              <td className="ais-n">{n.check}</td>
              <td className="ais-n">{n.hold}</td>
              <td className={`ais-n${n.missed > 0 ? ' ais-lost' : ''}`}>{n.missed}</td>
              <td className={`ais-n${n.unseen > 0 ? ' ais-lost' : ''}`}>{n.unseen}</td>
              <td>{r.holdReasons.length === 0 ? '-' : r.holdReasons.map((h) => `${AI_HOLD_REASON_TEXT[h.reason] ?? '그 밖의 까닭'} ${h.count}건`).join(' · ')}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * 대시보드 자동 받기 줄 — status.line(tone 색) · 알림 · 메일함마다 한 칸 · 최근 실행.
 * 핸드폰은 못 본 곳만 펼치고 나머지는 "n곳 다 봤어요"(CSS `.is-ok` 숨김).
 */
export default function AutoStatusBar({
  status,
  error,
  onChanged,
}: {
  status: AiAutoStatus | null;
  error: string;
  onChanged: () => Promise<void>;
}) {
  if (!status) {
    return error ? (
      <div className="ct-band warn" role="status">
        <span>
          <b>자동 받기 상태를 못 읽었어요.</b> {error}
        </span>
      </div>
    ) : null;
  }
  if (status.mode === 'off') {
    return (
      <div className="ais-auto-bar tone-muted" role="status">
        <span className="ais-auto-line">자동 받기는 꺼져 있어요.</span>
      </div>
    );
  }
  if (status.noTable) {
    return (
      <div className="ct-band warn" role="alert">
        <span>
          <b>자동 받기 표가 아직 없어요.</b> 순서표 <b>53번</b> SQL 을 먼저 실행한 뒤 [다시 읽기]를 눌러 주세요.
        </span>
      </div>
    );
  }

  const live = status.boxes.filter((b) => !b.retired);
  const retired = status.boxes.filter((b) => b.retired);
  const okCount = live.filter((b) => !isMissed(b) && b.done !== null).length;
  const missedCount = live.filter(isMissed).length;

  return (
    <div className={`ais-auto-bar tone-${status.tone}`}>
      {status.mode === 'test' ? (
        <p className="ais-auto-test" role="status">
          시험 중 — 저장은 안 해요. 어사이드가 읽은 것을 맞춰 보기만 해요.
        </p>
      ) : null}
      <div className="ais-auto-head">
        <span className="ais-auto-dot" aria-hidden="true" />
        <b className="ais-auto-line">{status.line}</b>
        {status.openHolds > 0 ? <span className="ais-auto-hold">남겨 둠 {status.openHolds}건</span> : null}
      </div>
      {status.alerts.length > 0 ? (
        <ul className="ais-auto-alerts">
          {status.alerts.map((a) => (
            <li key={a.code} className={`tone-${a.tone}`}>
              {a.text}
            </li>
          ))}
        </ul>
      ) : null}
      {status.watch ? <WatchLines watch={status.watch} onChanged={onChanged} /> : null}
      {status.report ? <ReportLine report={status.report} onChanged={onChanged} /> : null}
      {live.length > 0 ? (
        <>
          {okCount > 0 && missedCount > 0 ? <p className="ais-only-m ais-auto-okcount">{okCount}곳은 다 봤어요</p> : null}
          {missedCount === 0 ? <p className="ais-only-m ais-auto-okcount">{okCount}곳 다 봤어요</p> : null}
          <ul className="ais-boxes">
            {live.map((b) => (
              <BoxRow key={b.box} b={b} onChanged={onChanged} />
            ))}
          </ul>
        </>
      ) : (
        <p className="ais-help">아직 알려진 메일함이 없어요 — 어사이드가 한 번 돌고 나면 여기에 나와요.</p>
      )}
      {retired.length > 0 ? (
        <details className="ct-details ais-retired">
          <summary>이제 안 보는 메일함 {retired.length}곳</summary>
          <ul className="ais-boxes">
            {retired.map((b) => (
              <BoxRow key={b.box} b={b} onChanged={onChanged} />
            ))}
          </ul>
        </details>
      ) : null}
      {status.runs.length > 0 ? (
        <details className="ct-details ais-runsbox">
          <summary>최근 실행 보기</summary>
          <RunTable runs={status.runs} />
        </details>
      ) : null}
    </div>
  );
}
