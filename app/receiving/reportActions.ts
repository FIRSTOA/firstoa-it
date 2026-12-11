'use server';

/**
 * 입고 보고 카톡('! IT 입고') 서버 액션 — async 함수만 export(상수·타입은 lib/receivingReport/*).
 * 설계 docs/tasks/2026-12-02-receiving-kakao.md(맨 위 사용자 답·T1~T8 → R1~R20, §8 A) + 검사실 구현 전 보강(2026-12-02).
 * - 로그인 전이라 누구나 부를 수 있음 → 화면 값을 믿지 않음: 입고 대장 줄은 서버가 DB 에서 status = '입고완료' 인 줄만 다시 읽어
 *   글을 만들고(R16), 사진은 저장소 폴더를 다시 읽음. 같은 줄이 이미 다른 보고(상태 무관)에 있으면 빼고 알림(R7).
 * - **revalidatePath 를 부르지 않음**(R19 — /receiving page 는 IT재고 시트를 읽음: 다시 그리면 5탭을 또 읽음).
 * - 카톡은 요청 안에서 lib/receivingReport/store.ts deliverReceivingKakao 한 길(after() 아님 — outbox 8초 < page maxDuration 60초).
 * - 스위치(RECEIVING_KAKAO_ENABLED)가 꺼져 있으면 보고 줄도 outbox 도 없음(disabled).
 * - 표가 없으면(42P01/PGRST205 만) { ok:false, missingTable:true } — 화면은 "SQL 먼저" 한 줄, 입고완료는 그대로(R20).
 * - 응답에 units(요청자 이름)·카톡 글을 싣지 않음(T7) — 글은 getReceivingReportMessage 로 한 건씩. 로그·응답엔 code 만.
 * - it_receiving_log 에 쓰지 않음(읽기만). IT재고 시트·네이버 안 부름.
 */
import { headers } from 'next/headers';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import {
  RECEIVING_AUTHOR_MAX,
  RECEIVING_KAKAO_ENABLED,
  RECEIVING_NOTE_MAX,
  RECEIVING_PHOTO_MAX_COUNT,
  RECEIVING_REPORT_MAX_UNITS,
} from '@/lib/receivingReport/config';
import { buildReceivingMessage, cleanFreeText, kstToday, oneLine, receivingKakaoState, reportUnitFrom } from '@/lib/receivingReport/message';
import { listReceivingPhotos } from '@/lib/receivingReport/storage';
import {
  confirmReceivingKakaoManually,
  createReceivingReportId,
  deleteUnsentReceivingReport,
  deliverReceivingKakao,
  insertReceivingReport,
  isEarlierReport,
  isMissingTableError,
  readCompletedReceivingRows,
  readOverlappingReports,
  readReceivingReportList,
  readReceivingReportMessage,
  readReceivingReportView,
  receivingReportExists,
  type ReceivingKakaoDelivery,
} from '@/lib/receivingReport/store';
import type {
  ReceivingKakaoActionOk,
  ReceivingKakaoState,
  ReceivingReportFail,
  ReceivingReportIdOk,
  ReceivingReportListItem,
  ReceivingReportPhoto,
  ReceivingReportView,
  ReceivingSendFail,
  ReceivingSendOk,
  ReceivingSkipped,
  ReceivingUnreportedOk,
} from '@/lib/receivingReport/types';
import { parseWithdrawalId as parseUuid } from '@/lib/withdrawal/requestGuard';
import { requireUser } from '@/lib/auth/session';

const MSG_MISSING_TABLE =
  '입고 보고 표가 아직 없어요 — Supabase SQL Editor 에서 supabase/receiving_report_schema.sql 을 먼저 실행해 주세요. (입고완료는 그대로 돼요)';
const MSG_NO_SUPABASE = 'Supabase 설정이 없어 입고 보고를 쓸 수 없어요.';
const MSG_DISABLED = '입고 보고 카톡이 꺼져 있어요 — 관리자에게 알려 주세요.';
const MSG_BAD_ID = '보고 번호가 이상해요 — 입고완료 창을 닫았다가 다시 열어 주세요.';

const EMPTY_SKIPPED: ReceivingSkipped = { alreadyReported: [], notCompleted: [], notFound: [] };

function failFrom(err: unknown, fallback: string): ReceivingReportFail {
  if (isMissingTableError(err)) return { ok: false, missingTable: true, error: MSG_MISSING_TABLE };
  // lib/receivingReport 의 오류 문구는 code 만 담음(행 값 없음)
  return { ok: false, error: err instanceof Error && err.message ? err.message : fallback };
}

async function siteOrigin(): Promise<string> {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, '');
  const h = await headers();
  const host = h.get('x-forwarded-host') || h.get('host') || 'firstoa-it.vercel.app';
  const proto = h.get('x-forwarded-proto') || 'https';
  return `${proto}://${host}`;
}

/** 저장된 줄의 카톡 상태 → 화면 안내(보냄은 없음) */
function kakaoStateMessage(v: ReceivingReportView): string | undefined {
  switch (v.kakao) {
    case 'pending':
      return '아직 카톡을 보내지 않았어요 — 🔁 카톡 다시 보내기를 눌러 주세요.';
    case 'failed':
      return `카톡을 못 보냈어요(${v.kakaoError}) — 🔁 카톡 다시 보내기나 📋 글 복사로 보내 주세요.`;
    case 'uncertain':
      return `카톡이 갔는지 확인이 필요해요(${v.kakaoError}) — 카톡방을 보고, 안 왔으면 📋 글 복사로 직접 보낸 뒤 [확인함]을 눌러 주세요.`;
    default:
      return undefined;
  }
}

/** 카톡 넣기 결과 → 상태(줄을 다시 못 읽었을 때만 씀) */
function stateOfDelivery(d: ReceivingKakaoDelivery): ReceivingKakaoState {
  if (d.kakao === 'already') return 'sent';
  if (d.kakao === 'not_started') return 'pending';
  return d.kakao;
}

function deliveryMessage(d: ReceivingKakaoDelivery): string | undefined {
  if (d.kakao === 'failed' || d.kakao === 'uncertain' || d.kakao === 'not_started') return d.message;
  if (d.kakao === 'sent') return d.note;
  return undefined;
}

/** 카톡 넣기(한 길) — 예외도 "안 보냄"으로 정리(줄은 안 바뀜) */
async function deliver(id: string): Promise<ReceivingKakaoDelivery> {
  try {
    return await deliverReceivingKakao(id);
  } catch (err) {
    console.warn('[receiving-report] 카톡 넣기 중단', (err as { code?: string } | null)?.code ?? 'unknown');
    return { kakao: 'not_started', message: '보고를 못 읽어서 카톡을 보내지 않았어요 — 잠시 뒤 🔁 카톡 다시 보내기를 눌러 주세요.' };
  }
}

/** 넣은 뒤 줄을 다시 읽어 화면에 돌려줄 보고 + 상태 */
async function afterDelivery(
  id: string,
  fallback: ReceivingReportView,
  d: ReceivingKakaoDelivery,
): Promise<{ report: ReceivingReportView; kakao: ReceivingKakaoState; kakaoMessage?: string }> {
  try {
    const fresh = await readReceivingReportView(id);
    if (fresh) {
      const msg = deliveryMessage(d) ?? (d.kakao === 'already' ? kakaoStateMessage(fresh) : undefined);
      return { report: fresh, kakao: fresh.kakao, ...(msg ? { kakaoMessage: msg } : {}) };
    }
  } catch {
    // 아래로 — 줄을 다시 못 읽어도 카톡 결과는 알려 줌(로그는 readReceivingReportView 가 code 로 남김)
  }
  const kakao = stateOfDelivery(d);
  const msg = deliveryMessage(d);
  return {
    report: { ...fallback, kakao },
    kakao,
    kakaoMessage: [msg, '보고를 다시 못 읽었어요 — 📨 입고 보고 목록을 새로 열어 확인해 주세요.'].filter(Boolean).join(' '),
  };
}

/** 뒤늦게 보내기 고르기(findUnreportedReceivingIds)가 한 번에 보는 줄 최대 — DB 는 50개씩 나눠 읽음 */
const FIND_MAX_IDS = RECEIVING_REPORT_MAX_UNITS * 4;
const QUERY_CHUNK = 50;

/** 화면이 보낸 입고 대장 줄 id 목록 → uuid 꼴만·겹침 없이(순서 유지). 모양이 이상하면 error */
function cleanReceivingIds(v: unknown): { ok: true; ids: string[] } | { ok: false; error: string } {
  if (!Array.isArray(v) || v.length > FIND_MAX_IDS) return { ok: false, error: `고른 입고 줄이 너무 많거나 목록이 이상해요(한 번에 ${FIND_MAX_IDS}줄까지).` };
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const raw of v) {
    const id = parseUuid(raw);
    if (!id) return { ok: false, error: '고른 입고 줄 번호가 이상해요 — 화면을 새로 고쳐 주세요.' };
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  if (!ids.length) return { ok: false, error: '보고할 입고 줄이 없어요.' };
  return { ok: true, ids };
}

/** 뺀 줄 → 쉬운 말 알림 */
function skippedWarnings(s: ReceivingSkipped): string[] {
  const out: string[] = [];
  if (s.alreadyReported.length) out.push(`${s.alreadyReported.length}건은 이미 다른 입고 보고에 있어 뺐어요(그 보고에서 🔁 다시 보내기로).`);
  if (s.notCompleted.length) out.push(`${s.notCompleted.length}건은 입고완료가 아니라 뺐어요.`);
  if (s.notFound.length) out.push(`${s.notFound.length}건은 입고 대장에 없어 뺐어요(지워졌을 수 있어요).`);
  return out;
}

/**
 * 입고완료 창을 열 때 — 새 보고 id(사진 폴더·앨범 키). 표가 있는지도 같이 봄(없으면 missingTable → 화면 "SQL 먼저", 입고완료는 그대로).
 * 스위치가 꺼져 있으면 disabled(화면은 카톡 상자를 숨김).
 */
export async function newReceivingReportId(): Promise<ReceivingReportIdOk | ReceivingReportFail> {
  await requireUser();
  if (!RECEIVING_KAKAO_ENABLED) return { ok: false, disabled: true, error: MSG_DISABLED };
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const id = createReceivingReportId();
  try {
    // 새 uuid 라 늘 false — 표 있음 확인만(없으면 missingTable 로 throw)
    await receivingReportExists(id);
    return { ok: true, id, maxPhotos: RECEIVING_PHOTO_MAX_COUNT, maxUnits: RECEIVING_REPORT_MAX_UNITS };
  } catch (err) {
    return failFrom(err, '입고 보고를 준비하지 못했어요.');
  }
}

/**
 * 보고 만들고 보내기(R1·R4·R6·R7·R16) — 입고완료에 성공한 줄 id 들 + 작성자·특이사항. 사진은 그 id 의 저장소 폴더를 서버가 다시 읽음(0장도 됨).
 * 순서: 이미 저장된 id 면 아무것도 안 씀(alreadySaved — 카톡 새로 안 감) → 입력 검사 → 사진 목록 →
 *   (최대 2번) 다른 보고에 이미 든 줄 빼기 → 입고완료 줄만 DB 에서 다시 읽기 → 글(서버) → INSERT 한 줄 →
 *   INSERT 뒤 겹침 다시 확인(동시에 다른 보고가 같은 줄을 넣었으면 늦은 쪽이 카톡 전에 포기 — 이 줄을 지우고 겹친 줄을 빼서 한 번 더) →
 *   카톡(deliverReceivingKakao 한 길, 요청 안에서).
 * 남는 줄이 없으면 아무것도 안 쓰고 거절(skipped 로 이유).
 */
export async function sendReceivingReport(input: {
  id: string;
  receivingIds: string[];
  author: string;
  note?: string;
}): Promise<ReceivingSendOk | ReceivingSendFail> {
  await requireUser();
  if (!RECEIVING_KAKAO_ENABLED) return { ok: false, disabled: true, error: MSG_DISABLED };
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const rid = parseUuid(src.id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };

  try {
    // 0) 이미 저장된 보고면 아무것도 안 씀(입고 대장·저장소도 안 읽음)
    const existing = await readReceivingReportView(rid);
    if (existing) {
      const msg = kakaoStateMessage(existing);
      return { ok: true, alreadySaved: true, report: existing, kakao: existing.kakao, ...(msg ? { kakaoMessage: msg } : {}), skipped: EMPTY_SKIPPED };
    }

    // 1) 입력 검사
    const author = oneLine(src.author);
    if (!cleanFreeText(author)) return { ok: false, error: '작성자 이름을 적어 주세요.' };
    if (author.length > RECEIVING_AUTHOR_MAX) return { ok: false, error: `작성자는 ${RECEIVING_AUTHOR_MAX}자까지예요.` };
    if (src.note !== undefined && src.note !== null && typeof src.note !== 'string') return { ok: false, error: '특이사항이 이상해요 — 화면을 새로 고쳐 주세요.' };
    const note = typeof src.note === 'string' ? src.note.trim() : '';
    if (note.length > RECEIVING_NOTE_MAX) return { ok: false, error: `특이사항은 ${RECEIVING_NOTE_MAX}자까지예요.` };
    const ci = cleanReceivingIds(src.receivingIds);
    if (!ci.ok) return { ok: false, error: ci.error };
    if (ci.ids.length > RECEIVING_REPORT_MAX_UNITS) {
      return { ok: false, error: `입고 보고는 한 번에 ${RECEIVING_REPORT_MAX_UNITS}대까지예요 — 나눠서 보내 주세요.` };
    }

    // 2) 사진 — 저장소를 서버가 다시 읽음(올린 순서). 못 읽으면 아무것도 안 씀(입고완료는 이미 됨 → 📨 입고 보고 보내기로 다시)
    let photos: ReceivingReportPhoto[];
    try {
      photos = await listReceivingPhotos(rid);
    } catch (err) {
      console.warn('[receiving-report] 보내기 — 사진 목록 읽기 실패', (err as { code?: string } | null)?.code ?? 'unknown');
      return { ok: false, error: '사진 목록을 못 읽어서 보고를 보내지 않았어요 — 입고완료는 됐어요. 잠시 뒤 📨 입고 보고 보내기로 다시 보내 주세요.' };
    }
    const warnings: string[] = [];
    if (photos.length > RECEIVING_PHOTO_MAX_COUNT) {
      warnings.push(`사진이 ${RECEIVING_PHOTO_MAX_COUNT}장을 넘어 앞의 ${RECEIVING_PHOTO_MAX_COUNT}장만 넣었어요.`);
      photos = photos.slice(0, RECEIVING_PHOTO_MAX_COUNT);
    }
    const albumUrl = `${await siteOrigin()}/album?id=${rid}`;

    const already = new Set<string>();
    for (let attempt = 1; attempt <= 2; attempt++) {
      // 3) 다른 보고(보냄·안 보냄·처리 중·실패 모두)에 이미 든 줄은 뺌(R7 + 검사실 보강 1)
      for (const r of await readOverlappingReports(ci.ids, rid)) for (const x of r.receivingIds) already.add(x);
      const candidates = ci.ids.filter((x) => !already.has(x));
      // 4) 입고완료 줄만 DB 에서 다시 읽음(화면 값 안 씀 — R16)
      const read = await readCompletedReceivingRows(candidates);
      const skipped: ReceivingSkipped = {
        alreadyReported: ci.ids.filter((x) => already.has(x)),
        notCompleted: read.notCompleted,
        notFound: read.notFound,
      };
      if (!read.rows.length) {
        return {
          ok: false,
          error: ['보고할 입고완료 줄이 없어서 보내지 않았어요.', ...skippedWarnings(skipped)].join(' '),
          skipped,
        };
      }

      // 5) 글(서버가 DB 값으로)
      const reportDate = kstToday();
      const units = read.rows.map(reportUnitFrom);
      const message = buildReceivingMessage({ date: reportDate, author, note, units, photoCount: photos.length, albumUrl });

      // 6) INSERT 한 줄(같은 id 두 번 = 이미 저장됨 — 카톡 새로 안 감)
      const ins = await insertReceivingReport({
        id: rid,
        report_date: reportDate,
        receiving_ids: units.map((u) => u.receivingId),
        units,
        photos,
        author,
        note,
        message,
      });
      if (!ins.inserted) {
        const saved = await readReceivingReportView(rid);
        if (!saved) return { ok: false, error: '이미 저장됐다는데 보고를 못 찾았어요 — 📨 입고 보고 목록을 새로 열어 확인해 주세요.' };
        const msg = kakaoStateMessage(saved);
        return { ok: true, alreadySaved: true, report: saved, kakao: saved.kakao, ...(msg ? { kakaoMessage: msg } : {}), skipped: EMPTY_SKIPPED };
      }

      // 7) INSERT 뒤 겹침 다시 확인 — 먼저 만든 다른 보고가 같은 줄을 가졌으면 이쪽(늦은 쪽)이 카톡 전에 포기
      const mine = { id: rid, createdAt: ins.view.createdAt };
      const raced = (await readOverlappingReports(ins.view.receivingIds, rid)).filter((o) => isEarlierReport(o, mine));
      if (raced.length) {
        const removed = await deleteUnsentReceivingReport(rid);
        if (removed) {
          for (const r of raced) for (const x of r.receivingIds) already.add(x);
          console.warn('[receiving-report] 같은 입고 줄이 동시에 다른 보고에 들어가 늦은 쪽이 포기', attempt);
          if (attempt < 2) continue;
          const skippedNow: ReceivingSkipped = { ...skipped, alreadyReported: ci.ids.filter((x) => already.has(x)) };
          return {
            ok: false,
            error: '같은 입고 줄이 방금 다른 보고에 들어가서 이 보고는 카톡을 보내지 않았어요 — 📨 입고 보고 목록을 확인해 주세요.',
            skipped: skippedNow,
          };
        }
        // 못 지웠으면(그 사이 다른 요청이 차지 등) 그 줄 상태 그대로 — 아래 카톡 길이 already 로 정리
      }

      // 8) 카톡(한 길 — 요청 안에서)
      const delivery = await deliver(rid);
      const delivered = await afterDelivery(rid, ins.view, delivery);
      const allWarnings = [...skippedWarnings(skipped), ...warnings];
      return {
        ok: true,
        alreadySaved: false,
        report: delivered.report,
        kakao: delivered.kakao,
        ...(delivered.kakaoMessage ? { kakaoMessage: delivered.kakaoMessage } : {}),
        skipped,
        ...(allWarnings.length ? { warnings: allWarnings } : {}),
      };
    }
    return { ok: false, error: '보고를 저장하지 못했어요 — 잠시 뒤 📨 입고 보고 보내기로 다시 보내 주세요.' };
  } catch (err) {
    return failFrom(err, '입고 보고를 저장하지 못했어요 — 입고완료는 됐어요. 잠시 뒤 📨 입고 보고 보내기로 다시 보내 주세요.');
  }
}

/**
 * 🔁 카톡 다시 보내기 — 아직 안 간 보고만(failed·pending). 저장된 글 그대로(다시 만들지 않음), 보내기와 같은 한 길.
 * 이미 보냈거나 확인 필요(uncertain — 처리 중 끊김 포함)인 보고는 outbox 를 부르지 않고 지금 상태만 돌려줌([확인함]으로만).
 */
export async function retryReceivingKakao(id: string): Promise<ReceivingKakaoActionOk | ReceivingReportFail> {
  await requireUser();
  if (!RECEIVING_KAKAO_ENABLED) return { ok: false, disabled: true, error: MSG_DISABLED };
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseUuid(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  try {
    const cur = await readReceivingReportView(rid);
    if (!cur) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    if (cur.kakao === 'sent' || cur.kakao === 'uncertain') {
      const msg = cur.kakao === 'sent' ? '이미 카톡으로 보낸 보고예요.' : kakaoStateMessage(cur);
      return { ok: true, report: cur, kakao: cur.kakao, ...(msg ? { kakaoMessage: msg } : {}) };
    }
    const delivery = await deliver(rid);
    const delivered = await afterDelivery(rid, cur, delivery);
    return {
      ok: true,
      report: delivered.report,
      kakao: delivered.kakao,
      ...(delivered.kakaoMessage ? { kakaoMessage: delivered.kakaoMessage } : {}),
    };
  } catch (err) {
    return failFrom(err, '카톡을 다시 보내지 못했어요.');
  }
}

/**
 * [확인함] — 사람이 카톡방을 본 뒤(카톡은 새로 안 감, outbox 안 부름).
 * - 확인 필요(uncertain): expectedSentAt = 화면이 가진 report.sentAt(그대로) → 확인 필요 표시만 지움
 * - 실패·아직(failed/pending)인데 📋 글 복사로 직접 보냄: expectedSentAt = null → '보냄'으로 표시(이후 🔁 막힘)
 */
export async function confirmReceivingKakao(
  id: string,
  expectedSentAt: string | null,
): Promise<ReceivingKakaoActionOk | ReceivingReportFail> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseUuid(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  if (expectedSentAt !== null && (typeof expectedSentAt !== 'string' || !expectedSentAt || expectedSentAt.length > 64)) {
    return { ok: false, error: '화면의 보낸 시각이 이상해요 — 목록을 새로 열어 주세요.' };
  }
  try {
    const changed = await confirmReceivingKakaoManually(rid, expectedSentAt);
    const report = await readReceivingReportView(rid);
    if (!report) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    if (!changed) return { ok: false, error: '그 사이 카톡 상태가 바뀌었어요 — 목록을 새로 열어 다시 확인해 주세요.' };
    return { ok: true, report, kakao: report.kakao };
  } catch (err) {
    return failFrom(err, '표시를 바꾸지 못했어요.');
  }
}

/** 목록(최근 14일, 최근 것부터 — 칸 좁게: units·message·photos 원문 없음). 화면이 열릴 때 한 번 + 보낸 뒤에만(자동 새로 고침 없음) */
export async function listReceivingReports(): Promise<{ ok: true; items: ReceivingReportListItem[] } | ReceivingReportFail> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  try {
    return { ok: true, items: await readReceivingReportList() };
  } catch (err) {
    return failFrom(err, '입고 보고 목록을 못 읽었어요.');
  }
}

/** 📋 글 복사 — 한 건의 카톡 글(목록엔 글을 안 실음) */
export async function getReceivingReportMessage(
  id: string,
): Promise<{ ok: true; message: string; kakao: ReceivingKakaoState } | ReceivingReportFail> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseUuid(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  try {
    const r = await readReceivingReportMessage(rid);
    if (!r) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    return { ok: true, message: r.message, kakao: receivingKakaoState({ sentAt: r.sentAt, kakaoError: r.kakaoError }) };
  } catch (err) {
    return failFrom(err, '카톡 글을 못 읽었어요.');
  }
}

/**
 * 뒤늦게 보내기(R4) 고르기 — 고른 입고 대장 줄 중 **입고완료이고 아직 어느 보고에도 안 든 줄**(고른 순서).
 * 쓰기 없음. 화면은 eligible 로 미리보기(같은 순수 함수)를 만들고 sendReceivingReport 에 넘김(서버가 다시 확인).
 */
export async function findUnreportedReceivingIds(receivingIds: string[]): Promise<ReceivingUnreportedOk | ReceivingReportFail> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const ci = cleanReceivingIds(receivingIds);
  if (!ci.ok) return { ok: false, error: ci.error };
  try {
    // 50줄씩(주소 길이) — 겹침 확인 → 입고완료 줄만
    const eligible: string[] = [];
    const skipped: ReceivingSkipped = { alreadyReported: [], notCompleted: [], notFound: [] };
    for (let i = 0; i < ci.ids.length; i += QUERY_CHUNK) {
      const chunk = ci.ids.slice(i, i + QUERY_CHUNK);
      const already = new Set<string>();
      for (const r of await readOverlappingReports(chunk)) for (const x of r.receivingIds) already.add(x);
      const read = await readCompletedReceivingRows(chunk.filter((x) => !already.has(x)));
      eligible.push(...read.rows.map((r) => r.id));
      skipped.alreadyReported.push(...chunk.filter((x) => already.has(x)));
      skipped.notCompleted.push(...read.notCompleted);
      skipped.notFound.push(...read.notFound);
    }
    return { ok: true, eligible, skipped };
  } catch (err) {
    return failFrom(err, '입고 줄을 확인하지 못했어요.');
  }
}
