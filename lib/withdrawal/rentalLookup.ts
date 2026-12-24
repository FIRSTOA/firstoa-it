import 'server-only';

/**
 * 반출 보고 — 임대리스트 찾기(설계 W4·W5·§5-2)와 보낼 때 다시 읽기(W7·§5-3 3번). 외부AS 기기 찾기도 이 파일(lookupRental).
 * 원본 = firstoa-works assets 실시간(읽기만) → 못 읽으면 it_rental_list 사본(읽기만, 사본 기준 띠) → 둘 다 못 읽으면 오류.
 * **이 파일은 읽기만 한다** — works·사본에 쓰는 코드 없음.
 * 키맨 이름·전화(works contact_person·contact_phone, 사본 manager·phone)는 **읽지도 않음**(W30).
 *   (새 창구는 켜진 묶음의 칸을 다 보내 오지만 openMap.mapOpenRows 가 아래 13칸만 담고 나머지는 그 자리에서 버림 — 서버 밖으로 안 나감)
 * 오류 문구·로그엔 HTTP 상태·코드만(값 없음).
 *
 * works 를 읽는 길은 스위치 lib/works/config.ts `WORKS_SOURCE.lookup` 한 줄(설계 docs/tasks/2026-12-17-works-open-api.md §2-1 · §7 2단계):
 *  - 'db'   = 옛 길(ERP DB 를 고치기까지 되는 열쇠로 — lib/works/client.ts)
 *  - 'open' = 새 길(ERP 읽기 전용 창구 — lib/works/openClient.ts). 창구 찾기(q)는 다섯 칸(순번·거래처명·S/N·자산번호·관리번호)에서
 *             글자가 **들어 있으면** 다 주므로, 받은 줄을 옛 길과 같은 규칙(자산번호 같음·S/N 열쇠 같음·순번 같음)으로 다시 거름.
 *             결과가 너무 많은 짧은 글자·하이픈이 낀 S/N 은 사본에서 **번호만** 찾고 그 번호로 창구에서 지금 값을 다시 읽음.
 *  새 길이 실패해도 **옛 열쇠로 가지 않음**(예전처럼 사본으로 — 주황 띠).
 */
import { rentalItemToCategory } from '@/lib/rentals/spec';
import { RENTAL_TABLE, createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { fetchWorksAssetsWhere, isWorksConfigured } from '@/lib/works/client';
import { WORKS_OPEN_Q_MAX, WORKS_SOURCE } from '@/lib/works/config';
import { WorksOpenError, isWorksOpenConfigured, readWorksOpenLease, readWorksOpenLeaseById } from '@/lib/works/openClient';
import type { WorksOpenRow } from '@/lib/works/openMap';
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
  /**
   * (새 창구만) S/N 열쇠로 찾기 — 있으면 search·searchMany 가 bySerialLike·bySerialLikes 대신 이것만 씀.
   * 돌려주는 줄은 sameSerialKey 로 이미 걸러 둔 것, truncated = 후보가 너무 많아 끝까지 못 봄(옛 길 loose 한도와 같은 뜻).
   */
  bySerialKey?(key: string): Promise<{ rows: RentalRecord[]; truncated: boolean }>;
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

/* ── 새 길: ERP 읽기 전용 창구(lib/works/openClient.ts) — 스위치 WORKS_SOURCE.lookup === 'open' 일 때만 ─────────── */

/** 위 WORKS_COLS 와 같은 칸(창구에 줄 목록으로) — 13칸 모두 'lease' 묶음 */
const WORKS_COL_LIST: readonly string[] = WORKS_COLS.split(',');
/** /me 를 따로 부르지 않음 — 'lease' 묶음이 꺼져 있으면 창구가 403(works_scope) → 사본으로 */
const OPEN_SCOPES: readonly string[] = ['lease'];
/** 창구 한 번 부르기(쪽 2개까지) 시간 — 옛 길 한 번(8초)과 같게 */
const OPEN_CALL_MS = 8000;
/** 번호로 다시 읽기(번호마다 한 번씩) 전체 시간 */
const OPEN_IDS_MS = 25_000;
/** 찾기(q) 결과가 2쪽(2000줄)을 넘으면 그 글자로는 안 찾음 → 사본에서 번호를 찾아 그 번호로 창구에서 다시 */
const OPEN_Q_MAX_PAGES = 2;
/** S/N 토막으로 창구에서 찾을 때 최소 길이(짧으면 거의 모든 줄이 걸림) */
const OPEN_SERIAL_RUN_MIN = 4;
/** 여러 개를 하나씩 부를 때 한 번에 몇 개(openClient 도 서버마다 3개를 지킴) */
const OPEN_CONCURRENCY = 3;

function openVal(r: WorksOpenRow, k: string): string {
  const v = r[k];
  return v === null || v === undefined ? '' : String(v).trim();
}

/** 창구 줄 → RentalRecord(fromWorks 와 같은 칸·같은 정리) */
function fromOpen(r: WorksOpenRow): RentalRecord {
  return {
    rentalRow: Number(r.id),
    seq: openVal(r, 'classification_number'),
    vendor: openVal(r, 'name'),
    site: openVal(r, 'sales_location'),
    region: openVal(r, 'manager'),
    status: openVal(r, 'rental_status'),
    contractDate: normalizeDate(openVal(r, 'contract_date')),
    endDate: normalizeDate(openVal(r, 'end_date')),
    item: openVal(r, 'item_category'),
    maker: openVal(r, 'manufacturer'),
    model: openVal(r, 'model_name'),
    assetCode: openVal(r, 'asset_code'),
    serial: openVal(r, 'device_sn'),
  };
}

/** 같은 번호는 하나만, 번호 큰 것 먼저(옛 길 order=id.desc 와 같은 차례 — sortCandidates 가 같을 때 차례가 같게) */
function byIdDesc(rows: readonly RentalRecord[]): RentalRecord[] {
  const seen = new Set<number>();
  const out: RentalRecord[] = [];
  for (const r of rows) {
    if (seen.has(r.rentalRow)) continue;
    seen.add(r.rentalRow);
    out.push(r);
  }
  return out.sort((a, b) => b.rentalRow - a.rentalRow);
}

/** 여러 개를 OPEN_CONCURRENCY 개씩 차례로(결과 순서 = items 순서) */
async function inChunks<T, R>(items: readonly T[], fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += OPEN_CONCURRENCY) out.push(...(await Promise.all(items.slice(i, i + OPEN_CONCURRENCY).map(fn))));
  return out;
}

/** 창구 찾기(q) — 2쪽을 넘게 걸리면 'too_many'(그 글자로는 안 찾음). 그 밖의 실패는 그대로 throw(부르는 쪽이 사본으로) */
async function openQ(q: string): Promise<RentalRecord[] | 'too_many'> {
  try {
    const r = await readWorksOpenLease({
      cols: WORKS_COL_LIST,
      scopes: OPEN_SCOPES,
      q,
      maxPages: OPEN_Q_MAX_PAGES,
      deadlineAt: Date.now() + OPEN_CALL_MS,
    });
    return r.rows.map(fromOpen);
  } catch (e) {
    if (e instanceof WorksOpenError && e.code === 'works_too_many') return 'too_many';
    throw e;
  }
}

/** 번호로 창구에서 지금 값(번호마다 한 번) — ERP 에서 지워진 번호는 빠짐 */
async function openByIds(ids: readonly number[]): Promise<RentalRecord[]> {
  const list = [...new Set(ids)].filter((n) => Number.isSafeInteger(n) && n > 0 && n < 2 ** 31);
  const until = Date.now() + OPEN_IDS_MS;
  const rows = await inChunks(list, (id) =>
    readWorksOpenLeaseById(id, { cols: WORKS_COL_LIST, scopes: OPEN_SCOPES, deadlineAt: Math.min(Date.now() + OPEN_CALL_MS, until) }),
  );
  return rows.flatMap((r) => (r ? [fromOpen(r)] : []));
}

/** 자산번호 같음(대소문자 무시) — 창구 찾기 → 결과가 너무 많으면(아주 짧은 번호) 사본에서 번호를 찾아 그 번호로 다시 */
async function openAssetCode(code: string): Promise<RentalRecord[]> {
  const same = (r: RentalRecord) => sameAssetId(r.assetCode, code);
  const got = await openQ(code);
  if (got !== 'too_many') return byIdDesc(got.filter(same));
  const copy = await copyReader.byAssetCode(code, ASSET_LIMIT);
  return byIdDesc((await openByIds(copy.filter(same).map((r) => r.rentalRow))).filter(same));
}

/** S/N 열쇠에서 창구에 물을 토막 — S/N 에 0 이 O 로 적혔을 수 있어 0 에서 끊고 가장 긴 토막(100자까지) */
function serialRun(key: string): string {
  const runs = key.split('0').sort((a, b) => b.length - a.length);
  return (runs[0] ?? '').slice(0, WORKS_OPEN_Q_MAX);
}

/**
 * S/N 열쇠 같음 — 1) 창구에서 토막으로 찾기(지금 값 · 마지막 대조 뒤에 생긴 기기도 찾음)
 * 2) 못 찾으면 사본에서 후보(하이픈 등이 낀 S/N — 옛 길 tight → loose 와 같은 패턴) → 그 번호로 창구에서 지금 값을 다시 읽어 한 번 더 비교.
 * 사본에만 기대는 2) 의 빈틈: 마지막 대조 뒤에 생겼고 S/N 을 다르게 적은 기기는 못 찾음(→ "임대리스트에 없는 기기" 체크, 설계 §2-1).
 */
async function openSerialKey(key: string): Promise<{ rows: RentalRecord[]; truncated: boolean }> {
  const same = (r: RentalRecord) => sameSerialKey(r.serial, key);
  const run = serialRun(key);
  if (run.length >= OPEN_SERIAL_RUN_MIN) {
    const got = await openQ(run);
    if (got !== 'too_many') {
      const hits = got.filter(same);
      if (hits.length) return { rows: byIdDesc(hits), truncated: false };
    }
  }
  const pats = serialLikePatterns(key);
  if (!pats) return { rows: [], truncated: false };
  let cand = (await copyReader.bySerialLike(pats.tight, SERIAL_TIGHT_LIMIT)).filter(same);
  let truncated = false;
  if (!cand.length) {
    const loose = await copyReader.bySerialLike(pats.loose, SERIAL_LOOSE_LIMIT);
    cand = loose.filter(same);
    truncated = !cand.length && loose.length >= SERIAL_LOOSE_LIMIT;
  }
  if (!cand.length) return { rows: [], truncated };
  return { rows: byIdDesc((await openByIds(cand.map((r) => r.rentalRow))).filter(same)), truncated: false };
}

/** 순번 같음(앞 0 무시) — 순번마다 창구 찾기 → 너무 많으면(짧은 순번) 사본에서 그 순번 줄의 번호로 다시 */
async function openSeqs(seqs: readonly string[], limit: number): Promise<RentalRecord[]> {
  const keys = [...new Set(seqs.map(seqKey).filter(Boolean))];
  const per = await inChunks(keys, async (k) => {
    const same = (r: RentalRecord) => seqKey(r.seq) === k;
    const got = await openQ(k);
    if (got !== 'too_many') return got.filter(same);
    const copy = await copyReader.bySeqs([...new Set([...seqs.filter((s) => seqKey(s) === k), k])], limit);
    if (copy.length >= limit) throw new Error('순번 기록이 너무 많아 끝까지 못 읽었어요');
    return (await openByIds(copy.filter(same).map((r) => r.rentalRow))).filter(same);
  });
  return byIdDesc(per.flat());
}

const openReader: Reader = {
  source: 'works',
  async byAssetCode(code, limit) {
    return (await openAssetCode(code)).slice(0, limit);
  },
  async bySerialLike() {
    throw new Error('새 창구는 S/N 패턴 대신 S/N 열쇠로 찾아요(bySerialKey)');
  },
  async byIds(ids) {
    return openByIds(ids);
  },
  async bySeqs(seqs, limit) {
    return openSeqs(seqs, limit);
  },
  async byAssetCodes(codes) {
    return byIdDesc((await inChunks([...new Set(codes)], openAssetCode)).flat());
  },
  async bySerialLikes() {
    throw new Error('새 창구는 S/N 패턴 대신 S/N 열쇠로 찾아요(bySerialKey)');
  },
  async bySerialKey(key) {
    return openSerialKey(key);
  },
};

/** 지금 쓰는 길(lib/works/config.ts WORKS_SOURCE.lookup) — 'open' 이면 읽기 전용 창구 */
function liveReader(): Reader {
  return WORKS_SOURCE.lookup === 'open' ? openReader : worksReader;
}

/** 지금 쓰는 길의 열쇠가 들어 있나 */
function liveConfigured(): boolean {
  return WORKS_SOURCE.lookup === 'open' ? isWorksOpenConfigured() : isWorksConfigured();
}

/** 비교 상자(🔎 찾기 비교) 전용 — 같은 입력을 두 길로 돌려 보려고. 다 옮기면 지움 */
export const lookupReadersForCompare: { readonly old: Reader; readonly open: Reader } = { old: worksReader, open: openReader };

/** works 를 못 읽은 이유(쉬운 말 — 값 없음) */
function worksFailReason(e: unknown): string {
  if (e instanceof WorksOpenError) {
    if (e.code === 'works_timeout') return '시간 초과';
    if (e.code === 'works_no_key') return '접속 설정 없음';
    if (e.code === 'works_auth' || e.code === 'works_scope') return `읽기 열쇠 거절(${e.status ?? e.code})`;
    if (e.status !== null) return `HTTP ${e.status}`;
    return '연결 실패';
  }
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
  let category: WithdrawalCategory | '' = isWithdrawalCategory(c) ? c : '';
  // 품목명(item)만 다시 확인 — 모델명에 '터치스크린' 이 든 복합기가 빔프로젝트로 읽히는 것 방지
  const item = String(rec.item ?? '');
  if (category === '빔프로젝트' && !/빔|프로젝터|PROJECTOR|스크린/.test(item.toUpperCase())) category = '';
  if (category === '기타주변기기' && item.trim() !== '기타주변기기') category = '';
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
    if (reader.bySerialKey) {
      const r = await reader.bySerialKey(key);
      const hits = pick(r.rows);
      return hits.length ? { hits, truncated: false } : { hits: [], truncated: r.truncated };
    }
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
    if (!liveConfigured()) throw new Error('works 접속 설정 없음');
    out = await search(liveReader(), assetId, serialRaw, key);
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
  // (새 창구) S/N 열쇠마다 한 번 — 옛 길의 2)·3) 대신
  if (reader.bySerialKey) {
    const want = needSerial.filter(([k]) => !outs.has(k));
    const keys = [...new Set(want.map(([, it]) => it.key))];
    const got = new Map<string, { rows: RentalRecord[]; truncated: boolean }>();
    for (let i = 0; i < keys.length; i += LOOSE_CONCURRENCY) {
      const part = keys.slice(i, i + LOOSE_CONCURRENCY);
      const res = await Promise.all(part.map((key) => reader.bySerialKey!(key)));
      part.forEach((key, j) => got.set(key, res[j]));
    }
    for (const [k, it] of want) {
      const r = got.get(it.key)!;
      const hits = pickBySerial(r.rows, it);
      outs.set(k, hits.length ? { hits, truncated: false } : { hits: [], truncated: r.truncated });
    }
    for (const [k] of todo) if (!outs.has(k)) outs.set(k, { hits: [], truncated: false });
    return items.map((it) => outs.get(`${it.assetId}|${it.serialRaw}`)!);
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
    if (!liveConfigured()) throw new Error('works 접속 설정 없음');
    outs = await searchMany(liveReader(), ready);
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
    if (!liveConfigured()) throw new Error('works 접속 설정 없음');
    return { source: 'works', records: toMap(await liveReader().byIds(list)) };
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
    if (!liveConfigured()) throw new Error('works 접속 설정 없음');
    return { source: 'works', bySeq: group(await liveReader().bySeqs(variants, SEQ_ROW_LIMIT)) };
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
