'use client';

import type { OverhaulInboxListResult, OverhaulInboxRowView } from '@/lib/overhaulSpec/types';
import { OhBadge } from './OverhaulRowsTable';

type Props = {
  /** null = 아직 안 읽음 */
  list: OverhaulInboxListResult | null;
  loading: boolean;
  /** '' = 오류 없음 */
  error: string;
  onRefresh: () => void;
  /** [담기] · [전부 담기] */
  onTake: (ids: string[]) => void;
  /** [🗑 지우기] — 손볼 것·기록됨 둘 다 목록에서 치움(저장된 기록은 그대로) */
  onVoid: (ids: string[]) => void;
  /** [↩ 되살리기] — 치운 줄을 다시 목록으로(잘못 치웠을 때) */
  onRestore: (ids: string[]) => void;
  /** 이 줄들은 단추를 잠금 */
  busyIds: readonly string[];
};

/** 손볼 것 이유 → 쉬운 말 한 줄(설계 §2-4 "사람이 할 일") */
const PROBLEM_TEXT: Record<string, string> = {
  no_asset_id: '자산번호를 못 읽었어요 — [담기] 후 자산번호를 적고 저장',
  unreadable: '부품을 못 읽었어요 — [담기] 후 부품 칸을 적고 저장',
  broken_text: '글자가 깨진 것 같아요 — .bat 를 UTF-8 로 저장해 다시 올려 주세요',
  too_long: '원문이 너무 길어요 — 줄여서 다시 올려 주세요',
  same_day: '같은 기기·같은 날 기록이 이미 있어요 — [담기] 후 "나중 것으로 바꾸기"를 골라 저장',
  stock_read_failed: 'IT재고를 못 읽었어요 — [담기] 후 미리보기를 누르고 저장',
  db_error: '저장에 실패했어요 — [담기] 후 다시 저장',
  no_vendor_column: '남의 기기 칸이 아직 없어요 — 담당자가 SQL 순서표 51번을 실행한 뒤 [담기] 후 저장해 주세요',
};

function problemText(code: string): string {
  if (!code) return '확인이 필요해요 — [담기] 후 미리보기';
  return PROBLEM_TEXT[code] ?? '확인이 필요해요 — [담기] 후 미리보기';
}

/** 받은 때 — 한국 시각 "12.15 14:03" */
function whenText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const p = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${g('month')}.${g('day')} ${g('hour')}:${g('minute')}`;
}

function stateBadge(r: OverhaulInboxRowView) {
  if (r.state === 'new') return <OhBadge tone="warn">손볼 것</OhBadge>;
  if (r.state === 'done') {
    return r.specId ? <OhBadge tone="good">기록됨</OhBadge> : <OhBadge tone="bad">기록이 지워짐</OhBadge>;
  }
  return <OhBadge tone="muted">치움</OhBadge>;
}

/**
 * 📥 CMD 로 받은 원문 — 손볼 것 목록. 값은 전부 props(서버 액션은 위 OverhaulPage 가 부름).
 * 원문 글자는 여기 오지 않음 — 자산번호·시각·이유·글자 수만.
 */
export default function OverhaulInboxBox({ list, loading, error, onRefresh, onTake, onVoid, onRestore, busyIds }: Props) {
  const busy = new Set(busyIds);
  const refreshBtn = (
    <button type="button" className="btn oh-btn" disabled={loading} onClick={onRefresh} aria-label="받은 원문 다시 읽기">
      {loading ? '읽는 중…' : '🔄'}
    </button>
  );
  const errorBand = error ? <div className="oh-band is-warn">{error}</div> : null;

  if (list && !list.ok && list.missingTable) {
    return (
      <div className="oh-inbox">
        <div className="oh-inbox-head">
          <b>📥 CMD 로 받은 원문</b>
          {refreshBtn}
        </div>
        <div className="oh-band is-warn">SQL 먼저 — 받은 원문함 표(47번)를 아직 안 만들었어요</div>
        {errorBand}
      </div>
    );
  }

  if (!list) {
    return (
      <div className="oh-inbox">
        <div className="oh-inbox-head">
          <b>📥 CMD 로 받은 원문</b>
          {refreshBtn}
        </div>
        {errorBand}
        <div className="oh-sub">{loading ? '받은 원문을 읽는 중이에요…' : '아직 읽지 않았어요. 🔄 를 눌러 주세요.'}</div>
      </div>
    );
  }

  if (!list.ok) {
    return (
      <div className="oh-inbox">
        <div className="oh-inbox-head">
          <b>📥 CMD 로 받은 원문</b>
          {refreshBtn}
        </div>
        <div className="oh-band is-bad">받은 원문을 읽지 못했어요 — {list.error || '잠시 뒤 🔄 를 눌러 주세요'}</div>
        {errorBand}
      </div>
    );
  }

  const todo = list.rows.filter((r) => r.state === 'new');
  const todoIds = todo.map((r) => r.id);
  const allDisabled = todoIds.length === 0 || todoIds.some((id) => busy.has(id));

  const table = (rows: OverhaulInboxRowView[], showState: boolean) => (
    <table className="m-cards oh-table oh-inbox-table">
      <thead>
        <tr>
          <th data-m="title">자산번호</th>
          {showState ? (
            <th data-m="badge" data-label="상태">
              상태
            </th>
          ) : null}
          <th data-m="sub">받은 시각</th>
          <th data-m="inline" data-label="글자">
            글자 수
          </th>
          <th data-m="full" data-label="이유">
            이유
          </th>
          <th data-m="actions" data-label="처리">
            처리
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const locked = busy.has(r.id);
          return (
            <tr key={r.id} className={`oh-row${r.state === 'new' ? '' : ' is-done'}`}>
              <td>
                <b>{r.assetHint || '번호 없음'}</b>
              </td>
              {showState ? <td>{stateBadge(r)}</td> : null}
              <td>{whenText(r.receivedAt)}</td>
              <td>{r.textChars.toLocaleString('ko-KR')}자</td>
              <td>{r.state === 'new' ? problemText(r.problem) : r.state === 'done' && !r.specId ? '기록이 지워졌어요' : '-'}</td>
              <td>
                {r.state === 'new' || r.state === 'done' ? (
                  <>
                    <button type="button" className={`btn oh-btn${r.state === 'new' ? ' btn-primary' : ''}`} disabled={locked} onClick={() => onTake([r.id])}>
                      담기
                    </button>
                    <button
                      type="button"
                      className="btn oh-btn"
                      disabled={locked}
                      onClick={() => onVoid([r.id])}
                      title={r.state === 'done' ? '목록에서만 치워요 — 저장된 기록은 그대로예요' : '저장 안 하고 목록에서 치워요'}
                    >
                      🗑 지우기
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn oh-btn"
                    disabled={locked}
                    onClick={() => onRestore([r.id])}
                    title="다시 목록으로 꺼내요 — 기록이 됐던 줄은 '기록됨'으로 돌아가요"
                  >
                    ↩ 되살리기
                  </button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const allDetails =
    list.rows.length > 0 ? (
      <details className="oh-recent oh-inbox-all">
        <summary>▸ 받은 것 전부 ({list.rows.length})</summary>
        {table(list.rows, true)}
      </details>
    ) : null;

  if (todo.length === 0) {
    return (
      <div className="oh-inbox is-empty">
        <div className="oh-inbox-head">
          <span className="oh-dim">CMD 로 받은 원문 — 손볼 것 없음</span>
          {refreshBtn}
        </div>
        {errorBand}
        {allDetails}
      </div>
    );
  }

  return (
    <div className="oh-inbox">
      <div className="oh-inbox-head">
        <b>📥 CMD 로 받은 원문 — 손볼 것 {list.newCount}건</b>
        {refreshBtn}
      </div>
      {errorBand}
      <div className="oh-inbox-bar">
        <span className="oh-sub">[담기]를 누르면 원문이 아래 붙여넣기 칸으로 들어가요. 저장해야 기록이 돼요. 안 올릴 거면 [🗑 지우기].</span>
        {todo.length > 1 ? (
          <button type="button" className="btn btn-primary oh-btn" disabled={allDisabled} onClick={() => onTake(todoIds)}>
            전부 담기 ({todo.length})
          </button>
        ) : null}
      </div>
      {list.newCount > todo.length ? (
        <div className="oh-band">손볼 것이 {list.newCount}건이라 앞의 {todo.length}건만 보여요. 처리하고 🔄 를 누르면 다음 건이 떠요.</div>
      ) : null}
      {table(todo, false)}
      {allDetails}
    </div>
  );
}
