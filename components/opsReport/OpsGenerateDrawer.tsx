'use client';

import { useState } from 'react';
import { createBlankOpsReport } from '@/app/ops-report/actions';
import { isMonthPeriod, periodLabel } from '@/lib/opsReport/period';
import type { OpsManageRow } from '@/lib/opsReport/types';
import OpsDrawer, { NameField, reachFail, type DrawerMsg } from './OpsDrawer';

/**
 * [월간 보고서 생성] 고르기 창(2026-12-24 사용자 작업서 "신규 업체 수동 등록 및 빈 월간 보고서 생성").
 * - 자동 취합 보고서 = 예전 그대로(ITAS 접수·임대리스트·고객 환경 점검으로 초안 — 목록의 onAuto).
 * - 빈 양식으로 작성 = 등록(사용 중) 업체 하나를 골라 ITAS 없이 같은 디자인의 빈 보고서(서버 query.createOpsBlankReport) → 만든 뒤 상세로 가서 바로 수정.
 *   그 달 보고서가 이미 있는 업체·통합 보고서·묶인 지점은 고를 수 없음(같은 업체·같은 달은 하나 — 서버도 막음).
 */

type Props = {
  period: string;
  rows: readonly OpsManageRow[];
  /** 목록에서 고른 업체(있으면 먼저 골라 둠) */
  company: string;
  autoTarget: string;
  autoBlock: string;
  by: string;
  onBy: (v: string) => void;
  onAuto: () => void;
  onClose: () => void;
  /** 빈 양식을 만든 뒤 — 그 업체 상세로 */
  onBlank: (key: string) => void;
};

/** 빈 양식으로 만들 수 없는 까닭('' = 됨) */
function blankNo(r: OpsManageRow): string {
  if (r.reg !== 'active') return r.reg === 'stopped' ? '등록 중지' : '등록 안 한 업체';
  if (r.memberOf) return `통합 「${r.memberOf}」에 묶인 지점`;
  if (r.branches) return '통합 보고서(자동 취합만)';
  if (r.report) return `이미 보고서 있음(${r.report.blank ? '빈 양식' : '자동 취합'})`;
  return '';
}

export default function OpsGenerateDrawer({ period, rows, company, autoTarget, autoBlock, by, onBy, onAuto, onClose, onBlank }: Props) {
  const month = isMonthPeriod(period);
  const [how, setHow] = useState<'auto' | 'blank'>('auto');
  const list = [...rows]
    .filter((r) => r.reg === 'active' || r.report)
    .sort((a, b) => Number(!!blankNo(a)) - Number(!!blankNo(b)) || Number(!a.manual) - Number(!b.manual) || a.name.localeCompare(b.name, 'ko'));
  const first = list.find((r) => r.key === company && !blankNo(r))?.key ?? '';
  const [pick, setPick] = useState(first);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<DrawerMsg>(null);
  const [needName, setNeedName] = useState(0);

  const go = async () => {
    if (how === 'auto') {
      if (autoBlock) return setMsg({ kind: 'err', text: autoBlock });
      onAuto();
      return;
    }
    if (!month) return setMsg({ kind: 'err', text: '빈 양식은 월간 보고서만 만들 수 있어요 — 기간을 월로 골라 [조회]한 뒤 다시 해 주세요' });
    const row = list.find((r) => r.key === pick);
    if (!row) return setMsg({ kind: 'err', text: '빈 양식으로 만들 업체를 골라 주세요' });
    const no = blankNo(row);
    if (no) return setMsg({ kind: 'err', text: `${row.name} — ${no}라 빈 양식으로 만들 수 없어요` });
    setBusy(true);
    setMsg(null);
    try {
      const r = await createBlankOpsReport({ companyKey: row.key, period, by });
      if (r.ok) {
        onBlank(row.key);
        return;
      }
      setMsg({ kind: 'err', text: r.error });
      if (r.code === 'no_name') setNeedName((n) => n + 1);
    } catch (err) {
      setMsg({ kind: 'err', text: reachFail(err, '만든 것 없음') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <OpsDrawer
      title="월간 보고서 생성"
      sub={periodLabel(period)}
      busy={busy}
      onClose={onClose}
      note={msg}
      footer={
        <>
          <NameField by={by} onBy={onBy} need={needName} />
          <span className="opr-dw-btns">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void go()}>
              {busy ? '만드는 중…' : how === 'auto' ? '자동 취합으로 생성' : '빈 양식 만들기'}
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
              취소
            </button>
          </span>
        </>
      }
    >
      <div className="opr-gen" role="radiogroup" aria-label="생성 방식">
        <label className={`opr-gen-opt${how === 'auto' ? ' on' : ''}`}>
          <input type="radio" name="opr-gen" checked={how === 'auto'} disabled={busy} onChange={() => setHow('auto')} />
          <span>
            <b>자동 취합 보고서</b>
            <small>ITAS 접수·임대리스트·고객 환경 점검으로 초안을 만들어요(지금까지와 같음). 대상: {autoTarget}</small>
            {autoBlock ? <small className="warn">지금은 못 해요 — {autoBlock}</small> : null}
          </span>
        </label>
        <label className={`opr-gen-opt${how === 'blank' ? ' on' : ''}`}>
          <input type="radio" name="opr-gen" checked={how === 'blank'} disabled={busy} onChange={() => setHow('blank')} />
          <span>
            <b>빈 양식으로 작성</b>
            <small>
              ITAS 데이터 없이 같은 디자인의 빈 보고서를 만들어 숫자·글·상세 내역을 직접 적어요. 안 적은 칸은 &apos;미입력&apos;, 실제 0건이면 0을 적어요. 나중에 ITAS 접수가 생겨도 자동으로 덮어쓰지
              않아요.
            </small>
            {!month ? <small className="warn">빈 양식은 월간 보고서만 만들 수 있어요</small> : null}
          </span>
        </label>
      </div>
      {how === 'blank' ? (
        <div className="opr-gen-pick">
          <label className="opr-field w">
            <span>업체</span>
            <select className="opr-select" aria-label="빈 양식으로 만들 업체" disabled={busy || !month} value={pick} onChange={(e) => (setPick(e.target.value), setMsg(null))}>
              <option value="">업체를 골라 주세요</option>
              {list.map((r) => {
                const no = blankNo(r);
                return (
                  <option key={r.key} value={r.key} disabled={!!no}>
                    {r.name}
                    {r.manual ? ' · 수동 등록' : ''}
                    {no ? ` — ${no}` : ''}
                  </option>
                );
              })}
            </select>
          </label>
          {!list.some((r) => !blankNo(r)) ? (
            <p className="opr-dw-wait">
              빈 양식으로 만들 수 있는 업체가 없어요 — [+ 업체 등록]에서 먼저 등록하거나(ITAS 에 없는 업체는 [+ 신규 업체 수동 등록]) 이미 있는 보고서를 [열기]로 이어서 써 주세요.
            </p>
          ) : null}
        </div>
      ) : null}
    </OpsDrawer>
  );
}
