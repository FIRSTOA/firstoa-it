/**
 * ITAS 규칙 — 순수(import 는 types 만, 화면·서버 공용). 설계 「①' 읽기만」 J15·J16·J18·J21·K15·K17·K18.
 *  - maskPhones: 목록 한 줄 요약의 전화 꼴 가림(상세 본문은 원문)
 *  - csDoneOf·sheetStatusKind: CS 쪽 끝남(앱 기준 또는 시트 처리여부 꼴)
 *  - workStatusOf: IT 처리 상태(서버가 계산 — 화면 값 안 믿음)
 *  - isHiddenByDefault·isOpenForIt: 목록 기본 숨김·미처리
 *  - compareHandling: 우리 처리 ↔ CS 앱·시트 처리 칸마다 비교
 *  - copyFields: [CS 앱에 붙일 값]·[시트에 붙일 값] 글 모양 한 곳
 *  - checkWorkInput: 저장 전 칸 검사
 */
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

/** 처리여부 글을 J15 목록 값으로(같은 열쇠면 그 값), 목록 밖이면 '' */
export function matchResultOption(raw: string | null | undefined): ItasResultOption | '' {
  const k = resultKey(raw);
  if (!k) return '';
  return ITAS_RESULT_OPTIONS.find((o) => resultKey(o) === k) ?? '';
}

// ───────── CS 쪽 끝남(K15) ─────────

export type SheetStatusKind = 'none' | 'open' | 'done' | 'transfer' | 'swap' | 'cancel';

/**
 * 시트 처리여부(자유 글) 꼴 나누기: 취소·중복 → cancel · 교체 → swap · 방문·이관·A/S접수 → transfer · 완료·해결 → done · 그 밖 글 → open · 빈칸 → none.
 * done·transfer·swap·cancel = 끝남.
 */
export function sheetStatusKind(raw: string | null | undefined): SheetStatusKind {
  const k = resultKey(raw);
  if (!k) return 'none';
  if (k.includes('취소') || k.includes('중복')) return 'cancel';
  if (k.includes('교체')) return 'swap';
  if (k.includes('방문') || k.includes('이관') || k.includes('as접수')) return 'transfer';
  if (k.includes('완료') || k.includes('해결')) return 'done';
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

type WorkBrief = Pick<NonNullable<ItasListRow['work']>, 'status'> | null;

/** 앱 지움·IT 아님·시트에서 사라짐(시트만 줄)은 기본 숨김 — 처리 줄이 있으면(IT 가 연 건) 숨기지 않음(빨갛게) */
export function isHiddenByDefault(t: Pick<ItasListRow, 'flag'>, work: WorkBrief): boolean {
  return t.flag !== '' && work === null;
}

/** 미처리 = 처리 줄이 있으면 대기·처리중·보류, 없으면 CS 쪽이 아직 안 끝남 */
export function isOpenForIt(t: Pick<ItasListRow, 'csDone'>, work: WorkBrief): boolean {
  if (work) return work.status === '대기' || work.status === '처리중' || work.status === '보류';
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

function fieldKey(f: HandlingField, v: string | null | undefined): string {
  return f === 'result' ? resultKey(v) : normSpace(v);
}

/**
 * 칸마다: 우리 = 그쪽 → same / 그쪽이 base 그대로 → ours(아직 안 적음) / 우리가 base 그대로 → theirs(그쪽에서 바뀜) / 그 밖 → both.
 * base 가 없으면(처음 열 때 그쪽이 없었음) 빈 값으로 봄. 앱 = 처리자·처리여부·처리내용·시작·종료, 시트 = 처리자·처리여부·처리내용.
 * 전체: both 칸이 있거나 ours·theirs 가 섞이면 both → theirs → ours → same. 처리 줄이나 그쪽 값이 없으면 'none'.
 */
export function compareHandling(
  work: OurHandling | null,
  theirs: TheirHandling | null | undefined,
  base: TheirHandling | null | undefined,
  side: 'app' | 'sheet',
): CsCompare {
  if (!work || !theirs) return { state: 'none', fields: {} };
  const fields: Partial<Record<HandlingField, CsFieldState>> = {};
  const b = base ?? {};
  for (const f of side === 'app' ? APP_FIELDS : SHEET_FIELDS) {
    const o = fieldKey(f, ourValue(work, f));
    const t = fieldKey(f, theirs[f]);
    const bv = fieldKey(f, b[f]);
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
