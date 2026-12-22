import 'server-only';

/**
 * 영업 확인서 목록 읽기(①③④⑤) — payload 칸은 읽지 않음(목록엔 contacts·items·supplies 로 충분).
 * 범위: ① 최근 120일(처음 받은 날 또는 납품일 기준) + ③ 상태가 출고·취소가 아닌 더 옛날 건.
 * Supabase 는 한 번에 1000줄까지 → 페이지로 끝까지, ③④ 는 id 200개씩 .in (④ 는 그 안에서도 페이지).
 * 칸 계산(칸 수·진행 n/m·다시 확인 필요)은 slots.ts 한 곳(2+3단계 — 진행 m = 장비·모니터·유지보수 칸만).
 * SQL 블록 A 전이면 ③ printed_ver·④ diff_ack 없이 읽음(출력 판·다시 확인 필요는 "모름"으로).
 * 쓰기 없음.
 */
import {
  CALENDAR_TABLE,
  SALES_CONFIRMS_TABLE,
  SALES_CONFIRM_UNITS_TABLE,
  SALES_CONFIRM_WORK_TABLE,
  SALES_IMPORT_STATE_TABLE,
  createAdminClient,
} from '@/lib/supabase/server';
import {
  EMPTY_CONSIGN_PREP,
  confirmDeliveryHints,
  consignPrepOf,
  deliveryInputFromPayload,
  deliveryModeFromPayload,
  isMissingConsignPrepColumn,
  whoGoes,
  withLinkedEventTitle,
  type ConsignPrepState,
  type DeliveryHints,
  type WhoGoes,
} from './deliveryMode';
import { regionWithGuess } from './prepMatch';
import { buildSlotLines, recheckSlotCount, slotItems, slotProgress, toSalesItems, unitRowFromDb } from './slots';
import {
  SALES_CONFIRM_DONE_STATUSES,
  SALES_PREP_SALE_TYPE,
  SALES_STATE_DELETED,
  contactLine,
  importStateFromRow,
  isOtherSalesType,
  isSalePrepCandidate,
  isSalePrepTarget,
  isSalesConfirmStatus,
  safeDocUrl,
  salePrepItemCat,
  salesChangedSince,
  salesTimeToIso,
  type SalesConfirmContacts,
  type SalesConfirmItem,
  type SalesConfirmListResult,
  type SalesConfirmListRow,
  type SalesImportStateRow,
  type SalesUnitRow,
} from './types';

const PREP_PEOPLE_TABLE = 'it_prep_people'; // app/shipment-prep/actions.ts 와 같은 표(그 파일은 상수를 안 내보냄)
const WINDOW_DAYS = 120;
const CHUNK = 200;
const MAX_QTY = 50;

type Supa = ReturnType<typeof createAdminClient>;
type Json = Record<string, unknown>;

/** 표 없음 판정 — 42P01/PGRST205 또는 "does not exist" 류 문구만(권한 오류를 "없음"으로 보지 않음) */
export function isMissingSalesTable(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (!e) return false;
  if (e.code === '42P01' || e.code === 'PGRST205') return true;
  return /does not exist|could not find the table|schema cache/i.test(e.message ?? '');
}

/**
 * SQL 블록 A 칸(④ extra·diff_ack, ③ printed_ver·printed_by)이 아직 없는지 — 좁게만:
 * code 42703(칸 없음)·PGRST204(스키마에 칸 없음) **이면서** 문구에 그 칸 이름이 있을 때만. 권한 오류 등은 그대로 오류.
 * (count head 요청은 오류 본문이 비어 이 판정에 쓰지 말 것)
 */
export function isMissingSalesColumn(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  if (!e) return false;
  if (e.code !== '42703' && e.code !== 'PGRST204') return false;
  return /\b(extra|diff_ack|printed_ver|printed_by)\b/.test(e.message ?? '');
}

const ms = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : NaN);

export function kstTodayYmd(): string {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
}

function shiftYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function chunks<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/** 페이지로 끝까지(1000줄 잘림 방지) */
async function readAllPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

// ───────────── 원본 줄 모양 ─────────────

interface ConfirmDbRow {
  id: string;
  doc_no: string | null;
  ver: number | null;
  type: string | null;
  term: string | null;
  first_saved_at: string | null;
  saved_by: string | null;
  sales_rep: string | null;
  company: string | null;
  address: string | null;
  region: string | null;
  delivery_date: string | null;
  contacts: unknown;
  items: unknown;
  supplies: unknown;
  replace_info: unknown;
  special: string | null;
  doc_url: string | null;
  payload_hash: string | null;
  sales_state: string | null;
  first_seen_at: string;
  changed_at: string | null;
}
const CONFIRM_COLS =
  'id,doc_no,ver,type,term,first_saved_at,saved_by,sales_rep,company,address,region,delivery_date,contacts,items,supplies,replace_info,special,doc_url,payload_hash,sales_state,first_seen_at,changed_at';

interface WorkDbRow {
  confirm_id: string;
  status: string | null;
  processors: string[] | null;
  note: string | null;
  seen_ver: number | null;
  seen_hash: string | null;
  first_opened_at: string | null;
  printed_at: string | null;
  /** SQL 블록 A 전이면 없음 */
  printed_ver?: number | null;
  /** ③ 출고 준비 저장 연결(4-1) — 누가 가는지(DM12) 판정에 씀 */
  prep_event_id?: string | null;
  updated_at: string | null;
}
const WORK_COLS_BASE = 'confirm_id,status,processors,note,seen_ver,seen_hash,first_opened_at,printed_at,prep_event_id,updated_at';
const WORK_COLS_FULL: string = `${WORK_COLS_BASE},printed_ver`;

interface UnitDbRow extends Json {
  confirm_id: string;
}
const UNIT_COLS_BASE = 'id,confirm_id,slot_key,unit_no,asset_id,serial,actual_maker,actual_model,spec_override,updated_at';
/** 블록 A 뒤 — 요청과 다름(diff_ack) 계산 + `＋ 줄 추가` 표시(extra.added — 진행 m 에 추가 줄도 셈, 없으면 "영업에서 빠진 칸"으로 보임) */
const UNIT_COLS_FULL: string = `${UNIT_COLS_BASE},diff_ack,extra`;

const asStr = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const asObj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const clampQty = (v: unknown): number => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(MAX_QTY, n)) : 0;
};

// ───────────── 요약 계산 ─────────────

/** CPU 문구를 짧게: i5-12400 → i5, Ryzen 5 → R5, 그 밖엔 앞 10자 */
export function shortCpu(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  const i = /\bi([3579])\b|\bi([3579])[-\s]?\d{3,5}/i.exec(s);
  if (i) return `i${i[1] ?? i[2]}`;
  const r = /ryzen\s*([3579])/i.exec(s);
  if (r) return `R${r[1]}`;
  const w = /(celeron|pentium|xeon|core\s*ultra)/i.exec(s);
  if (w) return w[1].replace(/\s+/g, '');
  return s.replace(/\s+/g, '').slice(0, 10);
}

function specLine(cat: string, spec: Json): string {
  const g = (k: string) => asStr(spec[k]).replace(/\s+/g, '');
  const inch = g('인치');
  if (!g('CPU') && !g('RAM') && !g('SSD') && !g('HDD')) {
    return inch ? (/\D/.test(inch) ? inch : `${inch}인치`) : '';
  }
  const parts = [shortCpu(asStr(spec.CPU)), g('RAM'), g('SSD') || g('HDD')].filter(Boolean);
  if (inch && /모니터/.test(cat)) parts.push(/\D/.test(inch) ? inch : `${inch}인치`);
  return parts.join('/');
}

interface ReadFlags {
  /** ④ diff_ack 칸이 있음(SQL 블록 A 뒤) — 없으면 "다시 확인 필요"를 모름(0) */
  unitsReady: boolean;
  /** ③ printed_ver 칸이 있음(SQL 블록 A 뒤) — 없으면 출력 판을 모름(printed_at 과 ① changed_at 으로만) */
  printedReady: boolean;
}

/** 영업에서 지운 건의 지운 시각·사람(① payload 의 그 두 칸만 — 목록은 payload 통째로 안 읽음) */
interface DeletedInfo {
  at: string | null;
  by: string;
}

/** ① items(저장된 사본)의 품목 이름 — 판매는 영업 name 이 model 에 들어 있음(2026-12-22 §3-2) */
function saleItemNames(items: unknown): string[] {
  return toSalesItems(items).map((it) => it.model);
}

/**
 * 판매 확인서 품목구분 — 목록이 쓰는 ① items 는 **받을 때 만든 사본**이라 아직 예전('판매')일 수 있음
 * (그날 첫 깊은 받기가 '칸 다시 맞추기'로 고쳐 줌). 그 사이에도 목록이 상세와 같은 종류를 보게 여기서 다시 뽑음.
 * 규칙은 types.salePrepItemCat 한 곳(normalize 와 같은 함수) — 스위치가 꺼져 있으면 '' 가 와서 그대로.
 */
function withSalePrepCats(type: string | null, items: SalesConfirmItem[]): SalesConfirmItem[] {
  if (String(type ?? '').trim() !== SALES_PREP_SALE_TYPE) return items;
  return items.map((it) => {
    const cat = salePrepItemCat(it.model);
    return cat && cat !== it.cat ? { ...it, cat } : it;
  });
}

function buildRow(
  c: ConfirmDbRow,
  work: WorkDbRow | undefined,
  units: SalesUnitRow[],
  flags: ReadFlags,
  deleted: DeletedInfo | undefined,
  /** 출고 준비 대상인지(rowsFor 가 위탁사 칸까지 보고 정함 — 2026-12-22). 안 넘기면 예전처럼 종류로만 */
  prepTarget: boolean = !isOtherSalesType(c.type),
): SalesConfirmListRow {
  const other = !prepTarget;
  const isDeleted = c.sales_state === SALES_STATE_DELETED;
  // 따로 보는 종류(철수·이전·출고 준비가 아닌 판매)는 기기 칸·진행·출력 값을 안 만듦
  // 칸 계산은 slots.ts 한 곳(교체 건에 items 가 비면 after 를 1칸으로)
  const items = other
    ? []
    : withSalePrepCats(
        c.type,
        slotItems({
          items: toSalesItems(c.items),
          replaceInfo: c.replace_info && typeof c.replace_info === 'object' ? (asObj(c.replace_info) as { before: unknown; after: unknown }) : null,
        }),
      );
  if (other) units = [];
  const { lines, orphans } = buildSlotLines(items, units);

  // 품목 요약: 같은 품목구분끼리 합침(영업 수량 그대로)
  const byCat = new Map<string, number>();
  for (const it of items) {
    const q = clampQty(it.qty);
    if (q > 0) byCat.set(asStr(it.cat) || '기타', (byCat.get(asStr(it.cat) || '기타') ?? 0) + q);
  }
  const itemSummary = [...byCat].map(([cat, q]) => `${cat} ${q}`).join(' · ');

  // 사양 요약: ④ spec_override(IT가 고친 칸)가 있으면 그 값 우선
  let specEdited = false;
  const specParts: string[] = [];
  for (const line of lines) {
    const spec: Json = { ...line.item.spec };
    for (const s of line.slots) {
      for (const [k, v] of Object.entries(s.unit?.specOverride ?? {})) {
        const val = asStr(v);
        if (val) {
          spec[k] = val;
          specEdited = true;
        }
      }
    }
    const text = specLine(line.item.cat, spec);
    if (text && !specParts.includes(text)) specParts.push(text);
  }

  // 자산번호·시리얼: 칸 순서 → 영업에서 빠진 칸(검색에 걸리게)
  const ordered = [...lines.flatMap((l) => l.slots.map((s) => s.unit).filter((u): u is SalesUnitRow => !!u)), ...orphans];
  // 진행 n/m — m = 장비·모니터·유지보수 칸만(소프트웨어·기타는 안 셈)
  const progress = slotProgress(lines);

  const supplies = asArr(c.supplies)
    .map(asObj)
    .map((s) => {
      const q = clampQty(s.qty);
      const ch = asStr(s.charge);
      return `${asStr(s.name)}${q > 0 ? ` ${q}` : ''}${ch ? `(${ch})` : ''}`.trim();
    })
    .filter(Boolean);

  const ver = c.ver ?? 0;
  const salesChanged = salesChangedSince(work?.seen_ver, ver);

  // 지역: 영업 값, 비었으면 주소로 추정(영업 웹앱과 같은 regionOf)
  const reg = regionWithGuess(c.region, c.address);

  // 출력 뒤 바뀜: 영업 판이 올랐거나(블록 A 전엔 ① changed_at > printed_at) IT 칸이 출력 뒤에 저장됨
  const printedAt = work?.printed_at ?? null;
  const printedVer = flags.printedReady ? (work?.printed_ver ?? null) : null;
  let printStale = false;
  if (printedAt) {
    const pAt = ms(printedAt);
    printStale =
      (printedVer !== null ? ver > printedVer : ms(c.changed_at) > pAt) || units.some((u) => ms(u.updatedAt) > pAt);
  }

  return {
    id: c.id,
    docNo: c.doc_no ?? '',
    ver,
    deliveryDate: c.delivery_date,
    receivedAt: c.first_saved_at ?? c.first_seen_at,
    status: work && isSalesConfirmStatus(work.status) ? work.status : '접수',
    savedBy: c.saved_by ?? '',
    processors: work?.processors ?? [],
    salesRep: c.sales_rep ?? '',
    type: c.type ?? '',
    term: c.term ?? '',
    company: c.company ?? '',
    region: reg.region,
    // 대표번호가 없으면 IT담당 → 계약담당 → 현장상주(실측 — types.ts contactLine)
    phone: contactLine(asObj(c.contacts) as Partial<SalesConfirmContacts>),
    itemSummary,
    specSummary: specParts.join(' · '),
    specEdited,
    assetIds: ordered.map((u) => u.assetId).filter(Boolean),
    serials: ordered.map((u) => u.serial).filter(Boolean),
    unitsFilled: progress.filled,
    unitsTotal: progress.total,
    suppliesSummary: supplies.join(' · '),
    special: c.special ?? '',
    note: work?.note ?? '',
    isNew: !isDeleted && (!work || !work.first_opened_at),
    salesChanged,
    salesState: c.sales_state ?? '',
    docUrl: safeDocUrl(c.doc_url),
    workUpdatedAt: work?.updated_at ?? null,
    firstSeenAt: c.first_seen_at,
    regionGuessed: reg.guessed,
    // 블록 A 전엔 확인 기록이 없어 모름 → 0
    recheckCount: flags.unitsReady ? recheckSlotCount(lines) : 0,
    printedVer,
    printStale,
    salesDeletedAt: isDeleted ? (deleted?.at ?? null) : null,
    salesDeletedBy: isDeleted ? (deleted?.by ?? '') : '',
    other,
  };
}

/** 정렬: 오늘 이후 납품일 가까운 순 → 지난 건(가까운 과거부터) → 납품일 없음(접수 늦은 순) */
export function sortListRows(rows: SalesConfirmListRow[], today: string): SalesConfirmListRow[] {
  const grp = (r: SalesConfirmListRow) => (!r.deliveryDate ? 2 : r.deliveryDate >= today ? 0 : 1);
  return [...rows].sort((a, b) => {
    const ga = grp(a);
    const gb = grp(b);
    if (ga !== gb) return ga - gb;
    if (ga === 0) return (a.deliveryDate ?? '').localeCompare(b.deliveryDate ?? '') || a.docNo.localeCompare(b.docNo);
    if (ga === 1) return (b.deliveryDate ?? '').localeCompare(a.deliveryDate ?? '') || a.docNo.localeCompare(b.docNo);
    return (b.receivedAt ?? '').localeCompare(a.receivedAt ?? '') || a.docNo.localeCompare(b.docNo);
  });
}

// ───────────── 읽기 ─────────────

async function readWork(supabase: Supa, ids: string[]): Promise<{ map: Map<string, WorkDbRow>; printedReady: boolean }> {
  const run = async (full: boolean) => {
    const out = new Map<string, WorkDbRow>();
    for (const part of chunks(ids, CHUNK)) {
      const { data, error } = await supabase
        .from(SALES_CONFIRM_WORK_TABLE)
        .select(full ? WORK_COLS_FULL : WORK_COLS_BASE)
        .in('confirm_id', part);
      if (error) throw error;
      for (const w of (data ?? []) as unknown as WorkDbRow[]) out.set(w.confirm_id, w);
    }
    return out;
  };
  try {
    return { map: await run(true), printedReady: true };
  } catch (err) {
    if (!isMissingSalesColumn(err)) throw err;
    return { map: await run(false), printedReady: false };
  }
}

async function readUnits(supabase: Supa, ids: string[]): Promise<{ map: Map<string, SalesUnitRow[]>; unitsReady: boolean }> {
  const run = async (full: boolean) => {
    const out = new Map<string, SalesUnitRow[]>();
    for (const part of chunks(ids, CHUNK)) {
      const rows = await readAllPages<UnitDbRow>((from, to) =>
        supabase
          .from(SALES_CONFIRM_UNITS_TABLE)
          .select(full ? UNIT_COLS_FULL : UNIT_COLS_BASE)
          .in('confirm_id', part)
          .order('confirm_id')
          .order('slot_key')
          .order('unit_no')
          .range(from, to) as unknown as PromiseLike<{ data: UnitDbRow[] | null; error: unknown }>,
      );
      for (const r of rows) {
        const u = unitRowFromDb(r);
        const list = out.get(r.confirm_id);
        if (list) list.push(u);
        else out.set(r.confirm_id, [u]);
      }
    }
    return out;
  };
  try {
    return { map: await run(true), unitsReady: true };
  } catch (err) {
    if (!isMissingSalesColumn(err)) throw err;
    return { map: await run(false), unitsReady: false };
  }
}

/** 지운 건의 지운 시각·사람 — payload 통째로 안 읽고 PostgREST 로 그 두 칸만. 못 읽어도 목록은 보여 줌(시각·사람만 빈 값) */
async function readDeletedInfo(supabase: Supa, ids: string[]): Promise<Map<string, DeletedInfo>> {
  const out = new Map<string, DeletedInfo>();
  for (const part of chunks(ids, CHUNK)) {
    const { data, error } = await supabase
      .from(SALES_CONFIRMS_TABLE)
      .select('id,deleted_at:payload->>deletedAt,deleted_by:payload->>deletedBy')
      .in('id', part);
    if (error) {
      console.warn('[sales-confirms] 지운 정보 읽기 실패', (error as { code?: string }).code ?? 'unknown');
      return out;
    }
    for (const r of (data ?? []) as unknown as { id: string; deleted_at: unknown; deleted_by: unknown }[]) {
      out.set(r.id, { at: salesTimeToIso(r.deleted_at), by: asStr(r.deleted_by) });
    }
  }
  return out;
}

/** readDeliveryModes 가 칸만 읽어 만든 payload 모양(deliveryModeFromPayload·deliveryInputFromPayload 에 그대로 넣음) — 서버 안에서만 */
export interface DeliveryPayloadFields {
  consign: unknown;
  shipType: unknown;
  head: unknown;
  title: unknown;
  doc: { consign: unknown; shipType: unknown; head: unknown; title: unknown };
}

export interface DeliveryModeEntry {
  directShip: boolean;
  consignName: string;
  /** 택배·★ 판정 재료(브라우저로 보내지 말 것 — 앞머리글·손 제목 원문) */
  fields: DeliveryPayloadFields;
}

export type DeliveryModesRead = { map: Map<string, DeliveryModeEntry>; failed: boolean };

/**
 * 직송 판정용 세 칸(consign·shipType·head) + 손 제목(title — 2026-12-10 ★ 판정)만 — payload 통째로 안 읽음(F28).
 * 납품은 맨 위, 교체·유지보수·소프트웨어는 doc 안이라 둘 다.
 * 못 읽으면 빈 맵(= 직송 아님으로 보임) — 목록은 뜨고 로그엔 code 만. `failed` 로 알려 줘 화면이 필요하면 안내할 수 있음.
 * 홈 숫자도 같이 씀(export).
 */
export async function readDeliveryModes(supabase: Supa, ids: string[]): Promise<DeliveryModesRead> {
  const map = new Map<string, DeliveryModeEntry>();
  for (const part of chunks(ids, CHUNK)) {
    const { data, error } = await supabase
      .from(SALES_CONFIRMS_TABLE)
      .select(
        'id,t_consign:payload->>consign,t_ship:payload->>shipType,t_head:payload->>head,t_title:payload->>title,d_consign:payload->doc->>consign,d_ship:payload->doc->>shipType,d_head:payload->doc->>head,d_title:payload->doc->>title',
      )
      .in('id', part);
    if (error) {
      console.warn('[sales-confirms] 직송 칸 읽기 실패', (error as { code?: string }).code ?? 'unknown');
      return { map, failed: true };
    }
    type R = {
      id: string;
      t_consign: unknown;
      t_ship: unknown;
      t_head: unknown;
      t_title: unknown;
      d_consign: unknown;
      d_ship: unknown;
      d_head: unknown;
      d_title: unknown;
    };
    for (const r of (data ?? []) as unknown as R[]) {
      const fields: DeliveryPayloadFields = {
        consign: r.t_consign,
        shipType: r.t_ship,
        head: r.t_head,
        title: r.t_title,
        doc: { consign: r.d_consign, shipType: r.d_ship, head: r.d_head, title: r.d_title },
      };
      // doc 에 위탁사가 있으면 doc 쪽, 아니면 맨 위 — deliveryModeFromPayload 의 고르기 그대로(예전 결과와 같음)
      map.set(r.id, { ...deliveryModeFromPayload(fields), fields });
    }
  }
  return { map, failed: false };
}

// ───────────── 택배·퀵·누가 가는지(2026-12-10, 설계 docs/tasks/2026-12-10-delivery-mode-badges.md §7-2 · DM12) ─────────────

const PREP_EVENTS_TABLE = 'it_prep_events'; // 출고 준비 상태(읽기만 — app/shipment-prep/actions.ts 와 같은 표)
const CONSIGN_PREP_COLS = 'event_id,consign_prep,consign_prep_by,consign_prep_at';
const isUuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/**
 * 출고 준비 일정들의 "누가 가는지" 저장값(it_prep_events consign_prep·_by·_at — SQL 블록 W). 줄 없는 일정은 map 에 없음(= 기본값).
 * 칸 없음(DM7 — 42703/PGRST204 + consign_prep)이면 빈 map + columnMissing. 그 밖 오류는 던짐.
 */
export async function readConsignPrepStates(
  supabase: Supa,
  eventIds: readonly (string | null | undefined)[],
): Promise<{ map: Map<string, ConsignPrepState>; columnMissing: boolean }> {
  const map = new Map<string, ConsignPrepState>();
  const ids = [...new Set(eventIds.filter(isUuid))];
  for (const part of chunks(ids, CHUNK)) {
    const { data, error } = await supabase.from(PREP_EVENTS_TABLE).select(CONSIGN_PREP_COLS).in('event_id', part);
    if (error) {
      if (isMissingConsignPrepColumn(error)) return { map: new Map(), columnMissing: true };
      throw error;
    }
    for (const r of (data ?? []) as unknown as { event_id: string }[]) map.set(r.event_id, consignPrepOf(r));
  }
  return { map, columnMissing: false };
}

/** 확인서 쪽 입력 — 서버가 이미 읽은 ① 칸(없으면 그 칸은 안 봄) */
export interface DeliveryHintConfirm {
  id: string;
  /** ① type — 따로 보는 종류(판매·철수·이전)는 판정 안 함, 유지보수는 위탁사 안 봄 */
  type?: string | null;
  special?: string | null;
  address?: string | null;
  /** ① items(이미 읽었으면 — 품목 설치장소·요청사항에서 택배 찾기). 없으면 안 봄 */
  items?: unknown;
  /** ① delivery_date — 판매가 출고 준비 대상인지 볼 때만(SALES_PREP_SALE_FROM). 안 넘기면 날짜 제한이 걸린 판매는 대상이 아님 */
  delivery_date?: string | null;
}

/**
 * 확인서 하나의 영업 쪽 배송 단서(저장 연결 일정 반영 전) — readDeliveryModes 의 칸 + ① 칸(DB 안 읽음).
 * 목록·상세·📋 배지(prepLink)·setConsignPrep 다시 판정이 같이 씀(같은 값). 판정 자체는 deliveryMode.confirmDeliveryHints.
 */
export function salesDeliveryHints(c: DeliveryHintConfirm, fields: DeliveryPayloadFields | null | undefined): DeliveryHints {
  const places = c.items === undefined ? [] : toSalesItems(c.items).map((it) => it.place);
  return confirmDeliveryHints({
    ...deliveryInputFromPayload(fields ?? null),
    special: c.special ?? '',
    address: c.address ?? '',
    places,
    kind: c.type ?? '',
  });
}

export interface ConfirmDelivery {
  /** 저장 연결 일정이 있으면 ★ 만 그 일정 제목 기준(withLinkedEventTitle) */
  hints: DeliveryHints;
  who: WhoGoes;
  /** 저장 연결 일정 id(③ prep_event_id) — 없으면 null */
  eventId: string | null;
  /** 그 일정의 저장값(연결 없으면 null) */
  consignPrep: ConsignPrepState | null;
}

/**
 * 확인서마다 배송 단서 + 누가 가는지(DM12) — 목록(rowsFor)·홈(준비 안 끝남)·재고 예측(notOurs)이 이것 하나만 부름(같은 값).
 *   ① 영업 칸(readDeliveryModes — 이미 읽었으면 pre 로 넘김) → salesDeliveryHints
 *   ② ③ prep_event_id 가 있는 확인서: 그 일정 id·title(캘린더) + it_prep_events 저장값 → withLinkedEventTitle + whoGoes(저장값)
 *   ③ 없으면 영업 제목 ★ 기본값(저장값 '')
 * 따로 보는 종류는 map 에 없음(2026-12-22 — 출고 준비 대상인 판매는 들어옴). ① 칸을 못 읽으면 map 비고 failed(= 그 건은 보통 건으로 셈 — 직송과 같은 규칙).
 * 연결 일정·저장값을 못 읽으면 영업 제목 기본값으로(로그 code 만, failed). 칸 없음(SQL 블록 W 전)은 저장값 '' 로(실패 아님).
 */
export async function readDeliveryHints(
  supabase: Supa,
  confirms: readonly DeliveryHintConfirm[],
  workRows: ReadonlyMap<string, { prep_event_id?: string | null }>,
  pre?: DeliveryModesRead,
): Promise<{ map: Map<string, ConfirmDelivery>; modes: DeliveryModesRead; failed: boolean }> {
  // 판매는 위탁사 칸(consign)을 읽어야 최종 판정이 되는데 그 칸을 읽을 id 를 여기서 고름 → 위탁사 빼고 본 어림(후보)으로 먼저 읽음
  const saleInput = (c: DeliveryHintConfirm) => ({
    type: c.type,
    deliveryDate: c.delivery_date ?? null,
    itemNames: saleItemNames(c.items),
  });
  const candidates = confirms.filter((c) => !isOtherSalesType(c.type) || isSalePrepCandidate(saleInput(c)));
  const modes = pre ?? (await readDeliveryModes(supabase, candidates.map((c) => c.id)));
  const map = new Map<string, ConfirmDelivery>();
  if (modes.failed) return { map, modes, failed: true };
  // 위탁사 칸을 보고 최종 판정 — 칸을 못 읽은 판매(map 에 없음)는 출고 준비 대상으로 안 봄
  const list = candidates.filter((c) => {
    if (!isOtherSalesType(c.type)) return true;
    const m = modes.map.get(c.id);
    return !!m && isSalePrepTarget({ ...saleInput(c), consignName: m.consignName, directShip: m.directShip });
  });

  const linkedOf = (id: string): string | null => {
    const v = workRows.get(id)?.prep_event_id;
    return isUuid(v) ? v.toLowerCase() : null;
  };
  const eventIds = [...new Set(list.map((c) => linkedOf(c.id)).filter((v): v is string => !!v))];
  const titles = new Map<string, string>();
  let states = new Map<string, ConsignPrepState>();
  let columnMissing = false;
  let failed = false;
  if (eventIds.length) {
    try {
      const [cal, prep] = await Promise.all([
        (async () => {
          const out = new Map<string, string>();
          for (const part of chunks(eventIds, CHUNK)) {
            const { data, error } = await supabase.from(CALENDAR_TABLE).select('id,title').in('id', part);
            if (error) throw error;
            for (const r of (data ?? []) as { id: string; title: string | null }[]) out.set(String(r.id).toLowerCase(), r.title ?? '');
          }
          return out;
        })(),
        readConsignPrepStates(supabase, eventIds),
      ]);
      for (const [k, v] of cal) titles.set(k, v);
      states = prep.map;
      columnMissing = prep.columnMissing;
    } catch (err) {
      failed = true;
      titles.clear();
      states = new Map();
      console.warn('[sales-confirms] 출고 준비 연결 일정·누가 가는지 읽기 실패', (err as { code?: string } | null)?.code ?? 'unknown');
    }
  }

  for (const c of list) {
    const entry = modes.map.get(c.id);
    const base = salesDeliveryHints(c, entry?.fields);
    const eventId = linkedOf(c.id);
    // 일정 줄을 못 찾음(지워짐·못 읽음)이면 영업 제목 기본값 — 저장값도 그 일정 것이라 같이 안 씀
    const title = eventId ? titles.get(eventId) : undefined;
    const hints = title !== undefined ? withLinkedEventTitle(base, title) : base;
    const consignPrep =
      eventId && title !== undefined ? (columnMissing ? consignPrepOf(null, true) : (states.get(eventId) ?? EMPTY_CONSIGN_PREP)) : null;
    map.set(c.id, { hints, who: whoGoes(hints, consignPrep?.value ?? ''), eventId: title !== undefined ? eventId : null, consignPrep });
  }
  return { map, modes, failed };
}

async function rowsFor(supabase: Supa, confirms: ConfirmDbRow[]): Promise<SalesConfirmListRow[]> {
  const ids = confirms.map((c) => c.id);
  const deletedIds = confirms.filter((c) => c.sales_state === SALES_STATE_DELETED).map((c) => c.id);
  // 판매가 출고 준비 대상인지는 위탁사 칸(consign)을 봐야 앎 — 그 후보까지 같이 읽음(질의 수는 그대로, id 만 몇 개 늘어남)
  const saleInput = (c: ConfirmDbRow) => ({ type: c.type, deliveryDate: c.delivery_date, itemNames: saleItemNames(c.items) });
  // 철수·이전과 출고 준비 후보가 아닌 판매는 직송 판정 대상이 아님
  const modeIds = confirms.filter((c) => !isOtherSalesType(c.type) || isSalePrepCandidate(saleInput(c))).map((c) => c.id);
  const [work, units, deleted, modes] = await Promise.all([
    readWork(supabase, ids),
    readUnits(supabase, ids),
    readDeletedInfo(supabase, deletedIds),
    readDeliveryModes(supabase, modeIds),
  ]);
  // 택배·★·누가 가는지 — ③ 저장 연결 일정의 제목·저장값(연결된 것만 읽음). ① 칸은 위에서 읽은 것 그대로
  const delivery = await readDeliveryHints(supabase, confirms, work.map, modes);
  const flags: ReadFlags = { unitsReady: units.unitsReady, printedReady: work.printedReady };
  return confirms.map((c) => {
    const mode = modes.map.get(c.id);
    // 출고 준비 대상 = 출고 준비 종류 or 조건을 다 채운 판매(위탁사 칸을 못 읽었으면 판매는 아님 — isSalePrepTarget)
    const prepTarget =
      !isOtherSalesType(c.type) || (!!mode && isSalePrepTarget({ ...saleInput(c), consignName: mode.consignName, directShip: mode.directShip }));
    const row = buildRow(c, work.map.get(c.id), units.map.get(c.id) ?? [], flags, deleted.get(c.id), prepTarget);
    row.directShip = !row.other && !!mode?.directShip;
    row.consignName = mode?.consignName ?? '';
    const d = row.other ? undefined : delivery.map.get(c.id);
    if (d) {
      row.delivery = d.hints;
      row.who = d.who;
    }
    return row;
  });
}

/** 시트 비교용: 고른 id 의 목록 줄(payload 없음) */
export async function loadListRowsByIds(ids: string[]): Promise<SalesConfirmListRow[]> {
  const supabase = createAdminClient();
  const unique = [...new Set(ids.filter(Boolean))].slice(0, 2000);
  const confirms: ConfirmDbRow[] = [];
  for (const part of chunks(unique, CHUNK)) {
    const { data, error } = await supabase.from(SALES_CONFIRMS_TABLE).select(CONFIRM_COLS).in('id', part);
    if (error) throw error;
    confirms.push(...((data ?? []) as ConfirmDbRow[]));
  }
  return rowsFor(supabase, confirms);
}

export async function readImportStateRow(supabase: Supa) {
  const { data, error } = await supabase.from(SALES_IMPORT_STATE_TABLE).select('*').eq('id', 'main').maybeSingle();
  if (error) return null; // 상태 줄을 못 읽어도 목록은 보여 줌
  return importStateFromRow(data as SalesImportStateRow | null);
}

async function readPeople(supabase: Supa): Promise<string[]> {
  const { data, error } = await supabase.from(PREP_PEOPLE_TABLE).select('name').eq('is_active', true).order('sort_order').order('name');
  if (error) return [];
  return ((data ?? []) as { name: string }[]).map((p) => p.name).filter(Boolean);
}

export async function loadSalesConfirmList(): Promise<SalesConfirmListResult> {
  try {
    const supabase = createAdminClient();
    const today = kstTodayYmd();
    const cutoff = shiftYmd(today, -WINDOW_DAYS);
    const cutoffIso = new Date(`${cutoff}T00:00:00+09:00`).toISOString();

    // ① 최근 120일(처음 받은 날 또는 납품일)
    const recent = await readAllPages<ConfirmDbRow>((from, to) =>
      supabase
        .from(SALES_CONFIRMS_TABLE)
        .select(CONFIRM_COLS)
        .or(`first_seen_at.gte.${cutoffIso},delivery_date.gte.${cutoff}`)
        .order('id')
        .range(from, to),
    );
    const have = new Set(recent.map((r) => r.id));

    // 더 옛날 건 중 ③ 상태가 출고·취소가 아닌 것(처리 중이던 건이 사라지지 않게)
    const doneList = SALES_CONFIRM_DONE_STATUSES.map((s) => `"${s}"`).join(',');
    const openWork = await readAllPages<{ confirm_id: string }>((from, to) =>
      supabase.from(SALES_CONFIRM_WORK_TABLE).select('confirm_id').not('status', 'in', `(${doneList})`).order('confirm_id').range(from, to),
    );
    const olderIds = openWork.map((w) => w.confirm_id).filter((id) => !have.has(id));
    const older: ConfirmDbRow[] = [];
    for (const part of chunks(olderIds, CHUNK)) {
      const { data, error } = await supabase.from(SALES_CONFIRMS_TABLE).select(CONFIRM_COLS).in('id', part);
      if (error) throw error;
      older.push(...((data ?? []) as ConfirmDbRow[]));
    }

    const [rows, importState, people] = await Promise.all([
      rowsFor(supabase, [...recent, ...older]),
      readImportStateRow(supabase),
      readPeople(supabase),
    ]);
    return {
      ok: true,
      data: {
        rows: sortListRows(rows, today),
        importState,
        people,
        rangeLabel: `최근 ${WINDOW_DAYS}일 + 아직 안 끝난 옛 건`,
        hasKey: Boolean(process.env.SALES_EXPORT_KEY),
      },
    };
  } catch (err) {
    if (isMissingSalesTable(err)) return { ok: false, missingTable: true };
    // 원문·연락처가 섞일 수 있어 코드만 로그에 남김
    console.warn('[sales-confirms] 목록 읽기 실패', (err as { code?: string } | null)?.code ?? 'unknown');
    return { ok: false, error: '영업 확인서 목록을 못 읽었어요. 잠시 뒤 다시 열어 주세요.' };
  }
}
