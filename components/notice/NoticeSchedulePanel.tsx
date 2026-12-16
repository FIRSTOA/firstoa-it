'use client';

import { useEffect, useMemo, useState } from 'react';
import { NOTICE_SCHEDULE_ENABLED, NOTICE_TIME_MAX, NOTICE_TIME_MIN } from '@/lib/notice/config';
import { kstDateWithWeekday, upcoming, validateRuleSpec, type RuleSpecErrorCode } from '@/lib/notice/schedule';
import type { NoticeRuleSpec, NoticeRuleView } from '@/lib/notice/types';
import NoticeByField from './NoticeByField';
import { dayBitOfYmd, kstHm, kstYmd, noticeApi } from './noticeShared';

type Mode = 'daily' | 'weekday' | 'custom' | 'once';
const DAY_NAMES = ['월', '화', '수', '목', '금', '토', '일'] as const;

const SPEC_ERROR_TEXT: Record<RuleSpecErrorCode, string> = {
  days: '요일을 하나 이상 골라 주세요.',
  at: '시각을 정확히 넣어 주세요(예: 09:00).',
  at_range: `시각은 ${NOTICE_TIME_MIN}~${NOTICE_TIME_MAX} 사이만 돼요(한밤 카톡 막기).`,
  starts: '시작일이 오늘보다 앞이에요 — 오늘 이후 날짜로 정해 주세요.',
  ends: '끝나는 날이 시작일보다 앞이거나 1년을 넘었어요.',
  once_day: '한 번 보내기는 날짜 하나만 정할 수 있어요.',
};

function modeOf(spec: NoticeRuleSpec): Mode {
  if (spec.endsOn && spec.endsOn === spec.startsOn) return 'once';
  if (spec.days === 127) return 'daily';
  if (spec.days === 31) return 'weekday';
  return 'custom';
}

function fullTime(ms: number): string {
  return `${kstDateWithWeekday(ms)} ${kstHm(ms)}`;
}

/** ⏰ 예약 상자 — 설계 §15-3 ⑦. 핸드폰(≤640)에서는 기본 접힘. */
type Props = {
  noticeId: string;
  archived: boolean;
  rule: NoticeRuleView | null;
  onRule: (r: NoticeRuleView) => void;
  onReload: () => void;
};

export default function NoticeSchedulePanel({ noticeId, archived, rule, onRule, onReload }: Props) {
  const today = useMemo(() => kstYmd(Date.now()), []);
  const init = rule?.spec;
  const [open, setOpen] = useState(() => (typeof window === 'undefined' ? true : !window.matchMedia('(max-width:640px)').matches));
  const [mode, setMode] = useState<Mode>(init ? modeOf(init) : 'daily');
  const [daysSel, setDaysSel] = useState<number>(init ? init.days : 31);
  const [at, setAt] = useState(init?.at ?? '09:00');
  const [startsOn, setStartsOn] = useState(init?.startsOn ?? today);
  const [endsOn, setEndsOn] = useState(init && modeOf(init) !== 'once' ? init.endsOn : '');
  const [onceDate, setOnceDate] = useState(init && modeOf(init) === 'once' ? init.startsOn : today);
  const [enabled, setEnabled] = useState(rule?.enabled ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** 예약을 켜려는데 이름이 비었음 — 이 상자 안에 이름 칸을 보여 줌(핸드폰에선 맨 위 칸이 멂) */
  const [needName, setNeedName] = useState(false);

  // 서버 쪽 규칙이 바뀌면(저장·새로 읽기) 입력 칸을 맞춤
  useEffect(() => {
    const s = rule?.spec;
    if (s) {
      const m = modeOf(s);
      setMode(m);
      setDaysSel(s.days);
      setAt(s.at);
      setStartsOn(s.startsOn);
      setEndsOn(m === 'once' ? '' : s.endsOn);
      setOnceDate(m === 'once' ? s.startsOn : today);
    }
    setEnabled(rule?.enabled ?? false);
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rule?.rev, noticeId]);

  const spec: NoticeRuleSpec = useMemo(() => {
    if (mode === 'once') return { days: dayBitOfYmd(onceDate), at, startsOn: onceDate, endsOn: onceDate };
    const days = mode === 'daily' ? 127 : mode === 'weekday' ? 31 : daysSel;
    return { days, at, startsOn, endsOn };
  }, [mode, daysSel, at, startsOn, endsOn, onceDate]);

  const dirty = !!rule && (enabled !== rule.enabled || spec.days !== rule.spec.days || spec.at !== rule.spec.at || spec.startsOn !== rule.spec.startsOn || spec.endsOn !== rule.spec.endsOn);
  const readOnly = archived;
  const enableBlocked = !NOTICE_SCHEDULE_ENABLED;

  function toggleDay(i: number) {
    setDaysSel((d) => d ^ (1 << i));
  }

  async function onEnabledChip(next: boolean) {
    if (readOnly || busy || next === enabled) return;
    if (next && enableBlocked) return;
    if (rule && !dirty) {
      setBusy(true);
      setError('');
      const r = await noticeApi.setRuleEnabled({ noticeId, expectedRev: rule.rev, enabled: next });
      setBusy(false);
      if (r.ok) {
        onRule(r.rule);
        setEnabled(r.rule.enabled);
        setNeedName(false);
      } else {
        setError(r.error);
        setNeedName(r.code === 'name_needed');
      }
      return;
    }
    setEnabled(next);
  }

  async function save() {
    if (readOnly || busy) return;
    const v = validateRuleSpec(spec, today, { allowPastStart: !!rule && rule.spec.startsOn === spec.startsOn });
    if (!v.ok) {
      setError(SPEC_ERROR_TEXT[v.code]);
      return;
    }
    setBusy(true);
    setError('');
    const r = await noticeApi.saveRule({ noticeId, expectedRev: rule?.rev ?? 0, enabled: enabled && !enableBlocked, spec: v.spec });
    setBusy(false);
    if (r.ok) onRule(r.rule);
    else setError(r.error);
    setNeedName(!r.ok && r.code === 'name_needed');
  }

  async function skip() {
    if (!rule?.nextRunAt || busy) return;
    setBusy(true);
    setError('');
    const r = await noticeApi.skipNext({ noticeId, expectedNext: rule.nextRunAt });
    setBusy(false);
    if (r.ok) onRule(r.rule);
    else setError(r.error);
  }

  async function unskip() {
    if (busy) return;
    setBusy(true);
    setError('');
    const r = await noticeApi.unskip(noticeId);
    setBusy(false);
    if (r.ok) onRule(r.rule);
    else setError(r.error);
  }

  // 다음 보낼 때 목록
  const nextMs = rule && rule.enabled && rule.nextRunAt ? Date.parse(rule.nextRunAt) : NaN;
  const skipped = !!rule && !!rule.skipAt && !!rule.nextRunAt && rule.skipAt === rule.nextRunAt;
  const times = Number.isFinite(nextMs) ? [nextMs, ...upcoming(rule!.spec, nextMs, 3)] : [];

  const summaryTail = rule && rule.enabled ? ` · 켜짐 ${rule.describe}` : '';

  return (
    <div className="panel nt-box">
      <details className="nt-fold" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>⏰ 예약{summaryTail}</summary>

        <div className="nt-sched-head">
          <h3>예약 보내기</h3>
          <div className="chip-group" role="group" aria-label="예약 켜기">
            <button type="button" className={`chip${!enabled ? ' active' : ''}`} disabled={readOnly || busy} onClick={() => void onEnabledChip(false)}>
              끔
            </button>
            <button type="button" className={`chip${enabled ? ' nt-chip-on' : ''}`} disabled={readOnly || busy || enableBlocked} onClick={() => void onEnabledChip(true)}>
              켬
            </button>
          </div>
        </div>

        {enableBlocked && <div className="nt-note tone-warn">예약 보내기는 아직 꺼져 있어요 — 끈 채 저장은 되지만 켤 수 없어요.</div>}
        {rule?.overdue && (
          <div className="nt-note tone-bad" role="alert">
            보낼 시각이 지났는데 안 갔어요 — 예약 장치(순서표 44번·CRON_SECRET)를 확인해 주세요.
          </div>
        )}
        {readOnly && <div className="nt-note">보관한 공지라 예약은 꺼져 있어요. 되살린 뒤 다시 켜세요.</div>}

        <span className="nt-label">반복</span>
        <div className="chip-group nt-repeat">
          {(
            [
              ['daily', '매일'],
              ['weekday', '평일'],
              ['custom', '요일 고르기'],
              ['once', '한 번'],
            ] as [Mode, string][]
          ).map(([m, label]) => (
            <button key={m} type="button" className={`chip${mode === m ? ' active' : ''}`} disabled={readOnly || busy} onClick={() => setMode(m)}>
              {label}
            </button>
          ))}
        </div>

        {mode === 'custom' && (
          <>
            <span className="nt-label">요일</span>
            <div className="nt-days" role="group" aria-label="요일 고르기">
              {DAY_NAMES.map((n, i) => (
                <button key={n} type="button" className={`chip nt-day${daysSel & (1 << i) ? ' active' : ''}`} disabled={readOnly || busy} onClick={() => toggleDay(i)}>
                  {n}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="nt-sched-grid" style={{ marginTop: 12 }}>
          <div className="nt-field">
            <label htmlFor="nt-at">시각</label>
            <input id="nt-at" className="nt-input" type="time" min={NOTICE_TIME_MIN} max={NOTICE_TIME_MAX} value={at} disabled={readOnly || busy} onChange={(e) => setAt(e.target.value)} />
          </div>
          {mode === 'once' ? (
            <div className="nt-field">
              <label htmlFor="nt-once">날짜</label>
              <input id="nt-once" className="nt-input" type="date" value={onceDate} disabled={readOnly || busy} onChange={(e) => setOnceDate(e.target.value)} />
            </div>
          ) : (
            <>
              <div className="nt-field">
                <label htmlFor="nt-start">시작일</label>
                <input id="nt-start" className="nt-input" type="date" value={startsOn} disabled={readOnly || busy} onChange={(e) => setStartsOn(e.target.value)} />
              </div>
              <div className="nt-field">
                <label htmlFor="nt-end">끝나는 날 (비우면 계속)</label>
                <input id="nt-end" className="nt-input" type="date" value={endsOn} disabled={readOnly || busy} onChange={(e) => setEndsOn(e.target.value)} />
              </div>
            </>
          )}
        </div>
        <div className="nt-hint">시각은 {NOTICE_TIME_MIN}~{NOTICE_TIME_MAX}, 한국 시각이에요. 공휴일은 저절로 쉬지 않아요 — 쉬려면 [다음 한 번 건너뛰기].</div>

        {error && (
          <div className="nt-note tone-bad" role="alert">
            {error}{' '}
            {!needName && (
              <button type="button" className="btn btn-ghost" onClick={onReload}>
                새로 읽기
              </button>
            )}
          </div>
        )}
        {needName && <NoticeByField />}

        {rule && rule.enabled && times.length > 0 ? (
          <div className="nt-next-box">
            다음 보낼 때 <b>{fullTime(skipped ? (times[1] ?? times[0]) : times[0])}</b>
            <ul className="nt-next-list">
              {skipped && <li className="is-skip">{fullTime(times[0])} · 건너뜀</li>}
              {(skipped ? times.slice(2) : times.slice(1)).map((t) => (
                <li key={t}>그다음 {fullTime(t)}</li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="nt-next-box is-none">{rule && rule.enabled ? '예약이 끝났어요(더 보낼 날이 없어요)' : '예약이 꺼져 있어요'}</div>
        )}

        {!readOnly && (
          <div className="nt-sched-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
              {busy ? '저장하는 중…' : '💾 예약 저장'}
            </button>
            {rule && rule.enabled && rule.nextRunAt && (skipped ? (
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void unskip()}>
                건너뛰기 취소
              </button>
            ) : (
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void skip()}>
                다음 한 번 건너뛰기
              </button>
            ))}
            {dirty && <span className="nt-dirty">저장 안 함</span>}
          </div>
        )}
        <div className="nt-sched-rule">
          예약은 보낼 때의 글이 나가요. 글·사진을 고친 뒤엔 꼭 저장하세요.
        </div>
      </details>
    </div>
  );
}
