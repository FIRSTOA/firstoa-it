'use server';

/**
 * 반출(회수) 보고 서버 액션 — async 함수만 export(상수·타입은 lib/withdrawal/*).
 * 설계 docs/tasks/2026-11-30-it-withdrawal-report.md §5-3·§5-4·W7~W11·W15, §8 A 보강.
 * 로그인 전이라 누구나 부를 수 있음 → 화면 값을 믿지 않음: 입력 검사·사진 목록·임대리스트 매칭을 서버가 다시 함, 시험 여부·카톡 글도 서버가 정함.
 * 표가 없으면(42P01/PGRST205 만) { ok:false, missingTable:true } — 화면은 "SQL 먼저" 안내.
 */
import { headers } from 'next/headers';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import {
  WITHDRAWAL_FIELD_MAX,
  WITHDRAWAL_KAKAO_ENABLED,
  WITHDRAWAL_MAX_UNITS,
  WITHDRAWAL_PHOTO_MAX_COUNT,
} from '@/lib/withdrawal/config';
import { checkUnitAgainstRecord, duplicateUnitProblems, isWithdrawalCategory, normalizeAssetId } from '@/lib/withdrawal/matchRules';
import { buildWithdrawalMessage, isValidYmd, kstToday } from '@/lib/withdrawal/message';
import { readRentalRecordsByIds } from '@/lib/withdrawal/rentalLookup';
import { parseWithdrawalId } from '@/lib/withdrawal/requestGuard';
import { listWithdrawalPhotos } from '@/lib/withdrawal/storage';
import {
  confirmWithdrawalKakaoManually,
  deleteUnsentWithdrawalReport,
  deliverWithdrawalKakao,
  insertWithdrawalReport,
  isMissingTableError,
  newUnitKeys,
  readWithdrawalList,
  readWithdrawalReport,
  type KakaoDelivery,
} from '@/lib/withdrawal/store';
import type {
  RentalRecord,
  WithdrawalCategory,
  WithdrawalDraft,
  WithdrawalFail,
  WithdrawalKakaoRetryOk,
  WithdrawalKakaoState,
  WithdrawalListItem,
  WithdrawalPhoto,
  WithdrawalRecheck,
  WithdrawalReport,
  WithdrawalSubmitFail,
  WithdrawalSubmitOk,
  WithdrawalUnit,
} from '@/lib/withdrawal/types';

const MSG_MISSING_TABLE =
  '반출 보고 표가 아직 없어요 — Supabase SQL Editor 에서 supabase/withdrawal_schema.sql 을 먼저 실행해 주세요.';
const MSG_NO_SUPABASE = 'Supabase 설정이 없어 반출 보고를 쓸 수 없어요.';
const MSG_BAD_ID = '보고 번호가 이상해요 — 새 보고를 다시 열어 주세요.';

function failFrom(err: unknown, fallback: string): WithdrawalFail {
  if (isMissingTableError(err)) return { ok: false, missingTable: true, error: MSG_MISSING_TABLE };
  // 이 폴더의 오류 문구는 code 만 담음(행 값 없음)
  return { ok: false, error: err instanceof Error && err.message ? err.message : fallback };
}

async function siteOrigin(): Promise<string> {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, '');
  const h = await headers();
  const host = h.get('x-forwarded-host') || h.get('host') || 'firstoa-it.vercel.app';
  const proto = h.get('x-forwarded-proto') || 'https';
  return `${proto}://${host}`;
}

/** 저장된 줄의 카톡 상태 → 화면 안내(보낸·시험은 없음) */
function kakaoStateMessage(r: WithdrawalReport): string | undefined {
  switch (r.kakao) {
    case 'test':
      return '시험 모드라 카톡은 보내지 않았어요 — 보낼 글만 저장했어요.';
    case 'pending':
      return '아직 카톡을 보내지 않았어요 — 🔁 카톡 다시 보내기를 눌러 주세요.';
    case 'failed':
      return `카톡을 못 보냈어요(${r.kakaoError}) — 🔁 카톡 다시 보내기나 📋 글 복사로 보내 주세요.`;
    case 'uncertain':
      return `카톡이 갔는지 확인이 필요해요(${r.kakaoError}) — 카톡방을 보고, 안 왔으면 📋 글 복사로 직접 보낸 뒤 [확인함]을 눌러 주세요.`;
    default:
      return undefined;
  }
}

/** 카톡 넣기 결과 → 상태(줄을 다시 못 읽었을 때만 씀) */
function stateOfDelivery(d: KakaoDelivery): WithdrawalKakaoState {
  if (d.kakao === 'already') return 'sent';
  if (d.kakao === 'not_started') return 'pending';
  return d.kakao;
}

function deliveryMessage(d: KakaoDelivery): string | undefined {
  if (d.kakao === 'failed' || d.kakao === 'uncertain' || d.kakao === 'not_started') return d.message;
  if (d.kakao === 'sent') return d.note;
  return undefined;
}

/** 카톡 넣기(한 길) — 예외도 "안 보냄"으로 정리(줄은 안 바뀜) */
async function deliver(id: string): Promise<KakaoDelivery> {
  try {
    return await deliverWithdrawalKakao(id);
  } catch (err) {
    console.warn('[withdrawal] 카톡 넣기 중단', (err as { code?: string } | null)?.code ?? 'unknown');
    return { kakao: 'not_started', message: '보고를 못 읽어서 카톡을 보내지 않았어요 — 잠시 뒤 🔁 카톡 다시 보내기를 눌러 주세요.' };
  }
}

/** 넣은 뒤 줄을 다시 읽어 화면에 돌려줄 보고 + 상태 */
async function afterDelivery(
  id: string,
  fallback: WithdrawalReport,
  d: KakaoDelivery,
): Promise<{ report: WithdrawalReport; kakao: WithdrawalKakaoState; kakaoMessage?: string }> {
  try {
    const fresh = await readWithdrawalReport(id);
    if (fresh) {
      const msg = deliveryMessage(d) ?? (d.kakao === 'already' ? kakaoStateMessage(fresh) : undefined);
      return { report: fresh, kakao: fresh.kakao, ...(msg ? { kakaoMessage: msg } : {}) };
    }
  } catch {
    // 아래로 — 줄을 다시 못 읽어도 카톡 결과는 알려 줌(로그는 readWithdrawalReport 가 code 로 남김)
  }
  const kakao = stateOfDelivery(d);
  const msg = deliveryMessage(d);
  return {
    report: { ...fallback, kakao },
    kakao,
    kakaoMessage: [msg, '보고를 다시 못 읽었어요 — 화면을 새로 고쳐 확인해 주세요.'].filter(Boolean).join(' '),
  };
}

// ── 입력 검사 ────────────────────────────────────────────────

type CleanUnit = {
  category: WithdrawalCategory;
  model: string;
  assetId: string;
  serial: string;
  broken: boolean;
  rentalRow: number | null;
  stockWant: boolean;
};

type CleanDraft = {
  reportDate: string;
  company: string;
  companyFull: string;
  region: string;
  leaseNo: string;
  requester: string;
  reason: string;
  author: string;
  units: CleanUnit[];
  photoPaths: string[] | null;
};

const FIELD_LABEL: Record<keyof typeof WITHDRAWAL_FIELD_MAX, string> = {
  company: '업체명',
  companyFull: '상호 전체',
  region: '지역',
  leaseNo: '순번',
  requester: '요청자',
  reason: '회수사유',
  author: '작성자',
  model: '모델명',
  assetId: '자산번호',
  serial: 'S/N',
};

function cleanDraft(draft: unknown): { ok: true; value: CleanDraft } | { ok: false; error: string; badUnits?: { index: number; message: string }[] } {
  if (!draft || typeof draft !== 'object') return { ok: false, error: '보낼 내용이 비어 있어요.' };
  const d = draft as Partial<Record<keyof WithdrawalDraft, unknown>>;
  const errors: string[] = [];
  const text = (v: unknown, field: keyof typeof WITHDRAWAL_FIELD_MAX): string => {
    const s = typeof v === 'string' ? v.trim() : '';
    if (s.length > WITHDRAWAL_FIELD_MAX[field]) errors.push(`${FIELD_LABEL[field]}은(는) ${WITHDRAWAL_FIELD_MAX[field]}자까지예요.`);
    return s;
  };

  let reportDate = kstToday();
  if (d.reportDate !== undefined && d.reportDate !== null && d.reportDate !== '') {
    if (!isValidYmd(d.reportDate)) errors.push('회수일이 날짜 모양(YYYY-MM-DD)이 아니에요.');
    else if (d.reportDate > kstToday()) errors.push('회수일이 오늘보다 뒤예요.');
    else reportDate = d.reportDate;
  }

  const head = {
    company: text(d.company, 'company'),
    companyFull: text(d.companyFull, 'companyFull'),
    region: text(d.region, 'region'),
    leaseNo: text(d.leaseNo, 'leaseNo'),
    requester: text(d.requester, 'requester'),
    reason: text(d.reason, 'reason'),
    author: text(d.author, 'author'),
  };

  let photoPaths: string[] | null = null;
  if (d.photoPaths !== undefined && d.photoPaths !== null) {
    if (!Array.isArray(d.photoPaths) || d.photoPaths.some((p) => typeof p !== 'string') || d.photoPaths.length > WITHDRAWAL_PHOTO_MAX_COUNT * 2) {
      errors.push('사진 목록이 이상해요 — 화면을 새로 고쳐 주세요.');
    } else photoPaths = [...new Set(d.photoPaths as string[])];
  }

  const rawUnits = Array.isArray(d.units) ? d.units : null;
  if (!rawUnits || rawUnits.length === 0) errors.push('기기를 한 대 이상 넣어 주세요.');
  else if (rawUnits.length > WITHDRAWAL_MAX_UNITS) errors.push(`기기는 한 보고에 ${WITHDRAWAL_MAX_UNITS}대까지예요 — 나눠서 보내 주세요.`);
  if (errors.length) return { ok: false, error: errors.join('\n') };

  const badUnits: { index: number; message: string }[] = [];
  const units: CleanUnit[] = rawUnits!.map((raw, index) => {
    const u = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const msgs: string[] = [];
    const t = (v: unknown, field: 'model' | 'assetId' | 'serial') => {
      const s = typeof v === 'string' ? v.trim() : '';
      if (s.length > WITHDRAWAL_FIELD_MAX[field]) msgs.push(`${FIELD_LABEL[field]}은(는) ${WITHDRAWAL_FIELD_MAX[field]}자까지예요`);
      return s;
    };
    const category = isWithdrawalCategory(u.category) ? u.category : null;
    if (!category) msgs.push('품목(데스크탑·노트북·모니터)을 골라 주세요');
    const model = t(u.model, 'model');
    const assetId = normalizeAssetId(t(u.assetId, 'assetId'));
    const serial = t(u.serial, 'serial');
    if (!assetId && !serial) msgs.push('자산번호나 S/N 을 적어 주세요');
    const rr = u.rentalRow;
    const rentalRow = typeof rr === 'number' && Number.isSafeInteger(rr) && rr > 0 ? rr : null;
    if (rr !== null && rr !== undefined && rentalRow === null) msgs.push('고른 임대리스트 기록 번호가 이상해요');
    else if (rentalRow === null && u.notInList !== true) msgs.push("임대리스트 기록을 고르거나 '임대리스트에 없는 기기예요'를 체크해 주세요");
    if (msgs.length) badUnits.push({ index, message: `${index + 1}번 기기: ${msgs.join(' · ')}` });
    return {
      category: (category ?? '노트북') as WithdrawalCategory,
      model,
      assetId,
      serial,
      broken: u.broken === true,
      rentalRow,
      stockWant: u.stockWant !== false,
    };
  });
  for (const dup of duplicateUnitProblems(units)) badUnits.push({ index: dup.index, message: `${dup.index + 1}번 기기: ${dup.message}` });
  if (badUnits.length) {
    badUnits.sort((a, b) => a.index - b.index);
    return { ok: false, error: badUnits.map((b) => b.message).join('\n'), badUnits };
  }
  return { ok: true, value: { reportDate, ...head, units, photoPaths } };
}

/** 저장소 폴더를 서버가 다시 읽어 그 안의 사진만(§5-3 2번) */
async function serverPhotos(id: string, wanted: string[] | null): Promise<{ ok: true; photos: WithdrawalPhoto[] } | { ok: false; error: string }> {
  let listed: WithdrawalPhoto[];
  try {
    listed = await listWithdrawalPhotos(id);
  } catch (err) {
    console.warn('[withdrawal] 보내기 — 사진 목록 읽기 실패', err instanceof Error ? err.message : 'unknown');
    return { ok: false, error: '사진 목록을 못 읽어서 보내지 않았어요 — 잠시 뒤 다시 눌러 주세요.' };
  }
  let photos = listed;
  if (wanted) {
    const byPath = new Map(listed.map((p) => [p.path, p] as const));
    const missing = wanted.filter((p) => !byPath.has(p));
    if (missing.length) return { ok: false, error: `사진 ${missing.length}장이 저장소에 없어요 — 화면을 새로 고쳐 사진을 다시 확인해 주세요.` };
    photos = wanted.map((p) => byPath.get(p)!);
  }
  if (!photos.length) return { ok: false, error: '사진을 한 장 이상 올려 주세요.' };
  if (photos.length > WITHDRAWAL_PHOTO_MAX_COUNT) {
    return { ok: false, error: `사진은 한 보고에 ${WITHDRAWAL_PHOTO_MAX_COUNT}장까지예요 — ${photos.length - WITHDRAWAL_PHOTO_MAX_COUNT}장을 지워 주세요.` };
  }
  return { ok: true, photos };
}

const RECHECK_MESSAGE: Record<WithdrawalRecheck['reason'], string> = {
  record_gone: '고른 임대리스트 기록이 지금은 없어요 — 다시 찾아 골라 주세요.',
  not_selectable: '고른 기록의 품목이 데스크탑·노트북·모니터가 아니에요 — 다른 기록을 고르거나 "임대리스트에 없는 기기예요"를 체크해 주세요.',
  asset_differs: '자산번호가 고른 기록과 달라요 — 다시 찾아 골라 주세요.',
  serial_differs: 'S/N 이 고른 기록과 달라요 — 다시 찾아 골라 주세요.',
  no_common: '자산번호·S/N 이 고른 기록과 이어지지 않아요 — 다시 찾아 골라 주세요.',
};

function recordOnly(r: RentalRecord): RentalRecord {
  return {
    rentalRow: r.rentalRow,
    seq: r.seq,
    vendor: r.vendor,
    site: r.site,
    region: r.region,
    status: r.status,
    contractDate: r.contractDate,
    endDate: r.endDate,
    item: r.item,
    maker: r.maker,
    model: r.model,
    assetCode: r.assetCode,
    serial: r.serial,
  };
}

// ── 액션 ─────────────────────────────────────────────────────

/**
 * 보내기 — 서버 한 곳(§5-3): 입력 검사 → 사진(저장소 다시 읽기) → 매칭 다시 확인(works → 사본) → 글(서버) →
 * 보고 INSERT 한 줄(시험 여부 = 카톡 스위치, 서버가 정함) → 시험이 아니면 카톡(deliverWithdrawalKakao 한 길).
 * 같은 id 로 이미 저장돼 있으면 아무것도 안 쓰고 alreadySaved(카톡은 W9 로 한 번 — 안 간 보고는 🔁 다시 보내기로).
 * 화면이 보낸 isTest 같은 칸은 읽지 않음.
 */
export async function submitWithdrawalReport(id: string, draft: WithdrawalDraft): Promise<WithdrawalSubmitOk | WithdrawalSubmitFail> {
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };

  try {
    // 0) 이미 저장된 보고면 아무것도 안 씀(works·저장소도 안 읽음)
    const existing = await readWithdrawalReport(rid);
    if (existing) {
      const msg = kakaoStateMessage(existing);
      return {
        ok: true,
        saved: true,
        alreadySaved: true,
        kakao: existing.kakao,
        ...(msg ? { kakaoMessage: msg } : {}),
        message: existing.message,
        stockPending: 0,
        report: existing,
      };
    }

    // 1) 입력 검사
    const clean = cleanDraft(draft);
    if (!clean.ok) return { ok: false, error: clean.error, ...(clean.badUnits ? { badUnits: clean.badUnits } : {}) };
    const d = clean.value;

    // 2) 사진 — 저장소를 서버가 다시 읽어 그 안의 경로만
    const ph = await serverPhotos(rid, d.photoPaths);
    if (!ph.ok) return { ok: false, error: ph.error };

    // 3) 매칭 다시 확인 — 화면이 고른 기록 번호로 works 한 번(못 읽으면 사본), 둘 다 못 읽으면 거절
    const ids = d.units.map((u) => u.rentalRow).filter((n): n is number => n !== null);
    let lookup: Awaited<ReturnType<typeof readRentalRecordsByIds>>;
    try {
      lookup = await readRentalRecordsByIds(ids);
    } catch {
      return { ok: false, error: '임대리스트를 못 읽어서 보내지 않았어요(works·사본 둘 다 실패) — 잠시 뒤 다시 눌러 주세요.' };
    }
    const checkedAt = new Date().toISOString();
    const needRecheck: WithdrawalRecheck[] = [];
    const keys = newUnitKeys(d.units.length);
    const units: WithdrawalUnit[] = d.units.map((u, index) => {
      const base = { key: keys[index], category: u.category, model: u.model, assetId: u.assetId, serial: u.serial, broken: u.broken, stock: { want: u.stockWant } };
      if (u.rentalRow === null) return { ...base, match: { state: 'not_in_list', checkedAt } };
      const rec = lookup.records.get(u.rentalRow);
      if (!rec) {
        needRecheck.push({ index, reason: 'record_gone', message: `${index + 1}번 기기: ${RECHECK_MESSAGE.record_gone}` });
      } else if (!rec.selectable) {
        needRecheck.push({ index, reason: 'not_selectable', message: `${index + 1}번 기기: ${RECHECK_MESSAGE.not_selectable}`, record: rec });
      } else {
        const problem = checkUnitAgainstRecord(u, rec);
        if (problem) needRecheck.push({ index, reason: problem, message: `${index + 1}번 기기: ${RECHECK_MESSAGE[problem]}`, record: rec });
      }
      const snap = rec ? recordOnly(rec) : null;
      return snap
        ? { ...base, match: { state: 'matched', source: lookup.source, checkedAt, ...snap } }
        : { ...base, match: { state: 'not_in_list', checkedAt } };
    });
    if (needRecheck.length) {
      return {
        ok: false,
        error: '임대리스트 기록과 맞지 않는 기기가 있어서 보내지 않았어요 — 표시된 기기를 다시 찾아 골라 주세요.',
        needRecheck,
      };
    }

    // 4) 카톡 글(서버가 만듦)
    const message = buildWithdrawalMessage({
      date: d.reportDate,
      company: d.company,
      requester: d.requester,
      reason: d.reason,
      author: d.author,
      units: units.map((u) => ({
        category: u.category,
        model: u.model,
        serial: u.serial,
        assetId: u.assetId,
        broken: u.broken,
        notInList: u.match.state === 'not_in_list',
      })),
      photoCount: ph.photos.length,
      albumUrl: `${await siteOrigin()}/album?id=${rid}`,
    });

    // 5)·6) 시험 여부는 서버(카톡 스위치) — INSERT 한 줄
    const isTest = !WITHDRAWAL_KAKAO_ENABLED;
    const ins = await insertWithdrawalReport({
      id: rid,
      report_date: d.reportDate,
      company: d.company,
      company_full: d.companyFull,
      region: d.region,
      lease_no: d.leaseNo,
      requester: d.requester,
      requester_check: '',
      reason: d.reason,
      author: d.author,
      units,
      photos: ph.photos,
      message,
      is_test: isTest,
    });
    const warning = lookup.warning;
    if (!ins.inserted) {
      // 두 번 누름(그 사이 다른 요청이 먼저 저장) — 그 줄 그대로
      const saved = await readWithdrawalReport(rid);
      if (!saved) return { ok: false, error: '이미 저장됐다는데 보고를 못 찾았어요 — 화면을 새로 고쳐 주세요.' };
      const msg = kakaoStateMessage(saved);
      return { ok: true, saved: true, alreadySaved: true, kakao: saved.kakao, ...(msg ? { kakaoMessage: msg } : {}), message: saved.message, stockPending: 0, report: saved };
    }

    // 7) 시험이 아니면 카톡(한 길). ③ 재고는 ①에 없음(stockPending 0)
    if (ins.report.isTest) {
      return {
        ok: true,
        saved: true,
        alreadySaved: false,
        kakao: 'test',
        kakaoMessage: kakaoStateMessage(ins.report),
        message: ins.report.message,
        stockPending: 0,
        ...(warning ? { warning } : {}),
        report: ins.report,
      };
    }
    const delivery = await deliver(rid);
    const after = await afterDelivery(rid, ins.report, delivery);
    return {
      ok: true,
      saved: true,
      alreadySaved: false,
      kakao: after.kakao,
      ...(after.kakaoMessage ? { kakaoMessage: after.kakaoMessage } : {}),
      message: after.report.message,
      stockPending: 0,
      ...(warning ? { warning } : {}),
      report: after.report,
    };
  } catch (err) {
    return failFrom(err, '보고를 저장하지 못했어요 — 잠시 뒤 다시 눌러 주세요.');
  }
}

/**
 * 🔁 카톡 다시 보내기 — 아직 안 간 보고만(failed·pending). 저장된 글 그대로(다시 만들지 않음), 보내기와 같은 한 길.
 * 시험 보고는 거절. 이미 보냈거나 확인 필요인 보고는 outbox 를 부르지 않고 지금 상태만 돌려줌.
 */
export async function retryWithdrawalKakao(id: string): Promise<WithdrawalKakaoRetryOk | WithdrawalFail> {
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  try {
    const cur = await readWithdrawalReport(rid);
    if (!cur) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    if (cur.isTest) return { ok: false, error: '시험 보고는 카톡으로 보내지 않아요.' };
    if (cur.kakao === 'sent' || cur.kakao === 'uncertain') {
      const msg = cur.kakao === 'sent' ? '이미 카톡으로 보낸 보고예요.' : kakaoStateMessage(cur);
      return { ok: true, kakao: cur.kakao, ...(msg ? { kakaoMessage: msg } : {}), report: cur };
    }
    const delivery = await deliver(rid);
    if (delivery.kakao === 'test') return { ok: false, error: '시험 보고는 카톡으로 보내지 않아요.' };
    const after = await afterDelivery(rid, cur, delivery);
    return { ok: true, kakao: after.kakao, ...(after.kakaoMessage ? { kakaoMessage: after.kakaoMessage } : {}), report: after.report };
  } catch (err) {
    return failFrom(err, '카톡을 다시 보내지 못했어요.');
  }
}

/**
 * [확인함] — 사람이 카톡방을 본 뒤(카톡은 새로 안 감, outbox 안 부름).
 * - 확인 필요(uncertain): expectedSentAt = 화면이 가진 report.sentAt → 확인 필요 표시만 지움
 * - 실패·아직(failed/pending)인데 📋 글 복사로 직접 보냄: expectedSentAt = null → '보냄'으로 표시(이후 🔁 다시 보내기 막힘)
 */
export async function confirmWithdrawalKakao(
  id: string,
  expectedSentAt: string | null,
): Promise<{ ok: true; report: WithdrawalReport } | WithdrawalFail> {
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  if (expectedSentAt !== null && (typeof expectedSentAt !== 'string' || !expectedSentAt || expectedSentAt.length > 64)) {
    return { ok: false, error: '화면의 보낸 시각이 이상해요 — 새로 고쳐 주세요.' };
  }
  try {
    const changed = await confirmWithdrawalKakaoManually(rid, expectedSentAt);
    const report = await readWithdrawalReport(rid);
    if (!report) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    if (!changed) {
      if (report.isTest) return { ok: false, error: '시험 보고는 카톡 표시가 없어요.' };
      return { ok: false, error: '그 사이 카톡 상태가 바뀌었어요 — 화면을 새로 고쳐 다시 확인해 주세요.' };
    }
    return { ok: true, report };
  } catch (err) {
    return failFrom(err, '표시를 바꾸지 못했어요.');
  }
}

/** 상세 — 없으면 notFound */
export async function getWithdrawalReport(id: string): Promise<{ ok: true; report: WithdrawalReport } | WithdrawalFail> {
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, notFound: true, error: MSG_BAD_ID };
  try {
    const report = await readWithdrawalReport(rid);
    return report ? { ok: true, report } : { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
  } catch (err) {
    return failFrom(err, '보고를 못 읽었어요.');
  }
}

/** 목록(최근 것부터, 기본 500줄 — 1000줄 넘으면 페이지로). since = 회수일 'YYYY-MM-DD' 이후만 */
export async function listWithdrawalReports(
  opts: { limit?: number; since?: string } = {},
): Promise<{ ok: true; items: WithdrawalListItem[] } | WithdrawalFail> {
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  try {
    return { ok: true, items: await readWithdrawalList(opts) };
  } catch (err) {
    return failFrom(err, '반출 보고 목록을 못 읽었어요.');
  }
}

/**
 * 보고 지우기 — 카톡으로 안 보낸 보고(시험 보고 포함)만, 사진 폴더도 같이(W15). 보낸 보고는 거절(카톡 사진 링크가 깨지지 않게).
 */
export async function deleteWithdrawalReport(
  id: string,
): Promise<{ ok: true; photosRemoved: number; warning?: string } | WithdrawalFail> {
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  try {
    const r = await deleteUnsentWithdrawalReport(rid);
    if (!r.deleted) {
      return r.reason === 'not_found'
        ? { ok: false, notFound: true, error: '보고를 찾지 못했어요(이미 지워졌을 수 있어요).' }
        : { ok: false, error: '카톡으로 보낸 보고는 지울 수 없어요(카톡의 사진 링크가 깨져요).' };
    }
    return { ok: true, photosRemoved: r.photosRemoved, ...(r.photoError ? { warning: r.photoError } : {}) };
  } catch (err) {
    return failFrom(err, '보고를 지우지 못했어요.');
  }
}
