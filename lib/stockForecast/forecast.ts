/**
 * 출고 예정 빼고 남는 재고 — 계산 한 곳 (설계 2026-12-02-asset-history-spec-forecast Y2~Y8·Y4b·Y11, 사용자 답 우선).
 * 순수(import 는 타입·순수 파일만 — filters·assetWhat·requestCode). 화면(StockForecastBox)이 이미 가진 IT재고 items 로 계산 → **시트를 더 읽지 않음**.
 * 예약·수정으로 items 가 바뀌면 화면이 이 함수만 다시 부름(영업 확인서는 다시 안 읽음 — Y14).
 *
 * '가용' = 내부재고(INTERNAL_STOCK_STATUSES = 상품화준비중 + 상품화완료 — IT 재고 리스트 `내부재고` 카드·재고 문의와 같음, 수리중 안 셈 — R18).
 * 숫자에 넣는 확인서(Y2): 납품·교체(빈칸 = 납품) · 영업에서 안 지움 · 직송 아님 · ③ 출고·취소·보류 아님 · 연결된 완료 보고 안 나감 · 납품일 ≥ 오늘.
 * 칸마다(두 번 안 빼기, Y4): 자산번호 있음 → IT재고에서 찾아 내부재고면 그 기기의 **실제 구분**에서 1 뺌(배정) / 임대중 = 이미 빠짐 /
 *   내부재고 밖·IT재고에 없음 = 안 뺌 + 안내 / 같은 자산번호가 두 확인서에 = 한 번(빠른 날짜).
 *   자산번호 없음 → 새기기(state '새기기')면 따로(Y4b) / 아니면 영업 글로 짐작(requestCode — 확실이면 그 구분, 아니면 '구분 못 함' 묶음).
 * 못 읽은 탭의 품목은 예측 안 함(Y8 — 빈 재고를 모자람으로 안 보이게).
 */
import { INTERNAL_STOCK_STATUSES } from '@/lib/filters';
import { bucketOf, monitorKindOf, whatOf } from '@/lib/inventory/assetWhat';
import type { Asset } from '@/lib/types';
import { forecastCategoryOf, guessRequest, inchLabel } from './requestCode';
import type {
  ForecastCategory,
  ForecastCategoryTotal,
  ForecastConfirm,
  ForecastConfirmBrief,
  ForecastConfirmRef,
  ForecastExcluded,
  ForecastLine,
  ForecastNewPending,
  ForecastRow,
  ForecastSelfCheck,
  ForecastUnsure,
  RequestGuess,
  StockForecast,
  StockForecastInput,
} from './types';

export const FORECAST_CATEGORIES: readonly ForecastCategory[] = ['데스크탑', '노트북', '모니터'];
/** 숫자에 넣는 확인서 종류(빈칸 = 옛 원문 = 납품) */
const SHIP_TYPES: readonly string[] = ['납품', '교체', ''];
const DONE_STATUSES: readonly string[] = ['출고', '취소'];
/** 영업에서 지웠는데 IT가 손대고 있는 처리여부(목록에 남기는 것과 같은 뜻 — 출고는 위에서 이미 빠짐) */
const DELETED_TOUCHED: readonly string[] = ['준비중', '준비완료', '보류'];
/** 납품일이 지난 건을 "출고 표시 없음"으로 보여 주는 날수 */
export const PAST_DAYS = 14;
const DETAILS_MAX = 30;

const isCat = (c: string): c is ForecastCategory => (FORECAST_CATEGORIES as readonly string[]).includes(c);
/** 구분 비교 열쇠(공백·대소문자 무시) */
export const codeKey = (code: string): string => String(code ?? '').replace(/\s+/g, '').toUpperCase();
const idKey = (id: string): string => String(id ?? '').trim().toUpperCase();
const isYmd = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isInternal = (a: Pick<Asset, 'status'>) => INTERNAL_STOCK_STATUSES.includes(String(a.status ?? '').trim());

function shiftYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** 화면크기 글자에서 숫자 하나(24 · 23.8 · '24인치') — 없으면 null */
function inchOfBucket(code: string): number | null {
  const m = /(\d{2}(?:\.\d{1,2})?)/.exec(String(code ?? ''));
  return m ? Number(m[1]) : null;
}

const brief = (c: ForecastConfirm): ForecastConfirmBrief => ({
  id: c.id,
  docNo: c.docNo,
  company: c.company,
  deliveryDate: isYmd(c.deliveryDate) ? c.deliveryDate : null,
  type: c.type,
});

const byDate = (a: { deliveryDate: string | null; company?: string; id: string }, b: { deliveryDate: string | null; company?: string; id: string }) =>
  (a.deliveryDate ?? '9999-99-99').localeCompare(b.deliveryDate ?? '9999-99-99') ||
  (a.company ?? '').localeCompare(b.company ?? '') ||
  a.id.localeCompare(b.id);

type ConfirmClass =
  | { kind: 'count'; date: string }
  | { kind: 'skip' }
  | { kind: 'ex'; key: 'past' | 'noDate' | 'hold' | 'deletedTouched' | 'direct' | 'notOurs' | 'reportSent' };

/** 확인서 한 건을 숫자에 넣을지(Y2) / 목록만(Y2b) / 아예 안 볼지 */
export function classifyConfirm(c: ForecastConfirm, today: string): ConfirmClass {
  const type = String(c.type ?? '').trim();
  if (!SHIP_TYPES.includes(type)) return { kind: 'skip' };
  const status = String(c.status ?? '').trim();
  if (DONE_STATUSES.includes(status)) return { kind: 'skip' };
  if (c.salesDeleted) return DELETED_TOUCHED.includes(status) ? { kind: 'ex', key: 'deletedTouched' } : { kind: 'skip' };
  const d = isYmd(c.deliveryDate) ? c.deliveryDate : null;
  const ahead = !!d && d >= today;
  if (c.reportSent) return ahead ? { kind: 'ex', key: 'reportSent' } : { kind: 'skip' };
  if (c.directShip) return ahead ? { kind: 'ex', key: 'direct' } : { kind: 'skip' };
  if (c.notOurs) return ahead ? { kind: 'ex', key: 'notOurs' } : { kind: 'skip' };
  const pastCut = shiftYmd(today, -PAST_DAYS);
  if (status === '보류') return !d || d >= pastCut ? { kind: 'ex', key: 'hold' } : { kind: 'skip' };
  if (!d) return { kind: 'ex', key: 'noDate' };
  if (d < today) return d >= pastCut ? { kind: 'ex', key: 'past' } : { kind: 'skip' };
  return { kind: 'count', date: d };
}

const EX_LABEL: Record<string, { label: string; unit: '건' | '대'; order: number }> = {
  past: { label: '납품일 지났는데 출고·취소 표시 없음(14일 안)', unit: '건', order: 1 },
  noDate: { label: '납품일 없음', unit: '건', order: 2 },
  hold: { label: '보류', unit: '건', order: 3 },
  deletedTouched: { label: '영업에서 지웠는데 IT가 준비 중', unit: '건', order: 4 },
  direct: { label: '직송(우리 창고에서 안 나감)', unit: '건', order: 5 },
  notOurs: { label: '상대방(위탁사)이 가는 건 — 우리 창고에서 안 나가요', unit: '건', order: 5.5 },
  reportSent: { label: '출고 준비 완료 보고를 이미 보냄(기기는 이미 임대중이라 빠져 있음)', unit: '건', order: 6 },
  otherItems: { label: '다른 품목(태블릿·기타·유지보수·소프트웨어 등)은 안 셈', unit: '대', order: 7 },
  assignedRented: { label: '배정한 기기가 이미 임대중(이미 빠져 있어 안 뺌)', unit: '대', order: 9 },
  assignedOutside: { label: '배정한 기기가 내부재고 밖(수리중·기타 등 — 안 뺌)', unit: '대', order: 10 },
  assignedMissing: { label: '배정한 자산번호가 IT재고에 없음(안 뺌)', unit: '대', order: 11 },
  assignedUnknown: { label: '배정한 기기를 IT재고에서 못 찾음 — 못 읽은 탭에 있을 수 있어 모름', unit: '대', order: 12 },
  assignedOtherCat: { label: '배정한 기기가 데스크탑·노트북·모니터가 아님(안 셈)', unit: '대', order: 13 },
  dup: { label: '같은 자산번호가 다른 확인서에도 배정됨(빠른 날짜 한 번만 셈)', unit: '대', order: 14 },
};

type RowAcc = {
  category: ForecastCategory;
  code: string;
  stock: number;
  today: number;
  next: number;
  later: number;
  newPending: number;
  /** 예약 걸린 내부재고 기기 대수(확인서에 이미 배정돼 셌으면 제외) · 예약자 이름(기기마다) */
  reserved: number;
  reservedNames: string[];
  refs: Map<string, ForecastConfirmRef>;
};
type GroupAcc = {
  category: ForecastCategory;
  code: string | null;
  candidates: string[] | null;
  count: number;
  reasons: Set<string>;
  refs: Map<string, ForecastConfirmRef>;
};
type ExAcc = { key: string; label: string; unit: '건' | '대'; order: number; count: number; details: string[]; confirms: Map<string, ForecastConfirmBrief> };

function addRef(refs: Map<string, ForecastConfirmRef>, b: ForecastConfirmBrief, how: ForecastConfirmRef['how'], n = 1) {
  const k = `${b.id}\u0000${how}`;
  const cur = refs.get(k);
  if (cur) cur.count += n;
  else refs.set(k, { ...b, count: n, how });
}

const sortRefs = (refs: Map<string, ForecastConfirmRef>): ForecastConfirmRef[] => [...refs.values()].sort(byDate);

/** 줄 하나의 짐작을 이 재고 기준 구분으로(모니터 = 인치 → 화면크기 구분) */
type Resolved = { code: string | null; candidates: string[] | null; reason: string; guess: RequestGuess };

/**
 * 숫자에 넣은 확인서 건수 — 오늘 / 다음 영업일까지 / 그 뒤(날짜 없음 포함). IT 재고 리스트 상자 띠와 영업웹 창구가 같이 씀.
 * a = 오늘(≤ today), b = 다음 영업일까지(≤ nextBusinessDay), c = 나머지.
 */
export function countConfirmBands(
  confirms: readonly { deliveryDate: string | null }[],
  today: string,
  nextBusinessDay: string,
): { total: number; a: number; b: number; c: number } {
  let a = 0;
  let b = 0;
  let c = 0;
  for (const f of confirms) {
    if (f.deliveryDate && f.deliveryDate <= today) a++;
    else if (f.deliveryDate && f.deliveryDate <= nextBusinessDay) b++;
    else c++;
  }
  return { total: confirms.length, a, b, c };
}

/**
 * 출고 예정 반영 재고 계산(순수). assets = 필터 전 IT재고 전부, failedCategories = 못 읽은 탭 품목, data = getStockForecastData() 결과.
 */
export function buildStockForecast(input: StockForecastInput): StockForecast {
  const { assets, data } = input;
  const failed = new Set((input.failedCategories ?? []).map((c) => String(c).trim()));
  const today = data.today;
  const nextBd = data.nextBusinessDay;

  // ── 재고: 품목별 내부재고 · 구분별 내부재고 · 자산번호 색인 · 모니터 구분 이름
  const stockTotal = new Map<ForecastCategory, number>();
  const stockBuckets = new Map<ForecastCategory, Map<string, { code: string; n: number }>>();
  const monitorAllBuckets = new Map<string, string>(); // 모든 상태의 모니터 구분(이름 고르기용)
  const byId = new Map<string, Asset>();
  const bucketCache = new Map<Asset, string>();
  const bucketOfAsset = (a: Asset): string => {
    let b = bucketCache.get(a);
    if (b === undefined) {
      b = bucketOf(a.category, whatOf(a));
      bucketCache.set(a, b);
    }
    return b;
  };
  for (const c of FORECAST_CATEGORIES) {
    stockTotal.set(c, 0);
    stockBuckets.set(c, new Map());
  }
  for (const a of assets) {
    const id = idKey(a.assetId);
    if (id && !byId.has(id)) byId.set(id, a);
    if (!isCat(a.category)) continue;
    const b = bucketOfAsset(a);
    if (a.category === '모니터' && !monitorAllBuckets.has(codeKey(b))) monitorAllBuckets.set(codeKey(b), b);
    if (!isInternal(a)) continue;
    stockTotal.set(a.category, (stockTotal.get(a.category) ?? 0) + 1);
    const m = stockBuckets.get(a.category)!;
    const k = codeKey(b);
    const cur = m.get(k);
    if (cur) cur.n++;
    else m.set(k, { code: b, n: 1 });
  }

  /** 모니터 인치 → 화면크기 구분: 내부재고 구분 중 숫자가 같은 것 → 없으면 모든 모니터 구분 → 없으면 '24인치(재고 0)' */
  const monitorCodesFor = (inch: number): string[] => {
    const near = (code: string) => {
      const n = inchOfBucket(code);
      return n !== null && Math.abs(n - inch) <= 0.05;
    };
    // 확인서에 부가기능(커브드·높이조절…)이 안 적혀 있으므로 인치가 같으면 **일반**(접미사 없는) 구분으로 봄 —
    // 일반 구분이 하나도 없을 때만(예 39인치가 커브드뿐) 부가기능 붙은 구분으로 감.
    const plainFirst = (codes: string[]): string[] => {
      const all = [...new Set(codes)];
      const plain = all.filter((c) => !monitorKindOf(c));
      return plain.length ? plain : all;
    };
    const internal = [...stockBuckets.get('모니터')!.values()].map((v) => v.code).filter(near);
    if (internal.length) return plainFirst(internal);
    const any = [...monitorAllBuckets.values()].filter(near);
    if (any.length) return plainFirst(any);
    return [`${inchLabel(inch)}(재고 0)`];
  };

  const guessCache = new Map<ForecastLine, Resolved>();
  const resolve = (line: ForecastLine, cat: ForecastCategory): Resolved => {
    const hit = guessCache.get(line);
    if (hit) return hit;
    const guess = guessRequest(line);
    let r: Resolved;
    if (cat === '모니터') {
      if (guess.inch === null) r = { code: null, candidates: null, reason: guess.reason || '인치를 몰라서', guess };
      else {
        const codes = monitorCodesFor(guess.inch);
        r = codes.length === 1 ? { code: codes[0], candidates: codes, reason: '', guess } : { code: null, candidates: codes, reason: '화면크기 이름이 여럿이라', guess };
      }
    } else if (guess.sure && guess.candidates?.length === 1) r = { code: guess.candidates[0], candidates: guess.candidates, reason: '', guess };
    else r = { code: null, candidates: guess.candidates, reason: guess.reason, guess };
    guessCache.set(line, r);
    return r;
  };

  // ── 쌓는 곳
  const rows = new Map<ForecastCategory, Map<string, RowAcc>>();
  for (const c of FORECAST_CATEGORIES) {
    const m = new Map<string, RowAcc>();
    for (const [k, v] of stockBuckets.get(c)!) m.set(k, { category: c, code: v.code, stock: v.n, today: 0, next: 0, later: 0, newPending: 0, reserved: 0, reservedNames: [], refs: new Map() });
    rows.set(c, m);
  }
  const rowFor = (cat: ForecastCategory, code: string): RowAcc => {
    const m = rows.get(cat)!;
    const k = codeKey(code);
    let r = m.get(k);
    if (!r) {
      r = { category: cat, code, stock: 0, today: 0, next: 0, later: 0, newPending: 0, reserved: 0, reservedNames: [], refs: new Map() };
      m.set(k, r);
    }
    return r;
  };
  const unsure = new Map<string, GroupAcc>();
  const newGroups = new Map<string, GroupAcc>();
  const groupFor = (store: Map<string, GroupAcc>, cat: ForecastCategory, code: string | null, candidates: string[] | null): GroupAcc => {
    const cands = code ? [code] : candidates;
    const k = `${cat}\u0000${cands ? cands.map(codeKey).sort().join(',') : '*'}`;
    let g = store.get(k);
    if (!g) {
      g = { category: cat, code, candidates: cands ? [...cands] : null, count: 0, reasons: new Set(), refs: new Map() };
      store.set(k, g);
    }
    return g;
  };
  const ex = new Map<string, ExAcc>();
  const addEx = (key: string, n: number, b?: ForecastConfirmBrief, detail?: string, label?: string) => {
    const meta = EX_LABEL[key] ?? { label: label ?? key, unit: '대' as const, order: 8 };
    let e = ex.get(key);
    if (!e) {
      e = { key, label: label ?? meta.label, unit: meta.unit, order: meta.order, count: 0, details: [], confirms: new Map() };
      ex.set(key, e);
    }
    e.count += n;
    if (b && !e.confirms.has(b.id)) e.confirms.set(b.id, b);
    if (detail && e.details.length < DETAILS_MAX) e.details.push(detail);
  };
  const bandOf = (d: string): 'today' | 'next' | 'later' => (d <= today ? 'today' : d <= nextBd ? 'next' : 'later');

  // ── 확인서 한 건씩(납품일 빠른 순 — 같은 자산번호는 빠른 날짜 한 번)
  const sorted = [...data.confirms].sort((a, b) =>
    byDate({ deliveryDate: isYmd(a.deliveryDate) ? a.deliveryDate : null, company: a.docNo, id: a.id }, { deliveryDate: isYmd(b.deliveryDate) ? b.deliveryDate : null, company: b.docNo, id: b.id }),
  );
  const seenAssets = new Set<string>();
  /** 확인서 칸에 '배정'으로 이미 숫자에 넣은 기기(예약에서 또 빼지 않으려고) */
  const assignedCounted = new Set<string>();
  const counted: ForecastConfirmBrief[] = [];

  for (const c of sorted) {
    const cls = classifyConfirm(c, today);
    if (cls.kind === 'skip') continue;
    const b = brief(c);
    if (cls.kind === 'ex') {
      addEx(cls.key, 1, b);
      continue;
    }
    const band = bandOf(cls.date);
    let contributed = false;
    for (const line of c.lines ?? []) {
      const cat = forecastCategoryOf(line.cat, line.kind);
      if (!cat) {
        const n = Math.max(line.slots?.length ?? 0, Math.max(0, Math.floor(Number(line.qty) || 0)));
        if (n > 0) addEx('otherItems', n, b);
        continue;
      }
      const slots =
        line.slots && line.slots.length
          ? line.slots
          : Array.from({ length: Math.max(0, Math.min(50, Math.floor(Number(line.qty) || 0))) }, (_, i) => ({ unitNo: i + 1, assetId: '' }));
      for (const slot of slots) {
        const aid = String(slot.assetId ?? '').trim();
        if (aid) {
          const id = idKey(aid);
          if (seenAssets.has(id)) {
            addEx('dup', 1, b, `${aid} — ${c.company || '(업체 없음)'}`);
            continue;
          }
          seenAssets.add(id);
          const a = byId.get(id);
          if (!a) {
            if (failed.has(cat)) addEx(`failed:${cat}`, 1, b, undefined, `${cat} 탭을 못 읽어 예정 반영 못 함`);
            else if (failed.size) addEx('assignedUnknown', 1, b, aid);
            else addEx('assignedMissing', 1, b, `${aid} — ${c.company || '(업체 없음)'}`);
            continue;
          }
          if (!isCat(a.category)) {
            addEx('assignedOtherCat', 1, b, `${aid} (${a.category})`);
            continue;
          }
          const st = String(a.status ?? '').trim();
          if (st === '임대중') {
            addEx('assignedRented', 1, b, aid);
            continue;
          }
          if (!isInternal(a)) {
            addEx('assignedOutside', 1, b, `${aid} — 위치 ${a.location || '빈칸'}(${st || '미정'}) · ${c.company || '(업체 없음)'}`);
            continue;
          }
          const r = rowFor(a.category, bucketOfAsset(a));
          r[band]++;
          assignedCounted.add(id);
          addRef(r.refs, b, 'assigned');
          contributed = true;
          continue;
        }
        if (failed.has(cat)) {
          addEx(`failed:${cat}`, 1, b, undefined, `${cat} 탭을 못 읽어 예정 반영 못 함`);
          continue;
        }
        const res = resolve(line, cat);
        contributed = true;
        if (/새기기/.test(String(line.state ?? ''))) {
          const g = groupFor(newGroups, cat, res.code, res.candidates);
          g.count++;
          if (res.reason) g.reasons.add(res.reason);
          addRef(g.refs, b, 'new');
          if (res.code) {
            const r = rowFor(cat, res.code);
            r.newPending++;
            addRef(r.refs, b, 'new');
          }
          continue;
        }
        if (res.code) {
          const r = rowFor(cat, res.code);
          r[band]++;
          addRef(r.refs, b, 'guess');
          continue;
        }
        const g = groupFor(unsure, cat, null, res.candidates);
        g.count++;
        if (res.reason) g.reasons.add(res.reason);
        addRef(g.refs, b, 'guess');
      }
    }
    if (contributed) counted.push(b);
  }

  // ── 예약: 내부재고 기기 중 예약자가 있는 것(이미 확인서에 배정돼 셌으면 한 번만 — 예약에선 뺌). 못 읽은 탭 품목은 안 셈
  for (const a of assets) {
    if (!isCat(a.category) || failed.has(a.category) || !isInternal(a)) continue;
    const name = String(a.reservedBy ?? '').trim();
    if (!name) continue;
    const id = idKey(a.assetId);
    if (id && assignedCounted.has(id)) continue;
    const r = rowFor(a.category, bucketOfAsset(a));
    r.reserved++;
    r.reservedNames.push(name.slice(0, 50));
  }
  const reservedOfCat = (cat: ForecastCategory) => [...rows.get(cat)!.values()].reduce((s, r) => s + r.reserved, 0);

  // ── 품목 카드
  const sureCoded = (cat: ForecastCategory) => [...rows.get(cat)!.values()].reduce((s, r) => s + r.today + r.next + r.later, 0);
  const categories: ForecastCategoryTotal[] = FORECAST_CATEGORIES.map((cat) => {
    if (failed.has(cat)) return { category: cat, stock: 0, sure: 0, remaining: 0, reserved: 0, free: 0, newPending: 0, unknown: 0, unreadable: true };
    const stock = stockTotal.get(cat) ?? 0;
    const unknown = [...unsure.values()].filter((g) => g.category === cat).reduce((s, g) => s + g.count, 0);
    const newPending = [...newGroups.values()].filter((g) => g.category === cat).reduce((s, g) => s + g.count, 0);
    const sure = sureCoded(cat) + unknown;
    const reserved = reservedOfCat(cat);
    return { category: cat, stock, sure, remaining: stock - sure, reserved, free: stock - sure - reserved, newPending, unknown };
  });

  // ── 구분 줄
  const outRows: ForecastRow[] = [];
  for (const cat of FORECAST_CATEGORIES) {
    if (failed.has(cat)) continue;
    const list = [...rows.get(cat)!.values()].map<ForecastRow>((r) => ({
      category: r.category,
      code: r.code,
      stock: r.stock,
      today: r.today,
      next: r.next,
      later: r.later,
      remaining: r.stock - (r.today + r.next + r.later),
      reserved: r.reserved,
      free: r.stock - (r.today + r.next + r.later) - r.reserved,
      reservedNames: r.reservedNames.slice(),
      newPending: r.newPending,
      confirms: sortRefs(r.refs),
    }));
    const demand = (r: ForecastRow) => r.today + r.next + r.later + r.newPending > 0;
    list.sort((x, y) => {
      const dx = demand(x) ? 0 : 1;
      const dy = demand(y) ? 0 : 1;
      if (dx !== dy) return dx - dy;
      if (dx === 0) return x.free - y.free || x.code.localeCompare(y.code);
      return y.stock - x.stock || x.code.localeCompare(y.code);
    });
    outRows.push(...list);
  }

  // ── 구분 못 함 묶음: 후보 구분 내부재고 합 − (후보 안 확실 예정 + 이 묶음)
  const groupLabel = (g: GroupAcc) => {
    const head = g.code ?? (g.candidates ? `${g.candidates.join('·')} 중` : `${g.category} 구분 모름`);
    const why = [...g.reasons].join(' · ');
    return why ? `${head}(${why})` : head;
  };
  const unsureOut: ForecastUnsure[] = [...unsure.values()]
    .map((g) => {
      const m = rows.get(g.category)!;
      let stock = 0;
      let sure = 0;
      let reserved = 0;
      if (g.candidates) {
        for (const k of new Set(g.candidates.map(codeKey))) {
          const r = m.get(k);
          if (r) {
            stock += r.stock;
            sure += r.today + r.next + r.later;
            reserved += r.reserved;
          }
        }
      } else {
        stock = stockTotal.get(g.category) ?? 0;
        sure = sureCoded(g.category);
        reserved = reservedOfCat(g.category);
      }
      return {
        category: g.category,
        label: groupLabel(g),
        candidates: g.candidates,
        count: g.count,
        remaining: stock - (sure + g.count),
        reserved,
        free: stock - (sure + g.count) - reserved,
        confirms: sortRefs(g.refs),
      };
    })
    .sort((x, y) => FORECAST_CATEGORIES.indexOf(x.category) - FORECAST_CATEGORIES.indexOf(y.category) || y.count - x.count || x.label.localeCompare(y.label));

  const newOut: ForecastNewPending[] = [...newGroups.values()]
    .map((g) => ({ category: g.category, code: g.code, label: groupLabel(g), count: g.count, confirms: sortRefs(g.refs) }))
    .sort((x, y) => FORECAST_CATEGORIES.indexOf(x.category) - FORECAST_CATEGORIES.indexOf(y.category) || y.count - x.count || x.label.localeCompare(y.label));

  const excluded: ForecastExcluded[] = [...ex.values()]
    .sort((x, y) => x.order - y.order || x.label.localeCompare(y.label))
    .map((e) => ({
      label: e.label,
      count: e.count,
      unit: e.unit,
      ...(e.details.length ? { details: e.details } : {}),
      ...(e.confirms.size ? { confirms: [...e.confirms.values()].sort(byDate) } : {}),
    }));

  const stats = selfCheckOf(data.confirms, byId, bucketOfAsset, resolve);
  return {
    categories,
    rows: outRows,
    unsure: unsureOut,
    newPending: newOut,
    excluded,
    confirms: counted.sort(byDate),
    selfCheck: selfCheckText(stats),
    selfCheckStats: stats,
  };
}

/**
 * 맞춤 검사(Y11): 자산번호가 붙고 IT재고에서 찾은 칸(데스크탑·노트북·모니터, 같은 기기 한 번)마다
 * "영업 글로 짐작한 구분"과 "실제 기기 구분"을 비교. 지운 확인서·따로 보는 종류는 빼고, 처리여부·날짜는 상관없이(받아 온 것 전부).
 */
function selfCheckOf(
  confirms: readonly ForecastConfirm[],
  byId: Map<string, Asset>,
  bucketOfAsset: (a: Asset) => string,
  resolve: (line: ForecastLine, cat: ForecastCategory) => Resolved,
): ForecastSelfCheck {
  const out: ForecastSelfCheck = { assigned: 0, sure: 0, match: 0, assumedNoGpu: 0, assumedNoGpuMatch: 0, misses: [] };
  const misses = new Map<string, { guess: string; actual: string; count: number }>();
  const seen = new Set<string>();
  for (const c of confirms) {
    if (c.salesDeleted || !SHIP_TYPES.includes(String(c.type ?? '').trim())) continue;
    for (const line of c.lines ?? []) {
      const cat = forecastCategoryOf(line.cat, line.kind);
      if (!cat) continue;
      for (const slot of line.slots ?? []) {
        const id = idKey(slot.assetId);
        if (!id || seen.has(id)) continue;
        const a = byId.get(id);
        if (!a || !isCat(a.category)) continue;
        seen.add(id);
        out.assigned++;
        const res = resolve(line, cat);
        if (!res.code) continue;
        out.sure++;
        const actual = bucketOfAsset(a);
        const ok = a.category === cat && codeKey(res.code) === codeKey(actual);
        if (ok) out.match++;
        else {
          const k = `${res.code}\u0000${actual}`;
          const cur = misses.get(k);
          if (cur) cur.count++;
          else misses.set(k, { guess: `${cat} ${res.code}`, actual: `${a.category} ${actual}`, count: 1 });
        }
        if (res.guess.assumedNoGpu) {
          out.assumedNoGpu++;
          if (ok) out.assumedNoGpuMatch++;
        }
      }
    }
  }
  out.misses = [...misses.values()].sort((x, y) => y.count - x.count).slice(0, 10);
  return out;
}

function selfCheckText(s: ForecastSelfCheck): string {
  if (s.assigned === 0) return '';
  const g1 = s.assumedNoGpu ? ` · 그래픽 빈칸을 내장으로 본 ${s.assumedNoGpu}대 중 맞음 ${s.assumedNoGpuMatch}대` : '';
  return `배정된 ${s.assigned}대 중 짐작 확실 ${s.sure}대, 그중 맞음 ${s.match}대${g1}`;
}
