'use client';

/**
 * 반출 보고 · 사진으로 기기 채우기(확인서 없이 쓰기) — 사진 읽기 결과 상태 + `다시 읽기` 대기열(동시 3장).
 * 설계 docs/tasks/2026-12-02-withdrawal-photo-autofill.md (맨 위 사용자 답 Q2·L2' → L4·L16 → §3-4·§6).
 *
 * - 결과 상태 = 사진 경로 → PhotoReadView(lib/withdrawal/photoPlace.ts — 서버 결과 done·limit·error·off + 화면 reading·lost).
 *   **읽으려고 올린 사진만** 줄이 있음(L2' — `🔢 사진으로 기기 채우기` 로 고른 사진). 보통 사진(`📷 찍기`·`🖼 앨범`·붙여넣기)은 줄 없음.
 * - 올리면서 읽기(POST /api/withdrawal/photo read:true)는 화면(WithdrawalForm uploadFiles)이 올리기 길과 같이 하고, 결과만 onResult 로 넘김.
 *   이 훅은 `다시 읽기`(POST /api/withdrawal/ocr {id, path} — 한 장씩)만 직접 부름. 저절로 다시 읽기 없음(비용 — L14).
 * - 결과를 받으면 onResult(path, view) 만 부름 — 결과 상태에 넣기(put)·카드 넣기는 부르는 쪽이 한 함수(acceptRead)에서
 *   (넣기 **전** 목록으로 "처음 봄" 열쇠를 세야 해서 — photoPlace seenDeviceKeys).
 * - readsRef 는 put 할 때 바로 바뀜(같은 틱에 결과 셋이 와도 앞 결과를 본 뒤 다음 것을 셈). reads(state)는 그리기용.
 * - 사진을 지우면(remove) 그 사진의 결과만 지움 — 카드는 그대로(L16). 지운 사진의 늦게 온 다시 읽기 결과는 버림.
 * - 로그·화면에 읽은 번호를 남기지 않음(console 없음).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { SERIAL_KEY_MIN_LENGTH, WITHDRAWAL_OCR_DEVICES_MAX } from '@/lib/withdrawal/config';
import { sameAssetId } from '@/lib/withdrawal/matchRules';
import { photoDiffNotes, type PhotoDevice, type PhotoDiff, type PhotoReadEntry, type PhotoReadView } from '@/lib/withdrawal/photoPlace';
import { sameSerialExact, sameSerialKey, serialKey } from '@/lib/withdrawal/serialKey';
import type { PhotoLabelDevice, PhotoReadResult } from '@/lib/withdrawal/types';

/** 다시 읽기 동시 요청 수(올리기와 같은 3장) */
const REREAD_PARALLEL = 3;

export type PhotoReads = Readonly<Record<string, PhotoReadView>>;

const READ_STATES = new Set(['done', 'limit', 'error', 'off']);

/** 서버 응답의 read 칸 → 화면 상태(모양이 이상하면 null). done 은 devices 배열이 있어야 함 */
export function toReadView(v: unknown): PhotoReadResult | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as { state?: unknown; kind?: unknown; devices?: unknown; message?: unknown };
  if (typeof o.state !== 'string' || !READ_STATES.has(o.state)) return null;
  if (o.state === 'done') {
    const kind = o.kind === 'label' || o.kind === 'paper' || o.kind === 'other' ? o.kind : 'other';
    // 기기 칸 정리(자산번호 꼴·길이)는 photoPlace 가 쓸 때마다 함 — 여기선 개수만(서버 상한과 같은 10대)
    return { state: 'done', kind, devices: Array.isArray(o.devices) ? (o.devices.slice(0, WITHDRAWAL_OCR_DEVICES_MAX) as PhotoLabelDevice[]) : [] };
  }
  const message = typeof o.message === 'string' ? o.message.slice(0, 200) : '';
  return { state: o.state as 'limit' | 'error' | 'off', message };
}

/**
 * 읽으려고 올린 사진 → photoPlace 가 받는 목록(사진 줄 순서, no = 사진 줄 번호 1부터).
 * withOrphans = 사진 목록에 아직 없는 결과도 끝에 붙임(방금 올려 사진 목록 갱신 전·되살린 직후 사진 목록을 읽기 전 —
 * "처음 봄" 열쇠·또렷함(photoSureFor) 계산용. 화면 숫자·딱지는 false 로).
 */
export function readEntriesOf(photos: readonly { path: string }[], reads: PhotoReads, withOrphans = false): PhotoReadEntry[] {
  const out: PhotoReadEntry[] = [];
  const shown = new Set<string>();
  photos.forEach((p, i) => {
    shown.add(p.path);
    const r = reads[p.path];
    if (r) out.push({ path: p.path, no: i + 1, read: r });
  });
  if (withOrphans) for (const [path, r] of Object.entries(reads)) if (!shown.has(path)) out.push({ path, read: r });
  return out;
}

const serialKeyOf = (s: string) => {
  const k = serialKey(s);
  return k.length >= SERIAL_KEY_MIN_LENGTH ? k : '';
};

/**
 * 카드 값과 사진 값이 다른 칸 → 노란 줄 글(UnitCard photoNotes). 덮지 않고 알리기만(L7①).
 * 그 카드와 같은 기기(자산번호 같음 또는 S/N 열쇠 같음)로 읽은 사진 기기만 봄. 저장 안 함 — 그릴 때마다 계산(새로 고쳐도 같음).
 */
export function photoNotesFor(card: { assetId: string; serial: string }, devices: readonly PhotoDevice[]): string[] {
  const a = card.assetId.trim();
  const s = card.serial.trim();
  if (!a && !s) return [];
  const k = serialKeyOf(s);
  const diffs: PhotoDiff[] = [];
  const seen = new Set<string>();
  const push = (x: PhotoDiff) => {
    const id = `${x.field}:${x.photo}`;
    if (seen.has(id)) return;
    seen.add(id);
    diffs.push(x);
  };
  for (const d of devices) {
    const same = (a !== '' && sameAssetId(a, d.assetId)) || (k !== '' && k === serialKeyOf(d.serial));
    if (!same) continue;
    if (a && d.assetId && !sameAssetId(a, d.assetId)) push({ field: 'assetId', photo: d.assetId, card: a });
    if (s && d.serial && !sameSerialExact(s, d.serial) && !sameSerialKey(s, d.serial)) push({ field: 'serial', photo: d.serial, card: s });
  }
  return photoDiffNotes(diffs);
}

type Options = {
  reportId: string;
  /** 다시 읽기 결과(done·limit·error·off·lost) — 부르는 쪽이 put + 카드 넣기 */
  onResult: (path: string, view: PhotoReadView) => void;
  /** 다시 읽으려는데 그 사이 보고가 저장됨(409 saved) — 부르는 쪽이 사진 목록을 다시 읽어 상세로 */
  onSaved?: () => void;
};

export function usePhotoReads(opts: Options) {
  const [reads, setReads] = useState<PhotoReads>({});
  const readsRef = useRef<PhotoReads>(reads);
  const [rereading, setRereading] = useState(0);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const queue = useRef<string[]>([]);
  const active = useRef(0);
  const ctrls = useRef(new Set<AbortController>());
  /** 지운 사진(늦게 온 다시 읽기 결과를 버림) — 다시 읽기를 누르면 빠짐 */
  const dropped = useRef(new Set<string>());
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const set = ctrls.current;
    return () => {
      alive.current = false;
      set.forEach((c) => c.abort());
      set.clear();
      queue.current = [];
      active.current = 0;
    };
  }, []);

  const commit = useCallback((next: PhotoReads) => {
    readsRef.current = next;
    setReads(next);
  }, []);

  /** 한 장 결과 넣기(바로 readsRef 에) */
  const put = useCallback(
    (path: string, view: PhotoReadView) => {
      dropped.current.delete(path);
      commit({ ...readsRef.current, [path]: view });
    },
    [commit],
  );

  /** 사진을 지웠을 때 — 그 사진 결과만 지움(카드는 그대로, L16) */
  const remove = useCallback(
    (paths: readonly string[]) => {
      const cur = readsRef.current;
      let changed = false;
      const next: Record<string, PhotoReadView> = { ...cur };
      for (const p of paths) {
        dropped.current.add(p);
        queue.current = queue.current.filter((q) => q !== p);
        if (p in next) {
          delete next[p];
          changed = true;
        }
      }
      if (changed) commit(next);
      setRereading(queue.current.length + active.current);
    },
    [commit],
  );

  /** 되살리기 — 브라우저 기억의 결과 통째로(reading 은 draftStorage 가 이미 lost 로 바꿔 줌) */
  const replaceAll = useCallback(
    (next: Record<string, PhotoReadView>) => {
      commit({ ...next });
    },
    [commit],
  );

  const runOne = useCallback(async (path: string) => {
    const ctrl = new AbortController();
    ctrls.current.add(ctrl);
    let view: PhotoReadView;
    let saved = false;
    try {
      const res = await fetch('/api/withdrawal/ocr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: optsRef.current.reportId, path }),
        signal: ctrl.signal,
        cache: 'no-store',
      });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      const b = body as { ok?: unknown; read?: unknown; error?: unknown; saved?: unknown } | null;
      const read = b && b.ok === true ? toReadView(b.read) : null;
      if (read) view = read;
      else if (b && b.ok === false) {
        saved = b.saved === true;
        view = { state: 'error', message: typeof b.error === 'string' && b.error ? b.error.slice(0, 200) : `다시 읽지 못했어요(HTTP ${res.status}) — 잠시 뒤 다시 눌러 주세요.` };
      } else view = { state: 'error', message: `다시 읽기 응답을 못 읽었어요(HTTP ${res.status}) — 잠시 뒤 다시 눌러 주세요.` };
    } catch {
      if (ctrl.signal.aborted) return;
      view = { state: 'lost', message: '연결이 끊겨 결과를 못 받았어요 — 다시 읽기를 눌러 주세요.' };
    } finally {
      ctrls.current.delete(ctrl);
    }
    if (!alive.current || dropped.current.has(path)) return;
    optsRef.current.onResult(path, view);
    if (saved) optsRef.current.onSaved?.();
  }, []);

  const pump = useCallback(() => {
    while (alive.current && active.current < REREAD_PARALLEL && queue.current.length) {
      const path = queue.current.shift()!;
      active.current++;
      void runOne(path).finally(() => {
        active.current = Math.max(0, active.current - 1);
        if (!alive.current) return;
        setRereading(queue.current.length + active.current);
        pump();
      });
    }
    setRereading(queue.current.length + active.current);
  }, [runOne]);

  /** `다시 읽기` — 못 읽음·한도·끊김 사진 한 장(읽는 중·대기 중이면 무시) */
  const reread = useCallback(
    (path: string) => {
      const cur = readsRef.current[path];
      if (cur?.state === 'reading' || queue.current.includes(path)) return;
      dropped.current.delete(path);
      commit({ ...readsRef.current, [path]: { state: 'reading' } });
      queue.current.push(path);
      pump();
    },
    [commit, pump],
  );

  return { reads, readsRef, put, remove, replaceAll, reread, rereading };
}
