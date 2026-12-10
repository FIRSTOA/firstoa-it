'use client';

import { ITAS_RESULT_OPTIONS } from '@/lib/itas/types';
import { matchResultOption } from '@/lib/itas/rules';
import type { CsHandling, HandlingField, ItasWork, SheetHandling } from '@/lib/itas/types';

/** 폼에서 고치는 값(저장 때 접수 번호·저장한 사람을 붙여 서버로) */
export type HandlingDraft = {
  handler: string;
  startHm: string;
  endHm: string;
  result: string;
  handled: string;
  transferNote: string;
  hold: boolean;
};

export function draftFromWork(w: ItasWork): HandlingDraft {
  return {
    handler: w.handler,
    startHm: w.startHm,
    endHm: w.endHm,
    result: w.result,
    handled: w.handled,
    transferNote: w.transferNote,
    hold: w.status === '보류',
  };
}

export function draftDiffers(d: HandlingDraft, w: ItasWork): boolean {
  const o = draftFromWork(w);
  return (
    d.handler !== o.handler ||
    d.startHm !== o.startHm ||
    d.endHm !== o.endHm ||
    d.result !== o.result ||
    d.handled !== o.handled ||
    d.transferNote !== o.transferNote ||
    d.hold !== o.hold
  );
}

/** 지금 한국 시각 'HH:mm' */
function nowHm(): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const h = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const m = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${h === '24' ? '00' : h}:${m}`;
}

type Props = {
  draft: HandlingDraft;
  onChange: (next: HandlingDraft) => void;
  staffNames: string[];
  /** 저장하는 사람 이름(브라우저 기억) */
  by: string;
  onByChange: (v: string) => void;
  csApp: CsHandling | null;
  csSheet: SheetHandling | null;
  saving: boolean;
  dirty: boolean;
  /** 저장 뒤 안내 한 줄("저장됨 ✓") */
  savedNote: string;
  /** 저장하면 CS 로도 저절로 가는 설정인가(보내기 꺼짐이면 false — 안내 글만 달라져요) */
  autoPush: boolean;
  /** CS 쪽에서 값을 모르는 칸(채우기 때 건너뜀) */
  csUnknown: HandlingField[];
  onSave: () => void;
};

/** 오른쪽 IT 처리 폼 — 처리자·시작/종료·처리여부·처리내용·이관 메모·보류 → [저장]. 저장하는 사람 이름은 필수(서버도 확인). */
export default function HandlingForm({ draft, onChange, staffNames, by, onByChange, csApp, csSheet, saving, dirty, savedNote, autoPush, csUnknown, onSave }: Props) {
  const set = (patch: Partial<HandlingDraft>) => onChange({ ...draft, ...patch });
  const handlerInList = draft.handler === '' || staffNames.includes(draft.handler);

  function fillFromApp() {
    if (!csApp) return;
    const hm = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
    // CS 가 모르는 칸(csUnknown — 값이 '' 로 와 있음)은 우리 입력을 지우지 않게 건너뜀
    const known = (f: HandlingField) => !csUnknown.includes(f);
    const patch: Partial<HandlingDraft> = {};
    if (known('handler')) patch.handler = csApp.handler.trim();
    if (known('result')) patch.result = matchResultOption(csApp.result);
    if (known('handled')) patch.handled = csApp.handled.trim();
    if (known('start')) patch.startHm = hm.test(csApp.start.trim()) ? csApp.start.trim() : '';
    if (known('end')) patch.endHm = hm.test(csApp.end.trim()) ? csApp.end.trim() : '';
    set(patch);
  }
  function fillFromSheet() {
    if (!csSheet) return;
    set({ handler: csSheet.handler.trim(), result: matchResultOption(csSheet.result), handled: csSheet.handled.trim() });
  }

  return (
    <form
      className="itas-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <div className="itas-form-row">
        <label>
          처리자
          <select value={draft.handler} onChange={(e) => set({ handler: e.target.value })}>
            <option value="">(고르세요)</option>
            {!handlerInList && <option value={draft.handler}>{draft.handler} (CS 값)</option>}
            {staffNames.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={!by.trim() || !staffNames.includes(by.trim())}
          title={by.trim() ? '내 이름을 처리자로' : '아래 "저장하는 사람"을 먼저 적어 주세요'}
          onClick={() => set({ handler: by.trim() })}
        >
          나
        </button>
      </div>

      <div className="itas-form-row">
        <label>
          시작
          <input type="time" value={draft.startHm} onChange={(e) => set({ startHm: e.target.value })} />
        </label>
        <button type="button" className="btn btn-ghost" onClick={() => set({ startHm: nowHm() })}>
          지금
        </button>
        <label>
          종료
          <input type="time" value={draft.endHm} onChange={(e) => set({ endHm: e.target.value })} />
        </label>
        <button type="button" className="btn btn-ghost" onClick={() => set({ endHm: nowHm() })}>
          지금
        </button>
      </div>

      <label>
        처리여부
        <select value={draft.result} onChange={(e) => set({ result: e.target.value })}>
          <option value="">(아직 없음)</option>
          {ITAS_RESULT_OPTIONS.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </label>

      <label>
        처리내용
        <textarea value={draft.handled} maxLength={2000} onChange={(e) => set({ handled: e.target.value })} placeholder="어떻게 처리했는지 적어 주세요" />
      </label>

      <label>
        이관 메모 (이 앱에만 남아요)
        <textarea
          value={draft.transferNote}
          maxLength={500}
          onChange={(e) => set({ transferNote: e.target.value })}
          placeholder="CS 방문·IT 팀원 이관이 필요하면 이유를 적어 두세요"
          style={{ minHeight: 60 }}
        />
      </label>

      <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <input type="checkbox" checked={draft.hold} onChange={(e) => set({ hold: e.target.checked })} style={{ width: 'auto', minHeight: 0 }} />
        보류로 두기 (처리 상태만 '보류'가 돼요)
      </label>

      {(csApp || csSheet) && (
        <div className="itas-form-row">
          {csApp && (
            <button type="button" className="btn btn-ghost" onClick={fillFromApp}>
              CS 값으로 채우기
            </button>
          )}
          {csSheet && (
            <button type="button" className="btn btn-ghost" onClick={fillFromSheet}>
              시트 값으로 채우기
            </button>
          )}
        </div>
      )}

      <div className={`itas-savehint${!by.trim() ? ' is-warn' : ''}`}>
        {!by.trim()
          ? `${autoPush ? '저장하면 CS 로도 저절로 보내요 · ' : ''}저장하는 사람 이름을 적어야 저장돼요`
          : dirty
            ? '저장하지 않은 변경이 있어요'
            : savedNote || (autoPush ? '저장하면 CS 로도 저절로 보내요' : 'ITAS 에 저장돼요')}
      </div>
      <div className="itas-savebar has-name">
        <label className={`itas-savename${!by.trim() ? ' is-need' : ''}`}>
          <span>
            저장하는 사람 <span className="itas-req">필수</span>
          </span>
          <input list="itas-staff-names" value={by} maxLength={20} onChange={(e) => onByChange(e.target.value)} placeholder="이름" />
          <datalist id="itas-staff-names">
            {staffNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? '저장 중…' : '저장'}
        </button>
      </div>
    </form>
  );
}
