'use client';

/**
 * ⚠️ "알고 넣을게요" 확인 창 — 막이마다 체크 하나(설계 §5·D10) + **IT재고 시리얼 고치기 체크**(D19·D20).
 * 막이 체크를 하나라도 안 켜면 [맞아요, 넣어요]가 흐립니다. 글자는 **순수 diff.ts 한 곳**에서 옴(사본 금지).
 *
 * 시리얼 체크는 **막이와 뜻이 다릅니다** — 막이 = "이 기기가 맞아요", 시리얼 = "IT재고에 적힌 번호를 바꿀게요".
 * 넣을 번호는 화면이 안 보냄(서버가 그 기록에서 다시 가져옴) — 여기 글자는 보여 주기용.
 *
 * 여는 쪽이 정하는 것: 어떤 줄인가(row) · 넣기(onConfirm) · 번호 고치기(onFix — 없으면 그 단추를 안 보임) · 닫기(onClose).
 * **한 대씩만** — 묶음 건너뛰기는 안 만듭니다(D11). 여는 자리 넷 = CMD 보류 · 붙여넣기 미리보기 · `사양 다름` · `확인 필요`.
 * createPortal(document.body) — `.modal` 의 열림 transform 안에서 position:fixed 가 갇히는 것을 피함(SpecChangeDialog 선례).
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { OVERHAUL_SERIAL_WHY } from '@/lib/overhaulSpec/diff';
import type { OverhaulConfirmView, OverhaulOverrideCode } from '@/lib/overhaulSpec/types';
import OverhaulDiffBox from './OverhaulDiffBox';
import './overhaulDiff.css';
import { useOverlayClose } from '@/lib/useOverlayClose';

type Props = {
  row: OverhaulConfirmView;
  busy: boolean;
  /** 체크를 다 켜고 [맞아요, 넣어요] — 뚫은 막이 코드와 "시리얼도 바꿀지"를 넘김(막이가 비었으면 그냥 저장) */
  onConfirm: (overrides: OverhaulOverrideCode[], fixSerial: boolean) => void;
  /** [번호가 틀렸어요] — 창을 닫고 번호 칸으로. 번호를 못 고치는 자리(판 목록)에서는 안 넘김 */
  onFix?: () => void;
  onClose: () => void;
};

export default function OverhaulConfirmDialog({ row, busy, onConfirm, onFix, onClose }: Props) {
  const [checked, setChecked] = useState<string[]>([]);
  // 빈 칸이면 처음부터 켜짐 · 값이 달라 덮어쓰는 것이면 사람이 켜야 함(D19)
  const [fixSerial, setFixSerial] = useState<boolean>(row.serialFix?.defaultOn ?? false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    onClose();
  });

  if (!mounted) return null;

  const codes = row.blockers.map((b) => b.code);
  // IT재고에 그 번호가 없으면 넣을 수가 없음(막이로도 못 뚫음 — 번호를 고쳐야 함)
  const canSave = row.found;
  const serialFixView = row.serialFix;
  const allChecked = canSave && codes.every((c) => checked.includes(c));
  const serialBlocked = codes.includes('serial');
  const toggle = (c: string) => setChecked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));

  const body = (
    <div className="oh-df-dim" role="dialog" aria-modal="true" aria-label="IT재고에 넣기 전 확인" {...overlay}>
      <div className="oh-df-win">
        <h3>{row.assetId || '번호 없음'} — IT재고에 넣을까요?</h3>
        <div className="oh-df-sub">
          {row.found ? `${row.category} · ${row.model || '모델 없음'} · 위치 ${row.location || '-'}` : 'IT재고에서 못 찾은 번호예요'}
        </div>

        <OverhaulDiffBox diff={row.diff} />

        {serialBlocked ? (
          <>
            <div className="oh-df-sub">시리얼이 왜 다를까요</div>
            <ul className="oh-df-why">
              {OVERHAUL_SERIAL_WHY.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </>
        ) : null}

        {row.blockers.length ? (
          <div className="oh-df-blockers">
            {row.blockers.map((b) => (
              <div key={b.code} className="oh-df-blocker">
                <label>
                  <input type="checkbox" checked={checked.includes(b.code)} disabled={busy} onChange={() => toggle(b.code)} />
                  <span>{b.check}</span>
                </label>
                <div className="oh-df-warn">{b.warn}</div>
              </div>
            ))}
          </div>
        ) : !canSave ? (
          <div className="oh-df-sub">IT재고에 그 번호가 없어서 넣을 수 없어요 — 번호를 고쳐 주세요.</div>
        ) : (
          <div className="oh-df-sub">{row.willWrite ? '막는 것은 없어요 — 그대로 넣을 수 있어요.' : '넣어도 바뀌는 칸이 없어요(IT재고 사양이 이미 같아요). 눌러도 기록만 돼요.'}</div>
        )}

        {serialFixView ? (
          <div className={`oh-df-serial is-${serialFixView.kind}`}>
            <label>
              <input type="checkbox" checked={fixSerial} disabled={busy} onChange={() => setFixSerial((v) => !v)} />
              <span>{serialFixView.title}</span>
            </label>
            <div className="oh-df-row is-warn oh-df-serial-vals">
              <span className="oh-df-name">시리얼</span>
              <span className="oh-df-before">{serialFixView.before || '(빈칸)'}</span>
              <span className="oh-df-arrow" aria-hidden="true">
                →
              </span>
              <span className="oh-df-after">{serialFixView.after}</span>
            </div>
            <div className="oh-df-warn">{serialFixView.warn}</div>
          </div>
        ) : null}

        <div className="oh-df-acts">
          {onFix ? (
            <button type="button" className="btn" disabled={busy} onClick={onFix}>
              번호가 틀렸어요
            </button>
          ) : null}
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            닫기
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !allChecked}
            title={canSave ? (allChecked ? '' : '위 체크를 모두 켜 주세요') : 'IT재고에 그 번호가 없어요'}
            onClick={() => onConfirm(codes, serialFixView !== null && fixSerial)}
          >
            {busy ? '넣는 중…' : '맞아요, 넣어요'}
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(body, document.body);
}
