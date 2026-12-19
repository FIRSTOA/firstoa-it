/**
 * 오버홀 사양 — 판정(순수): 시리얼(V10) · 원문 번호(V9·R3) · 기준일(V12 + Q3) · 오버홀 끝(V13·V11) · 다시 나감(V14) · 위치 적기 대상(V14) · 위치 값 검사(V15)
 * · 추천 선반(V15) · 사양 ☑ 기본(V16·R10) · 같은 날 기록(M6) · 가장 최근 기록(M17).
 * 실행 import = config·specLabel·status·serialKey(전부 import 없는 순수 파일). 로그 없음. 시트·DB 안 읽음 — 입력은 서버가 이미 읽은 값.
 * 설계 docs/tasks/2026-12-10-spec-paste-overhaul.md 맨 위 사용자 답 Q3 → §A M → §4 V10~V16.
 *
 * 날짜는 전부 한국 날짜 'YYYY-MM-DD' 글자로 비교(오늘 = 부르는 쪽이 kstTodayOf(Date.now()) 로 넘김 — 함수 안에서 시계를 안 읽음).
 * 비고 토막 = '/' 로 나눈 조각, 맨 앞이 `yy.mm.dd`(앱이 적는 꼴 — 출고 준비 `yy.mm.dd 업체`, 반출 `yy.mm.dd 업체 회수`). 회수 토막 = '회수'로 끝남
 * (lib/withdrawal/stockRules.ts reshippedAfterRecovery 와 같은 읽기 — 그 파일은 안 고침).
 */
import { parseLocationStatus_ } from '@/lib/inventory/status';
import { planSpecEdit } from '@/lib/inventory/specLabel';
import { sameSerialKey, serialKey } from '@/lib/withdrawal/serialKey';
import { isGenericSerial, OVERHAUL_FIELD_MAX, overhaulAssetKey } from './config';
import { DUP_MIN_ROWS, isNoAssetIdText } from '@/lib/inventory/assetIdDup';
import type {
  AssetIdCheck,
  BaseDate,
  BaseDateSource,
  DeviceJudgement,
  JudgeDeviceInput,
  JudgeMovement,
  JudgeStockRow,
  JudgeWithdrawalUnit,
  OverhaulExisting,
  PlaceCheck,
  PlaceLocationCheck,
  SerialCheck,
  Verdict,
} from './types';

// ───────── 날짜 ─────────

/** 한국 날짜 'YYYY-MM-DD'(KST 는 일광 절약 없음 → +9시간) — 시계 값을 받음(순수) */
export function kstTodayOf(nowMs: number): string {
  return new Date(nowMs + 9 * 3600_000).toISOString().slice(0, 10);
}

/** ISO 시각(시간대 있음) → 한국 날짜. 못 읽으면 '' */
export function kstDateOf(iso: string | null | undefined): string {
  const t = Date.parse(String(iso ?? ''));
  return Number.isFinite(t) ? kstTodayOf(t) : '';
}

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
function isYmd(v: string | null | undefined): v is string {
  return typeof v === 'string' && YMD_RE.test(v);
}

/** 'YYYY-MM-DD' 에 날 수 더하기(UTC 계산 — 시간대 영향 없음) */
export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** 화면용 짧은 날짜 — 같은 해면 `MM-DD`, 아니면 `yy-MM-DD` */
export function shortDate(ymd: string, refYmd?: string): string {
  if (!isYmd(ymd)) return '';
  if (refYmd && refYmd.slice(0, 4) === ymd.slice(0, 4)) return ymd.slice(5);
  return ymd.slice(2);
}

// ───────── 비고 토막 ─────────

const SEG_DATE_RE = /^(\d{2})\.(\d{2})\.(\d{2})(?:\s|$)/;

export type HistorySegment = { date: string; recovery: boolean };

/** 비고 → 날짜 있는 토막들(`yy.mm.dd …`, 달력에 없는 날은 뺌). recovery = '회수'로 끝나는 토막 */
export function historySegments(history: string): HistorySegment[] {
  const out: HistorySegment[] = [];
  for (const raw of String(history ?? '').split('/')) {
    const seg = raw.trim();
    const m = SEG_DATE_RE.exec(seg);
    if (!m) continue;
    const y = 2000 + Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) continue;
    out.push({ date: `${y}-${m[2]}-${m[3]}`, recovery: /회수$/.test(seg) });
  }
  return out;
}

/**
 * 다시 나감(V14): 비고에 **오버홀일 이상** 날짜의 회수 아닌 토막(출고 기록)이 있으면 그 날짜(가장 늦은 것), 없으면 ''.
 * 같은 날 출고도 다시 나간 것으로 봄(위치를 안 바꾸는 쪽이 안전 — 반출 judgeStockRow 와 같은 생각).
 */
export function reshippedAfterOverhaul(history: string, overhaulDate: string | null): string {
  if (!isYmd(overhaulDate)) return '';
  let latest = '';
  for (const s of historySegments(history)) {
    if (s.recovery) continue;
    if (s.date >= overhaulDate && s.date > latest) latest = s.date;
  }
  return latest;
}

// ───────── 시리얼(V10)·원문 번호(V9) ─────────

/** 기본값·빈 값이 아닌 쓸 만한 S/N 열쇠(5자 이상) — 반출 보고 맞추기용 */
function usableSerial(raw: string | null | undefined): boolean {
  const t = String(raw ?? '').trim();
  return t !== '' && !isGenericSerial(t) && serialKey(t).length >= 5;
}

/**
 * 원문 S/N(기록 serial_raw) ↔ IT재고 시리얼. stockSerial = null 이면 IT재고에서 기기를 못 찾음(not_found).
 * 같음 ✓ · 한쪽 열쇠가 다른 쪽을 품음(짧은 쪽 5자 이상) close 노랑 · 기본값(조립PC)·원문 빔·IT재고 빔 = 회색(막지 않음)
 * · 다름 = 빨강 + blocksStock(그 기기 IT재고 쓰기 전부 막음 — 앱 DB 저장은 됨).
 *
 * **값을 여럿 받습니다**(2026-12-18 §11-3 — BIOS·메인보드·제품·자산태그. MSI·조립PC 는 BIOS 값이 겉 스티커와 다름):
 *   쓸 만한 값(빈 값·기본값 아님) 중 **하나라도** 같으면 same, 하나라도 close 면 close, 전부 다르면 different.
 *   **값 하나(글자)로 부르면 예전과 글자까지 같은 결과**입니다(첫 값이 맞았을 때 글도 `시리얼 같음` 그대로).
 */
export function checkSerial(pasteSerial: string | readonly string[], stockSerial: string | null): SerialCheck {
  if (stockSerial === null) return { state: 'not_found', tone: 'muted', blocksStock: false, text: 'IT재고에서 기기를 못 찾아 시리얼을 못 봤어요' };
  const given = (typeof pasteSerial === 'string' ? [pasteSerial] : Array.from(pasteSerial ?? [])).map((v) => String(v ?? '').trim());
  const filled = given.filter((v) => v !== '');
  const s = String(stockSerial ?? '').trim();
  if (!filled.length) return { state: 'paste_empty', tone: 'muted', blocksStock: false, text: '원문에 시리얼이 없어요' };
  const usable = filled.filter((v) => !isGenericSerial(v));
  if (!usable.length) return { state: 'generic', tone: 'muted', blocksStock: false, text: '시리얼 확인 불가(조립PC 기본값)' };
  if (!s) return { state: 'stock_empty', tone: 'muted', blocksStock: false, text: 'IT재고 시리얼이 비어 있어요' };
  if (isGenericSerial(s)) return { state: 'generic', tone: 'muted', blocksStock: false, text: '시리얼 확인 불가(IT재고 시리얼이 기본값)' };
  const sk = serialKey(s);
  for (let i = 0; i < usable.length; i++) {
    if (!sameSerialKey(usable[i], s)) continue;
    return { state: 'same', tone: 'good', blocksStock: false, text: i === 0 ? '시리얼 같음' : '시리얼 같음 — 다른 자리에서 읽은 번호가 맞았어요' };
  }
  for (const v of usable) {
    const pk = serialKey(v);
    const [short, long] = pk.length <= sk.length ? [pk, sk] : [sk, pk];
    if (short.length >= 5 && long.includes(short)) {
      return { state: 'close', tone: 'warn', blocksStock: false, text: '시리얼 거의 같음(한쪽이 더 길어요) — 확인해 주세요' };
    }
  }
  return { state: 'different', tone: 'bad', blocksStock: true, text: '시리얼이 IT재고와 달라요 — 이 기기는 IT재고에 안 써요' };
}

/** 원문 속 번호 ↔ 쓰는 번호(V9·R3) — 다르면 노랑(저장은 됨) */
export function checkAssetId(rawAssetId: string | undefined, assetId: string): AssetIdCheck {
  const rk = overhaulAssetKey(rawAssetId);
  if (!rk) return { state: 'no_raw', tone: 'muted', text: '' };
  if (rk === overhaulAssetKey(assetId)) return { state: 'same', tone: 'good', text: '' };
  return {
    state: 'edited',
    tone: 'warn',
    text: `원문 번호(${String(rawAssetId ?? '').trim().slice(0, OVERHAUL_FIELD_MAX.raw_asset_id)})와 달라요 — 번호를 확인해 주세요`,
  };
}

// ───────── 기준일(V12 + Q3) ─────────

const SOURCE_ORDER: BaseDateSource[] = ['withdrawal', 'recovery_tail', 'ship_tail', 'movement'];

function sourceLabel(source: BaseDateSource, date: string, ref: string): string {
  const d = shortDate(date, ref);
  switch (source) {
    case 'withdrawal':
      return `반출 ${d} 보고`;
    case 'recovery_tail':
      return `비고 회수 ${d}`;
    case 'ship_tail':
      return `비고 출고 ${d}`;
    default:
      return `이력 입고 ${d}`;
  }
}

/** 반출 보고 기기가 이 기기인지 — 자산번호 열쇠 같음, 또는 S/N 열쇠 같음(기본값·5자 미만 S/N 은 안 봄) */
export function withdrawalMatches(unit: JudgeWithdrawalUnit, assetId: string, serials: readonly string[]): boolean {
  const ak = overhaulAssetKey(assetId);
  if (ak && overhaulAssetKey(unit.assetId) === ak) return true;
  if (!usableSerial(unit.serial)) return false;
  return serials.some((s) => usableSerial(s) && sameSerialKey(unit.serial, s));
}

/** 자산 이력 한 줄이 "들어온 날"인지 — 임대중 → 다른 곳 이동, 또는 '신규 등록' */
function movementIsIntake(m: JudgeMovement): boolean {
  const from = String(m.fromLocation ?? '').trim();
  const to = String(m.toLocation ?? '').trim();
  if (from === '임대중' && to !== '임대중') return true;
  return String(m.memo ?? '').includes('신규 등록');
}

/**
 * 들어온 날(기준일) = 아래 후보 중 **가장 늦은 날**(같은 날이면 ①→④ 순서의 근거 이름):
 *  ① 반출 보고 회수일(자산번호 같음 또는 S/N 열쇠 같음 — 보냄·시험 아님·취소 아님 보고만 넣을 것)
 *  ② IT재고 비고 `yy.mm.dd … 회수` 토막  ③ 비고 마지막 출고 토막 `yy.mm.dd 업체`(회수 아님)
 *  ④ 자산 이력: 임대중 → 다른 곳 이동·'신규 등록'(한국 날짜)
 * 후보가 없으면 null(= unknown_base "확인 필요"). today 뒤 날짜(오타)는 후보에서 뺌.
 */
export function findBaseDate(input: {
  assetId: string;
  serials: readonly string[];
  history: string;
  withdrawals: readonly JudgeWithdrawalUnit[];
  movements: readonly JudgeMovement[];
  today: string;
}): BaseDate | null {
  const cands: { date: string; source: BaseDateSource }[] = [];
  for (const u of input.withdrawals) {
    if (isYmd(u.reportDate) && withdrawalMatches(u, input.assetId, input.serials)) cands.push({ date: u.reportDate, source: 'withdrawal' });
  }
  const segs = historySegments(input.history);
  for (const s of segs) if (s.recovery) cands.push({ date: s.date, source: 'recovery_tail' });
  const ships = segs
    .filter((s) => !s.recovery && (!isYmd(input.today) || s.date <= input.today))
    .map((s) => s.date)
    .sort();
  if (ships.length) cands.push({ date: ships[ships.length - 1], source: 'ship_tail' });
  for (const m of input.movements) {
    if (!movementIsIntake(m)) continue;
    const d = kstDateOf(m.movedAt);
    if (d) cands.push({ date: d, source: 'movement' });
  }
  const usable = cands.filter((c) => !isYmd(input.today) || c.date <= input.today);
  if (!usable.length) return null;
  usable.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source)));
  const ref = input.today;
  const top = usable[0];
  const seen = new Set<string>([`${top.source}|${top.date}`]);
  const others: BaseDate['others'] = [];
  for (const c of usable.slice(1)) {
    const k = `${c.source}|${c.date}`;
    if (seen.has(k)) continue;
    seen.add(k);
    others.push({ date: c.date, source: c.source, label: sourceLabel(c.source, c.date, ref) });
    if (others.length >= 4) break;
  }
  return { date: top.date, source: top.source, label: sourceLabel(top.source, top.date, ref), others };
}

// ───────── 오버홀 끝 판정(V13 + V11) ─────────

/** 오버홀일 ↔ 기준일. done = 뒤 · same_day = 같은 날 · before = 앞 · unknown_base · no_date · bad_date(오늘보다 뒤) */
export function judgeVerdict(overhaulDate: string | null, base: BaseDate | null, today: string): Verdict {
  if (!isYmd(overhaulDate)) return { state: 'no_date', tone: 'warn', text: '오버홀 날짜가 없어요 — 확인 필요' };
  const od = shortDate(overhaulDate, today);
  if (isYmd(today) && overhaulDate > today) return { state: 'bad_date', tone: 'bad', text: `오버홀 날짜(${overhaulDate})가 오늘보다 뒤예요 — 날짜 이상` };
  if (!base) return { state: 'unknown_base', tone: 'warn', text: `오버홀 ${od} · 들어온 날을 몰라요 — 확인 필요` };
  if (overhaulDate > base.date) return { state: 'done', tone: 'good', text: `${base.label} → 오버홀 ${od} = 오버홀 끝` };
  if (overhaulDate === base.date) return { state: 'same_day', tone: 'warn', text: `${base.label}와 오버홀 ${od}이 같은 날 — 확인 필요` };
  return { state: 'before', tone: 'muted', text: `마지막 오버홀 ${od} · ${base.label} 뒤 오버홀 기다림` };
}

// ───────── 위치 적기(V14·V15) ─────────

const PC_CATEGORIES = new Set(['노트북', '데스크탑']);
export function isOverhaulPc(category: string): category is '노트북' | '데스크탑' {
  return PC_CATEGORIES.has(String(category ?? ''));
}

/** 위치 적기 대상이 될 수 있는 지금 상태 — 상품화준비중(오버홀대기·PM·G3 오버홀 …)·수리 류·빈칸 */
const PLACEABLE_STATUSES = new Set(['상품화준비중', '수리중', '미정']);

/** 위치 → 상태(lib/inventory/status.ts 한 곳 — 선반 정규식 새로 만들지 않음) */
export function locationStatusOf(stock: Pick<JudgeStockRow, 'location' | 'category' | 'history'>): string {
  return parseLocationStatus_(stock.location, stock.category, stock.history).status;
}

/** 위치 적기 대상 판정(V14) — 위에서부터 첫 이유 */
export function checkPlace(stock: JudgeStockRow | null, verdict: Verdict, reshipped: string, serial: SerialCheck): PlaceCheck {
  if (!stock) return { place: false, reason: 'not_found', locationStatus: '', text: 'IT재고에 없는 기기예요' };
  if (!isOverhaulPc(stock.category)) return { place: false, reason: 'not_pc', locationStatus: '', text: '노트북·데스크탑이 아니에요' };
  const st = locationStatusOf(stock);
  const loc = String(stock.location ?? '').trim();
  if (st === '임대중') return { place: false, reason: 'rented', locationStatus: st, text: '지금 임대중이에요' };
  if (st === '판매') return { place: false, reason: 'sold', locationStatus: st, text: '판매된 기기예요' };
  if (st === '폐기') return { place: false, reason: 'disposed', locationStatus: st, text: '폐기된 기기예요' };
  if (st === '상품화완료') return { place: false, reason: 'shelf', locationStatus: st, text: `이미 선반(${loc})에 있어요` };
  if (!PLACEABLE_STATUSES.has(st)) return { place: false, reason: 'other_location', locationStatus: st, text: `지금 위치가 '${loc}'라 대상이 아니에요` };
  if (serial.blocksStock) return { place: false, reason: 'serial_different', locationStatus: st, text: '시리얼이 달라 위치를 안 적어요' };
  if (verdict.state === 'before') return { place: false, reason: 'waiting', locationStatus: st, text: '오버홀 기다림' };
  if (reshipped) return { place: false, reason: 'reshipped', locationStatus: st, text: `오버홀 뒤 출고 기록(${reshipped})이 있어요` };
  if (verdict.state === 'no_date' || verdict.state === 'bad_date') return { place: false, reason: 'bad_verdict', locationStatus: st, text: verdict.text };
  return { place: true, reason: 'ok', locationStatus: st, text: verdict.state === 'done' ? '선반 위치를 적어 주세요' : `선반 위치를 적어 주세요 · ${verdict.text}` };
}

const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u{2028}\u{2029}]/u;

/**
 * 사람이 적은 선반 위치 검사(V15) — 서버가 [저장] 때 다시 부름(화면 값 그대로 안 씀).
 * 노트북·데스크탑만, 앞뒤 공백 뗌, 1~30자, 줄바꿈·제어 문자 금지, parseLocationStatus_ 결과가 '상품화완료'(선반 꼴)일 때만.
 * 돌려주는 location = 선반 열쇠(대문자 — status.ts locationCode).
 */
export function checkPlaceLocation(value: string, category: string, history: string): PlaceLocationCheck {
  if (!isOverhaulPc(category)) return { ok: false, error: '노트북·데스크탑만 위치를 적을 수 있어요' };
  const v = String(value ?? '').trim();
  if (!v) return { ok: false, error: '선반 위치를 적어 주세요(예: C2)' };
  if (CONTROL_RE.test(v)) return { ok: false, error: '위치에 줄바꿈·보이지 않는 글자는 못 써요' };
  if (v.length > OVERHAUL_FIELD_MAX.placed_location) return { ok: false, error: `위치는 ${OVERHAUL_FIELD_MAX.placed_location}자까지예요` };
  const r = parseLocationStatus_(v, category, history);
  if (r.status !== '상품화완료') return { ok: false, error: `'${v.slice(0, 30)}'은(는) 선반 위치가 아니에요 — 영문 한 글자 + 숫자(예: C2)로 적어 주세요` };
  return { ok: true, location: r.locationCode ?? v.toUpperCase() };
}

/**
 * 화면이 사람이 적는 동안 "선반 꼴인가"만 볼 때(저장은 서버가 checkPlaceLocation 으로 다시 검사 — 규칙은 이 파일 한 곳).
 */
export function isStockShelfLocation(value: string, category: string): boolean {
  return checkPlaceLocation(value, category, '').ok;
}

/**
 * 추천 선반(V15) — 지금 IT재고에서 같은 품목·같은 구분 기기가 놓인 선반 많은 순(같으면 이름순) n개.
 * 구분이 비었거나 같은 구분이 하나도 없으면 같은 품목 기준. 시트 추가 읽기 0(이미 읽은 줄만).
 */
export function shelfHints(rows: readonly JudgeStockRow[], category: string, gubun: string, n = 3): string[] {
  const count = (filter: (r: JudgeStockRow) => boolean) => {
    const m = new Map<string, number>();
    for (const r of rows) {
      if (r.category !== category || !filter(r)) continue;
      const s = parseLocationStatus_(r.location, r.category, r.history);
      if (s.status !== '상품화완료' || !s.locationCode) continue;
      m.set(s.locationCode, (m.get(s.locationCode) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
  };
  const g = String(gubun ?? '').trim();
  const same = g ? count((r) => String(r.gubunCode ?? '').trim() === g) : [];
  const out = same.slice(0, n);
  if (out.length < n) for (const k of count(() => true)) if (out.length < n && !out.includes(k)) out.push(k);
  return out;
}

// ───────── 같은 날 기록(M6)·가장 최근 기록(M17) ─────────

/** 같은 기기·같은 날(취소 안 된) 기록들과 원문 지문 비교 — same = 이미 저장됨, different_raw = 다른 원문 */
export function existingSameDay(existing: readonly { rawHash: string }[], rawHash: string): OverhaulExisting {
  if (!existing.length) return 'none';
  return existing.some((e) => e.rawHash !== '' && e.rawHash === rawHash) ? 'same' : 'different_raw';
}

/** 늦은 기록이 앞 — pickLatestRecord 와 **같은 차례**(DB 정렬에 안 기댐) */
function laterThan(a: { overhaulDate: string | null; createdAt: string }, b: { overhaulDate: string | null; createdAt: string }): boolean {
  const x = a.overhaulDate ?? '';
  const y = b.overhaulDate ?? '';
  return x > y || (x === y && String(a.createdAt ?? '') > String(b.createdAt ?? ''));
}

/**
 * 가장 최근 둘(2026-12-18 "지난 오버홀과 달라진 것" ② 묶음) — [가장 최근, 그 앞]. 없으면 null.
 * 취소된 기록은 부르는 쪽이 빼고 넣을 것(pickLatestRecord 와 같음).
 */
export function pickTwoLatest<T extends { overhaulDate: string | null; createdAt: string }>(records: readonly T[]): [T | null, T | null] {
  let first: T | null = null;
  let second: T | null = null;
  for (const r of records) {
    if (!first || laterThan(r, first)) {
      second = first;
      first = r;
    } else if (!second || laterThan(r, second)) {
      second = r;
    }
  }
  return [first, second];
}

/** 가장 최근 기록 하나(오버홀 날짜 → 같으면 나중에 만든 것, 날짜 없는 기록은 맨 뒤). 취소된 기록은 부르는 쪽이 빼고 넣을 것 */
export function pickLatestRecord<T extends { overhaulDate: string | null; createdAt: string }>(records: readonly T[]): T | null {
  let best: T | null = null;
  for (const r of records) {
    if (!best) {
      best = r;
      continue;
    }
    const a = r.overhaulDate ?? '';
    const b = best.overhaulDate ?? '';
    if (a > b || (a === b && String(r.createdAt ?? '') > String(best.createdAt ?? ''))) best = r;
  }
  return best;
}

// ───────── 한 기기 판정 ─────────

/**
 * 한 기기 판정 — 판(OverhaulDeviceView)·미리보기(PasteBlockView)가 같이 씀.
 * 사양 ☑ 기본(V16·R10): done · 기록 사양 ≠ IT재고 B · IT재고 B 가 6조각(또는 빈칸)이라 planSpecEdit 통과 · 시리얼 다름 아님 · 판매·폐기 아님
 *   (**임대중은 2026-12-17부터 ☑ 기본에 들어감** — 사양만 넣는 길이 열려 화면 기본값과 같아졌습니다. 위치는 apply.ts 가 따로 막음).
 * 확인 필요(check): 시리얼 다름 · (재고 쪽 위치인데) 오버홀 뒤 출고 기록 · (재고 쪽 위치인데) 날짜 없음/이상.
 * 임대중인데 오버홀 끝(done) = check 아님 → lists.rentedLater(참고만 — 팀장 결정 2026-12-10, 사람이 할 일 없음).
 */
export function judgeDevice(input: JudgeDeviceInput): DeviceJudgement {
  const { record, stock, today } = input;
  // 시리얼은 **네 군데서 읽은 값**을 같이 봄(§11) — alts 가 없으면 예전과 똑같이 serialRaw 하나
  const serial = checkSerial(record.serialAlts?.length ? [record.serialRaw, ...record.serialAlts] : record.serialRaw, stock ? stock.serialNo : null);
  const assetId = checkAssetId(record.rawAssetId, record.assetId);
  const base = findBaseDate({
    assetId: stock?.assetId || record.assetId,
    serials: [stock?.serialNo ?? '', record.serialRaw],
    history: stock?.history ?? '',
    withdrawals: input.withdrawals,
    movements: input.movements,
    today,
  });
  const verdict = judgeVerdict(record.overhaulDate, base, today);
  const reshipped = stock ? reshippedAfterOverhaul(stock.history, record.overhaulDate) : '';
  const placeCheck = checkPlace(stock, verdict, reshipped, serial);
  const isPc = !!stock && isOverhaulPc(stock.category);
  const st = placeCheck.locationStatus;
  const stockSide = PLACEABLE_STATUSES.has(st);

  // 2026-12-19 — 같은 자산번호가 노트북·데스크탑 탭에 두 줄이면 앱이 **어느 줄인지 못 고릅니다**(pcByKey first-wins).
  // 그 상태로 넣으면 사람이 보지도 않은 기기의 사양·위치가 바뀌므로 잠그고 '확인 필요' 한 줄로만 둡니다(D3).
  // 번호가 원래 없는 글자(미부착·위탁·-)는 겹침으로 안 봅니다 — 규칙은 assetIdDup 한 곳(D5).
  const dupAsset = isPc && (input.pcCount ?? 0) >= DUP_MIN_ROWS && !isNoAssetIdText(stock?.assetId ?? record.assetId);

  const recLabel = String(record.specLabel ?? '').trim();
  const stockLabel = String(stock?.specLabel ?? '').trim();
  const specDiffers = isPc && recLabel !== '' && recLabel !== stockLabel;
  let specToStockDefault = false;
  // 임대중은 빼지 않음(2026-12-17) — 임대 나간 기기도 **사양만** IT재고에 넣을 수 있어서(apply.ts 가 위치만 막음). 판매·폐기는 그대로 뺌
  if (specDiffers && !dupAsset && verdict.state === 'done' && !serial.blocksStock && st !== '판매' && st !== '폐기') {
    const plan = planSpecEdit(stock?.specLabel ?? '', recLabel);
    specToStockDefault = plan.ok && plan.mode === 'slots' && !plan.same;
  }

  const checkReasons: string[] = [];
  if (isPc) {
    if (dupAsset) checkReasons.push('자산번호가 겹쳐 어느 줄인지 몰라요 — 🔢 자산번호 바꾸기로 먼저 정리해 주세요');
    if (serial.blocksStock) checkReasons.push('시리얼이 IT재고와 달라요');
    // IT재고 시리얼 칸만 비어 있는 기기(원문엔 쓸 만한 번호가 있음) — 막지는 않지만 사람이 채워 줘야 함.
    // 2026-12-18 사용자 신고 "재고에 시리얼이 없었는데 … 사양만 반영됬어" — 전에는 어느 목록에도 안 떠서 채울 길이 없었음.
    // 판매·폐기는 뺌(채울 까닭이 없음). `확인 필요` 숫자가 그만큼 늘어나는 것은 정상.
    if (serial.state === 'stock_empty' && st !== '판매' && st !== '폐기') checkReasons.push('IT재고 시리얼 칸이 비어 있어요');
    // 2026-12-19 W-C — 'close'(한쪽 번호가 다른 쪽을 품음)는 blocksStock=false 라 어느 목록에도 안 떴는데,
    // buildSerialFix 는 close 에도 'IT재고 시리얼 고치기' 체크를 띄웁니다(기본 꺼짐) = 할 일이 있는데 닿을 길이 없던 자리.
    // 판정·막이는 한 글자도 안 바꿈 — '확인 필요' 에 한 줄만 더합니다.
    if (serial.state === 'close' && st !== '판매' && st !== '폐기') checkReasons.push('시리얼이 거의 같아요(한쪽이 더 길어요) — 확인해 주세요');
    if (placeCheck.reason === 'reshipped') checkReasons.push(`오버홀 뒤 출고 기록(${shortDate(reshipped, today)})이 있어요`);
    if (stockSide && (verdict.state === 'no_date' || verdict.state === 'bad_date')) checkReasons.push(verdict.text);
  }
  return {
    serial,
    assetId,
    base,
    verdict,
    reshipped,
    placeCheck,
    specDiffers,
    specToStockDefault,
    dupAsset,
    lists: {
      // 겹친 번호는 넣기(위치·사양)를 잠그고 '확인 필요' 에만 남깁니다 — 서버 placeOverhaulDevices 도 따로 거절합니다
      place: placeCheck.place && !dupAsset,
      // 2026-12-18 2차 — `&& !serial.blocksStock` 를 **뗐습니다**(D17). 시리얼이 달라도 목록에 보이고,
      // 넣는 것은 화면 확인 창 + 서버 apply.ts 가 막습니다(막이를 뚫어야 씀). 그래서 `사양 다름` 숫자가 늘어납니다(D14).
      specDiff: specDiffers && !dupAsset,
      check: checkReasons.length > 0,
      waiting: placeCheck.reason === 'waiting',
      rentedLater: isPc && st === '임대중' && verdict.state === 'done',
    },
    checkReasons,
  };
}
