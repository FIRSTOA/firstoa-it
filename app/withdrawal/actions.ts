'use server';

/**
 * 반출(회수) 보고 서버 액션 — async 함수만 export(상수·타입은 lib/withdrawal/*).
 * 설계 docs/tasks/2026-11-30-it-withdrawal-report.md §5-3·§5-4·W7~W11·W15, §8 A 보강.
 * 로그인 전이라 누구나 부를 수 있음 → 화면 값을 믿지 않음: 입력 검사·사진 목록·임대리스트 매칭을 서버가 다시 함, 시험 여부·카톡 글도 서버가 정함.
 * 표가 없으면(42P01/PGRST205 만) { ok:false, missingTable:true } — 화면은 "SQL 먼저" 안내.
 * + 2026-12-01 영업 철수·교체 확인서(docs/tasks/2026-12-01-withdrawal-pull-confirm.md P10~P19·§6-2): 보낼 때 확인서를 우리 DB 에서 다시 읽어
 *   줄을 지문으로 다시 맞추고(confirm_changed), 다른데 ☑ 확인 없음·남은 줄 이유 없음은 거절, 확인서 줄 기기는 순번으로 임대리스트 기록을 붙임(P13).
 *   블록 C(SQL) 전이면 확인서를 고른 보고는 거절("SQL 블록 C 먼저"), 확인서 없는 보고는 옛 칸으로 INSERT(지금처럼).
 *   반출 코드는 it_sales_* 표에 쓰지 않음(읽기만 — confirmSource.ts).
 * + 2026-12-01 ③ IT재고 회수 입고 + 재고 위치(docs/tasks/2026-12-01-withdrawal-go-live-stock.md 사용자 답 → S1~S16):
 *   기기마다 위치를 서버가 다시 검사(stockRules.checkStockLocation — 화면 값을 그대로 안 씀) → units[].stock = { want, location },
 *   시험 아님 + WITHDRAWAL_STOCK_ENABLED + 대상 있음이면 응답 뒤 after() 로 lib/withdrawal/stock.ts(시트 쓰기는 그 파일만).
 *   새 재고 액션(get·retry·preview·handoff·위치 목록)은 revalidatePath 를 부르지 않음(page 가 다시 그려지지 않게 — CLAUDE.md 속도 절).
 * + 2026-12-01 영업 확인서 그림(docs/tasks/2026-12-01-withdrawal-confirm-image.md I11·I12·I14·I21·§6-3):
 *   보낼 때 폴더 목록 한 번(사진 + cf-)에서 고른 확인서마다 가장 새 "다 갖춘" batch 를 사본 confirms[i].image 로(경로만 — SQL 없음).
 *   그림 없는 확인서는 막지 않고 confirmWarnings. 카톡 사진 줄의 "확인서 m장" = 서버가 센 그림 장 수(그림 0장이면 예전 글 그대로).
 *   INSERT 뒤 안 쓴 cf- 는 응답 뒤 최선노력 삭제. 나중에 붙이기 = attachWithdrawalConfirmImage(카톡·revalidatePath 안 부름).
 * + 2026-12-02 보낸 보고 취소·같은 사진으로 다시 쓰기(docs/tasks/2026-12-02-withdrawal-edit-sent.md V3~V15·C1~C8):
 *   voidWithdrawalReport·restoreWithdrawalReport·startWithdrawalRewrite·getWithdrawalRewriteHead·getWithdrawalVoidStock —
 *   카톡(outbox)·시트 쓰기·revalidatePath 0(지금 값 보기만 IT재고 batchGet 1번 읽기). 보내기의 draft.replacesId 는 서버가 옛 보고를 다시 읽어 확인(V11),
 *   정정 줄 값도 옛 보고 줄에서(C1). 취소한 보고는 재고 다시 넣기·위치 넣기·입고 대장 넘기기를 액션 입구에서 거절(C8-c).
 */
import { headers } from 'next/headers';
import { after } from 'next/server';
import { findAssetsInSheets, isInventorySheetConfigured, listAllAssets } from '@/lib/inventory/sheets';
import { failedEveryTab, isQuotaFailure } from '@/lib/inventory/tabRead';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import {
  WITHDRAWAL_CONFIRM_MAX,
  WITHDRAWAL_FIELD_MAX,
  WITHDRAWAL_KAKAO_ENABLED,
  WITHDRAWAL_MAX_UNITS,
  WITHDRAWAL_MISSING_TEXT_MAX,
  WITHDRAWAL_NOTE_MAX,
  WITHDRAWAL_PHOTO_MAX_COUNT,
  WITHDRAWAL_STOCK_ENABLED,
  WITHDRAWAL_UNIT_NOTE_MAX,
} from '@/lib/withdrawal/config';
import {
  pickCompleteBatches,
  pickConfirmFilesOf,
  pickConfirmFilesToDelete,
  type ConfirmImageBatch,
} from '@/lib/withdrawal/confirmImageRules';
import { confirmPickable, confirmSnapshot, findLineByKey, itLines, seqKey } from '@/lib/withdrawal/confirmLines';
import { companyMismatchText, storedCompanyOthers } from '@/lib/withdrawal/companyCheck';
import {
  accessoriesFor,
  checkUnitLines,
  confirmLineStatuses,
  isConfirmId,
  isMissingReason,
  isWithdrawalCondition,
  lineLabel,
  messageConfirmParts,
  pickSeqRecord,
  remainingLineProblems,
  resolveMissing,
  unitEvidence,
  type UnitLineCheck,
} from '@/lib/withdrawal/confirmMatch';
import { earlierReportsByConfirm, readReturnConfirmsByIds } from '@/lib/withdrawal/confirmSource';
import { checkUnitAgainstRecord, duplicateUnitProblems, isWithdrawalCategory, normalizeAssetId } from '@/lib/withdrawal/matchRules';
import { buildWithdrawalMessage, isValidYmd, kstToday } from '@/lib/withdrawal/message';
import { cleanSpecIds, simpleSpecOf, type SpecFound } from '@/lib/withdrawal/specView';
import { readRentalRecordsByIds, readRentalRecordsBySeq } from '@/lib/withdrawal/rentalLookup';
import { parseWithdrawalId } from '@/lib/withdrawal/requestGuard';
import {
  applyWithdrawalStock,
  handoffStockToReceiving,
  previewStock,
  readZoneLocationNames,
  saveStockLocations,
  startWithdrawalStock,
  stockRunInProgress,
  stockStopAt,
  type StockPreviewUnit,
} from '@/lib/withdrawal/stock';
import { checkStockLocation, findStockRow } from '@/lib/withdrawal/stockRules';
import {
  copyWithdrawalPhotos,
  isWithdrawalPhotoPath,
  listWithdrawalFolder,
  removeConfirmImageFiles,
  type ConfirmImageFile,
  type WithdrawalFolderListing,
} from '@/lib/withdrawal/storage';
import {
  confirmWithdrawalKakaoManually,
  confirmWithdrawalPhotoNotice,
  createWithdrawalId,
  deleteUnsentWithdrawalReport,
  deliverWithdrawalKakao,
  deliverWithdrawalPhotoNotice,
  insertWithdrawalReport,
  isConfirmColumnsMissingError,
  isMissingTableError,
  isVoidColumnsMissingError,
  newUnitKeys,
  PHOTO_ADD_EDIT_FIELD,
  readConfirmImageTarget,
  readPhotoAddTarget,
  readWithdrawalList,
  readWithdrawalReport,
  readWithdrawalStockSource,
  readWithdrawalStockView,
  restoreWithdrawalReportRow,
  updateWithdrawalConfirms,
  updateWithdrawalPhotos,
  voidWithdrawalReportRow,
  withdrawalKakaoInFlight,
  type KakaoDelivery,
  type WithdrawalInsertRow,
} from '@/lib/withdrawal/store';
import { carryDraft, checkVoidInput, correctionOf, RESTORE_EDIT_FIELD, VOID_BY_MAX, VOID_EDIT_FIELD } from '@/lib/withdrawal/voidRules';
import type { WithdrawalMessageReplaces } from '@/lib/withdrawal/message';
import type {
  ConfirmEarlierLine,
  ConfirmImageStored,
  ConfirmLineRef,
  MissingUnit,
  RentalRecord,
  ReturnConfirm,
  ReturnConfirmView,
  WithdrawalCategory,
  WithdrawalCondition,
  WithdrawalConfirmProblem,
  WithdrawalConfirmRecheck,
  WithdrawalDraft,
  WithdrawalFail,
  WithdrawalKakaoRetryOk,
  WithdrawalKakaoState,
  WithdrawalListItem,
  WithdrawalUnreturnedLine,
  WithdrawalPhoto,
  WithdrawalRecheck,
  WithdrawalReport,
  WithdrawalStockPreviewRow,
  WithdrawalStockView,
  WithdrawalSubmitFail,
  WithdrawalSubmitOk,
  WithdrawalUnit,
  WithdrawalCarryDraft,
  WithdrawalEdit,
  WithdrawalVoidStockNow,
} from '@/lib/withdrawal/types';
import { requireUser } from '@/lib/auth/session';

const MSG_MISSING_TABLE =
  '반출 보고 표가 아직 없어요 — Supabase SQL Editor 에서 supabase/withdrawal_schema.sql 을 먼저 실행해 주세요.';
const MSG_NO_SUPABASE = 'Supabase 설정이 없어 반출 보고를 쓸 수 없어요.';
const MSG_BAD_ID = '보고 번호가 이상해요 — 새 보고를 다시 열어 주세요.';
const MSG_BLOCK_C =
  '영업 확인서를 고른 보고를 저장할 칸이 아직 없어요 — Supabase SQL Editor 에서 supabase/withdrawal_schema.sql 맨 끝 "블록 C" 를 먼저 실행해 주세요. (확인서 없이 쓰는 보고는 지금처럼 보낼 수 있어요)';

const MSG_BLOCK_D =
  '보낸 보고를 취소·다시 쓰는 칸이 아직 없어요 — Supabase SQL Editor 에서 supabase/withdrawal_schema.sql 맨 끝 "블록 D" 를 먼저 실행해 주세요. (새 보고 쓰기·보내기는 지금처럼 돼요)';
const MSG_CHANGED = '그 사이 보고가 바뀌었어요 — 화면을 새로 고쳐 다시 눌러 주세요.';
const MSG_VOIDED_STOCK = '취소한 보고는 IT재고에 넣지 않아요(재고 다시 넣기·위치 넣기 안 됨) — 다시 쓴 보고에서 넣어 주세요.';

function failFrom(err: unknown, fallback: string): WithdrawalFail {
  if (isMissingTableError(err)) return { ok: false, missingTable: true, error: MSG_MISSING_TABLE };
  if (isConfirmColumnsMissingError(err)) return { ok: false, confirmColumnsMissing: true, error: MSG_BLOCK_C };
  if (isVoidColumnsMissingError(err)) return { ok: false, voidColumnsMissing: true, error: MSG_BLOCK_D };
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

/**
 * ③ 보내기 뒤 IT재고 넣기 예약(S12) — 시험 아님 + WITHDRAWAL_STOCK_ENABLED + stock.want 기기 1대 이상일 때만 after() 한 덩어리.
 * 돌려주는 값 = 넣을 대수(stockPending). 차지·시트 일은 lib/withdrawal/stock.ts(응답 뒤라 실패는 기기마다 stock_issues 로 — 화면이 읽음).
 * (나중 단계 "확인서 그림 붙이기"는 이 함수가 아니라 따로 — 설계 §3-2)
 */
function scheduleStock(report: WithdrawalReport, requestStartMs: number): number {
  if (report.isTest || !WITHDRAWAL_STOCK_ENABLED) return 0;
  const pending = report.units.filter((u) => u.stock.want && !report.stockApplied.includes(u.key)).length;
  if (!pending) return 0;
  const id = report.id;
  after(async () => {
    const r = await applyWithdrawalStock(id, { stopAtMs: stockStopAt(requestStartMs) });
    if (!r.started && r.reason !== 'none') console.warn('[withdrawal] 보낸 뒤 재고 넣기 시작 안 함', r.reason);
  });
  return pending;
}

// ── 확인서 그림(2026-12-01 I11·I12·I14) — 재고 블록과 따로 ─────────────────

/** 다 갖춘 batch → 사본에 넣을 그림(경로·올라간 시각, p1..pn). capturedAt = batch(캡처 시작 시각) */
function storedImageOf(b: ConfirmImageBatch, files: readonly ConfirmImageFile[]): ConfirmImageStored {
  const byName = new Map(files.map((f) => [f.name, f] as const));
  const at = new Date(Number(b.batch)).toISOString();
  return {
    capturedAt: at,
    pages: b.names.map((n) => {
      const f = byName.get(n);
      return { path: f?.path ?? '', at: f?.at || at };
    }),
  };
}

/**
 * 보낼 때 고른 확인서마다 가장 새 "다 갖춘" batch(폴더 목록은 사진과 같은 한 번 — §6-3).
 * byId = 확인서 id → 그림, pages = 그림 장 수(카톡 글 "확인서 m장"), unused = 보고에 안 쓰는 cf- 이름(고르지 않은 확인서·옛 batch·덜 올라간 batch).
 */
function serverConfirmImages(
  folder: WithdrawalFolderListing,
  confirmIds: readonly string[],
): { byId: Map<string, ConfirmImageStored>; pages: number; unused: string[] } {
  const picked = confirmIds.length ? pickCompleteBatches(folder.confirmNames, confirmIds) : [];
  const byId = new Map<string, ConfirmImageStored>();
  let pages = 0;
  for (const b of picked) {
    byId.set(b.confirmId, storedImageOf(b, folder.confirmFiles));
    pages += b.names.length;
  }
  return { byId, pages, unused: pickConfirmFilesToDelete(folder.confirmNames, picked) };
}

/** 안 쓰는 확인서 그림 파일 지우기 — 응답 뒤(after) 최선노력, 실패는 code 만 로그(보고·화면엔 영향 없음) */
function scheduleConfirmImageCleanup(id: string, names: readonly string[]): void {
  if (!names.length) return;
  const list = [...names];
  after(async () => {
    try {
      await removeConfirmImageFiles(id, list);
    } catch (err) {
      console.warn('[withdrawal] 안 쓰는 확인서 그림 지우기 실패', (err as { code?: string; statusCode?: string } | null)?.code ?? (err as { statusCode?: string } | null)?.statusCode ?? 'unknown');
    }
  });
}

// ── 입력 검사 ────────────────────────────────────────────────

type CleanUnit = {
  category: WithdrawalCategory;
  model: string;
  assetId: string;
  serial: string;
  /** = condition 이 '정상'이 아님 */
  broken: boolean;
  /** 확인서 줄 기기면 늘 null(서버가 순번으로 붙임 — P13) */
  rentalRow: number | null;
  /** 사진으로 저절로 이은 기록(L18 — 표시만 저장, 서버 재확인은 그대로) */
  autoLinked: boolean;
  stockWant: boolean;
  /** ③ 재고 위치 — 서버가 checkStockLocation 으로 검사한 값(stockWant false 면 '') */
  stockLocation: string;
  /** (2026-12-01) 확인서 줄(draft.confirmIds 안) — 없으면 null */
  confirmLine: ConfirmLineRef | null;
  lineAck: boolean;
  condition: WithdrawalCondition;
  accessories: string[];
  note: string;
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
  /** (2026-12-01) 고른 확인서 id(고른 순서, 겹침 없음) */
  confirmIds: string[];
  missing: MissingUnit[];
  note: string;
  /** (2026-12-23) 업체가 달라도 맞아요 ☑(companyCheck.ts) */
  companyAck: boolean;
};

/** 화면이 보내는 줄 열쇠 길이 상한(confirmLines lineKey 는 20자 안쪽) */
const LINE_KEY_MAX = 40;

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

  // (2026-12-01) 확인서 칸 — 옛 화면은 안 보냄(= 확인서 없는 보고)
  let confirmIds: string[] = [];
  if (d.confirmIds !== undefined && d.confirmIds !== null) {
    if (!Array.isArray(d.confirmIds) || !d.confirmIds.every(isConfirmId)) errors.push('고른 확인서 번호가 이상해요 — 화면을 새로 고쳐 주세요.');
    else {
      confirmIds = [...new Set(d.confirmIds as string[])];
      if (confirmIds.length > WITHDRAWAL_CONFIRM_MAX) errors.push(`확인서는 한 보고에 ${WITHDRAWAL_CONFIRM_MAX}장까지예요.`);
    }
  }
  const confirmSet = new Set(confirmIds);
  const note = typeof d.note === 'string' ? d.note.trim() : '';
  if (d.note !== undefined && d.note !== null && typeof d.note !== 'string') errors.push('특이사항이 이상해요 — 화면을 새로 고쳐 주세요.');
  if (note.length > WITHDRAWAL_NOTE_MAX) errors.push(`특이사항은 ${WITHDRAWAL_NOTE_MAX}자까지예요.`);
  const missing: MissingUnit[] = [];
  if (d.missing !== undefined && d.missing !== null) {
    let shapeBad = !Array.isArray(d.missing) || d.missing.length > 500;
    let textLong = false;
    if (!shapeBad) {
      for (const raw of d.missing as unknown[]) {
        const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        const text = typeof m.text === 'string' ? m.text.trim() : m.text === undefined ? '' : null;
        if (
          typeof m.confirmId !== 'string' ||
          !confirmSet.has(m.confirmId) ||
          typeof m.lineKey !== 'string' ||
          !m.lineKey ||
          m.lineKey.length > LINE_KEY_MAX ||
          !isMissingReason(m.reason) ||
          text === null
        ) {
          shapeBad = true;
          break;
        }
        if (text.length > WITHDRAWAL_MISSING_TEXT_MAX) textLong = true;
        missing.push({ confirmId: m.confirmId, lineKey: m.lineKey, reason: m.reason, text });
      }
    }
    if (shapeBad) errors.push('안 들어온 기기 목록이 이상해요 — 확인서를 다시 불러 주세요.');
    if (textLong) errors.push(`안 들어온 이유 글은 ${WITHDRAWAL_MISSING_TEXT_MAX}자까지예요.`);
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
    if (!category) msgs.push('품목(데스크탑·노트북·모니터·빔프로젝트·기타주변기기)을 골라 주세요');
    const model = t(u.model, 'model');
    const assetId = normalizeAssetId(t(u.assetId, 'assetId'));
    const serial = t(u.serial, 'serial');
    if (!assetId && !serial) msgs.push('자산번호나 S/N 을 적어 주세요');

    // 확인서 줄(고른 확인서 안이어야 함)
    let confirmLine: ConfirmLineRef | null = null;
    if (u.confirmLine !== undefined && u.confirmLine !== null) {
      const cl = (typeof u.confirmLine === 'object' ? u.confirmLine : {}) as Record<string, unknown>;
      if (
        typeof cl.confirmId === 'string' &&
        confirmSet.has(cl.confirmId) &&
        typeof cl.lineKey === 'string' &&
        cl.lineKey &&
        cl.lineKey.length <= LINE_KEY_MAX
      ) {
        confirmLine = { confirmId: cl.confirmId, lineKey: cl.lineKey };
      } else msgs.push('고른 확인서 줄이 이상해요 — 확인서를 다시 불러 주세요');
    }

    // 상태(없으면 옛 화면 — broken 으로)·부속품(그 품목 목록 안만)·메모
    let condition: WithdrawalCondition = u.broken === true ? '고장' : '정상';
    if (u.condition !== undefined && u.condition !== null) {
      if (isWithdrawalCondition(u.condition)) condition = u.condition;
      else msgs.push('상태(정상·고장·파손)를 골라 주세요');
    }
    let accessories: string[] = [];
    if (u.accessories !== undefined && u.accessories !== null) {
      const allowed = accessoriesFor(category ?? '');
      const list = Array.isArray(u.accessories) ? u.accessories : null;
      if (!list || list.some((a) => typeof a !== 'string' || !allowed.includes(a))) msgs.push('부속품 목록이 이상해요 — 다시 골라 주세요');
      else accessories = allowed.filter((a) => list.includes(a));
    }
    const unitNote = typeof u.note === 'string' ? u.note.trim() : '';
    if (unitNote.length > WITHDRAWAL_UNIT_NOTE_MAX) msgs.push(`메모는 ${WITHDRAWAL_UNIT_NOTE_MAX}자까지예요`);

    // ③ 재고 위치(사용자 답) — 화면 값을 그대로 쓰지 않고 서버가 검사한 값만. 품목이 이상하면 위 문구로 충분(검사 안 함)
    const stockWant = u.stockWant !== false;
    let stockLocation = '';
    if (category) {
      const loc = checkStockLocation(category, condition, u.stockLocation, stockWant);
      if (loc.ok) stockLocation = loc.location;
      else msgs.push(loc.error);
    }

    // 근거(P12) — 확인서 줄 / 임대리스트 기록 / 어디에도 없음 체크
    const rr = u.rentalRow;
    let rentalRow = typeof rr === 'number' && Number.isSafeInteger(rr) && rr > 0 ? rr : null;
    const evidence = unitEvidence({ confirmLine, rentalRow, notInList: u.notInList === true });
    if (evidence === 'confirm') rentalRow = null;
    else if (rr !== null && rr !== undefined && rentalRow === null) msgs.push('고른 임대리스트 기록 번호가 이상해요');
    else if (evidence === null) {
      msgs.push(
        confirmIds.length
          ? "확인서 줄을 고르거나, 임대리스트 기록을 고르거나, '어디에도 없는 기기예요'를 체크해 주세요"
          : "임대리스트 기록을 고르거나 '임대리스트에 없는 기기예요'를 체크해 주세요",
      );
    }
    if (msgs.length) badUnits.push({ index, message: `${index + 1}번 기기: ${msgs.join(' · ')}` });
    return {
      category: (category ?? '노트북') as WithdrawalCategory,
      model,
      assetId,
      serial,
      broken: condition !== '정상',
      rentalRow,
      autoLinked: u.autoLinked === true && rentalRow !== null,
      stockWant,
      stockLocation,
      confirmLine,
      lineAck: u.lineAck === true,
      condition,
      accessories,
      note: unitNote,
    };
  });
  for (const dup of duplicateUnitProblems(units)) badUnits.push({ index: dup.index, message: `${dup.index + 1}번 기기: ${dup.message}` });
  if (badUnits.length) {
    badUnits.sort((a, b) => a.index - b.index);
    return { ok: false, error: badUnits.map((b) => b.message).join('\n'), badUnits };
  }
  return { ok: true, value: { reportDate, ...head, units, photoPaths, confirmIds, missing, note, companyAck: d.companyAck === true } };
}

/** 저장소 폴더를 서버가 다시 읽음 — 사진·확인서 그림 한 번에(§6-3 — 목록 1번) */
async function readFolder(id: string): Promise<{ ok: true; folder: WithdrawalFolderListing } | { ok: false; error: string }> {
  try {
    return { ok: true, folder: await listWithdrawalFolder(id) };
  } catch (err) {
    console.warn('[withdrawal] 보내기 — 사진 목록 읽기 실패', (err as { code?: string; statusCode?: string } | null)?.code ?? (err as { statusCode?: string } | null)?.statusCode ?? 'unknown');
    return { ok: false, error: '사진 목록을 못 읽어서 보내지 않았어요 — 잠시 뒤 다시 눌러 주세요.' };
  }
}

/** 서버가 다시 읽은 폴더 목록 안의 사진만(§5-3 2번) — 확인서 그림(cf-)은 listed 에 없음(사진 수에 안 듦) */
function serverPhotos(listed: WithdrawalPhoto[], wanted: string[] | null): { ok: true; photos: WithdrawalPhoto[] } | { ok: false; error: string } {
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
  not_selectable: '고른 기록의 품목이 반출 대상(데스크탑·노트북·모니터·빔프로젝트·기타주변기기)이 아니에요 — 다른 기록을 고르거나 "임대리스트에 없는 기기예요"를 체크해 주세요.',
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

/** 보낼 때 확인서로 정한 것(확인서를 고른 보고만) */
type ConfirmContext = {
  /** 서버가 방금 다시 읽은 확인서(고른 순서) */
  confirms: ReturnConfirmView[];
  /** 기기마다 지금 줄(확인서 밖 기기는 null) */
  lineCheck: UnitLineCheck;
  /** 기기마다 지금 줄 열쇠(상태·글 계산용) */
  unitRefs: { confirmLine: ConfirmLineRef | null }[];
  /** 저장할 안 들어옴 — 지금 열쇠, 상태가 '안 들어옴'인 줄만(들어옴·잠김 줄에 붙은 이유는 버림) */
  missing: MissingUnit[];
  /** 이미 저장된 보고에 들어온 줄(시험 포함) */
  earlier: ConfirmEarlierLine[];
  /** 저장은 하되 알릴 것(P19 — 이미 보낸 보고에 든 줄을 또 들어옴) */
  warnings: string[];
};

const confirmFail = (fail: WithdrawalSubmitFail): { ok: false; fail: WithdrawalSubmitFail } => ({ ok: false, fail });

/**
 * 보내기 — 확인서 다시 확인(설계 2026-12-01 P19·§6-2 3·4번). 순서:
 * ① 확인서 다시 읽기(우리 DB ① — readReturnConfirmsByIds) → 없음·IT 줄 0 = gone, 영업에서 지움 = deleted → 거절(그 확인서 빼라고)
 * ② checkUnitLines(기기 ↔ 줄, 지문으로) → 줄을 못 찾음 = needRecheck confirm_changed / resolveMissing → 못 찾은 이유 = confirmProblems changed → 거절
 * ③ 이미 저장된 보고(earlierReportsByConfirm — 블록 C 전이면 "SQL 블록 C 먼저")
 * ④ 다른데 ☑ 확인 없음·같은 줄 두 기기·대상 아닌 줄(badUnits) + 남은 줄 이유 없음(remainingLineProblems → missingLines) → 거절
 * ⑤ 저장할 안 들어옴 + 겹침 경고
 * 확인서를 안 고른 보고는 아무것도 안 읽음(ctx null).
 */
async function checkConfirms(d: CleanDraft): Promise<{ ok: true; ctx: ConfirmContext | null } | { ok: false; fail: WithdrawalSubmitFail }> {
  if (!d.confirmIds.length) return { ok: true, ctx: null };

  // ① 확인서 다시 읽기
  let read: Awaited<ReturnType<typeof readReturnConfirmsByIds>>;
  try {
    read = await readReturnConfirmsByIds(d.confirmIds);
  } catch {
    const message = '영업 확인서를 못 읽어서 보내지 않았어요 — 잠시 뒤 다시 눌러 주세요.';
    return confirmFail({
      ok: false,
      error: message,
      confirmProblems: d.confirmIds.map((confirmId) => ({ confirmId, reason: 'unreadable' as const, message })),
    });
  }
  const byId = new Map(read.confirms.map((c) => [c.id, c] as const));
  const problems: WithdrawalConfirmProblem[] = [];
  for (const confirmId of d.confirmIds) {
    const c = byId.get(confirmId);
    const name = c?.docNo || '고른 확인서';
    if (!c || !confirmPickable(c)) {
      problems.push({ confirmId, reason: 'gone', message: `${name}: 지금은 반출 보고에 쓸 수 없는 확인서예요(없어졌거나 반출 대상 기기가 없어요) — 빼고 다시 보내 주세요.` });
    } else if (c.salesDeleted) {
      problems.push({ confirmId, reason: 'deleted', message: `${name}: 영업에서 지운 확인서예요 — 빼고 보내 주세요(가져온 기기는 '확인서에 없는 기기'로).` });
    }
  }
  if (problems.length) return confirmFail({ ok: false, error: problems.map((p) => p.message).join('\n'), confirmProblems: problems });
  const confirms = d.confirmIds.map((cid) => byId.get(cid)!);

  // ② 기기 ↔ 줄(지문), 안 들어옴 열쇠
  const lineCheck = checkUnitLines(d.units, confirms);
  const { resolved, gone: missGone } = resolveMissing(d.missing, confirms);
  const needRecheck: WithdrawalConfirmRecheck[] = lineCheck.gone.map((g) => ({
    index: g.index,
    reason: 'confirm_changed',
    confirmLine: g.ref,
    message: `${g.index + 1}번 기기: 고른 확인서 줄이 바뀌었어요(영업이 확인서를 고쳤어요) — 확인서를 다시 불러 이 기기를 다시 맞춰 주세요.`,
  }));
  const goneByConfirm = new Map<string, string[]>();
  for (const m of missGone) goneByConfirm.set(m.confirmId, [...(goneByConfirm.get(m.confirmId) ?? []), m.lineKey]);
  const changed: WithdrawalConfirmProblem[] = [...goneByConfirm].map(([confirmId, lineKeys]) => ({
    confirmId,
    reason: 'changed',
    lineKeys,
    message: `${byId.get(confirmId)?.docNo || '고른 확인서'}: 확인서가 바뀌어 '안 들어옴'으로 고른 줄 ${lineKeys.length}개를 못 찾았어요 — 확인서를 다시 불러 주세요.`,
  }));
  if (needRecheck.length || changed.length) {
    return confirmFail({
      ok: false,
      error: [...needRecheck, ...changed].map((x) => x.message).join('\n'),
      ...(needRecheck.length ? { needRecheck } : {}),
      ...(changed.length ? { confirmProblems: changed } : {}),
    });
  }

  // ③ 이미 저장된 보고(잠금)
  let earlier: Awaited<ReturnType<typeof earlierReportsByConfirm>>;
  try {
    earlier = await earlierReportsByConfirm(d.confirmIds);
  } catch {
    return confirmFail({ ok: false, error: '이미 보낸 반출 보고를 못 읽어서 보내지 않았어요(이미 들어온 기기를 못 셈) — 잠시 뒤 다시 눌러 주세요.' });
  }
  if (earlier.columnsMissing) return confirmFail({ ok: false, confirmColumnsMissing: true, error: MSG_BLOCK_C });

  // ④ 입력 잘못 + 남은 줄 이유
  const unitRefs = d.units.map((_, i) => ({ confirmLine: lineCheck.lines[i]?.ref ?? null }));
  const missingLines = remainingLineProblems(confirms, unitRefs, resolved, earlier.lines);
  if (lineCheck.bad.length || missingLines.length) {
    const msgs = lineCheck.bad.map((b) => b.message);
    if (missingLines.length) msgs.push(`안 들어온 기기 ${missingLines.length}대의 이유를 골라 주세요(예: '남은 것 전부: 다음에 회수').`);
    return confirmFail({
      ok: false,
      error: msgs.join('\n'),
      ...(lineCheck.bad.length ? { badUnits: lineCheck.bad } : {}),
      ...(missingLines.length ? { missingLines } : {}),
    });
  }

  // ⑤ 저장할 안 들어옴 + 겹침 경고
  const missing: MissingUnit[] = [];
  const warnings: string[] = [];
  for (const c of confirms) {
    for (const v of confirmLineStatuses(c, unitRefs, resolved, earlier.lines)) {
      if (v.status.state === 'missing') missing.push({ confirmId: c.id, lineKey: v.line.lineKey, reason: v.status.reason, text: v.status.text });
      else if (v.status.state === 'in' && v.status.earlier) {
        warnings.push(
          `${c.docNo || '확인서'} ${lineLabel(v.line)}: 이미 ${v.status.earlier.reportDate} 반출 보고에 들어온 기기예요 — 두 번 보고된 건 아닌지 확인해 주세요.`,
        );
      }
    }
  }
  return { ok: true, ctx: { confirms, lineCheck, unitRefs, missing, earlier: earlier.lines, warnings } };
}

/**
 * (2026-12-02 V11·C1) 보내기의 draft.replacesId 검사 — 빈 값이면 대신 쓰기 아님(null).
 * uuid 꼴 → 옛 보고 다시 읽기 → 있음 · 블록 D 칸 있음 · 시험 아님 · 취소됨 · 대신 쓴 보고(취소 안 된 것, 이 보고 아님) 없음 → 아니면 거절(아무것도 안 씀).
 * 정정 줄 값은 옛 줄에서만(correctionOf — 날짜 isValidYmd·업체·units.length). 두 화면이 동시에 대신 보고를 보내는 경쟁은 안 막음(V11 — 드묾, 둘째를 취소).
 */
async function checkReplaces(
  raw: unknown,
  rid: string,
): Promise<{ ok: true; replaces: { id: string; message: WithdrawalMessageReplaces } | null } | { ok: false; fail: WithdrawalSubmitFail }> {
  if (raw === undefined || raw === null || raw === '') return { ok: true, replaces: null };
  const reject = (error: string) => ({ ok: false as const, fail: { ok: false as const, replacesRejected: true as const, error } });
  const oldId = parseWithdrawalId(raw);
  if (!oldId || oldId === rid) return reject('대신할 보고 번호가 이상해요 — 취소한 보고의 상세에서 ✍ 같은 사진으로 다시 쓰기를 다시 눌러 주세요.');
  const old = await readWithdrawalReport(oldId);
  if (!old) return reject('대신할(취소한) 보고를 찾지 못했어요 — 화면을 새로 고쳐 주세요.');
  if (old.voidColumnsMissing) return { ok: false, fail: { ok: false, voidColumnsMissing: true, error: MSG_BLOCK_D } };
  if (old.isTest || !old.voidedAt) {
    return reject('대신하려는 보고가 취소돼 있지 않아요 — 옛 보고를 먼저 🚫 취소한 뒤 보내 주세요(이 보고는 아직 안 보냈어요).');
  }
  if (old.replacement && old.replacement.id !== rid) {
    return reject(
      `그 보고를 대신한 보고가 이미 있어요(${old.replacement.reportDate} ${old.replacement.company || '업체 없음'}) — 같은 보고를 두 번 대신하지 않아요. 이 보고는 안 보냈어요.`,
    );
  }
  return {
    ok: true,
    replaces: { id: oldId, message: correctionOf({ reportDate: old.reportDate, company: old.company, unitCount: old.units.length }) },
  };
}

// ── 액션 ─────────────────────────────────────────────────────

/**
 * 보내기 — 서버 한 곳(§5-3, 2026-12-01 §6-2): 입력 검사 → 사진(저장소 다시 읽기) →
 * (확인서를 고른 보고만) 확인서 다시 읽기·줄 다시 맞추기·이미 보낸 보고·남은 줄 이유(checkConfirms) →
 * 매칭 다시 확인(사람이 고른 기록 — works → 사본) + 확인서 줄 기기는 순번으로 기록 붙이기(P13, 못 읽어도 막지 않음) → 글(서버) →
 * 보고 INSERT 한 줄(시험 여부 = 카톡 스위치, 서버가 정함 · 확인서·특이사항이 없으면 옛 칸만) → 시험이 아니면 카톡(deliverWithdrawalKakao 한 길).
 * 같은 id 로 이미 저장돼 있으면 아무것도 안 쓰고 alreadySaved(카톡은 W9 로 한 번 — 안 간 보고는 🔁 다시 보내기로).
 * 화면이 보낸 isTest 같은 칸은 읽지 않음.
 */
export async function submitWithdrawalReport(id: string, draft: WithdrawalDraft): Promise<WithdrawalSubmitOk | WithdrawalSubmitFail> {
  await requireUser();
  const requestStartMs = Date.now();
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

    // 1-2) (2026-12-02 V11·C1) 대신 쓰기 — 옛 보고를 서버가 다시 읽어 확인(화면 값은 id 하나만 믿음). 아니면 아무것도 안 쓰고 거절
    const rep = await checkReplaces((draft as { replacesId?: unknown } | null)?.replacesId, rid);
    if (!rep.ok) return rep.fail;
    const replaces = rep.replaces;

    // 2) 사진 — 저장소를 서버가 다시 읽어 그 안의 경로만(확인서 그림 cf- 도 같은 목록 한 번에)
    const fr = await readFolder(rid);
    if (!fr.ok) return { ok: false, error: fr.error };
    const ph = serverPhotos(fr.folder.photos, d.photoPaths);
    if (!ph.ok) return { ok: false, error: ph.error };

    // 3) (2026-12-01) 확인서 다시 확인 — 확인서를 고른 보고만(P19·§6-2 3·4번). 문제가 있으면 아무것도 안 쓰고 거절
    const cc = await checkConfirms(d);
    if (!cc.ok) return cc.fail;
    const ctx = cc.ctx;
    const confirmWarnings: string[] = ctx ? [...ctx.warnings] : [];
    const lineOf = (i: number) => ctx?.lineCheck.lines[i] ?? null;
    // 3-2) (2026-12-01 I11·I12) 확인서 그림 — 고른 확인서마다 가장 새 다 갖춘 batch. 없으면 막지 않고 알림(상세에서 붙이기)
    const cfImg = serverConfirmImages(fr.folder, ctx ? d.confirmIds : []);
    if (ctx) {
      for (const c of ctx.confirms) {
        if (!cfImg.byId.has(c.id)) confirmWarnings.push(`확인서 ${c.docNo || '(번호 없음)'} 그림 없이 저장했어요 — 상세에서 붙일 수 있어요.`);
      }
    }

    // 4) 매칭 다시 확인 — 사람이 고른 기록(확인서 줄 기기 빼고)은 기록 번호로 works 한 번(못 읽으면 사본), 둘 다 못 읽으면 거절
    const ids = d.units.map((u, i) => (lineOf(i) ? null : u.rentalRow)).filter((n): n is number => n !== null);
    let lookup: Awaited<ReturnType<typeof readRentalRecordsByIds>>;
    try {
      lookup = await readRentalRecordsByIds(ids);
    } catch {
      return { ok: false, error: '임대리스트를 못 읽어서 보내지 않았어요(works·사본 둘 다 실패) — 잠시 뒤 다시 눌러 주세요.' };
    }
    // 4-2) 확인서 줄 기기는 순번으로 기록을 붙임(P13) — 못 읽어도 막지 않음(confirm_only/error, 확인서가 근거)
    const seqs = d.units.flatMap((_, i) => {
      const l = lineOf(i);
      return l && l.line.seq ? [l.line.seq] : [];
    });
    let seqRead: Awaited<ReturnType<typeof readRentalRecordsBySeq>> | null = null;
    let seqFailed = false;
    if (seqs.length) {
      try {
        seqRead = await readRentalRecordsBySeq(seqs);
      } catch {
        seqFailed = true;
        confirmWarnings.push('확인서 순번으로 임대리스트 기록을 못 읽었어요(works·사본 둘 다) — 확인서 기준으로 저장했어요(상세에 "임대리스트 기록 없이").');
      }
    }

    const checkedAt = new Date().toISOString();
    const needRecheck: WithdrawalRecheck[] = [];
    const keys = newUnitKeys(d.units.length);
    let differCount = 0;
    const units: WithdrawalUnit[] = d.units.map((u, index): WithdrawalUnit => {
      const base = {
        key: keys[index],
        category: u.category,
        model: u.model,
        assetId: u.assetId,
        serial: u.serial,
        broken: u.broken,
        stock: u.stockWant ? { want: true, ...(u.stockLocation ? { location: u.stockLocation } : {}) } : { want: false },
        condition: u.condition,
        accessories: u.accessories,
        note: u.note,
      };
      const cl = lineOf(index);
      if (cl) {
        // 확인서 줄 기기 — 줄(지금 열쇠)·☑ 확인(다를 때만)·순번 기록
        const onLine = { ...base, confirmLine: cl.ref, ...(cl.diff.length && u.lineAck ? { lineAck: true } : {}) };
        if (seqFailed) return { ...onLine, match: { state: 'confirm_only', reason: 'error', checkedAt } };
        const recs = seqRead && cl.line.seq ? (seqRead.bySeq.get(seqKey(cl.line.seq)) ?? []) : [];
        const pick = seqRead ? pickSeqRecord(recs, cl.line.kind, { assetId: u.assetId, serial: u.serial, category: u.category }) : null;
        if (!pick || !seqRead) return { ...onLine, match: { state: 'confirm_only', reason: 'none', checkedAt } };
        if (pick.differs.length) differCount += 1;
        return {
          ...onLine,
          match: {
            state: 'matched',
            source: seqRead.source,
            checkedAt,
            via: 'confirm_seq',
            ...(pick.differs.length ? { differs: pick.differs } : {}),
            ...recordOnly(pick.record),
          },
        };
      }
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
        ? { ...base, match: { state: 'matched', source: lookup.source, checkedAt, via: u.autoLinked ? 'photo_auto' : 'direct', ...snap } }
        : { ...base, match: { state: 'not_in_list', checkedAt } };
    });
    if (needRecheck.length) {
      return {
        ok: false,
        error: '임대리스트 기록과 맞지 않는 기기가 있어서 보내지 않았어요 — 표시된 기기를 다시 찾아 골라 주세요.',
        needRecheck,
      };
    }
    // 4-3) (2026-12-23) 위 칸 업체명 ↔ 다시 읽은 확인서 업체·확인서 밖 기기의 임대 기록 거래처(companyCheck.ts). 다른데 ☑ 없으면 아무것도 안 쓰고 거절
    const others = storedCompanyOthers({ company: d.company, companyFull: d.companyFull, confirms: ctx ? ctx.confirms : [], units });
    if (others.length && !d.companyAck) {
      return {
        ok: false,
        error: `${companyMismatchText(d.company, others)} — 업체명을 고치거나, 같은 업체가 맞으면 '업체가 달라도 맞아요'를 체크해 주세요(화면이 예전 것이면 새로 고친 뒤). 아무것도 안 보냈어요.`,
      };
    }
    if (differCount) {
      confirmWarnings.push(`${differCount}대는 확인서 순번의 임대리스트 기록과 자산번호·S/N 이 달라요 — 상세에서 확인해 주세요(저장은 됐어요).`);
    }

    // 5) 카톡 글(서버가 만듦) — 확인서가 있으면 확인서·안 들어옴 줄(P23), 특이사항
    const parts = ctx ? messageConfirmParts(ctx.confirms, ctx.unitRefs, ctx.missing, ctx.earlier) : null;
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
        condition: u.condition,
        onConfirm: Boolean(u.confirmLine),
      })),
      photoCount: ph.photos.length,
      albumUrl: `${await siteOrigin()}/album?id=${rid}`,
      ...(parts ? { confirms: parts.confirms, missing: parts.missing } : {}),
      note: d.note,
      // 그림 장 수 = 서버가 저장소에서 다시 센 값(0 이면 예전 글 그대로 — I21)
      ...(cfImg.pages > 0 ? { confirmImageCount: cfImg.pages } : {}),
      // (V12·C1) 정정 줄 — 옛 보고 줄에서 읽은 값만(없으면 예전 글 그대로)
      ...(replaces ? { replaces: replaces.message } : {}),
    });

    // 6) 시험 여부는 서버(카톡 스위치) — INSERT 한 줄. 확인서·특이사항이 없으면 옛 칸만(블록 C 전 DB 에서도 됨)
    const isTest = !WITHDRAWAL_KAKAO_ENABLED;
    const baseRow: WithdrawalInsertRow = {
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
      // (V11) 대신 쓴 보고만 — 블록 D 칸(옛 보고 확인이 블록 D 를 이미 확인함)
      ...(replaces ? { replaces_id: replaces.id } : {}),
    };
    const row: WithdrawalInsertRow =
      ctx || d.note
        ? {
            ...baseRow,
            confirm_ids: d.confirmIds,
            confirms: ctx
              ? ctx.confirms.map((c): ReturnConfirm => {
                  const snap = confirmSnapshot(c);
                  const image = cfImg.byId.get(c.id);
                  return image ? { ...snap, image } : snap;
                })
              : [],
            missing_units: ctx ? ctx.missing : [],
            note: d.note,
          }
        : baseRow;
    let ins: Awaited<ReturnType<typeof insertWithdrawalReport>>;
    try {
      ins = await insertWithdrawalReport(row);
    } catch (err) {
      // 블록 C 전인데 확인서 없이 특이사항만 적음 → 옛 칸으로 다시(특이사항은 카톡 글에 들어 있음). 확인서가 있으면 아래 failFrom → "SQL 블록 C 먼저"
      if (ctx || row === baseRow || !isConfirmColumnsMissingError(err)) throw err;
      ins = await insertWithdrawalReport(baseRow);
      confirmWarnings.push('특이사항은 카톡 글에만 남았어요 — 표에 특이사항 칸이 아직 없어요(SQL 블록 C 먼저).');
    }
    const warning = lookup.warning ?? seqRead?.warning;
    if (!ins.inserted) {
      // 두 번 누름(그 사이 다른 요청이 먼저 저장) — 그 줄 그대로
      const saved = await readWithdrawalReport(rid);
      if (!saved) return { ok: false, error: '이미 저장됐다는데 보고를 못 찾았어요 — 화면을 새로 고쳐 주세요.' };
      const msg = kakaoStateMessage(saved);
      return { ok: true, saved: true, alreadySaved: true, kakao: saved.kakao, ...(msg ? { kakaoMessage: msg } : {}), message: saved.message, stockPending: 0, report: saved };
    }
    // (I11) 저장됨 — 보고에 안 쓰는 확인서 그림 파일은 응답 뒤 최선노력으로 지움(시험 보고도)
    scheduleConfirmImageCleanup(rid, cfImg.unused);

    // 7) 시험이 아니면 카톡(한 길) → ③ 재고(응답 뒤 after() — 카톡 결과와 상관없이, 시험 보고·스위치 끔이면 안 함)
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
        ...(confirmWarnings.length ? { confirmWarnings } : {}),
        report: ins.report,
      };
    }
    const delivery = await deliver(rid);
    const delivered = await afterDelivery(rid, ins.report, delivery);
    const stockPending = scheduleStock(ins.report, requestStartMs);
    return {
      ok: true,
      saved: true,
      alreadySaved: false,
      kakao: delivered.kakao,
      ...(delivered.kakaoMessage ? { kakaoMessage: delivered.kakaoMessage } : {}),
      message: delivered.report.message,
      stockPending,
      ...(warning ? { warning } : {}),
      ...(confirmWarnings.length ? { confirmWarnings } : {}),
      report: delivered.report,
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
  await requireUser();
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
    const delivered = await afterDelivery(rid, cur, delivery);
    return {
      ok: true,
      kakao: delivered.kakao,
      ...(delivered.kakaoMessage ? { kakaoMessage: delivered.kakaoMessage } : {}),
      report: delivered.report,
    };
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
  await requireUser();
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
  await requireUser();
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
): Promise<
  | { ok: true; items: WithdrawalListItem[]; unreturned: WithdrawalUnreturnedLine[]; confirmColumnsMissing?: true; voidColumnsMissing?: true }
  | WithdrawalFail
> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  try {
    // 블록 C 전이면 옛 칸으로 읽고 confirmColumnsMissing(화면 "SQL 블록 C 먼저" 띠 — 목록 칸 '확인서'는 비어 보임)
    // (2026-12-02) 블록 D 전이면 voidColumnsMissing(전부 살아 있는 보고로 — 취소 칩 0)
    const r = await readWithdrawalList(opts);
    return {
      ok: true,
      items: r.items,
      unreturned: r.unreturned,
      ...(r.confirmColumnsMissing ? { confirmColumnsMissing: true as const } : {}),
      ...(r.voidColumnsMissing ? { voidColumnsMissing: true as const } : {}),
    };
  } catch (err) {
    return failFrom(err, '반출 보고 목록을 못 읽었어요.');
  }
}

/**
 * 보고 지우기 — 카톡으로 안 보낸 보고(시험 보고 포함)만, 사진 폴더도 같이(W15 — 현장 사진 + 확인서 그림 cf-, I23). 보낸 보고는 거절(카톡 사진 링크가 깨지지 않게).
 */
export async function deleteWithdrawalReport(
  id: string,
): Promise<{ ok: true; photosRemoved: number; confirmImagesRemoved?: number; warning?: string } | WithdrawalFail> {
  await requireUser();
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
    return {
      ok: true,
      photosRemoved: r.photosRemoved,
      confirmImagesRemoved: r.confirmImagesRemoved,
      ...(r.photoError ? { warning: r.photoError } : {}),
    };
  } catch (err) {
    return failFrom(err, '보고를 지우지 못했어요.');
  }
}

// ── 확인서 그림 나중에 붙이기(2026-12-01 I14 — 사용자 답 Q1 추천안) — 카톡·revalidatePath 안 부름 ──

/**
 * 📄 확인서 그림 붙이기 — 저장된 보고에서 그림 없는 확인서 하나에 그림을 **더하기만**(이미 붙은 그림은 바꾸지도 지우지도 않음).
 * 화면이 사진 라우트(kind 'confirm' — 저장된 보고 좁은 예외)로 장마다 올린 뒤 부름. 서버가 폴더를 다시 읽어 그 확인서의
 * 가장 새 다 갖춘 batch 를 사본 confirms[i].image 에 넣음 — confirms 칸만, DB 가 준 updated_at 문자열 그대로 조건부 update.
 * 그 사이 줄이 바뀌었으면(재고 결과·카톡 표시도 updated_at 을 바꿈) 한 번만 다시 읽어 같은 검사를 다시 하고, 그래도 바뀌면 "다시 읽어 주세요".
 * 카톡 글은 안 바뀜(이미 보낸 글), 앨범엔 바로 보임. 붙인 뒤 그 확인서의 옛 batch 파일은 응답 뒤 최선노력으로 지움. 시험 보고도 됨.
 */
export async function attachWithdrawalConfirmImage(
  id: string,
  confirmId: string,
): Promise<{ ok: true; report: WithdrawalReport } | WithdrawalFail> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  if (!isConfirmId(confirmId)) return { ok: false, error: '확인서 번호가 이상해요 — 화면을 새로 고쳐 주세요.' };
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const t = await readConfirmImageTarget(rid);
      if (!t.exists) return { ok: false, notFound: true, error: '보고를 찾지 못했어요 — 아직 보내기 전이면 그림은 보낼 때 같이 들어가요.' };
      if (t.columnsMissing) return { ok: false, confirmColumnsMissing: true, error: MSG_BLOCK_C };
      if (!t.confirmIds.includes(confirmId)) return { ok: false, error: '이 보고에 고른 확인서가 아니에요 — 화면을 새로 고쳐 주세요.' };
      if (t.imaged.includes(confirmId)) {
        return { ok: false, error: '이 확인서에는 이미 그림이 붙어 있어요(붙은 그림은 바꿀 수 없어요) — 화면을 새로 고쳐 주세요.' };
      }
      const idx = t.rawConfirms.findIndex((c) => !!c && typeof c === 'object' && (c as { id?: unknown }).id === confirmId);
      if (idx < 0) return { ok: false, error: '이 보고의 확인서 사본에 그 확인서가 없어 그림을 붙일 수 없어요.' };

      let folder: WithdrawalFolderListing;
      try {
        folder = await listWithdrawalFolder(rid);
      } catch (err) {
        console.warn('[withdrawal] 붙이기 — 확인서 그림 목록 읽기 실패', (err as { code?: string; statusCode?: string } | null)?.code ?? (err as { statusCode?: string } | null)?.statusCode ?? 'unknown');
        return { ok: false, error: '올린 확인서 그림 목록을 못 읽었어요 — 잠시 뒤 다시 눌러 주세요.' };
      }
      const [batch] = pickCompleteBatches(folder.confirmNames, [confirmId]);
      if (!batch) return { ok: false, error: '다 올라간 확인서 그림이 없어요 — 🔄 다시 만들어 주세요.' };
      const image = storedImageOf(batch, folder.confirmFiles);
      const next = t.rawConfirms.map((c, i) => (i === idx ? { ...(c as Record<string, unknown>), image } : c));
      if (!(await updateWithdrawalConfirms(rid, next, t.updatedAt))) continue; // 그 사이 바뀜 — 한 번만 다시 읽어 다시 검사

      // 붙인 batch 말고 그 확인서의 다른 cf- (옛 batch·덜 올라간 것)는 응답 뒤 최선노력으로 지움
      const keep = new Set(batch.names);
      scheduleConfirmImageCleanup(
        rid,
        pickConfirmFilesOf(folder.confirmNames, confirmId).filter((n) => !keep.has(n)),
      );
      const report = await readWithdrawalReport(rid);
      if (!report) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
      return { ok: true, report };
    }
    return { ok: false, error: '그 사이 보고가 바뀌었어요 — 화면을 다시 읽어 주세요(올린 그림은 남아 있어요 — 다시 붙이면 돼요).' };
  } catch (err) {
    return failFrom(err, '확인서 그림을 붙이지 못했어요 — 잠시 뒤 다시 눌러 주세요.');
  }
}

// ── 보낸 뒤 사진 더 올리기 + 사진 추가 알림(2026-12-24 — docs/tasks/2026-12-24-withdrawal-add-photos-after-send.md §6 ①) ──
// photos·edits 두 칸만 **더하기**(폴더 목록으로 통째 교체 금지 — 사람이 일부러 뺀 사진이 되살아남, §7-3).
// 카톡 원글(message)·sent_at·kakao_error 는 안 건드림 · revalidatePath 안 부름(상세 재고 폴링·확인서 읽기가 같이 돎).

/** 기록(edits)·알림에 남길 이름 = 로그인 이름(20자 — 취소 쪽과 같은 상한). 없으면 '' */
function loginEditorName(user: { name?: string } | null): string {
  return String(user?.name ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, VOID_BY_MAX);
}

/** 보낸 보고의 사진 추가 결과 */
export type WithdrawalPhotoAddOk = {
  ok: true;
  report: WithdrawalReport;
  /** 이번에 보고에 들어간 사진 수(0 = 이미 다 들어 있었음) */
  added: number;
};

/**
 * 📷 사진 더 올리기 — 저장소에 올려 둔 사진 경로를 저장된 보고 사본(photos)에 **더하기만**.
 * 서버가 ⓐ 경로를 다시 검사(isWithdrawalPhotoPath — cf-·남의 폴더가 못 들어감) ⓑ 저장소 폴더를 다시 읽어 **정말 있는 파일만**
 * ⓒ 이미 든 경로는 건너뜀 ⓓ 40장을 넘으면 **자르지 않고 거절**. 넣은 사진에는 addedAt(보낸 뒤 더 넣음)을 찍음.
 * 취소된 보고·아직 안 보낸 보고는 거절. 카톡은 안 보냄(사람이 `📨 카톡에 알리기` 를 따로 누름 — §3-5).
 */
export async function attachWithdrawalPhotos(id: string, paths: string[]): Promise<WithdrawalPhotoAddOk | WithdrawalFail> {
  const user = await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  const wanted = [...new Set(Array.isArray(paths) ? paths : [])];
  if (!wanted.length) return { ok: false, error: '넣을 사진이 없어요 — 사진을 먼저 올려 주세요.' };
  if (wanted.length > WITHDRAWAL_PHOTO_MAX_COUNT) return { ok: false, error: `한 번에 ${WITHDRAWAL_PHOTO_MAX_COUNT}장까지 넣을 수 있어요.` };
  if (!wanted.every((p) => isWithdrawalPhotoPath(rid, p))) return { ok: false, error: '이 보고의 사진이 아닌 경로가 있어요 — 화면을 새로 고쳐 주세요.' };
  const by = loginEditorName(user);
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const t = await readPhotoAddTarget(rid);
      if (!t.exists) return { ok: false, notFound: true, error: '보고를 찾지 못했어요 — 화면을 새로 고쳐 주세요.' };
      if (t.voidedAt) return { ok: false, error: '취소한 보고에는 사진을 더 넣지 않아요 — 다시 쓴 보고에 넣어 주세요.' };
      if (!t.sentAt) return { ok: false, error: '아직 카톡으로 안 보낸 보고예요 — 쓰는 화면에서 사진을 올려 주세요.' };

      const fr = await readFolder(rid);
      if (!fr.ok) return { ok: false, error: fr.error };
      const inFolder = new Map(fr.folder.photos.map((p) => [p.path, p] as const));
      const already = new Set(t.photos.map((p) => p.path));
      const gone = wanted.filter((p) => !inFolder.has(p) && !already.has(p));
      if (gone.length) return { ok: false, error: `사진 ${gone.length}장이 저장소에 없어요 — 화면을 새로 고쳐 다시 올려 주세요.` };
      const fresh = wanted.filter((p) => !already.has(p));
      if (!fresh.length) {
        const report = await readWithdrawalReport(rid);
        if (!report) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
        return { ok: true, report, added: 0 };
      }
      if (t.photos.length + fresh.length > WITHDRAWAL_PHOTO_MAX_COUNT) {
        return {
          ok: false,
          error: `사진은 한 보고에 ${WITHDRAWAL_PHOTO_MAX_COUNT}장까지예요(지금 ${t.photos.length}장) — ${t.photos.length + fresh.length - WITHDRAWAL_PHOTO_MAX_COUNT}장을 빼 주세요.`,
        };
      }
      const addedAt = new Date().toISOString();
      const nextPhotos: WithdrawalPhoto[] = [
        ...t.photos,
        ...fresh.map((p) => {
          const f = inFolder.get(p)!;
          return { path: f.path, url: f.url, at: f.at, addedAt };
        }),
      ];
      if (!(await updateWithdrawalPhotos(rid, nextPhotos, withEdit(t.edits, by, PHOTO_ADD_EDIT_FIELD), t.updatedAt))) continue;
      const report = await readWithdrawalReport(rid);
      if (!report) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
      return { ok: true, report, added: fresh.length };
    }
    return { ok: false, error: '그 사이 보고가 바뀌었어요 — 화면을 새로 고쳐 다시 눌러 주세요(올린 사진은 저장소에 남아 있어요).' };
  } catch (err) {
    return failFrom(err, '사진을 보고에 넣지 못했어요 — 잠시 뒤 다시 눌러 주세요.');
  }
}

/** 사진 추가 알림 결과 — 원글 카톡 상태(report.kakao)와 **따로**(이 값은 사진 알림만) */
export type WithdrawalPhotoNoticeOk = {
  ok: true;
  report: WithdrawalReport;
  state: KakaoDelivery['kakao'];
  message?: string;
};

/**
 * 📨 카톡에 알리기 — 더 넣은 사진을 같은 방(`! IT 반출`)에 짧은 한 줄로. 보내는 길은 store 의 deliverWithdrawalPhotoNotice 하나.
 * retry = `🔁 다시 알리기`(모름으로 남은 묶음을 다시 — 두 번 갈 수 있음). 원글·sent_at 은 안 건드림.
 */
export async function notifyWithdrawalPhotos(id: string, opts: { retry?: boolean } = {}): Promise<WithdrawalPhotoNoticeOk | WithdrawalFail> {
  const user = await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  try {
    const albumUrl = `${await siteOrigin()}/album?id=${rid}`;
    let d: KakaoDelivery;
    try {
      d = await deliverWithdrawalPhotoNotice(rid, loginEditorName(user), albumUrl, { retry: opts?.retry === true });
    } catch (err) {
      if (isMissingTableError(err)) throw err;
      console.warn('[withdrawal] 사진 추가 알림 중단', (err as { code?: string } | null)?.code ?? 'unknown');
      d = { kakao: 'not_started', message: '보고를 못 읽어서 카톡을 보내지 않았어요 — 잠시 뒤 다시 눌러 주세요.' };
    }
    const report = await readWithdrawalReport(rid);
    if (!report) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    const msg = deliveryMessage(d);
    return { ok: true, report, state: d.kakao, ...(msg ? { message: msg } : {}) };
  } catch (err) {
    return failFrom(err, '사진 알림을 보내지 못했어요 — 잠시 뒤 다시 눌러 주세요.');
  }
}

/**
 * 사진 알림 [확인함] — 사람이 카톡방을 보고 "왔어요" 를 누름. **outbox 를 부르지 않음**(카톡이 새로 가는 길 없음).
 * expectedUpdatedAt = 화면이 본 report.updatedAt(DB 가 준 문자열 그대로).
 */
export async function confirmWithdrawalPhotoNoticeSent(
  id: string,
  expectedUpdatedAt: string,
): Promise<{ ok: true; report: WithdrawalReport } | WithdrawalFail> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  const seen = cleanUpdatedAt(expectedUpdatedAt);
  if (!seen) return { ok: false, error: '화면의 보고 시각이 이상해요 — 새로 고쳐 주세요.' };
  try {
    const r = await confirmWithdrawalPhotoNotice(rid, seen);
    if (r === 'not_found') return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    if (r === 'changed') return { ok: false, error: MSG_CHANGED };
    if (r === 'nothing') return { ok: false, error: '확인할 사진 알림이 없어요 — 화면을 새로 고쳐 주세요.' };
    const report = await readWithdrawalReport(rid);
    if (!report) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    return { ok: true, report };
  } catch (err) {
    return failFrom(err, '표시를 못 바꿨어요 — 잠시 뒤 다시 눌러 주세요.');
  }
}

// ── ③ IT재고 회수 입고(2026-12-01 go-live-stock S12~S16) — revalidatePath 안 부름(page 가 다시 그려지지 않게) ──

/** 상세 "📦 IT재고 반영" 상자 — 재고 4칸 + updated_at 만 작게(보낸 직후·🔁 직후 3초마다 90초 동안만 화면이 부름) */
export async function getWithdrawalStock(id: string): Promise<{ ok: true; stock: WithdrawalStockView } | WithdrawalFail> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, notFound: true, error: MSG_BAD_ID };
  try {
    const stock = await readWithdrawalStockView(rid);
    return stock ? { ok: true, stock } : { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
  } catch (err) {
    return failFrom(err, '재고 결과를 못 읽었어요.');
  }
}

/**
 * 🔁 재고 다시 넣기 — 아직 결과가 없거나 못 넣은(issue) 기기만(넣은 기기·재고 안 바꿈·입고 대장으로 넘긴 기기는 안 건드림). 카톡(outbox) 안 부름.
 * opts.locations = 기기 열쇠 → 위치(need_location 기기에 사람이 적은 위치 — 서버가 같은 규칙으로 검사해 units[].stock.location 에 조건부 update).
 * 차지(한 번에 한 실행)까지 여기서 하고 시트 일은 응답 뒤 after(). 스위치 끔·시험 보고는 거절. started=false 면 message 가 이유(넣는 중·넣을 기기 없음 등).
 */
export async function retryWithdrawalStock(
  id: string,
  opts?: { locations?: Record<string, string> },
): Promise<{ ok: true; started: boolean; message: string } | WithdrawalFail> {
  await requireUser();
  const requestStartMs = Date.now();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  if (!WITHDRAWAL_STOCK_ENABLED) return { ok: false, error: 'IT재고 반영이 아직 꺼져 있어요 — 켜진 뒤 다시 눌러 주세요.' };
  if (opts !== undefined && opts !== null && (typeof opts !== 'object' || Array.isArray(opts))) {
    return { ok: false, error: '요청 모양이 이상해요 — 화면을 새로 고쳐 주세요.' };
  }
  try {
    let src = await readWithdrawalStockSource(rid);
    if (!src) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    if (src.isTest) return { ok: false, error: '시험 보고는 IT재고에 넣지 않아요.' };
    // (2026-12-02 C8-c) 취소한 보고 — 재고 다시 넣기·위치 넣기 둘 다 여기서 거절(시트·DB 안 씀)
    if (src.voidedAt) return { ok: false, error: MSG_VOIDED_STOCK };
    if (stockRunInProgress(src)) return { ok: true, started: false, message: '지금 IT재고에 넣는 중이에요 — 잠시 뒤 결과를 봐 주세요.' };

    const locations = (opts as { locations?: unknown } | undefined)?.locations;
    if (locations !== undefined && locations !== null) {
      const saved = await saveStockLocations(src, locations);
      if (!saved.ok) return { ok: false, error: saved.error };
      if (saved.changed) {
        src = await readWithdrawalStockSource(rid);
        if (!src) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
        if (src.voidedAt) return { ok: false, error: MSG_VOIDED_STOCK };
      }
    }

    const s = await startWithdrawalStock(rid, { stopAtMs: stockStopAt(requestStartMs), retry: true, src });
    if (!s.started) {
      if (s.reason === 'busy' || s.reason === 'raced' || s.reason === 'none') return { ok: true, started: false, message: s.message };
      return { ok: false, ...(s.reason === 'missing' ? { notFound: true as const } : {}), error: s.message };
    }
    after(s.run);
    return { ok: true, started: true, message: `${s.count}대를 IT재고에 넣고 있어요 — 몇 초~1분 걸려요(카톡은 다시 안 가요).` };
  } catch (err) {
    return failFrom(err, '재고에 다시 넣지 못했어요 — 잠시 뒤 다시 눌러 주세요.');
  }
}

/**
 * 보내기 전 `📦 IT재고 미리 보기`(S16) — 누를 때만 IT재고 batchGet 1번, 쓰기 0. 위치는 서버가 같은 규칙으로 검사(화면 값 그대로 안 씀).
 * 스위치 끔이면 거절(시트 안 읽음). 안 눌러도 보내짐.
 */
export async function previewWithdrawalStock(
  units: {
    category: WithdrawalCategory;
    assetId: string;
    serial: string;
    condition?: WithdrawalCondition;
    stockWant?: boolean;
    stockLocation?: string;
  }[],
): Promise<{ ok: true; rows: WithdrawalStockPreviewRow[]; failedTabs: string[] } | WithdrawalFail> {
  await requireUser();
  if (!Array.isArray(units) || units.length === 0) return { ok: false, error: '기기를 한 대 이상 넣어 주세요.' };
  if (units.length > WITHDRAWAL_MAX_UNITS) return { ok: false, error: `기기는 한 보고에 ${WITHDRAWAL_MAX_UNITS}대까지예요.` };
  const clean: StockPreviewUnit[] = [];
  for (let i = 0; i < units.length; i++) {
    const u = (units[i] && typeof units[i] === 'object' ? units[i] : {}) as Record<string, unknown>;
    const label = `${i + 1}번 기기`;
    if (!isWithdrawalCategory(u.category)) return { ok: false, error: `${label}: 품목(데스크탑·노트북·모니터·빔프로젝트·기타주변기기)을 골라 주세요.` };
    const str = (v: unknown, max: number): string | null => {
      if (v === undefined || v === null) return '';
      if (typeof v !== 'string' || v.trim().length > max) return null;
      return v.trim();
    };
    const assetId = str(u.assetId, WITHDRAWAL_FIELD_MAX.assetId);
    const serial = str(u.serial, WITHDRAWAL_FIELD_MAX.serial);
    const stockLocation = typeof u.stockLocation === 'string' || u.stockLocation === undefined || u.stockLocation === null ? String(u.stockLocation ?? '') : null;
    if (assetId === null || serial === null || stockLocation === null) return { ok: false, error: `${label}: 자산번호·S/N·위치 칸이 이상해요 — 확인해 주세요.` };
    let condition: WithdrawalCondition = '정상';
    if (u.condition !== undefined && u.condition !== null) {
      if (!isWithdrawalCondition(u.condition)) return { ok: false, error: `${label}: 상태(정상·고장·파손)를 골라 주세요.` };
      condition = u.condition;
    }
    clean.push({ category: u.category, assetId: normalizeAssetId(assetId), serial, condition, stockWant: u.stockWant !== false, stockLocation });
  }
  try {
    const r = await previewStock(clean);
    return r.ok ? r : { ok: false, error: r.error };
  } catch (err) {
    console.warn('[withdrawal] 재고 미리 보기 실패', (err as { code?: string } | null)?.code ?? 'unknown');
    return { ok: false, error: 'IT재고 미리 보기를 못 했어요 — 잠시 뒤 다시 눌러 주세요(미리 보기는 안 봐도 보낼 수 있어요).' };
  }
}

/** IT재고에 없는 기기(재고 결과 not_found) → 입고 대장 렌탈입고예정 한 줄(S15 — 앱 표만, 시트 0). 두 번 눌러도 한 줄(already) */
export async function handoffWithdrawalToReceiving(
  id: string,
  unitKey: string,
): Promise<{ ok: true; receivingId: string; already: boolean } | WithdrawalFail> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  if (typeof unitKey !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(unitKey)) return { ok: false, error: '기기 열쇠가 이상해요 — 화면을 새로 고쳐 주세요.' };
  try {
    // (2026-12-02 C8-c) 취소한 보고는 입고 대장으로 안 넘김 — 입구에서 줄을 읽어 거절(입고 대장·보고 줄 안 씀)
    const src = await readWithdrawalStockSource(rid);
    if (!src) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    if (src.voidedAt) return { ok: false, error: '취소한 보고의 기기는 입고 대장으로 넘기지 않아요 — 다시 쓴 보고에서 넘겨 주세요.' };
    const r = await handoffStockToReceiving(rid, unitKey);
    if (r.ok) return r;
    return { ok: false, ...(r.notFound ? { notFound: true as const } : {}), error: r.error };
  } catch (err) {
    return failFrom(err, '입고 대장으로 넘기지 못했어요 — 잠시 뒤 다시 눌러 주세요.');
  }
}

/** 재고 위치 제안 목록(S3 — 재고 현황판 선반 코드 표 it_location_floor_map 의 code 만, 시트 안 읽음). 못 읽으면 [](제안일 뿐 — 글로 적을 수 있음) */
export async function listWithdrawalLocations(): Promise<string[]> {
  await requireUser();
  if (!isSupabaseConfigured()) return [];
  try {
    return await readZoneLocationNames();
  } catch (err) {
    console.warn('[withdrawal] 위치 목록 읽기 중단', (err as { code?: string } | null)?.code ?? 'unknown');
    return [];
  }
}

/**
 * 확인서 기기 줄의 IT재고 간단 사양(2026-12-02) — 번호 여러 개를 IT재고 5탭 batchGet **1번**(findAssetsInSheets)으로 찾음. 쓰기 0, revalidatePath 안 부름, 결과 보관 안 함.
 * specs 에는 찾은 번호만. 못 읽은 탭이 있으면 failedTabs — 못 찾은 번호는 "없음"이 아니라 "모름"(화면이 구분). 전부 못 읽으면 쉬운 말 실패.
 * 로그엔 code·개수만(자산번호 안 남김).
 */
export async function lookupWithdrawalSpecs(
  assetIds: string[],
): Promise<{ ok: true; specs: Record<string, SpecFound>; failedTabs: string[] } | WithdrawalFail> {
  await requireUser();
  if (!Array.isArray(assetIds)) return { ok: false, error: '자산번호 목록이 이상해요.' };
  const ids = cleanSpecIds(assetIds);
  if (ids.length === 0) return { ok: true, specs: {}, failedTabs: [] };
  if (!isInventorySheetConfigured()) return { ok: false, error: 'IT재고 시트 설정이 없어요(환경값) — 관리자에게 알려 주세요.' };
  try {
    const { found, failed } = await findAssetsInSheets(ids);
    if (failedEveryTab(failed)) {
      return {
        ok: false,
        error: failed.some(isQuotaFailure)
          ? 'IT재고 시트를 못 읽었어요(구글시트 읽기 한도) — 1분쯤 뒤 다시 읽어 주세요.'
          : 'IT재고 시트를 못 읽었어요 — 잠시 뒤 다시 읽어 주세요.',
      };
    }
    const specs: Record<string, SpecFound> = {};
    for (const [id, a] of found) specs[id] = { category: a.category, spec: simpleSpecOf(a), model: a.model };
    return { ok: true, specs, failedTabs: Array.from(new Set(failed.map((f) => f.tab))) };
  } catch (err) {
    console.warn('[withdrawal] 재고 사양 읽기 실패', (err as { code?: string; status?: number } | null)?.code ?? 'unknown', ids.length);
    return { ok: false, error: 'IT재고 시트를 못 읽었어요 — 잠시 뒤 다시 읽어 주세요.' };
  }
}

// ── 보낸 보고 취소·같은 사진으로 다시 쓰기(2026-12-02 — docs/tasks/2026-12-02-withdrawal-edit-sent.md V3~V15·C1~C8) ──
// 전부 카톡(outbox) 안 부름 · 시트 쓰기 없음 · revalidatePath 안 부름. 로그·응답엔 code 만(이유 글·이름은 표·화면에만).

/** 고친 기록 한 줄 더하기(V16 — 값 없음). 너무 길어지지 않게 뒤 200개만 */
function withEdit(edits: readonly WithdrawalEdit[], by: string, field: string): unknown[] {
  return [...edits, { at: new Date().toISOString(), by, fields: [field] }].slice(-200);
}

/** 화면이 본 updated_at(DB 가 준 문자열 그대로) */
function cleanUpdatedAt(v: unknown): string | null {
  return typeof v === 'string' && v && v.length <= 64 ? v : null;
}

/**
 * 🚫 이 보고 취소하기(V3·V4·V5) — 보낸(시험 아님) 보고만. 조건(서버가 확인): 보고 있음 · 블록 D 칸 있음 · 시험 아님 · 보냄(sent_at) ·
 * 아직 취소 안 됨 · 화면이 본 updated_at 과 같음 · 재고 넣는 중 아님 · 카톡 넣는 중 아님(2분) · 이유 칩·글·이름·업체명 확인(voidRules.checkVoidInput).
 * 쓰기 = 조건부 update 한 번(confirm_ids 비움 — 확인서 잠금·반출 끝이 바로 풀림, 사본은 남김) + edits '취소'. 카톡·시트·저장소 0.
 * 안 보낸·시험 보고는 거절(🗑 지우기를 쓰게).
 */
export async function voidWithdrawalReport(
  id: string,
  input: { chip: string; text?: string; by: string; confirm: string; expectedUpdatedAt: string },
): Promise<{ ok: true; report: WithdrawalReport } | WithdrawalFail> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  if (!input || typeof input !== 'object') return { ok: false, error: '취소 내용이 비어 있어요 — 화면을 새로 고쳐 주세요.' };
  const expectedUpdatedAt = cleanUpdatedAt(input.expectedUpdatedAt);
  if (!expectedUpdatedAt) return { ok: false, error: '화면의 보고 시각이 이상해요 — 새로 고쳐 주세요.' };
  try {
    const cur = await readWithdrawalReport(rid);
    if (!cur) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    if (cur.voidColumnsMissing) return { ok: false, voidColumnsMissing: true, error: MSG_BLOCK_D };
    if (cur.isTest) return { ok: false, error: '시험 보고는 취소 대신 🗑 이 보고 지우기를 써 주세요.' };
    if (!cur.sentAt) return { ok: false, error: '아직 카톡으로 안 보낸 보고는 취소 대신 🗑 이 보고 지우기를 써 주세요.' };
    if (cur.voidedAt) return { ok: false, error: '이미 취소된 보고예요 — 화면을 새로 고쳐 주세요.' };
    if (cur.updatedAt !== expectedUpdatedAt) return { ok: false, error: MSG_CHANGED };
    if (stockRunInProgress({ startedAt: cur.stockStartedAt, units: cur.units, applied: cur.stockApplied, issues: cur.stockIssues })) {
      return { ok: false, error: '지금 IT재고에 넣는 중이에요 — 끝난 뒤(1~2분) 다시 눌러 주세요.' };
    }
    if (withdrawalKakaoInFlight(cur)) return { ok: false, error: '지금 카톡을 보내는 중이에요 — 2분쯤 뒤 다시 눌러 주세요.' };

    const v = checkVoidInput({ company: cur.company, chip: input.chip, text: input.text, by: input.by, confirm: input.confirm });
    if (!v.ok) return { ok: false, error: v.error };

    const done = await voidWithdrawalReportRow(rid, {
      expectedUpdatedAt,
      by: v.by,
      reason: v.reason,
      edits: withEdit(cur.edits, v.by, VOID_EDIT_FIELD),
    });
    if (!done) return { ok: false, error: MSG_CHANGED };
    const report = await readWithdrawalReport(rid);
    if (!report) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    return { ok: true, report };
  } catch (err) {
    return failFrom(err, '보고를 취소하지 못했어요 — 잠시 뒤 다시 눌러 주세요.');
  }
}

/**
 * ↩ 취소 되돌리기(V7) — 취소된 보고만. 막는 것: 대신 쓴 보고(취소 안 된 것)가 있음 / 이 보고 기기가 들어간 확인서 줄을 그 사이
 * 다른 보낸(시험 아님) 보고가 가져감(earlierReportsByConfirm(사본 id, {excludeReportId}) — 줄 열쇠는 지문으로 비교) / updated_at 다름.
 * 쓰기 = voided_* 비움 + confirm_ids = 사본(confirms) id + edits '취소 되돌림'. by 는 선택(20자). 카톡·시트·저장소 0.
 */
export async function restoreWithdrawalReport(
  id: string,
  input: { expectedUpdatedAt: string; by?: string },
): Promise<{ ok: true; report: WithdrawalReport } | WithdrawalFail> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  if (!input || typeof input !== 'object') return { ok: false, error: '요청 모양이 이상해요 — 화면을 새로 고쳐 주세요.' };
  const expectedUpdatedAt = cleanUpdatedAt(input.expectedUpdatedAt);
  if (!expectedUpdatedAt) return { ok: false, error: '화면의 보고 시각이 이상해요 — 새로 고쳐 주세요.' };
  if (input.by !== undefined && input.by !== null && typeof input.by !== 'string') return { ok: false, error: '이름 칸이 이상해요.' };
  const by = typeof input.by === 'string' ? input.by.replace(/\s+/g, ' ').trim() : '';
  if (by.length > VOID_BY_MAX) return { ok: false, error: `이름은 ${VOID_BY_MAX}자까지예요.` };
  try {
    const cur = await readWithdrawalReport(rid);
    if (!cur) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    if (cur.voidColumnsMissing) return { ok: false, voidColumnsMissing: true, error: MSG_BLOCK_D };
    if (!cur.voidedAt) return { ok: false, error: '취소된 보고가 아니에요 — 화면을 새로 고쳐 주세요.' };
    if (cur.updatedAt !== expectedUpdatedAt) return { ok: false, error: MSG_CHANGED };
    if (cur.replacement) {
      return {
        ok: false,
        error: `이 보고를 대신 쓴 보고(${cur.replacement.reportDate} ${cur.replacement.company || '업체 없음'})가 있어 되돌릴 수 없어요 — 되돌리려면 그 보고를 먼저 취소해 주세요.`,
      };
    }

    // 사본에 남은 확인서 id 로 되돌림(취소 때 confirm_ids 만 비웠음)
    const confirmIds = [...new Set((cur.confirms ?? []).map((c) => c.id).filter(isConfirmId))].slice(0, WITHDRAWAL_CONFIRM_MAX);
    if (confirmIds.length) {
      const earlier = await earlierReportsByConfirm(confirmIds, { excludeReportId: rid });
      if (earlier.columnsMissing) return { ok: false, confirmColumnsMissing: true, error: MSG_BLOCK_C };
      const others = earlier.lines.filter((e) => !e.isTest);
      const takenBy: string[] = [];
      let taken = 0;
      for (const u of cur.units) {
        const cl = u.confirmLine;
        if (!cl) continue;
        const hit = others.find((e) => e.confirmId === cl.confirmId && findLineByKey([{ lineKey: e.lineKey }], cl.lineKey) !== null);
        if (!hit) continue;
        taken += 1;
        if (!takenBy.includes(hit.reportDate)) takenBy.push(hit.reportDate);
      }
      if (taken) {
        return {
          ok: false,
          error: `이 보고 기기 ${taken}대가 들어간 영업 확인서 줄을 그 사이 다른 반출 보고(${takenBy.join('·') || '날짜 모름'})가 가져가서 되돌릴 수 없어요.`,
        };
      }
    }

    const done = await restoreWithdrawalReportRow(rid, {
      expectedUpdatedAt,
      confirmIds,
      edits: withEdit(cur.edits, by, RESTORE_EDIT_FIELD),
    });
    if (!done) return { ok: false, error: MSG_CHANGED };
    const report = await readWithdrawalReport(rid);
    if (!report) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    return { ok: true, report };
  } catch (err) {
    return failFrom(err, '취소를 되돌리지 못했어요 — 잠시 뒤 다시 눌러 주세요.');
  }
}

/**
 * ✍ 같은 사진으로 다시 쓰기(V9·V10) — 취소된 보고 + 대신 쓴 보고(취소 안 된 것) 없음일 때만.
 * 새 보고 id 는 서버가 만듦(createWithdrawalId) → 현장 사진(photos 칸 — 확인서 그림 cf- 제외)을 새 폴더로 storage.copy(3장씩, 40장까지, 원본 안 건드림)
 * → 미리 채울 칸(voidRules.carryDraft — 임대리스트 기록·확인서 줄은 안 옮김). DB·카톡·시트 쓰기 0(새 보고 줄은 보낼 때 INSERT).
 * 사진을 한 장도 못 옮기면 실패(다시 누르게), 일부만 못 옮기면 성공 + warning("n장 못 옮김 — 직접 올려 주세요").
 * 화면: draft 로 브라우저 기억을 만들고 `/withdrawal/new?id=<newId>&replaces=<draft.replacesId>` 로 — 보낼 때 draft.replacesId 를 같이.
 */
export async function startWithdrawalRewrite(oldId: string): Promise<
  | {
      ok: true;
      newId: string;
      draft: WithdrawalCarryDraft;
      /** 새 폴더로 옮긴 사진(올린 순서) */
      photos: WithdrawalPhoto[];
      /** 옛 보고 사진 수 */
      photoTotal: number;
      /** 못 옮긴 장 수(0 이면 다 옮김) */
      photoFailed: number;
      warning?: string;
    }
  | WithdrawalFail
> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(oldId);
  if (!rid) return { ok: false, error: MSG_BAD_ID };
  try {
    const old = await readWithdrawalReport(rid);
    if (!old) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
    if (old.voidColumnsMissing) return { ok: false, voidColumnsMissing: true, error: MSG_BLOCK_D };
    if (!old.voidedAt || old.isTest) return { ok: false, error: '취소한 보고만 같은 사진으로 다시 쓸 수 있어요 — 먼저 🚫 이 보고 취소하기를 눌러 주세요.' };
    if (old.replacement) {
      return {
        ok: false,
        error: `이미 이 보고를 대신 쓴 보고가 있어요(${old.replacement.reportDate} ${old.replacement.company || '업체 없음'}) — 그 보고를 봐 주세요.`,
      };
    }

    const newId = createWithdrawalId();
    const paths = old.photos.map((p) => p.path);
    let copy: Awaited<ReturnType<typeof copyWithdrawalPhotos>>;
    try {
      copy = await copyWithdrawalPhotos(rid, newId, paths, WITHDRAWAL_PHOTO_MAX_COUNT);
    } catch (err) {
      console.warn('[withdrawal] 다시 쓰기 — 사진 옮기기 중단', (err as { statusCode?: string | number } | null)?.statusCode ?? 'unknown');
      return { ok: false, error: '사진을 새 보고로 옮기지 못했어요 — 잠시 뒤 다시 눌러 주세요(옛 보고 사진은 그대로예요).' };
    }
    const failed = copy.failed + copy.skipped;
    if (paths.length > 0 && copy.copied.length === 0) {
      return { ok: false, error: '사진을 한 장도 옮기지 못했어요 — 잠시 뒤 다시 눌러 주세요(옛 보고 사진은 그대로예요).' };
    }
    return {
      ok: true,
      newId,
      draft: carryDraft(old),
      photos: copy.copied,
      photoTotal: paths.length,
      photoFailed: failed,
      ...(failed > 0 ? { warning: `사진 ${failed}장을 못 옮겼어요 — 새 보고 화면에서 직접 올려 주세요.` } : {}),
    };
  } catch (err) {
    return failFrom(err, '다시 쓰기를 시작하지 못했어요 — 잠시 뒤 다시 눌러 주세요.');
  }
}

/**
 * 새 보고 화면 파란 띠(§5-2 3번)·보낼 글 미리 보기(C3)용 — 대신할 옛 보고 머리 + 정정 줄 재료(correction — 서버 보내기와 같은 값).
 * 읽기만. 취소 안 됨·이미 대신 쓴 보고가 있음도 돌려줌(화면이 띠 문구로 — 보낼 때 서버가 다시 거름).
 */
export async function getWithdrawalRewriteHead(oldId: string): Promise<
  | {
      ok: true;
      head: {
        id: string;
        reportDate: string;
        company: string;
        unitCount: number;
        voided: boolean;
        isTest: boolean;
        voidReason: string;
        /** 이미 대신 쓴 보고(취소 안 된 것) — 있으면 이 대신 쓰기는 보낼 때 거절됨(화면은 같은 보고면 무시: replacement.id === 지금 새 보고 id) */
        replacement: { id: string; reportDate: string; company: string } | null;
        /** buildWithdrawalMessage 의 replaces 로 그대로(C3 — 미리 보기 = 실제 글) */
        correction: WithdrawalMessageReplaces;
      };
    }
  | WithdrawalFail
> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(oldId);
  if (!rid) return { ok: false, notFound: true, error: MSG_BAD_ID };
  try {
    const old = await readWithdrawalReport(rid);
    if (!old) return { ok: false, notFound: true, error: '대신할 보고를 찾지 못했어요.' };
    if (old.voidColumnsMissing) return { ok: false, voidColumnsMissing: true, error: MSG_BLOCK_D };
    return {
      ok: true,
      head: {
        id: old.id,
        reportDate: old.reportDate,
        company: old.company,
        unitCount: old.units.length,
        voided: Boolean(old.voidedAt),
        isTest: old.isTest,
        voidReason: old.voidReason,
        replacement: old.replacement ? { id: old.replacement.id, reportDate: old.replacement.reportDate, company: old.replacement.company } : null,
        correction: correctionOf({ reportDate: old.reportDate, company: old.company, unitCount: old.units.length }),
      },
    };
  } catch (err) {
    return failFrom(err, '대신할 보고를 못 읽었어요.');
  }
}

/** 지금 값 한 줄 — '지금 위치 임대중 · 비고 …(끝 60자)' */
function voidStockLabel(location: string, history: string): string {
  const h = history.replace(/\s+/g, ' ').trim();
  const tail = h.length > 60 ? `…${h.slice(-60)}` : h;
  return `지금 위치 ${location || '빈 칸'} · ${tail ? `비고 ${tail}` : '비고 없음'}`;
}

/**
 * `📦 IT재고 지금 값 보기`(V15) — 취소한 보고에서 IT재고를 바꿨던 기기(stock_applied)의 지금 위치·비고. 누를 때만 IT재고 batchGet **1번**(listAllAssets), 쓰기 0,
 * 결과 보관 안 함, revalidatePath 안 부름. values 는 기기 열쇠 → 지금 값(label 이 상자에 보일 한 줄). 다섯 탭 모두 못 읽으면 실패(빈 값으로 안 보임).
 */
export async function getWithdrawalVoidStock(
  id: string,
): Promise<{ ok: true; values: Record<string, WithdrawalVoidStockNow>; failedTabs: string[] } | WithdrawalFail> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: MSG_NO_SUPABASE };
  const rid = parseWithdrawalId(id);
  if (!rid) return { ok: false, notFound: true, error: MSG_BAD_ID };
  let report: WithdrawalReport | null;
  try {
    report = await readWithdrawalReport(rid);
  } catch (err) {
    return failFrom(err, '보고를 못 읽었어요.');
  }
  if (!report) return { ok: false, notFound: true, error: '보고를 찾지 못했어요.' };
  if (report.voidColumnsMissing) return { ok: false, voidColumnsMissing: true, error: MSG_BLOCK_D };
  if (!report.voidedAt) return { ok: false, error: '취소한 보고에서만 볼 수 있어요.' };
  const applied = new Set(report.stockApplied);
  const units = report.units.filter((u) => applied.has(u.key));
  if (!units.length) return { ok: true, values: {}, failedTabs: [] };
  if (!isInventorySheetConfigured()) return { ok: false, error: 'IT재고 시트 설정이 없어요(환경값) — 관리자에게 알려 주세요.' };
  try {
    const read = await listAllAssets();
    if (failedEveryTab(read.failed)) {
      return {
        ok: false,
        error: read.failed.some(isQuotaFailure)
          ? 'IT재고 시트를 못 읽었어요(구글시트 읽기 한도) — 1분쯤 뒤 다시 눌러 주세요.'
          : 'IT재고 시트를 못 읽었어요 — 잠시 뒤 다시 눌러 주세요.',
      };
    }
    const failedTabs = [...new Set(read.failed.map((f) => f.tab))];
    const values: Record<string, WithdrawalVoidStockNow> = {};
    for (const u of units) {
      const found = findStockRow(u, read.assets, failedTabs);
      if (found.state === 'found') {
        const location = String(found.row.location ?? '').trim();
        const history = String(found.row.history ?? '');
        values[u.key] = { state: 'found', assetId: found.row.assetId, location, history, label: voidStockLabel(location, history) };
      } else if (found.state === 'not_found') {
        values[u.key] = { state: 'not_found', label: 'IT재고에서 이 번호를 못 찾았어요.' };
      } else {
        values[u.key] = { state: 'error', label: 'IT재고에서 어느 줄인지 못 정했어요(못 읽은 탭·같은 번호 여러 줄) — IT 재고 화면에서 직접 봐 주세요.' };
      }
    }
    return { ok: true, values, failedTabs };
  } catch (err) {
    console.warn('[withdrawal] 취소 보고 재고 지금 값 읽기 실패', (err as { code?: string; status?: number } | null)?.code ?? 'unknown', units.length);
    return { ok: false, error: 'IT재고 시트를 못 읽었어요 — 잠시 뒤 다시 눌러 주세요.' };
  }
}
