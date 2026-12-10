import 'server-only';
import { getSheetsClient } from '@/lib/googleAuth';
import { blockCells, parseConfirmGrid, REQUEST_CELL, type CellMode, type ConfirmBlock, type ConfirmDoc } from '@/lib/confirmSheet';

/**
 * 확인서리스트 구글시트 읽기/쓰기 — 영업이 업체별 탭(예: "OO상사1118")으로 만든 확인서를 읽고,
 * IT가 채운 출고시(기재사항) 칸(제조사·자산번호·S/N·[납품사양])만 써넣습니다. 다른 칸은 안 건드려요.
 */
// 시트 ID 는 환경값만(Vercel GOOGLE_CONFIRM_SHEET_ID) — 공개 저장소라 코드에 적지 않음(2026-12-10). 비면 시트를 읽거나 쓰기 전에 멈춤.
export const CONFIRM_SHEET_ID = (process.env.GOOGLE_CONFIRM_SHEET_ID ?? '').trim();
export const CONFIRM_SHEET_URL = CONFIRM_SHEET_ID ? `https://docs.google.com/spreadsheets/d/${CONFIRM_SHEET_ID}/edit` : '';

export function isConfirmSheetConfigured(): boolean {
  return CONFIRM_SHEET_ID !== '';
}

/** 시트를 부르기 전 맨 위에서 — ID 가 없으면 아무것도 읽거나 쓰지 않고 멈춤(문구에 값·주소 없음) */
function sheetId(): string {
  if (!CONFIRM_SHEET_ID) {
    throw new Error('확인서리스트 시트 설정(GOOGLE_CONFIRM_SHEET_ID)이 없어서 시트를 읽거나 쓰지 않았어요. 개발 담당에게 알려 주세요.');
  }
  return CONFIRM_SHEET_ID;
}

// 확인서가 아닌 목록/템플릿 탭
const SKIP_TABS = new Set(['확인서', 'IT확인서리스트', '출고체크리스트', '복합기확인서리스트', '장비반출확인서', '지우지마시요']);
const RANGE = 'A1:H60';
const q = (tab: string) => `'${tab.replace(/'/g, "''")}'`;

function isQuota(err: unknown): boolean {
  const e = err as { code?: number; status?: number; message?: string };
  return e?.code === 429 || e?.status === 429 || /quota/i.test(e?.message ?? '');
}
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt < 2 && isQuota(err)) {
        await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
}

let cache: { at: number; docs: ConfirmDoc[]; sheetIds: Record<string, number> } | null = null;

export function invalidateConfirmCache() {
  cache = null;
}

/** 모든 확인서 탭(30초 캐시) — 탭 목록 1번 + 칸 값 한 번에(batchGet) = 읽기 2회. */
export async function readConfirmDocs(force = false): Promise<ConfirmDoc[]> {
  if (!force && cache && Date.now() - cache.at < 30_000) return cache.docs;
  const id = sheetId();
  const sheets = getSheetsClient();
  const meta = await withRetry(() =>
    sheets.spreadsheets.get({ spreadsheetId: id, fields: 'sheets.properties(title,sheetId)' }),
  );
  const props = (meta.data.sheets ?? []).map((s) => s.properties!).filter((p) => p?.title && !SKIP_TABS.has(p.title));
  const tabs = props.map((p) => p.title as string);
  const docs: ConfirmDoc[] = [];
  if (tabs.length) {
    const res = await withRetry(() =>
      sheets.spreadsheets.values.batchGet({ spreadsheetId: id, ranges: tabs.map((t) => `${q(t)}!${RANGE}`) }),
    );
    (res.data.valueRanges ?? []).forEach((vr, i) => {
      const doc = parseConfirmGrid((vr.values ?? []) as unknown[][], tabs[i]);
      if (doc) docs.push(doc);
    });
  }
  cache = { at: Date.now(), docs, sheetIds: Object.fromEntries(props.map((p) => [p.title as string, p.sheetId ?? 0])) };
  return docs;
}

export async function readConfirmDoc(tab: string): Promise<ConfirmDoc | null> {
  const id = sheetId();
  const res = await withRetry(() =>
    getSheetsClient().spreadsheets.values.get({ spreadsheetId: id, range: `${q(tab)}!${RANGE}` }),
  );
  return parseConfirmGrid((res.data.values ?? []) as unknown[][], tab);
}

/**
 * 출고시(기재사항) 칸만 씁니다. 쓰기 전에 탭을 다시 읽어서 각 묶음의 줄 위치("구 분 … 제조사",
 * 다음 줄 "S/N")가 그대로인지 확인 — 그사이 영업이 줄을 넣거나 지웠으면 엉뚱한 칸에 쓰지 않게.
 * 하드웨어 칸의 요청 부분([납품사양] 앞)은 방금 읽은 시트 값을 그대로 둡니다.
 */
export async function writeConfirmBlocks(tab: string, blocks: ConfirmBlock[], mode: CellMode = 'full'): Promise<void> {
  const id = sheetId();
  const sheets = getSheetsClient();
  const res = await withRetry(() => sheets.spreadsheets.values.get({ spreadsheetId: id, range: `${q(tab)}!${RANGE}` }));
  const grid = ((res.data.values ?? []) as unknown[][]).map((r) => (r ?? []).map((c) => String(c ?? '').trim()));
  const fresh = parseConfirmGrid(grid, tab);
  const data: { range: string; values: string[][] }[] = [];
  for (const b of blocks) {
    const r = b.row - 1;
    if (!/^구\s*분$/.test(grid[r]?.[0] ?? '') || grid[r]?.[4] !== '제조사' || !/^S\s*\/\s*N$/i.test(grid[r + 1]?.[4] ?? '')) {
      throw new Error(`확인서 "${tab}"의 양식(${b.row}행)이 바뀌었어요. 목록을 새로고침한 뒤 다시 열어주세요.`);
    }
    const sheetBlock = fresh?.blocks.find((x) => x.row === b.row);
    const merged: ConfirmBlock = { ...b, requestHardware: sheetBlock ? sheetBlock.requestHardware : b.requestHardware };
    // 요청사항(모델명) 칸은 A열 이름이 "요청사항"일 때만 — 양식을 고쳐 쓴 탭은 건드리지 않음
    const requestOk = /^요청\s*사항$/.test(grid[r + REQUEST_CELL.dr]?.[0] ?? '');
    for (const c of blockCells(merged, mode)) {
      if (c.r === r + REQUEST_CELL.dr && c.c === REQUEST_CELL.c && !requestOk) continue;
      data.push({ range: `${q(tab)}!${String.fromCharCode(65 + c.c)}${c.r + 1}`, values: [[c.v]] });
    }
  }
  if (!data.length) return;
  await withRetry(() =>
    sheets.spreadsheets.values.batchUpdate({ spreadsheetId: id, requestBody: { valueInputOption: 'RAW', data } }),
  );
  invalidateConfirmCache();
}

/**
 * 확인서 탭 지우기(테스트 탭 정리용). 목록/템플릿 탭은 거부하고, 지우기 직전에 다시 읽어서
 * 확인서 양식("작성시" 줄이 있는 탭)인지 확인합니다. 지운 탭은 구글시트 '버전 기록'으로 되살릴 수 있어요.
 */
export async function deleteConfirmTab(tab: string): Promise<void> {
  if (!tab || SKIP_TABS.has(tab)) throw new Error(`"${tab}" 탭은 지울 수 없어요.`);
  const id = sheetId();
  const sheets = getSheetsClient();
  const meta = await withRetry(() =>
    sheets.spreadsheets.get({ spreadsheetId: id, fields: 'sheets.properties(title,sheetId)' }),
  );
  const all = (meta.data.sheets ?? []).map((s) => s.properties!);
  const target = all.find((p) => p?.title === tab);
  if (!target || target.sheetId == null) throw new Error(`"${tab}" 탭이 시트에 없어요(이미 지워졌을 수 있어요).`);
  if (all.length <= 1) throw new Error('시트에 탭이 하나뿐이라 지울 수 없어요.');
  if (!(await readConfirmDoc(tab))) throw new Error(`"${tab}" 탭은 확인서 양식이 아니라서 지우지 않았어요.`);
  await withRetry(() =>
    sheets.spreadsheets.batchUpdate({
      spreadsheetId: id,
      requestBody: { requests: [{ deleteSheet: { sheetId: target.sheetId! } }] },
    }),
  );
  invalidateConfirmCache();
}

export type PrintCell = {
  v: string;
  bg?: string;
  bold?: boolean;
  align?: string;
  /** top | middle | bottom (시트 기본은 bottom) */
  valign?: string;
  /** 글자 크기(pt) — 시트 기본 10 */
  size?: number;
  color?: string;
};
export type PrintGrid = {
  rows: PrintCell[][];
  merges: { r0: number; r1: number; c0: number; c1: number }[];
  colW: number[];
  rowH: number[];
};

function hex(c?: { red?: number | null; green?: number | null; blue?: number | null } | null): string | undefined {
  if (!c) return undefined;
  const to = (x?: number | null) => Math.round((x ?? 0) * 255).toString(16).padStart(2, '0');
  const h = `#${to(c.red)}${to(c.green)}${to(c.blue)}`;
  return h === '#ffffff' ? undefined : h;
}

/** 인쇄용 — 탭의 칸 값·배경색·굵기·병합·폭을 그대로 가져와 같은 모양으로 그립니다. */
export async function readPrintGrid(tab: string): Promise<PrintGrid> {
  const id = sheetId();
  const res = await withRetry(() =>
    getSheetsClient().spreadsheets.get({
      spreadsheetId: id,
      ranges: [`${q(tab)}!${RANGE}`],
      fields:
        'sheets(merges,data(rowMetadata(pixelSize),columnMetadata(pixelSize),rowData(values(formattedValue,effectiveFormat(backgroundColor,horizontalAlignment,verticalAlignment,textFormat(bold,fontSize,foregroundColor))))))',
    }),
  );
  const sh = res.data.sheets?.[0];
  const data = sh?.data?.[0];
  const rows: PrintCell[][] = (data?.rowData ?? []).map((rd) =>
    Array.from({ length: 8 }, (_, c) => {
      const v = rd.values?.[c];
      const f = v?.effectiveFormat;
      return {
        v: v?.formattedValue ?? '',
        bg: hex(f?.backgroundColor),
        bold: !!f?.textFormat?.bold,
        align: (f?.horizontalAlignment ?? '').toLowerCase() || undefined,
        valign: (f?.verticalAlignment ?? '').toLowerCase() || undefined,
        size: f?.textFormat?.fontSize ?? undefined,
        color: hex(f?.textFormat?.foregroundColor) === '#000000' ? undefined : hex(f?.textFormat?.foregroundColor),
      };
    }),
  );
  let last = rows.length - 1;
  while (last >= 0 && !rows[last].some((c) => c.v.trim())) last--;
  return {
    rows: rows.slice(0, last + 1),
    merges: (sh?.merges ?? [])
      .filter((m) => (m.startRowIndex ?? 0) <= last && (m.startColumnIndex ?? 0) < 8)
      .map((m) => ({ r0: m.startRowIndex ?? 0, r1: Math.min(m.endRowIndex ?? 0, last + 1), c0: m.startColumnIndex ?? 0, c1: Math.min(m.endColumnIndex ?? 0, 8) })),
    colW: (data?.columnMetadata ?? []).slice(0, 8).map((c) => c.pixelSize ?? 100),
    rowH: (data?.rowMetadata ?? []).slice(0, last + 1).map((r) => r.pixelSize ?? 21),
  };
}
