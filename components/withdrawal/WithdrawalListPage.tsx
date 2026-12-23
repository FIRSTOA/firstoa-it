'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { listWithdrawalReports } from '@/app/withdrawal/actions';
import MobileFilterRows from '@/components/MobileFilterRows';
import { WITHDRAWAL_KAKAO_ENABLED, WITHDRAWAL_STOCK_ENABLED } from '@/lib/withdrawal/config';
import { reportDateLabel } from '@/lib/withdrawal/message';
import type { WithdrawalFail, WithdrawalListItem, WithdrawalUnreturnedLine } from '@/lib/withdrawal/types';
import { listDrafts, removeDraft, type StoredDraft } from './draftStorage';
import { TestModeBand } from './ui/SendPreview';
import { KAKAO_BADGE, confirmSummaryText, kstStamp } from './wdFormat';

type Filter = 'all' | 'kakao' | 'stock' | 'notInList' | 'test' | 'confirm' | 'noConfirm' | 'unreturned' | 'company' | 'voided';

/** (2026-12-23) 업체명과 다른 확인서·임대 기록 업체가 있는 보고(companyCheck.ts — 옛 응답엔 칸이 없을 수 있음) */
const companyOthersOf = (i: WithdrawalListItem): string[] => i.companyOthers ?? [];

/** (2026-12-01) 확인서 요약 — 확인서 없는 보고·블록 C 전은 null */
const confirmOf = (i: WithdrawalListItem) => (i.confirmSummary && i.confirmSummary.docNos.length ? i.confirmSummary : null);

/** (2026-12-02 V8) 취소된 보고 — 기본 숨김, `취소 n` 칩으로만 보임, 다른 칩 숫자에서 뺌 */
const isVoided = (i: WithdrawalListItem) => !!i.voidedAt;
const needsKakao = (i: WithdrawalListItem) => !isVoided(i) && (i.kakao === 'failed' || i.kakao === 'uncertain' || i.kakao === 'pending');
/** ③ 재고 — 넣기로 한 대수보다 넣은 대수가 적음(시험·취소한 보고 빼고 — 취소한 보고는 재고에 안 넣음) */
const needsStock = (i: WithdrawalListItem) => !i.isTest && !isVoided(i) && i.stockWantCount > i.stockAppliedCount;

/** 미회수 한 줄의 기기 — '노트북 NT950XXX' */
function unreturnedWhat(l: WithdrawalUnreturnedLine): string {
  return [l.category || l.item || '기기', l.model].filter(Boolean).join(' ');
}

/** 미회수 한 줄의 번호 — '자산번호 A0001 · S/N XYZ'(둘 다 없으면 '번호 안 적혀 있음') */
function unreturnedIds(l: WithdrawalUnreturnedLine): string {
  return [l.assetId && `자산번호 ${l.assetId}`, l.serial && `S/N ${l.serial}`].filter(Boolean).join(' · ') || '번호 안 적혀 있음';
}

function devicesText(i: WithdrawalListItem): string {
  const cats = Object.entries(i.categoryCounts)
    .map(([c, n]) => `${c} ${n}`)
    .join(' · ');
  const ids = i.assetIds.slice(0, 2).join(', ') + (i.assetIds.length > 2 ? ` 외 ${i.assetIds.length - 2}` : '');
  return [cats || `${i.unitCount}대`, ids].filter(Boolean).join(' — ');
}

/**
 * 반출 보고 목록(/withdrawal) — 표(m-cards: 핸드폰에선 카드) + 칩(MobileFilterRows) + 이 기기에서 쓰던 보고(브라우저 기억).
 * 읽기만. 숫자는 서버가 준 목록(최근 500건)에서 셈.
 * (2026-12-03) `미회수 남음` 칩 = 지금도 안 들어온 확인서 기기 표(서버 readWithdrawalList unreturned — 나중 보고로 들어온 건 빠짐, 시험·취소 보고 제외).
 */
export default function WithdrawalListPage({
  initial,
}: {
  initial: { ok: true; items: WithdrawalListItem[]; unreturned?: WithdrawalUnreturnedLine[] } | WithdrawalFail;
}) {
  const router = useRouter();
  const [items, setItems] = useState<WithdrawalListItem[]>(initial.ok ? initial.items : []);
  const [unreturned, setUnreturned] = useState<WithdrawalUnreturnedLine[]>(initial.ok ? (initial.unreturned ?? []) : []);
  const [loadError, setLoadError] = useState<WithdrawalFail | null>(initial.ok ? null : initial);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [drafts, setDrafts] = useState<StoredDraft[]>([]);
  const [draftMsg, setDraftMsg] = useState('');

  useEffect(() => {
    // 이미 저장된 보고는 쓰던 목록에서 뺌
    const saved = new Set(items.map((i) => i.id));
    const list = listDrafts();
    for (const d of list) if (saved.has(d.id)) removeDraft(d.id);
    setDrafts(list.filter((d) => !saved.has(d.id)));
  }, [items]);

  async function refresh() {
    setLoading(true);
    try {
      const res = await listWithdrawalReports();
      if (res.ok) {
        setItems(res.items);
        setUnreturned(res.unreturned);
        setLoadError(null);
      } else setLoadError(res);
    } catch {
      setLoadError({ ok: false, error: '연결이 끊겨 목록을 못 읽었어요 — 잠시 뒤 다시 눌러 주세요.' });
    } finally {
      setLoading(false);
    }
  }

  async function discardDraft(d: StoredDraft) {
    if (!confirm(`쓰던 보고(${d.head.company || '업체 미입력'})를 버릴까요?\n올려 둔 사진도 지워요.`)) return;
    setDraftMsg('');
    try {
      const res = await fetch(`/api/withdrawal/photo?id=${encodeURIComponent(d.id)}`, { cache: 'no-store' });
      const body = (await res.json().catch(() => null)) as {
        ok: boolean;
        photos?: { path: string }[];
        confirmImages?: { confirmId: string }[];
        saved?: boolean;
        error?: string;
      } | null;
      // 확인서 그림(cf- 파일)도 — 고른 확인서(덜 올라간 batch 포함) + 서버에 다 올라간 것, 확인서마다 DELETE ?confirm=(안 보낸 보고만 서버가 받음)
      if (body?.ok && !body.saved) {
        const cfIds = [...new Set([...d.confirms.map((c) => c.id), ...(body.confirmImages ?? []).map((c) => c.confirmId)])];
        for (const cid of cfIds) {
          await fetch(`/api/withdrawal/photo?id=${encodeURIComponent(d.id)}&confirm=${encodeURIComponent(cid)}`, { method: 'DELETE' }).catch(() => null);
        }
      }
      if (body?.ok && !body.saved && body.photos?.length) {
        const del = await fetch('/api/withdrawal/photo', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: d.id, paths: body.photos.map((p) => p.path) }),
        });
        const delBody = (await del.json().catch(() => null)) as { ok: boolean; error?: string } | null;
        if (!delBody?.ok) setDraftMsg(`쓰던 내용은 버렸는데 사진은 못 지웠어요(${delBody?.error ?? `HTTP ${del.status}`}) — 저장소에 남아요.`);
      } else if (body && !body.ok) {
        setDraftMsg(`쓰던 내용은 버렸는데 사진은 못 지웠어요(${body.error ?? '이유 모름'}) — 저장소에 남아요.`);
      }
    } catch {
      setDraftMsg('쓰던 내용은 버렸는데 연결이 끊겨 사진은 못 지웠어요 — 저장소에 남아요.');
    }
    removeDraft(d.id);
    setDrafts((prev) => prev.filter((x) => x.id !== d.id));
  }

  // 취소된 보고는 `취소` 칩을 누를 때만(그때는 취소된 보고만) — 나머지 칩·숫자는 살아 있는 보고만
  const live = useMemo(() => items.filter((i) => !isVoided(i)), [items]);
  const voidedItems = useMemo(() => items.filter(isVoided), [items]);

  const counts = useMemo(
    () => ({
      all: live.length,
      kakao: live.filter(needsKakao).length,
      stock: live.filter(needsStock).length,
      notInList: live.filter((i) => i.notInListCount > 0).length,
      test: live.filter((i) => i.isTest).length,
      confirm: live.filter((i) => confirmOf(i)).length,
      noConfirm: live.filter((i) => !confirmOf(i)).length,
      unreturned: unreturned.length,
      company: live.filter((i) => companyOthersOf(i).length > 0).length,
      voided: voidedItems.length,
    }),
    [live, voidedItems, unreturned],
  );

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (filter === 'voided' ? voidedItems : live).filter((i) => {
      if (filter === 'kakao' && !needsKakao(i)) return false;
      if (filter === 'stock' && !needsStock(i)) return false;
      if (filter === 'notInList' && i.notInListCount === 0) return false;
      if (filter === 'test' && !i.isTest) return false;
      if (filter === 'confirm' && !confirmOf(i)) return false;
      if (filter === 'noConfirm' && confirmOf(i)) return false;
      if (filter === 'company' && companyOthersOf(i).length === 0) return false;
      if (!term) return true;
      return [i.company, i.companyFull, i.requester, i.author, i.reason, i.region, ...i.assetIds, ...(confirmOf(i)?.docNos ?? [])].some((v) =>
        v.toLowerCase().includes(term),
      );
    });
  }, [live, voidedItems, filter, q]);

  const visibleUnreturned = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return unreturned;
    return unreturned.filter((l) => [l.company, l.docNo, l.assetId, l.serial, l.model, l.item, l.category].some((v) => v.toLowerCase().includes(term)));
  }, [unreturned, q]);

  const chips: { key: Filter; label: string; n: number }[] = [
    { key: 'all', label: '전체', n: counts.all },
    { key: 'kakao', label: '카톡 실패·확인', n: counts.kakao },
    ...(WITHDRAWAL_STOCK_ENABLED ? [{ key: 'stock' as const, label: '재고 안 넣음', n: counts.stock }] : []),
    { key: 'confirm', label: '확인서 있음', n: counts.confirm },
    { key: 'noConfirm', label: '확인서 없음', n: counts.noConfirm },
    { key: 'unreturned', label: '미회수 남음', n: counts.unreturned },
    { key: 'notInList', label: '임대리스트 없음', n: counts.notInList },
    ...(counts.company > 0 || filter === 'company' ? [{ key: 'company' as const, label: '⚠ 업체 다름', n: counts.company }] : []),
    { key: 'test', label: '시험', n: counts.test },
    ...(counts.voided > 0 || filter === 'voided' ? [{ key: 'voided' as const, label: '취소', n: counts.voided }] : []),
  ];

  return (
    <div className="app wd-page wd-list">
      <div className="topbar">
        <div className="meta wd-list-meta">
          최근 {items.length}건{items.length >= 500 ? '(500건까지)' : ''}
          {counts.voided > 0 && filter !== 'voided' ? ` · 취소한 ${counts.voided}건은 숨김` : ''} · 현장에서 회수한 IT 기기 보고
        </div>
        <div className="actions">
          <button type="button" className="btn btn-ghost" onClick={refresh} disabled={loading}>
            {loading ? '읽는 중…' : '🔄 새로 고침'}
          </button>
          <Link href="/withdrawal/new" prefetch={false} className="btn btn-primary" style={{ textDecoration: 'none' }}>
            ＋ 새 반출 보고
          </Link>
        </div>
      </div>

      {!WITHDRAWAL_KAKAO_ENABLED && <TestModeBand compact />}

      {loadError && (
        <div className="wd-error" role="alert">
          {loadError.error}
        </div>
      )}

      {drafts.length > 0 && (
        <section className="panel wd-drafts">
          <h3 className="wd-sec-title">이 기기에서 쓰던 보고 {drafts.length}건</h3>
          <ul>
            {drafts.map((d) => {
              const n = d.units.filter((u) => u.assetId.trim() || u.serial.trim()).length;
              return (
                <li key={d.id}>
                  <span className="wd-draft-name">
                    <b>{d.head.company || '(업체 미입력)'}</b>
                    <small>
                      {kstStamp(new Date(d.savedAt).toISOString())} 저장 · 기기 {n}대 · 사진 {d.photoCount}장
                      {d.replacesId ? ' · 취소한 보고를 대신함(정정)' : ''}
                    </small>
                  </span>
                  <span className="wd-draft-btns">
                    <Link
                      href={`/withdrawal/new?id=${encodeURIComponent(d.id)}${d.replacesId ? `&replaces=${encodeURIComponent(d.replacesId)}` : ''}`}
                      className="btn btn-primary wd-btn"
                    >
                      이어 쓰기
                    </Link>
                    <button type="button" className="btn btn-ghost wd-btn" onClick={() => void discardDraft(d)}>
                      버리기
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
          {draftMsg && <div className="wd-error">{draftMsg}</div>}
        </section>
      )}

      <div className="panel">
        <div className="search-row">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="업체 / 자산번호 / 요청자 / 작성자 검색" />
        </div>
        <MobileFilterRows>
          <div className="filter-row" style={{ borderTop: 'none' }}>
            <div className="filter-label">보기</div>
            <div className="chip-group">
              {chips.map((c) => (
                <button key={c.key} type="button" className={`chip${filter === c.key ? ' active' : ''}`} onClick={() => setFilter(c.key)}>
                  {c.key === 'all' ? c.label : `${c.label} ${c.n}`}
                </button>
              ))}
            </div>
          </div>
        </MobileFilterRows>
      </div>

      {filter === 'unreturned' ? (
        <div className="panel wd-table-panel">
          <div className="wd-unret-note">
            확인서에 있는데 반출 보고에서 &lsquo;안 들어옴&rsquo;으로 적었고 <b>뒤 보고로도 아직 안 들어온 기기</b>예요(이유와 상관없이 남아요). 기기가 들어오면
            &lsquo;이 확인서로 새 보고&rsquo;로 보고하면 여기서 빠져요.
            <small>최근 {items.length}건 보고 안에서 셌어요 · 시험·취소한 보고는 안 세요.</small>
          </div>
          <table className="m-cards wd-table wd-unret-table">
            <thead>
              <tr>
                <th data-m="title">업체</th>
                <th style={{ width: 130 }} data-m="badge">
                  안 들어온 이유
                </th>
                <th data-m="inline">기기</th>
                <th style={{ width: 210 }} data-label="번호">
                  번호
                </th>
                <th style={{ width: 150 }} data-label="확인서">
                  확인서
                </th>
                <th style={{ width: 110 }} data-label="마지막 보고">
                  마지막 보고
                </th>
                <th style={{ width: 150 }} data-m="actions" />
              </tr>
            </thead>
            <tbody>
              {visibleUnreturned.map((l) => (
                <tr key={`${l.confirmId}/${l.lineKey}`} className="wd-row">
                  <td>
                    <span className="wd-row-title">{l.company || '(업체 없음)'}</span>
                  </td>
                  <td>
                    <span className="wd-badge tone-warn" title={l.text || undefined}>
                      ⏸ {l.reason}
                    </span>
                    {l.reason === '기타' && l.text && <span className="wd-row-sub"> {l.text}</span>}
                  </td>
                  <td>{unreturnedWhat(l)}</td>
                  <td className="wd-unret-ids">{unreturnedIds(l)}</td>
                  <td>
                    {l.docNo || '확인서'} · {l.type}
                  </td>
                  <td>
                    <Link href={`/withdrawal/${l.reportId}`} title="이 기기를 마지막으로 '안 들어옴'이라고 적은 보고">
                      {reportDateLabel(l.reportDate)}
                    </Link>
                  </td>
                  <td>
                    <Link href={`/withdrawal/new?confirm=${encodeURIComponent(l.confirmId)}`} prefetch={false} className="btn btn-ghost wd-btn wd-unret-go">
                      이 확인서로 새 보고
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {visibleUnreturned.length === 0 && !loadError && (
            <div className="empty-state">
              <div>✅</div>
              <div>{unreturned.length ? '조건에 맞는 미회수 기기가 없어요.' : '아직 안 들어온 기기가 없어요.'}</div>
            </div>
          )}
        </div>
      ) : (
      <div className="panel wd-table-panel">
        <table className="m-cards wd-table">
          <thead>
            <tr>
              <th style={{ width: 104 }} data-m="sub">
                회수일
              </th>
              <th data-m="title">업체</th>
              <th data-m="inline">
                기기
              </th>
              <th style={{ width: 150 }} data-label="확인서">
                확인서
              </th>
              <th style={{ width: 84 }}>요청자</th>
              <th style={{ width: 84 }}>작성자</th>
              <th style={{ width: 130 }} data-m="hide">
                회수사유
              </th>
              <th style={{ width: 96 }} data-m="badge">
                카톡
              </th>
              {WITHDRAWAL_STOCK_ENABLED && <th style={{ width: 120 }}>재고</th>}
              <th style={{ width: 92 }} data-label="임대리스트 없음">
                임대리스트 없음
              </th>
              <th style={{ width: 72 }} data-m="actions" />
            </tr>
          </thead>
          <tbody>
            {visible.map((i) => {
              const b = KAKAO_BADGE[i.kakao];
              const voided = isVoided(i);
              return (
                <tr
                  key={i.id}
                  className="wd-row"
                  // 취소된 보고는 흐리게 + 업체 줄 그음(V8 — 핸드폰 카드도 같음)
                  style={voided ? { opacity: 0.62 } : undefined}
                  onClick={() => router.push(`/withdrawal/${i.id}`)}
                >
                  <td>
                    {reportDateLabel(i.reportDate)}
                    <span className="wd-row-sub"> · 사진 {i.photoCount}장</span>
                  </td>
                  <td>
                    <Link
                      href={`/withdrawal/${i.id}`}
                      className="wd-row-title"
                      style={voided ? { textDecoration: 'line-through' } : undefined}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {i.company || i.companyFull || '(업체 미입력)'}
                    </Link>
                    {i.region && <span className="wd-row-region">{i.region}</span>}
                    {i.replacesId && <span className="wd-badge tone-cat wd-row-tag">정정</span>}
                    {!voided && companyOthersOf(i).length > 0 && (
                      <span className="wd-badge tone-bad wd-row-tag" title={`업체명과 다른 업체: ${companyOthersOf(i).join(', ')}`}>
                        업체 다름
                      </span>
                    )}
                  </td>
                  <td>
                    {devicesText(i)}
                    {i.brokenCount > 0 && <span className="wd-badge tone-bad wd-row-tag">고장 {i.brokenCount}</span>}
                  </td>
                  <td>
                    {(() => {
                      const cs = confirmOf(i);
                      if (!cs) return '-';
                      return (
                        <>
                          <span title={cs.docNos.join(', ')}>{confirmSummaryText(cs)}</span>
                          {cs.missingCount > 0 &&
                            (i.isTest || voided ? (
                              <span className="wd-badge tone-warn wd-row-tag">안 들어옴 {cs.missingCount}</span>
                            ) : i.unreturnedCount > 0 ? (
                              <span className="wd-badge tone-warn wd-row-tag" title="이 보고에서 안 들어온 기기 중 지금도 안 들어온 수">
                                미회수 {i.unreturnedCount}
                              </span>
                            ) : (
                              <span className="wd-badge tone-muted wd-row-tag" title="이 보고 때 안 들어온 기기가 뒤 보고로 다 들어왔어요">
                                안 들어옴 {cs.missingCount} · 뒤에 들어옴
                              </span>
                            ))}
                        </>
                      );
                    })()}
                  </td>
                  <td>{i.requester || '-'}</td>
                  <td>{i.author || '-'}</td>
                  <td className="wd-row-reason">{i.reason || '-'}</td>
                  <td>
                    {voided ? (
                      <span className="wd-badge tone-muted" title={`취소한 보고(${kstStamp(i.voidedAt)})`}>
                        취소
                      </span>
                    ) : (
                      <span className={`wd-badge tone-${b.tone}`} title={i.kakaoError || undefined}>
                        {b.label}
                      </span>
                    )}
                  </td>
                  {WITHDRAWAL_STOCK_ENABLED && (
                    <td>
                      {i.isTest || i.stockWantCount === 0
                        ? '-'
                        : `넣음 ${i.stockAppliedCount}/${i.stockWantCount}${i.stockIssueCount ? ` · 안 넣음 ${i.stockIssueCount}` : ''}`}
                    </td>
                  )}
                  <td>{i.notInListCount > 0 ? `${i.notInListCount}대` : '-'}</td>
                  <td>
                    <Link href={`/withdrawal/${i.id}`} className="btn btn-ghost wd-btn" onClick={(e) => e.stopPropagation()}>
                      열기
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {visible.length === 0 && !loadError && (
          <div className="empty-state">
            <div>📥</div>
            <div>{items.length ? '조건에 맞는 보고가 없어요.' : '아직 반출 보고가 없어요. ＋ 새 반출 보고로 시작하세요.'}</div>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
