'use client';

import { useEffect, useRef, useState } from 'react';

/** 사람이 이만큼 손대지 않으면 자동 새로 고침을 멈춤 */
export const ATTENTION_IDLE_MS = 15 * 60_000;
/**
 * 멈춘 뒤 손대서 깨울 때 잠깐 기다렸다 부름 — 누르는 도중(pointerdown~손 뗌)에 화면 글자·높이가 바뀌면
 * 손가락 아래 단추가 바뀌어 다른 게 눌릴 수 있어서(핸드폰). 탭이 다시 보일 때는 바로.
 */
const INPUT_WAKE_DELAY_MS = 500;

/**
 * "사람이 쓰는 중" 신호 — 화면 안 어디서든(capture), 막지 않게(passive).
 * scroll 은 일부러 뺌: 목록을 다시 그려 위쪽 높이가 바뀌면 브라우저가 스크롤 위치를 저절로 맞추며(scroll anchoring) scroll 을 쏘아서,
 * 아무도 없는데 "손댐"으로 셀 수 있음. 사람이 굴리는 스크롤은 wheel·touchstart·keydown·pointerdown(스크롤 막대)으로 잡힘.
 */
const INPUT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

interface AttentivePollingOptions {
  /**
   * 마지막으로 부른 시각(ms) — 화면이 따로 부르는 경우(열 때·🔄·저장 뒤)도 같이 세고 싶을 때.
   * 없으면 이 훅이 부른 시각만 셈(훅이 붙은 순간 = 화면이 열 때 한 번 부른 것으로 봄).
   */
  lastRunAt?: () => number;
}

/**
 * 자동 새로 고침 — intervalMs 마다 run 을 부르되 ① 탭이 보이고 ② 마지막 사람 입력 뒤 15분 안일 때만.
 * (2026-12-01: 출고 준비·확인서 목록을 켜 둔 PC 가 밤새 1분마다 돌아 Supabase·영업 웹앱 전송량을 썼음)
 * 멈춘 뒤 사람이 다시 손대거나 탭이 다시 보이면, 건너뛴 차례가 있었거나 마지막으로 부른 지 한 주기가 지났을 때만
 * 바로 한 번 부르고 주기를 거기서 다시 셈(같은 순간 두 번 부르지 않음). 화면이 열 때 처음 읽기·사람이 누른 다시 읽기는 화면이 직접 부름.
 * paused = 보이는데 손대지 않아 멈춘 상태(화면 위 띠용).
 */
export function useAttentivePolling(run: () => void, intervalMs: number, opts: AttentivePollingOptions = {}): { paused: boolean } {
  const runRef = useRef(run);
  runRef.current = run;
  const lastRunAtRef = useRef(opts.lastRunAt);
  lastRunAtRef.current = opts.lastRunAt;
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    let lastInput = Date.now();
    let ownLastRun = Date.now();
    let missed = false; // 멈춰서 건너뛴 차례가 있음
    let timer = 0;
    let wakeTimer = 0;

    const visible = () => document.visibilityState === 'visible';
    const lastRun = () => Math.max(ownLastRun, lastRunAtRef.current?.() ?? 0);
    const fire = () => {
      ownLastRun = Date.now();
      runRef.current();
    };
    const tick = () => {
      if (visible() && Date.now() - lastInput < ATTENTION_IDLE_MS) {
        missed = false;
        setPaused(false);
        fire();
        return;
      }
      missed = true;
      if (visible()) setPaused(true);
    };
    const start = () => {
      window.clearInterval(timer);
      timer = window.setInterval(tick, intervalMs);
    };
    const wake = () => {
      if (!visible()) return;
      const stale = Date.now() - lastRun() >= intervalMs;
      if (!missed && !stale) return; // 멈춘 적 없고 아직 한 주기 안 — 할 일 없음
      missed = false;
      setPaused(false);
      if (stale) fire(); // 화면이 방금 따로 불렀으면(🔄 등) 또 부르지 않고 주기만 다시 셈
      start();
    };
    // 자주 오는 신호(pointermove)라 평소엔 시각만 적음 — 멈춰 있을 때만, 한 번만 깨움 예약
    const onInput = () => {
      lastInput = Date.now();
      if (missed && !wakeTimer) {
        wakeTimer = window.setTimeout(() => {
          wakeTimer = 0;
          wake();
        }, INPUT_WAKE_DELAY_MS);
      }
    };
    const onVisibility = () => {
      if (!visible()) return;
      lastInput = Date.now(); // 탭을 다시 연 것도 사람이 돌아온 것
      wake();
    };

    start();
    for (const ev of INPUT_EVENTS) window.addEventListener(ev, onInput, { capture: true, passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(wakeTimer);
      for (const ev of INPUT_EVENTS) window.removeEventListener(ev, onInput, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [intervalMs]);

  return { paused };
}
