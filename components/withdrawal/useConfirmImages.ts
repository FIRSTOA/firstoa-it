'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildCaptureDoc,
  buildFontCss,
  captureInFrame,
  deleteConfirmImages,
  fetchFormHtml,
  fetchSavedConfirmImages,
  formFailText,
  releaseFrame,
  uploadConfirmPage,
} from '@/lib/withdrawal/confirmImage';

/*
 * 반출 보고 새로 쓰는 화면 — 확인서 그림 자동 만들기(설계 docs/tasks/2026-12-01-withdrawal-confirm-image.md I2·I13·I16~I18).
 * 확인서를 고르면 하나씩 차례로: 영업 양식 받기 → 캡처 → 장마다 올리기. 확인서를 빼면 그 그림 지우기 요청.
 *
 * 화면 쪽 약속:
 *  - 확인서마다 **보이는 자리**에 `<iframe sandbox="allow-scripts" ref={(el) => registerFrame(confirmId, el)} />` 를 둔다
 *    (축소 미리보기 transform: scale — 화면 밖·display:none 이면 크롬이 그리기를 멈춰 캡처가 안 끝남). 폭·높이는 캡처 모듈이 정함.
 *  - iframe 이 아직 없으면 차례가 기다렸다가 registerFrame 이 불리는 순간 이어서 함.
 *  - 보내기 단추는 waitUntilIdle() 을 기다린 뒤(최대 30초) 눌림.
 */

export type ConfirmImagePhase =
  | 'queued' // 차례 기다림(다른 확인서가 만드는 중이거나 iframe 자리를 기다림)
  | 'making' // 영업 양식 받기·캡처 중(page/total = 끝난 장 / 전체 — total 0 이면 아직 모름)
  | 'uploading' // 장마다 올리는 중
  | 'ready' // 다 올라감
  | 'failed'; // reason 에 쉬운 말

export interface ConfirmImageState {
  phase: ConfirmImagePhase;
  /** 끝난 장 수(making: 캡처 끝난 장, uploading: 올린 장, ready: = total) */
  page: number;
  total: number;
  reason?: string;
  /** 캡처 시작 시각(13자리 ms) — ready 일 때 */
  batch?: string;
  /** 이 기기에서 방금 만든 그림 미리보기(object URL — 내려받기 없음). 다시 열어 서버에서 되살린 건 비어 있음 */
  localUrls: string[];
  /** 다시 열어 서버에서 되살린 공개 URL(그림은 누를 때만 내려받음) */
  savedUrls: string[];
  /** 알림(로고 못 받음·6장 넘어 잘림·글꼴 못 받음 등 — 만들기는 됨) */
  notes: string[];
}

export interface WaitResult {
  /** 만드는 중·기다리는 것이 하나도 안 남았음 */
  done: boolean;
  /** 실패한 확인서 id(그림 없이 보내요 안내용) */
  failed: string[];
  /** 30초가 지나 기다리기를 멈췄음 */
  timedOut: boolean;
}

export interface UseConfirmImagesOptions {
  /** 보고 id(= 사진 폴더 이름) */
  reportId: string;
  /** 지금 고른 확인서 id 들(순서 = 만드는 차례) */
  confirmIds: readonly string[];
  /** false 면 아무것도 안 함(예: 확인서 흐름 아님) */
  enabled?: boolean;
  /** 이미 저장된 보고에 그림을 "더하기만" 하는 상세 화면용 — 저장됐어도 멈추지 않고, 옛 그림 지우기(서버가 거절함)를 건너뜀 */
  allowSaved?: boolean;
}

const BUSY: ConfirmImagePhase[] = ['queued', 'making', 'uploading'];
const emptyState = (): ConfirmImageState => ({ phase: 'queued', page: 0, total: 0, localUrls: [], savedUrls: [], notes: [] });

export function useConfirmImages({ reportId, confirmIds, enabled = true, allowSaved = false }: UseConfirmImagesOptions) {
  const [states, setStates] = useState<Record<string, ConfirmImageState>>({});
  const statesRef = useRef<Record<string, ConfirmImageState>>({});
  const frames = useRef(new Map<string, HTMLIFrameElement>());
  /** 확인서 → 이번 만들기의 표(바뀌면 하던 일을 버림) */
  const tokens = useRef(new Map<string, number>());
  const aborts = useRef(new Map<string, AbortController>());
  /** 서버 저장소에 이 확인서 파일이 있다고 아는 것(다시 만들 때 새 장을 올리기 전에 지움) */
  const serverHas = useRef(new Set<string>());
  const restored = useRef<Promise<void> | null>(null);
  const savedBoth = useRef(false);
  const running = useRef(false);
  const alive = useRef(true);
  const idsRef = useRef<readonly string[]>(confirmIds);
  idsRef.current = confirmIds;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const allowSavedRef = useRef(allowSaved);
  allowSavedRef.current = allowSaved;

  const patch = useCallback((id: string, next: Partial<ConfirmImageState> | null) => {
    if (!alive.current) return;
    const prev = statesRef.current;
    const copy = { ...prev };
    if (next === null) delete copy[id];
    else copy[id] = { ...(prev[id] ?? emptyState()), ...next };
    statesRef.current = copy;
    setStates(copy);
  }, []);

  const revoke = (s: ConfirmImageState | undefined) => {
    if (s) for (const u of s.localUrls) URL.revokeObjectURL(u);
  };

  const token = (id: string) => tokens.current.get(id) ?? 0;
  const bump = (id: string) => {
    const t = token(id) + 1;
    tokens.current.set(id, t);
    return t;
  };

  // ── 한 확인서 만들기 ─────────────────────────────────────
  const makeOne = useCallback(
    async (id: string, frame: HTMLIFrameElement) => {
      const t = token(id);
      const stale = () => !alive.current || token(id) !== t || !idsRef.current.includes(id);
      const ctl = new AbortController();
      aborts.current.set(id, ctl);
      const fail = (reason: string) => {
        if (!stale()) patch(id, { phase: 'failed', reason, page: 0, total: 0 });
      };
      try {
        revoke(statesRef.current[id]);
        patch(id, { phase: 'making', page: 0, total: 0, reason: undefined, localUrls: [], savedUrls: [], notes: [], batch: undefined });

        const fh = await fetchFormHtml(id);
        if (stale()) return;
        if (!fh.ok) return fail(formFailText(fh));

        let cdoc;
        try {
          cdoc = await buildCaptureDoc(fh.html, window.location.origin);
        } catch (err) {
          return fail(err instanceof Error ? err.message : '영업 양식을 읽지 못했어요');
        }
        if (stale()) return;
        const font = await buildFontCss(cdoc.text);
        if (stale()) return;

        const notes = [...cdoc.notes];
        if (font.failed) notes.push('글꼴을 다 못 받아 글자 모양이 조금 다를 수 있어요');

        const batch = String(Date.now());
        let cap;
        try {
          cap = await captureInFrame(frame, cdoc, font.css, {
            timeoutMs: 30000,
            signal: ctl.signal,
            onProgress: (done, total) => {
              if (!stale()) patch(id, { phase: 'making', page: done, total });
            },
          });
        } catch (err) {
          return fail(err instanceof Error ? err.message : '그림을 못 떴어요');
        } finally {
          releaseFrame(frame);
        }
        if (stale()) return;
        if (cap.truncated) notes.push('확인서가 6장을 넘어 앞 6장만 그림으로 만들었어요');
        const n = cap.blobs.length;
        if (!n) return fail('만들어진 그림이 없어요');

        // 이미 올라가 있던 옛 그림은 새 그림을 다 뜬 뒤(안 뜨면 옛 것을 남기려고) 지우고 새로 올림
        if (serverHas.current.has(id) && !allowSavedRef.current) {
          const del = await deleteConfirmImages(reportId, id);
          if (stale()) return;
          if (!del.ok) return fail(`옛 그림을 지우지 못했어요(${del.error})`);
          serverHas.current.delete(id);
        }
        patch(id, { phase: 'uploading', page: 0, total: n });
        serverHas.current.add(id);
        for (let k = 1; k <= n; k += 1) {
          const up = await uploadConfirmPage({ reportId, confirmId: id, batch, page: k, total: n, blob: cap.blobs[k - 1] });
          if (stale()) return;
          if (!up.ok) return fail(up.error);
          patch(id, { phase: 'uploading', page: k, total: n });
        }
        patch(id, {
          phase: 'ready',
          page: n,
          total: n,
          batch,
          notes,
          localUrls: cap.blobs.map((b) => URL.createObjectURL(b)),
        });
      } catch (err) {
        if (!stale()) fail(err instanceof Error ? err.message : '그림을 만들지 못했어요');
      } finally {
        if (aborts.current.get(id) === ctl) aborts.current.delete(id);
      }
    },
    [patch, reportId],
  );

  // ── 차례 돌리기(하나씩) ─────────────────────────────────────
  const pump = useCallback(async () => {
    if (running.current || !enabledRef.current || savedBoth.current) return;
    running.current = true;
    try {
      if (restored.current) await restored.current;
      for (;;) {
        if (!alive.current || !enabledRef.current || savedBoth.current) return;
        const next = idsRef.current.find((id) => statesRef.current[id]?.phase === 'queued' && frames.current.has(id));
        if (!next) return;
        await makeOne(next, frames.current.get(next) as HTMLIFrameElement);
      }
    } finally {
      running.current = false;
    }
  }, [makeOne]);

  // 처음: 서버에 이미 올라간 그림 되살리기(다시 열었을 때 "준비됨")
  useEffect(() => {
    alive.current = true;
    if (!enabled) return;
    restored.current = (async () => {
      const res = await fetchSavedConfirmImages(reportId);
      if (!alive.current) return;
      if (!res.ok) return; // 못 읽어도 새로 만들면 됨(옛 batch 는 서버가 보낼 때 가려냄)
      if (res.saved && !allowSavedRef.current) {
        savedBoth.current = true; // 그 사이 보고가 저장됨 — 화면이 사진 쪽에서 상세로 보냄
        return;
      }
      for (const img of res.images) {
        serverHas.current.add(img.confirmId);
        const cur = statesRef.current[img.confirmId];
        // 아직 시작 안 한 것(차례 기다림 — pump 는 이 되살리기가 끝나야 시작함)만 ready 로 바꿈
        if (idsRef.current.includes(img.confirmId) && (!cur || cur.phase === 'queued')) {
          patch(img.confirmId, { phase: 'ready', page: img.pages.length, total: img.pages.length, batch: img.batch, savedUrls: img.pages.map((p) => p.url) });
        }
      }
    })();
    void restored.current.then(() => pump());
    return () => {
      alive.current = false;
      for (const c of aborts.current.values()) c.abort();
      for (const s of Object.values(statesRef.current)) revoke(s);
    };
    // 보고 id 가 바뀌는 일은 없음(화면 하나 = 보고 하나)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportId, enabled]);

  // 확인서를 더하거나 뺄 때
  useEffect(() => {
    if (!enabled) return;
    const want = new Set(confirmIds);
    // 뺀 것: 하던 일 버리고 그림 지우기(실패해도 보낼 때 서버가 안 고른 그림은 무시)
    for (const id of Object.keys(statesRef.current)) {
      if (want.has(id)) continue;
      bump(id);
      aborts.current.get(id)?.abort();
      revoke(statesRef.current[id]);
      patch(id, null);
      if (serverHas.current.has(id) && !savedBoth.current) {
        serverHas.current.delete(id);
        void deleteConfirmImages(reportId, id);
      }
    }
    // 더한 것: 차례에 넣음(서버에서 되살리는 중이면 pump 가 그 뒤에 봄)
    let added = false;
    for (const id of confirmIds) {
      if (statesRef.current[id]) continue;
      patch(id, emptyState());
      added = true;
    }
    if (added || confirmIds.length) void pump();
  }, [confirmIds, enabled, patch, pump, reportId]);

  const registerFrame = useCallback(
    (confirmId: string, el: HTMLIFrameElement | null) => {
      if (el) {
        if (frames.current.get(confirmId) === el) return;
        frames.current.set(confirmId, el);
        void pump();
      } else {
        frames.current.delete(confirmId);
      }
    },
    [pump],
  );

  /** 🔄 다시 만들기(사람) — 만드는 중이면 무시 */
  const remake = useCallback(
    (confirmId: string) => {
      const cur = statesRef.current[confirmId];
      if (!idsRef.current.includes(confirmId)) return;
      if (cur && (cur.phase === 'making' || cur.phase === 'uploading')) return;
      bump(confirmId);
      revoke(cur);
      patch(confirmId, { ...emptyState() });
      void pump();
    },
    [patch, pump],
  );

  /** 보내기 전에 부름 — 만드는 중·기다리는 중이면 끝날 때까지(최대 timeoutMs, 기본 30초) */
  const waitUntilIdle = useCallback((timeoutMs = 30000): Promise<WaitResult> => {
    const started = Date.now();
    return new Promise<WaitResult>((resolve) => {
      const look = () => {
        const cur = statesRef.current;
        const ids = idsRef.current;
        const busy = ids.some((id) => cur[id] && BUSY.includes(cur[id].phase));
        const failed = ids.filter((id) => cur[id]?.phase === 'failed');
        if (!busy) return resolve({ done: true, failed, timedOut: false });
        if (Date.now() - started >= timeoutMs) return resolve({ done: false, failed, timedOut: true });
        setTimeout(look, 200);
      };
      look();
    });
  }, []);

  const makingCount = useMemo(() => confirmIds.filter((id) => states[id] && BUSY.includes(states[id].phase)).length, [confirmIds, states]);

  return { states, registerFrame, remake, waitUntilIdle, makingCount };
}
