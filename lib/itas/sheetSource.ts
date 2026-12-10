import 'server-only';
// ITAS ①'' — 'IT AS접수' 누적 시트 읽기만(설계 「①'-S」 K1~K10). 구글 호출은 spreadsheets.values.batchGet 하나뿐 — 쓰기 함수 0, 캐시 0.
// 시트 ID·탭 이름은 lib/as/sheet.ts 상수만 가져옴(그 파일의 5분 캐시·칸 번호 읽기는 안 씀).
import { columnLetter, getSheetsClient, isGoogleServiceAccountConfigured } from '@/lib/googleAuth';
import { AS_SHEET_ID, AS_SHEET_TAB } from '@/lib/as/sheet';
import {
  assignSheetKeys,
  isBlankCells,
  missingSheetHeaders,
  sheetHeaderIndex,
  sheetRowFromCells,
  type SheetIdx,
} from './sheetRow';
import type { ItasSheetErrorCode, ItasSheetRow } from './types';

const MAX_ROWS = 3000; // 기간 안 줄 수 상한
const MAX_SPAN = 6000; // 처음~끝 줄 범위 상한(사이에 다른 달이 많이 낀 경우)
const MOVED_RATIO = 0.05; // 읽는 사이 줄이 5% 넘게 어긋나면 이번엔 포기
const HEAD_COLS = 6; // 1) 에서 읽는 앞 열 수(A:F)
const API_OPTS = { timeout: 8_000, retry: false } as const; // 같은 차례에 다시 시도하지 않음(K10) · 2~3번 불러도 라우트 60초 안(팀장 12-07)

type Fail = { ok: false; code: ItasSheetErrorCode; error: string };
export type ItasSheetResult =
  | { ok: true; rows: ItasSheetRow[]; dup: number; shifted: number; badShape: number; headers: string[] }
  | Fail;

export function itasSheetReady(): boolean {
  return isGoogleServiceAccountConfigured() && AS_SHEET_ID !== '';
}

const fail = (code: ItasSheetErrorCode, error: string): Fail => ({ ok: false, code, error });

const q = (t: string) => `'${t.replace(/'/g, "''")}'`;
const TAB = q(AS_SHEET_TAB);

/** 구글 오류 → 실패 코드. 메시지·본문은 안 내보냄(값이 들어올 수 있음) — HTTP 상태만 본다 */
function failFrom(err: unknown): Fail {
  const e = err as { code?: number | string; status?: number | string; response?: { status?: number } };
  const status = Number(e?.response?.status ?? e?.status ?? e?.code);
  if (status === 429) return fail('quota', '구글시트 읽기 한도에 걸렸어요. 다음 차례에 다시 읽어요.');
  if (status === 401 || status === 403) return fail('forbidden', 'IT AS접수 시트를 읽을 권한이 없어요. 시트 공유 설정을 확인해 주세요.');
  if (status === 400 || status === 404) return fail('header_changed', 'IT AS접수 시트를 찾지 못했어요. 탭 이름이 바뀌었는지 확인해 주세요.');
  return fail('unreachable', 'IT AS접수 시트에 연결하지 못했어요. 잠시 뒤 다시 읽어요.');
}

async function batchGet(ranges: string[]): Promise<string[][][]> {
  const res = await getSheetsClient().spreadsheets.values.batchGet(
    { spreadsheetId: AS_SHEET_ID, ranges, valueRenderOption: 'FORMATTED_VALUE', majorDimension: 'ROWS' },
    API_OPTS,
  );
  const got = res.data.valueRanges ?? [];
  if (got.length !== ranges.length) throw new Error('shape');
  return got.map((v) => (v.values ?? []).map((r) => r.map((c) => String(c ?? ''))));
}

/** 열 번호 모음 → 이어진 덩어리 [시작, 끝] */
function runsOf(cols: number[]): Array<[number, number]> {
  const sorted = [...new Set(cols)].sort((a, b) => a - b);
  const runs: Array<[number, number]> = [];
  for (const c of sorted) {
    const last = runs[runs.length - 1];
    if (last && c === last[1] + 1) last[1] = c;
    else runs.push([c, c]);
  }
  return runs;
}

/**
 * K5·K6 읽기. months = 읽을 달(YYMM). 보통 2번(batchGet): ① 머리+A:F → 기간 안 줄 번호 ② 그 줄 범위의 필요한 열만.
 * 월 열이 A:F 밖이면 그 열 하나를 더 읽음(3번). 실패하면 아무 줄도 안 돌려줌(0건으로 만들지 않음).
 */
export async function fetchItasSheet(w: { months: string[] }): Promise<ItasSheetResult> {
  if (!itasSheetReady()) return fail('no_key', '구글 서비스계정 또는 IT AS접수 시트 설정이 없어요.');
  const wanted = new Set(w.months.map((m) => String(m).trim()).filter((m) => /^\d{4}$/.test(m)));
  if (wanted.size === 0) return fail('unreachable', '읽을 달이 없어요.');
  try {
    // ① 머리 + 앞 6열
    const [headGrid, headCols] = await batchGet([`${TAB}!1:1`, `${TAB}!A:${columnLetter(HEAD_COLS - 1)}`]);
    const header = (headGrid[0] ?? []).map((h) => String(h ?? '').trim());
    if (header.length === 0) return fail('header_changed', 'IT AS접수 시트의 머리 줄이 비어 있어요.');
    const idx: SheetIdx = sheetHeaderIndex(header);
    const missing = missingSheetHeaders(idx);
    if (missing.length > 0) return fail('header_changed', `IT AS접수 시트의 머리 '${missing.join('·')}' 를 찾지 못했어요. 열이 바뀌었는지 확인해 주세요.`);
    const monthAt = idx['월'] as number;

    // 월 열 → 기간 안 줄 번호(시트 줄 번호 = 1부터, 머리 1줄 제외)
    let monthCol: string[][] = headCols;
    let monthPos = monthAt;
    if (monthAt >= HEAD_COLS) {
      const [col] = await batchGet([`${TAB}!${columnLetter(monthAt)}:${columnLetter(monthAt)}`]);
      monthCol = col;
      monthPos = 0;
    }
    const targets: Array<{ rowNo: number; month: string }> = [];
    for (let i = 1; i < monthCol.length; i++) {
      const m = String(monthCol[i]?.[monthPos] ?? '').trim();
      if (wanted.has(m)) targets.push({ rowNo: i + 1, month: m });
    }
    if (targets.length > MAX_ROWS) return fail('too_many', `IT AS접수 시트에서 읽을 줄이 ${MAX_ROWS}줄을 넘어요.`);
    if (targets.length === 0) return { ok: true, rows: [], dup: 0, shifted: 0, badShape: 0, headers: header };
    const first = targets[0].rowNo;
    const last = targets[targets.length - 1].rowNo;
    if (last - first + 1 > MAX_SPAN) return fail('too_many', 'IT AS접수 시트의 읽을 줄 사이가 너무 넓어요.');

    // ② 필요한 열만(밀린 줄 대비로 지역 열 이후는 한 칸 앞도). 안 읽는 칸은 범위에 안 넣음
    const regionAt = idx['지역'] as number;
    const need = new Set<number>();
    for (const v of Object.values(idx)) {
      if (v === undefined) continue;
      need.add(v);
      if (v >= regionAt) need.add(v - 1);
    }
    const runs = runsOf([...need]);
    const parts = await batchGet(runs.map(([a, b]) => `${TAB}!${columnLetter(a)}${first}:${columnLetter(b)}${last}`));

    // 줄마다 열 번호 자리에 값을 넣은 배열로 되돌림(읽지 않은 열은 '')
    const width = Math.max(...runs.map((r) => r[1])) + 1;
    const rowsOut: string[][] = [];
    for (let r = 0; r <= last - first; r++) {
      const cells = new Array<string>(width).fill('');
      runs.forEach(([a], k) => {
        const part = parts[k][r] ?? [];
        for (let c = 0; c < part.length; c++) cells[a + c] = part[c];
      });
      rowsOut.push(cells);
    }

    // 사이에 줄이 끼었는지: ①에서 본 월 값과 ②가 다르면 그 줄은 건너뜀, 5% 넘으면 이번엔 포기
    let moved = 0;
    let badShape = 0;
    let shifted = 0;
    const rows: ItasSheetRow[] = [];
    for (const t of targets) {
      const cells = rowsOut[t.rowNo - first];
      if (String(cells[monthAt] ?? '').trim() !== t.month) { moved += 1; continue; }
      if (isBlankCells(cells)) continue;
      const row = sheetRowFromCells(cells, idx, t.rowNo);
      if (!row) { badShape += 1; continue; }
      if (row.shifted) shifted += 1;
      rows.push(row);
    }
    if (moved / targets.length > MOVED_RATIO) return fail('moved', '읽는 사이 시트 줄이 바뀌었어요. 다음 차례에 다시 읽어요.');
    badShape += moved;
    const keyed = assignSheetKeys(rows);
    return { ok: true, rows: keyed.rows, dup: keyed.dup, shifted, badShape, headers: header };
  } catch (err) {
    return failFrom(err);
  }
}
