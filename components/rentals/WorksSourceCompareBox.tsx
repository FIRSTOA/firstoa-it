'use client';

import { useState } from 'react';
import { runWorksBillingCompare, runWorksLookupCompare, runWorksSourceCompare } from '@/app/rentals/worksCompareActions';
import type {
  BillingFullCompareOutcome,
  BillingFullCompareResult,
  CompareColumn,
  CompareRead,
  LookupCompareOutcome,
  LookupCompareResult,
  LookupCompareRow,
  WorksCompareOutcome,
  WorksCompareResult,
} from '@/lib/works/compareRows';
import './worksCompare.css';

/**
 * 🔎 옛 길·새 길 비교 — 임대리스트 화면 맨 아래(PC 만, 핸드폰 ≤640 에선 숨김).
 * 설계 docs/tasks/2026-12-17-works-open-api.md §6 · §7. 다 옮기면 없앰.
 * 누를 때만 돎(열 때 자동·폴링 0). 보이는 것은 숫자·칸 이름·묶음 이름뿐 — 값·거래처명·자산번호 없음, 아무 데도 안 씀.
 */

const n = (v: number) => v.toLocaleString('ko-KR');
const sec = (ms: number) => `${(ms / 1000).toFixed(1)}초`;

const CODE_TEXT: Record<string, string> = {
  works_no_key: '새 창구 열쇠가 없어요',
  works_auth: '열쇠가 맞지 않거나 꺼져 있어요(401)',
  works_scope: '이 열쇠에 그 묶음이 안 켜져 있어요(403)',
  works_query: '부르는 조건이 맞지 않아요(400)',
  works_http: '창구가 제대로 답하지 않았어요',
  works_timeout: '너무 오래 걸려 멈췄어요',
  works_shape: '창구 답의 모양이 달라요',
  works_column: '창구 답에 칸 이름표가 없어요',
  works_too_many: '쪽이 너무 많아 끝까지 못 받았어요',
  old_config: '옛 길 열쇠가 없어요',
  old_read: '옛 길로 못 읽었어요',
  old_timeout: '옛 길이 너무 오래 걸려 멈췄어요',
  old_shape: '옛 길 답의 모양이 달라요',
  skipped: '열쇠 확인(/me)이 안 돼 건너뛰었어요',
  no_it_filter: '임대리스트를 못 읽어 IT 품목을 못 가렸어요',
  it_only: '청구 권한이 "IT 청구만"이라 안 읽었어요',
};

function codeText(code: string): string {
  return CODE_TEXT[code] ?? `못 읽었어요(${code})`;
}

function readText(r: CompareRead): string {
  if (r.ok) return `${n(r.rows)}줄`;
  const miss = r.missing && r.missing.length ? ` — ${r.missing.join(', ')}` : '';
  return `${codeText(r.code)}${miss}`;
}

function readAtText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
  return `${parts} 기준`;
}

function Card({ label, read, warn }: { label: string; read: CompareRead | { ok: true; text: string }; warn?: boolean }) {
  const ok = read.ok;
  const text = 'text' in read ? read.text : readText(read);
  return (
    <div className={`wc-card${!ok ? ' is-bad' : warn ? ' is-warn' : ''}`}>
      <div className="wc-card-l">{label}</div>
      <div className={ok ? 'wc-card-n' : 'wc-card-err'}>{text}</div>
    </div>
  );
}

function NumCard({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className={`wc-card${warn && value > 0 ? ' is-warn' : ''}`}>
      <div className="wc-card-l">{label}</div>
      <div className="wc-card-n">{n(value)}</div>
    </div>
  );
}

function colResult(c: CompareColumn, compared: boolean): { text: string; tone: '' | 'ok' | 'warn' | 'bad' | 'gray' } {
  if (c.state === 'key') return { text: '열쇠(번호로 맞춤)', tone: 'gray' };
  if (c.state === 'scope_off') {
    const filled = c.oldFilled === null ? '' : ` — 옛 길에 값 있는 줄 ${n(c.oldFilled)}`;
    return { text: `묶음 꺼짐(안 옴)${filled}`, tone: 'warn' };
  }
  if (c.state === 'not_in_open') {
    const filled = c.oldFilled === null ? '' : ` — 옛 길에 값 있는 줄 ${n(c.oldFilled)}`;
    return { text: `창구에 없는 칸${filled}`, tone: 'warn' };
  }
  if (!compared) return { text: '못 견줌', tone: 'gray' };
  if (c.value === 0 && c.form === 0) return { text: '같음', tone: 'ok' };
  const parts: string[] = [];
  if (c.value > 0) parts.push(`값 다름 ${n(c.value)}줄`);
  if (c.form > 0) parts.push(`모양만 다름 ${n(c.form)}줄`);
  return { text: parts.join(' · '), tone: c.value > 0 ? 'bad' : 'warn' };
}

function ColumnTable({ columns, compared }: { columns: CompareColumn[]; compared: boolean }) {
  return (
    <div className="wc-table-wrap">
      <table className="wc-table m-cards">
        <thead>
          <tr>
            <th data-m="title">칸</th>
            <th data-m="sub">우리 칸 이름</th>
            <th data-m="sub">창구 칸 이름</th>
            <th data-m="badge">묶음</th>
            <th data-m="full">결과</th>
          </tr>
        </thead>
        <tbody>
          {columns.map((c) => {
            const r = colResult(c, compared);
            return (
              <tr key={c.db}>
                <td>{c.label}</td>
                <td className="wc-code">{c.db}</td>
                <td className="wc-code">{c.open ?? '-'}</td>
                <td className="wc-code">{c.scope ?? '-'}</td>
                <td className={r.tone ? `wc-tone-${r.tone}` : undefined}>{r.text}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function LeaseSection({ r }: { r: WorksCompareResult }) {
  const L = r.lease;
  // 처음 다른 줄 = 다시 읽은 줄(같아진 줄 포함) + 다시 못 읽은 줄
  const firstDiff = L.rechecked + L.notRechecked;
  return (
    <section className="wc-sec">
      <h4 className="wc-h">임대리스트</h4>
      <div className="wc-cards">
        <Card label="옛 길 줄" read={L.old} />
        <Card label="새 길 줄" read={L.new} />
        <Card label="창구 번호 목록(/lease/ids)" read={L.ids} warn={L.ids.ok && L.ids.sameAsNew === false} />
        {L.compared && <NumCard label="옛 길에만 있는 번호" value={L.onlyOld} warn />}
        {L.compared && <NumCard label="새 길에만 있는 번호" value={L.onlyNew} warn />}
        {L.compared && <NumCard label="값이 다른 줄" value={L.valueRows} warn />}
        {L.compared && <NumCard label="모양만 다른 줄" value={L.formRows} warn />}
      </div>

      <div className="wc-sub">
        걸린 시간 — 옛 길 {sec(L.old.ms)} · 새 길 {sec(L.new.ms)}
        {L.new.ok && L.new.pages ? `(${n(L.new.pages)}쪽)` : ''} · 번호 목록 {sec(L.ids.ms)}
      </div>
      {L.ids.ok && L.ids.sameAsNew === false && (
        <div className="wc-band wc-band-amber">
          창구 번호 목록 개수({n(L.ids.rows)})와 새 길로 받은 줄 수가 달라요 — 읽는 사이 ERP 에서 줄이 생기거나 지워졌을 수 있어요. 한 번 더 비교해 주세요.
        </div>
      )}
      {L.compared && firstDiff > 0 && (
        <div className="wc-sub">
          처음 다른 줄 {n(firstDiff)}줄 중 {n(L.rechecked)}줄을 두 길로 다시 읽었어요
          {L.settled > 0 ? ` — ${n(L.settled)}줄은 읽는 사이 바뀐 것이라 같아졌어요` : ''}
          {L.recheckError
            ? ` · 다시 읽기 실패(${codeText(L.recheckError)}) — 처음 읽은 값으로 셌어요`
            : L.notRechecked > 0
              ? ` · 나머지 ${n(L.notRechecked)}줄은 다시 못 읽어(한 번에 60줄까지 · 시간 모자람) 처음 읽은 값으로 셌어요`
              : ''}
        </div>
      )}
      {L.entryFallback !== null && L.entryFallback > 0 && (
        <div className="wc-sub">
          입력일이 비어 &apos;입력일 원문&apos;으로 채우던 줄 {n(L.entryFallback)}줄 — 새 길엔 그 칸이 없어, 바꾼 뒤 첫 [대조]에서 이 줄들이 한 번
          &apos;변경&apos;으로 잡혀요(정상).
        </div>
      )}
      {L.itRows !== null && (
        <div className="wc-sub">
          IT 품목(창구 IT 목록과 같은 이름) 줄 {n(L.itRows)}줄({L.itFrom === 'new' ? '새 길' : '옛 길'} 기준)
        </div>
      )}
      {(L.compared || r.scopes.length > 0) && <ColumnTable columns={L.columns} compared={L.compared} />}
    </section>
  );
}

function BillingSection({ r }: { r: WorksCompareResult }) {
  const B = r.billing;
  return (
    <section className="wc-sec">
      <h4 className="wc-h">청구 — IT 품목 · {r.month} 한 달</h4>
      <div className="wc-cards">
        <Card label="IT 청구 번호(/billings/ids, 모든 달)" read={B.ids} />
        <Card
          label="옛 길 IT 청구(모든 달)"
          read={B.oldItTotal !== null ? { ok: true, text: `${n(B.oldItTotal)}줄` } : B.old}
          warn={B.ids.ok && B.oldItTotal !== null && B.ids.rows !== B.oldItTotal}
        />
        <Card label={`옛 길 ${r.month}`} read={B.old} />
        <Card label={`새 길 ${r.month}`} read={B.new} />
        {B.compared && <NumCard label="옛 길에만 있는 번호" value={B.onlyOld} warn />}
        {B.compared && <NumCard label="새 길에만 있는 번호" value={B.onlyNew} warn />}
        {B.compared && <NumCard label="값이 다른 줄" value={B.valueRows} warn />}
        {B.compared && <NumCard label="모양만 다른 줄" value={B.formRows} warn />}
      </div>
      <div className="wc-sub">
        걸린 시간 — 옛 길 {sec(B.old.ms)}(청구 표 전체를 읽고 그 달만 골라냄 · 다시 읽기 없음) · 새 길 {sec(B.new.ms)}
        {B.new.ok && B.new.pages ? `(${n(B.new.pages)}쪽)` : ''} · 번호 목록 {sec(B.ids.ms)}
        {B.itFilter !== 'none' ? ` · IT 품목은 ${B.itFilter === 'new' ? '새 길' : '옛 길'} 임대리스트 품목으로 가림` : ''}
      </div>
      {(B.compared || r.scopes.length > 0) && <ColumnTable columns={B.columns} compared={B.compared} />}
    </section>
  );
}

function OddSection({ r }: { r: WorksCompareResult }) {
  if (r.oddFrom === null) return null;
  return (
    <section className="wc-sec">
      <h4 className="wc-h">IT 처럼 보이는데 창구 IT 목록에 없는 품목</h4>
      <div className="wc-sub">
        이 이름으로 등록된 기기의 청구는 새 창구의 &apos;IT 청구&apos;에서 빠져요({r.oddFrom === 'new' ? '새 길' : '옛 길'} 임대리스트 기준).
      </div>
      {r.oddItems.length === 0 ? (
        <div className="wc-none">없어요.</div>
      ) : (
        <div className="wc-table-wrap">
          <table className="wc-table m-cards">
            <thead>
              <tr>
                <th data-m="title">품목 이름</th>
                <th data-m="inline">줄</th>
                <th data-m="inline">임대 중</th>
              </tr>
            </thead>
            <tbody>
              {r.oddItems.map((o) => (
                <tr key={o.name}>
                  <td>{o.name}</td>
                  <td>{n(o.rows)}</td>
                  <td>{n(o.active)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.oddItemsMore > 0 && <div className="wc-sub">그 밖에 {n(r.oddItemsMore)}개 이름이 더 있어요.</div>}
        </div>
      )}
    </section>
  );
}

const LOOKUP_KIND_TEXT: Record<LookupCompareRow['kind'], string> = {
  asset: '자산번호로 찾기',
  serial: 'S/N 으로 찾기(적힌 그대로)',
  serial_plain: 'S/N 으로 찾기(하이픈·띄어쓰기 없이 붙여 적음)',
  none: '없는 번호·S/N(둘 다 없음이어야 함)',
  many: '사진으로 여러 대 한 번에 찾기',
  ids: '보낼 때 기록 번호로 다시 읽기',
  seq: '확인서 순번으로 읽기',
};

function LookupSection({ r }: { r: LookupCompareResult }) {
  const bad = r.rows.reduce((k, x) => k + x.oldMore + x.differ + x.valueDiff + x.newError, 0);
  const oldErr = r.rows.reduce((k, x) => k + x.oldError, 0);
  const tried = r.rows.reduce((k, x) => k + x.tried, 0);
  return (
    <section className="wc-sec">
      <h4 className="wc-h">반출·외부AS 임대리스트 찾기 — 같은 입력으로 두 길</h4>
      <div className="wc-sub">
        우리 사본에서 고른 {n(r.sampled)}줄로 {n(tried)}번 찾아 봤어요 · 지금 화면은 {r.live === 'open' ? '새 길' : '옛 길'}로 찾아요 · {readAtText(r.at)} · 전체{' '}
        {sec(r.ms)}
        {r.skipped > 0 ? ` · 시간이 모자라 ${n(r.skipped)}개는 못 해 봤어요` : ''}
      </div>
      {tried > 0 && bad === 0 && oldErr === 0 ? (
        <div className="wc-band wc-band-green">두 길이 찾은 기록이 모두 같아요{r.rows.some((x) => x.newMore > 0) ? '(새 길이 더 찾은 것만 있어요)' : ''} — 새 길로 옮겨도 돼요.</div>
      ) : tried > 0 ? (
        <div className="wc-band wc-band-amber">
          다른 결과가 {n(bad)}건{oldErr > 0 ? ` · 옛 길 오류 ${n(oldErr)}건` : ''} 있어요 — 옮기기 전에 확인이 필요해요.
        </div>
      ) : null}
      <div className="wc-table-wrap">
        <table className="wc-table m-cards">
          <thead>
            <tr>
              <th data-m="title">찾는 방법</th>
              <th data-m="inline">해 봄</th>
              <th data-m="inline">같음</th>
              <th data-m="inline">새 길이 더 찾음</th>
              <th data-m="inline">옛 길만 찾음</th>
              <th data-m="inline">서로 다름</th>
              <th data-m="inline">값 다름</th>
              <th data-m="inline">오류(옛/새)</th>
              <th data-m="sub">걸린 시간(옛/새)</th>
            </tr>
          </thead>
          <tbody>
            {r.rows.map((x) => (
              <tr key={x.kind}>
                <td>{LOOKUP_KIND_TEXT[x.kind]}</td>
                <td>{n(x.tried)}</td>
                <td className={x.tried > 0 && x.same === x.tried ? 'wc-tone-ok' : undefined}>{n(x.same)}</td>
                <td className={x.newMore > 0 ? 'wc-tone-warn' : undefined}>{n(x.newMore)}</td>
                <td className={x.oldMore > 0 ? 'wc-tone-bad' : undefined}>{n(x.oldMore)}</td>
                <td className={x.differ > 0 ? 'wc-tone-bad' : undefined}>{n(x.differ)}</td>
                <td className={x.valueDiff > 0 ? 'wc-tone-bad' : undefined}>{n(x.valueDiff)}</td>
                <td className={x.oldError + x.newError > 0 ? 'wc-tone-bad' : undefined}>
                  {n(x.oldError)} / {n(x.newError)}
                  {x.newErrorCodes.length ? ` (${x.newErrorCodes.map(codeText).join(', ')})` : ''}
                </td>
                <td>
                  {sec(x.oldMs)} / {sec(x.newMs)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="wc-sub">
        &apos;새 길이 더 찾음&apos;은 괜찮은 쪽이에요(예: 순번 앞에 0 이 붙어 적힌 기록까지 찾음). &apos;옛 길만 찾음&apos;·&apos;서로 다름&apos;·&apos;값 다름&apos;이 0 이어야
        옮겨요. 자산번호·S/N 값은 화면에 안 나오고 아무 데도 안 써요.
      </div>
    </section>
  );
}

function BillingFullSection({ r }: { r: BillingFullCompareResult }) {
  const bad = r.onlyOld + r.onlyNew + r.valueRows;
  const idsOff = r.ids.ok && r.ids.sameAsNew === false;
  return (
    <section className="wc-sec">
      <h4 className="wc-h">청구 전체(복합기 등 포함) — 번호마다 두 길</h4>
      <div className="wc-sub">
        지금 대조·반영은 청구를 {r.live === 'open' ? '새 길' : '옛 길'}로 읽어요 · {readAtText(r.at)} · 전체 {sec(r.ms)}
      </div>
      {r.fullScope === false ? (
        <div className="wc-band wc-band-red">
          새 창구의 청구 권한이 &quot;IT 청구만&quot;이에요 — 이대로 옮기면 복합기 등 IT 아닌 청구가 지워져서 옮기면 안 돼요.
        </div>
      ) : r.compared && bad === 0 && !idsOff ? (
        <div className="wc-band wc-band-green">
          두 길이 준 청구 {n(r.same + r.formRows)}줄이 번호까지 모두 같아요{r.formRows > 0 ? '(글자 모양만 다른 줄은 반영 때 같은 값이 돼요)' : ''} — 새 길로 옮겨도 돼요.
        </div>
      ) : r.compared ? (
        <div className="wc-band wc-band-amber">
          다른 줄이 {n(bad)}줄{idsOff ? ' · 번호 목록 수가 받은 줄 수와 달라요' : ''} 있어요 — 청구를 만드는 중이었을 수 있어 잠시 뒤 다시 눌러 보고, 그래도 다르면 옮기지 않아요.
        </div>
      ) : null}
      <div className="wc-cards">
        <Card label="옛 길 청구 전체" read={r.old} />
        <Card label="새 길 청구 전체" read={r.new} />
        <Card label="번호 목록(/billings/ids)" read={r.ids} warn={idsOff} />
        {r.compared && <NumCard label="같은 줄" value={r.same} />}
        {r.compared && <NumCard label="옛 길에만 있는 번호" value={r.onlyOld} warn />}
        {r.compared && <NumCard label="새 길에만 있는 번호" value={r.onlyNew} warn />}
        {r.compared && <NumCard label="값이 다른 줄" value={r.valueRows} warn />}
        {r.compared && <NumCard label="모양만 다른 줄" value={r.formRows} />}
      </div>
      <div className="wc-sub">
        걸린 시간 — 옛 길 {sec(r.old.ms)} · 새 길 {sec(r.new.ms)}
        {r.new.ok && r.new.pages ? `(${n(r.new.pages)}쪽)` : ''} · 번호 목록 {sec(r.ids.ms)} · 금액·번호·거래처 값은 화면에 안 나오고 아무 데도 안 써요.
      </div>
      {r.compared && <ColumnTable columns={r.columns} compared={r.compared} />}
    </section>
  );
}

export default function WorksSourceCompareBox() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<WorksCompareOutcome | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupOutcome, setLookupOutcome] = useState<LookupCompareOutcome | null>(null);
  const [billBusy, setBillBusy] = useState(false);
  const [billOutcome, setBillOutcome] = useState<BillingFullCompareOutcome | null>(null);

  async function runBilling() {
    if (billBusy) return;
    setBillBusy(true);
    try {
      setBillOutcome(await runWorksBillingCompare());
    } catch {
      setBillOutcome({ ok: false, code: 'client', message: '청구 비교 결과를 못 받았어요. 잠시 뒤 다시 눌러 주세요.' });
    } finally {
      setBillBusy(false);
    }
  }

  async function runLookup() {
    if (lookupBusy) return;
    setLookupBusy(true);
    try {
      setLookupOutcome(await runWorksLookupCompare());
    } catch {
      setLookupOutcome({ ok: false, code: 'client', message: '찾기 비교 결과를 못 받았어요. 잠시 뒤 다시 눌러 주세요.' });
    } finally {
      setLookupBusy(false);
    }
  }

  async function run() {
    if (busy) return;
    setBusy(true);
    try {
      setOutcome(await runWorksSourceCompare());
    } catch {
      setOutcome({ ok: false, code: 'client', message: '비교 결과를 못 받았어요. 잠시 뒤 다시 눌러 주세요.' });
    } finally {
      setBusy(false);
    }
  }

  const result = outcome && outcome.ok ? outcome.result : null;
  const scopeOffNames = result
    ? [...new Set(result.lease.columns.filter((c) => c.state === 'scope_off' && c.scope).map((c) => c.scope as string))]
    : [];

  return (
    <div className="panel wc-box">
      <button type="button" className="wc-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="wc-caret">{open ? '▾' : '▸'}</span>
        <span className="wc-head-text">
          <strong>🔎 옛 길·새 길 비교</strong>
          <small>
            ERP(firstoa-works) 임대리스트·청구를 지금 길과 새 읽기 전용 창구로 같은 때 읽어 줄 수와 다른 칸만 세어 봐요 — 값은 안 보이고 아무
            데도 안 써요(옮기는 동안만 있는 상자)
          </small>
        </span>
      </button>

      {open && (
        <div className="wc-body">
          <div className="wc-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={run}>
              {outcome ? '🔄 다시 비교' : '비교하기'}
            </button>
            {busy && <span className="wc-busy">두 길로 임대리스트·청구를 읽고 있어요 — 1~3분쯤 걸려요</span>}
            {result && !busy && <span className="wc-time">{readAtText(result.at)} · 전체 {sec(result.ms)}</span>}
            <button type="button" className="btn" disabled={lookupBusy} onClick={runLookup}>
              {lookupOutcome ? '🔄 찾기 다시 비교' : '찾기 비교'}
            </button>
            {lookupBusy && <span className="wc-busy">반출·외부AS 찾기를 두 길로 해 보고 있어요 — 1분쯤 걸려요</span>}
            <button type="button" className="btn" disabled={billBusy} onClick={runBilling}>
              {billOutcome ? '🔄 청구 전체 다시 비교' : '청구 전체 비교'}
            </button>
            {billBusy && <span className="wc-busy">청구 전체를 두 길로 읽고 있어요 — 1~3분쯤 걸려요</span>}
          </div>

          {billOutcome && !billOutcome.ok && !billBusy && (
            <div className={`wc-band ${billOutcome.code === 'busy' || billOutcome.code === 'works_no_key' ? 'wc-band-amber' : 'wc-band-red'}`}>
              {billOutcome.message}
            </div>
          )}
          {billOutcome && billOutcome.ok && <BillingFullSection r={billOutcome.result} />}

          {lookupOutcome && !lookupOutcome.ok && !lookupBusy && (
            <div className={`wc-band ${lookupOutcome.code === 'busy' || lookupOutcome.code === 'works_no_key' ? 'wc-band-amber' : 'wc-band-red'}`}>
              {lookupOutcome.message}
            </div>
          )}
          {lookupOutcome && lookupOutcome.ok && <LookupSection r={lookupOutcome.result} />}

          {outcome && !outcome.ok && !busy && (
            <div className={`wc-band ${outcome.code === 'works_no_key' || outcome.code === 'busy' ? 'wc-band-amber' : 'wc-band-red'}`}>
              {outcome.message}
            </div>
          )}

          {result && (
            <>
              <section className="wc-sec">
                <h4 className="wc-h">새 창구 열쇠에 켜진 묶음</h4>
                {result.meError ? (
                  <div className="wc-band wc-band-red">열쇠를 확인하지 못했어요 — {readText(result.meError)}</div>
                ) : (
                  <div className="wc-chips">
                    {result.scopes.length === 0 ? (
                      <span className="wc-none">켜진 묶음이 없어요</span>
                    ) : (
                      result.scopes.map((sc) => (
                        <span key={sc} className="wc-chip">
                          {sc}
                        </span>
                      ))
                    )}
                  </div>
                )}
                {!result.meError && scopeOffNames.length > 0 && (
                  <div className="wc-band wc-band-amber">
                    {scopeOffNames.join(' · ')} 묶음이 꺼져 있어요 — 이대로 새 길로 바꾸면 아래 &apos;묶음 꺼짐&apos; 칸(담당자·연락처·주소·기본금액)이
                    비어요. 경영지원에 켜 달라고 부탁한 뒤에 옮겨요.
                  </div>
                )}
              </section>
              <LeaseSection r={result} />
              <BillingSection r={result} />
              <OddSection r={result} />
              <div className="wc-foot">
                이 비교는 읽기만 해요 — 임대리스트·청구·ERP 어디에도 안 써요. 지금 새 길로 읽는 곳은 반출·외부AS 임대리스트 찾기와 청구 대조이고, 임대리스트 대조는 아직 옛 길이에요.
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
