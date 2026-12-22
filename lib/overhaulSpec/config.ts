/**
 * 오버홀 사양 — 스위치·시트 칸 지도·시트 칸 ↔ 앱 DB 칸 짝·거울이 쓰는 칸·기본값 시리얼·한도·DB 값 목록.
 * 순수(import 없음 — 화면·서버·Node 시험 같이 읽음, 비밀 없음).
 * 설계 docs/tasks/2026-12-10-spec-paste-overhaul.md — 맨 위 사용자 답 → §A M1~M20(앱 DB 가 원본, 시트는 거울) → §3-1·§3-2 → §4 V.
 *
 * ── 원본은 앱 DB ──
 *   it_overhaul_specs(기록 — 한 줄 = 기기 하나·하루 한 번의 측정) + it_overhaul_spec_raw(원문만 — lib/overhaulSpec/rawStore.ts 만).
 *   SQL = supabase/overhaul_specs_schema.sql. 아래 OVERHAUL_* 값 목록·길이는 그 파일의 검사(check)와 **같아야** 함(고치면 둘 다).
 *   구글시트 '오버홀사양' 탭은 전환기에만 — ① 들여오기(시트에 붙인 줄 → 앱 DB) ② 거울(앱 기록 → 시트, IT재고 O~Y 가 끊기기 전까지).
 *
 * ── 시트 ID ──
 *   환경값 GOOGLE_OVERHAUL_SPEC_SHEET_ID 에서만 읽음(overhaulSheetId). **코드·주석·문서·로그·응답·화면 어디에도 ID 를 적지 말 것**(공개 저장소).
 *   대신 쓸 ID 없음 — 비면 들여오기·거울이 저절로 꺼짐(overhaulSheetSwitches). NEXT_PUBLIC_ 이 아니라 브라우저에서는 늘 null.
 *
 * ── 시트 칸(2026-12-10 실측 A~S + 2026-12-15 실측 R·S·T — 서비스계정 읽기 전용, 머리줄 1행 20칸 A~T, 수식·데이터 확인 규칙·보호 범위 0) ──
 *   A 날자(글자 `yyyy. m. d` — 앞 0 없음·끝 점 없음, 1,046/1,047줄) · B 자산번호 · C 구분 · D OS · E CPU · F 메인보드 · G 메모리
 *   H 그래픽카드 · I SSD · J HDD · K POWER/배터리 · L 케이스 · M 작업자 · N 사양원본 붙여넣기 · O 소요시간 · P 사양(6조각)
 *   Q 시리얼번호 · **R `MAC IP`**(사용자가 2026-12-12 에 끼워 넣음 — R1 이 'MAC IP' 일 때만 읽고 씀, macColumnReady) · S 작업내역 · T 난이도
 *   IT재고 파일 `오버홀상세사양` 탭이 IMPORTRANGE 로 A2:M·P2:P 를 가져가 IT재고 O~Y(오버홀 상세)를 펼침(XLOOKUP 아래 줄부터 — M12)
 *   → 탭 이름·칸 자리가 바뀌면 IT재고 상세 사양이 어긋남. 머리줄이 아래와 같을 때만 들여오기·거울(V4★ — R1 은 뺌, OVERHAUL_HEADER_CHECK_COLS).
 *
 * ── 거울이 쓰는 칸(M10·M11) ──
 *   새 줄: OVERHAUL_NEW_ROW_COLS(A~N·P·Q, O 는 비움, R·S·T 는 범위 밖) — 마지막 값 있는 줄 바로 아래, 다 빈 줄에만.
 *   이미 있는 줄: OVERHAUL_FILL_COLS 만, 칸마다 "지금 빈 칸 또는 앱이 지난번에 쓴 값(mirror_written)과 글자까지 같을 때"만.
 *   R(MAC IP)는 새 줄이든 있던 줄이든 **fill 길로 한 칸 따로**(새 줄 범위 A:Q 밖이라 — 2026-12-12).
 *   O·S·T 는 어떤 경우에도 안 씀. 이미 있는 줄의 N(원문)도 안 씀. 줄 넣기(중간)·지우기·정렬·서식·탭 조작 금지(sheetMirror.ts 규칙 — §8 A).
 *
 * ── 쓰는 곳 ──
 *   store.ts·rawStore.ts(DB 값·길이), sheetSource.ts(머리줄·들여오기·칸 짝), sheetMirror.ts·mirrorPlan.ts(거울 칸·지문), apply.ts(IT재고 스위치),
 *   paste.ts(원문 정리·한도), judge.ts(시리얼 기본값), 화면(스위치·글자).
 */

// ───────── 스위치(M14) ─────────

/**
 * 시트 → 앱 DB 들여오기(전환기 — M7·M8·M9). 시트에는 쓰지 않고 앱 DB 만 씀. ① 단계부터 켬(M20·V18★).
 * 시트를 끊는 날(§12) false 로.
 *
 * **2026-12-16 끔**(사용자 "오버홀 시트랑 연결은 끊어주고"). 시트 → 앱 들여오기 호출 0. 다시 켜려면 이 줄만 true 로 + integration-rules.
 */
export const OVERHAUL_SHEET_IMPORT = false;

/**
 * 앱 기록 → 시트 '오버홀사양' 거울(M10·M11·M13 — lib/overhaulSpec/sheetMirror.ts). false 면 시트 쓰기 호출 0(서버가 확인 — 화면 값 안 믿음),
 * 꺼진 동안 만든 기록은 mirror_state 'off'(나중에 켜도 안 붙임 — M14). 켜는 커밋은 사용자 확인 + integration-rules 후 검사 통과 뒤 이 줄만.
 * **2026-12-10 켬**(사용자 "시트에도 적어야하고 재고에도 반영이 되어야해"). 끄려면 이 줄만 false 로.
 *
 * **2026-12-16 끔**(사용자 "오버홀 시트랑 연결은 끊어주고"). 시트 쓰기 호출 0 — 이 뒤 기록은 mirror_state 'off' 라 나중에 켜도 안 붙음. 다시 켜려면 이 줄만 true 로 + integration-rules.
 */
export const OVERHAUL_SHEET_MIRROR = false;

/**
 * IT재고 노트북·데스크탑 B 사양·J 위치 쓰기(lib/overhaulSpec/apply.ts — V15·V16). false 면 updateAssetInSheet 호출 0.
 * 켜는 커밋은 위와 같은 조건 뒤 이 줄만.
 * **2026-12-10 켬**(사용자 "시트에도 적어야하고 재고에도 반영이 되어야해" — 위치는 나중에 적어도 됨: 기기 목록 '위치 적기'). 끄려면 이 줄만 false 로.
 */
export const OVERHAUL_STOCK_WRITE = true;

// ───────── 시트 ID(환경값) ─────────

/** 환경값 이름 — 값은 Vercel Production + 로컬 .env.local 에만 */
export const OVERHAUL_SHEET_ID_ENV = 'GOOGLE_OVERHAUL_SPEC_SHEET_ID';

/** 시트 ID 꼴(영문·숫자·_·-). 주소(https://…)를 통째로 넣은 경우 등은 "설정 안 됨"으로 봄 */
const SHEET_ID_RE = /^[A-Za-z0-9_-]{20,100}$/;

/**
 * 오버홀 시트 ID — 환경값이 없거나 꼴이 아니면 null. **서버에서만 부를 것**.
 * 돌려받은 값은 로그·오류 문구·응답·화면에 넣지 말 것(V2·V21).
 */
export function overhaulSheetId(): string | null {
  const v = String(process.env.GOOGLE_OVERHAUL_SPEC_SHEET_ID ?? '').trim();
  return SHEET_ID_RE.test(v) ? v : null;
}

/** 지금 실제로 켜진 시트 일(M14 — 환경값이 없으면 들여오기·거울 둘 다 꺼짐). 서버에서만 */
export function overhaulSheetSwitches(): { import: boolean; mirror: boolean } {
  const configured = overhaulSheetId() !== null;
  return { import: OVERHAUL_SHEET_IMPORT && configured, mirror: OVERHAUL_SHEET_MIRROR && configured };
}

// ───────── 탭·칸 지도 ─────────

/** 탭 이름(사용자에게 "바꾸지 말아 주세요" 안내함 — IT재고 IMPORTRANGE 가 이 이름을 봄) */
export const OVERHAUL_TAB = '오버홀사양';

/** 칸 글자 A~T(0-based 위치 = 배열 순서) — R 이 2026-12-12 에 끼어든 MAC 주소 칸(아래 OVERHAUL_MAC_COL) */
export const OVERHAUL_COLUMNS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T',
] as const;
export type OverhaulCol = (typeof OVERHAUL_COLUMNS)[number];

/** 머리줄 1행 예상 글자(2026-12-15 실측 그대로 — '날자'는 시트 표기 그대로. R 이 2026-12-12 에 끼어들어 작업내역·난이도가 S·T 로 밀림) */
export const OVERHAUL_HEADER: Readonly<Record<OverhaulCol, string>> = {
  A: '날자',
  B: '자산번호',
  C: '구분',
  D: 'OS',
  E: 'CPU',
  F: '메인보드',
  G: '메모리',
  H: '그래픽카드',
  I: 'SSD',
  J: 'HDD',
  K: 'POWER/배터리',
  L: '케이스',
  M: '작업자',
  N: '사양원본 붙여넣기',
  O: '소요시간',
  P: '사양',
  Q: '시리얼번호',
  R: 'MAC IP',
  S: '작업내역',
  T: '난이도',
};

/**
 * 머리줄 확인 범위(V4★) — **R(MAC IP)만 빼고 전부**.
 * R 은 2026-12-12 에 사람이 시트에 끼워 넣은 칸이라, 글자가 달라지거나 없어져도 나머지 들여오기·거울은 돌아야 합니다.
 * R 을 이 목록에 넣으면 그때 들여오기·거울이 통째로 멈춥니다 → **넣지 말 것**. R 은 아래 macColumnReady 로 따로 봅니다.
 */
export const OVERHAUL_HEADER_CHECK_COLS: readonly OverhaulCol[] = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'S', 'T',
];

/** 읽는 범위 마지막 칸(V3★ — 요청당 values.get 1번, A1:T — 머리줄 포함) */
export const OVERHAUL_READ_LAST_COL: OverhaulCol = 'T';

// ───────── MAC 주소 칸 R(2026-12-12) ─────────

/**
 * MAC 주소 칸 = **R `MAC IP`**(사용자 2026-12-12 "맥아이피도 추가되었어 MAC IP 추가로 들어가게 해줘").
 * 사용자가 **시트에 직접 R 열을 끼워 넣어** 작업내역 → S, 난이도 → T 로 한 칸씩 밀렸습니다(2026-12-15 실측).
 * 처음엔 코드가 T 를 MAC 칸으로 잡아 머리줄 검사(A~S)가 R1·S1 에서 막혀 들여오기·거울이 멈췄었음 — 시트 현실에 맞춰 R 로 고침.
 * IT재고 `오버홀상세사양` IMPORTRANGE 는 A2:M·P2:P 만 가져가므로 R·S·T 는 IT재고 상세 사양(O~Y)에 영향 없음.
 *
 * ⚠ **R 은 `mirror_written` 에 넣지 못합니다** — DB 검사 `it_overhaul_specs_mirror_written_check` 가 N·O·R·S 키를 막습니다(23514).
 *   그래서 R 은 "시트 칸이 **빈 칸일 때만** 쓰기"로 동작합니다(사람이 적어 둔 값을 덮지 않음 — 더 안전한 쪽).
 */
export const OVERHAUL_MAC_COL: OverhaulCol = 'R';

/**
 * 시트 R 칸을 쓸 수 있는 상태인지 — 머리줄 1행을 받아 R1 이 정확히 'MAC IP'(앞뒤 공백 무시)일 때만 true.
 * false 면 앱은 **R 을 읽지도 쓰지도 않습니다**(나머지 칸은 평소대로).
 */
export function macColumnReady(headerRow: readonly unknown[] | null | undefined): boolean {
  const got = String((headerRow ?? [])[overhaulColIndex(OVERHAUL_MAC_COL)] ?? '').trim();
  return got === OVERHAUL_HEADER[OVERHAUL_MAC_COL];
}

/**
 * 시트 칸 ↔ 앱 DB 칸 짝(§3-2 — 이 표는 여기 한 곳). 값 = it_overhaul_specs 칸 이름.
 *  A = overhaul_date(date ↔ 글자 `yyyy. m. d` — overhaulDateText / parseOverhaulDateText)
 *  N = it_overhaul_spec_raw.raw_text(다른 표 — rawStore.ts 만 읽고 씀)
 *  O·R·S = null(앱과 무관 — 들여오지도 쓰지도 않음)
 */
export const OVERHAUL_SHEET_DB_MAP = {
  A: 'overhaul_date',
  B: 'asset_id',
  C: 'gubun',
  D: 'os',
  E: 'cpu',
  F: 'board',
  G: 'memory',
  H: 'gpu',
  I: 'ssd',
  J: 'hdd',
  K: 'power',
  L: 'case_name',
  M: 'worker',
  N: 'raw_text',
  O: null,
  P: 'spec_label',
  Q: 'serial_raw',
  R: 'mac_address',
  S: null,
  T: null,
} as const satisfies Record<OverhaulCol, string | null>;

/**
 * 들여올 때 "사람이 적은 시트 값이 있으면 그 값"(M8)·되받기(M9) 대상 칸 — D~M·P·Q·R(A·B 는 열쇠 재료라 따로, C 는 아래).
 * R 은 머리줄이 준비됐을 때만(macColumnReady) — 부르는 쪽이 거름.
 */
export const OVERHAUL_IMPORT_VALUE_COLS: readonly OverhaulCol[] = ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'P', 'Q', 'R'];

/**
 * 거울 새 줄(M10)에 쓰는 칸 — O 는 빈 글자, R·S·T 는 범위 밖(안 건드림). 범위 = A{줄}:Q{줄} 한 덩어리.
 * **R(MAC IP)는 여기 넣지 말 것** — 범위를 넓히면 뒤 S·T(사람이 적는 작업내역·난이도)까지 덮어씁니다.
 * R 은 줄을 만든 뒤 OVERHAUL_FILL_COLS 길로 한 칸 따로 씁니다.
 */
export const OVERHAUL_NEW_ROW_COLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'P', 'Q'] as const;
export type OverhaulNewRowCol = (typeof OVERHAUL_NEW_ROW_COLS)[number];

/**
 * 거울 — 이미 있는 줄 칸 채우기(M11) 대상. N·O·S·T 는 없음(원문·사람 칸).
 * A·B 도 뺌: 시트 줄 지문(sheet_fingerprint)의 재료라, 이미 연결된 줄에서 바꾸면 그 줄을 다시 못 찾음(빈 A·B 는 사람이 채움).
 * **R(MAC IP)은 새 줄에서도 이 길로 씁니다** — 새 줄 범위가 A~Q 라 R 이 범위 밖이어서, 줄을 만든 뒤 한 칸 따로(위 OVERHAUL_NEW_ROW_COLS 주석).
 * R 은 머리줄이 준비됐을 때만(macColumnReady) — 부르는 쪽이 거름. R 은 `mirror_written` 에 못 들어가므로(DB 검사) **시트 칸이 빈 칸일 때만** 씁니다.
 */
export const OVERHAUL_FILL_COLS = ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'P', 'Q', 'R'] as const;
export type OverhaulFillCol = (typeof OVERHAUL_FILL_COLS)[number];

/** 어떤 경우에도 안 쓰는 칸 */
export const OVERHAUL_NEVER_WRITE_COLS: readonly OverhaulCol[] = ['O', 'S', 'T'];

/** 칸 글자 → 0-based 위치(values 배열 index) */
export function overhaulColIndex(col: OverhaulCol): number {
  return OVERHAUL_COLUMNS.indexOf(col);
}

/** 탭 이름을 A1 표기용으로 감쌈(작은따옴표 겹치기) */
function quotedTab(): string {
  return `'${OVERHAUL_TAB.replace(/'/g, "''")}'`;
}

/** 읽기 범위 `'오버홀사양'!A1:S` */
export function overhaulReadRange(): string {
  return `${quotedTab()}!A1:${OVERHAUL_READ_LAST_COL}`;
}

/**
 * 거울 쓰기 방어(§8 A3·A5 — IT재고 assertWritable 과 같은 생각): 계획에 든 칸이 그 쓰기 종류에 허용된 칸이 아니면 throw.
 * mode 'new_row' = 새 줄(OVERHAUL_NEW_ROW_COLS) / 'fill' = 이미 있는 줄 칸 채우기(OVERHAUL_FILL_COLS).
 */
export function assertOverhaulMirrorCol(col: string, mode: 'new_row' | 'fill'): void {
  const allowed: readonly string[] = mode === 'new_row' ? OVERHAUL_NEW_ROW_COLS : OVERHAUL_FILL_COLS;
  if (!allowed.includes(col)) {
    throw new Error(`오버홀 시트 ${String(col).slice(0, 3)} 칸은 앱이 ${mode === 'new_row' ? '새 줄에' : '이미 있는 줄에'} 쓰지 않는 칸이에요`);
  }
}

function assertRowNumber(rowNumber: number): void {
  if (!Number.isInteger(rowNumber) || rowNumber < 2) throw new Error('오버홀 시트 쓰기 줄 번호가 올바르지 않아요');
}

/** 이미 있는 줄 한 칸 범위 `'오버홀사양'!D1048`(M11 — fill 칸만) */
export function overhaulFillCellA1(col: OverhaulFillCol, rowNumber: number): string {
  assertOverhaulMirrorCol(col, 'fill');
  assertRowNumber(rowNumber);
  return `${quotedTab()}!${col}${rowNumber}`;
}

/**
 * 새 줄 범위 `'오버홀사양'!A1048:Q1048`(M10). 값 배열은 A~Q 17칸 순서(O 자리는 '' — newRowValues 로 만들 것).
 * R·S 는 범위 밖이라 안 건드림.
 */
export function overhaulNewRowA1(rowNumber: number): string {
  assertRowNumber(rowNumber);
  return `${quotedTab()}!A${rowNumber}:Q${rowNumber}`;
}

/** 새 줄 값 배열(A~Q 17칸) — 칸 이름 → 값. 빠진 칸·O 는 ''. 허용 밖 칸이 들어 있으면 throw */
export function newRowValues(values: Partial<Record<OverhaulCol, string>>): string[] {
  for (const k of Object.keys(values)) assertOverhaulMirrorCol(k, 'new_row');
  return OVERHAUL_COLUMNS.slice(0, overhaulColIndex('Q') + 1).map((c) =>
    c === 'O' ? '' : String((values as Record<string, string | undefined>)[c] ?? ''),
  );
}

/**
 * 머리줄 확인(V4★) — 1행 값 배열(A부터)을 받아 OVERHAUL_HEADER_CHECK_COLS(R1 뺀 나머지)가 OVERHAUL_HEADER 와 글자까지(앞뒤 공백 무시) 같으면 null,
 * 다르면 쉬운 말 문구(화면 빨간 띠). 다르면 들여오기·거울 둘 다 멈춤(앱 붙여넣기·저장·IT재고 쓰기는 됨).
 */
export function checkOverhaulHeader(headerRow: readonly unknown[] | null | undefined): string | null {
  const row = headerRow ?? [];
  const bad: string[] = [];
  for (const col of OVERHAUL_HEADER_CHECK_COLS) {
    const got = String(row[overhaulColIndex(col)] ?? '').trim();
    if (got !== OVERHAUL_HEADER[col]) bad.push(`${col}1 '${OVERHAUL_HEADER[col]}'`);
  }
  if (!bad.length) return null;
  const head = bad.slice(0, 3).join(', ') + (bad.length > 3 ? ` 외 ${bad.length - 3}칸` : '');
  return `오버홀 시트 머리줄이 예상과 달라요(${head}) — 시트 칸 순서가 바뀌었으면 IT재고 상세 사양 연결도 같이 확인해 주세요. 그동안 앱은 시트를 들여오지도, 시트에 적지도 않아요`;
}

// ───────── 날짜 칸 A ↔ overhaul_date ─────────

/** A칸 글자 꼴(실측 `yyyy. m. d` — 앞 0 없음, 점 뒤 띄어쓰기 한 칸). 읽을 때는 앞 0·끝 점·띄어쓰기 차이도 받음 */
export const OVERHAUL_DATE_RE = /^\s*(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?\s*$/;

/** 'YYYY-MM-DD' → 시트 A 글자 `yyyy. m. d`(앞 0 없음). 꼴이 아니면 '' */
export function overhaulDateText(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd ?? '').trim());
  return m ? `${m[1]}. ${Number(m[2])}. ${Number(m[3])}` : '';
}

/** 시트 A 글자 → 'YYYY-MM-DD'(달력에 없는 날·꼴 아님은 null — 기록 overhaul_date 도 null) */
export function parseOverhaulDateText(text: string): string | null {
  const m = OVERHAUL_DATE_RE.exec(String(text ?? ''));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return null;
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate(); // 그 달 마지막 날(UTC 계산 — 시간대 영향 없음)
  if (d > last) return null;
  const ymd = `${m[1]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return ymd >= OVERHAUL_DATE_MIN && ymd <= OVERHAUL_DATE_MAX ? ymd : null;
}

/** DB 검사와 같은 날짜 범위(이 밖이면 null — 연도 오타 막기는 화면 "날짜 이상"이 따로) */
export const OVERHAUL_DATE_MIN = '2015-01-01';
export const OVERHAUL_DATE_MAX = '2099-12-31';

// ───────── 열쇠·지문(M5) ─────────

/**
 * 찾기 열쇠 asset_key — NFKC(전각 → 반각) · 모든 띄어쓰기 없앰 · 대문자. '' = 번호 없음.
 * DB 검사: 영문 소문자·띄어쓰기 없음. 같은 기기·같은 날 하나(취소 안 된 것) = (asset_key, overhaul_date) 부분 유일 색인.
 */
export function overhaulAssetKey(raw: string | null | undefined): string {
  return String(raw ?? '').normalize('NFKC').replace(/\s+/g, '').toUpperCase();
}

/**
 * 원문 정리 — raw_hash(= sha256 hex of 이 글자)와 원문 표(raw_text)에 넣는 글자. 시트를 한 바퀴 돌아와도 같은 글자가 되게:
 * 맨 앞 BOM 뗌 · CRLF/CR → LF(실측: 시트 N 칸 128줄에 CR 이 남아 있음) · 줄마다 끝 공백·탭 뗌 · 전체 앞뒤 공백 뗌.
 * 줄 안 글자·빈 줄 수는 안 바꿈. 이 규칙을 바꾸면 이미 저장된 raw_hash·sheet_fingerprint 와 안 맞으므로 바꾸지 말 것.
 */
export function overhaulRawCanonical(text: string): string {
  return String(text ?? '')
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t ]+$/, ''))
    .join('\n')
    .trim();
}

/**
 * 시트 줄 지문 sheet_fingerprint 의 재료 글자 — sha256(hex) 는 서버가(node:crypto).
 * assetKey = overhaulAssetKey(B 가 비면 원문 번호) · dateText = A 칸 글자 그대로(앞뒤 공백만 뗌) · rawHash = sha256(overhaulRawCanonical(N)).
 * 앱이 만든 기록을 거울로 새 줄에 쓸 때도 같은 글자(dateText = overhaulDateText(overhaul_date))로 미리 계산해 둠.
 */
export function overhaulFingerprintInput(assetKey: string, dateText: string, rawHash: string): string {
  return `${assetKey}|${String(dateText ?? '').trim()}|${rawHash}`;
}

// ───────── DB 값 목록·길이(supabase/overhaul_specs_schema.sql 검사와 같음) ─────────

export const OVERHAUL_SOURCES = ['app', 'sheet'] as const;
export type OverhaulSource = (typeof OVERHAUL_SOURCES)[number];

export const OVERHAUL_CATEGORIES = ['', '노트북', '데스크탑'] as const;
export type OverhaulCategory = (typeof OVERHAUL_CATEGORIES)[number];

/** 원문 판 — new `[자산번호]` · hostname `[호스트네임]` · old `--- PC 정보 보고서 ---` · other 그 밖 · none 원문 없음 */
export const OVERHAUL_RAW_FORMATS = ['new', 'hostname', 'old', 'other', 'none'] as const;
export type OverhaulRawFormat = (typeof OVERHAUL_RAW_FORMATS)[number];

/** 거울 상태(M13·M14) — 기본 'off'(DB 기본값도 'off': 코드가 빼먹어도 시트에 붙지 않게). 거울을 켠 채 만든 기록만 'pending' 으로 넣음 */
export const OVERHAUL_MIRROR_STATES = ['pending', 'writing', 'done', 'conflict', 'error', 'off'] as const;
export type OverhaulMirrorState = (typeof OVERHAUL_MIRROR_STATES)[number];

/** 저장 때 시리얼 판정(V10) — '' = 판정 안 함, not_found = IT재고에서 기기를 못 찾음 */
export const OVERHAUL_SERIAL_CHECKS = ['', 'same', 'close', 'generic', 'stock_empty', 'paste_empty', 'different', 'not_found'] as const;
export type OverhaulSerialCheck = (typeof OVERHAUL_SERIAL_CHECKS)[number];

/** spec_unknown 에 들어갈 수 있는 조각 이름(lib/inventory/specLabel.ts SPEC_SLOTS 와 같은 글자) */
export const OVERHAUL_SPEC_SLOT_NAMES = ['CPU', '세대', 'RAM', 'SSD', 'HDD', '그래픽'] as const;

/** 거울 mirror_written 에 넣으면 안 되는 칸(원문 N 은 앱 DB 기록 표에 두지 않음 — M15, O·S·T 는 안 씀. R 은 DB 검사가 막아 빈 칸에만 씀) */
export const OVERHAUL_MIRROR_WRITTEN_FORBIDDEN: readonly OverhaulCol[] = ['N', 'O', 'R', 'S', 'T'];

/**
 * 오버홀 작업자 고르개 목록(2026-12-22 사용자 — "1.KJS 2.HYJ 3.KDW 4.KTY 5.MSJ 6.YSY 7.KKT 이렇게 목록나오고 아니면 이니셜 적게").
 * **이니셜만** 둡니다(공개 저장소 — 사람 이름을 코드에 쓰지 말 것). 사람이 바뀌면 **이 줄만** 고치면 됩니다.
 * 목록은 화면 고르개를 채울 뿐이고 **검사에는 안 씁니다** — 여기 없는 이니셜도 직접 적어 저장할 수 있습니다
 * (서버는 지금처럼 빈 값 금지 + `OVERHAUL_FIELD_MAX.worker` 자 수만 봅니다). 차례도 사용자가 준 그대로.
 * **★ 오버홀 PC `.bat` 의 번호 매핑(1~7)과 차례가 같아야 함** — 그 파일은 저장소 밖이라 바꾸면 사람에게 새 줄을 줄 것.
 */
export const OVERHAUL_WORKERS: readonly string[] = ['KJS', 'HYJ', 'KDW', 'KTY', 'MSJ', 'YSY', 'KKT'];

/**
 * 칸 글자 최대(DB 검사와 같음 — 넘으면 23514). 실측 최대(2026-12-10): B 40 · C 5 · D 16 · E 56 · F 62 · G 62 · H 44 · I 70 · J 50
 * · K 95(줄바꿈 있음) · L 89(줄바꿈 있음) · M 9 · P 23 · Q 22 · N 원문 2,319자. 들여오기·붙여넣기는 넣기 전에 이 값으로 검사(넘으면 그 줄만 "너무 김").
 */
export const OVERHAUL_FIELD_MAX = {
  asset_id: 60,
  asset_key: 60,
  raw_asset_id: 60,
  gubun: 60,
  os: 100,
  cpu: 200,
  board: 200,
  memory: 300,
  gpu: 300,
  ssd: 300,
  hdd: 300,
  power: 300,
  case_name: 300,
  worker: 40,
  spec_label: 60,
  serial_raw: 100,
  /** MAC 주소(2026-12-12) — parse.ts MAC_TEXT_MAX·DB check 와 같은 값(고치면 셋 다) */
  mac_address: 200,
  mirror_note: 300,
  placed_location: 30,
  created_by: 40,
  voided_by: 40,
  void_reason: 200,
  raw_text: 20_000,
} as const;

// ───────── 시리얼 기본값(V10 — 조립PC 보드 BIOS 기본 글자) ─────────

/**
 * 원본 [시리얼 번호 (S/N)] 줄·시트 Q·IT재고 시리얼이 이 글자면 "시리얼 확인 불가(조립PC)" = generic 회색, 막지 않음.
 * 실측(2026-12-10, 원본 S/N 있는 836줄): 'Default string' 276 · 'System Serial Number' 61 · 'To Be Filled By O.E.M.' 55(끝 점 없는 1 포함),
 *   Q 칸은 앞 둘을 첫 낱말만 'Default' 275 · 'System' 63 으로 적음(O.E.M. 줄은 Q 빈칸). 데스크탑 513줄 중 371줄이 기본값, 노트북 345줄 중 1줄.
 * 그 밖 줄은 흔한 BIOS 기본 글자(실측엔 없음 — 미리 넣음). 비교 = isGenericSerial(대소문자·앞뒤 공백·겹친 띄어쓰기·끝 점 무시, 통째 같음).
 */
export const OVERHAUL_GENERIC_SERIALS: readonly string[] = [
  'Default string',
  'System Serial Number',
  'To Be Filled By O.E.M.',
  'Default',
  'System',
  'Chassis Serial Number',
  'Base Board Serial Number',
  'System Product Name',
  'Not Applicable',
  'Not Specified',
  'Not Available',
  // 자산태그(SMBIOSAssetTag) 기본 글자 — 2026-12-18 §11-3. **진짜 번호일 리 없는 글자만** 넣을 것(owner.foreignKeyOf 도 이 목록을 씀)
  'No Asset Tag',
  'Asset Tag',
  'None',
  'N/A',
  'NA',
  'OEM',
  'O.E.M.',
  'Invalid',
  'Unknown',
  '0123456789',
  '123456789',
  '1234567890',
];

function serialCompare(raw: string): string {
  return String(raw ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\.+$/, '')
    .toLowerCase();
}
const GENERIC_SET: ReadonlySet<string> = new Set(OVERHAUL_GENERIC_SERIALS.map(serialCompare));

/** 기본값 시리얼인지 — 빈 글자는 false(빈 것은 paste_empty·stock_empty 로 따로). 같은 글자 반복(0000·XXXX — 영숫자 4자 이상)도 기본값 */
export function isGenericSerial(raw: string | null | undefined): boolean {
  const t = serialCompare(String(raw ?? ''));
  if (!t) return false;
  if (GENERIC_SET.has(t)) return true;
  const an = t.replace(/[^a-z0-9]/g, '');
  return an.length >= 4 && /^(.)\1+$/.test(an);
}

// ───────── 한도(M2·M7·M13·V15·V20·V21) ─────────

/** 붙여넣기 한 번(M2): 조각 40개 · 전체 400KB · 조각 하나 20,000자(= raw_text 최대) · 오버홀 날짜 30일 전~오늘 */
export const OVERHAUL_PASTE_MAX_BLOCKS = 40;
export const OVERHAUL_PASTE_MAX_BYTES = 400 * 1024;
export const OVERHAUL_PASTE_DATE_PAST_DAYS = 30;
/** 들여오기(M7): 모르는 줄이 이보다 많으면 저절로 안 하고 📥 버튼 · 버튼 한 번에 이 줄 수씩 이어서 */
export const OVERHAUL_IMPORT_AUTO_MAX = 50;
export const OVERHAUL_IMPORT_BATCH = 300;
/** 거울 차지(M13): 'writing' 이 이보다 오래되면 다음 실행이 시트를 다시 읽어 판단 */
export const OVERHAUL_MIRROR_RECLAIM_MS = 5 * 60_000;
/** [반영] 한 번에 IT재고 기기 최대(V20) */
export const OVERHAUL_STOCK_MAX_DEVICES = 30;
/** 이 대수를 넘으면 기기 사이 쉼(앱 전체 시트 분당 60회 한도) */
export const OVERHAUL_STOCK_PAUSE_AFTER = 12;
export const OVERHAUL_STOCK_PAUSE_MS = 3_000;
/** 요청 남은 시간이 이보다 적으면 남은 기기 멈추고 다시 누르게(page maxDuration 300) */
export const OVERHAUL_MIN_REMAINING_MS = 30_000;
/** 추천 선반 칩 수(V15) */
export const OVERHAUL_SHELF_HINT_COUNT = 3;
/** 로그 머리(V21 — 뒤에는 단계·건수·code 만, 자산번호·시리얼·원문·작업자 이름·시트 ID 금지) */
export const OVERHAUL_LOG_TAG = '[overhaul-spec]';

// ───────── CMD 올리기 창구(설계 docs/tasks/2026-12-15-overhaul-collect.md §2-7) ─────────
//
// 오버홀한 PC 의 수집 스크립트가 POST /api/export/overhaul/collect 로 **사양 원문만** 올립니다(파일 안 남김 — 파이프).
// 올리는 길은 구글시트·IT재고에 **한 글자도 안 씁니다**(시트 등록 🔁·선반 위치는 나중에 사람이 화면에서).
// 아래 값 목록·한도는 supabase/overhaul_specs_schema.sql **블록 D**(표 it_overhaul_inbox)의 검사와 같아야 함(고치면 둘 다).

/**
 * 창구 스위치 — false 면 키를 읽기 전에 503(비상 끄기 = 이 줄만 false).
 * 진짜 문은 키(아래 환경값)입니다 — 환경값을 지우고 재배포해도 503.
 */
export const OVERHAUL_COLLECT_ENABLED = true;

/**
 * ④단계(2026-12-18, 설계 docs/tasks/2026-12-18-overhaul-auto-collect.md) — CMD 로 올라오면 **사람 손 없이** IT재고 사양(B) 한 칸을 바로 넣음.
 * **2026-12-18 켠 채 배포**(사용자 Q1 "처음부터 켜서 배포" — 설계 추천 "꺼진 채 배포 → 1대 시험"을 뒤집음).
 * 비상 끄기 = 이 줄 false 한 줄 — 그다음 올리기부터 **지금(① 단계)과 글자까지 같게**: 기록만 만들고 MAC 읽기·같은 날 바꾸기·시트 쓰기 0.
 * 이 위에 기존 `OVERHAUL_STOCK_WRITE`(apply.ts 첫 줄)가 한 겹 더 — **둘 다 켜져야** IT재고에 씀.
 * 쓰는 칸은 **사양(B) 하나뿐** — 위치(J)는 자동으로 절대 안 씀(사람이 목록에서).
 */
export const OVERHAUL_COLLECT_AUTO_STOCK = true;
/** 한 요청에서 자동으로 IT재고에 넣는 최대 대수(넘는 분은 보류 auto_limit) — 구글 분당 60회 한도 */
export const OVERHAUL_COLLECT_AUTO_MAX = 6;
/** 자동으로 넣은 사양 이력 메모 꼬리(자산 이력 `사양 변경 … · 오버홀 사양(CMD)`) — 사람이 넣은 `오버홀 사양` 과 구분 */
export const OVERHAUL_COLLECT_AUTO_MEMO_TAIL = '오버홀 사양(CMD)';
/** 자동 처리가 시작 뒤 이 시간(ms)을 넘기면 남은 기기는 안 쓰고 멈춤(route maxDuration 120초 안) */
export const OVERHAUL_COLLECT_AUTO_BUDGET_MS = 80_000;

/** 창구 열쇠 환경값 **이름만**(값은 Vercel Production·Sensitive 에만, 32자 이상 — lib/stockExport/keyCheck.ts 가 검사) */
export const OVERHAUL_COLLECT_KEY_ENV = 'IT_OVERHAUL_COLLECT_KEY';

/** 다른 창구 열쇠와 **같은 값**이면 창구를 안 켬(503 not_configured — 예약 창구와 같은 규칙) */
export const OVERHAUL_COLLECT_OTHER_KEY_ENVS: readonly string[] = [
  'IT_STOCK_EXPORT_KEY',
  'IT_STOCK_RESERVE_KEY',
  'SALES_EXPORT_KEY',
];

/** 본문 한도 — 붙여넣기 칸과 같은 값(400KB · 40조각) */
export const OVERHAUL_COLLECT_MAX_BYTES = OVERHAUL_PASTE_MAX_BYTES;
export const OVERHAUL_COLLECT_MAX_BLOCKS = OVERHAUL_PASTE_MAX_BLOCKS;

/** 손볼 것(state 'new')이 이만큼 쌓이면 그만 받음 — 429 inbox_full */
export const OVERHAUL_COLLECT_INBOX_MAX = 200;
/** 최근 10분에 받은 줄이 이만큼이면 그만 받음 — 429 rate_limited(열쇠가 새도 표가 안 터지게) */
export const OVERHAUL_COLLECT_RATE_PER_10MIN = 60;
/** 폭주 막기 창(10분) · 그만 받을 때 Retry-After 초 */
export const OVERHAUL_COLLECT_RATE_WINDOW_MS = 10 * 60_000;
export const OVERHAUL_COLLECT_RETRY_AFTER_SEC = 600;

/** 화면 목록 한 번에 */
export const OVERHAUL_COLLECT_LIST_MAX = 50;

/**
 * 창구가 만든 기록의 created_by — **사람 이름이 아님**(누가 올렸는지는 모름).
 * 작업자(worker)는 따로 — 수집 스크립트가 물어본 `[작업자]` 블록 값(paste.ts rawWorkerOf), 안 적었으면 ''.
 */
export const OVERHAUL_COLLECT_CREATED_BY = 'CMD';

/** 깨짐 의심(§2-2 (2)5) — 고른 글에 `\uFFFD` 가 이만큼 이상이거나, euc-kr 쪽인데 서유럽 글자가 이 수를 넘으면 기록을 안 만들고 손볼 것으로 */
export const OVERHAUL_COLLECT_BROKEN_FFFD_MAX = 3;
export const OVERHAUL_COLLECT_BROKEN_LATIN_MAX = 20;

/** 응답 머리 x-it-collect-schema(칸 더하기는 1 그대로, 빼거나 뜻 바꾸면 2) · 응답 글 최대 바이트 */
export const OVERHAUL_COLLECT_SCHEMA = 'it-overhaul-collect/1';
export const OVERHAUL_COLLECT_REPLY_MAX_BYTES = 4 * 1024;

/** 창구 로그 머리(뒤에는 상태·code·조각 수·바이트 수·ms 만 — 원문·자산번호·호스트네임·키 금지) */
export const OVERHAUL_COLLECT_LOG_TAG = '[overhaul-collect]';

// ───────── 받은 원문함 표 값 목록(블록 D 검사와 같은 글자) ─────────

/** 줄 상태 — new 손볼 것 · done 기록됨 · void 치움(진짜 삭제 없음) */
export const OVERHAUL_INBOX_STATES = ['new', 'done', 'void'] as const;
export type OverhaulInboxState = (typeof OVERHAUL_INBOX_STATES)[number];

/**
 * 기록을 못 만든 이유 코드(§2-4 — 쉬운 말은 화면·창구 응답이 만듦). DB 검사는 `^[a-z0-9_]{0,40}$` 꼴만 봄
 * → **이유를 늘릴 때 SQL 이 필요 없음**(2026-12-16 `no_vendor_column` 을 그렇게 더함).
 */
export const OVERHAUL_INBOX_PROBLEMS = [
  'no_asset_id',
  'unreadable',
  'broken_text',
  'too_long',
  'same_day',
  'stock_read_failed',
  'db_error',
  /** 남의 기기인데 SQL 순서표 51번(오버홀 블록 E) 전 DB — '우리 기기'로 섞이지 않게 안 넣음(남의 기기 설계 §7-2) */
  'no_vendor_column',
  // ── 2026-12-18 ④단계(CMD 자동 처리) — 기록은 만들었지만 IT재고 사양은 자동으로 안 넣고 사람이 고를 것(SQL 없음 — 위 검사는 꼴만 봄)
  /** IT재고 노트북·데스크탑 탭에 같은 번호가 2줄 이상 */
  'dup_asset',
  /** IT재고에 없는 번호 — 기록만(IT재고는 안 건드림) */
  'not_in_stock',
  /** 다른 탭(모니터 등)에 있는 번호 */
  'not_pc',
  /** 번호와 MAC 이 서로 다른 기기를 가리킴 */
  'mac_other',
  /** 같은 MAC 이 기기 둘 이상을 가리킴 */
  'mac_many',
  /** 시리얼이 IT재고와 다름 */
  'serial_different',
  /** 한 번에 자동으로 넣는 대수(OVERHAUL_COLLECT_AUTO_MAX)를 넘음 */
  'auto_limit',
  /** 구글시트 사용 한도·쓰기 실패로 멈춤 */
  'sheet_quota',
] as const;
export type OverhaulInboxProblem = (typeof OVERHAUL_INBOX_PROBLEMS)[number];

/** 어느 길로 기록이 됐나 — '' 아직 · collect 창구가 바로 · screen 사람이 화면에서 */
export const OVERHAUL_INBOX_DONE_VIAS = ['', 'collect', 'screen'] as const;
export type OverhaulInboxDoneVia = (typeof OVERHAUL_INBOX_DONE_VIAS)[number];

/** 어느 길로 올라왔나(지금은 cmd 하나 — DB 검사 `^[a-z0-9_]{1,20}$`) */
export const OVERHAUL_INBOX_VIA_CMD = 'cmd';

/** 받은 원문함에 담는 원문 판 — 머리말이 있는 셋만(other·none 은 안 담음, DB check 23514) */
export const OVERHAUL_INBOX_RAW_FORMATS = ['new', 'hostname', 'old'] as const;
export type OverhaulInboxRawFormat = (typeof OVERHAUL_INBOX_RAW_FORMATS)[number];

/** 바이트를 어느 쪽으로 읽었는지(DB check — 둘뿐) */
export const OVERHAUL_COLLECT_CHARSETS = ['utf-8', 'euc-kr'] as const;
export type OverhaulCollectCharset = (typeof OVERHAUL_COLLECT_CHARSETS)[number];

/** 받은 원문함 글자 길이(블록 D 검사와 같은 값) */
export const OVERHAUL_INBOX_FIELD_MAX = {
  raw_text: OVERHAUL_FIELD_MAX.raw_text,
  asset_hint: 60,
  done_by: 40,
  voided_by: 40,
} as const;

/** 담은 원문 판이 표가 받는 셋 중 하나인지(아니면 줄을 만들지 말 것 — 23505 아닌 23514 로 묶음이 통째로 실패) */
export function isOverhaulInboxRawFormat(v: string): v is OverhaulInboxRawFormat {
  return (OVERHAUL_INBOX_RAW_FORMATS as readonly string[]).includes(v);
}
