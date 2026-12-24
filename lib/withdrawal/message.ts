/**
 * 반출 보고 — 카톡 글·날짜·카톡 상태 계산(순수, import 는 타입만). 서버가 글을 만들고(§5-3 4번), 화면은 미리 보기에 같은 함수를 씀.
 * 글 모양: 설계 §5-4 + 사용자 답 Q7(줄 이름 '회수사유'). 빈 칸은 "(미입력)".
 * + 2026-12-01 확인서 줄·안 들어옴·특이사항(설계 docs/tasks/2026-12-01-withdrawal-pull-confirm.md P23·§7).
 *   **확인서 없는 보고(confirms 없음·condition 없음·note 비어 있음)의 글은 예전과 글자까지 같아야 함** — 바꾸면 Node 비교로 확인.
 * + 2026-12-02 보낸 보고 취소·다시 쓰기(docs/tasks/2026-12-02-withdrawal-edit-sent.md V12·C1~C4): 선택 입력 replaces 가 있으면 머리 두 줄(정정).
 *   **replaces 가 없으면 글자까지 예전과 같음**(Node 비교함).
 */
import type { WithdrawalCondition, WithdrawalKakaoState, WithdrawalPhoto, WithdrawalPhotoNotice } from './types';

const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
export const EMPTY_MARK = '(미입력)';

/** 오늘(한국 날짜) 'YYYY-MM-DD' — 아침 9시 전에도 하루 어긋나지 않게(lib/homeDashboard.ts kstToday 와 같은 규칙) */
export function kstToday(nowMs: number = Date.now()): string {
  return new Date(nowMs + 9 * 3600_000).toISOString().slice(0, 10);
}

/** 'YYYY-MM-DD' 가 실제 있는 날짜인지 */
export function isValidYmd(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** 'YYYY-MM-DD' → '11/30(일)' (못 읽으면 원문) */
export function reportDateLabel(ymd: string): string {
  if (!isValidYmd(ymd)) return ymd;
  const [y, m, d] = ymd.split('-').map(Number);
  return `${m}/${d}(${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
}

/** 한 줄 값 — 줄바꿈·여러 칸 공백을 한 칸으로(글 모양이 안 깨지게), 비면 (미입력) */
function one(v: string | null | undefined): string {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  return s || EMPTY_MARK;
}

export type WithdrawalMessageUnit = {
  category: string;
  model: string;
  serial: string;
  assetId: string;
  broken: boolean;
  /** 임대리스트에 없는 기기(체크해서 보낸 기기) */
  notInList: boolean;
  /** (2026-12-01) 상태 — 있으면 broken 대신 이것('정상'이면 꼬리표 없음, '고장'·'파손'이면 그 글자). 없으면 예전처럼 broken */
  condition?: WithdrawalCondition;
  /** (2026-12-01) 확인서 줄로 들어온 기기 — 확인서가 있는 보고에서만 봄(false 면 '(확인서 없음)' / 어디에도 없으면 '(어디에도 없음)') */
  onConfirm?: boolean;
};

/** (2026-12-01) 확인서 줄 재료 — confirmMatch.ts messageConfirmParts 가 만듦 */
export type WithdrawalMessageConfirm = {
  docNo: string;
  /** '철수' | '교체' */
  type: string;
  /** IT 줄 수 */
  total: number;
  /** 이 보고에 들어옴 */
  inNow: number;
  /** 이미 보낸 보고에 들어옴(0 이면 글에 안 나옴) */
  inEarlier: number;
};

/** (2026-12-01) 안 들어온 줄 재료 */
export type WithdrawalMessageMissing = {
  category: string;
  assetId: string;
  serial: string;
  model: string;
  reason: string;
  text: string;
};

export type WithdrawalMessageInput = {
  /** 회수일 'YYYY-MM-DD' */
  date: string;
  company: string;
  requester: string;
  reason: string;
  author: string;
  units: readonly WithdrawalMessageUnit[];
  photoCount: number;
  /** 공개 앨범 주소(https://<앱>/album?id=<보고 id>) */
  albumUrl: string;
  /** (2026-12-01) 고른 확인서 — 없거나 비면 확인서 없는 보고(예전 글 그대로) */
  confirms?: readonly WithdrawalMessageConfirm[];
  /** (2026-12-01) 안 들어온 줄(이유 있는 것) */
  missing?: readonly WithdrawalMessageMissing[];
  /** (2026-12-01) 특이사항 — 비면 줄 없음 */
  note?: string;
  /**
   * (2026-12-01 확인서 그림 I21·Q2) 보고에 붙은 영업 확인서 그림 **장 수**(서버가 저장소에서 다시 센 값 — 화면 값 아님).
   * 1 이상일 때만 사진 줄이 `📷 현장사진 n장 · 확인서 m장 모아보기:` — 없거나 0 이면 예전 글과 글자까지 같음.
   */
  confirmImageCount?: number;
  /**
   * (2026-12-02 보낸 보고 취소·다시 쓰기 V12 — 사용자 답 Q2) 이 보고가 대신하는 취소된 보고. 있으면 첫 줄 `[IT 반출 보고 · 정정] 날짜` +
   * 둘째 줄 `※ 정정 — 앞서 보낸 12/2(화) OO상사 반출 보고(3대)는 잘못 올려 취소했어요. 이 글이 맞는 보고예요.`
   * 값은 서버가 옛 보고 줄에서 읽은 것(C1 — voidRules.correctionOf). **없으면 예전 글과 글자까지 같음**(C4 — Node 비교).
   */
  replaces?: WithdrawalMessageReplaces | null;
};

/** 정정 줄 재료(V12·C1) — date = 옛 회수일 'YYYY-MM-DD'(isValidYmd 통과만, 아니면 ''), company = 옛 업체명, count = 옛 기기 수 */
export type WithdrawalMessageReplaces = { date: string; company: string; count: number };

/** 정정 줄 업체명 상한(C2 — 한 줄, 30자 안팎) */
const CORRECTION_COMPANY_MAX = 30;

/** 정정 줄의 옛 보고 이름 — '12/2(화) OO상사 반출 보고(3대)'. 업체 = one()(줄바꿈 없음·비면 (미입력)) 뒤 30자로 자름, 날짜가 이상하면 날짜 뺌 */
export function correctionTarget(r: WithdrawalMessageReplaces): string {
  const c = one(r.company);
  const company = c.length > CORRECTION_COMPANY_MAX ? `${c.slice(0, CORRECTION_COMPANY_MAX)}…` : c;
  const date = isValidYmd(r.date) ? `${reportDateLabel(r.date)} ` : '';
  const n = Number.isFinite(r.count) && r.count > 0 ? Math.trunc(r.count) : 0;
  return `${date}${company} 반출 보고${n ? `(${n}대)` : ''}`;
}

function unitTags(u: WithdrawalMessageUnit, withConfirm: boolean): string[] {
  const tags: string[] = [];
  if (u.condition) {
    if (u.condition !== '정상') tags.push(u.condition);
  } else if (u.broken) tags.push('고장');
  if (withConfirm) {
    if (!u.onConfirm) tags.push(u.notInList ? '어디에도 없음' : '확인서 없음');
  } else if (u.notInList) tags.push('임대리스트 없음');
  return tags;
}

/** 확인서 줄 — '확인서 : R-000000-01 철수 (IT 3대 중 2대 들어옴)' (+ ' · 이전 보고 1대') */
function confirmLine(c: WithdrawalMessageConfirm): string {
  // (2026-12-18) 영업이 회수 기기를 안 적은 확인서(IT 줄 0) — 사람이 기기를 손으로 적음. 예전엔 고를 수 없어 total 0 인 보고가 없었음(옛 글 그대로)
  if (c.total === 0) return `확인서 : ${one(c.docNo)} ${one(c.type)} (회수 기기 안 적힘 — 손으로 적음)`;
  const earlier = c.inEarlier > 0 ? ` · 이전 보고 ${c.inEarlier}대` : '';
  return `확인서 : ${one(c.docNo)} ${one(c.type)} (IT ${c.total}대 중 ${c.inNow}대 들어옴${earlier})`;
}

/** 안 들어온 줄 한 개 — '노트북 / A0003 (고객 보관)' · 번호가 없으면 S/N → 모델 */
function missingText(m: WithdrawalMessageMissing): string {
  const id = String(m.assetId ?? '').trim() || String(m.serial ?? '').trim() || String(m.model ?? '').trim();
  const text = String(m.text ?? '').replace(/\s+/g, ' ').trim();
  return `${[m.category, id].map(one).join(' / ')} (${one(m.reason)}${text ? ` — ${text}` : ''})`;
}

/**
 * 카톡 글 — 1대면 지침의 글 모양 그대로(+ 고장·임대리스트 없음이면 '비고' 한 줄), 여러 대면 기기 줄을 번호로.
 *
 * [IT 반출 보고] 11/30(일)
 * 업체명 : OO상사
 * 모델명 : 삼성 NT950XXX          ← 여러 대면 이 4줄 대신
 * 시리얼 : ABC12345                  기기 : 3대 (품목 / 모델명 / 시리얼 / 자산번호)
 * 자산번호 : A0001                    1) 노트북 / NT950XXX / ABC12345 / A0001 (고장)
 * 요청자 : 홍길동                     2) 모니터 / (미입력) / XYZ98765 / A0002 (임대리스트 없음)
 * 회수사유 : 계약 종료
 * 작성자 : 홍길동
 *
 * 📷 현장사진 3장 모아보기:
 * https://<앱 주소>/album?id=<보고 id>
 *
 * (2026-12-01 P23) 확인서가 있으면 업체명 아래 `확인서 : R-… 철수 (IT 3대 중 2대 들어옴)`(확인서마다 한 줄),
 * 기기 줄 아래 `안 들어옴 : 1) 노트북 / A0003 (고객 보관)`(2개 이상이면 `안 들어옴 : n대` + 번호 줄),
 * 확인서 밖 기기는 `(확인서 없음)`(어디에도 없으면 `(어디에도 없음)`), 작성자 아래 `특이사항 : …`(있을 때만 — 확인서 없는 보고도).
 * (2026-12-01 확인서 그림 I21) 그림이 1장 이상 붙은 보고만 사진 줄이 `📷 현장사진 3장 · 확인서 1장 모아보기:`.
 */
export function buildWithdrawalMessage(input: WithdrawalMessageInput): string {
  const confirms = input.confirms ?? [];
  // (2026-12-18) 기기 꼬리표 '(확인서 없음)' 은 줄이 있는 확인서가 하나라도 있을 때만 — 줄 0 확인서만 고른 보고는 전부 손으로 적은 기기라 꼬리표가 의미 없음
  const withConfirm = confirms.some((c) => c.total > 0);
  // (2026-12-02 V12) 정정 — replaces 가 있을 때만 머리 두 줄이 바뀜(없으면 예전 첫 줄 그대로)
  const lines: string[] = input.replaces
    ? [
        `[IT 반출 보고 · 정정] ${reportDateLabel(input.date)}`,
        `※ 정정 — 앞서 보낸 ${correctionTarget(input.replaces)}는 잘못 올려 취소했어요. 이 글이 맞는 보고예요.`,
      ]
    : [`[IT 반출 보고] ${reportDateLabel(input.date)}`];
  lines.push(`업체명 : ${one(input.company)}`);
  for (const c of confirms) lines.push(confirmLine(c));
  if (input.units.length === 1) {
    const u = input.units[0];
    lines.push(`모델명 : ${one(u.model)}`, `시리얼 : ${one(u.serial)}`, `자산번호 : ${one(u.assetId)}`);
    const tags = unitTags(u, withConfirm);
    if (tags.length) lines.push(`비고 : ${tags.join(' · ')}`);
  } else {
    lines.push(`기기 : ${input.units.length}대 (품목 / 모델명 / 시리얼 / 자산번호)`);
    input.units.forEach((u, i) => {
      const tags = unitTags(u, withConfirm);
      lines.push(
        `${i + 1}) ${[u.category, u.model, u.serial, u.assetId].map(one).join(' / ')}${tags.map((t) => ` (${t})`).join('')}`,
      );
    });
  }
  const missing = input.missing ?? [];
  if (missing.length === 1) lines.push(`안 들어옴 : 1) ${missingText(missing[0])}`);
  else if (missing.length > 1) {
    lines.push(`안 들어옴 : ${missing.length}대`);
    missing.forEach((m, i) => lines.push(`${i + 1}) ${missingText(m)}`));
  }
  lines.push(`요청자 : ${one(input.requester)}`, `회수사유 : ${one(input.reason)}`, `작성자 : ${one(input.author)}`);
  const note = String(input.note ?? '').replace(/\s+/g, ' ').trim();
  if (note) lines.push(`특이사항 : ${note}`);
  const cfImages = typeof input.confirmImageCount === 'number' && input.confirmImageCount > 0 ? Math.trunc(input.confirmImageCount) : 0;
  lines.push('', `📷 현장사진 ${input.photoCount}장${cfImages > 0 ? ` · 확인서 ${cfImages}장` : ''} 모아보기:`, input.albumUrl);
  return lines.join('\n');
}

// ── 2026-12-24 보낸 뒤 사진 더 올리기(docs/tasks/2026-12-24-withdrawal-add-photos-after-send.md §3-1·§3-3) ──
// buildWithdrawalMessage 는 **한 글자도 안 바꿈**(원글·🔁 다시 보내기 글이 그대로여야 함). 아래는 더하기만.

/** 사진 추가 알림 글 상한(§3-1 — 업체명은 company 칸이 100자라 사실상 안 걸림) */
const PHOTO_NOTICE_MAX_CHARS = 1000;

/** 보내는 중(sending) 표시가 이보다 오래되면 끊긴 것으로 보고 '확인 필요'처럼 다룸(§3-3) — 서버·화면 공용 */
export const PHOTO_NOTICE_STALE_MS = 2 * 60_000;

/** 사진 추가 알림 글 재료 — 값은 **서버가 DB 에서 읽은 것만**(화면이 보낸 숫자·글자 금지) */
export type WithdrawalPhotoNoticeInput = {
  /** 회수일 'YYYY-MM-DD'(원글 머리와 같은 날짜) */
  date: string;
  company: string;
  /** 이번에 더 넣어 아직 안 알린 사진 수 */
  addedCount: number;
  /** 지금 보고의 현장사진 전체 수 */
  totalCount: number;
  /** 몇 번째 알림(1부터) */
  round: number;
  /** 공개 앨범 주소(원글과 글자까지 같은 주소) */
  albumUrl: string;
};

const countOf = (v: number): number => (Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0);

/**
 * 사진 추가 알림 글(§3-1) — 원글(`message` 칸)은 안 건드리고 같은 방에 짧은 한 줄을 따로 보냄.
 *
 * [IT 반출 보고 · 사진 추가] 12/24(수)
 * 업체명 : OO상사
 * ※ 앞서 보낸 반출 보고에 현장사진 5장을 더 올렸어요(모두 12장).
 *
 * 📷 현장사진 12장 모아보기:
 * https://<앱 주소>/album?id=<보고 id>
 *
 * 두 번째부터는 셋째 줄 끝이 `(모두 15장 · 2번째 알림).`. 기기 목록·요청자·사유·확인서 줄은 안 넣음(원글에 있음).
 */
export function buildWithdrawalPhotoNotice(input: WithdrawalPhotoNoticeInput): string {
  const added = countOf(input.addedCount);
  const total = countOf(input.totalCount);
  const round = Math.max(1, countOf(input.round));
  const tail = round >= 2 ? `모두 ${total}장 · ${round}번째 알림` : `모두 ${total}장`;
  const text = [
    `[IT 반출 보고 · 사진 추가] ${reportDateLabel(input.date)}`,
    `업체명 : ${one(input.company)}`,
    `※ 앞서 보낸 반출 보고에 현장사진 ${added}장을 더 올렸어요(${tail}).`,
    '',
    `📷 현장사진 ${total}장 모아보기:`,
    input.albumUrl,
  ].join('\n');
  return text.length > PHOTO_NOTICE_MAX_CHARS ? text.slice(0, PHOTO_NOTICE_MAX_CHARS) : text;
}

/**
 * 사진 원소에 notice 칸이 **있는지**(모양은 안 봄) — 두 번 보내지 않으려는 판정은 늘 이것(§3-3 1겹).
 * 모양이 깨진 notice 를 "없음"으로 보면 같은 사진을 또 알리게 되므로 **있음** 쪽으로 봄.
 */
export function hasPhotoNotice(p: { notice?: unknown }): boolean {
  return p.notice !== undefined && p.notice !== null;
}

/** 사진 원소의 notice 칸 읽기(모양이 다르면 null) — 보여 주기·상태 판정용. 서버·화면 공용 */
export function photoNoticeOf(p: { notice?: unknown }): WithdrawalPhotoNotice | null {
  const n = p.notice;
  if (!n || typeof n !== 'object' || Array.isArray(n)) return null;
  const o = n as Record<string, unknown>;
  const state = o.state;
  if (state !== 'sending' && state !== 'sent' && state !== 'uncertain') return null;
  const round = typeof o.round === 'number' && Number.isFinite(o.round) ? Math.trunc(o.round) : 0;
  return {
    round,
    state,
    at: typeof o.at === 'string' ? o.at : '',
    ...(typeof o.why === 'string' && o.why ? { why: o.why } : {}),
  };
}

/** 사진 추가 알림 상태 요약(상세 화면 노란 줄·[확인함]·🔁) — photos 칸만 보고 계산(저장 안 함) */
export type WithdrawalPhotoNoticeView = {
  /** 보낸 뒤 더 넣은 사진(알림 여부와 상관없이) */
  added: number;
  /** 아직 카톡에 안 알린 사진 */
  pending: number;
  /** 지금 보내는 중(2분 안) — 단추를 잠시 막음 */
  sendingNow: boolean;
  /** 갔는지 모름(uncertain 또는 2분 지난 sending) 사진 수 */
  needCheck: number;
  /** 모름인 까닭(짧은 글 — 없으면 '') */
  why: string;
  /** 지금까지 보낸 묶음 수(= notice.round 가장 큰 값) */
  rounds: number;
};

export function withdrawalPhotoNoticeView(photos: readonly WithdrawalPhoto[], nowMs: number = Date.now()): WithdrawalPhotoNoticeView {
  let added = 0;
  let pending = 0;
  let sendingNow = false;
  let needCheck = 0;
  let why = '';
  let rounds = 0;
  for (const p of photos) {
    if (typeof p.addedAt !== 'string' || !p.addedAt) continue;
    added += 1;
    if (!hasPhotoNotice(p)) {
      pending += 1;
      continue;
    }
    const n = photoNoticeOf(p);
    if (!n) continue;
    if (n.round > rounds) rounds = n.round;
    const fresh = nowMs - Date.parse(n.at) < PHOTO_NOTICE_STALE_MS; // at 이 이상하면 NaN → false(오래된 것으로)
    if (n.state === 'sending' && fresh) sendingNow = true;
    else if (n.state === 'sending' || n.state === 'uncertain') {
      needCheck += 1;
      if (!why && n.why) why = n.why;
    }
  }
  return { added, pending, sendingNow, needCheck, why, rounds };
}

/** 카톡 상태(types.ts WithdrawalKakaoState 설명) — 줄의 is_test·sent_at·kakao_error 로만 계산 */
export function withdrawalKakaoState(r: { isTest: boolean; sentAt: string | null; kakaoError: string }): WithdrawalKakaoState {
  if (r.isTest) return 'test';
  if (r.sentAt) return r.kakaoError ? 'uncertain' : 'sent';
  return r.kakaoError ? 'failed' : 'pending';
}
