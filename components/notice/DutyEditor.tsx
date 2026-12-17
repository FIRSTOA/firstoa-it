'use client';

import { useEffect, useState } from 'react';
import './duty.css';

export type DutyZoneInput = { zone: string; todo: string };

export type DutyEditorValue = {
  enabled: boolean;
  /** 'HH:MM' 시작 시각 */
  startAt: string;
  /** 시작부터 몇 분(5~120) */
  minutes: number;
  zones: DutyZoneInput[];
  people: string[];
  lead: string;
  deepOn: boolean;
  deepMinutes: number;
  deepItems: string[];
  deskItems: string[];
};

/** '다음 회차' 표의 한 칸(회차) */
export type DutyFutureRound = {
  /** '12/22(화)' */
  label: string;
  rows: { zone: string; names: string[] }[];
  rest: string[];
};

/** 공지 상세의 '🧹 담당 돌아가기' 상자 — 값·콜백은 전부 props(서버를 안 부름). */
export type DutyEditorProps = {
  value: DutyEditorValue;
  onChange: (next: DutyEditorValue) => void;
  onSave: () => void;
  onPreview: () => void;
  saving?: boolean;
  /** 저장 안 한 변경이 있음 */
  dirty?: boolean;
  /** 보관한 공지 등 — 고칠 수 없음 */
  readOnly?: boolean;
  error?: string;
  /** 저장·켜기를 막는 이유(예: 오늘 안내가 이미 나갔어요) */
  lockedText?: string;
  /** SQL 전(표 없음) */
  sqlMissing?: boolean;
  /** 예약이 꺼져 있어 카톡도 팝업도 안 나감 */
  ruleOff?: boolean;
  /** 예약 요약(예: '화 08:50') — 없으면 안 보임 */
  scheduleText?: string;
  /** 맨 앞 = 다음 회차(보이는 순서 그대로 나가는 표). 4회까지 */
  future: DutyFutureRound[];
  /** 공휴일 알림 줄들 */
  holidayNotes?: string[];
  /** 이 기기에서 고른 이름('' = 안 골랐어요) */
  me: string;
  onChangeMe: () => void;
};

const ZONE_MAX = 12;
const PEOPLE_MAX = 20;
const ITEMS_MAX = 10;

function splitMany(text: string): string[] {
  return text
    .split(/[,，、\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function moved<T>(arr: T[], i: number, d: -1 | 1): T[] {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const next = arr.slice();
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** 줄마다 한 항목인 글 칸 — 입력 중 빈 줄이 사라지지 않게 글은 따로 들고 있음 */
function LinesField({ id, label, hint, items, disabled, onItems }: { id: string; label: string; hint: string; items: string[]; disabled: boolean; onItems: (v: string[]) => void }) {
  const [text, setText] = useState(items.join('\n'));
  useEffect(() => {
    // 바깥에서 값이 바뀐 경우(저장·새로 읽기)만 글을 맞춤
    const local = text
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, ITEMS_MAX)
      .join('\n');
    if (local !== items.join('\n')) setText(items.join('\n'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.join('\n')]);
  return (
    <div className="nt-field">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        className="nt-input duty-textarea"
        value={text}
        disabled={disabled}
        placeholder="한 줄에 하나씩"
        onChange={(e) => {
          setText(e.target.value);
          onItems(
            e.target.value
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, ITEMS_MAX),
          );
        }}
      />
      <span className="nt-hint">{hint}</span>
    </div>
  );
}

export default function DutyEditor(p: DutyEditorProps) {
  const v = p.value;
  const dis = !!p.readOnly || !!p.saving;
  const [zoneAdd, setZoneAdd] = useState('');
  const [peopleAdd, setPeopleAdd] = useState('');
  const [swapFrom, setSwapFrom] = useState<number | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [deskOpen, setDeskOpen] = useState(false);

  const set = (patch: Partial<DutyEditorValue>) => p.onChange({ ...v, ...patch });

  function addZones() {
    const names = splitMany(zoneAdd);
    if (!names.length) return;
    set({ zones: [...v.zones, ...names.map((zone) => ({ zone, todo: '' }))].slice(0, ZONE_MAX) });
    setZoneAdd('');
  }
  function addPeople() {
    const names = splitMany(peopleAdd).filter((n, i, a) => a.indexOf(n) === i && !v.people.includes(n));
    if (!names.length) return;
    set({ people: [...v.people, ...names].slice(0, PEOPLE_MAX) });
    setPeopleAdd('');
  }
  function swapClick(i: number) {
    if (swapFrom === null) {
      setSwapFrom(i);
      return;
    }
    if (swapFrom !== i) {
      const next = v.people.slice();
      [next[swapFrom], next[i]] = [next[i], next[swapFrom]];
      set({ people: next });
    }
    setSwapFrom(null);
  }

  const n = Math.max(v.zones.length, v.people.length);
  const first = p.future[0];
  const cols = p.future.slice(0, 4);
  const tableZones = first ? first.rows.map((r) => r.zone) : [];

  return (
    <div className="panel nt-box duty-editor">
      <details className="nt-fold" open>
        <summary>🧹 담당 돌아가기{v.enabled ? ' · 켜짐' : ''}</summary>

        <div className="duty-head">
          <h3>매주 한 칸씩 돌아가요</h3>
          <div className="chip-group" role="group" aria-label="담당 돌아가기 켜기">
            <button type="button" className={`chip${!v.enabled ? ' active' : ''}`} disabled={dis} onClick={() => set({ enabled: false })}>
              끔
            </button>
            <button type="button" className={`chip${v.enabled ? ' nt-chip-on' : ''}`} disabled={dis} onClick={() => set({ enabled: true })}>
              켬
            </button>
          </div>
        </div>

        {p.sqlMissing && <div className="nt-note tone-warn">담당 표가 아직 없어요 — SQL 59번을 먼저 실행해 주세요.</div>}
        {p.readOnly && <div className="nt-note">보관한 공지라 고칠 수 없어요. 되살린 뒤 고쳐 주세요.</div>}
        {p.lockedText && <div className="nt-note tone-warn">{p.lockedText}</div>}
        {p.ruleOff && v.enabled && <div className="nt-note tone-warn">예약이 꺼져 있어 카톡도 팝업도 안 나가요. 위 예약 상자에서 켜 주세요.</div>}
        {(p.holidayNotes ?? []).map((t) => (
          <div key={t} className="nt-note tone-warn">
            {t}
          </div>
        ))}

        <div className="duty-time-row">
          <div className="nt-field">
            <label htmlFor="duty-start">시작 시각</label>
            <input id="duty-start" className="nt-input" type="time" value={v.startAt} disabled={dis} onChange={(e) => set({ startAt: e.target.value })} />
          </div>
          <div className="nt-field">
            <label htmlFor="duty-min">몇 분 동안</label>
            <input
              id="duty-min"
              className="nt-input"
              type="number"
              inputMode="numeric"
              min={5}
              max={120}
              value={v.minutes}
              disabled={dis}
              onChange={(e) => set({ minutes: Number(e.target.value) || 0 })}
            />
          </div>
          <div className="nt-field">
            <label htmlFor="duty-lead">총괄 (비워도 돼요)</label>
            <input id="duty-lead" className="nt-input" maxLength={30} value={v.lead} disabled={dis} placeholder="예: 홍길동" onChange={(e) => set({ lead: e.target.value })} />
          </div>
        </div>
        <div className="nt-hint">
          {p.scheduleText ? `보내는 시각은 위 예약(${p.scheduleText})이에요. ` : '보내는 시각은 위 예약에서 정해요. '}
          여기 시작 시각은 글·팝업에 적는 시각이에요.
        </div>

        <div className="duty-sub">{first ? `다음 회차 ${first.label} — 보이는 순서 그대로 나가요` : '구역과 사람을 넣어 주세요'}</div>
        <div className="duty-grid-head" aria-hidden="true">
          <span>구역 (이름 · 할 일)</span>
          <span>→</span>
          <span>사람</span>
        </div>
        <div className="duty-grid">
          {Array.from({ length: n }).map((_, i) => {
            const z = v.zones[i];
            const name = v.people[i];
            return (
              <div key={i} className={`duty-row${active === i ? ' is-active' : ''}`} onClick={() => setActive(i)} onFocus={() => setActive(i)}>
                <div className="duty-cell">
                  {z ? (
                    <>
                      <div className="duty-cell-line">
                        <span className="duty-num">{i + 1}</span>
                        <input
                          className="nt-input"
                          aria-label={`구역 ${i + 1} 이름`}
                          maxLength={20}
                          value={z.zone}
                          disabled={dis}
                          placeholder="구역 이름"
                          onChange={(e) => set({ zones: v.zones.map((x, k) => (k === i ? { ...x, zone: e.target.value } : x)) })}
                        />
                        <span className="duty-tools">
                          <button type="button" className="duty-tool" aria-label="위로" disabled={dis || i === 0} onClick={() => set({ zones: moved(v.zones, i, -1) })}>
                            ↑
                          </button>
                          <button type="button" className="duty-tool" aria-label="아래로" disabled={dis || i === v.zones.length - 1} onClick={() => set({ zones: moved(v.zones, i, 1) })}>
                            ↓
                          </button>
                          <button type="button" className="duty-tool" aria-label="구역 지우기" disabled={dis || v.zones.length <= 1} onClick={() => set({ zones: v.zones.filter((_, k) => k !== i) })}>
                            ✕
                          </button>
                        </span>
                      </div>
                      <div className="duty-cell-line">
                        <span className="duty-num" />
                        <input
                          className="nt-input"
                          aria-label={`구역 ${i + 1} 할 일`}
                          maxLength={60}
                          value={z.todo}
                          disabled={dis}
                          placeholder="할 일 (비워도 돼요)"
                          onChange={(e) => set({ zones: v.zones.map((x, k) => (k === i ? { ...x, todo: e.target.value } : x)) })}
                        />
                      </div>
                    </>
                  ) : (
                    <div className="duty-rest-label">쉬는 차례</div>
                  )}
                </div>
                <div className="duty-arrow" aria-hidden="true">
                  →
                </div>
                <div className="duty-cell">
                  {name !== undefined ? (
                    <div className="duty-cell-line">
                      <input
                        className="nt-input"
                        aria-label={`사람 ${i + 1}`}
                        maxLength={10}
                        value={name}
                        disabled={dis}
                        placeholder="이름"
                        onChange={(e) => set({ people: v.people.map((x, k) => (k === i ? e.target.value : x)) })}
                      />
                      <span className="duty-tools">
                        <button type="button" className="duty-tool" aria-label="위로" disabled={dis || i === 0} onClick={() => set({ people: moved(v.people, i, -1) })}>
                          ↑
                        </button>
                        <button type="button" className="duty-tool" aria-label="아래로" disabled={dis || i === v.people.length - 1} onClick={() => set({ people: moved(v.people, i, 1) })}>
                          ↓
                        </button>
                        <button
                          type="button"
                          className={`duty-tool${swapFrom === i ? ' is-on' : ''}`}
                          aria-label="자리 바꾸기 — 두 사람을 차례로 누르세요"
                          title="자리 바꾸기 — 두 사람을 차례로 누르세요"
                          disabled={dis}
                          onClick={() => swapClick(i)}
                        >
                          ↔
                        </button>
                        <button type="button" className="duty-tool" aria-label="사람 지우기" disabled={dis || v.people.length <= 1} onClick={() => set({ people: v.people.filter((_, k) => k !== i) })}>
                          ✕
                        </button>
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
        {swapFrom !== null && <div className="nt-hint" style={{ marginTop: 6 }}>{v.people[swapFrom] || '이 사람'}과 바꿀 사람의 ↔ 를 눌러 주세요. 같은 걸 다시 누르면 취소돼요.</div>}

        <div className="duty-adds">
          <div>
            <label className="nt-label" htmlFor="duty-zone-add" style={{ marginTop: 6 }}>
              구역 더하기 ({v.zones.length}/{ZONE_MAX})
            </label>
            <div className="duty-add">
              <input
                id="duty-zone-add"
                className="nt-input"
                value={zoneAdd}
                disabled={dis || v.zones.length >= ZONE_MAX}
                placeholder="쉼표로 여러 개"
                onChange={(e) => setZoneAdd(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addZones();
                  }
                }}
              />
              <button type="button" className="btn btn-ghost" disabled={dis || !zoneAdd.trim()} onClick={addZones}>
                더하기
              </button>
            </div>
          </div>
          <div>
            <label className="nt-label" htmlFor="duty-people-add" style={{ marginTop: 6 }}>
              사람 더하기 ({v.people.length}/{PEOPLE_MAX})
            </label>
            <div className="duty-add">
              <input
                id="duty-people-add"
                className="nt-input"
                value={peopleAdd}
                disabled={dis || v.people.length >= PEOPLE_MAX}
                placeholder="쉼표로 여러 개"
                onChange={(e) => setPeopleAdd(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addPeople();
                  }
                }}
              />
              <button type="button" className="btn btn-ghost" disabled={dis || !peopleAdd.trim()} onClick={addPeople}>
                더하기
              </button>
            </div>
          </div>
        </div>
        <div className="nt-hint">한 구역에 두 명이 필요하면 구역을 두 번 적어요. 이름이 같은 사람은 홍길동A처럼 구분해 주세요.</div>

        <div className="duty-sub">집중 청소</div>
        <div className="duty-switch-row">
          <div className="chip-group" role="group" aria-label="집중 청소 켜기">
            <button type="button" className={`chip${!v.deepOn ? ' active' : ''}`} disabled={dis} onClick={() => set({ deepOn: false })}>
              끔
            </button>
            <button type="button" className={`chip${v.deepOn ? ' nt-chip-on' : ''}`} disabled={dis} onClick={() => set({ deepOn: true })}>
              켬
            </button>
          </div>
          <span className="nt-hint">매월 마지막 회차를 집중 청소 주로 알려요.</span>
        </div>
        {v.deepOn && (
          <div className="duty-twin" style={{ marginTop: 8 }}>
            <div className="nt-field">
              <label htmlFor="duty-deep-min">집중 청소 몇 분</label>
              <input
                id="duty-deep-min"
                className="nt-input"
                type="number"
                inputMode="numeric"
                min={5}
                max={240}
                value={v.deepMinutes}
                disabled={dis}
                onChange={(e) => set({ deepMinutes: Number(e.target.value) || 0 })}
              />
            </div>
            <LinesField id="duty-deep-items" label={`집중 청소 할 일 (${v.deepItems.length}/${ITEMS_MAX})`} hint="다 같이 하는 일이에요." items={v.deepItems} disabled={dis} onItems={(deepItems) => set({ deepItems })} />
          </div>
        )}

        <details className="nt-fold" style={{ marginTop: 12 }} open={deskOpen} onToggle={(e) => setDeskOpen(e.currentTarget.open)}>
          <summary>먼저 내 자리 5분 목록 ({v.deskItems.length})</summary>
          <LinesField id="duty-desk-items" label="내 자리 목록" hint={`최대 ${ITEMS_MAX}개. 비우면 이 목록 없이 나가요.`} items={v.deskItems} disabled={dis} onItems={(deskItems) => set({ deskItems })} />
        </details>

        {cols.length > 0 && (
          <>
            <div className="duty-sub">다음 회차 담당표</div>
            <div className={`duty-future${p.dirty ? ' is-stale' : ''}`}>
              <table>
                <thead>
                  <tr>
                    <th scope="col">구역</th>
                    {cols.map((c, k) => (
                      <th key={c.label} scope="col" className={k >= 2 ? 'duty-col-x' : ''}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tableZones.map((zone, zi) => (
                    <tr key={`${zone}-${zi}`}>
                      <th scope="row">{zone}</th>
                      {cols.map((c, k) => (
                        <td key={c.label} className={k >= 2 ? 'duty-col-x' : ''}>
                          {c.rows[zi]?.names.join(', ') || '-'}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {cols.some((c) => c.rest.length > 0) && (
                    <tr>
                      <th scope="row">쉬는 차례</th>
                      {cols.map((c, k) => (
                        <td key={c.label} className={k >= 2 ? 'duty-col-x' : ''}>
                          {c.rest.join(', ') || '-'}
                        </td>
                      ))}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {p.dirty && <div className="nt-hint">저장 전 모습이에요 — 저장하면 이 순서로 나가요.</div>}
          </>
        )}

        {p.error && (
          <div className="nt-note tone-bad" role="alert" style={{ marginTop: 10 }}>
            {p.error}
          </div>
        )}

        <div className="duty-actions-row">
          <button type="button" className="btn btn-primary" disabled={dis || p.sqlMissing || !!p.lockedText} onClick={p.onSave}>
            {p.saving ? '저장하는 중…' : '💾 담당 저장'}
          </button>
          <button type="button" className="btn btn-ghost" disabled={!!p.saving} onClick={p.onPreview}>
            👀 팝업 미리 보기
          </button>
          {p.dirty && <span className="nt-dirty">저장 안 함</span>}
        </div>

        <div className="duty-me-box nt-hint">
          이 기기에서 나: <b>{p.me || '아직 안 골랐어요'}</b>{' '}
          <button type="button" className="duty-link" onClick={p.onChangeMe}>
            바꾸기
          </button>
        </div>
      </details>
    </div>
  );
}
