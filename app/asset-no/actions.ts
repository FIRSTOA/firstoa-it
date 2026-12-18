'use server';

/**
 * 자산기번 발번(/asset-no) 서버 액션 — 설계 docs/tasks/2026-12-18-asset-number-issue.md §5 · D1~D15.
 *
 * 지킬 것
 *  - 전부 **첫 줄 `requireUser()`** + 같은 사이트 요청 확인 · **`revalidatePath` 0** · 폴링·캐시 0 · throw 대신 `{ ok:false, code, message }`.
 *  - **화면 값을 믿지 않습니다** — 개수(1~500)·이름·구간·겹침을 서버가 다시 봅니다(ranges.checkSeries · by.ts · issue.ts).
 *  - 번호를 뽑는 길은 **lib/assetNo/issue.ts `issueAssetNumbers` 하나**(나중에 만들 창구도 같은 함수를 부릅니다).
 *  - 두 표를 읽고 쓰는 곳은 **lib/assetNo/store.ts 하나**, 카톡은 **lib/assetNo/kakaoStore.ts 하나**.
 *  - 돌려주는 값은 **화면 타입 그대로**(components/assetNo/types.ts) — 그 타입을 `import type` 으로 끌어와 컴파일러가 어긋남을 잡게 했습니다
 *    (타입만 가져오므로 서버 묶음에 화면 코드가 들어가지 않습니다).
 *  - `label`(쓰임)·이름은 **화면·카톡에만** — 로그·오류 문구에는 code 만(`[asset-no]`).
 *
 * 로그인 붙일 때: 이 파일 전부(첫 줄 requireUser 는 이미 있음).
 */
import { headers } from 'next/headers';
import { requireUser, type SessionUser } from '@/lib/auth/session';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { assetNoByOf } from '@/lib/assetNo/by';
import { ASSET_NO_KAKAO_ENABLED, ASSET_NO_PURPOSE_MAX } from '@/lib/assetNo/config';
import { issueAssetNumbers } from '@/lib/assetNo/issue';
import { deliverAssetNoKakao } from '@/lib/assetNo/kakaoStore';
import { BLOCKS_MAX, checkSeries, overlapsOthers } from '@/lib/assetNo/ranges';
import {
  ASSET_NO_LOG_TAG,
  adjustSeriesLastNo,
  assetNoKakaoState,
  cleanPrefix,
  confirmIssueKakao,
  countIssuedFromSeries,
  failIssue,
  finishAdjust,
  insertIssueClaim,
  insertSeries,
  isAssetNoStoreError,
  piecesOf,
  readIssueById,
  readIssues,
  readSeriesById,
  readSeriesEverIssued,
  readSeriesList,
  updateSeries,
  type AssetNoIssueRow as DbIssue,
  type AssetNoSeriesRow as DbSeries,
} from '@/lib/assetNo/store';
import type {
  AssetNoAdjustInput,
  AssetNoAdjustResult,
  AssetNoFail,
  AssetNoIssueInput,
  AssetNoIssueResult,
  AssetNoIssueRow as UiIssue,
  AssetNoKakaoResult,
  AssetNoSaveResult,
  AssetNoSeriesInput,
  AssetNoSeriesRow as UiSeries,
} from '@/components/assetNo/types';

/** 화면이 처음 받는 값 — 줄 목록 + 최근 기록 + 카톡 스위치 */
export type AssetNoListResult =
  | { ok: true; series: UiSeries[]; issues: UiIssue[]; kakaoEnabled: boolean; noTable: false }
  | {
      ok: false;
      code: 'not_same_site' | 'not_configured' | 'no_table' | 'db_error';
      message: string;
      kakaoEnabled: boolean;
      /** SQL 66번 전이면 화면이 "먼저 실행해 주세요" 띠 */
      noTable: boolean;
    };

/** 최근 기록을 몇 줄 보여 줄까(화면 목록) */
const ISSUE_LIST_LIMIT = 40;

// ───────── 들머리 검사 ─────────

type Guard = { ok: true; user: SessionUser | null } | { ok: false; fail: AssetNoFail };

async function guard(): Promise<Guard> {
  const user = await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) {
    return { ok: false, fail: { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' } };
  }
  if (!isSupabaseConfigured()) {
    return { ok: false, fail: { ok: false, code: 'not_configured', message: '앱 DB 설정이 없어요 — 관리자에게 알려 주세요.' } };
  }
  return { ok: true, user };
}

/** 표 오류 → 화면 한 줄(값 없이 code 만) */
function failOf(err: unknown, what: string): AssetNoFail {
  if (isAssetNoStoreError(err)) {
    if (err.missingTable) return { ok: false, code: 'no_table', message: err.message };
    if (err.code === 'no_config') return { ok: false, code: 'not_configured', message: err.message };
    return { ok: false, code: 'db_error', message: err.message };
  }
  console.warn(`${ASSET_NO_LOG_TAG} ${what} code=unknown`);
  return { ok: false, code: 'db_error', message: '처리하지 못했어요 — 잠시 뒤 다시 해 주세요.' };
}

// ───────── DB 줄 → 화면 줄 ─────────

function seriesView(r: DbSeries, everIssued: boolean): UiSeries {
  return {
    id: r.id,
    slotNo: r.slotNo,
    prefix: r.prefix,
    digits: r.digits,
    rangeStart: r.rangeStart,
    rangeEnd: r.rangeEnd,
    blocks: r.blocks,
    lastNo: r.lastNo,
    label: r.label,
    ownerTeam: r.ownerTeam,
    allowApi: r.allowApi,
    active: r.active,
    rev: r.rev,
    updatedBy: r.updatedBy,
    everIssued,
  };
}

function issueView(r: DbIssue): UiIssue {
  const row: UiIssue = {
    id: r.id,
    seriesId: r.seriesId,
    slotNo: r.slotNo,
    prefix: r.prefix,
    digits: r.digits,
    kind: r.kind,
    state: r.state,
    pieces: r.pieces,
    count: r.count,
    byName: r.byName,
    purpose: r.purpose,
    source: r.source,
    sourceTeam: r.sourceTeam,
    createdAt: r.createdAt,
    kakao: assetNoKakaoState(r),
  };
  // 마지막 번호를 고친 기록은 옛 값 → 새 값 + 이유로 보여 줍니다(D15)
  if (r.kind === 'adjust') row.adjust = { from: r.startNo, to: r.endNo, reason: r.purpose };
  return row;
}

/**
 * 이 줄에서 한 번이라도 뽑았는지(화면 `everIssued`) — **줄마다 질의하지 않습니다**.
 * ① 방금 읽은 최근 기록으로 먼저 채우고 ② 그래도 모르는 줄만 한 번 더 모아서 물어봅니다(전송량).
 * 못 찾은 줄은 false — 마지막 번호를 **내리기 직전에 서버가 `countIssuedFromSeries` 로 정확히 다시 셉니다**(D14).
 */
async function everIssuedMap(rows: readonly DbSeries[], issues: readonly DbIssue[]): Promise<Set<string>> {
  const ever = new Set<string>();
  if (!rows.length) return ever;
  for (const i of issues) {
    if (i.kind === 'issue' && (i.state === 'done' || i.state === 'issuing')) ever.add(i.seriesId);
  }
  const missing = rows.filter((r) => !ever.has(r.id)).map((r) => r.id);
  if (!missing.length) return ever;
  for (const id of await readSeriesEverIssued(missing)) ever.add(id);
  return ever;
}

// ───────── 목록 ─────────

/** 화면 열 때·🔄 — 줄 목록과 최근 기록(폴링 없음) */
export async function listAssetNoPage(): Promise<AssetNoListResult> {
  const g = await guard();
  if (!g.ok) {
    const f = g.fail;
    return {
      ok: false,
      code: f.code === 'not_same_site' ? 'not_same_site' : 'not_configured',
      message: f.message,
      kakaoEnabled: ASSET_NO_KAKAO_ENABLED,
      noTable: false,
    };
  }
  const t0 = Date.now();
  try {
    const [rows, issues] = await Promise.all([readSeriesList(), readIssues({ limit: ISSUE_LIST_LIMIT })]);
    const ever = await everIssuedMap(rows, issues);
    console.info(`${ASSET_NO_LOG_TAG} list code=ok series=${rows.length} issues=${issues.length} ms=${Date.now() - t0}`);
    return {
      ok: true,
      series: rows.map((r) => seriesView(r, ever.has(r.id))),
      issues: issues.map(issueView),
      kakaoEnabled: ASSET_NO_KAKAO_ENABLED,
      noTable: false,
    };
  } catch (err) {
    const f = failOf(err, 'list');
    console.warn(`${ASSET_NO_LOG_TAG} list code=${f.code} ms=${Date.now() - t0}`);
    return {
      ok: false,
      code: f.code === 'no_table' ? 'no_table' : f.code === 'not_configured' ? 'not_configured' : 'db_error',
      message: f.message,
      kakaoEnabled: ASSET_NO_KAKAO_ENABLED,
      noTable: f.code === 'no_table',
    };
  }
}

// ───────── 번호 뽑기 ─────────

/**
 * `[번호 뽑기]` — 뽑기는 `issueAssetNumbers` 한 길(세 걸음·겹침 재확인·카톡까지).
 * `code:'conflict'` 일 때만 화면이 `[🔄 줄을 다시 읽기]` 를 붙입니다.
 */
export async function issueAssetNoAction(input: AssetNoIssueInput): Promise<AssetNoIssueResult> {
  const g = await guard();
  if (!g.ok) return g.fail;

  const by = assetNoByOf(g.user, input?.by);
  const r = await issueAssetNumbers({
    seriesId: String(input?.seriesId ?? ''),
    slotNo: typeof input?.slotNo === 'number' ? input.slotNo : undefined,
    count: typeof input?.count === 'number' ? input.count : 0,
    by,
    purpose: String(input?.purpose ?? ''),
    requestId: String(input?.requestId ?? ''),
    source: 'web',
  });
  if (!r.ok) {
    const fail: AssetNoFail = { ok: false, code: r.code, message: r.message };
    if (typeof r.remaining === 'number') fail.remaining = r.remaining;
    return fail;
  }
  // 뽑았으니 이 줄은 '한 번이라도 뽑은 줄'입니다(마지막 번호 내리기 막힘 — D14)
  return { ok: true, issue: issueView(r.issue), series: seriesView(r.series, true) };
}

// ───────── 줄 만들기·고치기 ─────────

/** `[+ 줄 추가]` · `[✎ 고치기]` — 마지막 번호는 여기서 못 바꿉니다(고치기는 `adjustLastNo`, D14) */
export async function saveSeries(input: AssetNoSeriesInput): Promise<AssetNoSaveResult> {
  const g = await guard();
  if (!g.ok) return g.fail;

  const by = assetNoByOf(g.user, input?.by);
  if (!by) return { ok: false, code: 'by_needed', message: '쓰는 분 이름을 적어 주세요(전화·메일 꼴은 쓸 수 없어요).' };

  const id = String(input?.id ?? '').trim();
  const editing = id !== '';
  const t0 = Date.now();
  try {
    const all = await readSeriesList();
    const current = editing ? all.find((r) => r.id === id) ?? null : null;
    if (editing && !current) return { ok: false, code: 'not_found', message: '그 줄을 찾지 못했어요 — 🔄 로 다시 읽어 주세요.' };
    if (editing && typeof input?.rev !== 'number') {
      return { ok: false, code: 'conflict', message: '줄 정보가 낡았어요 — 🔄 로 다시 읽고 고쳐 주세요.' };
    }

    // 마지막 번호: 새 줄은 사람이 넣은 값(첫날), 고칠 때는 **저장된 값 그대로**
    const lastNo = editing
      ? (current as DbSeries).lastNo
      : typeof input?.lastNo === 'number' && Number.isSafeInteger(input.lastNo) && input.lastNo >= 0
        ? input.lastNo
        : null;

    const cand = {
      slotNo: typeof input?.slotNo === 'number' ? input.slotNo : 0,
      prefix: cleanPrefix(input?.prefix),
      digits: typeof input?.digits === 'number' ? input.digits : 0,
      rangeStart: typeof input?.rangeStart === 'number' ? input.rangeStart : -1,
      rangeEnd: typeof input?.rangeEnd === 'number' ? input.rangeEnd : -1,
      blocks: piecesOf(input?.blocks, BLOCKS_MAX),
      lastNo,
    };

    const bad = checkSeries(cand);
    if (bad) return { ok: false, code: 'series_bad', message: bad };

    // 같은 접두·자리수인 다른 줄과 겹치면 저장 거절(D11 — 쉰 줄도 봅니다)
    const others = editing ? all.filter((r) => r.id !== id) : all;
    const hits = overlapsOthers(cand, others);
    if (hits.length) {
      return { ok: false, code: 'overlap', message: `${hits.join('·')}번 줄과 번호대가 겹쳐요 — 구간을 다시 봐 주세요.` };
    }

    const write = {
      slotNo: cand.slotNo,
      prefix: cand.prefix,
      digits: cand.digits,
      rangeStart: cand.rangeStart,
      rangeEnd: cand.rangeEnd,
      blocks: cand.blocks,
      label: String(input?.label ?? ''),
      ownerTeam: String(input?.ownerTeam ?? ''),
      allowApi: input?.allowApi === true,
      active: input?.active !== false,
      by,
    };

    if (editing) {
      const res = await updateSeries(id, input.rev as number, write);
      if (!res.ok) {
        if (res.code === 'slot_taken') return { ok: false, code: 'slot_taken', message: '그 줄 번호는 이미 다른 줄이 쓰고 있어요.' };
        if (res.code === 'not_found') return { ok: false, code: 'not_found', message: '그 줄을 찾지 못했어요 — 🔄 로 다시 읽어 주세요.' };
        return { ok: false, code: 'conflict', message: '그 사이 다른 분이 이 줄을 고쳤어요 — 🔄 로 다시 읽고 해 주세요.' };
      }
      // 줄 하나뿐이라 줄 수를 세는 쪽이 가볍습니다(count head — 줄 값을 안 받아 옴)
      const used = await countIssuedFromSeries(res.row.id);
      console.info(`${ASSET_NO_LOG_TAG} series code=updated ms=${Date.now() - t0}`);
      return { ok: true, series: seriesView(res.row, used > 0) };
    }

    const res = await insertSeries({ ...write, lastNo });
    if (!res.ok) return { ok: false, code: 'slot_taken', message: '그 줄 번호는 이미 다른 줄이 쓰고 있어요.' };
    console.info(`${ASSET_NO_LOG_TAG} series code=created ms=${Date.now() - t0}`);
    return { ok: true, series: seriesView(res.row, false) };
  } catch (err) {
    return failOf(err, 'series');
  }
}

// ───────── 마지막 번호 고치기(D14·D15) ─────────

/**
 * `[✎ 마지막 번호 고치기]` — **올리기는 이유만**, **내리기(비우기 포함)는 그 줄에서 앱으로 한 번도 안 뽑았을 때만**(D14).
 * 고친 것은 `kind='adjust'` 기록 한 줄로 남깁니다(옛 값 → 새 값 + 이유 + 이름 — D15).
 */
export async function adjustLastNo(input: AssetNoAdjustInput): Promise<AssetNoAdjustResult> {
  const g = await guard();
  if (!g.ok) return g.fail;

  const by = assetNoByOf(g.user, input?.by);
  if (!by) return { ok: false, code: 'by_needed', message: '쓰는 분 이름을 적어 주세요(전화·메일 꼴은 쓸 수 없어요).' };
  const reason = String(input?.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, ASSET_NO_PURPOSE_MAX);
  if (!reason) return { ok: false, code: 'reason_needed', message: '왜 고치는지 한 줄 적어 주세요(기록에 남습니다).' };

  const newLastNo =
    input?.newLastNo === null || input?.newLastNo === undefined
      ? null
      : typeof input.newLastNo === 'number' && Number.isSafeInteger(input.newLastNo) && input.newLastNo >= 0
        ? input.newLastNo
        : Number.NaN;
  if (typeof newLastNo === 'number' && Number.isNaN(newLastNo)) {
    return { ok: false, code: 'bad_value', message: '마지막 번호는 0 이상 숫자로 적어 주세요.' };
  }

  const t0 = Date.now();
  try {
    const series = await readSeriesById(String(input?.seriesId ?? ''));
    if (!series) return { ok: false, code: 'not_found', message: '그 줄을 찾지 못했어요 — 🔄 로 다시 읽어 주세요.' };
    if (typeof input?.rev !== 'number' || input.rev !== series.rev) {
      return { ok: false, code: 'conflict', message: '그 사이 이 줄이 바뀌었어요 — 🔄 로 다시 읽고 해 주세요.' };
    }

    const old = series.lastNo;
    if (old === newLastNo) return { ok: false, code: 'same', message: '지금 값과 같아요.' };

    const bad = checkSeries({ ...series, lastNo: newLastNo });
    if (bad) return { ok: false, code: 'series_bad', message: bad };

    // 내리기(비우기 포함)는 **앱으로 한 번도 안 뽑은 줄만**(D13 되돌리기 없음과 어긋나지 않게).
    // `issuing` 도 "뽑았음"으로 셉니다 — ③만 실패한 줄은 번호가 이미 나갔을 수 있습니다.
    const used = await countIssuedFromSeries(series.id);
    const lowering = old !== null && (newLastNo === null || newLastNo < old);
    if (lowering && used > 0) {
      return {
        ok: false,
        code: 'no_lower',
        message: '이 줄은 앱으로 이미 뽑은 적이 있어 마지막 번호를 내릴 수 없어요(뽑은 번호는 되돌리지 않습니다).',
      };
    }

    // ① 기록 먼저(옛 값 → 새 값) → ② 조건부 고치기 → ③ 기록 마치기
    const claim = await insertIssueClaim({
      seriesId: series.id,
      slotNo: series.slotNo,
      prefix: series.prefix,
      digits: series.digits,
      kind: 'adjust',
      count: 0,
      byName: by,
      purpose: reason,
      source: 'web',
      sourceTeam: '',
      requestId: '',
      startNo: old,
      endNo: newLastNo,
    });
    if (!claim.ok) return { ok: false, code: 'conflict', message: '같은 고치기가 이미 들어와 있어요 — 🔄 로 확인해 주세요.' };

    const after = await adjustSeriesLastNo(series.id, series.rev, newLastNo, by);
    if (!after) {
      await failIssue(claim.row.id);
      return { ok: false, code: 'conflict', message: '그 사이 이 줄이 바뀌었어요 — 🔄 로 다시 읽고 해 주세요.' };
    }
    const finished = await finishAdjust(claim.row.id);

    console.info(`${ASSET_NO_LOG_TAG} adjust code=${finished ? 'ok' : 'unfinished'} ms=${Date.now() - t0}`);
    return {
      ok: true,
      series: seriesView(after, used > 0),
      issue: issueView({ ...claim.row, state: finished ? 'done' : claim.row.state, startNo: old, endNo: newLastNo }),
    };
  } catch (err) {
    return failOf(err, 'adjust');
  }
}

// ───────── 카톡(② 단계가 켜지면 움직임 — 지금은 스위치 꺼짐) ─────────

/** `[🔁 다시 보내기]` — **저장된 글 그대로** 한 번(자동 재시도 0). 카톡이 실패해도 번호는 나간 것입니다 */
export async function resendAssetNoKakao(issueId: string): Promise<AssetNoKakaoResult> {
  const g = await guard();
  if (!g.ok) return g.fail;
  if (!ASSET_NO_KAKAO_ENABLED) {
    return { ok: false, code: 'off', message: '카톡 자동 보내기가 아직 꺼져 있어요 — 📋 글을 복사해 방에 붙여넣어 주세요.' };
  }
  try {
    const res = await deliverAssetNoKakao(String(issueId ?? ''));
    const row = await readIssueById(String(issueId ?? ''));
    if (!row) return { ok: false, code: 'not_found', message: '그 기록을 찾지 못했어요 — 🔄 로 다시 읽어 주세요.' };
    console.info(`${ASSET_NO_LOG_TAG} resend code=${res.kakao}`);
    return { ok: true, issue: issueView(row) };
  } catch (err) {
    return failOf(err, 'resend');
  }
}

/** `[확인함]` — 사람이 카톡방을 보고(카톡을 다시 보내지 않습니다) */
export async function confirmAssetNoKakao(issueId: string, by: string): Promise<AssetNoKakaoResult> {
  const g = await guard();
  if (!g.ok) return g.fail;
  const who = assetNoByOf(g.user, by);
  if (!who) return { ok: false, code: 'by_needed', message: '쓰는 분 이름을 적어 주세요.' };
  try {
    const row = await readIssueById(String(issueId ?? ''));
    if (!row) return { ok: false, code: 'not_found', message: '그 기록을 찾지 못했어요 — 🔄 로 다시 읽어 주세요.' };
    // 보낸 줄이면 "모름 표시만 지우기", 아직 안 보낸 줄이면 "사람이 직접 넣었음"으로 보냄 표시
    const changed = await confirmIssueKakao(row.id, row.kakaoSentAt, who);
    const next = (await readIssueById(row.id)) ?? row;
    console.info(`${ASSET_NO_LOG_TAG} confirm code=${changed ? 'ok' : 'nochange'}`);
    return { ok: true, issue: issueView(next) };
  } catch (err) {
    return failOf(err, 'confirm');
  }
}
