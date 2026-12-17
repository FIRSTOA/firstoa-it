/**
 * 반출 보고 — 실제 기기 ↔ 영업 확인서 줄 맞추기·상태·보내기 전 검사(순수). 설계 docs/tasks/2026-12-01-withdrawal-pull-confirm.md
 * P10(자동 맞춤)·P11(다름 → ☑ 확인)·P16(안 들어온 줄 이유·이미 보고된 줄 잠금)·P19(서버 재확인)·P20(가져오기 오래됨)·P7(기간)·§6-1(찾기·정렬).
 * 화면(체크표·미리 보기)과 서버(API·보내기)가 **같은 함수**를 씀 — 규칙을 한쪽만 바꾸지 말 것.
 * import 는 같은 폴더 순수 파일 + 타입만(서버·브라우저 코드 없음 — Node 로 바로 시험).
 */
import {
  SALES_IMPORT_STALE_MS,
  WITHDRAWAL_ACCESSORIES,
  WITHDRAWAL_CONDITIONS,
  WITHDRAWAL_CONFIRM_FIND_MAX,
  WITHDRAWAL_CONFIRM_FUTURE_DAYS,
  WITHDRAWAL_CONFIRM_ID_PATTERN,
  WITHDRAWAL_CONFIRM_MAX,
  WITHDRAWAL_CONFIRM_PAST_DAYS,
  WITHDRAWAL_TODO_PAST_DAYS,
  WITHDRAWAL_CONFIRM_PICK_SPAN_DAYS,
  WITHDRAWAL_MISSING_REASONS,
} from './config';
import { findLineByKey, itLines, sameSeq, seqTokens } from './confirmLines';
import { normalizeAssetId, sameAssetId, sortCandidates } from './matchRules';
import { isValidYmd, type WithdrawalMessageConfirm, type WithdrawalMessageMissing } from './message';
import { sameSerialExact, sameSerialKey, serialKey } from './serialKey';
import type {
  ConfirmAutoMatch,
  ConfirmDiffField,
  ConfirmEarlierLine,
  ConfirmEarlierMissing,
  ConfirmHit,
  ConfirmImportFreshness,
  ConfirmLine,
  ConfirmLineKind,
  ConfirmLineProblem,
  ConfirmLineRef,
  ConfirmLineStatus,
  ConfirmLineView,
  ConfirmLookupRequest,
  ConfirmProgress,
  MissingReason,
  MissingUnit,
  RentalMatchedBy,
  ReturnConfirm,
  ReturnConfirmView,
  WithdrawalCategory,
  WithdrawalCondition,
  WithdrawalConfirmSummary,
} from './types';

// ── 수기 칸 값 검사(P14·P16) ─────────────────────────────────────────────────────────────

export function isWithdrawalCondition(v: unknown): v is WithdrawalCondition {
  return typeof v === 'string' && (WITHDRAWAL_CONDITIONS as readonly string[]).includes(v);
}

export function isMissingReason(v: unknown): v is MissingReason {
  return typeof v === 'string' && (WITHDRAWAL_MISSING_REASONS as readonly string[]).includes(v);
}

/** 확인서 id 꼴인지(영업 export id — WITHDRAWAL_CONFIRM_ID_PATTERN) */
export function isConfirmId(v: unknown): v is string {
  return typeof v === 'string' && WITHDRAWAL_CONFIRM_ID_PATTERN.test(v);
}

/** 기기 상태 — 있으면 그것, 없으면(옛 보고·옛 화면) broken 이면 '고장' 아니면 '정상' */
export function unitCondition(u: { condition?: WithdrawalCondition | null; broken?: boolean }): WithdrawalCondition {
  return isWithdrawalCondition(u.condition) ? u.condition : u.broken ? '고장' : '정상';
}

/** 품목별 부속품 목록(config) */
export function accessoriesFor(category: WithdrawalCategory | ''): readonly string[] {
  return category ? WITHDRAWAL_ACCESSORIES[category] : [];
}

/** 부속품 — 그 품목 목록 안의 이름만, 겹침 없이, 목록 순서대로(서버가 화면 값을 이것으로 거름) */
export function cleanAccessories(category: WithdrawalCategory | '', list: unknown): string[] {
  const got = new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').map((x) => x.trim()) : []);
  return accessoriesFor(category).filter((a) => got.has(a));
}

/**
 * 기기의 근거(P12) — 확인서 줄 / 임대리스트 기록 / 어디에도 없음 체크 / 없음(null = 못 보냄).
 * 확인서 줄이 있으면 rentalRow·notInList 는 안 봄(서버가 순번으로 기록을 붙임 — P13).
 */
export function unitEvidence(u: {
  confirmLine?: ConfirmLineRef | null;
  rentalRow: number | null;
  notInList: boolean;
}): 'confirm' | 'rental' | 'not_in_list' | null {
  if (u.confirmLine && u.confirmLine.confirmId && u.confirmLine.lineKey) return 'confirm';
  if (u.rentalRow != null) return 'rental';
  if (u.notInList) return 'not_in_list';
  return null;
}

// ── 줄 가리키기 ─────────────────────────────────────────────────────────────────────────

/** Map·Set 열쇠용 한 글자열 */
export function lineRefKey(ref: ConfirmLineRef): string {
  return `${ref.confirmId}/${ref.lineKey}`;
}

/** 줄 가리키기 → 지금 확인서·줄(지문으로도 찾음). 확인서가 목록에 없거나 줄을 못 찾으면 null */
export function resolveLineRef(
  confirms: readonly ReturnConfirm[],
  ref: ConfirmLineRef | null | undefined,
): { confirm: ReturnConfirm; line: ConfirmLine } | null {
  if (!ref || !ref.confirmId || !ref.lineKey) return null;
  const confirm = confirms.find((c) => c.id === ref.confirmId);
  if (!confirm) return null;
  const line = findLineByKey(confirm.lines, ref.lineKey);
  return line ? { confirm, line } : null;
}

/** 이미 저장된 보고에 들어온 줄 → 지금 줄 열쇠(lineRefKey)마다 { locked: 시험 아닌 보고, test: 시험 보고 } (먼저 나온 것) */
export function earlierByLine(
  confirms: readonly ReturnConfirm[],
  earlier: readonly ConfirmEarlierLine[],
): Map<string, { locked?: ConfirmEarlierLine; test?: ConfirmEarlierLine }> {
  const out = new Map<string, { locked?: ConfirmEarlierLine; test?: ConfirmEarlierLine }>();
  for (const e of earlier) {
    const hit = resolveLineRef(confirms, e);
    if (!hit) continue;
    const k = lineRefKey({ confirmId: hit.confirm.id, lineKey: hit.line.lineKey });
    const cur = out.get(k) ?? {};
    if (e.isTest) cur.test ??= e;
    else cur.locked ??= e;
    out.set(k, cur);
  }
  return out;
}

/**
 * (2026-12-03) 지난 보고에 적힌 안 들어온 이유 → 지금 줄 열쇠(lineRefKey)마다 **가장 늦게 저장된** 것 하나(list 는 저장된 순서 — 뒤가 늦음).
 * 체크표 흐린 "지난 보고 12/1: 고객 보관"에만 씀 — 상태(confirmLineStatuses)·보내기 검사·카톡 글에는 안 들어감.
 */
export function earlierMissingByLine(
  confirms: readonly ReturnConfirm[],
  list: readonly ConfirmEarlierMissing[],
): Map<string, ConfirmEarlierMissing> {
  const out = new Map<string, ConfirmEarlierMissing>();
  for (const e of list) {
    const hit = resolveLineRef(confirms, e);
    if (!hit) continue;
    out.set(lineRefKey({ confirmId: hit.confirm.id, lineKey: hit.line.lineKey }), e);
  }
  return out;
}

// ── 다름 판정(P11) ──────────────────────────────────────────────────────────────────────

/**
 * 실제 값 ↔ 확인서 줄 값이 **둘 다 있고** 다른 칸. 자산번호 = 대소문자·앞뒤 공백 무시, S/N = serialKey(표기 차이 무시).
 * 한쪽이 비면 다름 아님(확인서에 번호가 없는 게 흔함).
 */
export function lineDiff(actual: { assetId: string; serial: string }, line: Pick<ConfirmLine, 'assetId' | 'serial'>): ConfirmDiffField[] {
  const out: ConfirmDiffField[] = [];
  const ua = normalizeAssetId(actual.assetId);
  const la = normalizeAssetId(line.assetId);
  if (ua && la && ua !== la) out.push('assetId');
  const us = serialKey(actual.serial);
  const ls = serialKey(line.serial);
  if (us && ls && us !== ls) out.push('serial');
  return out;
}

/** 다른 칸이 있어 ☑ 확인(lineAck)이 필요한지 */
export function needsLineAck(actual: { assetId: string; serial: string }, line: Pick<ConfirmLine, 'assetId' | 'serial'>): boolean {
  return lineDiff(actual, line).length > 0;
}

// ── 자동 맞춤(P10) ──────────────────────────────────────────────────────────────────────

type MatchOpts = {
  /** 이 보고의 다른 기기가 이미 가진 줄 — lineRefKey → 기기 순서(0부터) */
  taken?: ReadonlyMap<string, number>;
  /** 지금 맞추는 기기 순서 — taken 에서 자기 자신은 빼고 봄 */
  selfIndex?: number;
  /** 이미 저장된 보고에 들어온 줄(시험 아닌 것만 잠금) */
  earlier?: readonly ConfirmEarlierLine[];
};

const MATCH_STEPS: { by: RentalMatchedBy; test: (input: { assetId?: string | null; serial?: string | null }, l: ConfirmLine) => boolean }[] = [
  { by: 'assetId', test: (i, l) => sameAssetId(i.assetId, l.assetId) },
  { by: 'serial', test: (i, l) => sameSerialExact(i.serial, l.serial) },
  { by: 'serialKey', test: (i, l) => sameSerialKey(i.serial, l.serial) },
];

/**
 * 자산번호·S/N 을 쳤을 때 확인서 줄 자동 맞춤(P10) — 자산번호 같음 → S/N 같음 → serialKey 같음.
 * 앞 단계에서 맞는 줄이 하나라도 있으면 거기서 멈춤(뒤 단계로 안 내려감). 반출 대상 아닌 줄·번호가 빈 줄은 자동으로 안 맞춤
 * (번호가 빈 줄은 suggestOpenLines 로 "이 줄인가요?"만 — 같은 모델 줄이 여럿이어도 자동 없음).
 * 맞은 줄 중: 잠기지도·다른 기기 것도 아닌 줄이 하나 → one / 여럿 → many / 없고 다른 기기 것 → taken / 없고 잠김 → locked.
 */
export function autoMatchLine(
  input: { assetId?: string | null; serial?: string | null },
  confirms: readonly ReturnConfirm[],
  opts: MatchOpts = {},
): ConfirmAutoMatch {
  const locks = earlierByLine(confirms, opts.earlier ?? []);
  for (const step of MATCH_STEPS) {
    const hits: ConfirmLineRef[] = [];
    for (const c of confirms) {
      for (const l of itLines(c)) if (step.test(input, l)) hits.push({ confirmId: c.id, lineKey: l.lineKey });
    }
    if (!hits.length) continue;
    const takenBy = (r: ConfirmLineRef) => {
      const i = opts.taken?.get(lineRefKey(r));
      return i !== undefined && i !== opts.selfIndex ? i : undefined;
    };
    const lockOf = (r: ConfirmLineRef) => locks.get(lineRefKey(r))?.locked;
    const open = hits.filter((r) => takenBy(r) === undefined && !lockOf(r));
    if (open.length === 1) return { state: 'one', ref: open[0], matchedBy: step.by };
    if (open.length > 1) return { state: 'many', refs: open, matchedBy: step.by };
    const taken = hits.find((r) => takenBy(r) !== undefined);
    if (taken) return { state: 'taken', ref: taken, unitIndex: takenBy(taken)!, matchedBy: step.by };
    const locked = hits.find((r) => lockOf(r));
    return { state: 'locked', ref: locked!, earlier: lockOf(locked!)!, matchedBy: step.by };
  }
  return { state: 'none' };
}

/**
 * 번호가 빈 확인서 줄 중 "이 줄로 들어옴"을 고를 후보(자동 아님 — 사람이 고름, P10).
 * 반출 대상·자산번호와 S/N 이 둘 다 빔·안 잠김·다른 기기 것 아님, category 를 주면 같은 품목만.
 */
export function suggestOpenLines(
  category: WithdrawalCategory | '',
  confirms: readonly ReturnConfirm[],
  opts: MatchOpts = {},
): ConfirmLineRef[] {
  const locks = earlierByLine(confirms, opts.earlier ?? []);
  const out: ConfirmLineRef[] = [];
  for (const c of confirms) {
    for (const l of itLines(c)) {
      if (l.assetId || l.serial) continue;
      if (category && l.category !== category) continue;
      const ref = { confirmId: c.id, lineKey: l.lineKey };
      const k = lineRefKey(ref);
      const t = opts.taken?.get(k);
      if (t !== undefined && t !== opts.selfIndex) continue;
      if (locks.get(k)?.locked) continue;
      out.push(ref);
    }
  }
  return out;
}

// ── 순번으로 임대리스트 기록 붙이기(P13) ─────────────────────────────────────────────────────

/**
 * 확인서 줄 기기에 붙일 임대리스트 기록 고르기(P13 — 서버가 순번으로 읽은 기록들 중). 기록이 없으면 null(→ confirm_only/none).
 * 먼저 기기와 같은 품목(category) 기록이 있으면 그중에서만(한 순번에 복합기·노트북이 같이 있을 때 복합기를 붙이지 않게).
 * - 철수 줄(pull): 자산번호 같음 → S/N(serialKey) 같음인 기록 → 없으면 sortCandidates 첫 번째(임대중 → 계약일 최근).
 *   differs = 고른 기록과 실제 번호가 둘 다 있고 다른 칸(주황 "임대리스트 기록과 다름" — 막지 않음)
 * - 교체 전 기기(swap_before): 번호 비교 없이 sortCandidates 첫 번째, differs 없음
 *   (교체하면 works 순번 기록엔 새 기기가 적혀 있는 게 정상 — §2 원인)
 */
export function pickSeqRecord<R extends { rentalRow: number; status: string; contractDate: string; assetCode: string; serial: string; category: WithdrawalCategory | '' }>(
  records: readonly R[],
  kind: ConfirmLineKind,
  actual: { assetId: string; serial: string; category: WithdrawalCategory | '' },
): { record: R; differs: ConfirmDiffField[] } | null {
  if (!records.length) return null;
  const sameCat = actual.category ? records.filter((r) => r.category === actual.category) : [];
  const pool = sameCat.length ? sameCat : [...records];
  if (kind === 'swap_before') return { record: sortCandidates(pool)[0], differs: [] };
  const byNumber =
    sortCandidates(pool.filter((r) => sameAssetId(actual.assetId, r.assetCode)))[0] ??
    sortCandidates(pool.filter((r) => sameSerialKey(actual.serial, r.serial)))[0];
  const record = byNumber ?? sortCandidates(pool)[0];
  return { record, differs: lineDiff(actual, { assetId: record.assetCode, serial: record.serial }) };
}

// ── 줄 상태·진행(P16·P19) ───────────────────────────────────────────────────────────────

type UnitRefLike = { confirmLine?: ConfirmLineRef | null };

/**
 * 확인서 한 장의 줄마다 상태 — 우선순위: 반출 대상 아님 → 이 보고에 들어옴(in) → 이미 보낸 보고에 들어옴(locked) → 안 들어옴+이유(missing) → 안 정함(open).
 * units·missing·earlier 의 lineKey 는 옛 열쇠여도 됨(지문으로 지금 줄을 찾음). 같은 줄을 두 기기가 가리키면 앞 기기만 in(뒤는 checkUnitLines 가 잡음).
 */
export function confirmLineStatuses(
  confirm: ReturnConfirm,
  units: readonly UnitRefLike[],
  missing: readonly MissingUnit[],
  earlier: readonly ConfirmEarlierLine[],
): ConfirmLineView[] {
  const one = [confirm];
  const unitAt = new Map<string, number>();
  units.forEach((u, i) => {
    const hit = u.confirmLine && u.confirmLine.confirmId === confirm.id ? findLineByKey(confirm.lines, u.confirmLine.lineKey) : null;
    if (hit && !unitAt.has(hit.lineKey)) unitAt.set(hit.lineKey, i);
  });
  const missAt = new Map<string, MissingUnit>();
  for (const m of missing) {
    if (m.confirmId !== confirm.id) continue;
    const hit = findLineByKey(confirm.lines, m.lineKey);
    if (hit && !missAt.has(hit.lineKey)) missAt.set(hit.lineKey, m);
  }
  const prior = earlierByLine(one, earlier);

  return confirm.lines.map((line): ConfirmLineView => {
    const base = { confirmId: confirm.id, line };
    if (!line.selectable) return { ...base, status: { state: 'not_target' } };
    const e = prior.get(lineRefKey({ confirmId: confirm.id, lineKey: line.lineKey }));
    const test = e?.test ? { testEarlier: e.test } : {};
    const ui = unitAt.get(line.lineKey);
    let status: ConfirmLineStatus;
    if (ui !== undefined) status = { state: 'in', unitIndex: ui, ...(e?.locked ? { earlier: e.locked } : {}), ...test };
    else if (e?.locked) status = { state: 'locked', earlier: e.locked };
    else {
      const m = missAt.get(line.lineKey);
      status = m ? { state: 'missing', reason: m.reason, text: m.text, ...test } : { state: 'open', ...test };
    }
    return { ...base, status };
  });
}

/** 확인서 한 장의 진행 숫자(맨 위 "들어옴 2 / 3", 카톡 "IT 3대 중 2대 들어옴") */
export function confirmProgress(confirmId: string, views: readonly ConfirmLineView[]): ConfirmProgress {
  const p: ConfirmProgress = { confirmId, total: 0, inNow: 0, inEarlier: 0, missing: 0, open: 0, overlap: 0 };
  for (const v of views) {
    if (v.confirmId !== confirmId || v.status.state === 'not_target') continue;
    p.total += 1;
    if (v.status.state === 'in') {
      p.inNow += 1;
      if (v.status.earlier) p.overlap += 1;
    } else if (v.status.state === 'locked') p.inEarlier += 1;
    else if (v.status.state === 'missing') p.missing += 1;
    else p.open += 1;
  }
  return p;
}

/**
 * 보내기 전 "남은 줄" 검사(P16 — 서버·화면 같은 함수). 고른 확인서의 IT 줄은 전부
 * (이 보고에 들어옴) ∪ (이미 보낸 보고(시험 아님)에 들어옴) ∪ (안 들어옴 + 이유) 여야 함. '기타'는 글도 있어야 함.
 * 돌려주는 lineKey 는 **지금** 열쇠. 빈 배열이면 통과.
 */
export function remainingLineProblems(
  confirms: readonly ReturnConfirm[],
  units: readonly UnitRefLike[],
  missing: readonly MissingUnit[],
  earlier: readonly ConfirmEarlierLine[],
): ConfirmLineProblem[] {
  const out: ConfirmLineProblem[] = [];
  for (const c of confirms) {
    const label = c.docNo || '확인서';
    for (const v of confirmLineStatuses(c, units, missing, earlier)) {
      const name = lineLabel(v.line);
      if (v.status.state === 'open') {
        out.push({ confirmId: c.id, lineKey: v.line.lineKey, message: `${label} ${name}: 안 들어왔으면 이유를 골라 주세요` });
      } else if (v.status.state === 'missing' && v.status.reason === '기타' && !v.status.text.trim()) {
        out.push({ confirmId: c.id, lineKey: v.line.lineKey, message: `${label} ${name}: '기타' 이유를 적어 주세요` });
      }
    }
  }
  return out;
}

/** 줄 한 줄 이름 — '노트북 A0001' · '모니터 S/N XYZ98765' · '노트북 NT950XXX' */
export function lineLabel(l: Pick<ConfirmLine, 'category' | 'item' | 'assetId' | 'serial' | 'model'>): string {
  const what = l.category || l.item || '기기';
  const id = l.assetId || (l.serial ? `S/N ${l.serial}` : l.model);
  return id ? `${what} ${id}` : what;
}

// ── 보내기 검사(P11·P19 — 서버·화면 같은 함수) ────────────────────────────────────────────

export type UnitLineCheck = {
  /** 기기마다(draft.units 순서) 지금 줄 — 확인서 밖 기기는 null. ref.lineKey 는 **지금** 열쇠(서버는 이것을 저장) */
  lines: ({ ref: ConfirmLineRef; line: ConfirmLine; diff: ConfirmDiffField[] } | null)[];
  /** 가리키던 줄을 지문으로도 못 찾음(확인서가 고른 목록에 없음·줄이 바뀜) → 서버 needRecheck 'confirm_changed'(저장 안 함) */
  gone: { index: number; ref: ConfirmLineRef }[];
  /** 입력 잘못 → badUnits(반출 대상 아닌 줄 · 같은 줄에 두 기기 · 다른데 ☑ 확인 없음) — 메시지 꼴 'n번 기기: …' */
  bad: { index: number; message: string }[];
};

/** 보내기 전 기기 ↔ 확인서 줄 검사. confirms = 서버가 방금 다시 읽은 확인서(화면은 불러온 확인서) */
export function checkUnitLines(
  units: readonly { assetId: string; serial: string; confirmLine?: ConfirmLineRef | null; lineAck?: boolean }[],
  confirms: readonly ReturnConfirm[],
): UnitLineCheck {
  const out: UnitLineCheck = { lines: [], gone: [], bad: [] };
  const firstOn = new Map<string, number>();
  units.forEach((u, index) => {
    const ref = u.confirmLine;
    if (!ref || !ref.confirmId || !ref.lineKey) {
      out.lines.push(null);
      return;
    }
    const hit = resolveLineRef(confirms, ref);
    if (!hit) {
      out.lines.push(null);
      out.gone.push({ index, ref: { confirmId: ref.confirmId, lineKey: ref.lineKey } });
      return;
    }
    const now = { confirmId: hit.confirm.id, lineKey: hit.line.lineKey };
    const diff = lineDiff(u, hit.line);
    out.lines.push({ ref: now, line: hit.line, diff });
    const who = `${index + 1}번 기기`;
    if (!hit.line.selectable) {
      out.bad.push({ index, message: `${who}: 고른 확인서 줄은 반출 보고 대상(데스크탑·노트북·모니터)이 아니에요` });
      return;
    }
    const k = lineRefKey(now);
    const first = firstOn.get(k);
    if (first !== undefined) {
      out.bad.push({ index, message: `${who}: ${first + 1}번 기기와 같은 확인서 줄을 골랐어요` });
      return;
    }
    firstOn.set(k, index);
    if (diff.length && u.lineAck !== true) {
      const what = diff.map((f) => (f === 'assetId' ? `자산번호(확인서 ${hit.line.assetId})` : `S/N(확인서 ${hit.line.serial})`)).join('·');
      out.bad.push({ index, message: `${who}: ${what}가 확인서와 달라요 — 맞으면 '확인서와 다름'을 ☑ 확인해 주세요` });
    }
  });
  return out;
}

/**
 * 화면이 보낸 "안 들어옴" 목록 → 지금 열쇠로 바꿈. 고른 확인서에 없거나 줄을 못 찾은 항목은 gone(서버 confirmProblems 'changed'),
 * 반출 대상 아닌 줄·같은 줄 두 번은 버림. 글은 앞뒤 공백만 뗌(길이 검사는 부르는 쪽).
 */
export function resolveMissing(
  missing: readonly MissingUnit[],
  confirms: readonly ReturnConfirm[],
): { resolved: MissingUnit[]; gone: MissingUnit[] } {
  const resolved: MissingUnit[] = [];
  const gone: MissingUnit[] = [];
  const seen = new Set<string>();
  for (const m of missing) {
    const hit = resolveLineRef(confirms, m);
    if (!hit) {
      gone.push(m);
      continue;
    }
    if (!hit.line.selectable) continue;
    const ref = { confirmId: hit.confirm.id, lineKey: hit.line.lineKey };
    const k = lineRefKey(ref);
    if (seen.has(k)) continue;
    seen.add(k);
    resolved.push({ ...ref, reason: m.reason, text: m.text.trim() });
  }
  return { resolved, gone };
}

// ── 카톡 글·목록 요약 재료(message.ts 는 값만 받음 — 서버와 화면 미리 보기가 같은 재료) ─────────────

/**
 * 카톡 글의 확인서·안 들어옴 줄 재료(P23). confirms 는 고른 순서, units·missing 은 draft(또는 저장된 보고) 값.
 * 안 들어옴 줄은 이유가 있는 줄만(잠긴 줄·이 보고에 들어온 줄은 안 나옴).
 */
export function messageConfirmParts(
  confirms: readonly ReturnConfirm[],
  units: readonly UnitRefLike[],
  missing: readonly MissingUnit[],
  earlier: readonly ConfirmEarlierLine[],
): { confirms: WithdrawalMessageConfirm[]; missing: WithdrawalMessageMissing[] } {
  const outC: WithdrawalMessageConfirm[] = [];
  const outM: WithdrawalMessageMissing[] = [];
  for (const c of confirms) {
    const views = confirmLineStatuses(c, units, missing, earlier);
    const p = confirmProgress(c.id, views);
    outC.push({ docNo: c.docNo, type: c.type, total: p.total, inNow: p.inNow, inEarlier: p.inEarlier });
    for (const v of views) {
      if (v.status.state !== 'missing') continue;
      outM.push({
        category: v.line.category || v.line.item,
        assetId: v.line.assetId,
        serial: v.line.serial,
        model: v.line.model,
        reason: v.status.reason,
        text: v.status.text,
      });
    }
  }
  return { confirms: outC, missing: outM };
}

/**
 * 목록 한 줄의 확인서 요약(저장된 사본·units·missing_units 로만 — 영업 표 안 읽음). 확인서 없는 보고면 null.
 * 저장 사본의 lines 는 IT 줄만이라 total = 줄 수.
 */
export function confirmSummaryOf(
  confirms: readonly ReturnConfirm[],
  units: readonly UnitRefLike[],
  missing: readonly MissingUnit[],
): WithdrawalConfirmSummary | null {
  if (!confirms.length) return null;
  let total = 0;
  let inCount = 0;
  let missingCount = 0;
  for (const c of confirms) {
    const p = confirmProgress(c.id, confirmLineStatuses(c, units, missing, []));
    total += p.total;
    inCount += p.inNow;
    missingCount += p.missing;
  }
  return { docNos: confirms.map((c) => c.docNo), total, inCount, missingCount };
}

// ── 영업 확인서 가져오기가 얼마나 최근인지(P20) ─────────────────────────────────────────────

function agoLabel(ms: number): string {
  const min = Math.max(1, Math.floor(ms / 60_000));
  if (min < 60) return `${min}분`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h}시간`;
  return `${Math.floor(h / 24)}일`;
}

/**
 * ⑤ 'main' 줄(마지막 성공·오류 코드) → 주황 띠 여부와 문구. state 가 null 이면 "언제 받았는지 모름"(stale).
 * 막지는 않음 — 화면은 `🔄 영업 확인서 다시 받기`(기존 POST /api/sales-confirms/import, trigger 'page')만.
 */
export function confirmFreshness(
  state: { lastSuccessAt: string | null; lastErrorCode: string | null } | null,
  nowMs: number = Date.now(),
): ConfirmImportFreshness {
  const tail = ' — 방금 만든 확인서는 안 보일 수 있어요.';
  if (!state) {
    return { lastSuccessAt: null, lastErrorCode: null, stale: true, unknown: true, message: `영업 확인서를 언제 받았는지 못 읽었어요${tail}` };
  }
  const code = state.lastErrorCode || null;
  const t = state.lastSuccessAt ? Date.parse(state.lastSuccessAt) : NaN;
  const base = { lastSuccessAt: state.lastSuccessAt, lastErrorCode: code };
  if (!Number.isFinite(t)) return { ...base, stale: true, message: `영업 확인서를 아직 한 번도 받지 못했어요${tail}` };
  const age = nowMs - t;
  if (age > SALES_IMPORT_STALE_MS) return { ...base, stale: true, message: `영업 확인서를 ${agoLabel(age)} 전까지만 받았어요${tail}` };
  if (code) return { ...base, stale: true, message: `영업 확인서 가져오기에 문제가 있어요(${code})${tail}` };
  return { ...base, stale: false };
}

// ── 기간(P7) ────────────────────────────────────────────────────────────────────────────

/** 'YYYY-MM-DD' + n일(못 읽으면 원문) */
export function addDaysYmd(ymd: string, n: number): string {
  if (!isValidYmd(ymd)) return ymd;
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 찾기·고르기 기간 — 오늘 −60일 ~ +30일 */
export function confirmWindow(today: string): { from: string; to: string } {
  return { from: addDaysYmd(today, -WITHDRAWAL_CONFIRM_PAST_DAYS), to: addDaysYmd(today, WITHDRAWAL_CONFIRM_FUTURE_DAYS) };
}

/** 📝 보고 안 쓴 것 — 오늘 −10일 ~ 오늘(앞날은 '내일' 칩 몫) */
export function todoWindow(today: string): { from: string; to: string } {
  return { from: addDaysYmd(today, -WITHDRAWAL_TODO_PAST_DAYS), to: today };
}

/** 고른 날짜 ±1일 */
export function dayRange(date: string): { from: string; to: string } {
  return { from: addDaysYmd(date, -WITHDRAWAL_CONFIRM_PICK_SPAN_DAYS), to: addDaysYmd(date, WITHDRAWAL_CONFIRM_PICK_SPAN_DAYS) };
}

// ── 찾기 요청 검사·찾기·정렬(§6-1) ────────────────────────────────────────────────────────

export type ConfirmFindQuery = { assetId: string; serial: string; seq: string; text: string };

/**
 * POST /api/withdrawal/confirms 본문 검사(§6-1 1번 — 서버가 부름, 화면도 보내기 전 같은 검사 가능).
 * ok 면 정리된 요청 + 읽을 기간(ids 는 range 없음). 아니면 쉬운 말 한 줄(state 'input' 으로 돌려줄 것).
 */
export function cleanConfirmLookupRequest(
  body: unknown,
  today: string,
): { ok: true; req: ConfirmLookupRequest; query?: ConfirmFindQuery; range?: { from: string; to: string } } | { ok: false; message: string } {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const win = confirmWindow(today);
  if (b.mode === 'day') {
    const date = typeof b.date === 'string' ? b.date.trim() : '';
    if (!isValidYmd(date)) return { ok: false, message: '날짜 모양(YYYY-MM-DD)이 아니에요.' };
    if (date < win.from || date > win.to) {
      return { ok: false, message: `오늘 ${WITHDRAWAL_CONFIRM_PAST_DAYS}일 전부터 ${WITHDRAWAL_CONFIRM_FUTURE_DAYS}일 뒤까지만 고를 수 있어요.` };
    }
    return { ok: true, req: { mode: 'day', date }, range: dayRange(date) };
  }
  if (b.mode === 'find') {
    const t = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '').slice(0, max + 1);
    const q: ConfirmFindQuery = {
      assetId: normalizeAssetId(t(b.assetId, WITHDRAWAL_CONFIRM_FIND_MAX.assetId)),
      serial: t(b.serial, WITHDRAWAL_CONFIRM_FIND_MAX.serial),
      seq: t(b.seq, WITHDRAWAL_CONFIRM_FIND_MAX.seq),
      text: t(b.text, WITHDRAWAL_CONFIRM_FIND_MAX.text),
    };
    if (q.assetId.length > WITHDRAWAL_CONFIRM_FIND_MAX.assetId || q.seq.length > WITHDRAWAL_CONFIRM_FIND_MAX.seq) {
      return { ok: false, message: `번호는 ${WITHDRAWAL_CONFIRM_FIND_MAX.assetId}자까지예요.` };
    }
    if (q.serial.length > WITHDRAWAL_CONFIRM_FIND_MAX.serial) return { ok: false, message: `S/N 은 ${WITHDRAWAL_CONFIRM_FIND_MAX.serial}자까지예요.` };
    if (q.text.length > WITHDRAWAL_CONFIRM_FIND_MAX.text) return { ok: false, message: `찾는 글은 ${WITHDRAWAL_CONFIRM_FIND_MAX.text}자까지예요.` };
    if (q.seq && !seqTokens(q.seq).length) return { ok: false, message: '순번은 숫자로 적어 주세요.' };
    if (q.text && q.text.length < 2) q.text = '';
    if (!q.assetId && !serialKey(q.serial) && !q.seq && !q.text) {
      return { ok: false, message: '업체·순번·자산번호·S/N 중 하나를 적어 주세요(글은 2자 이상).' };
    }
    const req: ConfirmLookupRequest = {
      mode: 'find',
      ...(q.assetId ? { assetId: q.assetId } : {}),
      ...(q.serial ? { serial: q.serial } : {}),
      ...(q.seq ? { seq: q.seq } : {}),
      ...(q.text ? { text: q.text } : {}),
    };
    return { ok: true, req, query: q, range: win };
  }
  if (b.mode === 'ids') {
    const ids = Array.isArray(b.ids) ? [...new Set(b.ids)] : null;
    if (!ids || !ids.length) return { ok: false, message: '확인서를 골라 주세요.' };
    if (ids.length > WITHDRAWAL_CONFIRM_MAX) return { ok: false, message: `확인서는 한 번에 ${WITHDRAWAL_CONFIRM_MAX}장까지예요.` };
    if (!ids.every(isConfirmId)) return { ok: false, message: '확인서 번호가 이상해요 — 화면을 새로 고쳐 주세요.' };
    return { ok: true, req: { mode: 'ids', ids: ids as string[] } };
  }
  // (2026-12-03) 아직 다 안 들어온 확인서 — 기간 없음(range 없음)
  if (b.mode === 'open') return { ok: true, req: { mode: 'open' } };
  // (2026-12-18) 보고 안 쓴 확인서 — 입력 없음, 기간은 서버가 정함(todoWindow)
  if (b.mode === 'unreported') return { ok: true, req: { mode: 'unreported' }, range: todoWindow(today) };
  return { ok: false, message: '요청이 올바르지 않아요.' };
}

/** 글 비교용 — 공백 빼고 NFKC·소문자 */
const textKey = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');

/**
 * 찾기(mode 'find') — 확인서 한 장이 질문에 맞는지. 맞는 것 아무거나(OR):
 * 줄: 자산번호 같음 → (없으면) S/N 같음 → serialKey 같음 · 순번(줄 seq 숫자 같음) / 머리: 확인서 순번 토막 · 상호·확인서 번호 글 포함.
 * 맞으면 { hits(줄), headMatch(줄로 안 맞고 머리로만) }, 안 맞으면 null. 반출 대상 아닌 줄은 안 봄.
 */
export function findInConfirm(
  c: ReturnConfirm,
  q: Partial<ConfirmFindQuery>,
): { hits: ConfirmHit[]; headMatch?: 'seq' | 'text' } | null {
  const lines = itLines(c);
  const hits: ConfirmHit[] = [];
  const add = (l: ConfirmLine, by: ConfirmHit['matchedBy']) => {
    if (!hits.some((h) => h.lineKey === l.lineKey)) hits.push({ lineKey: l.lineKey, matchedBy: by });
  };
  const input = { assetId: q.assetId ?? '', serial: q.serial ?? '' };
  for (const step of MATCH_STEPS) {
    const got = lines.filter((l) => step.test(input, l));
    if (got.length) {
      got.forEach((l) => add(l, step.by));
      break;
    }
  }
  if (q.seq) for (const l of lines) if (sameSeq(l.seq, q.seq)) add(l, 'seq');
  if (hits.length) return { hits };
  if (q.seq) {
    const want = seqTokens(q.seq).map((t) => t.replace(/^0+(?=\d)/, ''));
    if (seqTokens(c.leaseNo).some((t) => want.includes(t.replace(/^0+(?=\d)/, '')))) return { hits, headMatch: 'seq' };
  }
  if (q.text) {
    const k = textKey(q.text);
    if (k && (textKey(c.company).includes(k) || textKey(c.docNo).includes(k))) return { hits, headMatch: 'text' };
  }
  return null;
}

/** 'YYYY-MM-DD' 두 날짜 사이 날 수(절댓값). 못 읽으면 Infinity */
function dayGap(a: string, b: string): number {
  if (!isValidYmd(a) || !isValidYmd(b)) return Number.POSITIVE_INFINITY;
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
}

/** 정렬(§6-1 4번) — 철수일·교체일이 오늘에 가까운 것 → 늦게 저장된 것 → 확인서 번호 */
export function sortReturnConfirms<T extends Pick<ReturnConfirmView, 'date' | 'savedAt' | 'docNo' | 'id'>>(list: readonly T[], today: string): T[] {
  return [...list].sort((a, b) => {
    const ga = dayGap(a.date, today);
    const gb = dayGap(b.date, today);
    if (ga !== gb) return ga < gb ? -1 : 1;
    const sa = a.savedAt ? Date.parse(a.savedAt) : NaN;
    const sb = b.savedAt ? Date.parse(b.savedAt) : NaN;
    const fa = Number.isFinite(sa);
    const fb = Number.isFinite(sb);
    if (fa !== fb) return fa ? -1 : 1;
    if (fa && fb && sa !== sb) return sb - sa;
    return a.docNo === b.docNo ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.docNo < b.docNo ? -1 : 1;
  });
}
