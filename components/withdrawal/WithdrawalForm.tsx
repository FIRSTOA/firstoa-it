'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { submitWithdrawalReport } from '@/app/withdrawal/actions';
import PasteDropZone from '@/components/PasteDropZone';
import PhotoLightbox from '@/components/PhotoLightbox';
import { resizeImageFile } from '@/lib/imageResize';
import {
  WITHDRAWAL_FIELD_MAX,
  WITHDRAWAL_KAKAO_ENABLED,
  WITHDRAWAL_KAKAO_ROOM,
  WITHDRAWAL_MAX_UNITS,
  WITHDRAWAL_PHOTO_MAX_BYTES,
  WITHDRAWAL_PHOTO_MAX_COUNT,
  WITHDRAWAL_PHOTO_MAX_DIM,
  WITHDRAWAL_PHOTO_QUALITY,
  WITHDRAWAL_REASON_CHIPS,
} from '@/lib/withdrawal/config';
import { checkUnitAgainstRecord, duplicateUnitProblems } from '@/lib/withdrawal/matchRules';
import { buildWithdrawalMessage, isValidYmd, kstToday } from '@/lib/withdrawal/message';
import type {
  RentalCandidate,
  RentalLookupResult,
  WithdrawalDraft,
  WithdrawalPhoto,
  WithdrawalReport,
  WithdrawalSubmitFail,
} from '@/lib/withdrawal/types';
import { loadAuthor, loadDraft, removeDraft, saveAuthor, saveDraft, type StoredHead } from './draftStorage';
import WithdrawalDetail, { type WithdrawalNotice } from './WithdrawalDetail';
import PhotoStrip from './ui/PhotoStrip';
import type { LookupView } from './ui/RentalMatchBox';
import SendPreview, { TestModeBand } from './ui/SendPreview';
import UnitCard, { type UnitFields } from './ui/UnitCard';

/** 입력 멈추고 이만큼 뒤에 임대리스트 찾기(설계 W5) */
const LOOKUP_DELAY_MS = 450;
const PHOTO_PARALLEL = 3;
const MSG_MISSING_TABLE =
  '반출 보고 표가 아직 없어요 — Supabase SQL Editor 에서 supabase/withdrawal_schema.sql 을 먼저 실행해 주세요. 실행하기 전엔 사진도 올릴 수 없어요.';

type Unit = UnitFields & {
  /** 화면 안에서만 쓰는 열쇠(서버 기기 열쇠와 다름) */
  uid: string;
  chosen: RentalCandidate | null;
  lookup: LookupView;
  /** 이 찾기 결과가 어떤 입력으로 나온 것인지(늦게 온 응답 버리기) */
  lookupQ: string;
  showNoMatch: boolean;
  /** 보내기 때 서버가 돌려준 이 기기 문제(badUnits·needRecheck) — 칸을 고치면 지움 */
  serverMsg: string;
};

type SectionKey = 'photos' | 'units' | 'people' | 'preview';
type Problem = { sec: SectionKey; text: string; unit?: number };

let uidSeq = 0;
const newUid = () => `u${Date.now().toString(36)}${(uidSeq++).toString(36)}`;
const blankUnit = (category: UnitFields['category'] = ''): Unit => ({
  uid: newUid(),
  category,
  model: '',
  assetId: '',
  serial: '',
  broken: false,
  notInList: false,
  chosen: null,
  lookup: { status: 'idle' },
  lookupQ: '',
  showNoMatch: false,
  serverMsg: '',
});
const queryOf = (assetId: string, serial: string) => `${assetId.trim().toUpperCase()}|${serial.trim()}`;
const blankHead = (): StoredHead => ({
  reportDate: kstToday(),
  company: '',
  companyFull: '',
  region: '',
  leaseNo: '',
  requester: '',
  reasonChip: '',
  reasonText: '',
  author: '',
});

/** 사유 = 칩 + 글(서버엔 한 칸) */
const composeReason = (h: StoredHead) => [h.reasonChip, h.reasonText.trim()].filter(Boolean).join(' — ');

const CHOSEN_PROBLEM: Record<NonNullable<ReturnType<typeof checkUnitAgainstRecord>>, string> = {
  asset_differs: '적은 자산번호가 고른 기록과 달라요 — 번호를 고치거나 다시 골라 주세요.',
  serial_differs: '적은 S/N 이 고른 기록과 달라요 — S/N 을 고치거나 다시 골라 주세요.',
  no_common: '자산번호·S/N 이 고른 기록과 이어지지 않아요 — 다시 골라 주세요.',
};

function chosenProblemOf(u: Unit): string | null {
  if (!u.chosen) return null;
  const p = checkUnitAgainstRecord({ assetId: u.assetId, serial: u.serial }, u.chosen);
  return p ? CHOSEN_PROBLEM[p] : null;
}

const approxBytes = (base64: string) => Math.floor((base64.length * 3) / 4);

/**
 * 새 반출 보고(/withdrawal/new?id=) — 사진 → 기기 → 업체·사람 → 확인 → 보내기 → 결과(상세 화면 그대로).
 * - id 는 서버가 정해 주소에 둠 → 새로 고쳐도 올린 사진은 저장소에서 다시 읽고, 칸은 이 기기 브라우저 기억에서 되살림.
 * - 임대리스트 찾기 = 일반 API(입력 멈추고 0.45초 뒤, 앞 요청 취소). error 는 none 이 아님 → 다시 찾기·보내기 막음.
 * - 보내기 = submitWithdrawalReport 하나(시험 여부·카톡 글·매칭 다시 확인은 서버가 정함).
 */
export default function WithdrawalForm({
  id,
  people,
  notice,
  missingTable: missingTableAtStart = false,
}: {
  id: string;
  people: string[];
  notice?: string;
  /** 페이지가 보고 표를 읽어 보니 표가 없음(SQL 전) */
  missingTable?: boolean;
}) {
  const router = useRouter();
  const [head, setHead] = useState<StoredHead>(blankHead);
  const [units, setUnits] = useState<Unit[]>(() => [blankUnit()]);
  const [restored, setRestored] = useState(false);
  const [restoredNote, setRestoredNote] = useState('');
  const [origin, setOrigin] = useState('');

  const [photos, setPhotos] = useState<WithdrawalPhoto[]>([]);
  const [photosLoading, setPhotosLoading] = useState(true);
  const [photoErrors, setPhotoErrors] = useState<string[]>([]);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [missingTable, setMissingTable] = useState(missingTableAtStart);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [result, setResult] = useState<{ report: WithdrawalReport; notice: WithdrawalNotice } | null>(null);

  const camRef = useRef<HTMLInputElement>(null);
  const albumRef = useRef<HTMLInputElement>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const aborts = useRef(new Map<string, AbortController>());
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const t = timers.current;
    const a = aborts.current;
    return () => {
      alive.current = false;
      t.forEach((x) => clearTimeout(x));
      a.forEach((x) => x.abort());
    };
  }, []);

  // ── 임대리스트 찾기 ────────────────────────────────────────
  const runLookup = useCallback(async (uid: string, assetId: string, serial: string) => {
    const q = queryOf(assetId, serial);
    aborts.current.get(uid)?.abort();
    if (!assetId.trim() && !serial.trim()) {
      setUnits((prev) => prev.map((u) => (u.uid === uid ? { ...u, lookup: { status: 'idle' }, lookupQ: q } : u)));
      return;
    }
    const ctrl = new AbortController();
    aborts.current.set(uid, ctrl);
    setUnits((prev) => prev.map((u) => (u.uid === uid ? { ...u, lookup: { status: 'loading' }, lookupQ: q } : u)));
    let result: RentalLookupResult;
    try {
      const res = await fetch('/api/withdrawal/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId: assetId.trim(), serial: serial.trim() }),
        signal: ctrl.signal,
        cache: 'no-store',
      });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      result =
        body && typeof body === 'object' && 'state' in body
          ? (body as RentalLookupResult)
          : { state: 'error', error: `임대리스트 찾기 응답을 못 읽었어요(HTTP ${res.status}) — 다시 찾아 주세요.` };
    } catch {
      if (ctrl.signal.aborted) return; // 새 입력으로 바뀜
      result = { state: 'error', error: '연결이 끊겨 임대리스트를 못 찾았어요 — 다시 찾아 주세요.' };
    }
    if (aborts.current.get(uid) === ctrl) aborts.current.delete(uid);
    if (!alive.current) return;
    setUnits((prev) => prev.map((u) => (u.uid === uid && u.lookupQ === q ? { ...u, lookup: { status: 'done', result } } : u)));
  }, []);

  const scheduleLookup = useCallback(
    (uid: string, assetId: string, serial: string) => {
      const old = timers.current.get(uid);
      if (old) clearTimeout(old);
      aborts.current.get(uid)?.abort();
      timers.current.set(
        uid,
        setTimeout(() => {
          timers.current.delete(uid);
          void runLookup(uid, assetId, serial);
        }, LOOKUP_DELAY_MS),
      );
    },
    [runLookup],
  );

  // ── 처음: 브라우저 기억 되살리기 + 사진 목록 ──────────────────
  const loadPhotos = useCallback(async () => {
    setPhotosLoading(true);
    try {
      const res = await fetch(`/api/withdrawal/photo?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
      const body = (await res.json().catch(() => null)) as
        | { ok: true; photos: WithdrawalPhoto[]; saved: boolean }
        | { ok: false; error: string; missingTable?: true; saved?: true }
        | null;
      if (!alive.current) return;
      if (!body) {
        setPhotoErrors([`사진 목록을 못 읽었어요(HTTP ${res.status}) — 🔄 사진 다시 읽기를 눌러 주세요.`]);
      } else if (body.ok) {
        if (body.saved) {
          // 그 사이 이 보고가 저장됨(다른 창 등) → 상세로
          removeDraft(id);
          router.replace(`/withdrawal/${id}`);
          return;
        }
        setPhotos(body.photos);
        setPhotoErrors([]);
      } else if (body.missingTable) {
        setMissingTable(true);
      } else {
        setPhotoErrors([body.error]);
      }
    } catch {
      if (alive.current) setPhotoErrors(['연결이 끊겨 사진 목록을 못 읽었어요 — 🔄 사진 다시 읽기를 눌러 주세요.']);
    } finally {
      if (alive.current) setPhotosLoading(false);
    }
  }, [id, router]);

  useEffect(() => {
    setOrigin(window.location.origin);
    const d = loadDraft(id);
    if (d) {
      setHead({ ...blankHead(), ...d.head, reportDate: isValidYmd(d.head.reportDate) ? d.head.reportDate : kstToday() });
      const restoredUnits = d.units.length
        ? d.units.slice(0, WITHDRAWAL_MAX_UNITS).map((s) => ({ ...blankUnit(), ...s, chosen: s.chosen ?? null }))
        : [blankUnit()];
      setUnits(restoredUnits);
      // 고른 기록은 그대로, 후보 목록은 다시 찾음
      for (const u of restoredUnits) if (u.assetId.trim() || u.serial.trim()) void runLookup(u.uid, u.assetId, u.serial);
      setRestoredNote('이 기기에서 쓰던 내용을 되살렸어요.');
    } else {
      const remembered = loadAuthor();
      if (remembered) setHead((h) => ({ ...h, author: remembered }));
    }
    setRestored(true);
    void loadPhotos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // 칸이 바뀌면 브라우저에 기억(보내면 지움)
  useEffect(() => {
    if (!restored || result) return;
    const t = setTimeout(() => {
      saveAuthor(head.author);
      const hasContent =
        photos.length > 0 ||
        [head.company, head.companyFull, head.region, head.leaseNo, head.requester, head.reasonChip, head.reasonText].some((v) => v.trim()) ||
        units.some((u) => u.assetId.trim() || u.serial.trim() || u.model.trim() || u.category || u.chosen || u.notInList || u.broken);
      if (!hasContent) {
        removeDraft(id); // 빈 새 보고는 "쓰던 보고"로 남기지 않음
        return;
      }
      saveDraft({
        v: 1,
        id,
        savedAt: Date.now(),
        photoCount: photos.length,
        head,
        units: units.map((u) => ({
          category: u.category,
          model: u.model,
          assetId: u.assetId,
          serial: u.serial,
          broken: u.broken,
          notInList: u.notInList,
          chosen: u.chosen,
        })),
      });
    }, 400);
    return () => clearTimeout(t);
  }, [restored, result, id, head, units, photos.length]);

  // ── 사진 ───────────────────────────────────────────────────
  async function onFiles(files: File[]) {
    if (!files.length || missingTable) return;
    const room = WITHDRAWAL_PHOTO_MAX_COUNT - photos.length;
    const errs: string[] = [];
    let list = files;
    if (room <= 0) {
      setPhotoErrors([`사진은 한 보고에 ${WITHDRAWAL_PHOTO_MAX_COUNT}장까지예요.`]);
      return;
    }
    if (list.length > room) {
      errs.push(`사진은 한 보고에 ${WITHDRAWAL_PHOTO_MAX_COUNT}장까지라 앞의 ${room}장만 올려요.`);
      list = list.slice(0, room);
    }
    let done = 0;
    let savedElsewhere = false;
    setUploading({ done: 0, total: list.length });
    const one = async (file: File, n: number) => {
      try {
        let img = await resizeImageFile(file, WITHDRAWAL_PHOTO_MAX_DIM, WITHDRAWAL_PHOTO_QUALITY);
        if (approxBytes(img.base64) > WITHDRAWAL_PHOTO_MAX_BYTES) img = await resizeImageFile(file, 1400, 0.7);
        const res = await fetch('/api/withdrawal/photo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, base64: img.base64, mediaType: 'image/jpeg' }),
        });
        const body = (await res.json().catch(() => null)) as
          | { ok: true; photo: WithdrawalPhoto }
          | { ok: false; error: string; missingTable?: true; saved?: true }
          | null;
        if (body?.ok) {
          setPhotos((prev) =>
            [...prev.filter((p) => p.path !== body.photo.path), body.photo].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
          );
        } else if (body && !body.ok) {
          if (body.missingTable) setMissingTable(true);
          if (body.saved) savedElsewhere = true;
          errs.push(`${n}번째 사진: ${body.error}`);
        } else errs.push(`${n}번째 사진: 올리기 응답을 못 읽었어요(HTTP ${res.status}).`);
      } catch (err) {
        errs.push(`${n}번째 사진을 못 올렸어요 — ${err instanceof Error ? err.message : '연결이 끊겼어요'}`);
      }
      done++;
      if (alive.current) setUploading({ done, total: list.length });
    };
    for (let i = 0; i < list.length; i += PHOTO_PARALLEL) {
      await Promise.all(list.slice(i, i + PHOTO_PARALLEL).map((f, k) => one(f, i + k + 1)));
    }
    if (!alive.current) return;
    setUploading(null);
    setPhotoErrors(errs);
    if (savedElsewhere) void loadPhotos(); // 저장된 보고면 상세로 보냄
  }

  async function removePhoto(path: string) {
    if (!confirm('이 사진을 지울까요?')) return;
    try {
      const res = await fetch('/api/withdrawal/photo', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, paths: [path] }),
      });
      const body = (await res.json().catch(() => null)) as
        | { ok: true; photos: WithdrawalPhoto[] }
        | { ok: false; error: string; saved?: true }
        | null;
      if (body?.ok) {
        setPhotos(body.photos);
        setPhotoErrors([]);
      } else setPhotoErrors([body?.error ?? `사진을 못 지웠어요(HTTP ${res.status}).`]);
    } catch {
      setPhotoErrors(['연결이 끊겨 사진을 못 지웠어요 — 다시 해 주세요.']);
    }
  }

  // ── 기기 ───────────────────────────────────────────────────
  function patchUnit(uid: string, patch: Partial<UnitFields>) {
    const cur = units.find((u) => u.uid === uid);
    if (!cur) return;
    const next = { ...cur, ...patch };
    const idChanged = patch.assetId !== undefined || patch.serial !== undefined;
    setUnits((prev) =>
      prev.map((u) =>
        u.uid === uid
          ? {
              ...u,
              ...patch,
              serverMsg: '',
              // 번호를 바꾸면 "맞는 기록이 없어요" 펼침은 접음
              showNoMatch: idChanged ? false : u.showNoMatch,
            }
          : u,
      ),
    );
    // 같은 값으로 되돌아와도 다시 찾음 — 앞 글자로 잡아 둔 찾기(타이머)가 늦게 돌아 엉뚱한 결과를 남기지 않게
    if (idChanged) scheduleLookup(uid, next.assetId, next.serial);
  }

  function chooseRecord(uid: string, c: RentalCandidate) {
    const u = units.find((x) => x.uid === uid);
    if (!u) return;
    const fills: string[] = [];
    const patch: Partial<Unit> = {};
    if (!u.assetId.trim() && c.assetCode) {
      fills.push(`· 자산번호: ${c.assetCode}`);
      patch.assetId = c.assetCode.toUpperCase().slice(0, WITHDRAWAL_FIELD_MAX.assetId);
    }
    if (!u.serial.trim() && c.serial) {
      fills.push(`· S/N: ${c.serial}`);
      patch.serial = c.serial.slice(0, WITHDRAWAL_FIELD_MAX.serial);
    }
    if (u.category && c.category && u.category !== c.category) {
      fills.push(`· 품목: ${c.category} (지금 ${u.category})`);
      patch.category = c.category;
    }
    // 비어 있는 칸을 기록 값으로 채울 때는 한 번 더 확인(설계 W6). 아니요 = 채우지 않고 기록만 붙임
    const fill = fills.length === 0 || confirm(`이 기록의 값으로 칸을 채울까요?\n${fills.join('\n')}\n\n[취소]를 누르면 칸은 그대로 두고 기록만 이어요.`);
    const apply: Partial<Unit> = fill ? patch : {};
    if (!u.category && c.category) apply.category = c.category;
    if (!u.model.trim()) {
      const m = [c.maker, c.model].filter(Boolean).join(' ').trim();
      if (m) apply.model = m.slice(0, WITHDRAWAL_FIELD_MAX.model);
    }
    const next = { ...u, ...apply };
    setUnits((prev) =>
      prev.map((x) => (x.uid === uid ? { ...x, ...apply, chosen: c, notInList: false, showNoMatch: false, serverMsg: '' } : x)),
    );
    if (queryOf(next.assetId, next.serial) !== u.lookupQ) scheduleLookup(uid, next.assetId, next.serial);
  }

  function unchoose(uid: string) {
    setUnits((prev) => prev.map((u) => (u.uid === uid ? { ...u, chosen: null, serverMsg: '' } : u)));
  }

  function retryLookup(uid: string) {
    const u = units.find((x) => x.uid === uid);
    if (u) void runLookup(uid, u.assetId, u.serial);
  }

  function addUnit() {
    if (units.length >= WITHDRAWAL_MAX_UNITS) return;
    const last = units[units.length - 1];
    setUnits((prev) => [...prev, blankUnit(last?.category ?? '')]);
    setTimeout(() => document.getElementById(`wd-unit-${units.length}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  }

  function removeUnit(uid: string) {
    const u = units.find((x) => x.uid === uid);
    if (!u) return;
    const has = u.assetId.trim() || u.serial.trim() || u.model.trim() || u.chosen;
    if (has && !confirm('이 기기를 빼까요? 적은 내용이 지워져요.')) return;
    const t = timers.current.get(uid);
    if (t) clearTimeout(t);
    aborts.current.get(uid)?.abort();
    setUnits((prev) => (prev.length > 1 ? prev.filter((x) => x.uid !== uid) : prev));
  }

  // ── 업체·사람 ─────────────────────────────────────────────
  const setH = (patch: Partial<StoredHead>) => setHead((h) => ({ ...h, ...patch }));
  const firstRecord = units.find((u) => u.chosen)?.chosen ?? null;
  const fillFromRecord = firstRecord
    ? {
        company: head.company.trim() ? head.company : firstRecord.vendor.slice(0, WITHDRAWAL_FIELD_MAX.company),
        companyFull: firstRecord.vendor.slice(0, WITHDRAWAL_FIELD_MAX.companyFull),
        region: firstRecord.region.slice(0, WITHDRAWAL_FIELD_MAX.region),
        leaseNo: firstRecord.seq.slice(0, WITHDRAWAL_FIELD_MAX.leaseNo),
      }
    : null;
  const fillDiffers =
    !!fillFromRecord &&
    (fillFromRecord.company !== head.company ||
      fillFromRecord.companyFull !== head.companyFull ||
      fillFromRecord.region !== head.region ||
      fillFromRecord.leaseNo !== head.leaseNo);
  const peopleChoices = useMemo(() => [...new Set(people.filter(Boolean))], [people]);
  const reason = composeReason(head);
  const reasonTextMax = Math.max(0, WITHDRAWAL_FIELD_MAX.reason - (head.reasonChip ? head.reasonChip.length + 3 : 0));

  // ── 보내기 전에 고칠 것 ──────────────────────────────────────
  const unitProblems = useMemo(() => {
    const byIndex: string[][] = units.map(() => []);
    units.forEach((u, i) => {
      const p = byIndex[i];
      if (u.serverMsg) p.push(u.serverMsg);
      if (!u.category) p.push('품목(데스크탑·노트북·모니터)을 골라 주세요.');
      if (!u.assetId.trim() && !u.serial.trim()) {
        p.push('자산번호나 S/N 을 적어 주세요.');
        return;
      }
      const cp = chosenProblemOf(u);
      if (u.chosen && cp) p.push(cp);
      else if (!u.chosen && !u.notInList) {
        if (u.lookup.status === 'loading' || timers.current.has(u.uid)) p.push('임대리스트에서 찾는 중이에요.');
        else if (u.lookup.status === 'done' && u.lookup.result.state === 'error') p.push('임대리스트를 못 찾았어요 — 🔁 다시 찾기를 눌러 주세요.');
        else p.push("임대리스트 기록의 '이 기록이 맞아요'를 누르거나, 없는 기기면 '임대리스트에 없는 기기예요'를 체크해 주세요.");
      }
    });
    const dups = duplicateUnitProblems(
      units.map((u) => ({ assetId: u.assetId, serial: u.serial, rentalRow: u.chosen ? u.chosen.rentalRow : null })),
    );
    for (const d of dups) byIndex[d.index]?.push(`${d.message}.`);
    return byIndex;
  }, [units]);

  const problems: Problem[] = [];
  if (missingTable) problems.push({ sec: 'photos', text: '반출 보고 표(SQL)를 먼저 실행해야 해요.' });
  if (photosLoading) problems.push({ sec: 'photos', text: '사진 목록을 읽는 중이에요.' });
  else if (uploading) problems.push({ sec: 'photos', text: `사진을 올리는 중이에요(${uploading.done}/${uploading.total}).` });
  else if (!photos.length) problems.push({ sec: 'photos', text: '사진을 1장 이상 올려 주세요.' });
  unitProblems.forEach((list, i) => list.forEach((text) => problems.push({ sec: 'units', unit: i, text: `${i + 1}번 기기: ${text}` })));
  if (head.reportDate && (!isValidYmd(head.reportDate) || head.reportDate > kstToday()))
    problems.push({ sec: 'people', text: '회수일은 오늘이나 그 전 날짜여야 해요.' });
  if (reason.length > WITHDRAWAL_FIELD_MAX.reason)
    problems.push({ sec: 'people', text: `회수사유가 너무 길어요(칩 포함 ${WITHDRAWAL_FIELD_MAX.reason}자까지).` });

  const message = useMemo(
    () =>
      buildWithdrawalMessage({
        date: isValidYmd(head.reportDate) ? head.reportDate : kstToday(),
        company: head.company,
        requester: head.requester,
        reason,
        author: head.author,
        units: units.map((u) => ({
          category: u.category,
          model: u.model.trim(),
          serial: u.serial.trim(),
          assetId: u.assetId.trim().toUpperCase(),
          broken: u.broken,
          notInList: !u.chosen && u.notInList,
        })),
        photoCount: photos.length,
        albumUrl: `${origin || ''}/album?id=${id}`,
      }),
    [head, reason, units, photos.length, origin, id],
  );
  const notInListCount = units.filter((u) => !u.chosen && u.notInList).length;

  function scrollToSection(sec: SectionKey, unit?: number) {
    const el = document.getElementById(unit !== undefined ? `wd-unit-${unit}` : `wd-sec-${sec}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ── 보내기 ────────────────────────────────────────────────
  function applyFail(res: WithdrawalSubmitFail) {
    if (res.missingTable) setMissingTable(true);
    const msgs = new Map<number, string>();
    for (const b of res.badUnits ?? []) msgs.set(b.index, b.message.replace(/^\d+번 기기:\s*/, ''));
    const recheck = new Set<number>();
    for (const r of res.needRecheck ?? []) {
      msgs.set(r.index, r.message.replace(/^\d+번 기기:\s*/, ''));
      recheck.add(r.index);
    }
    if (msgs.size) {
      setUnits((prev) =>
        prev.map((u, i) => (msgs.has(i) ? { ...u, serverMsg: msgs.get(i)!, chosen: recheck.has(i) ? null : u.chosen } : u)),
      );
      // 다시 고를 기기는 후보를 새로 찾음
      units.forEach((u, i) => {
        if (recheck.has(i)) void runLookup(u.uid, u.assetId, u.serial);
      });
      const first = Math.min(...msgs.keys());
      setTimeout(() => scrollToSection('units', first), 50);
    }
    setSubmitError(res.error);
  }

  async function send() {
    if (problems.length || submitting) return;
    const empty = [
      !head.company.trim() && '업체명',
      !head.requester.trim() && '요청자',
      !reason && '회수사유',
      !head.author.trim() && '작성자',
    ].filter(Boolean) as string[];
    const ask = [
      WITHDRAWAL_KAKAO_ENABLED
        ? `카톡방 "${WITHDRAWAL_KAKAO_ROOM}" 으로 반출 보고를 보낼까요?`
        : '시험 모드예요 — 카톡·IT재고에는 아무것도 안 쓰고 보고만 저장할까요?',
      `기기 ${units.length}대 · 사진 ${photos.length}장${notInListCount ? ` · 임대리스트 없음 ${notInListCount}대` : ''}`,
      empty.length ? `\n비어 있는 칸: ${empty.join(', ')} — 글에 "(미입력)"으로 가요.` : '',
      '\n보낸 뒤에는 사진을 지울 수 없어요.',
    ].join('\n');
    if (!confirm(ask)) return;

    const draft: WithdrawalDraft = {
      reportDate: head.reportDate || undefined,
      company: head.company,
      companyFull: head.companyFull,
      region: head.region,
      leaseNo: head.leaseNo,
      requester: head.requester,
      reason,
      author: head.author,
      units: units.map((u) => ({
        category: u.category as Exclude<UnitFields['category'], ''>,
        model: u.model,
        assetId: u.assetId,
        serial: u.serial,
        broken: u.broken,
        rentalRow: u.chosen ? u.chosen.rentalRow : null,
        notInList: !u.chosen && u.notInList,
      })),
      photoPaths: photos.map((p) => p.path),
    };

    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await submitWithdrawalReport(id, draft);
      if (!alive.current) return;
      if (res.ok) {
        removeDraft(id);
        saveAuthor(head.author);
        setResult({
          report: res.report,
          notice: { kakaoMessage: res.kakaoMessage, warning: res.warning, alreadySaved: res.alreadySaved },
        });
        // 새로 고치거나 뒤로 가도 이 보고의 상세가 열리게(Next 라우터와 같이 움직임)
        window.history.replaceState(null, '', `/withdrawal/${id}`);
        document.querySelector('.content-scroll')?.scrollTo({ top: 0 });
      } else {
        applyFail(res);
      }
    } catch {
      if (alive.current)
        setSubmitError(
          '보내는 중 연결이 끊겼어요. 저장됐는지 모르니 보내기를 한 번 더 눌러 주세요 — 이미 저장됐으면 두 번 저장되지 않고 그 보고를 보여 줘요.',
        );
    } finally {
      if (alive.current) setSubmitting(false);
    }
  }

  // ── 보낸 뒤: 상세 화면 그대로 ───────────────────────────────
  if (result) return <WithdrawalDetail initial={result.report} notice={result.notice} justSaved />;

  const busy = submitting;
  const firstProblem = problems[0];
  const readyUnits = units.filter((u, i) => unitProblems[i].length === 0).length;

  return (
    <div className="app wd-page wd-form">
      <div className="wd-topbar">
        <Link href="/withdrawal" className="btn btn-ghost wd-btn">
          ← 목록
        </Link>
        <span className="wd-topbar-note">쓰는 내용은 이 기기에 임시로 기억돼요 — 끊겨도 다시 열면 이어 써요.</span>
      </div>

      {!WITHDRAWAL_KAKAO_ENABLED && <TestModeBand compact />}
      {notice && (
        <div className="wd-error" role="alert">
          {notice}
        </div>
      )}
      {missingTable && (
        <div className="wd-error" role="alert">
          {MSG_MISSING_TABLE}
        </div>
      )}
      {restoredNote && (
        <div className="wd-info">
          {restoredNote}
          <button type="button" className="pr-warn-x" onClick={() => setRestoredNote('')} aria-label="알림 닫기">
            ×
          </button>
        </div>
      )}

      <div className="wd-form-grid">
        {/* ① 사진 */}
        <section className="panel wd-sec wd-sec-photos" id="wd-sec-photos">
          <h3 className="wd-sec-title">
            <span className="wd-step">1</span> 사진 {photos.length ? `${photos.length}장` : ''}
            <button type="button" className="wd-link" onClick={() => void loadPhotos()} disabled={photosLoading || !!uploading}>
              🔄 사진 다시 읽기
            </button>
          </h3>
          <div className="wd-photo-btns">
            <button type="button" className="btn btn-primary wd-btn" onClick={() => camRef.current?.click()} disabled={!!uploading || missingTable || busy}>
              📷 찍기
            </button>
            <button type="button" className="btn btn-ghost wd-btn" onClick={() => albumRef.current?.click()} disabled={!!uploading || missingTable || busy}>
              🖼 앨범에서 고르기
            </button>
            <input
              ref={camRef}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={(e) => {
                void onFiles(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
            <input
              ref={albumRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                void onFiles(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
          </div>
          <div className="wd-paste">
            <PasteDropZone
              multiple
              disabled={!!uploading || missingTable || busy}
              status={uploading ? `사진 올리는 중… ${uploading.done}/${uploading.total}` : undefined}
              onFiles={(files) => void onFiles(files)}
            />
          </div>
          {uploading && <div className="wd-uploading">사진 올리는 중… {uploading.done}/{uploading.total}</div>}
          {photosLoading && !photos.length && <div className="wd-match-note">사진 목록 읽는 중…</div>}
          <PhotoStrip photos={photos} onZoom={setZoom} onRemove={busy ? undefined : removePhoto} disabled={!!uploading} />
          {!photosLoading && !photos.length && !uploading && (
            <div className="wd-match-note">회수한 기기·라벨(자산번호·S/N)·회수 확인서가 보이게 찍어 주세요. 1장 이상이어야 보내져요.</div>
          )}
          {photoErrors.map((e) => (
            <div key={e} className="wd-error">
              {e}
            </div>
          ))}
          <div className="wd-match-sub">보낸 뒤에는 사진을 지울 수 없어요(카톡의 사진 주소가 깨지지 않게).</div>
        </section>

        <div className="wd-form-main">
          {/* ② 기기 */}
          <section className="panel wd-sec" id="wd-sec-units">
            <h3 className="wd-sec-title">
              <span className="wd-step">2</span> 기기 {units.length}대
              <span className="wd-sec-sub">
                준비됨 {readyUnits}/{units.length}
              </span>
            </h3>
            <div className="wd-match-sub">
              자산번호나 S/N 을 적으면 임대리스트에서 찾아요. 맞는 기록의 <b>이 기록이 맞아요</b> 를 눌러야 이어져요.
            </div>
            <div className="wd-units">
              {units.map((u, i) => (
                <UnitCard
                  key={u.uid}
                  index={i}
                  unit={u}
                  lookup={u.lookup}
                  chosen={u.chosen}
                  chosenProblem={chosenProblemOf(u)}
                  showNoMatch={u.showNoMatch}
                  problems={unitProblems[i]}
                  canRemove={units.length > 1}
                  disabled={busy}
                  onChange={(patch) => patchUnit(u.uid, patch)}
                  onRemove={() => removeUnit(u.uid)}
                  onChoose={(c) => chooseRecord(u.uid, c)}
                  onUnchoose={() => unchoose(u.uid)}
                  onRetry={() => retryLookup(u.uid)}
                  onShowNoMatch={() => setUnits((prev) => prev.map((x) => (x.uid === u.uid ? { ...x, showNoMatch: true } : x)))}
                />
              ))}
            </div>
            <button
              type="button"
              className="btn btn-ghost wd-btn wd-add-unit"
              onClick={addUnit}
              disabled={busy || units.length >= WITHDRAWAL_MAX_UNITS}
            >
              ＋ 기기 더 {units.length >= WITHDRAWAL_MAX_UNITS ? `(최대 ${WITHDRAWAL_MAX_UNITS}대)` : ''}
            </button>
          </section>

          {/* ③ 업체·사람 */}
          <section className="panel wd-sec" id="wd-sec-people">
            <h3 className="wd-sec-title">
              <span className="wd-step">3</span> 업체·사람
            </h3>
            {fillFromRecord && fillDiffers && (
              <div className="wd-fill">
                <span>
                  첫 기록: <b>{firstRecord!.vendor || '(업체 없음)'}</b>
                  {firstRecord!.region ? ` · ${firstRecord!.region}` : ''}
                  {firstRecord!.seq ? ` · 순번 ${firstRecord!.seq}` : ''}
                </span>
                <button type="button" className="btn btn-ghost wd-btn" disabled={busy} onClick={() => setH(fillFromRecord)}>
                  채우기
                </button>
              </div>
            )}
            <div className="wd-fields">
              <label className="wd-field">
                <span>업체명(짧게 — 카톡에 나감)</span>
                <input
                  value={head.company}
                  maxLength={WITHDRAWAL_FIELD_MAX.company}
                  placeholder="예: OO상사"
                  disabled={busy}
                  onChange={(e) => setH({ company: e.target.value })}
                />
              </label>
              <label className="wd-field">
                <span>상호 전체</span>
                <input
                  value={head.companyFull}
                  maxLength={WITHDRAWAL_FIELD_MAX.companyFull}
                  placeholder="임대리스트 거래처명"
                  disabled={busy}
                  onChange={(e) => setH({ companyFull: e.target.value })}
                />
              </label>
              <label className="wd-field">
                <span>지역</span>
                <input
                  value={head.region}
                  maxLength={WITHDRAWAL_FIELD_MAX.region}
                  placeholder="예: 수도권A"
                  disabled={busy}
                  onChange={(e) => setH({ region: e.target.value })}
                />
              </label>
              <label className="wd-field">
                <span>순번</span>
                <input
                  value={head.leaseNo}
                  maxLength={WITHDRAWAL_FIELD_MAX.leaseNo}
                  disabled={busy}
                  onChange={(e) => setH({ leaseNo: e.target.value })}
                />
              </label>
              <label className="wd-field">
                <span>회수일</span>
                <input
                  type="date"
                  value={head.reportDate}
                  max={kstToday()}
                  disabled={busy}
                  onChange={(e) => setH({ reportDate: e.target.value })}
                />
              </label>
              <label className="wd-field">
                <span>요청자</span>
                <input
                  value={head.requester}
                  maxLength={WITHDRAWAL_FIELD_MAX.requester}
                  placeholder="예: 홍길동"
                  disabled={busy}
                  onChange={(e) => setH({ requester: e.target.value })}
                />
              </label>
            </div>

            <div className="wd-field wd-field-block">
              <span>회수사유</span>
              <div className="chip-group wd-chips">
                {WITHDRAWAL_REASON_CHIPS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`chip${head.reasonChip === c ? ' active' : ''}`}
                    disabled={busy}
                    onClick={() => setH({ reasonChip: head.reasonChip === c ? '' : c })}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <input
                value={head.reasonText}
                maxLength={reasonTextMax}
                placeholder="더 적을 말(없으면 비워 두세요)"
                disabled={busy}
                onChange={(e) => setH({ reasonText: e.target.value })}
              />
            </div>

            <div className="wd-field wd-field-block">
              <span>작성자</span>
              {peopleChoices.length > 0 && (
                <div className="chip-group wd-chips">
                  {peopleChoices.map((p) => (
                    <button
                      key={p}
                      type="button"
                      className={`chip${head.author === p ? ' active' : ''}`}
                      disabled={busy}
                      onClick={() => setH({ author: head.author === p ? '' : p })}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              )}
              <input
                value={head.author}
                maxLength={WITHDRAWAL_FIELD_MAX.author}
                placeholder={peopleChoices.length ? '명단에 없으면 직접 적기' : '이름'}
                disabled={busy}
                onChange={(e) => setH({ author: e.target.value })}
              />
            </div>
          </section>

          {/* ④ 확인 */}
          <section className="panel wd-sec" id="wd-sec-preview">
            <h3 className="wd-sec-title">
              <span className="wd-step">4</span> 보낼 글 확인
            </h3>
            <SendPreview
              message={message}
              testMode={!WITHDRAWAL_KAKAO_ENABLED}
              notes={[
                ...(notInListCount ? [`임대리스트에 없는 기기 ${notInListCount}대는 글에 '(임대리스트 없음)'이 붙어요.`] : []),
                '사진 모아보기 주소는 보낼 때 서버가 붙여요.',
              ]}
            />
            {problems.length > 0 && (
              <div className="wd-problems" role="status">
                <b>보내기 전에 고칠 것 {problems.length}가지</b>
                <ul>
                  {problems.slice(0, 8).map((p, i) => (
                    <li key={`${p.text}-${i}`}>
                      {/* 긴 글이 점 옆에서 자연스럽게 줄바꿈되게 단추 대신 글 안 링크 */}
                      <a
                        className="wd-link"
                        href={p.unit !== undefined ? `#wd-unit-${p.unit}` : `#wd-sec-${p.sec}`}
                        onClick={(e) => {
                          e.preventDefault();
                          scrollToSection(p.sec, p.unit);
                        }}
                      >
                        {p.text}
                      </a>
                    </li>
                  ))}
                  {problems.length > 8 && <li>… 그 밖에 {problems.length - 8}가지</li>}
                </ul>
              </div>
            )}
          </section>
        </div>
      </div>

      {submitError && (
        <div className="wd-error wd-submit-error" role="alert">
          {submitError}
        </div>
      )}

      <div className="wd-sendbar">
        <div className="wd-sendbar-status">
          {submitting
            ? '보내는 중… 창을 닫지 마세요.'
            : firstProblem
              ? `고칠 것 ${problems.length}가지 — ${firstProblem.text}`
              : `사진 ${photos.length}장 · 기기 ${units.length}대 — 보낼 준비가 됐어요.`}
        </div>
        {firstProblem && !submitting && (
          <button type="button" className="btn btn-ghost wd-btn" onClick={() => scrollToSection(firstProblem.sec, firstProblem.unit)}>
            다음 ↓
          </button>
        )}
        <button type="button" className="btn btn-primary wd-btn wd-send" onClick={() => void send()} disabled={problems.length > 0 || busy}>
          {submitting ? '보내는 중…' : WITHDRAWAL_KAKAO_ENABLED ? '📨 보내기' : '📨 보내기(시험)'}
        </button>
      </div>

      {zoom !== null && photos.length > 0 && (
        <PhotoLightbox
          photos={photos.map((p) => ({ url: p.url }))}
          startIndex={Math.min(zoom, photos.length - 1)}
          title={head.company || '반출 보고'}
          onClose={() => setZoom(null)}
        />
      )}
    </div>
  );
}
