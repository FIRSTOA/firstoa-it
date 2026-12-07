/**
 * IT재고 시트 A칸 `구분` 수식을 옮김 — **시트 수식을 바꾸면 이 파일도 같이 + 값 비교**(설계 2026-12-02-asset-history-spec-forecast §0-5·R17).
 * 순수(import 없음 — Node 로 바로 돌려 볼 수 있음, 화면·서버 둘 다 씀).
 *
 * 시트(2026-12-03 실측 — 노트북·데스크탑 탭 A칸은 각각 수식 한 가지, 줄 번호만 다름):
 *   B = 사양(PC라벨) `CPU/세대/RAM/SSD/HDD/그래픽`(예 `I5/11/8/256/X/내장`), C = VGA = B 6번째 칸에서 숫자만(`내장` → 빈칸),
 *   G = 품목, M = 자산번호. "세대" = VALUE(MID(B,4,2)) = 라벨 4~5번째 글자 두 개(`I5/09/…` → 9, `I5/210/…` → 21).
 *   글자 비교(LEFT(B,2)="I5" 등)는 시트처럼 대소문자를 안 가림, 결과 앞 두 글자는 라벨 글자 그대로(LEFT(B,2)).
 * 사용자 결정(2026-12-03 Q5): 예측도 **시트 수식대로**(9세대부터 고사 — 사용자 말 "10세대"와 한 칸 다름, 고치려면 시트 수식부터).
 *
 * 쓰는 곳: lib/stockForecast/requestCode.ts(영업 요청 사양 → 구분 짐작). 시트와 같은지 보는 법 = 저장소 밖 읽기 전용 스크립트로
 * 두 탭 A칸 값과 gubunFromLabel(품목, B, {assetId: M, item: G}) 을 줄마다 비교(데스크탑·노트북 전부 같아야 함).
 */

export type GubunCategory = '데스크탑' | '노트북';

/**
 * 계산 재료(영업 글에서 읽은 값을 넣을 때).
 *  cpu2 = 라벨 앞 두 글자(I5·U7·A5·M2 …), gen = 세대 숫자(null = 세대 글자를 숫자로 못 읽음 — 시트처럼 'I5 확인필요'·노트북은 '#VALUE!'),
 *  vga = C칸 숫자(내장·빈칸 = 0), has5080 = 라벨 어디에든 '5080'(A9·U9 데스크탑만 봄)
 */
export type GubunInput = { category: GubunCategory; cpu2: string; gen: number | null; vga: number; has5080: boolean };

const up = (s: string) => s.toUpperCase();

/**
 * 시트 VALUE() 흉내 — 빈 글자 = 0, 숫자 꼴(앞뒤 공백 허용)만 숫자, 아니면 null(시트에선 #VALUE! 오류).
 * (시트 VALUE 는 날짜·%·통화도 숫자로 읽지만 라벨 두 글자·숫자만 남긴 C칸에선 안 나옴 — 실측 1169줄 전부 같음)
 */
export function sheetValue(s: string): number | null {
  const t = String(s ?? '').trim();
  if (t === '') return 0;
  if (!/^[+-]?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

/** C칸 VGA 수식: B 의 다섯 번째 '/' 뒤 글자에서 숫자만(REGEXEXTRACT 는 시작 고정 없음 — 맨 왼쪽 맞는 곳). 못 찾으면 '' */
export function vgaCellFromLabel(label: string): string {
  const m = /(?:[^/]+\/){5}(.*)/.exec(String(label ?? ''));
  if (!m) return '';
  return m[1].replace(/[^0-9]/g, '');
}

/** 시트 세대 = VALUE(MID(B,4,2)) — 못 읽으면 null */
export function genFromLabel(label: string): number | null {
  return sheetValue(String(label ?? '').slice(3, 5));
}

const DESK_I_U = new Set(['I7', 'I5', 'I9', 'U9', 'U7']);
const NOTE_I = new Set(['I7', 'U5', 'I5', 'I9']);

/**
 * 데스크탑 수식의 CPU 갈래(앞 검사 — 자산번호·라벨 빈칸·M·품목·숫자 개수 — 를 지난 뒤).
 * l2 = 라벨 앞 두 글자(결과에 그대로), gen = 세대(null = 오류 → IFERROR 로 'l2 확인필요'), vga = VALUE(C).
 */
function desktopBranch(l2: string, gen: number | null, vga: number, has5080: boolean): string {
  const u = up(l2);
  if (u === 'A5') return 'A5고사데';
  if (u === 'A9') return has5080 ? 'A9고설데' : 'A9고사데';
  if (!DESK_I_U.has(u)) return `${l2}일사데`;
  if (u === 'U7') return 'U7고사데';
  if (u === 'U9') return has5080 ? 'U9고설데' : vga >= 1660 ? 'U9고설데' : 'U9일사데';
  // I5·I7·I9 — 세대를 읽는 순간 오류면 IFERROR → 'l2 확인필요'
  if (gen === null) return `${l2} 확인필요`;
  if ((u === 'I5' || u === 'I7') && gen >= 8 && gen <= 10 && vga >= 1000) return `${l2}일설데`;
  if ((u === 'I5' && gen >= 12) || gen >= 9) {
    if (vga >= 1660) return `${l2}고설데`;
    if (vga <= 730 || vga >= 1000) return `${l2}고사데`;
    return `${l2}일사데`;
  }
  // 수식에 있는 '세대 = 9' 갈래는 위 '9 이상'에 다 걸려 나오지 않음
  return `${l2}일사데`;
}

/** 노트북 수식의 CPU 갈래('/' 있고 MINI·M숫자 아닌 뒤). 세대 오류는 IFERROR 가 없어 시트에 '#VALUE!' */
function notebookBranch(l2: string, gen: number | null, vga: number): string {
  const u = up(l2);
  if (u.startsWith('U')) return vga >= 1050 ? `${l2}고설노` : `${l2}고사노`;
  if (!NOTE_I.has(u)) return `${l2}일사노`;
  if (gen === null) return '#VALUE!';
  if (gen >= 9) {
    if (vga >= 1080) return `${l2}고설노`;
    if (vga <= 730 || vga === 1060) return `${l2}고사노`;
    return `${l2}일사노`;
  }
  // '세대 = 9 → 일설노' 갈래는 위에 다 걸려 나오지 않음(그래서 일설노는 안 나옴)
  return `${l2}일사노`;
}

/**
 * 재료로 구분 계산(영업 글 짐작용). cpu2 가 'M'으로 시작하면 데스크탑 = 맥미니, 노트북 = 'M#맥북'(두 번째 글자가 숫자일 때).
 * 시트 앞 검사(라벨 빈칸·숫자 개수 등)는 재료엔 없으므로 안 봄 — 라벨이 있으면 gubunFromLabel 을 쓸 것.
 */
export function gubunFromParts(i: GubunInput): string {
  const l2 = String(i.cpu2 ?? '').trim().slice(0, 2);
  const vga = Number.isFinite(i.vga) ? i.vga : 0;
  if (i.category === '데스크탑') {
    if (up(l2.slice(0, 1)) === 'M') return '맥미니';
    return desktopBranch(l2, i.gen, vga, i.has5080);
  }
  if (up(l2.slice(0, 1)) === 'M' && /^\d$/.test(l2.slice(1, 2))) return `${l2}맥북`;
  return notebookBranch(l2, i.gen, vga);
}

/**
 * IT 라벨(B칸 글자 그대로)로 시트 A칸 값을 계산 — 시트와 줄마다 맞춰 보는 함수.
 * row(선택): assetId = M칸 자산번호(데스크탑 수식은 비면 ''), item = G칸 품목(데스크탑 탭에 '노트북'·노트북 탭에 '데스크탑'이면 '').
 * row 를 안 주면 자산번호 있음·품목 같음으로 봄.
 */
export function gubunFromLabel(
  category: GubunCategory,
  label: string,
  row?: { assetId?: string; item?: string },
): string {
  const B = String(label ?? '');
  const G = String(row?.item ?? '');
  const l1 = up(B.slice(0, 1));
  const l2 = B.slice(0, 2);
  const vga = sheetValue(vgaCellFromLabel(B)) ?? 0;
  if (category === '데스크탑') {
    if (row && String(row.assetId ?? '') === '') return '';
    if (B === '') return '확인필요';
    if (l1 === 'M') return '맥미니';
    if (G === '노트북') return '';
    if (B.replace(/[0-9]/g, '').length === B.length) return '확인필요';
    if (B.replace(/[^0-9]/g, '').length < 2) return `${l2} 확인필요`;
    return desktopBranch(l2, genFromLabel(B), vga, up(B).includes('5080'));
  }
  if (B === '') return '';
  if (G === '데스크탑') return '';
  if (!B.includes('/')) return B;
  if (up(B.slice(0, 4)) === 'MINI') return '맥미니';
  if (l1 === 'M' && /^\d$/.test(B.slice(1, 2))) return `${l2}맥북`;
  return notebookBranch(l2, genFromLabel(B), vga);
}

/** 시트 A칸이 "우리 구분코드 꼴"인가 — `XX고|일사|설데|노` · `맥미니` · `M숫자맥북`(그 밖 = 빈칸·확인필요·모델명·오류 → 사양을 적어야 함) */
export function isGubunCode(code: string): boolean {
  const c = String(code ?? '').trim();
  return splitGubunCode(c) !== null || c === '맥미니' || /^[Mm]\d맥북$/.test(c);
}

/** 구분코드 모양(`I5고사데`)이면[CPU두글자, 고|일, 사|설, 데|노] — 아니면 null */
export function splitGubunCode(code: string): { cpu2: string; tier: '고' | '일'; use: '사' | '설'; kind: '데' | '노' } | null {
  const m = /^([A-Za-z0-9]{2})(고|일)(사|설)(데|노)$/.exec(String(code ?? '').trim());
  if (!m) return null;
  return { cpu2: m[1], tier: m[2] as '고' | '일', use: m[3] as '사' | '설', kind: m[4] as '데' | '노' };
}
