'use server';

/**
 * 모니터·노트북 **화면크기(인치) 등록** 서버 액션 — **앱 사전 `it_model_dict` 에 모델 한 줄**.
 * 설계 docs/tasks/2026-12-18-item-catalog-app-source.md §5-2·§6(③단계).
 * (처음 설계 docs/tasks/2026-12-16-screen-inch-register.md 는 시트에 쓰던 ①단계 — 아래 ★ 로 대체)
 *
 * ★ 2026-12-24 ③ — **구글시트 '품목항목' 탭에는 더 이상 쓰지 않습니다**(등록 구글 호출 1회 → 0회).
 *   쓰는 길은 `lib/inventory/modelDict.ts saveModelDictRow` **한 곳**뿐입니다.
 *   `itemCatalogSheet.ts` 의 `registerModelInchInSheet`·`fixModelInchInSheet` 를 **다시 부르지 마세요**
 *   (되돌릴 때를 위해 그 파일은 지우지 않고 남겨 두었습니다 — 되돌리려면 여기서 그 둘을 다시 부르면 됩니다).
 *
 * - 화면 값을 믿지 않습니다: 품목(모니터·노트북만)·모델명(`* ? ~`·앞뒤 공백·60자)·인치(10~110, 소수 한 자리)를
 *   여기서 한 번 보고, `saveModelDictRow` 가 **또 한 번** 보면서 사전 열쇠(`catalogModelKey`·`sheetMatchKey`)를
 *   모델명 원문에서 **다시 만듭니다**. 중복 검사도 그쪽(유일 열쇠 `model_key`) 몫입니다.
 * - **창을 열 때 보여 주는 '지금 적혀 있는 값'**(`loadItemCatalogFor`)은 거울 스위치를 따릅니다:
 *   `MODEL_DICT_USE_MIRROR` 가 켜져 있으면 시트 '품목항목' 1회 읽기(`readItemCatalogView`),
 *   ④ 로 끊었으면 **앱 사전 1회 읽기**(`buildDictCatalogView` — 구글 호출 0).
 *   시트 설정 확인(`DATA_SOURCE`·`isItemCatalogSheetConfigured`)은 **거울이 켜진 읽기 쪽에만** 둡니다
 *   (등록은 예전부터 시트 설정과 상관없이 됐고, 끊은 뒤에는 보기도 상관없습니다).
 * - `revalidatePath`·`after()` 를 **안 부릅니다**. 사전에 적은 인치는 읽기 입구(`readSource.fillScreens` →
 *   `derive.fillBlankScreen`)가 **빈 화면크기를 채울 때 바로** 씁니다 → 담기를 기다릴 것 없이
 *   화면이 "🔄 다시 읽기" 하면 보입니다.
 * - 한 번에 **한 모델만**, 반복문 안에서 바깥(시트·DB)을 부르지 않습니다. 읽은 결과는 보관하지 않습니다(캐시 0).
 * - 'use server' 파일이라 async 함수만 export(타입은 허용) — 목록 묶기는 순수 함수 `lib/inventory/itemCatalog.ts`
 *   `pickScreenFixRows` 로 **화면이 이미 든 Asset[]** 에서 만듭니다(추가 읽기 0).
 *
 * 로그인 붙일 때: 이 파일 전부(첫 줄 requireUser + 같은 사이트 확인은 이미 있음).
 */

import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { DATA_SOURCE } from '@/lib/dataSource';
import { findInventoryAssets } from '@/lib/inventory/readSource';
import { MODEL_DICT_APP_ROWS, MODEL_DICT_USE_MIRROR } from '@/lib/inventory/itemCatalogConfig';
import {
  INCH_BAD_MESSAGE,
  MODEL_BAD_MESSAGE,
  checkInch,
  checkModelName,
  cleanAssetIdForNote,
  formatInch,
  isItemCatalogCategory,
  type ItemCatalogCategory,
  type ItemCatalogView,
} from '@/lib/inventory/itemCatalog';
// ★ 읽기 전용 — 이 파일에서 `registerModelInchInSheet`·`fixModelInchInSheet` 를 가져오지 마세요(위 머리 주석)
import { isItemCatalogSheetConfigured, isQuotaError, readItemCatalogView } from '@/lib/inventory/itemCatalogSheet';
import { buildDictCatalogView, saveModelDictRow, type SaveModelDictResult } from '@/lib/inventory/modelDict';

/**
 * 화면이 글자를 고르는 열쇠. ★ 표가 붙은 값은 **③(앱 사전) 뒤로는 안 옵니다** —
 * 화면이 아직 읽고 있어서 지우지 않았을 뿐입니다(되돌릴 때도 그대로 씁니다).
 */
export type ScreenActionCode =
  | 'not_same_site'
  /** 지금 적혀 있는 값 읽기에만 — 구글시트 모드가 아님 */
  | 'off'
  /** 지금 적혀 있는 값 읽기에만 — 시트 설정 없음 */
  | 'not_configured'
  | 'bad_category'
  | 'bad_model'
  | 'bad_inch'
  /** 앱 사전 스위치(MODEL_DICT_APP_ROWS)가 꺼짐 */
  | 'write_off'
  /** SQL 순서표 72번 전 — 앱 사전 표가 없음 */
  | 'no_table'
  /** 같은 모델이 앱 사전에 이미 있음 */
  | 'exists'
  /** 그 사이 누가 그 사전 줄을 고침 */
  | 'changed'
  /** 앱 DB 에 저장하지 못함 */
  | 'db_error'
  /** ★ 시트 머리줄 — 지금 적혀 있는 값 보기에만(쓰기에선 안 옴) */
  | 'bad_header'
  /** ★ 시트 쓰기 때만 나던 값 */
  | 'duplicate'
  /** ★ 시트 쓰기 때만 나던 값 */
  | 'similar'
  /** ★ 시트 쓰기 때만 나던 값 */
  | 'has_value'
  /** ★ 시트 쓰기 때만 나던 값 */
  | 'formula'
  /** ★ 시트 쓰기 때만 나던 값 */
  | 'row_missing'
  /** ★ 시트 쓰기 때만 나던 값 */
  | 'cannot_fix'
  | 'invalid'
  /** 구글시트 한도(429) — 지금은 **읽기에서만** 납니다 */
  | 'quota'
  /** ★ 응답을 못 받아 썼는지 모름 — 앱 DB 길에서는 안 옵니다 */
  | 'uncertain'
  /** 구글시트 읽기 실패 — 지금은 **읽기에서만** 납니다 */
  | 'sheet';

export type ScreenActionFail = { ok: false; code: ScreenActionCode; message: string };

export type LoadItemCatalogResult =
  | {
      ok: true;
      /** 앱 사전 스위치(lib/inventory/itemCatalogConfig.ts MODEL_DICT_APP_ROWS) — false 면 보기만 */
      writeEnabled: boolean;
      /**
       * ④ 거울 끊김(MODEL_DICT_USE_MIRROR false) — `view` 가 **시트 '품목항목' 이 아니라 앱 사전**입니다.
       * 화면 글에서 "시트 ‘품목항목’ 에…" 라고 말하면 거짓이 되고, 줄 번호(`rowNumber`)는 0 이라 쓰면 안 됩니다.
       */
      mirrorOff: boolean;
      /** 지금 적혀 있는 줄(보여 주기만 — 거울이 켜져 있으면 시트 '품목항목', 끊겼으면 앱 사전) */
      view: ItemCatalogView;
    }
  | ScreenActionFail;

/** 넣은 뒤 그 기기 한 대만 다시 읽어 본 결과(값은 아무것도 안 씀) */
export type DeviceCheck = { assetId: string; found: boolean; screen: string; tabsFailed: boolean };

export type RegisterInchResult =
  | {
      ok: true;
      /** 'new_row' = 앱 사전에 새 줄 · 'fix_inch' = 있던 줄 고침 */
      mode: 'new_row' | 'fix_inch';
      /** 저장된 인치 글자('24'·'23.8') */
      inch: string;
      /** 그 사전 줄의 updated_at — 바로 이어 고칠 때 그대로 넘기면 됩니다 */
      updatedAt: string;
      device: DeviceCheck | null;
    }
  | ScreenActionFail;

const OFF_MESSAGE = '지금은 구글시트 연동 중이 아니라 지금 적혀 있는 값을 보여 주지 못해요.';
const NOT_CONFIGURED_MESSAGE = '구글시트 설정이 없어 지금 적혀 있는 값을 읽지 못해요.';
const WRITE_OFF_MESSAGE = '지금은 인치 등록이 꺼져 있어요 — 보기만 돼요.';
const EXISTS_MESSAGE = '이미 있는 모델이에요 — 품목항목 화면에서 고쳐 주세요.';
/** 로그인 이름이 없을 때(시험 모드·로컬)만 쓰는 자취 글 — 사람 이름이 아닙니다 */
const BY_FALLBACK = 'IT 재고 화면';

type Guard = { ok: true; by: string } | ScreenActionFail;

/** 모든 액션 첫 줄 — 로그인(모드가 'on' 이면 필요) + 같은 사이트 요청. 사전 줄에 남길 이름도 여기서 */
async function guard(): Promise<Guard> {
  const user = await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  const name = String(user?.name ?? '').trim();
  return { ok: true, by: name !== '' ? name : BY_FALLBACK };
}

/**
 * **지금 적혀 있는 값 보여 주기(읽기)에만** 필요한 확인 — 등록은 이것과 상관없이 됩니다.
 * ④ 거울을 끊으면 이 확인을 **건너뜁니다**(시트를 아예 안 읽으니 시트 설정과 상관없어야 함).
 */
function sheetReadGuard(): ScreenActionFail | null {
  if (DATA_SOURCE !== 'sheets') return { ok: false, code: 'off', message: OFF_MESSAGE };
  if (!isItemCatalogSheetConfigured()) return { ok: false, code: 'not_configured', message: NOT_CONFIGURED_MESSAGE };
  return null;
}

type Checked = { ok: true; model: string; category: ItemCatalogCategory } | ScreenActionFail;

/**
 * 화면 값 다시 검사 — 품목은 모니터·노트북만, 모델명은 탈 없이 찾을 수 있는 글자만.
 * (앱 사전은 `* ? ~` 를 와일드카드로 읽지 않지만, 시트 수식·시트 사본이 아직 같이 돌아가므로 규칙을 **그대로 둡니다**)
 */
function checkModelAndCategory(model: unknown, category: unknown): Checked {
  if (!isItemCatalogCategory(category)) {
    return { ok: false, code: 'bad_category', message: '모니터·노트북만 인치를 등록할 수 있어요.' };
  }
  const checked = checkModelName(model);
  if (!checked.ok) return { ok: false, code: 'bad_model', message: MODEL_BAD_MESSAGE[checked.reason] };
  return { ok: true, model: checked.model, category };
}

/** 지금 적혀 있는 값(시트)을 못 읽었을 때 — 읽기 전용이라 '안 썼어요' 를 말할 것도 없습니다 */
function readFailOf(err: unknown): ScreenActionFail {
  if (isQuotaError(err)) {
    return { ok: false, code: 'quota', message: '지금 구글시트가 바빠요(읽기 한도) — 1분쯤 뒤 다시 열어 주세요.' };
  }
  console.warn('[item-catalog] code=read_fail');
  return { ok: false, code: 'sheet', message: '지금 적혀 있는 값을 읽지 못했어요 — 잠시 뒤 다시 열어 주세요.' };
}

/**
 * 넣은 뒤 그 기기 한 대만 다시 읽어 "이제 24인치로 보여요" 를 확인 — 쓰기 0.
 *
 * ★ **사람이 보는 목록과 같은 곳에서 읽습니다**(`findInventoryAssets`, scope `'inventory'` = 이 상자가 사는
 *   IT 재고 리스트 `/` 와 같은 되돌리기 단위). 그 입구가 **빈 화면크기를 모델 사전으로 채워** 주므로,
 *   여기서 보이는 값이 곧 목록에서 보일 값입니다(③ 뒤로는 담기를 기다릴 것 없이 바로 보입니다).
 *   화면크기에 '인치' 처럼 **다른 글자가 남아 있는 기기**는 '빈 칸'이 아니라 안 채워집니다 — 그때는 '아직 안 보여요'.
 */
async function checkDevice(assetId: unknown): Promise<DeviceCheck | null> {
  const raw = (typeof assetId === 'string' ? assetId : '').trim();
  if (!cleanAssetIdForNote(raw)) return null;
  try {
    const { found, failed } = await findInventoryAssets('inventory', [raw]);
    const asset = found.get(raw);
    return { assetId: raw, found: Boolean(asset), screen: String(asset?.screen ?? '').trim(), tabsFailed: failed.length > 0 };
  } catch {
    return { assetId: raw, found: false, screen: '', tabsFailed: true };
  }
}

type SaveFailCode = Extract<SaveModelDictResult, { ok: false }>['code'];

/** 앱 사전 저장 실패 → 화면 글자 열쇠. 'why_long'·'no_name' 은 이 화면에서 날 수 없는 값이라 'invalid' 로 묶음 */
const SAVE_FAIL_CODE: Record<SaveFailCode, ScreenActionCode> = {
  off: 'write_off',
  no_table: 'no_table',
  no_model: 'bad_model',
  bad_item: 'bad_category',
  bad_inch: 'bad_inch',
  why_long: 'invalid',
  no_name: 'invalid',
  exists: 'exists',
  changed: 'changed',
  db_error: 'db_error',
};

/** 사전 줄에 남길 까닭 — 어디서 넣었는지 자취만(사람 이름·연락처는 `by` 말고 안 넣음) */
function whyOf(assetId: unknown): string {
  const id = cleanAssetIdForNote(assetId);
  return id ? `IT 재고 리스트에서 등록 · ${id}` : 'IT 재고 리스트에서 등록';
}

/** 등록·고치기 공용 — 앱 사전 한 줄(구글시트 호출 0) */
async function saveInch(input: {
  by: string;
  model: string;
  category: ItemCatalogCategory;
  maker: unknown;
  inch: number;
  assetId: unknown;
  seenUpdatedAt?: string;
}): Promise<RegisterInchResult> {
  const saved = await saveModelDictRow({
    model: input.model,
    item: input.category,
    inch: formatInch(input.inch),
    maker: typeof input.maker === 'string' ? input.maker : '',
    state: 'use',
    why: whyOf(input.assetId),
    decidedFrom: null,
    by: input.by,
    seenUpdatedAt: input.seenUpdatedAt,
  });
  if (!saved.ok) {
    return {
      ok: false,
      code: SAVE_FAIL_CODE[saved.code],
      message: saved.code === 'exists' ? EXISTS_MESSAGE : saved.message,
    };
  }
  const device = await checkDevice(input.assetId);
  return {
    ok: true,
    mode: input.seenUpdatedAt ? 'fix_inch' : 'new_row',
    inch: saved.row.inch == null ? '' : formatInch(saved.row.inch),
    updatedAt: saved.row.updatedAt,
    device,
  };
}

/**
 * 창을 열 때 **한 번** — **지금 적혀 있는 값**(그 모델 줄이 있는지 · 인치가 비었는지 · 줄이 둘 이상인지 ·
 * 글자만 다른 줄이 있는지 · 인치 제안)을 돌려줍니다. **쓰기 0**.
 *
 * - 거울이 켜져 있으면(`MODEL_DICT_USE_MIRROR`) 시트 '품목항목' 탭을 1회 읽습니다(예전 그대로).
 * - ④ 끊은 뒤에는 **앱 사전 한 번**만 읽습니다 — 구글 호출 0, 시트 설정(`DATA_SOURCE`·시트 ID)과 **상관없이** 열립니다.
 */
export async function loadItemCatalogFor(input: { model: string; category: string }): Promise<LoadItemCatalogResult> {
  const g = await guard();
  if (!g.ok) return g;
  const checked = checkModelAndCategory(input?.model, input?.category);
  if (!checked.ok) return checked;

  if (!MODEL_DICT_USE_MIRROR) {
    const r = await buildDictCatalogView({ model: checked.model, category: checked.category });
    if (!r.ok) {
      // Supabase 오류 글에는 줄 값이 섞여 올 수 있어 고정 문구만
      return { ok: false, code: 'db_error', message: '지금 적혀 있는 값을 읽지 못했어요 — 잠시 뒤 다시 열어 주세요.' };
    }
    return { ok: true, writeEnabled: MODEL_DICT_APP_ROWS, mirrorOff: true, view: r.view };
  }

  const s = sheetReadGuard();
  if (s) return s;
  try {
    const view = await readItemCatalogView({ model: checked.model, category: checked.category });
    return { ok: true, writeEnabled: MODEL_DICT_APP_ROWS, mirrorOff: false, view };
  } catch (err) {
    return readFailOf(err);
  }
}

/**
 * 모델 한 줄 등록 — 한 번에 **한 모델**. **앱 사전에만** 넣습니다(구글시트 호출 0).
 * 같은 모델이 이미 사전에 있으면 'exists' — 고치기는 `품목항목` 화면에서.
 */
export async function registerModelInch(input: {
  model: string;
  category: string;
  maker: string;
  inch: number | string;
  assetId: string;
}): Promise<RegisterInchResult> {
  const g = await guard();
  if (!g.ok) return g;
  if (!MODEL_DICT_APP_ROWS) return { ok: false, code: 'write_off', message: WRITE_OFF_MESSAGE };
  const checked = checkModelAndCategory(input?.model, input?.category);
  if (!checked.ok) return checked;
  const inch = checkInch(input?.inch);
  if (!inch.ok) return { ok: false, code: 'bad_inch', message: INCH_BAD_MESSAGE[inch.reason] };
  return saveInch({
    by: g.by,
    model: checked.model,
    category: checked.category,
    maker: input?.maker,
    inch: inch.inch,
    assetId: input?.assetId,
  });
}

/**
 * [인치 고치기] — **앱 사전 줄**을 고칩니다(화면이 본 `updated_at` 이 같을 때만 — 동시 수정은 DB 가 준 글자 그대로).
 * 시트 '품목항목' 줄은 어느 길로도 안 건드립니다(사람이 적은 시트 줄은 시트에서).
 * 지금 이 화면에서는 안 부릅니다 — `품목항목`(/model-catalog) 화면이 고치는 길입니다.
 */
export async function fixModelInch(input: {
  model: string;
  category: string;
  maker?: string;
  inch: number | string;
  /** 화면이 본 그 사전 줄의 updated_at(비면 거절 — 모르고 덮지 않게) */
  seenUpdatedAt: string;
  /** 고친 뒤 확인 읽기용(없어도 됨) */
  assetId?: string;
}): Promise<RegisterInchResult> {
  const g = await guard();
  if (!g.ok) return g;
  if (!MODEL_DICT_APP_ROWS) return { ok: false, code: 'write_off', message: WRITE_OFF_MESSAGE };
  const checked = checkModelAndCategory(input?.model, input?.category);
  if (!checked.ok) return checked;
  const inch = checkInch(input?.inch);
  if (!inch.ok) return { ok: false, code: 'bad_inch', message: INCH_BAD_MESSAGE[inch.reason] };
  const seen = String(input?.seenUpdatedAt ?? '').trim();
  if (seen === '') {
    return { ok: false, code: 'changed', message: '사전 줄을 다시 읽은 뒤 고쳐 주세요.' };
  }
  return saveInch({
    by: g.by,
    model: checked.model,
    category: checked.category,
    maker: input?.maker,
    inch: inch.inch,
    assetId: input?.assetId,
    seenUpdatedAt: seen,
  });
}
