'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { saveOpsReportLines } from '@/app/ops-report/actions';
import { areaLabelOf } from '@/lib/opsReport/aggregate';
import { isBlank } from '@/lib/opsReport/blank';
import { assetNoKey, HOW_LABEL, makerModel, minText, NEED_ACTION, NEED_ASSET, NO_TIME, OPS_HOWS, OPS_RESULTS, supportText, supportTime } from '@/lib/opsReport/detail';
import {
  ADD_FIELDS,
  applyFixes,
  canFix,
  fieldLabel,
  fieldText,
  fillArea,
  finalOf,
  GAP_LABEL,
  hasGap,
  LINE_FIELDS,
  LINE_KIND_LABEL,
  LINE_STATE_LABEL,
  lineCheck,
  lineName,
  lineProblem,
  lineUnit,
  twinOf,
  type OpsGap,
  type OpsLine,
} from '@/lib/opsReport/lines';
import { periodLabel } from '@/lib/opsReport/period';
import { assetText } from '@/lib/opsReport/sections';
import {
  OPS_AREAS,
  OPS_LINE_ACT_MAX,
  OPS_LINE_CODE_MAX,
  OPS_LINE_ITEM_MAX,
  OPS_LINE_MODEL_MAX,
  OPS_LINE_PLACE_MAX,
  OPS_LINE_SN_MAX,
  OPS_LINE_TEXT_MAX,
  OPS_REASON_MAX,
  type OpsAuto,
  type OpsFixOp,
  type OpsLineField,
  type OpsLineKind,
  type OpsLineVals,
  type OpsManual,
  type OpsReportRecord,
  type OpsTicketLine,
  type OpsWriteResult,
} from '@/lib/opsReport/types';
import OpsChangeList, { ChangesButton } from './OpsChangeList';
import OpsDrawer, { kstWhen, NameField, reachFail, type DrawerMsg } from './OpsDrawer';

/**
 * 상세 이력 보정 창 — 자동으로 취합한 줄(ITAS 접수 · 임대리스트 자산)에 추가·수정·제외·복원. 규칙 = lib/opsReport/lines.ts(서버가 같은 함수로 저장). **내부 화면에만**(인쇄 페이지에는 없음).
 * - 기술지원은 자산번호·장비명·장애 증상·실제 조치 내용·지원 방식·지원시간·처리 결과를 고침. 사내 이야기가 섞여 저절로 안 실은 처리내용(held)은 여기서만 보이고, 담당자가 고쳐 적어야 나감.
 * - 고친 것은 모았다가 [저장] 한 번에(하나라도 잘못이면 아무것도 저장 안 됨). 저장 전에도 위 비교 칸에 보정 뒤 숫자가 미리 나옴.
 * - ITAS·임대리스트 원본은 안 바뀜. 자동 집계를 다시 해도 보정은 남고, 원본이 바뀐 줄은 '확인 필요'로 떠서 [내 보정 유지]·[원본 따르기]를 골라야 확정할 수 있음.
 * - 빈 양식 보고서(auto.blank — 2026-12-24): 자동 줄이 없어 담당자가 부록 1·2 를 한 줄씩 적음([+ 행 추가]·[수정]·[삭제]). 사유는 선택(비우면 서버가 '빈 양식 직접 입력'),
 *   기술지원에는 '지점' 칸, 관리 자산은 '현재 등록 자산'부터. 다시 취합 단추 없음.
 */

export type LinesTab = 'ticket' | 'asset';
const TAB_KINDS: Record<LinesTab, readonly OpsLineKind[]> = { ticket: ['ticket'], asset: ['new', 'out', 'now'] };
const TAB_LABEL: Record<LinesTab, string> = { ticket: '기술지원', asset: '관리 자산' };

type Form = Record<OpsLineField, string>;
type Pending =
  | { op: 'add'; kind: OpsLineKind; form: Form; why: string; twin: boolean; also: boolean }
  | { op: 'edit'; kind: OpsLineKind; form: Form; why: string }
  | { op: 'drop' | 'restore' | 'keep'; kind: OpsLineKind; why: string };

const numText = (n: number | null | undefined): string => (typeof n === 'number' ? String(n) : '');
const formOf = (v: Partial<OpsLineVals>): Form => ({
  date: v.date ?? '',
  code: v.code ?? '',
  item: v.item ?? '',
  maker: v.maker ?? '',
  model: v.model ?? '',
  text: v.text ?? '',
  act: v.act ?? '',
  how: v.how ?? '',
  remote: numText(v.remote),
  visit: numText(v.visit),
  work: '',
  res: v.res ?? '',
  outcome: '',
  area: v.area ?? '',
  sn: v.sn ?? '',
  place: v.place ?? '',
  state: v.state ?? '',
  branch: v.branch ?? '',
  qty: numText(v.qty),
});
/** 적은 글자 → 값(숫자 칸에 숫자가 아닌 것을 적으면 NaN — 서버도 거절). 비운 지원시간은 null = 미기록(0분이 아님) */
function valsOf(f: Form, kind: OpsLineKind): Partial<OpsLineVals> {
  const num = (s: string, unit: RegExp): number => {
    const q = s.replace(/[,\s]/g, '').replace(unit, '');
    return /^\d{1,6}$/.test(q) ? Number(q) : NaN;
  };
  const min = (s: string): number | null => (s.trim() ? num(s, /분$/) : null);
  return {
    date: f.date,
    code: f.code.trim(),
    item: f.item.trim(),
    maker: f.maker.trim(),
    model: f.model.trim(),
    text: f.text.trim(),
    qty: num(f.qty, /[건대]$/),
    ...(kind === 'ticket'
      ? { act: f.act.trim(), how: f.how as OpsLineVals['how'], remote: min(f.remote), visit: min(f.visit), branch: f.branch.trim(), ...(f.res ? { res: f.res } : {}), ...(f.area ? { area: f.area as OpsLineVals['area'] } : {}) }
      : { sn: f.sn.trim(), place: f.place.trim(), state: f.state.trim() }),
  };
}
/** 숫자로 못 읽은 칸은 빼서 lineProblem 이 '못 쓰는 값'으로 보게 */
const noNaN = (v: Partial<OpsLineVals>): Partial<OpsLineVals> => Object.fromEntries(Object.entries(v).filter(([, x]) => !Number.isNaN(x))) as Partial<OpsLineVals>;
const deviceOf = (v: OpsLineVals): string => [v.item, makerModel(v.maker ?? '', v.model)].filter(Boolean).join(' · ');
/** ITAS 상세 주소(접수 번호가 아닌 이름표면 null — CS 에서 바로 읽어 ITAS 에 아직 없는 접수) */
const itasHref = (id: string): string | null => (/^[0-9a-f]{32}$/.test(id) ? `/itas/${id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')}` : null);
const BY_LABEL: Record<NonNullable<OpsTicketLine['by']>, string> = { no: '접수의 자산번호로 찾음', sn: '기기 S/N 으로 찾음', seq: '임대 순번과 모델로 찾음' };
/** 한 번에 그리는 줄 수(자산이 수백 대인 업체) */
const ROWS_STEP = 100;
const touchedOf = (f: Form, was: OpsLine | undefined): OpsLineField[] => LINE_FIELDS.filter((k) => f[k] !== formOf(was?.vals ?? {})[k]);
const newId = (): string => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const fieldId = (id: string, f: string): string => `opr-ln-${id}-${f}`;
/** 보정 하나를 서버로 보낼 꼴로 — 수정은 바꾼 칸만(was = 고치기 전 줄), '현재 등록 자산에도 더함'이면 줄 둘 */
function opsOf(id: string, p: Pending, was: OpsLine | undefined): OpsFixOp[] {
  if (p.op === 'edit') {
    const all = valsOf(p.form, p.kind);
    return [{ op: 'edit', id, vals: Object.fromEntries(touchedOf(p.form, was).map((k) => [k, all[k]])) as Partial<OpsLineVals>, why: p.why }];
  }
  if (p.op !== 'add') return [{ op: p.op, id, why: p.why }];
  const one = { op: 'add' as const, id, kind: p.kind, vals: valsOf(p.form, p.kind), why: p.why, twin: p.twin };
  // 같은 품목이 임대리스트에 이미 있어도 '대장에 없는 자산을 더하는 것'이라 확인을 다시 묻지 않음
  return p.kind === 'new' && p.also ? [one, { ...one, id: `${id}b`, kind: 'now', twin: true }] : [one];
}

type Props = {
  report: OpsReportRecord | null;
  company: string;
  period: string;
  /** 자동 취합 사본 그대로(보정 전) */
  auto: OpsAuto;
  tab: LinesTab;
  by: string;
  onBy: (v: string) => void;
  prepare: () => Promise<OpsWriteResult>;
  /** 자동 집계 다시 하기(저장된 보고서만) */
  onRefresh: () => Promise<OpsWriteResult>;
  onClose: () => void;
  onChanged: (r: OpsReportRecord) => void;
};

export default function OpsLinesDrawer({ report, company, period, auto, tab: firstTab, by, onBy, prepare, onRefresh, onClose, onChanged }: Props) {
  const [tab, setTab] = useState<LinesTab>(firstTab);
  const [ops, setOps] = useState<Record<string, Pending>>({});
  const [show, setShow] = useState<'all' | 'fixed' | 'issue' | OpsGap>('all');
  const [limit, setLimit] = useState(ROWS_STEP);
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState<'' | 'save' | 'refresh'>('');
  const [msg, setMsg] = useState<DrawerMsg>(null);
  const [tried, setTried] = useState(false);
  const [needName, setNeedName] = useState(0);
  /** 방금 연 칸으로 옮길 곳 */
  const goTo = useRef('');

  const manual: OpsManual = useMemo(() => report?.manual ?? {}, [report]);
  const readOnly = report?.status === 'final';
  const ready = canFix(auto);
  /** 빈 양식 — 줄을 손으로 적음(사유 선택) */
  const blank = isBlank(auto);
  const saved = useMemo(() => finalOf(auto, manual), [auto, manual]);
  const keys = Object.keys(ops);
  const dirty = keys.length > 0;
  const rawOf = useMemo(() => new Map(auto.tickets.map((t) => [t.id ?? '', t])), [auto]);
  /** 이 업체의 자산번호 → 기기(고르면 장비명을 채움) */
  const codes = useMemo(() => new Map((auto.assetRows ?? []).filter((r) => r[1] && r[0][0] !== 'z').map((r) => [assetNoKey(r[1]), { no: r[1], item: r[2], maker: r[3], model: r[4] }])), [auto]);
  const whys = [...new Set([...(manual.fixes ?? []).map((f) => f.why), ...Object.values(ops).map((p) => p.why.trim())])].filter((w) => Array.from(w).length >= 2).slice(-20);

  useEffect(() => {
    if (!goTo.current) return;
    document.getElementById(goTo.current)?.focus();
    goTo.current = '';
  }, [ops]);

  const lineOf = (id: string): OpsLine | undefined => saved.lines.find((x) => x.id === id);
  /** 저장을 막는 까닭과 갈 칸(없으면 null) */
  const problemOf = (id: string): { field: string; text: string } | null => {
    const p = ops[id];
    if (!p || p.op === 'restore' || p.op === 'keep') return null;
    if ('form' in p) {
      const vals = noNaN(valsOf(p.form, p.kind));
      const touched = p.op === 'add' ? [...ADD_FIELDS, 'remote' as const, 'visit' as const].filter((k) => p.kind === 'ticket' || (k !== 'remote' && k !== 'visit')) : touchedOf(p.form, lineOf(id));
      const bad = lineProblem(p.kind, vals, touched, auto, p.op === 'add');
      if (bad) return bad;
      if (p.op === 'edit' && !touched.length) return { field: p.kind === 'ticket' ? 'text' : 'code', text: '바꾼 값이 없어요 — 값을 고치거나 [취소]를 눌러 주세요' };
    }
    return !blank && Array.from(p.why.trim()).length < 2 ? { field: 'why', text: `${p.op === 'add' ? '추가' : p.op === 'drop' ? '제외' : '수정'} 사유를 2자 이상 적어 주세요` } : null;
  };

  /** 다 적은 보정만 넣어 본 숫자(화면 미리 보기) */
  const preview = useMemo(() => {
    const list = Object.entries(ops).flatMap(([id, p]) => opsOf(id, p, saved.lines.find((x) => x.id === id)).map((o): OpsFixOp => ({ ...o, ...(o.op === 'add' ? { twin: true } : {}), why: o.why.trim().length < 2 ? '미리 봄' : o.why })));
    let m = manual;
    for (const o of list) {
      const r = applyFixes(auto, m, [o], '', auto.computedAt);
      if (r.ok) m = r.manual;
    }
    return m === manual ? saved : finalOf(auto, m);
  }, [ops, auto, manual, saved]);

  const put = (id: string, p: Pending | null) => {
    setMsg(null);
    setOps((cur) => {
      const next = { ...cur };
      if (p) next[id] = p;
      else delete next[id];
      return next;
    });
  };
  const start = (x: OpsLine, op: 'edit' | 'drop' | 'restore' | 'keep') => {
    goTo.current = fieldId(x.id, op === 'edit' ? 'code' : 'why');
    put(x.id, op === 'edit' ? { op, kind: x.kind, form: formOf(x.vals), why: '' } : { op, kind: x.kind, why: '' });
  };
  const add = () => {
    const id = newId();
    const last = auto.to < new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10) ? auto.to : '';
    goTo.current = fieldId(id, 'date');
    // 빈 양식의 관리 자산은 '현재 등록 자산'부터(부록 2 목록) — 관리 상태는 비워 둠(임대 장비가 아닐 수 있음)
    const kind: OpsLineKind = tab === 'ticket' ? 'ticket' : blank ? 'now' : 'new';
    put(id, { op: 'add', kind, form: { ...formOf({ qty: 1, res: tab === 'ticket' ? '완료' : '', state: tab === 'ticket' || blank ? '' : '임대 중' }), date: kind === 'now' ? '' : last }, why: '', twin: false, also: false });
  };

  const close = () => {
    if (dirty && !window.confirm('고친 내용을 저장하지 않고 닫을까요?')) return;
    onClose();
  };

  const save = async () => {
    if (!dirty) {
      setMsg({ kind: 'err', text: blank ? '바꾼 것이 없어요 — [+ 행 추가]나 줄의 [수정]·[삭제]를 먼저 눌러 주세요' : '바꾼 것이 없어요 — 줄의 [수정]·[제외]나 [+ 누락된 이력 추가]를 먼저 눌러 주세요' });
      return;
    }
    const bad = keys.find((id) => problemOf(id));
    if (bad) {
      const p = problemOf(bad)!;
      const t: LinesTab = ops[bad].kind === 'ticket' ? 'ticket' : 'asset';
      setTried(true);
      setTab(t);
      setShow('all');
      setFind('');
      setMsg({ kind: 'err', text: p.text });
      window.setTimeout(() => {
        const el = document.getElementById(fieldId(bad, p.field));
        el?.scrollIntoView({ block: 'center' });
        el?.focus();
      }, 0);
      return;
    }
    const n = { add: 0, edit: 0, drop: 0, restore: 0, keep: 0 };
    for (const p of Object.values(ops)) n[p.op] += 1;
    setBusy('save');
    setMsg(null);
    try {
      const first = await prepare();
      const r = first.ok
        ? await saveOpsReportLines({ id: first.report.id, rev: first.report.rev, seenAt: report ? auto.computedAt : (first.report.auto?.computedAt ?? ''), ops: keys.flatMap((id) => opsOf(id, ops[id], lineOf(id))), by })
        : first;
      if (r.ok) {
        onChanged(r.report);
        setOps({});
        setTried(false);
        const same = first.ok && r.report.rev === first.report.rev;
        const did = [n.add ? `추가 ${n.add}` : '', n.edit ? `수정 ${n.edit}` : '', n.drop ? `제외 ${n.drop}` : '', n.restore ? `복원 ${n.restore}` : '', n.keep ? `원본 변경 확인 ${n.keep}` : ''].filter(Boolean).join(' · ');
        setMsg({ kind: 'ok', text: same ? '이미 저장된 내용과 같아요' : `저장했어요 — ${blank ? did.replace('복원', '삭제') : did}. 요약 카드와 상세 ${blank ? '내역' : '이력'}에 반영됐어요` });
        return;
      }
      if (r.report) onChanged(r.report);
      setMsg({ kind: 'err', text: r.error });
      if (r.code === 'no_name') setNeedName((x) => x + 1);
    } catch (err) {
      setMsg({ kind: 'err', text: reachFail(err, '적은 내용은 그대로 있어요') });
    } finally {
      setBusy('');
    }
  };

  const refresh = async () => {
    setBusy('refresh');
    setMsg(null);
    try {
      const r = await onRefresh();
      if (!r.ok) {
        setMsg({ kind: 'err', text: r.error });
        return;
      }
      const left = r.report.auto ? finalOf(r.report.auto, r.report.manual).issues : 0;
      setMsg({ kind: left ? 'err' : 'ok', text: `자동 취합을 다시 했어요 — 보정은 그대로예요${left ? `. 원본이 바뀐 이력 ${left}건을 확인해 주세요` : ''}` });
      if (left) setShow('issue');
    } catch (err) {
      setMsg({ kind: 'err', text: reachFail(err, '보정은 그대로 있어요') });
    } finally {
      setBusy('');
    }
  };

  const mine = saved.lines.filter((x) => TAB_KINDS[tab].includes(x.kind));
  const word = find.trim().toLowerCase();
  const rows = mine.filter(
    (x) =>
      ops[x.id] ||
      ((show === 'all' || (show === 'issue' ? x.issue : show === 'fixed' ? x.state !== 'auto' || x.issue : hasGap(x, show))) &&
        (!word || [x.vals.date, x.vals.code, x.vals.item, x.vals.maker, x.vals.model, x.vals.text, x.vals.act, x.vals.sn, x.vals.place, x.result].join(' ').toLowerCase().includes(word))),
  );
  const seen = rows.filter((x, i) => i < limit || ops[x.id]);
  const adds = keys.filter((id) => ops[id].op === 'add' && TAB_KINDS[tab].includes(ops[id].kind));
  const issuesOf = (t: LinesTab): number => saved.lines.filter((x) => TAB_KINDS[t].includes(x.kind) && x.issue).length;
  const n = (s: OpsLine['state']): number => preview.lines.filter((x) => TAB_KINDS[tab].includes(x.kind) && x.state === s).length;
  const isBusy = busy !== '';
  /** 손으로 적은 네 칸이 상세 합계 대신 나가는 갈래 */
  const hand = tab === 'asset' ? ([['now', 'assetTotal'], ['new', 'assetNew'], ['out', 'assetOut']] as const).filter(([, k]) => typeof manual[k] === 'number') : [];

  // ───────── 적는 칸 ─────────
  const formView = (id: string, p: Pending, x?: OpsLine) => {
    const p0 = problemOf(id);
    const no = p0 && (tried || ('form' in p && (p0.field === 'qty' || p0.field === 'remote' || p0.field === 'visit') && p.form[p0.field].trim() !== '')) ? p0 : null;
    const inv = (f: string) => no?.field === f || undefined;
    const whyWord = blank ? '메모(선택)' : p.op === 'add' ? '추가 사유' : p.op === 'drop' ? '제외 사유' : p.op === 'edit' ? '수정 사유' : '메모(선택)';
    const setForm = (f: OpsLineField, v: string) => ('form' in p ? put(id, { ...p, form: { ...p.form, [f]: v } }) : undefined);
    const inp = (f: OpsLineField, label: string, max: number, cls = '', ph = '') =>
      'form' in p ? (
        <label className={`opr-field ${cls}`}>
          <span>{label}</span>
          <input className="opr-input" id={fieldId(id, f)} aria-label={label} aria-invalid={inv(f)} disabled={isBusy} maxLength={max} placeholder={ph} inputMode={f === 'qty' || f === 'remote' || f === 'visit' ? 'numeric' : undefined} value={p.form[f]} onChange={(e) => setForm(f, e.target.value)} />
        </label>
      ) : null;
    const area = (f: 'text' | 'act', label: string, max: number, ph: string) =>
      'form' in p ? (
        <label className="opr-field w">
          <span>{label}</span>
          <textarea className="opr-textarea" rows={2} id={fieldId(id, f)} aria-label={label} aria-invalid={inv(f)} disabled={isBusy} maxLength={max} placeholder={ph} value={p.form[f]} onChange={(e) => setForm(f, e.target.value)} />
        </label>
      ) : null;
    /** 자산번호를 고르면(이 업체 임대리스트에 있는 번호) 장비명 칸을 그 자산 것으로 채움. 이어 쳐서 다른 번호가 되면 채웠던 것을 되돌림(A0005 → A00051) */
    const setCode = (v: string) => {
      if (!('form' in p)) return;
      const f = p.form;
      const hit = p.kind === 'ticket' ? codes.get(assetNoKey(v)) : undefined;
      const old = p.kind === 'ticket' ? codes.get(assetNoKey(f.code)) : undefined;
      const back = !hit && old && f.item === old.item && f.maker === old.maker && f.model === old.model ? { item: x?.vals.item ?? '', maker: x?.vals.maker ?? '', model: x?.vals.model ?? '' } : {};
      put(id, { ...p, form: { ...f, code: hit ? hit.no : v, ...(hit ? { item: hit.item, maker: hit.maker, model: hit.model } : back) } });
    };
    /** 방식을 바꾸면 안 맞는 시간은 비움. 원격을 고르면 ITAS 에 적힌 작업 시간을 넣어 줌(방문은 이동 시간이 섞일 수 있어 안 넣음) */
    const setHow = (how: string) => {
      if (!('form' in p)) return;
      const was = x?.vals;
      const remote = how === 'remote' || how === 'both' ? p.form.remote || numText(was?.remote ?? (how === 'remote' ? was?.work : null)) : '';
      const visit = how === 'visit' || how === 'both' ? p.form.visit || numText(was?.visit) : '';
      put(id, { ...p, form: { ...p.form, how, remote, visit } });
    };
    const raw = rawOf.get(id);
    const now = 'form' in p ? noNaN(valsOf(p.form, p.kind)) : null;
    const strange = !!now && !!assetNoKey(now.code) && now.code !== x?.vals.code && !codes.has(assetNoKey(now.code));
    const same = p.op === 'add' ? twinOf(auto, manual.fixes ?? [], p.kind, now!) : undefined;
    const twin = same ? lineName(same.kind, same.vals) : '';
    return (
      <div className="opr-sec-edit opr-ln-form" role="group" aria-label={p.op === 'add' ? '누락된 이력 추가' : x ? lineName(x.kind, x.vals) : ''}>
        {'form' in p ? (
          <>
            {p.op === 'add' && p.kind !== 'ticket' ? (
              <label className="opr-field">
                <span>구분</span>
                <select className="opr-select" aria-label="구분" disabled={isBusy} value={p.kind} onChange={(e) => put(id, { ...p, kind: e.target.value as OpsLineKind })}>
                  {TAB_KINDS.asset.map((k) => (
                    <option key={k} value={k}>
                      {LINE_KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="opr-field d">
              <span>{p.kind === 'ticket' ? '접수일' : '날짜'}{p.kind === 'ticket' || (p.op === 'add' && p.kind !== 'now') ? '' : '(선택)'}</span>
              <input className="opr-input" id={fieldId(id, 'date')} type="date" aria-label={p.kind === 'ticket' ? '접수일' : '날짜'} aria-invalid={inv('date')} disabled={isBusy} {...(p.kind === 'now' ? {} : { min: auto.from, max: auto.to })} value={p.form.date} onChange={(e) => setForm('date', e.target.value)} />
            </label>
            <label className="opr-field c">
              <span>자산번호{p.kind === 'ticket' ? '' : '(선택)'}</span>
              <input className="opr-input" id={fieldId(id, 'code')} aria-label="자산번호" aria-invalid={inv('code')} disabled={isBusy} maxLength={OPS_LINE_CODE_MAX} list={p.kind === 'ticket' ? 'opr-ln-codes' : undefined} autoComplete="off" placeholder="예: A0001" value={p.form.code} onChange={(e) => setCode(e.target.value)} />
            </label>
            {blank && p.kind === 'ticket' ? inp('branch', '지점(선택)', OPS_LINE_PLACE_MAX, '', '예: 본사') : null}
            {inp('item', '품목', OPS_LINE_ITEM_MAX, '', '예: 노트북')}
            {inp('maker', '제조사', OPS_LINE_ITEM_MAX)}
            {inp('model', '모델명', OPS_LINE_MODEL_MAX)}
            {strange && !blank ? <p className="opr-ln-tip">이 업체의 임대리스트에 없는 번호예요. 고객 소유 장비면 그대로 저장해도 돼요 — 다른 업체가 쓰는 임대 자산 번호면 저장되지 않아요.</p> : null}
            {p.kind === 'ticket' ? null : (
              <>
                {p.kind === 'now' ? inp('sn', '기기 S/N', OPS_LINE_SN_MAX) : null}
                {p.kind === 'now' ? inp('place', '사용자·설치 위치', OPS_LINE_PLACE_MAX, '', '예: 본사 2층') : null}
                {p.kind === 'now' ? inp('state', '관리 상태', OPS_LINE_ITEM_MAX, '', '예: 임대 중') : null}
                {p.kind === 'now' && (blank || !p.form.text) ? null : inp('text', '내용(선택)', OPS_LINE_TEXT_MAX, 'w', '예: 본사 2층 신규 입사자')}
                {inp('qty', '수량(대)', 8, 'n')}
              </>
            )}
            {p.kind === 'ticket' ? (
              <>
                {area('text', '장애 증상', OPS_LINE_TEXT_MAX, '예: 윈도우 업데이트 뒤 프린터 인식 안 됨')}
                {raw?.held && !p.form.act ? (
                  <p className="opr-ln-tip">
                    ITAS 처리내용에 {raw.hold}가 있어 싣지 않았어요. 고객에게 보여도 되는 내용만 남겨 아래에 적어 주세요.{' '}
                    <button type="button" className="opr-mini" disabled={isBusy} onClick={() => setForm('act', raw.held!)}>
                      처리내용 가져와 고치기
                    </button>
                  </p>
                ) : null}
                {area('act', '실제 조치 내용', OPS_LINE_ACT_MAX, '실제로 한 일만 적어 주세요 — 비우면 완료 건은 \'조치 내용 확인 필요\'로 나가요')}
                <label className="opr-field">
                  <span>지원 방식</span>
                  <select className="opr-select" id={fieldId(id, 'how')} aria-label="지원 방식" aria-invalid={inv('how')} disabled={isBusy} value={p.form.how} onChange={(e) => setHow(e.target.value)}>
                    <option value="">{HOW_LABEL['']}</option>
                    {OPS_HOWS.map((h) => (
                      <option key={h} value={h}>
                        {h === 'both' ? '혼합(원격+방문)' : HOW_LABEL[h]}
                      </option>
                    ))}
                  </select>
                </label>
                {p.form.how === 'remote' || p.form.how === 'both' ? inp('remote', '원격(분)', 6, 'n', NO_TIME) : null}
                {p.form.how === 'visit' || p.form.how === 'both' ? inp('visit', '방문(분)', 6, 'n', NO_TIME) : null}
                <div className="opr-field opr-ln-total">
                  <span>총 지원시간</span>
                  <output aria-label="총 지원시간">
                    {(() => {
                      const t = supportTime({ ...now, work: x?.vals.work });
                      return t.total === null ? NO_TIME : `${minText(t.total)}${t.partial ? ' + 미기록' : ''}`;
                    })()}
                  </output>
                </div>
                {raw?.hm ? <p className="opr-ln-tip">ITAS 에 적힌 작업 시각 {raw.hm}{p.form.how === 'visit' || p.form.how === 'both' ? ' — 이동 시간이 섞였을 수 있어요. 현장에서 일한 분만 적어 주세요.' : ''}</p> : null}
                <label className="opr-field">
                  <span>처리 결과</span>
                  <select className="opr-select" aria-label="처리 결과" disabled={isBusy} value={p.form.res} onChange={(e) => setForm('res', e.target.value)}>
                    {p.form.res in OPS_RESULTS ? null : <option value={p.form.res}>{p.form.res || '—'}</option>}
                    {Object.keys(OPS_RESULTS).map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="opr-field">
                  <span>관리영역</span>
                  <select className="opr-select" aria-label="관리영역" disabled={isBusy} value={p.form.area} onChange={(e) => setForm('area', e.target.value)}>
                    {p.op === 'add' ? <option value="">내용으로 정함({areaLabelOf(fillArea({ text: p.form.text, item: p.form.item, model: p.form.model }))})</option> : null}
                    {OPS_AREAS.map((a) => (
                      <option key={a.key} value={a.key}>
                        {a.label}
                      </option>
                    ))}
                    <option value="etc">{areaLabelOf('etc')}</option>
                  </select>
                </label>
                {inp('qty', '수량(건)', 8, 'n')}
              </>
            ) : null}
            {p.op === 'add' && p.kind === 'new' && !blank ? (
              <label className="opr-check">
                <input type="checkbox" checked={p.also} disabled={isBusy} onChange={(e) => put(id, { ...p, also: e.target.checked })} />
                <span>
                  <b>현재 등록 자산에도 같은 대수를 더함</b>
                  <small>임대리스트에 아직 없는 자산일 때만 체크하세요.</small>
                </span>
              </label>
            ) : null}
            {p.op === 'add' && p.kind === 'out' && !blank ? <p>현재 등록 자산에서도 빼려면 아래 목록에서 그 자산을 [제외]해 주세요.</p> : null}
            {twin && p.op === 'add' ? (
              <label className="opr-check opr-ln-twin">
                <input type="checkbox" checked={p.twin} disabled={isBusy} onChange={(e) => put(id, { ...p, twin: e.target.checked })} />
                <span>
                  <b>다른 건이에요(둘 다 넣기)</b>
                  <small>비슷한 이력이 이미 있어요 — {twin}. 같은 건이면 추가하지 말고 그 줄을 고쳐 주세요.</small>
                </span>
              </label>
            ) : null}
          </>
        ) : (
          <p>
            {p.op === 'drop'
              ? '저장하면 보고서와 PDF 에서 빠져요. ITAS·임대리스트 원본은 그대로이고 언제든 복원할 수 있어요.'
              : p.op === 'keep'
                ? '저장하면 지금 원본을 확인한 것으로 남기고 내 보정을 그대로 써요.'
                : x?.issue?.kind === 'unit'
                  ? '저장하면 예전 묶음 보정이 지워져요(변경 이력에는 남아요).'
                  : x?.state === 'add'
                  ? blank
                    ? '저장하면 이 줄이 지워져요(변경 이력에는 남아요).'
                    : '저장하면 손으로 더한 이 이력이 빠져요.'
                  : x?.src
                    ? '저장하면 보정을 지우고 자동 취합한 값으로 돌아가요.'
                    : '원본이 자동 취합에서 사라져, 저장하면 이 이력이 목록에서 빠져요.'}
          </p>
        )}
        <label className="opr-field w">
          <span>{whyWord}</span>
          <input className="opr-input" id={fieldId(id, 'why')} aria-label={whyWord} aria-invalid={inv('why')} disabled={isBusy} maxLength={OPS_REASON_MAX} list="opr-ln-whys" autoComplete="off" placeholder={p.op === 'drop' ? '예: 같은 건이 두 번 접수됨' : p.op === 'add' ? '예: 전화로 받아 ITAS 에 없음' : p.op === 'edit' ? '예: 작업일지로 지원시간 확인' : ''} value={p.why} onChange={(e) => put(id, { ...p, why: e.target.value })} />
        </label>
        <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={() => put(id, null)}>
          취소
        </button>
        {no ? <p className="bad">{no.text}</p> : null}
      </div>
    );
  };

  const issueText = (x: OpsLine): string => {
    if (!x.issue) return '';
    if (x.issue.kind === 'twin') return `비슷한 이력이 자동으로 들어왔어요 — ${x.issue.label}. 같은 건이면 손으로 더한 것을 빼 주세요(두 번 세지 않게).`;
    if (x.issue.kind === 'unit') return `예전에 품목 묶음(${x.vals.qty}대)으로 보정한 것이에요. 이제 자산을 한 대씩 적어서 보고서 숫자에 안 들어가요 — 필요한 보정은 자산마다 다시 하고 이 줄은 지워 주세요.`;
    if (x.issue.kind === 'gone') return '보정한 뒤 원본이 자동 취합에서 사라졌어요(ITAS 에서 지움·합침 또는 임대리스트에서 빠짐).';
    return `${x.state === 'drop' ? '제외한' : '보정한'} 뒤 원본이 바뀌었어요 — ${x.issue.fields.map((k) => `${fieldLabel(x.kind, k)}: ${fieldText(x.kind, k, x.fix?.src) || '(빈칸)'} → ${fieldText(x.kind, k, x.src) || '(빈칸)'}`).join(', ')}`;
  };

  const rowView = (x: OpsLine, i: number) => {
    const p = ops[x.id];
    const f = x.fix;
    const name = lineName(x.kind, x.vals);
    const raw = rawOf.get(x.id);
    const support = supportText(x.vals);
    const href = x.kind === 'ticket' ? itasHref(x.id) : null;
    const edited = f?.act === 'edit' ? LINE_FIELDS.filter((k) => f.vals?.[k] !== undefined) : [];
    const btn = (op: 'edit' | 'drop' | 'restore' | 'keep', label: string, primary = false) => (
      <button type="button" className={`btn ${primary ? 'btn-primary' : 'btn-ghost'}`} aria-label={`${label} — ${name}`} disabled={isBusy} onClick={() => start(x, op)}>
        {label}
      </button>
    );
    return (
      <li key={x.id || i} className={`opr-ln ${x.state}${x.issue ? ' issue' : ''}`}>
        <div className="opr-sec-top">
          <div className="opr-sec-nm">
            <span className={`opr-src ${x.state}`}>{LINE_STATE_LABEL[x.state]}</span>
            {tab === 'asset' ? <small className="k">{LINE_KIND_LABEL[x.kind]}</small> : null}
            {auto.branches?.length ? <small className="k">{x.br !== undefined && auto.branches[x.br] ? auto.branches[x.br].name : '지점 미지정'}</small> : null}
            {blank && x.vals.branch ? <small className="k">{x.vals.branch}</small> : null}
            <b>{[x.vals.date, x.vals.code || (x.kind === 'ticket' ? NEED_ASSET : '자산번호 미등록'), deviceOf(x.vals)].filter(Boolean).join(' · ')}</b>
            {p ? <small>저장 전</small> : null}
          </div>
          <strong>
            {x.vals.qty}
            {lineUnit(x.kind)}
          </strong>
        </div>
        {x.kind === 'ticket' ? (
          <dl className="opr-sec-src opr-ln-text">
            <dt>증상</dt>
            <dd>{x.vals.text || '(내용 없음)'}</dd>
            <dt>조치</dt>
            <dd>
              {x.vals.act || (x.vals.outcome === 'done' ? NEED_ACTION : '—')}
              {raw?.held && !x.vals.act ? <small> — ITAS 처리내용에 {raw.hold}가 있어 싣지 않음</small> : null}
            </dd>
            <dt>지원</dt>
            <dd>
              {[HOW_LABEL[x.vals.how ?? ''], support.main, support.sub].filter(Boolean).join(' · ')}
              {raw?.hm ? <small> (작업 시각 {raw.hm})</small> : null}
            </dd>
            <dt>결과</dt>
            <dd>{[x.result, x.vals.area ? areaLabelOf(x.vals.area) : ''].filter(Boolean).join(' · ')}</dd>
            {raw && (raw.by || raw.typed || href) ? (
              <>
                <dt>원본</dt>
                <dd>
                  <small>{[raw.typed ? `접수에 적힌 번호 ${raw.typed}` : '', raw.by ? BY_LABEL[raw.by] : raw.typed ? '이 업체 임대리스트에서 못 찾음' : '접수에 자산번호가 없음'].filter(Boolean).join(' · ')}</small>{' '}
                  {href ? (
                    <a className="opr-ln-link" href={href} target="_blank" rel="noreferrer">
                      ITAS 접수 열기
                    </a>
                  ) : null}
                </dd>
              </>
            ) : null}
          </dl>
        ) : [x.vals.sn, x.vals.text, x.vals.place, x.vals.state].some(Boolean) ? (
          <p className="opr-ln-text">{[x.vals.sn ? `S/N ${x.vals.sn}` : '', x.vals.place, x.vals.state, x.vals.text].filter(Boolean).join(' · ')}</p>
        ) : null}
        {edited.length ? (
          <p className="opr-ln-was">
            {edited.map((k) => (
              <span key={k}>
                {fieldLabel(x.kind, k)} <s>{fieldText(x.kind, k, x.src ?? f?.src) || '(빈칸)'}</s> → {fieldText(x.kind, k, x.vals) || '(빈칸)'}
              </span>
            ))}
          </p>
        ) : null}
        {f ? (
          <p className="opr-ln-by">
            {f.by || '이름 없음'} · {kstWhen(f.at)} · 사유: {f.why || '—'}
          </p>
        ) : null}
        {x.followed.length && !x.issue ? <p className="opr-ln-by">고치지 않은 칸은 바뀐 원본을 따라갔어요: {x.followed.map((k) => `${fieldLabel(x.kind, k)} ${fieldText(x.kind, k, x.vals) || '(빈칸)'}`).join(', ')}</p> : null}
        {x.issue ? <p className="opr-ln-issue">{issueText(x)}</p> : null}
        {p ? (
          formView(x.id, p, x)
        ) : readOnly || !x.id ? null : (
          <div className="opr-sec-btns">
            {x.issue ? (
              <>
                {x.issue.kind === 'unit' ? null : btn('keep', x.issue.kind === 'twin' ? '다른 건이에요(둘 다 둠)' : '내 보정 유지')}
                {btn('restore', x.issue.kind === 'twin' ? '추가 취소' : x.issue.kind === 'unit' ? '예전 보정 지우기' : '원본 따르기')}
              </>
            ) : (
              <>
                {x.state !== 'drop' && (x.src || x.state === 'add') ? btn('edit', '수정') : null}
                {x.state === 'auto' || (x.state === 'edit' && x.src) ? btn('drop', '제외') : null}
                {x.state !== 'auto' ? btn('restore', x.state === 'add' ? (blank ? '삭제' : '추가 취소') : '복원') : null}
              </>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <OpsDrawer
      title={blank ? (readOnly ? '상세 내역' : '상세 내역 입력') : readOnly ? '상세 이력 — 보정 내역' : '상세 이력 보정'}
      sub={`${company} · ${periodLabel(period)}`}
      busy={isBusy}
      onClose={close}
      note={msg}
      footer={
        readOnly ? undefined : (
          <>
            <NameField by={by} onBy={onBy} need={needName} />
            <span className="opr-dw-btns">
              <ChangesButton manual={manual} part="line" />
              <button type="button" className="btn btn-ghost" disabled={isBusy} onClick={close}>
                {dirty ? '취소' : '닫기'}
              </button>
              <button type="button" className="btn btn-primary" disabled={isBusy} onClick={() => void save()}>
                {busy === 'save' ? '저장 중…' : dirty ? `저장 ${keys.length}건` : '저장'}
              </button>
            </span>
          </>
        )
      }
    >
      {readOnly ? (
        <div className="opr-band good">확정한 보고서라 고칠 수 없어요 — 고치려면 먼저 [확정 풀기].</div>
      ) : blank ? (
        <div className="opr-band info">빈 양식 보고서예요 — ITAS 자동 취합 없이 기술지원 내역과 관리 자산을 한 줄씩 적어요. [+ 행 추가]로 더하고 줄의 [수정]·[삭제]로 고쳐요. 이 보고서에만 저장되고 ITAS·CS·임대리스트에는 쓰지 않아요.</div>
      ) : (
        <div className="opr-band info">자동으로 취합한 이력에서 빠진 것은 추가하고, 비었거나 틀린 것은 수정하거나 제외하세요. 이 보고서에만 반영되고 ITAS·CS·임대리스트 원본은 바뀌지 않아요.</div>
      )}
      {!ready ? (
        <div className="opr-band warn opr-ln-old">
          <span>부록을 나누기 전에 취합한 보고서라 줄마다 고칠 수 없어요{readOnly ? '.' : ' — 자동 집계를 한 번 다시 하면 켜져요(담당자가 쓴 글은 그대로예요).'}</span>
          {readOnly || !report ? null : (
            <button type="button" className="btn btn-primary" disabled={isBusy} onClick={() => void refresh()}>
              {busy === 'refresh' ? '세는 중…' : '자동 집계 다시 하기'}
            </button>
          )}
        </div>
      ) : null}

      <div className="opr-ln-tabs" role="tablist" aria-label="상세 이력 갈래">
        {(['ticket', 'asset'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => {
              setTab(t);
              setLimit(ROWS_STEP);
              if (show !== 'all' && show !== 'fixed' && show !== 'issue') setShow('all');
            }}
          >
            {TAB_LABEL[t]}
            {issuesOf(t) ? <em>확인 {issuesOf(t)}</em> : null}
          </button>
        ))}
      </div>

      {blank ? (
        <div className="opr-ln-sum">
          <p>
            적은 줄(저장 전 포함): {TAB_KINDS[tab].map((k) => `${LINE_KIND_LABEL[k]} ${lineCheck(auto, preview, k).listed}${lineUnit(k)}`).join(' · ')} · 추가 {n('add')}
          </p>
        </div>
      ) : (
      <div className="opr-ln-sum">
        <table>
          <thead>
            <tr>
              <th>구분</th>
              <th>자동 취합</th>
              <th>상세 이력</th>
              <th>보정 뒤{dirty ? '(저장 전)' : ''}</th>
            </tr>
          </thead>
          <tbody>
            {TAB_KINDS[tab].map((k) => {
              const c = lineCheck(auto, preview, k);
              const u = lineUnit(k);
              const ok = c.auto === null || !ready ? null : c.auto === c.listed + c.more;
              return (
                <tr key={k}>
                  <th>{LINE_KIND_LABEL[k]}</th>
                  <td>{c.auto === null ? '확인 필요' : `${c.auto}${u}`}</td>
                  <td>
                    {c.listed}
                    {u} {ok === null ? null : <em className={ok ? 'ok' : 'no'}>{ok ? '일치' : '다름'}</em>}
                    {c.more ? (
                      <small>
                        줄로 못 담은 {c.more}
                        {u} 따로
                      </small>
                    ) : null}
                  </td>
                  <td>
                    <b>{c.final === null ? '확인 필요' : `${c.final}${u}`}</b>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p>
          추가 {n('add')} · 수정 {n('edit')} · 제외 {n('drop')} · 자동 취합 {kstWhen(auto.computedAt)}
          {report && !readOnly && ready ? (
            <button type="button" className="opr-mini" disabled={isBusy || dirty} onClick={() => void refresh()} title={dirty ? '적던 보정을 먼저 저장하거나 취소해 주세요' : '지금 ITAS·임대리스트로 다시 취합 — 보정은 그대로'}>
              {busy === 'refresh' ? '취합 중…' : '다시 취합'}
            </button>
          ) : null}
        </p>
      </div>
      )}
      {hand.length ? (
        <div className="opr-band warn">
          {hand.map(([k, key]) => `${LINE_KIND_LABEL[k]}은(는) 손으로 적은 ${assetText(key, manual[key] as number)}가 보고서에 나가고 있어요`).join(' · ')} — 아래 상세 합계로 나가게 하려면 [관리 자산 변동 현황 수정]에서 [자동값으로]를 눌러 주세요.
        </div>
      ) : null}

      {readOnly || !ready ? null : (
        <button type="button" className="btn btn-ghost opr-ln-add" disabled={isBusy} onClick={add}>
          {blank ? `+ 행 추가 — ${tab === 'ticket' ? '기술지원 내역' : '관리 자산'}` : `+ 누락된 ${tab === 'ticket' ? '기술지원 이력' : '자산 이력'} 추가`}
        </button>
      )}
      {adds.length ? (
        <ul className="opr-sec-list">
          {adds.map((id) => (
            <li key={id} className="opr-ln add">
              <div className="opr-sec-nm">
                <span className="opr-src add">{LINE_STATE_LABEL.add}</span>
                <small>저장 전</small>
              </div>
              {formView(id, ops[id])}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="opr-ln-find">
        <select
          className="opr-select"
          aria-label="보기"
          value={show}
          onChange={(e) => {
            setShow(e.target.value as typeof show);
            setLimit(ROWS_STEP);
          }}
        >
          <option value="all">전체 {mine.length}줄</option>
          <option value="fixed">보정한 것만 {mine.filter((x) => x.state !== 'auto').length}줄</option>
          <option value="issue">원본 변경 확인 {issuesOf(tab)}줄</option>
          {tab === 'ticket' && ready
            ? (Object.keys(GAP_LABEL) as OpsGap[]).map((g) => (
                <option key={g} value={g}>
                  {GAP_LABEL[g]} {mine.filter((x) => hasGap(x, g)).length}줄
                </option>
              ))
            : null}
        </select>
        <input className="opr-input" type="search" aria-label="이력 찾기" placeholder="날짜·자산번호·장비·내용으로 찾기" value={find} onChange={(e) => setFind(e.target.value)} />
      </div>
      {rows.length ? (
        <ul className="opr-sec-list">{seen.map(rowView)}</ul>
      ) : (
        <p className="opr-dw-wait">
          {mine.length
            ? '조건에 맞는 이력이 없어요'
            : blank
              ? '아직 적은 줄이 없어요 — [+ 행 추가]를 눌러 적어 주세요'
              : tab === 'ticket'
                ? '이 기간에 자동으로 취합된 접수가 없어요'
                : auto.assets.state === 'ok'
                  ? '자산 내역이 없어요'
                  : '임대리스트에서 이 업체의 자산을 찾지 못했어요'}
        </p>
      )}
      {rows.length > seen.length ? (
        <button type="button" className="btn btn-ghost opr-ln-add" onClick={() => setLimit((v) => v + ROWS_STEP)}>
          더 보기({rows.length - seen.length}줄 남음)
        </button>
      ) : null}
      <datalist id="opr-ln-codes">
        {[...codes.values()].map((c) => (
          <option key={c.no} value={c.no}>
            {[c.item, makerModel(c.maker, c.model)].filter(Boolean).join(' · ')}
          </option>
        ))}
      </datalist>
      <datalist id="opr-ln-whys">
        {whys.map((w) => (
          <option key={w} value={w} />
        ))}
      </datalist>

      <OpsChangeList manual={manual} part="line" company={company} period={period} />
    </OpsDrawer>
  );
}
