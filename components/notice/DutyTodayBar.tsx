'use client';

import type { ReactNode } from 'react';
import './duty.css';

/** 홈 맨 위 띠 — 값·콜백은 전부 props. 안내 시각~시작+60분엔 strong(진한 초록). */
export type DutyTodayBarProps = {
  /** 공지 제목('먼지 없애는 날') */
  title: string;
  /** '오전 9시부터 15분' */
  when: string;
  /** 이 기기에서 고른 이름(없으면 '') */
  me: string;
  /** 내 구역 이름들(쉬는 차례·못 정했으면 빈 배열) */
  myZones: string[];
  /** 내가 이번 주 쉬는 차례 */
  resting?: boolean;
  /** 안내 시각 ~ 시작+60분이면 true */
  strong: boolean;
  /** 담당표(팝업)를 다시 열기 */
  onOpen?: () => void;
  /** '오늘 닫기' */
  onClose: () => void;
};

export default function DutyTodayBar(p: DutyTodayBarProps) {
  let text: ReactNode;
  if (p.me && p.myZones.length > 0) {
    text = (
      <>
        🧹 오늘은 {p.title} · 내 구역 <b>{p.myZones.join(', ')}</b> · {p.when}
      </>
    );
  } else if (p.me && p.resting) {
    text = (
      <>
        🧹 오늘은 {p.title} · 이번 주 공용 구역은 쉬는 차례예요 · {p.when}
      </>
    );
  } else {
    text = (
      <>
        🧹 오늘은 {p.title} · {p.when}
      </>
    );
  }
  return (
    <div className={`duty-bar${p.strong ? ' is-strong' : ''}`} role="status">
      <span className="duty-bar-text">{text}</span>
      {p.onOpen && (
        <button type="button" className="duty-bar-btn" onClick={p.onOpen}>
          담당표 보기
        </button>
      )}
      <button type="button" className="duty-bar-btn" onClick={p.onClose}>
        오늘 닫기
      </button>
    </div>
  );
}
