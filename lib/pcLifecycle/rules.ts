/**
 * PC 세대·교체 검토 — 기기 줄 만들기(순수, 서버 load.ts 가 부름). 시트·DB·works 를 읽지 않음 — 입력은 load.ts 가 이미 읽은 값.
 * 실행 import = cpuGen·gens·judge(날짜·비고 토막)·config(자산번호 열쇠)·filters(재고 상태 목록) — 전부 순수 파일.
 * 설계 docs/tasks/2026-12-15-pc-generation-lifecycle.md §4-1(자산번호) · §4-4(상태) · §4-5(사용 기간 — 사용자 답 Q1) · 팀장 결정(납품일 칸 null).
 *
 * - 상태 = Asset.status(parseLocationStatus_ 결과) + INTERNAL_STOCK_STATUSES — 규칙 사본을 만들지 않음.
 * - 회수 뒤 대기 = 재고인데 비고 **마지막** 날짜 토막(judge.historySegments)이 '…회수'.
 * - 시작일 = ① 구매일(입고 대장 구매입고 입고완료일 — 같은 번호 여러 줄이면 확인 필요) ② 없으면 처음 나간 날(임대리스트 그 번호 줄들의 납품/교체일 중 가장 이른 날, 칸 이름이 정해졌을 때만)
 *   ③ 둘 다 있고 처음 나간 날 < 구매일 → '날짜 안 맞음' ④ 둘 다 없음 → '날짜 없음'. 비고 날짜·자산 이력·발매일·계약일은 안 씀.
 * - 자산번호: overhaulAssetKey(NFKC·띄어쓰기 없앰·대문자). 한 칸에 번호 여러 개(쉼표·빗금·띄어쓰기)면 잇지 않고 확인 필요(나누지 않음).
 * - PcRow 는 칸 이름을 적어 옮겨 담음(Asset 펼치기 금지).
 */
import { overhaulAssetKey } from '@/lib/overhaulSpec/config';
import { historySegments } from '@/lib/overhaulSpec/judge';
import { INTERNAL_STOCK_STATUSES } from '@/lib/filters';
import type { Asset } from '@/lib/types';
import { readPcGen } from './cpuGen';
import type { AgeBucket, CheckCode, DeliveryState, PcCategory, PcCheck, PcRow, RentalSource, StartSource, StatusGroup } from './types';

/** 임대리스트 한 줄(서버 안에서만 — 브라우저로 안 감) */
export type RentalLine = { key: string; renting: boolean; name: string; delivery: string };

/** 입고 대장 구매입고 입고완료 — 번호마다 줄 수와 그 줄들의 한국 날짜(완료 시각 없는 줄은 날짜 빠짐) */
export type PurchaseInfo = { count: number; dates: string[] };

export type BuildInput = {
  assets: readonly Asset[];
  rental: { source: RentalSource; /** 임대종료 줄까지 읽었는지(납품일 칸을 쓸 때만) */ full: boolean; lines: readonly RentalLine[] };
  delivery: DeliveryState;
  /** null = 입고 대장을 못 읽음 */
  purchases: ReadonlyMap<string, PurchaseInfo> | null;
  today: string;
};

/** 이 화면이 보는 품목(= IT재고 탭 이름) — 읽기도 이 둘로 좁힙니다(load.ts) */
export const PC_CATEGORIES: readonly PcCategory[] = ['노트북', '데스크탑'];

export function isPcCategory(c: string): c is PcCategory {
  return (PC_CATEGORIES as readonly string[]).includes(c);
}

// ───────── 자산번호 ─────────

/** 번호 칸 → 토막(쉼표·빗금·가운뎃점·쌍반점·띄어쓰기로 나눔) */
function assetTokens(raw: string | null | undefined): string[] {
  return String(raw ?? '')
    .normalize('NFKC')
    .split(/[,/、;·]+|\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** 잇는 열쇠 — 번호가 하나일 때만(빈 칸·여러 개면 '') */
export function singleAssetKey(raw: string | null | undefined): string {
  const tokens = assetTokens(raw);
  return tokens.length === 1 ? overhaulAssetKey(tokens[0]) : '';
}

/** 번호 칸에 번호가 여러 개인지 */
export function hasManyAssetIds(raw: string | null | undefined): boolean {
  return assetTokens(raw).length > 1;
}

// ───────── 상태 ─────────

export function statusGroupOf(status: string): StatusGroup {
  if (status === '임대중') return 'rented';
  if (INTERNAL_STOCK_STATUSES.includes(status)) return 'stock';
  if (status === '수리중') return 'repair';
  if (status === '판매' || status === '폐기') return 'gone';
  return 'other';
}

/** 비고 마지막 날짜 토막이 '…회수'인지 */
export function lastSegmentIsRecovery(history: string): boolean {
  const segs = historySegments(history);
  return segs.length > 0 && segs[segs.length - 1].recovery;
}

/** 임대리스트 임대여부가 임대중인지(임대 중 띄어쓰기 허용, '임대종료' 아님) */
export function isRentingStatus(status: string): boolean {
  return /임대\s*중/.test(status ?? '');
}

// ───────── 날짜 ─────────

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function validYmd(y: number, m: number, d: number): boolean {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** works 날짜 칸 글자 → 'YYYY-MM-DD'("2024. 12. 16"·"2024-12-16"·"2024/12/16"·"2024-12-16T…"). 날짜꼴 아니면 '' */
export function ymdFromText(v: unknown): string {
  const s = String(v ?? '').trim();
  const m = /^(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/.exec(s);
  if (!m) return '';
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  return validYmd(y, mo, d) ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
}

/** 시작일 ~ 기준일 꽉 찬 개월 수(시작일이 뒤면 음수) */
export function monthsBetween(start: string, today: string): number {
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return (ty - sy) * 12 + (tm - sm) - (td < sd ? 1 : 0);
}

export function ageBucketOf(months: number | null): AgeBucket {
  if (months === null || months < 0) return 'none';
  if (months < 12) return 'lt1';
  if (months < 24) return 'y1';
  if (months < 36) return 'y2';
  if (months < 48) return 'y3';
  if (months < 60) return 'y4';
  return 'y5';
}

function dateNoneText(delivery: DeliveryState, purchasesOk: boolean, hasRentalLines: boolean): string {
  const buy = purchasesOk ? '' : ' · 입고 대장(구매일)도 못 읽었어요';
  if (delivery === 'off') return `날짜 없음 — 임대리스트 납품일 칸 확인 전${buy}`;
  if (delivery === 'missing') return `날짜 없음 — 정해 둔 임대리스트 납품일 칸이 works 에 없어요${buy}`;
  if (delivery === 'unavailable') return `날짜 없음 — 임대리스트(works)를 못 읽어 처음 나간 날을 몰라요${buy}`;
  return hasRentalLines ? `날짜 없음 — 구매일이 없고 임대리스트 납품일도 비어 있어요${buy}` : `날짜 없음 — 구매일이 없고 임대리스트에 이 번호가 없어요${buy}`;
}

type StartResult = { startDate: string; startSource: StartSource; checks: PcCheck[] };

/** 시작일 고르기(위 머리 주석 ①~④) */
export function startDateOf(input: {
  purchase: PurchaseInfo | undefined;
  purchasesOk: boolean;
  deliveryDates: readonly string[];
  delivery: DeliveryState;
  hasRentalLines: boolean;
  today: string;
}): StartResult {
  const p = input.purchase;
  if (p && p.count > 1) {
    return { startDate: '', startSource: '', checks: [{ code: 'date_multi', text: `입고 대장에 같은 번호 구매입고가 ${p.count}줄 — 구매일을 하나로 못 정해요` }] };
  }
  const purchase = p && p.count === 1 && YMD_RE.test(p.dates[0] ?? '') ? p.dates[0] : '';
  let firstOut = '';
  if (input.delivery === 'ok') {
    for (const d of input.deliveryDates) if (YMD_RE.test(d) && (!firstOut || d < firstOut)) firstOut = d;
  }
  if (purchase && firstOut && firstOut < purchase) {
    return {
      startDate: '',
      startSource: '',
      checks: [{ code: 'date_conflict', text: `처음 나간 날(${firstOut})이 구매일(${purchase})보다 앞서요 — 날짜 안 맞음` }],
    };
  }
  const startDate = purchase || firstOut;
  const startSource: StartSource = purchase ? 'purchase' : firstOut ? 'delivery' : '';
  if (!startDate) {
    return { startDate: '', startSource: '', checks: [{ code: 'date_none', text: dateNoneText(input.delivery, input.purchasesOk, input.hasRentalLines) }] };
  }
  if (startDate > input.today) {
    return { startDate: '', startSource: '', checks: [{ code: 'date_future', text: `시작일(${startDate})이 오늘보다 뒤예요` }] };
  }
  return { startDate, startSource, checks: [] };
}

// ───────── 기기 줄 ─────────

function clientNameOf(names: readonly string[]): string {
  const uniq = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  if (uniq.length === 0) return '';
  const first = uniq[0].slice(0, 60);
  return uniq.length === 1 ? first : `${first} 외 ${uniq.length - 1}곳`;
}

function rentalChecks(group: StatusGroup, lines: readonly RentalLine[], full: boolean): PcCheck[] {
  const active = lines.filter((l) => l.renting).length;
  if (group === 'rented') {
    if (active === 0) {
      if (full && lines.length === 0) return [{ code: 'not_in_rental', text: 'IT재고는 임대중인데 임대리스트에 이 자산번호가 없어요' }];
      return [{ code: 'status_mismatch', text: 'IT재고는 임대중인데 임대리스트에 이 번호의 임대중 줄이 없어요' }];
    }
    if (active >= 2) return [{ code: 'status_mismatch', text: `임대리스트에 이 번호의 임대중 줄이 ${active}개예요` }];
    return [];
  }
  if (group === 'stock' && active > 0) return [{ code: 'status_mismatch', text: 'IT재고는 재고인데 임대리스트는 임대중이에요' }];
  return [];
}

/** IT재고(노트북·데스크탑) → 기기 줄. 판매·폐기도 넣음(화면이 칩으로 거름) */
export function buildPcRows(input: BuildInput): PcRow[] {
  const pcs = input.assets.filter((a) => isPcCategory(a.category));

  // IT재고 안 같은 번호 수
  const keyCount = new Map<string, number>();
  for (const a of pcs) {
    const k = singleAssetKey(a.assetId);
    if (k) keyCount.set(k, (keyCount.get(k) ?? 0) + 1);
  }
  // 임대리스트 줄 — 열쇠별
  const linesByKey = new Map<string, RentalLine[]>();
  for (const l of input.rental.lines) {
    if (!l.key) continue;
    const arr = linesByKey.get(l.key);
    if (arr) arr.push(l);
    else linesByKey.set(l.key, [l]);
  }
  const rentalOk = input.rental.source !== 'none';
  const purchasesOk = input.purchases !== null;

  const rows: PcRow[] = [];
  for (const a of pcs) {
    const category = a.category as PcCategory;
    const statusGroup = statusGroupOf(a.status);
    const checks: PcCheck[] = [];
    const gen = readPcGen(a.specLabel, a.cpu);
    if (gen.key === null) checks.push({ code: gen.code, text: gen.reason });

    const key = singleAssetKey(a.assetId);
    let startDate = '';
    let startSource: StartSource = '';
    let clientName = '';
    if (!key) {
      checks.push({ code: 'asset_multi', text: hasManyAssetIds(a.assetId) ? '자산번호 칸에 번호가 여러 개예요 — 잇지 않았어요' : '자산번호를 못 읽었어요' });
    } else {
      const dup = keyCount.get(key) ?? 0;
      if (dup > 1) checks.push({ code: 'asset_dup', text: `IT재고에 같은 자산번호가 ${dup}줄 있어요` });
      const lines = linesByKey.get(key) ?? [];
      const start = startDateOf({
        purchase: input.purchases?.get(key),
        purchasesOk,
        deliveryDates: lines.map((l) => l.delivery),
        delivery: input.delivery,
        hasRentalLines: lines.length > 0,
        today: input.today,
      });
      startDate = start.startDate;
      startSource = start.startSource;
      checks.push(...start.checks);
      if (rentalOk && statusGroup !== 'gone') checks.push(...rentalChecks(statusGroup, lines, input.rental.full));
      clientName = clientNameOf(lines.filter((l) => l.renting).map((l) => l.name));
    }

    const ageMonths = startDate ? monthsBetween(startDate, input.today) : null;
    // 칸 이름을 적어 옮겨 담음(펼치기 금지)
    rows.push({
      assetId: a.assetId,
      category,
      brand: a.brand,
      model: a.model,
      genKey: gen.key,
      status: a.status,
      statusGroup,
      recovered: statusGroup === 'stock' && lastSegmentIsRecovery(a.history),
      startDate,
      startSource,
      ageMonths,
      ageBucket: ageBucketOf(ageMonths),
      checks,
      clientName,
    });
  }
  return rows;
}

/** 확인 필요 code 목록(로그·점검용 숫자) */
export function countChecks(rows: readonly PcRow[]): Partial<Record<CheckCode, number>> {
  const out: Partial<Record<CheckCode, number>> = {};
  for (const r of rows) for (const c of r.checks) out[c.code] = (out[c.code] ?? 0) + 1;
  return out;
}
