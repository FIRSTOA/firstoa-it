/**
 * ITAS 규칙 — 순수(import 는 types·feedRow(순수, 시각 normHm)만, 화면·서버 공용). 설계 「①' 읽기만」 J15·J16·J18·J21·K15·K17·K18
 * + ② 창구(docs/tasks/2026-12-10-itas-window.md M32·M37, 검사실 조건 C3).
 *  - maskPhones: 목록 한 줄 요약의 전화 꼴 가림(상세 본문은 원문)
 *  - csDoneOf·sheetStatusKind: CS 쪽 끝남(앱 기준 또는 시트 처리여부 꼴)
 *  - workStatusOf: IT 처리 상태(서버가 계산 — 화면 값 안 믿음)
 *  - isHiddenByDefault·isOpenForIt: 목록 기본 숨김·미처리
 *  - handlingKey·sameHandlingValue: 처리 칸 비교 열쇠 한 곳(비교·보내기 계획 공용 — M32·C3)
 *  - compareHandling: 우리 처리 ↔ CS 쪽·누적 시트 처리 칸마다 비교(null = 모름 칸은 뺌)
 *  - csSideOf: CS 쪽 비교 기준 고르기(M37 — cs_handling jsonb 읽기는 normalize.storedCsHandlingOf 한 곳) · isMissingCsSheetKeyError(A2 전 판정)
 *  - copyFields: [CS 앱에 붙일 값]·[시트에 붙일 값] 글 모양 한 곳(그대로)
 *  - checkWorkInput: 저장 전 칸 검사
 */
import { normHm } from './feedRow';
import {
  ITAS_RESULT_OPTIONS,
  ITAS_TRANSFER_RESULTS,
  type CopyField,
  type CsCompare,
  type CsFieldState,
  type CsHandling,
  type HandlingField,
  type ItasListRow,
  type ItasResultOption,
  type ItasStatus,
  type ItasWork,
  type ItasWorkInput,
  type SheetHandling,
} from './types';

// ───────── 전화 꼴 가림(J16) ─────────

// 휴대폰: 010·011·016~019 (+82 붙은 꼴도), 가운데 3~4자리, 끝 4자리. 칸 사이 '-' '.' 공백 0~3자.
const MOBILE_RE = /(?<![0-9])(?:\+?82[-.\s]{0,3}0?|0)(1[016789])[-.\s]{0,3}(\d{3,4})[-.\s]{0,3}(\d{4})(?![0-9])/g;
// 일반 전화: 02·031~064·070·050x·080, 가운데 3~4자리, 끝 4자리.
const LANDLINE_RE = /(?<![0-9])(0(?:2|[3-6][1-5]|70|50\d|80))[-.)\s]{0,3}(\d{3,4})[-.\s]{0,3}(\d{4})(?![0-9])/g;

/** 글 안의 전화번호 꼴을 앞자리만 남기고 가림('010-****-****', '02-***-****') */
export function maskPhones(s: string): string {
  if (!s) return '';
  return s
    .replace(MOBILE_RE, (_m, p: string, mid: string) => `0${p}-${'*'.repeat(mid.length)}-****`)
    .replace(LANDLINE_RE, (_m, p: string, mid: string) => `${p}-${'*'.repeat(mid.length)}-****`);
}

// ───────── 비교용 정리 ─────────

/** 공백 정리(앞뒤 자르고 여러 칸 → 한 칸) */
export function normSpace(s: string | null | undefined): string {
  return (s ?? '').replace(/\s+/g, ' ').trim();
}

/** 처리여부 비교 열쇠 — 공백·'/'·대소문자 무시("처리 완료"="처리완료", "AS이관"="A/S이관") */
export function resultKey(s: string | null | undefined): string {
  return (s ?? '').replace(/[\s/]+/g, '').toLowerCase();
}

/** 시각 비교 열쇠 — '9:30' = '09:30'(M32 — 규칙은 feedRow.normHm 한 곳). 시각 꼴이 아니면 공백 정리만 */
export function hmKey(s: string | null | undefined): string {
  return normHm(normSpace(s));
}

// CS 원격 시트 가림 사본(CS reception-sheet-open maskPhones 와 같은 꼴 — 가운데 자리만 ****, 대표번호는 뒤 4자리).
// 이미 가린 값에 다시 써도 그대로(가운데가 숫자가 아니면 안 맞음).
const CS_PHONE_RE = /(?<![\dA-Za-z])(?<!\d-)(0\d{1,2})([-.\s]?)(\d{3,4})([-.\s]?)(\d{4})(?![\dA-Za-z])/g;
const CS_REP_PHONE_RE = /(?<![\dA-Za-z-])(1[5-9]\d{2})-(\d{4})(?![\dA-Za-z-])/g;

/** 처리내용을 CS 원격 시트가 보여 주는 꼴로 가림(비교 전용 — 저장·보내기에는 안 씀) */
export function csMaskPhones(s: string): string {
  return (s ?? '')
    .replace(CS_PHONE_RE, (_m, a: string, s1: string, _mid: string, s2: string, b: string) => `${a}${s1 || '-'}****${s2 || '-'}${b}`)
    .replace(CS_REP_PHONE_RE, (_m, a: string) => `${a}-****`);
}

/**
 * 처리 칸 비교 열쇠 한 곳(M32·C3): 처리여부 = resultKey, 시작·종료 = hmKey(0 채움), 그 밖 = 공백 정리.
 * fromSheet(= CS 값이 원격 시트에서 온 가린 값 — 원격 탭 줄·stale 키 조회)일 때만 처리내용의 전화 꼴을 CS 처럼 가린 뒤 비교.
 * 앱 값 칸은 원문 그대로 비교(C3).
 */
export function handlingKey(f: HandlingField, v: string | null | undefined, fromSheet = false): string {
  if (f === 'result') return resultKey(v);
  if (f === 'start' || f === 'end') return hmKey(v);
  if (f === 'handled' && fromSheet) return normSpace(csMaskPhones(v ?? ''));
  return normSpace(v);
}

/** 두 값이 같은 처리 칸 값인지 — null(모름)은 null 끼리만 같음 */
export function sameHandlingValue(f: HandlingField, a: string | null | undefined, b: string | null | undefined, fromSheet = false): boolean {
  const an = a === null || a === undefined;
  const bn = b === null || b === undefined;
  if (an || bn) return an && bn;
  return handlingKey(f, a, fromSheet) === handlingKey(f, b, fromSheet);
}

/** 처리여부 글을 J15 목록 값으로(같은 열쇠면 그 값), 목록 밖이면 '' */
export function matchResultOption(raw: string | null | undefined): ItasResultOption | '' {
  const k = resultKey(raw);
  if (!k) return '';
  return ITAS_RESULT_OPTIONS.find((o) => resultKey(o) === k) ?? '';
}

// ───────── CS 쪽 끝남(K15) ─────────

export type SheetStatusKind = 'none' | 'open' | 'done' | 'transfer' | 'swap' | 'cancel';

/**
 * 시트 처리여부에서 "아직 일하는 중" 꼴(사용자 결정 2026-12-10 — 끝남 낱말보다 먼저 봄):
 * '대기'가 들어감(예: "교체 결정 대기중") 또는 정해 둔 일 낱말 바로 뒤 '중'(확인중·진행중·문의중 …).
 * '…중' 은 앞 낱말을 정해 둠 — '중복'(중복접수 = 끝남)·'중고' 처럼 '중'으로 시작하는 낱말이 안 걸리게(오탐 줄이기).
 * resultKey(공백·'/' 뺌) 뒤 글에 씀 → "확인 중" = "확인중".
 */
const SHEET_PENDING_RE =
  /대기|(?:확인|진행|문의|처리|검토|수리|점검|작업|통화|요청|조치|준비|협의|상담|회신|연락|배송|발송|교체|방문|출동|설치|입고)중/;

/**
 * 시트 처리여부(자유 글) 꼴 나누기 — 위에서부터:
 *   빈칸 → none · 일하는 중 꼴('대기'·'…중' — SHEET_PENDING_RE) → open · 취소·중복 → cancel · 교체 → swap ·
 *   방문·이관·A/S접수 → transfer · 완료·해결·재접수 → done · 그 밖 글 → open.
 * done·transfer·swap·cancel = 끝남. ('재접수' = 끝남 — 사용자 결정 2026-12-10, CS 앱 쪽(처리여부 있으면 끝남)·workStatusOf 와 같게)
 */
export function sheetStatusKind(raw: string | null | undefined): SheetStatusKind {
  const k = resultKey(raw);
  if (!k) return 'none';
  if (SHEET_PENDING_RE.test(k)) return 'open';
  if (k.includes('취소') || k.includes('중복')) return 'cancel';
  if (k.includes('교체')) return 'swap';
  if (k.includes('방문') || k.includes('이관') || k.includes('as접수')) return 'transfer';
  if (k.includes('완료') || k.includes('해결') || k.includes('재접수')) return 'done';
  return 'open';
}

const APP_DONE_STATES = new Set(['완료', '원격완료']);

/**
 * CS 쪽 끝남 = 앱 기준 끝남(상태 완료·원격완료, 또는 CS 규칙대로 처리여부나 종료가 있음)
 *           또는 시트 처리여부가 끝난 꼴(sheetStatusKind 가 done·transfer·swap·cancel).
 */
export function csDoneOf(
  state: string | null | undefined,
  csHandling: Partial<CsHandling> | null | undefined,
  sheetHandling: Partial<SheetHandling> | null | undefined,
): boolean {
  if (APP_DONE_STATES.has(normSpace(state))) return true;
  if (csHandling && (normSpace(csHandling.result) !== '' || normSpace(csHandling.end) !== '')) return true;
  const kind = sheetStatusKind(sheetHandling?.result);
  return kind === 'done' || kind === 'transfer' || kind === 'swap' || kind === 'cancel';
}

// ───────── IT 처리 상태(J18) ─────────

const TRANSFER_KEYS = new Set<string>(ITAS_TRANSFER_RESULTS.map((r) => resultKey(r)));

/** 보류 → 보류 / 방문·A/S·교체이관 → 이관 / 처리여부나 종료 → 완료 / 시작이나 처리자 → 처리중 / 그 밖 대기 */
export function workStatusOf(input: { hold: boolean; result: string; startHm: string; endHm: string; handler: string }): ItasStatus {
  if (input.hold) return '보류';
  const r = normSpace(input.result);
  if (r && TRANSFER_KEYS.has(resultKey(r))) return '이관';
  if (r || normSpace(input.endHm)) return '완료';
  if (normSpace(input.startHm) || normSpace(input.handler)) return '처리중';
  return '대기';
}

// ───────── 목록 숨김·미처리(I12) ─────────

type HideBrief = Pick<NonNullable<ItasListRow['work']>, 'status'> | null;
/** 미처리 판정에 쓰는 처리 줄 요약 — humanSaved 를 빼먹으면 tsc 가 막음(목록·상세·홈·멈춤·운영 보고서가 같은 숫자여야) */
export type WorkBrief = Pick<NonNullable<ItasListRow['work']>, 'status' | 'humanSaved'> | null;

/** 앱 지움·IT 아님·시트에서 사라짐(시트만 줄)은 기본 숨김 — 처리 줄이 있으면(IT 가 연 건) 숨기지 않음(빨갛게) */
export function isHiddenByDefault(t: Pick<ItasListRow, 'flag'>, work: HideBrief): boolean {
  return t.flag !== '' && work === null;
}

/**
 * 미처리 = 처리 줄이 처리중·보류면 미처리 · 이관·완료면 끝 ·
 * '대기'(IT 가 처리자·처리여부·시각·보류를 아무것도 안 적음 — 열기만 함)면 CS 쪽을 따름(사용자 결정 2026-12-10 — CS·시트가 끝났으면 미처리에서 뺌).
 * 사람이 한 번도 [저장] 안 한 처리중·보류 줄(updated_by 빈칸 — 상세를 열 때 openItasWork 가 CS 처리자로 미리 채워 '처리중'이 됨)도 '대기'처럼
 * CS 를 따름(2026-12-17 원인규 F3 — 예전엔 CS 가 끝나도 영영 미처리였음). 사람이 저장한 줄은 예전 그대로.
 * 처리 줄이 없으면 CS 쪽이 아직 안 끝남. (목록·상세 isNew·보기 칩·화면 ItasListView·홈·멈춤·운영 보고서가 이 함수 하나)
 */
export function isOpenForIt(t: Pick<ItasListRow, 'csDone'>, work: WorkBrief): boolean {
  if (work) {
    if (work.status === '대기') return !t.csDone;
    if (!work.humanSaved && (work.status === '처리중' || work.status === '보류')) return !t.csDone;
    return work.status === '처리중' || work.status === '보류';
  }
  return !t.csDone;
}

// ───────── 우리 ↔ CS 앱·시트 비교(J21) ─────────

const APP_FIELDS: HandlingField[] = ['handler', 'result', 'handled', 'start', 'end'];
const SHEET_FIELDS: HandlingField[] = ['handler', 'result', 'handled'];

type OurHandling = Pick<ItasWork, 'handler' | 'result' | 'handled' | 'startHm' | 'endHm'>;
type TheirHandling = Partial<Record<HandlingField, string | null | undefined>>;

function ourValue(w: OurHandling, f: HandlingField): string {
  switch (f) {
    case 'handler':
      return w.handler;
    case 'result':
      return w.result;
    case 'handled':
      return w.handled;
    case 'start':
      return w.startHm;
    case 'end':
      return w.endHm;
  }
}

/**
 * 칸마다: 우리 = 그쪽 → same / 그쪽이 base 그대로 → ours(CS 에 안 보냄) / 우리가 base 그대로 → theirs(그쪽에서 바뀜) / 그 밖 → both.
 * base 가 없으면(처음 열 때 그쪽이 없었음) 빈 값으로 봄. 'app' = CS 쪽(창구·앱 — 처리자·처리여부·처리내용·시작·종료),
 * 'sheet' = 누적 시트(처리자·처리여부·처리내용). 그쪽 값이 null(모름 — M12)인 칸은 비교에서 뺌.
 * opts.fromSheet = CS 값이 원격 시트에서 온 가린 값(C3 — 처리내용 전화 꼴을 가린 뒤 비교). 칸 비교는 handlingKey 한 곳.
 * 전체: both 칸이 있거나 ours·theirs 가 섞이면 both → theirs → ours → same. 처리 줄이나 그쪽 값이 없으면 'none'.
 */
export function compareHandling(
  work: OurHandling | null,
  theirs: TheirHandling | null | undefined,
  base: TheirHandling | null | undefined,
  side: 'app' | 'sheet',
  opts: { fromSheet?: boolean } = {},
): CsCompare {
  if (!work || !theirs) return { state: 'none', fields: {} };
  const fields: Partial<Record<HandlingField, CsFieldState>> = {};
  const b = base ?? {};
  const fs = opts.fromSheet === true;
  for (const f of side === 'app' ? APP_FIELDS : SHEET_FIELDS) {
    const tv = theirs[f];
    if (tv === null) continue; // 모름 — 저장된 값 유지(M12), 비교 안 함
    const o = handlingKey(f, ourValue(work, f), fs);
    const t = handlingKey(f, tv, fs);
    const bv = handlingKey(f, b[f] ?? '', fs);
    if (o === t) fields[f] = 'same';
    else if (t === bv) fields[f] = 'ours';
    else if (o === bv) fields[f] = 'theirs';
    else fields[f] = 'both';
  }
  const states = Object.values(fields);
  const has = (s: CsFieldState) => states.includes(s);
  let state: CsFieldState = 'same';
  if (has('both') || (has('ours') && has('theirs'))) state = 'both';
  else if (has('theirs')) state = 'theirs';
  else if (has('ours')) state = 'ours';
  return { state, fields };
}

// ───────── CS 쪽 비교 기준 고르기(M37) ─────────

/** CS 쪽 처리 칸 다섯(null = 모름 — M12) */
export type CsSideHandling = Record<HandlingField, string | null>;

/**
 * CS 쪽 비교 기준(M37): 창구 열쇠(앱 app_key 또는 원격 탭 cs_sheet_key)가 있으면 cs_handling 다섯 칸('app'),
 * 없고 누적 시트 열쇠만 있으면 누적 sheet_handling 세 칸('sheet' — ①'' 그대로, 시작·종료는 모름), 둘 다 없으면 null.
 * csHandling 은 부르는 쪽이 normalize.storedCsHandlingOf 로 읽어 넘김(jsonb 읽기 한 곳 — rules 는 normalize 를 import 못 함: 그쪽이 rules 를 씀).
 * fromSheet(C3) = 원격 탭 줄만 접수(앱 열쇠 없음) 또는 _stale — CS 값이 원격 시트의 가린 값.
 */
export function csSideOf(t: {
  appKey: string | null;
  csSheetKey: string | null;
  sheetKey: string | null;
  csHandling: (Partial<CsSideHandling> & { _stale?: boolean }) | null;
  sheetHandling: Partial<SheetHandling> | null;
}): { side: 'app' | 'sheet' | null; handling: CsSideHandling | null; fromSheet: boolean } {
  if (t.appKey || t.csSheetKey) {
    const h = t.csHandling;
    const pick = (f: HandlingField): string | null => {
      const v = h?.[f];
      return v === null ? null : typeof v === 'string' ? v : '';
    };
    return {
      side: 'app',
      handling: { handler: pick('handler'), result: pick('result'), handled: pick('handled'), start: pick('start'), end: pick('end') },
      fromSheet: (!t.appKey && !!t.csSheetKey) || h?._stale === true,
    };
  }
  if (t.sheetKey) {
    const s = t.sheetHandling ?? {};
    return {
      side: 'sheet',
      handling: { handler: s.handler ?? '', result: s.result ?? '', handled: s.handled ?? '', start: null, end: null },
      fromSheet: false,
    };
  }
  return { side: null, handling: null, fromSheet: false };
}

/** A2 전 DB(cs_sheet_key 칸 없음) 판정 — select 42703 · 쓰기 PGRST204 + 오류 글에 낱말 cs_sheet_key 가 있을 때만 */
export function isMissingCsSheetKeyError(
  error: { code?: string | null; message?: string | null; details?: string | null; hint?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  const code = String(error.code ?? '');
  if (code !== '42703' && code !== 'PGRST204') return false;
  return /\bcs_sheet_key\b/.test(`${error.message ?? ''} ${error.details ?? ''} ${error.hint ?? ''}`);
}

// ───────── 붙일 값(K17·K18) ─────────

/**
 * 저장된 처리 값 → 칸마다 복사할 글 + [한 번에 복사] 여러 줄 글.
 *   앱: 시작 · 종료 · 처리여부(CS 앱은 고르기 칸 → copy=false) · 처리자 · 처리내용
 *   시트: 처리여부 · 처리자 · 처리내용(시트는 글 칸이라 처리여부도 복사)
 *   all: `처리완료 · 홍길동 · 09:30~10:00` / `처리내용: …`
 */
export function copyFields(work: OurHandling | null, side: 'app' | 'sheet'): { fields: CopyField[]; all: string } {
  if (!work) return { fields: [], all: '' };
  const start = normSpace(work.startHm);
  const end = normSpace(work.endHm);
  const result = normSpace(work.result);
  const handler = normSpace(work.handler);
  const handled = (work.handled ?? '').replace(/\r\n?/g, '\n').trim();
  const fields: CopyField[] =
    side === 'app'
      ? [
          { label: '시작', value: start, copy: true },
          { label: '종료', value: end, copy: true },
          { label: '처리여부', value: result, copy: false },
          { label: '처리자', value: handler, copy: true },
          { label: '처리내용', value: handled, copy: true },
        ]
      : [
          { label: '처리여부', value: result, copy: true },
          { label: '처리자', value: handler, copy: true },
          { label: '처리내용', value: handled, copy: true },
        ];
  const time = start && end ? `${start}~${end}` : start ? `${start}~` : end ? `~${end}` : '';
  const head = [result, handler, side === 'app' ? time : ''].filter(Boolean).join(' · ');
  const all = [head, handled ? `처리내용: ${handled}` : ''].filter(Boolean).join('\n');
  return { fields, all };
}

// ───────── 저장 전 칸 검사(J20) ─────────

const HM_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 문제 있으면 쉬운 말 한 줄, 없으면 null.
 * 처리자 = 이름 목록 또는 빈칸(keep.handler = 지금 저장된 처리자 — CS 에서 받아 채운 이름이 목록에 없어도 그대로 두면 통과),
 * 처리여부 = J15 목록 또는 빈칸, 시각 = HH:mm 또는 빈칸, 길이(처리자·저장한 사람 20 · 처리내용 2000 · 이관 메모 500).
 */
export function checkWorkInput(input: ItasWorkInput, staffNames: readonly string[], keep?: { handler?: string }): string | null {
  if (!UUID_RE.test(input.ticketId ?? '')) return '접수 번호가 올바르지 않아요';
  const handler = normSpace(input.handler);
  if (handler && !staffNames.includes(handler) && handler !== normSpace(keep?.handler)) return '처리자는 이름 목록에서 골라 주세요';
  if (handler.length > 20) return '처리자 이름이 너무 길어요(20자까지)';
  const result = normSpace(input.result);
  if (result && !(ITAS_RESULT_OPTIONS as readonly string[]).includes(result)) return '처리여부는 목록에서 골라 주세요';
  const start = normSpace(input.startHm);
  const end = normSpace(input.endHm);
  if (start && !HM_RE.test(start)) return '시작 시각은 09:30 처럼 적어 주세요';
  if (end && !HM_RE.test(end)) return '종료 시각은 09:30 처럼 적어 주세요';
  if ((input.handled ?? '').length > 2000) return '처리내용이 너무 길어요(2000자까지)';
  if ((input.transferNote ?? '').length > 500) return '이관 메모가 너무 길어요(500자까지)';
  if (normSpace(input.by).length > 20) return '저장하는 사람 이름이 너무 길어요(20자까지)';
  if (typeof input.hold !== 'boolean') return '보류 칸이 올바르지 않아요';
  return null;
}
