'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  createExternalAs,
  deleteExternalAs,
  diagExternalAs,
  getExternalAsOne,
  lookupExternalAsDevice,
  setExternalAsStatus,
  updateExternalAs,
} from '@/app/external-as/actions';
import AutoRefreshPausedNote from '@/components/AutoRefreshPausedNote';
import ExternalAsFilters from '@/components/externalAs/ExternalAsFilters';
import ExternalAsKpiCards from '@/components/externalAs/ExternalAsKpis';
import ExternalAsDeleteDialog from '@/components/externalAs/ExternalAsDeleteDialog';
import ExternalAsForm, { type ExternalAsFormNotice, type ExternalAsFormValues } from '@/components/externalAs/ExternalAsForm';
import ExternalAsTable from '@/components/externalAs/ExternalAsTable';
import type { useExternalAs } from '@/components/externalAs/useExternalAs';
import { EXTERNAL_AS_WRITE_ENABLED } from '@/lib/externalAs/config';
import { cleanBy, computeKpis, filterRows, kstToday, seenValuesOf, vendorOptions, type ExternalAsFilter } from '@/lib/externalAs/rules';
import type {
  ExternalAsDiag,
  ExternalAsRow,
  ExternalAsSeenValues,
  ExternalAsStatus,
  ExternalAsWriteField,
  ExternalAsWriteResult,
  ExternalAsWriteValue,
} from '@/lib/externalAs/types';

const BY_KEY = 'it_external_as_by';

type FormState = {
  mode: 'create' | 'edit';
  /** 수정 — 창을 연 때(또는 새 값으로 다시 연 때) 본 줄 */
  seen: ExternalAsRow | null;
  before: ExternalAsSeenValues;
  values: ExternalAsFormValues;
  clientKey: string;
  notice: ExternalAsFormNotice | null;
  conflictCurrent: ExternalAsRow | null;
  deviceNote: string | null;
  busy: boolean;
  /** 저장됐는지 모르는 등록 — [같은 내용 다시 보내기] 를 보임 */
  uncertainCreate: boolean;
  uncertainEdit: boolean;
};

type DelState = { row: ExternalAsRow; confirmText: string; notice: ExternalAsFormNotice | null; busy: boolean };

function newCreateForm(): FormState {
  return {
    mode: 'create',
    seen: null,
    before: {},
    values: { request_dept: 'IT', request_date: kstToday(), status: '접수대기', happy_call_done: false, ecount_entered: false, tax_invoice_done: false },
    clientKey: crypto.randomUUID(),
    notice: null,
    conflictCurrent: null,
    deviceNote: null,
    busy: false,
    uncertainCreate: false,
    uncertainEdit: false,
  };
}

function editForm(row: ExternalAsRow): FormState {
  const seen = seenValuesOf(row);
  return { ...newCreateForm(), mode: 'edit', seen: row, before: seen, values: { ...seen }, clientKey: '' };
}

const VIA_LABEL: Record<string, string> = { it: 'IT 웹앱', backoffice: '복합기 백오피스' };

type DiagState = { ok: true; diag: ExternalAsDiag } | { ok: false; error: string } | null;

function yn(v: boolean | null): string {
  return v === null ? '-' : v ? 'OK' : '아님';
}

/** 복합기 서버 시각(ISO …Z) → 한국 시각 "오늘 15:54" / "12-10 15:54"(사용자 신고 2026-12-11 — 글자 그대로 나왔음). 못 읽으면 '' */
function kstReadAt(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const parts = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(t));
  const p = (k: string) => parts.find((x) => x.type === k)?.value ?? '';
  const md = `${p('month')}-${p('day')}`;
  const hm = `${p('hour')}:${p('minute')}`;
  return md === kstToday().slice(5) ? `오늘 ${hm}` : `${md} ${hm}`;
}

function DiagBox({ state }: { state: NonNullable<DiagState> }) {
  if (!state.ok) {
    return (
      <div className="ct-band bad" role="alert">
        <span>{state.error}</span>
      </div>
    );
  }
  const d = state.diag;
  const c = d.configured;
  return (
    <div className="panel" style={{ padding: 14, marginBottom: 12, fontSize: 13, lineHeight: 1.7 }}>
      <strong>🔌 연결 확인 (값은 보이지 않아요)</strong>
      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
        <li>
          환경값 — 주소 {c.url ? '있음' : '없음'}({c.urlShape}) · 읽기 키 {c.readKey ? '있음' : '없음'} · 쓰기 키 {c.writeKey ? '있음' : '없음'} · 두 키 서로 다름 {yn(c.keysDiffer)}
        </li>
        <li>
          읽기 — HTTP {d.read.http ?? '-'} · 결과 {d.read.code ?? 'OK'} · {d.read.ms}ms · 모양(schema) {yn(d.read.schemaOk)}
        </li>
        <li>
          건수 — IT {d.read.countIt ?? '-'} · 전체 {d.read.countAll ?? '-'} · 모르는 상태 {d.read.unknownStatusCount}
        </li>
        <li>빠진 칸 {d.read.missingFields.length ? d.read.missingFields.join(', ') : '없음'} · 모르는 칸 {d.read.extraFields.length ? d.read.extraFields.join(', ') : '없음'}</li>
        <li>
          쓰기 열쇠 확인 — HTTP {d.write.http ?? '-'} · 결과 {d.write.code ?? '-'} · {d.write.ms}ms · 키 맞음 {d.write.keyOk ? 'OK' : '아님'} (아무것도 쓰지 않아요)
        </li>
      </ul>
    </div>
  );
}

export type ExternalAsListProps = {
  /** ExternalAsHome 이 한 번만 부른 목록 hook 결과(목록 탭·업체 탭이 같이 씀) */
  ext: ReturnType<typeof useExternalAs>;
  filter: ExternalAsFilter;
  onFilterChange: (next: ExternalAsFilter | ((cur: ExternalAsFilter) => ExternalAsFilter)) => void;
  /** 탭 줄 — 바깥 .app 안 맨 위에 그림(.app 이 두 겹이 되지 않게) */
  tabs?: ReactNode;
  /** 업체 탭에서 여러 이름으로 거른 때(②) — 필터 칩에 표시 */
  vendorNames?: string[];
  onClearVendorNames?: () => void;
};

export default function ExternalAsPage({ ext, filter, onFilterChange: setFilter, tabs, vendorNames, onClearVendorNames }: ExternalAsListProps) {
  const { rows, readAt, badRows, loading, error, paused, reload, replaceRow, removeRow, prependRow } = ext;
  const [menuOpen, setMenuOpen] = useState(false);
  const [diag, setDiag] = useState<DiagState>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [form, setForm] = useState<FormState | null>(null);
  const [del, setDel] = useState<DelState | null>(null);
  const [by, setBy] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    try {
      setBy((localStorage.getItem(BY_KEY) ?? '').slice(0, 20));
    } catch {
      /* 저장소 못 씀 — 비워 둠 */
    }
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  function changeBy(v: string) {
    setBy(v);
    const c = cleanBy(v);
    if (c) {
      try {
        localStorage.setItem(BY_KEY, c);
      } catch {
        /* 무시 */
      }
    }
  }

  const today = kstToday();
  const all = rows ?? [];
  const kpis = useMemo(() => computeKpis(all, { team: filter.team, vendor: filter.vendor, vendorNames: filter.vendorNames, today }), [all, filter.team, filter.vendor, filter.vendorNames, today]);
  const vendors = useMemo(() => vendorOptions(all), [all]);
  const shown = useMemo(() => filterRows(all, filter, today), [all, filter, today]);

  async function runDiag() {
    setMenuOpen(false);
    setDiagBusy(true);
    try {
      setDiag(await diagExternalAs());
    } catch {
      setDiag({ ok: false, error: '진단을 하지 못했어요.' });
    } finally {
      setDiagBusy(false);
    }
  }


  const patchForm = (p: Partial<FormState>) => setForm((f) => (f ? { ...f, ...p } : f));
  const patchDel = (p: Partial<DelState>) => setDel((d) => (d ? { ...d, ...p } : d));

  /** K10 — 쓰기 결과 공통 처리. 자동 재시도·자동 다시 읽기 없음 */
  function applyResult(res: ExternalAsWriteResult, kind: 'create' | 'edit' | 'delete') {
    const setNotice = (n: ExternalAsFormNotice, extra?: Partial<FormState>) => {
      if (kind === 'delete') patchDel({ notice: n, busy: false });
      else patchForm({ notice: n, busy: false, ...extra });
    };
    if (res.ok) {
      if (res.deleted) {
        removeRow(res.row.id);
        setDel(null);
        setToast('지웠어요');
        return;
      }
      if (res.action === 'create') {
        prependRow(res.row);
        setToast(res.duplicate ? '이미 등록된 건이에요' : `등록했어요${res.row.transferNo !== null ? ` (X-${res.row.transferNo})` : ''}`);
      } else {
        replaceRow(res.row);
        setToast('저장했어요');
      }
      setForm(null);
      return;
    }
    if (res.gone) {
      if (form?.seen) removeRow(form.seen.id);
      if (del) removeRow(del.row.id);
      setForm(null);
      setDel(null);
      setToast('그 건이 이미 없어요(지워졌거나 없는 건) — 목록에서 뺐어요');
      return;
    }
    if (res.current) {
      replaceRow(res.current);
      if (kind === 'delete') {
        setNotice({ tone: 'warn', text: res.error, fieldsLabel: res.fieldsLabel });
        setDel((d) => (d ? { ...d, row: res.current as ExternalAsRow, busy: false, notice: { tone: 'warn', text: res.error, fieldsLabel: res.fieldsLabel } } : d));
      } else {
        setNotice({ tone: 'warn', text: res.error, fieldsLabel: res.fieldsLabel }, { conflictCurrent: res.current });
      }
      return;
    }
    if (res.uncertain) {
      setNotice(
        { tone: 'bad', text: res.error || '저장됐는지 몰라요. 아래 단추로 확인해 주세요.', fieldsLabel: res.fieldsLabel },
        kind === 'create' ? { uncertainCreate: true } : { uncertainEdit: true },
      );
      return;
    }
    // 409 인데 복합기 지금 줄이 없음(모양 틀림) → 고치기 창은 [다시 읽어 확인]으로 지금 값을 받게 함
    setNotice(
      { tone: 'bad', text: res.error, fieldsLabel: res.fieldsLabel },
      kind === 'edit' && res.code === 'conflict' ? { uncertainEdit: true } : undefined,
    );
  }

  function openCreate() {
    setForm(newCreateForm());
  }
  function openEdit(row: ExternalAsRow) {
    setForm(editForm(row));
  }
  function setField(f: ExternalAsWriteField, v: ExternalAsWriteValue) {
    setForm((cur) => (cur ? { ...cur, values: { ...cur.values, [f]: v } } : cur));
  }

  function checkBy(): string | null {
    const c = cleanBy(by);
    if (!c) {
      const n: ExternalAsFormNotice = { tone: 'bad', text: '저장하는 사람 이름을 1~20자로 적어 주세요.' };
      if (del) patchDel({ notice: n });
      else patchForm({ notice: n });
    }
    return c;
  }

  async function sendCreate() {
    if (!form || form.busy) return;
    const v = form.values;
    const blank = (x: ExternalAsWriteValue | undefined) => typeof x !== 'string' || x.trim() === '';
    const missing = [blank(v.customer_name) ? '거래처' : '', blank(v.symptom) ? '증상' : '', blank(v.request_date) ? '요청일' : ''].filter(Boolean);
    if (missing.length) {
      patchForm({ notice: { tone: 'bad', text: `${missing.join('·')} 칸을 적어 주세요.` } });
      return;
    }
    const b = checkBy();
    if (!b) return;
    patchForm({ busy: true, notice: null });
    try {
      applyResult(await createExternalAs({ set: v, by: b, clientKey: form.clientKey }), 'create');
    } catch {
      patchForm({ busy: false, uncertainCreate: true, notice: { tone: 'bad', text: '저장됐는지 몰라요. 아래 단추로 확인해 주세요.' } });
    }
  }

  async function sendEdit() {
    if (!form || form.busy || !form.seen) return;
    const b = checkBy();
    if (!b) return;
    patchForm({ busy: true, notice: null });
    try {
      applyResult(await updateExternalAs({ id: form.seen.id, set: form.values, before: form.before, by: b, transferNo: form.seen.transferNo }), 'edit');
    } catch {
      patchForm({ busy: false, uncertainEdit: true, notice: { tone: 'bad', text: '저장됐는지 몰라요. 아래 단추로 확인해 주세요.' } });
    }
  }

  async function quickStatus(status: ExternalAsStatus) {
    if (!form || form.busy || !form.seen) return;
    const b = checkBy();
    if (!b) return;
    patchForm({ busy: true, notice: null });
    try {
      applyResult(await setExternalAsStatus({ id: form.seen.id, status, seen: seenValuesOf(form.seen), by: b, transferNo: form.seen.transferNo }), 'edit');
    } catch {
      patchForm({ busy: false, uncertainEdit: true, notice: { tone: 'bad', text: '저장됐는지 몰라요. 아래 단추로 확인해 주세요.' } });
    }
  }

  /** [다시 읽어 확인] — 한 건만 읽어 바꿔 끼움(누를 때만) */
  async function recheck() {
    if (!form || form.busy || !form.seen) return;
    const id = form.seen.id;
    patchForm({ busy: true });
    try {
      const r = await getExternalAsOne(id);
      if (!r.ok) {
        patchForm({ busy: false, notice: { tone: 'bad', text: r.error } });
      } else if (r.kind === 'gone') {
        removeRow(id);
        setForm(null);
        setToast('그 건이 없어요(지워졌거나 없는 건) — 목록에서 뺐어요');
      } else {
        replaceRow(r.row);
        // 지금 값과 내가 적은 값을 나란히 보여 주고 [새 값으로 다시 열기]를 쓸 수 있게
        patchForm({
          busy: false,
          notice: { tone: 'warn', text: '다시 읽었어요. 아래 "지금 값"이 내가 적은 값과 같으면 저장된 거예요 — 다르면 [새 값으로 다시 열기] 뒤 다시 저장해 주세요.' },
          uncertainEdit: false,
          conflictCurrent: r.row,
        });
      }
    } catch {
      patchForm({ busy: false, notice: { tone: 'bad', text: '다시 읽지 못했어요. 잠시 뒤 다시 눌러 주세요.' } });
    }
  }

  /** 409·다시 읽기 뒤 — 복합기 지금 값으로 창 다시 열기(내가 적은 값은 버림 — 다시 열기 전 비교 칸에서 보고 옮겨 적음) */
  function reopenWithCurrent() {
    if (!form?.conflictCurrent) return;
    const cur = form.conflictCurrent;
    const f = editForm(cur);
    setForm({ ...f, values: { ...f.values } });
  }

  async function lookupDevice() {
    if (!form || form.busy) return;
    const assetNo = typeof form.values.asset_number === 'string' ? form.values.asset_number.trim() : '';
    const serial = typeof form.values.serial_number === 'string' ? form.values.serial_number.trim() : '';
    if (!assetNo && !serial) {
      patchForm({ deviceNote: '자산번호나 S/N 을 먼저 적어 주세요.' });
      return;
    }
    patchForm({ busy: true, deviceNote: '찾는 중이에요…' });
    try {
      const r = await lookupExternalAsDevice({ assetNo, serial: serial || undefined });
      if (!r.ok) {
        patchForm({ busy: false, deviceNote: r.error });
        return;
      }
      setForm((cur) => {
        if (!cur) return cur;
        const next = { ...cur.values };
        for (const [k, val] of Object.entries(r.suggest)) {
          const key = k as ExternalAsWriteField;
          const now = next[key];
          if (typeof val === 'string' && val !== '' && (typeof now !== 'string' || now.trim() === '')) next[key] = val;
        }
        return { ...cur, busy: false, values: next, deviceNote: r.note || '찾았어요 — 빈 칸에만 채웠어요.' };
      });
    } catch {
      patchForm({ busy: false, deviceNote: '찾지 못했어요. 잠시 뒤 다시 눌러 주세요.' });
    }
  }

  async function sendDelete() {
    if (!del || del.busy) return;
    const b = checkBy();
    if (!b) return;
    const row = del.row;
    if (!row.updatedAt) {
      patchDel({ notice: { tone: 'bad', text: '이 건의 수정 시각을 몰라요 — 🔄 다시 읽기 뒤 다시 해 주세요.' } });
      return;
    }
    patchDel({ busy: true, notice: null });
    try {
      applyResult(await deleteExternalAs({ id: row.id, expectUpdatedAt: row.updatedAt, confirmText: del.confirmText, by: b }), 'delete');
    } catch {
      patchDel({ busy: false, notice: { tone: 'bad', text: '지워졌는지 몰라요. 🔄 다시 읽기로 확인해 주세요.' } });
    }
  }

  const emptyText = rows === null ? (loading ? '불러오는 중이에요…' : '목록을 아직 읽지 못했어요.') : '조건에 맞는 건이 없어요.';

  return (
    <div className="app">
      {tabs}
      <AutoRefreshPausedNote paused={paused} />
      {toast && (
        <div className="ct-band good" role="status">
          <span>{toast}</span>
        </div>
      )}

      <div className="ct-band muted" role="status">
        <span>
          유지보수업체에 넘긴 고객 AS 목록이에요(복합기 백오피스와 같은 목록). {EXTERNAL_AS_WRITE_ENABLED ? (
            <>IT 건은 여기서 <strong>등록·고치기</strong>, 복합기 건은 <strong>보기만</strong> 돼요.</>
          ) : (
            <>지금은 <strong>보기만</strong> 돼요 — 등록·고치기는 곧 켜져요.</>
          )}
          {readAt && kstReadAt(readAt) ? ` 마지막으로 읽은 때 ${kstReadAt(readAt)}` : ''}
        </span>
        {EXTERNAL_AS_WRITE_ENABLED && (
          <button type="button" className="btn btn-primary" disabled={rows === null} onClick={openCreate}>
            + IT 건 등록
          </button>
        )}
        <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => void reload()}>
          {loading ? '읽는 중…' : '🔄 다시 읽기'}
        </button>
        <div className="ct-menu-wrap">
          <button type="button" className="btn btn-ghost" aria-label="더보기" onClick={() => setMenuOpen((v) => !v)}>
            ⋯
          </button>
          {menuOpen && (
            <>
              <div className="ct-menu-backdrop" onClick={() => setMenuOpen(false)} />
              <div className="ct-menu">
                <button type="button" onClick={() => void runDiag()}>
                  🔌 연결 확인
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="ct-band bad" role="alert">
          <span>
            {error}
            {rows ? ' (아래는 마지막으로 읽은 목록이에요)' : ''}
          </span>
          <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => void reload()}>
            다시 시도
          </button>
        </div>
      )}
      {badRows > 0 && (
        <div className="ct-band warn" role="status">
          <span>모양이 달라 읽지 못한 줄이 {badRows}건 있어요.</span>
        </div>
      )}
      {diagBusy && (
        <div className="ct-band muted" role="status">
          <span>연결을 확인하는 중이에요…</span>
        </div>
      )}
      {diag && !diagBusy && <DiagBox state={diag} />}

      <ExternalAsKpiCards kpis={kpis} active={filter.card} onPick={(card) => setFilter((f) => ({ ...f, card: f.card === card ? '' : card }))} />
      <ExternalAsFilters
        filter={filter}
        vendors={vendors}
        onChange={setFilter}
        disabled={rows === null}
        vendorNames={vendorNames}
        onClearVendorNames={onClearVendorNames}
      />
      <ExternalAsTable
        rows={shown}
        today={today}
        emptyText={emptyText}
        onEdit={EXTERNAL_AS_WRITE_ENABLED ? openEdit : undefined}
        onDelete={EXTERNAL_AS_WRITE_ENABLED ? (r) => setDel({ row: r, confirmText: '', notice: null, busy: false }) : undefined}
      />

      {EXTERNAL_AS_WRITE_ENABLED && form && (
        <ExternalAsForm
          mode={form.mode}
          values={form.values}
          onChange={setField}
          by={by}
          onByChange={changeBy}
          busy={form.busy}
          readOnlyInfo={
            form.seen
              ? {
                  transferNo: form.seen.transferNo,
                  createdBy: form.seen.handledByName,
                  updatedBy: form.seen.updatedByName,
                  updatedVia: form.seen.updatedVia ? VIA_LABEL[form.seen.updatedVia] ?? null : null,
                }
              : undefined
          }
          notice={form.notice}
          conflictCurrent={form.conflictCurrent}
          vendorOptions={vendors}
          onSave={() => void (form.mode === 'create' ? sendCreate() : sendEdit())}
          onClose={() => setForm(null)}
          onRecheck={form.mode === 'edit' && form.uncertainEdit ? () => void recheck() : undefined}
          onResendCreate={form.mode === 'create' && form.uncertainCreate ? () => void sendCreate() : undefined}
          onReopenWithCurrent={form.conflictCurrent ? reopenWithCurrent : undefined}
          onLookupDevice={() => void lookupDevice()}
          deviceNote={form.deviceNote}
          onQuickStatus={form.mode === 'edit' ? (st) => void quickStatus(st === '처리중' ? '처리중' : '완료') : undefined}
        />
      )}
      {EXTERNAL_AS_WRITE_ENABLED && del && (
        <ExternalAsDeleteDialog
          row={del.row}
          confirmText={del.confirmText}
          onConfirmTextChange={(v) => patchDel({ confirmText: v })}
          by={by}
          onByChange={changeBy}
          busy={del.busy}
          notice={del.notice}
          onDelete={() => void sendDelete()}
          onClose={() => setDel(null)}
        />
      )}
    </div>
  );
}
