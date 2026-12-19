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
 */

import { DATA_SOURCE } from '@/lib/dataSource';
import { inventoryRowUpdateToDbAny } from './config';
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
  const rowNumber = Number(input?.rowNumber);
  if (!isAssetIdCategory(category)) {
    log('bad_category', category, 0);
    return fail('bad_category', '이 품목은 자산번호를 바꿀 수 없어요.');
  }
  if (!Number.isInteger(rowNumber) || rowNumber < 2) {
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
  // ③ W-E2 ★2 — 줄 수정이 앱 DB 로 간 동안은 막습니다.
  // 이 길은 시트 비고를 읽어 writeThrough.noteAssetIdWritten 으로 앱 DB 에 되적는데, 그 함수는 칸 주인(app_fields)을 안 봐서
  // **앱이 고쳐 둔 비고가 옛 시트 값으로 조용히 덮입니다**. W-G(자산번호 바꾸기를 앱 DB 로)에서 풉니다.
  if (inventoryRowUpdateToDbAny()) {
    log('paused', category, rowNumber);
    return fail('paused', '자산번호 바꾸기는 지금 잠시 막혀 있어요 — IT재고를 앱 DB 로 옮기는 중이에요(그 사이에 번호를 바꾸면 앱에서 고친 비고가 조용히 사라집니다).');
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

  // ② 잠금 — 그 시트 줄(품목 + 줄 번호)마다 진행 중 한 줄만
  const stale = await db
    .from(IT_ASSET_ID_CHANGES_TABLE)
    .update({ state: 'unknown', fail_code: 'stale_lock' })
    .eq('category', category)
    .eq('row_number', rowNumber)
    .eq('state', 'writing')
    .lt('created_at', new Date(Date.now() - LOCK_STALE_MS).toISOString());
  if (stale.error) {
    const noTable = isMissingChangesTable(stale.error);
    console.warn(`${TAG} lock_stale code=${codeOf(stale.error)}`);
    log(noTable ? 'no_table' : 'db', category, rowNumber);
    return noTable
      ? fail('no_table', '바꾼 기록을 남길 표가 아직 없어요(SQL 61번) — 기록 없이 시트를 바꾸지 않아요.')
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
      row_number: rowNumber,
      reason,
      memo,
      by_name: by,
    })
    .select('id')
    .single();
  if (claim.error || !claim.data) {
    const code = codeOf(claim.error);
    console.warn(`${TAG} lock_claim code=${code}`);
    log(code === '23505' ? 'busy' : 'db', category, rowNumber);
    if (code === '23505') {
      return fail('busy', '다른 분이 지금 이 줄을 바꾸고 있어요 — 잠시 뒤 다시 해 주세요.');
    }
    return isMissingChangesTable(claim.error)
      ? fail('no_table', '바꾼 기록을 남길 표가 아직 없어요(SQL 61번) — 기록 없이 시트를 바꾸지 않아요.')
      : fail('db', '앱 DB 에 기록을 남기지 못해 아무것도 안 바꿨어요 — 잠시 뒤 다시 해 주세요.');
  }
  const changeId = String((claim.data as { id?: unknown }).id ?? '');

  /** 기록 줄 마감 — id 로만. 실패해도 시트 결과는 그대로(로그만) */
  const finish = async (state: 'done' | 'failed' | 'unknown', failCode: string): Promise<void> => {
    const up = await db
      .from(IT_ASSET_ID_CHANGES_TABLE)
      .update({ state, fail_code: failCode.slice(0, 40) })
      .eq('id', changeId);
    if (up.error) console.warn(`${TAG} finish code=${codeOf(up.error)} state=${state}`);
  };

  // ③ 새 번호가 5탭 어디에도 없어야 함 — 읽기 1회, 못 읽은 탭이 있으면 거절
  let read: Awaited<ReturnType<typeof listAllAssets>>;
  try {
    read = await listAllAssets();
  } catch {
    await finish('failed', 'sheet_read');
    log('sheet_read', category, rowNumber);
    return fail('sheet_read', '시트를 읽지 못해 아무것도 안 바꿨어요 — 잠시 뒤 다시 해 주세요.');
  }
  if (read.failed.length > 0) {
    await finish('failed', 'tab_unread');
    log('tab_unread', category, rowNumber);
    return fail(
      'tab_unread',
      `IT재고 ${read.failed.map((f) => f.tab).join('·')} 탭을 못 읽어서 새 번호가 이미 있는지 알 수 없어요 — 아무것도 안 바꿨어요.`,
    );
  }
  const taken = read.assets.filter((a) => assetIdKey(a.assetId) === newKey);
  if (taken.length > 0) {
    await finish('failed', 'new_taken');
    log('new_taken', category, rowNumber);
    return fail(
      'new_taken',
      `그 번호는 이미 IT재고 ${Array.from(new Set(taken.map((a) => a.category))).join('·')} 탭에 있어요 — 다른 번호를 적어 주세요.`,
    );
  }

  // ④ 그 줄을 다시 읽어 확인 — 줄 번호로만(색인 재시도 없음)
  let target: Awaited<ReturnType<typeof readAssetIdRow>>;
  try {
    target = await readAssetIdRow(category, rowNumber);
  } catch (err) {
    const kind = isSheetWriteRefused(err) ? err.kind : 'read';
    await finish('failed', `row_${kind}`);
    log(`row_${kind}`, category, rowNumber);
    return fail(
      `row_${kind}`,
      isSheetWriteRefused(err) ? err.message : '그 줄을 읽지 못해 아무것도 안 바꿨어요 — 잠시 뒤 다시 해 주세요.',
    );
  }
  // 시리얼은 화면이 가린 값(`…3421`)을 보내므로 뒤 4자리로 견줍니다(전체 시리얼을 브라우저로 안 보냄 — sameSerialSeen 한 곳)
  if (assetIdKey(target.assetId) !== oldKey || !sameSerialSeen(target.serialNo, input?.serialNo ?? '') || !sameText(target.model, input?.model ?? '')) {
    await finish('failed', 'row_moved');
    log('row_moved', category, rowNumber);
    return fail(
      'row_moved',
      '그 사이 시트 줄이 바뀐 것 같아요(자산번호·시리얼·모델명이 화면과 달라요) — 아무것도 안 바꿨어요. 🔄 다시 읽은 뒤 해 주세요.',
    );
  }
  if (target.assetIdFormula || target.remarkFormula) {
    await finish('failed', 'formula');
    log('formula', category, rowNumber);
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
    log(`write_${kind}`, category, rowNumber);
    return fail(
      `write_${kind}`,
      isSheetWriteRefused(err) ? err.message : '시트에 쓰지 못해 아무것도 안 바꿨어요 — 잠시 뒤 다시 해 주세요.',
    );
  }

  // ⑦ 기록 마감 — 'done' 은 시트 응답이 성공일 때만
  if (!write.ok) {
    await finish(write.state, `sheet_${write.quota ? 'quota' : (write.status ?? 'none')}`);
    log(`write_${write.state}`, category, rowNumber);
    // 모름(unknown) = 시트에 썼을 수도 있음 → 공용 색인을 버려 다음 읽기가 새 값을 보게 함
    // (품목 색인은 writeAssetIdCells 의 finally 가 이미 버렸습니다 — 검사실 권고 1, 2026-12-17)
    if (write.state === 'unknown') forgetAssetBriefs();
    return write.state === 'unknown'
      ? fail(
          'write_unknown',
          `시트에 썼는지 알 수 없어요 — 시트에서 ${category} 탭 ${rowNumber}번째 줄을 보고, 이미 바뀌었으면 다시 누르지 마세요.`,
          'unknown',
        )
      : fail('write_failed', '시트에 쓰지 못했어요 — 자산번호는 그대로예요. 잠시 뒤 다시 해 주세요.');
  }
  await finish('done', '');

  // ⑧ 자산 이력 두 줄 — from/to 둘 다 null(나간 기기 집계에 안 세게 — A7), 기존 줄의 번호는 안 바꿈(A8)
  const historyMemo = assetIdChangeMemo(target.assetId, newAssetId, reason, by);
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
    logAssetMovement({ ...moveBase, assetNumber: target.assetId }),
    logAssetMovement({ ...moveBase, assetNumber: newAssetId }),
  ]);
  const movementWarning = !loggedOld || !loggedNew;
  if (movementWarning) console.warn(`${TAG} movement code=partial category=${category} row=${rowNumber}`);

  // ⑨ 공용 색인 버리기(품목 10분 색인은 writeAssetIdCells 안에서)
  forgetAssetBriefs();

  // ⑩ ③단계 따라 옮기기 — 실패해도 시트 바꾸기는 성공 그대로
  let follow: FollowResult = { ...EMPTY_FOLLOW };
  try {
    follow = await followAssetId({ oldKey, oldAssetId: target.assetId, newKey, newAssetId, category, targets });
  } catch {
    console.warn(`${TAG} follow code=throw category=${category} row=${rowNumber}`);
  }
  const followWarning = (Object.keys(targets) as (keyof FollowTargets)[]).some((k) => targets[k] && follow[k] === null);
  const saved = await db.from(IT_ASSET_ID_CHANGES_TABLE).update({ follow }).eq('id', changeId);
  if (saved.error) console.warn(`${TAG} follow_save code=${codeOf(saved.error)}`);

  log('ok', category, rowNumber);
  return {
    ok: true,
    oldAssetId: target.assetId,
    newAssetId,
    changeId,
    historyWritten: write.wroteHistory,
    historyReason: plan.reason,
    movementWarning,
    follow,
    followWarning,
  };
}
