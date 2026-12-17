'use client';

import { useState } from 'react';
import { saveOpsReportAssets } from '@/app/ops-report/actions';
import { isMonthPeriod, periodLabel } from '@/lib/opsReport/period';
import { applyAssets, assetMismatch, assetRows, assetText } from '@/lib/opsReport/sections';
import { OPS_COUNT_MAX, OPS_REASON_MAX, type OpsAssetEdits, type OpsAssetKey, type OpsAuto, type OpsReportRecord } from '@/lib/opsReport/types';
import OpsChangeList, { assetLabel, ChangesButton } from './OpsChangeList';
import OpsDrawer, { kstWhen, NameField } from './OpsDrawer';

/**
 * 관리 자산 변동 현황 편집 창 — 네 칸마다 자동 집계 값과 손으로 적은 값을 나란히 보이고, [수정]으로 수량·사유를 적음([자동값으로]는 되돌리기).
 * 임대리스트·ITAS 는 안 바뀜(보고서에 나가는 값만). 사유·이력 규칙 = lib/opsReport/sections.ts(서버가 같은 함수로 저장).
 */

/** text = 입력칸 글자 · toAuto = 자동 집계로 되돌리는 중 */
type Edit = { text: string; reason: string; toAuto?: boolean };

/** '3'·'+3'·'-2' → 수(대비만 음수). 아니면 null */
function numOf(key: OpsAssetKey, s: string): number | null {
  const t = s.replace(/[,\s]/g, '').replace(/^\+/, '').replace(/^−/, '-');
  if (!/^-?\d{1,6}$/.test(t)) return null;
  const n = Number(t);
  return Math.abs(n) <= OPS_COUNT_MAX && (key === 'assetDiff' || n >= 0) ? n : null;
}

export default function OpsAssetDrawer({ report, auto, by, onBy, onClose, onChanged }: { report: OpsReportRecord; auto: OpsAuto; by: string; onBy: (v: string) => void; onClose: () => void; onChanged: (r: OpsReportRecord) => void }) {
  const [edits, setEdits] = useState<Partial<Record<OpsAssetKey, Edit>>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const { manual, period } = report;
  const readOnly = report.status === 'final';
  const rows = assetRows(auto, manual);
  const keys = Object.keys(edits) as OpsAssetKey[];
  const dirty = keys.length > 0;

  const put = (key: OpsAssetKey, e: Edit | null) => {
    setMsg(null);
    setEdits((cur) => {
      const next = { ...cur };
      if (e) next[key] = e;
      else delete next[key];
      return next;
    });
  };

  const payload: OpsAssetEdits = {};
  for (const k of keys) payload[k] = { value: edits[k]!.toAuto ? null : numOf(k, edits[k]!.text), reason: edits[k]!.reason };
  const ready = keys.every((k) => edits[k]!.toAuto || (payload[k]!.value !== null && Array.from(edits[k]!.reason.trim()).length >= 2));
  // 저장하면 나갈 값으로 네 칸이 서로 맞는지 미리 봄(다 적은 칸만)
  const filled = Object.fromEntries(keys.filter((k) => edits[k]!.toAuto || payload[k]!.value !== null).map((k) => [k, { ...payload[k]!, reason: '미리 봄' }])) as OpsAssetEdits;
  const preview = applyAssets(auto, manual, filled, '', '');
  const mismatch = assetMismatch(auto, preview.ok ? preview.manual : manual);

  const close = () => {
    if (dirty && !window.confirm('고친 내용을 저장하지 않고 닫을까요?')) return;
    onClose();
  };

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await saveOpsReportAssets({ id: report.id, rev: report.rev, edits: payload, by });
      if (r.ok) {
        onChanged(r.report);
        setEdits({});
        setMsg({ kind: 'ok', text: '저장했어요' });
        return;
      }
      if (r.report) onChanged(r.report);
      setMsg({ kind: 'err', text: r.error });
    } catch {
      setMsg({ kind: 'err', text: '서버에 닿지 못했어요 — 잠시 뒤 다시 저장해 주세요(적은 값은 그대로 있어요)' });
    } finally {
      setBusy(false);
    }
  };

  const last = isMonthPeriod(period) ? '앞 달' : '앞 해';
  const autoWhy = (key: OpsAssetKey): string => {
    if (key === 'assetTotal') return auto.assets.state === 'ok' ? '임대리스트에서 센 대수' : '임대리스트에서 이 업체를 못 찾음';
    if (key === 'assetDiff') return auto.assetsPrev ? `${last} 보고서 ${assetText('assetTotal', auto.assetsPrev.total)}와 견줌` : `${last} 보고서가 없어 신규 − 회수로 셈`;
    return auto.assetMove ? `${last} 보고서와 자산번호를 견줌` : `${last} 보고서가 없어 견줄 수 없음`;
  };

  return (
    <OpsDrawer
      title={readOnly ? '관리 자산 변동 현황 — 변경 이력' : '관리 자산 변동 현황 수정'}
      sub={`${report.companyName} · ${periodLabel(period)}`}
      busy={busy}
      onClose={close}
      footer={
        readOnly ? undefined : (
          <>
            <NameField by={by} onBy={onBy} />
            <span className="opr-dw-btns">
              <ChangesButton manual={manual} part="asset" />
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={close}>
                {dirty ? '취소' : '닫기'}
              </button>
              <button type="button" className="btn btn-primary" disabled={busy || !dirty || !ready} onClick={() => void save()}>
                {busy ? '저장 중…' : '저장'}
              </button>
            </span>
          </>
        )
      }
    >
      {msg ? (
        <div className={`opr-msg ${msg.kind}`} role={msg.kind === 'err' ? 'alert' : 'status'}>
          {msg.text}
        </div>
      ) : null}
      {readOnly ? <div className="opr-band good">확정한 보고서라 고칠 수 없어요 — 고치려면 먼저 [확정 풀기].</div> : <div className="opr-band info">손으로 적은 값은 이 보고서에만 나가요. 임대리스트와 ITAS 는 바뀌지 않아요.</div>}

      <ul className="opr-sec-list">
        {rows.map((r) => {
          const e = edits[r.key];
          const label = assetLabel(r.key, period);
          const why = r.key === 'assetDiff' ? '조정 근거' : '수정 사유';
          const bad = !!e && !e.toAuto && e.text.trim() !== '' && numOf(r.key, e.text) === null;
          return (
            <li key={r.key}>
              <div className="opr-sec-top">
                <div className="opr-sec-nm">
                  <b>{label}</b>
                  <span className={`opr-src ${r.own != null ? 'own' : r.auto != null ? 'auto' : 'none'}`}>{r.own != null ? '수동' : r.auto != null ? '자동' : '확인 필요'}</span>
                </div>
                <strong>{assetText(r.key, r.shown)}</strong>
                {readOnly || e ? null : (
                  <span className="opr-sec-btns">
                    {r.own != null ? (
                      <button type="button" className="btn btn-ghost" disabled={busy} aria-label={`${label} 자동값으로`} onClick={() => put(r.key, { text: '', reason: '', toAuto: true })}>
                        자동값으로
                      </button>
                    ) : null}
                    <button type="button" className="btn btn-ghost" disabled={busy} aria-label={`${label} 수정`} onClick={() => put(r.key, { text: r.shown == null ? '' : String(r.shown), reason: '' })}>
                      수정
                    </button>
                  </span>
                )}
              </div>
              <dl className="opr-sec-src">
                <dt>자동 집계</dt>
                <dd>
                  {assetText(r.key, r.auto)} <small>{autoWhy(r.key)}</small>
                </dd>
                {r.own != null ? (
                  <>
                    <dt>손으로 적음</dt>
                    <dd>
                      {assetText(r.key, r.own)}{' '}
                      <small>
                        {r.meta ? `${r.meta.by || '이름 없음'} · ${kstWhen(r.meta.at)} · ${why}: ${r.meta.reason}` : '사유를 받기 전에 저장한 값'}
                        {r.meta && r.meta.auto !== r.auto ? ` · 적을 때 자동 집계는 ${assetText(r.key, r.meta.auto)}였어요` : ''}
                      </small>
                    </dd>
                  </>
                ) : null}
              </dl>
              {e ? (
                <div className="opr-sec-edit">
                  {e.toAuto ? (
                    <p>저장하면 손으로 적은 값을 지우고 자동 집계({assetText(r.key, r.auto)})를 따라요.</p>
                  ) : (
                    <>
                      <label className="opr-field n">
                        <span>{r.key === 'assetDiff' ? '대비(대)' : '수량(대)'}</span>
                        <input className="opr-input" inputMode={r.key === 'assetDiff' ? 'text' : 'numeric'} aria-label={`${label} 값`} aria-invalid={bad} autoFocus maxLength={8} placeholder={r.key === 'assetDiff' ? '예: -2' : '예: 37'} value={e.text} onChange={(x) => put(r.key, { ...e, text: x.target.value })} />
                      </label>
                      <label className="opr-field">
                        <span>{why}(필수)</span>
                        <input className="opr-input" aria-label={`${label} 사유`} maxLength={OPS_REASON_MAX} placeholder={r.key === 'assetDiff' ? '예: 11월 실사표로 다시 셈' : '예: 11월 실사에서 2대 추가 확인'} value={e.reason} onChange={(x) => put(r.key, { ...e, reason: x.target.value })} />
                      </label>
                    </>
                  )}
                  <button type="button" className="btn btn-ghost" disabled={busy} aria-label={`${label} 고치기 취소`} onClick={() => put(r.key, null)}>
                    수정 취소
                  </button>
                  {bad ? <p className="bad">{r.key === 'assetDiff' ? '정수로 적어 주세요(줄었으면 -2처럼)' : '0 이상의 정수로 적어 주세요'}</p> : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {mismatch ? <div className="opr-band warn">숫자가 서로 안 맞아요 — {mismatch}. 맞는 값인지 확인해 주세요(그대로 저장할 수는 있어요).</div> : null}

      <OpsChangeList manual={manual} part="asset" period={period} />
    </OpsDrawer>
  );
}
