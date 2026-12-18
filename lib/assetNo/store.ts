import 'server-only';

/**
 * 자산기번 발번 — **두 표(it_asset_no_series · it_asset_no_issues)를 읽고 쓰는 유일한 곳**.
 * SQL = supabase/asset_no_schema.sql(순서표 66번). 설계 docs/tasks/2026-12-18-asset-number-issue.md §4-1 · §2-1 · D1~D5 · D13~D15.
 *
 * 지킬 것(SQL 파일 머리 주석 "앱이 지킬 것" + 우리 관례)
 *  - **진짜 삭제 없음** — delete 권한이 없습니다. 줄은 `쉼`(active=false), 기록은 지우지 않고 '안 씀' 표시도 안 만듭니다(D5·D13).
 *  - **번호 계산을 여기서 하지 않습니다** — 구간·건너뛰기·겹침은 순수 lib/assetNo/ranges.ts 한 곳(D8). 이 파일은 읽고 쓰기만 합니다.
 *  - 뽑기 세 걸음(①차지 → ②줄의 마지막 번호 조건부 올리기 → ③기록 마치기)을 **엮는 것은 lib/assetNo/issue.ts** 입니다.
 *    이 파일은 걸음마다 쓰는 작은 함수만 줍니다. 다른 파일에서 이 두 표를 직접 읽거나 쓰지 마세요.
 *  - `select('*')` 금지 — 필요한 칸만. 기록 목록에는 `message`(카톡 글)를 안 싣습니다(펼칠 때·보낼 때만).
 *  - 표 없음 = **42P01/PGRST205 만**(권한 오류를 "없음"으로 보지 않음) → 화면 "SQL 66번 먼저".
 *  - **Supabase 오류는 code 만** 밖으로 — `message`·`details` 에는 줄 값(번호대·쓰임·이름)이 통째로 들어 있습니다.
 *    로그는 `[asset-no]` + code·건수·ms 만. 번호·이름·쓰임을 로그에 찍지 마세요.
 *  - 글자 칸에 null 을 보내면 23502, 길이·꼴을 넘으면 23514 → **넣기 전에 여기서 자르고 다듬습니다**.
 *
 * 이 파일은 바깥(구글시트·네이버·카톡·works·영업웹)을 부르지 않습니다. 카톡은 lib/assetNo/kakaoStore.ts 한 길.
 */
import { createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import {
  ASSET_NO_BY_MAX,
  ASSET_NO_ISSUES_TABLE,
  ASSET_NO_ISSUING_STALE_MS,
  ASSET_NO_LABEL_MAX,
  ASSET_NO_MESSAGE_MAX,
  ASSET_NO_MISSING_TABLE_MESSAGE,
  ASSET_NO_PURPOSE_MAX,
  ASSET_NO_REQUEST_ID_MAX,
  ASSET_NO_SERIES_TABLE,
  ASSET_NO_TEAM_MAX,
  ISSUE_MAX,
  ISSUE_PIECES_MAX,
} from './config';
import { BLOCKS_MAX, DIGITS_MAX, DIGITS_MIN, PREFIX_MAX, SLOT_NO_MAX, SLOT_NO_MIN, type AssetNoPiece } from './ranges';

export const ASSET_NO_LOG_TAG = '[asset-no]';

const SERIES = ASSET_NO_SERIES_TABLE;
const ISSUES = ASSET_NO_ISSUES_TABLE;

/** 카톡을 넣는 중이라는 표시(차지 뒤 ~ 결과 적기 전) — DB 검사 `^[a-z0-9_]{0,40}$` */
export const KAKAO_IN_FLIGHT = 'in_flight';
/** 줄은 13줄쯤이지만 방어로 상한 */
const SERIES_LIMIT = 500;
/** 기록 목록 기본·최대 */
const ISSUE_LIMIT_DEFAULT = 30;
const ISSUE_LIMIT_MAX = 200;
/** DB 검사 상한(넘으면 23514) */
const MESSAGE_DB_MAX = 4000;
/**
 * "한 번이라도 뽑았나"를 **모아** 읽을 때 한 쪽 크기·쪽 수 상한(줄마다 질의하지 않기 위함).
 * 전송량을 아끼려고 작게 잡습니다 — 부르는 쪽이 **이미 읽은 최근 기록으로 먼저 채우고 남은 줄만** 물어봅니다.
 */
const EVER_PAGE = 300;
const EVER_PAGES_MAX = 2;

// ───────── 모양 ─────────

/** 번호 줄 한 줄(it_asset_no_series). 구간 계산 함수(ranges.ts)에 **그대로 넘길 수 있는 칸 이름**입니다 */
export type AssetNoSeriesRow = {
  id: string;
  slotNo: number;
  prefix: string;
  digits: number;
  rangeStart: number;
  rangeEnd: number;
  blocks: AssetNoPiece[];
  lastNo: number | null;
  /** 쓰임 — **거래처 이름이 섞일 수 있음**(화면·카톡에만, 로그·창구 응답 금지) */
  label: string;
  ownerTeam: string;
  allowApi: boolean;
  active: boolean;
  /** 동시 수정·동시 뽑기 울타리 ① — 내가 읽은 값일 때만 update */
  rev: number;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
};

export type AssetNoIssueKind = 'issue' | 'adjust';
export type AssetNoIssueState = 'issuing' | 'done' | 'failed';

/** 뽑은 기록 한 줄(it_asset_no_issues) — `message`(카톡 글)는 안 들어 있습니다 */
export type AssetNoIssueRow = {
  id: string;
  seriesId: string;
  slotNo: number;
  prefix: string;
  digits: number;
  kind: AssetNoIssueKind;
  state: AssetNoIssueState;
  startNo: number | null;
  endNo: number | null;
  pieces: AssetNoPiece[];
  count: number;
  byName: string;
  purpose: string;
  source: 'web' | 'api';
  sourceTeam: string;
  requestId: string;
  kakaoSentAt: string | null;
  kakaoError: string;
  kakaoConfirmedAt: string | null;
  kakaoConfirmedBy: string;
  createdAt: string;
  updatedAt: string;
};

/** 카톡 상태(화면 글자용) — 저장하지 않고 칸에서 계산. 화면 타입 components/assetNo/types.ts 와 같은 글자여야 함 */
export type AssetNoKakaoState = 'none' | 'sent' | 'failed' | 'uncertain' | 'confirmed';

// ───────── 오류 ─────────

type PgErr = { code?: string | null } | null | undefined;

/** 표 오류 — message 는 쉬운 말(값 없음), code 는 DB code 만 */
export class AssetNoStoreError extends Error {
  readonly code: string;
  readonly missingTable: boolean;
  constructor(code: string, message: string, missingTable = false) {
    super(message);
    this.name = 'AssetNoStoreError';
    this.code = code;
    this.missingTable = missingTable;
  }
}

export function isAssetNoStoreError(err: unknown): err is AssetNoStoreError {
  return err instanceof AssetNoStoreError || (err instanceof Error && err.name === 'AssetNoStoreError' && 'code' in err);
}

/** 표가 아직 없음(SQL 66번 전) — **42P01·PGRST205 만**(권한 오류를 "없음"으로 보지 않음) */
export function isMissingAssetNoTables(err: PgErr): boolean {
  return err?.code === '42P01' || err?.code === 'PGRST205';
}

function codeOf(err: unknown): string {
  return String((err as { code?: unknown } | null)?.code ?? 'unknown').slice(0, 12);
}

/** 오류 → code 만 담은 Error. 값(번호·이름·쓰임)은 한 글자도 담지 않습니다 */
function storeFail(step: string, err: PgErr): AssetNoStoreError {
  const code = codeOf(err);
  console.warn(`${ASSET_NO_LOG_TAG} ${step} code=${code}`);
  if (isMissingAssetNoTables(err)) return new AssetNoStoreError(code, ASSET_NO_MISSING_TABLE_MESSAGE, true);
  return new AssetNoStoreError(code, '자산기번 표를 읽거나 쓰지 못했어요 — 잠시 뒤 다시 해 주세요.');
}

function ensureConfigured(): void {
  if (!isSupabaseConfigured()) {
    throw new AssetNoStoreError('no_config', '앱 DB 설정이 없어 자산기번을 다룰 수 없어요 — 관리자에게 알려 주세요.');
  }
}

// ───────── 값 다듬기(넣기 전에 — 23502·23514 막기) ─────────

const cpCut = (v: unknown, max: number): string => Array.from(String(v ?? '')).slice(0, max).join('');

// 글자가 깨지지 않게 — 제어 글자·폭 없는 글자·줄 구분 글자를 한 칸으로(값은 보이는 글자만 남김)
// eslint-disable-next-line no-control-regex
const BAD_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028\u2029\uFEFF]/g;

/** 한 줄 글로 + 글자 수(코드포인트)로 자르기 */
function oneLine(v: unknown, max: number): string {
  const s = String(v ?? '')
    .replace(BAD_CHARS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cpCut(s, max);
}

/** 접두 글자 — NFKC · 공백 전부 뗌 · 대문자(SQL 머리 주석 9: 앱이 대문자·공백 없이 넣음) */
export function cleanPrefix(v: unknown): string {
  return cpCut(String(v ?? '').normalize('NFKC').replace(/\s+/g, '').toUpperCase(), PREFIX_MAX);
}

/** 같은 요청 두 번 막기 열쇠 — 앞뒤 공백 뗌. 공백이 섞였거나 너무 길면 ''(빈 것은 유일 색인에서 빠짐) */
export function cleanRequestId(v: unknown): string {
  const s = String(v ?? '').trim();
  if (!s || /\s/.test(s)) return '';
  return s.length > ASSET_NO_REQUEST_ID_MAX ? '' : s;
}

function intIn(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isSafeInteger(v) ? v : Number.NaN;
  return Number.isSafeInteger(n) && n >= lo && n <= hi ? n : fallback;
}

function noOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
}

/** jsonb 배열 → 토막 목록(저장 전 "구간 안인지·겹치는지" 검사는 ranges.checkSeries 가 따로) */
export function piecesOf(v: unknown, max: number): AssetNoPiece[] {
  if (!Array.isArray(v)) return [];
  const out: AssetNoPiece[] = [];
  for (const p of v) {
    if (!p || typeof p !== 'object') continue;
    const a = noOrNull((p as { from?: unknown }).from);
    const b = noOrNull((p as { to?: unknown }).to);
    if (a === null || b === null) continue;
    out.push(a <= b ? { from: a, to: b } : { from: b, to: a });
    if (out.length >= max) break;
  }
  return out;
}

// ───────── DB 줄 → 우리 모양 ─────────

const SERIES_COLS =
  'id,slot_no,prefix,digits,range_start,range_end,blocks,last_no,label,owner_team,allow_api,active,rev,updated_by,created_at,updated_at';
const ISSUE_COLS =
  'id,series_id,slot_no,prefix,digits,kind,state,start_no,end_no,pieces,count,by_name,purpose,source,source_team,request_id,kakao_sent_at,kakao_error,kakao_confirmed_at,kakao_confirmed_by,created_at,updated_at';

type SeriesDb = {
  id: string;
  slot_no: number;
  prefix: string | null;
  digits: number;
  range_start: number;
  range_end: number;
  blocks: unknown;
  last_no: number | null;
  label: string | null;
  owner_team: string | null;
  allow_api: boolean | null;
  active: boolean | null;
  rev: number | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

type IssueDb = {
  id: string;
  series_id: string;
  slot_no: number;
  prefix: string | null;
  digits: number;
  kind: string | null;
  state: string | null;
  start_no: number | null;
  end_no: number | null;
  pieces: unknown;
  count: number | null;
  by_name: string | null;
  purpose: string | null;
  source: string | null;
  source_team: string | null;
  request_id: string | null;
  kakao_sent_at: string | null;
  kakao_error: string | null;
  kakao_confirmed_at: string | null;
  kakao_confirmed_by: string | null;
  created_at: string;
  updated_at: string;
};

function seriesOf(r: SeriesDb): AssetNoSeriesRow {
  return {
    id: r.id,
    slotNo: r.slot_no,
    prefix: r.prefix ?? '',
    digits: r.digits,
    rangeStart: r.range_start,
    rangeEnd: r.range_end,
    blocks: piecesOf(r.blocks, BLOCKS_MAX),
    lastNo: r.last_no === null || r.last_no === undefined ? null : r.last_no,
    label: r.label ?? '',
    ownerTeam: r.owner_team ?? '',
    allowApi: r.allow_api === true,
    active: r.active !== false,
    rev: r.rev ?? 0,
    updatedBy: r.updated_by ?? '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function issueOf(r: IssueDb): AssetNoIssueRow {
  const kind: AssetNoIssueKind = r.kind === 'adjust' ? 'adjust' : 'issue';
  const state: AssetNoIssueState = r.state === 'done' ? 'done' : r.state === 'failed' ? 'failed' : 'issuing';
  return {
    id: r.id,
    seriesId: r.series_id,
    slotNo: r.slot_no,
    prefix: r.prefix ?? '',
    digits: r.digits,
    kind,
    state,
    startNo: r.start_no === null || r.start_no === undefined ? null : r.start_no,
    endNo: r.end_no === null || r.end_no === undefined ? null : r.end_no,
    pieces: piecesOf(r.pieces, ISSUE_PIECES_MAX),
    count: r.count ?? 0,
    byName: r.by_name ?? '',
    purpose: r.purpose ?? '',
    source: r.source === 'api' ? 'api' : 'web',
    sourceTeam: r.source_team ?? '',
    requestId: r.request_id ?? '',
    kakaoSentAt: r.kakao_sent_at ?? null,
    kakaoError: r.kakao_error ?? '',
    kakaoConfirmedAt: r.kakao_confirmed_at ?? null,
    kakaoConfirmedBy: r.kakao_confirmed_by ?? '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** 카톡 상태(화면 글자) — DB 칸 셋에서 계산. 저장하지 않습니다 */
export function assetNoKakaoState(row: {
  kakaoSentAt: string | null;
  kakaoError: string;
  kakaoConfirmedAt: string | null;
}): AssetNoKakaoState {
  if (row.kakaoConfirmedAt) return 'confirmed';
  const err = row.kakaoError ?? '';
  if (row.kakaoSentAt) return err ? 'uncertain' : 'sent';
  return err ? 'failed' : 'none';
}

/** ③(기록 마치기)만 실패해 `issuing` 인 채 오래 남은 줄 = 화면 "확인 필요"(번호는 이미 나갔을 수 있음 — 저절로 고치지 않음) */
export function isIssueNeedCheck(row: Pick<AssetNoIssueRow, 'state' | 'createdAt'>, nowMs = Date.now()): boolean {
  if (row.state !== 'issuing') return false;
  const t = Date.parse(row.createdAt);
  return Number.isFinite(t) && nowMs - t > ASSET_NO_ISSUING_STALE_MS;
}

// ───────── 줄 읽기 ─────────

/** 번호 줄 전부(쉰 줄 포함 — 겹침 검사는 쉰 줄도 봅니다). 줄 번호 차례 */
export async function readSeriesList(): Promise<AssetNoSeriesRow[]> {
  ensureConfigured();
  const { data, error } = await createAdminClient()
    .from(SERIES)
    .select(SERIES_COLS)
    .order('slot_no', { ascending: true })
    .limit(SERIES_LIMIT);
  if (error) throw storeFail('줄 목록 읽기', error);
  return ((data ?? []) as unknown as SeriesDb[]).map(seriesOf);
}

/** 줄 하나(id) — 없으면 null */
export async function readSeriesById(id: string): Promise<AssetNoSeriesRow | null> {
  ensureConfigured();
  const sid = parseUuid(id);
  if (!sid) return null;
  const { data, error } = await createAdminClient().from(SERIES).select(SERIES_COLS).eq('id', sid).maybeSingle();
  if (error) throw storeFail('줄 읽기', error);
  return data ? seriesOf(data as unknown as SeriesDb) : null;
}

/** 줄 하나(사람이 말하는 "1번" = slot_no) — 없으면 null */
export async function readSeriesBySlot(slotNo: number): Promise<AssetNoSeriesRow | null> {
  ensureConfigured();
  if (!Number.isSafeInteger(slotNo) || slotNo < SLOT_NO_MIN || slotNo > SLOT_NO_MAX) return null;
  const { data, error } = await createAdminClient().from(SERIES).select(SERIES_COLS).eq('slot_no', slotNo).maybeSingle();
  if (error) throw storeFail('줄 읽기(번호)', error);
  return data ? seriesOf(data as unknown as SeriesDb) : null;
}

/**
 * **이 줄에서 앱으로 한 번이라도 뽑았나**(화면 `everIssued` — 마지막 번호 내리기를 막는 데 씀, D14).
 * 줄마다 질의하지 않고 **한 번에 모아** 읽습니다(최근 것부터 쪽 단위, 줄을 다 찾으면 바로 멈춤).
 *
 * `issuing` 도 "뽑았음"으로 봅니다 — ③만 실패한 줄은 **번호가 이미 나갔을 수 있어서**(그때 마지막 번호를 내리면 중복).
 * 쪽 상한(3,000줄)을 넘도록 못 찾은 줄은 false 로 둡니다 — 내리기 직전에 서버가 `countIssuedFromSeries` 로 **정확히 다시 셉니다**.
 */
export async function readSeriesEverIssued(ids: readonly string[]): Promise<Set<string>> {
  const want = new Set(ids.map((v) => parseUuid(v)).filter((v): v is string => Boolean(v)));
  const found = new Set<string>();
  if (!want.size) return found;
  ensureConfigured();
  const db = createAdminClient();
  for (let page = 0; page < EVER_PAGES_MAX; page += 1) {
    const from = page * EVER_PAGE;
    const { data, error } = await db
      .from(ISSUES)
      .select('series_id')
      .eq('kind', 'issue')
      .in('state', ['issuing', 'done'])
      .in('series_id', [...want])
      .order('created_at', { ascending: false })
      .range(from, from + EVER_PAGE - 1);
    if (error) throw storeFail('뽑은 적 있는 줄 읽기', error);
    const rows = (data ?? []) as { series_id: string }[];
    for (const r of rows) {
      if (want.has(r.series_id)) found.add(r.series_id);
    }
    if (rows.length < EVER_PAGE || found.size === want.size) break;
  }
  return found;
}

// ───────── 줄 쓰기 ─────────

export type SeriesWriteInput = {
  slotNo: number;
  prefix: string;
  digits: number;
  rangeStart: number;
  rangeEnd: number;
  blocks: readonly AssetNoPiece[];
  label: string;
  ownerTeam: string;
  allowApi: boolean;
  active: boolean;
  /** 마지막으로 고친 사람(본인 확인 아님 — 권한 판단에 쓰지 말 것) */
  by: string;
};

function seriesPayload(input: SeriesWriteInput) {
  return {
    slot_no: intIn(input.slotNo, SLOT_NO_MIN, SLOT_NO_MAX, SLOT_NO_MIN),
    prefix: cleanPrefix(input.prefix),
    digits: intIn(input.digits, DIGITS_MIN, DIGITS_MAX, DIGITS_MIN),
    range_start: intIn(input.rangeStart, 0, Number.MAX_SAFE_INTEGER, 0),
    range_end: intIn(input.rangeEnd, 0, Number.MAX_SAFE_INTEGER, 0),
    blocks: piecesOf(input.blocks, BLOCKS_MAX),
    label: oneLine(input.label, ASSET_NO_LABEL_MAX),
    owner_team: oneLine(input.ownerTeam, ASSET_NO_TEAM_MAX),
    allow_api: input.allowApi === true,
    active: input.active !== false,
    updated_by: oneLine(input.by, ASSET_NO_BY_MAX),
  };
}

/** 줄 번호(slot_no)가 이미 있음 — 유일 색인 it_asset_no_series_slot_uq */
const UNIQUE_VIOLATION = '23505';

/** 줄 새로 만들기. 마지막 번호(lastNo)는 **첫날 넣는 값**이라 만들 때만 받습니다(그 뒤로는 adjust) */
export async function insertSeries(
  input: SeriesWriteInput & { lastNo: number | null },
): Promise<{ ok: true; row: AssetNoSeriesRow } | { ok: false; code: 'slot_taken' }> {
  ensureConfigured();
  const { data, error } = await createAdminClient()
    .from(SERIES)
    .insert({ ...seriesPayload(input), last_no: noOrNull(input.lastNo), rev: 0 })
    .select(SERIES_COLS)
    .maybeSingle();
  if (error) {
    if (codeOf(error) === UNIQUE_VIOLATION) return { ok: false, code: 'slot_taken' };
    throw storeFail('줄 만들기', error);
  }
  if (!data) throw new AssetNoStoreError('no_row', '줄을 만들지 못했어요 — 다시 해 주세요.');
  return { ok: true, row: seriesOf(data as unknown as SeriesDb) };
}

/**
 * 줄 고치기 — **내가 읽은 rev 일 때만**(동시 수정 막기). 마지막 번호(last_no)는 **여기서 안 고칩니다**(D14 — adjustSeriesLastNo).
 * 0줄 바뀜 = 그 사이 남이 고쳤거나 줄이 없음 → `conflict`.
 */
export async function updateSeries(
  id: string,
  rev: number,
  input: SeriesWriteInput,
): Promise<{ ok: true; row: AssetNoSeriesRow } | { ok: false; code: 'conflict' | 'slot_taken' | 'not_found' }> {
  ensureConfigured();
  const sid = parseUuid(id);
  if (!sid) return { ok: false, code: 'not_found' };
  const { data, error } = await createAdminClient()
    .from(SERIES)
    .update({ ...seriesPayload(input), rev: rev + 1 })
    .eq('id', sid)
    .eq('rev', rev)
    .select(SERIES_COLS);
  if (error) {
    if (codeOf(error) === UNIQUE_VIOLATION) return { ok: false, code: 'slot_taken' };
    throw storeFail('줄 고치기', error);
  }
  const rows = (data ?? []) as unknown as SeriesDb[];
  if (!rows.length) return { ok: false, code: 'conflict' };
  return { ok: true, row: seriesOf(rows[0]) };
}

/**
 * **② 줄의 마지막 번호 조건부 올리기**(설계 §2-1) — `rev` 가 내가 읽은 값이고 줄이 살아 있을 때만.
 * 바뀐 줄을 돌려주면 **내가 이긴 것**, null 이면 **남이 먼저**(또는 줄이 쉼·없음) → 부르는 쪽이 다시 읽고 다시(최대 2번 더).
 */
export async function bumpSeriesLastNo(id: string, rev: number, lastNo: number): Promise<AssetNoSeriesRow | null> {
  ensureConfigured();
  const sid = parseUuid(id);
  if (!sid || !Number.isSafeInteger(lastNo) || lastNo < 0) return null;
  const { data, error } = await createAdminClient()
    .from(SERIES)
    .update({ last_no: lastNo, rev: rev + 1 })
    .eq('id', sid)
    .eq('rev', rev)
    .eq('active', true)
    .select(SERIES_COLS);
  if (error) throw storeFail('마지막 번호 올리기', error);
  const rows = (data ?? []) as unknown as SeriesDb[];
  return rows.length ? seriesOf(rows[0]) : null;
}

/**
 * `✎ 마지막 번호 고치기`(D14) — 같은 조건부 update 지만 **내리거나 비울 수도** 있습니다(막는 조건은 부르는 쪽이 먼저 봅니다).
 * 쉰 줄도 고칠 수 있게 active 조건은 넣지 않습니다(쉬게 해 둔 줄의 오타를 고칠 수 있어야 함).
 */
export async function adjustSeriesLastNo(
  id: string,
  rev: number,
  lastNo: number | null,
  by: string,
): Promise<AssetNoSeriesRow | null> {
  ensureConfigured();
  const sid = parseUuid(id);
  if (!sid) return null;
  const { data, error } = await createAdminClient()
    .from(SERIES)
    .update({ last_no: noOrNull(lastNo), rev: rev + 1, updated_by: oneLine(by, ASSET_NO_BY_MAX) })
    .eq('id', sid)
    .eq('rev', rev)
    .select(SERIES_COLS);
  if (error) throw storeFail('마지막 번호 고치기', error);
  const rows = (data ?? []) as unknown as SeriesDb[];
  return rows.length ? seriesOf(rows[0]) : null;
}

// ───────── 기록 읽기 ─────────

/** 기록 목록(최근 순, `message` 없음). seriesId 를 주면 그 줄 것만 */
export async function readIssues(opts: { seriesId?: string; limit?: number } = {}): Promise<AssetNoIssueRow[]> {
  ensureConfigured();
  const limit = Math.max(1, Math.min(ISSUE_LIMIT_MAX, Math.floor(opts.limit ?? ISSUE_LIMIT_DEFAULT) || ISSUE_LIMIT_DEFAULT));
  let q = createAdminClient().from(ISSUES).select(ISSUE_COLS).order('created_at', { ascending: false }).limit(limit);
  if (opts.seriesId) {
    const sid = parseUuid(opts.seriesId);
    if (!sid) return [];
    q = q.eq('series_id', sid);
  }
  const { data, error } = await q;
  if (error) throw storeFail('기록 목록 읽기', error);
  return ((data ?? []) as unknown as IssueDb[]).map(issueOf);
}

/** 기록 한 줄(`message` 없음) — 없으면 null */
export async function readIssueById(id: string): Promise<AssetNoIssueRow | null> {
  ensureConfigured();
  const iid = parseUuid(id);
  if (!iid) return null;
  const { data, error } = await createAdminClient().from(ISSUES).select(ISSUE_COLS).eq('id', iid).maybeSingle();
  if (error) throw storeFail('기록 읽기', error);
  return data ? issueOf(data as unknown as IssueDb) : null;
}

/** 같은 요청 열쇠로 이미 들어온 기록(23505 뒤 **첫 결과를 그대로 돌려주려고** 읽음) */
export async function readIssueByRequestId(requestId: string): Promise<AssetNoIssueRow | null> {
  ensureConfigured();
  const key = cleanRequestId(requestId);
  if (!key) return null;
  const { data, error } = await createAdminClient().from(ISSUES).select(ISSUE_COLS).eq('request_id', key).maybeSingle();
  if (error) throw storeFail('같은 요청 읽기', error);
  return data ? issueOf(data as unknown as IssueDb) : null;
}

/**
 * 이 줄에서 **앱으로 한 번이라도 뽑았나**(D14 — 마지막 번호 내리기를 막는 정확한 검사). count head 만.
 * `issuing` 도 셉니다 — ③만 실패한 줄은 번호가 이미 나갔을 수 있습니다.
 */
export async function countIssuedFromSeries(seriesId: string): Promise<number> {
  ensureConfigured();
  const sid = parseUuid(seriesId);
  if (!sid) return 0;
  const { count, error } = await createAdminClient()
    .from(ISSUES)
    .select('id', { count: 'exact', head: true })
    .eq('series_id', sid)
    .eq('kind', 'issue')
    .in('state', ['issuing', 'done']);
  if (error) throw storeFail('뽑은 횟수 세기', error);
  return count ?? 0;
}

/** 저장된 카톡 글(펼쳐 보기·📋 복사용). 없으면 '' */
export async function readIssueMessage(id: string): Promise<string> {
  ensureConfigured();
  const iid = parseUuid(id);
  if (!iid) return '';
  const { data, error } = await createAdminClient().from(ISSUES).select('message').eq('id', iid).maybeSingle();
  if (error) throw storeFail('카톡 글 읽기', error);
  return String((data as { message?: unknown } | null)?.message ?? '');
}

// ───────── 기록 쓰기(세 걸음) ─────────

export type IssueClaimInput = {
  seriesId: string;
  /** 그때 값의 사본(줄을 고쳐도 기록은 그때 모습) */
  slotNo: number;
  prefix: string;
  digits: number;
  kind: AssetNoIssueKind;
  /** 뽑기는 1~500, 마지막 번호 고치기(adjust)는 0 */
  count: number;
  byName: string;
  purpose: string;
  source: 'web' | 'api';
  sourceTeam: string;
  requestId: string;
  /** adjust 일 때만 — 옛 값 → 새 값 */
  startNo?: number | null;
  endNo?: number | null;
};

/**
 * **① 기록 줄 먼저 넣어 차지**(state 'issuing' — 뽑기는 번호 칸을 아직 비움).
 * `request_id` 유일 색인에 걸리면(23505) **번호를 새로 뽑지 말고** 먼저 들어온 줄을 그대로 돌려줍니다(설계 §7 창구 약속).
 */
export async function insertIssueClaim(
  input: IssueClaimInput,
): Promise<{ ok: true; row: AssetNoIssueRow } | { ok: false; code: 'duplicate'; row: AssetNoIssueRow | null }> {
  ensureConfigured();
  const sid = parseUuid(input.seriesId);
  if (!sid) throw new AssetNoStoreError('bad_series', '줄을 찾지 못했어요 — 화면을 새로 고쳐 주세요.');
  const isAdjust = input.kind === 'adjust';
  const row = {
    series_id: sid,
    slot_no: intIn(input.slotNo, SLOT_NO_MIN, SLOT_NO_MAX, SLOT_NO_MIN),
    prefix: cleanPrefix(input.prefix),
    digits: intIn(input.digits, DIGITS_MIN, DIGITS_MAX, DIGITS_MIN),
    kind: isAdjust ? 'adjust' : 'issue',
    state: 'issuing',
    start_no: noOrNull(input.startNo),
    end_no: noOrNull(input.endNo),
    pieces: [] as AssetNoPiece[],
    count: isAdjust ? 0 : intIn(input.count, 1, ISSUE_MAX, 1),
    by_name: oneLine(input.byName, ASSET_NO_BY_MAX),
    purpose: oneLine(input.purpose, ASSET_NO_PURPOSE_MAX),
    source: input.source === 'api' ? 'api' : 'web',
    source_team: oneLine(input.sourceTeam, ASSET_NO_TEAM_MAX),
    request_id: cleanRequestId(input.requestId),
  };
  const { data, error } = await createAdminClient().from(ISSUES).insert(row).select(ISSUE_COLS).maybeSingle();
  if (error) {
    if (codeOf(error) === UNIQUE_VIOLATION) {
      // 같은 요청이 두 번(더블클릭·창구 재시도) — 첫 줄을 읽어 그대로 돌려줌. 읽기까지 실패하면 row null
      let first: AssetNoIssueRow | null = null;
      try {
        first = await readIssueByRequestId(row.request_id);
      } catch {
        first = null;
      }
      console.info(`${ASSET_NO_LOG_TAG} claim code=duplicate found=${first ? 1 : 0}`);
      return { ok: false, code: 'duplicate', row: first };
    }
    throw storeFail('기록 차지', error);
  }
  if (!data) throw new AssetNoStoreError('no_row', '기록을 만들지 못했어요 — 다시 해 주세요.');
  return { ok: true, row: issueOf(data as unknown as IssueDb) };
}

/**
 * **③ 기록 마치기** — start_no·end_no·pieces·message 를 적고 state 'done'(차지해 둔 줄일 때만).
 * `conflict` = 그 사이 줄 상태가 바뀜 · `duplicate`(23505 = 같은 줄·같은 시작 번호) = ①②가 어긋난 사고.
 * **어느 쪽이든 번호는 이미 나갔습니다** — 덮어쓰지 말고 화면 "확인 필요"로 남깁니다.
 */
export async function finishIssue(
  id: string,
  v: { startNo: number; endNo: number; pieces: readonly AssetNoPiece[]; count: number; message: string },
): Promise<{ ok: true } | { ok: false; code: 'conflict' | 'duplicate' | 'db_error' }> {
  ensureConfigured();
  const iid = parseUuid(id);
  if (!iid) return { ok: false, code: 'conflict' };
  const { data, error } = await createAdminClient()
    .from(ISSUES)
    .update({
      state: 'done',
      start_no: v.startNo,
      end_no: v.endNo,
      pieces: piecesOf(v.pieces, ISSUE_PIECES_MAX),
      count: intIn(v.count, 1, ISSUE_MAX, 1),
      message: cpCut(v.message, Math.min(ASSET_NO_MESSAGE_MAX, MESSAGE_DB_MAX)),
    })
    .eq('id', iid)
    .eq('state', 'issuing')
    .select('id');
  if (error) {
    const code = codeOf(error);
    console.warn(`${ASSET_NO_LOG_TAG} finish code=${code}`);
    return { ok: false, code: code === UNIQUE_VIOLATION ? 'duplicate' : 'db_error' };
  }
  return (data ?? []).length ? { ok: true } : { ok: false, code: 'conflict' };
}

/** 마지막 번호 고치기(adjust) 기록 마치기 — 번호 칸은 차지할 때 이미 적었습니다 */
export async function finishAdjust(id: string): Promise<boolean> {
  ensureConfigured();
  const iid = parseUuid(id);
  if (!iid) return false;
  const { data, error } = await createAdminClient()
    .from(ISSUES)
    .update({ state: 'done' })
    .eq('id', iid)
    .eq('state', 'issuing')
    .select('id');
  if (error) {
    console.warn(`${ASSET_NO_LOG_TAG} finish_adjust code=${codeOf(error)}`);
    return false;
  }
  return (data ?? []).length > 0;
}

/**
 * **②가 졌을 때** — 차지해 둔 기록을 'failed' 로(번호는 하나도 안 나갔습니다).
 * 실패해도 던지지 않습니다(사람에게 보여 줄 것은 "다른 분이 먼저 뽑았어요" 하나).
 */
export async function failIssue(id: string): Promise<void> {
  const iid = parseUuid(id);
  if (!iid || !isSupabaseConfigured()) return;
  const { error } = await createAdminClient().from(ISSUES).update({ state: 'failed' }).eq('id', iid).eq('state', 'issuing');
  if (error) console.warn(`${ASSET_NO_LOG_TAG} fail_mark code=${codeOf(error)}`);
}

// ───────── 카톡 칸(엮는 길은 lib/assetNo/kakaoStore.ts 한 곳) ─────────

/** 카톡에 쓸 줄 읽기 — 상태·보낸 때·글만 */
export async function readIssueForKakao(
  id: string,
): Promise<{ id: string; kind: AssetNoIssueKind; state: AssetNoIssueState; sentAt: string | null; message: string } | null> {
  ensureConfigured();
  const iid = parseUuid(id);
  if (!iid) return null;
  const { data, error } = await createAdminClient()
    .from(ISSUES)
    .select('id,kind,state,kakao_sent_at,message')
    .eq('id', iid)
    .maybeSingle();
  if (error) throw storeFail('카톡 — 기록 읽기', error);
  if (!data) return null;
  const r = data as { id: string; kind: string | null; state: string | null; kakao_sent_at: string | null; message: string | null };
  return {
    id: r.id,
    kind: r.kind === 'adjust' ? 'adjust' : 'issue',
    state: r.state === 'done' ? 'done' : r.state === 'failed' ? 'failed' : 'issuing',
    sentAt: r.kakao_sent_at ?? null,
    message: r.message ?? '',
  };
}

/**
 * 카톡 **조건부 차지**(`kakao_sent_at is null` 인 끝난 줄만) — 차지한 뒤에만 outbox 를 부릅니다.
 * 돌려주는 sentAt·message 는 **DB 가 준 값 그대로**(되돌림·표시 정리는 늘 `.eq('kakao_sent_at', sentAt)`).
 * null = 이미 누가 차지함(또는 줄이 없거나 아직 안 끝남).
 */
export async function claimIssueKakao(id: string): Promise<{ sentAt: string; message: string } | null> {
  ensureConfigured();
  const iid = parseUuid(id);
  if (!iid) return null;
  const now = new Date().toISOString();
  const { data, error } = await createAdminClient()
    .from(ISSUES)
    .update({ kakao_sent_at: now, kakao_error: KAKAO_IN_FLIGHT })
    .eq('id', iid)
    .eq('state', 'done')
    .is('kakao_sent_at', null)
    .select('kakao_sent_at,message');
  if (error) throw storeFail('카톡 — 차지', error);
  const rows = (data ?? []) as { kakao_sent_at: string | null; message: string | null }[];
  if (!rows.length || !rows[0].kakao_sent_at) return null;
  return { sentAt: rows[0].kakao_sent_at, message: rows[0].message ?? '' };
}

/** 내가 차지한 값일 때만 되돌림(카톡을 넣기 **전에** 멈출 때 — 꺼짐·빈 글). 실패는 로그만 */
export async function releaseIssueKakaoClaim(id: string, claimedAt: string, what: string): Promise<void> {
  const iid = parseUuid(id);
  if (!iid || !isSupabaseConfigured()) return;
  const { error } = await createAdminClient()
    .from(ISSUES)
    .update({ kakao_sent_at: null, kakao_error: '' })
    .eq('id', iid)
    .eq('kakao_sent_at', claimedAt);
  if (error) console.warn(`${ASSET_NO_LOG_TAG} kakao_release(${what}) code=${codeOf(error)}`);
}

/** 보낸 뒤 표시만 바꾸기(차지 값이 그대로일 때만) — `kakao_sent_at` 은 다시 쓰지 않습니다 */
export async function markIssueKakaoError(id: string, claimedAt: string, errCode: string): Promise<void> {
  const iid = parseUuid(id);
  if (!iid || !isSupabaseConfigured()) return;
  const { error } = await createAdminClient()
    .from(ISSUES)
    .update({ kakao_error: safeKakaoCode(errCode) })
    .eq('id', iid)
    .eq('kakao_sent_at', claimedAt);
  if (error) console.warn(`${ASSET_NO_LOG_TAG} kakao_mark code=${codeOf(error)}`);
}

/**
 * **확실한 거절**일 때만 — 내가 차지한 값이면 보냄 표시를 되돌리고 까닭 code 를 남김.
 * 0줄(그 사이 바뀜)이면 false → 부르는 쪽이 '모름'으로 다룹니다.
 */
export async function revertIssueKakaoClaim(id: string, claimedAt: string, errCode: string): Promise<boolean> {
  const iid = parseUuid(id);
  if (!iid || !isSupabaseConfigured()) return false;
  const { data, error } = await createAdminClient()
    .from(ISSUES)
    .update({ kakao_sent_at: null, kakao_error: safeKakaoCode(errCode) })
    .eq('id', iid)
    .eq('kakao_sent_at', claimedAt)
    .select('id');
  if (error) {
    console.warn(`${ASSET_NO_LOG_TAG} kakao_revert code=${codeOf(error)}`);
    return false;
  }
  return (data ?? []).length > 0;
}

/** 넣기 성공 — 처리 중 표시만 지움(같은 차지 값일 때만) */
export async function clearIssueKakaoError(id: string, claimedAt: string): Promise<void> {
  const iid = parseUuid(id);
  if (!iid || !isSupabaseConfigured()) return;
  const { error } = await createAdminClient()
    .from(ISSUES)
    .update({ kakao_error: '' })
    .eq('id', iid)
    .eq('kakao_sent_at', claimedAt);
  if (error) console.warn(`${ASSET_NO_LOG_TAG} kakao_clear code=${codeOf(error)}`);
}

/**
 * `[확인함]` — 사람이 카톡방을 보고(outbox 안 부름).
 *  - 모름: expectedSentAt = 화면이 본 값 → 모름 표시만 지움
 *  - 실패·안 보냄인데 📋 글 복사로 직접 보냄: expectedSentAt = null → `kakao_sent_at` 을 지금으로(빈 줄일 때만)
 * 바뀐 줄이 없으면 false(그 사이 상태가 바뀜).
 */
export async function confirmIssueKakao(id: string, expectedSentAt: string | null, by: string): Promise<boolean> {
  ensureConfigured();
  const iid = parseUuid(id);
  if (!iid) return false;
  const now = new Date().toISOString();
  const who = oneLine(by, ASSET_NO_BY_MAX);
  const db = createAdminClient();
  const q =
    expectedSentAt === null
      ? db
          .from(ISSUES)
          .update({ kakao_sent_at: now, kakao_error: '', kakao_confirmed_at: now, kakao_confirmed_by: who })
          .eq('id', iid)
          .is('kakao_sent_at', null)
      : db
          .from(ISSUES)
          .update({ kakao_error: '', kakao_confirmed_at: now, kakao_confirmed_by: who })
          .eq('id', iid)
          .eq('kakao_sent_at', expectedSentAt);
  const { data, error } = await q.select('id');
  if (error) throw storeFail('카톡 확인함', error);
  return (data ?? []).length > 0;
}

/** DB 검사 `^[a-z0-9_]{0,40}$` 를 넘지 않게(우리 code 만 — 글·방 이름·outbox 오류 글 금지) */
function safeKakaoCode(v: unknown): string {
  return String(v ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .slice(0, 40);
}
