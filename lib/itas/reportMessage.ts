/**
 * ITAS 처리 보고 카톡 — 글·가리기·보내기 순서 판정·사진 이름·상태(순수 — 화면·서버 공용).
 * 설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md N26~N30 · §5-3 · §5-4 + 검사실 구현 전 조건 K12·K17·K19.
 * import = rules.maskPhones(값) · reportConfig(상수·타입)만. 저장소 밖 Node 로 바로 시험(가짜 접수 OO상사·홍길동·A0001).
 *
 * - 글은 서버가 DB 값으로 만듦(K5) — 미리 보기·보내기가 이 함수 하나(buildItasReportMessage)와 같은 seq 규칙(nextItasReportSeq)을 씀(K12).
 * - 글에 없음: 연락처·주소·자산번호·시리얼·접수 id·CS 열쇠(칸이 없음). 자유 글(증상 요약·처리내용)에 그 접수의 자산번호·시리얼·주소·
 *   접수자 이름·전화가 섞이면 (가림) — 가리기 목록은 서버가 DB 에서 읽어 넘김(K17, 화면 값 아님).
 * - 날짜는 Intl(timeZone 'Asia/Seoul')로만(서버 로컬 Date 금지).
 */
import { ITAS_REPORT_BY_MAX, ITAS_REPORT_MAX_PER_TICKET, ITAS_REPORT_MESSAGE_MAX, type ItasPhotoKind } from './reportConfig';
import { maskPhones } from './rules';

// ───────── 타입(화면·서버 공용 — server-only 파일은 여기서 다시 내보냄) ─────────

/** 사진 한 장(경로는 서버가 정함 — itas/<앨범 id>/<13자리 ms>-<b|a>-<hex12>.jpg) */
export type ItasPhoto = { path: string; url: string; kind: ItasPhotoKind; at: string };
/** 상세 사진 상자용 — locked = 카톡 보고 줄(상태 무관)에 든 사진(못 지움, N23) */
export type ItasPhotoWithLock = ItasPhoto & { locked: boolean };

/** 카톡 상태 넷(§5-4) — 줄의 sent_at·kakao_error 로만 */
export type ItasKakaoState = 'pending' | 'failed' | 'sent' | 'uncertain';

/** 보고 한 줄(상세 전용 — 글 포함, 연락처 없음) */
export type ItasReportView = {
  id: string;
  seq: number;
  sentAt: string | null;
  state: ItasKakaoState;
  /** code 만(kakaoErrorText 로 쉬운 말) */
  kakaoError: string;
  before: number;
  after: number;
  author: string;
  createdAt: string;
  message: string;
};

/**
 * 카톡 넣기 결과. code = 'off'(스위치 꺼짐)·'read_failed'·'not_found'·'empty'·'claim_failed'(not_started) /
 * kakao_error code(failed·uncertain — kakaoErrorText 로 쉬운 말)
 */
export type ItasKakaoDelivery = { kakao: 'sent' | 'already' } | { kakao: 'failed' | 'uncertain' | 'not_started'; code: string };

export type ItasReportFailCode =
  | 'off'
  | 'no_table'
  | 'not_found'
  | 'merged'
  | 'no_work'
  | 'no_name'
  | 'empty'
  | 'uncertain_open'
  | 'same'
  | 'busy'
  | 'too_many'
  | 'db_error'
  /** 같은 사이트 요청이 아님 */
  | 'denied'
  /** 번호·입력 모양이 이상함 */
  | 'invalid';
export type ItasReportFail = { ok: false; code: ItasReportFailCode; error: string; redirectTo?: string };

/** 보내기를 막는 이유(보내기 전 판정 — 미리 보기도 같은 함수) */
export type ItasReportBlock = '' | 'uncertain_open' | 'same' | 'too_many';

export type ItasReportPreviewOk = {
  ok: true;
  /** 보낼 글(block 'empty' 면 '') */
  message: string;
  room: string;
  enabled: boolean;
  before: number;
  after: number;
  nextSeq: number;
  /** 마지막으로 보낸(sent_at 있는) 보고 시각 */
  lastSentAt: string | null;
  block: ItasReportBlock | 'empty';
};
export type ItasReportSendOk = { ok: true; report: ItasReportView; delivery: ItasKakaoDelivery };
/** 화면이 본 글과 지금 만든 글이 다름 — 안 보냄, message = 새 미리 보기 글 */
export type ItasReportChanged = { ok: false; code: 'changed'; message: string; error: string };
export type ItasReportActionOk = { ok: true; report: ItasReportView; delivery: ItasKakaoDelivery };
export type ItasReportConfirmOk = { ok: true; report: ItasReportView };
export type ItasReportListOk = { ok: true; reports: ItasReportView[] };

/** 사진 route(/api/itas/photo) 응답 */
export type ItasPhotoFailCode =
  | 'denied'
  | 'invalid'
  | 'too_big'
  | 'not_jpeg'
  | 'not_found'
  | 'merged'
  | 'no_work'
  | 'limit'
  | 'locked'
  | 'no_table'
  | 'error';
export type ItasPhotoFail = { ok: false; code: ItasPhotoFailCode; error: string };
/** GET ?ticketId= — albumId 는 아직 사진을 안 올렸으면 null */
export type ItasPhotoListOk = { ok: true; albumId: string | null; photos: ItasPhotoWithLock[]; maxPerKind: number };
/** POST { ticketId, kind, base64, mediaType?, by? } */
export type ItasPhotoPostOk = { ok: true; albumId: string; photo: ItasPhotoWithLock };
/** DELETE { ticketId, paths } — 지운 뒤 남은 목록 */
export type ItasPhotoDeleteOk = { ok: true; photos: ItasPhotoWithLock[] };

// ───────── 글자 정리 ─────────

/** 제어문자·보이지 않는 방향/폭 문자(줄바꿈·탭은 뺌 — 아래서 따로) */
const INVISIBLE_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁠-⁩﻿]/g;

const cps = (s: string): number => Array.from(s).length;
/** 코드포인트 기준 자르기 — 잘렸으면 끝에 '…' */
function cut(s: string, max: number): string {
  const a = Array.from(s);
  return a.length <= max ? s : `${a.slice(0, Math.max(0, max - 1)).join('')}…`;
}

/** 한 줄 — 보이지 않는 문자 지우고 줄바꿈·탭·연속 공백을 한 칸으로 */
export function oneLine(v: unknown): string {
  return String(v ?? '')
    .replace(INVISIBLE_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 보낸 사람·확인한 사람 이름(1~20자) — 모양이 안 맞으면 '' */
export function cleanReportBy(v: unknown): string {
  if (typeof v !== 'string') return '';
  const s = oneLine(v);
  return s && cps(s) <= ITAS_REPORT_BY_MAX ? s : '';
}

/** 링크(://·www.) — 본문 자유 글에서만 지움(사진 모아보기 줄은 따로 붙임) */
const URL_RE = /\S*:\/\/\S*|\bwww\.\S+/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
/** 숫자 6자리 이상 이어진 **덩어리 전체**(앞이 숫자면 시작이 아님 — KB5034441 의 '034441' 만 잡히지 않게, 검사실 X10) */
const LONG_DIGITS_RE = /(?<![0-9])\d{6,}/g;
/**
 * 영문 바로 뒤 숫자 덩어리는 이 자리 수까지 살림(2026-12-11 사용자 Q3 — KB5034441 은 7자리·0x80070005 는 8자리 = 업데이트·오류 번호).
 * 10자리부터는 영문 뒤여도 (번호) — 계좌·주민번호·긴 시리얼처럼 사람·기기를 가리키는 번호는 대개 10자리 이상이라
 * (검사실 예시 11자리보다 한 자리 더 조심). 전화번호는 영문 뒤여도 maskPhones 가 먼저 가림(Tel010… 꼴).
 */
const AFTER_LETTER_KEEP_MAX = 9;
const REDACT_MIN = 2;

/** 숫자 덩어리 → (번호). 바로 앞 글자가 영문이고 AFTER_LETTER_KEEP_MAX 자리까지면 그대로 */
function maskLongDigits(s: string): string {
  return s.replace(LONG_DIGITS_RE, (run: string, offset: number, all: string) => {
    const prev = offset > 0 ? all.charAt(offset - 1) : '';
    if (/[A-Za-z]/.test(prev) && run.length <= AFTER_LETTER_KEEP_MAX) return run;
    return '(번호)';
  });
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 가리기 목록(그 접수의 자산번호·시리얼·주소·접수자 이름·전화) → 2자 이상만·긴 것부터·겹침 없이 */
function redactList(words: readonly unknown[] | undefined): string[] {
  const set = new Set<string>();
  for (const w of words ?? []) {
    const s = oneLine(w);
    if (cps(s) >= REDACT_MIN) set.add(s);
  }
  return [...set].sort((a, b) => cps(b) - cps(a));
}

/** 칸에 흔히 적히는 채움 글 — 가리기 목록에서 뺌(처리내용의 "이상 없음"까지 (가림)되지 않게) */
const FILLER_WORDS = new Set(
  [
    '없음', '모름', '미상', '미확인', '확인불가', '확인 불가', '해당없음', '해당 없음', '불명', '고객', '고객님', '담당자', '담당자님', '담당', '대표', '대표님', '본인', '사장', '사장님',
    'n/a', 'na', 'null', 'none', '-', 'x',
    // 직함·부서(2026-12-11 사용자 Q3 — 접수자 칸에 이름 대신 적힌 직함·부서는 사람 이름이 아니라 처리내용의 같은 낱말을 (가림)하지 않음, 검사실 X14).
    // "홍길동 과장"처럼 이름이 붙으면 채움 글이 아니라 통째로 가림(그대로).
    '실장', '실장님', '과장', '과장님', '팀장', '팀장님', '부장', '부장님', '차장', '차장님', '대리', '대리님', '주임', '주임님', '사원', '계장', '계장님',
    '소장', '소장님', '원장', '원장님', '이사', '이사님', '상무', '상무님', '전무', '전무님', '본부장', '본부장님', '센터장', '센터장님', '지점장', '지점장님', '점장', '점장님',
    '매니저', '매니저님', '선생님', '교장', '교장선생님', '교감', '교감선생님', '간호사', '직원', '직원분', '관리자', '관리자님', '총무', '경리',
    '행정실', '교무실', '총무팀', '총무과', '총무부', '경리팀', '경리과', '관리팀', '관리부', '관리과', '인사팀', '전산실', '전산팀', 'it팀', '원무과', '사무실', '사무장', '접수처', '데스크', '카운터', '프론트',
  ].map((w) => w.toLowerCase()),
);

/** 채움 글인가 — 통째로 목록에 있거나, 띄어 쓴 조각이 전부 목록 낱말("행정실 실장"). 이름이 섞이면("홍길동 과장") 아님 */
function isFillerText(s: string): boolean {
  const k = s.toLowerCase();
  if (FILLER_WORDS.has(k)) return true;
  const parts = k.split(/[\s/·,]+/).filter(Boolean);
  return parts.length > 1 && parts.every((p) => FILLER_WORDS.has(p));
}

/**
 * 그 접수의 가리기 목록(K17 — 서버가 DB 값으로). 채움 글은 빼고:
 * 자산번호·시리얼 = 숫자가 든 3자 이상만, 전화 = 숫자 7자리 이상만, 주소 = 5자 이상만, 접수자 이름 = 2자 이상만.
 */
export function reportRedactList(t: { receiverName?: string; receiverPhone?: string; address?: string; assetNo?: string; serial?: string }): string[] {
  const out: string[] = [];
  const take = (v: string | undefined, ok: (s: string) => boolean) => {
    const s = oneLine(v);
    if (s && !isFillerText(s) && ok(s)) out.push(s);
  };
  const codeLike = (s: string) => /\d/.test(s) && cps(s) >= 3;
  take(t.assetNo, codeLike);
  take(t.serial, codeLike);
  take(t.receiverPhone, (s) => (s.match(/\d/g)?.length ?? 0) >= 7);
  take(t.address, (s) => cps(s) >= 5);
  take(t.receiverName, (s) => cps(s) >= REDACT_MIN);
  return out;
}

/**
 * 자유 글 가리기(K17 — 개발자 A 의 aiPrompt.scrubForAi 와 같은 규칙을 이 파일에 따로 둠, 파일 안 겹치게):
 * ① 가리기 목록 낱말(대소문자 무시·낱말 안 공백 수는 상관없이) → (가림) ② 링크 → (링크 생략) ③ 전자우편 → (메일)
 * ④ 전화 꼴 maskPhones ⑤ 숫자 6자리 이상 이어진 덩어리 → (번호)(영문 바로 뒤 9자리까지는 살림 — maskLongDigits). 줄바꿈은 keepLines 일 때만 남김(빈 줄은 뺌).
 */
export function scrubReportText(text: unknown, redact: readonly unknown[] | undefined, keepLines: boolean): string {
  let s = String(text ?? '').replace(INVISIBLE_RE, '');
  for (const w of redactList(redact)) {
    const pattern = w.split(' ').map(escapeRe).join('\\s+');
    s = s.replace(new RegExp(pattern, 'gi'), '(가림)');
  }
  s = s.replace(URL_RE, '(링크 생략)').replace(EMAIL_RE, '(메일)');
  s = maskLongDigits(maskPhones(s));
  if (!keepLines) return oneLine(s);
  return s
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/[ \t\f\v 　]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/** 짧은 칸(업체·품목·모델·처리여부·처리자) — 한 줄 + 링크 지움 + 전화 가림(숫자 6자리 규칙은 모델 번호를 살리려고 안 씀) */
function shortField(v: unknown, max: number): string {
  const s = oneLine(String(v ?? '').replace(URL_RE, ' '));
  return cut(oneLine(maskPhones(s)), max);
}

// ───────── 날짜(한국) ─────────

const weekdayFormat = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', weekday: 'short' });

/** 'YYYY-MM-DD'(또는 앞 10자가 그 꼴인 글) → '12/11(목)'. 못 읽으면 '' */
export function receiptDateLabel(v: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? '').trim());
  if (!m) return '';
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const t = new Date(Date.UTC(y, mo - 1, d, 3)); // 그 날 한국 정오
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return '';
  return `${mo}/${d}(${weekdayFormat.format(t)})`;
}

// ───────── 글 ─────────

/** 칸 상한(코드포인트) */
export const REPORT_FIELD_MAX = { vendor: 60, item: 40, model: 60, summary: 120, result: 20, handler: 20, handled: 600 } as const;
const TRIM_MARK = '…(줄임)';

export type ItasReportSource = {
  /** n번째 보고(1 = 머리에 번째 없음) */
  seq: number;
  vendor: string;
  /** 접수일 'YYYY-MM-DD' */
  receiptDate: string;
  item: string;
  model: string;
  /** 접수 summary(비면 부르는 쪽이 제목을 넣음) */
  summary: string;
  result: string;
  handler: string;
  handled: string;
  before: number;
  after: number;
  /** <origin>/album?id=<앨범 id> — 사진 0장이면 줄 없음 */
  albumUrl: string;
  /** 자유 글에서 (가림)할 낱말 — 그 접수의 자산번호·시리얼·주소·접수자 이름·전화(서버가 DB 에서). 없으면 가리기 목록 없이 */
  redact?: readonly string[];
};

/** 머리줄 — 1번째 '[IT AS 처리 보고]', 2번째부터 '[IT AS 처리 보고 · n번째]' */
export function itasReportHead(seq: number): string {
  const n = Number.isFinite(seq) ? Math.trunc(seq) : 1;
  return n >= 2 ? `[IT AS 처리 보고 · ${n}번째]` : '[IT AS 처리 보고]';
}

const count = (n: unknown): number => {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0;
};

/** '처리 전 2장 · 처리 후 3장'(0장인 쪽은 뺌), 둘 다 0이면 '' */
export function photoCountLabel(before: number, after: number): string {
  const parts: string[] = [];
  if (count(before) > 0) parts.push(`처리 전 ${count(before)}장`);
  if (count(after) > 0) parts.push(`처리 후 ${count(after)}장`);
  return parts.join(' · ');
}

function assemble(s: ItasReportSource, handled: string): string {
  const redact = s.redact;
  const vendor = shortField(s.vendor, REPORT_FIELD_MAX.vendor);
  const device = [shortField(s.item, REPORT_FIELD_MAX.item), shortField(s.model, REPORT_FIELD_MAX.model)].filter(Boolean).join(' · ');
  const summary = cut(scrubReportText(s.summary, redact, false), REPORT_FIELD_MAX.summary);
  const result = shortField(s.result, REPORT_FIELD_MAX.result);
  const handler = shortField(s.handler, REPORT_FIELD_MAX.handler);
  const photos = photoCountLabel(s.before, s.after);
  const url = oneLine(s.albumUrl);

  const lines: string[] = [itasReportHead(s.seq)];
  const add = (label: string, value: string) => {
    if (value) lines.push(`${label} : ${value}`);
  };
  add('업체명', vendor);
  add('접수일', receiptDateLabel(s.receiptDate));
  add('기기', device);
  add('증상', summary);
  add('처리여부', result);
  add('처리자', handler);
  add('처리내용', handled);
  if (photos) {
    add('사진', photos);
    add('📷 사진 모아보기', url);
  }
  return lines.join('\n');
}

/**
 * 카톡 글(§5-3). 빈 값 줄은 뺌, 사진 0장이면 '사진'·'📷' 줄 없음. 처리내용은 줄바꿈 유지(빈 줄 뺌)·가림·600자.
 * 전체 ≤ ITAS_REPORT_MESSAGE_MAX(코드포인트) — 넘으면 처리내용 끝을 '…(줄임)'으로(그래도 넘으면 끝을 자름).
 */
export function buildItasReportMessage(s: ItasReportSource): string {
  let handled = cut(scrubReportText(s.handled, s.redact, true), REPORT_FIELD_MAX.handled);
  let msg = assemble(s, handled);
  const over = cps(msg) - ITAS_REPORT_MESSAGE_MAX;
  if (over > 0 && handled) {
    const keep = cps(handled) - over - cps(TRIM_MARK);
    handled = keep > 0 ? `${Array.from(handled).slice(0, keep).join('').trimEnd()}${TRIM_MARK}` : '';
    msg = assemble(s, handled);
  }
  if (cps(msg) > ITAS_REPORT_MESSAGE_MAX) msg = Array.from(msg).slice(0, ITAS_REPORT_MESSAGE_MAX).join('');
  return msg;
}

/** 머리줄(첫 줄)을 뺀 본문 — "이미 보낸 글과 같아요"(N29 ⓑ) 비교용(K12: 머리에 n번째가 있어 통째 비교는 늘 다름) */
export function itasReportBody(message: string): string {
  const i = message.indexOf('\n');
  return i < 0 ? '' : message.slice(i + 1);
}

export function sameReportBody(a: string, b: string): boolean {
  return itasReportBody(a) === itasReportBody(b);
}

// ───────── 보내기 순서(N29) — 미리 보기·보내기·저장 직전 모두 이 두 함수 ─────────

type SeqRow = { seq: number; sentAt: string | null };
type BlockRow = SeqRow & { kakaoError: string; message: string };

/** 다음 보고 번째 — 안 간 줄(sent_at 비어 있음)이 있으면 그 줄 seq(N29 ⓒ), 없으면 마지막 + 1(ⓓ) */
export function nextItasReportSeq(rows: readonly SeqRow[]): number {
  const unsent = rows.filter((r) => !r.sentAt).sort((a, b) => a.seq - b.seq)[0];
  if (unsent) return unsent.seq;
  return rows.reduce((m, r) => Math.max(m, r.seq), 0) + 1;
}

/**
 * 보내기 전 막기(N29 ⓐ ⓑ + 한도) — 차지 **전에** 부름(K19).
 * ⓐ 모름(uncertain — 처리 중 끊김 포함) 줄이 있으면 'uncertain_open' ⓑ 마지막으로 보낸 글과 머리줄 뺀 본문이 같으면 'same'
 * 그 밖 안 간 줄이 없고 다음 번째가 접수당 상한을 넘으면 'too_many'.
 */
export function itasReportBlock(rows: readonly BlockRow[], message: string): ItasReportBlock {
  if (rows.some((r) => itasKakaoState({ sentAt: r.sentAt, kakaoError: r.kakaoError }) === 'uncertain')) return 'uncertain_open';
  const lastSent = rows.filter((r) => r.sentAt).sort((a, b) => b.seq - a.seq)[0];
  if (lastSent && sameReportBody(lastSent.message, message)) return 'same';
  if (nextItasReportSeq(rows) > ITAS_REPORT_MAX_PER_TICKET) return 'too_many';
  return '';
}

// ───────── 카톡 상태 ─────────

export function itasKakaoState(r: { sentAt: string | null; kakaoError: string }): ItasKakaoState {
  if (r.sentAt) return r.kakaoError ? 'uncertain' : 'sent';
  return r.kakaoError ? 'failed' : 'pending';
}

/** kakao_error code(§5-4 · DB 검사 ^[a-z0-9_]{0,40}$) → 쉬운 말 한 곳. 방 이름·글은 안 넣음 */
const KAKAO_ERROR_TEXT: Record<string, string> = {
  in_flight: '보내는 중에 끊겼어요 — 카톡방에 글이 왔는지 봐 주세요',
  uncertain_timeout: '카톡 서버가 8초 안에 답하지 않았어요 — 갔을 수도 있어요',
  uncertain_disconnected: '카톡 서버와 연결이 끊겼어요 — 갔을 수도 있어요',
  uncertain_http_5xx: '카톡 서버 오류(5xx) — 갔을 수도 있어요',
  uncertain_unknown: '카톡 결과를 알 수 없어요 — 갔을 수도 있어요',
  rejected_no_key: '카톡 보내기 설정이 없어 안 갔어요',
  rejected_http_4xx: '카톡 서버가 받지 않았어요(4xx) — 안 갔어요',
  revert_failed: "안 갔는데 '보냄' 표시를 되돌리지 못했어요 — 카톡방을 보고 [확인함]",
};

export function kakaoErrorText(code: string): string {
  if (!code) return '';
  return KAKAO_ERROR_TEXT[code] ?? `카톡 상태를 알 수 없어요(${/^[a-z0-9_]{1,40}$/.test(code) ? code : '?'})`;
}

// ───────── 사진 이름 · 앨범 제목 ─────────

const PHOTO_NAME_RE = /^(\d{13})-([ba])-([0-9a-f]{12})\.jpg$/;

/** 사진 파일 이름 '<13자리 ms>-<b|a>-<hex12>.jpg'(N20 — b 처리 전, a 처리 후). 모양이 안 맞는 값이면 throw */
export function itasPhotoName(kind: ItasPhotoKind, ms: number, hex12: string): string {
  if (kind !== 'before' && kind !== 'after') throw new Error('사진 종류가 이상해요');
  if (!Number.isInteger(ms) || ms < 0 || ms > 9_999_999_999_999) throw new Error('사진 시각이 이상해요');
  if (!/^[0-9a-f]{12}$/.test(hex12)) throw new Error('사진 이름 꼬리가 이상해요');
  return `${String(ms).padStart(13, '0')}-${kind === 'before' ? 'b' : 'a'}-${hex12}.jpg`;
}

/** 이름 → { ms, kind } — 꼴이 다르면 null(그 파일은 목록에서 버림) */
export function parseItasPhotoName(name: string): { ms: number; kind: ItasPhotoKind } | null {
  const m = PHOTO_NAME_RE.exec(typeof name === 'string' ? name : '');
  if (!m) return null;
  return { ms: Number(m[1]), kind: m[2] === 'b' ? 'before' : 'after' };
}

/** 공개 앨범 제목 'OO상사 · IT AS 처리 사진'(업체가 비면 'IT AS 처리 사진') */
export function itasAlbumTitle(vendor: string): string {
  const v = shortField(vendor, REPORT_FIELD_MAX.vendor);
  return v ? `${v} · IT AS 처리 사진` : 'IT AS 처리 사진';
}
