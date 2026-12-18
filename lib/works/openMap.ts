/**
 * firstoa-works 읽기 전용 창구 — **칸 이름 대응표 한 곳**.
 * 설계 docs/tasks/2026-12-17-works-open-api.md §3-1 · §3-2 · §8.
 *
 * 창구는 칸 이름이 camelCase(`assetCode`)이고, 지금 우리 코드는 ERP DB 칸 이름(snake_case `asset_code`)을 씁니다.
 * 받은 줄을 **지금 모양(snake_case)** 으로 바꿔 돌려주므로 부르는 쪽 계산은 그대로 둘 수 있습니다.
 * 칸 이름을 바꾸는 곳은 이 파일 하나 — 다른 파일에서 `assetCode` ↔ `asset_code` 를 따로 적지 말 것.
 *
 * 지킬 것
 *  - 대응표에 있고 **묶음이 켜진** 칸의 이름표가 응답에 없으면 `works_column`(그 줄을 빈 글자로 흘리지 않음). 값이 `null` 인 것은 정상.
 *  - 묶음이 꺼져 있어(토큰에 lease.contact·lease.money 가 없음) 안 오는 칸은 오류로 섞지 않고 `scopeOff` 로 따로 알려 줌
 *    → 그 칸은 돌려주는 줄에 **아예 없음**(undefined). 부르는 쪽이 scopeOff 를 보고 멈출지 정함
 *    (그냥 빈 글자로 반영하면 우리 임대리스트의 담당자·전화·기본금액이 전부 지워짐 — 설계 §2-2).
 *  - `manager` 칸은 이름과 달리 **담당지역**(수도권A 등) 값. ERP 창구 설명서엔 "관리담당자"로 적혀 있지만 같은 DB 칸(2026-12-18 ERP 코드 확인).
 *    고객 담당자는 `contactPerson`(lease.contact) — 둘을 바꾸지 말 것. ERP 의 `regionArea`(강북·강남·지방)는 다른 칸.
 *  - `isItAsset` 은 IT 여부가 아님(거래 구분 원문) — 거르기로 쓰지 말 것.
 *
 * import 0줄 — 순수(Node 로 바로 시험 가능).
 */

/** 창구 묶음 — 이 파일이 다루는 것만 */
export type WorksOpenScope = 'lease' | 'lease.contact' | 'lease.money' | 'billing.it';

export type WorksOpenField = {
  /** 지금 우리 코드가 쓰는 칸(ERP DB 칸 이름, snake_case) */
  readonly db: string;
  /** 창구 응답의 칸 이름(camelCase) */
  readonly open: string;
  /** 그 칸이 든 묶음 */
  readonly scope: WorksOpenScope;
  /** 쉬운 이름 — 비교 상자 표에 */
  readonly label: string;
};

/** 창구 값 — 우리가 쓰는 칸은 전부 글자·숫자·참거짓·null 하나(묶음·배열 없음) */
export type WorksOpenScalar = string | number | boolean | null;
export type WorksOpenRow = Record<string, WorksOpenScalar>;

const f = (db: string, open: string, scope: WorksOpenScope, label: string): WorksOpenField => ({ db, open, scope, label });

/**
 * 임대리스트(/lease) — 지금 우리 코드가 ERP assets 에서 읽는 칸 **전부**(2026-12-18 기준):
 * worksSync(대조·반영) · rentalLookup(반출·외부AS 찾기) · contracts/worksSource · opsReport/assets · externalAs/gapSource ·
 * pcLifecycle/load · inventory/rentalGapSource(=rentalGapRegister). 새로 읽는 칸이 생기면 여기에 한 줄.
 */
export const LEASE_OPEN_FIELDS: readonly WorksOpenField[] = [
  f('id', 'id', 'lease', 'ERP 번호'),
  f('classification_number', 'classificationNumber', 'lease', '순번(구분번호)'),
  f('name', 'name', 'lease', '거래처명'),
  f('sales_location', 'salesLocation', 'lease', '매출장소(현장)'),
  f('asset_code', 'assetCode', 'lease', '자산번호'),
  f('model_name', 'modelName', 'lease', '모델명'),
  f('manufacturer', 'manufacturer', 'lease', '제조사'),
  f('device_sn', 'deviceSn', 'lease', 'S/N'),
  f('item_category', 'itemCategory', 'lease', '품목'),
  f('rental_status', 'rentalStatus', 'lease', '임대여부'),
  f('contract_date', 'contractDate', 'lease', '계약일'),
  f('end_date', 'endDate', 'lease', '종료일'),
  f('first_contract_date', 'firstContractDate', 'lease', '첫계약일'),
  f('entry_date', 'entryDate', 'lease', '입력일(최초 납품)'),
  f('removal_date', 'removalDate', 'lease', '반출일'),
  f('manager', 'manager', 'lease', '담당지역(manager 칸)'),
  f('province', 'province', 'lease', '시/도'),
  f('city_district', 'cityDistrict', 'lease', '시/구'),
  f('client_grade', 'clientGrade', 'lease', '거래처등급'),
  f('general_or_site', 'generalOrSite', 'lease', '일반/현장'),
  f('option1', 'option1', 'lease', '옵션1'),
  f('option2', 'option2', 'lease', '옵션2'),
  f('option3', 'option3', 'lease', '옵션3'),
  f('option4', 'option4', 'lease', '옵션4'),
  f('ecount_code', 'ecountCode', 'lease', '거래처 코드'),
  f('maintenance_company', 'maintenanceCompany', 'lease', '유지보수 업체'),
  f('is_it_asset', 'isItAsset', 'lease', 'IT여부 원문(거르기에 쓰지 말 것)'),
  f('contact_person', 'contactPerson', 'lease.contact', '담당자(고객)'),
  f('contact_phone', 'contactPhone', 'lease.contact', '연락처'),
  f('address_raw', 'addressRaw', 'lease.contact', '주소(원문)'),
  f('delivery_address_basic', 'deliveryAddressBasic', 'lease.contact', '실납품주소-기본'),
  f('base_amount', 'baseAmount', 'lease.money', '기본금액'),
];

/** 우리가 쓰는데 **창구에 없는** 칸(설계 §2-2) — 대응표에 넣지 않음(넣으면 늘 works_column) */
export const LEASE_NOT_IN_OPEN: readonly { readonly db: string; readonly label: string; readonly note: string }[] = [
  { db: 'input_date_raw', label: '입력일 원문', note: '부탁하지 않음 — 새 길에선 빈칸(입력일이 빈 줄이 첫 대조에서 한 번 "변경")' },
  {
    db: 'delivery_or_replacement_date',
    label: '납품/교체일',
    note: '창구에 부탁(설계 §10 3번) — 최초 납품일(entryDate)로 대신하지 말 것',
  },
];

/**
 * 청구(/billings) — IT 품목만 주는 묶음(billing.it)의 다섯 칸 = 우리가 쓰는 칸 전부.
 * 전체 청구 묶음(billing)이 켜진 토큰도 같은 다섯 칸 이름이 있음(scopeOn 참고).
 */
export const BILLING_OPEN_FIELDS: readonly WorksOpenField[] = [
  f('id', 'id', 'billing.it', 'ERP 청구 번호'),
  f('asset_id', 'assetId', 'billing.it', '임대 건 번호'),
  f('billing_month', 'billingMonth', 'billing.it', '청구월'),
  f('amount', 'amount', 'billing.it', '청구금액'),
  f('status', 'status', 'billing.it', '상태'),
];

/** 이 토큰(창구 /me 의 scopes)에서 그 칸 묶음이 켜져 있나. billing.it 칸은 전체 청구(billing)로도 옴 */
export function scopeOn(scope: WorksOpenScope, scopes: readonly string[]): boolean {
  if (scope === 'billing.it') return scopes.includes('billing.it') || scopes.includes('billing');
  return scopes.includes(scope);
}

/**
 * 부르는 쪽 select 칸(snake_case 목록) → 대응표 칸 고르기.
 *  - fields : 대응표에 있는 것(창구로 받을 수 있음)
 *  - notInOpen : 창구에 없는 칸(LEASE_NOT_IN_OPEN) — 부르는 쪽이 빈칸으로 둘지 정함
 *  - unknown : 대응표에도 없음 목록에도 없음 → 이 파일에 한 줄 더해야 함(부르는 쪽은 멈출 것)
 */
export function pickOpenFields(
  fields: readonly WorksOpenField[],
  dbCols: readonly string[],
  notInOpen: readonly { readonly db: string }[] = [],
): { fields: WorksOpenField[]; notInOpen: string[]; unknown: string[] } {
  const byDb = new Map(fields.map((x) => [x.db, x]));
  const missingSet = new Set(notInOpen.map((x) => x.db));
  const out: WorksOpenField[] = [];
  const nio: string[] = [];
  const unknown: string[] = [];
  const seen = new Set<string>();
  for (const raw of dbCols) {
    const c = raw.trim();
    if (!c || seen.has(c)) continue;
    seen.add(c);
    const hit = byDb.get(c);
    if (hit) out.push(hit);
    else if (missingSet.has(c)) nio.push(c);
    else unknown.push(c);
  }
  return { fields: out, notInOpen: nio, unknown };
}

export type MapOpenResult =
  | {
      ok: true;
      /** 지금 모양(snake_case) 줄 — 묶음이 켜진 칸만 들어 있음 */
      rows: WorksOpenRow[];
      /** 묶음이 꺼져 있어 안 온(그래서 rows 에 없는) 칸 — 오류 아님 */
      scopeOff: WorksOpenField[];
    }
  | {
      ok: false;
      code: 'works_column';
      /** 묶음은 켜져 있는데 응답에 이름표가 없는 칸 */
      missing: WorksOpenField[];
    }
  | {
      ok: false;
      code: 'works_shape';
      /** 무엇이 이상했나(값 없음 — 로그·화면에 그대로 써도 됨) */
      why: 'not_object' | 'not_scalar' | 'bad_id';
    };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isScalar(v: unknown): v is WorksOpenScalar {
  return v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v));
}

const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * 창구가 준 줄(items) → 지금 모양 줄.
 *  - 줄이 묶음(객체)이 아니면 works_shape · 칸 값이 글자·숫자·참거짓·null 이 아니면 works_shape
 *  - 대응표 칸 중 `db === 'id'` 가 있으면 그 값은 1 이상 정수여야 함(아니면 works_shape)
 *  - 묶음이 켜진 칸의 이름표가 한 줄이라도 없으면(값 undefined 포함) works_column — 일부 줄만 돌려주지 않음
 *  - 묶음이 꺼진 칸은 줄에 넣지 않고 scopeOff 로만
 * 줄이 0개면 이름표를 볼 수 없으므로 ok(빈 목록).
 */
export function mapOpenRows(items: readonly unknown[], fields: readonly WorksOpenField[], scopes: readonly string[]): MapOpenResult {
  const on = fields.filter((x) => scopeOn(x.scope, scopes));
  const scopeOff = fields.filter((x) => !scopeOn(x.scope, scopes));
  const missing = new Map<string, WorksOpenField>();
  const rows: WorksOpenRow[] = [];
  for (const item of items) {
    if (!isPlainObject(item)) return { ok: false, code: 'works_shape', why: 'not_object' };
    const row: WorksOpenRow = {};
    for (const fl of on) {
      if (!hasOwn(item, fl.open) || item[fl.open] === undefined) {
        missing.set(fl.open, fl);
        continue;
      }
      const v = item[fl.open];
      if (!isScalar(v)) return { ok: false, code: 'works_shape', why: 'not_scalar' };
      row[fl.db] = v;
    }
    if (hasOwn(row, 'id')) {
      const id = row.id;
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return { ok: false, code: 'works_shape', why: 'bad_id' };
    }
    rows.push(row);
  }
  if (missing.size) return { ok: false, code: 'works_column', missing: [...missing.values()] };
  return { ok: true, rows, scopeOff };
}
