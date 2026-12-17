'use client';

import { useState } from 'react';
import './duty.css';

export type DutyRow = { zone: string; todo: string; names: string[] };

/** 팝업 가운데 창 내용 — 값·콜백은 전부 props(서버를 안 부름). 바깥 틀(.modal-overlay > .modal)은 부르는 쪽이 감쌈. */
export type DutyCardProps = {
  /** 공지 제목(예: '먼지 없애는 날') — 화면엔 "🧹 오늘은 {title}" */
  title: string;
  rows: DutyRow[];
  /** 이번 주 쉬는 차례 사람들 */
  rest: string[];
  /** '오전 9시부터 15분' */
  when: string;
  /** 이번 회차가 집중 청소 주 */
  deep: boolean;
  deepItems: string[];
  deskItems: string[];
  lead: string;
  /** 명단 전체(이름 단추용) */
  people: string[];
  /** false = 늘 같은 장소(글에 '이번 주'를 안 붙임). 없으면 돌아감 */
  rotate?: boolean;
  /** 이 기기에서 고른 이름 — 비었거나 명단에 없으면 "안 고른 기기" */
  me: string;
  /** '여럿이 쓰는 기기예요'를 고른 기기 — 매번 전체 담당표만 */
  shared?: boolean;
  onPick: (name: string) => void;
  onShared: () => void;
  onNotMine: () => void;
  /** 이름 '바꾸기' */
  onChangeMe: () => void;
  onAck: () => void;
};

function namesOf(r: DutyRow): string {
  return r.names.join(', ');
}

export default function DutyCard(p: DutyCardProps) {
  const me = p.me.trim();
  const known = !!me && p.people.includes(me);
  const unset = !p.shared && !known;
  const myRows = known ? p.rows.filter((r) => r.names.includes(me)) : [];
  const isRest = known && p.rest.includes(me);
  const [tableOpen, setTableOpen] = useState(false);
  const showTable = unset || !!p.shared || tableOpen;

  return (
    <div className="duty-card" role="group" aria-label={`오늘은 ${p.title}`}>
      <h2 className="duty-title">🧹 오늘은 {p.title}</h2>

      {known && myRows.length > 0 && (
        <div className="duty-mine">
          <div className="duty-mine-label">오늘 내 구역 · {p.when}</div>
          {myRows.map((r) => (
            <div key={r.zone} className="duty-mine-item">
              <div className="duty-mine-zone">{r.zone}</div>
              {r.todo && <div className="duty-mine-todo">{r.todo}</div>}
            </div>
          ))}
          {myRows.length > 1 && <div className="duty-mine-todo" style={{ marginTop: 8 }}>{p.rotate === false ? '' : '이번 주는 '}구역을 {myRows.length}곳 맡았어요.</div>}
        </div>
      )}

      {known && myRows.length === 0 && (
        <div className="duty-mine is-rest">
          <div className="duty-mine-label">오늘 · {p.when}</div>
          <div className="duty-mine-zone">{p.rotate === false ? '맡은 구역이 없어요' : isRest ? '이번 주 공용 구역은 쉬는 차례예요' : '이번 주는 맡은 구역이 없어요'}</div>
          <div className="duty-mine-todo">그래도 내 자리는 같이 치워요.</div>
        </div>
      )}

      {unset && (
        <div className="duty-mine is-rest">
          <div className="duty-mine-label">오늘 · {p.when}</div>
          <div className="duty-mine-zone">아래 담당표에서 내 구역을 확인해 주세요</div>
        </div>
      )}

      {p.shared && (
        <div className="duty-mine is-rest">
          <div className="duty-mine-label">오늘 · {p.when}</div>
          <div className="duty-mine-zone">오늘의 담당표예요</div>
        </div>
      )}

      {p.deskItems.length > 0 && (
        <div className="duty-section">
          <h3>먼저 내 자리 5분</h3>
          <ul className="duty-list">
            {p.deskItems.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}

      {p.deep && (
        <div className="duty-deep">
          <h3>오늘은 이번 달 집중 청소예요</h3>
          {p.deepItems.length > 0 ? (
            <ul className="duty-list">
              {p.deepItems.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          ) : (
            <div className="duty-lead">다 같이 평소보다 오래 치워요.</div>
          )}
        </div>
      )}

      {showTable && (
        <div className="duty-section">
          <h3>전체 담당표 · {p.when}</h3>
          <div className="duty-table-wrap">
            <table className="duty-table">
              <tbody>
                {p.rows.map((r) => (
                  <tr key={r.zone} className={known && r.names.includes(me) ? 'is-me' : ''}>
                    <th scope="row">
                      {r.zone}
                      {r.todo && <span className="duty-todo">{r.todo}</span>}
                    </th>
                    <td>{namesOf(r) || '-'}</td>
                  </tr>
                ))}
                {p.rest.length > 0 && (
                  <tr className={isRest ? 'is-me' : ''}>
                    <th scope="row">쉬는 차례</th>
                    <td>{p.rest.join(', ')}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {p.lead && <div className="duty-lead" style={{ marginTop: 6 }}>총괄 — {p.lead}</div>}
        </div>
      )}

      {unset && p.people.length > 0 && (
        <div className="duty-who">
          <div className="duty-who-title">저는 누구예요?</div>
          <div className="duty-who-names">
            {p.people.map((n) => (
              <button key={n} type="button" className="btn btn-ghost" onClick={() => p.onPick(n)}>
                {n}
              </button>
            ))}
          </div>
          <div className="duty-who-more">
            <button type="button" className="btn btn-ghost" onClick={p.onShared}>
              여럿이 쓰는 기기예요
            </button>
            <button type="button" className="btn btn-ghost" onClick={p.onNotMine}>
              담당이 아니에요
            </button>
          </div>
          <div className="duty-lead">고른 이름은 이 기기에만 기억해요. 확인만 눌러도 닫혀요(다음 주에 다시 물어봐요).</div>
        </div>
      )}

      {known && (
        <div className="duty-me-line">
          <span>{me}</span>
          <button type="button" className="duty-link" onClick={p.onChangeMe}>
            바꾸기
          </button>
        </div>
      )}

      <div className="duty-actions">
        {!unset && !p.shared && (
          <button type="button" className="btn btn-ghost" onClick={() => setTableOpen((v) => !v)} aria-expanded={tableOpen}>
            전체 담당표 {tableOpen ? '접기' : '보기'}
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={p.onAck}>
          확인했습니다
        </button>
      </div>
    </div>
  );
}
