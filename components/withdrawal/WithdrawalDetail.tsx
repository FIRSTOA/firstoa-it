'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { confirmWithdrawalKakao, deleteWithdrawalReport, getWithdrawalReport, retryWithdrawalKakao } from '@/app/withdrawal/actions';
import PhotoLightbox from '@/components/PhotoLightbox';
import { WITHDRAWAL_KAKAO_ROOM } from '@/lib/withdrawal/config';
import { reportDateLabel } from '@/lib/withdrawal/message';
import type { WithdrawalReport } from '@/lib/withdrawal/types';
import KakaoBox from './ui/KakaoBox';
import PhotoStrip from './ui/PhotoStrip';
import { RentalRecordLines } from './ui/RentalMatchBox';
import { copyText, kstStamp } from './wdFormat';

/** 보내기 직후 결과(서버가 준 안내 그대로) — 새 보고 화면이 보내기 성공 뒤 이 화면을 그대로 씀 */
export type WithdrawalNotice = { kakaoMessage?: string; warning?: string; alreadySaved?: boolean };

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
  const room = `"${WITHDRAWAL_KAKAO_ROOM}"`;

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
      setInfo('다시 읽었어요.');
    } else setError(res.error);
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
              {r.units.length}대{notInList ? ` (임대리스트 없음 ${notInList})` : ''}
            </dd>
          </div>
          <div>
            <dt>저장</dt>
            <dd>{kstStamp(r.createdAt) || '-'}</dd>
          </div>
        </dl>
      </section>

      <KakaoBox report={r} busy={busy} onCopy={onCopy} onRetry={onRetry} onConfirm={onConfirm} />

      <section className="panel wd-sec">
        <h3 className="wd-sec-title">기기 {r.units.length}대</h3>
        <ol className="wd-units-view">
          {r.units.map((u, i) => (
            <li key={u.key} className="wd-unit-view">
              <div className="wd-unit-view-top">
                <span className="wd-unit-no">{i + 1})</span>
                <span className="wd-badge tone-cat">{u.category}</span>
                <b>{u.assetId || '자산번호 없음'}</b>
                <span className="wd-unit-view-sn">S/N {u.serial || '없음'}</span>
                {u.broken && <span className="wd-badge tone-bad">고장</span>}
              </div>
              {u.model && <div className="wd-unit-view-model">{u.model}</div>}
              {u.match.state === 'matched' ? (
                <div className="wd-unit-view-match">
                  <div className="wd-match-sub">
                    임대리스트 기록{u.match.source === 'rental_copy' ? '(사본 기준)' : ''} — {kstStamp(u.match.checkedAt)} 확인
                  </div>
                  <RentalRecordLines rec={u.match} />
                </div>
              ) : (
                <div className="wd-unit-view-none">임대리스트에 없는 기기(체크해서 보냄)</div>
              )}
            </li>
          ))}
        </ol>
      </section>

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
