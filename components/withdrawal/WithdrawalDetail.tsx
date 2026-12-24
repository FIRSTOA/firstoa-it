'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { listPrepPeople } from '@/app/shipment-prep/actions';
import {
  attachWithdrawalConfirmImage,
  attachWithdrawalPhotos,
  confirmWithdrawalKakao,
  confirmWithdrawalPhotoNoticeSent,
  deleteWithdrawalReport,
  getWithdrawalReport,
  getWithdrawalStock,
  getWithdrawalVoidStock,
  handoffWithdrawalToReceiving,
  listWithdrawalLocations,
  notifyWithdrawalPhotos,
  restoreWithdrawalReport,
  retryWithdrawalKakao,
  retryWithdrawalStock,
  startWithdrawalRewrite,
  voidWithdrawalReport,
} from '@/app/withdrawal/actions';
import PhotoLightbox from '@/components/PhotoLightbox';
import { WITHDRAWAL_KAKAO_ROOM, WITHDRAWAL_STOCK_ENABLED } from '@/lib/withdrawal/config';
import { confirmLineStatuses, confirmProgress, lineLabel, resolveLineRef, unitCondition } from '@/lib/withdrawal/confirmMatch';
import { companyMismatchText, storedCompanyOthers } from '@/lib/withdrawal/companyCheck';
import { reportDateLabel } from '@/lib/withdrawal/message';
import { handoverOf, VOID_BY_MAX, voidNoticeText } from '@/lib/withdrawal/voidRules';
import type {
  ConfirmEarlierLine,
  ConfirmLineView,
  ConfirmLookupResult,
  ReturnConfirm,
  WithdrawalReport,
  WithdrawalStockView,
  WithdrawalUnit,
} from '@/lib/withdrawal/types';
import { draftFromCarry, loadAuthor, loadDraft, saveDraft } from './draftStorage';
import AddPhotosBox from './ui/AddPhotosBox';
import ConfirmImageCard from './ui/ConfirmImageCard';
import ConfirmSummaryBox, { type SummaryRow } from './ui/ConfirmSummaryBox';
import { ymdShort } from './ui/cfFormat';
import { useConfirmImages } from './useConfirmImages';
import KakaoBox from './ui/KakaoBox';
import PhotoStrip from './ui/PhotoStrip';
import StockBox from './ui/StockBox';
import VoidBanner from './ui/VoidBanner';
import VoidSheet from './ui/VoidSheet';
import VoidStockBox from './ui/VoidStockBox';
import { RentalRecordLines } from './ui/RentalMatchBox';
import { copyText, kstStamp } from './wdFormat';

/** 보내기 직후 결과(서버가 준 안내 그대로) — 새 보고 화면이 보내기 성공 뒤 이 화면을 그대로 씀 */
export type WithdrawalNotice = {
  kakaoMessage?: string;
  warning?: string;
  alreadySaved?: boolean;
  /** (2026-12-01 P19) 저장은 됐지만 알릴 것 — 이미 다른 보고에 들어온 줄을 또 보냄 등 */
  confirmWarnings?: string[];
};

/** 확인서 줄 상태를 다시 읽은 결과(상세 — 🔒 다른 보고·나머지 보고 쓰기) */
type EarlierView =
  | { status: 'idle' | 'loading' | 'error' }
  | { status: 'done'; earlier: ConfirmEarlierLine[]; fresh: Map<string, ReturnConfirm>; gone: Set<string> };

/** 재고 갱신 — 보낸 직후·🔁 직후 3초마다 최대 90초 */
const STOCK_POLL_MS = 3000;
const STOCK_POLL_MAX_MS = 90_000;

/** 저장된 보고 줄에서 재고 결과 모양 만들기(getWithdrawalStock 결과와 같은 모양) */
const stockViewOf = (r: WithdrawalReport): WithdrawalStockView => ({
  applied: r.stockApplied,
  issues: r.stockIssues,
  startedAt: r.stockStartedAt,
  receivingLinks: r.receivingLinks,
  updatedAt: r.updatedAt,
});

/** 서버 액션 결과에서 사람이 읽을 글(실패 모양이 액션마다 조금 달라 둘 다 봄) */
const failText = (res: unknown, fallback: string): string => {
  const r = res as { error?: unknown; message?: unknown } | null;
  return (typeof r?.error === 'string' && r.error) || (typeof r?.message === 'string' && r.message) || fallback;
};

const CONDITION_TONE: Record<string, string> = { 고장: 'tone-warn', 파손: 'tone-bad' };

/** 이 보고에 들어온 기기의 확인서 줄 한 줄 글 — 'R-… 노트북 A0001 · 순번 10001' */
function confirmLineText(confirms: readonly ReturnConfirm[], u: WithdrawalUnit): string | null {
  const hit = resolveLineRef(confirms, u.confirmLine);
  if (!hit) return null;
  return [`${hit.confirm.docNo || '확인서'} ${lineLabel(hit.line)}`, hit.line.seq && `순번 ${hit.line.seq}`].filter(Boolean).join(' · ');
}

/**
 * 반출 보고 상세(/withdrawal/<id>) — 내용·사진·카톡 상태. 카톡 다시 보내기·확인함·지우기는 서버 액션(서버가 다시 확인).
 * 사진은 못 지움(보낸 보고 — W15). 지우기는 카톡으로 안 보낸 보고(시험 포함)만.
 * (2026-12-24 docs/tasks/2026-12-24-withdrawal-add-photos-after-send.md) 보낸(취소 안 된) 보고는 사진 칸에 `📷 사진 더 올리기`(AddPhotosBox) —
 * 올린 뒤 `보고에 넣기` → 노란 줄의 `📨 카톡에 알리기`(저절로 안 감). 원글(message)·sent_at 은 안 바뀌고, 모아보기 링크도 그대로.
 * (2026-12-02 docs/tasks/2026-12-02-withdrawal-edit-sent.md) 보낸(시험 아님) 보고 = `🚫 이 보고 취소하기`(VoidSheet → voidWithdrawalReport).
 * 취소된 보고 = 맨 위 회색 띠(VoidBanner — ✍ 같은 사진으로 다시 쓰기·📋 취소 안내 글 복사·↩ 취소 되돌리기) + "📦 IT재고에서 바뀐 기기"(VoidStockBox),
 * 카톡 상자는 나간 글 기록만(단추 없음)·재고 반영 상자·확인서 그림 붙이기·나머지 보고 쓰기 숨김, 확인서 상자는 사본을 "그때 고른 확인서(취소됨)"로 읽기만.
 * 대신 쓴 보고 = "취소한 앞 보고를 대신함" 띠 + 링크. 전부 카톡·시트 쓰기 없음(서버 액션이 정함).
 */
export default function WithdrawalDetail({
  initial,
  notice,
  justSaved = false,
}: {
  initial: WithdrawalReport;
  notice?: WithdrawalNotice;
  justSaved?: boolean;
}) {
  const router = useRouter();
  const [report, setReport] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [kakaoNote, setKakaoNote] = useState(notice?.kakaoMessage ?? '');
  const [zoom, setZoom] = useState<number | null>(null);
  const [earlierView, setEarlierView] = useState<EarlierView>({ status: 'idle' });
  // ── ③ IT재고 반영 상자 ──
  const [stock, setStock] = useState<WithdrawalStockView>(() => stockViewOf(initial));
  const [locations, setLocations] = useState<string[]>([]);
  /** 갱신 시작 신호 — 올라갈 때마다 90초 읽기를 새로 시작(0 = 안 읽음) */
  const stockEligible = !initial.isTest && !initial.voidedAt && WITHDRAWAL_STOCK_ENABLED && initial.units.some((u) => u.stock.want);
  const [watchToken, setWatchToken] = useState(justSaved && stockEligible ? 1 : 0);
  const [watching, setWatching] = useState(watchToken > 0);
  const room = `"${WITHDRAWAL_KAKAO_ROOM}"`;

  // ── 보낸 보고 취소·다시 쓰기(2026-12-02) ──
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidBusy, setVoidBusy] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);
  /** 취소하는 사람 후보(출고 준비 담당자 명단 — 창을 열 때 1번, 못 읽으면 직접 적기) */
  const [voidPeople, setVoidPeople] = useState<string[]>([]);
  /** ✍ 누른 뒤 사진 옮기는 중 글(띠에 보임) */
  const [rewriting, setRewriting] = useState<string | null>(null);
  /** `📦 IT재고 지금 값 보기` 결과(누를 때만 — 기기 열쇠 → 한 줄) */
  const [stockNow, setStockNow] = useState<{ values: Record<string, string> | null; busy: boolean; error: string | null }>({
    values: null,
    busy: false,
    error: null,
  });

  // ── 확인서 그림 나중에 붙이기(I14) — 그림 없는 확인서 하나씩, 만들어 올린 뒤 서버 액션이 사본에 더함 ──
  const [attachId, setAttachId] = useState<string | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [cfZoom, setCfZoom] = useState<{ urls: string[]; title: string } | null>(null);
  const attachIds = useMemo(() => (attachId ? [attachId] : []), [attachId]);
  const {
    states: imageStates,
    registerFrame,
    remake: remakeImage,
  } = useConfirmImages({ reportId: initial.id, confirmIds: attachIds, enabled: attachId !== null, allowSaved: true });
  const attachState = attachId ? imageStates[attachId] : undefined;
  const attachDone = useRef('');
  useEffect(() => {
    if (!attachId || attachState?.phase !== 'ready' || !attachState.batch) return;
    const key = `${attachId}:${attachState.batch}`;
    if (attachDone.current === key) return; // 같은 그림으로 두 번 붙이지 않음
    attachDone.current = key;
    const cid = attachId;
    setAttaching(true);
    void (async () => {
      try {
        const res = await attachWithdrawalConfirmImage(initial.id, cid);
        if (res.ok) {
          setReport(res.report);
          setAttachId(null);
          setError('');
          setInfo('확인서 그림을 붙였어요 — 사진 모아보기 맨 위에 보여요.');
        } else {
          setError(res.error);
        }
      } catch {
        setError('연결이 끊겨 확인서 그림을 붙이지 못했어요 — 🔄 다시 만들기를 눌러 주세요.');
      } finally {
        setAttaching(false);
      }
    })();
  }, [attachId, attachState?.phase, attachState?.batch, initial.id]);

  // ── 확인서 상자(설계 §8-2) — 저장된 사본 + 이 보고의 기기·안 들어옴 ──
  const savedConfirms = useMemo(() => report.confirms ?? [], [report.confirms]);
  const savedMissing = useMemo(() => report.missingUnits ?? [], [report.missingUnits]);
  /** 이 보고만 보면 들어옴도 안 들어옴도 아닌 줄(= 보낼 때 이미 다른 보고에 들어와 잠겼던 줄) 또는 안 들어온 줄이 있는지 */
  const needsEarlier = useMemo(
    () =>
      savedConfirms.some((c) =>
        confirmLineStatuses(c, report.units, savedMissing, []).some((v) => v.status.state === 'open' || v.status.state === 'missing'),
      ),
    [savedConfirms, report.units, savedMissing],
  );

  const voided = !!report.voidedAt;

  // 다른 보고에 들어온 줄(🔒)·남은 줄은 확인서를 한 번 다시 읽어야 앎 — 필요할 때만 1번(주기적으로 다시 안 읽음)
  // 취소된 보고는 확인서가 풀린 기록이라 다시 안 읽음(보낼 때 모습 그대로 — 남은 줄은 "🔒 다른 보고")
  useEffect(() => {
    if (!needsEarlier || report.confirmColumnsMissing || voided) return;
    const ids = savedConfirms.map((c) => c.id);
    if (!ids.length) return;
    let gone = false;
    setEarlierView({ status: 'loading' });
    void (async () => {
      let res: ConfirmLookupResult | null = null;
      try {
        const r = await fetch('/api/withdrawal/confirms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'ids', ids }),
          cache: 'no-store',
        });
        const body: unknown = await r.json().catch(() => null);
        res = body && typeof body === 'object' && 'state' in body ? (body as ConfirmLookupResult) : null;
      } catch {
        res = null;
      }
      if (gone) return;
      if (!res || res.state === 'error' || res.state === 'input') {
        setEarlierView({ status: 'error' });
        return;
      }
      const fresh = new Map((res.state === 'found' ? res.confirms : []).map((c) => [c.id, c as ReturnConfirm] as const));
      const missingIds = new Set(res.missingIds ?? []);
      for (const id of ids) if (!fresh.has(id)) missingIds.add(id);
      setEarlierView({
        status: 'done',
        // 이 보고 자신의 줄은 빼고(그건 units·missing_units 로 봄)
        earlier: res.state === 'found' ? res.earlier.filter((e) => e.reportId !== report.id) : [],
        fresh,
        gone: missingIds,
      });
    })();
    return () => {
      gone = true;
    };
  }, [needsEarlier, savedConfirms, report.id, report.confirmColumnsMissing, voided]);

  /**
   * 재고 결과 읽기 — **사람이 보낸·🔁 누른 직후에만** 3초마다 최대 90초(그 뒤엔 멈춤).
   * 켜 둔 화면이 계속 서버를 부르는 자동 새로 고침이 아니라, 사람이 한 일이 끝나기를 잠깐 기다리는 읽기라
   * useAttentivePolling(CLAUDE.md 전송량 규칙)의 예외다. 무기한으로 바꾸지 말 것. 탭이 안 보이면 건너뜀.
   * 처음 보냄 = 기기마다 결과가 오면 일찍 끝, 🔁 = 옛 결과가 남아 있어 구별이 안 되니 90초 채우되 전부 들어가면 일찍 끝.
   */
  useEffect(() => {
    if (!watchToken) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const endAt = Date.now() + STOCK_POLL_MAX_MS;
    const wanted = initial.units.filter((u) => u.stock.want);
    setWatching(true);
    const finish = () => {
      if (!stop) setWatching(false);
    };
    const tick = async () => {
      if (stop) return;
      if (document.visibilityState === 'visible') {
        const res = await getWithdrawalStock(initial.id).catch(() => null);
        if (stop) return;
        if (res && res.ok) {
          setStock(res.stock);
          const done = new Set(res.stock.applied);
          const allApplied = wanted.every((u) => done.has(u.key));
          const allAnswered = wanted.every((u) => done.has(u.key) || !!res.stock.issues[u.key]);
          if (allApplied || (watchToken === 1 && allAnswered)) return finish();
        }
      }
      if (Date.now() >= endAt) return finish();
      timer = setTimeout(() => void tick(), STOCK_POLL_MS);
    };
    timer = setTimeout(() => void tick(), STOCK_POLL_MS);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [watchToken, initial.id, initial.units]);

  // 위치가 필요한 모니터가 있을 때만 제안 목록을 1번 읽음(재고 현황판 위치 — 시트 아님)
  const needsLocationList = Object.values(stock.issues).some((i) => i.reason === 'need_location');
  useEffect(() => {
    if (!needsLocationList || locations.length) return;
    let gone = false;
    void listWithdrawalLocations()
      .then((l) => {
        if (!gone && Array.isArray(l)) setLocations(l.filter((x): x is string => typeof x === 'string'));
      })
      .catch(() => undefined); // 제안 목록일 뿐 — 못 읽어도 직접 적을 수 있음
    return () => {
      gone = true;
    };
  }, [needsLocationList, locations.length]);

  const confirmBoxes = useMemo(() => {
    // 취소된 보고: 다시 읽은 결과를 안 씀(보낼 때 사본 그대로 읽기만), 나머지 보고 쓰기 링크 없음
    const ev: EarlierView = voided ? { status: 'idle' } : earlierView;
    const earlier = ev.status === 'done' ? ev.earlier : [];
    return savedConfirms.map((c) => {
      let views: ConfirmLineView[] = confirmLineStatuses(c, report.units, savedMissing, earlier);
      if (ev.status !== 'done') {
        // 다시 못 읽었을 때: 이 보고에서 들어옴·안 들어옴이 아닌 줄은 보낼 때 이미 다른 보고에 들어와 잠겼던 줄(P16) → 🔒 로
        views = views.map((v): ConfirmLineView =>
          v.status.state === 'open'
            ? { ...v, status: { state: 'locked', earlier: { confirmId: c.id, lineKey: v.line.lineKey, reportId: '', reportDate: '다른', isTest: false } } }
            : v,
        );
      }
      const rows: SummaryRow[] = views.map((view) => {
        const u = view.status.state === 'in' ? report.units[view.status.unitIndex] : undefined;
        return { view, actualAssetId: u?.assetId, actualSerial: u?.serial };
      });
      // 같은 확인서로 나머지 보고 쓰기: 지금 확인서에서 이 보고에도, 다른 보낸 보고(시험 아님)에도 안 들어온 줄이 있을 때
      let remainHref: string | undefined;
      const now = ev.status === 'done' ? ev.fresh.get(c.id) : undefined;
      const deleted = ev.status === 'done' && (ev.gone.has(c.id) || !!now?.salesDeleted);
      if (!deleted && !voided) {
        const base = now ?? c;
        const remain = confirmLineStatuses(base, report.units, [], earlier).filter((v) => v.status.state === 'open' || v.status.state === 'missing');
        const hasMissing = views.some((v) => v.status.state === 'missing');
        if (ev.status === 'done' ? remain.length > 0 : hasMissing) remainHref = `/withdrawal/new?confirm=${encodeURIComponent(c.id)}`;
      }
      return { confirm: c, rows, progress: confirmProgress(c.id, views), remainHref };
    });
  }, [savedConfirms, report.units, savedMissing, earlierView, voided]);

  async function run<T>(fn: () => Promise<T>): Promise<T | null> {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      return await fn();
    } catch (err) {
      setError(`서버와 연결이 끊겼어요 — 잠시 뒤 다시 해 주세요.${err instanceof Error && err.message ? ` (${err.message})` : ''}`);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    const res = await run(() => getWithdrawalReport(report.id));
    if (!res) return;
    if (res.ok) {
      setReport(res.report);
      setStock(stockViewOf(res.report));
      setInfo('다시 읽었어요.');
    } else setError(res.error);
  }

  async function onStockRetry(locs?: Record<string, string>) {
    const res = await run(() => retryWithdrawalStock(report.id, locs ? { locations: locs } : undefined));
    if (!res) return;
    if (!res.ok) {
      setError(failText(res, 'IT재고에 다시 넣지 못했어요 — 잠시 뒤 다시 눌러 주세요.'));
      return;
    }
    setInfo(res.started ? 'IT재고에 다시 넣는 중이에요 — 아래 상자에서 결과가 바뀌어요.' : failText(res, '이미 넣는 중이에요 — 잠시 뒤 결과를 확인해 주세요.'));
    setWatchToken((t) => t + 1);
  }

  async function onHandoff(unitKey: string) {
    if (!confirm('IT재고에 없는 기기예요. 입고 대장에 ‘렌탈입고예정’ 한 줄로 넘길까요?')) return;
    const res = await run(() => handoffWithdrawalToReceiving(report.id, unitKey));
    if (!res) return;
    if (!res.ok) {
      setError(failText(res, '입고 대장으로 넘기지 못했어요 — 다시 해 주세요.'));
      return;
    }
    setStock((s) => ({ ...s, receivingLinks: { ...s.receivingLinks, [unitKey]: { receivingId: res.receivingId, at: new Date().toISOString() } } }));
    setInfo(res.already ? '이미 입고 대장에 넘긴 기기예요.' : '입고 대장에 넘겼어요(렌탈입고예정).');
  }

  async function onCopy() {
    const ok = await copyText(report.message);
    setError('');
    setInfo(ok ? `글을 복사했어요 — 카톡방 ${room} 에 붙여 넣어 주세요.` : '');
    if (!ok) setError('복사하지 못했어요 — 아래 글을 길게 눌러(또는 끌어서) 직접 복사해 주세요.');
  }

  async function onRetry() {
    if (!confirm(`카톡방 ${room} 으로 다시 보낼까요?`)) return;
    const res = await run(() => retryWithdrawalKakao(report.id));
    if (!res) return;
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setReport(res.report);
    setKakaoNote(res.kakaoMessage ?? '');
    if (res.kakao === 'sent') setInfo(`카톡방 ${room} 에 보냈어요.`);
  }

  async function onConfirm() {
    const uncertain = report.kakao === 'uncertain';
    const ask = uncertain
      ? `카톡방 ${room} 에 이 보고 글이 온 걸 확인했나요?\n(안 왔으면 먼저 📋 글 복사로 직접 보내 주세요)`
      : `📋 글 복사로 카톡방 ${room} 에 직접 보냈나요?\n'보냄'으로 표시하면 🔁 카톡 다시 보내기는 더 못 해요.`;
    if (!confirm(ask)) return;
    const res = await run(() => confirmWithdrawalKakao(report.id, uncertain ? report.sentAt : null));
    if (!res) return;
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setReport(res.report);
    setKakaoNote('');
    setInfo('카톡 보냄으로 표시했어요.');
  }

  // ── 보낸 뒤 사진 더 올리기(2026-12-24) — 사진·카톡 알림만, 보고 내용·원글은 안 바뀜 ──

  /** 올려 둔 사진을 보고에 넣기(서버가 경로·장 수를 다시 검사). 넣으면 모아보기에 바로 보임 */
  async function onAddPhotos(paths: string[]): Promise<boolean> {
    const res = await run(() => attachWithdrawalPhotos(report.id, paths));
    if (!res) return false;
    if (!res.ok) {
      setError(failText(res, '사진을 보고에 넣지 못했어요 — 다시 해 주세요.'));
      return false;
    }
    setReport(res.report);
    if (res.added === 0) setInfo('이미 보고에 들어 있는 사진이에요.');
    return true;
  }

  /** 📨 카톡에 알리기 / 🔁 다시 알리기 — 원글은 그대로, 같은 방에 짧은 한 줄 */
  async function onNotifyPhotos(retry: boolean) {
    const ask = retry
      ? `카톡방 ${room} 에 사진 추가 알림을 다시 보낼까요?\n(앞서 간 글이 있으면 두 번 보일 수 있어요 — 먼저 카톡방을 봐 주세요)`
      : `카톡방 ${room} 에 "현장사진을 더 올렸어요" 한 줄을 보낼까요?\n(처음 보낸 보고 글은 그대로예요)`;
    if (!confirm(ask)) return;
    const res = await run(() => notifyWithdrawalPhotos(report.id, { retry }));
    if (!res) return;
    if (!res.ok) {
      setError(failText(res, '사진 알림을 보내지 못했어요 — 다시 해 주세요.'));
      return;
    }
    setReport(res.report);
    if (res.message) setError(res.message);
    else if (res.state === 'sent') setInfo(`카톡방 ${room} 에 사진 추가 알림을 보냈어요.`);
    else if (res.state === 'already') setInfo('새로 알릴 사진이 없어요.');
    else if (res.state === 'test') setInfo('시험 보고라 카톡은 보내지 않았어요.');
  }

  /** 사진 알림 [확인함] — 카톡방을 보고 "왔어요"(카톡을 새로 보내지 않음) */
  async function onConfirmPhotoNotice() {
    if (!confirm(`카톡방 ${room} 에 사진 추가 알림이 온 걸 확인했나요?`)) return;
    const res = await run(() => confirmWithdrawalPhotoNoticeSent(report.id, report.updatedAt));
    if (!res) return;
    if (!res.ok) {
      setError(failText(res, '표시를 못 바꿨어요 — 화면을 새로 고쳐 주세요.'));
      return;
    }
    setReport(res.report);
    setInfo('사진 알림을 보냄으로 표시했어요.');
  }

  async function onDelete() {
    const what = report.isTest ? '시험 보고' : '카톡으로 안 보낸 보고';
    if (!confirm(`이 ${what}를 지울까요?\n올린 사진 ${report.photos.length}장도 같이 지워지고, 되돌릴 수 없어요.`)) return;
    const res = await run(() => deleteWithdrawalReport(report.id));
    if (!res) return;
    if (!res.ok) {
      setError(res.error);
      return;
    }
    if (res.warning) alert(`보고는 지웠어요. ${res.warning}`);
    router.push('/withdrawal');
  }

  // ── 보낸 보고 취소·다시 쓰기(2026-12-02) — 전부 서버 액션이 다시 확인(카톡·시트 안 씀) ──
  function openVoid() {
    setVoidError(null);
    setVoidOpen(true);
    if (voidPeople.length) return;
    void listPrepPeople()
      .then((list) => {
        if (Array.isArray(list)) setVoidPeople([...new Set(list.filter((p) => p.isActive && p.name).map((p) => p.name))]);
      })
      .catch(() => undefined); // 후보 명단일 뿐 — 못 읽어도 이름을 직접 적을 수 있음
  }

  /** 서버 값으로 화면을 바꿈(취소·되돌림 뒤) */
  function applyReport(next: WithdrawalReport) {
    setReport(next);
    setStock(stockViewOf(next));
    setStockNow({ values: null, busy: false, error: null });
  }

  async function submitVoid(v: { chip: string; text: string; by: string; confirm: string }) {
    if (voidBusy) return;
    setVoidBusy(true);
    setVoidError(null);
    try {
      // 확인 칸: 사람이 창(VoidSheet)에 친 업체명 확인 글 그대로 → 서버가 DB 업체명과 다시 비교(화면 검사만 믿지 않음)
      const res = await voidWithdrawalReport(report.id, {
        chip: v.chip,
        text: v.text,
        by: v.by,
        confirm: v.confirm,
        expectedUpdatedAt: report.updatedAt,
      });
      if (res.ok) {
        applyReport(res.report);
        setWatchToken(0); // 재고 결과 읽기 멈춤(취소한 보고는 재고에 안 넣음)
        setAttachId(null);
        setKakaoNote('');
        setVoidOpen(false);
        setError('');
        setInfo('보고를 취소했어요 — 목록에서 숨겨지고, 고른 영업 확인서가 풀렸어요. 카톡방엔 ✍ 다시 쓰기(정정 한 줄)나 📋 취소 안내 글 복사로 알려 주세요.');
        document.querySelector('.content-scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      setVoidError(res.error);
      // 그 사이 바뀐 보고면 지금 값으로(다음 누름이 지금 시각으로 감). 이미 취소됐으면 창을 닫고 띠를 보여 줌
      const fresh = await getWithdrawalReport(report.id).catch(() => null);
      if (fresh && fresh.ok) {
        applyReport(fresh.report);
        if (fresh.report.voidedAt) {
          setVoidOpen(false);
          setError(res.error);
        }
      }
    } catch {
      setVoidError('연결이 끊겨 취소됐는지 몰라요 — 창을 닫고 🔄 다시 읽기로 확인해 주세요.');
    } finally {
      setVoidBusy(false);
    }
  }

  async function onRewrite() {
    if (busy || rewriting) return;
    const n = report.photos.length;
    if (
      !confirm(
        `같은 사진 ${n}장으로 새 보고를 쓸까요?\n사진·기기 번호·상태를 새 보고로 옮기고, 영업 확인서는 처음부터 다시 골라요.\n새 보고를 보내면 카톡 맨 위에 '정정' 한 줄이 붙어요.`,
      )
    )
      return;
    setBusy(true);
    setError('');
    setInfo('');
    setRewriting(n ? `사진 ${n}장 옮기는 중…` : '새 보고를 준비하는 중…');
    try {
      const res = await startWithdrawalRewrite(report.id);
      if (!res.ok) {
        setError(res.error);
        setRewriting(null);
        setBusy(false);
        return;
      }
      saveDraft(
        draftFromCarry(res.newId, res.draft, {
          photoCount: res.photos.length,
          photoTotal: res.photoTotal,
          photoFailed: res.photoFailed,
          author: loadAuthor(),
        }),
      );
      if (!loadDraft(res.newId)) {
        alert('이 기기에 쓰던 칸을 기억하지 못했어요(브라우저 저장 공간) — 사진은 새 보고로 옮겨졌으니, 새 보고 화면에서 기기 칸을 직접 적어 주세요.');
      }
      setRewriting('새 보고 화면으로 가는 중…');
      // busy 는 그대로(옮겨 가는 동안 두 번 눌러 새 보고가 둘 생기지 않게)
      router.push(`/withdrawal/new?id=${encodeURIComponent(res.newId)}&replaces=${encodeURIComponent(res.draft.replacesId)}`);
    } catch {
      setError('연결이 끊겨 다시 쓰기를 시작하지 못했어요 — 잠시 뒤 다시 눌러 주세요(옛 보고 사진은 그대로예요).');
      setRewriting(null);
      setBusy(false);
    }
  }

  async function onRestore() {
    const name = window.prompt(
      '취소를 되돌릴까요?\n목록에 다시 보이고, 고른 영업 확인서도 다시 이 보고에 묶여요(카톡·IT재고는 안 바뀌어요).\n\n되돌리는 사람 이름(기록에 남아요):',
      loadAuthor(),
    );
    if (name === null) return;
    const res = await run(() =>
      restoreWithdrawalReport(report.id, { expectedUpdatedAt: report.updatedAt, by: name.replace(/\s+/g, ' ').trim().slice(0, VOID_BY_MAX) }),
    );
    if (!res) return;
    if (!res.ok) {
      setError(res.error);
      return;
    }
    applyReport(res.report);
    setInfo('취소를 되돌렸어요 — 다시 살아 있는 보고예요.');
  }

  async function onCopyNotice() {
    const text = voidNoticeText({ reportDate: report.reportDate, company: report.company, unitCount: report.units.length, voidReason: report.voidReason });
    const ok = await copyText(text);
    if (ok) {
      setError('');
      setInfo(`취소 안내 글을 복사했어요 — 카톡방 ${room} 에 붙여 넣어 주세요: ${text}`);
    } else {
      setInfo('');
      setError(`복사하지 못했어요 — 이 글을 길게 눌러(또는 끌어서) 직접 복사해 주세요: ${text}`);
    }
  }

  async function onReadStockNow() {
    setStockNow((s) => ({ ...s, busy: true, error: null }));
    try {
      const res = await getWithdrawalVoidStock(report.id);
      if (!res.ok) {
        setStockNow({ values: null, busy: false, error: res.error });
        return;
      }
      const values: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.values)) values[k] = v.label;
      setStockNow({
        values,
        busy: false,
        error: res.failedTabs.length ? `IT재고 ${res.failedTabs.join('·')} 탭을 못 읽었어요 — 그 탭 기기는 "어느 줄인지 못 정함"으로 보여요(다시 눌러 보세요).` : null,
      });
    } catch {
      setStockNow({ values: null, busy: false, error: '연결이 끊겨 IT재고를 못 읽었어요 — 다시 눌러 주세요.' });
    }
  }

  const r = report;
  const notInList = r.units.filter((u) => u.match.state === 'not_in_list').length;
  const canDelete = r.sentAt === null;
  /** 🚫 취소 — 보낸(시험 아님)·안 취소·블록 D 있음. 블록 D 전이면 단추 대신 안내 */
  const canVoid = !canDelete && !r.isTest && !voided && !r.voidColumnsMissing;
  const voidNeedsSql = !canDelete && !r.isTest && !voided && !!r.voidColumnsMissing;
  const voidItems = voided ? handoverOf({ units: r.units, stockApplied: r.stockApplied }, r.replacement) : [];
  /** (2026-12-24) 📷 사진 더 올리기 — 저장돼 **보낸** 보고(시험 보고도 됨)이고 취소 안 된 것만. 서버도 같은 조건을 다시 봄 */
  const canAddPhotos = !canDelete && !voided;
  const withConfirm = savedConfirms.length > 0;
  const outsideCount = withConfirm ? r.units.filter((u) => !resolveLineRef(savedConfirms, u.confirmLine)).length : 0;
  // (2026-12-23) 업체명 ↔ 확인서 사본 업체·확인서 밖 기기의 임대 기록 거래처(companyCheck.ts — 목록 `업체 다름` 과 같은 함수)
  const companyOthers = storedCompanyOthers({ company: r.company, companyFull: r.companyFull, confirms: savedConfirms, units: r.units });

  return (
    <div className="app wd-page wd-detail">
      <div className="wd-topbar">
        <Link href="/withdrawal" className="btn btn-ghost wd-btn">
          ← 목록
        </Link>
        <button type="button" className="btn btn-ghost wd-btn" onClick={refresh} disabled={busy}>
          🔄 다시 읽기
        </button>
        <Link href="/withdrawal/new" prefetch={false} className="btn btn-primary wd-btn wd-topbar-new">
          ＋ 새 반출 보고
        </Link>
      </div>

      {justSaved && (
        <div className={`wd-saved${r.kakao === 'sent' || r.kakao === 'test' ? '' : ' warn'}`} role="status">
          <b>{notice?.alreadySaved ? '이미 저장된 보고예요' : '✅ 보고를 저장했어요'}</b>
          <span>
            {notice?.alreadySaved
              ? ' — 같은 보고를 두 번 눌렀거나 다른 창에서 먼저 보냈어요. 새로 쓴 것은 없어요.'
              : r.kakao === 'sent'
                ? ` — 카톡방 ${room} 에 보냈어요.`
                : r.kakao === 'test'
                  ? ' — 시험 모드라 카톡·IT재고에는 아무것도 안 썼어요.'
                  : ' — 카톡은 아래 상자를 확인해 주세요.'}
          </span>
        </div>
      )}
      {kakaoNote && r.kakao !== 'sent' && r.kakao !== 'test' && (
        <div className="pr-warn" role="alert">
          ⚠️ {kakaoNote}
          <button type="button" className="pr-warn-x" onClick={() => setKakaoNote('')} aria-label="알림 닫기">
            ×
          </button>
        </div>
      )}
      {notice?.warning && <div className="pr-warn">⚠️ {notice.warning}</div>}
      {notice?.confirmWarnings && notice.confirmWarnings.length > 0 && (
        <div className="pr-warn" role="status">
          {notice.confirmWarnings.map((w) => (
            <div key={w}>⚠️ {w}</div>
          ))}
        </div>
      )}
      {r.confirmColumnsMissing && (
        <div className="wd-match-warn" role="status" style={{ marginBottom: 10 }}>
          ⚠ 표(SQL 블록 C)를 아직 실행하지 않아 확인서·안 들어온 기기·특이사항 칸을 못 읽었어요 — Supabase SQL Editor 에서 supabase/withdrawal_schema.sql 맨 끝 블록 C 를
          먼저 실행해 주세요.
        </div>
      )}
      {info && <div className="wd-info">{info}</div>}
      {error && (
        <div className="wd-error" role="alert">
          {error}
        </div>
      )}

      {!voided && companyOthers.length > 0 && (
        <div className="wd-match-warn" role="alert" style={{ marginBottom: 10 }}>
          ⚠ {companyMismatchText(r.company, companyOthers)}.{' '}
          {canVoid ? (
            <>
              잘못 올린 보고면 아래 <b>🚫 이 보고 취소하기</b>에서 이유 <b>다른 현장·업체를 잘못 고름</b>을 고른 뒤 <b>✍ 같은 사진으로 다시 쓰기</b>로 바로잡아 주세요(카톡에 정정 줄이 붙어요).
              같은 업체가 맞으면 그대로 두세요.
            </>
          ) : (
            '같은 업체가 맞는지 확인해 주세요.'
          )}
        </div>
      )}
      {voided && (
        <VoidBanner
          voidedAt={r.voidedAt}
          voidedBy={r.voidedBy}
          reason={r.voidReason}
          replacement={
            r.replacement
              ? {
                  href: `/withdrawal/${r.replacement.id}`,
                  label: `${ymdShort(r.replacement.reportDate)} ${r.replacement.company || '(업체 미입력)'}${
                    r.replacement.isTest ? ' (시험)' : r.replacement.sentAt ? '' : ' (카톡 아직)'
                  }`,
                }
              : null
          }
          busy={busy || voidBusy || !!rewriting}
          rewriting={rewriting}
          restoreBlock={null}
          onRewrite={() => void onRewrite()}
          onRestore={() => void onRestore()}
          onCopyNotice={() => void onCopyNotice()}
        />
      )}
      {r.replacesId && (
        // 대신 쓴 보고 — 앞(취소한) 보고 링크
        <div className="wd-fill" role="note">
          <span>
            ✍ 취소한 앞 보고를 대신하는 보고예요
            {r.replaces
              ? ` — ${ymdShort(r.replaces.reportDate)} ${r.replaces.company || '(업체 미입력)'} 보고(${r.replaces.unitCount}대)${
                  r.replaces.voided ? '' : ' · 앞 보고의 취소가 되돌려져 있어요'
                }`
              : ' — 앞 보고를 찾지 못했어요'}
          </span>
          {r.replaces && (
            <Link className="wd-link" href={`/withdrawal/${r.replaces.id}`} prefetch={false}>
              앞 보고 보기 →
            </Link>
          )}
        </div>
      )}

      <section className="panel wd-head">
        <div className="wd-head-top">
          <div className="wd-head-title">
            <span className="wd-head-date">{reportDateLabel(r.reportDate)} 회수</span>
            <h2>{r.company || r.companyFull || '(업체 미입력)'}</h2>
            {r.companyFull && r.companyFull !== r.company && <div className="wd-head-full">{r.companyFull}</div>}
          </div>
          <div className="wd-head-tags">
            {voided && <span className="wd-badge tone-muted">취소됨</span>}
            {r.replacesId && <span className="wd-badge tone-cat">정정</span>}
            {r.isTest && <span className="wd-badge tone-muted">🧪 시험</span>}
            {r.region && <span className="wd-badge tone-region">{r.region}</span>}
          </div>
        </div>
        <dl className="wd-dl">
          <div>
            <dt>순번</dt>
            <dd>{r.leaseNo || '-'}</dd>
          </div>
          <div>
            <dt>요청자</dt>
            <dd>{r.requester || '-'}</dd>
          </div>
          <div>
            <dt>작성자</dt>
            <dd>{r.author || '-'}</dd>
          </div>
          <div className="wide">
            <dt>회수사유</dt>
            <dd>{r.reason || '-'}</dd>
          </div>
          <div>
            <dt>기기</dt>
            <dd>
              {r.units.length}대{outsideCount ? ` (확인서 밖 ${outsideCount})` : ''}
              {notInList ? ` (${withConfirm ? '어디에도 없음' : '임대리스트 없음'} ${notInList})` : ''}
            </dd>
          </div>
          <div>
            <dt>저장</dt>
            <dd>{kstStamp(r.createdAt) || '-'}</dd>
          </div>
          {r.note && (
            <div className="wide">
              <dt>특이사항</dt>
              <dd style={{ whiteSpace: 'pre-wrap' }}>{r.note}</dd>
            </div>
          )}
        </dl>
      </section>

      {voided ? (
        // 취소된 보고 — 카톡에 나갔던 글 기록만(다시 보내기·확인함 없음 — V6)
        <section className="wd-kakao" aria-label="카톡에 나간 글">
          <div className="wd-kakao-head">
            <span className="wd-badge tone-muted">취소됨</span>
            <span className="wd-kakao-text">
              이 글은 카톡방 {room} 에 나갔던 글이에요(기록). 카톡 글은 지워지지 않아요 — 다시 쓴 보고를 보내면 맨 위 &lsquo;정정&rsquo; 한 줄로 바로잡아요.
            </span>
          </div>
          <pre className="wd-msg">{r.message || '(저장된 글이 없어요)'}</pre>
        </section>
      ) : (
        <KakaoBox report={r} busy={busy} onCopy={onCopy} onRetry={onRetry} onConfirm={onConfirm} />
      )}

      {withConfirm && (
        <section className="panel wd-sec">
          <h3 className="wd-sec-title">
            {voided ? `그때 고른 영업 확인서 ${savedConfirms.length}장 (취소됨)` : `영업 확인서 ${savedConfirms.length}장`}
          </h3>
          {voided && (
            <div className="wd-match-note" style={{ marginBottom: 8 }}>
              이 보고를 취소해서 아래 확인서는 풀렸어요 — 다른 반출 보고에서 다시 고를 수 있어요. 아래는 보낼 때의 기록이에요(읽기만).
            </div>
          )}
          {!voided && earlierView.status === 'loading' && <div className="wd-match-note">확인서의 다른 보고 기록을 읽는 중…</div>}
          {!voided && earlierView.status === 'error' && (
            <div className="wd-match-warn" style={{ marginBottom: 8 }}>
              ⚠ 확인서를 다시 못 읽어서, 이 보고에 없는 줄은 &lsquo;🔒 다른 보고&rsquo;로만 보여요(날짜 없이).
            </div>
          )}
          {confirmBoxes.map((b) => {
            const cid = b.confirm.id;
            const img = r.confirmImages?.find((i) => i.confirmId === cid && i.pages.length > 0);
            // 취소된 보고엔 그림 붙이기 없음(서버도 거절 — confirm_ids 가 빔)
            const canAttach = !r.isTest && !r.confirmColumnsMissing && !voided;
            return (
              <ConfirmSummaryBox
                key={cid}
                confirm={b.confirm}
                rows={b.rows}
                progress={b.progress}
                remainHref={b.remainHref}
                image={img ? { pageCount: img.pages.length, capturedAt: img.capturedAt } : null}
                onViewImage={
                  img ? () => setCfZoom({ urls: img.pages.map((p) => p.url), title: `${b.confirm.docNo || '확인서'} 확인서 그림` }) : undefined
                }
                attachSlot={
                  canAttach ? (
                    attachId === cid ? (
                      <ConfirmImageCard
                        mode="attach"
                        confirmId={cid}
                        docNo={b.confirm.docNo}
                        state={imageStates[cid]}
                        registerFrame={registerFrame}
                        onRemake={() => {
                          attachDone.current = '';
                          remakeImage(cid);
                        }}
                        disabled={attaching}
                      />
                    ) : (
                      <button type="button" className="btn btn-ghost wd-btn" onClick={() => setAttachId(cid)} disabled={busy || attaching || attachId !== null}>
                        📄 확인서 그림 붙이기
                      </button>
                    )
                  ) : undefined
                }
              />
            );
          })}
        </section>
      )}

      <section className="panel wd-sec">
        <h3 className="wd-sec-title">
          기기 {r.units.length}대{withConfirm && outsideCount ? ` · 확인서 밖 ${outsideCount}대` : ''}
        </h3>
        <ol className="wd-units-view">
          {r.units.map((u, i) => {
            const cond = unitCondition(u);
            const lineText = withConfirm ? confirmLineText(savedConfirms, u) : null;
            const lineHit = withConfirm ? resolveLineRef(savedConfirms, u.confirmLine) : null;
            return (
              <li key={u.key} className="wd-unit-view">
                <div className="wd-unit-view-top">
                  <span className="wd-unit-no">{i + 1})</span>
                  <span className="wd-badge tone-cat">{u.category}</span>
                  <b>{u.assetId || '자산번호 없음'}</b>
                  <span className="wd-unit-view-sn">S/N {u.serial || '없음'}</span>
                  {cond !== '정상' && <span className={`wd-badge ${CONDITION_TONE[cond] ?? 'tone-bad'}`}>{cond}</span>}
                  {withConfirm && !lineText && <span className="wd-badge tone-muted">확인서 밖</span>}
                </div>
                {u.model && <div className="wd-unit-view-model">{u.model}</div>}
                {(u.accessories?.length || u.note) && (
                  <div className="wd-unit-view-model">
                    {u.accessories?.length ? `같이 온 것: ${u.accessories.join('·')}` : ''}
                    {u.accessories?.length && u.note ? ' · ' : ''}
                    {u.note ? `메모: ${u.note}` : ''}
                  </div>
                )}
                {lineText && (
                  <div className="wd-unit-view-model">
                    📋 확인서 줄: {lineText}
                    {u.lineAck && lineHit && (
                      <span className="wd-cf-note-warn">
                        {' '}
                        · 확인서 값과 다름(확인함 — 확인서 {[lineHit.line.assetId, lineHit.line.serial].filter(Boolean).join(' / ') || '번호 없음'})
                      </span>
                    )}
                  </div>
                )}
                {u.match.state === 'matched' ? (
                  <div className="wd-unit-view-match">
                    <div className="wd-match-sub">
                      {u.match.via === 'confirm_seq'
                        ? '확인서 순번으로 이은 임대리스트 기록'
                        : u.match.via === 'photo_auto'
                          ? '사진으로 저절로 이은 임대리스트 기록'
                          : '임대리스트 기록'}
                      {u.match.source === 'rental_copy' ? '(사본 기준)' : ''} — {kstStamp(u.match.checkedAt)} 확인
                    </div>
                    {u.match.differs && u.match.differs.length > 0 && (
                      <div className="wd-match-warn" style={{ margin: '4px 0' }}>
                        ⚠ 임대리스트 기록과 {u.match.differs.map((f) => (f === 'assetId' ? '자산번호' : 'S/N')).join('·')}가 달라요(막지 않음 — 확인서 기준으로 보냄).
                      </div>
                    )}
                    <RentalRecordLines rec={u.match} />
                  </div>
                ) : u.match.state === 'confirm_only' ? (
                  <div className="wd-unit-view-match">
                    <div className="wd-match-sub">
                      <b>임대리스트 기록 없이(확인서 기준)</b> —{' '}
                      {u.match.reason === 'error' ? '보낼 때 임대리스트를 못 읽었어요' : '확인서 순번으로 임대리스트 기록을 못 찾았어요'}
                      {u.match.checkedAt ? ` (${kstStamp(u.match.checkedAt)})` : ''}
                    </div>
                  </div>
                ) : (
                  <div className="wd-unit-view-none">
                    {withConfirm ? '확인서·임대리스트 어디에도 없는 기기(체크해서 보냄)' : '임대리스트에 없는 기기(체크해서 보냄)'}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {!r.isTest && !voided && (
        <StockBox
          units={r.units}
          stock={stock}
          enabled={WITHDRAWAL_STOCK_ENABLED}
          watching={watching}
          busy={busy}
          sentAt={r.sentAt}
          createdAt={r.createdAt}
          locations={locations}
          onRetry={(locs) => void onStockRetry(locs)}
          onHandoff={(key) => void onHandoff(key)}
        />
      )}
      {/* 취소된 보고 — 재고 다시 넣기·위치 넣기·입고 대장 넘기기 대신 "IT재고에서 바뀐 기기"(V15, 지금 값은 누를 때만 읽기) */}
      {voided && (
        <VoidStockBox
          items={voidItems}
          inventoryHref={(assetId) => `/?asset=${encodeURIComponent(assetId)}`}
          replacement={!!r.replacement}
          nowValues={stockNow.values}
          nowBusy={stockNow.busy}
          nowError={stockNow.error}
          onReadNow={() => void onReadStockNow()}
        />
      )}

      <section className="panel wd-sec">
        <h3 className="wd-sec-title">
          사진 {r.photos.length}장
          <a className="wd-link" href={`/album?id=${encodeURIComponent(r.id)}`} target="_blank" rel="noopener noreferrer">
            📷 모아보기 열기 ↗
          </a>
        </h3>
        <PhotoStrip photos={r.photos} onZoom={setZoom} />
        <div className="wd-match-sub">
          사진은 <b>더 올릴 수 있어요</b>(카톡방에도 &lsquo;사진 n장 더 올렸어요&rsquo; 한 줄이 가요). 한 번 넣은 사진은 지울 수 없어요(카톡의 사진 주소가
          깨지지 않게).
        </div>
        {/* (2026-12-24) 보낸 뒤 사진 더 올리기 — 보낸(시험 포함)·취소 안 된 보고만. 핸드폰이 주 사용처 */}
        {canAddPhotos && (
          <AddPhotosBox
            reportId={r.id}
            photos={r.photos}
            busy={busy}
            onAttach={onAddPhotos}
            onNotify={onNotifyPhotos}
            onConfirmNotice={onConfirmPhotoNotice}
          />
        )}
      </section>

      {canDelete && (
        <section className="wd-danger">
          <button type="button" className="btn btn-ghost wd-btn wd-btn-danger" onClick={onDelete} disabled={busy}>
            🗑 이 보고 지우기
          </button>
          <span>{r.isTest ? '시험 보고라 지울 수 있어요.' : '카톡으로 아직 안 보낸 보고라 지울 수 있어요.'} 사진도 같이 지워져요.</span>
        </section>
      )}
      {canVoid && (
        <section className="wd-danger">
          <button type="button" className="btn btn-ghost wd-btn wd-btn-danger" onClick={openVoid} disabled={busy || voidBusy}>
            🚫 이 보고 취소하기
          </button>
          <span>
            카톡으로 보낸 보고는 지울 수 없어요 — 잘못 보냈으면 취소하고 같은 사진으로 다시 써요(목록에서 숨겨지고, 카톡의 사진 링크는 그대로 열려요).{' '}
            <b>사진만 더 넣고 싶으면 취소하지 말고</b> 위 사진 칸의 <b>📷 사진 더 올리기</b> 를 써 주세요.
          </span>
        </section>
      )}
      {voidNeedsSql && (
        <section className="wd-danger">
          <span>
            보낸 보고를 취소하려면 관리자가 Supabase SQL Editor 에서 supabase/withdrawal_schema.sql 맨 끝 &lsquo;블록 D&rsquo; 를 먼저 실행해야 해요.
          </span>
        </section>
      )}

      <VoidSheet
        open={voidOpen}
        company={r.company}
        people={voidPeople}
        busy={voidBusy}
        error={voidError}
        onClose={() => {
          if (!voidBusy) setVoidOpen(false);
        }}
        onSubmit={(v) => void submitVoid(v)}
      />

      {cfZoom && cfZoom.urls.length > 0 && (
        <PhotoLightbox photos={cfZoom.urls.map((u) => ({ url: u }))} startIndex={0} title={cfZoom.title} onClose={() => setCfZoom(null)} />
      )}

      {zoom !== null && r.photos.length > 0 && (
        <PhotoLightbox
          photos={r.photos.map((p) => ({ url: p.url }))}
          startIndex={zoom}
          title={r.company || '반출 보고'}
          onClose={() => setZoom(null)}
        />
      )}
    </div>
  );
}
