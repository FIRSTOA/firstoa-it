/**
 * 같은 접수 한 줄로 합치기 규칙 — 순수(import 없음, Node 로 바로 시험 가능). 설계 「①'-L」 K12·K13.
 *  - matchCases: 확실할 때만(1:1) 저절로 합칠 짝 — T(같은 날 + 접수 시각 ±2분 + 자산/시리얼 또는 상호 앞 5자) · A(같은 날 + 자산/시리얼 + 그날 그 번호가 양쪽에 딱 하나)
 *    남는 쪽 = 앱(기본), 시트 줄에만 처리 기록이 있으면 시트 줄. 둘 다 처리 기록이면 안 냄.
 *  - maybeSameCases: "같은 건일 수 있어요" 표시만(저장 안 함) — 같은 날 + (상호 앞 5자 또는 자산/시리얼) 인 앱만 줄 ↔ 시트만 줄
 * CS isSameItCase(같은 날 + 자산 또는 상호 앞 5자)보다 좁음 — 우리는 처리 기록이 붙어 틀리면 손해가 큼.
 *
 * ② CS 창구(설계 docs/tasks/2026-12-10-itas-window.md M16~M20) — 열쇠로만 잇기(추측 아님):
 *  - windowSheetMatch: 창구 원격 탭 줄 → 우리 접수 찾기(M17 순서 + M20 + 같은 열쇠 두 줄 고치기)
 *  - csLinkPlan: 창구 앱 줄의 sheet{month,seq}(CS 가 이은 원격 탭 줄) → 붙이기·합치기·열쇠 채우기(M18)
 */

export type LinkCand = {
  id: string;
  side: 'app' | 'sheet';
  date: string; // 'YYYY-MM-DD'
  time: string; // 'HH:mm' 또는 ''(모름)
  vendor: string;
  asset: string;
  serial: string;
  hasWork: boolean;
};

const TIME_GAP_MIN = 2;
const MIN_NUM_LEN = 4;

/**
 * CS 앱 업체 칸 앞에 붙는 숫자 머리(11-23 뒤 "29주식회사 …"·"1(주)…"·"30OO건설" 꼴 — 12-10 디버거 대조, 사용자 "정리함").
 * 좁게: 맨 앞(공백·'#' 뒤) 숫자 **1~2자리** 바로 뒤에 법인 표기(주식회사·유한회사·(주)·(유)) 또는 한글이 올 때만 뗌.
 * 숫자로 시작하는 진짜 상호 중 세 자리 이상("1004약국")·영문이 붙는 것("3M")은 그대로. 양쪽(앱·시트)에 같은 규칙이라 원래 숫자 상호끼리도 그대로 맞음.
 */
const CS_NUM_HEAD = /^[\s#]*\d{1,2}[\s.)\]-]*(?=주식회사|유한회사|\(주\)|\(유\)|[가-힣])/u;

/** 상호 비교키 — CS 숫자 머리·괄호 속·법인 표기((주)·주식회사·㈜ 등)·공백·기호를 뺀 소문자 */
export function vendorKey(name: string): string {
  return (name ?? '')
    .normalize('NFKC') // ㈜ → (주), 전각 괄호 → 반각
    .replace(CS_NUM_HEAD, '')
    .replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g, '')
    .replace(/주식회사|유한회사|유한책임회사|합자회사|합명회사|사단법인|재단법인/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();
}

/** 상호 앞 5자 같음(짧은 쪽 4자 이상 — 짧은 쪽이 4자면 4자 비교) */
export function vendorNear(a: string, b: string): boolean {
  const ka = Array.from(vendorKey(a));
  const kb = Array.from(vendorKey(b));
  const n = Math.min(5, ka.length, kb.length);
  if (n < 4) return false;
  return ka.slice(0, n).join('') === kb.slice(0, n).join('');
}

/** 자산번호·시리얼 정리 — 대문자, 글자·숫자만, 4자 이상만 */
function numKeys(c: Pick<LinkCand, 'asset' | 'serial'>): string[] {
  const out: string[] = [];
  for (const v of [c.asset, c.serial]) {
    const k = (v ?? '').normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (Array.from(k).length >= MIN_NUM_LEN && !out.includes(k)) out.push(k);
  }
  return out;
}

function minutes(hm: string): number | null {
  const m = /^([01]?[0-9]|2[0-3]):([0-5][0-9])$/.exec(hm ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function timeNear(a: string, b: string): boolean {
  const x = minutes(a);
  const y = minutes(b);
  return x !== null && y !== null && Math.abs(x - y) <= TIME_GAP_MIN;
}

function sharedNums(a: string[], b: string[]): string[] {
  return a.filter((k) => b.includes(k));
}

type Strong = { a: LinkCand; s: LinkCand; rule: 'time' | 'asset' };

/** 같은 날 짝마다 T·A 판정 */
function strongPairs(app: LinkCand[], sheet: LinkCand[]): Strong[] {
  // 그날 그 번호를 가진 줄 수(A 규칙 — 양쪽에 딱 하나)
  const countApp = new Map<string, number>();
  const countSheet = new Map<string, number>();
  const appNums = new Map<string, string[]>();
  const sheetNums = new Map<string, string[]>();
  for (const c of app) {
    const ks = numKeys(c);
    appNums.set(c.id, ks);
    for (const k of ks) countApp.set(`${c.date}|${k}`, (countApp.get(`${c.date}|${k}`) ?? 0) + 1);
  }
  for (const c of sheet) {
    const ks = numKeys(c);
    sheetNums.set(c.id, ks);
    for (const k of ks) countSheet.set(`${c.date}|${k}`, (countSheet.get(`${c.date}|${k}`) ?? 0) + 1);
  }
  const out: Strong[] = [];
  for (const a of app) {
    for (const s of sheet) {
      if (!a.date || a.date !== s.date) continue;
      const shared = sharedNums(appNums.get(a.id) ?? [], sheetNums.get(s.id) ?? []);
      const numMatch = shared.length > 0;
      if (timeNear(a.time, s.time) && (numMatch || vendorNear(a.vendor, s.vendor))) {
        out.push({ a, s, rule: 'time' });
        continue;
      }
      const uniqueNum = shared.some((k) => countApp.get(`${a.date}|${k}`) === 1 && countSheet.get(`${a.date}|${k}`) === 1);
      if (uniqueNum) out.push({ a, s, rule: 'asset' });
    }
  }
  return out;
}

/**
 * K12·K13 — 저절로 합칠 짝(1:1 만). app = 시트 열쇠 없는 앱 접수, sheet = 앱 열쇠 없는 시트 줄(부르는 쪽이 지움·IT 아님·사라짐을 뺌).
 * 한 줄에 확실한 짝이 둘 이상이면 그 줄은 안 합침. 남는 쪽: 둘 다 처리 기록 → 안 냄 / 시트에만 기록 → 시트 줄 / 그 밖 → 앱 줄.
 */
export function matchCases(app: LinkCand[], sheet: LinkCand[]): Array<{ keepId: string; absorbId: string; rule: 'time' | 'asset' }> {
  const pairs = strongPairs(
    app.filter((c) => c.side === 'app'),
    sheet.filter((c) => c.side === 'sheet'),
  );
  const perApp = new Map<string, number>();
  const perSheet = new Map<string, number>();
  for (const p of pairs) {
    perApp.set(p.a.id, (perApp.get(p.a.id) ?? 0) + 1);
    perSheet.set(p.s.id, (perSheet.get(p.s.id) ?? 0) + 1);
  }
  const out: Array<{ keepId: string; absorbId: string; rule: 'time' | 'asset' }> = [];
  for (const p of pairs) {
    if (perApp.get(p.a.id) !== 1 || perSheet.get(p.s.id) !== 1) continue;
    if (p.a.hasWork && p.s.hasWork) continue;
    if (p.s.hasWork && !p.a.hasWork) out.push({ keepId: p.s.id, absorbId: p.a.id, rule: p.rule });
    else out.push({ keepId: p.a.id, absorbId: p.s.id, rule: p.rule });
  }
  return out;
}

/**
 * "같은 건일 수 있어요"(표시만) — 앱만 줄 ↔ 시트만 줄, 같은 날 + (상호 앞 5자 또는 자산·시리얼 같음).
 * 확실한 짝인데 아직 안 합친 것(둘 다 처리 기록 등)도 여기 들어감. 돌려주는 값: 접수 id → 같은 건일 수 있는 다른 접수 id 들.
 */
export function maybeSameCases(rows: LinkCand[]): Map<string, string[]> {
  const app = rows.filter((r) => r.side === 'app');
  const sheet = rows.filter((r) => r.side === 'sheet');
  const byDate = new Map<string, LinkCand[]>();
  for (const s of sheet) {
    if (!s.date) continue;
    const list = byDate.get(s.date) ?? [];
    list.push(s);
    byDate.set(s.date, list);
  }
  const out = new Map<string, string[]>();
  const add = (x: string, y: string) => {
    const list = out.get(x) ?? [];
    if (!list.includes(y)) list.push(y);
    out.set(x, list);
  };
  for (const a of app) {
    const an = numKeys(a);
    for (const s of byDate.get(a.date) ?? []) {
      const near = vendorNear(a.vendor, s.vendor) || sharedNums(an, numKeys(s)).length > 0;
      if (!near) continue;
      add(a.id, s.id);
      add(s.id, a.id);
    }
  }
  return out;
}

// ───────── ② 'feed' 에서도 같은 접수 합치기(2026-12-10 고침 — M19 를 바꿈) ─────────

/**
 * 합치기 후보 한 줄(importer 가 필요한 칸만 읽어 넘김). 시각은 부르는 쪽이 normalize.linkTimeOf 로 미리(앱 쪽·시트 쪽 규칙이 다름).
 * out = CS 에서 지움·IT 아님·누적에서 사라짐 — 합치지 않음(합치면 살아 있는 쪽까지 숨겨짐).
 */
export type FeedLinkRow = {
  id: string;
  app_key: string | null;
  sheet_key: string | null;
  cs_sheet_key: string | null;
  date: string;
  appTime: string;
  sheetTime: string;
  vendor: string;
  asset: string;
  serial: string;
  has_work: boolean;
  out: boolean;
};

/**
 * 'feed' 받기 뒤 같은 접수 합치기 — 규칙은 matchCases 그대로(같은 날 + 시각 ±2분 + 상호 앞 5자·자산, 또는 그날 하나뿐인 자산 / 1:1 / 둘 다 처리 기록이면 안 냄).
 * 누적 시트 열쇠(월+I열 '순')와 창구 원격 탭 열쇠가 글자로 안 맞아(진단 sameAsLedgerKey 0/36) 열쇠로는 영영 안 이어지는 줄을 잇는 길.
 *  - pass 'ledger': 앱 접수(누적 열쇠 없음) ↔ 누적만 줄(앱·창구 열쇠 없음)
 *  - pass 'remote': 앱 접수(창구 열쇠 없음 — CS 가 이어 준 줄이 있으면 CS 판단을 따름) ↔ 앱 열쇠 없는 창구 원격 탭 줄(누적 열쇠는 있어도 됨)
 * 열쇠가 겹치는 짝(양쪽 다 누적 열쇠 등)은 뺌 — 합치면 열쇠 하나를 버려야 해서(mergePair 도 다시 막음).
 */
export function feedLinkPairs(
  rows: readonly FeedLinkRow[],
  pass: 'ledger' | 'remote',
): Array<{ keepId: string; absorbId: string; rule: 'time' | 'asset' }> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const cand = (r: FeedLinkRow, side: 'app' | 'sheet'): LinkCand => ({
    id: r.id,
    side,
    date: r.date,
    time: side === 'app' ? r.appTime : r.sheetTime,
    vendor: r.vendor,
    asset: r.asset,
    serial: r.serial,
    hasWork: r.has_work,
  });
  const live = rows.filter((r) => !r.out);
  const app =
    pass === 'ledger'
      ? live.filter((r) => r.app_key && !r.sheet_key)
      : live.filter((r) => r.app_key && !r.cs_sheet_key);
  const sheet =
    pass === 'ledger'
      ? live.filter((r) => !r.app_key && r.sheet_key && !r.cs_sheet_key)
      : live.filter((r) => !r.app_key && r.cs_sheet_key);
  if (app.length === 0 || sheet.length === 0) return [];
  const clash = (x: FeedLinkRow, y: FeedLinkRow) =>
    (!!x.app_key && !!y.app_key) || (!!x.sheet_key && !!y.sheet_key) || (!!x.cs_sheet_key && !!y.cs_sheet_key);
  return matchCases(
    app.map((r) => cand(r, 'app')),
    sheet.map((r) => cand(r, 'sheet')),
  ).filter((p) => {
    const k = byId.get(p.keepId);
    const a = byId.get(p.absorbId);
    return !!k && !!a && !clash(k, a);
  });
}

// ───────── ② CS 창구 — 열쇠로 잇기(M16~M20) ─────────

/** 열쇠 맞추기에 쓰는 접수 줄(가벼운 모양 — importer 가 필요한 칸만 읽어 넘김) */
export type WindowTicketLite = {
  id: string;
  app_key: string | null;
  sheet_key: string | null; // 누적 시트 열쇠
  cs_sheet_key: string | null; // 창구 원격 탭 열쇠
  sheet_fp: string;
  has_work: boolean;
  merged_into: string | null;
};

export type WindowSheetMatch = {
  /**
   * cs = 같은 창구 열쇠 · ledger = 같은 글자의 누적 열쇠(시트만 접수) · fp = 같은 지문인 시트만 접수가 딱 하나(창구 열쇠 없음)
   * → 셋 다 그 접수에 창구 열쇠만 채움(누적 열쇠는 안 건드림). mismatch = 찾은 접수에 앱 열쇠가 있음(M20 — 빈 내용 칸만). new = 새 줄.
   */
  how: 'cs' | 'ledger' | 'fp' | 'mismatch' | 'new';
  ticketId: string | null;
  /** how 'cs' 인데 같은 글자의 누적 열쇠를 가진 시트만 접수가 따로 있음(두 받기가 같은 때 새 줄을 만든 경우) → 합칠 접수 */
  dupLedgerId: string | null;
};

/**
 * M17 — 창구 원격 탭 줄(열쇠 key·지문 fp) → 우리 접수.
 *  ① cs_sheet_key 같음 ② sheet_key 가 같은 글자(그 접수에 창구 열쇠가 없거나 같을 때) ③ 같은 지문인 시트만 접수가 딱 하나이고 창구 열쇠 없음 ④ 새 줄.
 *  ①② 로 찾은 접수에 앱 열쇠가 있으면 mismatch(M20 — 우리가 합친 줄인데 CS 는 따로 봄).
 *  taken = 이번 차례에 다른 원격 탭 줄이 이미 차지한 접수 id(③ 에서 빼기).
 */
export function windowSheetMatch(
  row: { key: string; fp: string },
  tickets: readonly WindowTicketLite[],
  taken?: ReadonlySet<string>,
): WindowSheetMatch {
  const live = tickets.filter((t) => !t.merged_into);
  const byCs = live.find((t) => t.cs_sheet_key === row.key);
  if (byCs) {
    if (byCs.app_key) return { how: 'mismatch', ticketId: byCs.id, dupLedgerId: null };
    const dup = byCs.sheet_key
      ? null
      : live.find((t) => t.id !== byCs.id && t.sheet_key === row.key && !t.app_key && t.cs_sheet_key === null);
    return { how: 'cs', ticketId: byCs.id, dupLedgerId: dup ? dup.id : null };
  }
  const byLedger = live.find((t) => t.sheet_key === row.key);
  if (byLedger) {
    if (byLedger.app_key) return { how: 'mismatch', ticketId: byLedger.id, dupLedgerId: null };
    if (byLedger.cs_sheet_key === null) return { how: 'ledger', ticketId: byLedger.id, dupLedgerId: null };
    // 그 접수엔 다른 창구 열쇠가 이미 있음 → ③④ 로
  }
  if (row.fp) {
    const cands = live.filter((t) => t.sheet_fp === row.fp && !t.app_key && !taken?.has(t.id));
    if (cands.length === 1 && cands[0].cs_sheet_key === null) return { how: 'fp', ticketId: cands[0].id, dupLedgerId: null };
  }
  return { how: 'new', ticketId: null, dupLedgerId: null };
}

export type CsLinkAction =
  /** 앱 접수에 창구 열쇠만 채움(따로 있는 접수 없음 — 옛 창구 열쇠가 있으면 CS 가 이은 열쇠로 바꿈) */
  | { kind: 'claim'; appKey: string; ticketId: string; csSheetKey: string }
  /** 앱 접수가 처음이고 따로 있는 접수도 없음 → 새 줄을 넣은 뒤 창구 열쇠 채움 */
  | { kind: 'insert_claim'; appKey: string; csSheetKey: string }
  /** M18 ⓐ 앱 접수가 처음 → 그 원격 탭 줄 접수에 앱 열쇠를 붙임(setCsKey = 창구 열쇠도 같이 채움) */
  | { kind: 'attach'; appKey: string; ticketId: string; csSheetKey: string; setCsKey: boolean }
  /** M18 ⓑ 따로 있는 접수와 합침(처리 기록 있는 쪽이 남음, 없으면 앱 쪽) */
  | { kind: 'merge'; appKey: string; keepId: string; absorbId: string }
  /** 다른 앱 접수가 그 열쇠를 쥐고 있음·열쇠가 겹침 → 아무것도 안 함(counts.linkMismatch) */
  | { kind: 'mismatch'; appKey: string; ticketId: string }
  /** 둘 다 처리 기록 → 안 합침("같은 건일 수 있어요") */
  | { kind: 'both_work'; appKey: string; ticketIds: [string, string] };

/**
 * M18 — 창구 앱 줄마다(appKey, CS 가 이은 원격 탭 열쇠 L) 할 일. tickets = 그 앱 열쇠 접수 + cs_sheet_key 또는 sheet_key 가 L 인 접수들.
 * 한 앱 줄의 할 일은 순서대로 실행(앞이 실패하면 그 줄의 나머지는 건너뜀 — importer). 같은 L 을 두 앱 줄이 가리키면 앞 줄만.
 */
export function csLinkPlan(
  appRows: ReadonlyArray<{ appKey: string; linkedSheetKey: string | null }>,
  tickets: readonly WindowTicketLite[],
): CsLinkAction[] {
  const live = tickets.filter((t) => !t.merged_into);
  const out: CsLinkAction[] = [];
  const usedL = new Set<string>();
  const usedTicket = new Set<string>();
  for (const r of appRows) {
    const L = r.linkedSheetKey;
    if (!L || usedL.has(L)) continue;
    usedL.add(L);
    const A = live.find((t) => t.app_key === r.appKey) ?? null;
    const cands = live.filter(
      (t) => t.id !== A?.id && !usedTicket.has(t.id) && (t.cs_sheet_key === L || (t.app_key === null && t.sheet_key === L)),
    );
    const otherApp = cands.filter((t) => t.app_key !== null);
    if (otherApp.length > 0) {
      for (const t of otherApp) out.push({ kind: 'mismatch', appKey: r.appKey, ticketId: t.id });
      continue;
    }
    // 창구 열쇠가 L 인 접수를 먼저(붙일 곳)
    const sheetSide = [...cands].sort((a, b) => Number(b.cs_sheet_key === L) - Number(a.cs_sheet_key === L));
    let keeper: WindowTicketLite;
    if (A) {
      keeper = { ...A };
    } else {
      const first = sheetSide.shift();
      if (!first) {
        out.push({ kind: 'insert_claim', appKey: r.appKey, csSheetKey: L });
        continue;
      }
      usedTicket.add(first.id);
      out.push({ kind: 'attach', appKey: r.appKey, ticketId: first.id, csSheetKey: L, setCsKey: first.cs_sheet_key === null });
      keeper = { ...first, app_key: r.appKey, cs_sheet_key: first.cs_sheet_key ?? L };
    }
    for (const t of sheetSide) {
      usedTicket.add(t.id);
      const clash = (keeper.sheet_key !== null && t.sheet_key !== null) || (keeper.cs_sheet_key !== null && t.cs_sheet_key !== null);
      if (clash) {
        out.push({ kind: 'mismatch', appKey: r.appKey, ticketId: t.id });
        continue;
      }
      if (keeper.has_work && t.has_work) {
        out.push({ kind: 'both_work', appKey: r.appKey, ticketIds: [keeper.id, t.id] });
        continue;
      }
      const keepT = t.has_work && !keeper.has_work;
      const keep = keepT ? t : keeper;
      const absorb = keepT ? keeper : t;
      out.push({ kind: 'merge', appKey: r.appKey, keepId: keep.id, absorbId: absorb.id });
      keeper = {
        ...keep,
        app_key: keep.app_key ?? absorb.app_key,
        sheet_key: keep.sheet_key ?? absorb.sheet_key,
        cs_sheet_key: keep.cs_sheet_key ?? absorb.cs_sheet_key,
        has_work: keep.has_work || absorb.has_work,
      };
    }
    if (keeper.cs_sheet_key !== L) {
      const keeperId = keeper.id;
      const holder = live.find((t) => t.cs_sheet_key === L && t.id !== keeperId);
      if (!holder) out.push({ kind: 'claim', appKey: r.appKey, ticketId: keeperId, csSheetKey: L });
    }
  }
  return out;
}
