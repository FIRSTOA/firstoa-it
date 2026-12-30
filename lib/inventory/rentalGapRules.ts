/**
 * 임대중인데 IT재고에 없는 기기 — 점검(①) 순수 규칙.
 * 설계 docs/tasks/2026-12-16-rental-to-stock-register.md §4.
 *
 * **순수 함수만** — Supabase·구글시트·works 를 부르지 않습니다(읽기는 rentalGapSource.ts 한 곳).
 * 실행 import 는 **import 가 거의 없는 순수 파일만** 씁니다(지금 다섯 개 — 순환 없음).
 * ※ 그 import 들이 별칭 `@/` 를 쓰므로 `node --experimental-strip-types` 로 **이 파일을 바로는 못 돌립니다**
 *   (별칭을 푸는 로더가 필요). 값 한두 개만 시험하려면 import 0 인 `assetIdDup.ts` 처럼 더 아래 파일로 내려가세요.
 *
 * 쓰는 곳: lib/inventory/rentalGapSource.ts(서버) · components/rentals/RentalStockGapBox.tsx(화면).
 */
import { singleAssetKey, hasManyAssetIds } from '@/lib/pcLifecycle/rules';
import { rentalItemToCategory } from '@/lib/rentals/spec';
import { overhaulAssetKey } from '@/lib/overhaulSpec/config';
import { isOddAssetId } from '@/lib/inventory/assetIdDup';
import { inventoryCreateToDb } from '@/lib/inventory/config';

/** 이번 점검이 보는 품목 — 사용자가 말한 세 가지만(빔프로젝트·기타주변기기는 숫자만 따로 셈) */
export const GAP_CATEGORIES = ['데스크탑', '노트북', '모니터'] as const;
export type GapCategory = (typeof GAP_CATEGORIES)[number];

/** 자산번호 꼴 — lib/works/client.ts 가 쓰는 꼴과 같게(대문자로 바꾼 뒤) */
const ASSET_ID_RE = /^[A-Z0-9._-]{1,30}$/;

/**
 * 글자·숫자가 하나도 없는 열쇠(`-` · `.` · `_--` 류)는 자산번호로 보지 않습니다.
 * works 자산번호 칸에 `-` 만 적힌 줄이 있으면 ASSET_ID_RE 는 통과해 **자산번호가 `-` 인 줄**을 IT재고에 만들 뻔했습니다
 * (2026-12-17 등록 범위를 셋으로 넓히며 Node 시험에서 잡음). `미부착`·`위탁` 은 한글이라 ASSET_ID_RE 가 이미 막습니다.
 */
const HAS_ALNUM_RE = /[A-Z0-9]/;

/** 임대중 판정 — lib/pcLifecycle/load.ts 와 같은 규칙(글자 사본을 새로 만들지 말 것) */
export function isRenting(rentalStatus: string): boolean {
  return /임대\s*중/.test(String(rentalStatus ?? ''));
}

/** 브라우저로 가는 works 한 줄 — 연락처·금액·주소는 들어 있지 않음(서버가 칸 이름을 적어 옮겨 담음) */
export type GapRentalLine = {
  /** 맞추는 열쇠(overhaulAssetKey). '' = 번호가 비었거나 여러 개 */
  key: string;
  /** 보여 주는 자산번호 원문(앞뒤 공백만 뗌) */
  assetId: string;
  category: GapCategory | '';
  name: string;
  seq: string;
  model: string;
  maker: string;
  serial: string;
  /** 납품/교체일 YYYY-MM-DD ('' = 모름) */
  delivery: string;
};

/** 등록 대상이 못 되는 까닭 */
export type GapIssueKind = 'no_asset_id' | 'many_asset_ids' | 'bad_format' | 'odd_asset_id' | 'dup_in_works';

export const GAP_ISSUE_LABEL: Record<GapIssueKind, string> = {
  no_asset_id: '자산번호가 비어 있어요',
  many_asset_ids: '한 칸에 자산번호가 여러 개예요',
  bad_format: '자산번호 꼴이 이상해요',
  odd_asset_id: '자산번호에 영문이 없어요(0 · 1234 같은 값)',
  dup_in_works: '임대리스트에 같은 번호가 여러 줄 있어요',
};

export type GapIssue = { kind: GapIssueKind; lines: GapRentalLine[] };

/** IT재고에는 있는데 위치가 임대중이 아닌 기기(이번엔 보여만 줌 — 안 바꿈) */
export type GapElsewhere = { line: GapRentalLine; location: string; status: string };

/** 입고완료인데 IT재고에 줄이 없는 입고 대장 줄(일괄 수정 구멍 — 고치는 길이 다름) */
export type GapReceivingRow = {
  id: string;
  seq: number;
  assetId: string;
  category: string;
  model: string;
  /** 입고완료 시각이 비어 있는지(일괄 수정으로 상태만 바뀐 표시) */
  noCompletedAt: boolean;
};

export type RentalGapResult = {
  /** 읽은 때(ISO) */
  readAt: string;
  /** 임대중인 IT 기기(세 품목) 줄 수 */
  rentedTotal: number;
  /** 임대중이지만 세 품목이 아닌 줄 수(빔프로젝트·그 밖) */
  outOfScope: number;
  /** rental_status 글자별 줄 수 — "임대중 판정이 맞나"를 눈으로 보는 용도 */
  statusCounts: { text: string; n: number }[];
  /** ⬅ 핵심: IT재고 5탭 어디에도 줄이 없는 기기 */
  missing: GapRentalLine[];
  missingByCategory: Record<GapCategory, number>;
  /** IT재고에 있는데 위치가 임대중이 아님 */
  elsewhere: GapElsewhere[];
  elsewhereByLocation: { location: string; n: number }[];
  /** 등록 대상이 못 되는 줄 */
  issues: GapIssue[];
  /** 못 읽은 IT재고 탭 이름 — 그 품목은 "없음"이 아니라 "모름" */
  failedTabs: string[];
  /** 못 읽은 탭 때문에 판정을 못 한 기기 수(품목별) */
  unsureByCategory: { category: GapCategory; n: number }[];
  /** 입고 대장 쪽 구멍(보여만 줌) */
  receiving: { n: number; rows: GapReceivingRow[]; failed: boolean };
};

const trim = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());

/** works 줄 하나 → 보여 줄 모양(품목이 세 가지가 아니면 category '') */
export function lineFromWorks(row: Record<string, unknown>): GapRentalLine {
  const rawId = trim(row.asset_code);
  const cat = rentalItemToCategory(trim(row.item_category ?? row.item), trim(row.model_name));
  return {
    key: singleAssetKey(rawId),
    assetId: rawId.slice(0, 40),
    category: (GAP_CATEGORIES as readonly string[]).includes(cat) ? (cat as GapCategory) : '',
    name: trim(row.name).slice(0, 60),
    seq: trim(row.classification_number).slice(0, 20),
    model: trim(row.model_name).slice(0, 60),
    maker: trim(row.manufacturer).slice(0, 40),
    serial: trim(row.device_sn).slice(0, 40),
    delivery: ymd(row.delivery_or_replacement_date),
  };
}

/** 날짜 칸 → YYYY-MM-DD ('' = 못 읽음). 시간대 계산 없이 글자에서 꺼냄 */
function ymd(v: unknown): string {
  const s = trim(v);
  const m = s.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

/** 번호 꼴이 쓸 만한지 — 대문자로 바꾼 열쇠 기준 */
export function looksLikeAssetId(key: string): boolean {
  return ASSET_ID_RE.test(key) && HAS_ALNUM_RE.test(key);
}

/** IT재고 쪽 한 줄(필요한 칸만 — 서버가 Asset 에서 옮겨 담음) */
export type StockKeyRow = { key: string; location: string; status: string; category: string };

export type BuildInput = {
  readAt: string;
  /** works 임대중·임대예정… 전부(활성 줄) */
  worksRows: readonly Record<string, unknown>[];
  /** IT재고 5탭에서 뽑은 열쇠 목록 */
  stock: readonly StockKeyRow[];
  /** 못 읽은 탭 이름(품목 이름과 같음) */
  failedTabs: readonly string[];
  receiving: { rows: readonly GapReceivingRow[]; failed: boolean };
};

/** 목록에 담는 최대 줄 수(브라우저로 가는 양을 막음 — 숫자는 전부 셈). `missing` 은 아래 품목별 상한을 씀 */
export const GAP_LIST_MAX = 500;

/**
 * `missing` 목록은 **품목마다** 이만큼까지.
 * 2026-12-17: 전체 500줄로 자르면 품목 순(데스크탑→노트북→모니터)이라 **모니터가 통째로 빠지고**
 * 노트북도 뒤가 잘려(실측 데스크탑 372 + 노트북 128 = 500) 그 품목은 등록할 수가 없었습니다.
 * 한 번에 20대만 등록하므로 품목마다 이 정도면 열 묶음 분량이고, 다 쓰면 `🔄 다시 점검` 으로 다음 줄이 나옵니다.
 */
export const GAP_LIST_PER_CATEGORY = 200;

/** 품목마다 앞 GAP_LIST_PER_CATEGORY 줄만(이미 품목 순으로 정렬된 목록을 받음) */
function limitPerCategory(lines: readonly GapRentalLine[]): GapRentalLine[] {
  const seen = new Map<string, number>();
  const out: GapRentalLine[] = [];
  for (const line of lines) {
    const n = (seen.get(line.category) ?? 0) + 1;
    seen.set(line.category, n);
    if (n <= GAP_LIST_PER_CATEGORY) out.push(line);
  }
  return out;
}

export function buildRentalGap(input: BuildInput): RentalGapResult {
  // ── works 줄 정리
  const statusCount = new Map<string, number>();
  const active: { line: GapRentalLine; renting: boolean }[] = [];
  for (const row of input.worksRows) {
    const statusText = trim(row.rental_status ?? row.status) || '(빈칸)';
    statusCount.set(statusText, (statusCount.get(statusText) ?? 0) + 1);
    const renting = isRenting(trim(row.rental_status ?? row.status));
    active.push({ line: lineFromWorks(row), renting });
  }

  const rented = active.filter((a) => a.renting);
  const inScope = rented.filter((a) => a.line.category !== '');
  const outOfScope = rented.length - inScope.length;

  // ── works 안에서 같은 열쇠가 여러 줄인지(한 대인지 두 대인지 모름 → 등록 대상 아님)
  const keyCount = new Map<string, number>();
  for (const a of inScope) if (a.line.key) keyCount.set(a.line.key, (keyCount.get(a.line.key) ?? 0) + 1);

  // ── IT재고 열쇠 맵
  const stockByKey = new Map<string, StockKeyRow>();
  for (const s of input.stock) if (s.key && !stockByKey.has(s.key)) stockByKey.set(s.key, s);

  const failedSet = new Set(input.failedTabs);

  const missing: GapRentalLine[] = [];
  const missingByCategory: Record<GapCategory, number> = { 데스크탑: 0, 노트북: 0, 모니터: 0 };
  const elsewhere: GapElsewhere[] = [];
  const elsewhereLoc = new Map<string, number>();
  const unsure = new Map<GapCategory, number>();
  const issueLines: Record<GapIssueKind, GapRentalLine[]> = {
    no_asset_id: [],
    many_asset_ids: [],
    bad_format: [],
    odd_asset_id: [],
    dup_in_works: [],
  };

  for (const { line } of inScope) {
    const cat = line.category as GapCategory;
    // 번호가 쓸 만한지 먼저
    if (!line.key) {
      if (hasManyAssetIds(line.assetId)) issueLines.many_asset_ids.push(line);
      else issueLines.no_asset_id.push(line);
      continue;
    }
    if (!looksLikeAssetId(line.key)) {
      issueLines.bad_format.push(line);
      continue;
    }
    // 영문이 하나도 없는 번호(`0`·`1234`)는 **등록 대상에서 뺍니다**(2026-12-30 사용자 "자산번호 0이나
    // 미부착 같은 확인안되는거 빼고"). 겹침 판정(assetIdDup)에서는 일부러 안 빼지만, 새 줄을 **만드는**
    // 쪽은 되돌리기 어려워 여기서 막고 사람에게 보여 줍니다. 판정은 `isOddAssetId` 한 곳 — 사본 금지.
    if (isOddAssetId(line.key)) {
      issueLines.odd_asset_id.push(line);
      continue;
    }
    if ((keyCount.get(line.key) ?? 0) > 1) {
      issueLines.dup_in_works.push(line);
      continue;
    }
    const hit = stockByKey.get(line.key);
    if (hit) {
      if (hit.location !== '임대중') {
        elsewhere.push({ line, location: hit.location || '(빈칸)', status: hit.status });
        const k = hit.location || '(빈칸)';
        elsewhereLoc.set(k, (elsewhereLoc.get(k) ?? 0) + 1);
      }
      continue;
    }
    // 못 읽은 탭이 있으면 "없음"이 아니라 "모름" — 그 품목 탭이 실패했을 때만
    if (failedSet.has(cat)) {
      unsure.set(cat, (unsure.get(cat) ?? 0) + 1);
      continue;
    }
    missing.push(line);
    missingByCategory[cat] += 1;
  }

  const issues: GapIssue[] = (Object.keys(issueLines) as GapIssueKind[])
    .filter((k) => issueLines[k].length > 0)
    .map((k) => ({ kind: k, lines: issueLines[k].slice(0, GAP_LIST_MAX) }));

  return {
    readAt: input.readAt,
    rentedTotal: inScope.length,
    outOfScope,
    statusCounts: [...statusCount.entries()]
      .map(([text, n]) => ({ text, n }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 12),
    missing: limitPerCategory(sortLines(missing)),
    missingByCategory,
    elsewhere: elsewhere.slice(0, GAP_LIST_MAX),
    elsewhereByLocation: [...elsewhereLoc.entries()]
      .map(([location, n]) => ({ location, n }))
      .sort((a, b) => b.n - a.n),
    issues,
    failedTabs: [...failedSet],
    unsureByCategory: [...unsure.entries()].map(([category, n]) => ({ category, n })),
    receiving: { n: input.receiving.rows.length, rows: input.receiving.rows.slice(0, GAP_LIST_MAX), failed: input.receiving.failed },
  };
}

/** 품목 → 거래처 → 자산번호 차례로(사람이 보기 좋게) */
function sortLines(lines: GapRentalLine[]): GapRentalLine[] {
  const order: Record<string, number> = { 데스크탑: 0, 노트북: 1, 모니터: 2 };
  return [...lines].sort(
    (a, b) =>
      (order[a.category] ?? 9) - (order[b.category] ?? 9) ||
      a.name.localeCompare(b.name, 'ko') ||
      a.assetId.localeCompare(b.assetId),
  );
}

// ───────── ② 등록(IT재고 시트에 새 줄 만들기) — 순수 타입·상수 ─────────
// 설계 §6. 실제 쓰기는 lib/inventory/rentalGapRegister.ts 한 곳(server-only),
// 서버 액션은 app/rentals/stockGapActions.ts registerRentalGapAssets, 화면은 components/rentals/RentalStockGapBox.tsx.
// 여기(순수)에는 화면·서버가 같이 쓰는 **글자·숫자·모양**만 둡니다 — 시트·DB·works 를 부르지 않습니다.

/**
 * 등록할 수 있는 품목 — **데스크탑 · 노트북 · 모니터 셋**(2026-12-17 사용자 "임대리스트 기기 등록 시작해").
 * 처음(2026-12-16)엔 데스크탑만이었고, 데스크탑 묶음을 확인한 뒤 셋으로 넓혔습니다.
 * 셋은 `formulaFill.AUTO_ROLES` 의 FormulaCategory 와 **같은 목록**이어야 합니다 — 그 밖의 탭은 자동 수식 칸이 없어
 * 새 줄의 구분·품목·업체명·종료일이 영영 빕니다(빔프로젝트·기타주변기기는 지금도 ①에서 아예 안 셉니다).
 * **한 번에 한 품목씩** 만듭니다(화면이 품목 칩을 고르게 함) — 서버는 섞여 와도 품목마다 따로 처리합니다.
 */
export const REGISTER_CATEGORIES = ['데스크탑', '노트북', '모니터'] as const satisfies readonly GapCategory[];

/** 그 품목을 등록할 수 있는지 — 화면·서버가 같이 보는 한 곳 */
export function canRegisterCategory(c: string): c is GapCategory {
  return (REGISTER_CATEGORIES as readonly string[]).includes(c);
}

/** 안내 글에 쓰는 품목 이름(예: `데스크탑·노트북·모니터`) */
export const REGISTER_CATEGORY_TEXT = REGISTER_CATEGORIES.join('·');

/** 한 요청에서 새로 만드는 최대 대수(**구글시트 길일 때**) — 시트 쓰기 분당 60회를 앱 전체가 같이 씀 */
export const REGISTER_BATCH_MAX = 20;

/** 화면이 보낸 열쇠를 몇 개까지 볼지(그 뒤는 아예 안 봄 — 응답이 커지지 않게) */
export const REGISTER_INPUT_MAX = 200;

/** 기기 사이 쉼(ms, **구글시트 길일 때**) — 다른 사람 화면이 시트를 못 읽는 일이 없게 */
export const REGISTER_REST_MS = 1200;

/**
 * ★ ③ W-F1 뒤 — 등록 세 품목이 **전부 앱 DB 길**이면 이 길은 구글시트를 한 번도 부르지 않습니다
 * (`rentalGapRegister` 의 `needSheetGuard` 와 **같은 판정**). 그래서 바로 위 두 한도의 까닭
 * (시트 쓰기 분당 60회 · 다른 사람이 시트를 못 읽는 일)이 통째로 사라집니다.
 *
 * 아래 세 함수는 **지금 길을 보고** 값을 고릅니다 — `INVENTORY_DB_WRITE_SCOPES` 에서 `'create'` 를 빼거나
 * `INVENTORY_DB_WRITE_CATEGORIES` 에서 품목을 빼면 **저절로 예전 값**으로 돌아갑니다(되돌리기 한 줄).
 */
export function registerAllToDb(): boolean {
  return REGISTER_CATEGORIES.every((c) => inventoryCreateToDb(c));
}

/** 앱 DB 길일 때 한 요청 최대 대수 — 드는 것은 Supabase 왕복뿐(기기당 2~3번, 100대면 15초쯤) */
export const REGISTER_BATCH_MAX_DB = 100;

/** 지금 길에서 한 요청 최대 대수 — 화면·서버가 **같이** 보는 한 곳 */
export function registerBatchMax(): number {
  return registerAllToDb() ? REGISTER_BATCH_MAX_DB : REGISTER_BATCH_MAX;
}

/** 지금 길에서 기기 사이 쉼(ms) — 앱 DB 길이면 쉬지 않습니다 */
export function registerRestMs(): number {
  return registerAllToDb() ? 0 : REGISTER_REST_MS;
}

/**
 * 묶음이 끝난 뒤 다시 누를 수 있을 때까지(초).
 * ★ 0 으로 두지 말 것 — 사람이 **결과를 보고** 다음으로 가게 하는 장치입니다(자동 연속 금지, 설계 §6-3 ⓕ).
 */
export function registerCooldownSec(): number {
  return registerAllToDb() ? 10 : 60;
}

/** 확인 창에 사람이 직접 치는 글자 — 서버가 이것과 같을 때만 만듦 */
export const REGISTER_CONFIRM_TEXT = '등록';

/**
 * 새 줄 비고 머리 — 늘 이 여섯 글자로 시작합니다.
 * `새기기`(구매입고 표시 — deriveIsNew) · `yy.mm.dd` 꼴 날짜(반출 '다시 나감' 판정 SEG_DATE_RE) 로 시작하지 말 것(설계 §8 ②③).
 */
export const REGISTER_REMARK = '임대리스트 등록';

/**
 * 새 줄 비고 전체 — `임대리스트 등록 · <업체명>`(2026-12-30 사용자 "임대 나간 업체도 비고란에 적으면 되").
 *
 * ★ 비고는 **글자로 잘라 읽는 칸**이라(출고·회수 판정) 업체명을 그대로 붙이지 않습니다:
 *   - `/` 는 토막 구분자(historySegments) → 공백
 *   - `*` 는 악성 표시(deriveMalicious) → 공백
 *   - 제어문자·줄바꿈 → 공백, 겹친 공백은 한 칸, 30자까지
 * 머리가 늘 `임대리스트 등록` 이라 SEG_DATE_RE(yy.mm.dd)·`새기기` 판정에는 걸리지 않습니다.
 * 업체명이 비면 **예전과 글자까지 같은** `임대리스트 등록`.
 */
export function registerRemarkFor(clientName: string): string {
  const name = String(clientName ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[/*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 30)
    .trim();
  return name ? `${REGISTER_REMARK} · ${name}` : REGISTER_REMARK;
}

/** 자산 이력(asset_movements) 메모 머리 — `신규 등록`·`구매입고`·`렌탈입고`·`출고 준비 완료 보고 — ` 와 안 겹침(설계 §6-3) */
export const REGISTER_MEMO_HEAD = '임대리스트 등록 — 임대중';

/** 메모에 섞이면 안 되는 말(works 거래처명에 우연히 들어 있어도 집계가 오해하지 않게) */
const MEMO_BAN_RE = /신규\s*등록|구매입고|렌탈입고|출고 준비 완료 보고/g;

function memoSafe(s: string): string {
  return String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(MEMO_BAN_RE, '').replace(/\s+/g, ' ').trim();
}

/**
 * 자산 이력 메모 — `임대리스트 등록 — 임대중 · OO상사 · 순번 12 · 납품 2024-05-01`.
 * 거래처명·순번·납품일은 **앱 안 기록에만** 들어갑니다(시트 비고에는 안 들어감). 날짜는 `YYYY-MM-DD` 로만(§8 ③).
 */
export function registerMovementMemo(line: Pick<GapRentalLine, 'name' | 'seq' | 'delivery'>): string {
  const parts = [REGISTER_MEMO_HEAD];
  const name = memoSafe(line.name).slice(0, 40);
  if (name) parts.push(name);
  const seq = memoSafe(line.seq).slice(0, 20);
  if (seq) parts.push(`순번 ${seq}`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(line.delivery ?? ''))) parts.push(`납품 ${line.delivery}`);
  return parts.join(' · ');
}

/**
 * 화면 → 서버로 보내는 것은 **자산번호 열쇠 목록과 확인 문구뿐**.
 * 모델·제조사·시리얼·품목·위치는 서버가 등록 직전에 works 에서 다시 읽은 값으로 만듭니다(화면 값을 안 믿음).
 */
export type RentalGapRegisterInput = {
  /** overhaulAssetKey 로 만든 열쇠(대문자·공백 없음). 같은 열쇠는 서버가 앞 하나만 봄 */
  keys: string[];
  /** 사람이 확인 창에 직접 친 글자 — REGISTER_CONFIRM_TEXT 와 같아야 함 */
  confirm: string;
};

/** 기기 하나의 결과 — ✅만듦 / ⏭이미 있음 / ⚠안 만들어짐 / ❓모름(시트 확인) / 남음 */
export type GapRegisterStatus = 'created' | 'exists' | 'failed' | 'unknown' | 'left';

export const GAP_REGISTER_STATUS_LABEL: Record<GapRegisterStatus, string> = {
  created: '✅ 만듦',
  exists: '⏭ 이미 있음',
  failed: '⚠ 안 만들어짐',
  unknown: '❓ 모름 — 시트에서 확인',
  left: '남음',
};

export type GapRegisterRow = {
  /** 맞추기 열쇠 = 시트에 적은 자산번호(대문자) */
  key: string;
  /** works 에 적힌 자산번호 원문(못 찾았으면 열쇠 그대로) */
  assetId: string;
  /** works 품목(못 찾았으면 '') */
  category: GapCategory | '';
  /** 거래처명(못 찾았으면 '') */
  name: string;
  status: GapRegisterStatus;
  /** 만든 시트 줄 번호(created 이고 응답으로 알아낸 때만 — 모르면 null) */
  rowNumber: number | null;
  /** 쉬운 말 한 줄('' = 할 말 없음) */
  message: string;
};

/** 왜 남았나 — '' 없음 / batch 20대 넘음 / quota 구글시트 한도 / time 시간 모자람 */
export type GapRegisterStop = '' | 'batch' | 'quota' | 'time';

export type RentalGapRegisterOk = {
  ok: true;
  /** 등록을 시작한 때(ISO) */
  readAt: string;
  /** 화면이 보낸 열쇠 수(같은 열쇠 합친 뒤) */
  asked: number;
  /** 이번에 만들어 보기로 한 수(최대 `registerBatchMax()` — 지금 길에 따라 20 또는 100) */
  taken: number;
  /** 보낸 열쇠 차례 그대로 — 기기마다 한 줄 */
  rows: GapRegisterRow[];
  counts: Record<GapRegisterStatus, number>;
  /** 이번에 만든 자산번호 — 잘못 만들었으면 사람이 이 목록으로 시트에서 지움 */
  createdIds: string[];
  /** 줄은 만들었는데 사람이 알아야 하는 것(자동 계산 칸 수식·자산 이력) */
  warnings: string[];
  stopped: GapRegisterStop;
};

export type RentalGapRegisterResult = RentalGapRegisterOk | { ok: false; code: string; message: string };

/**
 * 등록이 끝난 열쇠 — 화면이 **목록에서 바로 빼는** 데 씁니다
 * (2026-12-30 사용자 "100개는 목록에서 사라져야지 계속 있으면 다음꺼 어떻게 선택해").
 *
 * `created`(방금 만듦)·`exists`(이미 있음) 둘 다 IT재고에 줄이 있으니 뺍니다.
 * `failed`·`unknown`·`left` 는 **남겨** 둡니다 — 다시 해야 하는 기기예요.
 * 화면만 가리는 것이라 `🔄 다시 점검` 을 누르면 서버가 준 진짜 목록으로 돌아갑니다.
 */
export function registerDoneKeys(rows: readonly GapRegisterRow[]): string[] {
  const out: string[] = [];
  for (const r of rows) if ((r.status === 'created' || r.status === 'exists') && r.key) out.push(r.key);
  return out;
}

/** 결과 줄 → 상태별 수(화면·서버 공용) */
export function countRegisterRows(rows: readonly GapRegisterRow[]): Record<GapRegisterStatus, number> {
  const counts: Record<GapRegisterStatus, number> = { created: 0, exists: 0, failed: 0, unknown: 0, left: 0 };
  for (const r of rows) counts[r.status] += 1;
  return counts;
}

/** IT재고 Asset → 맞추기용 열쇠 줄(서버에서만 씀 — 칸 이름을 적어 옮겨 담음) */
export function stockRowOf(a: { assetId: string; location: string; status: string; category: string }): StockKeyRow {
  return {
    key: overhaulAssetKey(a.assetId),
    location: String(a.location ?? '').trim(),
    status: String(a.status ?? '').trim(),
    category: String(a.category ?? '').trim(),
  };
}
