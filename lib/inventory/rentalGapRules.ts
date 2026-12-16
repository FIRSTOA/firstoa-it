/**
 * 임대중인데 IT재고에 없는 기기 — 점검(①) 순수 규칙.
 * 설계 docs/tasks/2026-12-16-rental-to-stock-register.md §4.
 *
 * **순수 함수만** — Supabase·구글시트·works 를 부르지 않습니다(읽기는 rentalGapSource.ts 한 곳).
 * Node 로 바로 돌려 볼 수 있어야 하므로 실행 import 는 기존 순수 파일만 씁니다.
 *
 * 쓰는 곳: lib/inventory/rentalGapSource.ts(서버) · components/rentals/RentalStockGapBox.tsx(화면).
 */
import { singleAssetKey, hasManyAssetIds } from '@/lib/pcLifecycle/rules';
import { rentalItemToCategory } from '@/lib/rentals/spec';
import { overhaulAssetKey } from '@/lib/overhaulSpec/config';

/** 이번 점검이 보는 품목 — 사용자가 말한 세 가지만(빔프로젝트·기타주변기기는 숫자만 따로 셈) */
export const GAP_CATEGORIES = ['데스크탑', '노트북', '모니터'] as const;
export type GapCategory = (typeof GAP_CATEGORIES)[number];

/** 자산번호 꼴 — lib/works/client.ts 가 쓰는 꼴과 같게(대문자로 바꾼 뒤) */
const ASSET_ID_RE = /^[A-Z0-9._-]{1,30}$/;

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
export type GapIssueKind = 'no_asset_id' | 'many_asset_ids' | 'bad_format' | 'dup_in_works';

export const GAP_ISSUE_LABEL: Record<GapIssueKind, string> = {
  no_asset_id: '자산번호가 비어 있어요',
  many_asset_ids: '한 칸에 자산번호가 여러 개예요',
  bad_format: '자산번호 꼴이 이상해요',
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
  return ASSET_ID_RE.test(key);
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

/** 목록에 담는 최대 줄 수(브라우저로 가는 양을 막음 — 숫자는 전부 셈) */
export const GAP_LIST_MAX = 500;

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
    missing: sortLines(missing).slice(0, GAP_LIST_MAX),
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

/** IT재고 Asset → 맞추기용 열쇠 줄(서버에서만 씀 — 칸 이름을 적어 옮겨 담음) */
export function stockRowOf(a: { assetId: string; location: string; status: string; category: string }): StockKeyRow {
  return {
    key: overhaulAssetKey(a.assetId),
    location: String(a.location ?? '').trim(),
    status: String(a.status ?? '').trim(),
    category: String(a.category ?? '').trim(),
  };
}
