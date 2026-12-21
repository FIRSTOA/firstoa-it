/**
 * 옛 길(ERP DB 바로)·새 길(읽기 전용 창구) 비교 — **견주기만 하는 순수 함수**와 화면으로 가는 결과 모양.
 * 설계 docs/tasks/2026-12-17-works-open-api.md §7 "비교하는 법".
 *
 * 결과에는 **숫자와 칸 이름만** — 값·거래처명·자산번호·줄 번호 목록은 싣지 않음(화면에도 로그에도 없음).
 * 읽기(두 길 부르기)는 lib/works/compareSources.ts(server-only).
 *
 * 실행 import 는 순수 파일(openMap)만 — Node 로 바로 시험 가능.
 */
import { scopeOn, type WorksOpenField } from './openMap';

export type CompareRow = Readonly<Record<string, unknown>>;

/** 'value' = 값이 다름 · 'form' = 글자로 바꾸면 같음(숫자↔글자, 앞뒤 빈칸, null↔'') */
export type DiffKind = 'value' | 'form';

/** 두 값 견주기. 둘 다 비었음(null·undefined) = 같음 */
export function compareValue(a: unknown, b: unknown): 'same' | DiffKind {
  const an = a === null || a === undefined;
  const bn = b === null || b === undefined;
  if (an && bn) return 'same';
  if (a === b) return 'same';
  const as = an ? '' : String(a).trim();
  const bs = bn ? '' : String(b).trim();
  return as === bs ? 'form' : 'value';
}

export type RowDiff = {
  /** 옛 길에만 있음 */
  onlyOld: boolean;
  /** 새 길에만 있음 */
  onlyNew: boolean;
  /** 칸마다 다른 종류(같은 칸은 없음) */
  cols: Readonly<Record<string, DiffKind>>;
};

/** 한 줄 견주기 — 다른 데가 없으면 null. 둘 다 없음 = null(둘 다 지워짐 = 같음) */
export function diffRows(oldRow: CompareRow | undefined, newRow: CompareRow | undefined, cols: readonly string[]): RowDiff | null {
  if (!oldRow && !newRow) return null;
  if (!newRow) return { onlyOld: true, onlyNew: false, cols: {} };
  if (!oldRow) return { onlyOld: false, onlyNew: true, cols: {} };
  const out: Record<string, DiffKind> = {};
  for (const c of cols) {
    const k = compareValue(oldRow[c], newRow[c]);
    if (k !== 'same') out[c] = k;
  }
  return Object.keys(out).length ? { onlyOld: false, onlyNew: false, cols: out } : null;
}

/** 번호마다 견줌 — 다른 번호만(작은 번호부터) */
export function diffRowSets(
  oldRows: ReadonlyMap<number, CompareRow>,
  newRows: ReadonlyMap<number, CompareRow>,
  cols: readonly string[],
): Map<number, RowDiff> {
  const ids = [...new Set([...oldRows.keys(), ...newRows.keys()])].sort((a, b) => a - b);
  const out = new Map<number, RowDiff>();
  for (const id of ids) {
    const d = diffRows(oldRows.get(id), newRows.get(id), cols);
    if (d) out.set(id, d);
  }
  return out;
}

/** 다시 읽을 번호 — 작은 번호부터 max 개 */
export function pickRecheckIds(diffs: ReadonlyMap<number, RowDiff>, max: number): number[] {
  return [...diffs.keys()].sort((a, b) => a - b).slice(0, Math.max(0, Math.floor(max)));
}

/**
 * 다시 읽은 결과 합치기 — 다시 읽은 번호는 두 번째 결과로(같아졌으면 settled 로 셈), 못 다시 읽은 번호는 첫 결과 그대로.
 * second 는 다시 읽은 번호만 견준 것(rechecked 밖 번호는 무시).
 */
export function mergeRecheck(
  first: ReadonlyMap<number, RowDiff>,
  rechecked: ReadonlySet<number>,
  second: ReadonlyMap<number, RowDiff>,
): { final: Map<number, RowDiff>; settled: number } {
  const final = new Map<number, RowDiff>();
  let settled = 0;
  for (const [id, d] of first) {
    if (!rechecked.has(id)) {
      final.set(id, d);
      continue;
    }
    const d2 = second.get(id);
    if (d2) final.set(id, d2);
    else settled++;
  }
  return { final, settled };
}

export type DiffCounts = {
  onlyOld: number;
  onlyNew: number;
  /** 값이 다른 칸이 하나라도 있는 줄(양쪽에 다 있는 줄 중) */
  valueRows: number;
  /** 모양만 다른 줄(값 다른 칸은 없음) */
  formRows: number;
  /** 칸마다 값 다름·모양만 다름 줄 수 */
  byCol: Record<string, { value: number; form: number }>;
};

export function countDiffs(diffs: ReadonlyMap<number, RowDiff>, cols: readonly string[]): DiffCounts {
  const byCol: Record<string, { value: number; form: number }> = {};
  for (const c of cols) byCol[c] = { value: 0, form: 0 };
  let onlyOld = 0;
  let onlyNew = 0;
  let valueRows = 0;
  let formRows = 0;
  for (const d of diffs.values()) {
    if (d.onlyOld) {
      onlyOld++;
      continue;
    }
    if (d.onlyNew) {
      onlyNew++;
      continue;
    }
    let anyValue = false;
    for (const [c, k] of Object.entries(d.cols)) {
      const slot = byCol[c] ?? (byCol[c] = { value: 0, form: 0 });
      if (k === 'value') {
        slot.value++;
        anyValue = true;
      } else slot.form++;
    }
    if (anyValue) valueRows++;
    else formRows++;
  }
  return { onlyOld, onlyNew, valueRows, formRows, byCol };
}

/** 값이 있는 줄 수(글자로 바꿔 앞뒤 빈칸 뗀 뒤 비지 않음) */
export function countFilled(rows: Iterable<CompareRow>, col: string): number {
  let n = 0;
  for (const r of rows) {
    const v = r[col];
    if (v !== null && v !== undefined && String(v).trim() !== '') n++;
  }
  return n;
}

/** 칸 하나의 비교 결과(화면 표 한 줄) — 칸 이름·숫자만 */
export type CompareColumn = {
  db: string;
  /** 창구 칸 이름(창구에 없으면 null) */
  open: string | null;
  label: string;
  /** 칸이 든 묶음(창구에 없으면 null) */
  scope: string | null;
  /** compared = 두 길로 견줌 · scope_off = 묶음이 꺼져 안 옴 · not_in_open = 창구에 칸이 없음 · key = 맞추는 열쇠(번호) */
  state: 'compared' | 'scope_off' | 'not_in_open' | 'key';
  /** 값 다른 줄 */
  value: number;
  /** 모양만 다른 줄 */
  form: number;
  /** scope_off·not_in_open 일 때 옛 길에서 값이 있는 줄 수(새 길로 바꾸면 비게 될 줄) — 옛 길을 못 읽었으면 null */
  oldFilled: number | null;
};

/**
 * 칸별 결과 표 만들기.
 *  - fields 중 db 'id' = 열쇠(견주지 않음)
 *  - 묶음이 꺼진 칸 = scope_off(+ 옛 길 값 있는 줄 수)
 *  - notInOpen = not_in_open(+ 옛 길 값 있는 줄 수)
 *  - counts 가 null 이면(한쪽을 못 읽음) compared 칸 숫자는 0
 */
export function buildColumns(
  fields: readonly WorksOpenField[],
  notInOpen: readonly { readonly db: string; readonly label: string }[],
  scopes: readonly string[],
  counts: DiffCounts | null,
  oldRows: Iterable<CompareRow> | null,
): CompareColumn[] {
  const oldList = oldRows ? [...oldRows] : null;
  const out: CompareColumn[] = [];
  for (const fl of fields) {
    if (fl.db === 'id') {
      out.push({ db: fl.db, open: fl.open, label: fl.label, scope: fl.scope, state: 'key', value: 0, form: 0, oldFilled: null });
      continue;
    }
    if (!scopeOn(fl.scope, scopes)) {
      out.push({
        db: fl.db,
        open: fl.open,
        label: fl.label,
        scope: fl.scope,
        state: 'scope_off',
        value: 0,
        form: 0,
        oldFilled: oldList ? countFilled(oldList, fl.db) : null,
      });
      continue;
    }
    const c = counts?.byCol[fl.db];
    out.push({ db: fl.db, open: fl.open, label: fl.label, scope: fl.scope, state: 'compared', value: c?.value ?? 0, form: c?.form ?? 0, oldFilled: null });
  }
  for (const x of notInOpen) {
    out.push({
      db: x.db,
      open: null,
      label: x.label,
      scope: null,
      state: 'not_in_open',
      value: 0,
      form: 0,
      oldFilled: oldList ? countFilled(oldList, x.db) : null,
    });
  }
  return out;
}

/** 견줄 칸 = 열쇠(id) 빼고 묶음이 켜진 칸 */
export function comparedCols(fields: readonly WorksOpenField[], scopes: readonly string[]): string[] {
  return fields.filter((x) => x.db !== 'id' && scopeOn(x.scope, scopes)).map((x) => x.db);
}

/**
 * 입력일 원문으로 입력일을 채우던 줄 수 — 옛 대조(worksSync)는 entry_date 가 비면 input_date_raw 를 썼음.
 * 새 길엔 input_date_raw 가 없어 이 줄들이 첫 대조에서 한 번 '변경'으로 잡힘(설계 §7 3단계 기준). worksSync 처럼 이름·자산번호 둘 다 빈 줄은 뺌.
 */
export function countEntryFallback(oldRows: Iterable<CompareRow>): number {
  const s = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
  let n = 0;
  for (const r of oldRows) {
    if (!s(r.name) && !s(r.asset_code)) continue;
    if (!s(r.entry_date) && s(r.input_date_raw)) n++;
  }
  return n;
}

/* ── 화면으로 가는 결과 모양 ─────────────────────────────────────────────── */

/** 한 번 읽기 결과 — 실패면 code(+ works_column 이면 빠진 칸 이름) */
export type CompareRead =
  | { ok: true; rows: number; ms: number; pages?: number }
  | { ok: false; code: string; ms: number; missing?: string[] };

export type WorksCompareResult = {
  /** 비교한 때(ISO) */
  at: string;
  /** 청구를 견준 달(한국 기준 이번 달 YYYY-MM) */
  month: string;
  /** 이 토큰에 켜진 묶음(/me) — 못 읽었으면 빈 목록 + meError */
  scopes: string[];
  meError: CompareRead | null;
  lease: {
    old: CompareRead;
    new: CompareRead;
    /** /lease/ids — rows = 번호 개수, sameAsNew = 새 길로 받은 줄 수와 같은지(새 길을 못 읽었으면 null) */
    ids: CompareRead & { sameAsNew?: boolean | null };
    /** 두 길 다 읽혀 견줬나 */
    compared: boolean;
    onlyOld: number;
    onlyNew: number;
    /** 다시 읽고도 값이 다른 줄 */
    valueRows: number;
    /** 모양만 다른 줄 */
    formRows: number;
    /** 다시 읽으니 같아진 줄(두 번 읽는 사이 바뀐 것) */
    settled: number;
    /** 다시 읽은 줄 / 다른 줄이 많아 다시 못 읽은 줄 */
    rechecked: number;
    notRechecked: number;
    recheckError: string | null;
    columns: CompareColumn[];
    /** IT 품목(창구 IT 목록과 같은 이름) 줄 수 — 어느 길 기준인지는 itFrom */
    itRows: number | null;
    itFrom: 'new' | 'old' | null;
    /** 입력일 원문으로 입력일을 채우던 줄(옛 길 기준) */
    entryFallback: number | null;
  };
  billing: {
    /** /billings/ids — rows = IT 청구 번호 개수(billing.it 토큰) */
    ids: CompareRead;
    /** 옛 길로 읽은 청구 전체 중 IT 품목 줄 수(모든 달) — /billings/ids 와 견줄 숫자 */
    oldItTotal: number | null;
    /** 이번 달 IT 청구 — rows = 그 달 IT 줄 수, ms = 옛 길은 청구 전체 읽은 시간 */
    old: CompareRead;
    new: CompareRead;
    compared: boolean;
    /** IT 품목을 가린 기준(임대리스트 어느 길) — 'none' 이면 못 가려 견주지 않음 */
    itFilter: 'new' | 'old' | 'none';
    onlyOld: number;
    onlyNew: number;
    valueRows: number;
    formRows: number;
    columns: CompareColumn[];
  };
  /** IT 처럼 보이는데 창구 IT 목록에 없는 품목(이름·줄 수만) */
  oddItems: { name: string; rows: number; active: number }[];
  oddItemsMore: number;
  oddFrom: 'new' | 'old' | null;
  /** 전체 걸린 시간 */
  ms: number;
};

export type WorksCompareOutcome = { ok: true; result: WorksCompareResult } | { ok: false; code: string; message: string };

/* ── 🔎 찾기 비교(반출·외부AS 임대리스트 찾기 — lib/withdrawal/lookupCompare.ts) ───────────────────────── */

/** 찾기 비교 한 줄(찾는 방법 하나) — 숫자만(값·자산번호·거래처명 없음) */
export type LookupCompareRow = {
  kind: 'asset' | 'serial' | 'serial_plain' | 'none' | 'many' | 'ids' | 'seq';
  /** 해 본 수 */
  tried: number;
  /** 두 길이 같은 기록을 찾음 */
  same: number;
  /** 새 길이 옛 길 결과를 다 찾고 더 찾음 */
  newMore: number;
  /** 옛 길만 찾은 기록이 있음(새 길이 놓침) */
  oldMore: number;
  /** 서로 다른 기록(둘 다 상대에 없는 것이 있음) 또는 '끝까지 못 봄' 표시가 다름 */
  differ: number;
  /** 같은 기록인데 칸 값(13칸·맞춘 방법)이 다름 */
  valueDiff: number;
  oldError: number;
  newError: number;
  /** 새 길 오류 code 이름(값 없음) */
  newErrorCodes: string[];
  oldMs: number;
  newMs: number;
};

export type LookupCompareResult = {
  at: string;
  ms: number;
  /** 지금 화면이 쓰는 길(lib/works/config.ts WORKS_SOURCE.lookup) */
  live: 'db' | 'open';
  /** 본보기를 고른 사본 줄 수 */
  sampled: number;
  rows: LookupCompareRow[];
  /** 시간이 모자라 못 해 본 본보기 수 */
  skipped: number;
};

export type LookupCompareOutcome = { ok: true; result: LookupCompareResult } | { ok: false; code: string; message: string };

/* ── 청구 전체 비교(복합기 등 IT 아닌 청구 포함) — lib/rentals/billingCompare.ts ── */

export type BillingFullCompareResult = {
  at: string;
  ms: number;
  /** 지금 대조·반영이 청구를 읽는 길(lib/works/config.ts WORKS_SOURCE.billing) */
  live: 'db' | 'open';
  /** 창구 청구 권한이 전체 청구(billing)인가 — false 면 새 길을 안 읽음, null 이면 열쇠 확인 실패 */
  fullScope: boolean | null;
  old: CompareRead;
  new: CompareRead;
  /** /billings/ids — sameAsNew = 새 길로 받은 줄 수와 같은지(새 길을 못 읽었으면 null) */
  ids: CompareRead & { sameAsNew: boolean | null };
  compared: boolean;
  /** 두 길에 다 있고 견준 칸이 모두 같은 줄 */
  same: number;
  onlyOld: number;
  onlyNew: number;
  valueRows: number;
  formRows: number;
  columns: CompareColumn[];
};

export type BillingFullCompareOutcome =
  | { ok: true; result: BillingFullCompareResult }
  | { ok: false; code: string; message: string };
