// ITAS ①'' — 'IT AS접수' 누적 시트 한 줄 읽기(순수 — 구글·DB 안 부름). 설계 docs/tasks/2026-12-03-itas.md 「①'-S」 K2~K7.
// 칸은 위치가 아니라 머리 이름으로 찾음. 안 읽는 칸(기본금액·연평균·등급·미수·키맨·특이사항·비고)은 여기서도 이름을 모름 — 줄 값에 아예 못 들어옴.
import { createHash } from 'node:crypto';
import type { ItasSheetRow, SheetHandling } from './types';

/** 필수 머리 — 하나라도 없으면 header_changed(0건으로 만들지 않음) */
export const SHEET_REQUIRED = ['월', '접수일', '처리여부', '처리자', '지역', '상호', '사양', '기종', '시리얼번호', '증상', '처리내용'] as const;
/** 있으면 읽는 머리. 유입경로·접수자·연락처·주소는 머리 글자가 실측 전이라 후보 이름을 같이 받음 */
const OPTIONAL_NAMES: Record<string, readonly string[]> = {
  접수: ['접수', '접수시각', '접수시간'],
  남은개월: ['남은개월'],
  품목: ['품목'],
  유입경로: ['유입경로', '유입'],
  접수자: ['접수자', '접수담당', '접수담당자'],
  연락처: ['연락처', '전화번호', '전화'],
  주소: ['주소'],
};
export type SheetCol = (typeof SHEET_REQUIRED)[number] | keyof typeof OPTIONAL_NAMES | '순2';
export type SheetIdx = Partial<Record<SheetCol, number>>;

const REGION = /^(수도권\s*[A-Ea-e]?|경상도|충청도|전라도|강원도|제주도|경기도|지방)$/;
const tidy = (s: unknown) => String(s ?? '').replace(/\r/g, '').trim();
const one = (s: string) => s.replace(/\s+/g, ' ');
const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s);

/** 머리 줄 → 칸 위치. 두 번째 '순' = '순2'(원격 탭 순번), 같은 이름이 또 나오면 첫 번째만 */
export function sheetHeaderIndex(header: string[]): SheetIdx {
  const out: SheetIdx = {};
  let seqSeen = 0;
  header.forEach((raw, i) => {
    const h = String(raw ?? '').replace(/\s+/g, '');
    if (h === '순') {
      seqSeen += 1;
      if (seqSeen === 2) out['순2'] = i;
      return;
    }
    if ((SHEET_REQUIRED as readonly string[]).includes(h)) {
      if (out[h as SheetCol] === undefined) out[h as SheetCol] = i;
      return;
    }
    for (const [col, names] of Object.entries(OPTIONAL_NAMES)) {
      if (names.includes(h) && out[col as SheetCol] === undefined) out[col as SheetCol] = i;
    }
  });
  return out;
}

/** 필수 머리 중 못 찾은 것(빈 배열이면 통과) */
export function missingSheetHeaders(idx: SheetIdx): string[] {
  return SHEET_REQUIRED.filter((k) => idx[k] === undefined);
}

/** 모두 빈 칸인 줄(건너뜀 — 모양 이상으로 안 셈) */
export function isBlankCells(cells: string[]): boolean {
  return !cells.some((c) => tidy(c));
}

/** K3 — 지역 열부터 한 칸 왼쪽으로 밀린 줄인가(둘 중 하나면 밀림) */
export function isShiftedRow(cells: string[], idx: SheetIdx): boolean {
  const at = (k: SheetCol) => (idx[k] === undefined ? '' : tidy(cells[idx[k] as number]));
  const region = at('지역');
  const remain = at('남은개월');
  if (region && !REGION.test(region) && (!remain || REGION.test(remain))) return true;
  if (at('사양').includes('/') && !at('기종').includes('/')) return true;
  return false;
}

/** K4 — " 3월 4일" + "2503" → "2025-03-04". 접수일 12월·월 칸 1월이면 앞 해, 반대면 다음 해. 못 읽으면 '' */
export function sheetDate(day: string, yymm: string): string {
  const ym = tidy(yymm).match(/^(\d{2})(\d{2})$/);
  const md = String(day ?? '').match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (!ym || !md) return '';
  let year = 2000 + Number(ym[1]);
  const sheetMonth = Number(ym[2]);
  const m = Number(md[1]);
  const d = Number(md[2]);
  if (sheetMonth < 1 || sheetMonth > 12 || m < 1 || m > 12 || d < 1 || d > 31) return '';
  if (m === 12 && sheetMonth === 1) year -= 1;
  else if (m === 1 && sheetMonth === 12) year += 1;
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** 월 칸 YYMM → 'YYYY-MM'. 모양이 다르면 '' */
export function sheetMonthOf(yymm: string): string {
  const ym = tidy(yymm).match(/^(\d{2})(\d{2})$/);
  if (!ym) return '';
  const mm = Number(ym[2]);
  if (mm < 1 || mm > 12) return '';
  return `${2000 + Number(ym[1])}-${ym[2]}`;
}

/** 접수 "9:03" → "09:03". 시각 꼴이 아니면 '' */
function sheetTime(raw: string): string {
  const m = tidy(raw).match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '';
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return '';
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

/** 상호 비교키 — 괄호 속·법인 표기·공백·기호를 빼고 소문자(link.ts vendorKey 와 같은 뜻, 여기선 지문용 사본) */
function vendorKeyForFp(name: string): string {
  return String(name ?? '')
    .replace(/\([^)]*\)|（[^）]*）/g, '')
    .replace(/㈜|주식회사|유한회사/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();
}

/** K7 지문 = sha256(월 | 접수일 | 접수 시각 | 접수자 | 상호 비교키 앞 6자) 16진 */
export function sheetFp(parts: { month: string; date: string; time: string; author: string; vendor: string }): string {
  const text = [parts.month, parts.date, parts.time, one(tidy(parts.author)), Array.from(vendorKeyForFp(parts.vendor)).slice(0, 6).join('')].join('|');
  return createHash('sha256').update(text).digest('hex');
}

/**
 * 시트 한 줄 → ItasSheetRow(열쇠 key 는 아직 ''. assignSheetKeys 가 채움). rowNo = 시트 줄 번호(1부터).
 * null = 월·접수일을 못 읽음(부른 쪽이 badShape 로 셈). 빈 줄은 부르기 전에 isBlankCells 로 거름.
 */
export function sheetRowFromCells(cells: string[], idx: SheetIdx, rowNo: number): ItasSheetRow | null {
  const shifted = isShiftedRow(cells, idx);
  const regionAt = idx['지역'];
  const get = (k: SheetCol): string => {
    const i = idx[k];
    if (i === undefined) return '';
    return tidy(cells[shifted && regionAt !== undefined && i >= regionAt ? i - 1 : i]);
  };
  const yymm = get('월');
  const month = sheetMonthOf(yymm);
  const date = sheetDate(get('접수일'), yymm);
  if (!month || !date) return null;
  const time = sheetTime(get('접수'));
  const author = one(get('접수자'));
  const vendor = one(get('상호'));
  const handling: SheetHandling = {
    handler: one(get('처리자')),
    result: one(get('처리여부')),
    handled: clip(get('처리내용'), 2000),
  };
  return {
    key: '',
    fp: sheetFp({ month, date, time, author, vendor }),
    month,
    seq: get('순2'),
    rowNo,
    date,
    time,
    vendor,
    region: one(get('지역')),
    author,
    route: one(get('유입경로')),
    asset: clip(get('사양').toUpperCase(), 40),
    serial: clip(get('시리얼번호').toUpperCase(), 60),
    model: clip(one(get('기종')), 100),
    item: one(get('품목')),
    symptom: clip(get('증상'), 2000),
    phone: clip(get('연락처'), 60),
    address: clip(get('주소'), 200),
    handling,
    shifted,
  };
}

/**
 * K7 — 열쇠 붙이기. 순서는 그대로 유지.
 *  1) 같은 달·같은 순2(비면 순2 없이)·같은 지문 = 같은 접수를 두 번 옮겨 적은 줄 → 첫 줄만(dup)
 *  2) 순2 가 있고 그 달에 그 순2 를 쓰는 줄이 하나뿐이면 `sheet:<YYYY-MM>:<순2>`
 *  3) 순2 가 없거나 같은 순2 에 내용이 다른 줄이 둘 이상이면(줄 순서와 상관없이 전부) `sheet:<YYYY-MM>:h<지문 앞 12자>`
 *  마지막으로 열쇠가 이미 쓰였으면(드문 우연) 뒤 줄은 같은 접수로 보고 뺌(dup).
 */
export function assignSheetKeys(rows: ItasSheetRow[]): { rows: ItasSheetRow[]; dup: number } {
  let dup = 0;
  const seenFp = new Set<string>();
  const kept: ItasSheetRow[] = [];
  for (const r of rows) {
    const id = `${r.month}|${r.seq}|${r.fp}`;
    if (seenFp.has(id)) { dup += 1; continue; }
    seenFp.add(id);
    kept.push(r);
  }
  const perSeq = new Map<string, number>();
  for (const r of kept) if (r.seq) perSeq.set(`${r.month}|${r.seq}`, (perSeq.get(`${r.month}|${r.seq}`) ?? 0) + 1);
  const used = new Set<string>();
  const out: ItasSheetRow[] = [];
  for (const r of kept) {
    const unique = r.seq && perSeq.get(`${r.month}|${r.seq}`) === 1;
    const key = unique ? `sheet:${r.month}:${r.seq}` : `sheet:${r.month}:h${r.fp.slice(0, 12)}`;
    if (used.has(key)) { dup += 1; continue; }
    used.add(key);
    out.push({ ...r, key });
  }
  return { rows: out, dup };
}
