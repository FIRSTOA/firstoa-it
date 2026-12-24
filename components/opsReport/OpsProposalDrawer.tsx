'use client';

import { useState } from 'react';
import { getOpsPriceList, saveOpsReportProposals } from '@/app/ops-report/actions';
import { proposalsOf } from '@/lib/opsReport/paperText';
import { periodLabel } from '@/lib/opsReport/period';
import { needsPriceReason, sameProposalText, wonText } from '@/lib/opsReport/sections';
import {
  OPS_PRICE_QUOTE,
  OPS_PROPOSAL_PRICE_MAX,
  OPS_PROPOSAL_REASON_MAX,
  OPS_PROPOSAL_TEXT_MAX,
  OPS_PROPOSAL_TITLE_MAX,
  OPS_PROPOSALS_MAX,
  OPS_REASON_MAX,
  type OpsAuto,
  type OpsManual,
  type OpsPriceItem,
  type OpsProposal,
  type OpsReportRecord,
  type OpsWriteResult,
} from '@/lib/opsReport/types';
import OpsChangeList, { ChangesButton } from './OpsChangeList';
import OpsDrawer, { kstWhen, NameField, reachFail, type DrawerMsg } from './OpsDrawer';

/**
 * 고객 맞춤 IT 개선 제안 편집 창 — 자동 후보(또는 저장한 목록)를 고치고·더하고·빼고, 상품마다 승인(체크한 것만 고객용 PDF).
 * 금액 = 별도 견적 / 소모품 가격표에서 고르기 / 직접 적기(사유 필수). 바뀐 상품만 서버로 보냄 — 규칙·이력은 lib/opsReport/sections.ts.
 * [저장]은 늘 눌리고, 덜 적은 곳이 있으면 그 상품을 펴고 까닭을 단추 위에 보임. 저장된 보고서가 없으면 저장할 때 초안부터(prepare).
 */

type Item = OpsProposal & { priceWhy?: string };
type PriceMode = 'quote' | 'list' | 'own';

const freshOf = (auto: OpsAuto, manual: OpsManual, reset: boolean): Item[] => proposalsOf(auto, reset ? { ...manual, proposals: undefined, proposalsOk: undefined } : manual).map((p) => ({ ...p }));
const same = (a: Item, b: Item | undefined): boolean => !!b && sameProposalText(a, b) && (a.ok === true) === (b.ok === true);
const modeOf = (p: Item): PriceMode => (p.priceRef ? 'list' : p.price === OPS_PRICE_QUOTE ? 'quote' : 'own');
const newId = (): string => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const TEXTS = [
  { key: 'problem', label: '고객 문제 및 확인 근거', ph: '예: 11월 NAS 백업 실패 2회 확인' },
  { key: 'offer', label: '제안 내용', ph: '예: 백업 설정 점검과 복구 시험 1회' },
  { key: 'effect', label: '예상 효과', ph: '예: 자료 유실 위험 감소' },
] as const;

type Props = { report: OpsReportRecord | null; company: string; period: string; auto: OpsAuto; by: string; onBy: (v: string) => void; prepare: () => Promise<OpsWriteResult>; onClose: () => void; onChanged: (r: OpsReportRecord) => void };

export default function OpsProposalDrawer({ report, company, period, auto, by, onBy, prepare, onClose, onChanged }: Props) {
  const manual: OpsManual = report?.manual ?? {};
  const readOnly = report?.status === 'final';
  /** base = 저장된(또는 자동 후보) 목록 — 이것과 달라진 상품만 보냄 · reset = 처음 후보로 되돌린 뒤 고치는 중 */
  const [base, setBase] = useState<Item[]>(() => freshOf(auto, manual, false));
  const [list, setList] = useState<Item[]>(base);
  const [removed, setRemoved] = useState<string[]>([]);
  const [reset, setReset] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [modes, setModes] = useState<Record<string, PriceMode>>({});
  const [prices, setPrices] = useState<{ state: 'idle' | 'loading' | 'ok' | 'err'; items: OpsPriceItem[]; error: string }>({ state: 'idle', items: [], error: '' });
  const [find, setFind] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<DrawerMsg>(null);
  const [needName, setNeedName] = useState(0);

  const baseOf = (id: string | undefined) => base.find((x) => x.id === id);
  /** 빈 양식 — 금액을 직접 적어도 사유 선택 */
  const blank = auto.blank === true;
  const changed = list.filter((p) => !same(p, baseOf(p.id)));
  const dirty = reset || changed.length > 0 || removed.length > 0;
  const priceMode = (p: Item): PriceMode => modes[p.id!] ?? modeOf(p);
  /** 저장을 막는 까닭(없으면 '') */
  const problemOf = (p: Item): string => {
    if (!p.title.trim()) return '추천 상품명을 적어 주세요';
    if (priceMode(p) === 'own' && !p.price.trim()) return '금액을 적거나 별도 견적으로 두세요';
    if (priceMode(p) === 'list' && !p.priceRef) return '가격표에서 품목을 골라 주세요';
    if (!blank && needsPriceReason(baseOf(p.id), p) && Array.from((p.priceWhy ?? '').trim()).length < 2) return '금액을 바꾼 사유를 적어 주세요';
    return '';
  };
  const stuck = changed.find((p) => problemOf(p));

  const put = (id: string, patch: Partial<Item>) => {
    setMsg(null);
    setList((cur) => cur.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };
  const toggleOpen = (id: string) => {
    setFind(null);
    setOpen((cur) => (cur === id ? null : id));
  };
  const add = () => {
    const id = newId();
    setMsg(null);
    setList((cur) => [...cur, { id, title: '', reason: '', price: OPS_PRICE_QUOTE }]);
    setFind(null);
    setOpen(id);
  };
  const drop = (p: Item) => {
    setMsg(null);
    setList((cur) => cur.filter((x) => x.id !== p.id));
    if (baseOf(p.id)) setRemoved((cur) => [...cur, p.id!]);
  };
  const toFirst = () => {
    if (!window.confirm('저장한 추천 상품과 승인을 지우고 처음 후보로 되돌릴까요?\n[저장]을 눌러야 바뀌어요.')) return;
    const first = freshOf(auto, manual, true);
    setMsg(null);
    setBase(first);
    setList(first);
    setRemoved([]);
    setModes({});
    setOpen(null);
    setReset(true);
  };

  const loadPrices = async () => {
    if (prices.state === 'loading' || prices.state === 'ok') return;
    setPrices({ state: 'loading', items: [], error: '' });
    try {
      const r = await getOpsPriceList();
      setPrices(r.ok ? { state: 'ok', items: r.items, error: '' } : { state: 'err', items: [], error: r.error });
    } catch {
      setPrices({ state: 'err', items: [], error: '서버에 닿지 못했어요 — 다시 눌러 주세요' });
    }
  };
  const pickMode = (p: Item, m: PriceMode) => {
    setModes((cur) => ({ ...cur, [p.id!]: m }));
    if (m === 'quote') put(p.id!, { price: OPS_PRICE_QUOTE, priceRef: undefined });
    if (m === 'own') put(p.id!, { price: p.price === OPS_PRICE_QUOTE ? '' : p.price, priceRef: undefined });
    if (m === 'list') {
      setFind(p.priceRef ? null : p.title);
      void loadPrices();
    }
  };

  const close = () => {
    if (dirty && !window.confirm('고친 내용을 저장하지 않고 닫을까요?')) return;
    onClose();
  };

  /** 저장된 새 보고서를 받음 — keep 이면 내가 고치던 상품은 그대로 두고 다른 곳에서 바뀐 것만 새로 */
  const take = (r: OpsReportRecord, keep: boolean) => {
    onChanged(r);
    if (!r.auto) return;
    const fresh = freshOf(r.auto, r.manual, keep && reset);
    setBase(fresh);
    if (!keep) {
      setList(fresh);
      setRemoved([]);
      setReset(false);
      setModes({});
      return;
    }
    setList([...fresh.filter((p) => !removed.includes(p.id!)).map((p) => changed.find((c) => c.id === p.id) ?? p), ...changed.filter((c) => !fresh.some((p) => p.id === c.id))]);
  };

  const save = async () => {
    if (!dirty) {
      setMsg({ kind: 'err', text: '바꾼 내용이 없어요 — 승인을 체크하거나 [수정]으로 고친 뒤 저장해 주세요' });
      return;
    }
    if (stuck) {
      setOpen(stuck.id!);
      setMsg({ kind: 'err', text: `${stuck.title.trim() || '새 상품'} — ${problemOf(stuck)}` });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const ready = await prepare();
      const r = ready.ok ? await saveOpsReportProposals({ id: ready.report.id, rev: ready.report.rev, edits: { upserts: changed, removed, reset }, by }) : ready;
      if (r.ok) {
        take(r.report, false);
        setOpen(null);
        setMsg({ kind: 'ok', text: '저장했어요 — 보고서에 반영됐어요' });
        return;
      }
      if (r.report) take(r.report, true);
      setMsg({ kind: 'err', text: r.error });
      if (r.code === 'no_name') setNeedName((n) => n + 1);
    } catch (err) {
      setMsg({ kind: 'err', text: reachFail(err, '적은 글은 그대로 있어요') });
    } finally {
      setBusy(false);
    }
  };

  const words = (find ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = prices.items.filter((x) => words.every((w) => x.name.toLowerCase().includes(w)));

  const priceBox = (p: Item) => {
    const mode = priceMode(p);
    const was = baseOf(p.id);
    return (
      <fieldset className="opr-price">
        <legend>가격</legend>
        <div className="opr-sd-radio">
          {(
            [
              ['quote', '별도 견적'],
              ['list', '가격표에서 고르기'],
              ['own', '직접 적기'],
            ] as const
          ).map(([m, label]) => (
            <label key={m}>
              <input type="radio" name={`opr-price-${p.id}`} checked={mode === m} disabled={busy} onChange={() => pickMode(p, m)} /> {label}
            </label>
          ))}
        </div>
        {mode === 'own' ? <input className="opr-input" aria-label="금액" maxLength={OPS_PROPOSAL_PRICE_MAX} placeholder="예: 100,000원 · 월 50,000원" value={p.price} onChange={(e) => put(p.id!, { price: e.target.value })} /> : null}
        {mode === 'list' ? (
          <div className="opr-pick">
            {p.priceRef ? (
              <p>
                <b>{p.price}</b> — {p.priceRef.name}
                {find === null ? (
                  <button type="button" className="opr-mini" onClick={() => { setFind(p.title); void loadPrices(); }}>
                    다시 고르기
                  </button>
                ) : null}
              </p>
            ) : null}
            {find !== null ? (
              <>
                <input className="opr-input" type="search" aria-label="가격표 찾기" placeholder="소모품 가격표에서 품목 찾기" value={find} onChange={(e) => setFind(e.target.value)} />
                {prices.state === 'loading' ? <p className="dim">가격표를 읽는 중…</p> : null}
                {prices.state === 'err' ? (
                  <p className="bad">
                    {prices.error}
                    <button type="button" className="opr-mini" onClick={() => void loadPrices()}>
                      다시 읽기
                    </button>
                  </p>
                ) : null}
                {prices.state === 'ok' && !hits.length ? <p className="dim">소모품 가격표에 맞는 품목이 없어요 — 낱말을 줄여 찾거나, 별도 견적으로 두거나, 직접 적어 주세요.</p> : null}
                {hits.length ? (
                  <ul>
                    {hits.slice(0, 8).map((x) => (
                      <li key={`${x.name}-${x.price}`}>
                        <button
                          type="button"
                          onClick={() => {
                            put(p.id!, { price: wonText(x.price), priceRef: { name: x.name, price: x.price }, priceWhy: undefined });
                            setFind(null);
                          }}
                        >
                          <span>{x.name}</span>
                          <b>{wonText(x.price)}</b>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {hits.length > 8 ? <p className="dim">{hits.length}개 중 8개만 보여요 — 낱말을 더 적어 주세요.</p> : null}
              </>
            ) : null}
          </div>
        ) : null}
        {needsPriceReason(was, p) && p.price.trim() ? (
          <label className="opr-field">
            <span>금액을 바꾼 사유{blank ? '(선택)' : '(필수)'}</span>
            <input className="opr-input" aria-label="금액 사유" maxLength={OPS_REASON_MAX} placeholder={`바꾸기 전: ${was?.price ?? OPS_PRICE_QUOTE}`} value={p.priceWhy ?? ''} onChange={(e) => put(p.id!, { priceWhy: e.target.value })} />
          </label>
        ) : null}
      </fieldset>
    );
  };

  return (
    <OpsDrawer
      title={readOnly ? '고객 맞춤 IT 개선 제안 — 변경 이력' : '고객 맞춤 IT 개선 제안 수정'}
      sub={`${company} · ${periodLabel(period)}`}
      busy={busy}
      onClose={close}
      note={msg}
      footer={
        readOnly ? undefined : (
          <>
            <NameField by={by} onBy={onBy} need={needName} />
            <span className="opr-dw-btns">
              <ChangesButton manual={manual} part="proposal" />
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={close}>
                {dirty ? '취소' : '닫기'}
              </button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
                {busy ? '저장 중…' : '저장'}
              </button>
            </span>
          </>
        )
      }
    >
      {readOnly ? (
        <div className="opr-band good">확정한 보고서라 고칠 수 없어요 — 고치려면 먼저 [확정 풀기].</div>
      ) : (
        <div className="opr-band info">승인에 체크한 상품만 고객용 PDF 에 나와요(지금 {list.filter((p) => p.ok).length}개). 적은 글은 상품 아래에 그대로 나가요.</div>
      )}

      {list.length ? (
        <ul className="opr-sec-list">
          {list.map((p) => {
            const isOpen = open === p.id && !readOnly;
            const name = p.title.trim() || '새 상품';
            const was = baseOf(p.id);
            const mine = !same(p, was);
            const no = mine ? problemOf(p) : '';
            return (
              <li key={p.id}>
                <div className="opr-sec-top prop">
                  <input type="checkbox" aria-label={`${name} 승인`} title="승인 — 고객용 PDF 에 표시" disabled={busy || readOnly} checked={p.ok === true} onChange={(e) => put(p.id!, { ok: e.target.checked || undefined })} />
                  <div className="opr-sec-nm col">
                    <b>{name}</b>
                    <small>
                      {p.price || '금액 안 적음'}
                      {p.priceRef ? ' · 가격표' : ''} · {p.ok ? (was?.ok && !mine && p.okBy ? `승인 ${p.okBy} ${kstWhen(p.okAt)}` : was?.ok ? '승인함' : '승인 — 저장 전') : was?.ok ? '승인 취소 — 저장 전' : '승인 전'}
                      {mine && p.ok === was?.ok ? ' · 고침(저장 전)' : ''}
                    </small>
                  </div>
                  {readOnly ? null : (
                    <span className="opr-sec-btns">
                      <button type="button" className="btn btn-ghost" disabled={busy} aria-expanded={isOpen} aria-label={`${name} ${isOpen ? '접기' : '수정'}`} onClick={() => toggleOpen(p.id!)}>
                        {isOpen ? '접기' : '수정'}
                      </button>
                      <button type="button" className="btn btn-ghost" disabled={busy} aria-label={`${name} 빼기`} onClick={() => drop(p)}>
                        빼기
                      </button>
                    </span>
                  )}
                </div>
                {no && !isOpen ? <p className="opr-sec-no">{no}</p> : null}
                {isOpen ? (
                  <div className="opr-form opr-prop-form">
                    <label className="opr-field">
                      <span>추천 상품명</span>
                      <input className="opr-input" autoFocus={!was} maxLength={OPS_PROPOSAL_TITLE_MAX} placeholder="예: PC 예방점검" value={p.title} onChange={(e) => put(p.id!, { title: e.target.value })} />
                    </label>
                    <label className="opr-field">
                      <span>추천 이유</span>
                      <input className="opr-input" maxLength={OPS_PROPOSAL_REASON_MAX} placeholder="예: SSD 반복 장애 확인" value={p.reason} onChange={(e) => put(p.id!, { reason: e.target.value })} />
                    </label>
                    {TEXTS.map((t) => (
                      <label key={t.key} className="opr-field">
                        <span>{t.label}</span>
                        <textarea className="opr-textarea short" rows={2} maxLength={OPS_PROPOSAL_TEXT_MAX} placeholder={t.ph} value={p[t.key] ?? ''} onChange={(e) => put(p.id!, { [t.key]: e.target.value || undefined })} />
                      </label>
                    ))}
                    {priceBox(p)}
                    {no ? <p className="opr-sec-no">{no}</p> : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="opr-dw-wait">추천 상품이 없어요{readOnly ? '' : ' — 아래에서 더하거나 처음 후보로 되돌리세요'}</p>
      )}
      {readOnly ? null : (
        <div className="opr-sd-act">
          <button type="button" className="btn btn-ghost" disabled={busy || list.length >= OPS_PROPOSALS_MAX} title={list.length >= OPS_PROPOSALS_MAX ? `${OPS_PROPOSALS_MAX}개까지예요` : ''} onClick={add}>
            + 추천 상품 추가
          </button>
          {manual.proposals && !reset ? (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={toFirst}>
              처음 후보로
            </button>
          ) : null}
        </div>
      )}
      {reset || removed.length ? <div className="opr-band warn">{[reset ? '처음 후보로 되돌렸어요' : '', removed.length ? `상품 ${removed.length}개를 뺐어요` : ''].filter(Boolean).join(' · ')} — [저장]을 눌러야 보고서가 바뀌어요.</div> : null}

      <OpsChangeList manual={manual} part="proposal" company={company} period={period} />
    </OpsDrawer>
  );
}
