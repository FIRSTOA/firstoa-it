/**
 * 소프트웨어 좌석 ↔ WORK 임대 줄 비교 — import 는 타입뿐인 순수 함수(화면·서버·홈 카드가 같은 함수).
 * 설계: docs/tasks/2026-12-22-sw-contract-seats.md §2-2 (사용자 답 2026-12-22 "추천대로" — Q1 = WORK 줄 하나 = 라이선스 하나).
 *
 * - 결과는 계산값 — 어디에도 저장하지 않음.
 * - "살아 있는 좌석" = 상태 사용중·미배정. 회수·해지·만료 좌석은 경고를 안 냄(closed).
 * - WORK 를 못 읽었으면(compared=false) 꼬리표는 전부 unknown, 숫자는 0 — "못 읽음"을 "모자람 0"으로 보이지 않게
 *   화면은 summary.compared 를 먼저 볼 것.
 * - 사본(it_rental_list)으로 읽었을 때도 비교는 함(줄 번호 sheet_row = WORK assets.id 가 같음) — 잇기만 막음(서버).
 */
import type { LicenseType, LineSeatInfo, LineSeatTag, SeatLinkSummary, SeatLinkTag, SwSeatLink, WorksLine } from './types';

/**
 * WORK 줄 하나 = 좌석 하나로 볼지(사용자 답 Q1 "줄 3개" 가정). false 면 "모자람·한 줄에 둘 이상" 경고를 끄고 숫자만.
 * 1단계 배포 뒤 실제 거래처를 보고 WORK 가 줄 하나에 수량을 적는다고 확인되면 false 한 줄.
 */
export const SEAT_LINK_ONE_PER_LINE = true;

/** 살아 있는 좌석 상태 — renewal.ts 의 DONE_SEAT(해지·만료·회수)와 짝 */
export const LIVE_SEAT_STATUSES: readonly string[] = ['사용중', '미배정'];
export const isLiveSeat = (status: string): boolean => LIVE_SEAT_STATUSES.includes(status);

/** WORK 임대중 줄인가 — clients.ts isActiveLine 과 같은 판정(임대종료가 아니면 임대중) */
export const isActiveWorkLine = (l: { status: string }): boolean => l.status !== '임대종료';

export type LinkLineIn = Pick<WorksLine, 'assetId' | 'seq' | 'status' | 'endDate'>;

export type LinkSeatIn = {
  id: string;
  contractId: string;
  product: string;
  licenseType: LicenseType;
  userName: string;
  status: string;
  worksAssetId: number | null;
  worksSeq: string;
};

/** 다른 거래처의 WORK 소프트웨어 줄(좌석이 엉뚱한 거래처 줄을 가리키는지) — 없으면 null */
export type ElsewhereLine = { vendorName: string; seq: string; status: string; endDate: string };

export type SeatLinkInput = {
  /** 이 거래처의 WORK 소프트웨어 줄 */
  lines: LinkLineIn[];
  /** 이 거래처의 모든 좌석(모든 상품) */
  seats: LinkSeatIn[];
  /** WORK assets.id → 다른 거래처 줄. 이 거래처 줄이면 부르지 않음 */
  elsewhere: (assetId: number) => ElsewhereLine | null;
  /** WORK(또는 사본)를 읽었나 */
  compared: boolean;
};

export type SeatLinkResult = {
  bySeat: Map<string, SwSeatLink>;
  /** 열쇠 = WORK assets.id */
  byLine: Map<number, LineSeatInfo>;
  summary: SeatLinkSummary;
};

const emptySummary = (compared: boolean): SeatLinkSummary => ({
  compared,
  workActive: 0,
  workEnded: 0,
  seatsLive: 0,
  linked: 0,
  shortage: 0,
  workEndedInUse: 0,
  shared: 0,
  otherClient: 0,
  lineGone: 0,
  notLinked: 0,
  sale: 0,
});

/** 거래처 한 곳의 좌석 × WORK 소프트웨어 줄 비교 */
export function compareSeatsToWork(input: SeatLinkInput): SeatLinkResult {
  const { lines, seats, compared } = input;
  const summary = emptySummary(compared);
  const bySeat = new Map<string, SwSeatLink>();
  const byLine = new Map<number, LineSeatInfo>();

  const lineById = new Map<number, LinkLineIn>();
  for (const l of lines) lineById.set(l.assetId, l);

  // 줄마다 붙은 좌석(모든 상태 — 표의 '좌석' 칸에 이름을 보여 주려고)
  const seatsOnLine = new Map<number, LinkSeatIn[]>();
  for (const s of seats) {
    if (s.worksAssetId == null || !lineById.has(s.worksAssetId)) continue;
    const list = seatsOnLine.get(s.worksAssetId);
    if (list) list.push(s);
    else seatsOnLine.set(s.worksAssetId, [s]);
  }

  // ── 줄 쪽 ──
  for (const l of lines) {
    const on = seatsOnLine.get(l.assetId) ?? [];
    const live = on.filter((s) => isLiveSeat(s.status));
    const active = isActiveWorkLine(l);
    let tag: LineSeatTag;
    if (!compared) tag = 'unknown';
    else if (active) {
      if (live.length === 0) tag = 'no_seat';
      else if (live.length > 1 && SEAT_LINK_ONE_PER_LINE) tag = 'multi';
      else tag = 'linked';
    } else tag = live.length > 0 ? 'ended_in_use' : 'ended';
    byLine.set(l.assetId, {
      tag,
      seats: on.map((s) => ({ seatId: s.id, contractId: s.contractId, product: s.product, userName: s.userName, status: s.status })),
    });
    if (!compared) continue;
    if (active) summary.workActive += 1;
    else summary.workEnded += 1;
    if (tag === 'no_seat' && SEAT_LINK_ONE_PER_LINE) summary.shortage += 1;
    if (tag === 'multi') summary.shared += 1;
  }

  // ── 좌석 쪽 ──
  for (const s of seats) {
    const live = isLiveSeat(s.status);
    const own = s.worksAssetId != null ? lineById.get(s.worksAssetId) ?? null : null;
    const other = s.worksAssetId != null && !own ? input.elsewhere(s.worksAssetId) : null;
    const link: SwSeatLink = {
      tag: 'unknown',
      seq: own?.seq || other?.seq || s.worksSeq,
      status: own?.status ?? other?.status ?? '',
      endDate: own?.endDate ?? other?.endDate ?? '',
      otherVendor: '',
    };
    if (!compared) {
      bySeat.set(s.id, link);
      continue;
    }
    if (live) summary.seatsLive += 1;
    if (!live) link.tag = 'closed';
    else if (s.worksAssetId == null) {
      link.tag = s.licenseType === 'perpetual' || s.licenseType === 'free' ? 'sale' : 'not_linked';
    } else if (own) {
      if (!isActiveWorkLine(own)) link.tag = 'work_ended';
      else if (SEAT_LINK_ONE_PER_LINE && byLine.get(own.assetId)?.tag === 'multi') link.tag = 'shared';
      else link.tag = 'linked';
    } else if (other) {
      link.tag = 'other_client';
      link.otherVendor = other.vendorName;
    } else link.tag = 'line_gone';

    switch (link.tag) {
      case 'linked':
        summary.linked += 1;
        break;
      case 'shared':
        summary.linked += 1; // 이어지긴 했음 — 줄 쪽 shared 로 따로 셈
        break;
      case 'work_ended':
        summary.workEndedInUse += 1;
        break;
      case 'other_client':
        summary.otherClient += 1;
        break;
      case 'line_gone':
        summary.lineGone += 1;
        break;
      case 'not_linked':
        summary.notLinked += 1;
        break;
      case 'sale':
        summary.sale += 1;
        break;
      default:
        break;
    }
    bySeat.set(s.id, link);
  }

  return { bySeat, byLine, summary };
}

/** 꼬리표 → 화면 글자·색(배지 class 는 기존 badge-* 를 씀) */
export const SEAT_LINK_LABEL: Record<SeatLinkTag, { label: string; tone: 'good' | 'warn' | 'bad' | 'muted' }> = {
  linked: { label: '이어짐', tone: 'good' },
  work_ended: { label: 'WORK 는 끝남 — 계정 회수했나요?', tone: 'bad' },
  shared: { label: '한 줄에 좌석 둘 이상', tone: 'warn' },
  other_client: { label: '다른 거래처 줄', tone: 'bad' },
  line_gone: { label: 'WORK 에서 줄이 사라짐', tone: 'warn' },
  sale: { label: '판매(WORK 없음)', tone: 'muted' },
  not_linked: { label: 'WORK 줄 안 이음', tone: 'muted' },
  closed: { label: '', tone: 'muted' },
  unknown: { label: 'WORK 못 읽음', tone: 'muted' },
};

export const LINE_SEAT_LABEL: Record<LineSeatTag, { label: string; tone: 'good' | 'warn' | 'bad' | 'muted' }> = {
  linked: { label: '이어짐', tone: 'good' },
  no_seat: { label: '좌석 없음', tone: 'warn' },
  multi: { label: '좌석 둘 이상', tone: 'warn' },
  ended: { label: '끝남', tone: 'muted' },
  ended_in_use: { label: '끝났는데 사용중 좌석', tone: 'bad' },
  unknown: { label: '못 읽음', tone: 'muted' },
};

/**
 * 좌석 [수정] 창의 "WORK 줄 고르기" 목록 차례 — 순수.
 * ① 지금 이 좌석이 가리키는 줄 ② 살아 있는 좌석이 없는 임대중 줄(그중 좌석 PC 자산번호 = WORK 자산번호면 맨 위)
 * ③ 그 밖 임대중 줄 ④ 임대종료 줄 — 같은 묶음 안에선 순번 숫자 차례.
 * 자동으로 잇지 않음(정렬만 — 설계 §2-3).
 */
export function sortLinePicker<L extends LinkLineIn & { assetCode: string }>(
  lines: L[],
  lineSeats: Record<string, LineSeatInfo> | Map<number, LineSeatInfo>,
  seat: { id: string; worksAssetId: number | null; pcAssetCode: string },
): L[] {
  const infoOf = (id: number): LineSeatInfo | undefined =>
    lineSeats instanceof Map ? lineSeats.get(id) : lineSeats[String(id)];
  const pc = seat.pcAssetCode.replace(/\s+/g, '').toUpperCase();
  const rank = (l: L): number => {
    if (seat.worksAssetId === l.assetId) return 0;
    const liveOthers = (infoOf(l.assetId)?.seats ?? []).filter((s) => s.seatId !== seat.id && isLiveSeat(s.status)).length;
    const active = isActiveWorkLine(l);
    if (active && liveOthers === 0) return pc && l.assetCode.replace(/\s+/g, '').toUpperCase() === pc ? 1 : 2;
    if (active) return 3;
    return 4;
  };
  const seqNum = (s: string): number => {
    const n = Number(s.replace(/[^\d]/g, ''));
    return Number.isFinite(n) && s.trim() ? n : Number.MAX_SAFE_INTEGER;
  };
  return [...lines].sort((a, b) => rank(a) - rank(b) || seqNum(a.seq) - seqNum(b.seq) || a.assetId - b.assetId);
}
