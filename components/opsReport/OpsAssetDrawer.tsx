'use client';

import { useEffect, useState } from 'react';
import { saveOpsReportAssets } from '@/app/ops-report/actions';
import { isBlank } from '@/lib/opsReport/blank';
import { isMonthPeriod, periodLabel } from '@/lib/opsReport/period';
import { applyAssets, assetMismatch, assetRows, assetText } from '@/lib/opsReport/sections';
import { OPS_ASSET_KEYS, OPS_COUNT_MAX, OPS_REASON_MAX, type OpsAssetEdits, type OpsAssetKey, type OpsAuto, type OpsLineKind, type OpsManual, type OpsReportRecord, type OpsWriteResult } from '@/lib/opsReport/types';
import OpsChangeList, { assetLabel, ChangesButton } from './OpsChangeList';
import OpsDrawer, { kstWhen, NameField, reachFail, type DrawerMsg } from './OpsDrawer';

/**
 * 관리 자산 변동 현황 편집 창 — 네 칸 모두 지금 값이 든 입력칸과 사유 칸이 처음부터 보임. **바꾼 칸만** 저장(안 건드린 칸은 저장을 막지 않음).
 * 자동 집계 값과 손으로 적은 값을 나란히 보이고 [자동값으로]로 되돌림. 임대리스트·ITAS 는 안 바뀜(보고서에 나가는 값만).
 * [저장]은 늘 눌리고, 덜 적은 칸이 있으면 그 칸으로 옮기고 까닭을 보임. 저장된 보고서가 없으면 저장할 때 초안부터(prepare).
 * 사유·이력 규칙 = lib/opsReport/sections.ts(서버가 같은 함수로 저장). 빈 양식 보고서(auto.blank)는 견줄 자동값이 없어 사유 선택 — 비운 칸은 '미입력', 0 을 적으면 0대.
 */

/** text = 입력칸 글자(안 건드렸으면 없음 → 지금 값) · toAuto = 자동 집계로 되돌리는 중 */
type Edit = { text?: string; reason: string; toAuto?: boolean };

/** '3'·'+3'·'-2'·'37대' → 수(대비만 음수). 아니면 null */
function numOf(key: OpsAssetKey, s: string): number | null {
  const t = s.replace(/[,\s]/g, '').replace(/대$/, '').replace(/^\+/, '').replace(/^−/, '-');
  if (!/^-?\d{1,6}$/.test(t)) return null;
  const n = Number(t);
  return Math.abs(n) <= OPS_COUNT_MAX && (key === 'assetDiff' || n >= 0) ? n : null;
}
const inputText = (v: number | null): string => (v == null ? '' : String(v));
const fieldId = (key: OpsAssetKey, part: 'n' | 'why'): string => `opr-as-${key}-${part}`;

type Props = {
  report: OpsReportRecord | null;
  company: string;
  period: string;
  /** 상세 이력 보정까지 반영한 값(lines.finalOf) — 서버도 같은 값으로 저장 */
  auto: OpsAuto;
  /** 먼저 갈 칸(본문의 숫자를 눌러 열었을 때) */
  at?: OpsAssetKey;
  by: string;
  onBy: (v: string) => void;
  prepare: () => Promise<OpsWriteResult>;
  onClose: () => void;
  onChanged: (r: OpsReportRecord) => void;
};

export default function OpsAssetDrawer({ report, company, period, auto, at, by, onBy, prepare, onClose, onChanged }: Props) {
  const [edits, setEdits] = useState<Partial<Record<OpsAssetKey, Edit>>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<DrawerMsg>(null);
  /** [저장]을 한 번 눌렀나 — 그때부터 덜 적은 칸을 빨갛게 */
  const [tried, setTried] = useState(false);
  const [needName, setNeedName] = useState(0);

  const manual: OpsManual = report?.manual ?? {};
  const readOnly = report?.status === 'final';
  const blank = isBlank(auto);

  useEffect(() => {
    if (at) document.getElementById(fieldId(at, 'n'))?.focus();
  }, [at]);

  /** 그 칸을 바꿨나 — now = 안 고쳤을 때 나갈 값 */
  const changed = (key: OpsAssetKey, now: number | null): boolean => {
    const e = edits[key];
    if (!e) return false;
    if (e.toAuto || e.reason.trim()) return true;
    if (e.text === undefined) return false;
    const n = numOf(key, e.text);
    return n === null ? e.text.trim() !== '' || now != null : n !== now;
  };
  const valueOf = (key: OpsAssetKey, now: number | null): number | null => (edits[key]?.toAuto ? null : numOf(key, edits[key]?.text ?? inputText(now)));
  /** 다 적은 칸만 넣어 본 결과(화면 미리 보기) */
  const previewOf = (keys: OpsAssetKey[], now: (k: OpsAssetKey) => number | null): OpsManual => {
    const ok: OpsAssetEdits = {};
    for (const k of keys) if (edits[k]!.toAuto || valueOf(k, now(k)) !== null) ok[k] = { value: valueOf(k, now(k)), reason: '미리 봄' };
    const r = applyAssets(auto, manual, ok, '', '');
    return r.ok ? r.manual : manual;
  };

  // 대비는 나머지 세 칸을 고치면 같이 바뀌는 값이라 먼저 세 칸을 넣어 본 뒤의 값과 견줌
  const saved = assetRows(auto, manual);
  const savedNow = (k: OpsAssetKey): number | null => saved.find((r) => r.key === k)!.shown;
  const three = OPS_ASSET_KEYS.filter((k) => k !== 'assetDiff' && changed(k, savedNow(k)));
  const diffNow = assetRows(auto, previewOf(three, savedNow)).find((r) => r.key === 'assetDiff')!.shown;
  const nowOf = (k: OpsAssetKey): number | null => (k === 'assetDiff' ? diffNow : savedNow(k));
  const keys = OPS_ASSET_KEYS.filter((k) => changed(k, nowOf(k)));
  const dirty = keys.length > 0;
  const preview = previewOf(keys, nowOf);
  const rows = assetRows(auto, preview);
  const mismatch = assetMismatch(auto, preview);

  const why = (key: OpsAssetKey): string => (key === 'assetDiff' ? '조정 근거' : '수정 사유');
  /** 저장을 막는 까닭과 갈 칸(없으면 null) */
  const problemOf = (key: OpsAssetKey): { part: 'n' | 'why'; text: string } | null => {
    const e = edits[key];
    if (!e || e.toAuto || !keys.includes(key)) return null;
    if (valueOf(key, nowOf(key)) === null) {
      if (!(e.text ?? '').trim()) return { part: 'n', text: '수량을 적어 주세요' };
      return { part: 'n', text: key === 'assetDiff' ? '정수로 적어 주세요(줄었으면 -2처럼)' : '0 이상의 정수로 적어 주세요' };
    }
    if (!blank && Array.from(e.reason.trim()).length < 2) return { part: 'why', text: `${why(key)}를 2자 이상 적어 주세요` };
    return null;
  };

  const put = (key: OpsAssetKey, patch: Partial<Edit> | null) => {
    setMsg(null);
    setEdits((cur) => {
      const next = { ...cur };
      if (patch) next[key] = { ...(cur[key] ?? { reason: '' }), ...patch };
      else delete next[key];
      return next;
    });
  };

  const close = () => {
    if (dirty && !window.confirm('고친 내용을 저장하지 않고 닫을까요?')) return;
    onClose();
  };

  const save = async () => {
    if (!dirty) {
      setMsg({ kind: 'err', text: '바꾼 값이 없어요 — 고칠 칸의 수량과 사유를 적은 뒤 저장해 주세요' });
      return;
    }
    const bad = keys.find((k) => problemOf(k));
    if (bad) {
      const p = problemOf(bad)!;
      setTried(true);
      setMsg({ kind: 'err', text: `${assetLabel(bad, period)} — ${p.text}` });
      document.getElementById(fieldId(bad, p.part))?.focus();
      return;
    }
    const payload: OpsAssetEdits = {};
    for (const k of keys) payload[k] = { value: valueOf(k, nowOf(k)), reason: edits[k]!.reason };
    setBusy(true);
    setMsg(null);
    try {
      const ready = await prepare();
      const r = ready.ok ? await saveOpsReportAssets({ id: ready.report.id, rev: ready.report.rev, edits: payload, by }) : ready;
      if (r.ok) {
        onChanged(r.report);
        setEdits({});
        setTried(false);
        const same = ready.ok && r.report.rev === ready.report.rev;
        setMsg({ kind: 'ok', text: same ? '이미 저장된 값과 같아요' : `저장했어요 — ${keys.map((k) => assetLabel(k, period)).join(', ')}. 보고서와 요약 카드에 반영됐어요` });
        return;
      }
      if (r.report) onChanged(r.report);
      setMsg({ kind: 'err', text: r.error });
      if (r.code === 'no_name') setNeedName((n) => n + 1);
    } catch (err) {
      setMsg({ kind: 'err', text: reachFail(err, '적은 값은 그대로 있어요') });
    } finally {
      setBusy(false);
    }
  };

  const last = isMonthPeriod(period) ? '앞 달' : '앞 해';
  /** 상세 이력을 줄별로 보정했으면 '자동' 값에 그 보정이 들어 있음(auto = lines.finalOf) */
  const fixed = (kind: OpsLineKind): string => (manual.fixes?.some((f) => f.kind === kind) ? ' · 상세 이력 보정 반영' : '');
  const autoWhy = (key: OpsAssetKey): string => {
    if (key === 'assetTotal') return (auto.assets.state !== 'ok' ? '임대리스트에서 이 업체를 못 찾음' : auto.assets.via === 'hand' ? '임대리스트에 없어 손으로 더한 것만' : '임대리스트에서 센 대수') + fixed('now');
    if (key === 'assetDiff') return auto.assetsPrev ? `${last} 보고서 ${assetText('assetTotal', auto.assetsPrev.total)}와 견줌` : `${last} 보고서가 없어 신규 − 회수로 셈`;
    return (auto.assetMove ? `${last} 보고서와 자산번호를 견줌` : `${last} 보고서가 없어 견줄 수 없음`) + fixed(key === 'assetNew' ? 'new' : 'out');
  };

  return (
    <OpsDrawer
      title={readOnly ? '관리 자산 변동 현황 — 변경 이력' : '관리 자산 변동 현황 수정'}
      sub={`${company} · ${periodLabel(period)}`}
      busy={busy}
      onClose={close}
      note={msg}
      footer={
        readOnly ? undefined : (
          <>
            <NameField by={by} onBy={onBy} need={needName} />
            <span className="opr-dw-btns">
              <ChangesButton manual={manual} part="asset" />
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
      ) : blank ? (
        <div className="opr-band info">빈 양식 보고서예요 — 적은 수량이 그대로 보고서에 나가요(사유는 선택). 실제로 0대면 0을 적어 주세요 — 비워 두면 '미입력'으로 나가요.</div>
      ) : (
        <div className="opr-band info">고칠 칸만 수량과 사유를 적고 저장하세요. 손으로 적은 값은 이 보고서에만 나가고, 임대리스트와 ITAS 는 바뀌지 않아요.</div>
      )}

      <ul className="opr-sec-list">
        {rows.map((r) => {
          const e = edits[r.key];
          const was = saved.find((x) => x.key === r.key)!;
          const label = assetLabel(r.key, period);
          const mine = keys.includes(r.key);
          const p = problemOf(r.key);
          // 잘못 적은 숫자는 바로, 안 적은 사유는 [저장]을 누른 뒤부터
          const no = p && (tried || (p.part === 'n' && (e?.text ?? '').trim() !== '')) ? p : null;
          return (
            <li key={r.key}>
              <div className="opr-sec-top">
                <div className="opr-sec-nm">
                  <b>{label}</b>
                  <span className={`opr-src ${was.own != null ? 'own' : was.auto != null ? 'auto' : 'none'}`}>{was.own != null ? '수동' : was.auto != null ? (blank ? '목록' : '자동') : blank ? '미입력' : '확인 필요'}</span>
                  {mine ? <small>저장 전</small> : null}
                </div>
                <strong>{assetText(r.key, r.shown)}</strong>
              </div>
              <dl className="opr-sec-src">
                <dt>{blank ? '목록으로 센 수' : '자동 집계'}</dt>
                <dd>
                  {assetText(r.key, r.auto)} <small>{blank ? '부록 2 에 적은 자산 줄로 셈(없으면 확인 필요)' : autoWhy(r.key)}</small>
                </dd>
                {was.own != null ? (
                  <>
                    <dt>손으로 적음</dt>
                    <dd>
                      {assetText(r.key, was.own)}{' '}
                      <small>
                        {was.meta ? `${was.meta.by || '이름 없음'} · ${kstWhen(was.meta.at)} · ${why(r.key)}: ${was.meta.reason}` : '사유를 받기 전에 저장한 값'}
                        {was.meta && was.meta.auto !== r.auto ? ` · 적을 때 자동 집계는 ${assetText(r.key, was.meta.auto)}였어요` : ''}
                      </small>
                    </dd>
                  </>
                ) : null}
              </dl>
              {readOnly ? null : (
                <div className="opr-sec-edit">
                  {e?.toAuto ? (
                    <p>저장하면 손으로 적은 값을 지우고 자동 집계({assetText(r.key, r.auto)})를 따라요.</p>
                  ) : (
                    <>
                      <label className="opr-field n">
                        <span>{r.key === 'assetDiff' ? '대비(대)' : '수량(대)'}</span>
                        <input
                          className="opr-input"
                          id={fieldId(r.key, 'n')}
                          inputMode={r.key === 'assetDiff' ? 'text' : 'numeric'}
                          aria-label={`${label} 값`}
                          aria-invalid={no?.part === 'n'}
                          disabled={busy}
                          maxLength={8}
                          placeholder={r.key === 'assetDiff' ? '예: -2' : '예: 37'}
                          value={e?.text ?? inputText(nowOf(r.key))}
                          onChange={(x) => put(r.key, { text: x.target.value })}
                        />
                      </label>
                      <label className="opr-field">
                        <span>
                          {why(r.key)}
                          {mine ? (blank ? '(선택)' : '(필수)') : ''}
                        </span>
                        <input
                          className="opr-input"
                          id={fieldId(r.key, 'why')}
                          aria-label={`${label} 사유`}
                          aria-invalid={no?.part === 'why'}
                          disabled={busy}
                          maxLength={OPS_REASON_MAX}
                          placeholder={r.key === 'assetDiff' ? '예: 11월 실사표로 다시 셈' : '예: 11월 실사에서 2대 추가 확인'}
                          value={e?.reason ?? ''}
                          onChange={(x) => put(r.key, { reason: x.target.value })}
                        />
                      </label>
                    </>
                  )}
                  {mine ? (
                    <button type="button" className="btn btn-ghost" disabled={busy} aria-label={`${label} 고치기 취소`} onClick={() => put(r.key, null)}>
                      수정 취소
                    </button>
                  ) : was.own != null ? (
                    <button type="button" className="btn btn-ghost" disabled={busy} aria-label={`${label} 자동값으로`} onClick={() => put(r.key, { text: undefined, reason: '', toAuto: true })}>
                      {blank ? '비우기(미입력)' : '자동값으로'}
                    </button>
                  ) : null}
                  {no ? <p className="bad">{no.text}</p> : null}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {mismatch ? <div className="opr-band warn">숫자가 서로 안 맞아요 — {mismatch}. 맞는 값인지 확인해 주세요(그대로 저장할 수는 있어요).</div> : null}

      <OpsChangeList manual={manual} part="asset" company={company} period={period} />
    </OpsDrawer>
  );
}
