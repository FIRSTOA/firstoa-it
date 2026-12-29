'use client';

/**
 * PC 유지보수 거래처 창 — 총 몇 대·주소·점검 기록(날짜만)·기기(자산번호·사양).
 * 설계 docs/tasks/2026-12-21-pcm-client-detail.md §4. 열 때 1번 + 🔄 + 저장·지움 뒤만 읽음(폴링 없음).
 * SwClientModal(비밀 칸 기록 길)은 쓰지 않음 — 바깥 틀 모양만 같게.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { addPcmVisit, getPcmClientDetail, voidPcmVisit } from '@/app/contracts/pcmActions';
import type { PcmClientDetail, PcmLine, PcmSpec } from '@/lib/contracts/types';
import './pcm.css';
import { useOverlayClose } from '@/lib/useOverlayClose';

type Props = {
  clientKey: string;
  /** 이름(목록에서 이미 아는 값 — 읽는 동안 머리에 보임) */
  name: string;
  onClose: () => void;
  /** 점검을 저장하거나 지웠을 때 — 목록을 조용히 다시 읽게 */
  onChanged: () => void;
};

const BY_KEY = 'it_pcm_by';
const BY_MAX = 20;
const MEMO_MAX = 1000;
const VOID_REASONS = ['잘못 적음', '날짜가 틀림', '두 번 적음'];

function kstToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function md(ymd: string): string {
  return ymd.slice(5);
}
function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
function readBy(): string {
  try {
    return (window.localStorage.getItem(BY_KEY) ?? '').slice(0, BY_MAX);
  } catch {
    return '';
  }
}

export default function PcmClientModal({ clientKey, name, onClose, onChanged }: Props) {
  const [detail, setDetail] = useState<PcmClientDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  const [visitId, setVisitId] = useState<string>(() => newId());
  const [day, setDay] = useState<string>(() => kstToday());
  const [by, setBy] = useState('');
  const [memo, setMemo] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [askSameDay, setAskSameDay] = useState(false);

  const [voidId, setVoidId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState(VOID_REASONS[0]);
  const [voiding, setVoiding] = useState(false);

  const [modelChip, setModelChip] = useState('');
  const [specChip, setSpecChip] = useState('');
  const [unitsOpen, setUnitsOpen] = useState(true);

  const changed = useRef(false);
  const reqRef = useRef(0);
  const today = useMemo(() => kstToday(), []);

  useEffect(() => {
    setMounted(true);
    setBy(readBy());
    // 핸드폰은 점검 기록이 먼저 — 기기 칸은 접어서 시작
    if (window.matchMedia('(max-width: 640px)').matches) setUnitsOpen(false);
  }, []);

  const load = useCallback(async () => {
    const id = ++reqRef.current;
    setLoading(true);
    try {
      const r = await getPcmClientDetail(clientKey);
      if (id !== reqRef.current) return;
      if (r.ok) {
        setDetail(r.detail);
        setError(null);
      } else {
        setError(r.error);
      }
    } catch {
      if (id === reqRef.current) setError('거래처 정보를 읽지 못했어요. 잠시 뒤 다시 해 주세요.');
    } finally {
      if (id === reqRef.current) setLoading(false);
    }
  }, [clientKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const close = useCallback(() => {
    if (changed.current) onChanged();
    onClose();
  }, [onChanged, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !voiding) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, saving, voiding]);

  const sameDay = detail?.visits.find((v) => v.visitedOn === day) ?? null;

  const save = async (force: boolean) => {
    if (saving) return;
    if (!day || day > today) {
      setMsg({ ok: false, text: '점검한 날짜는 오늘이거나 그 전이어야 해요.' });
      return;
    }
    if (!force && sameDay) {
      setAskSameDay(true);
      return;
    }
    setAskSameDay(false);
    setSaving(true);
    setMsg(null);
    const who = by.trim().slice(0, BY_MAX);
    try {
      if (who) window.localStorage.setItem(BY_KEY, who);
    } catch {
      // 저장이 막힌 기기 — 이번 창에서만
    }
    try {
      const r = await addPcmVisit({ key: clientKey, visitId, visitedOn: day, checker: who, memo: memo.trim().slice(0, MEMO_MAX) });
      if (r.ok) {
        changed.current = true;
        setMsg({ ok: true, text: r.duplicate ? '이미 저장돼 있어요.' : '점검 기록을 저장했어요.' });
        setMemo('');
        setVisitId(newId());
        await load();
      } else {
        setMsg({ ok: false, text: r.error });
      }
    } catch {
      setMsg({ ok: false, text: '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.' });
    } finally {
      setSaving(false);
    }
  };

  const doVoid = async () => {
    if (!voidId || voiding) return;
    setVoiding(true);
    setMsg(null);
    try {
      const r = await voidPcmVisit({ visitId: voidId, by: by.trim().slice(0, BY_MAX), reason: voidReason });
      if (r.ok) {
        changed.current = true;
        setVoidId(null);
        await load();
      } else {
        setMsg({ ok: false, text: r.error });
      }
    } catch {
      setMsg({ ok: false, text: '지우지 못했어요. 잠시 뒤 다시 해 주세요.' });
    } finally {
      setVoiding(false);
    }
  };

  const specOf = (l: PcmLine): PcmSpec | null => (detail?.specs ? (detail.specs[String(l.assetId)] ?? null) : null);

  const activeLines = detail?.lines.filter((l) => l.active) ?? [];
  const endedLines = detail?.lines.filter((l) => !l.active) ?? [];

  const modelChips = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of activeLines) {
      const k = l.modelName.trim() || '(모델 없음)';
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  const specChips = useMemo(() => {
    if (!detail?.specs) return [];
    const m = new Map<string, number>();
    for (const l of activeLines) {
      const s = detail.specs[String(l.assetId)];
      const k = s && s.specLabel ? s.specLabel : '사양 기록 없음';
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  const shown = activeLines.filter((l) => {
    if (modelChip && (l.modelName.trim() || '(모델 없음)') !== modelChip) return false;
    if (specChip) {
      const s = specOf(l);
      const k = s && s.specLabel ? s.specLabel : '사양 기록 없음';
      if (k !== specChip) return false;
    }
    return true;
  });

  const rows = (list: PcmLine[]) =>
    list.map((l) => {
      const s = specOf(l);
      return (
        <tr key={l.assetId}>
          <td>{l.assetCode || '-'}</td>
          <td>{[l.maker, l.modelName].filter(Boolean).join(' ') || '-'}</td>
          <td>
            {s && s.specLabel ? (
              <>
                {s.specLabel}
                <span className="ct-muted"> · 오버홀 {md(s.overhaulDate)}</span>
              </>
            ) : s ? (
              <span className="ct-muted">오버홀 {md(s.overhaulDate)}</span>
            ) : detail?.specs ? (
              <span className="ct-muted">사양 기록 없음</span>
            ) : (
              <span className="ct-muted">사양 못 읽음</span>
            )}
            {s?.vendorTag === 'other' && <span className="pcm-tag warn">⚠ 업체명 다름({s.vendorWritten || '이름 없음'})</span>}
            {s?.vendorTag === 'none' && <span className="pcm-tag muted">업체명 없이 올린 기록</span>}
            {s?.serialTag === 'diff' && <span className="pcm-tag bad">⚠ S/N 다름 — 다른 기기일 수 있어요</span>}
            {s?.serialTag === 'unknown' && <span className="pcm-tag muted">S/N 확인 못 함</span>}
          </td>
          <td>{l.serial || '-'}</td>
          <td>{l.siteName || '-'}</td>
          <td>{l.seq || '-'}</td>
        </tr>
      );
    });

  const head = (
    <thead>
      <tr>
        <th data-m="title" data-label="자산번호">
          자산번호
        </th>
        <th data-m="inline" data-label="모델">
          제조사·모델
        </th>
        <th data-m="sub" data-label="사양">
          사양
        </th>
        <th data-m="sub" data-label="S/N">
          S/N
        </th>
        <th data-m="sub" data-label="현장">
          현장
        </th>
        <th data-m="hide">순번</th>
      </tr>
    </thead>
  );

  const sourceNote =
    detail?.source === 'rental_copy'
      ? 'works를 못 읽어서 임대리스트 사본으로 보여 드려요. 주소·사양이 비어 있을 수 있어요.'
      : detail?.source === 'none'
        ? 'works를 읽지 못해 기기 목록을 보여 드릴 수 없어요.'
        : '';

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!saving && !voiding) {
      close();
    }
  });

  if (!mounted) return null;

  return createPortal(
    <div
      className="modal-overlay open"
      {...overlay}
    >
      <div className="modal ct-modal pcm-modal" role="dialog" aria-label="PC 유지보수 거래처">
        <div className="ct-modal-head">
          <h2>{detail?.name ?? name}</h2>
          <div className="pcm-toolbar">
            <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => void load()}>
              {loading ? '읽는 중…' : '🔄 다시 읽기'}
            </button>
            <button type="button" className="icon-btn" onClick={close} aria-label="닫기">
              ×
            </button>
          </div>
        </div>

        {loading && !detail && (
          <div className="empty-state">
            <div>⏳</div>불러오는 중…
          </div>
        )}
        {error && (
          <div className="ct-band bad">
            <span>{error}</span>
            <button type="button" className="btn btn-ghost" onClick={() => void load()}>
              다시 읽기
            </button>
          </div>
        )}

        {detail && (
          <div className="pcm-body">
            <div className="pcm-head-info">
              {sourceNote && <div className="ct-band warn">{sourceNote}</div>}
              <div className="pcm-sum">
                <span className={`badge ${detail.state === 'ended' ? 'badge-미정' : 'badge-상품화완료'}`}>{detail.state === 'ended' ? '계약 종료' : '유지보수 중'}</span>
                <span>
                  총 <b>{detail.activeCount}</b>대
                </span>
                {detail.endedCount > 0 && <span className="ct-muted">끝난 {detail.endedCount}대 따로</span>}
              </div>
              {detail.addresses.length > 0 && (
                <ul className="pcm-addr-list">
                  {detail.addresses.map((a) => (
                    <li key={a.address || '(없음)'}>
                      📍 {a.address || '주소 없음'} · {a.count}대
                      {a.sites.length > 0 && <span className="ct-muted"> · {a.sites.slice(0, 3).join(', ')}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <section className="pcm-sec pcm-sec-visit">
              <h3>📝 점검 기록</h3>
              {detail.visitsMissing ? (
                <div className="ct-band warn">
                  <span>점검 기록은 SQL 70번을 실행한 뒤에 쓸 수 있어요.</span>
                </div>
              ) : (
                <>
                  <div className="pcm-form">
                    <label>
                      점검한 날짜
                      <input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} />
                    </label>
                    <label>
                      점검한 사람
                      <input type="text" value={by} maxLength={BY_MAX} placeholder="이름" onChange={(e) => setBy(e.target.value)} />
                    </label>
                    <label className="pcm-form-memo">
                      메모 (선택)
                      <textarea value={memo} maxLength={MEMO_MAX} rows={2} placeholder="예: 3층 PC 먼지 청소, 2대 교체 요청" onChange={(e) => setMemo(e.target.value)} />
                    </label>
                    <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save(false)}>
                      {saving ? '저장 중…' : '점검 기록 저장'}
                    </button>
                  </div>
                  {askSameDay && sameDay && (
                    <div className="pcm-confirm">
                      <span>
                        {md(sameDay.visitedOn)}에 {sameDay.checker || '다른 분'}이 이미 적었어요 — 그래도 저장할까요?
                      </span>
                      <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save(true)}>
                        그래도 저장
                      </button>
                      <button type="button" className="btn btn-ghost" onClick={() => setAskSameDay(false)}>
                        취소
                      </button>
                    </div>
                  )}
                  {msg && <div className={msg.ok ? 'pcm-msg-ok' : 'pcm-msg-bad'}>{msg.text}</div>}
                </>
              )}
            </section>

            <section className="pcm-sec pcm-sec-list">
              {!detail.visitsMissing && (
                <>
                  <h3>
                    지난 점검 {detail.visits.length}건
                    {detail.voidedVisits > 0 && <span className="ct-muted"> (지운 기록 {detail.voidedVisits}건은 안 보여요)</span>}
                  </h3>
                  {detail.visits.length === 0 ? (
                    <div className="ct-muted">아직 점검 기록이 없어요.</div>
                  ) : (
                    <ul className="pcm-visits">
                      {detail.visits.map((v) => (
                        <li key={v.id}>
                          <div>
                            <span className="pcm-visit-date">{v.visitedOn}</span>
                            <span>{v.checker || '이름 없음'}</span>
                            {v.unitCount !== null && <span className="ct-muted"> · 그때 {v.unitCount}대</span>}
                            {v.memo && <div className="pcm-visit-memo">{v.memo}</div>}
                            {voidId === v.id && (
                              <div className="pcm-void-box">
                                <span>지우는 이유</span>
                                <select value={voidReason} onChange={(e) => setVoidReason(e.target.value)}>
                                  {VOID_REASONS.map((r) => (
                                    <option key={r} value={r}>
                                      {r}
                                    </option>
                                  ))}
                                </select>
                                <button type="button" className="btn pcm-btn-danger" disabled={voiding} onClick={() => void doVoid()}>
                                  {voiding ? '지우는 중…' : '지우기 확인'}
                                </button>
                                <button type="button" className="btn btn-ghost" disabled={voiding} onClick={() => setVoidId(null)}>
                                  취소
                                </button>
                              </div>
                            )}
                          </div>
                          {voidId !== v.id && (
                            <button type="button" className="btn btn-ghost" onClick={() => setVoidId(v.id)}>
                              지우기
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </section>

            <section className="pcm-sec pcm-sec-units">
              <details open={unitsOpen} onToggle={(e) => setUnitsOpen((e.currentTarget as HTMLDetailsElement).open)}>
                <summary>
                  <b>💻 기기 {detail.activeCount}대</b>
                </summary>
                {detail.specs === null && (
                  <div className="ct-band warn">
                    <span>사양을 못 읽었어요{detail.specError ? ` (${detail.specError})` : ''}. 자산번호·모델은 그대로 보여요.</span>
                    <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => void load()}>
                      다시 읽기
                    </button>
                  </div>
                )}
                {modelChips.length > 1 && (
                  <div className="pcm-chips">
                    <button type="button" className={modelChip === '' ? 'chip active' : 'chip'} onClick={() => setModelChip('')}>
                      모델 전체
                    </button>
                    {modelChips.map(([k, n]) => (
                      <button key={k} type="button" className={modelChip === k ? 'chip active' : 'chip'} onClick={() => setModelChip(modelChip === k ? '' : k)}>
                        {k} {n}
                      </button>
                    ))}
                  </div>
                )}
                {specChips.length > 1 && (
                  <div className="pcm-chips">
                    <button type="button" className={specChip === '' ? 'chip active' : 'chip'} onClick={() => setSpecChip('')}>
                      사양 전체
                    </button>
                    {specChips.map(([k, n]) => (
                      <button key={k} type="button" className={specChip === k ? 'chip active' : 'chip'} onClick={() => setSpecChip(specChip === k ? '' : k)}>
                        {k} {n}
                      </button>
                    ))}
                  </div>
                )}
                {activeLines.length === 0 ? (
                  <div className="empty-state">임대 중인 PC유지보수 기기가 없어요.</div>
                ) : shown.length === 0 ? (
                  <div className="empty-state">고른 조건에 맞는 기기가 없어요.</div>
                ) : (
                  <table className="m-cards">
                    {head}
                    <tbody>{rows(shown)}</tbody>
                  </table>
                )}
                {endedLines.length > 0 && (
                  <details className="pcm-ended">
                    <summary>끝난 기기 {endedLines.length}대 보기</summary>
                    <table className="m-cards">
                      {head}
                      <tbody>{rows(endedLines)}</tbody>
                    </table>
                  </details>
                )}
              </details>
            </section>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
