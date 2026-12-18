import 'server-only';

/**
 * 자산기번 발번 — **번호를 뽑는 한 길** `issueAssetNumbers`.
 * 설계 docs/tasks/2026-12-18-asset-number-issue.md §2-1(세 걸음) · D2·D3·D9·D10·D11 · §7(창구).
 *
 * **우리 화면(app/asset-no/actions.ts)도, 나중에 만들 창구(POST /api/export/asset-no/issue)도 이 함수만 부릅니다.**
 * 다른 곳에서 `bumpSeriesLastNo` 를 직접 부르지 마세요 — 번호가 두 번 나갈 수 있습니다.
 *
 * 세 걸음(그대로 지킬 것)
 *   ① 기록 줄 먼저 넣어 차지   state 'issuing'(번호 없음) — `request_id` 유일 색인이 더블클릭·창구 재시도를 막음
 *   ② 줄의 마지막 번호 조건부 올리기   rev 가 내가 읽은 값일 때만 → 0줄이면 **최대 2번 더**(50·150ms) → 그래도 지면 거절
 *   ③ 기록 마치기   start_no·end_no·pieces·message·state 'done'
 * ②가 실패하면 **번호가 하나도 안 나갑니다**(기록 'failed'). ③만 실패하면 **번호는 나갔고** 기록이 'issuing' 으로 남습니다
 * (화면 "확인 필요" — 다음 사람의 뽑기는 막지 않습니다. 줄 차지는 rev 로 하지 이 기록으로 하지 않기 때문입니다).
 *
 * 번호 계산은 **순수 lib/assetNo/ranges.ts 한 곳**(사본 금지). 한 번에 몇 개까지(ISSUE_MAX)는 ranges 가 안 보므로 **여기서** 막습니다.
 * 화면 값은 하나도 믿지 않습니다 — 개수·이름·줄 번호·구간을 서버가 다시 봅니다.
 */
import { ASSET_NO_PURPOSE_MAX, ASSET_NO_TEAM_MAX, ISSUE_MAX, ISSUE_PIECES_MAX } from './config';
import { typedAssetNoBy } from './by';
import { deliverAssetNoKakao, type AssetNoKakaoDelivery } from './kakaoStore';
import { buildAssetNoMessage } from './message';
import { checkSeries, overlapsOthers, remainingCount, takeNumbers, type AssetNoPiece } from './ranges';
import {
  ASSET_NO_LOG_TAG,
  bumpSeriesLastNo,
  cleanRequestId,
  failIssue,
  finishIssue,
  insertIssueClaim,
  isAssetNoStoreError,
  readSeriesById,
  readSeriesBySlot,
  readSeriesList,
  type AssetNoIssueRow,
  type AssetNoSeriesRow,
} from './store';

/** ②가 부딪혔을 때 다시 걸기 — 처음 + 두 번 더(설계 D3) */
const RETRY_WAITS_MS = [50, 150] as const;

export type IssueFailCode =
  /** 앱 DB 설정 없음 */
  | 'not_configured'
  /** SQL 66번 전 */
  | 'no_table'
  | 'db_error'
  /** 이름을 안 적었거나 이름으로 못 쓰는 글(전화·메일 꼴) */
  | 'by_needed'
  /** 개수가 1~500 정수가 아님 */
  | 'count_range'
  /** 같은 요청 열쇠에 공백이 섞였거나 너무 긺 */
  | 'request_id'
  | 'not_found'
  /** 쉬는 줄 */
  | 'inactive'
  /** 줄 값이 이상함(구간·건너뛸 구간) */
  | 'series_bad'
  /** 다른 줄과 번호대가 겹침(D11 안전망) */
  | 'overlap'
  /** 창구인데 그 줄은 창구 허용이 아님(D21) */
  | 'api_not_allowed'
  /** 남은 번호가 모자람 — **한 개도 안 뽑음**(D10) */
  | 'short'
  /** 토막이 너무 많아짐(D9) */
  | 'pieces'
  /** 다른 분이 먼저 뽑음(세 번 다 짐) — 화면은 이때만 [🔄 줄을 다시 읽기] */
  | 'conflict'
  /** 같은 요청이 아직 처리 중 */
  | 'duplicate_running'
  /** 같은 요청이 앞서 실패했음(새 열쇠로 다시) */
  | 'duplicate_failed';

export type IssueOk = {
  ok: true;
  /** 같은 요청 열쇠가 이미 있어 **첫 결과를 그대로** 돌려준 것(번호를 새로 뽑지 않음 — 설계 §7) */
  duplicate: boolean;
  /** ③만 실패 — **번호는 나갔고** 기록이 'issuing' 으로 남음(화면 "확인 필요") */
  recordIncomplete: boolean;
  issue: AssetNoIssueRow;
  series: AssetNoSeriesRow;
  /** 이번 것을 뺀 뒤 남은 개수 */
  remaining: number;
  /** 카톡 결과(스위치가 꺼져 있으면 not_started/off) — **실패해도 번호는 나간 것** */
  kakao: AssetNoKakaoDelivery;
};

export type IssueFail = {
  ok: false;
  code: IssueFailCode;
  message: string;
  /** 모자랄 때 그 줄에 남은 개수 */
  remaining?: number;
  /** 겹칠 때 겹치는 줄 번호들 */
  slots?: number[];
};

export type IssueResult = IssueOk | IssueFail;

export type IssueRequest = {
  /** 우리 화면은 둘 다 보냄(둘이 어긋나면 거절 — 화면 목록이 낡은 것) */
  seriesId?: string;
  slotNo?: number;
  count: number;
  /** 로그인 이름 또는 화면에 적은 '쓰는 분 이름'(본인 확인 아님) */
  by: string;
  purpose?: string;
  /** 같은 요청 두 번 막기 열쇠 — 화면은 확인 창을 열 때 한 번 만들어 그대로 보냄 */
  requestId?: string;
  source: 'web' | 'api';
  /** 창구로 들어왔을 때 그쪽이 적은 부서 이름 */
  sourceTeam?: string;
  /** 창구에서만 true — `allow_api` 인 줄에서만 뽑음(D21) */
  requireAllowApi?: boolean;
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const fail = (code: IssueFailCode, message: string, extra: Omit<IssueFail, 'ok' | 'code' | 'message'> = {}): IssueFail => ({
  ok: false,
  code,
  message,
  ...extra,
});

/** 순수 함수가 준 실패 까닭 → 사람이 읽을 한 줄 */
function takeFailMessage(code: 'series' | 'count' | 'short' | 'pieces', remaining: number): IssueFail {
  if (code === 'short') {
    return fail('short', `이 줄은 ${remaining}개 남았어요. 개수를 줄이거나 새 구간을 받아 주세요.`, { remaining });
  }
  if (code === 'pieces') {
    return fail('pieces', `번호가 ${ISSUE_PIECES_MAX}토막보다 많이 나뉘어요 — 구간 설정을 봐 주세요.`, { remaining });
  }
  if (code === 'count') return fail('count_range', `개수는 1~${ISSUE_MAX} 사이로 적어 주세요.`, { remaining });
  return fail('series_bad', '줄 값이 올바르지 않아요 — 구간을 고친 뒤 다시 해 주세요.', { remaining });
}

/** 표 오류 → 결과(값 없이 code 만) */
function storeFailResult(err: unknown): IssueFail {
  if (isAssetNoStoreError(err)) {
    if (err.missingTable) return fail('no_table', err.message);
    if (err.code === 'no_config') return fail('not_configured', err.message);
    return fail('db_error', err.message);
  }
  console.warn(`${ASSET_NO_LOG_TAG} issue code=db_error`);
  return fail('db_error', '자산기번을 뽑지 못했어요 — 잠시 뒤 다시 해 주세요.');
}

/**
 * 번호 뽑기 — **화면·창구 공용 한 길**.
 * 예외를 던지지 않습니다(전부 `{ ok:false, code, message }`). 로그는 code·건수·ms 만.
 */
export async function issueAssetNumbers(req: IssueRequest): Promise<IssueResult> {
  const t0 = Date.now();
  const source: 'web' | 'api' = req.source === 'api' ? 'api' : 'web';

  // ── 0) 화면 값 다시 검사(개수·이름·요청 열쇠) ──
  const count = typeof req.count === 'number' && Number.isSafeInteger(req.count) ? req.count : 0;
  if (count < 1 || count > ISSUE_MAX) return fail('count_range', `개수는 1~${ISSUE_MAX} 사이로 적어 주세요.`);
  const byName = typedAssetNoBy(req.by);
  if (!byName) return fail('by_needed', '쓰는 분 이름을 적어 주세요(전화·메일 꼴은 쓸 수 없어요).');
  const rawRequestId = String(req.requestId ?? '').trim();
  const requestId = cleanRequestId(rawRequestId);
  if (rawRequestId && !requestId) return fail('request_id', '요청 열쇠가 올바르지 않아요 — 화면을 새로 고쳐 주세요.');
  const purpose = String(req.purpose ?? '').slice(0, ASSET_NO_PURPOSE_MAX * 4);
  const sourceTeam = String(req.sourceTeam ?? '').slice(0, ASSET_NO_TEAM_MAX * 4);

  try {
    // ── 1) 줄 읽기(id 먼저, 없으면 줄 번호로) ──
    let series = req.seriesId ? await readSeriesById(req.seriesId) : null;
    if (!series && !req.seriesId && typeof req.slotNo === 'number') series = await readSeriesBySlot(req.slotNo);
    if (!series) return fail('not_found', '그 줄을 찾지 못했어요 — 🔄 로 목록을 다시 읽어 주세요.');
    // 화면이 보낸 줄 번호와 저장된 값이 다르면(목록이 낡음) 뽑지 않습니다 — 사람이 말하는 "1번"이 딴 줄이면 안 됩니다(D4)
    if (typeof req.slotNo === 'number' && req.slotNo !== series.slotNo) {
      return fail('conflict', '줄 정보가 바뀌었어요 — 🔄 로 목록을 다시 읽어 주세요.');
    }
    if (!series.active) return fail('inactive', '이 줄은 쉬는 중이에요 — 줄 관리에서 다시 켜 주세요.');
    if (req.requireAllowApi && !series.allowApi) return fail('api_not_allowed', '이 줄은 창구로 뽑을 수 없어요.');

    const bad = checkSeries(series);
    if (bad) return fail('series_bad', bad);

    // ── 2) 겹침 다시 보기(D11 안전망 — 질의 1번, 쉰 줄도 봅니다) ──
    const all = await readSeriesList();
    const hits = overlapsOthers(series, all);
    if (hits.length) {
      return fail('overlap', `이 줄의 번호대가 ${hits.join('·')}번 줄과 겹쳐요 — 구간을 고친 뒤 다시 해 주세요.`, { slots: hits });
    }

    // ── 3) 미리 집어 보기(여기서 막히면 기록을 안 만듦) ──
    const first = takeNumbers(series, count, { maxPieces: ISSUE_PIECES_MAX });
    if (!first.ok) return takeFailMessage(first.code, first.short);

    // ── ① 기록 줄 먼저 넣어 차지 ──
    const claim = await insertIssueClaim({
      seriesId: series.id,
      slotNo: series.slotNo,
      prefix: series.prefix,
      digits: series.digits,
      kind: 'issue',
      count,
      byName,
      purpose,
      source,
      sourceTeam,
      requestId,
    });
    if (!claim.ok) {
      // 같은 요청이 두 번 — **번호를 새로 뽑지 않고** 첫 결과를 그대로(설계 §7)
      const firstRow = claim.row;
      if (!firstRow) return fail('db_error', '같은 요청이 이미 들어와 있어요 — 화면을 새로 고쳐 확인해 주세요.');
      if (firstRow.state === 'failed') {
        return fail('duplicate_failed', '같은 요청이 앞서 실패했어요 — 창을 닫았다 다시 열어 주세요.');
      }
      if (firstRow.state === 'issuing') {
        return fail('duplicate_running', '같은 요청이 아직 처리 중이에요 — 잠시 뒤 🔄 로 확인해 주세요.');
      }
      const after = (await readSeriesById(firstRow.seriesId)) ?? series;
      console.info(`${ASSET_NO_LOG_TAG} issue code=duplicate n=${firstRow.count} ms=${Date.now() - t0}`);
      return {
        ok: true,
        duplicate: true,
        recordIncomplete: false,
        issue: firstRow,
        series: after,
        remaining: remainingCount(after),
        kakao: { kakao: 'already' },
      };
    }
    const issueId = claim.row.id;

    // ── ② 줄의 마지막 번호 조건부 올리기(+ 최대 2번 더) ──
    let cur = series;
    let take = first;
    let won: AssetNoSeriesRow | null = null;
    for (let attempt = 0; attempt <= RETRY_WAITS_MS.length; attempt += 1) {
      if (attempt > 0) {
        await sleep(RETRY_WAITS_MS[attempt - 1]);
        const again = await readSeriesById(cur.id);
        if (!again) {
          await failIssue(issueId);
          return fail('not_found', '그 줄을 찾지 못했어요 — 🔄 로 목록을 다시 읽어 주세요.');
        }
        cur = again;
        if (!cur.active) {
          await failIssue(issueId);
          return fail('inactive', '이 줄은 쉬는 중이에요 — 줄 관리에서 다시 켜 주세요.');
        }
        const bad2 = checkSeries(cur);
        if (bad2) {
          await failIssue(issueId);
          return fail('series_bad', bad2);
        }
        const t = takeNumbers(cur, count, { maxPieces: ISSUE_PIECES_MAX });
        if (!t.ok) {
          await failIssue(issueId);
          return takeFailMessage(t.code, t.short);
        }
        take = t;
      }
      const after = await bumpSeriesLastNo(cur.id, cur.rev, take.endNo);
      if (after) {
        won = after;
        break;
      }
    }
    if (!won) {
      // 세 번 다 짐 — **번호는 하나도 안 나갔습니다**
      await failIssue(issueId);
      console.info(`${ASSET_NO_LOG_TAG} issue code=conflict ms=${Date.now() - t0}`);
      return fail('conflict', '방금 다른 분이 먼저 뽑았어요 — 🔄 로 다시 읽고 한 번 더 눌러 주세요.');
    }

    // ── ③ 기록 마치기(글은 서버가 DB 값으로) ──
    const pieces: AssetNoPiece[] = take.pieces;
    const message = buildAssetNoMessage({
      slotNo: won.slotNo,
      label: won.label,
      prefix: won.prefix,
      digits: won.digits,
      pieces,
      count: take.total,
      byName,
      atMs: Date.now(),
      lastNo: take.endNo,
      remaining: take.remainingAfter,
    });
    const done = await finishIssue(issueId, {
      startNo: take.startNo,
      endNo: take.endNo,
      pieces,
      count: take.total,
      message,
    });

    const issueRow: AssetNoIssueRow = {
      ...claim.row,
      state: done.ok ? 'done' : claim.row.state,
      startNo: take.startNo,
      endNo: take.endNo,
      pieces,
      count: take.total,
    };

    // ── 카톡(꺼져 있으면 outbox 를 부르지 않음). 실패해도 번호는 나간 것 ──
    let kakao: AssetNoKakaoDelivery = { kakao: 'not_started', code: 'off' };
    if (done.ok) {
      try {
        kakao = await deliverAssetNoKakao(issueId);
      } catch {
        kakao = { kakao: 'not_started', code: 'read_failed' };
      }
    }

    console.info(
      `${ASSET_NO_LOG_TAG} issue code=${done.ok ? 'ok' : `unfinished_${done.code}`} n=${take.total} pieces=${pieces.length} ms=${Date.now() - t0}`,
    );
    return {
      ok: true,
      duplicate: false,
      recordIncomplete: !done.ok,
      issue: issueRow,
      series: won,
      remaining: take.remainingAfter,
      kakao,
    };
  } catch (err) {
    return storeFailResult(err);
  }
}
