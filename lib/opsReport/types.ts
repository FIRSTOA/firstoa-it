/**
 * IT 운영 보고서(/ops-report) 공용 타입·상수 — 순수(화면도 import). import 없음.
 * 원본 데이터 = ITAS 접수·처리(it_itas_tickets·it_itas_work — **읽기만**) + works 임대리스트(관리 자산 — 읽기만) + 고객 환경 파악(it_customer_env — 읽기만).
 * 우리 표(SQL 순서표 49 — supabase/ops_report_schema.sql 블록 A):
 *   it_ops_reports      업체 하나 × 기간 하나 = 한 줄. auto = 자동 집계 사본(OpsAuto), manual = 담당자가 쓴 칸(OpsManual).
 *                       자동 집계를 다시 해도 manual 은 안 건드림(칸이 다름). 확정(final)은 자동 집계가 절대 안 덮음.
 *                       사람 수정 동시 확인은 rev(사람만 올림 — 자동 집계가 updated_at 을 바꿔도 가짜 충돌 없음).
 *   it_ops_report_runs  초안 만들기 한 번(사람 단추·매월 자동) = 한 줄 — 결과 숫자·실패 code. 한 번에 하나만(running 유일 색인).
 * 관리 화면(SQL 순서표 55 — 같은 파일 블록 C):
 *   it_ops_companies      보고서를 만들 업체(등록) + 담당자·자동 생성·발송 설정. 중지해도 줄은 남음.
 *   it_ops_reports.send_* 전송 상태(작성 상태 status 와 따로) — 확정일 때만 '미전송' 밖으로(DB 검사도 같음).
 *   it_ops_report_events  상태·전송·담당자 글 저장 기록(DB 트리거가 남김, 더하기만).
 * 신규 업체 수동 등록(SQL 순서표 71 — 같은 파일 블록 G, 2026-12-24): it_ops_companies.profile — ITAS 접수 이력이 없는 업체를 손으로 등록한 정보.
 * 빈 양식 보고서(2026-12-24): auto.blank — ITAS·임대리스트·점검 없이 만든 사본(숫자·글·부록을 담당자가 모두 적음). 자동 취합이 절대 안 덮음. SQL 안 바뀜.
 */

/** 기간 = 'YYYY-MM'(월간) 또는 'YYYY'(연간) */
export type OpsPeriod = string;

export type OpsReportStatus = 'draft' | 'reviewed' | 'final';
export const OPS_STATUS_LABEL: Record<OpsReportStatus, string> = { draft: '초안', reviewed: '검토 완료', final: '확정' };

/** 전송 상태 — 작성 상태와 따로. 순서: 확정 → 전송 대기 → 전송 완료 / 전송 실패 */
export type OpsSendStatus = 'none' | 'waiting' | 'sent' | 'failed';
export const OPS_SEND_STATUSES: readonly OpsSendStatus[] = ['none', 'waiting', 'sent', 'failed'];
export const OPS_SEND_LABEL: Record<OpsSendStatus, string> = { none: '미전송', waiting: '전송 대기', sent: '전송 완료', failed: '전송 실패' };

/** 발송 방법 — 이 앱은 보내지 않음(사람이 보낸 뒤 결과만 적음) */
export type OpsSendMethod = 'kakao' | 'email' | 'manual';
export const OPS_SEND_METHODS: readonly OpsSendMethod[] = ['kakao', 'email', 'manual'];
export const OPS_METHOD_LABEL: Record<OpsSendMethod, string> = { kakao: '카카오톡', email: '이메일', manual: '수동 전달' };

/** 보고서 한 줄의 전송 칸(at = 마지막으로 전달을 시도한 때 — 완료·실패) */
export type OpsSend = { status: OpsSendStatus; at: string | null; method: OpsSendMethod | ''; by: string; fail: string; note: string; tries: number };

/** 업체 식별 상태 — '' 확실 · no_name 업체명 없음 · unclear 이름이 너무 짧거나 '개인'·'미상' 같은 말 */
export type OpsCompanyFlag = '' | 'no_name' | 'unclear';
export const OPS_FLAG_LABEL: Record<Exclude<OpsCompanyFlag, ''>, string> = {
  no_name: '업체명 없음',
  unclear: '업체 확인 필요',
};

/** 접수 결과(지금 기준) — 진행 중 · 처리 완료 · 취소·중복 */
export type OpsOutcome = 'open' | 'done' | 'cancel';

/**
 * IT 관리영역 7개(사용자 견본 2026-12-16 2차 순서) — 앞 6개 열쇠 = 고객 환경 파악의 영역 열쇠(lib/customerEnv/types.ts CE_AREAS)와 같음,
 * asset 만 임대리스트. 열쇠를 바꾸면 저장된 보고서의 영역 의견과 점검 연결이 끊김.
 */
export const OPS_AREAS = [
  { key: 'pc', label: 'PC·노트북' },
  { key: 'network', label: '네트워크' },
  { key: 'backup', label: '저장·백업·복구' },
  { key: 'account', label: '계정·권한' },
  { key: 'security', label: '보안·업데이트' },
  { key: 'software', label: '소프트웨어' },
  { key: 'asset', label: '자산관리' },
] as const;
export type OpsAreaKey = (typeof OPS_AREAS)[number]['key'];
export const OPS_AREA_KEYS: readonly OpsAreaKey[] = OPS_AREAS.map((a) => a.key);

/**
 * 영역 상태 — 담당자가 고른 것 → 없으면 고객 환경 파악 점검 결과 → 없으면 '미확인'(paperText.areaStatusOf).
 * 저장 값은 이 글자들, 종이·고르기 글자는 OPS_AREA_STATUS_LABEL. 고르기 순서 = OPS_AREA_STATUS_ORDER.
 */
export const OPS_AREA_STATUSES = ['미확인', '정상', '주의', '조치 필요'] as const;
export type OpsAreaStatus = (typeof OPS_AREA_STATUSES)[number];
export const OPS_AREA_STATUS_LABEL: Record<OpsAreaStatus, string> = { 미확인: '미점검', 정상: '양호', 주의: '주의', '조치 필요': '조치 필요' };
export const OPS_AREA_STATUS_ORDER: readonly OpsAreaStatus[] = ['정상', '주의', '조치 필요', '미확인'];

/**
 * 관리 목록 한 줄(업체 × 기간) — 등록 업체 + (등록을 안 했거나 중지했어도) 이 기간 보고서가 저장된 업체.
 * 등록 표(SQL 55)가 아직 없으면 이 기간 접수가 있는 업체 전부를 미리보기로(reg 'unknown').
 */
export type OpsManageRow = {
  key: string;
  name: string;
  /** 같은 업체로 묶인 접수의 상호 글자들(다르게 적힌 것 — 최대 5) */
  names: string[];
  reg: 'active' | 'stopped' | 'none' | 'unknown';
  /** 손으로 등록한 업체(ITAS 접수 이력 없이 — SQL 71 profile) */
  manual?: true;
  /** 통합 보고서면 묶은 지점 수 · 통합 보고서에 묶인 지점의 (예전에 따로 저장된) 보고서면 그 통합 보고서 이름 */
  branches?: number;
  memberOf?: string;
  /** 지금 ITAS 에서 센 수(이 기간) */
  live: { received: number; done: number; open: number };
  /** 저장된 보고서 — counts 는 그 보고서에 나가는 숫자(상세 이력 보정 반영, 못 읽으면 null) */
  report: {
    id: string;
    status: OpsReportStatus;
    rev: number;
    counts: { received: number; done: number } | null;
    /** 보정하기 전 자동 취합 숫자 — 지금 ITAS 와 견줄 때만. 보정이 없으면 counts 와 같음 */
    autoCounts: { received: number; done: number } | null;
    send: { status: OpsSendStatus; at: string | null; tries: number };
    /** 빈 양식으로 작성한 보고서면 담당자가 적은 접수·완료 수(null = 미입력 — 0 과 다름). 이때 counts 는 정렬용(미입력 = 0), 지금 ITAS 와 안 견줌 */
    blank?: { received: number | null; done: number | null };
  } | null;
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

export type OpsTableState = 'ok' | 'no_table' | 'error';

/**
 * AS 접수·처리 완료를 어디서 셌나(source.ts) — live 방금 CS 에서 읽음 · stored CS 에서 받아 둔 값(석 달 넘게 지난 달) · failed CS 를 지금 못 읽어 받아 둔 값 ·
 * none CS 에 기록이 없던 때(2026년 9월까지 — 누적 시트). count = 그 기간 전체 업체의 CS 상태별 건수(받아 둔 값은 접수·진행중을 못 갈라 접수로), ledgerOnly = CS 에 없어 안 센 누적 시트 기록.
 */
export type OpsCsInfo = { state: 'live' | 'stored' | 'failed' | 'none'; count: Record<'접수' | '진행중' | '완료', number>; ledgerOnly: number };

export type OpsListResult =
  | {
      ok: true;
      period: string;
      rows: OpsManageRow[];
      cs: OpsCsInfo;
      /** 등록(사용) 업체 수 · 중지한 업체 수 — 등록 표가 없으면 0 */
      registered: number;
      stopped: number;
      /** 이 기간 접수가 있는데 등록 안 한 업체 수(이름이 확실한 것만) */
      unregistered: number;
      truncated: boolean;
      reportsTable: OpsTableState;
      /** 등록 업체 표(SQL 55) */
      companiesTable: OpsTableState;
      /** works 임대리스트 거래처명을 읽었나(못 읽으면 상호 글자로만 묶음 — 같은 업체가 여러 줄일 수 있음) */
      worksNames: 'ok' | 'error';
      lastRun: OpsRunBrief | null;
    }
  | { ok: false; code: 'no_table' | 'db_error' | 'bad_period'; error: string };

// ───────── 자동 집계 사본(auto jsonb) ─────────

export type OpsAssetCounts = { total: number; desktop: number; laptop: number; monitor: number };

export type OpsAssets =
  | ({ state: 'ok'; via: 'asset' | 'lease' | 'name' | 'hand'; readAt: string | null } & OpsAssetCounts)
  | { state: 'unlinked' | 'multi' | 'error'; readAt: string | null; code: string };

/** 고객 환경 파악 점검에서 가져온 영역 하나(lib/opsReport/env.ts) — 상태·글은 그대로, 장비·사진·사유는 안 가져옴 */
export type OpsEnvArea = {
  key: Exclude<OpsAreaKey, 'asset'>;
  status: OpsAreaStatus;
  /** 실제로 확인한 답이 있는 영역인가(고객 환경 파악의 '점검 완료') */
  checked: boolean;
  content: string;
  /** 다음 조치 거리(없으면 빈 목록) */
  nexts: string[];
  /** 점검일('YYYY-MM-DD' — 안 적었으면 마지막 저장일) */
  on: string;
};
/** none = 이 업체 점검이 아직 없음 · no_table = 점검 표(SQL 52)가 아직 없음 · error = 못 읽음 */
export type OpsEnv = { state: 'ok'; updatedAt: string; areas: OpsEnvArea[] } | { state: 'none' | 'no_table' | 'error' };

export type OpsTicketLine = {
  /** ITAS 접수를 가리키는 이름표(줄별 보정이 이걸로 이어짐) · 정리한 자산번호(반복 접수 셈) — 2026-12-17 전에 저장한 사본엔 둘 다 없음 */
  id?: string;
  asset?: string;
  date: string;
  item: string;
  model: string;
  summary: string;
  outcome: OpsOutcome;
  result: string;
  area: OpsAreaKey | 'etc';
  /**
   * 부록 1 칸(2026-12-17 — OpsAuto.detail 인 사본만, 규칙 = detail.ts). no = 이어진 임대리스트 자산번호(없으면 '자산 확인 필요') · by = 무엇으로 이었나 ·
   * typed = 접수에 적힌 번호(no 와 다를 때만, 화면 안내용) · maker = 제조사 · act = 실제 조치 내용(없으면 '조치 내용 확인 필요') ·
   * hold·held = 사내 이야기가 섞여 저절로 안 내보낸 까닭과 그 글(**화면에만** — 담당자가 고쳐 적어야 나감) ·
   * how = 지원 방식 · remote·visit = 그 방식으로 일한 분 · work = 방식을 모르는 작업 분 · hm = 그 시간의 시작~종료
   */
  no?: string;
  by?: 'no' | 'sn' | 'seq';
  typed?: string;
  maker?: string;
  act?: string;
  hold?: string;
  held?: string;
  how?: 'remote' | 'visit' | 'both';
  remote?: number;
  visit?: number;
  work?: number;
  hm?: string;
  /** 통합 보고서만 — 이 접수가 온 지점(OpsAuto.branches 의 몇째) */
  br?: number;
};

/**
 * 관리 자산 한 대 — [이름표, 자산번호, 품목, 제조사, 모델명, 사용자·설치 위치, 관리 상태, 기기 S/N, 지점]. 이름표 앞 글자 x 현재 · y 신규 · z 회수(배열인 까닭 = 800대가 넘는 업체도 사본 한도 안에).
 * S/N 은 OpsAuto.assetSn 인 사본부터 · 지점 = 통합 보고서만(OpsAuto.branches 의 몇째를 글자로 — 앞 달에서 온 회수 줄은 '')
 */
export type OpsAssetRow = [id: string, no: string, item: string, maker: string, model: string, place: string, state: string, sn?: string, br?: string];

/** 통합 보고서의 지점 하나(사본 auto.branches) — 이 기간 접수·완료·진행·취소 건수와 이 지점으로 센 관리 자산 대수(못 셈 = null) */
export type OpsAutoBranch = { key: string; name: string; received: number; done: number; open: number; cancel: number; assets: number | null };

/** 상세 이력의 갈래 — 기술지원 접수 · 현재 등록 자산 · 신규 등록 · 회수·폐기 */
export type OpsLineKind = 'ticket' | 'now' | 'new' | 'out';
export const OPS_LINE_KINDS: readonly OpsLineKind[] = ['ticket', 'now', 'new', 'out'];

/** 예전 사본(2026-12-17 까지)의 관리 자산 내역 한 줄 = 같은 품목·모델 묶음(대수) — 읽기만 */
export type OpsAssetLine = { id: string; kind: Exclude<OpsLineKind, 'ticket'>; item: string; model: string; qty: number };

export type OpsAuto = {
  v: 2;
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
  /** 앞 기간 보고서와 자산번호를 견줘 늘어난·줄어든 대수(앞 보고서가 없거나 못 세면 null — 한쪽만 손으로 적은 보정이면 다른 쪽 null) */
  assetMove: { added: number | null; removed: number | null } | null;
  /** 부록을 한 건·한 대씩 담은 사본(2026-12-17) — 이 표시가 있어야 줄별 보정을 할 수 있음(lines.canFix). 없으면 종이도 예전 부록 모양 그대로(확정본이 안 바뀌게) */
  detail?: true;
  /** 관리 자산 한 대씩(현재 → 신규 → 회수) · 너무 많아 못 담은 대수 · 임대리스트에 같은 기기가 두 줄이라 한 대로 센 수 */
  assetRows?: OpsAssetRow[];
  /** 자산 줄에 기기 S/N 까지 담은 사본 — detail 과 이것이 다 있어야 지금 부록 모양(lines.isCurrent) */
  assetSn?: true;
  assetsMore?: number;
  assetDup?: number;
  /** 목록을 안 담은 까닭 — name 접수의 업체명과 임대리스트 거래처명이 달라 남의 자산일 수 있음. 부록 1 을 잇다가 임대리스트를 다 못 읽었으면 linkMiss */
  assetsHeld?: 'name';
  linkMiss?: true;
  /** 예전 사본만 — 품목·모델별 대수 · 자산번호들 · 번호마다 몇째 줄인지(다음 기간 비교용, **DB 에만** — store.parseAuto 가 뗌) */
  assetLines?: OpsAssetLine[];
  assetCodes?: string[];
  assetOf?: number[];
  /** 통합 보고서(2026-12-21 — 계약은 한 곳인데 ITAS 에 지점마다 다른 업체명) — 묶은 지점들. 없으면 보통 보고서 */
  branches?: OpsAutoBranch[];
  /**
   * 빈 양식(2026-12-24 사용자 "신규 업체 수동 등록 및 빈 월간 보고서") — ITAS·임대리스트·점검을 읽지 않고 만든 사본(숫자 0 · 줄 없음).
   * 숫자·글·부록은 담당자가 적은 것만 나가고 안 적은 칸은 '미입력'(0 과 다름 — blank.ts). 자동 취합(초안 만들기·다시 하기·새 부록)이 **절대 안 덮음**.
   */
  blank?: true;
  /** 고객 환경 파악 점검 사본 */
  env: OpsEnv;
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
 * 고객 맞춤 IT 개선 제안 한 줄 — 글(상품명·이유·근거·제안 내용·효과·금액)과 승인(ok)은 따로. 승인한 것만 고객용 PDF 에 나옴.
 * 고치는 길은 오른쪽 편집 창 하나(sections.applyProposals — 바뀐 칸마다 이력).
 */
export type OpsProposal = {
  /** 목록 안 이름표(고칠 때 같은 상품인지) — 자동 후보는 영역 열쇠(pc·backup…), 담당자가 더한 것은 'n…', 이름표 없던 옛 저장은 'old1…' */
  id?: string;
  title: string;
  /** 추천 이유 */
  reason: string;
  /** 고객 문제 및 확인 근거 · 제안 내용 · 예상 효과(없으면 종이에 그 줄이 안 나옴) */
  problem?: string;
  offer?: string;
  effect?: string;
  /** '별도 견적' 또는 금액 글자 */
  price: string;
  /** 소모품 가격표에서 고른 금액이면 그 줄(서버가 저장할 때 가격표와 다시 맞춰 봄) */
  priceRef?: { name: string; price: number };
  ok?: boolean;
  okBy?: string;
  okAt?: string;
};
export const OPS_PRICE_QUOTE = '별도 견적';

/** 관리 자산 변동 현황 네 칸 — 담당자가 적은 값이 있으면 자동 집계 대신 나감(sections.applyAssets — 사유 필수) */
export type OpsAssetKey = 'assetTotal' | 'assetNew' | 'assetOut' | 'assetDiff';
export const OPS_ASSET_KEYS: readonly OpsAssetKey[] = ['assetTotal', 'assetNew', 'assetOut', 'assetDiff'];
/** 그 칸을 손으로 적은 사람·때·사유 · auto = 그때의 자동 집계 값(null = 자동으로 못 셈) */
export type OpsAssetMeta = { by: string; at: string; reason: string; auto: number | null };

/**
 * 상세 이력 한 줄의 값 — 기술지원 접수와 자산 내역이 같은 칸을 씀(날짜·자산번호·품목·제조사·모델·내용·수량).
 * 기술지원만: text 장애 증상 · act 실제 조치 내용 · how 지원 방식 · remote·visit 지원시간(분 — null = 미기록) · res 처리 결과 글자(outcome 과 짝) · area 관리영역.
 * 자산만: sn 기기 S/N · place 사용자·설치 위치 · state 관리 상태. work(방식을 모르는 작업 분)는 원본에서만 옴 — 손으로 못 고침.
 * branch = 지점(기술지원만 — 빈 양식 보고서의 부록 1 '지점' 칸. 통합 보고서의 지점은 줄의 br 로 따로).
 */
export type OpsLineVals = {
  date: string;
  item: string;
  model: string;
  text: string;
  qty: number;
  outcome?: OpsOutcome;
  area?: OpsAreaKey | 'etc';
  code?: string;
  maker?: string;
  act?: string;
  how?: 'remote' | 'visit' | 'both' | '';
  remote?: number | null;
  visit?: number | null;
  work?: number | null;
  res?: string;
  sn?: string;
  place?: string;
  state?: string;
  branch?: string;
};
export type OpsLineField = keyof OpsLineVals;

/**
 * 상세 이력 보정 하나(manual.fixes — 줄마다 하나). 자동 취합 사본(auto)은 안 바꾸고 이것만 얹어 최종 값을 만듦(lines.finalOf).
 * add = 손으로 더한 줄(vals 전부) · edit = 자동 줄에서 고친 칸만(vals) · drop = 자동 줄을 보고서에서 뺌.
 * src = 보정할 때의 자동 줄 — 다시 취합한 뒤 원본이 달라졌는지 견줌. twin = 비슷한 자동 줄이지만 다른 건이라고 확인한 이름표(add).
 */
export type OpsFix = { id: string; kind: OpsLineKind; act: 'add' | 'edit' | 'drop'; vals?: Partial<OpsLineVals>; src?: OpsLineVals; why: string; by: string; at: string; twin?: string };

/** 화면 → 서버: 상세 이력 보정(한 번에 여럿). restore = 자동 취합 상태로(손으로 더한 줄은 뺌) · keep = 원본이 바뀐 것을 보고도 내 보정 유지 */
export type OpsFixOp =
  | { op: 'add'; id: string; kind: OpsLineKind; vals: Partial<OpsLineVals>; why: string; twin?: boolean }
  | { op: 'edit'; id: string; vals: Partial<OpsLineVals>; why: string }
  | { op: 'drop'; id: string; why: string }
  | { op: 'restore'; id: string; why: string }
  | { op: 'keep'; id: string; why: string };

/**
 * 자산·제안·상세 이력 변경 이력 한 줄 — manual 안에 같이 저장(값과 이력이 한 번에 저장되고, SQL 을 안 바꿔도 됨). **서버만 만듦**(화면이 보낸 이력은 버림).
 * on = 자산 칸(OpsAssetKey) · 상품명 · 상세 이력 줄 이름 · field = 어느 칸(add·remove·ok·reset·drop·restore·keep 은 일)
 */
export type OpsChange = { at: string; by: string; part: 'asset' | 'proposal' | 'line' | 'saving'; on: string; field: string; from: string; to: string; why?: string };

/**
 * 종이 모양 = 견본(2026-12-16 5차). 글 칸(conclusion·issues·plan·areas[].note·next)은 **칸이 없으면 저절로 만든 글**(고객 환경 파악 점검 + ITAS 숫자)이 나오고,
 * 담당자가 쓰면 그 글이 대신함 — 빈 글자('')도 "일부러 비움"으로 그대로 저장. 숫자 칸은 정수만(null·없음 = 안 적음).
 */
export type OpsManual = {
  /** 이번 달 운영 결론(한두 문장) */
  conclusion?: string;
  /** status 없음 = 점검 결과 따름 · note = 이번 달 확인 내용(자동 숫자 뒤에 붙음) · next = 다음 조치 */
  areas?: Partial<Record<OpsAreaKey, { status?: OpsAreaStatus; note?: string; next?: string }>>;
  /** 관리 필요 사항 — 한 줄 = 한 항목, '-'로 시작하는 줄 = 바로 위 항목의 설명(paperText.parseItems). 2026-12-24 부터 종이·수정 화면에 안 나옴 — 저장 값은 그대로 둠(지우지 말 것) */
  issues?: string;
  /** 다음 달 조치 계획 — 관리 필요 사항과 같은 꼴(2026-12-24 부터 종이·수정 화면에 안 나옴 — 저장 값은 그대로) */
  plan?: string;
  /** 관리 자산 변동 메모 */
  assetNote?: string;
  /** 담당자가 적은 현재 등록 자산·신규 등록·회수·폐기 대수·앞 기간 대비(음수 가능) — 있으면 자동 집계 대신 나감 */
  assetTotal?: number | null;
  assetNew?: number | null;
  assetOut?: number | null;
  assetDiff?: number | null;
  /** 위 네 칸을 적은 사람·때·사유(사유를 받기 전 저장엔 없음) */
  assetMeta?: Partial<Record<OpsAssetKey, OpsAssetMeta>>;
  /** 보고일('YYYY-MM-DD' — 없으면 마지막 저장일) */
  reportDate?: string;
  /** 예전 절감 산정(2026-12-22 전) — 확인된 건수 · 시간당 인건비. 그때 확정한 보고서를 그때 모양 그대로 보일 때만 씀(paperText.savingsOf). 새로 고치는 길 없음 */
  saveCases?: number | null;
  hourlyWage?: number | null;
  /** 업무시간 절감 기준 — 건당 절감시간(분, 담당자 입력). 예전 산정에서도 같은 칸(건당 절감시간) */
  saveMinutes?: number | null;
  /** 원격지원 건수·방문지원 횟수(2026-12-24 전엔 운영 성과의 원격처리·방문처리에도 나옴) — 없으면 처리 기록에서 센 수(saving.ts) */
  remoteCount?: number | null;
  visitCount?: number | null;
  /** 현장 작업시간(시간, 0.01 단위 · 0 = 실제 0시간) — 없으면 처리 기록의 방문 작업시간 합계(미기록이면 null) */
  siteHours?: number | null;
  /** 업무시간 절감(시간) — 담당자가 확정한 값. 없으면 자동 산정. 자동 산정이 바뀌어도 덮어쓰지 않음 */
  saveHours?: number | null;
  /** 위 절감 칸을 적은 사람·때·사유·그때 자동값 */
  savingMeta?: Partial<Record<OpsSavingKey, OpsSavingMeta>>;
  /** 2 = 지금 절감 산정(원격·방문·현장 단가). 확정할 때·절감 칸을 고칠 때 붙음. 없는 확정본 = 예전 산정 그대로 보임 */
  savingV?: 2;
  /**
   * 빈 양식 보고서만(auto.blank) — 담당자가 적은 기술지원 접수·완료·진행 건수(완료·진행 입력칸은 2026-12-24 본문에서 뺌 — 저장된 값은 그대로 씀. 0 = 실제 0건, 칸 없음 = 부록 1 에 적은 줄로 셈 → 줄도 없으면 '미입력').
   * 본문 [수정]에서 적음. ITAS 로 만든 보고서에는 서버가 안 받음(숫자는 ITAS·상세 이력 보정으로만).
   */
  ticketTotal?: number | null;
  ticketDone?: number | null;
  ticketOpen?: number | null;
  /** 고객 맞춤 IT 개선 제안 — 없으면 후보만(화면에만, 전부 승인 전). 상품마다 ok(담당자 승인)일 때만 PDF 에 나옴 */
  proposals?: OpsProposal[];
  /** 옛 저장(목록 전체 승인 하나) — 읽기만, 새로 저장하면 상품마다 ok 로 바뀜(store.cleanManual) */
  proposalsOk?: boolean;
  /** 상세 이력(기술지원·자산) 줄별 보정 — 자동 취합을 다시 해도 그대로 남음 */
  fixes?: OpsFix[];
  /** 자산·제안·상세 이력 변경 이력(오래된 것부터) · 자리가 모자라 지운 옛 이력 수 */
  changes?: OpsChange[];
  changesCut?: number;
};

/** 오른쪽 편집 창으로만 고치는 칸들 — 본문 [수정 저장]은 이 칸을 건드리지 않음(서버가 저장된 값을 그대로 둠) */
export const OPS_SECTION_KEYS = [
  'assetTotal',
  'assetNew',
  'assetOut',
  'assetDiff',
  'assetMeta',
  'proposals',
  'proposalsOk',
  'fixes',
  'changes',
  'changesCut',
  'remoteCount',
  'visitCount',
  'siteHours',
  'saveMinutes',
  'saveHours',
  'savingMeta',
  'savingV',
  'saveCases',
  'hourlyWage',
] as const satisfies readonly (keyof OpsManual)[];

// ───────── 업무시간·비용 절감 추정 산정(2026-12-22 사용자 요청) ─────────

/** 편집 창에서 고치는 칸 — 원격지원 건수 · 방문지원 횟수 · 현장 작업시간(시간) · 건당 절감시간 기준(분) · 업무시간 절감(시간) */
export const OPS_SAVING_KEYS = ['remoteCount', 'visitCount', 'siteHours', 'saveMinutes', 'saveHours'] as const satisfies readonly (keyof OpsManual)[];
export type OpsSavingKey = (typeof OPS_SAVING_KEYS)[number];
/** 예상 비용 절감 단가(원) — 원격 1건 · 방문 1회 · 현장 작업 1시간. **바꿀 곳은 여기 한 곳**(계산·화면·PDF 글이 모두 이 값을 씀) */
export const OPS_SAVING_RATE = { remote: 30_000, visit: 50_000, siteHour: 30_000 } as const;
/** 시간 칸 상한(현장 작업시간·업무시간 절감) — 소수 둘째 자리까지 */
export const OPS_HOURS_MAX = 10_000;
export type OpsSavingMeta = { by: string; at: string; reason: string; auto: number | null };
/** 화면 → 서버: 절감 칸 고치기(value null = 자동값으로 되돌림 · 기준은 지움) */
export type OpsSavingEdits = Partial<Record<OpsSavingKey, { value: number | null; reason: string }>>;

export const OPS_TEXT_MAX = 2000;
export const OPS_NOTE_MAX = 300;
export const OPS_NAME_MAX = 20;
/** 숫자 칸 상한(건수·대수) · 건당 절감시간(분) · 예전 시간당 인건비(원) */
export const OPS_COUNT_MAX = 100_000;
export const OPS_MINUTES_MAX = 1_440;
export const OPS_WAGE_MAX = 1_000_000;
export const OPS_PROPOSALS_MAX = 6;
export const OPS_PROPOSAL_TITLE_MAX = 40;
export const OPS_PROPOSAL_REASON_MAX = 120;
export const OPS_PROPOSAL_PRICE_MAX = 20;
/** 근거·제안 내용·효과 · 이력 한 줄의 앞뒤 값 글자 수 */
export const OPS_PROPOSAL_TEXT_MAX = 300;
export const OPS_CHANGE_VALUE_MAX = 80;
/** 상세 이력 보정 — 한 보고서에 얹을 수 있는 줄 수 · 칸 글자 수(자동 취합 줄과 같음) */
export const OPS_FIXES_MAX = 100;
export const OPS_LINE_ITEM_MAX = 20;
export const OPS_LINE_MODEL_MAX = 40;
/** 장애 증상·실제 조치 내용 · 자산번호 · 사용자·설치 위치 · 지원시간(분 — 하루) */
export const OPS_LINE_TEXT_MAX = 120;
export const OPS_LINE_ACT_MAX = 300;
export const OPS_LINE_CODE_MAX = 30;
export const OPS_LINE_PLACE_MAX = 40;
export const OPS_LINE_SN_MAX = 40;
export const OPS_LINE_MIN_MAX = 1_440;

/** 화면 → 서버: 자산 칸 고치기(value null = 자동 집계로 되돌림) */
export type OpsAssetEdits = Partial<Record<OpsAssetKey, { value: number | null; reason: string }>>;
/** 화면 → 서버: 제안 고치기 — 바뀐 상품만(priceWhy = 금액을 손으로 바꾼 사유) · 뺀 상품 이름표 · reset = 먼저 처음 후보로 되돌림 */
export type OpsProposalEdits = { upserts: (OpsProposal & { priceWhy?: string })[]; removed: string[]; reset?: boolean };
/** 소모품 가격표에서 고를 수 있는 줄(품목 이름·판매단가만 — 구매단가·매입처·비고는 안 보냄) */
export type OpsPriceItem = { name: string; price: number };
export type OpsPriceListResult = { ok: true; items: OpsPriceItem[] } | { ok: false; error: string };

// ───────── 등록 업체(SQL 55) ─────────

/** 업체 설정 한 줄 — recipient 는 설정·전송 기록 창에만(목록에는 안 실음) */
export type OpsCompanyReg = {
  key: string;
  name: string;
  active: boolean;
  autoGenerate: boolean;
  sendEnabled: boolean;
  manager: string;
  sendMethod: OpsSendMethod | '';
  recipient: string;
  sendDay: number | null;
  rev: number;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  stoppedBy: string;
  stoppedAt: string | null;
  /** 통합 보고서면 묶은 지점들(대표 자신 포함, 맨 앞이 대표) — 없으면 [](보통 업체). SQL 69 전엔 늘 [] */
  branches: OpsBranch[];
  /** 손으로 등록한 업체의 정보(SQL 71 — 없으면 null = ITAS 업체 목록에서 등록). 연락처가 들어 있어 목록 응답·로그에는 안 실음 */
  profile: OpsCompanyProfile | null;
};

// ───────── 신규 업체 수동 등록(SQL 71 — it_ops_companies.profile, 2026-12-24) ─────────

/**
 * 손으로 등록한 업체 — base 업체명(필수) · branch 지점명 · contact 고객 담당자 · phone 연락처 · since 계약 시작일(YYYY-MM-DD) · note 비고.
 * 보고서에 보이는 업체명 = base + ' ' + branch(지점명이 있으면). 업체 열쇠 = 그 이름의 nameCore(보고서가 없을 때만 이름과 같이 바뀜).
 */
export type OpsCompanyProfile = { manual: true; base: string; branch: string; contact: string; phone: string; since: string; note: string; at: string; by: string };
export type OpsProfileInput = { base: string; branch: string; contact: string; phone: string; since: string; note: string };
export const OPS_PROFILE_MAX = { base: 60, branch: 30, contact: 20, phone: 20, note: 300 } as const;
/** 수동 등록·수정 결과 — similar = 비슷한 이름이 있어 한 번 더 확인(confirmSimilar 로 다시 보내면 등록) */
export type OpsManualCompanyResult =
  | { ok: true; company: OpsCompanyReg; text: string }
  | { ok: false; code: 'no_table' | 'no_sql' | 'db_error' | 'no_name' | 'invalid' | 'dup' | 'itas' | 'moves' | 'similar' | 'works' | 'not_found' | 'conflict' | 'locked'; error: string; similar?: string[]; company?: OpsCompanyReg };

// ───────── 통합 보고서(SQL 69 — it_ops_companies.branches · branch_log) ─────────

/** 묶은 지점 하나 — key = ITAS 업체 열쇠(company.ts), name = 보고서에 보이는 지점 이름(담당자가 고칠 수 있음), at·by = 묶은 때·사람 */
export type OpsBranch = { key: string; name: string; at: string; by: string };
/** 지점 연결 변경 한 번 — make 만듦 · add 지점 추가 · drop 지점 제외 · rename 지점 이름 · title 대표 계약 업체명 · end 통합 풂(지점이 대표만 남음) */
export type OpsBranchLog = { at: string; by: string; act: 'make' | 'add' | 'drop' | 'rename' | 'title' | 'end'; key: string; name: string; from?: string; to?: string };
export const OPS_BRANCH_LOG_LABEL: Record<OpsBranchLog['act'], string> = { make: '통합 등록', add: '지점 추가', drop: '지점 제외', rename: '지점 이름', title: '대표 계약 업체명', end: '통합 풂' };
export const OPS_BRANCHES_MAX = 40;
export const OPS_BRANCH_NAME_MAX = 60;
/** 등록창의 통합 보고서 하나 — 지점마다 ITAS 전체 기간 접수 건수 */
export type OpsGroupView = {
  key: string;
  name: string;
  active: boolean;
  rev: number;
  branches: (OpsBranch & { names: string[]; received: number; lastDate: string; reg: 'new' | 'active' | 'stopped' })[];
  /** 최근 것부터(최대 100) */
  log: OpsBranchLog[];
};
export type OpsGroupResult =
  | { ok: true; group: OpsGroupView | null; text: string }
  | { ok: false; code: 'no_table' | 'no_sql' | 'db_error' | 'no_name' | 'invalid' | 'works' | 'conflict' | 'not_found'; error: string };
export type OpsCompanyPatch = Partial<Pick<OpsCompanyReg, 'autoGenerate' | 'sendEnabled' | 'manager' | 'sendMethod' | 'recipient' | 'sendDay' | 'active'>>;
export const OPS_RECIPIENT_MAX = 100;
export const OPS_REASON_MAX = 200;

/** 등록창 목록 한 줄 — ITAS 에 접수 이력이 있는 업체(전체 기간) + 등록해 둔 업체 */
export type OpsCandidate = {
  key: string;
  name: string;
  names: string[];
  flag: OpsCompanyFlag;
  /** 이름이 서로를 품는 다른 업체(합치지 않음 — 사람이 확인) */
  similar: string[];
  /** 전체 기간 접수 건수 · 마지막 접수일 */
  received: number;
  lastDate: string;
  state: 'new' | 'active' | 'stopped';
  /** 손으로 등록한 업체(ITAS 접수 이력 없이) */
  manual?: true;
  /** 통합 보고서에 묶였으면 그 통합 보고서(대표 열쇠·이름) — rep = 이 업체가 대표 */
  group?: { key: string; name: string; rep: boolean };
};
export type OpsCandidatesResult =
  | { ok: true; rows: OpsCandidate[]; truncated: boolean; reportsTable: OpsTableState; companiesTable: OpsTableState; worksNames: 'ok' | 'error'; groups: OpsGroupView[]; branchesReady: boolean; profileReady: boolean }
  | { ok: false; code: 'no_table' | 'db_error'; error: string };
export type OpsRegisterResult =
  | { ok: true; added: number; resumed: number; already: number; skipped: number }
  | { ok: false; code: 'no_table' | 'db_error' | 'no_name' | 'invalid' | 'works'; error: string };
export type OpsCompanyResult =
  | { ok: true; company: OpsCompanyReg }
  | { ok: false; code: 'no_table' | 'db_error' | 'no_name' | 'invalid' | 'not_found' | 'conflict'; error: string; company?: OpsCompanyReg };
/** 업체 삭제(확인·실행 공용) — linked = AS 이력이나 저장된 보고서가 있어 안 지움(error 는 여러 줄) */
export type OpsDeleteResult =
  | { ok: true; name: string; rev: number }
  | { ok: false; code: 'linked' | 'denied' | 'not_found' | 'conflict' | 'unsure' | 'no_grant' | 'no_table' | 'db_error'; error: string };

// ───────── 변경·전송 기록(SQL 55) ─────────

export type OpsEvent = {
  id: string;
  kind: 'status' | 'send_state' | 'send' | 'edit';
  from: string;
  to: string;
  by: string;
  note: string;
  method: OpsSendMethod | '';
  fail: string;
  /** 전송 시각(send 만) */
  happenedAt: string | null;
  fields: string[];
  at: string;
};
export type OpsHistoryResult =
  | { ok: true; report: OpsReportRecord; events: OpsEvent[]; company: OpsCompanyReg | null }
  | { ok: false; code: 'no_table' | 'db_error' | 'not_found'; error: string };

/** 전송 상태 바꾸기 — waiting 대기로 · none 미전송으로 · sent/failed 결과 적기(sent 는 confirmed 가 true 일 때만) */
export type OpsSendInput = {
  to: OpsSendStatus;
  method?: OpsSendMethod | '';
  /** 한국 시각 'YYYY-MM-DDTHH:mm' */
  at?: string;
  fail?: string;
  note?: string;
  confirmed?: boolean;
  /** 전송 완료를 되돌릴 때의 사유 */
  reason?: string;
};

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
  send: OpsSend;
  /** 전송 칸·기록 표(SQL 55)가 있나 — 없으면 전송 기록·변경 이력을 못 씀 */
  manageReady: boolean;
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
      /** 저장된 보고서보다 나중에 고객 환경 파악을 고쳤나 — [자동 집계 다시 하기] 안내 */
      envNewer: boolean;
      /** 여는 김에 다시 취합해 저장했나 — why form = 예전 부록 모양이었음 · branches = 통합 보고서의 지점 구성이 바뀌었음, diff = 달라진 숫자 글('' = 숫자는 그대로). null = 안 바꿈 */
      renewed: { why: 'form' | 'branches'; diff: string } | null;
      /** 통합 보고서면 지금 묶인 지점(대표 먼저) · 지점 구성이 사본과 달라 아직 못 바꿨나 */
      group: { branches: { key: string; name: string }[]; stale: boolean } | null;
      /** 통합 보고서에 묶인 지점이면 그 통합 보고서 — 이 화면은 이 지점 접수만 보여 줌 */
      memberOf: { key: string; name: string } | null;
      reportsTable: 'ok' | 'no_table' | 'error';
      /** ITAS 접수 이력 없이 손으로 등록한 업체(SQL 71) — 보고서가 없으면 [수정]이 자동 취합 초안을 몰래 만들지 않고 고르게 함 */
      manualCompany: boolean;
      /** 등록·사용 중인 업체 — 빈 양식으로 작성은 이때만 */
      activeReg: boolean;
    }
  | { ok: false; code: 'bad_period' | 'not_found' | 'no_table' | 'db_error'; error: string };

export type OpsWriteResult =
  | { ok: true; report: OpsReportRecord }
  | { ok: false; code: 'no_table' | 'db_error' | 'conflict' | 'final' | 'not_found' | 'no_name' | 'invalid' | 'no_company' | 'denied' | 'exists'; error: string; report?: OpsReportRecord };

export type OpsGenerateCounts = {
  companies: number;
  created: number;
  refreshed: number;
  keptReviewed: number;
  keptFinal: number;
  /** 자동 생성을 꺼 둔 등록 업체 */
  skippedOff: number;
  /** 빈 양식으로 작성한 보고서라 자동 취합을 안 한 것 */
  keptBlank: number;
  failed: number;
};

export type OpsGenerateResult =
  | { ok: true; state: 'ok' | 'partial' | 'switch_off'; period: string; counts: OpsGenerateCounts; assetsState: 'ok' | 'error' }
  | { ok: false; code: 'busy' | 'no_table' | 'db_error' | 'bad_period' | 'no_name' | 'works' | 'no_targets'; error: string };
