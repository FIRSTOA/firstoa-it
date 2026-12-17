'use client';

/**
 * 공지 상세 '🧹 담당 돌아가기' 상자 — 읽기·저장·켬/끔 + 다음 회차 표·공휴일 알림·팝업 미리 보기. 설계 docs/tasks/2026-12-17-duty-rotation.md §7-1.
 * - 계산은 lib/notice/duty.ts(순수)만 — 화면에서 따로 셈하지 않음. 저장은 서버가 다시 다듬고 거름(화면 검사는 미리 알려 주기만).
 * - 두 스위치가 다 꺼져 있으면 아무것도 안 그리고 서버도 안 부름(배포만 하고 켜기 전 = 예전 화면 그대로).
 * - 서버는 열 때 1번 · 예약이 바뀔 때 · 🔄 · 저장 뒤에만. 주기적으로 부르지 않음.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NOTICE_DUTY_ENABLED, NOTICE_DUTY_POPUP_ENABLED } from '@/lib/notice/config';
import {
  cleanDuty,
  DUTY_ERROR_TEXT,
  dutyDay,
  dutyDefaults,
  dutyHolidays,
  dutyHolidayText,
  dutyRounds,
  dutyWeekOf,
  dutyYmd,
  rebaseDuty,
  startTimeText,
  type DutyFields,
  type DutySpec,
} from '@/lib/notice/duty';
import type { NoticeDutyView, NoticeRuleView } from '@/lib/notice/types';
import DutyEditor, { dutyRowsProblem, trimDutyRows, type DutyEditorValue, type DutyFutureRound } from './DutyEditor';
import NoticeByField from './NoticeByField';
import { DUTY_NONE, DUTY_SHARED, dutyMeIn, readDutyMe, rememberDutyMe, subscribeDutyMe } from './dutyMe';
import { openDuty, refreshDutyToday } from './dutyToday';
import { noticeApi } from './noticeShared';

const DUTY_ON = NOTICE_DUTY_ENABLED || NOTICE_DUTY_POPUP_ENABLED;
const KST_MS = 9 * 3600_000;

type Phase = 'loading' | 'ready' | 'no_table' | 'error';

function valueOf(v: NoticeDutyView): DutyEditorValue {
  const s = v.spec;
  return {
    enabled: v.enabled,
    startAt: s.startAt,
    minutes: s.minutes,
    zones: s.zones.map((z) => ({ zone: z.zone, todo: z.todo })),
    people: [...s.people],
    lead: s.lead,
    deepOn: s.deepOn,
    deepMinutes: s.deepMinutes,
    deepItems: [...s.deepItems],
    deskItems: [...s.deskItems],
    rotate: s.rotate,
  };
}

/** 저장·검사용 값 — 표 끝의 빈 줄은 떼고 넘김(trimDutyRows) */
function fieldsOf(raw: DutyEditorValue): DutyFields {
  const v = trimDutyRows(raw);
  return {
    startAt: v.startAt,
    minutes: v.minutes,
    zones: v.zones,
    people: v.people,
    deepOn: v.deepOn,
    deepMinutes: v.deepMinutes,
    deepItems: v.deepItems,
    deskItems: v.deskItems,
    lead: v.lead,
    rotate: v.rotate,
  };
}

const sameValue = (a: DutyEditorValue, b: DutyEditorValue): boolean => JSON.stringify(a) === JSON.stringify(b);

/** 'HH:MM'(한국) — 잠금이 풀리는 때 글 */
const kstHmOf = (ms: number): string => new Date(ms + KST_MS).toISOString().slice(11, 16);

type Props = {
  noticeId: string;
  title: string;
  archived: boolean;
  rule: NoticeRuleView | null;
  /** 🔄 다시 읽기 때 올라가는 값 */
  reloadKey: number;
  /** 저장된 담당이 바뀔 때(카톡 미리 보기가 다시 읽게) */
  onDuty: (d: NoticeDutyView | null) => void;
};

export default function NoticeDutyPanel(props: Props) {
  if (!DUTY_ON) return null;
  return <Panel {...props} />;
}

function Panel({ noticeId, title, archived, rule, reloadKey, onDuty }: Props) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [loadError, setLoadError] = useState('');
  const [view, setView] = useState<NoticeDutyView | null>(null);
  const [value, setValue] = useState<DutyEditorValue | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [needName, setNeedName] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [storedMe, setStoredMe] = useState('');
  const seq = useRef(0);
  const viewRef = useRef<NoticeDutyView | null>(null);
  const valueRef = useRef<DutyEditorValue | null>(null);
  viewRef.current = view;
  valueRef.current = value;

  // 이 기기에서 나(브라우저에만 — 처음 그림은 서버와 같게 빈 것)
  useEffect(() => {
    const read = () => setStoredMe(readDutyMe());
    read();
    return subscribeDutyMe(read);
  }, []);

  // 잠금 풀림·다음 회차 넘어감을 표에 반영하는 시계(서버 안 부름)
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  /** 새 값 받기 — 고치던 중이면 내가 쓴 값은 두고(담당이 안 바뀌게 그 주로 돌려 놓음) 서버 값만 바꿈 */
  const take = useCallback(
    (next: NoticeDutyView, keepEdits: boolean) => {
      const prevView = viewRef.current;
      const prevValue = valueRef.current;
      setView(next);
      onDuty(next);
      if (keepEdits && prevView && prevValue && !sameValue(prevValue, valueOf(prevView))) {
        if (prevView.spec.baseWeek !== next.spec.baseWeek) {
          const kept = trimDutyRows(prevValue);
          setValue({ ...kept, people: rebaseDuty({ people: kept.people, baseWeek: prevView.spec.baseWeek, rotate: kept.rotate }, next.spec.baseWeek).people });
        }
        return;
      }
      setValue(valueOf(next));
    },
    [onDuty],
  );

  const load = useCallback(async () => {
    const my = ++seq.current;
    const r = await noticeApi.getDuty(noticeId);
    if (my !== seq.current) return;
    if (r.ok) {
      take(r.duty, true);
      setPhase('ready');
      setLoadError('');
      setNow(Date.now());
      return;
    }
    if (r.code === 'no_duty_table') {
      // SQL 59 전 — 처음 값으로 칸만 보여 줌(저장은 막힘)
      if (!viewRef.current) {
        const t = Date.now();
        take(
          { noticeId, exists: false, enabled: false, rev: null, spec: { ...dutyDefaults(), baseWeek: dutyWeekOf(dutyYmd(t)) }, invalid: false, nextAt: null, ruleEnabled: false, lockedUntil: null, updatedBy: '', updatedAt: null },
          false,
        );
      }
      setPhase('no_table');
      return;
    }
    setLoadError(r.error);
    setPhase((p) => (p === 'ready' ? p : 'error'));
  }, [noticeId, take]);

  // 열 때 · 🔄 · 예약이 바뀔 때(다음 회차·잠금이 달라짐)
  const ruleKey = `${rule?.rev ?? 0}|${rule?.enabled ? 1 : 0}|${rule?.skipAt ?? ''}|${rule?.nextRunAt ?? ''}`;
  useEffect(() => {
    void load();
  }, [load, reloadKey, ruleKey]);

  const dirty = !!view && !!value && !sameValue(trimDutyRows(value), valueOf(view));
  // 줄 사이 빈칸이 있으면 짝이 어긋나므로 다음 회차 표를 안 그림(저장·미리 보기도 막음)
  const rowProblem = value ? dutyRowsProblem(value) : '';
  const spec: DutySpec | null = view && value && !rowProblem ? { ...fieldsOf(value), baseWeek: view.spec.baseWeek } : null;

  // 다음 4회차(건너뛰는 회차는 뺌) — 보이는 순서 그대로가 첫 회차
  const future: DutyFutureRound[] = useMemo(() => {
    if (!spec || !rule || !spec.zones.length || !spec.people.length) return [];
    return dutyRounds(spec, rule.spec, rule.skipAt ? Date.parse(rule.skipAt) : null, now, 4).map((r) => ({ label: r.label, rows: r.rows.map((x) => ({ zone: x.zone, names: x.names })), rest: r.rest }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(spec), rule?.rev, rule?.skipAt, now]);

  const holidayNotes = useMemo(() => {
    const head = view?.invalid ? ['저장된 담당표를 읽지 못해 처음 값으로 보여요 — 구역·사람을 다시 넣고 저장해 주세요.'] : [];
    if (!rule) return [...head, '예약(요일·시각)을 먼저 정하면 회차마다 누가 어디를 맡는지 아래에 보여요.'];
    return [...head, ...dutyHolidays(rule.spec, rule.skipAt ? Date.parse(rule.skipAt) : null, now, 8).map(dutyHolidayText)];
  }, [rule, now, view?.invalid]);

  const lockedMs = view?.lockedUntil ? Date.parse(view.lockedUntil) : NaN;
  const lockedText = Number.isFinite(lockedMs) && now < lockedMs ? `오늘 안내가 이미 나갔어요 — ${startTimeText(kstHmOf(lockedMs))} 뒤에 고칠 수 있어요. 끄기·켜기는 지금도 돼요.` : '';

  const me = value ? dutyMeIn(value.people, storedMe) : '';
  const meText = me === DUTY_SHARED ? '여럿이 쓰는 기기' : me === DUTY_NONE ? '담당이 아니에요(이 기기엔 안 떠요)' : me;

  function failText(code: string, text: string): string {
    return code in DUTY_ERROR_TEXT ? DUTY_ERROR_TEXT[code as keyof typeof DUTY_ERROR_TEXT] : text;
  }

  async function toggle(enabled: boolean) {
    if (!view || view.rev === null || saving) return;
    setSaving(true);
    setError('');
    const r = await noticeApi.setDutyEnabled({ noticeId, expectedRev: view.rev, enabled });
    setSaving(false);
    if (r.ok) {
      take(r.duty, false);
      setNeedName(false);
      refreshDutyToday();
      return;
    }
    if (r.duty) take(r.duty, false);
    setError(failText(r.code, r.error));
    setNeedName(r.code === 'name_needed');
  }

  function onChange(next: DutyEditorValue) {
    if (!value) return;
    // 이미 저장된 담당의 켬/끔만 바꾸면 바로 저장(예약 상자와 같은 방식) — 고치던 중이면 [💾 담당 저장] 때 같이
    if (next.enabled !== value.enabled && view?.exists && !view.invalid && !dirty && sameValue({ ...next, enabled: value.enabled }, value)) {
      void toggle(next.enabled);
      return;
    }
    setValue(next);
  }

  async function save() {
    if (!view || !value || saving || archived) return;
    if (rowProblem) {
      setError(rowProblem);
      return;
    }
    const c = cleanDuty(fieldsOf(value));
    if (!c.ok) {
      setError(DUTY_ERROR_TEXT[c.code]);
      return;
    }
    setSaving(true);
    setError('');
    const r = await noticeApi.saveDuty({ noticeId, expectedRev: view.rev, week: view.spec.baseWeek, duty: c.duty, enabled: value.enabled });
    setSaving(false);
    if (r.ok) {
      take(r.duty, false);
      setNeedName(false);
      refreshDutyToday();
      return;
    }
    // 그 사이 바뀜 — 내가 쓴 값은 두고 서버 값(차례·주·번호)만 받음. 다시 저장하면 내 값으로 바뀜
    if (r.duty) take(r.duty, true);
    const extra = r.code === 'conflict' ? ' 지금 보이는 값은 내가 고친 값이에요 — 다시 저장하면 이 값으로 바뀌고, 남이 고친 값을 보려면 맨 위 🔄 를 눌러요.' : '';
    setError(failText(r.code, r.error) + extra);
    setNeedName(r.code === 'name_needed');
  }

  /** 지금 고친 값(저장 전이어도)으로 내 화면에만 팝업 — 서버·카톡 안 부름 */
  function preview() {
    if (!value || !view) return;
    if (rowProblem) {
      setError(`미리 보기 전에 — ${rowProblem}`);
      return;
    }
    const c = cleanDuty(fieldsOf(value));
    if (!c.ok) {
      setError(`미리 보기 전에 — ${DUTY_ERROR_TEXT[c.code]}`);
      return;
    }
    setError('');
    const s: DutySpec = { ...c.duty, baseWeek: view.spec.baseWeek };
    const t = Date.now();
    const round = rule ? dutyRounds(s, rule.spec, rule.skipAt ? Date.parse(rule.skipAt) : null, t, 1)[0] : undefined;
    const day = round ?? dutyDay(s, dutyYmd(t));
    openDuty({ ...day, key: `${noticeId}@preview`, title, from: t, until: t + 3600_000 }, { preview: true });
  }

  /** '바꾸기' — 기억한 이름을 지우고 미리 보기 창에서 다시 고름 */
  function changeMe() {
    rememberDutyMe('');
    preview();
  }

  if (phase === 'loading') {
    return (
      <div className="panel nt-box">
        <div className="loading-note">🧹 담당 구역을 읽는 중이에요…</div>
      </div>
    );
  }
  if (phase === 'error' || !view || !value) {
    return (
      <div className="panel nt-box">
        <div className="nt-note tone-bad" role="alert">
          🧹 담당 구역을 못 읽었어요{loadError ? ` — ${loadError}` : ''}{' '}
          <button type="button" className="btn btn-ghost" onClick={() => void load()}>
            다시 읽기
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <DutyEditor
        value={value}
        onChange={onChange}
        onSave={() => void save()}
        onPreview={preview}
        saving={saving}
        dirty={dirty}
        readOnly={archived}
        error={error}
        lockedText={lockedText}
        sqlMissing={phase === 'no_table'}
        ruleOff={!view.ruleEnabled}
        scheduleText={rule ? rule.describe : undefined}
        future={future}
        holidayNotes={holidayNotes}
        rowProblem={rowProblem}
        me={meText}
        onChangeMe={changeMe}
      />
      {needName && (
        <div className="panel nt-box">
          <NoticeByField />
        </div>
      )}
    </>
  );
}
