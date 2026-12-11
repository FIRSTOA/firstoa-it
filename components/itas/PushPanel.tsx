import type { CsReflect, ItasPushViewFull, PushField, PushHoldReason } from '@/lib/itas/pushPlan';

/**
 * ITAS ② "CS 로 보내기" 상자 + 목록 'CS 반영' 표시 — 표시 전용(데이터·서버 액션은 부르는 쪽이 이어요).
 * 이벤트는 전부 props. 상태가 없어서 서버·클라이언트 어디서든 그려져요(단추를 누르는 쪽 부모가 'use client').
 */

export const PUSH_FIELD_LABEL: Record<PushField, string> = {
  handler: '처리자',
  result: '처리여부',
  handled: '처리내용',
  start: '시작 시각',
  end: '종료 시각',
};

const HOLD_LABEL: Record<PushHoldReason, string> = {
  cs_changed: 'CS 에서 바뀜',
  clear: '빈칸으로 지움',
  blocked: '막힘',
  cs_moved: 'CS 값이 또 바뀜',
};

const FIELD_ORDER: PushField[] = ['handler', 'result', 'handled', 'start', 'end'];

type Tone = 'is-busy' | 'is-ok' | 'is-warn' | 'is-off';

/** 시각 → "12/10 14:30"(한국 시각) */
function whenText(iso: string | null): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const p = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(t));
  const g = (k: string) => p.find((x) => x.type === k)?.value ?? '';
  return `${g('month')}/${g('day')} ${g('hour')}:${g('minute')}`;
}

function csValueText(v: string | null): string {
  if (v === null) return '(모름)';
  if (v === '') return '(빈칸)';
  return v;
}

export type PushPanelProps = {
  /** 상세 응답의 push. null 이면 아무것도 안 그려요(접수 줄이 아직 없을 때) */
  view: ItasPushViewFull | null;
  /** 지금 보내는 중(눌린 직후~응답 전) — 단추를 잠가요 */
  busy: boolean;
  /** 🔁 CS 로 다시 보내기 */
  onRetry: () => void;
  /** [그래도 보내기] — 그 칸만 */
  onSendAnyway: (field: PushField) => void;
  /** [CS 값으로 채우기] — 우리 입력칸에 CS 값을 넣기(CS 값을 아는 칸만 단추가 보여요) */
  onFillFromCs: (field: PushField, value: string) => void;
};

/**
 * 상태 한 줄 + 보류 칸 목록. 상세 화면 오른쪽 "처리 기록" 상자 바로 아래, CS 접수 상자 위에 둬요.
 *  - 하늘색 ⏳ 보내는 중 / 초록 ✓ CS 에 들어감 / 주황 ⚠ 못 보냄·들어갔을 수도·보냈는지 모름 / 회색 꺼짐·표 없음·보낼 곳 없음
 */
export default function PushPanel({ view, busy, onRetry, onSendAnyway, onFillFromCs }: PushPanelProps) {
  if (!view) return null;

  const { state, code, mode } = view;
  const heldFields = FIELD_ORDER.filter((f) => view.held[f]);
  const sending = busy || ((state === 'queued' || state === 'sending') && !view.stuck);

  // 회색 안내(보내기 꺼짐 · 표 없음 · 보낼 곳 없음 등 — 보낸 줄이 없을 때)
  const noLine = state === '';
  const off = mode === 'off' || code === 'off';
  // CS 앱엔 들어갔지만 CS 가 시트 줄을 아직 안 이어 원격 시트를 못 씀(no_sheet_row — CS 접수리스트엔 '접수'로 보임).
  // state 가 ok 여도(갈 곳이 '앱만'이던 때 보낸 것) 주황 + 🔁 — 서버가 지난 결과를 다시 읽어 시트 다시 보내기로 판정(X1)
  const sheetNotWritten = code === 'no_sheet_row' && (state === 'ok' || state === 'partial');

  let tone: Tone;
  let icon: string;
  let head: string;
  if (sending) {
    tone = 'is-busy';
    icon = '⏳';
    head = 'CS 로 보내는 중…';
  } else if (off || code === 'no_table') {
    tone = 'is-off';
    icon = 'ℹ︎';
    head = view.message || 'CS 로 보내기 꺼짐';
  } else if (noLine) {
    tone = 'is-off';
    icon = 'ℹ︎';
    head = view.message || 'CS 로 아직 안 보냈어요';
  } else if (sheetNotWritten) {
    tone = 'is-warn';
    icon = '⚠';
    head = view.message;
  } else if (state === 'ok' || state === 'skipped') {
    tone = state === 'ok' ? 'is-ok' : 'is-off';
    icon = state === 'ok' ? '✓' : 'ℹ︎';
    head = view.message || (state === 'ok' ? 'CS 에 보냈어요' : '보낼 것이 없어요');
  } else if (view.stuck || code === 'timeout') {
    tone = 'is-warn';
    icon = '🔁';
    head = view.message; // "보냈는지 모름 …" / "들어갔을 수도 있어요 …"
  } else {
    tone = 'is-warn';
    icon = '⚠';
    head = view.message || '저장은 됐는데 CS 로는 못 보냈어요';
  }

  // 들어간 곳 낱말(보냈을 때만) — 앱·원격 시트 각각
  const parts: { label: string; tone: 'is-ok' | 'is-warn' | 'is-off' }[] = [];
  if (!sending && (state === 'ok' || state === 'partial')) {
    if (view.dbResult === 'applied' || view.dbResult === 'same') {
      parts.push({ label: view.dbResult === 'same' ? 'CS 앱 ✓ (이미 같았어요)' : 'CS 앱 ✓', tone: 'is-ok' });
    }
    if (view.sheetResult === 'queued') parts.push({ label: '원격 시트 ✓ 보냄', tone: 'is-ok' });
    else if (view.sheetResult === 'failed') parts.push({ label: '원격 시트 ⚠ 못 씀', tone: 'is-warn' });
    else if (view.sheetResult === 'skipped' && sheetNotWritten) parts.push({ label: '원격 시트 ⚠ 아직 못 씀', tone: 'is-warn' });
    else if (view.sheetResult === 'skipped') parts.push({ label: '원격 시트 · 안 씀', tone: 'is-off' });
  }

  // 보낸 줄이 아직 없는 접수(보내기를 켜기 전에 저장한 것 등)도 [CS 로 보내기]로 보낼 수 있게 — 이 상자는 처리 줄이 있을 때만 그려짐(검사실 B1)
  const firstSend = noLine && !off && code !== 'no_table' && code !== 'db_error';
  const showRetry =
    mode !== 'off' &&
    !sending &&
    (state === 'failed' || state === 'partial' || sheetNotWritten || state === 'refused' || view.stuck || (view.unsentSave && state !== '') || firstSend);

  const when = whenText(state === 'ok' || state === 'partial' ? view.okAt : view.attemptedAt);
  const meta = [view.pushedBy, when].filter(Boolean).join(' · ');

  return (
    <section className="itas-push" aria-label="CS 로 보내기">
      <div className={`itas-push-line ${tone}`} role={tone === 'is-warn' ? 'alert' : 'status'}>
        <span className="itas-push-ic" aria-hidden="true">
          {icon}
        </span>
        <div className="itas-push-body">
          <div className="itas-push-msg">{head}</div>
          {parts.length > 0 && (
            <div className="itas-push-parts">
              {parts.map((p) => (
                <span key={p.label} className={`itas-push-part ${p.tone}`}>
                  {p.label}
                </span>
              ))}
            </div>
          )}
          {mode === 'test' && <div className="itas-push-sub">시험 중이라 업체 이름에 시험·테스트가 든 접수만 CS 로 가요</div>}
          {view.unsentSave && !sending && state !== '' && (
            <div className="itas-push-sub is-warn">마지막으로 저장한 내용은 아직 CS 로 안 갔어요</div>
          )}
          {meta && (
            <div className="itas-push-sub" suppressHydrationWarning>
              {meta}
            </div>
          )}
        </div>
        {showRetry && (
          <button type="button" className="btn btn-ghost itas-push-retry" disabled={busy} onClick={onRetry}>
            {firstSend ? '📤 CS 로 보내기' : '🔁 CS 로 다시 보내기'}
          </button>
        )}
      </div>

      {heldFields.length > 0 && (
        <div className="itas-held" role="group" aria-label="안 보낸 칸">
          <div className="itas-held-title">아래 칸은 안 보냈어요 — 칸마다 골라 주세요</div>
          <ul className="itas-held-list">
            {heldFields.map((f) => {
              const h = view.held[f];
              if (!h) return null;
              const canSend = h.reason !== 'blocked';
              const canFill = typeof h.cs === 'string' && h.cs !== '' && h.reason !== 'blocked';
              return (
                <li key={f} className={`itas-held-item is-${h.reason}`}>
                  <div className="itas-held-head">
                    <b className="itas-held-name">{PUSH_FIELD_LABEL[f]}</b>
                    <span className="itas-held-why">{HOLD_LABEL[h.reason]}</span>
                  </div>
                  {h.note && <div className="itas-held-note">{h.note}</div>}
                  {h.reason !== 'blocked' && (
                    <div className="itas-held-cs">
                      <span className="itas-held-cs-label">CS 지금 값</span>
                      <span className={`itas-held-cs-val${h.cs === null || h.cs === '' ? ' is-none' : ''}`}>{csValueText(h.cs)}</span>
                    </div>
                  )}
                  {(canSend || canFill) && (
                    <div className="itas-held-actions">
                      {canSend && (
                        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => onSendAnyway(f)}>
                          그래도 보내기
                        </button>
                      )}
                      {canFill && (
                        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => onFillFromCs(f, h.cs as string)}>
                          CS 값으로 채우기
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

// ───────── 목록 'CS 반영' 칸 ─────────

const REFLECT_TEXT: Record<Exclude<CsReflect, 'none'>, { text: string; tip: string }> = {
  same: { text: '✓ 들어감', tip: 'CS 와 같아요' },
  busy: { text: '⏳ 보내는 중', tip: 'CS 로 보내는 중이에요' },
  unsent: { text: '✎ 안 보냄', tip: '적었지만 아직 CS 에 안 들어갔어요' },
  changed: { text: '↔ CS 가 다름', tip: 'CS 에서 바뀌었어요' },
  failed: { text: '⚠ 못 보냄', tip: 'CS 로 못 보냈거나 보냈는지 몰라요' },
};

/** 목록 표 'CS 반영' 칸 — csReflectOf(...) 결과를 그대로 넘겨요. none 이면 "-" */
export function CsReflectMark({ reflect }: { reflect: CsReflect }) {
  if (reflect === 'none') return <>-</>;
  const t = REFLECT_TEXT[reflect];
  return (
    <span className={`itas-reflect is-${reflect}`} title={t.tip}>
      {t.text}
    </span>
  );
}
