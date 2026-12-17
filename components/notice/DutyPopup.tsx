'use client';

/**
 * '오늘은 먼지 없애는 날' 팝업 — Shell 이 있는 모든 화면에 한 번(설계 docs/tasks/2026-12-17-duty-rotation.md OR8·§6).
 * - 안내 시각 ~ 시작 60분 뒤, 하루 한 번, [확인했습니다] 전까지. 앱을 켜 둔 채 그 시각이 되어도 뜸(30초마다 브라우저 시계만 봄).
 * - 쓰던 일을 막지 않음: 다른 창이 열려 있거나 입력칸에 커서가 있으면 기다렸다가 뜸.
 * - 오류가 나도 화면 전체가 죽지 않게 막이(Guard)로 감쌈. 처음 그림은 늘 빈 것.
 */
import { Component, useEffect, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { createPortal } from 'react-dom';
import { NOTICE_DUTY_POPUP_ENABLED } from '@/lib/notice/config';
import { DUTY_NONE, DUTY_SHARED, dutyMeIn, readDutyMe, rememberDutyMe, subscribeDutyMe } from './dutyMe';
import { ackDuty, closeDuty, dutyItems, dutyOpen, ensureDutyFresh, isDutyAcked, openDuty, subscribeDuty } from './dutyToday';

// 담당이 있는 날에만 받음(모든 화면의 첫 JS 를 안 키움)
const DutyCard = dynamic(() => import('./DutyCard'), { ssr: false });

const TICK_MS = 30_000;

/** 지금 띄우면 방해되는가 — 다른 창·열린 메뉴 서랍·입력 중 */
function isBusy(): boolean {
  if (document.querySelector('.modal-overlay.open:not(.duty-overlay), .sidebar.open')) return true;
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !/^(button|submit|checkbox|radio|reset|range|color|file)$/.test((el as HTMLInputElement).type);
}

class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  componentDidCatch() {
    console.warn('[duty] 팝업을 그리지 못함');
  }
  render() {
    return this.state.broken ? null : this.props.children;
  }
}

function Popup() {
  const pathname = usePathname();
  const [, redraw] = useState(0);
  // 설명서는 로그인 예외로 열리는 화면 — 부르지도 띄우지도 않음
  const off = !NOTICE_DUTY_POPUP_ENABLED || pathname.startsWith('/manual');

  useEffect(() => {
    const draw = () => redraw((n) => n + 1);
    const un1 = subscribeDuty(draw);
    const un2 = subscribeDutyMe(draw);
    return () => {
      un1();
      un2();
    };
  }, []);

  useEffect(() => {
    if (off) return;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      ensureDutyFresh(now);
      if (dutyOpen()) return;
      const stored = readDutyMe();
      const it = dutyItems().find((x) => now >= x.from && now < x.until && !isDutyAcked(x.key) && dutyMeIn(x.people, stored) !== DUTY_NONE);
      if (it && !isBusy()) openDuty(it);
    };
    let soon = 0;
    const checkSoon = () => {
      window.clearTimeout(soon);
      soon = window.setTimeout(check, 700);
    };
    const first = window.setTimeout(check, 2000);
    const timer = window.setInterval(check, TICK_MS);
    const un = subscribeDuty(checkSoon); // 읽기가 끝나면 바로 한 번
    document.addEventListener('visibilitychange', check);
    document.addEventListener('focusout', checkSoon); // 입력칸에서 나오면 기다리던 창을 띄움
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(soon);
      window.clearInterval(timer);
      un();
      document.removeEventListener('visibilitychange', check);
      document.removeEventListener('focusout', checkSoon);
    };
  }, [off]);

  const cur = dutyOpen();
  // 저절로 뜬 창은 다른 탭에서 확인했으면 같이 닫힘
  const gone = !!cur && !cur.preview && !cur.manual && isDutyAcked(cur.item.key);
  useEffect(() => {
    if (gone) closeDuty();
  }, [gone]);
  if (!cur || gone) return null;

  const { item, preview } = cur;
  const me = dutyMeIn(item.people, readDutyMe());
  const done = () => {
    if (!preview) ackDuty(item.key);
    closeDuty();
  };
  return createPortal(
    <div className="modal-overlay open duty-overlay" role="dialog" aria-modal="true" aria-label={`오늘은 ${item.title}`}>
      <div className="modal duty-modal">
        {preview && <div className="duty-preview-note">미리 보기예요 — 내 화면에만 보여요.</div>}
        <DutyCard
          title={item.title}
          rows={item.rows}
          rest={item.rest}
          when={item.when}
          deep={item.deep}
          deepItems={item.deepItems}
          deskItems={item.deskItems}
          lead={item.lead}
          people={item.people}
          rotate={item.rotate}
          me={me === DUTY_SHARED || me === DUTY_NONE ? '' : me}
          shared={me === DUTY_SHARED}
          onPick={rememberDutyMe}
          onShared={() => rememberDutyMe(DUTY_SHARED)}
          onNotMine={() => {
            rememberDutyMe(DUTY_NONE);
            done();
          }}
          onChangeMe={() => rememberDutyMe('')}
          onAck={done}
        />
      </div>
    </div>,
    document.body,
  );
}

export default function DutyPopup() {
  return (
    <Guard>
      <Popup />
    </Guard>
  );
}
