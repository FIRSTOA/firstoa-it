import 'server-only';

/**
 * 자산기번 발번 — **카톡(`자산기번 출력방`) 한 길**. 설계 docs/tasks/2026-12-18-asset-number-issue.md §6 · D18·D19.
 * 반출 lib/withdrawal/store.ts · 공지 lib/notice/sendStore.ts 와 **같은 규칙으로 새로 씀**(공유·일반화 없음).
 *
 *  - **`enqueueOutbox` 를 import 하는 곳은 이 파일 하나입니다**(새로 부르는 곳을 만들면 lib/messengerOutbox.ts 머리 주석과 CLAUDE.md 목록도 같이).
 *  - 방 글자는 lib/assetNo/config.ts `ASSET_NO_KAKAO_ROOM` **한 곳**(사본 글자 금지).
 *  - 차례: 줄 읽기 → `kakao_sent_at is null` **조건부 차지** → 차지가 돌려준 **그 글 그대로** outbox 1번
 *    → **확실한 거절**(408 뺀 4xx·키 없음)만 **내가 차지한 값일 때** 되돌림 → 시간 초과·끊김·5xx = **모름**(안 되돌림, 사람이 방을 보고 [확인함]).
 *  - **자동 재시도 0** · `🔁 다시 보내기`는 **저장된 message 그대로**(글을 다시 만들지 않음 — 번호가 달라 보이면 안 됨).
 *  - 글은 **서버가 DB 값으로** 만들어 뽑을 때 저장합니다(lib/assetNo/issue.ts → message.buildAssetNoMessage) — 화면 글을 믿지 않습니다.
 *  - **카톡이 실패해도 번호는 나간 것**(D19) — 뽑기 결과는 그대로 돌려주고 카톡 상태만 따로 보여 줍니다.
 *  - 스위치 `ASSET_NO_KAKAO_ENABLED` 가 false 면 **outbox 를 부르기 전에** 멈춥니다(키도 안 읽음).
 *  - 로그·오류에는 우리 code 와 HTTP 상태만(글·방 이름·번호·이름 금지).
 */
import { enqueueOutbox } from '@/lib/messengerOutbox';
import { ASSET_NO_KAKAO_ENABLED, ASSET_NO_KAKAO_ROOM } from './config';
import {
  ASSET_NO_LOG_TAG,
  claimIssueKakao,
  clearIssueKakaoError,
  isAssetNoStoreError,
  markIssueKakaoError,
  readIssueForKakao,
  releaseIssueKakaoClaim,
  revertIssueKakaoClaim,
} from './store';

/** 카톡 넣기 결과 — 화면은 이 값과 저장된 칸으로 상태 글자를 만듭니다 */
export type AssetNoKakaoDelivery =
  | { kakao: 'sent' }
  /** 이미 보냄(또는 남이 먼저 차지) — 두 번 보내지 않음 */
  | { kakao: 'already' }
  /** 갔는지 **모름** — 되돌리지 않았습니다. 사람이 방을 보고 [확인함] */
  | { kakao: 'uncertain'; code: string }
  /** **확실히 안 감** — 되돌렸습니다. 🔁 다시 보내기 가능 */
  | { kakao: 'failed'; code: string }
  /** 보내기 전에 멈춤(스위치 꺼짐·줄 없음·안 끝난 줄·빈 글 …) */
  | {
      kakao: 'not_started';
      code: 'off' | 'not_found' | 'not_done' | 'adjust' | 'empty' | 'claim_failed' | 'read_failed';
    };

type OutboxFailure = { outboxStatus?: number; outboxMaybeQueued?: boolean; message?: string };

/** 시간 초과·끊김·5xx 등 "들어갔을 수도" → kakao_error code(반출·공지와 같은 낱말) */
function uncertainCode(f: OutboxFailure): string {
  const status = typeof f.outboxStatus === 'number' ? f.outboxStatus : null;
  if (status !== null) return status >= 500 ? 'uncertain_http_5xx' : status === 408 ? 'uncertain_timeout' : 'uncertain_unknown';
  if (f.message === '시간 초과') return 'uncertain_timeout';
  if (f.message === '연결 끊김') return 'uncertain_disconnected';
  return 'uncertain_unknown';
}

/**
 * 차지한 줄의 outbox 넣기 + 결과 표시.
 * claimedAt = DB 가 준 `kakao_sent_at` 문자열 그대로 — 되돌림·표시 정리는 늘 그 값일 때만.
 */
async function sendClaimed(id: string, claimedAt: string, message: string): Promise<AssetNoKakaoDelivery> {
  try {
    await enqueueOutbox(ASSET_NO_KAKAO_ROOM, message);
  } catch (err) {
    const f = (err ?? {}) as OutboxFailure;
    const maybeQueued = f.outboxMaybeQueued !== false; // 모양을 모르면 "들어갔을 수도"(되돌리지 않음)
    const status = typeof f.outboxStatus === 'number' ? f.outboxStatus : '';

    if (maybeQueued) {
      // 큐에 들어갔을 수도 → 되돌리지 않음(두 번 갈 수 있어서). 표시만 모름 code
      const code = uncertainCode(f);
      console.warn(`${ASSET_NO_LOG_TAG} kakao code=${code} status=${status}`);
      await markIssueKakaoError(id, claimedAt, code);
      return { kakao: 'uncertain', code };
    }

    // 확실한 거절 → 내가 차지한 값일 때만 되돌림
    const code = typeof f.outboxStatus === 'number' ? 'rejected_http_4xx' : 'rejected_no_key';
    console.warn(`${ASSET_NO_LOG_TAG} kakao code=${code} status=${status}`);
    const undone = await revertIssueKakaoClaim(id, claimedAt, code);
    if (!undone) {
      // 그 사이 줄이 바뀜(사람이 [확인함] 등) — 카톡은 안 갔지만 표시를 못 돌렸으므로 '모름'으로
      console.warn(`${ASSET_NO_LOG_TAG} kakao code=revert_failed`);
      return { kakao: 'uncertain', code: 'revert_failed' };
    }
    return { kakao: 'failed', code };
  }

  // 성공 — kakao_sent_at 은 다시 안 씀. 처리 중 표시만 지움(같은 차지 값일 때만)
  await clearIssueKakaoError(id, claimedAt);
  console.info(`${ASSET_NO_LOG_TAG} kakao code=sent`);
  return { kakao: 'sent' };
}

/**
 * 뽑은 기록 하나를 `자산기번 출력방` 에 넣기 — **처음 보내기와 🔁 다시 보내기가 같은 길**.
 * 예외를 던지지 않습니다(표가 없을 때만 code 'read_failed' — 번호는 이미 나갔으므로 화면을 막지 않습니다).
 */
export async function deliverAssetNoKakao(issueId: string): Promise<AssetNoKakaoDelivery> {
  if (!ASSET_NO_KAKAO_ENABLED) return { kakao: 'not_started', code: 'off' };

  // 1) 줄 읽기
  let row: Awaited<ReturnType<typeof readIssueForKakao>>;
  try {
    row = await readIssueForKakao(issueId);
  } catch (err) {
    console.warn(`${ASSET_NO_LOG_TAG} kakao code=read_failed db=${isAssetNoStoreError(err) ? err.code : 'unknown'}`);
    return { kakao: 'not_started', code: 'read_failed' };
  }
  if (!row) return { kakao: 'not_started', code: 'not_found' };
  if (row.kind === 'adjust') return { kakao: 'not_started', code: 'adjust' }; // 마지막 번호 고침은 카톡에 안 보냄
  if (row.state !== 'done') return { kakao: 'not_started', code: 'not_done' };
  if (row.sentAt) return { kakao: 'already' };
  if (!row.message.trim()) return { kakao: 'not_started', code: 'empty' };

  // 2) 차지 — `kakao_sent_at is null` 인 끝난 줄일 때만. DB 가 준 sentAt·message 를 그대로 씀
  let claim: { sentAt: string; message: string } | null;
  try {
    claim = await claimIssueKakao(issueId);
  } catch (err) {
    console.warn(`${ASSET_NO_LOG_TAG} kakao code=claim_failed db=${isAssetNoStoreError(err) ? err.code : 'unknown'}`);
    return { kakao: 'not_started', code: 'claim_failed' };
  }
  if (!claim) return { kakao: 'already' };
  if (!claim.message.trim()) {
    await releaseIssueKakaoClaim(issueId, claim.sentAt, '빈 글');
    return { kakao: 'not_started', code: 'empty' };
  }

  // 3) 넣기(한 번 — 자동 재시도 0)
  return sendClaimed(issueId, claim.sentAt, claim.message);
}
