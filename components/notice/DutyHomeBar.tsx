'use client';

/** 홈 맨 위 띠 — 그날만(설계 OR9). 팝업과 같은 값(dutyToday)을 나눠 써서 서버를 더 부르지 않음. [오늘 닫기]는 이 브라우저만. */
import { useEffect, useState } from 'react';
import DutyTodayBar from './DutyTodayBar';
import { DUTY_NONE, DUTY_SHARED, dutyMeIn, readDutyMe, subscribeDutyMe } from './dutyMe';
import { dutyItems, hideDutyBar, isDutyBarHidden, openDuty, subscribeDuty } from './dutyToday';

export default function DutyHomeBar() {
  const [now, setNow] = useState(0); // 0 = 처음 그림(서버와 같게 빈 것)
  useEffect(() => {
    const draw = () => setNow(Date.now());
    draw();
    const un1 = subscribeDuty(draw);
    const un2 = subscribeDutyMe(draw);
    const t = window.setInterval(draw, 30_000);
    return () => {
      un1();
      un2();
      window.clearInterval(t);
    };
  }, []);
  if (!now) return null;
  const today = new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
  const stored = readDutyMe();
  const shown = dutyItems().filter((it) => it.key.endsWith(`@${today}`) && !isDutyBarHidden(it.key) && dutyMeIn(it.people, stored) !== DUTY_NONE);
  return (
    <>
      {shown.map((it) => {
        const who = dutyMeIn(it.people, stored);
        const me = who === DUTY_SHARED ? '' : who;
        return (
          <DutyTodayBar
            key={it.key}
            title={it.title}
            when={it.when}
            me={me}
            myZones={me ? it.rows.filter((r) => r.names.includes(me)).map((r) => r.zone) : []}
            resting={!!me && it.rest.includes(me)}
            strong={now >= it.from && now < it.until}
            onOpen={() => openDuty(it, { manual: true })}
            onClose={() => hideDutyBar(it.key)}
          />
        );
      })}
    </>
  );
}
