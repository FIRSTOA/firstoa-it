/**
 * 고객 환경 파악(/customer-env — 매출증대) — 관리영역·질문·상태·글자 수 한도와 화면↔서버 모양(순수, import 없음).
 * 저장 = it_customer_env(업체 × 영역 한 줄) + it_customer_env_history(수정 이력) — SQL 순서표 52.
 * 업체 열쇠(companyKey) = lib/opsReport/company.ts nameCore(works 거래처명) — IT 운영 보고서(it_ops_reports.company_key)와 같은 열쇠 — 보고서가 이 점검을 읽어 감(lib/opsReport/env.ts).
 * **질문 id·상태 글자는 저장된 값** — 바꾸면 이미 저장한 점검과 끊김(문구만 바꿀 것). 질문을 더하면 lib/opsReport/env.ts NEXT_TEXT 에도 '다음 조치' 글을 더할 것.
 */

export const CE_AREAS = [
  { key: 'pc', label: 'PC·노트북' },
  { key: 'network', label: '네트워크' },
  { key: 'backup', label: '저장·백업·복구' },
  { key: 'account', label: '계정·권한' },
  { key: 'security', label: '보안·업데이트' },
  { key: 'software', label: '소프트웨어' },
] as const;
export type CeAreaKey = (typeof CE_AREAS)[number]['key'];
export const CE_AREA_KEYS: readonly CeAreaKey[] = CE_AREAS.map((a) => a.key);
export function isCeArea(v: unknown): v is CeAreaKey {
  return typeof v === 'string' && (CE_AREA_KEYS as readonly string[]).includes(v);
}
export function ceAreaLabel(key: CeAreaKey): string {
  return CE_AREAS.find((a) => a.key === key)?.label ?? key;
}

// ───────── 질문 ─────────

export const CE_ANSWERS = ['ok', 'bad', 'unknown'] as const;
export type CeAnswer = (typeof CE_ANSWERS)[number];
export const CE_ANSWER_LABEL: Record<CeAnswer, string> = { ok: '정상', bad: '문제 있음', unknown: '확인 못함' };

export type CeQuestion = {
  /** 저장되는 열쇠 — 바꾸지 말 것 */
  id: string;
  text: string;
  /** "있나요?" 질문처럼 정상의 뜻이 헷갈리는 것만 — 어떤 때 [정상]인지 */
  okWhen?: string;
  /** 문제 있음일 때 목록의 확인 내용 글자 */
  badText: string;
  /** 문제 있음의 무게 — action 실제 장애·업무 영향(조치 필요) · watch 추가 점검(주의) */
  severity: 'action' | 'watch';
  /** 확인 못함이어도 그 자체가 추가 점검 거리인 질문(복구 시험·백업 기록) — 나머지가 모두 정상이면 미점검이 아니라 주의 */
  unknownText?: string;
};

export const CE_QUESTIONS: Record<CeAreaKey, readonly CeQuestion[]> = {
  pc: [
    { id: 'power', text: '전원이 정상적으로 켜지나요?', badText: '전원 문제', severity: 'action' },
    { id: 'slow', text: '사용 중 느려짐이 있나요?', okWhen: '느려지지 않으면 정상', badText: '느려짐', severity: 'watch' },
    { id: 'error', text: '오류 화면이 발생하나요?', okWhen: '오류가 안 나면 정상', badText: '오류 화면', severity: 'action' },
  ],
  network: [
    { id: 'internet', text: '인터넷에 연결되나요?', badText: '인터넷 연결 문제', severity: 'action' },
    { id: 'share', text: '사내 공유폴더가 열리나요?', badText: '공유폴더 접속 문제', severity: 'action' },
  ],
  backup: [
    { id: 'storage', text: 'NAS·공유 저장장치에 접속되나요?', badText: '저장장치 접속 문제', severity: 'action' },
    { id: 'space', text: '저장공간 부족 알림이 있나요?', okWhen: '알림이 없으면 정상', badText: '저장공간 부족', severity: 'watch' },
    { id: 'configured', text: '백업이 설정되어 있나요?', badText: '백업 설정 없음', severity: 'watch' },
    { id: 'recent', text: '최근 백업 실행 기록을 확인했나요?', badText: '최근 백업 기록 없음', severity: 'watch', unknownText: '백업 기록 확인 필요' },
    { id: 'failed', text: '백업 실패 알림이 있나요?', okWhen: '알림이 없으면 정상', badText: '백업 실패', severity: 'action' },
    { id: 'restore', text: '복구 시험을 실시했나요?', badText: '복구 시험 필요', severity: 'watch', unknownText: '복구 시험 필요' },
  ],
  account: [
    { id: 'leavers', text: '퇴사자 계정이 정리되어 있나요?', badText: '퇴사자 계정 정리 필요', severity: 'watch' },
    { id: 'access', text: '공유폴더 접근 문제가 있나요?', okWhen: '문제가 없으면 정상', badText: '공유폴더 접근 문제', severity: 'action' },
  ],
  security: [
    { id: 'update', text: 'Windows 업데이트 오류가 있나요?', okWhen: '오류가 없으면 정상', badText: '업데이트 오류', severity: 'watch' },
    { id: 'antivirus', text: '백신 경고가 표시되나요?', okWhen: '경고가 없으면 정상', badText: '백신 경고', severity: 'watch' },
  ],
  software: [
    { id: 'windows', text: 'Windows가 정상적으로 실행되나요?', badText: 'Windows 실행 문제', severity: 'action' },
    { id: 'office', text: 'Office 등 업무용 프로그램이 실행되나요?', badText: '업무 프로그램 실행 문제', severity: 'action' },
    { id: 'reinstall', text: '프로그램 오류나 재설치 요구가 있나요?', okWhen: '없으면 정상', badText: '프로그램 오류·재설치', severity: 'watch' },
    { id: 'license', text: '라이선스 만료 안내가 표시되나요?', okWhen: '안내가 없으면 정상', badText: '라이선스 만료 안내', severity: 'watch' },
    { id: 'list', text: '업무 필수 프로그램 목록이 정리되어 있나요?', badText: '프로그램 목록 정리 필요', severity: 'watch' },
  ],
};

// ───────── 상태 ─────────

export const CE_STATUSES = ['good', 'watch', 'action', 'none'] as const;
export type CeStatus = (typeof CE_STATUSES)[number];
export const CE_STATUS_LABEL: Record<CeStatus, string> = { good: '양호', watch: '주의', action: '조치 필요', none: '미점검' };

// ───────── 칸 이름(영역마다 조금 다름 — 저장 칸은 vendor·model 로 같음) ─────────

export type CeFieldLabels = { unit: string; vendor: string; model: string; vendors: readonly string[]; warn?: string };
export const CE_FIELDS: Record<CeAreaKey, CeFieldLabels> = {
  pc: { unit: '장비', vendor: '제조사(벤더사)', model: '모델명', vendors: ['삼성', 'LG', 'HP', 'Dell', 'Lenovo', 'ASUS', 'Apple', '조립 PC'] },
  network: { unit: '장비', vendor: '제조사(벤더사)', model: '모델명', vendors: ['ipTIME', 'TP-Link', 'NETGEAR', 'ASUS', 'Cisco', 'KT', 'SK브로드밴드', 'LG유플러스'] },
  backup: { unit: '장비', vendor: '제조사(벤더사)', model: '모델명', vendors: ['Synology', 'QNAP', 'ipTIME', 'WD', 'Seagate', '윈도우 공유폴더'] },
  account: {
    unit: '서비스',
    vendor: '사용 서비스(제조사)',
    model: '모델명·요금제',
    vendors: ['Microsoft 365', 'Google Workspace', '네이버웍스', '카카오워크', 'NAS 계정'],
    warn: '비밀번호는 기록하지 마세요.',
  },
  security: { unit: '제품', vendor: '제조사(벤더사)', model: '제품명(모델명)', vendors: ['Microsoft', '안랩(V3)', '이스트시큐리티(알약)', 'ESET', 'Kaspersky'] },
  software: {
    unit: '프로그램',
    vendor: '제조사(벤더사)',
    model: '제품명·버전',
    vendors: ['Microsoft', '한글과컴퓨터', 'Adobe', 'Autodesk', '더존비즈온', '이스트소프트'],
    warn: '라이선스 키·시리얼 번호는 기록하지 마세요. 사진에 보이면 가리고 찍어 주세요.',
  },
};

// ───────── 장비·소프트웨어·사진 ─────────

export const CE_LICENSES = ['정품 확인', '구독', '확인 못함'] as const;
export type CeLicense = (typeof CE_LICENSES)[number];

/** 사진 한 장 — 파일은 비공개 저장소, 화면은 /api/customer-env/photo 로만 봄(주소를 저장하지 않음) */
export type CePhoto = { path: string; caption: string; at: string; by: string };

/** 장비(소프트웨어 영역은 프로그램) 하나. license·quantity·expiresOn 은 소프트웨어 영역만 */
export type CeDevice = {
  id: string;
  vendor: string;
  model: string;
  note: string;
  license: CeLicense | '';
  quantity: number | null;
  expiresOn: string;
  photos: CePhoto[];
};

export type CeAnswers = Record<string, CeAnswer>;

/** 담당자가 자동 판정을 바꾼 것 — 바꾼 사람·때·까닭 */
export type CeOverride = { status: CeStatus; reason: string; by: string; at: string };

/** 저장된 영역 하나 */
export type CeAreaRecord = {
  area: CeAreaKey;
  rev: number;
  answers: CeAnswers;
  content: string;
  checkedOn: string;
  checker: string;
  devices: CeDevice[];
  autoStatus: CeStatus;
  override: CeOverride | null;
  /** 보이는 상태 = 담당자가 바꾼 것 → 없으면 자동 판정 */
  status: CeStatus;
  /** 실제로 확인한 영역인가(점검 완료 수에 셈) */
  checked: boolean;
  updatedBy: string;
  updatedAt: string;
};

/** 화면이 보내는 영역 하나(서버가 cleanAreaInput 으로 다시 만듦) */
export type CeAreaInput = {
  answers: CeAnswers;
  content: string;
  checkedOn: string;
  checker: string;
  devices: (Omit<CeDevice, 'photos'> & { photos: { path: string; caption: string }[] })[];
  /** null = 자동 판정 그대로 */
  override: { status: CeStatus; reason: string } | null;
};

// ───────── 한도 ─────────

export const CE_NAME_MAX = 20;
export const CE_CONTENT_MAX = 200;
export const CE_VENDOR_MAX = 60;
export const CE_MODEL_MAX = 100;
export const CE_NOTE_MAX = 500;
export const CE_CAPTION_MAX = 100;
export const CE_REASON_MAX = 200;
export const CE_QUANTITY_MAX = 100_000;
export const CE_DEVICES_MAX = 30;
export const CE_PHOTOS_MAX = 10;
/** 한 장 크기(화면이 긴 변 1600px JPEG 로 줄여 보냄) */
export const CE_PHOTO_MAX_BYTES = 2 * 1024 * 1024;

// ───────── 화면 ↔ 서버 ─────────

/** 고를 수 있는 업체 — pc = 임대 중 데스크탑+노트북(임대리스트 읽기만, 못 이으면 null) · checked = 점검 완료 영역 수(저장한 적 없으면 null) */
export type CeCompany = { key: string; name: string; pc: number | null; checked: number | null; updatedAt: string };

export type CeTableState = 'ok' | 'no_table' | 'error';
export type CeCompanies = { list: CeCompany[]; works: 'ok' | 'error'; table: CeTableState };

/** 소프트웨어 계약 메뉴에서 읽은 것(읽기만 — 키·계정·관리자 정보는 읽지 않음) */
export type CeContract = { product: string; supplier: string; licenseLabel: string; subscription: boolean; quantity: number | null; renewsOn: string; endsOn: string; status: string };

export type CeLoadResult =
  | { ok: true; table: CeTableState; areas: CeAreaRecord[]; contracts: CeContract[]; contractsState: 'ok' | 'none' | 'error' }
  | { ok: false; error: string };

export type CeSaveResult =
  | { ok: true; record: CeAreaRecord; warn?: string }
  | { ok: false; code: 'no_name' | 'invalid' | 'secret' | 'conflict' | 'no_table' | 'error'; error: string; latest?: CeAreaRecord };

export type CeHistoryItem = { id: string; at: string; by: string; changes: string[]; reason: string };
export type CeHistoryResult = { ok: true; items: CeHistoryItem[] } | { ok: false; error: string };

export type CePhotoUploadResult = { ok: true; path: string } | { ok: false; code: string; error: string };
