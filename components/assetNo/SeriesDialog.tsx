'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ASSET_NO_BY_MAX,
  ASSET_NO_LABEL_MAX,
  ASSET_NO_TEAM_MAX,
} from '@/lib/assetNo/config';
import {
  BLOCKS_MAX,
  checkSeries,
  DIGITS_MAX,
  DIGITS_MIN,
  nextNo,
  overlapsOthers,
  PREFIX_MAX,
  SLOT_NO_MAX,
  usableSpans,
  type AssetNoSeries,
} from '@/lib/assetNo/ranges';
import { formatAssetNo, rangeText } from '@/lib/assetNo/rules';
import { parseNoText, seriesCalc, suggestRangeEnd } from './helpers';
import type { AssetNoSaveResult, AssetNoSeriesInput, AssetNoSeriesRow } from './types';
import { useOverlayClose } from '@/lib/useOverlayClose';

type Props = {
  /** 있으면 고치기, 없으면 새 줄 */
  editing: AssetNoSeriesRow | null;
  all: AssetNoSeriesRow[];
  defaultBy: string;
  onSave: (input: AssetNoSeriesInput) => Promise<AssetNoSaveResult>;
  onSaved: (series: AssetNoSeriesRow, by: string) => void;
  onClose: () => void;
};

type BlockForm = { from: string; to: string };

function numText(n: number | null | undefined): string {
  return typeof n === 'number' ? String(n) : '';
}

/**
 * 줄 추가·고치기 창(PC 만 — 여는 단추가 핸드폰에서 숨겨짐).
 * 구간 끝은 화면이 제안(같은 접두·자리수인 다음 줄 시작 직전) — 고칠 수는 있지만 비워 둘 수는 없음.
 * 저장 전에 checkSeries + overlapsOthers 를 보고, 겹치면 어느 줄과 겹치는지 보여 주고 저장을 막음.
 * 마지막 번호는 새 줄에서만 적음 — 고칠 때는 `✎ 마지막 번호 고치기` 로만(기록이 남게).
 */
export default function SeriesDialog({ editing, all, defaultBy, onSave, onSaved, onClose }: Props) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const isEdit = !!editing;
  const nextSlot = useMemo(() => Math.min(SLOT_NO_MAX, all.reduce((m, s) => Math.max(m, s.slotNo), 0) + 1), [all]);

  const [slot, setSlot] = useState(editing ? String(editing.slotNo) : String(nextSlot));
  const [prefix, setPrefix] = useState(editing?.prefix ?? '');
  const [digits, setDigits] = useState(editing ? String(editing.digits) : '4');
  const [start, setStart] = useState(editing ? numText(editing.rangeStart) : '');
  const [end, setEnd] = useState(editing ? numText(editing.rangeEnd) : '');
  const [endTouched, setEndTouched] = useState(isEdit);
  const [blocks, setBlocks] = useState<BlockForm[]>(
    editing ? editing.blocks.map((b) => ({ from: String(b.from), to: String(b.to) })) : [],
  );
  const [last, setLast] = useState('');
  const [label, setLabel] = useState(editing?.label ?? '');
  const [team, setTeam] = useState(editing?.ownerTeam ?? '');
  const [allowApi, setAllowApi] = useState(editing?.allowApi ?? false);
  const [active, setActive] = useState(editing?.active ?? true);
  const [by, setBy] = useState(defaultBy);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveErr, setSaveErr] = useState('');

  const slotP = parseNoText(slot);
  const digitsP = parseNoText(digits);
  const startP = parseNoText(start);
  const endP = parseNoText(end);
  const lastP = parseNoText(last);

  // 시작·자리수·접두가 바뀌면, 끝을 사람이 안 고쳤을 때만 다시 제안
  const suggestion = useMemo(() => {
    if (startP.value === null || digitsP.value === null) return null;
    return suggestRangeEnd(prefix, digitsP.value, startP.value, slotP.value ?? -1, all);
  }, [prefix, digitsP.value, startP.value, slotP.value, all]);
  useEffect(() => {
    if (endTouched) return;
    setEnd(suggestion === null ? '' : String(suggestion));
  }, [suggestion, endTouched]);

  const blockPieces = blocks.map((b) => {
    const a = parseNoText(b.from);
    const z = parseNoText(b.to);
    return { blank: !b.from.trim() && !b.to.trim(), a, z };
  });
  const filledBlocks = blockPieces.filter((b) => !b.blank);

  const candidate: AssetNoSeries = {
    slotNo: slotP.value ?? Number.NaN,
    prefix,
    digits: digitsP.value ?? Number.NaN,
    rangeStart: startP.value ?? Number.NaN,
    rangeEnd: endP.value ?? Number.NaN,
    blocks: filledBlocks.map((b) => ({ from: b.a.value ?? Number.NaN, to: b.z.value ?? Number.NaN })),
    lastNo: isEdit ? (editing?.lastNo ?? null) : lastP.bad ? Number.NaN : lastP.value,
  };

  const overlapSlots = useMemo(() => {
    if (checkSeries(candidate)) return [] as number[];
    return overlapsOthers(candidate, all.map(seriesCalc));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefix, digits, start, end, JSON.stringify(blocks), slot, all]);
  const overlapLines = all.filter((s) => overlapSlots.includes(s.slotNo));

  const slotTaken = !isEdit && slotP.value !== null && all.some((s) => s.slotNo === slotP.value);

  let problem = '';
  if (slotP.bad || slotP.value === null) problem = '줄 번호를 숫자로 적어 주세요.';
  else if (slotTaken) problem = `${slotP.value}번 줄은 이미 있어요. 다른 번호를 적어 주세요.`;
  else if (startP.bad || startP.value === null) problem = '쓸 수 있는 구간의 시작을 숫자로 적어 주세요.';
  else if (endP.bad || endP.value === null) problem = '구간 끝을 비워 둘 수 없어요. 끝이 없으면 다른 줄 번호까지 먹어요.';
  else if (lastP.bad) problem = '마지막으로 쓴 번호는 숫자로 적어 주세요(비워도 돼요).';
  else if (blockPieces.some((b) => !b.blank && (b.a.bad || b.z.bad || b.a.value === null || b.z.value === null))) {
    problem = '건너뛸 구간의 시작·끝을 숫자로 적어 주세요. 안 쓰는 줄은 지워 주세요.';
  } else problem = checkSeries(candidate) ?? '';
  const overlapProblem = !problem && overlapLines.length ? `${overlapLines.map((s) => `${s.slotNo}번`).join('·')} 줄과 번호대가 겹쳐서 저장할 수 없어요.` : '';

  const byClean = by.trim();
  const shownProblem = problem || overlapProblem;
  const canSave = !shownProblem && !!byClean && !busy;

  const spans = !problem ? usableSpans(candidate) : [];
  const next = !problem ? nextNo(candidate) : null;
  const prefixStr = prefix;
  const digitsN = digitsP.value ?? 0;

  function touch() {
    setTouched(true);
    setSaveErr('');
  }

  async function save() {
    if (!canSave || slotP.value === null || digitsP.value === null || startP.value === null || endP.value === null) return;
    setBusy(true);
    setSaveErr('');
    try {
      const r = await onSave({
        id: editing?.id,
        rev: editing?.rev,
        slotNo: slotP.value,
        prefix,
        digits: digitsP.value,
        rangeStart: startP.value,
        rangeEnd: endP.value,
        blocks: filledBlocks.map((b) => ({ from: b.a.value as number, to: b.z.value as number })),
        lastNo: isEdit ? (editing?.lastNo ?? null) : lastP.value,
        label: label.trim(),
        ownerTeam: team.trim(),
        allowApi,
        active,
        by: byClean,
      });
      if (r.ok) onSaved(r.series, byClean);
      else setSaveErr(r.message);
    } catch {
      setSaveErr('연결이 끊겼어요. 저장됐는지 줄 목록을 🔄 로 다시 읽어 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  // 글자를 끌어 고르다 손을 창 밖에서 떼도 안 닫히게(2026-12-29) — lib/useOverlayClose.ts
  const overlay = useOverlayClose(() => {
    if (!busy) {
      onClose();
    }
  });

  if (!mounted) return null;

  return createPortal(
    <div
      className="modal-overlay open ano-overlay"
      {...overlay}
    >
      <div className="modal ano-modal ano-modal-wide" role="dialog" aria-label={isEdit ? '줄 고치기' : '줄 추가'}>
        <h2>{isEdit ? `✎ ${editing?.slotNo}번 줄 고치기` : '+ 번호 줄 추가'}</h2>
        <div className="ano-lead">
          번호는 +1 로 나가지 않아요. <b>쓸 수 있는 구간</b>에서 <b>건너뛸 구간</b>을 뺀 번호대로만 나가요. 쓰면 안 되는 번호대는 아래 「건너뛸 구간」에 넣어 주세요.
        </div>

        <div className="ano-grid">
          <label className="ano-field">
            <span>줄 번호(사람이 말하는 「1번」)</span>
            <input
              className="ano-input"
              inputMode="numeric"
              value={slot}
              disabled={busy || isEdit}
              onChange={(e) => {
                touch();
                setSlot(e.target.value);
              }}
            />
            <small>{isEdit ? '줄 번호는 못 바꿔요.' : `1~${SLOT_NO_MAX}, 줄마다 달라야 해요.`}</small>
          </label>
          <label className="ano-field">
            <span>접두 글자</span>
            <input
              className="ano-input"
              value={prefix}
              maxLength={PREFIX_MAX}
              disabled={busy}
              placeholder="예: A"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                touch();
                setPrefix(e.target.value);
              }}
            />
            <small>{PREFIX_MAX}자까지, 띄어쓰기 없이. 비워도 돼요.</small>
          </label>
          <label className="ano-field">
            <span>자리수</span>
            <input
              className="ano-input"
              inputMode="numeric"
              value={digits}
              disabled={busy}
              onChange={(e) => {
                touch();
                setDigits(e.target.value);
              }}
            />
            <small>
              {DIGITS_MIN}~{DIGITS_MAX}. 예: 4 이면 A0001 꼴
            </small>
          </label>
        </div>

        <div className="ano-label">쓸 수 있는 구간</div>
        <div className="ano-range-row">
          <input
            className="ano-input ano-num"
            inputMode="numeric"
            aria-label="구간 시작"
            placeholder="시작 (예: 1)"
            value={start}
            disabled={busy}
            onChange={(e) => {
              touch();
              setStart(e.target.value);
            }}
          />
          <span className="ano-tilde">~</span>
          <input
            className="ano-input ano-num"
            inputMode="numeric"
            aria-label="구간 끝"
            placeholder="끝 (꼭 적어 주세요)"
            value={end}
            disabled={busy}
            onChange={(e) => {
              touch();
              setEndTouched(true);
              setEnd(e.target.value);
            }}
          />
        </div>
        {!endTouched && suggestion !== null ? (
          <div className="ano-hint">끝은 같은 접두·자리수인 다음 줄이 시작하기 직전으로 채워 봤어요. 맞는지 확인하고, 다르면 고쳐 주세요.</div>
        ) : null}
        {endTouched && !isEdit && suggestion !== null && endP.value !== suggestion ? (
          <div className="ano-hint">
            제안은 {suggestion} 이었어요.{' '}
            <button
              type="button"
              className="ano-link"
              onClick={() => {
                setEnd(String(suggestion));
                setEndTouched(false);
              }}
            >
              제안대로 되돌리기
            </button>
          </div>
        ) : null}

        <div className="ano-label">
          건너뛸 구간 <span className="ano-muted">(쓰면 안 되는 번호대 · {BLOCKS_MAX}개까지 · 없으면 비워 둬요)</span>
        </div>
        {blocks.length === 0 ? <div className="ano-hint">건너뛸 구간이 없어요.</div> : null}
        {blocks.map((b, i) => (
          <div key={i} className="ano-range-row ano-block-row">
            <input
              className="ano-input ano-num"
              inputMode="numeric"
              aria-label={`건너뛸 ${i + 1} 시작`}
              placeholder="시작"
              value={b.from}
              disabled={busy}
              onChange={(e) => {
                touch();
                setBlocks((xs) => xs.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)));
              }}
            />
            <span className="ano-tilde">~</span>
            <input
              className="ano-input ano-num"
              inputMode="numeric"
              aria-label={`건너뛸 ${i + 1} 끝`}
              placeholder="끝"
              value={b.to}
              disabled={busy}
              onChange={(e) => {
                touch();
                setBlocks((xs) => xs.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)));
              }}
            />
            <button
              type="button"
              className="btn btn-ghost ano-small"
              disabled={busy}
              onClick={() => {
                touch();
                setBlocks((xs) => xs.filter((_, j) => j !== i));
              }}
            >
              지우기
            </button>
          </div>
        ))}
        {blocks.length < BLOCKS_MAX ? (
          <button
            type="button"
            className="btn btn-ghost ano-small"
            disabled={busy}
            onClick={() => {
              touch();
              setBlocks((xs) => [...xs, { from: '', to: '' }]);
            }}
          >
            + 건너뛸 구간 더하기
          </button>
        ) : null}

        {!isEdit ? (
          <label className="ano-field ano-gap">
            <span>마지막으로 쓴 번호 <span className="ano-muted">(비우면 아직 하나도 안 뽑은 줄)</span></span>
            <input
              className="ano-input ano-num"
              inputMode="numeric"
              value={last}
              disabled={busy}
              placeholder="예: 999"
              onChange={(e) => {
                touch();
                setLast(e.target.value);
              }}
            />
          </label>
        ) : (
          <div className="ano-hint ano-gap">
            마지막으로 쓴 번호는 여기서 못 고쳐요. 줄 표의 <b>✎ 마지막 번호 고치기</b> 를 써 주세요(고친 기록이 남아요).
          </div>
        )}

        <div className="ano-grid ano-gap">
          <label className="ano-field ano-span2">
            <span>쓰임</span>
            <input
              className="ano-input"
              value={label}
              maxLength={ASSET_NO_LABEL_MAX}
              disabled={busy}
              placeholder="예: 유지보수용"
              onChange={(e) => {
                touch();
                setLabel(e.target.value);
              }}
            />
          </label>
          <label className="ano-field">
            <span>쓰는 부서</span>
            <input
              className="ano-input"
              value={team}
              maxLength={ASSET_NO_TEAM_MAX}
              disabled={busy}
              onChange={(e) => {
                touch();
                setTeam(e.target.value);
              }}
            />
          </label>
        </div>

        <div className="ano-checks">
          <label className="ano-check">
            <input
              type="checkbox"
              checked={allowApi}
              disabled={busy}
              onChange={(e) => {
                touch();
                setAllowApi(e.target.checked);
              }}
            />
            <span>
              <b>다른 부서 앱이 이 줄에서 번호를 뽑을 수 있게 해요</b>
              <small>창구(API)로 부르는 앱이 이 줄만 쓸 수 있어요. 켜기 전에 그 부서가 쓸 줄인지 확인해 주세요.</small>
            </span>
          </label>
          <label className="ano-check">
            <input
              type="checkbox"
              checked={!active}
              disabled={busy}
              onChange={(e) => {
                touch();
                setActive(!e.target.checked);
              }}
            />
            <span>
              <b>이 줄을 쉬게 해요</b>
              <small>쉬는 줄은 번호를 못 뽑아요. 줄도 기록도 지워지지 않아요.</small>
            </span>
          </label>
        </div>

        <label className="ano-field ano-gap">
          <span>쓰는 분 이름 (꼭 적어 주세요)</span>
          <input
            className="ano-input"
            value={by}
            maxLength={ASSET_NO_BY_MAX}
            disabled={busy}
            onChange={(e) => {
              touch();
              setBy(e.target.value);
            }}
          />
        </label>

        {spans.length ? (
          <div className="ano-live">
            <div className="ano-label">이렇게 나가요</div>
            <div className="ano-live-spans">
              쓸 수 있는 번호대:{' '}
              {spans.map((s, i) => (
                <span key={`${s.from}-${i}`} className="ano-span-tag">
                  {rangeText(prefixStr, digitsN, s)}
                </span>
              ))}
            </div>
            <div>
              다음 번호: <b className="ano-live-next">{next === null ? '없음(다 썼어요)' : formatAssetNo(prefixStr, digitsN, next)}</b>
            </div>
          </div>
        ) : null}

        {overlapLines.length ? (
          <div className="ano-note ano-bad" role="alert">
            <b>겹치는 줄이 있어요 — 저장할 수 없어요.</b>
            {overlapLines.map((s) => (
              <div key={s.id}>
                {s.slotNo}번 줄{s.label ? ` (${s.label})` : ''} · 구간 {rangeText(s.prefix, s.digits, { from: s.rangeStart, to: s.rangeEnd })}
              </div>
            ))}
            <div className="ano-hint">내 구간의 끝을 줄이거나, 그 줄의 구간을 먼저 고쳐 주세요.</div>
          </div>
        ) : null}
        {touched && problem ? (
          <div className="ano-note ano-bad" role="alert">
            {problem}
          </div>
        ) : null}
        {saveErr ? (
          <div className="ano-note ano-bad" role="alert">
            {saveErr}
          </div>
        ) : null}

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            닫기
          </button>
          <button type="button" className="btn btn-primary" disabled={!canSave} onClick={() => void save()}>
            {busy ? '저장 중…' : '저장'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
