'use client';

import { useState } from 'react';
import {
  moveSwContract,
  renewSwContract,
  addSwSeats,
  deleteSwContract,
  saveSwContract,
  saveSwSeat,
  linkSwSeatToWork,
  setSwSeatStatus,
} from '@/app/contracts/actions';
import { deleteSwSeat, deleteSwSeats, saveSecret } from '@/app/contracts/secretActions';
import {
  buildAccountValue,
  checkAccountParts,
  guessAccountParts,
  parseAccountValue,
  type AccountParts,
} from '@/lib/contracts/accountValue';
import { SEAT_LINK_LABEL, isLiveSeat, sortLinePicker } from '@/lib/contracts/seatLink';
import {
  SW_CONTRACT_STATUSES,
  SW_SEAT_STATUSES,
  type ClientSummary,
  type LicenseType,
  type LineSeatInfo,
  type RenewalState,
  type SwContract,
  type SwContractInput,
  type SwSeat,
  type SwSeatInput,
  type WorksLine,
} from '@/lib/contracts/types';
import AccountBox, { AccountInputs, AccountView, LegacyNote } from './AccountBox';
import { SecretFields } from './SecretValue';
import { requireActor, useContractsCtx } from './UnlockDialog';
import './swSeats.css';

export const RENEWAL_BADGE: Record<RenewalState, { cls: string; label: string }> = {
  expired: { cls: 'badge-수리중', label: '날짜 지남' },
  due30: { cls: 'badge-상품화준비중', label: '30일 안' },
  ok: { cls: 'badge-상품화완료', label: '날짜 정상' },
  nodate: { cls: 'badge-미정', label: '날짜 없음' },
};

const LICENSE_LABEL: Record<LicenseType, string> = {
  perpetual: '영구(한 번 구매)',
  subscription: '구독',
  free: '무료',
  unknown: '모름',
};
const TERM_LABEL = { '': '-', monthly: '월 단위', yearly: '연 단위' } as const;
const PAY_LABEL = { '': '-', monthly: '월 결제', yearly: '연 결제', once: '한 번 결제' } as const;

type ContractForm = {
  product: string;
  supplier: string;
  licenseType: LicenseType;
  term: SwContractInput['term'];
  payCycle: SwContractInput['payCycle'];
  quantity: string;
  startsOn: string;
  renewsOn: string;
  endsOn: string;
  costNote: string;
  adminPortal: string;
  setupVendor: string;
  status: SwContractInput['status'];
  memo: string;
};

function formOf(c: SwContract | null): ContractForm {
  return {
    product: c?.product ?? '',
    supplier: c?.supplier ?? '',
    licenseType: c?.licenseType ?? 'subscription',
    term: c?.term ?? '',
    payCycle: c?.payCycle ?? '',
    quantity: c?.quantity === null || c?.quantity === undefined ? '' : String(c.quantity),
    startsOn: c?.startsOn ?? '',
    renewsOn: c?.renewsOn ?? '',
    endsOn: c?.endsOn ?? '',
    costNote: c?.costNote ?? '',
    adminPortal: c?.adminPortal ?? '',
    setupVendor: c?.setupVendor ?? '',
    status: (SW_CONTRACT_STATUSES as readonly string[]).includes(c?.status ?? '') ? (c?.status as SwContractInput['status']) : '사용중',
    memo: c?.memo ?? '',
  };
}

/** WORK 줄 잇기(works_asset_id·works_seq)는 여기 없음 — [이 줄로 잇기] 단추(linkSwSeatToWork)로만 */
type SeatForm = {
  userName: string;
  dept: string;
  pcAssetCode: string;
  mfaNote: string;
  installedOn: string;
  purchasedOn: string;
  renewsOn: string;
  endsOn: string;
  status: SwSeatInput['status'];
  memo: string;
  /** 사용자 계정(비밀 칸 'account') — 좌석 저장 뒤 saveSecret 로 따로 씀(2026-12-31) */
  acc: AccountParts;
  /** 칸으로 나눠 적는 중(예전 글이면 [칸에 나눠 적기]를 눌러야 true — 안 누르면 예전 글을 안 건드림) */
  accSplit: boolean;
  /** 예전 한 칸 글(없으면 '') */
  accLegacy: string;
  /** 열 때 저장돼 있던 값(바뀌었는지 비교용) */
  accBefore: string;
};

function seatFormOf(s: SwSeat): SeatForm {
  const acc = parseAccountValue(s.secrets.account);
  return {
    userName: s.userName,
    dept: s.dept,
    pcAssetCode: s.pcAssetCode,
    mfaNote: s.mfaNote,
    installedOn: s.installedOn ?? '',
    purchasedOn: s.purchasedOn ?? '',
    renewsOn: s.renewsOn ?? '',
    endsOn: s.endsOn ?? '',
    status: (SW_SEAT_STATUSES as readonly string[]).includes(s.status) ? (s.status as SwSeatInput['status']) : '사용중',
    memo: s.memo,
    acc: acc.kind === 'parts' ? { ...acc.parts } : acc.kind === 'legacy' ? guessAccountParts(acc.raw) : { id: '', pw: '', holder: '' },
    accSplit: acc.kind !== 'legacy',
    accLegacy: acc.kind === 'legacy' ? acc.raw : '',
    accBefore: acc.kind === 'parts' ? buildAccountValue(acc.parts) : acc.kind === 'legacy' ? acc.raw : '',
  };
}

const orNull = (v: string): string | null => (v.trim() ? v.trim() : null);

/** 좌석의 WORK 순번 칩 — 글자·색은 seatLink.SEAT_LINK_LABEL 한 곳(판정은 서버 계산값 s.link) */
function SeatLinkChip({ seat }: { seat: SwSeat }) {
  const link = seat.link;
  if (!link) return <>-</>;
  const lab = SEAT_LINK_LABEL[link.tag];
  const seqText = link.seq ? `순번 ${link.seq}` : '';
  // 회수·해지·만료 좌석은 경고 없이 흐린 순번만
  if (link.tag === 'closed') return seqText ? <span className="sws-seq closed">{seqText}</span> : <>-</>;
  let text: string;
  if (link.tag === 'other_client') text = `다른 거래처 줄(${link.otherVendor || '이름 모름'})${seqText ? ` · ${seqText}` : ''}`;
  else if (link.tag === 'sale' || link.tag === 'not_linked') text = lab.label;
  else text = [seqText, lab.label].filter(Boolean).join(' · ');
  return (
    <span className={`sws-seq ${lab.tone}`} title={link.status ? `WORK 상태: ${link.status}` : undefined}>
      {text}
    </span>
  );
}

/** 고르기 목록 한 줄 글자: 순번 · 모델 · 자산번호 · 계약일 · 상태 (+ 이미 이어진 다른 좌석) */
function lineOptionText(l: WorksLine, info: LineSeatInfo | undefined, seatId: string): string {
  const base = [`순번 ${l.seq || '-'}`, l.modelName || '-', l.assetCode || '번호 없음', l.contractDate || '-', l.status || '-'].join(' · ');
  const others = (info?.seats ?? [])
    .filter((s) => s.seatId !== seatId && isLiveSeat(s.status))
    .map((s) => s.userName || (s.status === '미배정' ? '미배정' : '이름 없음'));
  return others.length ? `${base} — 이어진 좌석: ${others.join(', ')}` : base;
}

/** YYYY-MM-DD 로 시작하면 그 10자, 아니면 '' (date 칸에 넣을 수 있는 꼴만) */
const ymdOf = (s: string): string => (/^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '');

type Props = {
  /** null = 새 상품 만들기 */
  contract: SwContract | null;
  /** 저장된 거래처는 id, 아직 없으면 'new:…' */
  clientKey: string;
  /** 옮기기 목록 */
  clients: ClientSummary[];
  /** 저장·삭제 뒤 — 거래처 창이 다시 읽음. clientId 가 오면 그 거래처로 바꿔 읽음 */
  onChanged: (clientId?: string) => void;
  onCancelNew?: () => void;
  /** 이 거래처의 WORK 소프트웨어 줄(좌석 [수정]의 고르기 목록) */
  lines?: WorksLine[];
  /** 열쇠 = String(WorksLine.assetId) */
  lineSeats?: Record<string, LineSeatInfo>;
  /** WORK 를 실시간으로 읽었을 때만 true — 아니면 잇기 단추를 흐리게 */
  canLink?: boolean;
  /** WORK(또는 사본)를 읽어 비교했나 — false 면 머리 줄 숫자를 안 믿음 */
  compared?: boolean;
};

export default function SwContractCard({
  contract,
  clientKey,
  clients,
  onChanged,
  onCancelNew,
  lines = [],
  lineSeats = {},
  canLink = false,
  compared = false,
}: Props) {
  const { toast, fail } = useContractsCtx();
  const isNew = contract === null;
  const [editing, setEditing] = useState(isNew);
  const [form, setForm] = useState<ContractForm>(() => formOf(contract));
  const [busy, setBusy] = useState(false);
  const [seatEditId, setSeatEditId] = useState<string | null>(null);
  const [seatForm, setSeatForm] = useState<SeatForm | null>(null);
  const [addCount, setAddCount] = useState('1');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [moving, setMoving] = useState(false);
  const [moveTo, setMoveTo] = useState('');
  /** 좌석 [수정] 창의 "WORK 줄" 고르기 값 — '' = 잇지 않음, 그 밖 = WORK assets.id 글자 */
  const [linkPick, setLinkPick] = useState('');

  const seats = contract?.seats ?? [];
  const set = <K extends keyof ContractForm>(k: K, v: ContractForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setSeat = <K extends keyof SeatForm>(k: K, v: SeatForm[K]) => setSeatForm((f) => (f ? { ...f, [k]: v } : f));

  function actorOrWarn(): string | null {
    const a = requireActor();
    if (!a) toast('이름을 적어야 저장할 수 있어요.');
    return a;
  }

  async function run(fn: () => Promise<void>, failMsg: string) {
    setBusy(true);
    try {
      await fn();
    } catch {
      toast(failMsg);
    } finally {
      setBusy(false);
    }
  }

  async function saveContract() {
    if (!form.product.trim()) {
      toast('상품 이름을 적어 주세요.');
      return;
    }
    const q = form.quantity.trim();
    if (q && !/^\d+$/.test(q)) {
      toast('수량은 숫자로 적어 주세요.');
      return;
    }
    const actor = actorOrWarn();
    if (!actor) return;
    const input: SwContractInput = {
      id: contract?.id ?? null,
      clientKey,
      product: form.product.trim(),
      supplier: form.supplier.trim(),
      licenseType: form.licenseType,
      term: form.term,
      payCycle: form.payCycle,
      quantity: q ? Number(q) : null,
      startsOn: orNull(form.startsOn),
      renewsOn: orNull(form.renewsOn),
      endsOn: orNull(form.endsOn),
      costNote: form.costNote.trim(),
      adminPortal: form.adminPortal.trim(),
      setupVendor: form.setupVendor.trim(),
      status: form.status,
      memo: form.memo,
    };
    await run(async () => {
      const r = await saveSwContract(input, actor);
      if (!r.ok) {
        fail(r);
        return;
      }
      toast('저장했어요.');
      setEditing(false);
      onChanged(r.clientId);
    }, '저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
  }

  async function renew() {
    if (!contract) return;
    if (!window.confirm(`"${contract.product}"의 갱신일을 다음 주기로 미룰까요?`)) return;
    const actor = actorOrWarn();
    if (!actor) return;
    await run(async () => {
      const r = await renewSwContract(contract.id, actor);
      if (!r.ok) {
        fail(r);
        return;
      }
      toast(r.renewsOn ? `갱신 처리했어요. 다음 갱신일 ${r.renewsOn}` : '갱신 처리했어요.');
      onChanged();
    }, '갱신 처리하지 못했어요. 잠시 뒤 다시 해 주세요.');
  }

  async function move() {
    if (!contract || !moveTo) return;
    const target = clients.find((c) => c.key === moveTo);
    if (!window.confirm(`"${contract.product}"을(를) ${target?.name ?? '선택한 거래처'}(으)로 옮길까요? 좌석도 같이 옮겨져요.`)) return;
    const actor = actorOrWarn();
    if (!actor) return;
    await run(async () => {
      const r = await moveSwContract(contract.id, moveTo, actor);
      if (!r.ok) {
        fail(r);
        return;
      }
      toast('옮겼어요.');
      setMoving(false);
      onChanged();
    }, '옮기지 못했어요. 잠시 뒤 다시 해 주세요.');
  }

  async function removeContract() {
    if (!contract) return;
    const n = contract.seats.length;
    const msg =
      n > 0
        ? `"${contract.product}" 상품과 좌석 ${n}개·비밀 칸까지 모두 지워요. 되돌릴 수 없어요.`
        : `"${contract.product}" 계약 상품을 지울까요? 되돌릴 수 없어요.`;
    if (!window.confirm(msg)) return;
    const actor = actorOrWarn();
    if (!actor) return;
    await run(async () => {
      if (n > 0) {
        const d = await deleteSwSeats(contract.seats.map((s) => s.id), actor);
        if (!d.ok) {
          fail(d);
          onChanged(); // 중간에 멈췄으면 일부 좌석은 지워졌을 수 있어 다시 읽음
          return;
        }
      }
      const r = await deleteSwContract(contract.id, actor);
      if (!r.ok) {
        fail(r);
        onChanged(); // 좌석은 이미 지워졌을 수 있어 다시 읽음
        return;
      }
      toast('지웠어요.');
      onChanged();
    }, '지우지 못했어요. 잠시 뒤 다시 해 주세요.');
  }

  async function removeSelectedSeats() {
    const ids = Array.from(picked).filter((id) => seats.some((s) => s.id === id));
    if (ids.length === 0) return;
    if (!window.confirm(`좌석 ${ids.length}개와 그 비밀 칸을 지워요. 되돌릴 수 없어요.`)) return;
    const actor = actorOrWarn();
    if (!actor) return;
    await run(async () => {
      const r = await deleteSwSeats(ids, actor);
      if (!r.ok) {
        fail(r);
        setPicked(new Set());
        onChanged(); // 중간에 멈췄으면 일부 좌석은 지워졌을 수 있어 다시 읽음
        return;
      }
      toast(`좌석 ${r.deleted}개를 지웠어요.`);
      setPicked(new Set());
      onChanged();
    }, '좌석을 지우지 못했어요. 잠시 뒤 다시 해 주세요.');
  }

  async function addSeats() {
    if (!contract) return;
    const n = Number(addCount);
    if (!Number.isInteger(n) || n < 1 || n > 200) {
      toast('좌석 수는 1~200 사이 숫자로 적어 주세요.');
      return;
    }
    const actor = actorOrWarn();
    if (!actor) return;
    await run(async () => {
      const r = await addSwSeats(contract.id, n, actor);
      if (!r.ok) {
        fail(r);
        return;
      }
      toast(`좌석 ${r.ids.length}개를 만들었어요.`);
      setAddCount('1');
      onChanged();
    }, '좌석을 만들지 못했어요. 잠시 뒤 다시 해 주세요.');
  }

  /** [이 줄로 잇기]/[잇기 풀기] — 좌석 저장과 따로, 서버가 WORK 를 다시 읽어 그 거래처의 소프트웨어 줄인지 확인 */
  async function linkSeat(seat: SwSeat) {
    if (!canLink) return;
    const target = linkPick === '' ? null : Number(linkPick);
    if (target !== null && !Number.isInteger(target)) return;
    if (target === seat.worksAssetId) return;
    const name = seat.userName || '이 좌석';
    const line = target !== null ? lines.find((l) => l.assetId === target) : undefined;
    const msg =
      target === null
        ? `${name}의 WORK 줄 잇기를 풀까요?`
        : `${name}을(를) WORK ${line?.seq ? `순번 ${line.seq}` : '고른'} 줄에 이을까요?\n이은 줄로 갱신 안내·회수 확인이 나가요.`;
    if (!window.confirm(msg)) return;
    const actor = actorOrWarn();
    if (!actor) return;
    await run(async () => {
      const r = await linkSwSeatToWork(seat.id, target, seat.updatedAt, actor);
      if (!r.ok) {
        fail(r);
        onChanged(); // 그 사이 바뀌었을 수 있어 새로 읽음(다음 시도가 새 값으로)
        return;
      }
      toast(target === null ? 'WORK 줄 잇기를 풀었어요.' : r.worksSeq ? `WORK 순번 ${r.worksSeq} 줄에 이었어요.` : 'WORK 줄에 이었어요.');
      onChanged();
    }, 'WORK 줄에 잇지 못했어요. 잠시 뒤 다시 해 주세요.');
  }

  /** WORK 는 끝났는데 사용중인 좌석 → [회수로 바꾸기] */
  async function markReturned(seat: SwSeat) {
    const name = seat.userName || '이 좌석';
    if (!window.confirm(`${name}의 WORK 임대가 끝났어요.\n고객 쪽 계정을 회수했으면 좌석 상태를 '회수'로 바꿀까요?`)) return;
    const actor = actorOrWarn();
    if (!actor) return;
    await run(async () => {
      const r = await setSwSeatStatus(seat.id, '회수', seat.updatedAt, actor);
      if (!r.ok) {
        fail(r);
        onChanged();
        return;
      }
      toast(`${name} 좌석을 '회수'로 바꿨어요.`);
      onChanged();
    }, '상태를 바꾸지 못했어요. 잠시 뒤 다시 해 주세요.');
  }

  async function saveSeat(seat: SwSeat) {
    if (!seatForm || !contract) return;
    const actor = actorOrWarn();
    if (!actor) return;
    const input: SwSeatInput = {
      id: seat.id,
      contractId: contract.id,
      userName: seatForm.userName.trim(),
      dept: seatForm.dept.trim(),
      pcAssetCode: seatForm.pcAssetCode.trim().toUpperCase().replace(/\s+/g, ''),
      mfaNote: seatForm.mfaNote,
      installedOn: orNull(seatForm.installedOn),
      purchasedOn: orNull(seatForm.purchasedOn),
      renewsOn: orNull(seatForm.renewsOn),
      endsOn: orNull(seatForm.endsOn),
      status: seatForm.status,
      memo: seatForm.memo,
    };
    // 사용자 계정 — 칸으로 적었고 값이 바뀐 때만 씀(예전 글은 [칸에 나눠 적기]를 안 누르면 안 건드림)
    let accNext: string | null = null;
    if (seatForm.accSplit) {
      const problem = checkAccountParts(seatForm.acc);
      if (problem) {
        toast(problem);
        return;
      }
      const built = buildAccountValue(seatForm.acc);
      if (built !== seatForm.accBefore) accNext = built;
    }
    if (accNext === '' && !window.confirm(`${seat.userName || '이 좌석'}의 계정(아이디·비밀번호)을 지울까요? 되돌릴 수 없어요.`)) return;
    if (accNext && seatForm.accLegacy && !window.confirm('예전에 한 칸에 적은 계정 글이 지금 칸 내용으로 바뀌어요. 칸에 옮기지 않은 내용은 사라져요. 저장할까요?')) return;
    await run(async () => {
      const r = await saveSwSeat(input, actor);
      if (!r.ok) {
        fail(r);
        return;
      }
      if (accNext !== null) {
        let accErr = '';
        try {
          const r2 = await saveSecret({ seatId: seat.id }, 'account', accNext, actor);
          if (!r2.ok) accErr = r2.error;
        } catch {
          accErr = '잠시 뒤 다시 해 주세요.';
        }
        if (accErr) {
          // 좌석은 저장됨 — 창은 열어 두고 계정만 다시 저장할 수 있게
          toast(`좌석은 저장했지만 계정은 저장하지 못했어요. ${accErr}`);
          onChanged();
          return;
        }
      }
      toast('좌석을 저장했어요.');
      setSeatEditId(null);
      setSeatForm(null);
      onChanged();
    }, '좌석을 저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
  }

  async function removeSeat(seat: SwSeat) {
    const n = Object.values(seat.secrets).filter((v) => (v ?? '') !== '').length;
    const msg = n > 0
      ? `${seat.userName || '이 좌석'}을(를) 지울까요? 저장된 비밀 칸 ${n}개도 같이 지워져요. 되돌릴 수 없어요.`
      : `${seat.userName || '이 좌석'}을(를) 지울까요? 되돌릴 수 없어요.`;
    if (!window.confirm(msg)) return;
    const actor = actorOrWarn();
    if (!actor) return;
    await run(async () => {
      const r = await deleteSwSeat(seat.id, actor);
      if (r.ok) {
        toast('좌석을 지웠어요.');
        onChanged();
        return;
      }
      fail(r);
    }, '좌석을 지우지 못했어요. 잠시 뒤 다시 해 주세요.');
  }

  // ---------- 편집 칸(상품) ----------
  const contractForm = (
    <div className="ct-form">
      <div className="form-grid">
        <div className="form-field">
          <label>상품 이름 <span className="required">*</span></label>
          <input value={form.product} onChange={(e) => set('product', e.target.value)} placeholder="예: Microsoft 365 Apps" />
        </div>
        <div className="form-field">
          <label>매입처</label>
          <input value={form.supplier} onChange={(e) => set('supplier', e.target.value)} />
        </div>
        <div className="form-field">
          <label>라이선스 종류</label>
          <select value={form.licenseType} onChange={(e) => set('licenseType', e.target.value as LicenseType)}>
            {(Object.keys(LICENSE_LABEL) as LicenseType[]).map((k) => (
              <option key={k} value={k}>{LICENSE_LABEL[k]}</option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label>상태</label>
          <select value={form.status} onChange={(e) => set('status', e.target.value as SwContractInput['status'])}>
            {SW_CONTRACT_STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label>구독 단위</label>
          <select value={form.term} onChange={(e) => set('term', e.target.value as ContractForm['term'])}>
            {(Object.keys(TERM_LABEL) as (keyof typeof TERM_LABEL)[]).map((k) => (
              <option key={k} value={k}>{k === '' ? '없음' : TERM_LABEL[k]}</option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label>결제 주기</label>
          <select value={form.payCycle} onChange={(e) => set('payCycle', e.target.value as ContractForm['payCycle'])}>
            {(Object.keys(PAY_LABEL) as (keyof typeof PAY_LABEL)[]).map((k) => (
              <option key={k} value={k}>{k === '' ? '없음' : PAY_LABEL[k]}</option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label>수량 (비우면 좌석 수로 셈)</label>
          <input inputMode="numeric" value={form.quantity} onChange={(e) => set('quantity', e.target.value)} />
        </div>
        <div className="form-field">
          <label>시작일</label>
          <input type="date" value={form.startsOn} onChange={(e) => set('startsOn', e.target.value)} />
        </div>
        <div className="form-field">
          <label>다음 갱신일</label>
          <input type="date" value={form.renewsOn} onChange={(e) => set('renewsOn', e.target.value)} />
        </div>
        <div className="form-field">
          <label>만료일</label>
          <input type="date" value={form.endsOn} onChange={(e) => set('endsOn', e.target.value)} />
        </div>
        <div className="form-field">
          <label>비용 (적은 대로)</label>
          <input value={form.costNote} onChange={(e) => set('costNote', e.target.value)} />
        </div>
        <div className="form-field">
          <label>관리 콘솔 주소</label>
          <input value={form.adminPortal} onChange={(e) => set('adminPortal', e.target.value)} placeholder="예: admin.microsoft.com" />
        </div>
        <div className="form-field">
          <label>초기 세팅 업체</label>
          <input value={form.setupVendor} onChange={(e) => set('setupVendor', e.target.value)} />
        </div>
        <div className="form-field full">
          <label>메모</label>
          <textarea rows={2} value={form.memo} onChange={(e) => set('memo', e.target.value)} />
        </div>
      </div>
      <div className="ct-btnrow">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void saveContract()}>
          {busy ? '저장 중…' : isNew ? '상품 추가' : '저장'}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => {
            if (isNew) onCancelNew?.();
            else {
              setForm(formOf(contract));
              setEditing(false);
            }
          }}
        >
          취소
        </button>
      </div>
    </div>
  );

  if (contract === null) {
    return (
      <div className="ct-card ct-card-new">
        <div className="ct-card-title">＋ 새 계약 상품</div>
        {contractForm}
      </div>
    );
  }

  const c = contract;
  const rb = RENEWAL_BADGE[c.renewal];
  const qtyDiffers = c.quantity !== null && c.quantity !== seats.length;
  const statusCls = c.status === '사용중' ? 'badge-상품화완료' : c.status === '보류' ? 'badge-상품화준비중' : 'badge-미정';

  const editingSeat = seatEditId ? seats.find((s) => s.id === seatEditId) ?? null : null;

  // ── 상품 머리 한 줄: WORK 임대 n줄 · 좌석 k개(사용 a·미배정 b) · 이어짐 c · 계약 수량 q (설계 §2-2) ──
  const workLineIds = new Set<number>();
  let linkedSeats = 0;
  for (const s of seats) {
    const t = s.link?.tag;
    if ((t === 'linked' || t === 'shared' || t === 'work_ended') && s.worksAssetId !== null) workLineIds.add(s.worksAssetId);
    if (t === 'linked' || t === 'shared') linkedSeats += 1;
  }
  const inUseSeats = seats.filter((s) => s.status === '사용중').length;
  const unassignedSeats = seats.filter((s) => s.status === '미배정').length;
  const closedSeats = seats.length - inUseSeats - unassignedSeats;
  const seatPart = `좌석 ${seats.length}개(사용 ${inUseSeats} · 미배정 ${unassignedSeats}${closedSeats > 0 ? ` · 끝남 ${closedSeats}` : ''})`;
  const qtyPart = c.quantity !== null ? ` · 계약 수량 ${c.quantity}` : '';

  // ── 좌석 [수정] 창의 WORK 줄 고르기 ──
  const pickerLines = editingSeat
    ? sortLinePicker(lines, lineSeats, { id: editingSeat.id, worksAssetId: editingSeat.worksAssetId, pcAssetCode: editingSeat.pcAssetCode })
    : [];
  /** 지금 이어진 줄이 이 거래처 목록에 없음(다른 거래처 줄·사라진 줄) — 고르기 목록 맨 위에 따로 보여 줌 */
  const currentOutside =
    editingSeat !== null && editingSeat.worksAssetId !== null && !lines.some((l) => l.assetId === editingSeat.worksAssetId);
  const currentId = editingSeat?.worksAssetId ?? null;
  const pickId = linkPick === '' ? null : Number(linkPick);
  const linkUnchanged = pickId === currentId;
  const linkBtnLabel = linkUnchanged ? (currentId === null ? '잇지 않음' : '지금 이어진 줄') : pickId === null ? '잇기 풀기' : '이 줄로 잇기';
  const nowLink = editingSeat?.link;
  const nowLinkText =
    currentId === null
      ? '지금 이어진 WORK 줄 없음'
      : `지금: ${nowLink?.seq ? `순번 ${nowLink.seq}` : 'WORK 줄'}${nowLink && nowLink.tag !== 'closed' && SEAT_LINK_LABEL[nowLink.tag].label ? ` · ${SEAT_LINK_LABEL[nowLink.tag].label}` : ''}`;
  /** [WORK 종료일로 채우기] — 갱신일이 비었고 이어진 줄(다른 거래처 줄 말고)에 종료일이 있을 때만 */
  const fillEnd =
    seatForm && !seatForm.renewsOn && nowLink && nowLink.tag !== 'other_client' ? ymdOf(nowLink.endDate || '') : '';

  return (
    <div className="ct-card">
      <div className="ct-card-head">
        <div className="ct-card-title">{c.product}</div>
        <span className={`badge ${statusCls}`}>{c.status}</span>
        <span className={`badge ${rb.cls}`}>
          {rb.label}
          {c.nextDate ? ` · ${c.nextDate}` : ''}
        </span>
        <span className="ct-muted">
          {LICENSE_LABEL[c.licenseType]}
          {c.supplier ? ` · ${c.supplier}` : ''}
        </span>
      </div>
      {compared ? (
        <div className="sws-contract-sum">
          WORK 임대 {workLineIds.size}줄 · {seatPart} · 이어짐 {linkedSeats}
          {qtyPart}
        </div>
      ) : (
        <div className="sws-contract-sum muted">
          {seatPart}
          {qtyPart} · WORK 를 못 읽어 이어진 줄은 셀 수 없어요
        </div>
      )}

      {editing ? (
        contractForm
      ) : (
        <>
          <dl className="ct-kv">
            <div><dt>수량 / 좌석</dt><dd>{c.quantity ?? '-'}{qtyDiffers ? <span className="ct-warn"> (좌석 {seats.length}개와 달라요)</span> : ` / 좌석 ${seats.length}개`}</dd></div>
            <div><dt>구독 · 결제</dt><dd>{TERM_LABEL[c.term]} · {PAY_LABEL[c.payCycle]}</dd></div>
            <div><dt>시작일</dt><dd>{c.startsOn ?? '-'}</dd></div>
            <div><dt>다음 갱신일</dt><dd>{c.renewsOn ?? '-'}</dd></div>
            <div><dt>만료일</dt><dd>{c.endsOn ?? '-'}</dd></div>
            <div><dt>비용</dt><dd>{c.costNote || '-'}</dd></div>
            <div><dt>관리 콘솔</dt><dd>{c.adminPortal || '-'}</dd></div>
            <div><dt>초기 세팅 업체</dt><dd>{c.setupVendor || '-'}</dd></div>
            {c.licenseTypeRaw && <div><dt>시트 원문 유형</dt><dd>{c.licenseTypeRaw}</dd></div>}
            {c.memo && <div className="ct-kv-wide"><dt>메모</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{c.memo}</dd></div>}
          </dl>
          <div className="ct-btnrow">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { setForm(formOf(c)); setEditing(true); }}>
              수정
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void renew()}>
              갱신 처리
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setMoving((m) => !m)}>
              다른 거래처로 옮기기
            </button>
            <button type="button" className="btn btn-ghost ct-danger" disabled={busy} onClick={() => void removeContract()}>
              이 상품 지우기
            </button>
          </div>
          {moving && (
            <div className="ct-inline-form">
              <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label="옮길 거래처">
                <option value="">옮길 거래처를 고르세요</option>
                {clients
                  .filter((x) => x.key !== clientKey)
                  .map((x) => (
                    <option key={x.key} value={x.key}>{x.name}</option>
                  ))}
              </select>
              <button type="button" className="btn btn-primary" disabled={busy || !moveTo} onClick={() => void move()}>
                옮기기
              </button>
            </div>
          )}
        </>
      )}

      {/* 마스터 계정(아이디·비밀번호·관리하는 사람) — 2026-12-31, 비밀 칸 'account' */}
      <AccountBox owner={{ contractId: c.id }} value={c.secrets.account} onChanged={() => onChanged()} />

      {/* 그 밖의 계약 단위 비밀 칸(라이선스 키·관리자 계정·결제 카드 등) */}
      <div className="ct-section-title">
        <span>🔑 그 밖의 비밀 칸 (라이선스 키·결제 카드 등)</span>
      </div>
      <SecretFields owner={{ contractId: c.id }} secrets={c.secrets} exclude={['account']} onChanged={() => onChanged()} />

      <div className="ct-section-title">
        <span>사용자(좌석) {seats.length}개</span>
        {seats.length > 1 && (
          <button
            type="button"
            className="btn btn-ghost ct-small"
            onClick={() => setPicked(seats.every((s) => picked.has(s.id)) ? new Set() : new Set(seats.map((s) => s.id)))}
          >
            {seats.every((s) => picked.has(s.id)) ? '선택 풀기' : '전체 선택'}
          </button>
        )}
        {picked.size > 0 && (
          <button type="button" className="btn btn-ghost ct-danger" disabled={busy} onClick={() => void removeSelectedSeats()}>
            선택한 좌석 {picked.size}개 지우기
          </button>
        )}
      </div>
      <table className="m-cards ct-seat-table">
        <thead>
          <tr>
            <th data-m="check" data-label="선택">
              <input
                type="checkbox"
                aria-label="좌석 전체 선택"
                checked={seats.length > 0 && seats.every((s) => picked.has(s.id))}
                disabled={seats.length === 0}
                onChange={(e) => setPicked(e.target.checked ? new Set(seats.map((s) => s.id)) : new Set())}
              />
            </th>
            <th data-m="title" data-label="사용자">사용자</th>
            <th data-m="badge" data-label="상태">상태</th>
            <th data-m="inline" data-label="부서">부서</th>
            <th data-m="full" data-label="계정">계정 (아이디 · 비밀번호)</th>
            <th data-m="inline" data-label="PC">PC 자산번호</th>
            <th data-m="sub" data-label="날짜">날짜</th>
            <th data-m="full" data-label="WORK">WORK 순번</th>
            <th data-m="full" data-label="2차인증">2차인증 메모</th>
            <th data-m="full" data-label="비밀 칸">비밀 칸</th>
            <th data-m="actions"></th>
          </tr>
        </thead>
        <tbody>
          {seats.map((s) => (
            <tr key={s.id}>
              <td>
                <input
                  type="checkbox"
                  aria-label={`${s.userName || '사용자 없음'} 선택`}
                  checked={picked.has(s.id)}
                  onChange={(e) =>
                    setPicked((p) => {
                      const next = new Set(p);
                      if (e.target.checked) next.add(s.id);
                      else next.delete(s.id);
                      return next;
                    })
                  }
                />
              </td>
              <td>{s.userName || '(사용자 없음)'}</td>
              <td>
                <span className={`badge ${s.status === '사용중' ? 'badge-상품화완료' : s.status === '미배정' ? 'badge-상품화준비중' : 'badge-미정'}`}>{s.status}</span>
              </td>
              <td>{s.dept || '-'}</td>
              <td>
                <AccountView value={s.secrets.account} compact />
              </td>
              <td>
                {s.pcAssetCode ? (
                  <a className="asset-id" href={`/?asset=${encodeURIComponent(s.pcAssetCode)}`} target="_blank" rel="noreferrer">
                    {s.pcAssetCode}
                  </a>
                ) : (
                  '-'
                )}
              </td>
              <td className="ct-dates">
                {[s.installedOn && `설치 ${s.installedOn}`, s.purchasedOn && `구매 ${s.purchasedOn}`, s.renewsOn && `갱신 ${s.renewsOn}`, s.endsOn && `만료 ${s.endsOn}`]
                  .filter(Boolean)
                  .join(' · ') || '-'}
              </td>
              <td>
                <div className="sws-seq-cell">
                  <SeatLinkChip seat={s} />
                  {s.link?.tag === 'work_ended' && (
                    <button type="button" className="btn btn-ghost ct-small ct-danger sws-pc-only" disabled={busy} onClick={() => void markReturned(s)}>
                      회수로 바꾸기
                    </button>
                  )}
                </div>
              </td>
              <td style={{ whiteSpace: 'pre-wrap' }}>{s.mfaNote || '-'}</td>
              <td>
                <SecretFields owner={{ seatId: s.id }} secrets={s.secrets} exclude={['account']} onChanged={() => onChanged()} />
              </td>
              <td>
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn btn-ghost ct-small ct-edit"
                    disabled={busy}
                    onClick={() => {
                      setSeatEditId(s.id);
                      setSeatForm(seatFormOf(s));
                      setLinkPick(s.worksAssetId === null ? '' : String(s.worksAssetId));
                    }}
                  >
                    ✏️ 수정
                  </button>
                  <button type="button" className="btn btn-ghost ct-small ct-danger" disabled={busy} onClick={() => void removeSeat(s)}>
                    삭제
                  </button>
                </div>
              </td>
            </tr>
          ))}
          {seats.length === 0 && (
            <tr>
              <td colSpan={11} className="empty-state">
                <div>👤</div>아직 사용자(좌석)가 없어요. 아래에서 좌석을 추가해 주세요.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {editingSeat && seatForm && (
        <div className="ct-card ct-card-edit">
          <div className="ct-card-title">좌석 수정 · {editingSeat.userName || '(사용자 없음)'}</div>
          <div className="form-grid">
            <div className="form-field">
              <label>사용자</label>
              <input value={seatForm.userName} onChange={(e) => setSeat('userName', e.target.value)} />
            </div>
            <div className="form-field">
              <label>부서</label>
              <input value={seatForm.dept} onChange={(e) => setSeat('dept', e.target.value)} />
            </div>
            <div className="form-field full acc-seat-field">
              <label>사용자 계정 (이 사용자가 쓰는 아이디 · 비밀번호)</label>
              {seatForm.accLegacy && !seatForm.accSplit ? (
                <>
                  <LegacyNote raw={seatForm.accLegacy} where="좌석 메모" />
                  <div>
                    <button
                      type="button"
                      className="btn btn-ghost ct-small"
                      onClick={() => setSeatForm((f) => (f ? { ...f, accSplit: true } : f))}
                    >
                      칸에 나눠 적기
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {seatForm.accLegacy && <LegacyNote raw={seatForm.accLegacy} where="좌석 메모" />}
                  <AccountInputs
                    parts={seatForm.acc}
                    onChange={(acc) => setSeatForm((f) => (f ? { ...f, acc } : f))}
                    withHolder={false}
                    disabled={busy}
                    idPrefix={`acc-seat-${editingSeat.id}`}
                  />
                </>
              )}
            </div>
            <div className="form-field">
              <label>설치 PC 자산번호</label>
              <input value={seatForm.pcAssetCode} onChange={(e) => setSeat('pcAssetCode', e.target.value)} autoCapitalize="characters" />
            </div>
            <div className="form-field">
              <label>상태</label>
              <select value={seatForm.status} onChange={(e) => setSeat('status', e.target.value as SwSeatInput['status'])}>
                {SW_SEAT_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="form-field full">
              <label>2차인증 메모 (가려지지 않는 칸이에요)</label>
              <textarea rows={2} value={seatForm.mfaNote} onChange={(e) => setSeat('mfaNote', e.target.value)} />
            </div>
            <div className="form-field">
              <label>설치일</label>
              <input type="date" value={seatForm.installedOn} onChange={(e) => setSeat('installedOn', e.target.value)} />
            </div>
            <div className="form-field">
              <label>구매일</label>
              <input type="date" value={seatForm.purchasedOn} onChange={(e) => setSeat('purchasedOn', e.target.value)} />
            </div>
            <div className="form-field">
              <label>다음 갱신일</label>
              <input type="date" value={seatForm.renewsOn} onChange={(e) => setSeat('renewsOn', e.target.value)} />
              {fillEnd && (
                <button type="button" className="btn btn-ghost ct-small sws-fill" onClick={() => setSeat('renewsOn', fillEnd)}>
                  WORK 종료일로 채우기 ({fillEnd})
                </button>
              )}
            </div>
            <div className="form-field">
              <label>만료일</label>
              <input type="date" value={seatForm.endsOn} onChange={(e) => setSeat('endsOn', e.target.value)} />
            </div>
            <div className="form-field full">
              <label htmlFor={`sws-link-${editingSeat.id}`}>WORK 줄 (이 좌석이 쓰는 임대 순번)</label>
              <div className="sws-link-row sws-pc-only">
                <select
                  id={`sws-link-${editingSeat.id}`}
                  value={linkPick}
                  disabled={!canLink || busy}
                  onChange={(e) => setLinkPick(e.target.value)}
                >
                  <option value="">(잇지 않음)</option>
                  {currentOutside && currentId !== null && (
                    <option value={String(currentId)}>
                      {`지금: ${nowLink?.seq ? `순번 ${nowLink.seq}` : 'WORK 줄'} — ${nowLink ? SEAT_LINK_LABEL[nowLink.tag].label || '이어짐' : '이 거래처 줄이 아님'}`}
                    </option>
                  )}
                  {pickerLines.map((l) => (
                    <option key={l.assetId} value={String(l.assetId)}>
                      {lineOptionText(l, lineSeats[String(l.assetId)], editingSeat.id)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={`btn ${linkUnchanged ? 'btn-ghost' : 'btn-primary'}`}
                  disabled={!canLink || busy || linkUnchanged}
                  onClick={() => void linkSeat(editingSeat)}
                >
                  {linkBtnLabel}
                </button>
              </div>
              <div className="sws-link-now">{nowLinkText}</div>
              {canLink ? (
                <div className="ct-muted sws-pc-only">잇기는 [좌석 저장]과 따로 바로 저장돼요. 안 이은 줄이 위에 있어요.</div>
              ) : (
                <div className="ct-muted sws-pc-only">WORK 를 실시간으로 읽을 때만 이을 수 있어요.</div>
              )}
              <div className="ct-muted sws-mobile-only">WORK 줄 잇기는 PC 에서 해 주세요.</div>
            </div>
            <div className="form-field full">
              <label>메모</label>
              <textarea rows={2} value={seatForm.memo} onChange={(e) => setSeat('memo', e.target.value)} />
            </div>
          </div>
          <div className="ct-btnrow">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void saveSeat(editingSeat)}>
              {busy ? '저장 중…' : '좌석 저장'}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => {
                setSeatEditId(null);
                setSeatForm(null);
              }}
            >
              취소
            </button>
          </div>
        </div>
      )}

      <div className="ct-inline-form">
        <input
          inputMode="numeric"
          value={addCount}
          onChange={(e) => setAddCount(e.target.value)}
          aria-label="추가할 좌석 수"
          className="ct-count-input"
        />
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void addSeats()}>
          좌석 {Number(addCount) > 0 ? Number(addCount) : 'n'}개 추가
        </button>
        <span className="ct-muted">한 번에 200개까지</span>
      </div>
    </div>
  );
}
