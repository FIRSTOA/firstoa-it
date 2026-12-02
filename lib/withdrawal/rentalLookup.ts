import 'server-only';

/**
 * 반출 보고 — 임대리스트 찾기(설계 W4·W5·§5-2)와 보낼 때 다시 읽기(W7·§5-3 3번).
 * 원본 = firstoa-works assets 실시간(읽기만) → 못 읽으면 it_rental_list 사본(읽기만, 사본 기준 띠) → 둘 다 못 읽으면 오류.
 * **이 파일은 읽기만 한다** — works·사본에 쓰는 코드 없음.
 * 키맨 이름·전화(works contact_person·contact_phone, 사본 manager·phone)는 **읽지도 않음**(W30).
 * 오류 문구·로그엔 HTTP 상태·코드만(값 없음).
 */
import { rentalItemToCategory } from '@/lib/rentals/spec';
import { RENTAL_TABLE, createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { fetchWorksAssetsWhere, isWorksConfigured } from '@/lib/works/client';
import { SERIAL_KEY_MIN_LENGTH, WITHDRAWAL_LOOKUP_MANY_MAX } from './config';
import { seqKey, singleSeq } from './confirmLines';
import { isWithdrawalCategory, matchedByOf, normalizeAssetId, sameAssetId, sortCandidates } from './matchRules';
import { sameSerialKey, serialKey, serialLikePatterns } from './serialKey';
import type { RentalCandidate, RentalLookupManyResult, RentalLookupResult, RentalRecord, RentalSource, WithdrawalCategory } from './types';

/** works assets 에서 읽는 칸 — manager 칸은 이름과 달리 담당지역 값(수도권A 등). contact_person·contact_phone 은 안 읽음 */
const WORKS_COLS =
  'id,classification_number,name,sales_location,manager,asset_code,model_name,manufacturer,device_sn,item_category,rental_status,contract_date,end_date';
/** 사본에서 읽는 칸 — manager(키맨 이름+연락처 원문)·phone 은 안 읽음 */
const COPY_COLS =
  'sheet_row,seq,vendor_name,site_name,region,asset_code,model_name,manufacturer,serial_number,item,status,contract_date,end_date';

const ASSET_LIMIT = 50;
const SERIAL_TIGHT_LIMIT = 50;
const SERIAL_LOOSE_LIMIT = 200;
const MAX_CANDIDATES = 20;

type WorksRow = {
  id: number;
  classification_number: string | number | null;
  name: string | null;
  sales_location: string | null;
  manager: string | null;
  asset_code: string | null;
  model_name: string | null;
  manufacturer: string | null;
  device_sn: string | null;
  item_category: string | null;
  rental_status: string | null;
  contract_date: string | null;
  end_date: string | null;
};

type CopyRow = {
  sheet_row: number;
  seq: string | null;
  vendor_name: string | null;
  site_name: string | null;
  region: string | null;
  asset_code: string | null;
  model_name: string | null;
  manufacturer: string | null;
  serial_number: string | null;
  item: string | null;
  status: string | null;
  contract_date: string | null;
  end_date: string | null;
};

const str = (v: string | number | null | undefined) => String(v ?? '').trim();

/** "2024. 12. 16" / "2024-12-16" / "2024-12-16T..." → "2024-12-16" (못 읽으면 원문) — worksSync 와 같은 규칙 */
function normalizeDate(v: string | null | undefined): string {
  const s = str(v);
  const m = s.match(/^(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : s;
}

function fromWorks(r: WorksRow): RentalRecord {
  return {
    rentalRow: r.id,
    seq: str(r.classification_number),
    vendor: str(r.name),
    site: str(r.sales_location),
    region: str(r.manager),
    status: str(r.rental_status),
    contractDate: normalizeDate(r.contract_date),
    endDate: normalizeDate(r.end_date),
    item: str(r.item_category),
    maker: str(r.manufacturer),
    model: str(r.model_name),
    assetCode: str(r.asset_code),
    serial: str(r.device_sn),
  };
}

function fromCopy(r: CopyRow): RentalRecord {
  return {
    rentalRow: r.sheet_row,
    seq: str(r.seq),
    vendor: str(r.vendor_name),
    site: str(r.site_name),
    region: str(r.region),
    status: str(r.status),
    contractDate: normalizeDate(r.contract_date),
    endDate: normalizeDate(r.end_date),
    item: str(r.item),
    maker: str(r.manufacturer),
    model: str(r.model_name),
    assetCode: str(r.asset_code),
    serial: str(r.serial_number),
  };
}

export type Reader = {
  source: RentalSource;
  byAssetCode(code: string, limit: number): Promise<RentalRecord[]>;
  bySerialLike(pattern: string, limit: number): Promise<RentalRecord[]>;
  byIds(ids: number[]): Promise<RentalRecord[]>;
  /** 순번(숫자 토막) 같음 — 2026-12-01 P13 확인서 줄 기기 */
  bySeqs(seqs: string[], limit: number): Promise<RentalRecord[]>;
  /** 자산번호 여러 개 한 번에(대소문자 무시 같음 — 값은 ^[A-Z0-9._-]{1,30}$ 꼴만) — 사진 묶어 찾기(2026-12-02 L12) */
  byAssetCodes(codes: string[], limit: number): Promise<RentalRecord[]>;
  /** S/N ILIKE 패턴 여러 개 한 번에(패턴은 serialLikePatterns 결과 꼴만) */
  bySerialLikes(patterns: string[], limit: number): Promise<RentalRecord[]>;
};

const worksReader: Reader = {
  source: 'works',
  async byAssetCode(code, limit) {
    return (await fetchWorksAssetsWhere<WorksRow>({ assetCodeIlike: code }, WORKS_COLS, { limit })).map(fromWorks);
  },
  async bySerialLike(pattern, limit) {
    return (await fetchWorksAssetsWhere<WorksRow>({ serialIlike: pattern }, WORKS_COLS, { limit })).map(fromWorks);
  },
  async byIds(ids) {
    return (await fetchWorksAssetsWhere<WorksRow>({ ids }, WORKS_COLS, { limit: ids.length })).map(fromWorks);
  },
  async bySeqs(seqs, limit) {
    return (await fetchWorksAssetsWhere<WorksRow>({ seqs }, WORKS_COLS, { limit })).map(fromWorks);
  },
  async byAssetCodes(codes, limit) {
    return (await fetchWorksAssetsWhere<WorksRow>({ assetCodesAnyIlike: codes }, WORKS_COLS, { limit })).map(fromWorks);
  },
  async bySerialLikes(patterns, limit) {
    return (await fetchWorksAssetsWhere<WorksRow>({ serialsAnyIlike: patterns }, WORKS_COLS, { limit })).map(fromWorks);
  },
};

/** Supabase 오류 → code 만 담은 Error(행 값이 든 details·message 를 버림) */
function codeError(err: { code?: string } | null | undefined): Error {
  return Object.assign(new Error(`사본 읽기 실패(${err?.code ?? 'unknown'})`), { code: err?.code });
}

const copyReader: Reader = {
  source: 'rental_copy',
  async byAssetCode(code, limit) {
    const { data, error } = await createAdminClient()
      .from(RENTAL_TABLE)
      .select(COPY_COLS)
      .ilike('asset_code', code)
      .order('sheet_row', { ascending: false })
      .limit(limit);
    if (error) throw codeError(error);
    return ((data ?? []) as unknown as CopyRow[]).map(fromCopy);
  },
  async bySerialLike(pattern, limit) {
    const { data, error } = await createAdminClient()
      .from(RENTAL_TABLE)
      .select(COPY_COLS)
      .ilike('serial_number', pattern)
      .order('sheet_row', { ascending: false })
      .limit(limit);
    if (error) throw codeError(error);
    return ((data ?? []) as unknown as CopyRow[]).map(fromCopy);
  },
  async byIds(ids) {
    const { data, error } = await createAdminClient().from(RENTAL_TABLE).select(COPY_COLS).in('sheet_row', ids).limit(ids.length);
    if (error) throw codeError(error);
    return ((data ?? []) as unknown as CopyRow[]).map(fromCopy);
  },
  async bySeqs(seqs, limit) {
    const { data, error } = await createAdminClient()
      .from(RENTAL_TABLE)
      .select(COPY_COLS)
      .in('seq', seqs)
      .order('sheet_row', { ascending: false })
      .limit(limit);
    if (error) throw codeError(error);
    return ((data ?? []) as unknown as CopyRow[]).map(fromCopy);
  },
  async byAssetCodes(codes, limit) {
    if (!codes.every((c) => /^[A-Z0-9._-]{1,30}$/.test(c))) throw new Error('자산번호 값이 이상해요');
    const { data, error } = await createAdminClient()
      .from(RENTAL_TABLE)
      .select(COPY_COLS)
      .or(codes.map((c) => `asset_code.ilike."${c}"`).join(','))
      .order('sheet_row', { ascending: false })
      .limit(limit);
    if (error) throw codeError(error);
    return ((data ?? []) as unknown as CopyRow[]).map(fromCopy);
  },
  async bySerialLikes(patterns, limit) {
    if (!patterns.every((p) => /^%[A-Z0-9_%]{3,200}$/.test(p) && p.endsWith('%'))) throw new Error('S/N 패턴이 이상해요');
    const { data, error } = await createAdminClient()
      .from(RENTAL_TABLE)
      .select(COPY_COLS)
      .or(patterns.map((p) => `serial_number.ilike."${p}"`).join(','))
      .order('sheet_row', { ascending: false })
      .limit(limit);
    if (error) throw codeError(error);
    return ((data ?? []) as unknown as CopyRow[]).map(fromCopy);
  },
};

/** works 를 못 읽은 이유(쉬운 말 — 값 없음) */
function worksFailReason(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError' || /timeout|aborted/i.test(raw))) return '시간 초과(8초)';
  const status = raw.match(/:\s*(\d{3})\b/);
  if (status) return `HTTP ${status[1]}`;
  if (/환경변수|설정/.test(raw)) return '접속 설정 없음';
  return '연결 실패';
}

function copyWarning(worksReason: string): string {
  return `firstoa-works 를 못 읽어서(${worksReason}) 임대리스트 사본 기준이에요 — 사본은 임대리스트 "대조→반영" 때만 바뀌어 늦을 수 있어요.`;
}

/** 품목 판정(W3) — rentalItemToCategory 가 데스크탑·노트북·모니터일 때만 고를 수 있음 */
export function withCategory(rec: RentalRecord): RentalRecord & { category: WithdrawalCategory | ''; selectable: boolean } {
  const c = rentalItemToCategory(rec.item, rec.model);
  const category = isWithdrawalCategory(c) ? c : '';
  return { ...rec, category, selectable: category !== '' };
}

export type SearchOut = { hits: RentalCandidate[]; truncated: boolean };

export async function search(reader: Reader, assetId: string, serialRaw: string, key: string): Promise<SearchOut> {
  if (assetId) {
    const rows = await reader.byAssetCode(assetId, ASSET_LIMIT);
    const hits = rows.filter((r) => sameAssetId(r.assetCode, assetId)).map((r) => ({ ...withCategory(r), matchedBy: 'assetId' as const }));
    if (hits.length) return { hits, truncated: false };
  }
  if (key.length >= SERIAL_KEY_MIN_LENGTH) {
    const pats = serialLikePatterns(key);
    if (!pats) return { hits: [], truncated: false };
    const pick = (rows: RentalRecord[]): RentalCandidate[] =>
      rows
        .filter((r) => sameSerialKey(r.serial, key))
        .map((r) => ({ ...withCategory(r), matchedBy: matchedByOf({ serial: serialRaw }, r) ?? 'serialKey' }));
    const tight = pick(await reader.bySerialLike(pats.tight, SERIAL_TIGHT_LIMIT));
    if (tight.length) return { hits: tight, truncated: false };
    const looseRows = await reader.bySerialLike(pats.loose, SERIAL_LOOSE_LIMIT);
    const loose = pick(looseRows);
    if (loose.length) return { hits: loose, truncated: false };
    return { hits: [], truncated: looseRows.length >= SERIAL_LOOSE_LIMIT };
  }
  return { hits: [], truncated: false };
}

type PreparedInput =
  | { ok: false; result: Extract<RentalLookupResult, { state: 'input' }> }
  | { ok: true; assetId: string; serialRaw: string; key: string; note?: string };

/** 입력 정리·판정 — 단건(lookupRental)과 묶음(lookupRentalMany)이 같은 문구·같은 판정을 쓰도록 한 곳 */
function prepareInput(input: { assetId?: unknown; serial?: unknown }): PreparedInput {
  const assetRaw = normalizeAssetId(typeof input.assetId === 'string' ? input.assetId.slice(0, 60) : '');
  const serialRaw = (typeof input.serial === 'string' ? input.serial : '').trim().slice(0, 120);
  const assetId = /^[A-Z0-9._-]{1,30}$/.test(assetRaw) ? assetRaw : '';
  const key = serialKey(serialRaw);
  const serialUsable = key.length >= SERIAL_KEY_MIN_LENGTH;

  if (!assetId && !serialUsable) {
    if (assetRaw && !assetId) return { ok: false, result: { state: 'input', message: '자산번호는 영문·숫자로 적어 주세요(30자까지).' } };
    if (serialRaw) return { ok: false, result: { state: 'input', message: `S/N 을 더 적어 주세요(영문·숫자 ${SERIAL_KEY_MIN_LENGTH}글자 이상이어야 찾아요).` } };
    return { ok: false, result: { state: 'input', message: '자산번호나 S/N 을 적어 주세요.' } };
  }
  const note = serialRaw && !serialUsable ? `S/N 은 영문·숫자 ${SERIAL_KEY_MIN_LENGTH}글자 이상이어야 찾아요 — 자산번호로만 찾았어요.` : undefined;
  return { ok: true, assetId, serialRaw, key, ...(note ? { note } : {}) };
}

/**
 * 임대리스트 찾기 — 자산번호(대소문자 무시, 같음) → S/N 같음 → S/N 표기 차이 무시(serialKey). 여러 건이면 임대중 먼저 → 계약일 최근.
 * works 를 못 읽으면 사본에서 같은 순서(warning). 둘 다 못 읽으면 state 'error'(none 아님).
 */
export async function lookupRental(input: { assetId?: unknown; serial?: unknown }): Promise<RentalLookupResult> {
  const prep = prepareInput(input);
  if (!prep.ok) return prep.result;
  const { assetId, serialRaw, key, note } = prep;

  let out: SearchOut;
  let source: RentalSource = 'works';
  let warning: string | undefined;
  try {
    if (!isWorksConfigured()) throw new Error('works 접속 설정 없음');
    out = await search(worksReader, assetId, serialRaw, key);
  } catch (worksErr) {
    const reason = worksFailReason(worksErr);
    console.warn('[withdrawal] 임대리스트 찾기 — works 못 읽음, 사본으로', reason);
    if (!isSupabaseConfigured()) return { state: 'error', error: `임대리스트를 못 읽었어요(works ${reason}) — 잠시 뒤 다시 찾아 주세요.` };
    try {
      out = await search(copyReader, assetId, serialRaw, key);
      source = 'rental_copy';
      warning = copyWarning(reason);
    } catch (copyErr) {
      console.warn('[withdrawal] 임대리스트 찾기 — 사본도 못 읽음', (copyErr as { code?: string } | null)?.code ?? 'unknown');
      return { state: 'error', error: `임대리스트를 못 읽었어요(works ${reason}, 사본도 실패) — 잠시 뒤 다시 찾아 주세요.` };
    }
  }

  return resultOf(out, source, warning, note);
}

const MSG_TRUNCATED = 'S/N 이 비슷한 기록이 너무 많아 끝까지 못 봤어요 — S/N 을 더 정확히(전부) 적어 주세요.';

/** 찾은 결과 → 응답(단건·묶음 공통) */
function resultOf(out: SearchOut, source: RentalSource, warning: string | undefined, note: string | undefined): RentalLookupResult {
  if (out.hits.length) {
    const candidates = sortCandidates(out.hits).slice(0, MAX_CANDIDATES);
    return { state: 'found', source, candidates, ...(warning ? { warning } : {}) };
  }
  if (out.truncated) return { state: 'error', error: MSG_TRUNCATED };
  return { state: 'none', source, ...(warning ? { warning } : {}), ...(note ? { note } : {}) };
}

// ── 묶어서 찾기(2026-12-02 사진으로 기기 채우기 L12·§5-3) — 단건 N 번과 같은 판정을 works 1~2번 + 못 찾은 칸만 loose 로 ──

/** 한 번에 받는 줄 상한 — 다 차면 끝까지 못 본 것이라 throw(일부만 쓰지 않음) */
const MANY_ROW_LIMIT = 1000;
const LOOSE_CONCURRENCY = 3;

export type ManyItem = { assetId: string; serialRaw: string; key: string };

/**
 * 묶음 찾기 한 판(시험 가능 — Reader 를 받음). items 와 같은 순서·길이의 SearchOut. 같은 (자산번호, S/N 원문)은 한 번만 찾고 나눠 줌.
 * 1) 자산번호 있는 칸: byAssetCodes 한 번 → 칸마다 sameAssetId   2) 못 찾았고 serialKey ≥ 5: tight 패턴 bySerialLikes 한 번 → sameSerialKey
 * 3) 그래도 못 찾은 칸: loose 는 칸마다(단건과 같음, 동시 3). Reader 가 throw 하면 그대로 throw(부르는 쪽이 사본으로 처음부터).
 */
export async function searchMany(reader: Reader, items: readonly ManyItem[]): Promise<SearchOut[]> {
  const uniq = new Map<string, ManyItem>();
  for (const it of items) uniq.set(`${it.assetId}|${it.serialRaw}`, it);
  const outs = new Map<string, SearchOut>();
  const todo = [...uniq.entries()];

  // 1) 자산번호
  const codes = [...new Set(todo.map(([, it]) => it.assetId).filter(Boolean))];
  if (codes.length) {
    const rows = await reader.byAssetCodes(codes, MANY_ROW_LIMIT);
    if (rows.length >= MANY_ROW_LIMIT) throw new Error('자산번호 기록이 너무 많아 끝까지 못 읽었어요');
    for (const [k, it] of todo) {
      if (!it.assetId) continue;
      const hits = rows.filter((r) => sameAssetId(r.assetCode, it.assetId)).map((r) => ({ ...withCategory(r), matchedBy: 'assetId' as const }));
      if (hits.length) outs.set(k, { hits, truncated: false });
    }
  }

  // 2) S/N tight
  const pickBySerial = (rows: RentalRecord[], it: ManyItem): RentalCandidate[] =>
    rows
      .filter((r) => sameSerialKey(r.serial, it.key))
      .map((r) => ({ ...withCategory(r), matchedBy: matchedByOf({ serial: it.serialRaw }, r) ?? 'serialKey' }));
  const needSerial = todo.filter(([k, it]) => !outs.has(k) && it.key.length >= SERIAL_KEY_MIN_LENGTH);
  const patsOf = new Map<string, { tight: string; loose: string } | null>();
  for (const [k, it] of needSerial) {
    const pats = serialLikePatterns(it.key);
    patsOf.set(k, pats);
    if (!pats) outs.set(k, { hits: [], truncated: false }); // 단건과 같음 — 패턴을 못 만들면 loose 도 안 함
  }
  const tightList = [...new Set([...patsOf.values()].filter((p): p is { tight: string; loose: string } => p !== null).map((p) => p.tight))];
  if (tightList.length) {
    const rows = await reader.bySerialLikes(tightList, MANY_ROW_LIMIT);
    if (rows.length >= MANY_ROW_LIMIT) throw new Error('S/N 기록이 너무 많아 끝까지 못 읽었어요');
    for (const [k, it] of needSerial) {
      if (outs.has(k)) continue;
      const hits = pickBySerial(rows, it);
      if (hits.length) outs.set(k, { hits, truncated: false });
    }
  }

  // 3) loose — 칸마다(단건 그대로, 동시 3)
  const loose = needSerial.filter(([k]) => !outs.has(k));
  for (let i = 0; i < loose.length; i += LOOSE_CONCURRENCY) {
    await Promise.all(
      loose.slice(i, i + LOOSE_CONCURRENCY).map(async ([k, it]) => {
        const pats = patsOf.get(k)!;
        const rows = await reader.bySerialLike(pats!.loose, SERIAL_LOOSE_LIMIT);
        const hits = pickBySerial(rows, it);
        outs.set(k, hits.length ? { hits, truncated: false } : { hits: [], truncated: rows.length >= SERIAL_LOOSE_LIMIT });
      }),
    );
  }
  for (const [k] of todo) if (!outs.has(k)) outs.set(k, { hits: [], truncated: false });

  return items.map((it) => outs.get(`${it.assetId}|${it.serialRaw}`)!);
}

/**
 * 임대리스트 묶어서 찾기 — items 마다 단건(lookupRental)과 같은 정리·판정, 결과 순서·길이 = items.
 * 1~50개(아니면 throw — 부르는 쪽이 먼저 막음). works 를 어디서든 못 읽으면 **묶음 전체**를 사본으로 처음부터(source·warning 이 섞이지 않게),
 * 둘 다 못 읽으면 {state:'error'}(none 아님). 후보가 단건보다 더 많을 수 있음(묶음은 1000줄까지 받아 단건의 50줄 한도에 안 걸림).
 */
export async function lookupRentalMany(items: readonly { assetId?: unknown; serial?: unknown }[]): Promise<RentalLookupManyResult> {
  if (items.length < 1 || items.length > WITHDRAWAL_LOOKUP_MANY_MAX) throw new Error(`묶어 찾기는 1~${WITHDRAWAL_LOOKUP_MANY_MAX}개까지예요`);
  const preps = items.map((it) => prepareInput(it ?? {}));
  const ready = preps.flatMap((p) => (p.ok ? [{ assetId: p.assetId, serialRaw: p.serialRaw, key: p.key }] : []));
  const build = (outs: SearchOut[], source: RentalSource, warning?: string): RentalLookupResult[] => {
    let j = 0;
    return preps.map((p) => (p.ok ? resultOf(outs[j++], source, warning, p.note) : p.result));
  };
  if (!ready.length) return { state: 'many', results: build([], 'works') };

  let outs: SearchOut[];
  let source: RentalSource = 'works';
  let warning: string | undefined;
  try {
    if (!isWorksConfigured()) throw new Error('works 접속 설정 없음');
    outs = await searchMany(worksReader, ready);
  } catch (worksErr) {
    const reason = worksFailReason(worksErr);
    console.warn('[withdrawal] 임대리스트 묶어 찾기 — works 못 읽음, 사본으로', reason);
    if (!isSupabaseConfigured()) return { state: 'error', error: `임대리스트를 못 읽었어요(works ${reason}) — 잠시 뒤 다시 찾아 주세요.` };
    try {
      outs = await searchMany(copyReader, ready);
      source = 'rental_copy';
      warning = copyWarning(reason);
    } catch (copyErr) {
      console.warn('[withdrawal] 임대리스트 묶어 찾기 — 사본도 못 읽음', (copyErr as { code?: string } | null)?.code ?? 'unknown');
      return { state: 'error', error: `임대리스트를 못 읽었어요(works ${reason}, 사본도 실패) — 잠시 뒤 다시 찾아 주세요.` };
    }
  }
  return { state: 'many', results: build(outs, source, warning) };
}

/**
 * 보낼 때 다시 읽기(W7): 기록 번호(works assets.id)들로 works 한 번 → 못 읽으면 사본 한 번. 둘 다 못 읽으면 throw.
 * 돌려주는 records 에 없는 번호 = 지금 임대리스트에 없는 기록(지워짐).
 */
export async function readRentalRecordsByIds(
  ids: readonly number[],
): Promise<{ source: RentalSource; records: Map<number, ReturnType<typeof withCategory>>; warning?: string }> {
  const list = [...new Set(ids)].filter((n) => Number.isSafeInteger(n) && n > 0);
  const toMap = (rows: RentalRecord[]) => new Map(rows.map((r) => [r.rentalRow, withCategory(r)] as const));
  if (!list.length) return { source: 'works', records: new Map() };
  try {
    if (!isWorksConfigured()) throw new Error('works 접속 설정 없음');
    return { source: 'works', records: toMap(await worksReader.byIds(list)) };
  } catch (worksErr) {
    const reason = worksFailReason(worksErr);
    console.warn('[withdrawal] 보내기 다시 확인 — works 못 읽음, 사본으로', reason);
    if (!isSupabaseConfigured()) throw new Error(`임대리스트를 못 읽었어요(works ${reason})`);
    try {
      return { source: 'rental_copy', records: toMap(await copyReader.byIds(list)), warning: copyWarning(reason) };
    } catch (copyErr) {
      const code = (copyErr as { code?: string } | null)?.code ?? 'unknown';
      console.warn('[withdrawal] 보내기 다시 확인 — 사본도 못 읽음', code);
      throw new Error(`임대리스트를 못 읽었어요(works ${reason}, 사본 ${code})`);
    }
  }
}

/** 순번으로 한 번에 읽는 줄 상한 — 다 차면 끝까지 못 본 것이라 throw(일부만 돌려주지 않음) */
const SEQ_ROW_LIMIT = 1000;
/** 한 번에 묻는 순번 상한(앞 0 붙은 원문까지 합쳐 works 갈래 상한 200 안) */
const SEQ_KEY_MAX = 100;

/**
 * 확인서 줄 기기의 순번으로 임대리스트 기록 읽기(설계 2026-12-01 P13): works classification_number 같음 한 번 → 못 읽으면 사본 seq 한 번.
 * 둘 다 못 읽으면 throw(부르는 쪽이 그 기기들을 confirm_only/error 로 저장 — 막지 않음).
 * 돌려주는 bySeq 열쇠 = seqKey(앞 0 뗀 숫자). 그 순번 기록이 없으면 열쇠 없음(→ confirm_only/none).
 * 한 순번에 기록이 여럿이면 고르는 건 confirmMatch.ts pickSeqRecord(순수). 읽기만 — works·사본에 쓰는 코드 없음.
 */
export async function readRentalRecordsBySeq(
  seqs: readonly string[],
): Promise<{ source: RentalSource; bySeq: Map<string, ReturnType<typeof withCategory>[]>; warning?: string }> {
  const keys = [...new Set(seqs.map(seqKey).filter(Boolean))];
  if (!keys.length) return { source: 'works', bySeq: new Map() };
  if (keys.length > SEQ_KEY_MAX) throw new Error(`순번이 너무 많아요(${keys.length})`);
  // 순번 칸은 글자라 앞 0 이 붙은 원문도 같이 물음 — 받은 줄은 seqKey 로 다시 묶음
  const variants = [...new Set([...seqs.map((s) => singleSeq(s)).filter(Boolean), ...keys])];
  const keySet = new Set(keys);
  const group = (rows: RentalRecord[]) => {
    if (rows.length >= SEQ_ROW_LIMIT) throw new Error('순번 기록이 너무 많아 끝까지 못 읽었어요');
    const m = new Map<string, ReturnType<typeof withCategory>[]>();
    for (const r of rows) {
      const k = seqKey(r.seq);
      if (!keySet.has(k)) continue;
      const list = m.get(k) ?? [];
      list.push(withCategory(r));
      m.set(k, list);
    }
    return m;
  };
  try {
    if (!isWorksConfigured()) throw new Error('works 접속 설정 없음');
    return { source: 'works', bySeq: group(await worksReader.bySeqs(variants, SEQ_ROW_LIMIT)) };
  } catch (worksErr) {
    const reason = worksFailReason(worksErr);
    console.warn('[withdrawal] 순번 기록 읽기 — works 못 읽음, 사본으로', reason);
    if (!isSupabaseConfigured()) throw new Error(`임대리스트를 못 읽었어요(works ${reason})`);
    try {
      return { source: 'rental_copy', bySeq: group(await copyReader.bySeqs(variants, SEQ_ROW_LIMIT)), warning: copyWarning(reason) };
    } catch (copyErr) {
      const code = (copyErr as { code?: string } | null)?.code ?? 'unknown';
      console.warn('[withdrawal] 순번 기록 읽기 — 사본도 못 읽음', code);
      throw new Error(`임대리스트를 못 읽었어요(works ${reason}, 사본 ${code})`);
    }
  }
}
