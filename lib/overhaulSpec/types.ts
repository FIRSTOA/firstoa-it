/**
 * 오버홀 사양 — 타입만(실행 코드 없음, `import type` 만 → 화면·서버·Node 시험 같이 읽음).
 * 설계 docs/tasks/2026-12-10-spec-paste-overhaul.md — 맨 위 사용자 답 → §A M1~M20 → §3-3 액션 모양 → §4 V.
 *
 * ── 누가 무엇을 쓰나 ──
 *   순수(developer A): paste.ts(조각 나누기) · parse.ts(원문 → 부품) · summary.ts(부품 → 6조각·D~J 글자) · judge.ts(시리얼·기준일·판정·위치 검사) · mirrorPlan.ts(거울 계획)
 *   서버(developer B): store.ts · rawStore.ts · sheetSource.ts · sheetMirror.ts · apply.ts · source.ts · app/overhaul/actions.ts
 *   화면(디자인실): components/overhaul/* — 아래 "액션 입출력" 절의 타입만 보면 됨(원문·시트 ID·mirror_written 은 화면으로 안 감 — M15).
 *
 * 예시 값은 전부 가짜(A0001·OO상사·홍길동·S/N ABC0000000).
 */
import type {
  OverhaulCategory,
  OverhaulCol,
  OverhaulCollectCharset,
  OverhaulInboxDoneVia,
  OverhaulInboxProblem,
  OverhaulInboxRawFormat,
  OverhaulInboxState,
  OverhaulMirrorState,
  OverhaulRawFormat,
  OverhaulSerialCheck,
  OverhaulSource,
} from './config';
import type { OverhaulHideKind } from './hide';
import type { OverhaulOwner } from './owner';

// ═════════════════════════ 공통 ═════════════════════════

/** 표시 색 — good 초록 · warn 노랑 · bad 빨강 · muted 회색 */
export type OverhaulTone = 'good' | 'warn' | 'bad' | 'muted';

/** 사양 6조각 이름(lib/inventory/specLabel.ts SPEC_SLOTS 와 같은 글자) */
export type OverhaulSlotName = 'CPU' | '세대' | 'RAM' | 'SSD' | 'HDD' | '그래픽';

/**
 * 사양 6조각 — 길이 6 배열(CPU·세대·RAM·SSD·HDD·그래픽 순서). 자신 없는 조각 = '?'(summary.ts UNKNOWN_SLOT).
 * '?' 가 하나라도 있으면 spec_label 은 ''(IT재고 B 안 씀 — M4).
 */
export type OverhaulSlots = string[];

/** 부품 글자(시트 D~J = it_overhaul_specs os·cpu·board·memory·gpu·ssd·hdd). 못 읽은 칸은 '' */
export type OverhaulParts = {
  /** D `Windows 11 Pro` */
  os: string;
  /** E `인텔 코어 i5-12400F (12세대) 6코어 12스레드` */
  cpu: string;
  /** F 메인보드(제조사 및 모델) `OO전자 B660M-A` */
  board: string;
  /** G `삼성 DDR4-3200 8GB × 2 (총 16GB)` */
  memory: string;
  /** H 실제 그래픽 하나(외장 우선, 가상 어댑터 뺌) */
  gpu: string;
  /** I 첫 디스크 `모델 (표기 용량)` */
  ssd: string;
  /** J 둘째 디스크(하나뿐이면 '') */
  hdd: string;
};
export type OverhaulPartKey = keyof OverhaulParts;

// ═════════════════════════ paste.ts — 조각 나누기(M2·M3) ═════════════════════════

/** 조각 판 — DB raw_format 4종 + 'headless'(첫 머리말 앞 글 — 저장 안 함, 보여 주기만) */
export type PasteFormat = Exclude<OverhaulRawFormat, 'none'> | 'headless';

/** 조각 하나 — **서버 안에서만**(text 는 원문 — 브라우저·로그로 안 감) */
export type PasteBlock = {
  /** 붙인 글 안 순서(0~) — 화면·저장의 edits/skip 열쇠 */
  index: number;
  format: PasteFormat;
  /** 조각 원문(overhaulRawCanonical 적용 — raw_hash·raw_text 재료) */
  text: string;
  /** 원문 속 자산번호(`[자산번호]` 블록 첫 줄, 호스트네임 판은 호스트네임이 자산번호 꼴일 때만) — 없으면 '' */
  rawAssetId: string;
  /** 조각이 OVERHAUL_FIELD_MAX.raw_text(20,000자)를 넘음 — 저장 안 함 */
  tooLong: boolean;
};

/** 나누기 결과 — 전체 한도(400KB·40조각)를 넘거나 글이 비면 ok:false(쉬운 말 message) */
export type PasteSplitResult =
  | { ok: true; blocks: PasteBlock[] }
  | { ok: false; code: 'empty' | 'too_big' | 'too_many'; message: string };

// ═════════════════════════ parse.ts — 원문 → 읽은 값 ═════════════════════════

export type ParsedCpu = {
  /** WMI Name 그대로(공백 정리) */
  name: string;
  cores: number | null;
  threads: number | null;
};

export type ParsedMemoryModule = {
  /** 용량 GB(소수 가능 — 바이트로 적힌 판은 GiB 로 바꿈) */
  gb: number;
  /** 원문 제조사 글자(Samsung·SK Hynix·0x00CE … — 한글 바꾸기는 summary) */
  maker: string;
  /** 속도 MHz/MT(s) — 없으면 null */
  speed: number | null;
};

export type ParsedDisk = {
  model: string;
  /** Size(GB) 값(GiB 소수) — 못 읽으면 null */
  gib: number | null;
  /** 이름으로 본 종류 — 'hdd' 회전 디스크 · 'ssd' 그 밖 · 'excluded' USB·카드 리더·가상·외장 `SCSI Disk Device`(NVMe 아닌 것 — 칸에 안 셈) */
  kind: 'ssd' | 'hdd' | 'excluded';
};

export type ParsedGpu = {
  name: string;
  /** dgpu 외장 · igpu 내장 · arc 인텔 Arc 내장 · basic 기본 디스플레이 어댑터 · virtual 가상·원격 · unknown 모름 */
  kind: 'dgpu' | 'igpu' | 'arc' | 'basic' | 'virtual' | 'unknown';
  /** 외장이면 6조각 글자(3060·1660S·2060TI·A2000) */
  slot: string;
};

/**
 * 랜카드 하나(원문 `[MAC 주소]` 표 한 줄 — 2026-12-12 사용자 "맥아이피도 추가되었어").
 * IP 는 읽지 않음(사용자 답 — 원문에 없고, 있어도 공유기가 그날 준 값이라 기기 고정값이 아님).
 */
export type ParsedNic = {
  /** 어댑터 이름(`이더넷 2`·`Wi-Fi` …) — 없으면 '' */
  name: string;
  /** 'up' 쓰는 중 · 'down' 끊김 · '' 모름 */
  status: 'up' | 'down' | '';
  /** `AA:BB:CC:DD:EE:FF`(대문자, 구분자 `:` 로 통일) */
  mac: string;
};

/** 원문 하나를 읽은 결과(서버 안 — hostname 같은 값은 안 담음) */
export type ParsedRaw = {
  format: OverhaulRawFormat;
  /** 원문 속 자산번호(PasteBlock.rawAssetId 와 같은 규칙) */
  rawAssetId: string;
  /** `[시리얼 번호 (S/N)]` 첫 줄 그대로(앞뒤 공백만 뗌) — 없으면 '' */
  serialRaw: string;
  /**
   * 그 블록의 **둘째 줄부터**(2026-12-18 §11 — 메인보드·제품·자산태그 시리얼). 최대 5개·각 60자, 겹침 뺌.
   * 저장은 안 함(1차 — D23) — 시리얼 판정(judge.checkSerial)에 **같이** 넘겨 "하나라도 같으면 같은 기기"로 보는 데만 씁니다.
   */
  serialAlts: string[];
  /** 새 판·호스트네임 판·옛 판이 부품을 읽음(그 밖 = false — "칸을 직접 적어 주세요") */
  readable: boolean;
  boardMaker: string;
  boardModel: string;
  osCaption: string;
  osArch: string;
  cpu: ParsedCpu | null;
  memory: ParsedMemoryModule[];
  /** 메모리 합계 GB(정수로 떨어질 때만) — 못 읽으면 null */
  memoryTotalGb: number | null;
  gpus: ParsedGpu[];
  disks: ParsedDisk[];
  /**
   * 랜카드(`[MAC 주소]` 표) — 원문에 그 토막이 없거나 못 읽으면 []. 아래 `mac`(Apple 칩)과 **뜻이 다름**.
   * 못 읽는 판(other)에서도 읽음 — MAC 표는 판과 상관없이 같은 모양이고, 부품을 못 읽어도 MAC 은 쓸모가 있어서.
   */
  nics: ParsedNic[];
  /** 맥(Apple 칩) — 6조각 뜻이 달라 전부 '?'. 랜카드 MAC 주소(`nics`)와 헷갈리지 말 것 */
  mac: boolean;
};

// ═════════════════════════ summary.ts — 부품·6조각 ═════════════════════════

export type OverhaulSummary = {
  parts: OverhaulParts;
  slots: OverhaulSlots;
  /** '?' 조각 이름(DB spec_unknown) */
  unknown: OverhaulSlotName[];
  /** 6조각 글자('?' 있으면 '') — normalizeSlot 통과값 */
  specLabel: string;
  /** 구분(시트 C) — 품목을 알 때만 gubunFromLabel, 아니면 '' */
  gubun: string;
};

// ═════════════════════════ judge.ts — 입력(서버가 채움) ═════════════════════════

/** IT재고 줄에서 판정에 쓰는 칸 — lib/types.ts Asset 이 그대로 맞음(구조 타입) */
export type JudgeStockRow = {
  assetId: string;
  category: string;
  model: string;
  location: string;
  history: string;
  serialNo: string;
  specLabel: string;
  gubunCode: string;
};

/**
 * 반출 보고 기기 한 대(it_withdrawal_reports.units 의 한 항목 + 보고 회수일).
 * **보냄·시험 아님·취소 아님 보고만** 넣을 것(source.ts 가 거름). 같은 기기 판정 = 자산번호 열쇠 같음 또는 S/N 열쇠(serialKey 5자 이상·기본값 아님) 같음.
 */
export type JudgeWithdrawalUnit = {
  /** 보고 회수일 'YYYY-MM-DD'(report_date) */
  reportDate: string;
  assetId: string;
  serial: string;
};

/** 자산 이력 한 줄(asset_movements — 그 기기 번호 줄만) */
export type JudgeMovement = {
  /** moved_at(ISO, 시간대 있음) — 한국 날짜로 바꿔 씀 */
  movedAt: string;
  fromLocation: string | null;
  toLocation: string | null;
  memo: string;
};

/** 판정에 쓰는 오버홀 기록(그 기기의 가장 최근 것 하나 — M17) */
export type JudgeRecord = {
  overhaulDate: string | null;
  serialRaw: string;
  /**
   * 다른 자리에서 읽은 시리얼(2026-12-18 §11 — BIOS 말고 메인보드·제품·자산태그). **저장 시점에만** 채움(DB 에 없는 값).
   * 안 넘기면 예전과 똑같이 serialRaw 하나로만 봅니다.
   */
  serialAlts?: readonly string[];
  /** 기록 spec_label('' = 못 정함) */
  specLabel: string;
  /** 기록 asset_id(사람이 고친 번호 포함 — 저장된 값) */
  assetId: string;
  /** 원문 속 번호(미리보기·저장 때만 — 저장된 기록은 '' 로 넘겨도 됨) */
  rawAssetId?: string;
};

/** judge.ts judgeDevice 입력 — 한 기기(그 기기 가장 최근 기록 + 방금 읽은 IT재고 줄 + 반출 보고 기기들 + 자산 이력) */
export type JudgeDeviceInput = {
  record: JudgeRecord;
  /** IT재고 노트북·데스크탑 탭에서 찾은 줄(null = 없음·다른 탭·못 읽음 — 화면 구분은 OverhaulDeviceFind 로 따로) */
  stock: JudgeStockRow | null;
  /** 이 기기 후보 반출 기기(자산번호·S/N 으로 미리 좁혀도 되고 넓게 넣어도 됨 — 함수가 다시 맞춰 봄) */
  withdrawals: readonly JudgeWithdrawalUnit[];
  /** 이 기기 자산 이력 줄 */
  movements: readonly JudgeMovement[];
  /** 한국 날짜 오늘 'YYYY-MM-DD'(kstTodayOf) */
  today: string;
  /**
   * IT재고 **노트북·데스크탑 탭**에 같은 자산번호가 몇 줄인가(`OverhaulInventory.pcKeyCount`).
   * 2 이상이면 `pcByKey` 가 **먼저 온 탭 줄만** 담아(first-wins) 엉뚱한 줄과 견주고 엉뚱한 줄에 쓰게 됩니다
   * → 사양·위치를 잠그고 `확인 필요` 한 줄로만 둡니다(2026-12-19 설계 D3).
   * **안 넘기면 예전과 글자까지 같음** — 붙여넣기 미리보기·CMD 길은 그대로(CMD 는 이미 `dup_asset` 보류).
   */
  pcCount?: number;
};

// ═════════════════════════ judge.ts — 결과 ═════════════════════════

/** 시리얼 판정(V10) */
export type SerialCheck = {
  /** DB serial_check 값과 같은 글자('' 는 쓰지 않음 — not_found 로) */
  state: Exclude<OverhaulSerialCheck, ''>;
  tone: OverhaulTone;
  /** different 면 true — 그 기기 IT재고 쓰기(B·J) 전부 막음 */
  blocksStock: boolean;
  /** 화면 짧은 글 `시리얼 같음` `시리얼 확인 불가(조립PC 기본값)` … */
  text: string;
};

/** 원문 번호 ↔ 쓰는 번호(V9·R3) — 다르면 노랑(저장은 됨) */
export type AssetIdCheck = {
  state: 'same' | 'edited' | 'no_raw';
  tone: OverhaulTone;
  text: string;
};

/** 기준일(들어온 날) 근거 — V12 + Q3 */
export type BaseDateSource =
  /** 반출 보고 회수일(자산번호 또는 S/N 열쇠 같음) */
  | 'withdrawal'
  /** IT재고 비고 `yy.mm.dd … 회수` 토막 */
  | 'recovery_tail'
  /** IT재고 비고 마지막 출고 토막 `yy.mm.dd 업체`(회수 아님) */
  | 'ship_tail'
  /** 자산 이력: 임대중 → 다른 곳 이동 · '신규 등록'(한국 날짜) */
  | 'movement';

export type BaseDate = {
  /** 'YYYY-MM-DD' — 아래 후보 중 가장 늦은 날 */
  date: string;
  source: BaseDateSource;
  /** 화면 글 `반출 12-02 보고` `비고 회수 12-02` `비고 출고 11-20` `이력 입고 11-20` */
  label: string;
  /** 같은 날이거나 앞선 다른 근거들(늦은 순, 최대 4) — 화면 펼침용 */
  others: { date: string; source: BaseDateSource; label: string }[];
};

/**
 * 오버홀 끝 판정(V13 + V11 날짜 이상)
 *  done = 오버홀일 > 기준일 · same_day = 같은 날(노랑, 위치 적기에 넣음) · before = 오버홀이 기준일보다 앞(오버홀 기다림 — 숫자만)
 *  unknown_base = 기준일 모름(확인 필요) · no_date = 오버홀 날짜 없음 · bad_date = 오늘보다 뒤(날짜 이상)
 */
export type VerdictState = 'done' | 'same_day' | 'before' | 'unknown_base' | 'no_date' | 'bad_date';
export type Verdict = {
  state: VerdictState;
  tone: OverhaulTone;
  /** `반출 12-02 보고 → 오버홀 12-09 = 오버홀 끝` 같은 한 줄 */
  text: string;
};

/**
 * 위치 적기 대상인지(V14). place = 대상.
 * reason(대상 아님 이유): not_pc 노트북·데스크탑 아님 · rented 임대중 · sold 판매 · disposed 폐기 · shelf 이미 선반 · other_location 그 밖 위치 글자
 *   · reshipped 오버홀 뒤 다시 나감 · serial_different 시리얼 다름 · waiting 오버홀 기다림(before) · bad_verdict no_date·bad_date · not_found IT재고에 없음
 */
export type PlaceReason =
  | 'ok'
  | 'not_found'
  | 'not_pc'
  | 'rented'
  | 'sold'
  | 'disposed'
  | 'shelf'
  | 'other_location'
  | 'reshipped'
  | 'serial_different'
  | 'waiting'
  | 'bad_verdict';
export type PlaceCheck = {
  place: boolean;
  reason: PlaceReason;
  /** parseLocationStatus_ 결과 상태(상품화준비중·수리중·미정·임대중·상품화완료·판매·폐기·기타) */
  locationStatus: string;
  text: string;
};

/** 판 목록 나눔(§5 칩) — 한 기기가 place 와 specDiff 에 같이 들 수 있음 */
export type DeviceLists = {
  /** 위치 적기 */
  place: boolean;
  /** 사양 다름(기록 6조각 ≠ IT재고 B — 시리얼 다름 빼고) */
  specDiff: boolean;
  /** 확인 필요(시리얼 다름 · 재고 쪽 위치인데 오버홀 뒤 출고 기록 · 재고 쪽 위치인데 날짜 없음/이상) */
  check: boolean;
  /** 오버홀 기다림(before — 목록 말고 숫자만) */
  waiting: boolean;
  /**
   * 참고만(사람이 할 일 없음 — 팀장 결정 2026-12-10): 지금 임대중인데 오버홀 기록이 기준일보다 늦음(done).
   * 예전에 손으로 출고해 비고 꼬리가 없는 기기들 — 화면은 접힌 "참고: 임대중인데 오버홀 기록이 더 늦음 n대"로만. check 에는 안 넣음.
   */
  rentedLater: boolean;
};

/** judge.ts judgeDevice 결과 — 판(OverhaulDeviceView)·미리보기(PasteBlockView)가 같이 씀 */
export type DeviceJudgement = {
  serial: SerialCheck;
  assetId: AssetIdCheck;
  base: BaseDate | null;
  verdict: Verdict;
  /** 비고에 오버홀일 이상 날짜의 회수 아닌 토막 날짜('YYYY-MM-DD', 가장 늦은 것) — '' = 없음 */
  reshipped: string;
  placeCheck: PlaceCheck;
  /** 기록 사양이 6조각 다 있고 IT재고 B 와 다름 */
  specDiffers: boolean;
  /** 자산번호가 노트북·데스크탑 탭에 두 줄 이상 — 앱이 어느 줄인지 못 골라 넣기를 잠금(2026-12-19 D3) */
  dupAsset: boolean;
  /** `☑ IT재고 사양도 바꾸기` 기본값(V16·R10): done·사양 다름·IT재고 B 가 6조각(또는 빔)·시리얼 다름 아님 */
  specToStockDefault: boolean;
  lists: DeviceLists;
  /** 확인 필요 이유 짧은 글(화면 그대로) */
  checkReasons: string[];
};

/** 위치 값 검사(V15) */
export type PlaceLocationCheck = { ok: true; location: string } | { ok: false; error: string };

// ═════════════════════════ mirrorPlan.ts — 거울 계획(M10·M11·M13) ═════════════════════════

/** 시트 줄 하나(values.get A1:S 결과 — rowNumber 는 시트 줄 번호 1-based, cells 는 A~S 글자 19칸, 모자라면 '') */
export type SheetRow = {
  rowNumber: number;
  cells: string[];
};

/** 시트 줄 지문 재료(mirrorPlan.sheetRowFingerprint) */
export type SheetRowFingerprint = {
  rowNumber: number;
  /** overhaulAssetKey(B, 비면 원문 번호) */
  assetKey: string;
  /** A 글자(앞뒤 공백 뗌) */
  dateText: string;
  rawHash: string;
  fingerprint: string;
};

/** 거울에 쓸 기록(앱 DB 기록 + 원문) — 서버 안에서만 */
export type MirrorRecord = {
  id: string;
  assetId: string;
  overhaulDate: string | null;
  gubun: string;
  os: string;
  cpu: string;
  board: string;
  memory: string;
  gpu: string;
  ssd: string;
  hdd: string;
  power: string;
  caseName: string;
  worker: string;
  specLabel: string;
  serialRaw: string;
  /** MAC 주소(시트 R 'MAC IP', 2026-12-12) — 머리줄 R1 이 준비됐을 때만 씀(config.macColumnReady) */
  macAddress: string;
  /** 원문(N) — 새 줄에만 씀. 이미 있는 줄 N 은 안 씀(M11) */
  rawText: string;
  /** sha256(overhaulRawCanonical(rawText)) */
  rawHash: string;
  /** 이미 연결된 시트 줄 지문(없으면 null) */
  sheetFingerprint: string | null;
  /** 앱이 시트에 마지막으로 쓴 값(mirror_written — N·O·R·S 없음) */
  mirrorWritten: Partial<Record<OverhaulCol, string>>;
};

/** 칸 하나 쓰기 */
export type MirrorCellWrite = { col: OverhaulCol; value: string };

/**
 * 기록 하나의 거울 계획.
 *  new_row  = 맨 아래 빈 줄에 새 줄(values = A~Q 17칸, config newRowValues) — fingerprint = 새 줄 지문(쓴 뒤 sheet_fingerprint)
 *             extraCells = 그 줄에 **한 칸씩 따로** 쓸 칸(지금은 R MAC IP 뿐 — 새 줄 범위 A:Q 밖이라. 비었으면 추가 쓰기 없음)
 *  fill     = 이미 있는 줄 칸 채우기(cells 가 빈 배열이면 쓸 것 없음 = 그대로 done) — link = 지문 없이 같은 기기·날짜·원문 줄을 찾아 이은 것
 *  refuse   = 안 씀(code — mirror_note 에 그대로, 값 없음)
 * written = 쓴 뒤 mirror_written 에 넣을 값(이전 값 + 이번에 쓴 칸, N 없음).
 * conflicts = 사람이 다른 글자를 적어 안 쓴 칸 이름(M11 — 값은 안 남김).
 */
export type MirrorPlan =
  | {
      kind: 'new_row';
      recordId: string;
      rowNumber: number;
      values: string[];
      extraCells: MirrorCellWrite[];
      fingerprint: string;
      written: Partial<Record<OverhaulCol, string>>;
    }
  | {
      kind: 'fill';
      recordId: string;
      rowNumber: number;
      link: boolean;
      fingerprint: string;
      cells: MirrorCellWrite[];
      conflicts: OverhaulCol[];
      written: Partial<Record<OverhaulCol, string>>;
      /** 같은 지문 줄이 둘 이상(맨 아래 줄에 씀) */
      duplicateRows: boolean;
    }
  | {
      kind: 'refuse';
      recordId: string;
      /** no_key 번호·날짜 없음 · no_raw 원문 없음(새 줄 못 만듦) · row_gone 이어 둔 줄이 시트에서 사라짐 · too_long 칸이 시트 한 칸 한도(50,000자) 넘음 */
      code: 'no_key' | 'no_raw' | 'row_gone' | 'too_long';
    };

/** 여러 기록 한 번에 계획 — 새 줄은 맨 아래부터 차례로. appendRows = 격자에 더해야 할 줄 수(appendDimension) */
export type MirrorBatchPlan = {
  plans: MirrorPlan[];
  /** 새 줄이 들어갈 첫 줄 번호(마지막 값 있는 줄 + 1) */
  firstNewRow: number;
  appendRows: number;
};

// ═════════════════════════ 액션 입출력(§3-3 — app/overhaul/actions.ts, 화면이 이것만 봄) ═════════════════════════

/** IT재고에서 찾은 기기(노트북·데스크탑 탭만 — V9) */
export type OverhaulStockView = {
  category: '노트북' | '데스크탑';
  model: string;
  /** IT재고 A 구분 */
  gubun: string;
  location: string;
  /** IT재고 B */
  specLabel: string;
  /**
   * IT재고 시리얼 **전체 글자**(2026-12-18 D6 — 원문 시리얼은 이미 화면에 가므로, 가리면 "어디서 갈리는지"를 못 봄).
   * 밖으로 나가는 창구(영업웹 it-device/1)는 여전히 **안 보냄** — 거기에 넣지 말 것. 없으면 ''(옛 응답).
   */
  serialNo?: string;
};

/**
 * IT재고 찾기 결과 — read_failed = 그 품목 탭을 못 읽음(없음으로 안 봄).
 * **foreign = 남의 기기라 IT재고를 아예 안 봤음**(2026-12-16) — "있음/없음"이 아니라 "대조하지 않음"입니다.
 * 번호가 우리 번호와 겹쳐도 그 기기 정보가 섞이지 않게, prepare.ts 가 findOverhaulDevice 를 건너뜁니다.
 */
export type OverhaulDeviceFind = 'found' | 'not_found' | 'not_pc' | 'read_failed' | 'foreign';

/** 같은 기기·같은 날 기록(M6) — same = 같은 원문(이미 저장됨) · different_raw = 다른 원문(`☐ 나중 것으로 바꾸기`) */
export type OverhaulExisting = 'none' | 'same' | 'different_raw';

/** ① 미리보기 입력 — 원문은 화면이 들고 있다가 저장 때 다시 보냄 */
export type OverhaulPreviewInput = { text: string; date: string; worker: string };

/** 미리보기 조각 하나(원문 없음 — M15) */
export type PasteBlockView = {
  index: number;
  format: PasteFormat;
  /** 원문 속 번호(사람이 고칠 수 있음 — 처음 값). **남의 기기도 번호를 가짐**(사용자 답 Q4 — 안 버림) */
  assetId: string;
  /**
   * 우리 기기 / 남의 기기(2026-12-16 — 서버 판정 owner.ts decideOwner, 처음 값은 원문 `[업체명]` 이 있는지).
   * 없으면 'ours'(C6 액션이 채우기 전 옛 응답).
   */
  owner?: OverhaulOwner;
  /** 업체명 — 남의 기기일 때만 값이 있음(우리 기기는 늘 '') */
  vendorName?: string;
  parts: OverhaulParts;
  slots: OverhaulSlots;
  /** '?' 조각 이름 */
  unknown: OverhaulSlotName[];
  /** 구분(품목 알 때만) */
  gubun: string;
  /** 원문 S/N 줄(시리얼은 화면에 보여도 됨 — 사람이 대조) */
  serialRaw: string;
  /** MAC 주소 한 칸 글자(2026-12-12 — 앱 DB mac_address·시트 T 에 그대로 들어갈 값). 없으면 '' */
  macAddress: string;
  device: OverhaulDeviceFind;
  stock?: OverhaulStockView;
  serial: SerialCheck;
  existing: OverhaulExisting;
  /** 한 번에 붙인 것끼리 번호 겹침(M3 — 뒤 것만 true, 저장 안 함) */
  duplicateInPaste: boolean;
  verdict: Verdict;
  base: BaseDate | null;
  reshipped: string;
  specDiffers: boolean;
  specToStockDefault: boolean;
  /** 위치 적기 대상인지(V14) — place=false 면 화면이 위치 칸 대신 이유만 보여 줌 */
  place: PlaceCheck;
  /** 추천 선반(place 일 때만 채움, 최대 OVERHAUL_SHELF_HINT_COUNT 개) */
  shelfHints: string[];
  /**
   * 저장 못 하는 조각 이유: headless 머리 없는 글 · too_long 20,000자 넘음 · no_asset_id 번호 없음(**우리 기기만** — 남의 기기는 번호가 없어도 됨)
   *  · unreadable 부품 못 읽음(칸을 직접 적으면 저장됨) · no_vendor 남의 기기인데 업체명이 빔(2026-12-16)
   */
  problem: '' | 'headless' | 'too_long' | 'no_asset_id' | 'unreadable' | 'no_vendor';
  /**
   * `왜 다른지 보기` 창에 쓸 값(2026-12-18 2차 — **추가 읽기 0**, 미리보기가 이미 읽은 값으로 서버가 만듦).
   * 남의 기기·IT재고에서 못 찾은 줄에는 없음.
   */
  confirm?: OverhaulConfirmView;
};

export type OverhaulPreviewResult =
  | { ok: true; blocks: PasteBlockView[]; inventoryFailed: string[] }
  | { ok: false; error: string };

/** ② 저장 — 사람이 고친 칸(index 별) */
export type OverhaulSaveEdit = {
  index: number;
  assetId?: string;
  /**
   * 🏷 우리 기기 / 🏢 남의 기기 칩(2026-12-16). 없으면 서버가 원문 `[업체명]` 으로 판정.
   * **서버는 이 값을 그대로 믿지 않고 owner.ts decideOwner 로 다시 판정합니다**('ours' 면 업체명을 비움).
   */
  owner?: OverhaulOwner;
  /** 🏢 업체명 칸 — 남의 기기면 필수(60자). 우리 기기면 서버가 비움 */
  vendorName?: string;
  slots?: string[];
  parts?: Partial<OverhaulParts>;
  power?: string;
  caseName?: string;
  /** 소요시간 — 사람이 적은 글 그대로(서버가 workTime.parseWorkTime 으로 다시 읽음). 빈 칸·없음 = 안 적음(이미 적힌 값은 그대로) */
  workTime?: string;
  /** 선반 위치 — 사람이 적은 글 그대로(서버가 judge.checkPlaceLocation 으로 다시 검사). 빈 칸·없음 = 위치 안 씀(필수 아님) */
  location?: string;
  /** 같은 날 다른 원문 기록을 이 값으로 바꾸기(M6) */
  replaceSameDay?: boolean;
  /** IT재고 B 도 바꾸기(스위치 켜졌을 때만 실제로 씀) */
  specToStock?: boolean;
  /**
   * `왜 다른지 보기` 창에서 사람이 체크한 막이(2026-12-18 D7·D18 — `serial`·`sold`·`disposed`·`reshipped`).
   * **seen 과 짝**: 서버(apply.ts)가 방금 읽은 값과 글자가 같을 때만 통과시키고, 아니면 통째로 무시합니다(§7-3).
   */
  overrides?: string[];
  /** 그 창이 보여 준 두 시리얼·IT재고 위치 — 없으면 overrides·fixSerial 둘 다 안 통함 */
  seen?: OverhaulSeenValues;
  /** `IT재고 시리얼도 이 번호로`(D19) — **값은 안 보냄**(서버가 그 기록 serial_raw 를 씀) */
  fixSerial?: boolean;
};

export type OverhaulSaveInput = {
  text: string;
  date: string;
  worker: string;
  edits: OverhaulSaveEdit[];
  /** 저장 안 할 조각 index */
  skip: number[];
};

/** 시트 거울 결과(기록 하나) — off = 스위치 꺼짐(앱에만 저장) */
export type MirrorResult = {
  state: 'done' | 'off' | 'pending' | 'writing' | 'conflict' | 'error';
  /** conflict 칸 이름(값 없음) */
  conflicts?: OverhaulCol[];
  text: string;
};

/** IT재고 쓰기 결과(기기 하나, B 또는 J) — off = 스위치 꺼짐 */
export type StockResult = {
  state: 'written' | 'same' | 'off' | 'skipped' | 'refused' | 'error' | 'stopped';
  text: string;
};

export type OverhaulSaveRow = {
  index: number;
  saved: 'new' | 'updated' | 'already' | 'skipped' | 'failed';
  recordId?: string;
  reason?: string;
  mirror?: MirrorResult;
  stockSpec?: StockResult;
  /** 위치를 적었을 때만 — IT재고 J 쓰기 결과 */
  stockPlace?: StockResult;
  /** `IT재고 시리얼도 이 번호로`를 켰을 때만 — 시리얼 칸 쓰기 결과(2026-12-18) */
  stockSerial?: StockResult;
  /** 소요시간을 적었을 때만 — written · no_column(SQL 블록 B 전) · failed */
  workTime?: { state: 'written' | 'no_column' | 'failed'; text: string };
};

export type OverhaulSaveResult = { ok: true; results: OverhaulSaveRow[] } | { ok: false; error: string };

/** 시트 상태 줄(§5-5) */
export type OverhaulSheetStatus = {
  /** off = 스위치·환경값 꺼짐 · ok · header = 머리줄 다름(V4★ — 들여오기·거울 멈춤) · failed = 읽기 실패 */
  state: 'off' | 'ok' | 'header' | 'failed';
  message: string;
  /** 시트 데이터 줄 수(머리줄 뺌) */
  rows: number;
  /** 모르는 줄(들여올 줄) 수 */
  importable: number;
  /** 이번에 저절로 들여온 줄 수 */
  imported: number;
  /** 시트와 앱이 같은 날 다른 원문(들여오지 않음 — 확인 필요) */
  rawConflicts: number;
};

/** 판 기기 한 대(노트북·데스크탑 — 그 기기 가장 최근 기록 기준) */
export type OverhaulDeviceView = {
  assetId: string;
  category: '노트북' | '데스크탑';
  model: string;
  gubun: string;
  location: string;
  /** IT재고 B */
  stockSpecLabel: string;
  recordId: string;
  overhaulDate: string | null;
  worker: string;
  /** 기록 6조각('' = 못 정함) */
  specLabel: string;
  serialRaw: string;
  serial: SerialCheck;
  base: BaseDate | null;
  verdict: Verdict;
  reshipped: string;
  placeCheck: PlaceCheck;
  specDiffers: boolean;
  specToStockDefault: boolean;
  lists: DeviceLists;
  checkReasons: string[];
  /** 자산번호가 노트북·데스크탑 탭에 두 줄 이상 — 넣기를 잠그고 '🔢 자산번호 바꾸기' 로 안내(2026-12-19 D3) */
  dupAsset: boolean;
  /** 시트 거울 전환기 — IT재고 O~Y 가 다른(더 아래) 시트 줄을 봄(M12) */
  sheetBottomDiffers: boolean;
  /** 추천 선반(최대 3) */
  shelfHints: string[];
  /**
   * 그 기록의 updated_at 글자 그대로(2026-12-16) — 줄 치우기·되돌리기 때 **그대로 다시 보냄**(.eq 동시 수정 확인).
   * 없으면 ''(옛 응답) → 화면이 치우기 단추를 막음.
   */
  updatedAt?: string;
  /**
   * 지금 치워 둔 칩(설계 §3) — **치운 까닭이 그대로일 때만** 담김(까닭이 달라지면 저절로 다시 떠서 비어 있음).
   * 그 칩은 lists 에서 false 로 빠져 있음. 비었으면 안 보냄.
   */
  hidden?: OverhaulHiddenView[];
  /**
   * 칩마다 지금 까닭 지문(hide.ts hiddenKeyOf) — 화면이 치울 때 **본 그대로** 돌려보냄.
   * 지문이 낡았으면 그 줄은 다음 읽기에서 저절로 다시 뜸(덜 숨기는 쪽이 안전).
   */
  hideKeys?: Partial<Record<OverhaulHideKind, string>>;
  /**
   * `왜 다른지 보기` 창에 쓸 값(2026-12-18 2차 — `사양 다름`·`확인 필요` 목록).
   * 판을 읽을 때 **이미 읽은 값으로** 서버가 만듦 — 단추를 눌러도 구글시트·DB 를 더 읽지 않음(§3-3).
   */
  confirm?: OverhaulConfirmView;
};

/** 치워 둔 쪽지 한 장(화면 — 숨긴 목록에 어느 칩·언제·누가·왜) */
export type OverhaulHiddenView = {
  kind: OverhaulHideKind;
  /** 치운 때(ISO) */
  at: string;
  /** 치운 사람('' = 모름) */
  by: string;
  /** 저절로 붙은 까닭 칩 */
  why: string;
};

/** 최근 기록 한 줄(원문·mirror_written 없음) */
export type OverhaulRecordView = {
  id: string;
  assetId: string;
  /**
   * 우리 기기 / 남의 기기(2026-12-16). 없으면 'ours'(C6 액션이 채우기 전 옛 응답·SQL 블록 E 전 DB).
   * 남의 기기는 목록에서 `🏢 업체명 · 번호` 로 보이고 시트 칸은 `시트 안 씀`·🔁 숨김(§9-2).
   */
  owner?: OverhaulOwner;
  /** 업체명 — 남의 기기일 때만 값이 있음 */
  vendorName?: string;
  overhaulDate: string | null;
  category: OverhaulCategory;
  gubun: string;
  specLabel: string;
  specUnknown: string[];
  /** MAC 주소 한 칸 글자(2026-12-12). SQL 블록 C 전이거나 안 읽혔으면 '' */
  macAddress: string;
  worker: string;
  source: OverhaulSource;
  rawFormat: OverhaulRawFormat;
  serialCheck: OverhaulSerialCheck;
  mirrorState: OverhaulMirrorState;
  /** code·칸 이름만 */
  mirrorNote: string;
  placedLocation: string;
  placedAt: string | null;
  stockSpecAt: string | null;
  voidedAt: string | null;
  voidReason: string;
  createdAt: string;
  /** DB updated_at 글자 그대로(취소할 때 .eq) */
  updatedAt: string;
  /** 소요시간(분) — null = 안 적음(또는 SQL 블록 B 전) */
  workMinutes: number | null;
};

/**
 * 기록 찾기 결과(2026-12-17 — 자산번호·업체명·시리얼로 전 기간). 줄 모양은 최근 기록과 같음(OverhaulRecordView).
 * code = 'ok' · 'short'(두 글자 미만 — DB 를 안 읽음) · 'guard' · 'no_config' · 'missing_table' · 그 밖은 DB code 만.
 */
export type OverhaulSearchResult = {
  ok: boolean;
  code: string;
  /** 사람에게 보여 줄 한 줄('' = 보여 줄 말 없음) */
  message: string;
  rows: OverhaulRecordView[];
  /** 더 있는데 잘라서 보여 줌 — 화면이 "더 좁혀서 찾아 주세요" */
  capped: boolean;
};

export type OverhaulBoardResult =
  | {
      ok: true;
      readAt: string;
      sheet: OverhaulSheetStatus;
      inventoryFailed: string[];
      devices: OverhaulDeviceView[];
      recent: OverhaulRecordView[];
      mirrorPending: number;
      /** hidden = 치워 둔 쪽지 수(0이어도 칩은 늘 보임 — 설계 §7-1) */
      counts: { place: number; specDiff: number; check: number; waiting: number; importable: number; hidden?: number };
      /** 소요시간 칸 — ready · no_column(SQL 블록 B 전 — 적기 숨김) · read_failed(못 읽음 — 이번엔 '-') */
      workTimeColumn: 'ready' | 'no_column' | 'read_failed';
      /** 줄 치우기 칸 — no_column(SQL 순서표 56번 = 블록 F 전)이면 치우기 단추 자리에 안내만. 없으면 'ready' 로 봄 */
      hideColumn?: 'ready' | 'no_column';
    }
  | { ok: false; error: string };

/** 📥 시트 기록 들여오기(한 번에 OVERHAUL_IMPORT_BATCH 줄씩) */
export type OverhaulImportResult =
  | { ok: true; imported: number; linked: number; rawConflicts: number; failed: number; remaining: number }
  | { ok: false; error: string };

/**
 * ④ 위치 적기(+ 2026-12-17 부터 `사양 다름` 목록의 사양만 쓰기 — 빈 위치).
 * 2026-12-18 2차: 막이를 사람이 보고 뚫은 줄은 `overrides`·`seen`(짝) 을 같이 보냄 — 서버가 방금 읽은 값과 글자가 같을 때만 통함(§7-3).
 * `by` = 확인한 사람(자산 이력 메모 꼬리에만 — 본인 확인이 아님).
 */
export type OverhaulPlaceInput = {
  devices: {
    assetId: string;
    location: string;
    spec?: boolean;
    overrides?: string[];
    seen?: OverhaulSeenValues;
    fixSerial?: boolean;
    /**
     * 2026-12-19 W-B — `🔎 기록 찾기` 줄에서 왔을 때만 그 **기록 줄 id**.
     * 서버가 "지금도 그 기기의 가장 새 활성 기록인가"를 다시 보고, 아니면 그 기기만 거절합니다(D11).
     * **안 넘기면 예전과 글자까지 같음** — 판 세 목록·묶음은 안 넘깁니다.
     */
    recordId?: string;
  }[];
  by?: string;
};
export type OverhaulPlaceRow = { assetId: string; location: StockResult; spec?: StockResult; serial?: StockResult };
export type OverhaulPlaceResult =
  | { ok: true; results: OverhaulPlaceRow[]; /** 429·시간 부족으로 멈춤 — 남은 기기 수 */ stopped: number }
  | { ok: false; error: string };

/** ⑤ 거울 다시 */
export type OverhaulRetryMirrorInput = { ids?: string[] };
export type OverhaulRetryMirrorResult =
  | { ok: true; done: number; conflict: number; error: number; pending: number }
  | { ok: false; error: string };

/** ⑤ 기록 취소(진짜 삭제 없음 — M19) */
export type OverhaulVoidInput = { id: string; updatedAt: string; reason: string; by: string };
export type OverhaulVoidResult =
  | { ok: true; /** 시트에 이미 쓴 줄이 있음 — "시트 줄은 사람이 지워 주세요" */ sheetRowLeft: boolean }
  | { ok: false; error: string; conflict?: boolean };

/**
 * ③ 기기 목록 줄 치우기·되돌리기(2026-12-16 — 설계 docs/tasks/2026-12-16-overhaul-list-dismiss.md).
 * **목록에서만 숨김** — 오버홀 기록·구글시트·IT재고·영업웹에 한 글자도 안 씀. 규칙은 lib/overhaulSpec/hide.ts.
 */
export type OverhaulHideRowInput = {
  /** 그 기기의 가장 최근 기록 id(OverhaulDeviceView.recordId) */
  recordId: string;
  /** 화면이 본 updated_at 글자 그대로 */
  updatedAt: string;
  /** 화면이 본 까닭 지문(OverhaulDeviceView.hideKeys[kind]) — 없으면 '' */
  key?: string;
};

export type OverhaulHideInput = {
  kind: OverhaulHideKind;
  rows: OverhaulHideRowInput[];
  /** 치운 사람(로그인 이름이 있으면 서버가 그것을 씀) */
  by?: string;
};

export type OverhaulUnhideInput = {
  rows: { recordId: string; kind: OverhaulHideKind; updatedAt: string }[];
};

/** 줄 하나 결과 — conflict 면 화면은 쓴 글을 지우지 말고 "🔄 다시 읽기"만 안내 */
export type OverhaulHideRow = {
  recordId: string;
  kind: OverhaulHideKind;
  state: 'ok' | 'conflict' | 'not_found' | 'foreign' | 'failed';
  /** ok 면 새 updated_at(그 줄을 바로 되돌릴 수 있게) */
  updatedAt?: string;
  /** 치우기가 ok 면 방금 붙은 쪽지(화면이 다시 읽지 않고 `숨긴 것` 목록에 바로 보여 줌) */
  note?: OverhaulHiddenView;
  text?: string;
};

export type OverhaulHideResult =
  | {
      ok: true;
      results: OverhaulHideRow[];
      /** 치운(또는 되돌린) 줄 수 */
      done: number;
      /** 한 번에 다룰 수 있는 수를 넘어 안 한 줄 수 */
      stopped: number;
    }
  | { ok: false; error: string; /** SQL 56번(블록 F) 전 — 치우기 단추만 막힘 */ noColumn?: boolean };

/** 최근 기록 소요시간 적기·고치기(text 빈 칸 = 지우기) */
export type OverhaulWorkTimeInput = { id: string; updatedAt: string; text: string };
export type OverhaulWorkTimeResult =
  | { ok: true; minutes: number | null; updatedAt: string }
  | { ok: false; error: string; conflict?: boolean; noColumn?: boolean };

/**
 * ⑦ IT 재고 자산 상세에서 보여 줄 MAC(getAssetOverhaulMac) — 그 기기의 가장 최근 오버홀 기록 한 줄에서.
 * 시트 O~Y(오버홀 펼침)에는 MAC 이 없어서(IMPORTRANGE 가 A2:M·P2:P 만 가져감) 앱 DB 에서만 읽습니다.
 * 읽기 실패·표 없음·SQL 블록 C 전이면 mac '' — 상세 화면은 그대로 뜹니다.
 */
export type OverhaulAssetMac = {
  /** 가장 최근 오버홀 기록의 MAC. 없으면 '' */
  mac: string;
  /** 그 기록의 오버홀 날짜(yyyy-mm-dd). 없으면 null */
  at: string | null;
};

// ═════════════════════════ CMD 올리기 창구 — 받은 원문함(설계 docs/tasks/2026-12-15-overhaul-collect.md §3·§4) ═════════════════════════
//
// 표 it_overhaul_inbox(SQL 47 — 블록 D)를 읽고 쓰는 곳은 lib/overhaulSpec/collectStore.ts **한 곳**.
// 화면(1단계 상자 `📥 CMD 로 받은 원문`)은 아래 타입만 봄 — **원문(raw_text)은 [담기](Take) 에만** 들어 있음.

/** 받은 원문 한 줄(목록용 — 원문 글자 없음) */
export type OverhaulInboxRowView = {
  id: string;
  /** 받은 때(ISO) */
  receivedAt: string;
  /** new 손볼 것 · done 기록됨 · void 치움 */
  state: OverhaulInboxState;
  /**
   * 손볼 것 이유 코드('' = 이유 없음). 쉬운 말은 화면이 만듦.
   * state 'done' 이면 늘 ''(기록될 때 같은 update 에서 비움).
   */
  problem: OverhaulInboxProblem | '';
  /** 원문에서 읽은 자산번호('' = 못 읽음 → "번호 없음") */
  assetHint: string;
  /** 원문 글자 수("2,310자" — 원문은 안 읽음) */
  textChars: number;
  rawFormat: OverhaulInboxRawFormat;
  /** 바이트를 어느 쪽으로 읽었는지(깨짐 추적) */
  charset: OverhaulCollectCharset;
  /** 어느 길로 올라왔나(지금은 'cmd') */
  via: string;
  /**
   * 어느 기록(it_overhaul_specs)이 됐는지. **state 'done' 인데 null 이면 그 기록이 지워진 것**(on delete set null —
   * 앱은 기록을 지우지 않고 [취소]만 하므로 거의 없음, 그때는 화면에 "기록이 지워졌어요"로).
   */
  specId: string | null;
  /** '' 아직 · collect 창구가 바로 · screen 사람이 화면에서 */
  doneVia: OverhaulInboxDoneVia;
  doneAt: string | null;
  doneBy: string;
  /** 동시 수정 확인 — DB 가 준 글자 그대로 다시 보낼 것 */
  updatedAt: string;
  // ── ④단계(2026-12-18 — 서버가 목록을 만들 때 채움. 원문 글자는 안 나감, 6조각 글자·번호뿐)
  /** 요약 사양 6조각(`i5/12/16/512/X/내장` — 못 읽은 조각은 ?). 읽을 수 없으면 '' */
  summary?: string;
  /** 기록이 된 줄의 자산번호(기록 칸 그대로) — 없으면 assetHint */
  recordAssetId?: string;
  /** 기록이 IT재고 사양(B)을 바꾼 때(stock_spec_at) — 자동으로 넣었으면 값 있음 */
  stockSpecAt?: string | null;
  /** 보류 줄이 원문을 열어 부품 칸을 적어야만 풀리는 줄(부품을 못 읽음) — [원문 열기]를 보임 */
  needsRaw?: boolean;
};

/** 📥 목록(열 때 1번 + 🔄) — 표가 없으면 missingTable(화면 "SQL 먼저 — 47번") */
export type OverhaulInboxListResult =
  | {
      ok: true;
      /** 손볼 것(state 'new') 먼저 — 접힌 "받은 것 전부"는 rows 에서 화면이 거름 */
      rows: OverhaulInboxRowView[];
      /** 손볼 것 전체 건수(목록 한도와 상관없이) */
      newCount: number;
      readAt: string;
      /** 자동 처리(OVERHAUL_COLLECT_AUTO_STOCK)가 켜져 있나 — 꺼져 있으면 화면이 예전 안내를 보임 */
      autoOn: boolean;
      /** 오늘(한국) 자동으로 IT재고에 사양이 들어간 기기 수(기록 stock_spec_at 기준) */
      autoToday: number;
    }
  | { ok: false; error: string; missingTable?: boolean };

/** [이 번호로 저장](④단계) — 보류 한 줄을 그 자리에서 */
export type OverhaulInboxResolveResult =
  | { ok: true; kind: 'done'; message: string }
  | { ok: true; kind: 'hold'; problem: OverhaulInboxProblem; message: string }
  | { ok: false; error: string; missingTable?: boolean };

// ═════════════════════════ "바뀐 것" 상자 · 막이 뚫기(설계 docs/tasks/2026-12-18-overhaul-serial-mismatch.md §3-2·§5) ═════════════════════════
//
// 화면이 보는 값만 — **원문(raw_text)·호스트네임·업체명·구입처·매입가·담당자·시트 ID 는 담지 않음**.
// 만드는 곳 = 순수 lib/overhaulSpec/diff.ts 한 곳(글자도 거기 한 곳 — 사본 금지).

/** 다름 한 줄 — before 비교 대상(IT재고 값 / 지난 기록 값) · after 이번 오버홀 값. 둘 다 120자에서 자름 */
export type OverhaulDiffLine = {
  /** 'serial' · 'spec:RAM' · 'gubun' · 'board' 처럼 — 화면 key 로만 */
  key: string;
  label: string;
  before: string;
  after: string;
  tone: OverhaulTone;
};

/**
 * 다름 상자(두 묶음).
 *  stock = ① IT재고와 다른 것(시리얼 · 사양 6조각 · 구분)
 *  prev  = ② 지난 오버홀과 달라진 것(OS·CPU·메인보드·메모리·그래픽·SSD·HDD·시리얼·MAC — autoRules DIFF_FIELDS 와 같은 목록)
 *  hints = 저절로 붙는 한 줄 안내("메인보드를 갈면 시리얼이 바뀔 수 있어요" 등)
 */
export type OverhaulDiffView = {
  stock: OverhaulDiffLine[];
  prev: OverhaulDiffLine[];
  /** 지난 기록 오버홀 날짜('' = 지난 기록 없음) */
  prevDate: string;
  hints: string[];
};

/** 사람이 "알고 넣을게요"로 뚫을 수 있는 막이(D18 — 넷뿐. 남의 기기·위치(J)는 **안 뚫음**) */
export type OverhaulOverrideCode = 'serial' | 'sold' | 'disposed' | 'reshipped';

/** 확인 창에 뜨는 막이 한 개 — 체크 하나씩(D10) */
export type OverhaulBlockerView = {
  code: OverhaulOverrideCode;
  title: string;
  warn: string;
  /** 체크 옆에 쓰는 짧은 글 */
  check: string;
};

/**
 * IT재고 시리얼 칸을 이번에 읽은 번호로 고칠 수 있는 자리(2026-12-18 D19·D20 — "재고에 시리얼이 없었는데 사양만 반영됐어").
 * **값은 화면에서 안 받음** — 서버가 기록(serial_raw)에서 다시 가져와 씁니다(여기 after 는 보여 주기용).
 * null = 고칠 자리가 아님(같음 · 기본값 · 원문에 시리얼 없음 · IT재고에서 못 찾음).
 */
export type OverhaulSerialFixView = {
  /** 'empty' = IT재고 칸이 비어 있음(덮어쓸 값이 없어 **기본 켜짐**) · 'diff' = 값이 달라 덮어씀(**기본 꺼짐**) */
  kind: 'empty' | 'diff';
  /** 지금 IT재고 시리얼('' = 빈칸) */
  before: string;
  /** 넣게 될 번호(= 이번에 읽은 첫 값) */
  after: string;
  /** 체크 옆 글 */
  title: string;
  /** 체크 아래 한 줄 */
  warn: string;
  /** 창을 열 때 켜 둘지 */
  defaultOn: boolean;
};

/** 화면이 그때 본 값(§7-3) — 서버가 방금 읽은 값과 **글자가 같을 때만** overrides 를 통과시킴 */
export type OverhaulSeenValues = {
  /** 그 기록이 읽은 시리얼(serial_raw) */
  serialRaw: string;
  /** IT재고 시리얼 */
  stockSerial: string;
  /** IT재고 위치 */
  location: string;
};

/**
 * 확인 창(OverhaulConfirmDialog)이 쓰는 한 대 — **네 자리가 같이 씀**(CMD 보류 · 붙여넣기 미리보기 · `사양 다름` · `확인 필요`).
 * 만드는 곳 = 순수 `diff.ts buildOverhaulConfirm` 한 곳. CMD 보류만 누를 때 읽고(§3-4), 나머지 셋은 **이미 읽은 값으로** 같이 내려옵니다(추가 읽기 0 — §3-3).
 */
export type OverhaulConfirmView = {
  /** 이 번호로 넣게 됨(화면이 고친 번호를 보냈으면 그 번호) */
  assetId: string;
  /** IT재고 노트북·데스크탑 탭에서 찾았나 */
  found: boolean;
  category: string;
  model: string;
  location: string;
  /** IT재고 시리얼 전체(D6 — 못 찾았으면 '') */
  stockSerial: string;
  /** 이번에 읽은 시리얼(첫 값 = BIOS) */
  serialRaw: string;
  /** 다른 자리에서 읽은 번호(§11 — 없으면 []) */
  serialAlts: string[];
  serial: SerialCheck;
  diff: OverhaulDiffView;
  /** 걸린 막이(비었으면 확인할 것 없음) */
  blockers: OverhaulBlockerView[];
  /** IT재고 사양(B) — 지금 값 */
  specBefore: string;
  /** IT재고 사양(B) — 넣게 될 값('' = 넣을 값을 못 만듦) */
  specAfter: string;
  /** IT재고 시리얼도 이번 번호로 고칠 수 있는 자리면(D19) — null = 아님 */
  serialFix: OverhaulSerialFixView | null;
  /** 넣으면 실제로 바뀌는 칸이 있나(사양 또는 시리얼. false 면 "넣을 게 없어요" — D16) */
  willWrite: boolean;
  seen: OverhaulSeenValues;
};

/** [왜 다른지 보기](CMD 보류 줄) 결과 — 누를 때만 읽음(§3-4). 줄 id 하나만 더함 */
export type OverhaulInboxDiffView = OverhaulConfirmView & { id: string };

export type OverhaulInboxDiffResult =
  | { ok: true; row: OverhaulInboxDiffView }
  | { ok: false; error: string; missingTable?: boolean };

/**
 * "왜 기기 목록(칩)에 안 떠요?" 한 줄의 코드(2026-12-19 W-B · 설계 docs/tasks/2026-12-19-overhaul-fix-anywhere.md §3-2 D13).
 * 글자는 **순수 `diff.ts boardAbsenceText` 한 곳** — 사본을 만들지 말 것.
 *  listed 목록에 떠 있음 · hidden 치워 둠 · nothing 다른 것이 없음 · old_window 60일 지났고 지금 임대중·판매·폐기
 *  · not_in_stock IT재고 노트북·데스크탑 탭에 번호 없음 · not_pc 모니터 등 · dup_asset 번호 겹침 · not_latest 더 새 기록이 있음
 *  · foreign 남의 기기(여기까지 못 옴 — 액션이 먼저 거절)
 */
export type OverhaulAbsenceCode =
  | 'listed'
  | 'hidden'
  | 'nothing'
  | 'old_window'
  | 'not_in_stock'
  | 'not_pc'
  | 'dup_asset'
  | 'not_latest'
  | 'foreign';

/**
 * `🔎 기록 찾기` 줄 [왜 다른지 보기] 결과(2026-12-19 W-B) — 누를 때만 읽음(§2-1).
 * ★ 돌려주는 열쇠는 **기록 줄 id(`recordId`)** 입니다 — 자산번호가 아닙니다(D7·불변식 F).
 *   찾기 결과에는 남의 기기가 일부러 섞여 있어, 번호로 주고받으면 "남의 줄을 눌렀는데 우리 기기가 바뀌는" 사고가 납니다.
 */
export type OverhaulSearchDiffView = OverhaulConfirmView & { recordId: string };

export type OverhaulSearchDiffResult =
  | { ok: true; row: OverhaulSearchDiffView; absent: { code: OverhaulAbsenceCode; text: string } }
  | { ok: false; error: string; missingTable?: boolean };

/** [담기] — 고른 줄의 원문을 붙여넣기 칸으로(원문이 브라우저로 가는 **유일한 길**) */
export type OverhaulInboxTakeResult =
  | { ok: true; items: { id: string; assetHint: string; text: string }[] }
  | { ok: false; error: string; missingTable?: boolean };

/** 저장 성공 뒤 줄을 '기록됨'으로(서버가 **지문으로 확인한 것만**) */
export type OverhaulInboxMarkResult =
  | { ok: true; done: number; skipped: number }
  | { ok: false; error: string; missingTable?: boolean };

/** [🗑 지우기](보관 — 진짜 삭제 없음) */
export type OverhaulInboxVoidResult =
  | { ok: true; voided: number }
  | { ok: false; error: string; missingTable?: boolean };

/** [↩ 되살리기] — 치운 줄을 다시 목록으로(기록이 됐던 줄은 '기록됨'으로) */
export type OverhaulInboxRestoreResult =
  | { ok: true; restored: number }
  | { ok: false; error: string; missingTable?: boolean };
