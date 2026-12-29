'use client';

import { useState, type ReactNode } from 'react';
import type {
  AuthorRouteRow,
  CsRemoteBlock,
  CsRemoteHandlerRow,
  DurationStat,
  HandlerRow,
  PeriodHead,
  PersonDuration,
  PersonRow,
  RemoteHandlerRow,
  StatBlockData,
} from './types';
import StatTable, { type StatTableCol, type StatTableRow } from './StatTable';
import { C_MAIN, C_REST, C_SECOND, Legend, Panel, PairBars, VBars, type BarRow, type PairBar, type PairRow } from './Bars';

export function pct(rate: number | null): string {
  return rate == null ? '-' : `${rate}%`;
}

/** 세로 막대에 그릴 사람 수 — 넘으면 나머지는 "그 밖 n명" 한 칸(라벨이 겹치지 않게) */
const MAX_PEOPLE = 10;

const REST_NAME = '그 밖';

/**
 * 10명 넘으면 나머지는 "그 밖 n명" 한 칸 — 조각도 각각 합산.
 * 조각이 둘(처리자 = S급/그 밖)일 때만 꼬리에 S급 수를 적음 — 접수자는 조각이 하나라 안 적음.
 */
function withOthers(rows: BarRow[]): BarRow[] {
  if (rows.length <= MAX_PEOPLE) return rows;
  const shown = rows.slice(0, MAX_PEOPLE - 1);
  const rest = rows.slice(MAX_PEOPLE - 1);
  const sum = rest.reduce((n, r) => n + r.total, 0);
  const segs = rest[0].segs.map((s, i) => ({
    ...s,
    value: rest.reduce((n, r) => n + (r.segs[i]?.value ?? 0), 0),
  }));
  const topTail = segs.length > 1 ? ` (S급 이상 ${segs[0]?.value ?? 0})` : '';
  return [
    ...shown,
    {
      key: '__others',
      label: `그 밖 ${rest.length}명`,
      total: sum,
      segs,
      tip: `그 밖 ${rest.length}명 합쳐 ${sum}건${topTail}`,
    },
  ];
}

/**
 * 접수자 그래프 — **S급을 나누지 않음**(사용자 2026-12-23 "접수는 s급 분류할 필요없어").
 * 한 색 한 조각이라 범례도 안 붙임(색이 하나면 뜻할 것이 없음).
 */
function authorBars(rows: PersonRow[]): BarRow[] {
  return withOthers(
    rows
      .filter((r) => r.total > 0)
      .map((r) => ({
        key: r.key,
        label: r.label,
        total: r.total,
        segs: [{ value: r.total, color: C_MAIN, name: '접수' }],
        tip: `${r.label} 접수 ${r.total}건`,
      })),
  );
}

const EMPTY_HANDLER = { done: 0, doneUnits: 0, top: 0, topUnits: 0, total: 0, open: 0, openedOnly: 0 };

/**
 * 원격·IT 두 배열을 사람 열쇠(key)로 합쳐 한 사람 = 막대 둘. 한쪽에만 있으면 없는 쪽은 0.
 * 정렬 = 두 막대 합이 큰 순(같으면 이름 가나다). 둘 다 0 인 사람은 뺌. 10명 넘으면 조각별 합산한 "그 밖 n명".
 */
function pairRows(as: HandlerRow[], remote: HandlerRow[]): PairRow[] {
  const map = new Map<string, { label: string; as: HandlerRow | null; rm: HandlerRow | null }>();
  for (const r of as) map.set(r.key, { label: r.label, as: r, rm: null });
  for (const r of remote) {
    const cur = map.get(r.key);
    if (cur) cur.rm = r;
    else map.set(r.key, { label: r.label, as: null, rm: r });
  }
  const people = [...map.entries()]
    .map(([key, v]) => ({
      key,
      label: v.label,
      rm: v.rm ?? EMPTY_HANDLER,
      as: v.as ?? EMPTY_HANDLER,
    }))
    .filter((p) => p.rm.doneUnits + p.as.doneUnits > 0)
    .sort((x, y) => {
      const dx = x.rm.doneUnits + x.as.doneUnits;
      const dy = y.rm.doneUnits + y.as.doneUnits;
      return dy !== dx ? dy - dx : x.label.localeCompare(y.label, 'ko');
    });
  // 막대 길이 = 끝낸 건의 대수(건마다 1 + 추가대수), S급 조각도 같은 대수. 추가대수가 없으면 건수와 같음
  const mk = (rm: { doneUnits: number; topUnits: number }, a: { doneUnits: number; topUnits: number }): PairBar[] => [
    { name: '원격', icon: '📡', done: rm.doneUnits, top: rm.topUnits, topColor: C_SECOND },
    { name: 'IT(AS)', icon: '🛠', done: a.doneUnits, top: a.topUnits, topColor: C_MAIN },
  ];
  const rows: PairRow[] = people.map((p) => ({
    key: p.key,
    label: p.label,
    href: `/itas?handler=${encodeURIComponent(p.label)}`,
    note: `맡음 ${p.rm.total + p.as.total} · 남음 ${p.rm.open + p.as.open}${
      p.rm.openedOnly + p.as.openedOnly > 0 ? ` · 열어만 ${p.rm.openedOnly + p.as.openedOnly}` : ''
    }`,
    bars: mk(p.rm, p.as),
  }));
  if (rows.length <= MAX_PEOPLE) return rows;
  const shown = rows.slice(0, MAX_PEOPLE - 1);
  const rest = people.slice(MAX_PEOPLE - 1);
  const sum = (f: (p: (typeof people)[number]) => number) => rest.reduce((n, p) => n + f(p), 0);
  return [
    ...shown,
    {
      key: '__others',
      label: `그 밖 ${rest.length}명`,
      bars: mk(
        { doneUnits: sum((p) => p.rm.doneUnits), topUnits: sum((p) => Math.min(p.rm.topUnits, p.rm.doneUnits)) },
        { doneUnits: sum((p) => p.as.doneUnits), topUnits: sum((p) => Math.min(p.as.topUnits, p.as.doneUnits)) },
      ),
    },
  ];
}

/**
 * 차례(사용자 2026-12-23 "원격처리를 젤위로 보여주고 접수는 s급 분류할 필요없어"):
 * ① 안내 줄 → ② 처리 그래프 둘(**원격이 왼쪽/먼저** · IT(AS)) → ③ 접수자 그래프.
 * 처리 그래프만 S급을 아래에 쌓음. 접수자는 한 색이라 범례 없음.
 * 처리 두 그래프 세로 축 최댓값은 같게 — 다만 한쪽이 다른 쪽의 1/4 도 안 되면 작은 쪽이 안 보이므로 각자 눈금.
 */
/** 추가대수가 있을 때만 ` (대수 k)` — 없으면 아무것도 안 그림 */
function unitNote(r: { done: number; doneUnits: number } | undefined) {
  return r && r.doneUnits > r.done ? (
    <>
      {' '}
      (대수 <b>{r.doneUnits}</b>)
    </>
  ) : null;
}

/**
 * ② 숫자 한 줄 — 📡 원격 / 🛠 IT(AS) 의 접수·끝남(설계 §4-3 ②).
 * 2026-12-29 **그래프 밖으로 뺌** — 그래프를 접으니 같이 숨어 "원격 건수가 안 보인다"가 다시 났음.
 * 값은 서버 `byKind` 그대로(새 계산 0), 점 색은 아래 그래프 막대 색과 같음.
 */
function KindSum({ data }: { data: StatBlockData }) {
  const kRemote = data.byKind.find((r) => r.key === 'remote');
  const kAs = data.byKind.find((r) => r.key === 'as');
  return (
    <p className="ist-kindsum">
      <span>
        <i className="ist-dot" style={{ background: C_SECOND }} aria-hidden="true" />
        📡 원격 — 접수 <b>{kRemote?.total ?? 0}</b> · 끝남 <b>{kRemote?.done ?? 0}</b>{unitNote(kRemote)}
      </span>
      <span>
        <i className="ist-dot" style={{ background: C_MAIN }} aria-hidden="true" />
        🛠 IT(AS) — 접수 <b>{kAs?.total ?? 0}</b> · 끝남 <b>{kAs?.done ?? 0}</b>{unitNote(kAs)}
      </span>
    </p>
  );
}

function PeopleCharts({ data }: { data: StatBlockData }) {
  const a = authorBars(data.byAuthor);
  const pairs = pairRows(data.byHandlerKind.as, data.byHandlerKind.remote);
  // 두 그래프에 안 드는 끝낸 건 = 종류가 ledger(누적 시트만)·unknown(모름 — 배포 90일 전 옛 줄)인 것.
  // 실측(2026-12-23 이번 달): 전체 129 중 50 이 빠짐(모름 49·누적 1) → 한 줄로 알려 주지 않으면 "그래프가 왜 적지" 가 됨.
  const doneAll = data.byHandler.reduce((n, r) => n + r.done, 0);
  const doneKind = [...data.byHandlerKind.as, ...data.byHandlerKind.remote].reduce((n, r) => n + r.done, 0);
  const offKind = Math.max(0, doneAll - doneKind);
  return (
    <div className="ist-stack">
      {offKind > 0 ? (
        <p className="ist-kindnote">
          끝낸 {doneAll}건 가운데 <b>{offKind}건</b>은 AS·원격 어느 쪽인지 몰라 아래 그래프에 안 들어가요(접수 종류 글자가 없거나 알아볼 수 없는 줄이에요 — 맨 아래 `값 글자별 건수` 표에서 실제 글자를 볼 수 있어요).
        </p>
      ) : null}
      <Panel title="📊 처리한 사람별 끝낸 건수">
        <Legend
          items={[
            { name: '📡 원격', color: C_SECOND },
            { name: '🛠 IT(AS)', color: C_MAIN },
            { name: REST_NAME, color: C_REST },
          ]}
        />
        <p className="ist-legend-note">※ 막대 아래쪽 진한 색이 S급 이상(S·SS·V·VV)이에요.</p>
        {/* 통계는 접수한 날 기준이라(it_itas_work 에 완료 시각 칸이 없음) "오늘" 칸이 비기 쉬움 —
            고장으로 오해하지 않게 어디를 봐야 하는지까지 적음(2026-12-29) */}
        <PairBars
          rows={pairs}
          emptyText="이 기간에 접수된 것 중 끝낸 건이 없어요 — 며칠 전 접수를 오늘 끝낸 건은 이번 주·이번 달 쪽에 있어요."
        />
      </Panel>
      {/* 2026-12-29 — 접혀 있어 "접수자별 통계가 없다"고 보였음. 펴 두되 접을 수는 있게 둠 */}
      <details className="ist-fold-who" open>
        <summary>
          👥 접수한 사람별 접수 건수
          {data.byAuthor.length > 0 ? ` · ${data.byAuthor.length}명` : ''}
        </summary>
        <VBars rows={a} names mobileFirstNewest={false} emptyText="이 기간에는 접수가 없어요." />
      </details>
    </div>
  );
}

// ───────── B0 기간 머리(설계 §4-2) — 덩이마다 "이 숫자가 며칠치인가" ─────────

/** `2026-12-01 ~ 12-29 · 29일 중 평일 21일 · 12월 5주차`. 공휴일 안내는 화면 맨 위에 한 줄(V8) */
function PeriodHeadLine({ head }: { head: PeriodHead }) {
  if (head.days === 0) return null;
  const span = head.from === head.to ? head.from : `${head.from} ~ ${head.to.slice(5)}`;
  return (
    <p className="ist-period">
      📆 {span}
      {head.days > 1 ? ` · ${head.days}일 중 평일 ${head.weekdays}일` : ''}
      {head.month > 0 ? ` · ${head.month}월 ${head.weekOfMonth}주차` : ''}
    </p>
  );
}

// ───────── ⑤ (어림) 이 기간에 처리한 건 — R5 ─────────

/**
 * ★ 이름 그대로 **어림**입니다 — 완료 시각 칸이 없어 "사람이 마지막으로 저장한 때"로 셉니다.
 * 그 건을 나중에 또 고치면 날짜가 뒤로 밀려요. 위 카드 `끝남`(접수한 날 기준)과 **숫자가 다른 게 정상**.
 */
function DoneApproxLine({ data }: { data: StatBlockData }) {
  const d = data.doneApprox;
  if (d.done === 0 && d.noSavedTime === 0) return null;
  return (
    <p className="ist-approx">
      <b>(어림)</b> 이 기간에 <b>처리한</b> 건 {d.done}건
      {d.doneUnits > d.done ? ` (대수 ${d.doneUnits})` : ''}
      {d.fromOtherDays > 0 ? ` · 그중 며칠 전 접수 ${d.fromOtherDays}건` : ''}
      {d.noSavedTime > 0 ? ` · 날짜 모름 ${d.noSavedTime}건` : ''} — 끝낸 날짜를 적는 칸이 없어{' '}
      <b>마지막으로 저장한 때</b>로 어림한 값이에요. 위 카드 `끝남 {data.all.done}건` 은 <b>접수한 날</b> 기준이라 두
      숫자가 다른 게 정상이에요.
    </p>
  );
}

// ───────── 소요시간 칸 두 개(§4-5 — 먼저 "적힌 건 n / 전체 m" 을 보고 보일지 정함) ─────────

/** 분 → `시간:분`(시트 ① 과 같은 꼴) */
function fmtHm(min: number): string {
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
}
/** 적힌 건이 없으면 `-` 둘 — **0분으로 안 보여 줌** */
function durationCells(d: DurationStat | undefined): ReactNode[] {
  if (!d || d.filled === 0 || d.avgMin === null) return ['-', '-'];
  return [fmtHm(d.sumMin), `${d.avgMin}분`];
}
function durationNote(d: DurationStat): string {
  return ` 소요시간이 적힌 건 ${d.filled} / 전체 ${d.total}.`;
}
function personDuration(list: readonly PersonDuration[], key: string): DurationStat | undefined {
  return list.find((p) => p.key === key)?.duration;
}
/**
 * 사람별 소요시간을 그대로 **더하기만** 함(새 세는 규칙 0) — 사람마다 줄이 하나이고 한 접수에 이름도 하나라 겹치지 않음.
 * 총합 줄이 **아래 줄과 같은 기준**이어야 하는 표(원격 담당자별)에서만 씀.
 */
function sumDurations(list: readonly PersonDuration[]): DurationStat {
  let filled = 0;
  let total = 0;
  let sumMin = 0;
  for (const p of list) {
    filled += p.duration.filled;
    total += p.duration.total;
    sumMin += p.duration.sumMin;
  }
  return { filled, total, sumMin, avgMin: filled === 0 ? null : Math.round(sumMin / filled) };
}
/** `▸ 자세히` 를 펴야 보이는 칸 — 핸드폰에서도 펴면 보이게 `m` 을 안 적음(hide 로 두면 단추를 눌러도 아무것도 안 나옴) */
const DURATION_COLS: StatTableCol[] = [
  { label: '시간:분', num: true, more: true, hint: '소요시간이 적힌 건들의 합' },
  { label: '평균소요', num: true, more: true, hint: '적힌 건들의 평균(분)' },
];

// ───────── ③ 📥 접수 통계 표(§4-3 ③ · 시트 ③④) ─────────

type RouteTab = 'all' | 'as' | 'remote';
const ROUTE_TABS: readonly [RouteTab, string][] = [
  ['as', 'A/S'],
  ['remote', '원격'],
  ['all', '전체'],
];
const ROUTE_TAB_EMPTY: Record<RouteTab, string> = {
  all: '이 기간에 들어온 접수가 없어요.',
  as: '이 기간에 `IT` 탭 접수가 없어요.',
  remote: '원격 접수는 지금 한조처리에 `IT` 가 적힌 것만 들어와요 — 이 기간에는 없어요.',
};
const AUTHOR_ROUTE_COLS: StatTableCol[] = [
  { label: '접수자', m: 'title' },
  { label: '전화', m: 'inline', num: true },
  { label: '카카오', m: 'inline', num: true },
  // '그 밖'·'안 적음' 은 0 이어도 칸을 보여 줌 — 유입 글자를 못 읽고 있는지 바로 보이게(§4-5). 390px 에서만 숨김
  { label: '그 밖', m: 'hide', num: true, hint: '유입 글자가 전화·카카오가 아닌 것' },
  { label: '안 적음', m: 'hide', num: true, hint: '유입 칸이 비어 있는 것' },
  { label: '총계', m: 'badge', num: true },
];
function authorRouteCells(r: AuthorRouteRow): ReactNode[] {
  return [r.label, r.counts.phone, r.counts.kakao, r.counts.other, r.counts.none, r.total];
}

/** 칩은 **이 덩이 안에서만** 바뀜(서버를 다시 안 부름 — 세 갈래를 서버가 미리 세어 보냄) */
function AuthorRouteTable({ data }: { data: StatBlockData }) {
  const [tab, setTab] = useState<RouteTab>('all');
  const rows = data.byAuthorRoute[tab];
  const total = rows.find((r) => r.kind === 'total') ?? null;
  const rest = rows.find((r) => r.kind === 'rest') ?? null;
  const people = rows.filter((r) => r.kind === 'person');
  // 전화·카카오가 둘 다 0 인데 접수는 있음 = 유입 글자를 못 읽고 있을 수 있음(§4-5)
  const noRoute = (total?.total ?? 0) > 0 && (total?.counts.phone ?? 0) === 0 && (total?.counts.kakao ?? 0) === 0;
  return (
    <div className="ist-stable-wrap">
      <div className="ist-tabs">
        <h5 className="ist-stable-title">📥 접수 통계 — 누가 받았나 · 어떤 길로</h5>
        <div className="ist-chips">
          {ROUTE_TABS.map(([k, l]) => (
            <button
              key={k}
              type="button"
              className={`chip${tab === k ? ' active' : ''}`}
              aria-pressed={tab === k}
              onClick={() => setTab(k)}
            >
              {l}
            </button>
          ))}
        </div>
      </div>
      <StatTable
        cols={AUTHOR_ROUTE_COLS}
        rows={people.map((r) => ({ key: r.key, cells: authorRouteCells(r) }))}
        total={total ? { key: total.key, cells: authorRouteCells(total) } : null}
        empty={ROUTE_TAB_EMPTY[tab]}
        more={
          rest
            ? `${rest.label} 합쳐 ${rest.total}건 (전화 ${rest.counts.phone} · 카카오 ${rest.counts.kakao} · 그 밖 ${rest.counts.other} · 안 적음 ${rest.counts.none})`
            : undefined
        }
        note={
          <>
            누가 접수를 받았나와 어떤 길로 들어왔나예요(끝남·완료율이 아니에요). 맨 윗줄이 총합이에요.
            {noRoute ? (
              <>
                {' '}
                <b>전화·카카오가 둘 다 0 이에요</b> — 유입 글자를 못 읽고 있을 수 있어요. 맨 아래{' '}
                <a href="#ist-values">유입 글자별 건수</a> 표에서 실제 글자를 봐 주세요.
              </>
            ) : null}
          </>
        }
      />
    </div>
  );
}

// ───────── ④ 🛠 IT 처리자별 표(§4-3 ④ · 시트 ①②) ─────────

function HandlerTable({ data, showDuration }: { data: StatBlockData; showDuration: boolean }) {
  const a = data.all;
  const cols: StatTableCol[] = [
    { label: '담당자', m: 'title' },
    { label: '맡음', m: 'inline', num: true, hint: '사람이 한 번이라도 저장한 건(열어만 본 건은 뺌)' },
    { label: '끝남', m: 'inline', num: true },
    { label: '대수', m: 'hide', num: true, hint: '끝낸 건마다 1 + 추가대수' },
    { label: '남음', m: 'inline', num: true },
    { label: '주요업체', m: 'hide', num: true, hint: '끝낸 것 중 S·SS·V·VV' },
    { label: '완료율', m: 'badge', num: true },
    { label: '열어만 본 건', num: true, more: true, hint: '상세를 열기만 하고 저장한 적 없는 건 — 실적에 안 셈' },
    ...(showDuration ? DURATION_COLS : []),
  ];
  const rows: StatTableRow[] = data.byHandler.map((r: HandlerRow) => ({
    key: r.key,
    href: `/itas?handler=${encodeURIComponent(r.label)}`,
    cells: [
      r.label,
      r.total,
      r.done,
      r.doneUnits,
      r.open,
      r.top,
      pct(r.rate),
      r.openedOnly,
      ...(showDuration ? durationCells(personDuration(data.byHandlerDuration, r.key)) : []),
    ],
  }));
  // 맨 윗줄은 **덩이 전체**(data.all) — 아무도 안 맡은 건·열어만 본 건이 들어 있어 아래 줄 합보다 큼(note 에 적음)
  const total: StatTableRow = {
    key: '__all',
    cells: [
      '총합',
      a.total,
      a.done,
      a.doneUnits,
      a.open,
      data.top.done,
      pct(a.rate),
      data.openedOnly,
      ...(showDuration ? durationCells(data.duration.any) : []),
    ],
  };
  return (
    <StatTable
      title="🛠 IT 처리자별"
      cols={cols}
      rows={rows}
      total={rows.length > 0 ? total : null}
      empty="이 기간에 접수된 것 중 우리가 맡은 건이 없어요 — 끝낸 날짜를 적는 칸이 없어 이 표는 '이 기간에 접수된 것'만이에요. 며칠 전 접수를 오늘 끝낸 건은 이번 주·이번 달 쪽에 있어요."
      note={
        <>
          맨 윗줄 <b>총합</b> 은 이 기간 <b>처리 대상 전체</b>예요 — 아직 아무도 안 맡은 건·열어만 본 건이 들어 있어
          아래 사람 줄을 더한 것보다 커요. 이름을 누르면 `ITAS 접수·처리` 가 그 사람 것만 걸러 열려요.
          {showDuration ? durationNote(data.duration.any) : ''}
        </>
      }
    />
  );
}

// ───────── ④' 📡 원격 담당자별 표(§4-3 ④' · 시트 ①②) ─────────
/*
 * 2026-12-29 — 이 표 **하나만** FIRSTOA CS 통계 전용 창구 숫자로 그립니다(사용자 "원격 담당자별 표만 CS 로").
 *   · 창구를 읽었으면  → CsRemoteHandlerTable(원격 탭 **전부**, 취소·모름 칸 있음, 소요시간 없음)
 *   · 못 읽었으면      → RemoteHandlerTable(예전 그대로 우리 DB 값) + 왜 CS 기준이 아닌지 한 줄
 * 두 표는 **근거가 달라 숫자가 다릅니다** — 한쪽 값을 다른 쪽 칸에 섞어 넣지 말 것.
 */

/** 창구 판 — 소요시간·`이름 겹침` 칸이 없음(창구가 시작·종료 시각도, 우리 처리 줄도 안 줌) */
function CsRemoteHandlerTable({ cs }: { cs: CsRemoteBlock }) {
  const list = cs.rows;
  const anyCancel = list.some((r: CsRemoteHandlerRow) => r.cancel > 0);
  const anyUnknown = list.some((r: CsRemoteHandlerRow) => r.unknown > 0);
  const cols: StatTableCol[] = [
    { label: '담당자', m: 'title' },
    { label: '맡음', m: 'inline', num: true, hint: '그 사람 이름이 적힌 접수' },
    { label: '끝남', m: 'inline', num: true },
    { label: '대수', m: 'hide', num: true, hint: '끝낸 건마다 1 + 추가대수' },
    { label: '남음', m: 'inline', num: true, hint: '아직 안 끝남(보류 포함)' },
    ...(anyCancel ? [{ label: '취소', m: 'hide', num: true, hint: '완료율 분모에서 뺀 건' } as StatTableCol] : []),
    ...(anyUnknown
      ? [{ label: '모름', num: true, more: true, hint: '처리여부를 몰라 끝남으로 안 센 건(분모에는 들어감)' } as StatTableCol]
      : []),
    { label: '주요업체', m: 'hide', num: true, hint: '끝낸 것 중 S·SS·V·VV' },
    { label: '완료율', m: 'badge', num: true, hint: '끝남 ÷ (맡음 − 취소)' },
  ];
  const cellsOf = (r: CsRemoteHandlerRow): ReactNode[] => [
    r.label,
    r.total,
    r.done,
    r.doneUnits,
    r.open,
    ...(anyCancel ? [r.cancel] : []),
    ...(anyUnknown ? [r.unknown] : []),
    r.top,
    pct(r.rate),
  ];
  const rows: StatTableRow[] = list.map((r: CsRemoteHandlerRow) => ({ key: r.key, cells: cellsOf(r) }));
  // 사람마다 줄이 하나씩이고 한 접수에 이름도 하나라 **더하기가 맞음**(완료율만 아래 줄과 같은 규칙으로 다시 냄)
  const sum = (pick: (r: CsRemoteHandlerRow) => number) => list.reduce((n, r) => n + pick(r), 0);
  const sTotal = sum((r) => r.total);
  const sCancel = sum((r) => r.cancel);
  const sDone = sum((r) => r.done);
  const sDenom = sTotal - sCancel;
  const total: StatTableRow = {
    key: '__sum',
    cells: [
      '총합',
      sTotal,
      sDone,
      sum((r) => r.doneUnits),
      sum((r) => r.open),
      ...(anyCancel ? [sCancel] : []),
      ...(anyUnknown ? [sum((r) => r.unknown)] : []),
      sum((r) => r.top),
      pct(sDenom === 0 ? null : Math.round((sDone / sDenom) * 100)),
    ],
  };
  return (
    <StatTable
      title="📡 원격 담당자별"
      cols={cols}
      rows={rows}
      total={rows.length > 0 ? total : null}
      empty={
        cs.noHandler > 0
          ? `원격 담당자 이름이 안 적힌 ${cs.noHandler}건뿐이에요.`
          : '이 기간에 FIRSTOA CS `원격` 탭 접수가 없어요.'
      }
      note={
        <>
          <b>FIRSTOA CS 기준</b>이에요 — 이 표만 FIRSTOA CS 에서 <b>원격 탭 전부</b>를 바로 세어 와요(적힌 이름은
          원격 담당자라 위 IT 처리자와 다른 사람이고, 다른 표·카드는 우리 앱 기록 기준이라 숫자가 달라요).
          {cs.syncedText ? ` ${cs.syncedText} 에 맞춘 값이라 최대 1시간 늦을 수 있어요.` : ' 맞춘 시각은 못 읽었어요.'}
          {cs.noHandler > 0 ? ` 이름이 안 적힌 ${cs.noHandler}건은 표에 없어요.` : ''}{' '}
          {/* B2 — `취소`·`모름` 칸이 0이거나 접혀 있어 "맡음 ≠ 끝남 + 남음" 으로 보일 수 있어 산수를 글로 적어 둠 */}
          <b>맡음 = 끝남 + 남음 + 취소 + 모름</b>이고, 완료율은 <b>취소를 뺀</b> 건수로 나눴어요(처리여부를 모르는
          건은 끝남으로 세지 않아요).
          {cs.extraFrom && cs.extraFrom !== 'sheet' ? ' 추가대수를 다 못 붙인 기간이 있어 `대수` 가 적게 보일 수 있어요.' : ''}
          {/* C — 모르는 처리여부 글자가 많으면 "끝남 0 · 완료율 0%" 가 그럴듯한 틀린 숫자가 됨 */}
          {cs.statusWarn ? (
            <>
              {' '}
              <b>처리여부 글자를 못 알아본 건이 {cs.unreadStatus}건이에요</b> — 끝남·완료율이 적게 보일 수 있어요(개발
              담당에게 알려 주세요).
            </>
          ) : null}
        </>
      }
    />
  );
}

function RemoteHandlerTable({ data, showDuration, csError }: { data: StatBlockData; showDuration: boolean; csError?: string }) {
  const list = data.byRemoteHandler;
  // 우리가 ITAS 에서 저장하면 처리자 이름이 FIRSTOA CS 로 돌아가므로, 이 표에 우리 이름이 섞일 수 있음(V2)
  const anySame = list.some((r: RemoteHandlerRow) => r.sameAsIt > 0);
  const cols: StatTableCol[] = [
    { label: '담당자', m: 'title' },
    { label: '맡음', m: 'inline', num: true, hint: '그 사람 이름이 적힌 접수' },
    { label: '끝남', m: 'inline', num: true },
    { label: '대수', m: 'hide', num: true, hint: '끝낸 건마다 1 + 추가대수' },
    { label: '남음', m: 'inline', num: true },
    { label: '주요업체', m: 'hide', num: true, hint: '끝낸 것 중 S·SS·V·VV' },
    { label: '완료율', m: 'badge', num: true },
    ...(anySame
      ? [{ label: '이름 겹침', num: true, more: true, hint: '우리 IT 처리자 이름과 글자가 같은 건' } as StatTableCol]
      : []),
    ...(showDuration ? DURATION_COLS : []),
  ];
  const rows: StatTableRow[] = list.map((r: RemoteHandlerRow) => ({
    key: r.key,
    cells: [
      r.label,
      r.total,
      r.done,
      r.doneUnits,
      r.open,
      r.top,
      pct(r.rate),
      ...(anySame ? [r.sameAsIt] : []),
      ...(showDuration ? durationCells(personDuration(data.byRemoteHandlerDuration, r.key)) : []),
    ],
  }));
  // 이름마다 줄이 하나씩이고 한 접수에 이름도 하나라 **더하기가 맞음**(IT 표와 달리 덩이 전체가 아님)
  const sum = (pick: (r: RemoteHandlerRow) => number) => list.reduce((n, r) => n + pick(r), 0);
  const sTotal = sum((r) => r.total);
  const sDone = sum((r) => r.done);
  // 총합 줄의 소요시간도 **아래 줄과 같은 기준**(이름이 적힌 줄만) — 덩이 전체 duration 과 섞지 않음
  const sDur = sumDurations(data.byRemoteHandlerDuration);
  const total: StatTableRow = {
    key: '__sum',
    cells: [
      '총합',
      sTotal,
      sDone,
      sum((r) => r.doneUnits),
      sum((r) => r.open),
      sum((r) => r.top),
      pct(sTotal === 0 ? null : Math.round((sDone / sTotal) * 100)),
      ...(anySame ? [sum((r) => r.sameAsIt)] : []),
      ...(showDuration ? durationCells(sDur) : []),
    ],
  };
  return (
    <StatTable
      title="📡 원격 담당자별"
      cols={cols}
      rows={rows}
      total={rows.length > 0 ? total : null}
      empty={
        data.remoteNoHandler > 0
          ? `원격 담당자 이름이 안 적힌 ${data.remoteNoHandler}건뿐이에요. 원격 접수는 지금 한조처리에 \`IT\` 가 적힌 것만 들어와요 — 원격 탭 전체는 아직 안 들어와요.`
          : '원격 담당자 이름이 적힌 접수가 없어요. 원격 접수는 지금 한조처리에 `IT` 가 적힌 것만 들어와요 — 원격 탭 전체는 아직 안 들어와요.'
      }
      note={
        <>
          {csError ? (
            <>
              <b>FIRSTOA CS 통계 창구를 못 읽어</b> 우리 앱 기록으로 센 숫자예요 — {csError}.{' '}
            </>
          ) : null}
          FIRSTOA CS 가 적어 준 원격 담당자 이름이에요 — <b>위 IT 처리자와 다른 사람</b>이에요. 맨 윗줄은 이름이 적힌
          줄을 더한 것이고, 이름이 안 적힌 {data.remoteNoHandler}건은 표에 없어요.
          {anySame ? ' 우리 IT 팀원 이름이 섞일 수 있어요 — 우리가 ITAS 에서 저장하면 그 이름이 FIRSTOA CS 로 돌아가거든요(`이름 겹침` 칸).' : ''}
          {showDuration ? durationNote(sDur) : ''}
        </>
      }
    />
  );
}

// ───────── 🕒 접수 시각 오전/오후(시트 ① · §3-6 ⓐ) ─────────

const HALF_DAY_COLS: StatTableCol[] = [
  { label: '때', m: 'title' },
  { label: '접수', m: 'inline', num: true },
  { label: '끝남', m: 'inline', num: true },
  { label: '완료율', m: 'badge', num: true },
];
function HalfDayTable({ data }: { data: StatBlockData }) {
  const rows = data.byHalfDay;
  const sum = rows.reduce((n, r) => n + r.total, 0);
  const unknown = rows.find((r) => r.key === 'unknown')?.total ?? 0;
  const mostlyUnknown = sum > 0 && unknown * 2 > sum;
  return (
    <StatTable
      title="🕒 접수 시각 — 오전 / 오후"
      cols={HALF_DAY_COLS}
      rows={rows.map((r) => ({ key: r.key, cells: [r.label, r.total, r.done, pct(r.rate)] }))}
      empty="이 기간에 들어온 접수가 없어요."
      note={
        mostlyUnknown ? (
          <>
            <b>창구가 접수 시각을 안 줘서 모르는 게 많아요</b> — 시각이 없는 줄은 받기가 한국 00:00 으로 채워서, 오전으로
            쏠려 보이지 않게 `시각 모름(00:00)` 으로 따로 셌어요.
          </>
        ) : (
          '낮 12시를 기준으로 나눴어요. 시각이 없는 줄은 한국 00:00 으로 채워져 오므로 `시각 모름(00:00)` 으로 따로 셌어요.'
        )
      }
    />
  );
}

export default function StatBlock({
  data,
  icon,
  sub,
  defaultOpen = true,
  showDuration = false,
  cs = null,
  csError = '',
}: {
  data: StatBlockData;
  icon: string;
  /** 제목 옆 작은 글씨 (지난주 41건 · 완료율 88%) */
  sub?: string;
  defaultOpen?: boolean;
  /**
   * `📡 원격 담당자별` 표에 쓸 **FIRSTOA CS 통계 창구** 값(그 표 하나만 — 다른 칸에 쓰지 말 것).
   * null 이면 그 표만 예전처럼 우리 앱 기록으로 그리고, 아래 `csError` 를 까닭으로 적음.
   */
  cs?: CsRemoteBlock | null;
  /** 창구를 못 읽은 까닭(쉬운 말 한 토막) — cs 가 null 일 때만 보임 */
  csError?: string;
  /**
   * 소요시간 칸·표를 그릴지 — ★ **덩이 값이 아니라 `view.duration.any.filled` 로 판단해 넘길 것**(§4-5).
   * 덩이는 건수가 적어 0 이 나오기 쉬워, 덩이 값으로 정하면 어떤 날은 칸이 사라지고 어떤 날은 생김.
   */
  showDuration?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [vendorsOpen, setVendorsOpen] = useState(false);
  const a = data.all;
  const noneAtAll = data.received === 0;
  const countOnly = data.received - a.total;


  return (
    <section className="ist-block">
      <button type="button" className="ist-block-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="ist-block-title">
          {icon} {data.label}
        </span>
        {sub ? <span className="ist-block-sub">{sub}</span> : null}
        <span className="ist-caret">{open ? '▴' : '▾'}</span>
      </button>

      {open ? (
        <div className="ist-block-body">
          {/* B0 — 이 덩이가 며칠치인가(설계 §4-2). 공휴일 안내는 화면 맨 위에 한 줄만 */}
          <PeriodHeadLine head={data.head} />

          <div className="ist-cards">
            <div className="ist-card">
              <span>접수</span>
              <b>{data.received}</b>
              {countOnly > 0 ? <small>그중 처리 대상 {a.total}건</small> : <small>IT 탭 + 원격 탭만</small>}
            </div>
            <div className="ist-card ist-good">
              <span>끝남</span>
              <b>{a.done}</b>
              {data.extraUnits > 0 ? <small>대수 {a.doneUnits}</small> : null}
            </div>
            <div className={`ist-card${a.open > 0 ? ' ist-warn' : ''}`}>
              <span>남은 건</span>
              <b>{a.open}</b>
            </div>
            <div className="ist-card">
              <span>완료율</span>
              <b>{pct(a.rate)}</b>
              <small>접수한 달 기준</small>
            </div>
          </div>

          {/* ⑤ (어림) 이 기간에 처리한 건 — 접수일 기준인 위 카드와 뜻이 다름(R5) */}
          <DoneApproxLine data={data} />

          {noneAtAll ? <p className="ist-empty">이 기간에 들어온 접수가 없어요.</p> : null}

          {/* ② 숫자 한 줄 — 2026-12-29 그래프 밖으로 빼 **늘 보이게**(설계 §4-3 ②) */}
          <KindSum data={data} />

          {/* ③ 접수 통계 표 → ④ IT 처리자별 → ④' 원격 담당자별 → 🕒 오전/오후(설계 §4-3).
              접수가 아예 0 이면 네 표가 모두 "없어요" 가 되어 같은 말이 네 번 보임 → 위 한 줄만 두고 통째로 숨김 */}
          {noneAtAll ? (
            /* 우리 앱엔 접수가 0 이어도 FIRSTOA CS 원격 탭에는 줄이 있을 수 있음(그쪽이 더 넓게 봄) — 그때는 이 표만 보여 줌 */
            cs && cs.total > 0 ? <CsRemoteHandlerTable cs={cs} /> : null
          ) : (
            <>
              <AuthorRouteTable data={data} />
              <HandlerTable data={data} showDuration={showDuration} />
              {/* 이 표만 FIRSTOA CS 통계 창구 값 — 못 읽었으면 예전처럼 우리 앱 기록으로(까닭 한 줄) */}
              {cs ? <CsRemoteHandlerTable cs={cs} /> : <RemoteHandlerTable data={data} showDuration={showDuration} csError={csError} />}
              <HalfDayTable data={data} />
            </>
          )}

          {/* ⑤ 그래프는 표 아래로(설계 §4-3 ⑤) — 그래프 자체(PeopleCharts·Bars.tsx·색 셋)는 한 글자도 안 고치고
              자리만 <details> 안으로 옮김. 표가 붙었으니 **접어 둠**(펴고 싶으면 제목을 누르면 됨). */}
          <details className="ist-fold-charts">
            <summary>📊 그래프로 보기</summary>
            <PeopleCharts data={data} />
          </details>

          <div className="ist-top">
            <button
              type="button"
              className="ist-top-btn"
              aria-expanded={vendorsOpen}
              onClick={() => setVendorsOpen((o) => !o)}
            >
              ⭐ 주요 업체 (S·SS·V·VV) <b>{data.top.total}건</b>
              {data.top.total > 0 ? <span className="ist-muted"> · 끝 {data.top.done}</span> : null}
              <span className="ist-caret">{vendorsOpen ? '▴' : '▾'}</span>
            </button>
            {vendorsOpen ? (
              data.top.vendors.length === 0 ? (
                <p className="ist-empty">이 기간에 주요 업체 접수는 없어요.</p>
              ) : (
                <>
                  <table className="ist-table m-cards">
                    <thead>
                      <tr>
                        <th data-m="title">업체</th>
                        <th data-m="badge">등급</th>
                        <th data-m="inline">접수</th>
                        <th data-m="inline">끝남</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.top.vendors.map((v) => (
                        <tr key={`${v.vendor}|${v.grade}`}>
                          <td>{v.vendor || '(업체명 없음)'}</td>
                          <td>{v.grade}</td>
                          <td>{v.total}</td>
                          <td>{v.done}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {data.top.more > 0 ? <p className="ist-muted">{data.top.more}곳 더 있어요.</p> : null}
                </>
              )
            ) : null}
          </div>

          <p className="ist-muted">
            아직 아무도 안 맡은 건 <b>{data.noWork}</b>건. 접수를 열어 보기만 해도 처리자가 저절로 채워져요 — 그런 건은
            실적에 안 넣고 &apos;열어만 본 건&apos;으로 따로 셌어요.
          </p>
        </div>
      ) : null}
    </section>
  );
}
