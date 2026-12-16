/**
 * IT 운영 보고서(/ops-report) 공용 타입·상수 — 순수(화면도 import). import 없음.
 * 원본 데이터 = ITAS 접수·처리(it_itas_tickets·it_itas_work — **읽기만**) + works 임대리스트(관리 자산 수 — 읽기만).
 * 우리 표(SQL 순서표 49 — supabase/ops_report_schema.sql 블록 A):
 *   it_ops_reports      업체 하나 × 기간 하나 = 한 줄. auto = 자동 집계 사본(OpsAuto), manual = 담당자가 쓴 칸(OpsManual).
 *                       자동 집계를 다시 해도 manual 은 안 건드림(칸이 다름). 확정(final)은 자동 집계가 절대 안 덮음.
 *                       사람 수정 동시 확인은 rev(사람만 올림 — 자동 집계가 updated_at 을 바꿔도 가짜 충돌 없음).
 *   it_ops_report_runs  초안 만들기 한 번(사람 단추·매월 자동) = 한 줄 — 결과 숫자·실패 code. 한 번에 하나만(running 유일 색인).
 */

/** 기간 = 'YYYY-MM'(월간) 또는 'YYYY'(연간) */
export type OpsPeriod = string;

export type OpsReportStatus = 'draft' | 'reviewed' | 'final';
export const OPS_STATUS_LABEL: Record<OpsReportStatus, string> = { draft: '초안', reviewed: '검토 완료', final: '확정' };

/** 업체 식별 상태 — '' 확실 · no_name 업체명 없음 · unclear 이름이 너무 짧거나 '개인'·'미상' 같은 말 */
export type OpsCompanyFlag = '' | 'no_name' | 'unclear';
export const OPS_FLAG_LABEL: Record<Exclude<OpsCompanyFlag, ''>, string> = {
  no_name: '업체명 없음',
  unclear: '업체 확인 필요',
};

/** 접수 결과(지금 기준) — 진행 중 · 처리 완료 · 취소·중복 */
export type OpsOutcome = 'open' | 'done' | 'cancel';

/** IT 관리영역 7개(사용자 요청 순서) — 열쇠를 바꾸면 저장된 보고서의 영역 의견이 끊김 */
export const OPS_AREAS = [
  { key: 'pc', label: 'PC·노트북' },
  { key: 'network', label: '네트워크' },
  { key: 'nas', label: 'NAS·저장공간' },
  { key: 'backup', label: '백업·복구' },
  { key: 'account', label: '계정·권한' },
  { key: 'security', label: '보안·업데이트' },
  { key: 'asset', label: '자산·서비스 이력' },
] as const;
export type OpsAreaKey = (typeof OPS_AREAS)[number]['key'];
export const OPS_AREA_KEYS: readonly OpsAreaKey[] = OPS_AREAS.map((a) => a.key);

/**
 * 영역 상태(담당자가 고름 — 기본 '미확인'). **저장 값은 그대로** 두고 종이·고르기 글자만 OPS_AREA_STATUS_LABEL
 * (참고 이미지 2026-12-16: 양호·주의·조치필요·미점검). 고르기 순서 = OPS_AREA_STATUS_ORDER(이미지 범례 순).
 */
export const OPS_AREA_STATUSES = ['미확인', '정상', '주의', '조치 필요'] as const;
export type OpsAreaStatus = (typeof OPS_AREA_STATUSES)[number];
export const OPS_AREA_STATUS_LABEL: Record<OpsAreaStatus, string> = { 미확인: '미점검', 정상: '양호', 주의: '주의', '조치 필요': '조치필요' };
export const OPS_AREA_STATUS_ORDER: readonly OpsAreaStatus[] = ['정상', '주의', '조치 필요', '미확인'];

/** 목록 한 줄(업체 × 기간) */
export type OpsCompanyRow = {
  key: string;
  name: string;
  /** 같은 업체로 묶인 접수의 상호 글자들(다르게 적힌 것 — 최대 5) */
  names: string[];
  flag: OpsCompanyFlag;
  /** 어떻게 묶었나 — saved 저장된 보고서 · works 임대리스트 거래처명 · text 상호 글자만(lib/opsReport/company.ts) */
  link: 'saved' | 'works' | 'text';
  /** 이름이 서로를 품는 다른 업체(합치지 않음 — 사람이 확인) */
  similar: string[];
  received: number;
  done: number;
  open: number;
  cancel: number;
  report: { id: string; status: OpsReportStatus; updatedAt: string } | null;
};

export type OpsRunBrief = {
  period: string;
  trigger: 'cron' | 'manual';
  state: 'running' | 'ok' | 'partial' | 'failed' | 'switch_off';
  startedAt: string;
  finishedAt: string | null;
  counts: Record<string, number>;
  errorCode: string;
  by: string;
};

export type OpsListResult =
  | {
      ok: true;
      period: string;
      from: string;
      to: string;
      today: string;
      rows: OpsCompanyRow[];
      /** 업체 고르기 목록(이 기간 접수가 있는 업체 — 확인 필요 포함) */
      companies: { key: string; name: string; flag: OpsCompanyFlag; received: number }[];
      totals: { companies: number; received: number; done: number; open: number; cancel: number };
      truncated: boolean;
      reportsTable: 'ok' | 'no_table' | 'error';
      /** works 임대리스트 거래처명을 읽었나(못 읽으면 상호 글자로만 묶음 — 같은 업체가 여러 줄일 수 있음) */
      worksNames: 'ok' | 'error';
      lastRun: OpsRunBrief | null;
    }
  | { ok: false; code: 'no_table' | 'db_error' | 'bad_period'; error: string };

// ───────── 자동 집계 사본(auto jsonb) ─────────

export type OpsAssetCounts = { total: number; desktop: number; laptop: number; monitor: number };

export type OpsAssets =
  | ({ state: 'ok'; via: 'asset' | 'lease' | 'name'; readAt: string } & OpsAssetCounts)
  | { state: 'unlinked' | 'multi' | 'error'; readAt: string | null; code: string };

export type OpsTicketLine = {
  date: string;
  item: string;
  model: string;
  summary: string;
  outcome: OpsOutcome;
  result: string;
  area: OpsAreaKey | 'etc';
};

export type OpsAuto = {
  v: 1;
  computedAt: string;
  period: string;
  from: string;
  to: string;
  company: { key: string; name: string; names: string[]; flag: OpsCompanyFlag };
  /** transfer·swap 은 done 에 들어 있는 것 중 이관·교체 */
  counts: { received: number; done: number; open: number; cancel: number; transfer: number; swap: number };
  areas: { key: OpsAreaKey; received: number; done: number; open: number }[];
  unclassified: number;
  assets: OpsAssets;
  /** 바로 앞 기간 보고서에 저장된 관리 자산 수(없으면 null — 비교 불가). totalOnly = 담당자가 적은 합계만 있음(종류별 비교 안 함) */
  assetsPrev: ({ period: string; totalOnly: boolean } & OpsAssetCounts) | null;
  tickets: OpsTicketLine[];
  ticketsMore: number;
  /** 같은 기기(자산번호) 두 번 이상 접수 */
  repeats: { asset: string; label: string; count: number }[];
  /** 접수된 기기 수(자산번호 기준 — 자산번호 없는 접수는 안 셈) */
  devices: number;
  /** 연간 보고서만 — 달마다 접수·완료·진행 */
  byMonth: { month: string; received: number; done: number; open: number }[] | null;
};

// ───────── 담당자가 쓰는 칸(manual jsonb) ─────────

/**
 * 종이 모양 = 참고 이미지(2026-12-16 사용자 — "자동 수집되는 것은 넣고 안 되는 것은 비워줘"). 비어 있으면 종이에서도 빈칸.
 * 숫자 칸은 정수만(null·없음 = 안 적음). 업무시간·비용 절감은 앱이 계산하지 않음 — 담당자가 내부 기준으로 환산해 적는 값.
 */
export type OpsManual = {
  /** 이번 달 결론(한두 문장) */
  conclusion?: string;
  /** note = 이번 달 확인 내용(자동 글자 뒤에 붙음) · next = 다음 조치 */
  areas?: Partial<Record<OpsAreaKey, { status?: OpsAreaStatus; note?: string; next?: string }>>;
  /** 관리 필요 사항 — 한 줄 = 한 항목, '-'로 시작하는 줄 = 바로 위 항목의 설명(paperText.parseItems) */
  issues?: string;
  /** 다음 달 조치 — 관리 필요 사항과 같은 꼴 */
  plan?: string;
  /** 관리 자산 변동 메모 */
  assetNote?: string;
  /** 관리 자산 수를 임대리스트에서 못 찾았을 때 담당자가 적는 수 */
  assetTotal?: number | null;
  /** 보고일('YYYY-MM-DD' — 없으면 마지막 저장일) */
  reportDate?: string;
  /** 업무시간 절감(시간) · 예상 비용 절감(만원) — 담당자 입력 */
  savedHours?: number | null;
  savedCost?: number | null;
  /** 원격처리·방문대체 건수 — ITAS 에 처리 방법 칸이 없어 담당자 입력 */
  remoteCount?: number | null;
  visitCount?: number | null;
  /** 옛 칸(첫 종이 모양) — 저장은 받아 두지만 지금 종이엔 안 나옴 */
  achievements?: string;
  engineer?: string;
};

export const OPS_TEXT_MAX = 2000;
export const OPS_NOTE_MAX = 300;
export const OPS_NAME_MAX = 20;
/** 숫자 칸 상한(건수·대수·시간) · 비용 절감 상한(만원) */
export const OPS_COUNT_MAX = 100_000;
export const OPS_COST_MAX = 1_000_000;

export type OpsReportRecord = {
  id: string;
  companyKey: string;
  companyName: string;
  period: string;
  status: OpsReportStatus;
  auto: OpsAuto | null;
  autoAt: string | null;
  manual: OpsManual;
  rev: number;
  createdVia: 'manual' | 'cron';
  createdBy: string;
  updatedBy: string;
  reviewedBy: string;
  reviewedAt: string | null;
  finalizedBy: string;
  finalizedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type OpsDetailResult =
  | {
      ok: true;
      period: string;
      companyKey: string;
      /** 저장된 보고서(없으면 null — auto 는 지금 계산한 미리보기) */
      report: OpsReportRecord | null;
      auto: OpsAuto;
      live: boolean;
      reportsTable: 'ok' | 'no_table' | 'error';
    }
  | { ok: false; code: 'bad_period' | 'not_found' | 'no_table' | 'db_error'; error: string };

export type OpsWriteResult =
  | { ok: true; report: OpsReportRecord }
  | { ok: false; code: 'no_table' | 'db_error' | 'conflict' | 'final' | 'not_found' | 'no_name' | 'invalid' | 'no_company'; error: string; report?: OpsReportRecord };

export type OpsGenerateCounts = {
  companies: number;
  created: number;
  refreshed: number;
  keptReviewed: number;
  keptFinal: number;
  skippedUnclear: number;
  failed: number;
};

export type OpsGenerateResult =
  | { ok: true; state: 'ok' | 'partial' | 'switch_off'; period: string; counts: OpsGenerateCounts; assetsState: 'ok' | 'error' }
  | { ok: false; code: 'busy' | 'no_table' | 'db_error' | 'bad_period' | 'no_name' | 'works'; error: string };
