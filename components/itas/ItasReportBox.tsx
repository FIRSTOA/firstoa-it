'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  confirmItasReportKakao,
  listItasReports,
  previewItasReport,
  retryItasReportKakao,
  sendItasReport,
} from '@/app/itas/reportActions';
import { ITAS_REPORT_KAKAO_ENABLED, ITAS_REPORT_KAKAO_ROOM, ITAS_REPORT_MAX_PER_TICKET } from '@/lib/itas/reportConfig';
import {
  kakaoErrorText,
  photoCountLabel,
  type ItasKakaoDelivery,
  type ItasKakaoState,
  type ItasReportFail,
  type ItasReportPreviewOk,
  type ItasReportView,
} from '@/lib/itas/reportMessage';
import { useOverlayClose } from '@/lib/useOverlayClose';

/**
 * ITAS 📨 카톡 처리 보고 상자(설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md §5-1·§5-4 · N25~N32 · K12~K19) — IT 처리 패널 안, 사진 상자 다음.
 * - 카톡은 [📨 카톡 보내기] → 미리 보기 창(서버가 **저장된** 값으로 만든 글) → [보내기] 로만(QA4). 저장만으론 안 감.
 * - 보내는 글은 늘 서버 글 — 화면은 미리 보기에서 본 글(seenMessage)만 넘김. 그 사이 바뀌면 새 글을 보여 주고 다시 확인(N26).
 * - 폼에 저장 안 한 변경(dirty)·사진 올리는 중·이름 없음·앞 보고가 '모름'이면 단추를 막음(서버도 다시 막음).
 * - 목록은 상자를 열 때 1번 + 보낸·다시 보낸·확인함 뒤(돌려받은 줄로 바꿔 끼움)만 — 폴링 없음.
 * - 카톡 스위치(ITAS_REPORT_KAKAO_ENABLED)가 꺼져 있으면 미리 보기·📋 보고 글 복사·[확인함]만.
 * - 로그(console)에 글·방 이름·업체명 없음.
 */
type Props = {
  ticketId: string;
  /** 저장하는 사람 이름(IT 처리 폼 아래 칸 — 같은 값) */
  by: string;
  /** 폼에 저장 안 한 변경이 있음 */
  dirty: boolean;
  /** 사진 올리는 중 */
  photoBusy: boolean;
  /** 방금 저장함(저장됨 ✓ 이고 그 뒤 안 고침) — "카톡으로 알리려면" 안내만 */
  saved: boolean;
  /** 보낸 뒤 — 사진 잠김 표시가 바뀌므로 사진 목록 다시 읽기 */
  onReported: () => void;
  /** 합쳐진 접수 → 남은 접수로 */
  onRedirect: (path: string) => void;
};

const STATE_CLASS: Record<ItasKakaoState, string> = { sent: 'is-sent', uncertain: 'is-unsure', failed: 'is-fail', pending: 'is-fail' };
const STATE_LABEL: Record<ItasKakaoState, string> = { sent: '보냄', uncertain: '갔는지 모름', failed: '못 보냄', pending: '못 보냄' };

/** 시각 → "12/11 14:03"(한국 시각) */
function whenText(iso: string | null): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const p = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(t));
  const g = (k: string) => p.find((x) => x.type === k)?.value ?? '';
  return `${g('month')}/${g('day')} ${g('hour')}:${g('minute')}`;
}

function photoText(r: { before: number; after: number }): string {
  return photoCountLabel(r.before, r.after) || '사진 없음';
}

function deliveryText(d: ItasKakaoDelivery): { text: string; warn: boolean } {
  if (!('code' in d)) return d.kakao === 'sent' ? { text: '카톡방에 보냈어요 ✓', warn: false } : { text: '이미 보낸 보고예요.', warn: false };
  if (d.kakao === 'uncertain') return { text: `갔는지 몰라요 — 카톡방을 보고 [확인함]을 눌러 주세요. (${kakaoErrorText(d.code)})`, warn: true };
  if (d.kakao === 'failed') return { text: `못 보냈어요 — ${kakaoErrorText(d.code)}. [🔁 다시 보내기]나 [📋 글 복사]로 붙여 주세요.`, warn: true };
  if (d.code === 'off') return { text: '카톡 보내기가 꺼져 있어요 — 📋 글 복사로 카톡방에 붙여 주세요.', warn: true };
  return { text: `카톡에 넣지 못했어요(${/^[a-z0-9_]{1,40}$/.test(d.code) ? d.code : '?'}) — 보고 목록을 확인해 주세요.`, warn: true };
}

/** 복사 — 안 되는 기기(아이폰 홈 화면 앱 등)는 false(부르는 쪽이 글 칸을 보여 줌) */
async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function mergeReport(list: ItasReportView[], r: ItasReportView): ItasReportView[] {
  return [r, ...list.filter((x) => x.id !== r.id)].sort((a, b) => b.seq - a.seq);
}

type Preview =
  | { phase: 'loading' }
  | { phase: 'ready'; data: ItasReportPreviewOk; changedNote: string; sendError: string }
  | { phase: 'error'; error: string; redirectTo?: string };

const BLOCK_TEXT: Record<string, string> = {
  empty: '처리내용이나 사진이 있어야 보내요 — 처리내용을 적어 저장하거나 사진을 올려 주세요.',
  uncertain_open: '앞 보고가 갔는지 몰라요 — 카톡방을 보고 [확인함]을 먼저 눌러 주세요.',
  same: '이미 보낸 글과 같아요 — 바뀐 게 없어 보낼 게 없어요.',
  too_many: `한 접수에 카톡 보고는 ${ITAS_REPORT_MAX_PER_TICKET}번까지예요.`,
};

export default function ItasReportBox({ ticketId, by, dirty, photoBusy, saved, onReported, onRedirect }: Props) {
  const [reports, setReports] = useState<ItasReportView[] | null>(null);
  const [listErr, setListErr] = useState('');
  const [noTable, setNoTable] = useState(false);
  const [acting, setActing] = useState(false);
  const [note, setNote] = useState<{ text: string; warn: boolean } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState('');
  const [manual, setManual] = useState<{ label: string; text: string } | null>(null);
  const [mounted, setMounted] = useState(false);
  const startedRef = useRef('');
  const timer = useRef<number | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    setMounted(true);
    return () => {
      alive.current = false;
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  const failNote = useCallback(
    (f: ItasReportFail) => {
      if (f.redirectTo) {
        onRedirect(f.redirectTo);
        return;
      }
      if (f.code === 'no_table') setNoTable(true);
      setNote({ text: f.error, warn: true });
    },
    [onRedirect],
  );

  const load = useCallback(async () => {
    setListErr('');
    try {
      const res = await listItasReports(ticketId);
      if (!alive.current) return;
      if (res.ok) {
        setReports(res.reports);
        setNoTable(false);
      } else if (res.code === 'no_table') {
        setNoTable(true);
      } else if (res.redirectTo) {
        onRedirect(res.redirectTo);
      } else {
        setListErr(res.error);
      }
    } catch {
      if (alive.current) setListErr('보고 목록을 못 읽었어요 — [다시 읽기]를 눌러 주세요.');
    }
  }, [ticketId, onRedirect]);

  // 상자를 열 때 한 번(같은 접수면 다시 안 읽음)
  useEffect(() => {
    if (startedRef.current === ticketId) return;
    startedRef.current = ticketId;
    void load();
  }, [ticketId, load]);

  async function copy(label: string, text: string) {
    setManual(null);
    if (await copyText(text)) {
      setCopied(label);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(''), 1800);
    } else {
      setManual({ label, text });
    }
  }

  const list = reports ?? [];
  // 줄에 보일 보고 = 손볼 것(모름 → 못 보냄) 먼저, 없으면 가장 최근
  const latest =
    list.find((r) => r.state === 'uncertain') ?? list.find((r) => r.state === 'failed' || r.state === 'pending') ?? list[0] ?? null;
  const hasUncertain = list.some((r) => r.state === 'uncertain');
  const name = by.trim();

  // [📨 카톡 보내기]를 막는 이유(서버도 다시 막음 — 화면은 먼저 알려 주기만)
  const blockWhy = noTable
    ? '처리 보고 표가 아직 없어요 — 순서표 40번 SQL 먼저'
    : dirty
      ? '먼저 저장해 주세요 — 저장 안 한 내용은 카톡에 안 가요'
      : photoBusy
        ? '사진 올리는 중이에요 — 다 올라간 뒤 눌러 주세요'
        : !name
          ? '이름을 먼저 적어 주세요(위 "저장하는 사람" 칸)'
          : hasUncertain
            ? '앞 보고가 갔는지 몰라요 — 카톡방을 보고 [확인함]을 먼저'
            : '';

  async function openPreview() {
    if (blockWhy || acting) return;
    setNote(null);
    setManual(null);
    setPreview({ phase: 'loading' });
    try {
      const res = await previewItasReport(ticketId);
      if (!alive.current) return;
      if (res.ok) setPreview({ phase: 'ready', data: res, changedNote: '', sendError: '' });
      else {
        if (res.code === 'no_table') setNoTable(true);
        setPreview({ phase: 'error', error: res.error, redirectTo: res.redirectTo });
      }
    } catch {
      if (alive.current) setPreview({ phase: 'error', error: '미리 보기를 못 만들었어요 — 인터넷 연결을 확인하고 다시 눌러 주세요.' });
    }
  }

  function closePreview() {
    if (sending) return;
    setPreview(null);
    setManual(null);
  }

  async function send() {
    if (!preview || preview.phase !== 'ready' || sending) return;
    const data = preview.data;
    if (!data.enabled || data.block || !data.message) return;
    if (!name) {
      setPreview({ ...preview, sendError: '이름을 먼저 적어 주세요(위 "저장하는 사람" 칸).' });
      return;
    }
    setSending(true);
    setPreview({ ...preview, sendError: '', changedNote: '' });
    try {
      const res = await sendItasReport({ ticketId, by: name, seenMessage: data.message });
      if (!alive.current) return;
      if (res.ok) {
        setReports((cur) => mergeReport(cur ?? [], res.report));
        setNote(deliveryText(res.delivery));
        setPreview(null);
        onReported();
        return;
      }
      if (res.code === 'changed') {
        setPreview({
          phase: 'ready',
          data: { ...data, message: res.message },
          changedNote: '그 사이 내용이 바뀌었어요 — 바뀐 글을 확인하고 다시 눌러 주세요.',
          sendError: '',
        });
        return;
      }
      if (res.redirectTo) {
        setPreview(null);
        onRedirect(res.redirectTo);
        return;
      }
      if (res.code === 'no_table') setNoTable(true);
      if (res.code === 'busy' || res.code === 'uncertain_open' || res.code === 'same') void load();
      setPreview({ ...preview, sendError: res.error, changedNote: '' });
    } catch {
      if (alive.current) {
        setPreview({ ...preview, sendError: '보내기 결과를 못 받았어요 — 카톡방에 글이 왔는지 보고, 보고 목록을 [다시 읽기]로 확인해 주세요.', changedNote: '' });
        void load();
      }
    } finally {
      if (alive.current) setSending(false);
    }
  }

  async function retry(r: ItasReportView) {
    if (acting) return;
    if (!name) {
      setNote({ text: '이름을 먼저 적어 주세요(위 "저장하는 사람" 칸).', warn: true });
      return;
    }
    setActing(true);
    setNote(null);
    try {
      const res = await retryItasReportKakao({ reportId: r.id, by: name });
      if (!alive.current) return;
      if (res.ok) {
        setReports((cur) => mergeReport(cur ?? [], res.report));
        setNote(deliveryText(res.delivery));
        onReported();
      } else failNote(res);
    } catch {
      if (alive.current) {
        setNote({ text: '다시 보내기 결과를 못 받았어요 — 카톡방을 보고 보고 목록을 [다시 읽기]로 확인해 주세요.', warn: true });
        void load();
      }
    } finally {
      if (alive.current) setActing(false);
    }
  }

  /** [확인함] — 모름 줄은 화면이 본 sentAt 그대로(모름 표시만 지움), 실패 줄을 직접 보냈으면 null(→ 보냄) */
  async function confirm(r: ItasReportView, how: 'arrived' | 'manual') {
    if (acting) return;
    if (!name) {
      setNote({ text: '이름을 먼저 적어 주세요(위 "저장하는 사람" 칸).', warn: true });
      return;
    }
    const ask =
      how === 'arrived'
        ? '카톡방에 이 보고 글이 온 걸 확인했나요?'
        : '📋 글 복사로 카톡방에 직접 붙여 보냈나요? 보냄으로 바꾸면 이 보고는 다시 보낼 수 없어요.';
    if (!window.confirm(ask)) return;
    setActing(true);
    setNote(null);
    try {
      const res = await confirmItasReportKakao({ reportId: r.id, expectedSentAt: r.state === 'uncertain' ? r.sentAt : null, by: name });
      if (!alive.current) return;
      if (res.ok) {
        setReports((cur) => mergeReport(cur ?? [], res.report));
        setNote({ text: '확인함 — 보냄으로 바꿨어요.', warn: false });
        onReported();
      } else {
        failNote(res);
        if (res.code === 'busy') void load();
      }
    } catch {
      if (alive.current) setNote({ text: '확인함을 저장하지 못했어요 — 잠시 뒤 다시 눌러 주세요.', warn: true });
    } finally {
      if (alive.current) setActing(false);
    }
  }

  // 지금 줄(가장 최근 보고)
  const lineClass = acting || sending ? 'is-sending' : latest ? STATE_CLASS[latest.state] : '';
  const lineText = (() => {
    if (sending) return '카톡으로 보내는 중…';
    if (acting) return '처리하는 중…';
    if (!latest) return '아직 카톡으로 보낸 처리 보고가 없어요';
    const head = `${latest.seq}번째`;
    if (latest.state === 'sent') return `${head} · 보냄 ${whenText(latest.sentAt)} · ${photoText(latest)}`;
    if (latest.state === 'uncertain') return `${head} · 갔는지 몰라요 — 카톡방을 봐 주세요 (${kakaoErrorText(latest.kakaoError)})`;
    const why = kakaoErrorText(latest.kakaoError);
    return `${head} · 못 보냈어요${why ? ` — ${why}` : ''}`;
  })();

  const kakaoOff = !ITAS_REPORT_KAKAO_ENABLED;

  return (
    // 위 여백: 사진 상자와 붙지 않게 — 디자인실 클래스에 여백이 생기면 이 style 은 지울 것
    <div className="itas-rpt">
      <div className="itas-rpt-title">
        <h3>📨 카톡 보고</h3>
        <span className="itas-rpt-room">{ITAS_REPORT_KAKAO_ROOM}</span>
      </div>

      {noTable ? (
        <div className="itas-rpt-line is-unsure" role="alert">
          <span>처리 보고 표가 아직 없어요 — 순서표 40번 SQL 을 먼저 실행해 주세요.</span>
        </div>
      ) : (
        <div className={`itas-rpt-line ${lineClass}`.trim()} role="status">
          <span>{reports === null ? (listErr ? '보고 목록을 못 읽었어요(아래 다시 읽기)' : '보고 목록을 읽는 중이에요…') : lineText}</span>
          <button type="button" className="btn" onClick={() => void openPreview()} disabled={!!blockWhy || acting || sending || preview !== null}>
            📨 카톡 보내기
          </button>
          {blockWhy ? (
            <span className="itas-rpt-why">{blockWhy}</span>
          ) : kakaoOff ? (
            <span className="itas-rpt-why">카톡 보내기는 준비 중이에요 — 미리 보기에서 📋 보고 글 복사로 방에 붙여 주세요.</span>
          ) : saved ? (
            <span className="itas-rpt-why">저장됨 — 카톡으로 알리려면 [📨 카톡 보내기]</span>
          ) : null}
          {latest && latest.state === 'uncertain' && (
            <div className="itas-rpt-actions">
              <button type="button" className="btn" onClick={() => void confirm(latest, 'arrived')} disabled={acting}>
                확인함(왔어요)
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => void copy(latest.id, latest.message)}>
                {copied === latest.id ? '✓ 복사됨' : '📋 글 복사'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => void confirm(latest, 'manual')} disabled={acting}>
                확인함(안 와서 직접 보냈어요)
              </button>
            </div>
          )}
          {latest && (latest.state === 'failed' || latest.state === 'pending') && (
            <div className="itas-rpt-actions">
              {!kakaoOff && (
                <button type="button" className="btn" onClick={() => void retry(latest)} disabled={acting || sending}>
                  🔁 다시 보내기
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={() => void copy(latest.id, latest.message)}>
                {copied === latest.id ? '✓ 복사됨' : '📋 글 복사'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => void confirm(latest, 'manual')} disabled={acting}>
                확인함(직접 보냈어요)
              </button>
            </div>
          )}
        </div>
      )}

      {note && (
        <div className={`itas-rpt-line ${note.warn ? 'is-unsure' : 'is-sent'}`} role={note.warn ? 'alert' : 'status'}>
          <span>{note.text}</span>
        </div>
      )}
      {listErr && (
        <div className="itas-rpt-line is-unsure" role="alert">
          <span>{listErr}</span>
          <button type="button" className="btn btn-ghost" onClick={() => void load()}>
            다시 읽기
          </button>
        </div>
      )}
      {manual && !preview && (
        <label className="itas-form">
          <span>복사가 안 돼요 — 아래 글을 직접 골라 복사해 주세요</span>
          <textarea readOnly value={manual.text} rows={6} onFocus={(e) => e.currentTarget.select()} autoFocus />
        </label>
      )}

      {list.length > 0 && (
        <details className="itas-rpt-hist">
          <summary>보낸 보고 {list.length}건</summary>
          <ul className="itas-rpt-hlist">
            {list.map((r) => (
              <li key={r.id} className="itas-rpt-hrow">
                <span className={`itas-rpt-st ${STATE_CLASS[r.state]}`}>{STATE_LABEL[r.state]}</span>
                <span>
                  {r.seq}번째 · {whenText(r.sentAt ?? r.createdAt) || '-'} · {r.author || '-'} · {photoText(r)}
                </span>
                <button type="button" className="btn btn-ghost" onClick={() => void copy(r.id, r.message)}>
                  {copied === r.id ? '✓ 복사됨' : '📋 글 복사'}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {mounted &&
        preview &&
        createPortal(
          <PreviewDialog
            preview={preview}
            sending={sending}
            copied={copied === '__preview'}
            manual={manual}
            onCopy={(text) => void copy('__preview', text)}
            onSend={() => void send()}
            onClose={closePreview}
            onRedirect={(p) => {
              setPreview(null);
              onRedirect(p);
            }}
          />,
          document.body,
        )}
    </div>
  );
}

function PreviewDialog({
  preview,
  sending,
  copied,
  manual,
  onCopy,
  onSend,
  onClose,
  onRedirect,
}: {
  preview: Preview;
  sending: boolean;
  copied: boolean;
  manual: { label: string; text: string } | null;
  onCopy: (text: string) => void;
  onSend: () => void;
  onClose: () => void;
  onRedirect: (path: string) => void;
}) {
  // Esc 로 닫기(보내는 중엔 안 닫힘)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const data = preview.phase === 'ready' ? preview.data : null;
  const block = data?.block ?? '';
  const canSend = !!data && data.enabled && !block && !!data.message;
  const prevSeq = data ? data.nextSeq - 1 : 0;

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    onClose();
  });

  return (
    <div
      className="modal-overlay open"
      {...overlay}
    >
      <div className="modal itas-rpt-modal" role="dialog" aria-modal="true" aria-label="카톡 미리 보기">
        <h2>카톡 미리 보기</h2>
        <span className="itas-rpt-room">{data?.room || ITAS_REPORT_KAKAO_ROOM}</span>

        {preview.phase === 'loading' && <div className="itas-rpt-asis">저장된 내용으로 글을 만드는 중이에요…</div>}
        {preview.phase === 'error' && (
          <div className="itas-rpt-resend" role="alert">
            {preview.error}
            {preview.redirectTo && (
              <>
                {' '}
                <Link
                  href={preview.redirectTo}
                  onClick={(e) => {
                    e.preventDefault();
                    onRedirect(preview.redirectTo as string);
                  }}
                >
                  남은 접수 열기
                </Link>
              </>
            )}
          </div>
        )}

        {data && (
          <>
            {data.lastSentAt && prevSeq >= 1 && (
              <div className="itas-rpt-resend">
                {whenText(data.lastSentAt)} 에 {prevSeq}번째를 보냈어요 — 바뀐 내용으로 {data.nextSeq}번째를 보내요.
              </div>
            )}
            {preview.phase === 'ready' && preview.changedNote && (
              <div className="itas-rpt-resend" role="alert">
                {preview.changedNote}
              </div>
            )}
            {block && (
              <div className="itas-rpt-resend" role="alert">
                {BLOCK_TEXT[block] ?? '지금은 보낼 수 없어요.'}
              </div>
            )}
            {data.message && (
              <>
                <pre className="itas-rpt-pre">{data.message}</pre>
                <div className="itas-rpt-asis">
                  {data.enabled ? '이 글이 카톡방에 그대로 가요.' : '카톡 보내기는 준비 중이에요 — 📋 보고 글 복사로 카톡방에 붙여 주세요.'}
                </div>
              </>
            )}
            {preview.phase === 'ready' && preview.sendError && (
              <div className="itas-rpt-resend" role="alert">
                {preview.sendError}
              </div>
            )}
            {manual && manual.label === '__preview' && (
              <label className="itas-form">
                <span>복사가 안 돼요 — 아래 글을 직접 골라 복사해 주세요</span>
                <textarea readOnly value={manual.text} rows={6} onFocus={(e) => e.currentTarget.select()} autoFocus />
              </label>
            )}
          </>
        )}

        <div className="itas-rpt-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={sending}>
            닫기
          </button>
          {data && data.message && (
            <button type="button" className={data.enabled ? 'btn' : 'btn btn-primary'} onClick={() => onCopy(data.message)}>
              {copied ? '✓ 복사됨' : '📋 보고 글 복사'}
            </button>
          )}
          {data?.enabled && (
            <button type="button" className="btn btn-primary" onClick={onSend} disabled={!canSend || sending}>
              {sending ? '보내는 중…' : '보내기'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
