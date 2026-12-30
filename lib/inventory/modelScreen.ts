/**
 * 모델 사전(품목항목)으로 모니터·노트북 화면크기·사양을 **앱이 계산**하는 순수 함수.
 * 설계 docs/tasks/2026-12-18-item-catalog-app-source.md §2·§3 (결정 표 K4·K5 가 우선).
 *
 * ①단계(견주기)에서는 **계산해서 지금 값과 나란히 보여 주기만** 합니다 — 어디에도 쓰지 않습니다.
 *
 * 약속
 * - 실행 import 는 `./itemCatalog` 의 순수 함수뿐(열쇠 규칙 사본 금지). 그래서 Node 로 바로 시험할 수 있습니다.
 *     node --experimental-strip-types lib/inventory/modelScreen.ts
 * - 인치는 숫자로 바꾸지 않고 **시트 D칸에 보이던 글자 그대로** 붙입니다
 *   → 시트 수식이 만들던 `-인치`·`인치`(D 가 빈 줄) 같은 지금 모습까지 똑같이 재현됩니다(설계 Q4).
 */
import { catalogModelKey, formatInch, sheetMatchKey } from './itemCatalog';

// ───────── 사전 ─────────

/** 사전 원본 한 줄(시트 거울 또는 앱 줄) */
export type DictSourceRow = {
  from: 'app' | 'sheet';
  /** sheetMatchKey(모델명) — 소문자만(시트 MATCH 와 같은 눈) */
  key: string;
  /** catalogModelKey(모델명) — NFKC·겹친 공백 하나·앞뒤 공백 뗌·소문자 */
  loose: string;
  /** 시트 D칸 보이는 글자 그대로('24'·'23.8'·''·'-'). 앱 줄은 formatInch 로 만든 글자 */
  inchText: string;
  sheetRow: number | null;
  state: 'use' | 'off';
};

/** 시트 거울 줄 → 사전 원본 줄(모델명이 비면 null) */
export function dictRowFromSheet(modelRaw: unknown, screenText: unknown, sheetRow: number): DictSourceRow | null {
  const raw = typeof modelRaw === 'string' ? modelRaw : '';
  if (raw.trim() === '') return null;
  return {
    from: 'sheet',
    key: sheetMatchKey(raw),
    loose: catalogModelKey(raw),
    inchText: typeof screenText === 'string' ? screenText.trim() : '',
    sheetRow: Number.isFinite(sheetRow) ? sheetRow : null,
    state: 'use',
  };
}

/** 앱 줄(③단계부터 씀 — ①에서는 비어 있음) → 사전 원본 줄 */
export function dictRowFromApp(modelRaw: unknown, inch: number | null, state: 'use' | 'off'): DictSourceRow | null {
  const raw = typeof modelRaw === 'string' ? modelRaw : '';
  if (raw.trim() === '') return null;
  return {
    from: 'app',
    key: sheetMatchKey(raw),
    loose: catalogModelKey(raw),
    inchText: state === 'use' && inch != null ? formatInch(inch) : '',
    sheetRow: null,
    state,
  };
}

export type DictHit =
  | { kind: 'ok'; inchText: string }
  | { kind: 'conflict'; inchTexts: string[]; rows: number[] };

export type AppHit = { state: 'use' | 'off'; inchText: string };

export type ModelDict = {
  /** 시트와 같은 눈(대소문자만 무시) — 여러 줄이면 **가장 작은 시트 줄**(MATCH 첫 줄) 이 이김. conflict 는 만들지 않음 */
  exact: Map<string, DictHit>;
  /** 느슨한 열쇠 — 인치 글자가 하나라도 다르면 conflict */
  loose: Map<string, DictHit>;
  /** 앱이 정한 줄(loose 열쇠) */
  app: Map<string, AppHit>;
  /** 안내용 숫자 */
  sheetRows: number;
};

export function buildModelDict(rows: readonly DictSourceRow[]): ModelDict {
  const exactBest = new Map<string, DictSourceRow>();
  const looseGroups = new Map<string, DictSourceRow[]>();
  const app = new Map<string, AppHit>();
  let sheetRows = 0;

  for (const r of rows) {
    if (r.from === 'app') {
      if (r.loose !== '') app.set(r.loose, { state: r.state, inchText: r.inchText });
      continue;
    }
    sheetRows += 1;
    if (r.key !== '') {
      const cur = exactBest.get(r.key);
      const rr = r.sheetRow ?? Number.MAX_SAFE_INTEGER;
      const cr = cur ? (cur.sheetRow ?? Number.MAX_SAFE_INTEGER) : Infinity;
      if (!cur || rr < cr) exactBest.set(r.key, r);
    }
    if (r.loose !== '') {
      const g = looseGroups.get(r.loose);
      if (g) g.push(r);
      else looseGroups.set(r.loose, [r]);
    }
  }

  const exact = new Map<string, DictHit>();
  for (const [k, r] of exactBest) exact.set(k, { kind: 'ok', inchText: r.inchText });

  const loose = new Map<string, DictHit>();
  for (const [k, g] of looseGroups) {
    const texts = [...new Set(g.map((x) => x.inchText))];
    if (texts.length === 1) loose.set(k, { kind: 'ok', inchText: texts[0] });
    else
      loose.set(k, {
        kind: 'conflict',
        inchTexts: texts,
        rows: g.map((x) => x.sheetRow ?? 0).sort((a, b) => a - b),
      });
  }
  return { exact, loose, app, sheetRows };
}

// ───────── 기기 한 대 ─────────

/** 계산에 쓰는 칸만(Asset 통째로 안 받음) */
export type ScreenInput = {
  category: string;
  model: string;
  brand: string;
  /** 지금 저장된 화면크기 글자(빈 칸은 ''/'-') */
  screen: string;
  /** 지금 저장된 사양(B) */
  specLabel: string;
};

export type ScreenReason =
  | 'not_target'
  | 'item_text'
  | 'no_model'
  | 'app'
  | 'sheet_exact'
  | 'loose_gain'
  | 'conflict'
  | 'not_in_dict';

export type ScreenResult = {
  /** 계산한 화면크기('' = 빈칸 — 화면엔 '-') */
  screen: string;
  /** 계산한 사양(모니터만 계산, 그 밖은 지금 값 그대로) */
  specLabel: string;
  reason: ScreenReason;
};

export const SCREEN_TARGETS = ['모니터', '노트북'] as const;

export function isBlankScreen(s: unknown): boolean {
  const t = typeof s === 'string' ? s.trim() : '';
  return t === '' || t === '-';
}

/**
 * 모니터인데 지금 화면크기 칸이 "인치로 끝나지 않는 글자"(빈칸·'-' 아님) = 품목(G) 글자(모니터암 같은 줄)인가.
 * `screenOf` 2번 갈래 그대로 — 품목항목 '품목 목록'이 그런 묶음에 '새 모델' 깃발을 안 붙이려고 같이 씁니다(2026-12-30 — 사본 금지).
 */
export function isItemTextScreen(category: unknown, screen: unknown): boolean {
  const cur = typeof screen === 'string' ? screen : '';
  return category === '모니터' && !isBlankScreen(cur) && !cur.trim().endsWith('인치');
}

function monitorSpec(brand: string, screen: string): string {
  return screen === '' ? '' : `${brand} ${screen}`.trim();
}

/** 설계 §2-3 — 위에서부터 처음 걸리는 것 */
export function screenOf(a: ScreenInput, dict: ModelDict): ScreenResult {
  const cur = typeof a.screen === 'string' ? a.screen : '';
  const curSpec = typeof a.specLabel === 'string' ? a.specLabel : '';
  const isMonitor = a.category === '모니터';

  // 1) 대상 품목이 아니면 지금 값 그대로
  if (a.category !== '모니터' && a.category !== '노트북') {
    return { screen: cur, specLabel: curSpec, reason: 'not_target' };
  }
  // 2) 모니터인데 지금 값이 "인치로 끝나지 않는 글자"(빈칸·'-' 아님) = 품목(G) 글자 → 지킴(모니터암 같은 줄)
  if (isItemTextScreen(a.category, cur)) {
    return { screen: cur, specLabel: curSpec, reason: 'item_text' };
  }

  const finish = (screen: string, reason: ScreenReason): ScreenResult => ({
    screen,
    specLabel: isMonitor ? monitorSpec(a.brand ?? '', screen) : curSpec,
    reason,
  });

  // 3) 모델명이 비면 빈칸
  const model = typeof a.model === 'string' ? a.model : '';
  if (model === '') return finish('', 'no_model');

  const loose = catalogModelKey(model);
  // 4) 앱이 정한 줄
  const ap = loose !== '' ? dict.app.get(loose) : undefined;
  if (ap) return finish(ap.state === 'use' ? `${ap.inchText}인치` : '', 'app');
  // 5) 시트와 같은 눈·같은 줄
  const ex = dict.exact.get(sheetMatchKey(model));
  if (ex && ex.kind === 'ok') return finish(`${ex.inchText}인치`, 'sheet_exact');
  // 6·7) 느슨한 열쇠
  const lo = loose !== '' ? dict.loose.get(loose) : undefined;
  if (lo) {
    if (lo.kind === 'ok') return finish(`${lo.inchText}인치`, 'loose_gain');
    return finish('', 'conflict');
  }
  // 8) 사전에 없음
  return finish('', 'not_in_dict');
}

// ───────── 견주기 ─────────

/** same 같음 · gain 좋아짐(빈칸→값) · loss 사라짐(값→빈칸) · change 바뀜(값→다른 값) */
export type ScreenDiff = 'same' | 'gain' | 'loss' | 'change';

export function diffScreen(current: unknown, computed: unknown): ScreenDiff {
  const c = typeof current === 'string' ? current.trim() : '';
  const n = typeof computed === 'string' ? computed.trim() : '';
  const cb = isBlankScreen(c);
  const nb = isBlankScreen(n);
  if (cb && nb) return 'same';
  if (cb) return 'gain';
  if (nb) return 'loss';
  return c === n ? 'same' : 'change';
}

/** 사양(B) 글자 견주기 — 앞뒤 공백만 무시(모니터만 부름) */
export function sameSpec(current: unknown, computed: unknown): boolean {
  return String(current ?? '').trim() === String(computed ?? '').trim();
}

