'use client';

/*
 * 📅 고객에게 알릴 갱신 — 소프트웨어 계약 목록 맨 위 상자.
 * 설계 docs/tasks/2026-12-22-sw-contract-seats.md §4 (사용자 답 2026-12-22 "추천대로":
 *   Q2 = 앱이 글을 만들고 담당자가 [안내 글 복사]로 자기 카톡·문자에 붙여 보냄 · Q3 = 30일 전부터, 7일 안 빨강).
 *
 * - 숫자는 목록 응답(overview.notices)으로만 그림 — 연락처·계정·좌석 이름은 상자를 **펼칠 때만** getSwRenewalNotices 1번(+ 🔄).
 *   폴링 없음.
 * - 앱은 고객에게 직접 보내지 않음. 글은 renewalNoticeText 한 곳(비번·라이선스 키를 받지도 않음).
 */

import { Fragment, useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { getSwRenewalNotices } from '@/app/contracts/actions';
import { NOTICE_URGENT_DAYS, renewalNoticeText } from '@/lib/contracts/renewalNotice';
import type { RenewalNotice, RenewalNoticeList } from '@/lib/contracts/types';
import { formatKst } from './SecretLogView';
import { copyText } from './SecretValue';
import { readStoredName, useContractsCtx } from './UnlockDialog';
import './swSeats.css';

/** 맨 끝 문의 줄 — 이 기기에 기억(전화번호를 코드에 적지 않으려고 담당자가 화면에서 적음) */
const CONTACT_KEY = 'it_sw_notice_contact';
const CONTACT_MAX = 120;

type Props = {
  /** 목록 응답의 건수(없으면 상자를 안 그림) */
  counts?: { total: number; urgent: number };
  /** 거래처 이름을 누르면 거래처 창 */
  onOpen: (clientKey: string) => void;
};

const rowKey = (n: RenewalNotice) => `${n.contractId}|${n.due}`;

function daysText(d: number): string {
  if (d === 0) return '오늘';
  return d > 0 ? `${d}일 남음` : `${-d}일 지남`;
}

function seatSummary(n: RenewalNotice): string {
  if (n.seats.length === 0) return n.quantity ? `수량 ${n.quantity}개 (좌석 안 적음)` : '좌석 안 적음';
  const named = n.seats.filter((s) => s.status !== '미배정' && s.userName);
  const unassigned = n.seats.filter((s) => s.status === '미배정').length;
  const noName = n.seats.length - named.length - unassigned;
  const head = named
    .slice(0, 3)
    .map((s) => s.userName)
    .join(' · ');
  const more = named.length > 3 ? ` 외 ${named.length - 3}명` : '';
  return [
    `좌석 ${n.seats.length}개${head ? ` — ${head}${more}` : ''}`,
    unassigned > 0 ? `미배정 ${unassigned}` : '',
    noName > 0 ? `이름 없음 ${noName}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

const digits = (s: string) => s.replace(/[^\d]/g, '');

function ContactView({ n }: { n: RenewalNotice }) {
  if (n.contactFrom === 'none') {
    return <span className="sws-who none">연락처 없음 — 거래처 정보에 키맨을 적어 주세요</span>;
  }
  const main = [n.contactName, n.contactPhone].filter(Boolean).join(' ');
  if (n.contactFrom === 'work') {
    return (
      <span className="sws-who">
        <span className="sws-who-tag">WORK 담당자</span>
        {main}
      </span>
    );
  }
  const work = [n.workContactName, n.workContactPhone].filter(Boolean).join(' ');
  const same =
    n.workContactName.trim() === n.contactName.trim() && digits(n.workContactPhone) === digits(n.contactPhone);
  return (
    <div className="sws-who">
      <div>
        <span className="sws-who-tag">키맨</span>
        {main}
      </div>
      {work && !same && (
        <div>
          <span className="sws-who-tag">WORK 담당자</span>
          {work}
        </div>
      )}
    </div>
  );
}

export default function RenewalNoticeBox({ counts, onOpen }: Props) {
  const { toast, fail } = useContractsCtx();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<RenewalNoticeList | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [withNames, setWithNames] = useState(true);
  const [contactLine, setContactLine] = useState('');
  const [shown, setShown] = useState<Set<string>>(() => new Set());
  const [copyFailed, setCopyFailed] = useState<Set<string>>(() => new Set());
  const reqRef = useRef(0);

  useEffect(() => {
    try {
      setContactLine((localStorage.getItem(CONTACT_KEY) ?? '').slice(0, CONTACT_MAX));
    } catch {
      /* 저장소 막힘 — 빈 칸으로 */
    }
  }, []);

  const load = useCallback(async () => {
    const id = ++reqRef.current;
    setLoading(true);
    setError('');
    try {
      const r = await getSwRenewalNotices(readStoredName());
      if (id !== reqRef.current) return;
      if (r.ok) {
        setList(r.list);
      } else if (r.needUnlock) {
        fail(r);
      } else {
        setError(r.error);
      }
    } catch {
      if (id === reqRef.current) setError('갱신 목록을 읽지 못했어요. 잠시 뒤 다시 해 주세요.');
    } finally {
      if (id === reqRef.current) setLoading(false);
    }
  }, [fail]);

  if (!counts || counts.total <= 0) return null;

  function toggle() {
    const next = !open;
    setOpen(next);
    // 펼칠 때 처음 한 번만 읽음(다시 읽기는 🔄) — 폴링 없음
    if (next && list === null && !loading) void load();
  }

  function changeContact(v: string) {
    const t = v.slice(0, CONTACT_MAX);
    setContactLine(t);
    try {
      localStorage.setItem(CONTACT_KEY, t);
    } catch {
      /* 기억 못 해도 이번 화면에선 씀 */
    }
  }

  const flip = (set: Dispatch<SetStateAction<Set<string>>>, k: string, on?: boolean) =>
    set((prev) => {
      const next = new Set(prev);
      const want = on ?? !next.has(k);
      if (want) next.add(k);
      else next.delete(k);
      return next;
    });

  async function copy(n: RenewalNotice) {
    const k = rowKey(n);
    const text = renewalNoticeText(n, { withNames, contactLine });
    const ok = await copyText(text);
    if (ok) {
      flip(setCopyFailed, k, false);
      toast('복사했어요 — 카톡·문자에 붙여 보내 주세요');
    } else {
      // 복사가 막힌 기기(아이폰 홈 화면 앱 등) — 그 줄 아래에 글을 보여 줌
      flip(setCopyFailed, k, true);
      toast('복사가 안 됐어요. 아래 칸의 글을 길게 눌러 복사해 주세요.');
    }
  }

  const notices = list?.notices ?? [];

  return (
    <section className={`sws-notice${counts.urgent > 0 ? ' urgent' : ''}`} aria-label="고객에게 알릴 갱신">
      <button type="button" className="sws-notice-head" aria-expanded={open} onClick={toggle}>
        <span className="sws-notice-title">📅 고객에게 알릴 갱신 {counts.total}건</span>
        {counts.urgent > 0 && (
          <span className="sws-urgent-chip">
            {NOTICE_URGENT_DAYS}일 안 {counts.urgent}
          </span>
        )}
        <span className="sws-caret">{open ? '접기 ▲' : '펼치기 ▼'}</span>
      </button>

      {open && (
        <div className="sws-notice-body">
          <div className="sws-notice-opts">
            <label className="sws-check">
              <input type="checkbox" checked={withNames} onChange={(e) => setWithNames(e.target.checked)} />
              쓰는 분 이름·계정 넣기
            </label>
            <label className="sws-contact-line">
              <span>맨 끝 문의 줄</span>
              <input
                value={contactLine}
                onChange={(e) => changeContact(e.target.value)}
                placeholder="문의: 퍼스트전산 IT팀"
                maxLength={CONTACT_MAX}
              />
            </label>
            <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => void load()}>
              {loading ? '읽는 중…' : '🔄 다시 읽기'}
            </button>
          </div>
          <div className="sws-hint">
            앱은 고객에게 직접 보내지 않아요. 복사해 보내 주세요. 보낸 기록은 아직 없어, 상품을 갱신 처리하거나 해지·만료로 바꿀 때까지 목록에 남아요.
            {list ? ` · ${formatKst(list.readAt)} 기준` : ''}
          </div>

          {error && (
            <div className="ct-band bad">
              <span>{error}</span>
              <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => void load()}>
                다시 읽기
              </button>
            </div>
          )}
          {list?.source === 'rental_copy' && (
            <div className="ct-band warn">
              <span>WORK 를 못 읽어 임대리스트 사본으로 봤어요. WORK 담당자 연락처가 빠져 있을 수 있어요.</span>
            </div>
          )}
          {list?.source === 'none' && (
            <div className="ct-band warn">
              <span>WORK 를 못 읽었어요. WORK 담당자 연락처 없이 우리 키맨만 보여요.</span>
            </div>
          )}

          {loading && !list ? (
            <div className="empty-state">
              <div>⏳</div>알릴 갱신을 불러오는 중…
            </div>
          ) : list && notices.length === 0 ? (
            <div className="empty-state">
              <div>📅</div>지금 고객에게 알릴 갱신이 없어요. (30일 안 갱신·만료 없음)
            </div>
          ) : notices.length > 0 ? (
            <table className="m-cards sws-notice-table">
              <thead>
                <tr>
                  <th data-m="title" data-label="거래처">거래처</th>
                  <th data-m="badge" data-label="날짜">날짜</th>
                  <th data-m="inline" data-label="상품">상품</th>
                  <th data-m="sub" data-label="좌석">좌석</th>
                  <th data-m="full" data-label="보낼 사람">보낼 사람</th>
                  <th data-m="actions"></th>
                </tr>
              </thead>
              <tbody>
                {notices.map((n) => {
                  const k = rowKey(n);
                  const failed = copyFailed.has(k);
                  const showText = shown.has(k) || failed;
                  const text = showText ? renewalNoticeText(n, { withNames, contactLine }) : '';
                  return (
                    <Fragment key={k}>
                      <tr>
                        <td>
                          <button type="button" className="ct-name-btn" onClick={() => onOpen(n.clientKey)}>
                            {n.clientName}
                          </button>
                        </td>
                        <td>
                          <span className={`badge ${n.urgent ? 'badge-수리중' : 'badge-상품화준비중'}`}>
                            {n.dueKind === 'end' ? '만료' : '갱신'} {n.due} · {daysText(n.daysLeft)}
                          </span>
                        </td>
                        <td>{n.product || '-'}</td>
                        <td className="sws-seatsum">{seatSummary(n)}</td>
                        <td>
                          <ContactView n={n} />
                        </td>
                        <td>
                          <div className="sws-notice-acts">
                            <button type="button" className="btn btn-primary ct-small" onClick={() => void copy(n)}>
                              📋 안내 글 복사
                            </button>
                            <button type="button" className="btn btn-ghost ct-small" aria-expanded={showText} onClick={() => flip(setShown, k)}>
                              {shown.has(k) ? '글 접기' : '글 보기'}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {showText && (
                        <tr className="sws-text-row">
                          <td colSpan={6}>
                            {failed ? (
                              <>
                                <div className="sws-copy-fail">복사가 안 됐어요. 아래 글을 길게 눌러(PC 는 Ctrl+C) 복사해 주세요.</div>
                                <textarea
                                  className="sws-copy-area"
                                  readOnly
                                  value={text}
                                  aria-label={`${n.clientName} 안내 글`}
                                  onFocus={(e) => e.currentTarget.select()}
                                />
                              </>
                            ) : (
                              <pre className="sws-text">{text}</pre>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          ) : null}
        </div>
      )}
    </section>
  );
}
