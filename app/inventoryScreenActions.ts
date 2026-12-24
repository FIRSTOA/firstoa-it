'use server';

/**
 * 모니터·노트북 **화면크기(인치) 등록** 서버 액션 — 시트 '품목항목' 탭(모델 사전)에 모델 한 줄.
 * 설계 docs/tasks/2026-12-16-screen-inch-register.md §5·§8.
 *
 * - 화면 값을 믿지 않습니다: 품목(모니터·노트북만)·모델명(`* ? ~`·앞뒤 공백·60자)·인치(10.0~110.0, 소수 한 자리)를
 *   **서버가 다시 검사**하고, 시트에 쓸 줄(품목·제조사·구분·인치·모델명·출처·비고)도 서버가 다시 만듭니다.
 *   비고는 **날짜 + 자산번호 하나**뿐입니다(이름 칸을 새로 만들지 않음 — 설계 Q6).
 * - 줄 번호는 받지 않습니다 — 시트 쪽이 쓰기 직전 새로 읽어 **모델 열쇠로 줄을 다시 찾습니다**.
 * - `revalidatePath`·`forgetAssetBriefs` 를 **안 부릅니다**(`/` 는 page 에서 IT재고 5탭을 읽는 화면이라
 *   액션마다 다시 그리면 시트를 또 읽습니다 — 화면이 "🔄 다시 읽기" 를 안내).
 * - 한 번에 **한 모델만**, 반복문 안에서 시트를 부르지 않습니다. 읽은 결과는 보관하지 않습니다(캐시 0).
 * - 'use server' 파일이라 async 함수만 export(타입은 허용) — 목록 묶기는 순수 함수 `lib/inventory/itemCatalog.ts`
 *   `pickScreenFixRows` 로 **화면이 이미 든 Asset[]** 에서 만듭니다(시트 추가 읽기 0).
 *
 * 로그인 붙일 때: 이 파일 전부(첫 줄 requireUser + 같은 사이트 확인은 이미 있음).
 */

import { after } from 'next/server';
import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { DATA_SOURCE } from '@/lib/dataSource';
import { kstTodayYmd } from '@/lib/contracts/renewal';
import { runInventoryImport } from '@/lib/inventory/importFromSheets';
import { findInventoryAssets } from '@/lib/inventory/readSource';
import { ITEM_CATALOG_TAB, ITEM_CATALOG_WRITE_ENABLED } from '@/lib/inventory/itemCatalogConfig';
import {
  INCH_BAD_MESSAGE,
  MODEL_BAD_MESSAGE,
  checkInch,
  checkModelName,
  cleanAssetIdForNote,
  isItemCatalogCategory,
  toShortYmd,
  type ItemCatalogCategory,
} from '@/lib/inventory/itemCatalog';
import {
  fixModelInchInSheet,
  isItemCatalogSheetConfigured,
  isItemCatalogWriteRefused,
  isItemCatalogWriteUncertain,
  isQuotaError,
  readItemCatalogView,
  registerModelInchInSheet,
  type CatalogWriteOutcome,
  type ItemCatalogView,
} from '@/lib/inventory/itemCatalogSheet';

export type ScreenActionCode =
  | 'not_same_site'
  | 'off'
  | 'not_configured'
  | 'bad_category'
  | 'bad_model'
  | 'bad_inch'
  | 'write_off'
  | 'bad_header'
  | 'duplicate'
  | 'similar'
  | 'has_value'
  | 'formula'
  | 'row_missing'
  | 'cannot_fix'
  | 'invalid'
  /** 시트 한도(429) — 아무것도 안 썼어요 */
  | 'quota'
  /** 응답을 못 받음 — 썼는지 모름(시트 확인) */
  | 'uncertain'
  | 'sheet';

export type ScreenActionFail = { ok: false; code: ScreenActionCode; message: string };

export type LoadItemCatalogResult =
  | {
      ok: true;
      /** 스위치(lib/inventory/itemCatalogConfig.ts) — false 면 보기만 */
      writeEnabled: boolean;
      /** 비고에 들어갈 날짜 'yy.mm.dd'(화면 미리 보기가 서버와 같은 글자를 쓰게) */
      todayShort: string;
      view: ItemCatalogView;
    }
  | ScreenActionFail;

/** 쓴 뒤 그 기기 한 대만 다시 읽어 본 결과(값은 아무것도 안 씀) */
export type DeviceCheck = { assetId: string; found: boolean; screen: string; tabsFailed: boolean };

export type RegisterInchResult =
  | {
      ok: true;
      mode: CatalogWriteOutcome['mode'];
      rowNumber: number;
      cells: number;
      /** 쓴 뒤 확인 읽기 통과(그 줄 E = 모델, 같은 모델 줄 1개, D = 쓴 인치) */
      verified: boolean;
      /** 확인 읽기 자체를 못 함 */
      verifyFailed: boolean;
      device: DeviceCheck | null;
    }
  | ScreenActionFail;

const OFF_MESSAGE = '지금은 구글시트 연동 중이 아니라 이 기능이 꺼져 있어요.';
const WRITE_OFF_MESSAGE = `지금은 시트 '${ITEM_CATALOG_TAB}' 에 쓰기가 꺼져 있어요 — 보기만 돼요.`;

type Guard = { ok: true } | ScreenActionFail;

/** 모든 액션 첫 줄 — 로그인(모드가 'on' 이면 필요) + 같은 사이트 요청 + 시트 모드·설정 확인 */
async function guard(): Promise<Guard> {
  await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  if (DATA_SOURCE !== 'sheets') return { ok: false, code: 'off', message: OFF_MESSAGE };
  if (!isItemCatalogSheetConfigured()) {
    return { ok: false, code: 'not_configured', message: '구글시트 설정이 없어 모델 사전을 읽지 못해요.' };
  }
  return { ok: true };
}

type Checked = { ok: true; model: string; category: ItemCatalogCategory } | ScreenActionFail;

/** 화면 값 다시 검사 — 품목은 모니터·노트북만, 모델명은 시트 MATCH 가 탈 없이 찾을 수 있는 글자만 */
function checkModelAndCategory(model: unknown, category: unknown): Checked {
  if (!isItemCatalogCategory(category)) {
    return { ok: false, code: 'bad_category', message: '모니터·노트북만 인치를 등록할 수 있어요.' };
  }
  const checked = checkModelName(model);
  if (!checked.ok) return { ok: false, code: 'bad_model', message: MODEL_BAD_MESSAGE[checked.reason] };
  return { ok: true, model: checked.model, category };
}

function failOf(err: unknown, where: 'read' | 'write'): ScreenActionFail {
  if (isItemCatalogWriteRefused(err)) return { ok: false, code: err.kind, message: err.message };
  if (isItemCatalogWriteUncertain(err)) return { ok: false, code: 'uncertain', message: err.message };
  if (isQuotaError(err)) {
    return {
      ok: false,
      code: 'quota',
      message:
        where === 'write'
          ? '지금 구글시트가 바빠요(읽기·쓰기 한도) — 아무것도 안 썼어요. 1분쯤 뒤 다시 해 주세요.'
          : '지금 구글시트가 바빠요(읽기 한도) — 1분쯤 뒤 다시 열어 주세요.',
    };
  }
  console.warn(`[item-catalog] code=${where}_fail`);
  return {
    ok: false,
    code: 'sheet',
    message:
      where === 'write'
        ? '시트에 쓰지 못했어요 — 아무것도 안 썼어요. 잠시 뒤 다시 해 주세요.'
        : '시트를 읽지 못했어요 — 잠시 뒤 다시 열어 주세요.',
  };
}

/**
 * 쓴 뒤 그 기기 한 대만 다시 읽어 "이제 24인치로 보여요" 를 확인 — 쓰기 0.
 *
 * ★ **사람이 보는 목록과 같은 곳에서 읽습니다**(`findInventoryAssets`, scope `'inventory'` = 이 상자가 사는
 *   IT 재고 리스트 `/` 와 같은 되돌리기 단위 — 2026-12-24 고침).
 *   예전에는 `findAssetsInSheets`(구글시트)를 읽었는데, ③ 뒤로 목록은 **앱 DB** 라 시트에서 인치가 보여도
 *   화면에는 안 보일 수 있었습니다 = **거짓 안심**. 지금은 읽기 입구가 빈 인치를 모델 사전으로 채워 주므로
 *   여기서 보이는 값이 곧 목록에서 보일 값입니다.
 *   (방금 쓴 인치는 앱 DB 사본에 아직 안 담겨 보통 '아직 안 보여요' 로 나옵니다 — 아래 `refreshModelDictAfterWrite`
 *    가 응답 뒤에 사본을 갱신하고, 화면이 "잠시 뒤 🔄 다시 읽기" 를 안내합니다.)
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

/**
 * 시트 '품목항목' 에 쓴 **뒤** 앱 DB 사본(`it_stock_model_screen`)을 바로 갱신 — 응답 뒤(`after()`)에 담기 한 번.
 *
 * 왜: 재고 목록·`/model-catalog` 가 읽는 모델 사전은 **앱 DB 사본**이라, 담기(보통 10분)를 기다리지 않으면
 * 방금 넣은 인치가 안 보입니다. `trigger:'write'` 는 최소 간격이 10초(`INVENTORY_IMPORT_WRITE_GAP_MS`)뿐인
 * **이미 있는 길**입니다 — 겹치면 담기 쪽이 `skipped` 로 넘깁니다.
 * 예외를 밖으로 내보내지 않습니다(등록은 이미 성공했고, 실패해도 다음 담기가 맞춥니다 — 로그만).
 */
function refreshModelDictAfterWrite(): void {
  after(async () => {
    try {
      const r = await runInventoryImport({ trigger: 'write' });
      if (!r.ok) console.warn(`[item-catalog] code=dict_refresh_${r.code}`);
    } catch {
      console.warn('[item-catalog] code=dict_refresh_failed');
    }
  });
}

/**
 * 창을 열 때 **한 번** — '품목항목' 탭을 1회 읽어 그 모델 줄이 있는지(없음 / 하나(인치 ○·×) / 둘 이상) ·
 * 머리줄이 제대로인지 · 같은 품목 최근 줄 보기 · 새 줄 자리 · 인치 제안을 돌려줍니다. **쓰기 0**.
 */
export async function loadItemCatalogFor(input: { model: string; category: string }): Promise<LoadItemCatalogResult> {
  const g = await guard();
  if (!g.ok) return g;
  const checked = checkModelAndCategory(input?.model, input?.category);
  if (!checked.ok) return checked;
  try {
    const view = await readItemCatalogView({ model: checked.model, category: checked.category });
    return { ok: true, writeEnabled: ITEM_CATALOG_WRITE_ENABLED, todayShort: toShortYmd(kstTodayYmd()), view };
  } catch (err) {
    return failOf(err, 'read');
  }
}

/**
 * 모델 한 줄 등록(또는 줄은 있는데 비어 있는 인치 칸만 채우기) — 한 번에 **한 모델**.
 * 되돌리기는 앱에 없습니다(앱이 적은 줄이면 fixModelInch, 사람이 적은 줄이면 시트에서).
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
  if (!ITEM_CATALOG_WRITE_ENABLED) return { ok: false, code: 'write_off', message: WRITE_OFF_MESSAGE };
  const checked = checkModelAndCategory(input?.model, input?.category);
  if (!checked.ok) return checked;
  const inch = checkInch(input?.inch);
  if (!inch.ok) return { ok: false, code: 'bad_inch', message: INCH_BAD_MESSAGE[inch.reason] };

  let outcome: CatalogWriteOutcome;
  try {
    outcome = await registerModelInchInSheet({
      category: checked.category,
      model: checked.model,
      maker: input?.maker,
      inch: inch.inch,
      assetId: input?.assetId,
      todayShort: toShortYmd(kstTodayYmd()),
    });
  } catch (err) {
    return failOf(err, 'write');
  }
  const device = await checkDevice(input?.assetId);
  refreshModelDictAfterWrite();
  return { ok: true, ...outcome, device };
}

/**
 * [인치 고치기] — **앱이 적은 줄**(출처 'IT앱' + 비고가 앱 꼴)이고 화면이 본 값(before)이 지금 D칸과 같을 때만 D 한 칸.
 * 사람이 적은 줄은 앱이 안 건드립니다(시트에서 고쳐 주세요).
 */
export async function fixModelInch(input: {
  model: string;
  category: string;
  inch: number | string;
  /** 화면이 본 지금 인치 값(시트 D칸 글자 그대로) */
  before: string;
  /** 쓴 뒤 확인 읽기용(없어도 됨) */
  assetId?: string;
}): Promise<RegisterInchResult> {
  const g = await guard();
  if (!g.ok) return g;
  if (!ITEM_CATALOG_WRITE_ENABLED) return { ok: false, code: 'write_off', message: WRITE_OFF_MESSAGE };
  const checked = checkModelAndCategory(input?.model, input?.category);
  if (!checked.ok) return checked;
  const inch = checkInch(input?.inch);
  if (!inch.ok) return { ok: false, code: 'bad_inch', message: INCH_BAD_MESSAGE[inch.reason] };

  let outcome: CatalogWriteOutcome;
  try {
    outcome = await fixModelInchInSheet({
      category: checked.category,
      model: checked.model,
      inch: inch.inch,
      before: input?.before,
    });
  } catch (err) {
    return failOf(err, 'write');
  }
  const device = await checkDevice(input?.assetId);
  // 등록과 같은 이유로 사전 사본을 바로 갱신합니다(고친 인치가 10분 동안 옛 값으로 남지 않게)
  refreshModelDictAfterWrite();
  return { ok: true, ...outcome, device };
}
