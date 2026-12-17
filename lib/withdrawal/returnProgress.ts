/**
 * 반출 보고 끝 계산(순수) — 영업 확인서 목록(/confirm-form)의 "📥 반출 끝 12/1 · 📥 반출 1/2 · 미회수 1" 표시,
 * 새 반출 보고 고르기의 "📌 아직 다 안 들어온 확인서"(pendingConfirmIds), 반출 보고 목록의 "미회수 남음"(unreturnedLines).
 * 설계 docs/tasks/2026-12-01-withdrawal-confirm-image.md R1~R4·R10 → **2026-12-03 사용자 결정으로 끝 기준 바뀜**:
 * "반출로 아직 안 들어온 거는 계속 남겨 줘야 미회수인지 아닌지 알지" — 안 들어온 이유(고객 보관·분실·다음에 회수·확인서 잘못·기타)가
 * 무엇이든 **기기가 실제로 들어올 때까지 미회수**. 끝 = IT 줄이 전부 들어옴일 때만.
 *
 * - 확인서 IT 줄마다: 들어옴(어느 보고든 기기가 그 줄) / 안 들어옴(그 밖 전부 — 이유를 적었든, 보고 뒤 영업이 더한 줄이든).
 *   보고 쪽 옛 열쇠(lineKey)는 지문(findLineByKey)으로 **지금 ① 줄**에 맞춤 — 영업이 보고 뒤에 줄을 고쳐 못 맞추면 안 들어옴(→ 일부로 돌아옴).
 * - 끝(done) = IT 줄 1개 이상 + 전부 들어옴. 일부(partial) = 보고가 있는데 끝이 아님. 보고 없음·IT 줄 0 = 결과에 안 넣음.
 * - **시험 보고는 computeReturnProgress·pendingConfirmIds·earlierMissingLines 에 넣지 않음**(R4 바뀜 2026-12-01 — 연습 보고는 끝 계산에서 뺌).
 *   걸러내기는 읽는 쪽(returnProgressSource·confirmSource)이 is_test=false 로 함. 취소된 보고는 confirm_ids 가 비어 겹침으로 안 잡힘.
 *   unreturnedLines 만 시험·취소 보고를 받아서 스스로 뺌(목록은 둘 다 읽어 오므로).
 * - 아무것도 쓰지 않음. import 는 같은 폴더 순수 파일(confirmLines)과 타입뿐 — 브라우저(배지 글자)도 서버(계산)도 같은 파일을 씀.
 */
import { findLineByKey, itLines } from './confirmLines';
import type {
  ConfirmEarlierMissing,
  ConfirmLine,
  ConfirmLineRef,
  MissingUnit,
  ReturnConfirm,
  WithdrawalUnreturnedLine,
} from './types';

/** 목록 한 줄에 보여 줄 반출 진행 — 확인서 하나 */
export type ReturnDone = {
  /** done = IT 줄 전부 들어옴(끝) / partial = 보고는 있는데 아직 안 들어온 기기가 있음 */
  state: 'done' | 'partial';
  /** 들어온 줄 수(분자) */
  done: number;
  /** IT 줄 수(분모) */
  total: number;
  /** 아직 안 들어온 줄 수(미회수 = total − done — 안 들어온 이유와 상관없음) */
  missing: number;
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
  /** 안 들어온 줄 + 이유(끝 계산엔 안 씀 — 들어옴만 셈. 지난 이유 보여 주기 earlierMissingLines 재료) */
  missing: readonly MissingUnit[];
};

/** 계산에 넣는 지금 확인서(① — 줄은 지금 줄) */
export type ProgressConfirm = { id: string; lines: ConfirmLine[] };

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
    // 줄 0 확인서(영업이 회수 기기를 안 적음)는 결과에 넣지 않음. '끝(done)'으로 만들면 영업 목록에 '반출 끝'이 떠 미회수를 못 봄 — 2026-12-18
    if (!lines.length) continue;

    // 들어옴 = 어느 보고든 기기가 그 줄. 안 들어온 이유는 끝 계산에 안 씀(2026-12-03 — 이유와 상관없이 미회수)
    const inKeys = new Set<string>();
    for (const r of mine) {
      for (const u of r.units) {
        const ref = u.confirmLine;
        if (!ref || ref.confirmId !== c.id) continue;
        const hit = findLineByKey(lines, ref.lineKey);
        if (hit) inKeys.add(hit.lineKey);
      }
    }

    const done = lines.filter((l) => inKeys.has(l.lineKey)).length;
    let latest = mine[0];
    for (const r of mine) if (r.reportDate >= latest.reportDate) latest = r;
    out[c.id] = {
      state: done === lines.length ? 'done' : 'partial',
      done,
      total: lines.length,
      missing: lines.length - done,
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

/** 배지 글자 — 끝: '📥 반출 끝 12/1' · 일부: '📥 반출 1/2 · 미회수 1' */
export function returnBadgeLabel(p: Pick<ReturnDone, 'state' | 'done' | 'total' | 'missing' | 'reportDate'>): string {
  if (p.state === 'done') {
    const d = shortDate(p.reportDate);
    return d ? `📥 반출 끝 ${d}` : '📥 반출 끝';
  }
  return `📥 반출 ${p.done}/${p.total}${p.missing > 0 ? ` · 미회수 ${p.missing}` : ''}`;
}

// ── 📌 아직 다 안 들어온 확인서 후보(새 반출 보고 첫 화면 — confirmSource listPendingReturnConfirms) ──────────────

/**
 * 반출 보고(시험 아님·취소 아님, **저장된 순서 = 오래된 것 먼저**)의 confirm_ids·missing_units 만으로 "아직 다 안 들어왔을" 확인서 id.
 * 규칙: 확인서마다 **그 확인서가 든 가장 늦게 저장된 보고**에 그 확인서의 안 들어옴 줄이 하나라도 있으면 후보.
 * 왜 가장 늦은 보고만 보면 되나: 보낼 때 고른 확인서의 IT 줄은 전부 (이 보고에 들어옴) ∪ (이미 보낸 보고에 들어옴 = 잠금) ∪ (안 들어옴 + 이유)여야
 * 보내짐(remainingLineProblems — 서버·화면 같은 함수). 그래서 어느 보고에도 안 들어온 줄은 가장 늦은 보고의 안 들어옴에 꼭 있음.
 * (예외: 그 보고 뒤에 영업이 줄을 더한 확인서는 후보에 안 잡힘.) 후보일 뿐 — 정확한 판정은 부르는 쪽이 units 를 읽은 뒤 computeReturnProgress 로.
 * units(jsonb 큼)를 안 읽고 후보를 좁히려는 것. 돌려주는 순서 = 가장 늦은 보고가 늦은 것 먼저.
 */
export function pendingConfirmIds(reports: readonly { confirmIds: readonly string[]; missing: readonly MissingUnit[] }[]): string[] {
  const latest = new Map<string, number>();
  reports.forEach((r, i) => {
    for (const cid of r.confirmIds) latest.set(cid, i);
  });
  const out: { cid: string; at: number }[] = [];
  for (const [cid, i] of latest) {
    if (reports[i].missing.some((m) => m.confirmId === cid)) out.push({ cid, at: i });
  }
  return out.sort((a, b) => b.at - a.at).map((x) => x.cid);
}

/**
 * 지난 보고에 적힌 안 들어온 이유 전부(저장된 순서 — 뒤가 더 늦음). 새 보고 체크표의 흐린 "지난 보고 12/1: 고객 보관"(보여 주기만 —
 * 미리 채우지 않음). reports = 시험 아닌 것만(computeReturnProgress 와 같은 재료). lineKey 는 그 보고에 적힌 열쇠(화면이 지문으로 지금 줄에 맞춤).
 */
export function earlierMissingLines(reports: readonly ProgressReport[]): ConfirmEarlierMissing[] {
  const out: ConfirmEarlierMissing[] = [];
  for (const r of reports) {
    for (const m of r.missing) {
      if (!r.confirmIds.includes(m.confirmId)) continue;
      out.push({ confirmId: m.confirmId, lineKey: m.lineKey, reason: m.reason, text: m.text, reportId: r.id, reportDate: r.reportDate });
    }
  }
  return out;
}

// ── 반출 보고 목록 "미회수 남음"(store readWithdrawalList — 이미 읽은 칸만, 추가 읽기 0) ──────────────────────────────

/** 목록 계산에 넣는 보고 하나(저장된 사본·기기·안 들어옴 — 읽는 쪽이 만든 모양) */
export type UnreturnedSourceReport = {
  id: string;
  reportDate: string;
  isTest: boolean;
  voided: boolean;
  /** 보낼 때 저장한 확인서 사본(IT 줄만) */
  confirms: readonly ReturnConfirm[];
  units: readonly { confirmLine?: ConfirmLineRef | null }[];
  missing: readonly MissingUnit[];
};

/**
 * 지금도 안 들어온 기기 목록 + 보고마다 "그 보고에서 안 들어옴이라고 적었는데 아직도 안 들어온" 수.
 * reports = **저장된 순서(오래된 것 먼저)**. 시험·취소 보고는 여기서 뺌.
 * 줄 = 확인서마다 그 확인서가 든 가장 늦은 살아 있는 보고의 사본 줄(IT 줄만). 들어옴 = 어느 살아 있는 보고든 기기가 그 줄(지문으로 맞춤).
 * 미회수 = 어느 보고에서든 안 들어옴이라고 적었고 + 아직 안 들어옴. 이유·보고 = 마지막으로 안 들어옴이라고 적은 보고.
 * 순서 = 마지막 보고가 늦은 것 먼저 → 확인서 줄 순서. 받은 보고 밖(목록 500건 밖)은 모름 — 부르는 쪽이 "최근 n건 안에서".
 */
export function unreturnedLines(reports: readonly UnreturnedSourceReport[]): { lines: WithdrawalUnreturnedLine[]; byReport: Record<string, number> } {
  const live = reports.filter((r) => !r.isTest && !r.voided);
  // 확인서마다 가장 늦은 사본
  const copy = new Map<string, ReturnConfirm>();
  for (const r of live) for (const c of r.confirms) copy.set(c.id, c);
  const lineOf = (confirmId: string, lineKey: string): { c: ReturnConfirm; line: ConfirmLine; index: number } | null => {
    const c = copy.get(confirmId);
    if (!c) return null;
    const lines = itLines(c);
    const line = findLineByKey(lines, lineKey);
    return line ? { c, line, index: lines.indexOf(line) } : null;
  };

  const inKeys = new Set<string>();
  const last = new Map<string, { m: MissingUnit; r: UnreturnedSourceReport; order: number; hit: { c: ReturnConfirm; line: ConfirmLine; index: number } }>();
  const perReport = new Map<string, Set<string>>();
  live.forEach((r, order) => {
    for (const u of r.units) {
      const ref = u.confirmLine;
      const hit = ref ? lineOf(ref.confirmId, ref.lineKey) : null;
      if (hit) inKeys.add(`${hit.c.id}/${hit.line.lineKey}`);
    }
    for (const m of r.missing) {
      const hit = lineOf(m.confirmId, m.lineKey);
      if (!hit) continue;
      const k = `${hit.c.id}/${hit.line.lineKey}`;
      last.set(k, { m, r, order, hit });
      const s = perReport.get(r.id) ?? new Set<string>();
      s.add(k);
      perReport.set(r.id, s);
    }
  });

  const rows: { row: WithdrawalUnreturnedLine; order: number; index: number }[] = [];
  for (const [k, v] of last) {
    if (inKeys.has(k)) continue;
    const { c, line, index } = v.hit;
    rows.push({
      row: {
        confirmId: c.id,
        docNo: c.docNo,
        type: c.type,
        company: c.company,
        lineKey: line.lineKey,
        category: line.category,
        item: line.item,
        model: line.model,
        assetId: line.assetId,
        serial: line.serial,
        reason: v.m.reason,
        text: v.m.text,
        reportId: v.r.id,
        reportDate: v.r.reportDate,
      },
      order: v.order,
      index,
    });
  }
  rows.sort((a, b) => b.order - a.order || a.row.confirmId.localeCompare(b.row.confirmId) || a.index - b.index);

  const byReport: Record<string, number> = {};
  for (const [rid, keys] of perReport) {
    const n = [...keys].filter((k) => !inKeys.has(k)).length;
    if (n > 0) byReport[rid] = n;
  }
  return { lines: rows.map((x) => x.row), byReport };
}

// ── (2026-12-10 들어올 예정 — 설계 docs/tasks/2026-12-10-incoming-forecast.md IN4) 확인서마다 가장 늦은 보고의 안 들어옴 줄 ──────────────

/** 확인서 하나의 반출 보고 상태(confirm_ids·missing_units·report_date 만으로 — units 안 읽음) */
export type LatestMissing = {
  /** 이 확인서가 든 가장 늦게 저장된 보고 */
  reportId: string;
  /** 그 보고의 회수일 'YYYY-MM-DD' */
  reportDate: string;
  /** 이 확인서가 든 보고 수 */
  reports: number;
  /** 그 보고의 이 확인서 안 들어옴 줄(이유 포함). 비면 = 그 밖 줄은 전부 들어옴 */
  missing: MissingUnit[];
};

/**
 * pendingConfirmIds 와 같은 근거(가장 늦게 **저장된** 보고 = reports 배열 뒤쪽)로, 확인서마다 그 보고의 안 들어옴 줄을 이유까지 돌려줌.
 * reports = 시험 아닌 보고·저장된 순서(오래된 것 먼저) — 읽는 쪽이 거름. 결과 열쇠 = 확인서 id(보고에 든 것만).
 * 그 보고의 안 들어옴에 없는 IT 줄 = 들어옴(보낼 때 남은 줄 검사 — 모든 IT 줄은 들어옴 ∪ 이미 들어옴 ∪ 안 들어옴+이유).
 * 보고 뒤 영업이 더한 줄은 들어옴으로 보임(덜 세는 쪽 — 설계 §7). 아무것도 쓰지 않음.
 */
export function latestMissingByConfirm(
  reports: readonly { id: string; reportDate: string; confirmIds: readonly string[]; missing: readonly MissingUnit[] }[],
): Map<string, LatestMissing> {
  const latest = new Map<string, number>();
  const count = new Map<string, number>();
  reports.forEach((r, i) => {
    for (const cid of new Set(r.confirmIds)) {
      latest.set(cid, i);
      count.set(cid, (count.get(cid) ?? 0) + 1);
    }
  });
  const out = new Map<string, LatestMissing>();
  for (const [cid, i] of latest) {
    const r = reports[i];
    out.set(cid, {
      reportId: r.id,
      reportDate: r.reportDate,
      reports: count.get(cid) ?? 1,
      missing: r.missing.filter((m) => m.confirmId === cid).map((m) => ({ ...m })),
    });
  }
  return out;
}
