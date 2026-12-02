'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  attachWithdrawalConfirmImage,
  confirmWithdrawalKakao,
  deleteWithdrawalReport,
  getWithdrawalReport,
  getWithdrawalStock,
  handoffWithdrawalToReceiving,
  listWithdrawalLocations,
  retryWithdrawalKakao,
  retryWithdrawalStock,
} from '@/app/withdrawal/actions';
import PhotoLightbox from '@/components/PhotoLightbox';
import { WITHDRAWAL_KAKAO_ROOM, WITHDRAWAL_STOCK_ENABLED } from '@/lib/withdrawal/config';
import { confirmLineStatuses, confirmProgress, lineLabel, resolveLineRef, unitCondition } from '@/lib/withdrawal/confirmMatch';
import { reportDateLabel } from '@/lib/withdrawal/message';
import type {
  ConfirmEarlierLine,
  ConfirmLineView,
  ConfirmLookupResult,
  ReturnConfirm,
  WithdrawalReport,
  WithdrawalStockView,
  WithdrawalUnit,
} from '@/lib/withdrawal/types';
import ConfirmImageCard from './ui/ConfirmImageCard';
import ConfirmSummaryBox, { type SummaryRow } from './ui/ConfirmSummaryBox';
import { useConfirmImages } from './useConfirmImages';
import KakaoBox from './ui/KakaoBox';
import PhotoStrip from './ui/PhotoStrip';
import StockBox from './ui/StockBox';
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
  const stockEligible = !initial.isTest && WITHDRAWAL_STOCK_ENABLED && initial.units.some((u) => u.stock.want);
  const [watchToken, setWatchToken] = useState(justSaved && stockEligible ? 1 : 0);
  const [watching, setWatching] = useState(watchToken > 0);
  const room = `"${WITHDRAWAL_KAKAO_ROOM}"`;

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

  // 다른 보고에 들어온 줄(🔒)·남은 줄은 확인서를 한 번 다시 읽어야 앎 — 필요할 때만 1번(주기적으로 다시 안 읽음)
  useEffect(() => {
    if (!needsEarlier || report.confirmColumnsMissing) return;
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
  }, [needsEarlier, savedConfirms, report.id, report.confirmColumnsMissing]);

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
    const earlier = earlierView.status === 'done' ? earlierView.earlier : [];
    return savedConfirms.map((c) => {
      let views: ConfirmLineView[] = confirmLineStatuses(c, report.units, savedMissing, earlier);
      if (earlierView.status !== 'done') {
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
      const now = earlierView.status === 'done' ? earlierView.fresh.get(c.id) : undefined;
      const deleted = earlierView.status === 'done' && (earlierView.gone.has(c.id) || !!now?.salesDeleted);
      if (!deleted) {
        const base = now ?? c;
        const remain = confirmLineStatuses(base, report.units, [], earlier).filter((v) => v.status.state === 'open' || v.status.state === 'missing');
        const hasMissing = views.some((v) => v.status.state === 'missing');
        if (earlierView.status === 'done' ? remain.length > 0 : hasMissing) remainHref = `/withdrawal/new?confirm=${encodeURIComponent(c.id)}`;
      }
      return { confirm: c, rows, progress: confirmProgress(c.id, views), remainHref };
    });
  }, [savedConfirms, report.units, savedMissing, earlierView]);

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

  const r = report;
  const notInList = r.units.filter((u) => u.match.state === 'not_in_list').length;
  const canDelete = r.sentAt === null;
  const withConfirm = savedConfirms.length > 0;
  const outsideCount = withConfirm ? r.units.filter((u) => !resolveLineRef(savedConfirms, u.confirmLine)).length : 0;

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

      <section className="panel wd-head">
        <div className="wd-head-top">
          <div className="wd-head-title">
            <span className="wd-head-date">{reportDateLabel(r.reportDate)} 회수</span>
            <h2>{r.company || r.companyFull || '(업체 미입력)'}</h2>
            {r.companyFull && r.companyFull !== r.company && <div className="wd-head-full">{r.companyFull}</div>}
          </div>
          <div className="wd-head-tags">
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

      <KakaoBox report={r} busy={busy} onCopy={onCopy} onRetry={onRetry} onConfirm={onConfirm} />

      {withConfirm && (
        <section className="panel wd-sec">
          <h3 className="wd-sec-title">영업 확인서 {savedConfirms.length}장</h3>
          {earlierView.status === 'loading' && <div className="wd-match-note">확인서의 다른 보고 기록을 읽는 중…</div>}
          {earlierView.status === 'error' && (
            <div className="wd-match-warn" style={{ marginBottom: 8 }}>
              ⚠ 확인서를 다시 못 읽어서, 이 보고에 없는 줄은 &lsquo;🔒 다른 보고&rsquo;로만 보여요(날짜 없이).
            </div>
          )}
          {confirmBoxes.map((b) => {
            const cid = b.confirm.id;
            const img = r.confirmImages?.find((i) => i.confirmId === cid && i.pages.length > 0);
            const canAttach = !r.isTest && !r.confirmColumnsMissing;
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

      {!r.isTest && (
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

      <section className="panel wd-sec">
        <h3 className="wd-sec-title">
          사진 {r.photos.length}장
          <a className="wd-link" href={`/album?id=${encodeURIComponent(r.id)}`} target="_blank" rel="noopener noreferrer">
            📷 모아보기 열기 ↗
          </a>
        </h3>
        <PhotoStrip photos={r.photos} onZoom={setZoom} />
        <div className="wd-match-sub">보낸 보고의 사진은 지울 수 없어요(카톡의 사진 주소가 깨지지 않게).</div>
      </section>

      {canDelete && (
        <section className="wd-danger">
          <button type="button" className="btn btn-ghost wd-btn wd-btn-danger" onClick={onDelete} disabled={busy}>
            🗑 이 보고 지우기
          </button>
          <span>{r.isTest ? '시험 보고라 지울 수 있어요.' : '카톡으로 아직 안 보낸 보고라 지울 수 있어요.'} 사진도 같이 지워져요.</span>
        </section>
      )}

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
