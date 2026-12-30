import 'server-only';

/**
 * 임대중인데 IT재고에 없는 기기 — **등록(②) 한 길**.
 * 설계 docs/tasks/2026-12-16-rental-to-stock-register.md §6(안전장치 표)·§6-3(자산 이력)·§8(위험).
 *
 * 하는 일 = works 를 **다시 읽어** 대상을 서버가 확정 → 이미 있는 번호를 빼고(앱 DB 는 늘, **구글시트는 시트 길 기기가 있을 때만**)
 * → 최대 20대를 차례로 `createInventoryAsset`(구글시트면 append 1회) → **구글시트에 만든 줄만** 묶음이 끝나고 `fillAutoFormulas` 1번.
 *
 * 꼭 지킬 것
 *  - 쓰기 함수는 **`createInventoryAsset`(lib/inventory/createRow.ts) 하나뿐** — `createAsset`(app/actions.ts,
 *    revalidatePath('/') 를 부름)·`createAssetInSheet` 직접 부르기·`updateAssetInSheet`·새 시트 쓰기 함수·`revalidatePath` 를 쓰지 않습니다.
 *  - ③ W-F1 — 그 품목이 앱 DB 길로 켜져 있으면(`inventoryCreateToDb`) 줄은 **앱 DB 에만** 생깁니다
 *    (`out.where === 'db'` · `rowNumber` 는 null) → **`fillAutoFormulas` 를 부르지 않습니다**(시트에 그 줄이 없음).
 *  - 화면이 보내는 것은 **자산번호 열쇠와 확인 문구뿐**(rentalGapRules.RentalGapRegisterInput) — 모델·제조사·시리얼·품목·위치는
 *    여기서 works 값으로 만듭니다(화면 값을 안 믿음).
 *  - works 읽기가 실패하면 `it_rental_list` 사본으로 **대신하지 않고 등록 전체를 거절**(사본은 마지막 반영 때 값이라
 *    이미 끝난 임대를 임대중으로 넣을 수 있음).
 *  - ③ W-F1 — 그 품목이 앱 DB 길이면 **구글시트의 "이미 있는 번호" 판정을 쓰지 않습니다**. 켠 뒤로 시트는 낡기만 해서
 *    앱에서 지운 기기·앱에서 번호를 바꾼 기기가 "이미 있어요"로 **잘못 막힙니다** — 막는 기준은 앱 DB 한 곳입니다.
 *  - 그래서 IT재고 5탭 읽기는 **시트에 만들 기기가 하나라도 있을 때만**. 그때 탭이 **하나라도** 못 읽히면 등록 전체를 거절
 *    (못 읽음을 "없음"으로 보면 시트에 멀쩡한 기기의 중복 줄이 생김). 섞여 있으면(일부 품목만 앱 DB) 시트 길 기기는 예전 그대로입니다.
 *  - ③ W-F0 — **앱 DB 에 그 번호가 있는지** 묶음 앞에서 한 번에 봄(`createGuard.checkNewAssetIds`).
 *    스위치가 꺼져 있으면 앱 DB 를 안 읽고, 못 살펴봤으면(표·연결) **한 대도 만들지 않습니다**.
 *  - 비고는 `임대리스트 등록 · <업체명>`(registerRemarkFor 한 곳 — `새기기`·날짜로 시작 금지, 업체명의 '/'·'*' 는 공백으로),
 *    자산 이력 메모만 거래처·순번·납품일(YYYY-MM-DD).
 *  - 자산 이력 `to_location`·`to_status` 는 **null**(위치가 '임대중' 이면 "오늘 나간 기기"로 세어짐 — 설계 §6-3).
 *  - append 에서 던진 기기는 "안 만들어짐"이 아니라 **"모름(시트 확인)"** — 다시 하기는 works·IT재고를 처음부터 다시 읽습니다.
 *
 * 로그는 `[rental-gap]` + code·건수·ms 만(자산번호·거래처·연락처·시리얼·시트 ID 금지).
 */
import { DATA_SOURCE } from '@/lib/dataSource';
import { GAP_ITEM_PATTERNS } from '@/lib/externalAs/gapSource';
import { isOddAssetId } from '@/lib/inventory/assetIdDup';
import { inventoryCreateToDb } from '@/lib/inventory/config';
import { checkNewAssetIds, createGuardKey } from '@/lib/inventory/createGuard';
import { createInventoryAsset } from '@/lib/inventory/createRow';
import { fillAutoFormulas, isSheetWriteRefused, listAllAssets } from '@/lib/inventory/sheets';
import { isQuotaFailure } from '@/lib/inventory/tabRead';
import { overhaulAssetKey } from '@/lib/overhaulSpec/config';
import { ASSET_MOVEMENTS_TABLE, createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { Asset } from '@/lib/types';
import { fetchWorksAssetsForGap, WorksGapReadError } from '@/lib/works/client';
import { RENTAL_GAP_FAIL_TEXT, worksGapSelectCols } from './rentalGapSource';
import {
  countRegisterRows,
  isRenting,
  lineFromWorks,
  looksLikeAssetId,
  registerMovementMemo,
  canRegisterCategory,
  registerBatchMax,
  registerRestMs,
  REGISTER_CATEGORIES,
  REGISTER_CATEGORY_TEXT,
  REGISTER_CONFIRM_TEXT,
  REGISTER_INPUT_MAX,
  REGISTER_MEMO_HEAD,
  registerRemarkFor,
  type GapCategory,
  type GapRegisterRow,
  type GapRegisterStatus,
  type GapRegisterStop,
  type GapRentalLine,
  type RentalGapRegisterInput,
  type RentalGapRegisterResult,
} from './rentalGapRules';

/** 이 요청에서 쓰기를 멈추는 시각(ms) — /rentals page maxDuration 300 안쪽 */
const REGISTER_DEADLINE_MS = 240_000;

/**
 * 만들기 길이 "이미 있는 번호"일 때 던지는 글(그 전에 아무것도 안 씀 — 시트는 그대로).
 * ★ 시트 길 `createAssetInSheet`·앱 DB 길 `createRow`(= `createGuard.CREATE_DUPLICATE_MESSAGE`)와 **글자가 같아야** 합니다.
 */
const DUPLICATE_MESSAGE = '이미 존재하는 자산번호예요.';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function fail(code: string, message: string): RentalGapRegisterResult {
  return { ok: false, code, message };
}

/** 오류에서 HTTP 상태만 꺼냄(원문은 화면·로그에 안 씀) */
function statusOf(err: unknown): number | null {
  const e = (err ?? {}) as { status?: unknown; code?: unknown; response?: { status?: unknown } };
  for (const v of [e.status, e.response?.status, e.code]) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{3}$/.test(v) ? Number(v) : NaN;
    if (n >= 400 && n < 600) return n;
  }
  return null;
}

/**
 * 쓰기 실패 → 그 기기의 결과.
 * **확실히 안 쓴 것만** 'failed'(일부러 멈춤·권한 없음·이미 있는 번호), 그 밖(한도·시간 초과·끊김·알 수 없음)은
 * 만들어졌을 수도 있으므로 **'unknown'(모름 — 사람이 확인)**. 조건 16.
 *
 * ③ W-F1 — `toDb` 는 그 기기를 **어디에 만들려 했나**(앱 DB ↔ 구글시트). 어디를 보라고 할지가 달라집니다.
 * **`toDb === false` 쪽 글자는 예전과 한 글자도 같아야 합니다**(스위치가 꺼진 동안 화면이 안 바뀌게).
 */
function registerFailure(
  err: unknown,
  toDb: boolean,
): { status: GapRegisterStatus; message: string; quota: boolean; logTag: string } {
  if (err instanceof Error && err.message === DUPLICATE_MESSAGE) {
    return { status: 'exists', message: 'IT재고에 이미 같은 자산번호가 있어요 — 만들지 않았어요.', quota: false, logTag: 'dup' };
  }
  if (isSheetWriteRefused(err)) {
    return {
      status: 'failed',
      message: toDb ? `IT재고(앱)에 안 만들었어요 — ${err.message}` : `IT재고 시트에 안 썼어요 — ${err.message}`,
      quota: false,
      logTag: `refused:${err.kind}`,
    };
  }
  const status = statusOf(err);
  const raw = err instanceof Error ? err.message : String(err);
  const name = typeof err === 'object' && err !== null ? String((err as { name?: unknown }).name ?? '') : '';
  if (status === 429 || /quota|rate ?limit/i.test(raw)) {
    return {
      status: 'unknown',
      message: toDb
        ? '사용량이 많아 멈췄어요 — IT재고 목록에 줄이 생겼는지 보고, 1분쯤 뒤 [🔁 다시] 를 눌러 주세요.'
        : '구글시트 1분 사용 한도에 걸렸어요 — 시트에 줄이 생겼는지 보고, 1분쯤 뒤 [🔁 다시] 를 눌러 주세요.',
      quota: true,
      logTag: '429',
    };
  }
  if (status === 403) {
    return {
      status: 'failed',
      message: toDb ? 'IT재고(앱)에 쓸 권한이 없어요 — 관리자에게 알려 주세요.' : '구글시트 편집 권한이 없어요 — 관리자에게 알려 주세요.',
      quota: false,
      logTag: '403',
    };
  }
  if (
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    /timed? ?out|ETIMEDOUT|fetch failed|ECONNRESET|ECONNREFUSED|ENOTFOUND|socket hang up|network/i.test(raw)
  ) {
    return {
      status: 'unknown',
      message: toDb
        ? 'IT재고(앱)에 연결하지 못했어요 — 줄이 생겼는지 IT재고 목록에서 보고, 없으면 [🔁 다시] 를 눌러 주세요.'
        : '구글시트에 연결하지 못했어요 — 줄이 생겼는지 시트에서 보고, 없으면 [🔁 다시] 를 눌러 주세요.',
      quota: false,
      logTag: 'network',
    };
  }
  return {
    status: 'unknown',
    message: toDb
      ? `IT재고(앱)에 만들었는지 모르겠어요(${status ?? '알 수 없는 오류'}) — IT재고 목록에서 그 자산번호를 찾아보고, 없으면 [🔁 다시] 를 눌러 주세요.`
      : `IT재고 시트에 만들었는지 모르겠어요(${status ?? '알 수 없는 오류'}) — 시트에서 그 자산번호를 찾아보고, 없으면 [🔁 다시] 를 눌러 주세요.`,
    quota: false,
    logTag: String(status ?? 'unknown'),
  };
}

/**
 * 시트에 넣을 값 — **자산번호·모델명·제조사·위치·시리얼·비고 여섯 칸만**(buildRowArray 가 쓰는 칸).
 * 사양(B)은 비우고(§9 Q4), `isNew` 는 false(비고 첫 토막이 `새기기` 가 아니어야 함).
 * 화면크기는 '-' 로 두는데 buildRowArray 가 그것을 '' 로 바꿔 쓰고, 노트북·모니터는 그 칸이 수식 자리라
 * (SCREEN_FORMULA_CATEGORIES) **아예 쓰지 않습니다** — 셋 다 수식을 값으로 굳히지 않습니다.
 */
function assetOf(key: string, line: GapRentalLine, category: GapCategory): Asset {
  return {
    assetId: key,
    category,
    brand: line.maker.slice(0, 60),
    model: line.model.slice(0, 60) || '확인필요',
    cpu: '',
    spec: '',
    specLabel: '',
    cpuType: '',
    gubunCode: '',
    subItem: '',
    ram: '',
    storage: '',
    screen: '-',
    location: '임대중',
    status: '임대중',
    history: registerRemarkFor(line.name),
    isNew: false,
    malicious: false,
    serialNo: line.serial.slice(0, 60),
  };
}

export async function registerRentalGapAssets(input: RentalGapRegisterInput): Promise<RentalGapRegisterResult> {
  const t0 = Date.now();
  const deadline = t0 + REGISTER_DEADLINE_MS;

  // 0) 스위치·확인 문구 — 화면 값을 안 믿고 서버가 다시 봄(액션도 같은 것을 봄)
  if (DATA_SOURCE !== 'sheets') return fail('not_sheets', 'IT재고가 구글시트 모드일 때만 새 줄을 만들 수 있어요.');
  if (String(input?.confirm ?? '').trim() !== REGISTER_CONFIRM_TEXT) {
    return fail('need_confirm', `확인 칸에 ${REGISTER_CONFIRM_TEXT} 을(를) 그대로 적어 주세요 — 한 대도 만들지 않았어요.`);
  }

  // 1) 보낸 열쇠 정리 — 같은 열쇠는 앞 하나만, REGISTER_INPUT_MAX 개까지만
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(input?.keys) ? input.keys : []) {
    const key = overhaulAssetKey(typeof raw === 'string' ? raw : '');
    if (!key || key.length > 60 || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
    if (keys.length >= REGISTER_INPUT_MAX) break;
  }
  if (keys.length === 0) return fail('no_keys', '등록할 기기를 고르지 않았어요.');

  // 2) works 다시 읽기 — 실패하면 한 대도 만들지 않음(사본으로 대신하지 않음)
  let worksRows: Record<string, unknown>[];
  try {
    worksRows = await fetchWorksAssetsForGap<Record<string, unknown>>(worksGapSelectCols(), {
      itemIlike: GAP_ITEM_PATTERNS,
      activeOnly: true,
      totalTimeoutMs: 40_000,
    });
  } catch (e) {
    const code = e instanceof WorksGapReadError ? e.code : 'internal';
    console.error('[rental-gap] 등록 — works 읽기 실패 code=%s ms=%d', code, Date.now() - t0);
    return fail(code, `${RENTAL_GAP_FAIL_TEXT[code] ?? RENTAL_GAP_FAIL_TEXT.internal} — 한 대도 만들지 않았어요.`);
  }

  // 3) 서버가 대상 확정 — 지금도 임대중 · 세 품목 · 번호 하나 · 꼴 통과 · works 안에서 열쇠가 하나뿐(①과 같은 셈)
  const inScope: GapRentalLine[] = [];
  for (const row of worksRows) {
    if (!isRenting(String(row.rental_status ?? row.status ?? ''))) continue;
    const line = lineFromWorks(row);
    if (!line.category) continue;
    inScope.push(line);
  }
  const keyCount = new Map<string, number>();
  for (const l of inScope) if (l.key) keyCount.set(l.key, (keyCount.get(l.key) ?? 0) + 1);
  const candidate = new Map<string, GapRentalLine>();
  for (const l of inScope) {
    // ★ 점검(rentalGapRules)과 **같은 거르기** — 영문이 하나도 없는 번호(`0`·`1234`)는 만들지 않습니다.
    //   한쪽만 고치면 화면에는 '등록 못 하는 줄'로 보이는데 서버는 만들어 버립니다.
    if (!l.key || !looksLikeAssetId(l.key) || isOddAssetId(l.key)) continue;
    if ((keyCount.get(l.key) ?? 0) !== 1) continue;
    if (!candidate.has(l.key)) candidate.set(l.key, l);
  }

  // 5) 기기마다 어떻게 할지 정함(만들 것만 20대까지)
  const byKey = new Map<string, GapRegisterRow>();
  const put = (key: string, line: GapRentalLine | null, status: GapRegisterStatus, message: string, rowNumber: number | null = null) => {
    byKey.set(key, {
      key,
      assetId: line?.assetId || key,
      category: line?.category ?? '',
      name: line?.name ?? '',
      status,
      rowNumber,
      message,
    });
  };

  // 지금 길(앱 DB ↔ 구글시트)에 맞는 한도 — 화면이 보는 registerBatchMax() 와 같은 함수
  const batchMax = registerBatchMax();
  const head = keys.slice(0, batchMax);
  const over = keys.slice(batchMax);

  // 3') ③ W-F1 — 이번에 만들 기기마다 **어디에 만들지**(구글시트 ↔ 앱 DB)를 먼저 정합니다(createRow 와 같은 스위치).
  //     앱 DB 길 기기는 아래 4) 의 시트 판정을 **쓰지 않습니다** — 켠 뒤로 시트는 낡기만 해서
  //     앱에서 지운 기기·앱에서 번호를 바꾼 기기가 "이미 있어요"로 잘못 막힙니다.
  const toDbByKey = new Map<string, boolean>();
  for (const key of head) {
    const line = candidate.get(key);
    if (!line?.category || !canRegisterCategory(line.category)) continue;
    toDbByKey.set(key, inventoryCreateToDb(line.category));
  }

  // 시트 읽기는 **등록할 수 있는 품목 가운데 시트 길이 하나라도 남아 있으면** 예전 그대로 합니다
  // (고른 기기가 마침 앱 DB 품목뿐이어도 — 스위치가 꺼진 동안 이 함수가 글자까지 예전과 같게 돌게 하려고).
  const needSheetGuard = REGISTER_CATEGORIES.some((c) => !inventoryCreateToDb(c));

  // 4) IT재고 5탭 다시 읽기 — **시트에 만들 기기가 하나라도 있을 때만**(앱 DB 길뿐이면 구글 호출 1회를 아낍니다).
  //    읽을 때 탭이 하나라도 못 읽히면 등록 전체 거절 = 시트에 중복 줄이 생기는 것을 막는 장치(시트 길일 때만 뜻이 있음).
  const stockKeys = new Set<string>();
  if (needSheetGuard) {
    const { assets, failed } = await listAllAssets();
    if (failed.length > 0) {
      const tabs = [...new Set(failed.map((f) => f.tab))];
      console.error('[rental-gap] 등록 — IT재고 못 읽은 탭 n=%d ms=%d', tabs.length, Date.now() - t0);
      const why = failed.some(isQuotaFailure)
        ? '구글시트 1분 사용 한도에 걸린 것 같아요 — 1분쯤 뒤에'
        : '잠시 뒤';
      return fail(
        'sheet_read',
        `IT재고 시트의 ${tabs.join('·')} 탭을 못 읽어 한 대도 만들지 않았어요(${why} 다시 눌러 주세요) — ` +
          '못 읽은 탭을 "없음"으로 보면 이미 있는 기기의 줄이 하나 더 생겨요.',
      );
    }
    for (const a of assets) {
      const k = overhaulAssetKey(a.assetId);
      if (k) stockKeys.add(k);
    }
  }

  // 4') ③ W-F0 — 앱 DB 에 그 번호가 있는지 **묶음 앞에서 한 번에**(기기마다 왕복이 늘지 않게, 최대 20개 → 질의 1번).
  //     앱 DB 길에서는 이것이 **막는 기준의 전부**입니다(시트는 안 봄).
  //     스위치가 꺼져 있으면 앱 DB 를 한 번도 안 읽습니다. 못 살펴봤으면 **한 대도 만들지 않습니다**.
  const dbGuard = await checkNewAssetIds(head);
  if (dbGuard.kind === 'blocked') {
    console.error('[rental-gap] 등록 — 앱 DB 중복 확인 실패 code=%s ms=%d', dbGuard.code, Date.now() - t0);
    return fail(dbGuard.code, dbGuard.message);
  }
  const dbTaken = dbGuard.kind === 'ok' ? dbGuard.taken : null;
  const dbWhere = dbGuard.kind === 'ok' ? dbGuard.where : null;

  const targets: { key: string; line: GapRentalLine; category: GapCategory; toDb: boolean }[] = [];
  for (const key of head) {
    const line = candidate.get(key) ?? null;
    if (!line) {
      put(
        key,
        null,
        'failed',
        '임대리스트에서 지금 임대중인 줄을 하나만 찾지 못했어요 — 다시 [점검하기] 를 눌러 보고, 그래도 그러면 임대리스트를 고쳐 주세요.',
      );
      continue;
    }
    if (!canRegisterCategory(line.category)) {
      put(key, line, 'failed', `${REGISTER_CATEGORY_TEXT} 만 만들어요 — ${line.category || '품목을 모르는 줄'} 은(는) 만들지 않아요.`);
      continue;
    }
    // ③ W-F1 — 앱 DB 길이면 시트는 안 봅니다(낡은 시트가 잘못 막는 것을 없앰 — 막는 기준은 바로 아래 앱 DB 한 곳).
    const toDb = toDbByKey.get(key) === true;
    if (!toDb && stockKeys.has(key)) {
      put(key, line, 'exists', 'IT재고에 이미 줄이 있어요 — 만들지 않았어요.');
      continue;
    }
    if (dbTaken?.has(createGuardKey(key))) {
      const where = dbWhere?.get(createGuardKey(key)) ?? '';
      put(key, line, 'exists', `IT재고(앱 DB)${where ? ` ${where}` : ''}에 이미 같은 자산번호가 있어요 — 만들지 않았어요.`);
      continue;
    }
    targets.push({ key, line, category: line.category, toDb });
  }
  for (const key of over) {
    put(key, candidate.get(key) ?? null, 'left', `한 번에 ${batchMax}대까지만 만들어요 — 남은 것은 [🔁 다시] 로 이어서 해 주세요.`);
  }

  // 6) 차례로 만들기 — 기기 사이 쉼, 429 면 남은 기기는 시트를 부르지 않음, 시간이 모자라면 남김
  const warnings: string[] = [];
  const createdIds: string[] = [];
  /** 기기 사이 쉼 — 앱 DB 길이면 0(구글시트를 안 부르므로 쉴 까닭이 없음) */
  const restMs = registerRestMs();
  /** 자동 수식 붙이기 대상 — **품목(탭)마다 따로** 모읍니다(fillAutoFormulas 는 탭 하나를 받음) */
  const fillByCategory = new Map<GapCategory, { assetId: string; rowHint?: number }[]>();
  let stopped: GapRegisterStop = over.length > 0 ? 'batch' : '';

  for (let i = 0; i < targets.length; i++) {
    const { key, line, category, toDb } = targets[i];
    if (Date.now() >= deadline) {
      for (const t of targets.slice(i)) put(t.key, t.line, 'left', '시간이 모자라 아직 만들지 않았어요 — [🔁 다시] 를 눌러 주세요.');
      stopped = 'time';
      break;
    }
    if (i > 0 && restMs > 0) await sleep(restMs);

    try {
      const out = await createInventoryAsset(
        assetOf(key, line, category),
        {
          fromLocation: null,
          fromStatus: null,
          // 자산 이력 위치 칸을 비움 — '임대중' 으로 남기면 나간 기기 집계가 "오늘 나간 기기"로 셈(설계 §6-3)
          toLocation: null,
          toStatus: null,
          memo: registerMovementMemo(line),
        },
        { formulaFill: 'defer' },
      );
      put(key, line, 'created', '', out.rowNumber);
      createdIds.push(key);
      // ★ ③ W-F1 — **앱 DB 에 만든 줄은 시트 수식을 안 붙입니다**(시트에 그 줄이 없음 — 설계 ★1).
      //   시트가 계산하던 칸(구분·화면크기·모니터 사양)은 앱이 계산해 이미 넣었습니다(lib/inventory/derive.ts).
      if (out.where === 'sheet') {
        const bucket = fillByCategory.get(category);
        const one = { assetId: key, rowHint: out.rowNumber ?? undefined };
        if (bucket) bucket.push(one);
        else fillByCategory.set(category, [one]);
      }
      warnings.push(...out.warnings);
    } catch (err) {
      const f = registerFailure(err, toDb);
      console.warn('[rental-gap] 등록 — 못 만듦 where=%s code=%s', toDb ? 'db' : 'sheet', f.logTag);
      put(key, line, f.status, f.message);
      if (f.quota) {
        for (const t of targets.slice(i + 1)) {
          put(
            t.key,
            t.line,
            'left',
            toDb
              ? '사용량이 많아 멈췄어요 — 1분쯤 뒤 [🔁 다시] 를 눌러 주세요.'
              : '구글시트 1분 사용 한도에 걸려 멈췄어요 — 1분쯤 뒤 [🔁 다시] 를 눌러 주세요.',
          );
        }
        stopped = 'quota';
        break;
      }
    }
  }

  // 7) 자동 계산 칸(구분·VGA·품목·업체명·종료일·오버홀 / 모니터는 화면크기·사양·품목·업체명·종료일) —
  //    묶음이 끝나고 **탭 하나에 1번**. 던지지 않음(줄은 이미 생겼으니 성공).
  for (const [category, list] of fillByCategory) {
    try {
      const fill = await fillAutoFormulas(category, list);
      warnings.push(...fill.warnings);
    } catch {
      warnings.push(
        `${category} 새 줄의 자동 계산 칸(구분·품목·업체명·종료일 …)을 못 붙였어요 — 시트에서 위 줄 수식을 끌어 내려 주세요.`,
      );
    }
  }

  // 8) 자산 이력이 남았는지 — logAssetMovement 는 실패해도 시트 줄은 그대로라 조용히 넘어감(여기서만 확인해 알림)
  const notLogged = await missingMovements(createdIds, REGISTER_MEMO_HEAD);
  if (notLogged.length > 0) {
    warnings.push(
      `IT재고 줄은 만들었는데 자산 이력(자산 이력 화면)에 ${notLogged.length}대를 못 남겼어요 — ` +
        `${notLogged.slice(0, 5).join(', ')}${notLogged.length > 5 ? ' 외' : ''}. 시트 줄은 그대로예요.`,
    );
  }

  const rows = keys.map((k) => byKey.get(k)).filter((r): r is GapRegisterRow => r !== undefined);
  const counts = countRegisterRows(rows);
  console.info(
    '[rental-gap] 등록 code=ok 보냄=%d 다룸=%d 만듦=%d 이미=%d 실패=%d 모름=%d 남음=%d 경고=%d 멈춤=%s ms=%d',
    keys.length,
    targets.length,
    counts.created,
    counts.exists,
    counts.failed,
    counts.unknown,
    counts.left,
    warnings.length,
    stopped || '-',
    Date.now() - t0,
  );

  return {
    ok: true,
    readAt: new Date(t0).toISOString(),
    asked: keys.length,
    taken: targets.length,
    rows,
    counts,
    createdIds,
    warnings: warnings.slice(0, 40),
    stopped,
  };
}

/**
 * 방금 만든 기기 가운데 자산 이력 줄이 안 보이는 것(최대 20개라 한 번에 읽음).
 * 확인 자체가 안 되면(표·권한·설정) 빈 목록 — 거짓 경고를 띄우지 않습니다.
 */
async function missingMovements(createdIds: readonly string[], memoHead: string): Promise<string[]> {
  if (createdIds.length === 0 || !isSupabaseConfigured()) return [];
  try {
    const { data, error } = await createAdminClient()
      .from(ASSET_MOVEMENTS_TABLE)
      .select('asset_number')
      .in('asset_number', [...createdIds])
      .like('memo', `${memoHead}%`)
      .limit(1000);
    if (error) {
      console.warn('[rental-gap] 등록 — 자산 이력 확인 못 함 code=%s', error.code ?? '-');
      return [];
    }
    const found = new Set((data ?? []).map((r) => String((r as { asset_number?: unknown }).asset_number ?? '')));
    return createdIds.filter((id) => !found.has(id));
  } catch {
    console.warn('[rental-gap] 등록 — 자산 이력 확인 오류');
    return [];
  }
}
