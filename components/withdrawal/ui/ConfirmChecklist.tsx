'use client';

import { WITHDRAWAL_FIELD_MAX } from '@/lib/withdrawal/config';
import { lineDiff, lineLabel } from '@/lib/withdrawal/confirmMatch';
import type {
  ConfirmLineView,
  ConfirmProgress,
  MissingReason,
  ReturnConfirm,
  WithdrawalCondition,
} from '@/lib/withdrawal/types';
import MissingReasonChips from './MissingReasonChips';
import ManualFields, { type ManualValue } from './ManualFields';
import type { SpecCell } from '@/lib/withdrawal/specView';
import { ymdShort } from './cfFormat';
import SpecText from './SpecText';

/** 줄에 대응하는 "실제" 값(이 보고의 기기 칸) — 들어오지 않은 줄은 빈 값 */
export type ChecklistActual = ManualValue & {
  assetId: string;
  serial: string;
  /** '확인서와 다름'을 ☑ 확인했는지(P11) */
  lineAck: boolean;
};

export const EMPTY_ACTUAL: ChecklistActual = { assetId: '', serial: '', lineAck: false, condition: '정상' as WithdrawalCondition, accessories: [], note: '' };

/** 체크표 한 줄 = 확인서 줄 + 상태(confirmLineStatuses 결과) + 실제 값 */
export type ChecklistRow = {
  view: ConfirmLineView;
  /** 실제 값(없으면 EMPTY_ACTUAL 로 봄) */
  actual?: ChecklistActual;
  /** 안 들어옴 이유 값(상태가 missing 일 때 이유·글 — 상태가 open 이면 비어 있음) */
  missingReason?: MissingReason | null;
  missingText?: string;
  /** 보내기 전 "이 줄은 이유를 골라 주세요" 같은 빨간 글(remainingLineProblems 의 message) */
  problem?: string;
  /**
   * (2026-12-03) 같은 확인서로 이미 보낸 보고에 "안 들어옴"으로 적힌 이유(가장 늦은 보고) — 흐린 "지난 보고 12/1: 고객 보관"만.
   * **보여 주기만** — 이유 칩을 미리 고르지 않음(카톡 글·보내기 검사는 이 보고에서 사람이 고른 값 그대로)
   */
  prevMissing?: { reason: MissingReason; text: string; reportDate: string };
};

/**
 * 확인서 한 장의 줄 체크표(설계 P10·P11·P14·P16·P27). 보여 주기만 — 상태·서버 호출은 부모(WithdrawalForm).
 *
 * props
 * - confirm   : 확인서 머리(ReturnConfirm — id·docNo·type·company·date·region·otherLineCount·linesTruncated 만 씀)
 * - rows      : 줄마다 {view, actual?, missingReason?, missingText?, problem?} — view = confirmLineStatuses(...) 의 한 줄
 * - progress  : confirmProgress(...) — 맨 위 "들어옴 n / m"
 * - disabled  : 보내는 중 등
 * - onActualChange(lineKey, patch) : 실제 자산번호·S/N·상태·부속품·메모·lineAck 바뀜 — 부모가 그 줄의 기기를 만들거나(첫 입력) 고침
 *                                   (자산번호·S/N 을 치면 다른 줄에 맞는지는 부모가 autoMatchLine 으로)
 * - onMarkIn(lineKey)   : `이 줄로 들어옴` — 부모가 확인서 값으로 미리 채워 기기를 만듦(번호가 빈 줄에 특히 필요)
 * - onUndoIn(lineKey)   : `들어온 거 아님` — 기기를 빼고 줄을 다시 "안 정함"으로
 * - onMissingChange(lineKey, reason, text) : 안 들어온 이유(reason null = 풀기)
 * - onBulkMissing()     : `남은 것 전부: 다음에 회수`(안 정한 줄 전부 WITHDRAWAL_MISSING_BULK_REASON)
 * - onRemoveConfirm?    : 있으면 머리에 `이 확인서 빼기`
 * - specOf?        : (자산번호) → IT재고 간단 사양 칸 — 확인서 줄 자산번호 아래에 `재고 사양 …`
 * - locationListId?     : 모니터 재고 위치 칸의 <datalist> id(부모가 한 번만 그림 — ManualFields 로 그대로 넘김)
 */
export default function ConfirmChecklist({
  confirm,
  rows,
  progress,
  disabled = false,
  onActualChange,
  onMarkIn,
  onUndoIn,
  onMissingChange,
  onBulkMissing,
  onRemoveConfirm,
  locationListId,
  specOf,
}: {
  confirm: Pick<ReturnConfirm, 'id' | 'docNo' | 'type' | 'company' | 'date' | 'region' | 'otherLineCount' | 'linesTruncated'>;
  rows: ChecklistRow[];
  progress: ConfirmProgress;
  disabled?: boolean;
  onActualChange: (lineKey: string, patch: Partial<ChecklistActual>) => void;
  onMarkIn: (lineKey: string) => void;
  onUndoIn: (lineKey: string) => void;
  onMissingChange: (lineKey: string, reason: MissingReason | null, text: string) => void;
  onBulkMissing: () => void;
  onRemoveConfirm?: () => void;
  locationListId?: string;
  specOf?: (assetId: string) => SpecCell;
}) {
  const pct = progress.total ? Math.round(((progress.inNow + progress.inEarlier) / progress.total) * 100) : 0;
  const shown = rows.filter((r) => r.view.status.state !== 'not_target');
  const others = rows.filter((r) => r.view.status.state === 'not_target');

  return (
    <section className="wd-cf" aria-label={`${confirm.docNo} 확인서 기기 목록`}>
      <div className="wd-cf-top">
        <b className="wd-cf-doc">{confirm.docNo || '확인서'}</b>
        <span className={`wd-badge ${confirm.type === '교체' ? 'tone-warn' : 'tone-cat'}`}>{confirm.type}</span>
        <span className="wd-cf-co">{confirm.company}</span>
        {confirm.date && <span className="wd-cf-date">{ymdShort(confirm.date)}</span>}
        {confirm.region && <span className="wd-badge tone-region">{confirm.region}</span>}
        {onRemoveConfirm && (
          <button type="button" className="wd-link wd-cf-remove" onClick={onRemoveConfirm} disabled={disabled}>
            이 확인서 빼기
          </button>
        )}
      </div>
      {progress.total > 0 && (
      <div className="wd-cf-progress">
        <b className="wd-cf-count" aria-live="polite">
          들어옴 {progress.inNow + progress.inEarlier} / {progress.total}
        </b>
        <span className="wd-cf-bar" aria-hidden="true">
          <i style={{ width: `${pct}%` }} />
        </span>
        {progress.inEarlier > 0 && <span className="wd-cf-sub">이미 보고된 {progress.inEarlier}대 포함</span>}
        {progress.open > 0 ? (
          <button type="button" className="btn btn-ghost wd-btn wd-cf-bulk" onClick={onBulkMissing} disabled={disabled}>
            남은 것 {progress.open}개 전부: 다음에 회수
          </button>
        ) : (
          <span className="wd-cf-sub">{progress.missing > 0 ? `안 들어온 ${progress.missing}개는 이유를 적었어요` : '남은 것 없음'}</span>
        )}
      </div>
      )}

      {confirm.linesTruncated && <div className="wd-match-warn wd-cf-warn">⚠ 확인서 줄이 너무 많아 앞쪽만 보여요. 나머지는 다음 보고로 이어서 써 주세요.</div>}

      {progress.total === 0 ? (
        // (2026-12-18) 영업이 회수 기기를 안 적은 확인서 — 아래 '확인서에 없는 기기'에 손으로 적음(확인서 번호는 보고에 남음)
        <div className="wd-match-warn wd-cf-warn">
          ⚠ 이 확인서에는 회수할 기기가 안 적혀 있어요(영업이 교체 전 기기를 안 적었어요). 아래 ‘확인서에 없는 기기’에 가져온 기기를 직접 적어 주세요 — 확인서 번호는 보고에 남아요.
        </div>
      ) : shown.length === 0 ? (
        <div className="wd-cf-empty">이 확인서에는 반출 보고 대상(데스크탑·노트북·모니터) 기기가 없어요.</div>
      ) : (
        <div className="wd-cf-list" role="list">
          <div className="wd-cf-cols" aria-hidden="true">
            <span>확인서에 적힌 기기</span>
            <span>실제로 들어온 기기</span>
            <span>결과</span>
          </div>
          {shown.map((r) => (
            <ChecklistRowView
              key={r.view.line.lineKey}
              row={r}
              disabled={disabled}
              onActualChange={onActualChange}
              onMarkIn={onMarkIn}
              onUndoIn={onUndoIn}
              onMissingChange={onMissingChange}
              locationListId={locationListId}
              specOf={specOf}
            />
          ))}
        </div>
      )}

      {others.length > 0 && (
        <ul className="wd-cf-others">
          {others.map((r) => (
            <li key={r.view.line.lineKey}>
              <span className="wd-badge tone-muted">대상 아님</span> {[r.view.line.item, r.view.line.model].filter(Boolean).join(' · ') || '기기'}
              <small> — 복합기 등은 반출 보고에 안 써요</small>
            </li>
          ))}
        </ul>
      )}

      {progress.open > 0 && shown.length > 6 && (
        <div className="wd-cf-foot">
          <button type="button" className="btn btn-ghost wd-btn wd-cf-bulk" onClick={onBulkMissing} disabled={disabled}>
            남은 것 {progress.open}개 전부: 다음에 회수
          </button>
        </div>
      )}
    </section>
  );
}

function ChecklistRowView({
  row,
  disabled,
  onActualChange,
  onMarkIn,
  onUndoIn,
  onMissingChange,
  locationListId,
  specOf,
}: {
  row: ChecklistRow;
  disabled: boolean;
  onActualChange: (lineKey: string, patch: Partial<ChecklistActual>) => void;
  onMarkIn: (lineKey: string) => void;
  onUndoIn: (lineKey: string) => void;
  onMissingChange: (lineKey: string, reason: MissingReason | null, text: string) => void;
  locationListId?: string;
  specOf?: (assetId: string) => SpecCell;
}) {
  const { line, status } = row.view;
  const key = line.lineKey;
  const actual = row.actual ?? EMPTY_ACTUAL;
  const isIn = status.state === 'in';
  const locked = status.state === 'locked';
  const diff = isIn ? lineDiff(actual, line) : [];
  const ids = [line.assetId && `자산번호 ${line.assetId}`, line.serial && `S/N ${line.serial}`].filter(Boolean) as string[];
  const product = [line.category || line.item, [line.maker, line.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  const tone = status.state === 'in' ? 'in' : status.state === 'locked' ? 'locked' : status.state === 'missing' ? 'missing' : 'open';

  return (
    <div
      role="listitem"
      id={`wd-cf-row-${row.view.confirmId}-${key}`}
      className={`wd-cf-row ${tone}${diff.length ? ' has-diff' : ''}${row.problem ? ' has-problem' : ''}`}
    >
      <div className="wd-cf-ref">
        <span className="wd-cf-reflabel">확인서</span>
        <b className="wd-cf-prod">{product || lineLabel(line)}</b>
        <span className="wd-cf-ids">{ids.length ? ids.join(' · ') : '번호 안 적혀 있음'}</span>
        {line.seq && <span className="wd-cf-seq">순번 {line.seq}</span>}
        {specOf && line.assetId && (
          <span className="wd-cf-spec-row">
            <span className="wd-cf-spec-k">재고 사양</span> <SpecText cell={specOf(line.assetId)} lineCategory={line.category} />
          </span>
        )}
      </div>

      <div className="wd-cf-act">
        {locked ? (
          <span className="wd-cf-sub">이미 보낸 보고에 들어온 기기예요 — 여기서는 안 고쳐요.</span>
        ) : (
          <>
            <div className="wd-cf-inputs">
              <label className="wd-field">
                <span>실제 자산번호</span>
                <input
                  value={actual.assetId}
                  maxLength={WITHDRAWAL_FIELD_MAX.assetId}
                  placeholder={line.assetId || '예: A0001'}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={disabled}
                  onChange={(e) => onActualChange(key, { assetId: e.target.value.toUpperCase() })}
                />
              </label>
              <label className="wd-field">
                <span>실제 S/N</span>
                <input
                  value={actual.serial}
                  maxLength={WITHDRAWAL_FIELD_MAX.serial}
                  placeholder={line.serial || '제조사 시리얼'}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={disabled}
                  onChange={(e) => onActualChange(key, { serial: e.target.value })}
                />
              </label>
            </div>

            {diff.length > 0 && (
              <label className={`wd-check wd-cf-diff${actual.lineAck ? ' on' : ''}`}>
                <input type="checkbox" checked={actual.lineAck} disabled={disabled} onChange={(e) => onActualChange(key, { lineAck: e.target.checked })} />
                <span>
                  <b>확인서와 다름</b> — {diff.map((f) => (f === 'assetId' ? '자산번호' : 'S/N')).join('·')}가 확인서와 달라요. 맞으면 ☑ 확인
                  <small>카톡·재고에는 오른쪽 실제 값이 가요.</small>
                </span>
              </label>
            )}

            {isIn ? (
              <ManualFields
                category={line.category}
                value={{
                  condition: actual.condition,
                  accessories: actual.accessories,
                  note: actual.note,
                  stockWant: actual.stockWant,
                  stockLocation: actual.stockLocation,
                }}
                disabled={disabled}
                onChange={(patch) => onActualChange(key, patch)}
                locationListId={locationListId}
              />
            ) : (
              <MissingReasonChips
                reason={status.state === 'missing' ? (row.missingReason ?? status.reason) : null}
                text={status.state === 'missing' ? (row.missingText ?? status.text) : ''}
                disabled={disabled}
                invalid={!!row.problem}
                onChange={(reason, text) => onMissingChange(key, reason, text)}
              />
            )}
          </>
        )}
        {row.problem && <div className="wd-cf-problem">{row.problem}</div>}
      </div>

      <div className="wd-cf-res">
        {status.state === 'in' && <span className="wd-badge tone-good">✅ 들어옴</span>}
        {status.state === 'locked' && (
          <span className="wd-badge tone-muted">🔒 이미 보고됨 ({ymdShort(status.earlier.reportDate)})</span>
        )}
        {status.state === 'missing' && <span className="wd-badge tone-warn">⏸ 안 들어옴 · {status.reason}</span>}
        {status.state === 'open' && <span className="wd-badge tone-muted">아직 안 정함</span>}

        {status.state === 'in' && status.earlier && (
          <span className="wd-cf-note-warn">⚠ {ymdShort(status.earlier.reportDate)} 보고에도 들어왔어요</span>
        )}
        {(status.state === 'in' || status.state === 'missing' || status.state === 'open') && status.testEarlier && (
          <span className="wd-cf-sub">시험 보고에 있음 ({ymdShort(status.testEarlier.reportDate)})</span>
        )}
        {(status.state === 'open' || status.state === 'missing') && row.prevMissing && (
          <span className="wd-cf-prev" title="같은 확인서로 이미 보낸 반출 보고에 적힌 이유예요 — 이번 보고의 이유는 따로 골라요">
            지난 보고 {ymdShort(row.prevMissing.reportDate)}: {row.prevMissing.reason}
            {row.prevMissing.reason === '기타' && row.prevMissing.text ? ` · ${row.prevMissing.text}` : ''}
          </span>
        )}

        {(status.state === 'open' || status.state === 'missing') && (
          <button type="button" className="btn btn-ghost wd-btn wd-cf-markin" onClick={() => onMarkIn(key)} disabled={disabled}>
            이 줄로 들어옴
          </button>
        )}
        {status.state === 'in' && (
          <button type="button" className="wd-link wd-cf-undo" onClick={() => onUndoIn(key)} disabled={disabled}>
            들어온 거 아님
          </button>
        )}
      </div>
    </div>
  );
}
