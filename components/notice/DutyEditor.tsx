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
  /** true = 매주 한 칸씩 돌아감 · false = 늘 같은 장소(줄마다 장소 ↔ 사람 짝 그대로) */
  rotate: boolean;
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
  /** 줄 사이 빈칸 등 저장하면 짝이 어긋나는 곳(dutyRowsProblem — '' 면 없음) */
  rowProblem?: string;
  /** 이 기기에서 고른 이름('' = 안 골랐어요) */
  me: string;
  onChangeMe: () => void;
};

const ZONE_MAX = 12;
const PEOPLE_MAX = 20;
const ITEMS_MAX = 10;

const BLANK_ZONE: DutyZoneInput = { zone: '', todo: '' };

/** 길이가 len 이 될 때까지 빈 값을 붙인 사본(이미 길면 그대로 사본) */
function padTo<T>(arr: readonly T[], len: number, blank: T): T[] {
  const out = arr.slice();
  while (out.length < len) out.push(blank);
  return out;
}

const blankZone = (z: DutyZoneInput | undefined): boolean => !z || (!z.zone.trim() && !z.todo.trim());

/**
 * 끝의 빈 줄을 뗀 값 — 표는 줄마다 장소 칸과 사람 칸이 늘 같이 보여서, 입력 중엔 두 목록 끝에 빈 값이 붙어 있을 수 있음.
 * 저장·미리 보기·'저장 안 함' 판단은 이 값으로.
 */
export function trimDutyRows(v: DutyEditorValue): DutyEditorValue {
  let zn = v.zones.length;
  while (zn > 0 && blankZone(v.zones[zn - 1])) zn--;
  let pn = v.people.length;
  while (pn > 0 && !v.people[pn - 1].trim()) pn--;
  return { ...v, zones: v.zones.slice(0, zn), people: v.people.slice(0, pn) };
}

/**
 * 저장하면 장소와 사람 짝이 어긋나는 곳 — 줄 사이에 빈 장소·빈 이름이 있으면 서버 검사가 빈칸을 빼고 당겨서 아래 줄 짝이 바뀜.
 * 늘 같은 장소면 줄마다 장소와 사람이 둘 다 있어야 함. 문제가 없으면 ''.
 */
export function dutyRowsProblem(v: DutyEditorValue): string {
  const t = trimDutyRows(v);
  const zi = t.zones.findIndex((z) => !z.zone.trim());
  if (zi >= 0) return `${zi + 1}번째 줄 장소를 적어 주세요 — 빈 줄은 지우거나 맨 아래로 옮겨 주세요.`;
  const pi = t.people.findIndex((x) => !x.trim());
  if (pi >= 0) return `${pi + 1}번째 줄 사람 이름을 적어 주세요 — 빈 줄은 지우거나 맨 아래로 옮겨 주세요.`;
  if (!t.rotate && t.zones.length > t.people.length) return `${t.people.length + 1}번째 줄 사람 이름을 적어 주세요 — 늘 같은 장소는 줄마다 장소와 사람이 둘 다 있어야 해요.`;
  if (!t.rotate && t.people.length > t.zones.length) return `${t.zones.length + 1}번째 줄 장소를 적어 주세요 — 늘 같은 장소는 줄마다 장소와 사람이 둘 다 있어야 해요.`;
  return '';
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
  const [swapFrom, setSwapFrom] = useState<number | null>(null);
  const [focusRow, setFocusRow] = useState<number | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [deskOpen, setDeskOpen] = useState(false);

  const set = (patch: Partial<DutyEditorValue>) => p.onChange({ ...v, ...patch });

  // 표에 보이는 줄 수 — 장소·사람 중 긴 쪽, 둘 다 비었으면 빈 줄 3개(화면에만 — 적으면 그때 값이 생김)
  const n = Math.max(v.zones.length, v.people.length);
  const rowCount = n === 0 ? 3 : n;
  const maxRows = v.rotate ? PEOPLE_MAX : ZONE_MAX;
  const filled = trimDutyRows(v);

  function setZone(i: number, patch: Partial<DutyZoneInput>) {
    set({ zones: padTo(v.zones, i + 1, BLANK_ZONE).map((z, k) => (k === i ? { ...z, ...patch } : z)) });
  }
  function setPerson(i: number, name: string) {
    set({ people: padTo(v.people, i + 1, '').map((x, k) => (k === i ? name : x)) });
  }
  function addRow() {
    const len = rowCount + 1;
    set({ zones: padTo(v.zones, Math.min(len, ZONE_MAX), BLANK_ZONE), people: padTo(v.people, len, '') });
    setFocusRow(len - 1);
  }
  /** 줄째 지움 — 아래 줄은 장소·사람이 같이 한 칸씩 올라옴(짝 그대로) */
  function removeRow(i: number) {
    set({ zones: v.zones.filter((_, k) => k !== i), people: v.people.filter((_, k) => k !== i) });
    setSwapFrom(null);
  }
  /** 줄째 옮김 — 장소와 사람이 같이 */
  function moveRow(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= n) return;
    const zs = padTo(v.zones, n, BLANK_ZONE);
    const ps = padTo(v.people, n, '');
    [zs[i], zs[j]] = [zs[j], zs[i]];
    [ps[i], ps[j]] = [ps[j], ps[i]];
    set({ zones: zs, people: ps });
  }
  // 새 줄의 장소 칸에 바로 쓰게(장소를 못 쓰는 줄이면 사람 칸)
  useEffect(() => {
    if (focusRow === null) return;
    const zoneEl = document.getElementById(`duty-zone-${focusRow}`) as HTMLInputElement | null;
    const el = zoneEl && !zoneEl.disabled ? zoneEl : (document.getElementById(`duty-person-${focusRow}`) as HTMLInputElement | null);
    el?.focus();
    setFocusRow(null);
  }, [focusRow]);

  function swapClick(i: number) {
    if (swapFrom === null) {
      setSwapFrom(i);
      return;
    }
    if (swapFrom !== i) {
      const next = padTo(v.people, Math.max(swapFrom, i) + 1, '');
      [next[swapFrom], next[i]] = [next[i], next[swapFrom]];
      set({ people: next });
    }
    setSwapFrom(null);
  }

  const first = p.future[0];
  const cols = p.future.slice(0, 4);
  const tableZones = first ? first.rows.map((r) => r.zone) : [];

  return (
    <div className="panel nt-box duty-editor">
      <details className="nt-fold" open>
        <summary>🧹 담당 구역{v.enabled ? ' · 켜짐' : ''}</summary>

        <div className="duty-head">
          <h3>{v.rotate ? '매주 한 칸씩 돌아가요' : '늘 같은 장소를 맡아요'}</h3>
          <div className="chip-group" role="group" aria-label="담당 구역 켜기">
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

        <div className="duty-sub">장소와 담당</div>
        <div className="chip-group duty-mode" role="group" aria-label="담당이 돌아가는지">
          <button type="button" className={`chip${!v.rotate ? ' active' : ''}`} disabled={dis} onClick={() => set({ rotate: false })}>
            늘 같은 장소
          </button>
          <button type="button" className={`chip${v.rotate ? ' active' : ''}`} disabled={dis} onClick={() => set({ rotate: true })}>
            매주 한 칸씩 돌아가기
          </button>
        </div>
        <div className="nt-hint">
          {v.rotate
            ? '매주 사람이 한 줄씩 아래 장소로 옮겨 가요(맨 아래 사람은 맨 위로). 아래 표는 다음 회차 그대로예요.'
            : '적은 짝 그대로 매번 같은 장소를 맡아요. 한 분이 두 장소면 이름을 두 줄에 적어요.'}
        </div>
        {first && (
          <div className="duty-next">
            다음 회차 {first.label}
            {v.rotate ? ' — 보이는 순서 그대로 나가요' : ''}
          </div>
        )}

        <div className="duty-grid-head" aria-hidden="true">
          <span />
          <span>장소</span>
          <span />
          <span>사람 이름</span>
          <span />
        </div>
        <div className="duty-grid">
          {Array.from({ length: rowCount }).map((_, i) => {
            const z = v.zones[i];
            const zone = z?.zone ?? '';
            const todo = z?.todo ?? '';
            const name = v.people[i] ?? '';
            const zoneOff = i >= ZONE_MAX;
            const real = i < n; // 화면에만 있는 빈 줄이 아님
            const zoneHint = zoneOff ? '쉬는 차례' : i === 0 ? '장소 (예: 탕비실)' : v.rotate && name && !zone && i >= filled.zones.length ? '비우면 쉬는 차례' : '장소';
            return (
              <div key={i} className={`duty-row${active === i ? ' is-active' : ''}`} onClick={() => setActive(i)} onFocus={() => setActive(i)}>
                <span className="duty-num">{i + 1}</span>
                <input
                  id={`duty-zone-${i}`}
                  className="nt-input duty-in-zone"
                  aria-label={`${i + 1}번째 줄 장소`}
                  maxLength={20}
                  value={zone}
                  disabled={dis || zoneOff}
                  placeholder={zoneHint}
                  onChange={(e) => setZone(i, { zone: e.target.value })}
                />
                <span className="duty-arrow" aria-hidden="true">
                  →
                </span>
                <input
                  id={`duty-person-${i}`}
                  className="nt-input duty-in-person"
                  aria-label={`${i + 1}번째 줄 사람 이름`}
                  maxLength={10}
                  value={name}
                  disabled={dis}
                  placeholder="사람 이름"
                  onChange={(e) => setPerson(i, e.target.value)}
                />
                <span className="duty-tools">
                  <button type="button" className="duty-tool" aria-label="이 줄 위로" disabled={dis || !real || i === 0} onClick={() => moveRow(i, -1)}>
                    ↑
                  </button>
                  <button type="button" className="duty-tool" aria-label="이 줄 아래로" disabled={dis || !real || i >= n - 1} onClick={() => moveRow(i, 1)}>
                    ↓
                  </button>
                  <button
                    type="button"
                    className={`duty-tool${swapFrom === i ? ' is-on' : ''}`}
                    aria-label="사람만 자리 바꾸기 — 두 줄을 차례로 누르세요"
                    title="사람만 자리 바꾸기 — 두 줄을 차례로 누르세요"
                    disabled={dis}
                    onClick={() => swapClick(i)}
                  >
                    ↔
                  </button>
                  <button type="button" className="duty-tool" aria-label="이 줄 지우기" disabled={dis || !real} onClick={() => removeRow(i)}>
                    ✕
                  </button>
                </span>
                {!zoneOff && (zone !== '' || todo !== '') && (
                  <input
                    className="nt-input duty-in-todo"
                    aria-label={`${i + 1}번째 줄 할 일`}
                    maxLength={60}
                    value={todo}
                    disabled={dis}
                    placeholder="할 일 (비워도 돼요 · 팝업에만 보여요)"
                    onChange={(e) => setZone(i, { todo: e.target.value })}
                  />
                )}
              </div>
            );
          })}
        </div>
        {swapFrom !== null && <div className="nt-hint" style={{ marginTop: 6 }}>{v.people[swapFrom] || '이 줄 사람'}과 바꿀 줄의 ↔ 를 눌러 주세요. 같은 걸 다시 누르면 취소돼요.</div>}
        <div className="duty-row-add">
          <button type="button" className="btn btn-ghost" disabled={dis || rowCount >= maxRows} onClick={addRow}>
            + 한 줄 더하기
          </button>
          <span className="nt-hint">
            장소 {filled.zones.length}/{ZONE_MAX} · 사람 {filled.people.length}/{v.rotate ? PEOPLE_MAX : ZONE_MAX}
          </span>
        </div>
        {p.rowProblem && (
          <div className="nt-note tone-warn" style={{ marginTop: 8 }}>
            {p.rowProblem}
          </div>
        )}
        <div className="nt-hint">
          {v.rotate
            ? '사람이 장소보다 많으면 맨 아래 줄은 장소를 비워 두세요(그 주 쉬는 차례). 한 장소에 두 명이면 장소를 두 줄 적어요. 이름이 같은 분은 홍길동A처럼 나눠 적어요.'
            : '한 장소에 두 명이면 장소를 두 줄 적어요(이름은 줄마다). 이름이 같은 분은 홍길동A처럼 나눠 적어요.'}
        </div>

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

        {v.rotate && cols.length > 0 && (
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
