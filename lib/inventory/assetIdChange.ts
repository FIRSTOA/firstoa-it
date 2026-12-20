import 'server-only';

/**
 * 자산번호 바꾸기 ② — **한 대 바꾸는 길은 이 파일 하나**
 * (설계 docs/tasks/2026-12-17-asset-id-change.md 결정 A1~A10·A14·A18 · §4-2 시트 · §4-3 자산 이력 · 검사실 조건 1~14).
 *
 * 차례(바꾸면 안 됨):
 *  ① 입력을 **서버가 다시 검사**(화면 값을 믿지 않음 — 확인 글자·번호 꼴·품목·이유·메모·이름은 assetIdRules 한 곳)
 *  ② **잠금** — 기록 표 it_asset_id_changes 에 state 'writing' 한 줄(부분 유일 색인 (category,row_number) where state='writing').
 *     90초 넘은 writing 은 먼저 'unknown' 으로 돌림. **표가 없으면 아무것도 안 하고 거절**(기록 없이 시트를 바꾸면 안 됨).
 *  ③ listAllAssets() **1회** — 새 번호가 5탭 **어디에도 없어야** 함. 못 읽은 탭이 하나라도 있으면 거절(A4 — "없음"으로 보지 않음).
 *  ④ readAssetIdRow(품목, **줄 번호**) 한 번 — 그 한 스냅샷에서 자산번호·시리얼·모델명이 화면이 본 값과 같은지, 두 칸이 수식이 아닌지(A3).
 *     **색인 재시도 없음** — 다르면 row_moved 로 거절(중복 번호라 '같은 번호의 다른 줄'을 찾으면 엉뚱한 줄에 씁니다).
 *  ⑤ ④~⑥ 사이에 **Supabase 호출·await 없음**(예약 C1 과 같은 규칙 — 틈을 짧게)
 *  ⑥ 시트 두 칸 쓰기(비고 → 자산번호, sheets.ts writeAssetIdCells)
 *  ⑦ 기록 줄 마감 done / failed / unknown(+ fail_code 는 **우리 code 만**)
 *  ⑧ 자산 이력 두 줄(옛 번호·새 번호, **from_location·to_location 둘 다 null** — A7. 아니면 나간 기기 집계가 "오늘 나감"으로 셈)
 *  ⑨ 색인 버리기(품목 색인은 writeAssetIdCells 안에서, 공용 색인은 여기서 forgetAssetBriefs)
 *  ⑩ ③단계 따라 옮기기(assetIdFollow) — 실패해도 ②의 결과는 ok:true 그대로
 *
 * 안 하는 것: works 쓰기 0 · `오버홀사양` 시트 쓰기 0 · 카톡 0 · 자동 재시도 0 · 되돌리기 없음(A10 — "다시 바꾸기"뿐) · 한 요청 한 대(A14).
 * 로그 `[asset-id-change]` + code·품목·줄 번호·ms 만 — 자산번호·모델·시리얼·비고·업체명·사람 이름 금지, Supabase 오류는 **code 만**
 * (details 에 줄 값이 통째로 들어옴 — A18).
 *
 * ── ③ W-G(2026-12-20) — **앱 DB 길**(`inventoryAssetIdToDb(품목)`) ──
 * 위 차례는 그대로이고 ③④⑥ 셋만 바뀝니다:
 *   ③ 새 번호가 이미 있나 = **앱 DB 살아 있는 줄**에서(시트 5탭 읽기 대신). 읽기가 실패하면 **'없음'으로 보지 않고 거절**.
 *   ④ 줄 확인 = 사람이 미리 보기에서 고른 **줄 id**(`it_stock_assets.id`) 한 줄을 읽어 품목·옛 번호·시리얼 뒤 4자리·모델명을 견줌.
 *      (자산번호로 줄을 찾지 않습니다 — 겹친 번호가 남의 줄을 고칩니다. 그래서 여기서는 **같은 번호가 두 줄이어도 거절하지 않습니다**.)
 *   ⑥ 쓰기 = `writeRowUpdateCells` **한 문장 조건부 update** — `updated_at`·`asset_id`(비고를 쓸 때는 `history` 도) **원문**이 그대로일 때만,
 *      자산번호와 비고를 **같은 문장**에서(시트 길의 "비고 먼저 → 번호 나중" 반쯤 쓴 상태가 구조적으로 사라짐),
 *      `app_fields` 에 `asset_id`·`history` 를 **같이 claim**(안 하면 10분 뒤 담기가 시트 옛 번호로 되돌림).
 * 시트에는 **한 글자도 안 씁니다** — 그 줄은 옛 번호 그대로 남고, 담기가 `ownerConflict` 로 그 줄을 통째로 건너뜁니다(일부러).
 * 사라지는 것(시트에만 있던 것): 머리줄 글자 검사 · 수식 칸 검사 · 429 quota · 줄 밀림(row_moved 는 id 재확인으로 남음) · 6초 제한.
 *
 * ── ③ W-F2 M14(2026-12-20) — **앱이 만든 기기도 바꿀 수 있음** ──
 * `'create'` 를 켠 2026-12-20 부터 새 기기는 앱 DB 에만 생기고(`sheet_row` 비어 있음), 그런 줄은 기록 표
 * `it_asset_id_changes.row_number`(not null · 2~1000000)에 넣을 값이 없어 `app_made` 로 거절했습니다
 * (= 그날 이후 등록한 기기는 자산번호를 영영 못 고침). 이제 **줄 id 로 만든 가짜 줄 번호 900000~999999**
 * (`assetIdRules.lockRowNumberFor`, 순수)를 넣습니다 — **SQL 변경 0**. 실제 시트 줄 번호(수천 줄)와 안 겹칩니다.
 * 잠금·쓰기 규칙은 그대로이고, **시트 줄이 있는 기기는 예전과 같은 값**이라 동작이 글자까지 같습니다.
 */

import { DATA_SOURCE } from '@/lib/dataSource';
import { inventoryAssetIdToDb, inventoryAssetIdToDbAny, inventoryRowUpdateToDbAny } from './config';
import {
  ASSET_ID_VALUE_FIELDS,
  readAssetIdDbRow,
  readAssetIdDbRowsByNumber,
  writeRowUpdateCells,
  type AssetIdDbRow,
  type RowUpdateWriteResult,
  type StockValueField,
} from './assetStore';
import { IT_ASSET_ID_CHANGES_TABLE, createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { forgetAssetBriefs } from './assetIndex';
import {
  ASSET_ID_CONFIRM_WORD,
  ASSET_ID_MAX,
  assetIdChangeMemo,
  assetIdKey,
  checkNewAssetId,
  cleanAssetIdBy,
  cleanAssetIdMemo,
  isAssetIdCategory,
  isAssetIdReason,
  isConfirmWord,
  lockRowNumberFor,
  planHistoryWithOldId,
  type AssetIdCategory,
  type AssetIdReason,
  type HistoryPlan,
  sameSerialSeen,
} from './assetIdRules';
import { followAssetId, type FollowResult, type FollowTargets } from './assetIdFollow';
import { logAssetMovement } from './movements';
import { isSheetWriteRefused, listAllAssets, readAssetIdRow, writeAssetIdCells } from './sheets';

// ───────── 입력·결과 ─────────

export type ChangeAssetIdInput = {
  category: AssetIdCategory;
  rowNumber: number;
  /**
   * ③ W-G — 앱 DB 길에서 **줄을 가리키는 유일한 값**(`it_stock_assets.id`, 미리 보기가 준 그대로).
   * 시트 길에서는 안 씁니다(그쪽은 품목 + 줄 번호).
   */
  rowId?: string;
  /** 화면이 본 값(줄 확인용 — 서버가 그 줄을 다시 읽어 견줌) */
  oldAssetId: string;
  serialNo: string;
  model: string;
  newAssetId: string;
  reason: AssetIdReason;
  memo: string;
  by: string;
  /** 확인 글자 — '바꾸기' 여야 함 */
  confirm: string;
  follow: FollowTargets;
};

export type ChangeAssetIdResult =
  | {
      ok: true;
      oldAssetId: string;
      newAssetId: string;
      changeId: string;
      /** 비고 꼬리 `구번호 …` 를 실제로 썼나 */
      historyWritten: boolean;
      historyReason: HistoryPlan['reason'];
      /** 자산 이력 두 줄 중 하나라도 못 남겼으면 true(시트 바꾸기는 성공) */
      movementWarning: boolean;
      follow: Record<string, number | null>;
      /** 고른 항목 중 하나라도 못 옮겼으면 true */
      followWarning: boolean;
    }
  | { ok: false; code: string; message: string; state?: 'unknown' };

// ───────── 작은 것들 ─────────

const TAG = '[asset-id-change]';
/** 90초 넘은 'writing' 줄은 버려진 것으로 보고 'unknown' 으로 돌림(설계 §4-1) */
const LOCK_STALE_MS = 90_000;
/** 시트에 적혀 있던 글자(old_asset_id)·새 번호 칸 길이 — DB 검사 it_asset_id_changes_asset_id_len 과 같음 */
const SHEET_ID_TEXT_MAX = 60;

type DbError = { code?: string | null } | null | undefined;

function codeOf(error: DbError): string {
  const c = typeof error?.code === 'string' ? error.code : '';
  return /^[A-Za-z0-9_]{1,12}$/.test(c) ? c : 'unknown';
}

/** 표 없음 — 42P01(Postgres)·PGRST205(PostgREST 스키마 캐시) 만(권한·연결 오류를 "없음"으로 보지 않음) */
function isMissingChangesTable(error: DbError): boolean {
  const c = error?.code ?? '';
  return c === '42P01' || c === 'PGRST205';
}

function fail(code: string, message: string, state?: 'unknown'): ChangeAssetIdResult {
  return state ? { ok: false, code, message, state } : { ok: false, code, message };
}

/** 글자 견주기 — NFKC · 공백 하나로 · 앞뒤 공백 뗌 · 대문자(시리얼·모델명 줄 확인용) */
function sameText(a: string, b: string): boolean {
  const norm = (v: string) => String(v ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toUpperCase();
  return norm(a) === norm(b);
}

const EMPTY_FOLLOW: FollowResult = {
  purchase: null,
  zone: null,
  assign: null,
  reserveMark: null,
  overhaul: null,
  swSeat: null,
};

function cleanTargets(raw: unknown): FollowTargets {
  const t = (raw ?? {}) as Partial<Record<keyof FollowTargets, unknown>>;
  return {
    purchase: t.purchase === true,
    zone: t.zone === true,
    assign: t.assign === true,
    reserveMark: t.reserveMark === true,
    overhaul: t.overhaul === true,
    swSeat: t.swSeat === true,
  };
}

// ───────── 한 대 바꾸기 ─────────

export async function changeAssetIdOnce(input: ChangeAssetIdInput): Promise<ChangeAssetIdResult> {
  const started = Date.now();
  const log = (code: string, category: string, rowNumber: number) =>
    console.info(`${TAG} code=${code} category=${category || '-'} row=${rowNumber || 0} ms=${Date.now() - started}`);

  // ① 서버가 다시 검사 — 화면 값을 믿지 않음
  const category = String(input?.category ?? '');
  if (!isAssetIdCategory(category)) {
    log('bad_category', category, 0);
    return fail('bad_category', '이 품목은 자산번호를 바꿀 수 없어요.');
  }
  // ③ W-G — 이 품목을 앱 DB 로 바꾸나. 켜져 있지 않으면 아래에서 예전처럼 시트 길(또는 'paused')로 갑니다.
  const useDb = inventoryAssetIdToDb(category);
  const rowNumber = Number(input?.rowNumber);
  // 줄 번호 — 시트 길은 **화면이 보낸 줄 번호로 줄을 찾습니다**. 앱 DB 길은 줄 id 로 찾고 줄 번호는 DB 에서 가져옵니다.
  if (!useDb && (!Number.isInteger(rowNumber) || rowNumber < 2)) {
    log('bad_row', category, 0);
    return fail('bad_row', '줄 번호가 올바르지 않아요 — 🔄 다시 읽은 뒤 열어 주세요.');
  }
  if (!isConfirmWord(input?.confirm)) {
    log('confirm', category, rowNumber);
    return fail('confirm', `확인 칸에 '${ASSET_ID_CONFIRM_WORD}' 를 그대로 적어 주세요.`);
  }
  if (DATA_SOURCE !== 'sheets') {
    log('off', category, rowNumber);
    return fail('off', '지금은 구글시트 연동 중이 아니라 이 기능이 꺼져 있어요.');
  }
  if (!useDb) {
    // ③ W-G — 자산번호 바꾸기는 앱 DB 로 켜졌는데 **이 품목만 아직 안 켜진** 경우.
    //   그 품목은 시트가 원본이라 앱 DB 번호만 바꾸면 write-through 열쇠(`expectAssetId`)가 영영 안 맞아 줄이 끊깁니다.
    if (inventoryAssetIdToDbAny()) {
      log('category_off', category, rowNumber);
      return fail(
        'category_off',
        '그 품목은 아직 구글시트가 원본이라 지금은 자산번호를 못 바꿔요 — 그 품목을 앱 DB 로 켠 뒤에 해 주세요.',
      );
    }
    // ③ W-E2 ★2 — 줄 수정만 앱 DB 로 간 동안은 막습니다.
    // 시트 길은 시트 비고를 읽어 writeThrough.noteAssetIdWritten 으로 앱 DB 에 되적는데, 그 함수는 칸 주인(app_fields)을 안 봐서
    // **앱이 고쳐 둔 비고가 옛 시트 값으로 조용히 덮입니다**. `'asset-id'` scope 를 같이 켜면 위 앱 DB 길로 갑니다.
    if (inventoryRowUpdateToDbAny()) {
      log('paused', category, rowNumber);
      return fail('paused', '자산번호 바꾸기는 지금 잠시 막혀 있어요 — IT재고를 앱 DB 로 옮기는 중이에요(그 사이에 번호를 바꾸면 앱에서 고친 비고가 조용히 사라집니다).');
    }
  }
  if (!isSupabaseConfigured()) {
    log('no_db', category, rowNumber);
    return fail('no_db', '앱 DB 설정이 없어 기록을 남길 수 없어요 — 기록 없이 시트를 바꾸지 않아요.');
  }

  const oldAssetId = String(input?.oldAssetId ?? '').trim();
  const oldKey = assetIdKey(oldAssetId);
  if (!oldAssetId || !oldKey || oldAssetId.length > SHEET_ID_TEXT_MAX || oldKey.length > ASSET_ID_MAX) {
    log('bad_old', category, rowNumber);
    return fail('bad_old', '지금 자산번호가 비었거나 너무 길어요 — 이 기기는 앱에서 바꿀 수 없어요.');
  }

  const check = checkNewAssetId(input?.newAssetId, oldKey);
  if (!check.ok) {
    log(`new_${check.code}`, category, rowNumber);
    return fail(`new_${check.code}`, check.message);
  }
  const newAssetId = check.value;
  const newKey = check.key;

  const reason = String(input?.reason ?? '');
  if (!isAssetIdReason(reason)) {
    log('bad_reason', category, rowNumber);
    return fail('bad_reason', '왜 바꾸는지 골라 주세요.');
  }
  const memo = cleanAssetIdMemo(input?.memo);
  const by = cleanAssetIdBy(input?.by);
  const targets = cleanTargets(input?.follow);

  const db = createAdminClient();

  // ③ W-G ④' — 앱 DB 길은 **잠금보다 먼저** 그 줄 하나를 읽습니다.
  //   까닭: 잠금 열쇠(줄 번호)를 화면 값이 아니라 **DB 에 적힌 값**으로 잡아야 하기 때문입니다.
  //   줄은 **id 로만** 찾습니다 — 번호로 찾으면 겹친 번호에서 남의 줄을 고칩니다.
  //   앱이 만든 줄(줄 번호 없음)도 여기를 지나갑니다 — 잠금 번호는 아래 `lockRow` 가 줄 id 로 만듭니다(③ W-F2 M14).
  let dbRow: AssetIdDbRow | null = null;
  if (useDb) {
    const rowId = String(input?.rowId ?? '').trim();
    if (!rowId) {
      log('no_row_id', category, 0);
      return fail('no_row_id', '어느 줄인지 알 수 없어요 — 창을 닫고 다시 열어 주세요.');
    }
    const read = await readAssetIdDbRow(rowId);
    if (read.kind === 'no_table') {
      log('stock_no_table', category, 0);
      return fail('stock_no_table', 'IT재고 표(앱 DB)가 아직 준비되지 않았어요 — SQL 67번을 먼저 해 주세요. 아무것도 안 바꿨어요.');
    }
    if (read.kind === 'failed') {
      log('stock_read', category, 0);
      return fail('stock_read', 'IT재고(앱 DB)를 읽지 못해 아무것도 안 바꿨어요 — 잠시 뒤 다시 해 주세요.');
    }
    if (read.kind === 'not_found') {
      log('row_gone', category, 0);
      return fail('row_gone', '그 줄을 찾지 못했어요(지워졌거나 바뀌었어요) — 🔄 다시 읽은 뒤 해 주세요.');
    }
    dbRow = read.row;
    // 줄 재확인 — 품목·옛 자산번호·시리얼 뒤 4자리·모델명이 화면이 본 값과 같아야(겹친 번호에서 엉뚱한 줄을 막는 마지막 벽)
    if (
      dbRow.category !== category ||
      assetIdKey(dbRow.assetIdRaw) !== oldKey ||
      !sameSerialSeen(dbRow.serialNo, input?.serialNo ?? '') ||
      !sameText(dbRow.model, input?.model ?? '')
    ) {
      log('row_moved', category, 0);
      return fail(
        'row_moved',
        '그 사이 이 기기가 바뀐 것 같아요(품목·자산번호·시리얼·모델명이 화면과 달라요) — 아무것도 안 바꿨어요. 🔄 다시 읽은 뒤 해 주세요.',
      );
    }
  }
  /**
   * 잠금·기록 표의 줄 번호 — 시트 길은 화면이 보낸 값, 앱 DB 길은 **DB 에 적힌 값**.
   *
   * ③ W-F2 M14(2026-12-20) — **앱이 만든 줄**(`sheet_row` 가 비어 있음)은 줄 id 로 만든 **가짜 줄 번호 900000~999999**
   * (`lockRowNumberFor` — 순수, assetIdRules 한 곳). 그 전에는 넣을 값이 없어 `app_made` 로 거절했고,
   * 그래서 2026-12-20 에 ③ `'create'` 를 켠 뒤 등록한 기기는 자산번호를 영영 못 고쳤습니다.
   * 잠금(부분 유일 색인 `(category, row_number) where state='writing'`)은 그대로 돕니다 — 같은 줄 id 는 늘 같은 값이라서요.
   * **시트 줄이 있는 기기는 예전과 같은 값**이라 동작이 글자까지 같습니다.
   */
  const lockRow = useDb && dbRow ? lockRowNumberFor(dbRow.sheetRow, dbRow.id) : rowNumber;

  // ② 잠금 — 그 시트 줄(품목 + 줄 번호)마다 진행 중 한 줄만
  const stale = await db
    .from(IT_ASSET_ID_CHANGES_TABLE)
    .update({ state: 'unknown', fail_code: 'stale_lock' })
    .eq('category', category)
    .eq('row_number', lockRow)
    .eq('state', 'writing')
    .lt('created_at', new Date(Date.now() - LOCK_STALE_MS).toISOString());
  if (stale.error) {
    const noTable = isMissingChangesTable(stale.error);
    console.warn(`${TAG} lock_stale code=${codeOf(stale.error)}`);
    log(noTable ? 'no_table' : 'db', category, lockRow);
    return noTable
      ? fail('no_table', '바꾼 기록을 남길 표가 아직 없어요(SQL 61번) — 기록 없이 자산번호를 바꾸지 않아요.')
      : fail('db', '앱 DB 에 기록을 남기지 못해 아무것도 안 바꿨어요 — 잠시 뒤 다시 해 주세요.');
  }

  const claim = await db
    .from(IT_ASSET_ID_CHANGES_TABLE)
    .insert({
      old_key: oldKey,
      old_asset_id: oldAssetId,
      new_key: newKey,
      new_asset_id: newAssetId,
      category,
      row_number: lockRow,
      reason,
      memo,
      by_name: by,
    })
    .select('id')
    .single();
  if (claim.error || !claim.data) {
    const code = codeOf(claim.error);
    console.warn(`${TAG} lock_claim code=${code}`);
    log(code === '23505' ? 'busy' : 'db', category, lockRow);
    if (code === '23505') {
      return fail('busy', '다른 분이 지금 이 줄을 바꾸고 있어요 — 잠시 뒤 다시 해 주세요.');
    }
    return isMissingChangesTable(claim.error)
      ? fail('no_table', '바꾼 기록을 남길 표가 아직 없어요(SQL 61번) — 기록 없이 자산번호를 바꾸지 않아요.')
      : fail('db', '앱 DB 에 기록을 남기지 못해 아무것도 안 바꿨어요 — 잠시 뒤 다시 해 주세요.');
  }
  const changeId = String((claim.data as { id?: unknown }).id ?? '');

  /** 기록 줄 마감 — id 로만. 실패해도 바꾸기 결과는 그대로(로그만) */
  const finish = async (state: 'done' | 'failed' | 'unknown', failCode: string): Promise<void> => {
    const up = await db
      .from(IT_ASSET_ID_CHANGES_TABLE)
      .update({ state, fail_code: failCode.slice(0, 40) })
      .eq('id', changeId);
    if (up.error) console.warn(`${TAG} finish code=${codeOf(up.error)} state=${state}`);
  };

  /** 두 길이 같이 쓰는 결과 — 방금 읽은 옛 번호 원문 · 비고 꼬리를 썼나 · 꼬리 계획 까닭 */
  let oldIdText: string;
  let wroteHistory: boolean;
  let historyReason: HistoryPlan['reason'];

  if (useDb && dbRow) {
    // ③' 새 번호가 **앱 DB 살아 있는 줄** 어디에도 없어야 함.
    //   ★ `asset_id` 에 DB 유일 색인이 없으므로(④단계에서 겁니다) **이 검사가 유일한 방어**입니다 —
    //     읽기가 실패하면 '없음'으로 보지 않고 거절합니다.
    //   사람이 `A 0001` 처럼 가운데 공백을 넣어 적으면 보이는 글자(`newAssetId`)와 열쇠(`newKey`)가 달라져
    //   두 글자를 **둘 다** 찾아 봅니다(보통은 같아서 한 번).
    const takenTexts = Array.from(new Set([newAssetId, newKey])).filter(Boolean);
    const takenReads = await Promise.all(takenTexts.map((t) => readAssetIdDbRowsByNumber(t)));
    const takenBad = takenReads.find((r) => r.kind !== 'ok');
    if (takenBad) {
      await finish('failed', takenBad.kind === 'no_table' ? 'stock_no_table' : 'stock_read');
      log('stock_read', category, lockRow);
      return fail('stock_read', '새 번호가 이미 있는지 확인하지 못해 아무것도 안 바꿨어요 — 잠시 뒤 다시 해 주세요.');
    }
    const takenCats = new Set<string>();
    for (const r of takenReads) if (r.kind === 'ok') for (const row of r.rows) takenCats.add(row.category);
    if (takenCats.size > 0) {
      await finish('failed', 'new_taken');
      log('new_taken', category, lockRow);
      return fail('new_taken', `그 번호는 이미 IT재고 ${Array.from(takenCats).join('·')} 에 있어요 — 다른 번호를 적어 주세요.`);
    }

    // ⑤ 비고 꼬리 계획(순수) — 옛 번호에 쓸 수 없는 글자가 있으면 비고를 안 건드림
    const plan = planHistoryWithOldId(dbRow.historyRaw, dbRow.assetIdRaw);

    // ⑥ **한 문장 조건부 update** — 자산번호와 비고를 같은 문장에서, 방금 읽은 원문·updated_at 이 그대로일 때만.
    //    `app_fields` 에 asset_id·history 를 같이 claim(안 하면 10분 뒤 담기가 시트 옛 번호로 되돌립니다).
    const values: Partial<Record<StockValueField, string>> = { asset_id: newAssetId };
    const expect: Partial<Record<StockValueField, string>> = { asset_id: dbRow.assetIdRaw };
    if (plan.changed) {
      values.history = plan.history;
      // 비고를 쓸 때만 비고도 조건에 넣습니다(꼬리를 묵은 글에 덧붙이지 않게).
      // 안 쓸 때는 안 넣습니다 — `updated_at` 트리거가 줄 전체를 이미 지키고,
      //   긴 비고를 조건에 넣으면 질의 주소가 너무 길어져 414 가 날 수 있습니다.
      expect.history = dbRow.historyRaw;
    }
    const res: RowUpdateWriteResult = await writeRowUpdateCells({
      id: dbRow.id,
      updatedAt: dbRow.updatedAt,
      values,
      expect,
      appFields: dbRow.appFields,
      claimFields: ASSET_ID_VALUE_FIELDS,
    });
    if (res.kind !== 'written') {
      if (res.kind === 'uncertain') {
        await finish('unknown', 'db_uncertain');
        log('write_unknown', category, lockRow);
        // 썼을 수도 있음 → 공용 색인을 버려 다음 읽기가 새 값을 보게 함
        forgetAssetBriefs();
        return fail(
          'write_unknown',
          '바꿨는지 확인이 안 됐어요 — 새로 고쳐 지금 번호를 보고, 이미 바뀌었으면 다시 누르지 마세요.',
          'unknown',
        );
      }
      const code = res.kind === 'conflict' ? 'row_changed' : res.kind === 'no_table' ? 'stock_no_table' : `db_${res.code}`;
      await finish('failed', code);
      log(code, category, lockRow);
      if (res.kind === 'conflict') {
        return fail('row_changed', '그 사이 이 기기가 바뀌어 아무것도 안 바꿨어요 — 🔄 다시 읽은 뒤 해 주세요.');
      }
      if (res.kind === 'no_table') {
        return fail('stock_no_table', 'IT재고 표(앱 DB)가 아직 준비되지 않았어요 — SQL 67번을 먼저 해 주세요. 아무것도 안 바꿨어요.');
      }
      return res.code === 'too_long'
        ? fail('too_long', '비고가 너무 길어 꼬리를 못 붙였어요 — 아무것도 안 바꿨어요.')
        : fail('write_failed', '자산번호를 바꾸지 못했어요 — 그대로예요. 잠시 뒤 다시 해 주세요.');
    }
    await finish('done', '');
    oldIdText = dbRow.assetIdRaw;
    wroteHistory = plan.changed;
    historyReason = plan.reason;
  } else {
    // ③ 새 번호가 5탭 어디에도 없어야 함 — 읽기 1회, 못 읽은 탭이 있으면 거절
    let read: Awaited<ReturnType<typeof listAllAssets>>;
    try {
      read = await listAllAssets();
    } catch {
      await finish('failed', 'sheet_read');
      log('sheet_read', category, lockRow);
      return fail('sheet_read', '시트를 읽지 못해 아무것도 안 바꿨어요 — 잠시 뒤 다시 해 주세요.');
    }
    if (read.failed.length > 0) {
      await finish('failed', 'tab_unread');
      log('tab_unread', category, lockRow);
      return fail(
        'tab_unread',
        `IT재고 ${read.failed.map((f) => f.tab).join('·')} 탭을 못 읽어서 새 번호가 이미 있는지 알 수 없어요 — 아무것도 안 바꿨어요.`,
      );
    }
    const taken = read.assets.filter((a) => assetIdKey(a.assetId) === newKey);
    if (taken.length > 0) {
      await finish('failed', 'new_taken');
      log('new_taken', category, lockRow);
      return fail(
        'new_taken',
        `그 번호는 이미 IT재고 ${Array.from(new Set(taken.map((a) => a.category))).join('·')} 탭에 있어요 — 다른 번호를 적어 주세요.`,
      );
    }

    // ④ 그 줄을 다시 읽어 확인 — 줄 번호로만(색인 재시도 없음)
    let target: Awaited<ReturnType<typeof readAssetIdRow>>;
    try {
      target = await readAssetIdRow(category, lockRow);
    } catch (err) {
      const kind = isSheetWriteRefused(err) ? err.kind : 'read';
      await finish('failed', `row_${kind}`);
      log(`row_${kind}`, category, lockRow);
      return fail(
        `row_${kind}`,
        isSheetWriteRefused(err) ? err.message : '그 줄을 읽지 못해 아무것도 안 바꿨어요 — 잠시 뒤 다시 해 주세요.',
      );
    }
    // 시리얼은 화면이 가린 값(`…3421`)을 보내므로 뒤 4자리로 견줍니다(전체 시리얼을 브라우저로 안 보냄 — sameSerialSeen 한 곳)
    if (assetIdKey(target.assetId) !== oldKey || !sameSerialSeen(target.serialNo, input?.serialNo ?? '') || !sameText(target.model, input?.model ?? '')) {
      await finish('failed', 'row_moved');
      log('row_moved', category, lockRow);
      return fail(
        'row_moved',
        '그 사이 시트 줄이 바뀐 것 같아요(자산번호·시리얼·모델명이 화면과 달라요) — 아무것도 안 바꿨어요. 🔄 다시 읽은 뒤 해 주세요.',
      );
    }
    if (target.assetIdFormula || target.remarkFormula) {
      await finish('failed', 'formula');
      log('formula', category, lockRow);
      return fail('formula', '자산번호·비고 칸이 시트 자동 계산(수식)이라 앱에서 못 바꿔요 — 아무것도 안 바꿨어요.');
    }

    // ⑤ 여기부터 ⑥ 까지 Supabase 호출·await 없음(틈을 짧게 — 예약 C1 과 같은 규칙)
    const plan = planHistoryWithOldId(target.history, target.assetId);

    // ⑥ 시트 두 칸 — 비고 먼저 → 자산번호 나중
    let write: Awaited<ReturnType<typeof writeAssetIdCells>>;
    try {
      write = await writeAssetIdCells(target, { newAssetId, history: plan.changed ? plan.history : null });
    } catch (err) {
      const kind = isSheetWriteRefused(err) ? err.kind : 'error';
      await finish('failed', `write_${kind}`);
      log(`write_${kind}`, category, lockRow);
      return fail(
        `write_${kind}`,
        isSheetWriteRefused(err) ? err.message : '시트에 쓰지 못해 아무것도 안 바꿨어요 — 잠시 뒤 다시 해 주세요.',
      );
    }

    // ⑦ 기록 마감 — 'done' 은 시트 응답이 성공일 때만
    if (!write.ok) {
      await finish(write.state, `sheet_${write.quota ? 'quota' : (write.status ?? 'none')}`);
      log(`write_${write.state}`, category, lockRow);
      // 모름(unknown) = 시트에 썼을 수도 있음 → 공용 색인을 버려 다음 읽기가 새 값을 보게 함
      // (품목 색인은 writeAssetIdCells 의 finally 가 이미 버렸습니다 — 검사실 권고 1, 2026-12-17)
      if (write.state === 'unknown') forgetAssetBriefs();
      return write.state === 'unknown'
        ? fail(
            'write_unknown',
            `시트에 썼는지 알 수 없어요 — 시트에서 ${category} 탭 ${lockRow}번째 줄을 보고, 이미 바뀌었으면 다시 누르지 마세요.`,
            'unknown',
          )
        : fail('write_failed', '시트에 쓰지 못했어요 — 자산번호는 그대로예요. 잠시 뒤 다시 해 주세요.');
    }
    await finish('done', '');
    oldIdText = target.assetId;
    wroteHistory = write.wroteHistory;
    historyReason = plan.reason;
  }

  // ⑧ 자산 이력 두 줄 — from/to 둘 다 null(나간 기기 집계에 안 세게 — A7), 기존 줄의 번호는 안 바꿈(A8)
  const historyMemo = assetIdChangeMemo(oldIdText, newAssetId, reason, by);
  const moveBase = {
    category,
    fromLocation: null,
    toLocation: null,
    fromStatus: null,
    toStatus: null,
    actor: by,
    memo: historyMemo,
  } as const;
  const [loggedOld, loggedNew] = await Promise.all([
    logAssetMovement({ ...moveBase, assetNumber: oldIdText }),
    logAssetMovement({ ...moveBase, assetNumber: newAssetId }),
  ]);
  const movementWarning = !loggedOld || !loggedNew;
  if (movementWarning) console.warn(`${TAG} movement code=partial category=${category} row=${lockRow}`);

  // ⑨ 공용 색인 버리기(품목 10분 색인은 writeAssetIdCells 안에서 — 앱 DB 길은 시트 색인을 안 씀)
  forgetAssetBriefs();

  // ⑩ ③단계 따라 옮기기 — 실패해도 번호 바꾸기는 성공 그대로
  let follow: FollowResult = { ...EMPTY_FOLLOW };
  try {
    follow = await followAssetId({ oldKey, oldAssetId: oldIdText, newKey, newAssetId, category, targets });
  } catch {
    console.warn(`${TAG} follow code=throw category=${category} row=${lockRow}`);
  }
  const followWarning = (Object.keys(targets) as (keyof FollowTargets)[]).some((k) => targets[k] && follow[k] === null);
  const saved = await db.from(IT_ASSET_ID_CHANGES_TABLE).update({ follow }).eq('id', changeId);
  if (saved.error) console.warn(`${TAG} follow_save code=${codeOf(saved.error)}`);

  log('ok', category, lockRow);
  return {
    ok: true,
    oldAssetId: oldIdText,
    newAssetId,
    changeId,
    historyWritten: wroteHistory,
    historyReason,
    movementWarning,
    follow,
    followWarning,
  };
}
