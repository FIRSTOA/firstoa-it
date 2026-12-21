'use server';

/**
 * PC 유지보수 거래처 창 서버 액션 — 설계 docs/tasks/2026-12-21-pcm-client-detail.md §5 ⑦. 결과 모양은 lib/contracts/types.ts 맨 끝(PcmDetailResult 등).
 *
 * 지킬 것
 *  - 셋 다 **첫 줄 requireUser()** + 같은 사이트 요청 확인(아니면 code 'origin').
 *  - **revalidatePath 0**(부르면 /contracts 가 works 를 또 읽음) · 폴링·setInterval 0 · throw 대신 결과 객체.
 *  - 화면 값을 믿지 않음 — 날짜·이름·메모·이유는 lib/contracts/pcmRules.ts 로 다시 보고, 대수는 서버가 셈.
 *  - 점검한 사람 = 로그인 이름 → 없으면 화면이 보낸 이름(lib/notice/by.ts typedNoticeBy 로 전화·메일 꼴 거름). 본인 확인 아님 — 권한 판단에 쓰지 말 것.
 *  - 로그는 `[pcm]` + code·ms 만(주소·메모·업체명·자산번호 금지), Supabase 오류는 code 만.
 *
 * 로그인 붙일 때 같이 막을 곳: 이 파일 전부(이미 requireUser — 주소·자산번호·S/N·점검 메모가 나감).
 */
import { headers } from 'next/headers';
import { requireUser, type SessionUser } from '@/lib/auth/session';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';
import { typedNoticeBy } from '@/lib/notice/by';
import { kstTodayYmd } from '@/lib/contracts/renewal';
import { PcmDetailError, buildPcmClientDetail, resolvePcmVisitTarget } from '@/lib/contracts/pcmDetail';
import {
  PCM_LOG_TAG,
  checkPcmChecker,
  checkPcmMemo,
  checkPcmVisitDate,
  checkPcmVoidReason,
  parsePcmUuid,
} from '@/lib/contracts/pcmRules';
import { PCM_VISITS_MISSING_MESSAGE, insertPcmVisit, isPcmVisitStoreError, voidPcmVisitRow } from '@/lib/contracts/pcmVisits';
import type {
  PcmActionFail,
  PcmAddVisitResult,
  PcmDetailResult,
  PcmFailCode,
  PcmVoidVisitResult,
} from '@/lib/contracts/types';

const KEY_MAX = 300;

const failOf = (code: PcmFailCode, error: string): PcmActionFail => ({ ok: false, code, error });

type Guard = { ok: true; user: SessionUser | null } | { ok: false; fail: PcmActionFail };

async function guard(): Promise<Guard> {
  const user = await requireUser();
  if (!isSameSiteRequest(await headers())) return { ok: false, fail: failOf('origin', '이 앱 화면에서만 할 수 있어요.') };
  return { ok: true, user };
}

/** 로그인 이름(없으면 아이디) → 화면이 보낸 이름(거름) */
function personOf(user: SessionUser | null, typed: unknown): string {
  const login = String(user?.name || user?.username || '').trim();
  return login || typedNoticeBy(typed);
}

function cleanKey(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s || s.length > KEY_MAX || /[\u0000-\u001f\u007f]/.test(s)) return null;
  return s;
}

/** 실패를 결과로 — PcmDetailError·점검 표 오류는 그 글 그대로(값 없음), 나머지는 code 만 로그 */
function failFrom(step: string, err: unknown): PcmActionFail {
  if (err instanceof PcmDetailError) return failOf(err.code, err.message);
  if (isPcmVisitStoreError(err)) {
    if (err.missingTable) return failOf('no_table', PCM_VISITS_MISSING_MESSAGE);
    return failOf('db', err.message);
  }
  const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : 'unknown';
  console.warn(`${PCM_LOG_TAG} ${step} 실패 code=${code}`);
  return failOf('db', `처리하지 못했어요(${code}) — 잠시 뒤 다시 해 주세요.`);
}

/** 거래처 창 — 총 대수·기기·사양·점검 기록 */
export async function getPcmClientDetail(key: string): Promise<PcmDetailResult> {
  const g = await guard();
  if (!g.ok) return g.fail;
  const k = cleanKey(key);
  if (!k) return failOf('input', '거래처를 다시 골라 주세요.');
  const t0 = Date.now();
  try {
    const detail = await buildPcmClientDetail(k);
    console.info(`${PCM_LOG_TAG} detail code=ok ms=${Date.now() - t0}`);
    return { ok: true, detail };
  } catch (err) {
    const f = failFrom('detail', err);
    console.info(`${PCM_LOG_TAG} detail code=${f.code} ms=${Date.now() - t0}`);
    return f;
  }
}

/** 점검 기록 한 줄 저장 — visitId 는 창을 열 때 브라우저가 만든 uuid(두 번 눌러도 한 줄) */
export async function addPcmVisit(input: {
  key: string;
  visitId: string;
  visitedOn: string;
  checker: string;
  memo: string;
}): Promise<PcmAddVisitResult> {
  const g = await guard();
  if (!g.ok) return g.fail;
  const t0 = Date.now();
  const src = (input && typeof input === 'object' ? input : {}) as Partial<Record<keyof typeof input, unknown>>;

  const key = cleanKey(src.key);
  if (!key) return failOf('input', '거래처를 다시 골라 주세요.');
  const visitId = parsePcmUuid(src.visitId);
  if (!visitId) return failOf('input', '창을 닫았다 다시 열어 주세요.');
  const day = checkPcmVisitDate(src.visitedOn, kstTodayYmd());
  if (!day.ok) return failOf('input', day.error);
  const checker = checkPcmChecker(personOf(g.user, src.checker));
  if (!checker.ok) return failOf('input', checker.error);
  const memo = checkPcmMemo(src.memo);
  if (!memo.ok) return failOf('input', memo.error);

  try {
    const target = await resolvePcmVisitTarget(key, checker.value);
    const r = await insertPcmVisit({
      id: visitId,
      client_id: target.clientId,
      client_name: target.clientName,
      visited_on: day.value,
      checker: checker.value,
      memo: memo.value,
      unit_count: target.unitCount,
      created_by: checker.value,
    });
    if (!r.ok) {
      console.info(`${PCM_LOG_TAG} add code=other_client ms=${Date.now() - t0}`);
      return failOf('input', '창을 닫았다 다시 열어 주세요.');
    }
    console.info(`${PCM_LOG_TAG} add code=${r.duplicate ? 'duplicate' : 'ok'} ms=${Date.now() - t0}`);
    return { ok: true, visit: r.visit, clientId: target.clientId, duplicate: r.duplicate };
  } catch (err) {
    const f = failFrom('add', err);
    console.info(`${PCM_LOG_TAG} add code=${f.code} ms=${Date.now() - t0}`);
    return f;
  }
}

/** 잘못 적은 점검 기록 지움 표시(줄은 남음 — 고치기 없음, 지우고 다시 적기) */
export async function voidPcmVisit(input: { visitId: string; by: string; reason: string }): Promise<PcmVoidVisitResult> {
  const g = await guard();
  if (!g.ok) return g.fail;
  const t0 = Date.now();
  const src = (input && typeof input === 'object' ? input : {}) as Partial<Record<keyof typeof input, unknown>>;

  const visitId = parsePcmUuid(src.visitId);
  if (!visitId) return failOf('input', '지울 기록을 다시 골라 주세요.');
  const by = checkPcmChecker(personOf(g.user, src.by));
  if (!by.ok) return failOf('input', '지우는 사람 이름을 적어 주세요.');
  const reason = checkPcmVoidReason(src.reason);
  if (!reason.ok) return failOf('input', reason.error);

  try {
    const r = await voidPcmVisitRow({ id: visitId, by: by.value, reason: reason.value });
    console.info(`${PCM_LOG_TAG} void code=${r} ms=${Date.now() - t0}`);
    if (r === 'already') return failOf('already', '이미 지운 기록이에요 — 🔄 다시 읽어 주세요.');
    if (r === 'not_found') return failOf('not_found', '그 기록을 못 찾았어요 — 🔄 다시 읽어 주세요.');
    return { ok: true };
  } catch (err) {
    const f = failFrom('void', err);
    console.info(`${PCM_LOG_TAG} void code=${f.code} ms=${Date.now() - t0}`);
    return f;
  }
}
