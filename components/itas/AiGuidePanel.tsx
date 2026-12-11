'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getItasGuide } from '@/app/itas/aiActions';
import { ITAS_AI_DAILY_LIMIT, ITAS_AI_MODEL, ITAS_AI_PER_TICKET_DAILY } from '@/lib/itas/aiConfig';
import {
  CHANNEL_LABEL,
  PAYER_LABEL,
  guideCopyAll,
  guideCopyText,
  guideHandledText,
  type GuideCase,
  type GuideChannel,
  type GuideCheapItem,
  type GuideNowItem,
  type GuidePayer,
  type ItasGuideFailCode,
  type ItasGuideRunResult,
  type ItasGuideState,
  type ItasGuideUsage,
  type ItasGuideView,
} from '@/lib/itas/aiGuide';

/**
 * ITAS 🤖 AI 안내 상자(설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md §4-1·§4-6 · N4~N19 · QA1·QA2·QA5).
 * - 열 때 저장된 최근 안내만 한 번 읽음(getItasGuide — AI 호출 0). AI 는 [🤖 AI 안내 받기]·[🔄 다시 만들기]를 누르고 확인 창 뒤에만
 *   route POST /api/itas/ai(서버 액션 아님 — 그동안 [저장]이 안 멈추게). AbortController 100초, 누르는 중엔 다시 못 누름. 폴링·자동 새로 고침 없음.
 * - 두 묶음(지금 안내할 방법 3 · 싸게 처리할 방법 3)은 처음엔 제목 줄만, 누르면 펼침(한 번에 하나).
 * - 결과는 **글자로만** 그림(dangerouslySetInnerHTML 0 — 서버 validateGuide 를 거친 글이어도). [처리내용에 넣기]는 폼 칸에 글만(저장은 사람).
 * - 로그(console)에 접수 글·AI 글 없음.
 */
type Props = {
  ticketId: string;
  /** 저장하는 사람 이름(IT 처리 폼 아래 칸 — 같은 값) */
  by: string;
  /** [처리내용에 넣기] — 상세의 addHandledText(폼 칸에 글만) */
  onUseHandled: (text: string) => void;
  /** 합쳐진 접수 → 남은 접수로 */
  onRedirect: (path: string) => void;
};

/** route 기다림 — 서버 AI 90초 + DB 여유 */
const FETCH_TIMEOUT_MS = 100_000;

const FAIL_TEXT: Record<ItasGuideFailCode, string> = {
  off: 'AI 안내를 지금 쓸 수 없어요(설정).',
  no_table: 'AI 안내 표가 아직 없어요 — 순서표 40번 SQL 먼저 실행해 주세요.',
  not_found: '접수를 찾지 못했어요 — 화면을 새로 고쳐 주세요.',
  merged: '같은 접수로 합쳐졌어요 — 남은 접수에서 다시 열어 주세요.',
  no_name: '이름을 먼저 적어 주세요 — IT 처리 칸 아래 "저장하는 사람"에 적은 이름으로 남아요.',
  limit_day: `오늘 AI 안내를 ${ITAS_AI_DAILY_LIMIT}번 다 썼어요(내일 다시 돼요).`,
  limit_ticket: `이 접수는 오늘 ${ITAS_AI_PER_TICKET_DAILY}번 다 만들었어요.`,
  busy: '다른 사람이 이 접수 안내를 지금 만들고 있어요 — 잠시 뒤 🔄 새로 보기를 눌러 주세요.',
  timeout: 'AI 가 90초 안에 답하지 않았어요 — 잠시 뒤 다시 해 보세요.',
  overloaded: 'AI 가 붐벼요 — 잠시 뒤 다시 해 보세요.',
  api_error: 'AI 안내를 못 만들었어요(오류 api_error).',
  refusal: 'AI 가 이 접수엔 답하지 않았어요 — 비슷한 지난 접수를 참고해 주세요.',
  too_long: 'AI 답 모양이 이상해요 — 다시 만들어 보세요.',
  bad_json: 'AI 답 모양이 이상해요 — 다시 만들어 보세요.',
  bad_shape: 'AI 답 모양이 이상해요 — 다시 만들어 보세요.',
  db_error: 'AI 안내를 못 만들었어요(오류 db_error).',
};
/** 다시 눌러도 소용없는 실패(한도·설정·표·거절)엔 [다시 해 보기]를 안 보임 */
const NO_RETRY: ReadonlySet<ItasGuideFailCode> = new Set(['off', 'no_table', 'not_found', 'merged', 'no_name', 'limit_day', 'limit_ticket', 'refusal']);

const CHANNEL_CLASS: Record<GuideChannel, string> = { remote: 'is-remote', parcel: 'is-parts', visit: 'is-visit' };
const PAYER_CLASS: Record<GuidePayer, string> = { first: 'is-firstoa', customer: 'is-customer', check: 'is-check' };

/** 시각 → "12/11 14:03"(한국 시각) */
function whenText(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const p = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(t));
  const g = (k: string) => p.find((x) => x.type === k)?.value ?? '';
  return `${g('month')}/${g('day')} ${g('hour')}:${g('minute')}`;
}

function usageText(u: ItasGuideUsage): string {
  return `오늘 ${u.today}/${u.dayLimit} · 이 접수 ${u.ticketToday}/${u.ticketLimit}`;
}

/** notes(서버) → 화면 한 줄들 */
function notesText(notes: readonly string[]): string[] {
  const out: string[] = [];
  for (const n of notes) {
    const m = /^(now|cheap)_(\d)_only$/.exec(n);
    if (m) out.push(`AI 가 ${m[1] === 'now' ? '지금 안내할 방법' : '싸게 처리할 방법'}을 ${m[2]}가지만 줬어요.`);
    else if (n === 'not_saved') out.push('안내는 만들었는데 저장은 못 했어요(시간이 너무 걸림) — 다시 열면 안 보여요. 필요하면 지금 복사해 두세요.');
  }
  return out;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

type Fail = { code: ItasGuideFailCode | 'network' | 'aborted'; text: string };

export default function AiGuidePanel({ ticketId, by, onUseHandled, onRedirect }: Props) {
  const [state, setState] = useState<ItasGuideState | null>(null);
  const [reading, setReading] = useState(true);
  const [readFailed, setReadFailed] = useState(false);
  const [view, setView] = useState<ItasGuideView | null>(null);
  const [usage, setUsage] = useState<ItasGuideUsage | null>(null);
  const [making, setMaking] = useState(false);
  const [fail, setFail] = useState<Fail | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  const [manual, setManual] = useState<string | null>(null);
  const [usedNote, setUsedNote] = useState(false);

  const startedRef = useRef('');
  const makingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const timer = useRef<number | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      abortRef.current?.abort();
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  // 저장된 안내 읽기(AI 호출 0) — 열 때 1번 + [🔄 새로 보기]
  const read = useCallback(async () => {
    setReading(true);
    setReadFailed(false);
    try {
      const res = await getItasGuide(ticketId);
      if (!alive.current) return;
      setState(res);
      if (res.ok) {
        setView(res.latest);
        setUsage(res.usage);
      }
    } catch {
      if (alive.current) setReadFailed(true);
    } finally {
      if (alive.current) setReading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    if (startedRef.current === ticketId) return;
    startedRef.current = ticketId;
    void read();
  }, [ticketId, read]);

  const ok = state && state.ok ? state : null;
  const enabled = !!ok?.enabled;
  const name = by.trim();
  const atDayLimit = !!usage && usage.today >= usage.dayLimit;
  const atTicketLimit = !!usage && usage.ticketToday >= usage.ticketLimit;
  const limitWhy = atDayLimit ? FAIL_TEXT.limit_day : atTicketLimit ? FAIL_TEXT.limit_ticket : '';

  async function make(again: boolean) {
    if (makingRef.current || making) return;
    if (!enabled) return;
    if (!name) {
      setFail({ code: 'no_name', text: FAIL_TEXT.no_name });
      return;
    }
    if (limitWhy) {
      setFail({ code: atDayLimit ? 'limit_day' : 'limit_ticket', text: limitWhy });
      return;
    }
    const u = usage ? `\n(${usageText(usage)})` : '';
    const ask = again
      ? `AI 를 다시 불러요 — 새 안내로 바뀌고 한도에 한 번 더 셈해요.${u}\n진행할까요?`
      : `AI 안내를 만들어요(20~60초, 한 번에 약 150원).${u}\n진행할까요?`;
    if (!window.confirm(ask)) return;

    makingRef.current = true;
    setMaking(true);
    setFail(null);
    setNotes([]);
    setManual(null);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const t = window.setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch('/api/itas/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticketId, by: name.slice(0, 20) }),
        signal: ctrl.signal,
        cache: 'no-store',
      });
      let body: ItasGuideRunResult | null = null;
      try {
        body = (await res.json()) as ItasGuideRunResult;
      } catch {
        body = null;
      }
      if (!alive.current) return;
      if (!body) {
        setFail({ code: 'network', text: `AI 안내 응답을 못 읽었어요(HTTP ${res.status}) — 잠시 뒤 🔄 새로 보기를 눌러 확인해 주세요.` });
        return;
      }
      // 끝난 부르기 — 열 때 읽은 "다른 사람이 만드는 중" 표시는 내려놓음(busy 면 그대로)
      if (body.ok || body.code !== 'busy') setState((s) => (s && s.ok ? { ...s, running: false } : s));
      if (body.ok) {
        setView(body.view);
        setUsage(body.usage);
        setNotes(notesText(body.notes));
        setOpenKey(null);
        return;
      }
      if (body.usage) setUsage(body.usage);
      if (body.code === 'merged' && body.redirectTo) {
        onRedirect(body.redirectTo);
        return;
      }
      const base = FAIL_TEXT[body.code] ?? 'AI 안내를 못 만들었어요.';
      setFail({ code: body.code, text: base });
    } catch (err) {
      if (!alive.current) return;
      const aborted = err instanceof DOMException && err.name === 'AbortError';
      setFail(
        aborted
          ? { code: 'aborted', text: 'AI 답을 100초 넘게 못 받았어요 — 서버에서 끝났을 수 있으니 잠시 뒤 🔄 새로 보기를 눌러 확인해 주세요.' }
          : { code: 'network', text: '연결이 끊겨 AI 안내를 못 받았어요 — 잠시 뒤 🔄 새로 보기를 눌러 확인해 주세요.' },
      );
    } finally {
      window.clearTimeout(t);
      if (abortRef.current === ctrl) abortRef.current = null;
      makingRef.current = false;
      if (alive.current) setMaking(false);
    }
  }

  async function copy(key: string, text: string) {
    setManual(null);
    if (await copyText(text)) {
      setCopied(key);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(''), 1800);
    } else {
      setManual(text);
    }
  }

  function putHandled(text: string) {
    onUseHandled(text);
    setUsedNote(true);
  }

  const guide = view?.guide ?? null;
  const caseOf = (n: number): GuideCase | undefined => guide?.cases.find((c) => c.n === n);

  function refChips(item: GuideNowItem) {
    if (item.general || item.refs.length === 0) return <span className="itas-ai-ref is-general">일반 안내</span>;
    return item.refs.map((n) => {
      const c = caseOf(n);
      if (!c) {
        return (
          <span key={n} className="itas-ai-ref">
            #{n}
          </span>
        );
      }
      const tip = [c.date, c.result].filter(Boolean).join(' · ');
      return (
        <Link key={n} href={`/itas/${encodeURIComponent(c.ticketId)}`} className="itas-ai-ref" target="_blank" rel="noopener noreferrer" title={tip ? `지난 접수 ${tip}` : '지난 접수 열기'}>
          #{n}
        </Link>
      );
    });
  }

  function toggle(key: string) {
    setOpenKey((cur) => (cur === key ? null : key));
  }

  function itemRow(key: string, idx: number, item: GuideNowItem | GuideCheapItem, kind: 'now' | 'cheap') {
    const open = openKey === key;
    const cheap = kind === 'cheap' && 'channel' in item ? (item as GuideCheapItem) : null;
    return (
      <li key={key}>
        <details className="itas-ai-item" open={open}>
          <summary
            className="itas-ai-row"
            onClick={(e) => {
              // 근거 칩(링크)을 누르면 펼치지 않고 그 접수만 새 탭
              if ((e.target as HTMLElement).closest('a')) return;
              e.preventDefault();
              toggle(key);
            }}
          >
            <span className="itas-ai-num">{idx + 1}</span>
            {cheap && <span className={`itas-ai-chan ${CHANNEL_CLASS[cheap.channel]}`}>{CHANNEL_LABEL[cheap.channel]}</span>}
            <span className="itas-ai-rtitle">{item.title}</span>
            {cheap && <span className="itas-ai-cost">{cheap.cost}</span>}
            {cheap && <span className={`itas-ai-payer ${PAYER_CLASS[cheap.payer]}`}>{PAYER_LABEL[cheap.payer]}</span>}
            {refChips(item)}
          </summary>
          {open && (
            <div className="itas-ai-body">
              <div className="itas-ai-actions">
                {kind === 'now' && (
                  <button type="button" className="btn" onClick={() => void copy(`${key}-copy`, guideCopyText(item))}>
                    {copied === `${key}-copy` ? '✓ 복사됨' : '고객 안내 글 복사'}
                  </button>
                )}
                <button type="button" className="btn btn-ghost" onClick={() => putHandled(guideHandledText(item, kind))}>
                  처리내용에 넣기
                </button>
              </div>
              <ol className="itas-ai-steps">
                {item.steps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
              {cheap && (
                <div className="itas-ai-why">
                  대략 비용: {cheap.cost} · 누가 내나: {PAYER_LABEL[cheap.payer]}
                  {cheap.payerWhy ? ` — ${cheap.payerWhy}` : ''}
                </div>
              )}
            </div>
          )}
        </details>
      </li>
    );
  }

  // ── 그리기 ──
  const notTable = state && !state.ok && state.code === 'no_table';
  const readErr = state && !state.ok && state.code !== 'no_table' ? state.error : '';

  return (
    <div className="panel itas-ai" aria-label="AI 안내">
      <div className="itas-ai-title">
        <h3>🤖 AI 안내</h3>
        {usage && <span className="itas-ai-meta">오늘 {usage.today}/{usage.dayLimit}</span>}
      </div>

      {reading && !state && <p className="itas-ai-intro">저장된 안내를 읽는 중이에요…</p>}
      {readFailed && (
        <div className="itas-ai-err" role="alert">
          <span>저장된 안내를 못 읽었어요 — 인터넷 연결을 확인해 주세요.</span>
          <button type="button" className="btn btn-ghost" onClick={() => void read()} disabled={reading}>
            🔄 새로 보기
          </button>
        </div>
      )}
      {notTable && (
        <div className="itas-ai-err" role="alert">
          <span>{FAIL_TEXT.no_table}</span>
        </div>
      )}
      {readErr && (
        <div className="itas-ai-err" role="alert">
          <span>{readErr}</span>
          <button type="button" className="btn btn-ghost" onClick={() => void read()} disabled={reading}>
            🔄 새로 보기
          </button>
        </div>
      )}

      {ok && !enabled && !guide && <p className="itas-ai-intro">AI 안내를 지금 쓸 수 없어요(설정).</p>}

      {ok && ok.running && !making && fail?.code !== 'busy' && (
        <div className="itas-ai-err" role="status">
          <span>{FAIL_TEXT.busy}</span>
          <button type="button" className="btn btn-ghost" onClick={() => void read()} disabled={reading}>
            🔄 새로 보기
          </button>
        </div>
      )}

      {ok && enabled && !guide && !making && (
        <>
          <p className="itas-ai-intro">
            누르면 AI 가 지난 접수를 참고해 방법 6가지를 만들어요 — 지금 고객에게 안내할 방법 3가지 · 싸게 처리할 방법 3가지(20~60초, 한 번에 약 150원).
            업체명·연락처·주소·자산번호·시리얼은 AI 로 보내지 않아요.
          </p>
          <button type="button" className="btn itas-ai-start" onClick={() => void make(false)} disabled={!!limitWhy || ok.running}>
            🤖 AI 안내 받기
          </button>
        </>
      )}

      {making && (
        <div className="itas-ai-making" role="status">
          <span className="itas-ai-spin" aria-hidden="true" />
          만드는 중… 그동안 다른 칸은 써도 돼요(20~60초)
        </div>
      )}

      {fail && (
        <div className="itas-ai-err" role="alert">
          <span>{fail.text}</span>
          {(fail.code === 'busy' || fail.code === 'aborted' || fail.code === 'network') && (
            <button type="button" className="btn btn-ghost" onClick={() => void read()} disabled={reading}>
              🔄 새로 보기
            </button>
          )}
          {fail.code !== 'busy' && fail.code !== 'aborted' && fail.code !== 'network' && !NO_RETRY.has(fail.code) && !limitWhy && enabled && (
            <button type="button" className="btn btn-ghost" onClick={() => void make(!!guide)} disabled={making}>
              다시 해 보기
            </button>
          )}
        </div>
      )}

      {notes.map((n) => (
        <div key={n} className="itas-ai-changed">
          {n}
        </div>
      ))}

      {guide && view && (
        <>
          <div className="itas-ai-groups">
            {guide.now.length > 0 && (
              <section className="itas-ai-group" aria-label="지금 고객에게 안내할 방법">
                <div className="itas-ai-ghead">
                  <h4>📞 지금 고객에게 안내할 방법</h4>
                  <button type="button" className="btn btn-ghost" onClick={() => void copy('now-all', guideCopyAll(guide.now))}>
                    {copied === 'now-all' ? '✓ 복사됨' : `${guide.now.length}가지 모두 복사`}
                  </button>
                </div>
                <ul className="itas-ai-list">{guide.now.map((it, i) => itemRow(`now-${i}`, i, it, 'now'))}</ul>
              </section>
            )}
            {guide.cheap.length > 0 && (
              <section className="itas-ai-group" aria-label="싸게 처리할 방법">
                <div className="itas-ai-ghead">
                  <h4>💰 싸게 처리할 방법(비용 적은 순)</h4>
                </div>
                <ul className="itas-ai-list">{guide.cheap.map((it, i) => itemRow(`cheap-${i}`, i, it, 'cheap'))}</ul>
              </section>
            )}
          </div>

          {manual !== null && (
            <label className="itas-form">
              <span>복사가 안 돼요 — 아래 글을 직접 골라 복사해 주세요</span>
              <textarea readOnly value={manual} rows={6} onFocus={(e) => e.currentTarget.select()} autoFocus />
            </label>
          )}
          {usedNote && <div className="itas-ai-usage">처리내용 칸에 넣었어요 — 저장은 직접 눌러 주세요. 실제로 한 것만 남기세요.</div>}

          <div className="itas-ai-foot">
            <div className="itas-ai-disclaimer">AI 가 만든 안내예요 — 틀릴 수 있어요. 고객에게 말하기 전에 확인해 주세요.</div>
            {guide.caution && <div className="itas-ai-caution">⚠ {guide.caution}</div>}
            {view.stale && <div className="itas-ai-changed">접수 내용이 바뀌었어요 — 🔄 다시 만들기를 눌러 보세요.</div>}
            <div className="itas-ai-made">
              {whenText(view.at)} {view.by}
              {view.model && view.model !== ITAS_AI_MODEL ? ` · 대신 답한 모델 ${view.model}` : ''}
            </div>
            {usage && <div className="itas-ai-usage">{usageText(usage)}</div>}
            {limitWhy && <div className="itas-ai-usage">{limitWhy}</div>}
            {enabled && (
              <button type="button" className="btn" onClick={() => void make(true)} disabled={making || !!limitWhy}>
                🔄 다시 만들기
              </button>
            )}
          </div>
        </>
      )}

      {!guide && usage && ok && enabled && (
        <div className="itas-ai-usage">
          {usageText(usage)}
          {limitWhy ? ` — ${limitWhy}` : ''}
        </div>
      )}
    </div>
  );
}
