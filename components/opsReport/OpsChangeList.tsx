import { fieldLabel, LINE_FIELD_LABEL, LINE_KIND_LABEL } from '@/lib/opsReport/lines';
import { isMonthPeriod, periodLabel } from '@/lib/opsReport/period';
import { SAVING_LABEL } from '@/lib/opsReport/saving';
import type { OpsAssetKey, OpsChange, OpsManual, OpsSavingKey } from '@/lib/opsReport/types';
import { kstWhen } from './OpsDrawer';

/**
 * 값 변경 이력 — 저장된 manual.changes 를 최근 것부터(지우는 길 없음). part 를 주면 그 창 것만, 없으면 전부(전송·변경 이력 창).
 * 고객사·기준 연월은 이력이 들어 있는 보고서 줄(it_ops_reports — 업체·기간마다 한 줄)의 것이라 줄마다 안 적고 머리에 한 번.
 */

export function assetLabel(key: OpsAssetKey, period: string): string {
  if (key === 'assetTotal') return '현재 등록 자산';
  if (key === 'assetNew') return '신규 등록';
  if (key === 'assetOut') return '회수·폐기';
  return `${isMonthPeriod(period) ? '전월' : '전년'} 대비`;
}

const FIELD: Record<string, string> = { title: '상품명', reason: '추천 이유', problem: '고객 문제·확인 근거', offer: '제안 내용', effect: '예상 효과', price: '금액', ok: '승인', add: '추가', remove: '제외', reset: '되돌리기' };
/** 상세 이력 보정 — 날짜·품목 … 칸 이름 + 일 이름 */
const LINE: Record<string, string> = { ...LINE_FIELD_LABEL, add: '수동 추가', drop: '제외', restore: '복원', remove: '추가 취소', keep: '원본 변경 확인' };

function textOf(c: OpsChange, period: string): { what: string; detail: string } {
  if (c.part === 'line') return { what: `${c.on} · ${c.field === 'text' && c.on.startsWith(LINE_KIND_LABEL.ticket) ? fieldLabel('ticket', 'text') : (LINE[c.field] ?? c.field)}`, detail: [c.field === 'add' ? c.to : `${c.from || '(빈칸)'} → ${c.to || '(빈칸)'}`, c.why ? `사유: ${c.why}` : ''].filter(Boolean).join(' · ') };
  const what = c.part === 'asset' ? assetLabel(c.on as OpsAssetKey, period) : c.part === 'saving' ? (SAVING_LABEL[c.on as OpsSavingKey] ?? c.on) : `${c.on} · ${FIELD[c.field] ?? c.field}`;
  const move = c.field === 'add' ? '추천 상품에 더함' : `${c.from || '(빈칸)'} → ${c.to || '(빈칸)'}`;
  return { what, detail: [move, c.why ? `사유: ${c.why}` : ''].filter(Boolean).join(' · ') };
}

/** 창 아래 단추 — 목록이 길어도 이력으로 바로 내려감 */
export function ChangesButton({ manual, part }: { manual: OpsManual; part: OpsChange['part'] }) {
  const n = (manual.changes ?? []).filter((c) => c.part === part).length;
  return (
    <button type="button" className="btn btn-ghost" onClick={() => document.getElementById('opr-changes')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
      변경 이력{n ? ` ${n}건` : ''}
    </button>
  );
}

export default function OpsChangeList({ manual, part, company, period }: { manual: OpsManual; part?: OpsChange['part']; company: string; period: string }) {
  const list = (manual.changes ?? []).filter((c) => !part || c.part === part).reverse();
  return (
    <>
      <h3 className="opr-dw-sec" id="opr-changes">
        {part ? '변경 이력' : '자산·제안·절감·상세 이력 변경 이력'} <small>최근 것부터 · 지울 수 없어요</small>
      </h3>
      <p className="opr-ch-of">
        고객사 <b>{company}</b> · 보고서 기준 <b>{periodLabel(period)}</b>
      </p>
      {list.length ? (
        <ol className="opr-ev">
          {list.map((c, i) => {
            const t = textOf(c, period);
            return (
              <li key={`${c.at}-${i}`}>
                <b>{t.what}</b>
                <span className="w">
                  {kstWhen(c.at)} · {c.by || '이름 없음'}
                </span>
                <span className="d">{t.detail}</span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="opr-dw-wait">아직 손으로 고친 기록이 없어요</p>
      )}
      {manual.changesCut ? <p className="opr-run">자리가 모자라 오래된 이력 {manual.changesCut}건은 빠졌어요 — 누가 언제 저장했는지는 &apos;전송·변경 이력&apos;에 남아 있어요.</p> : null}
    </>
  );
}
