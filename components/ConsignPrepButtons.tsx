'use client';

import { useEffect, useState } from 'react';
import { setConsignPrep } from '@/app/shipment-prep/actions';
import type { ConsignPrep, ConsignPrepState, WhoGoes } from '@/lib/salesConfirms/deliveryMode';
import { SALES_CONFIRM_ACTOR_KEY } from '@/lib/salesConfirms/types';

interface Props {
  /** 출고 준비 일정 id(it_prep_events.event_id) — 확인서 상세는 이어진 일정 id */
  eventId: string;
  /** 지금 저장된 값(없으면 기본값 ''). columnMissing = SQL 전이라 잠금 */
  state?: ConsignPrepState;
  /** 지금 효력 있는 값(저장값 > ★ 기본값). 눌린 모양과 "기본값" 문구에 씀 */
  who?: WhoGoes | null;
  /** 누른 사람 고르기 명단 — 출고 준비 = 담당자, 확인서 상세 = 처리자 */
  people: string[];
  /** 저장 성공 뒤 서버가 돌려준 값 — 부모가 그 줄만 바꿈 */
  onChange: (state: ConsignPrepState) => void;
  className?: string;
}

function fmtAt(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const k = new Date(d.getTime() + 9 * 3600_000); // 한국 시각
  const p = (n: number) => String(n).padStart(2, '0');
  return `${k.getUTCMonth() + 1}/${k.getUTCDate()} ${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`;
}

/**
 * [우리가 가요] [상대방이 가요] 단추 — 위탁·★ 건에서 누가 가는지 고름(출고 준비 일정에 저장, 네이버·시트·카톡엔 안 씀).
 * 지금 값이 눌린 모양. [기본값으로] = 저장값을 비워 제목 ★ 대로. 실패는 단추 아래 빨간 글로.
 */
export default function ConsignPrepButtons({ eventId, state, who, people, onChange, className }: Props) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');

  // 이름은 확인서 화면에서 브라우저에 기억해 둔 것을 먼저 씀(명단에 있을 때만)
  useEffect(() => {
    try {
      const saved = (localStorage.getItem(SALES_CONFIRM_ACTOR_KEY) ?? '').trim();
      if (saved && people.includes(saved)) setName((n) => n || saved);
    } catch {
      // 기억 못 해도 고르면 됨
    }
  }, [people]);

  const locked = !!state?.columnMissing;
  const saved: ConsignPrep = state?.value ?? '';
  const effective: 'ours' | 'consignor' = saved || who?.who || 'ours';

  function pickName(p: string) {
    setName(p);
    setErr('');
    try {
      localStorage.setItem(SALES_CONFIRM_ACTOR_KEY, p);
    } catch {
      // 무시
    }
  }

  async function press(next: ConsignPrep) {
    if (busy || locked) return;
    if (!name) {
      setErr('누가 눌렀는지 먼저 이름을 골라 주세요.');
      return;
    }
    setBusy(next || 'default');
    setErr('');
    try {
      const r = await setConsignPrep(eventId, next, name);
      if (r.ok) onChange(r.state);
      else setErr(r.error);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
    } finally {
      setBusy('');
    }
  }

  const when = fmtAt(state?.at ?? null);

  return (
    <div className={`dlv-ctl${className ? ` ${className}` : ''}`} onClick={(e) => e.stopPropagation()}>
      <div className="dlv-ctl-q">이 건은 누가 가나요?</div>
      <div className="dlv-ctl-btns" role="group" aria-label="누가 가는지">
        <button
          type="button"
          className={`dlv-btn${effective === 'ours' ? ' on' : ''}`}
          aria-pressed={effective === 'ours'}
          disabled={locked || !!busy}
          onClick={() => void press('ours')}
        >
          {busy === 'ours' ? '저장 중…' : '우리가 가요'}
        </button>
        <button
          type="button"
          className={`dlv-btn${effective === 'consignor' ? ' on away' : ''}`}
          aria-pressed={effective === 'consignor'}
          disabled={locked || !!busy}
          onClick={() => void press('consignor')}
        >
          {busy === 'consignor' ? '저장 중…' : '상대방이 가요'}
        </button>
        <button type="button" className="dlv-reset" disabled={locked || !!busy || saved === ''} onClick={() => void press('')}>
          {busy === 'default' ? '바꾸는 중…' : '기본값으로'}
        </button>
      </div>

      {locked ? (
        <div className="dlv-ctl-note lock" role="note">
          🔒 아직 저장할 수 없어요 — 데이터 칸(SQL 블록 W)을 만들면 눌러 볼 수 있어요. 지금은 제목 ★ 기준이에요.
        </div>
      ) : (
        <>
          <div className="dlv-ctl-who">
            <span className="dlv-ctl-lbl">누가 눌렀나요</span>
            {people.length === 0 ? (
              <span className="dlv-ctl-note">명단이 비어 있어요. 출고 준비의 [담당자 관리]에서 먼저 넣어 주세요.</span>
            ) : (
              <span className="chip-group">
                {people.map((p) => (
                  <button key={p} type="button" className={`chip dlv-chip${name === p ? ' active' : ''}`} aria-pressed={name === p} onClick={() => pickName(p)}>
                    {p}
                  </button>
                ))}
              </span>
            )}
          </div>
          <div className="dlv-ctl-note">
            {saved
              ? `${state?.by || '누군가'}님이 ${when ? `${when}에 ` : ''}'${saved === 'ours' ? '우리가 가요' : '상대방이 가요'}'로 정했어요.`
              : '아직 고르지 않았어요 — 제목 맨 앞 ★ 기준(기본값)이에요.'}
          </div>
        </>
      )}
      {err && (
        <div className="dlv-ctl-err" role="alert">
          {err}
        </div>
      )}
    </div>
  );
}
