/**
 * 반출 보고 끝 계산(순수) — 영업 확인서 목록(/confirm-form)의 "📥 반출 끝 12/1 · 📥 반출 1/2" 표시.
 * 설계 docs/tasks/2026-12-01-withdrawal-confirm-image.md R1~R4·R10.
 *
 * - 확인서 IT 줄마다 상태: 들어옴(어느 보고든 기기가 그 줄) > 끝난 안 들어옴('다음에 회수' 아닌 이유) > 나중('다음에 회수') > 안 정함.
 *   보고 쪽 옛 열쇠(lineKey)는 지문(findLineByKey)으로 **지금 ① 줄**에 맞춤 — 영업이 보고 뒤에 줄을 고쳐 못 맞추면 '안 정함'(→ 일부로 돌아옴).
 * - 끝(done) = IT 줄 1개 이상 + 전부 들어옴·끝난 안 들어옴. 일부(partial) = 보고가 있는데 끝이 아님. 보고 없음·IT 줄 0 = 결과에 안 넣음.
 * - **시험 보고는 이 함수에 넣지 않음**(R4 바뀜 2026-12-01 — 연습 보고는 끝 계산에서 뺌). 걸러내기는 읽는 쪽(returnProgressSource)이
 *   is_test=false 로 한 번만 함 — 여기서 또 거르지 않음(한 곳).
 * - 아무것도 쓰지 않음. import 는 같은 폴더 순수 파일(confirmLines)과 타입뿐 — 브라우저(배지 글자)도 서버(계산)도 같은 파일을 씀.
 */
import { findLineByKey, itLines } from './confirmLines';
import type { ConfirmLine, ConfirmLineRef, MissingUnit } from './types';

/** 목록 한 줄에 보여 줄 반출 진행 — 확인서 하나 */
export type ReturnDone = {
  /** done = 전부 처리(끝) / partial = 보고는 있는데 아직 남음 */
  state: 'done' | 'partial';
  /** 들어옴 + 끝난 안 들어옴 줄 수(분자) */
  done: number;
  /** IT 줄 수(분모) */
  total: number;
  /** '다음에 회수'로 미룬 줄 수 */
  later: number;
  /** 가장 최근 보고(회수일 → 먼저 저장된 순서 뒤쪽) — 배지 링크 /withdrawal/<id> */
  reportId: string;
  /** 그 보고의 회수일 'YYYY-MM-DD' */
  reportDate: string;
  /** 이 확인서가 들어간 보고 수 */
  reports: number;
};

/** 계산에 넣는 반출 보고(시험 아닌 것만 — 읽는 쪽이 거름). reports 는 저장된 순서(오래된 것 먼저) */
export type ProgressReport = {
  id: string;
  /** 회수일 'YYYY-MM-DD' */
  reportDate: string;
  /** 보고 표 confirm_ids */
  confirmIds: readonly string[];
  /** 보고 기기 — 확인서 줄에 들어온 것만 confirmLine 을 봄 */
  units: readonly { confirmLine?: ConfirmLineRef | null }[];
  /** 안 들어온 줄 + 이유 */
  missing: readonly MissingUnit[];
};

/** 계산에 넣는 지금 확인서(① — 줄은 지금 줄) */
export type ProgressConfirm = { id: string; lines: ConfirmLine[] };

const LATER_REASON = '다음에 회수';

type LineState = 'in' | 'ended' | 'later' | 'open';

/**
 * 확인서마다 반출 진행. 결과 열쇠는 확인서 id — **보고가 있고 IT 줄이 있는** 확인서만 들어감.
 * reports 순서가 곧 "저장된 순서"(가장 최근 = 회수일이 가장 늦은 것, 같으면 뒤쪽).
 */
export function computeReturnProgress(
  confirms: readonly ProgressConfirm[],
  reports: readonly ProgressReport[],
): Record<string, ReturnDone> {
  const out: Record<string, ReturnDone> = {};
  for (const c of confirms) {
    const mine = reports.filter((r) => r.confirmIds.includes(c.id));
    if (!mine.length) continue;
    const lines = itLines(c);
    if (!lines.length) continue;

    const state = new Map<string, LineState>(lines.map((l) => [l.lineKey, 'open']));
    const rank: Record<LineState, number> = { open: 0, later: 1, ended: 2, in: 3 };
    const raise = (key: string, to: LineState) => {
      if (rank[to] > rank[state.get(key) ?? 'open']) state.set(key, to);
    };
    for (const r of mine) {
      for (const u of r.units) {
        const ref = u.confirmLine;
        if (!ref || ref.confirmId !== c.id) continue;
        const hit = findLineByKey(lines, ref.lineKey);
        if (hit) raise(hit.lineKey, 'in');
      }
      for (const m of r.missing) {
        if (m.confirmId !== c.id) continue;
        const hit = findLineByKey(lines, m.lineKey);
        if (hit) raise(hit.lineKey, m.reason === LATER_REASON ? 'later' : 'ended');
      }
    }

    let done = 0;
    let later = 0;
    for (const s of state.values()) {
      if (s === 'in' || s === 'ended') done += 1;
      else if (s === 'later') later += 1;
    }
    let latest = mine[0];
    for (const r of mine) if (r.reportDate >= latest.reportDate) latest = r;
    out[c.id] = {
      state: done === lines.length ? 'done' : 'partial',
      done,
      total: lines.length,
      later,
      reportId: latest.id,
      reportDate: latest.reportDate,
      reports: mine.length,
    };
  }
  return out;
}

/** 'YYYY-MM-DD' → '12/1'(못 읽으면 '') */
function shortDate(ymd: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(ymd);
  return m ? `${Number(m[1])}/${Number(m[2])}` : '';
}

/** 배지 글자 — 끝: '📥 반출 끝 12/1' · 일부: '📥 반출 1/2' */
export function returnBadgeLabel(p: Pick<ReturnDone, 'state' | 'done' | 'total' | 'reportDate'>): string {
  if (p.state === 'done') {
    const d = shortDate(p.reportDate);
    return d ? `📥 반출 끝 ${d}` : '📥 반출 끝';
  }
  return `📥 반출 ${p.done}/${p.total}`;
}
