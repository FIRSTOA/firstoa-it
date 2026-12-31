/**
 * 고객에게 알릴 갱신 — 목록 만들기·안내 글 틀·계정 아이디 자르기. 순수 함수(renewal.ts·타입만 import).
 * 설계: docs/tasks/2026-12-22-sw-contract-seats.md §4 (사용자 답 2026-12-22 "추천대로":
 *   Q2 = 앱이 글을 만들고 담당자가 [안내 글 복사]로 자기 카톡·문자에 붙여 보냄 · Q3 = 30일 전부터, 7일 안 빨강).
 *
 * ★ 이 파일은 lib/contracts/secrets.ts 를 import 하지 않음 — 비밀번호·라이선스 키가 구조적으로 안내 글에 못 들어가게.
 *   계정 아이디는 서버 액션이 비밀 칸을 읽어 accountIdOf 로 자른 값만 넘겨받음.
 * ★ 우리는 고객에게 직접 보내지 않음(문자·알림톡·메일·봇 1:1 없음 — 3단계, 사용자 결정 뒤 따로).
 */
import { parseAccountValue } from './accountValue';
import { addDaysYmd, contractRenewal } from './renewal';
import type { LicenseType, RenewalNotice, RenewalNoticeSeat } from './types';

/** 며칠 안이면 빨강(지난 것 포함) */
export const NOTICE_URGENT_DAYS = 7;
/** 며칠 전부터 목록에 올림 — renewal.ts due30 과 같은 30일(그 함수가 30을 쓰므로 바꾸려면 둘 다) */
export const NOTICE_LEAD_DAYS = 30;

export type NoticeSeatIn = {
  id: string;
  userName: string;
  status: string;
  renewsOn: string | null;
  endsOn: string | null;
};

export type NoticeContractIn = {
  id: string;
  clientKey: string;
  clientName: string;
  product: string;
  licenseType: LicenseType;
  term: '' | 'monthly' | 'yearly';
  status: string;
  renewsOn: string | null;
  endsOn: string | null;
  quantity: number | null;
  seats: NoticeSeatIn[];
};

export type NoticeContact = {
  ourName: string;
  ourPhone: string;
  workName: string;
  workPhone: string;
};

const LIVE = new Set(['사용중', '미배정']);

function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

/**
 * 상품 하나 → 알릴 것이면 RenewalNotice(계정 아이디·연락처는 빈 채 — 서버가 채움), 아니면 null.
 * 빠지는 것: 상품 해지·만료 · 영구·무료 · 날짜 없음 · 30일 넘게 남음. 지난 것은 남김('날짜 지남').
 */
export function noticeOf(c: NoticeContractIn, today: string, contact: NoticeContact): RenewalNotice | null {
  if (c.licenseType === 'perpetual' || c.licenseType === 'free') return null;
  const r = contractRenewal(
    { term: c.term, status: c.status, renewsOn: c.renewsOn, endsOn: c.endsOn, seats: c.seats.map((s) => ({ renewsOn: s.renewsOn, endsOn: s.endsOn, status: s.status })) },
    today,
  );
  if (!r.next || (r.state !== 'expired' && r.state !== 'due30')) return null;
  const due = r.next;
  const yearly = c.term !== 'monthly';
  const contractHit = c.endsOn === due || (yearly && c.renewsOn === due);
  const live = c.seats.filter((s) => LIVE.has(s.status));
  // 상품 날짜가 그날이면 살아 있는 좌석 전부, 아니면 그날 날짜가 적힌 좌석만
  const hitSeats = contractHit ? live : live.filter((s) => s.endsOn === due || (yearly && s.renewsOn === due));
  const fromEnd = c.endsOn === due || hitSeats.some((s) => s.endsOn === due);
  const fromRenew = (yearly && c.renewsOn === due) || hitSeats.some((s) => yearly && s.renewsOn === due);
  const daysLeft = daysBetween(today, due);
  const seats: RenewalNoticeSeat[] = hitSeats.map((s) => ({ seatId: s.id, userName: s.userName, accountId: '', status: s.status }));
  const ours = contact.ourName.trim() || contact.ourPhone.trim();
  const work = contact.workName.trim() || contact.workPhone.trim();
  return {
    contractId: c.id,
    clientKey: c.clientKey,
    clientName: c.clientName,
    product: c.product,
    due,
    dueKind: fromEnd && !fromRenew ? 'end' : 'renew',
    state: r.state,
    daysLeft,
    urgent: daysLeft <= NOTICE_URGENT_DAYS,
    seats,
    quantity: c.quantity,
    contactFrom: ours ? 'ours' : work ? 'work' : 'none',
    contactName: ours ? contact.ourName.trim() : contact.workName.trim(),
    contactPhone: ours ? contact.ourPhone.trim() : contact.workPhone.trim(),
    workContactName: contact.workName.trim(),
    workContactPhone: contact.workPhone.trim(),
  };
}

/** 여러 상품 → 알릴 목록(급한 차례: 날짜 이른 것 먼저, 같으면 거래처 이름) */
export function buildRenewalNotices(
  list: { contract: NoticeContractIn; contact: NoticeContact }[],
  today: string,
): RenewalNotice[] {
  const out: RenewalNotice[] = [];
  for (const { contract, contact } of list) {
    const n = noticeOf(contract, today, contact);
    if (n) out.push(n);
  }
  return out.sort((a, b) => a.due.localeCompare(b.due) || a.clientName.localeCompare(b.clientName, 'ko') || a.product.localeCompare(b.product, 'ko'));
}

/** 목록 응답용 숫자 — 연락처·이름 없이(목록에 싣는 값) */
export function countRenewalNotices(notices: Pick<RenewalNotice, 'urgent'>[]): { total: number; urgent: number } {
  return { total: notices.length, urgent: notices.filter((n) => n.urgent).length };
}

export const NO_CONTACT: NoticeContact = { ourName: '', ourPhone: '', workName: '', workPhone: '' };

/** 마지막 날 — 30일 안 판정과 같은 경계(테스트·화면 안내용) */
export const noticeHorizon = (today: string): string => addDaysYmd(today, NOTICE_LEAD_DAYS);

/**
 * 비밀 칸 '계정'(account) 글자에서 **아이디만**. 비번이 나갈 위험이 있으면 '' 로.
 *  - 2026-12-31 부터 화면이 `아이디: …` 줄로 나눠 저장 → 그 줄 값(공백 없음·100자 이하일 때만) — accountValue.ts
 *  - 구분자('/' 또는 '|' 또는 줄바꿈)가 있으면 그 앞 덩어리(공백 없음·100자 이하일 때만)
 *  - 구분자가 없으면 글 전체가 메일 꼴(공백 없음, @ 있음)일 때만
 *  - 그 밖(비번만 적혔을 수 있음)은 ''
 */
export function accountIdOf(value: string | null | undefined): string {
  const s = String(value ?? '').trim();
  if (!s) return '';
  const parsed = parseAccountValue(value);
  if (parsed.kind === 'parts') {
    // ★ 고객에게 복사해 보내는 글에 실림 — 아이디가 영문·숫자·메일 글자뿐이고, 메일 꼴이거나 비밀번호 줄이
    //   따로 있을 때만("아이디: abc1234"처럼 비밀번호가 붙었을 수 있는 글은 '')
    const id = parsed.parts.id.trim();
    if (!id || id.length > 100 || !/^[A-Za-z0-9._%+@-]+$/.test(id)) return '';
    return /^[^@]+@[^@]+\.[^@]+$/.test(id) || parsed.parts.pw !== '' ? id : '';
  }
  const m = /^(.*?)\s*(?:\/|\||\r?\n)/.exec(s);
  const head = (m ? m[1] : s).trim().replace(/^(?:id|아이디|계정)\s*[:：]\s*/i, '');
  if (!head || head.length > 100 || /\s/.test(head)) return '';
  if (m) return head;
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(head) ? head : '';
}

export type NoticeTextOptions = {
  /** 쓰는 사람 이름·계정 아이디를 글에 넣을지(기본 켬) */
  withNames: boolean;
  /** 맨 끝 문의 줄 — 담당자가 화면에서 적은 글(브라우저 기억). 비면 "문의: 퍼스트전산 IT팀" */
  contactLine: string;
};

/**
 * 안내 글 — 담당자가 복사해 자기 카톡·문자로 보냄. 비번·키는 받지도 않으므로 못 들어감.
 * 예)
 *   [퍼스트전산] OO상사 담당자님, 사용 중이신 M365 비즈니스 3개가 2027-01-15에 갱신됩니다.
 *   계속 쓰실지, 쓰시는 분이 바뀌었는지 알려 주세요.
 *   - 홍길동(hong@…) · 김OO · (미배정 1)
 *   문의: 퍼스트전산 IT팀
 */
export function renewalNoticeText(n: RenewalNotice, opts: NoticeTextOptions): string {
  const count = n.seats.length || n.quantity || 0;
  const what = count > 0 ? `${n.product} ${count}개가` : `${n.product}가`;
  const verb = n.dueKind === 'end' ? '만료됩니다' : '갱신됩니다';
  const tense = n.daysLeft < 0 ? (n.dueKind === 'end' ? '만료되었습니다' : '갱신일이 지났습니다') : verb;
  const lines = [
    `[퍼스트전산] ${n.clientName} 담당자님, 사용 중이신 ${what} ${n.due}에 ${tense}.`,
    n.dueKind === 'end' ? '계속 쓰실지 알려 주시면 연장을 도와 드릴게요.' : '계속 쓰실지, 쓰시는 분이 바뀌었는지 알려 주세요.',
  ];
  if (opts.withNames && n.seats.length) {
    const named = n.seats.filter((s) => s.status !== '미배정' && (s.userName || s.accountId));
    const unassigned = n.seats.length - named.length;
    const parts = named.map((s) => (s.userName && s.accountId ? `${s.userName}(${s.accountId})` : s.userName || s.accountId));
    if (unassigned > 0) parts.push(`(미배정 ${unassigned})`);
    if (parts.length) lines.push(`- ${parts.join(' · ')}`);
  }
  lines.push(opts.contactLine.trim() || '문의: 퍼스트전산 IT팀');
  return lines.join('\n');
}
