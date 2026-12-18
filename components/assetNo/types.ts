/**
 * 자산기번 발번 화면(components/assetNo) — 화면이 받는 값·부르는 콜백의 모양.
 * 서버·액션은 개발실이 따로 만듭니다 — page 가 이 모양에 맞춰 이어 붙입니다(화면은 서버 액션을 직접 부르지 않음).
 * 계산(다음 번호·남은 개수·토막 나누기·겹침)은 lib/assetNo/ranges.ts 만 부릅니다(사본 금지).
 */
import type { AssetNoPiece } from '@/lib/assetNo/ranges';

/** 번호 줄 하나(it_asset_no_series 한 줄) */
export type AssetNoSeriesRow = {
  id: string;
  /** 사람이 말하는 "1번" — 화면 차례가 아니라 저장된 값(D4) */
  slotNo: number;
  prefix: string;
  digits: number;
  rangeStart: number;
  rangeEnd: number;
  blocks: AssetNoPiece[];
  lastNo: number | null;
  label: string;
  ownerTeam: string;
  allowApi: boolean;
  active: boolean;
  /** 동시 수정 검사 — 줄을 고칠 때 그대로 돌려보냄 */
  rev: number;
  updatedBy: string;
  /** 이 줄에서 앱으로 한 번이라도 뽑은 적이 있나(없을 때만 마지막 번호 내리기 허용 — D14). 서버가 계산해서 줌 */
  everIssued: boolean;
};

/** 카톡 상태 — 서버가 줌. none = 아직 보낸 적 없음(꺼져 있어서 안 보낸 경우 포함) */
export type AssetNoKakaoState = 'none' | 'sent' | 'failed' | 'uncertain' | 'confirmed';

/** 뽑은 기록 하나(it_asset_no_issues 한 줄) — kind 'adjust' 는 마지막 번호를 고친 기록 */
export type AssetNoIssueRow = {
  id: string;
  seriesId: string;
  slotNo: number;
  prefix: string;
  digits: number;
  kind: 'issue' | 'adjust';
  state: 'issuing' | 'done' | 'failed';
  pieces: AssetNoPiece[];
  count: number;
  byName: string;
  purpose: string;
  /** 'web' | 'api' */
  source: string;
  /** 창구로 들어왔을 때 그쪽이 적은 부서 이름 */
  sourceTeam: string;
  /** ISO 시각 */
  createdAt: string;
  kakao: AssetNoKakaoState;
  /** kind 'adjust' 일 때만 — 옛 값 → 새 값 + 이유 */
  adjust?: { from: number | null; to: number | null; reason: string };
};

// ───────── 콜백 입력·결과 ─────────

export type AssetNoFail = {
  ok: false;
  /** 'short'·'pieces'·'conflict'·'overlap'·'inactive'·'no_table' … — 화면은 message 를 그대로 보여 주고, conflict 일 때만 다시 읽기 단추를 더함 */
  code?: string;
  message: string;
  /** 모자랄 때 남은 개수 */
  remaining?: number;
};

export type AssetNoIssueInput = {
  seriesId: string;
  slotNo: number;
  count: number;
  by: string;
  purpose: string;
  /** 같은 요청 두 번 막기 열쇠 — 확인 창을 열 때 한 번 만들어 그 창 안에서는 그대로(더블클릭이 두 번 안 나가게) */
  requestId: string;
};
export type AssetNoIssueResult = { ok: true; issue: AssetNoIssueRow; series: AssetNoSeriesRow } | AssetNoFail;

export type AssetNoSeriesInput = {
  /** 있으면 고치기, 없으면 새 줄 */
  id?: string;
  rev?: number;
  slotNo: number;
  prefix: string;
  digits: number;
  rangeStart: number;
  rangeEnd: number;
  blocks: AssetNoPiece[];
  /** 새 줄에서만 의미(고칠 때는 `✎ 마지막 번호 고치기` 로만 바꿈) */
  lastNo: number | null;
  label: string;
  ownerTeam: string;
  allowApi: boolean;
  active: boolean;
  by: string;
};
export type AssetNoSaveResult = { ok: true; series: AssetNoSeriesRow } | AssetNoFail;

export type AssetNoAdjustInput = {
  seriesId: string;
  rev: number;
  /** null = "아직 하나도 안 뽑음" 으로 */
  newLastNo: number | null;
  reason: string;
  by: string;
};
export type AssetNoAdjustResult = { ok: true; series: AssetNoSeriesRow; issue?: AssetNoIssueRow } | AssetNoFail;

export type AssetNoKakaoResult = { ok: true; issue: AssetNoIssueRow } | AssetNoFail;

export type AssetNoPageProps = {
  series: AssetNoSeriesRow[];
  issues: AssetNoIssueRow[];
  /** 처음 읽는 중 */
  loading?: boolean;
  /** 읽기 실패 한 줄(있으면 빨간 띠) */
  loadError?: string;
  /** SQL 66번 전 */
  noTable?: boolean;
  /** 카톡 자동 보내기 스위치(config ASSET_NO_KAKAO_ENABLED) */
  kakaoEnabled: boolean;
  /** 🔄 가 도는 중 */
  reloading?: boolean;
  /** 🔄 — 폴링 없음, 이 단추만 */
  onReload: () => void;
  onIssue: (input: AssetNoIssueInput) => Promise<AssetNoIssueResult>;
  onSaveSeries: (input: AssetNoSeriesInput) => Promise<AssetNoSaveResult>;
  onAdjust: (input: AssetNoAdjustInput) => Promise<AssetNoAdjustResult>;
  onResendKakao: (issueId: string) => Promise<AssetNoKakaoResult>;
  /** 모름 → 사람이 방을 보고 [확인함] */
  onConfirmKakao: (issueId: string, by: string) => Promise<AssetNoKakaoResult>;
};
