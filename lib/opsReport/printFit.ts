/**
 * IT 운영 보고서 인쇄 — 본문(남색 머리 ~ 회사 띠)을 A4 세로 한 장에 맞추는 계산(2026-12-22). 순수 모듈(DOM 없음 — 재는 일은 components/opsReport/OpsPrintFit.tsx).
 *
 * 순서
 * ① 배율은 그대로(종이 폭 × 배율 = A4 본문 폭 190mm) 두고 간격만 단계적으로 줄임: 0(지금 인쇄 모양) → 1 → 2 → 3(가장 촘촘). 글자 크기는 안 바뀜.
 * ② 3단계에서도 넘치면 배율을 줄임 — 단 OPS_FIT_ZMIN 아래로는 안 줄임(가독성 하한). 줄일 때는 종이 폭을 넓혀(폭 × 배율 = 본문 폭) 좌우가 비지 않게.
 * ③ 최소 배율에서도 넘치면 줄여 봐야 소용없으므로 0단계·기본 배율(예전 인쇄 모양)로 되돌림 — 넘친 상자는 다음 장으로 이어짐(잘리거나 겹치지 않음).
 *    최소 배율에서 넘친 길이(mm)를 돌려줘 화면에 원인을 알림.
 *
 * 부록(가로 종이)은 이 계산을 쓰지 않음 — 건수만큼 여러 장.
 */

/** 1mm = 3.78px(CSS 96dpi) */
export const OPS_PRINT_MM = 96 / 25.4;
/** A4 세로 본문 칸(여백 10mm — opsReport.css @page opr): 190mm × 277mm */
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
/** 간격 단계 수(0 ~ 3 — opsReport.css 의 .opr-pr[data-fit]) */
export const OPS_FIT_TIERS = 4;
/** 반올림·글꼴 차이 여유(px) — 딱 맞게 재면 한 줄이 다음 장으로 넘어가 빈 장처럼 보일 수 있음 */
const SAFE = 4;

export type OpsPrintFit = {
  /** 간격 단계 0 ~ 3 */
  tier: number;
  /** 인쇄 배율 */
  z: number;
  /** 종이 폭(px, 배율 적용 전) — z × width = 본문 폭 */
  width: number;
  /** 최소 배율·가장 촘촘한 간격에서도 넘치는 길이(mm, 0 = 한 장에 들어감) — 넘치면 tier 0 · 기본 배율 */
  over: number;
};

/**
 * measure(tier, width) = 그 간격 단계·종이 폭에서 잰 본문 높이(px, 배율 적용 전 — 종이 위 끝 ~ 회사 띠 아래 끝).
 * 같은 단계면 종이가 넓을수록 줄이 덜 꺾여 높이가 같거나 낮아진다고 봄.
 */
export function planPrintFit(measure: (tier: number, width: number) => number): OpsPrintFit {
  const room = OPS_PRINT_H - SAFE;
  const tall = (tier: number, z: number): number => measure(tier, OPS_PRINT_W / z) * z;
  for (let tier = 0; tier < OPS_FIT_TIERS; tier++) {
    if (tall(tier, OPS_FIT_Z0) <= room) return { tier, z: OPS_FIT_Z0, width: OPS_PAPER_W, over: 0 };
  }
  const tier = OPS_FIT_TIERS - 1;
  const least = tall(tier, OPS_FIT_ZMIN);
  if (least > room) return { tier: 0, z: OPS_FIT_Z0, width: OPS_PAPER_W, over: Math.ceil((least - room) / OPS_PRINT_MM) };
  // 들어가는 가장 큰 배율 — 반씩 좁혀 찾음(0.001 단위 내림)
  let fits = OPS_FIT_ZMIN;
  let too = OPS_FIT_Z0;
  for (let i = 0; i < 14 && too - fits > 0.001; i++) {
    const mid = (fits + too) / 2;
    if (tall(tier, mid) <= room) fits = mid;
    else too = mid;
  }
  const z = Math.max(OPS_FIT_ZMIN, Math.floor(fits * 1000) / 1000);
  return { tier, z, width: OPS_PRINT_W / z, over: 0 };
}
