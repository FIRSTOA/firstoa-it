'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { addClientAlias, createSwSeatsFromWork, deleteClient, getClientDetail, saveClient } from '@/app/contracts/actions';
import { LINE_SEAT_LABEL, isActiveWorkLine, isLiveSeat } from '@/lib/contracts/seatLink';
import type { ClientDetail, ClientInput, ClientSummary, LineSeatInfo, WorksLine } from '@/lib/contracts/types';
import SwContractCard from './SwContractCard';
import { readStoredName, requireActor, useContractsCtx } from './UnlockDialog';
import './swSeats.css';
import { useOverlayClose } from '@/lib/useOverlayClose';

type Props = {
  clientKey: string;
  /** 목록에 있는 거래처들(옮기기·합치기 고르는 목록) */
  clients: ClientSummary[];
  onClose: () => void;
  /** 저장·삭제 뒤 바깥 목록을 다시 읽게 */
  onChanged: () => void;
};

type InfoForm = {
  name: string;
  keyPerson: string;
  keyPhone: string;
  salesOwner: string;
  itOwner: string;
  memo: string;
  manualStatus: ClientInput['manualStatus'];
};

/** WORK 줄 표의 '좌석' 칸 — 이어진 좌석 이름 / 미배정 / 좌석 없음 / ⚠ 둘 이상 (글자·색은 seatLink.LINE_SEAT_LABEL 한 곳) */
function LineSeatCell({ info }: { info: LineSeatInfo | undefined }) {
  if (!info) return <>-</>;
  const live = info.seats.filter((s) => isLiveSeat(s.status));
  const names = live.map((s) => s.userName || (s.status === '미배정' ? '미배정' : '(이름 없음)'));
  const products = Array.from(new Set(live.map((s) => s.product).filter(Boolean))).join(', ');
  const lab = LINE_SEAT_LABEL[info.tag];
  return (
    <div className="sws-line-seat">
      {names.length > 0 && (
        <span className="sws-names" title={products ? `상품: ${products}` : undefined}>
          {names.join(' · ')}
        </span>
      )}
      {info.tag !== 'linked' && (
        <span className={`sws-tag ${lab.tone}`}>
          {info.tag === 'multi' || info.tag === 'ended_in_use' ? '⚠ ' : ''}
          {lab.label}
        </span>
      )}
    </div>
  );
}

function infoOf(d: ClientDetail): InfoForm {
  return {
    name: d.client.name,
    keyPerson: d.client.keyPerson,
    keyPhone: d.client.keyPhone,
    salesOwner: d.client.salesOwner,
    itOwner: d.client.itOwner,
    memo: d.client.memo,
    manualStatus: d.client.manualStatus,
  };
}

export default function SwClientModal({ clientKey, clients, onClose, onChanged }: Props) {
  const { toast, fail, onNeedUnlock } = useContractsCtx();
  const [key, setKey] = useState(clientKey);
  const [detail, setDetail] = useState<ClientDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [info, setInfo] = useState<InfoForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [mergeKey, setMergeKey] = useState('');
  // WORK 소프트웨어 임대 줄 표는 기본 펼침(설계 §7 — 좌석과 줄을 맞추는 곳)
  const [linesOpen, setLinesOpen] = useState(true);
  /** [좌석 만들기]로 고른 WORK 줄(assets.id) */
  const [pickedLines, setPickedLines] = useState<Set<number>>(() => new Set());
  const [makeFor, setMakeFor] = useState('');
  const [making, setMaking] = useState(false);
  const reqRef = useRef(0);

  const load = useCallback(async (k: string, silent: boolean) => {
    const id = ++reqRef.current;
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const r = await getClientDetail(k, readStoredName()); // 이름은 열람 기록용(묻지 않음 — 기억한 게 있을 때만)
      if (id !== reqRef.current) return;
      if (r.ok) {
        setDetail(r.detail);
        if (!silent) setInfo(infoOf(r.detail)); // 조용히 다시 읽을 땐 쓰던 칸을 덮지 않음
        setError('');
      } else if (r.needUnlock) {
        onNeedUnlock();
      } else {
        if (!silent) setDetail(null);
        setError(r.error);
      }
    } catch {
      if (id === reqRef.current) {
        if (!silent) setDetail(null);
        setError('거래처 정보를 읽지 못했어요. 잠시 뒤 다시 해 주세요.');
      }
    } finally {
      if (id === reqRef.current) setLoading(false);
    }
  }, [onNeedUnlock]);

  useEffect(() => {
    void load(key, false);
  }, [key, load]);

  /** 상품·좌석을 고친 뒤 — 거래처가 새로 만들어졌으면 그 id 로 바꿔 읽음 */
  function afterChange(clientId?: string) {
    onChanged();
    setAdding(false);
    if (clientId && clientId !== key) setKey(clientId);
    else void load(key, true);
  }

  async function saveInfo() {
    if (!detail || !info) return;
    if (!info.name.trim()) {
      toast('거래처 이름을 적어 주세요.');
      return;
    }
    const actor = requireActor();
    if (!actor) {
      toast('이름을 적어야 저장할 수 있어요.');
      return;
    }
    setSaving(true);
    try {
      const r = await saveClient(
        {
          key: detail.client.key,
          name: info.name.trim(),
          keyPerson: info.keyPerson.trim(),
          keyPhone: info.keyPhone.trim(),
          salesOwner: info.salesOwner.trim(),
          itOwner: info.itOwner.trim(),
          memo: info.memo,
          manualStatus: info.manualStatus,
        },
        actor,
      );
      if (!r.ok) {
        fail(r);
        return;
      }
      toast('거래처 정보를 저장했어요.');
      onChanged();
      if (r.id !== key) setKey(r.id);
      else void load(key, true);
    } catch {
      toast('저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
    } finally {
      setSaving(false);
    }
  }

  async function merge() {
    if (!detail?.client.id || !mergeKey) return;
    const other = clients.find((c) => c.key === mergeKey);
    if (!window.confirm(`"${other?.name ?? '선택한 거래처'}"도 이 거래처(${detail.client.name})와 같은 곳으로 묶을까요?`)) return;
    const actor = requireActor();
    if (!actor) {
      toast('이름을 적어야 저장할 수 있어요.');
      return;
    }
    setSaving(true);
    try {
      const r = await addClientAlias(detail.client.id, mergeKey, actor);
      if (!r.ok) {
        fail(r);
        return;
      }
      toast('같은 거래처로 묶었어요.');
      setMergeKey('');
      onChanged();
      void load(key, true);
    } catch {
      toast('묶지 못했어요. 잠시 뒤 다시 해 주세요.');
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!detail?.client.id) return;
    if (!window.confirm(`"${detail.client.name}" 거래처를 지울까요? 되돌릴 수 없어요.`)) return;
    const actor = requireActor();
    if (!actor) {
      toast('이름을 적어야 지울 수 있어요.');
      return;
    }
    setSaving(true);
    try {
      const r = await deleteClient(detail.client.id, actor);
      if (!r.ok) {
        fail(r);
        return;
      }
      toast('거래처를 지웠어요.');
      onChanged();
      onClose();
    } catch {
      toast('지우지 못했어요. 잠시 뒤 다시 해 주세요.');
    } finally {
      setSaving(false);
    }
  }

  // ── WORK 줄 → 좌석 만들기(설계 §2-3 — 줄마다 '미배정' 좌석 하나, 서버가 WORK 를 다시 읽어 확인) ──
  const lineSeats: Record<string, LineSeatInfo> = detail?.lineSeats ?? {};
  const canLink = detail?.canLink === true;
  /** 고를 수 있는 줄 = 살아 있는 좌석이 없는 임대중 줄 */
  const pickable = (l: WorksLine) =>
    isActiveWorkLine(l) && !(lineSeats[String(l.assetId)]?.seats ?? []).some((s) => isLiveSeat(s.status));
  const pickableIds = (detail?.lines ?? []).filter(pickable).map((l) => l.assetId);
  const pickedNow = pickableIds.filter((id) => pickedLines.has(id));
  const contracts = detail?.contracts ?? [];
  const makeTarget =
    makeFor && contracts.some((x) => x.id === makeFor) ? makeFor : contracts.length === 1 ? contracts[0].id : '';

  function togglePick(id: number, on: boolean) {
    setPickedLines((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function makeSeats() {
    if (!canLink || pickedNow.length === 0 || !makeTarget) return;
    const product = contracts.find((x) => x.id === makeTarget)?.product ?? '고른 상품';
    if (!window.confirm(`"${product}"에 '미배정' 좌석 ${pickedNow.length}개를 만들어 고른 WORK 줄에 이을까요?\n쓰는 분은 만든 뒤 좌석 [수정]에서 적어 주세요.`)) return;
    const actor = requireActor();
    if (!actor) {
      toast('이름을 적어야 저장할 수 있어요.');
      return;
    }
    setMaking(true);
    try {
      const r = await createSwSeatsFromWork(makeTarget, pickedNow, actor);
      if (!r.ok) {
        fail(r);
        void load(key, true); // 그 사이 다른 사람이 만들었을 수 있어 다시 읽음
        return;
      }
      toast(`좌석 ${r.ids.length}개를 만들었어요${r.skipped > 0 ? `(이미 있는 줄 ${r.skipped}개 건너뜀)` : ''}.`);
      setPickedLines(new Set());
      afterChange();
    } catch {
      toast('좌석을 만들지 못했어요. 잠시 뒤 다시 해 주세요.');
    } finally {
      setMaking(false);
    }
  }

  const setI = <K extends keyof InfoForm>(k: K, v: InfoForm[K]) => setInfo((f) => (f ? { ...f, [k]: v } : f));
  const c = detail?.client;
  const ls = detail?.linkSummary;
  const sourceNote =
    detail?.source === 'rental_copy'
      ? 'WORK 를 못 읽어서 임대리스트 사본(마지막 대조 기준)으로 보여 드려요. WORK 를 사본으로 보고 있어 잇기·좌석 만들기를 막았어요.'
      : detail?.source === 'none'
        ? 'WORK 를 읽지 못해 아래 임대 줄을 보여 드릴 수 없어요. 저장된 정보만 보여요.'
        : '';

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!saving) {
      onClose();
    }
  });

  return (
    <div
      className="modal-overlay open"
      {...overlay}
    >
      <div className="modal ct-modal sws-modal">
        <div className="ct-modal-head">
          <h2>{c ? c.name : '거래처'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
            ×
          </button>
        </div>

        {loading && !detail && (
          <div className="empty-state">
            <div>⏳</div>불러오는 중…
          </div>
        )}
        {error && (
          <div className="ct-band bad">
            <span>{error}</span>
            <button type="button" className="btn btn-ghost" onClick={() => void load(key, false)}>
              다시 읽기
            </button>
          </div>
        )}

        {detail && c && info && (
          <>
            {c.notice && <div className="ct-band warn">{c.notice}</div>}
            {sourceNote && <div className="ct-band warn">{sourceNote}</div>}
            {c.needsDetail && !c.id && (
              <div className="ct-band muted">아직 저장한 적 없는 거래처예요. 정보나 계약 상품을 저장하면 목록에 기록돼요.</div>
            )}

            {/* 좌석 ↔ WORK 줄 숫자 한 줄 + 경고(설계 §2-2 — 판정은 seatLink.ts, 화면은 숫자만 그림) */}
            {ls?.compared ? (
              <>
                <div className="sws-sum">
                  <span>
                    WORK 소프트웨어 임대중 <b>{ls.workActive}</b>줄
                  </span>
                  <span>·</span>
                  <span>
                    좌석 <b>{ls.seatsLive}</b>개
                  </span>
                  <span>·</span>
                  <span>
                    이어짐 <b>{ls.linked}</b>
                  </span>
                </div>
                {ls.workEndedInUse > 0 && (
                  <div className="ct-band bad">
                    <span>WORK 는 끝났는데 사용중인 좌석 {ls.workEndedInUse}개 — 계정 회수했나요?</span>
                  </div>
                )}
                {ls.otherClient > 0 && (
                  <div className="ct-band bad">
                    <span>다른 거래처의 WORK 줄에 이어진 좌석 {ls.otherClient}개 — 잘못 이은 것 같아요. 좌석 [수정]에서 맞는 줄로 고쳐 주세요.</span>
                  </div>
                )}
                {ls.shortage > 0 && (
                  <div className="ct-band warn">
                    <span>
                      WORK 엔 있는데 좌석이 없는 줄 {ls.shortage}개 —{' '}
                      {canLink ? '아래 표에서 골라 [좌석 만들기]' : 'WORK 를 실시간으로 읽을 때 [좌석 만들기]를 할 수 있어요'}
                    </span>
                  </div>
                )}
                {ls.lineGone > 0 && (
                  <div className="ct-band warn">
                    <span>WORK 에서 사라진 줄에 이어진 좌석 {ls.lineGone}개 — 줄이 지워졌거나 품목이 바뀌었어요. 좌석 [수정]에서 다시 이어 주세요.</span>
                  </div>
                )}
                {ls.shared > 0 && (
                  <div className="ct-band warn">
                    <span>좌석이 둘 이상 이어진 WORK 줄 {ls.shared}개 — WORK 줄 하나에 좌석 하나가 맞아요.</span>
                  </div>
                )}
              </>
            ) : (
              <div className="sws-sum muted">WORK 를 못 읽어 좌석 비교를 못 했어요.</div>
            )}

            <div className="ct-section-title">
              <span>거래처 정보</span>
            </div>
            <div className="form-grid">
              <div className="form-field full">
                <label>거래처 이름</label>
                <input value={info.name} onChange={(e) => setI('name', e.target.value)} />
              </div>
              <div className="form-field">
                <label>키맨</label>
                <input value={info.keyPerson} onChange={(e) => setI('keyPerson', e.target.value)} />
              </div>
              <div className="form-field">
                <label>키맨 연락처</label>
                <input type="tel" value={info.keyPhone} onChange={(e) => setI('keyPhone', e.target.value)} />
              </div>
              <div className="form-field">
                <label>퍼스트 영업 담당</label>
                <input value={info.salesOwner} onChange={(e) => setI('salesOwner', e.target.value)} />
              </div>
              <div className="form-field">
                <label>퍼스트 전산 담당</label>
                <input value={info.itOwner} onChange={(e) => setI('itOwner', e.target.value)} />
              </div>
              <div className="form-field full">
                <label>표시 방식</label>
                <select value={info.manualStatus} onChange={(e) => setI('manualStatus', e.target.value as InfoForm['manualStatus'])}>
                  <option value="">자동 (works 기준)</option>
                  <option value="ended">계약 종료로 표시</option>
                  <option value="hidden">목록에서 숨김</option>
                </select>
              </div>
              <div className="form-field full">
                <label>메모</label>
                <textarea rows={2} value={info.memo} onChange={(e) => setI('memo', e.target.value)} />
              </div>
            </div>
            {detail.workContact && (detail.workContact.name || detail.workContact.phone) && (
              <div className="sws-work-contact">
                WORK 고객 담당자: <b>{[detail.workContact.name, detail.workContact.phone].filter(Boolean).join(' · ')}</b>
                {!info.keyPerson.trim() && !info.keyPhone.trim() && ' — 키맨이 비어 있으면 갱신 안내는 이분께 보내요.'}
              </div>
            )}
            <div className="ct-btnrow">
              <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void saveInfo()}>
                {saving ? '저장 중…' : '거래처 정보 저장'}
              </button>
              {c.id && detail.contracts.length === 0 && (
                <button type="button" className="btn btn-ghost ct-danger" disabled={saving} onClick={() => void remove()}>
                  거래처 지우기
                </button>
              )}
            </div>
            {c.id && (
              <details className="ct-details">
                <summary>같은 거래처로 합치기</summary>
                <div className="ct-inline-form">
                  <select value={mergeKey} onChange={(e) => setMergeKey(e.target.value)} aria-label="같은 곳으로 묶을 거래처">
                    <option value="">같은 곳인 거래처를 고르세요</option>
                    {clients
                      .filter((x) => x.key !== c.key)
                      .map((x) => (
                        <option key={x.key} value={x.key}>
                          {x.name}
                        </option>
                      ))}
                  </select>
                  <button type="button" className="btn btn-ghost" disabled={saving || !mergeKey} onClick={() => void merge()}>
                    묶기
                  </button>
                </div>
              </details>
            )}

            <details className="ct-details" open={linesOpen} onToggle={(e) => setLinesOpen((e.target as HTMLDetailsElement).open)}>
              <summary>WORK 소프트웨어 임대 줄 {detail.lines.length}개</summary>
              {detail.lines.length === 0 ? (
                <div className="empty-state">
                  <div>📋</div>
                  {detail.source === 'none' ? 'WORK 를 읽지 못했어요.' : 'WORK 에서 이 거래처의 소프트웨어 줄을 찾지 못했어요.'}
                </div>
              ) : (
                <>
                  <table className="m-cards sws-lines-table">
                    <thead>
                      <tr>
                        {canLink && (
                          <th data-m="hide" className="sws-pc-only">
                            <input
                              type="checkbox"
                              aria-label="좌석 없는 임대중 줄 전체 선택"
                              checked={pickableIds.length > 0 && pickedNow.length === pickableIds.length}
                              disabled={pickableIds.length === 0 || making}
                              onChange={(e) => setPickedLines(e.target.checked ? new Set(pickableIds) : new Set())}
                            />
                          </th>
                        )}
                        <th data-m="title" data-label="자산번호">자산번호</th>
                        <th data-m="badge" data-label="상태">상태</th>
                        <th data-m="inline" data-label="순">순</th>
                        <th data-m="inline" data-label="모델">모델</th>
                        <th data-m="full" data-label="좌석">좌석</th>
                        <th data-m="sub" data-label="현장">현장</th>
                        <th data-m="hide">계약일</th>
                        <th data-m="hide">종료일</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.lines.map((l) => {
                        const canPick = pickable(l);
                        return (
                          <tr key={l.assetId}>
                            {canLink && (
                              <td className="sws-pc-only">
                                <input
                                  type="checkbox"
                                  aria-label={`순번 ${l.seq || '-'} 줄 고르기`}
                                  title={canPick ? undefined : '살아 있는 좌석이 없는 임대중 줄만 고를 수 있어요'}
                                  checked={canPick && pickedLines.has(l.assetId)}
                                  disabled={!canPick || making}
                                  onChange={(e) => togglePick(l.assetId, e.target.checked)}
                                />
                              </td>
                            )}
                            <td>{l.assetCode || '(번호 없음)'}</td>
                            <td>
                              <span className={`badge ${l.status === '임대종료' ? 'badge-미정' : 'badge-임대중'}`}>{l.status || '-'}</span>
                            </td>
                            <td>{l.seq ? `순번 ${l.seq}` : '-'}</td>
                            <td>{l.modelName || '-'}</td>
                            <td>
                              <LineSeatCell info={lineSeats[String(l.assetId)]} />
                            </td>
                            <td>{l.siteName || '-'}</td>
                            <td>{l.contractDate || '-'}</td>
                            <td>{l.endDate || '-'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {canLink && pickableIds.length > 0 && (
                    <div className="sws-make sws-pc-only">
                      {contracts.length === 0 ? (
                        <span className="ct-warn">좌석을 만들려면 먼저 [상품 추가]를 해 주세요.</span>
                      ) : (
                        <>
                          <span className="sws-make-label">고른 줄 {pickedNow.length}개를</span>
                          <select value={makeTarget} onChange={(e) => setMakeFor(e.target.value)} aria-label="좌석을 만들 상품" disabled={making}>
                            <option value="">상품을 고르세요</option>
                            {contracts.map((ct) => (
                              <option key={ct.id} value={ct.id}>
                                {ct.product}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={making || pickedNow.length === 0 || !makeTarget}
                            onClick={() => void makeSeats()}
                          >
                            {making ? '만드는 중…' : `좌석 만들기 (${pickedNow.length})`}
                          </button>
                        </>
                      )}
                      <span className="ct-muted">
                        좌석 없는 임대중 줄만 고를 수 있어요. 만든 좌석은 &apos;미배정&apos;이에요 — 쓰는 분은 좌석 [수정]에서 적어 주세요.
                      </span>
                    </div>
                  )}
                  {pickableIds.length > 0 && (
                    <div className="ct-muted sws-mobile-only">좌석 만들기·WORK 줄 잇기는 PC 에서 해 주세요.</div>
                  )}
                </>
              )}
            </details>

            <div className="ct-section-title ct-section-big">
              <span>계약 상품 {detail.contracts.length}개</span>
              {!adding && (
                <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
                  ＋ 상품 추가
                </button>
              )}
            </div>
            {adding && <SwContractCard contract={null} clientKey={c.key} clients={clients} onChanged={afterChange} onCancelNew={() => setAdding(false)} />}
            {detail.contracts.map((ct) => (
              <SwContractCard
                key={ct.id}
                contract={ct}
                clientKey={c.key}
                clients={clients}
                onChanged={afterChange}
                lines={detail.lines}
                lineSeats={lineSeats}
                canLink={canLink}
                compared={ls?.compared === true}
              />
            ))}
            {detail.contracts.length === 0 && !adding && (
              <div className="empty-state">
                <div>📑</div>아직 계약 상품이 없어요. [상품 추가]로 이 거래처가 쓰는 소프트웨어를 적어 주세요.
              </div>
            )}
          </>
        )}

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
