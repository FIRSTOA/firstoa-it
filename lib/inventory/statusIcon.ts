/**
 * IT 재고 리스트 상태 칸 아이콘 — 2026-12-18 사용자 요청
 * "상품화완료는 파란 상, 실제고체크는 체크표시만, 상품화준비중은 노란 오,
 *  이렇게만 표시하고 위에 설명적어주고 해당 아이콘에 마우스대면 설명보이게 해줘"
 *
 * - 여기 없는 상태(임대중·수리중·판매·폐기·기타·미정)는 예전처럼 글자 배지 그대로입니다.
 *   재고 리스트 기본 거르기가 내부재고(INVENTORY_DEFAULT_FILTERS)라 평소엔 '상'·'오' 둘만
 *   보이고, 거르기를 풀었을 때 임대중 같은 건 글자로 보이는 편이 덜 헷갈립니다.
 * - 상태 글자는 시트 위치에서 계산한 값(lib/inventory/status.ts parseLocationStatus_)이라
 *   여기 열쇠를 고치려면 그쪽 글자와 같은지 먼저 볼 것.
 * - import 0 — 순수. Node 로 바로 시험할 수 있습니다.
 */

export type StatusIconTone = 'blue' | 'amber' | 'green';

export type StatusIcon = {
  /** 아이콘 안에 넣는 한 글자 */
  mark: string;
  /** 색 — components/inventory/statusIcon.css 의 .sti-<tone> */
  tone: StatusIconTone;
  /** 마우스를 올렸을 때 보이는 글(= 스크린리더가 읽는 글) */
  label: string;
};

const ICONS: Record<string, StatusIcon> = {
  상품화완료: { mark: '상', tone: 'blue', label: '상품화완료 — 바로 나갈 수 있는 재고' },
  상품화준비중: { mark: '오', tone: 'amber', label: '상품화준비중 — 아직 준비가 남은 기기' },
};

/** 아이콘으로 보여 줄 상태면 그 아이콘, 아니면 null(= 글자 배지 그대로) */
export function statusIconOf(status: string): StatusIcon | null {
  return ICONS[status] ?? null;
}

/** 실재고 확인 표시 — 상태가 아니라 덧붙는 표시라 따로 둡니다 */
export const STOCKTAKE_ICON: StatusIcon = { mark: '✓', tone: 'green', label: '실재고 확인함' };

/** 표 위 설명 줄에 보여 줄 차례 */
export const STATUS_ICON_LEGEND: StatusIcon[] = [
  ICONS.상품화완료,
  ICONS.상품화준비중,
  STOCKTAKE_ICON,
];
