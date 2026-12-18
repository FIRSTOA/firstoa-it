import 'server-only';

/**
 * 🔎 찾기 비교 — 반출 보고·외부AS 의 임대리스트 찾기(lib/withdrawal/rentalLookup.ts)를
 * 옛 길(ERP DB 열쇠)과 새 길(ERP 읽기 전용 창구)로 **같은 입력**에 돌려 찾은 기록이 같은지 셈.
 * 설계 docs/tasks/2026-12-17-works-open-api.md §7 2단계("같은 자산번호·S/N 으로 두 길 결과가 같음").
 *
 *  - 본보기 = 우리 사본(it_rental_list)에서 최근 100줄 + 아무 데나 100줄 두 번 → 자산번호·S/N·순번·번호를 골라 씀.
 *    S/N 은 적힌 그대로 + 하이픈·띄어쓰기를 뺀 꼴(사람이 붙여 적은 경우) 둘 다. 없는 번호·S/N 도 두 개씩(둘 다 '없음'이어야 함).
 *  - **읽기만** — 우리 DB·구글시트·네이버·카톡·ERP 어디에도 안 씀. 사람이 [찾기 비교]를 누를 때만(폴링 0).
 *  - 결과는 숫자뿐(compareRows.ts LookupCompareResult) — 자산번호·S/N·거래처명·줄 번호는 화면에도 로그에도 없음.
 *  - 다 옮기면 이 파일·rentalLookup.ts 의 lookupReadersForCompare 를 같이 지움.
 */
import { RENTAL_TABLE, createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { LookupCompareOutcome, LookupCompareRow } from '@/lib/works/compareRows';
import { isWorksConfigured } from '@/lib/works/client';
import { WORKS_SOURCE } from '@/lib/works/config';
import { WorksOpenError, isWorksOpenConfigured } from '@/lib/works/openClient';
import { seqKey, singleSeq } from './confirmLines';
import { normalizeAssetId } from './matchRules';
import { lookupReadersForCompare, search, searchMany, type ManyItem, type Reader } from './rentalLookup';
import { serialKey } from './serialKey';
import type { RentalRecord } from './types';

const WINDOW = 100;
const ASSET_SAMPLES = 15;
const SERIAL_SAMPLES = 15;
const SERIAL_PLAIN_SAMPLES = 8;
const ID_SAMPLES = 20;
const SEQ_SAMPLES = 10;
/** 비교 전체 시간 — /rentals 화면 maxDuration 300초 안 */
const BUDGET_MS = 180_000;
/** 본보기 하나를 시작하려면 남아 있어야 하는 시간(새 길 S/N 찾기는 사본·번호 다시 읽기까지 몇 번 부를 수 있음) */
const MIN_LEFT_MS = 25_000;
const CONCURRENCY = 3;

let running = false;

type CopySample = { sheet_row: number; seq: string | null; asset_code: string | null; serial_number: string | null };

function shuffle<T>(list: readonly T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 사본에서 본보기 줄 — 최근 100줄 + 아무 데나 100줄 두 번(칸 넷만) */
async function readSamples(): Promise<CopySample[]> {
  const db = createAdminClient();
  const cols = 'sheet_row,seq,asset_code,serial_number';
  const { count, error: cErr } = await db.from(RENTAL_TABLE).select('sheet_row', { count: 'exact', head: true });
  if (cErr) throw Object.assign(new Error('사본 줄 수 못 읽음'), { code: cErr.code });
  const total = count ?? 0;
  const out: CopySample[] = [];
  const recent = await db.from(RENTAL_TABLE).select(cols).order('sheet_row', { ascending: false }).range(0, WINDOW - 1);
  if (recent.error) throw Object.assign(new Error('사본 못 읽음'), { code: recent.error.code });
  out.push(...((recent.data ?? []) as unknown as CopySample[]));
  for (let k = 0; k < 2 && total > WINDOW; k++) {
    const o = Math.floor(Math.random() * (total - WINDOW));
    const r = await db.from(RENTAL_TABLE).select(cols).order('sheet_row', { ascending: true }).range(o, o + WINDOW - 1);
    if (r.error) throw Object.assign(new Error('사본 못 읽음'), { code: r.error.code });
    out.push(...((r.data ?? []) as unknown as CopySample[]));
  }
  const seen = new Set<number>();
  return out.filter((r) => Number.isSafeInteger(r.sheet_row) && !seen.has(r.sheet_row) && (seen.add(r.sheet_row), true));
}

type Single = { kind: 'asset' | 'serial' | 'serial_plain' | 'none'; assetId: string; serialRaw: string; key: string };

function pickSingles(rows: readonly CopySample[]): Single[] {
  const assets = new Set<string>();
  const serials = new Set<string>();
  const plains = new Set<string>();
  for (const r of shuffle(rows)) {
    const a = normalizeAssetId(r.asset_code);
    if (/^[A-Z0-9._-]{1,30}$/.test(a) && assets.size < ASSET_SAMPLES) assets.add(a);
    const raw = String(r.serial_number ?? '').trim().slice(0, 120);
    const key = serialKey(raw);
    if (key.length >= 5) {
      if (serials.size < SERIAL_SAMPLES) serials.add(raw);
      // 적힌 S/N 에 하이픈·띄어쓰기·괄호 등이 있으면 — 사람이 붙여 적은 꼴(열쇠)로도 찾아 봄
      if (raw.toUpperCase() !== key && plains.size < SERIAL_PLAIN_SAMPLES) plains.add(key);
    }
  }
  const rnd = () => String(Math.floor(Math.random() * 900000) + 100000);
  const fakeSerial = `QXZQX${rnd()}`;
  return [
    ...[...assets].map((assetId): Single => ({ kind: 'asset', assetId, serialRaw: '', key: '' })),
    ...[...serials].map((serialRaw): Single => ({ kind: 'serial', assetId: '', serialRaw, key: serialKey(serialRaw) })),
    ...[...plains].map((key): Single => ({ kind: 'serial_plain', assetId: '', serialRaw: key, key })),
    { kind: 'none', assetId: `ZQXZ${rnd()}`, serialRaw: '', key: '' },
    { kind: 'none', assetId: '', serialRaw: fakeSerial, key: serialKey(fakeSerial) },
  ];
}

const blank = (kind: LookupCompareRow['kind']): LookupCompareRow => ({
  kind,
  tried: 0,
  same: 0,
  newMore: 0,
  oldMore: 0,
  differ: 0,
  valueDiff: 0,
  oldError: 0,
  newError: 0,
  newErrorCodes: [],
  oldMs: 0,
  newMs: 0,
});

const codeOf = (e: unknown) => (e instanceof WorksOpenError ? e.code : 'other');

/** 기록 하나의 비교 모양(13칸 + 맞춘 방법·품목 판정) */
function projection(r: RentalRecord & { matchedBy?: string; category?: string }): string {
  return JSON.stringify([
    r.rentalRow,
    r.seq,
    r.vendor,
    r.site,
    r.region,
    r.status,
    r.contractDate,
    r.endDate,
    r.item,
    r.maker,
    r.model,
    r.assetCode,
    r.serial,
    r.matchedBy ?? '',
    r.category ?? '',
  ]);
}

/** 두 결과(기록 목록) 비교 → 줄 하나에 더함 */
function tally(
  row: LookupCompareRow,
  oldList: readonly (RentalRecord & { matchedBy?: string; category?: string })[],
  newList: readonly (RentalRecord & { matchedBy?: string; category?: string })[],
  oldTrunc = false,
  newTrunc = false,
): void {
  const A = new Map(oldList.map((r) => [r.rentalRow, projection(r)] as const));
  const B = new Map(newList.map((r) => [r.rentalRow, projection(r)] as const));
  const onlyA = [...A.keys()].filter((id) => !B.has(id)).length;
  const onlyB = [...B.keys()].filter((id) => !A.has(id)).length;
  if (oldTrunc !== newTrunc || (onlyA > 0 && onlyB > 0)) row.differ++;
  else if (onlyA > 0) row.oldMore++;
  else if (onlyB > 0) row.newMore++;
  else row.same++;
  if ([...A.entries()].some(([id, p]) => B.has(id) && B.get(id) !== p)) row.valueDiff++;
}

async function timed<T>(fn: () => Promise<T>): Promise<{ ok: true; v: T; ms: number } | { ok: false; code: string; ms: number }> {
  const t0 = Date.now();
  try {
    return { ok: true, v: await fn(), ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, code: codeOf(e), ms: Date.now() - t0 };
  }
}

function addCode(row: LookupCompareRow, code: string): void {
  if (!row.newErrorCodes.includes(code)) row.newErrorCodes.push(code);
}

export async function compareLookupPaths(): Promise<LookupCompareOutcome> {
  if (!isWorksConfigured()) return { ok: false, code: 'old_config', message: '옛 길 열쇠가 없어 견줄 수 없어요.' };
  if (!isWorksOpenConfigured()) return { ok: false, code: 'works_no_key', message: '새 창구 열쇠(WORKS_OPEN_API_TOKEN)가 없어요.' };
  if (!isSupabaseConfigured()) return { ok: false, code: 'no_db', message: '우리 DB 에 연결할 수 없어 본보기를 못 골라요.' };
  if (running) return { ok: false, code: 'busy', message: '다른 찾기 비교가 돌고 있어요 — 끝나면 다시 눌러 주세요.' };
  running = true;
  const t0 = Date.now();
  const deadline = t0 + BUDGET_MS;
  try {
    let samples: CopySample[];
    try {
      samples = await readSamples();
    } catch (e) {
      console.warn('[works-compare] lookup 본보기 못 읽음', (e as { code?: string } | null)?.code ?? 'unknown');
      return { ok: false, code: 'samples', message: '우리 사본에서 본보기를 못 읽었어요 — 잠시 뒤 다시 눌러 주세요.' };
    }
    const { old, open } = lookupReadersForCompare;
    const rows = new Map<LookupCompareRow['kind'], LookupCompareRow>();
    const rowOf = (k: LookupCompareRow['kind']) => rows.get(k) ?? (rows.set(k, blank(k)), rows.get(k)!);
    let skipped = 0;

    // 1) 하나씩 찾기(자산번호 · S/N · 붙여 적은 S/N · 없는 값)
    const singles = pickSingles(samples);
    for (const k of ['asset', 'serial', 'serial_plain', 'none'] as const) rowOf(k);
    for (let i = 0; i < singles.length; i += CONCURRENCY) {
      if (deadline - Date.now() < MIN_LEFT_MS) {
        skipped += singles.length - i;
        break;
      }
      await Promise.all(
        singles.slice(i, i + CONCURRENCY).map(async (s) => {
          const row = rowOf(s.kind);
          const run = (r: Reader) => timed(() => search(r, s.assetId, s.serialRaw, s.key));
          const a = await run(old);
          const b = await run(open);
          row.tried++;
          row.oldMs += a.ms;
          row.newMs += b.ms;
          if (!a.ok) row.oldError++;
          if (!b.ok) {
            row.newError++;
            addCode(row, b.code);
          }
          if (a.ok && b.ok) tally(row, a.v.hits, b.v.hits, a.v.truncated, b.v.truncated);
        }),
      );
    }

    // 2) 묶어 찾기(사진으로 기기 채우기와 같은 길) — 위 자산번호·S/N 본보기를 한 번에
    const many: ManyItem[] = singles
      .filter((s) => s.kind === 'asset' || s.kind === 'serial')
      .map((s) => ({ assetId: s.assetId, serialRaw: s.serialRaw, key: s.key }));
    const manyRow = rowOf('many');
    if (many.length && deadline - Date.now() >= MIN_LEFT_MS) {
      const a = await timed(() => searchMany(old, many));
      const b = await timed(() => searchMany(open, many));
      manyRow.oldMs += a.ms;
      manyRow.newMs += b.ms;
      manyRow.tried = many.length;
      if (!a.ok) manyRow.oldError = many.length;
      if (!b.ok) {
        manyRow.newError = many.length;
        addCode(manyRow, b.code);
      }
      if (a.ok && b.ok) many.forEach((_, j) => tally(manyRow, a.v[j].hits, b.v[j].hits, a.v[j].truncated, b.v[j].truncated));
    } else if (many.length) skipped += many.length;

    // 3) 번호로 다시 읽기(보낼 때 다시 확인과 같은 길)
    const ids = shuffle(samples.map((r) => r.sheet_row)).slice(0, ID_SAMPLES);
    const idRow = rowOf('ids');
    if (ids.length && deadline - Date.now() >= MIN_LEFT_MS) {
      const a = await timed(() => old.byIds(ids));
      const b = await timed(() => open.byIds(ids));
      idRow.oldMs += a.ms;
      idRow.newMs += b.ms;
      idRow.tried = ids.length;
      if (!a.ok) idRow.oldError = ids.length;
      if (!b.ok) {
        idRow.newError = ids.length;
        addCode(idRow, b.code);
      }
      if (a.ok && b.ok) {
        const A = new Map(a.v.map((r) => [r.rentalRow, r] as const));
        const B = new Map(b.v.map((r) => [r.rentalRow, r] as const));
        for (const id of ids) tally(idRow, A.has(id) ? [A.get(id)!] : [], B.has(id) ? [B.get(id)!] : []);
      }
    } else if (ids.length) skipped += ids.length;

    // 4) 순번으로 읽기(확인서 줄 기기 — 보낼 때)
    const seqRaw = [...new Set(shuffle(samples.map((r) => String(r.seq ?? '').trim()).filter((s) => seqKey(s))))].slice(0, SEQ_SAMPLES);
    const seqRow = rowOf('seq');
    if (seqRaw.length && deadline - Date.now() >= MIN_LEFT_MS) {
      const variants = [...new Set([...seqRaw.map((s) => singleSeq(s)).filter(Boolean), ...seqRaw.map(seqKey)])];
      const a = await timed(() => old.bySeqs(variants, 1000));
      const b = await timed(() => open.bySeqs(variants, 1000));
      seqRow.oldMs += a.ms;
      seqRow.newMs += b.ms;
      const keys = [...new Set(seqRaw.map(seqKey))];
      seqRow.tried = keys.length;
      if (!a.ok) seqRow.oldError = keys.length;
      if (!b.ok) {
        seqRow.newError = keys.length;
        addCode(seqRow, b.code);
      }
      if (a.ok && b.ok) for (const k of keys) tally(seqRow, a.v.filter((r) => seqKey(r.seq) === k), b.v.filter((r) => seqKey(r.seq) === k));
    } else if (seqRaw.length) skipped += seqRaw.length;

    const ms = Date.now() - t0;
    const out = [...rows.values()];
    const bad = out.reduce((n, r) => n + r.oldMore + r.differ + r.valueDiff + r.newError, 0);
    console.info(`[works-compare] lookup code=ok samples=${samples.length} tried=${out.reduce((n, r) => n + r.tried, 0)} bad=${bad} ms=${ms}`);
    return {
      ok: true,
      result: { at: new Date().toISOString(), ms, live: WORKS_SOURCE.lookup, sampled: samples.length, rows: out, skipped },
    };
  } finally {
    running = false;
  }
}
