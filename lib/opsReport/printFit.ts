/**
 * IT 운영 보고서 인쇄 — 본문(남색 머리 ~ 회사 띠)을 A4 세로 한 장에 맞추는 계산(2026-12-22). 순수 모듈(DOM 없음 — 재는 일은 components/opsReport/OpsPrintFit.tsx).
 *
 * 순서
 * ① 배율은 그대로(종이 폭 × 배율 = A4 본문 폭 190mm) 두고 간격만 줄임: 0(예전 인쇄 간격) ~ 3(가장 촘촘) 사이에서 **한 장에 들어가는 가장 넉넉한 간격**(비율로 이어짐 → 한 장을 꽉 채움).
 *    글자 크기는 안 바뀜.
 * ② 3단계에서도 넘치면 배율을 줄임 — 단 OPS_FIT_ZMIN 아래로는 안 줄임(가독성 하한). 줄일 때는 종이 폭을 넓혀(폭 × 배율 = 본문 폭) 좌우가 비지 않게.
 * ③ 최소 배율에서도 넘치면 줄여 봐야 소용없으므로 0단계·기본 배율(예전 인쇄 모양)로 되돌림 — 넘친 상자는 다음 장으로 이어짐(잘리거나 겹치지 않음).
 *    최소 배율에서 넘친 길이(mm)를 돌려줘 화면에 원인을 알림.
 *
 * 여기 길이는 모두 "인쇄 배율 100%·A4 본문 190mm" 기준. 인쇄 창의 배율·여백을 바꿔도 종이가 인쇄 칸 폭에 맞춰 같이 커지고 작아지므로(opsReport.css 100cqw) 그대로 맞음.
 * 부록(가로 종이)은 이 계산을 쓰지 않음 — 건수만큼 여러 장.
 */

/** 1mm = 3.78px(CSS 96dpi) */
export const OPS_PRINT_MM = 96 / 25.4;
/** A4 세로 본문 칸(여백 10mm): 190mm × 277mm */
export const OPS_PRINT_W = 190 * OPS_PRINT_MM;
export const OPS_PRINT_H = 277 * OPS_PRINT_MM;
/** 화면 종이 폭(px) */
export const OPS_PAPER_W = 794;
/** 기본 배율 — 화면 종이 794px 가 본문 폭 190mm 를 꼭 채움(≈ 0.904) */
export const OPS_FIT_Z0 = OPS_PRINT_W / OPS_PAPER_W;
/**
 * 최소 배율 — 본문 글자 13px → 약 8pt, 표 글자 12px → 약 7.4pt, 가장 작은 안내 글 11px → 약 6.8pt.
 * 이보다 더 줄이면 인쇄물에서 표·안내 글을 읽기 어려워서 여기서 멈춤(기본 배율 대비 약 91%).
 */
export const OPS_FIT_ZMIN = 0.82;

/**
 * 간격 표 — 0단계(예전 인쇄 간격, opsReport.css 의 .opr-pr 기본값과 같아야 함) ~ 3단계(가장 촘촘). 값은 px(단위 없는 줄 간격 lh·tl·hl·bnl 은 배수).
 * 뜻: g 상자 사이 · bt 본문 위 · hy 머리 위아래 · imin/ip 고객사 줄 · cmin/cp 운영 결론 · kmin/kp/vh 카드 · row/cell/th/pill 7대 영역 표 · sh 소제목 아래 ·
 * pp 운영 성과 · pb 운영 성과·자산 변동 숫자 높이 · np/nh/nmin 관리 필요사항·조치 계획(운영 성과·관리 필요사항·조치 계획은 2026-12-24 본문에서 뺌 — 값은 남겨 둠, 그 상자가 없으면 안 쓰임) · bp/bh/hint/hl 상자 · lab/inbox/sum/sp 절감 산정 · li 개선 제안 · bn/bnl 회사 띠 · lh 결론·항목 줄 간격 · tl 제목 줄 간격.
 * 단계가 커질수록 모든 값이 같거나 작아짐(높이가 단계에 따라 늘지 않게 — 찾기가 이것을 믿음).
 */
const STEPS = [
  {
    g: 16,
    bt: 18,
    hy: 22,
    imin: 40,
    ip: 8,
    cmin: 106,
    cp: 14,
    kmin: 75,
    kp: 11,
    vh: 30,
    row: 47,
    cell: 6,
    th: 7,
    sh: 8,
    pp: 11,
    pb: 27,
    np: 12,
    nh: 7,
    nmin: 61,
    bp: 13,
    bh: 8,
    hint: 9,
    lab: 6,
    inbox: 33,
    sum: 10,
    sp: 8,
    li: 11,
    bn: 14,
    lh: 1.65,
    tl: 1.4,
    pill: 19,
    hl: 1.6,
    bnl: 1.55,
  },
  {
    g: 12,
    bt: 14,
    hy: 18,
    imin: 36,
    ip: 6,
    cmin: 84,
    cp: 12,
    kmin: 66,
    kp: 9,
    vh: 30,
    row: 38,
    cell: 5,
    th: 6,
    sh: 7,
    pp: 9,
    pb: 27,
    np: 10,
    nh: 6,
    nmin: 50,
    bp: 11,
    bh: 7,
    hint: 7,
    lab: 5,
    inbox: 31,
    sum: 8,
    sp: 7,
    li: 9,
    bn: 12,
    lh: 1.6,
    tl: 1.4,
    pill: 19,
    hl: 1.6,
    bnl: 1.55,
  },
  {
    g: 9,
    bt: 12,
    hy: 15,
    imin: 32,
    ip: 5,
    cmin: 66,
    cp: 10,
    kmin: 58,
    kp: 7,
    vh: 30,
    row: 32,
    cell: 4,
    th: 5,
    sh: 6,
    pp: 7,
    pb: 27,
    np: 9,
    nh: 5,
    nmin: 42,
    bp: 9,
    bh: 6,
    hint: 5,
    lab: 4,
    inbox: 29,
    sum: 6,
    sp: 6,
    li: 7,
    bn: 10,
    lh: 1.55,
    tl: 1.4,
    pill: 19,
    hl: 1.6,
    bnl: 1.55,
  },
  {
    g: 6,
    bt: 8,
    hy: 10,
    imin: 28,
    ip: 3,
    cmin: 0,
    cp: 7,
    kmin: 48,
    kp: 4,
    vh: 26,
    row: 25,
    cell: 2,
    th: 3,
    sh: 4,
    pp: 4,
    pb: 24,
    np: 6,
    nh: 4,
    nmin: 30,
    bp: 7,
    bh: 4,
    hint: 3,
    lab: 3,
    inbox: 25,
    sum: 4,
    sp: 4,
    li: 4,
    bn: 6,
    lh: 1.45,
    tl: 1.25,
    pill: 16,
    hl: 1.45,
    bnl: 1.4,
  },
] as const;
type StepKey = keyof (typeof STEPS)[number];
const UNITLESS: ReadonlySet<StepKey> = new Set<StepKey>(['lh', 'tl', 'hl', 'bnl']);
/** 간격 단계 끝(0 ~ 이 값) */
export const OPS_FIT_TIGHTEST = STEPS.length - 1;
/** 반올림·글꼴 차이 여유(px) — 딱 맞게 재면 한 줄이 다음 장으로 넘어가 빈 장처럼 보일 수 있음 */
const SAFE = 4;

/** 간격 단계 tier(0 ~ 3, 소수 가능 — 두 단계 사이를 비율로) → CSS 변수(--g: '12.5px' …) */
export function fitVars(tier: number): Record<string, string> {
  const t = Math.min(OPS_FIT_TIGHTEST, Math.max(0, tier));
  const lo = Math.floor(t);
  const hi = Math.min(OPS_FIT_TIGHTEST, lo + 1);
  const r = t - lo;
  const out: Record<string, string> = {};
  for (const k of Object.keys(STEPS[0]) as StepKey[]) {
    const v = STEPS[lo][k] + (STEPS[hi][k] - STEPS[lo][k]) * r;
    out[`--${k}`] = UNITLESS.has(k) ? String(Math.round(v * 1000) / 1000) : `${Math.round(v * 100) / 100}px`;
  }
  return out;
}

export type OpsPrintFit = {
  /** 간격 단계 0 ~ 3(소수 가능) */
  tier: number;
  /** 인쇄 배율(100% 기준) */
  z: number;
  /** 종이 폭(px, 배율 적용 전) — z × width = 본문 폭 */
  width: number;
  /** 최소 배율·가장 촘촘한 간격에서도 넘치는 길이(mm, 0 = 한 장에 들어감) — 넘치면 tier 0 · 기본 배율 */
  over: number;
};

/**
 * measure(tier, width) = 그 간격 단계·종이 폭에서 잰 본문 높이(px, 배율 적용 전 — 종이 위 끝 ~ 회사 띠 아래 끝).
 * 간격 단계가 클수록, 같은 단계면 종이가 넓을수록 높이가 같거나 낮아진다고 봄.
 */
export function planPrintFit(measure: (tier: number, width: number) => number): OpsPrintFit {
  const room = OPS_PRINT_H - SAFE;
  const tall = (tier: number, z: number): number => measure(tier, OPS_PRINT_W / z) * z;
  if (tall(0, OPS_FIT_Z0) <= room) return { tier: 0, z: OPS_FIT_Z0, width: OPS_PAPER_W, over: 0 };
  const last = OPS_FIT_TIGHTEST;
  if (tall(last, OPS_FIT_Z0) <= room) {
    // 들어가는 가장 넉넉한 간격 — 반씩 좁혀 찾음(0.01 단위 올림)
    let too = 0;
    let fits = last;
    for (let i = 0; i < 12 && fits - too > 0.01; i++) {
      const mid = (too + fits) / 2;
      if (tall(mid, OPS_FIT_Z0) <= room) fits = mid;
      else too = mid;
    }
    return { tier: Math.min(last, Math.ceil(fits * 100) / 100), z: OPS_FIT_Z0, width: OPS_PAPER_W, over: 0 };
  }
  const least = tall(last, OPS_FIT_ZMIN);
  if (least > room) return { tier: 0, z: OPS_FIT_Z0, width: OPS_PAPER_W, over: Math.ceil((least - room) / OPS_PRINT_MM) };
  // 들어가는 가장 큰 배율 — 반씩 좁혀 찾음(0.001 단위 내림)
  let fits = OPS_FIT_ZMIN;
  let too = OPS_FIT_Z0;
  for (let i = 0; i < 14 && too - fits > 0.001; i++) {
    const mid = (fits + too) / 2;
    if (tall(last, mid) <= room) fits = mid;
    else too = mid;
  }
  const z = Math.max(OPS_FIT_ZMIN, Math.floor(fits * 1000) / 1000);
  return { tier: last, z, width: OPS_PRINT_W / z, over: 0 };
}
