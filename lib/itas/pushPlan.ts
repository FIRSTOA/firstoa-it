/**
 * ITAS ② CS 로 보내기 — 계획·본문·결과 해석·기준값(순수 — import 는 types·rules·config 만, 화면·서버 공용).
 * 설계 docs/tasks/2026-12-10-itas-window.md §6·§7, M24·M26~M28·M31·M33·M44, 검사실 '전' 조건 C1~C6(§12-4 — M 결정보다 우선).
 *
 *  - planPush: 칸마다 같음 / 보냄 / 보류(cs_changed·clear·blocked·cs_moved)
 *      ① 우리 == CS → 같음(맨 먼저 — C2, 시간 초과 뒤 이미 들어간 칸이 보류로 안 빠짐)
 *      ② 우리 빈칸 + 우리가 바꿈 → 보류 clear(CS 를 몰라도 — C1)
 *      ③ CS 모름(null) + 우리가 바꿈 → 보냄(R2 가 다시 확인)
 *      ④ CS ≠ 기준 → 보류 cs_changed(우리도 바꿨든 안 바꿨든 — M26)
 *      ⑤ CS == 기준 + 우리가 바꿈 → 보냄
 *      보낼 칸은 값 검사(가린 번호 꼴·처리여부 9개·시각 꼴·길이 — M27·C6) → 걸리면 보류 blocked.
 *      [그래도 보내기](include) 는 화면이 본 CS 값(seen)이 지금 CS 와 같을 때만 보냄, 다르면 cs_moved.
 *      P4(2026-12-10 검사실 조건): ④ 중 처리여부만 — 앱 열쇠 + 시트 순번 없음 + 기준 빈칸 + CS 값이 9개 목록 밖이면 보냄(planPush 안 주석).
 *  - pushTargetOf: 갈 곳(M28). P6 — 앱 줄인데 CS 가 아직 원격 시트 줄을 안 이었거나(보관 표) 이은 줄 순번이 비면 '지금은 앱만'
 *  - withSheetResend·sheetMissOf: 원격 시트 다시 보내기(2026-12-11 검사실 X1~X6 — 같음 칸을 분류 뒤 따로 더함.
 *      2026-12-17 F2: 지난 결과 칸으로만 판정(state 안 봄) · 저장 뒤 자동 보내기도 no_sheet_row 일 때 한 번만 · 보낼 칸 0 이면 주황을 안 덮음)
 *  - buildHandlingBody: R2 본문 {key, set, before, by} + 8,000바이트(본문 전체 직렬화 UTF-8 — C6). before = 키 조회 원문(null 은 '' — C1·C3)
 *  - pushOutcome: R2 응답 → state·code(§6-3 — CS 의 error·message 글은 안 씀). partial 판정은 isSheetMissed 한 곳(X8)
 *  - baseFor·nextBaseOnSave·mergeAck: 기준값(M31·C5) — 칸 단위, "더 나중" 비교는 baseFor 한 곳
 *  - pushAllowed: 스위치·시험 업체 이름(M24·C8)
 *  - pushViewOf: it_itas_push 한 줄 → 화면 상자(ItasPushView), 끊김(M44)
 *
 * 타입: 계약 타입(PushField·PushTarget·PushHeld·PushState·ItasPushView·PushNowInput·PushNowResult)은 types.ts(받기 쪽이 §10 대로 더함).
 *       이 파일은 그 위에 더 얹는 것만(ItasPushViewFull·ItasTicketDetailFull·ItasListRowFull·PushNowResultFull) — 화면은 여기서 import type.
 */
import { ITAS_FEED_SOURCE, ITAS_HANDLING_BODY_MAX, ITAS_PUSH_LOCK_MS, ITAS_PUSH_MODE, ITAS_PUSH_TEST_WORDS } from './config';
import type { HandlingReply } from './feedRow';
import { hmKey, normSpace, sameHandlingValue } from './rules';
import {
  ITAS_PUSH_FIELDS,
  ITAS_RESULT_OPTIONS,
  type ItasListRow,
  type ItasPushView,
  type ItasTicketDetail,
  type PushField,
  type PushHeld,
  type PushHoldReason,
  type PushNowResult,
  type PushState,
  type PushTarget,
} from './types';

// ───────── 타입(계약 위에 얹는 것만) ─────────

export type { PushField, PushHeld, PushHoldReason, PushState, PushTarget } from './types';
/** 보내는 칸(Q3 — 추가대수·연동완료 빼고 다섯) — types.ts ITAS_PUSH_FIELDS 그대로 */
export const PUSH_FIELDS: readonly PushField[] = ITAS_PUSH_FIELDS;

export type PushValues = Record<PushField, string>;
/** CS 지금 값 — null = 모름(M12) */
export type CsValues = Record<PushField, string | null>;
export type PushDbResult = '' | 'applied' | 'same';
export type PushSheetResult = '' | 'queued' | 'skipped' | 'failed';

/**
 * 상세 "CS 로 보내기" 상자(계약 ItasPushView + 둘) — 상세 응답에만(held 에 처리내용 글 — C10). 줄이 없으면 state '' + code(off·no_table 등).
 *  - unsentSave: 마지막 저장이 아직 안 감(queued_work_at ≠ pushed_work_at — C4 의 화면 쪽 표시)
 *  - mode: 지금 보내기 스위치(feed 가 아니면 'off') — 'off' 면 🔁 단추를 숨기고 [CS 에 붙일 값]
 */
export type ItasPushViewFull = NonNullable<ItasPushView> & { unsentSave: boolean; mode: 'off' | 'test' | 'on' };

/** 목록·홈 — 상태만(held·ack 없음 — C10). = ItasListRow['push'] */
export type ItasPushBrief = NonNullable<ItasListRow['push']>;

/** 상세(계약 ItasTicketDetail + 하나): csUnknown = CS 쪽 처리 칸 중 모름(null — M12) 칸. csHandling 에는 '' 로 들어 있음 */
export type ItasTicketDetailFull = Omit<ItasTicketDetail, 'push'> & { push: ItasPushViewFull | null; csUnknown: PushField[] };
/** 목록 한 줄(계약 ItasListRow + 출처 열쇠 — 배지: 앱 / 원격 시트 / 누적 시트) */
export type ItasListRowFull = ItasListRow & { srcKeys: { app: boolean; remote: boolean; ledger: boolean } };

/** 단추 보내기 결과(계약 PushNowResult — 보낸 뒤 접수를 다시 못 읽으면 ticket null) */
export type PushNowResultFull =
  | { ok: true; push: ItasPushViewFull; ticket: ItasTicketDetailFull | null }
  | Extract<PushNowResult, { ok: false }>;

// ───────── 값 검사(M27·C6) ─────────

/** 가린 번호 꼴 — CS cell_edit MASKED_PHONE_SHAPE 와 같음(010-****-1234 · **** ). 이 꼴이 든 값은 CS 가 409 로 거절 */
export const MASKED_PHONE_SHAPE = /0\d{1,2}-\*{4}-\d{4}|\*{4}/;

export function hasMaskedPhone(v: string | null | undefined): boolean {
  return MASKED_PHONE_SHAPE.test(v ?? '');
}

const HM_SEND_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const FIELD_MAX: Record<PushField, number> = { handler: 20, result: 20, handled: 2000, start: 5, end: 5 };

/** 보낼 값 정리(CS cleanText 와 같은 쪽: 줄바꿈 통일·앞뒤 공백) — 처리자·처리여부는 공백 정리, 시각은 0 채움 */
export function sendValue(f: PushField, v: string | null | undefined): string {
  if (f === 'handled') return (v ?? '').replace(/\r\n?/g, '\n').trim();
  if (f === 'start' || f === 'end') return hmKey(v);
  return normSpace(v);
}

/** 보낼 칸 값 검사 — 문제면 화면 글, 없으면 '' */
export function blockReasonOf(f: PushField, v: string): string {
  const s = sendValue(f, v);
  if (hasMaskedPhone(s)) return '가려진 전화번호(****)가 있어 못 보내요 — 번호를 다시 적거나 지운 뒤 저장해 주세요';
  if (s.length > FIELD_MAX[f]) return f === 'handled' ? '처리내용이 2000자를 넘어 못 보내요' : '20자를 넘어 못 보내요';
  if (f === 'result' && s && !(ITAS_RESULT_OPTIONS as readonly string[]).includes(s)) return '처리여부가 목록(9개)에 없는 값이라 못 보내요';
  if ((f === 'start' || f === 'end') && s && !HM_SEND_RE.test(s)) return '시각은 09:30 처럼 적어야 보낼 수 있어요';
  return '';
}

// ───────── 계획(M26·C1·C2·C6) ─────────

const NOTE_CS_CHANGED = 'CS 에서 바뀌어 안 보냈어요';
const NOTE_CLEAR = 'ITAS 에서 비웠어요 — 저절로는 안 지워요(그래도 보내면 CS 앱에서만 지워지고 원격 시트는 직접 지워야 해요)';
const NOTE_CS_MOVED = '그 사이 CS 가 또 바뀌었어요 — 다시 확인해 주세요';
/** 앱 열쇠인데 CS 처리여부가 9개 목록 밖(= CS 앱 값이 아니라 CS 가 이어 둔 원격 시트 줄 값) — CS 값 글자는 note 에 안 넣음(상자 'CS 지금 값' 칸에만) */
const NOTE_CS_SHEET_ODD = 'CS 앱은 비어 있고 CS 가 이어 둔 시트 줄 값이 처리여부 꼴이 아니에요';

/** 처리여부가 CS 9개 목록 안의 값인가 — blockReasonOf 와 같은 정규화(sendValue) 뒤 정확히 같음 */
export function isResultOption(v: string | null | undefined): boolean {
  return (ITAS_RESULT_OPTIONS as readonly string[]).includes(sendValue('result', v));
}

export type PushPlanInput = {
  ours: PushValues;
  cs: CsValues;
  base: Partial<Record<PushField, string>>;
  target: PushTarget;
  /** [그래도 보내기] — 사람이 고른 칸(단추 보내기만) */
  include?: readonly PushField[];
  /** include 칸마다 화면이 본 CS 값 */
  seen?: Partial<Record<PushField, string | null>>;
  /** C3 — CS 값이 원격 시트의 가린 값(원격 탭 줄·stale) */
  fromSheet?: boolean;
  /** 보낼 열쇠 종류(키 조회 열쇠 — 'app:' / 'sheet:'). P4 완화는 'app' 일 때만 */
  keyKind?: 'app' | 'sheet';
  /** 키 조회 줄 cur.sheet.seq 가 빈칸(cur.sheet 없음 포함) = CS 가 원격 시트 줄을 못 찾음(시트엔 못 씀) */
  sheetSeqEmpty?: boolean;
};
export type PushPlan = {
  send: PushField[];
  held: PushHeld;
  /** 우리 == CS 인 칸(기준값 ack 가 따라감 — C2) */
  same: PushField[];
  /** 전체 막힘: '' | 'nowhere'(M28 못 씀) */
  blocked: '' | 'nowhere';
};

function isEmpty(f: PushField, v: string | null | undefined): boolean {
  return sendValue(f, v) === '';
}

export function planPush(input: PushPlanInput): PushPlan {
  const fs = input.fromSheet === true;
  const include = new Set(input.include ?? []);
  const seen = input.seen ?? {};
  const send: PushField[] = [];
  const held: PushHeld = {};
  const same: PushField[] = [];
  for (const f of PUSH_FIELDS) {
    const o = input.ours[f] ?? '';
    const c = input.cs[f];
    const b = input.base[f] ?? '';
    const changedByUs = !sameHandlingValue(f, o, b, fs);
    // ① 같음 먼저(C2)
    if (c !== null && sameHandlingValue(f, o, c, fs)) {
      same.push(f);
      continue;
    }
    let want: 'send' | 'cs_changed' | 'clear' | 'none';
    let note = NOTE_CS_CHANGED;
    if (isEmpty(f, o) && changedByUs) want = 'clear'; // ② C1 — CS 를 몰라도 지우기는 저절로 안 보냄
    else if (c === null) want = changedByUs ? 'send' : 'none'; // ③ 모름 — 우리가 바꾼 칸만(R2 가 다시 확인)
    else if (!sameHandlingValue(f, c, b, fs)) {
      want = 'cs_changed'; // ④ CS 에서 바뀜(우리도 바꿨든 안 바꿨든)
      // P4(2026-12-10 검사실 조건): 처리여부만 · 앱 열쇠 · CS 가 원격 시트 줄을 못 찾음(seq 빈칸 — 시트엔 못 씀) · 기준 빈칸(CS 와 맞춘 적 없음) ·
      //   CS 값이 9개 목록 밖(CS 앱 값일 수 없음 = 이어 둔 시트 줄 대체값) · 우리가 바꿈 · [그래도 보내기] 칸 아님 → 보냄.
      //   before 는 받은 원문 그대로(buildHandlingBody) — CS 가 그새 바꾸면 409 로 막힘. 목록 안 값·기준 있음은 보류 그대로.
      if (f === 'result' && input.keyKind === 'app' && sendValue(f, c) !== '' && !isResultOption(c)) {
        note = NOTE_CS_SHEET_ODD;
        if (input.sheetSeqEmpty === true && sendValue(f, b) === '' && changedByUs && !include.has(f)) want = 'send';
      }
    } else want = changedByUs ? 'send' : 'none'; // ⑤

    // [그래도 보내기] — 보류 칸만, 화면이 본 CS 값이 지금과 같을 때만
    if ((want === 'cs_changed' || want === 'clear') && include.has(f)) {
      const hasSeen = Object.prototype.hasOwnProperty.call(seen, f);
      if (hasSeen && sameHandlingValue(f, seen[f] ?? null, c, fs)) want = 'send';
      else {
        held[f] = { reason: 'cs_moved', cs: c, note: NOTE_CS_MOVED };
        continue;
      }
    }
    if (want === 'none') continue;
    if (want === 'cs_changed') {
      held[f] = { reason: 'cs_changed', cs: c, note };
      continue;
    }
    if (want === 'clear') {
      held[f] = { reason: 'clear', cs: c, note: NOTE_CLEAR };
      continue;
    }
    // 보냄 — 값 검사(C6: 가린 번호 꼴 등)
    const why = blockReasonOf(f, o);
    if (why) {
      held[f] = { reason: 'blocked', cs: c, note: why };
      continue;
    }
    send.push(f);
  }
  return { send, held, same, blocked: input.target === 'nowhere' ? 'nowhere' : '' };
}

// ───────── 원격 시트 다시 보내기(2026-12-11 — 검사실 X1~X6) ─────────
//
// 왜: CS 접수리스트는 원격 시트에 이어진 IT 앱 접수의 상태를 **원격 시트 처리여부**로 보여 줌. 그런데 R2 는 원격 시트 줄을
//     CS 보관 표(매시 17분)로만 찾아서, 접수 직후(아직 안 이어짐)에 보내면 CS 앱 DB 만 바뀌고 시트는 안 씀(no_sheet_row) →
//     CS DB 는 '완료'인데 목록은 '접수'. 그 뒤엔 우리 값 == CS 앱 값이라 보통 보내기는 "보낼 것 없음"(R2 를 안 부름).
// 그래서 지난 결과가 "앱엔 들어갔는데 시트는 못 씀"이고 지금 갈 곳이 app_and_sheet 이면
//     같음 칸(비지 않은 것)도 R2 에 실어 보냄 → CS DB 는 'same', CS 가 이어진 원격 시트 줄에 씀.
// 처음(2026-12-11)엔 사람 🔁 만 했음. 2026-12-17(사용자 "지금 바로 고침" — 원인규 F2, 검사실 연동희 조건):
//   ⓐ 판정에서 state 를 뺌 — 저장 직후 queueItasPush 가 state 만 'queued' 로 바꾸고 결과 칸은 남기므로, 예전 판정(state ok·partial)은
//      저장 뒤 자동 보내기에서 늘 거짓이었음 → 보낼 칸이 0 이면 'nothing' 초록이 주황(시트 못 씀)을 덮고 🔁 도 사라졌음.
//   ⓑ 저장 뒤 자동 보내기도 다시 보내기 — 단 no_sheet_row(시트에 한 번도 못 씀)일 때만, 같은 "시트 못 씀"에 한 번만
//      (시트 failed = 쓰다가 실패 — 모름 — 는 지금처럼 🔁 사람 단추만). 자동 재시도는 여전히 0(C7) — 사람이 저장할 때만 돎.

/** history 한 칸에 붙이는 표시 — 이 실행 뒤에도 시트를 못 썼고, 이 "시트 못 씀"에 자동 다시 보내기를 이미 했음(값 없음 — 참·거짓만) */
export const AUTO_RESENT_MARK = 'autoResent';

/** it_itas_push.history 맨 위 칸(가장 최근 실행)에 자동 다시 보내기 표시가 있나 */
export function lastAutoResent(history: unknown): boolean {
  if (!Array.isArray(history) || history.length === 0) return false;
  const top = history[0] as unknown;
  return typeof top === 'object' && top !== null && !Array.isArray(top) && (top as Record<string, unknown>)[AUTO_RESENT_MARK] === true;
}

/** 지난 결과 칸(잠금을 잡은 뒤 읽은 it_itas_push 줄) — state 는 일부러 없음 */
export type SheetMissPrev = Pick<PushDbRow, 'push_key' | 'db_result' | 'sheet_result' | 'code' | 'target'> & { history: unknown };

export type SheetMiss = {
  /** 지난 결과 = "CS 앱엔 들어갔는데 원격 시트는 못 씀"(isSheetMissed — X8 한 곳). 참이면 보낼 칸 0 이어도 'nothing' 으로 덮지 않음 */
  missed: boolean;
  /** 이번 실행에 같음 칸을 실어도 되나(갈 곳은 따로 — 이번 키 조회로 sheetResendTargetOk) */
  resend: boolean;
  /** 이 "시트 못 씀"에 자동 다시 보내기를 이미 했음(history 맨 위 표시) — 끝낼 때 표시를 이어 감 */
  autoDone: boolean;
};

/**
 * X1(2026-12-17 바뀜) — 원격 시트 다시 보내기 판정 한 곳(사람 🔁·저장 뒤 자동이 같이 씀). 서버가 **잠금을 잡은 뒤 읽은 줄**로만 — 화면 값 안 믿음.
 *  - missed: isSheetMissed(앱 열쇠 + 시트 failed·CS 앱 들어감, 또는 시트 skipped·no_sheet_row·갈 곳 app_and_sheet·app_only_no_sheet)
 *  - 사람(manual): missed 면 다시 보내기
 *  - 자동(auto): 스위치 켜짐 + 시트 skipped·no_sheet_row 만(failed 는 뺌) + 아직 자동으로 안 함
 */
export function sheetMissOf(prev: SheetMissPrev, trigger: 'auto' | 'manual', autoOn: boolean): SheetMiss {
  const missed = isSheetMissed({ keyKind: keyKindOf(prev.push_key), db: prev.db_result ?? '', sheet: prev.sheet_result ?? '', code: prev.code ?? '', target: prev.target ?? '' });
  const autoDone = missed && lastAutoResent(prev.history);
  if (!missed) return { missed: false, resend: false, autoDone: false };
  if (trigger === 'manual') return { missed, resend: true, autoDone };
  const resend = autoOn && prev.sheet_result === 'skipped' && prev.code === 'no_sheet_row' && !autoDone;
  return { missed, resend, autoDone };
}

/**
 * X5 — 이번 키 조회 결과로 다시 보내기를 할 수 있나: 앱 열쇠 + 갈 곳 app_and_sheet 만
 * (nowhere·app_only_no_sheet·app_only_past_month·sheet_only 면 막음 — CS 가 시트를 또 건너뛸 것이라 부를 까닭이 없음).
 */
export function sheetResendTargetOk(keyKind: 'app' | 'sheet', target: PushTarget): boolean {
  return keyKind === 'app' && target === 'app_and_sheet';
}

/**
 * X3·X4 — planPush 가 칸을 다 나눈 **뒤** 따로 합침(분류 ①~⑤·held·P4 는 손대지 않음 — 일반 보내기 영향 0).
 * 더하는 칸 = 같음(same — sameHandlingValue 판정이 먼저 끝난 칸) 중 우리 값이 비지 않고(빈칸은 C1 그대로 안 보냄) 값 검사(blockReasonOf)를 통과한 칸.
 * same 목록은 그대로 둠(보낸 뒤 ack 가 "보낸 칸 + 같음 칸"을 같은 값일 때만 따라가게 — X6). before 는 buildHandlingBody 가 키 조회 원문으로.
 */
export function withSheetResend(plan: PushPlan, ours: PushValues): { plan: PushPlan; added: PushField[] } {
  const added: PushField[] = [];
  for (const f of PUSH_FIELDS) {
    if (!plan.same.includes(f) || plan.send.includes(f)) continue;
    if (isEmpty(f, ours[f])) continue;
    if (blockReasonOf(f, ours[f] ?? '')) continue;
    added.push(f);
  }
  const send = PUSH_FIELDS.filter((f) => plan.send.includes(f) || added.includes(f));
  return { plan: { ...plan, send }, added };
}

// ───────── 갈 곳(M28) ─────────

const SHEET_KEY_RE = /^sheet:(\d{4}-\d{2}):(.+)$/;

/** 창구 줄 → 갈 곳. 원격 탭 줄은 이번 달·순번 꼴(~·h: 아님)일 때만 쓸 수 있음(CS locateSheetRow 와 같은 기준) */
export function pushTargetOf(
  row: { kind: 'app' | 'sheet'; key: string; sheet: { month: string; seq: string } | null },
  todayMonth: string,
): PushTarget {
  if (row.kind === 'app') {
    // P6(2026-12-10, 2026-12-11 주석 고침 — 로직 그대로): 키 조회 줄의 sheet 는 CS 보관 표(매시 17분)가 이 앱 접수에 이어 둔 원격 시트 줄.
    //   ⓐ sheet 없음 = **아직 안 이어짐**(접수 직후) 또는 정말 시트 줄 없음 — 시트 줄이 없다는 뜻만은 아님
    //      (CS 접수리스트는 접수의 시트 줄 번호로 따로 이어서 원격 시트 처리여부('접수')를 보여 줄 수 있음).
    //   ⓑ 이어진 줄 순번이 빈칸 = CS 도 그 줄을 못 찾음(CS 앱 "순번이 없어 시트 반영은 생략").
    //   둘 다 "지금은 CS 가 시트에 못 씀" — 이은 뒤엔 같은 접수가 app_and_sheet 가 됨(그때 🔁 시트 다시 보내기 — X5).
    if (!row.sheet || (row.sheet.seq ?? '').trim() === '') return 'app_only_no_sheet';
    return row.sheet.month === todayMonth ? 'app_and_sheet' : 'app_only_past_month';
  }
  const m = SHEET_KEY_RE.exec(row.key ?? '');
  const month = m ? m[1] : row.sheet?.month ?? '';
  const seq = (m ? m[2] : row.sheet?.seq ?? '').replace(/[,\s]/g, '');
  if (!month || month !== todayMonth) return 'nowhere';
  if (!seq || seq.includes('~') || seq.startsWith('h:')) return 'nowhere';
  return 'sheet_only';
}

// ───────── 본문(C6) ─────────

export type HandlingBody = {
  key: string;
  set: Partial<Record<PushField, string>>;
  before: Partial<Record<PushField, string>>;
  by: string;
};

export function utf8Bytes(s: string): number {
  return new TextEncoder().encode(s).length;
}

/**
 * R2 본문. set = 보낼 칸의 우리 값(정리), before = 키 조회로 받은 CS 원문(null 은 '' — 그 칸에 한해서, C1·C3).
 * 8,000바이트 = 본문 전체(set+before 포함) JSON 직렬화 UTF-8(C6). 가린 번호 꼴이 set 에 있으면 거절(두 번째 검사 — C6).
 */
export function buildHandlingBody(input: {
  key: string;
  send: readonly PushField[];
  ours: PushValues;
  cs: CsValues;
  by: string;
}): { body: HandlingBody; bytes: number } | { error: 'no_name' | 'empty' | 'blocked' | 'too_big' | 'bad_key' } {
  const by = normSpace(input.by);
  if (!by || by.length > 20) return { error: 'no_name' };
  if (!/^(app|sheet):./.test(input.key ?? '') || input.key.length > 200) return { error: 'bad_key' };
  if (input.send.length === 0) return { error: 'empty' };
  const set: Partial<Record<PushField, string>> = {};
  const before: Partial<Record<PushField, string>> = {};
  for (const f of PUSH_FIELDS) {
    if (!input.send.includes(f)) continue;
    const v = sendValue(f, input.ours[f]);
    if (blockReasonOf(f, v)) return { error: 'blocked' };
    set[f] = v;
    before[f] = input.cs[f] ?? '';
  }
  const body: HandlingBody = { key: input.key, set, before, by };
  const bytes = utf8Bytes(JSON.stringify(body));
  if (bytes > ITAS_HANDLING_BODY_MAX) return { error: 'too_big' };
  return { body, bytes };
}

// ───────── 결과 해석(§6-3) ─────────

/**
 * R2 를 부른 결과(push.ts 가 window.ts postWindowHandling 결과를 이 모양으로 옮겨 담음).
 * reply = feedRow.parseHandlingReply 결과(CS 의 error·message 글 칸 없음 — C10), fail = 응답을 못 받음(window 실패 code).
 */
export type HandlingCall = { kind: 'reply'; reply: HandlingReply } | { kind: 'fail'; code: string };

export type PushOutcome = {
  state: Exclude<PushState, '' | 'queued' | 'sending'>;
  code: string;
  db: PushDbResult;
  sheet: PushSheetResult;
  sheetRow: number | null;
  conflictFields: PushField[];
  current: Partial<Record<PushField, string | null>> | null;
};

/** CS 시트 오류 코드(feedRow 가 '-'→'_' 로 정리한 것도 됨) → 우리 코드(소문자·숫자·밑줄 40자 — SQL code 꼴) */
export function sheetCodeOf(csCode: string): string {
  const k = (csCode ?? '').toLowerCase().replace(/-/g, '_');
  if (k === 'edit_off') return 'sheet_edit_off';
  if (k === 'locate' || k === 'row_mismatch') return 'sheet_locate';
  if (k === 'grid_read') return 'sheet_grid_read';
  if (k === 'conflict') return 'sheet_conflict';
  if (k === 'masked_content') return 'sheet_masked_content';
  if (k === 'network') return 'sheet_network';
  return 'sheet_other';
}

function dbOf(v: string): PushDbResult {
  return v === 'applied' || v === 'same' ? v : '';
}
function sheetOf(v: string): PushSheetResult {
  return v === 'queued' || v === 'skipped' || v === 'failed' ? v : '';
}
function fieldsOf(v: readonly string[]): PushField[] {
  return (v ?? []).filter((x): x is PushField => (PUSH_FIELDS as readonly string[]).includes(x));
}

/**
 * partial(주황 — CS 앱엔 들어갔지만 원격 시트는 못 씀) 판정 한 곳(X8 — pushOutcome 과 push.ts "이미 보냄" 되돌림이 같이 씀):
 *   ① 앱 열쇠 + 시트 failed + CS 앱 결과 있음(예전 그대로)
 *   ② 앱 열쇠 + 시트 skipped + 이유 no_sheet_row + 갈 곳 app_and_sheet 또는 app_only_no_sheet
 *      (팀장 2026-12-11 — 접수 직후엔 R1 키 조회의 시트 정보도 CS 매시 17분 보관 표에서 나와 갈 곳이 app_only_no_sheet 로 잡힘.
 *       그 건이 바로 CS 접수리스트에 '접수'로 남는 건이라 목록·숫자 카드도 ⚠ 여야 함(사용자 Q1 "주황 경고").
 *       순번 빈 줄로 이어진 app_only_no_sheet 는 R2 가 skipped 가 아니라 failed 를 주므로 ①로 이미 partial.
 *       다시 보내기 자체는 여전히 그때 키 조회가 app_and_sheet 일 때만 — sheetResendTargetOk)
 * 지난달(past_month)·시트 열쇠·그 밖은 아님.
 */
export function isSheetMissed(r: { keyKind: 'app' | 'sheet' | ''; db: string; sheet: string; code: string; target: string }): boolean {
  if (r.keyKind !== 'app') return false;
  if (r.sheet === 'failed') return r.db === 'applied' || r.db === 'same';
  if (r.sheet === 'skipped') return r.code === 'no_sheet_row' && (r.target === 'app_and_sheet' || r.target === 'app_only_no_sheet');
  return false;
}

/** it_itas_push.push_key → 열쇠 종류('' = 모름) */
export function keyKindOf(key: string | null | undefined): 'app' | 'sheet' | '' {
  const k = key ?? '';
  return k.startsWith('app:') ? 'app' : k.startsWith('sheet:') ? 'sheet' : '';
}

/** R2 결과 → 상태·코드(§6-3 표 그대로). keyKind = 보낸 열쇠가 앱인지 시트인지, target = 보낼 때 갈 곳(X8 partial 판정) */
export function pushOutcome(call: HandlingCall, keyKind: 'app' | 'sheet', target: PushTarget | '' = ''): PushOutcome {
  const none = { db: '' as PushDbResult, sheet: '' as PushSheetResult, sheetRow: null, conflictFields: [] as PushField[], current: null };
  if (call.kind === 'fail') {
    // 응답을 못 받음 — 시간 초과·끊김은 "들어갔을 수도"(멱등이라 🔁 안전)
    const c = call.code;
    if (c === 'no_key') return { ...none, state: 'failed', code: 'no_key' };
    if (c === 'forbidden') return { ...none, state: 'failed', code: 'forbidden' };
    if (c === 'cs_off') return { ...none, state: 'failed', code: 'cs_off' };
    if (c === 'bad_request') return { ...none, state: 'failed', code: 'bad_request' };
    if (c === 'too_big') return { ...none, state: 'failed', code: 'too_big' };
    if (c === 'bad_shape') return { ...none, state: 'failed', code: 'cs_error' };
    return { ...none, state: 'failed', code: 'timeout' };
  }
  const r = call.reply;
  const sheetRow = Number.isInteger(r.sheetRow) && (r.sheetRow as number) > 0 ? (r.sheetRow as number) : null;
  const base = { db: dbOf(r.db), sheet: sheetOf(r.sheet), sheetRow, conflictFields: [] as PushField[], current: r.current };
  const sheetErr = (r.sheetErrorCode ?? '').toLowerCase().replace(/-/g, '_');
  const reason = (r.reason ?? '').toLowerCase().replace(/-/g, '_');
  if (r.status === 200) {
    if (!r.isJson) return { ...none, state: 'failed', code: 'cs_error' };
    if (base.sheet === 'queued') return { ...base, state: 'ok', code: sheetErr === 'empty_skipped' ? 'empty_skipped' : 'ok' };
    if (base.sheet === 'skipped') {
      if (keyKind === 'sheet') return { ...base, state: 'skipped', code: 'past_month' };
      const code = sheetErr === 'no_sheet_row' ? 'no_sheet_row' : 'past_month';
      return { ...base, state: isSheetMissed({ keyKind, db: base.db, sheet: base.sheet, code, target }) ? 'partial' : 'ok', code };
    }
    if (base.sheet === 'failed') {
      const code = sheetCodeOf(sheetErr);
      return { ...base, state: isSheetMissed({ keyKind, db: base.db, sheet: base.sheet, code, target }) ? 'partial' : 'failed', code };
    }
    return { ...base, state: 'failed', code: 'cs_error' };
  }
  if (r.status === 409) {
    if (reason === 'conflict') return { ...base, state: 'conflict', code: 'conflict', conflictFields: fieldsOf(r.fields) };
    if (reason === 'use_app_key') return { ...base, state: 'refused', code: 'use_app_key' };
    if (reason === 'not_it') return { ...base, state: 'refused', code: 'not_it' };
    if (reason === 'deleted') return { ...base, state: 'refused', code: 'deleted' };
    return { ...base, state: 'failed', code: 'cs_error' };
  }
  if (r.status === 404) return { ...base, state: 'refused', code: 'not_found' };
  if (r.status === 400) return { ...none, state: 'failed', code: 'bad_request' };
  if (r.status === 401) return { ...none, state: 'failed', code: 'forbidden' };
  if (r.status === 413) return { ...none, state: 'failed', code: 'too_big' };
  if (r.status === 503) return { ...none, state: 'failed', code: 'cs_off' };
  return { ...none, state: 'failed', code: 'cs_error' };
}

/** CS 가 시트 줄을 아직 안 이어 시트를 건너뜀(no_sheet_row) — 🔁 는 서버가 시트 다시 보내기로(X1) */
const NO_SHEET_ROW_TEXT =
  "CS 앱엔 들어갔지만 원격 시트엔 못 써서 CS 접수리스트엔 아직 '접수'로 보여요 — CS 가 매시 17분에 시트 줄을 이은 뒤 🔁 CS 로 다시 보내기, 또는 CS 화면에서 [처리 저장 · 시트 반영]";
/** 갈 곳이 '앱만'인데 CS 가 다른 이유로 시트를 건너뜀(past_month 코드) — 다시 보내기 대상 아님(X1) */
const APP_ONLY_TEXT = 'CS 앱에만 보냈어요 — 이어진 원격 시트 줄이 없어요(필요하면 붙일 값)';

/** 상자 글(우리 글만 — CS 글 안 씀). code 는 it_itas_push.code */
export function pushMessage(code: string, sheetRow?: number | null, target?: PushTarget | ''): string {
  switch (code) {
    case 'ok':
      if (target === 'sheet_only') return sheetRow ? `원격 시트 ${sheetRow}행에 보냈어요` : '원격 시트에 보냈어요';
      return sheetRow ? `CS 앱 + 원격 시트 ${sheetRow}행에 보냈어요` : 'CS 에 보냈어요';
    case 'nothing':
      return 'CS 에 보낼 것 없음(모두 같음)';
    case 'empty_skipped':
      return 'CS 에 보냈어요 — 빈칸으로 바꾼 칸은 원격 시트에서 직접 지워 주세요';
    case 'no_sheet_row':
      return NO_SHEET_ROW_TEXT;
    case 'past_month':
      // P6 — 갈 곳이 '앱만(이어진 시트 줄 없음)'이면 CS 가 시트를 건너뛴 까닭은 지난달이 아님
      if (target === 'app_only_no_sheet') return APP_ONLY_TEXT;
      return '원격 시트가 지난달 줄이라 시트엔 안 썼어요(필요하면 붙일 값)';
    case 'sheet_edit_off':
    case 'sheet_locate':
    case 'sheet_grid_read':
    case 'sheet_conflict':
    case 'sheet_masked_content':
    case 'sheet_network':
    case 'sheet_other':
      return `원격 시트는 못 썼어요(${SHEET_CODE_TEXT[code] ?? '그 밖 이유'}) — 🔁 CS 로 다시 보내기`;
    case 'conflict':
      return 'CS 에서 바뀐 칸이 있어 안 보냈어요 — 칸마다 확인해 주세요';
    case 'use_app_key':
      return 'CS 가 앱 접수에 이어 둔 줄이에요 — 🔁 CS 로 다시 보내기를 누르면 앱 접수로 보내요';
    case 'not_it':
      return 'CS 에서 IT 접수가 아니어서 안 보냈어요';
    case 'deleted':
      return 'CS 에서 지운 접수라 안 보냈어요';
    case 'not_found':
      return 'CS 에서 그 접수를 찾지 못해 안 보냈어요';
    case 'bad_request':
      return '보내는 요청이 CS 검사에 걸렸어요 — 개발 담당에게 알려 주세요';
    case 'forbidden':
      return 'CS 창구 열쇠가 맞지 않아요 — 개발 담당에게 알려 주세요';
    case 'too_big':
      return '처리내용이 너무 길어 못 보내요(한글 약 1,300자까지) — 줄인 뒤 저장해 주세요';
    case 'cs_off':
      return 'CS 창구가 꺼져 있어요(CS 쪽) — 잠시 뒤 🔁 CS 로 다시 보내기';
    case 'cs_error':
      return 'CS 창구가 오류를 냈어요 — 잠시 뒤 🔁 CS 로 다시 보내기';
    case 'unreachable':
      return 'CS 창구가 응답하지 않아 CS 지금 값을 못 읽었어요(안 보냄) — 잠시 뒤 🔁 CS 로 다시 보내기';
    case 'bad_shape':
      return 'CS 창구가 보낸 모양이 달라 안 보냈어요 — 개발 담당에게 알려 주세요';
    case 'timeout':
      return 'CS 가 30초 안에 답을 안 줬어요 — 들어갔을 수도 있어요. 🔁 다시 보내도 안전해요';
    case 'no_key':
      return 'CS 창구 열쇠·주소가 아직 없어요 — 개발 담당에게 알려 주세요';
    case 'off':
      return 'CS 로 보내기 꺼짐 — 필요하면 [CS 에 붙일 값]으로 직접 적어 주세요';
    case 'test_only':
      return '시험 중이라 이 접수는 CS 로 안 보내요(업체 이름에 시험·테스트가 든 접수만)';
    case 'no_name':
      return '저장하는 사람 이름이 없어 CS 로 안 보냈어요 — 이름을 적고 다시 저장해 주세요';
    case 'nowhere':
      return '이 접수는 CS 로 보낼 곳이 없어요(지난달 원격 시트 줄·순번 겹침 등) — [CS 에 붙일 값]으로 직접 적어 주세요';
    case 'blocked':
      return '보낼 수 없는 값이 있어 안 보냈어요 — 칸마다 이유를 확인해 주세요';
    case 'no_work':
      return '처리 줄이 없어 보낼 게 없어요';
    case 'db_error':
      return 'CS 로 보내기 상태를 못 읽었어요 — 잠시 뒤 새로 보기를 눌러 주세요';
    case 'no_table':
      return 'CS 로 보내기 표가 아직 없어요 — SQL A2 먼저 실행해 주세요(저장은 그대로 돼요)';
    case 'error':
      return 'CS 로 보내다 멈췄어요 — 🔁 CS 로 다시 보내기(다시 보내도 안전해요)';
    case 'stuck':
      return '보냈는지 모름 — 🔁 CS 로 다시 보내기(다시 보내도 안전해요)';
    case 'queued':
      return 'CS 로 보내는 중…';
    default:
      return '';
  }
}

const SHEET_CODE_TEXT: Record<string, string> = {
  sheet_edit_off: '원격 시트 편집이 꺼져 있음',
  sheet_locate: '시트에서 그 줄을 못 찾음',
  sheet_grid_read: '시트를 못 읽음',
  sheet_conflict: '그 사이 시트 값이 바뀜',
  sheet_masked_content: '가린 번호가 든 값',
  sheet_network: '연결 끊김',
  sheet_other: '그 밖 이유',
};

// ───────── 기준값(M31·C5) ─────────

type WorkBaseSrc = { csBase: { app?: Partial<Record<PushField, string>> }; updatedAt: string };
type PushAckSrc = { ack: Partial<Record<PushField, string>>; ackAt: string | null } | null;

function msOf(iso: string | null | undefined): number {
  const t = Date.parse(iso ?? '');
  return Number.isFinite(t) ? t : NaN;
}

/**
 * CS 쪽 기준값(칸마다 "마지막으로 CS 와 맞춘 값") — "더 나중" 비교는 이 함수 한 곳(C5).
 * ack 에 있는 칸은 ack_at 이 처리 줄 저장 시각보다 나중이면 ack 값, 아니면 처리 줄 cs_base.app 값('' 기본).
 */
export function baseFor(work: WorkBaseSrc | null, push: PushAckSrc): PushValues {
  const wb = work?.csBase.app ?? {};
  const ackNewer = !!push && Number.isFinite(msOf(push.ackAt)) && (!work || !(msOf(work.updatedAt) >= msOf(push.ackAt)));
  const out = {} as PushValues;
  for (const f of PUSH_FIELDS) {
    const a = push?.ack[f];
    out[f] = ackNewer && typeof a === 'string' ? a : typeof wb[f] === 'string' ? (wb[f] as string) : '';
  }
  return out;
}

/**
 * 저장할 때 새 기준값(C5): 칸마다 "우리 값 == 저장 직전 CS 사본"인 칸만 그 CS 값으로 옮기고, 나머지(바꾼 칸·보류 칸·CS 모름)는 옛 기준 유지.
 * (예전: 저장마다 기준을 CS 사본으로 통째 교체 — CS 사람이 고친 칸을 "우리가 바꾼 것"으로 보고 덮었음)
 * csCopy 가 null 이면(그쪽 없음) 옛 기준 그대로.
 */
export function nextBaseOnSave<F extends PushField>(
  oldBase: Partial<Record<F, string>>,
  ours: Record<F, string>,
  csCopy: Partial<Record<F, string | null>> | null,
  opts: { fields: readonly F[]; fromSheet?: boolean },
): Record<F, string> {
  const out = {} as Record<F, string>;
  for (const f of opts.fields) {
    const old = typeof oldBase[f] === 'string' ? (oldBase[f] as string) : '';
    const c = csCopy ? csCopy[f] : undefined;
    if (typeof c === 'string' && sameHandlingValue(f, ours[f] ?? '', c, opts.fromSheet === true)) out[f] = c;
    else out[f] = old;
  }
  return out;
}

/**
 * 보내기 뒤 새 ack: 이번에 "CS == 우리"를 본 칸(sameNow) + 옛 ack 중 아직 유효한 것(옛 ack_at 이 처리 줄 저장보다 나중일 때만 —
 * 저장보다 앞선 ack 는 저장 때 cs_base 에 이미 접혀 들어감). ack_at 은 지금.
 */
export function mergeAck(
  old: PushAckSrc,
  workUpdatedAt: string,
  sameNow: Partial<Record<PushField, string>>,
): Partial<Record<PushField, string>> {
  const keepOld = !!old && Number.isFinite(msOf(old.ackAt)) && !(msOf(workUpdatedAt) >= msOf(old.ackAt));
  const out: Partial<Record<PushField, string>> = {};
  for (const f of PUSH_FIELDS) {
    if (typeof sameNow[f] === 'string') out[f] = sameNow[f];
    else if (keepOld && typeof old?.ack[f] === 'string') out[f] = old.ack[f];
  }
  return out;
}

// ───────── 스위치(M24·C8) ─────────

/** 지금 보내기 스위치 — 창구('feed')가 아니면 'off'(C8) */
export function effectivePushMode(): 'off' | 'test' | 'on' {
  if (ITAS_FEED_SOURCE !== 'feed') return 'off';
  return ITAS_PUSH_MODE === 'test' || ITAS_PUSH_MODE === 'on' ? ITAS_PUSH_MODE : 'off';
}

export function isTestVendor(vendor: string | null | undefined): boolean {
  const v = vendor ?? '';
  return ITAS_PUSH_TEST_WORDS.some((w) => v.includes(w));
}

/**
 * 보내도 되나: off·feed 아님 → 'off', test → 업체 이름(서버가 읽은 값 — 우리 사본 + 키 조회 CS 값)이 모두 '시험'·'테스트'를 품을 때만.
 * vendors 의 빈 값은 건너뜀(키 조회 전엔 우리 사본 하나), 모두 비면 test_only.
 */
export function pushAllowed(mode: 'off' | 'test' | 'on', feedSource: 'direct' | 'feed', vendors: string | readonly (string | null | undefined)[]): 'ok' | 'off' | 'test_only' {
  if (mode !== 'test' && mode !== 'on') return 'off';
  if (feedSource !== 'feed') return 'off';
  if (mode === 'on') return 'ok';
  const list = (typeof vendors === 'string' ? [vendors] : vendors).map((v) => normSpace(v)).filter((v) => v !== '');
  if (list.length === 0) return 'test_only';
  return list.every((v) => isTestVendor(v)) ? 'ok' : 'test_only';
}

// ───────── it_itas_push 한 줄 → 상자 ─────────

export type PushDbRow = {
  ticket_id: string;
  state: string;
  queued_at: string | null;
  queued_work_at: string;
  started_at: string | null;
  push_key: string;
  target: string;
  db_result: string;
  sheet_result: string;
  code: string;
  sheet_row: number | null;
  conflict_fields: unknown;
  held: unknown;
  attempted_at: string | null;
  ok_at: string | null;
  pushed_by: string;
  pushed_work_at: string;
};

const STATES: readonly PushState[] = ['', 'queued', 'sending', 'ok', 'partial', 'skipped', 'conflict', 'refused', 'failed'];
const TARGETS: readonly PushTarget[] = ['app_and_sheet', 'app_only_no_sheet', 'app_only_past_month', 'sheet_only', 'nowhere'];
const HOLD_REASONS: readonly PushHoldReason[] = ['cs_changed', 'clear', 'blocked', 'cs_moved'];

export function pushStateOf(v: unknown): PushState {
  return STATES.includes(v as PushState) ? (v as PushState) : '';
}

/** 끊김(M44): queued·sending 인데 마지막 움직임(차례·잠금·부른 때 중 나중)이 120초 넘음 */
export function isPushStuck(
  r: { state: string; queued_at: string | null; started_at: string | null; attempted_at?: string | null },
  nowMs: number,
): boolean {
  const s = pushStateOf(r.state);
  if (s !== 'queued' && s !== 'sending') return false;
  const last = Math.max(...[r.queued_at, r.started_at, r.attempted_at ?? null].map((x) => msOf(x)).filter((x) => Number.isFinite(x)), -Infinity);
  if (!Number.isFinite(last)) return true;
  return nowMs - last > ITAS_PUSH_LOCK_MS;
}

function heldOf(v: unknown): PushHeld {
  const out: PushHeld = {};
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return out;
  const o = v as Record<string, unknown>;
  for (const f of PUSH_FIELDS) {
    const h = o[f];
    if (typeof h !== 'object' || h === null || Array.isArray(h)) continue;
    const hh = h as Record<string, unknown>;
    const reason = HOLD_REASONS.includes(hh.reason as PushHoldReason) ? (hh.reason as PushHoldReason) : null;
    if (!reason) continue;
    out[f] = { reason, cs: typeof hh.cs === 'string' ? hh.cs : null, note: typeof hh.note === 'string' ? hh.note : '' };
  }
  return out;
}

/** 줄 → 상자. withHeld = 상세만(held 에 처리내용 글 — 목록·홈은 pushBriefOf). mode = effectivePushMode() */
export function pushViewOf(r: PushDbRow, nowMs: number, mode: 'off' | 'test' | 'on', withHeld = true): ItasPushViewFull {
  const state = pushStateOf(r.state);
  const stuck = isPushStuck(r, nowMs);
  const code = /^[a-z0-9_]{0,40}$/.test(r.code ?? '') ? r.code : '';
  const sheetRow = Number.isInteger(r.sheet_row) && (r.sheet_row as number) > 0 ? (r.sheet_row as number) : null;
  const target = TARGETS.includes(r.target as PushTarget) ? (r.target as PushTarget) : '';
  const shown = stuck ? 'stuck' : state === 'queued' || state === 'sending' ? 'queued' : code;
  return {
    state,
    code,
    message: pushMessage(shown, sheetRow, target),
    queuedAt: r.queued_at,
    startedAt: r.started_at,
    okAt: r.ok_at,
    attemptedAt: r.attempted_at,
    pushedBy: r.pushed_by ?? '',
    dbResult: dbOf(r.db_result),
    sheetResult: sheetOf(r.sheet_result),
    sheetRow,
    target,
    held: withHeld ? heldOf(r.held) : {},
    conflictFields: Array.isArray(r.conflict_fields) ? fieldsOf(r.conflict_fields.filter((x): x is string => typeof x === 'string')) : [],
    stuck,
    unsentSave: (r.queued_work_at ?? '') !== '' && r.queued_work_at !== (r.pushed_work_at ?? ''),
    mode,
  };
}

/** 줄이 없을 때 상자(state '' + 이유 code) */
export function emptyPushView(code: string, mode: 'off' | 'test' | 'on'): ItasPushViewFull {
  return {
    state: '',
    code,
    message: pushMessage(code),
    queuedAt: null,
    startedAt: null,
    okAt: null,
    attemptedAt: null,
    pushedBy: '',
    dbResult: '',
    sheetResult: '',
    sheetRow: null,
    target: '',
    held: {},
    conflictFields: [],
    stuck: false,
    unsentSave: false,
    mode,
  };
}

export function pushBriefOf(r: Pick<PushDbRow, 'state' | 'queued_at' | 'started_at' | 'attempted_at'>, nowMs: number): ItasPushBrief {
  return { state: pushStateOf(r.state), stuck: isPushStuck(r, nowMs) };
}

/** 목록·홈 숫자(M33): 'CS 반영' 표시 — ✓ same / ⏳ busy / ✎ unsent / ↔ changed / ⚠ failed (none = 비교 없음) */
export type CsReflect = 'none' | 'same' | 'busy' | 'unsent' | 'changed' | 'failed';
const FAILISH: readonly PushState[] = ['failed', 'partial', 'conflict', 'refused'];

export function csReflectOf(compareState: 'none' | 'same' | 'ours' | 'theirs' | 'both', push: ItasPushBrief | null): CsReflect {
  if (push && (push.state === 'queued' || push.state === 'sending')) return push.stuck ? 'failed' : 'busy';
  if (compareState === 'theirs' || compareState === 'both') return 'changed';
  // partial = CS 앱엔 들어갔지만 원격 시트는 못 씀 → 비교가 같아도 ⚠. 그 밖 실패는 다음 받기에서 같아졌으면(들어갔음) ✓
  if (push && (push.state === 'partial' || (FAILISH.includes(push.state) && compareState !== 'same'))) return 'failed';
  if (compareState === 'ours') return 'unsent';
  if (compareState === 'same') return 'same';
  return 'none';
}
