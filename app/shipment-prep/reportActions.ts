'use server';

import { headers } from 'next/headers';
import { after } from 'next/server';
import { findAssetBriefs } from '@/lib/inventory/assetIndex';
import { findInventoryAssets } from '@/lib/inventory/readSource';
import { updateInventoryAsset } from '@/lib/inventory/rowUpdate';
import { logAssetMovement } from '@/lib/inventory/movements';
import { whatOf } from '@/lib/inventory/assetWhat';
import { stripNewTag } from '@/lib/inventory/history';
// 비고 날짜 토막 가르기의 **원본**(사본 금지 — CLAUDE.md). 순수 파일이라 서버에서 그냥 부릅니다
import { historySegments, kstDateOf, kstTodayOf } from '@/lib/overhaulSpec/judge';
import {
  OUTBOUND_CLEAR_NEW_TAG,
  OUTBOUND_NEW_TAG_MEMO,
  OUTBOUND_RESERVE_NOTE,
  shouldReleaseReservation,
} from '@/lib/inventory/outboundClear';
import { applyReservation } from '@/lib/stockReserve/apply';
import { prepStockMemo } from '@/lib/assetOutbound';
import { extractSaleInfoFromImage, isOcrConfigured } from '@/lib/ocr';
import { isMissingSalesTable } from '@/lib/salesConfirms/listQuery';
import { linkedReportSource, saveComputedAutoLink, type LinkedReportSourceOptions } from '@/lib/salesConfirms/prepLink';
import { droppedReportUnits } from '@/lib/salesConfirms/prepLinkRules';
import type { LinkedReportSource, PrepUnitRef } from '@/lib/salesConfirms/types';
import {
  buildPrepMessage,
  eventKindOf,
  isMissingStockIssuesColumn,
  KAKAO_ROOM,
  PREP_STOCK_REFIX_MEMO,
  prepStockDrifts,
  stockTargetIds,
  type PrepStockDrift,
  type PrepPhoto,
  type PrepReport,
  type PrepReportAckKind,
  type PrepReportFail,
  type PrepReportSaved,
  type PrepReportSaveOptions,
  type PrepStockIssue,
  type PrepStockIssues,
  type PrepUnit,
} from '@/lib/shipmentPrep';
import { CALENDAR_TABLE, createAdminClient, RENTAL_TABLE } from '@/lib/supabase/server';
import { sheetFailReason } from '@/lib/syncFailure';
import type { Asset } from '@/lib/types';
import { requireUser } from '@/lib/auth/session';

/**
 * ③ W-E1 ⓑ(2026-12-19) — 이 화면이 IT재고에서 "지금 값"을 읽는 길 **한 곳**(읽기 입구 lib/inventory/readSource.ts).
 * 구글시트면 5탭 batchGet **1회**(예전 getAssetFromSheets 는 서버가 새로 뜨면 번호 하나에 최대 11회),
 * 앱 DB('prep-stock' 스위치가 켜졌을 때)면 그 번호 줄만 읽습니다.
 *
 * 칸 묶음 **'list'** 로 넉넉합니다 — 세어 보면:
 *  · 시트에 쓰는 칸(sheetCellPlan WRITABLE_ROLES = 사양·비고·모델명·제조사·위치·시리얼·화면크기)이 **전부 'list' 안**이고,
 *    쓰기는 `{...asset, location, history}` 에 **before = 같은 asset** 이라 그 두 칸 말고는 애초에 "바뀐 칸"이 안 됩니다.
 *  · 판정·이력·예약에 쓰는 칸도 전부 'list' 안(location·history·category·assetId · whatOf 의 gubunCode·specLabel·screen·model ·
 *    예약 풀기의 reservedBy·reservedAt · 기기 조회의 serialNo·brand·model·specLabel·gubunCode).
 *  → 'detail' 로 올리면 오버홀 펼침·금액까지 받아 전송량만 커집니다.
 *
 * **쓰기 직전 안전장치는 그대로** — updateAssetInSheet 가 그 줄을 다시 읽어 자산번호를 확인하고,
 * before 와 지금 시트 값이 다르면 **아무 칸도 안 씁니다**(충돌로 거절).
 */
async function findPrepAssets(ids: readonly string[]): Promise<{ found: Map<string, Asset>; readFailed: boolean }> {
  const { found, failed } = await findInventoryAssets('prep-stock', ids, { fields: 'list' });
  return { found, readFailed: failed.length > 0 };
}

/** 자산번호 한 개 — 못 읽으면 조용히 null(지금처럼 "안내·미리 채우기"에만 쓰는 곳) */
async function findPrepAsset(assetId: string): Promise<Asset | null> {
  return (await findPrepAssets([assetId])).found.get(assetId) ?? null;
}

const REPORTS_TABLE = 'it_prep_reports';
const PHOTO_ITEMS_TABLE = 'it_prep_photo_items';
const BUCKET = 'prep-photos';

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

type ReportRow = {
  id: string; event_id: string; company: string; model: string; author: string; units: PrepUnit[];
  photos: PrepPhoto[]; checked_items: string[]; note: string; message: string; sent_at: string | null;
  stock_applied: string[];
  /** SQL(shipment_prep_schema.sql 맨 끝) 실행 전이면 select('*') 결과에 없음 */
  stock_issues?: PrepStockIssues | null;
  updated_at?: string | null;
};

function toReport(r: ReportRow): PrepReport {
  return {
    id: r.id,
    eventId: r.event_id,
    company: r.company,
    model: r.model,
    author: r.author,
    units: r.units ?? [],
    photos: r.photos ?? [],
    checkedItems: r.checked_items ?? [],
    note: r.note,
    message: r.message,
    sentAt: r.sent_at,
    stockApplied: r.stock_applied ?? [],
    stockIssues: r.stock_issues ?? {},
    updatedAt: r.updated_at ?? null,
  };
}

async function ensureReport(eventId: string): Promise<ReportRow> {
  const supabase = createAdminClient();
  const { data } = await supabase.from(REPORTS_TABLE).select('*').eq('event_id', eventId).maybeSingle();
  if (data) return data as ReportRow;
  const { data: created, error } = await supabase.from(REPORTS_TABLE).insert({ event_id: eventId }).select('*').single();
  if (error) throw new Error(error.message);
  return created as ReportRow;
}

export type CheckItem = { label: string; grp: string };

// ── 4-2 확인서 연결 모드(설계 docs/tasks/2026-11-27-sales-confirm-prep-merge.md §4-D·F9~F14·F23, "4-2 연동 규칙 기준") ──
// 연결된 확인서에 장비·모니터·기타 칸이 있으면 보고 기기 = 확인서 ④ 기기(서버가 저장 때 다시 만듦 — 아래 saveReport 의 update 직전 한 곳).
// 발송·재고 반영·앨범·예전 시트 채우기는 저장된 보고 줄을 다시 읽어 쓰므로 지금 코드 그대로.

const MSG_LINK_READ_FAIL = '확인서 정보를 못 읽었어요 — 이 창에서 기기를 직접 적을 수 있어요(확인서와 연결된 건이면 잠시 뒤 창을 다시 열어 주세요).';
const MSG_SAVE_LINK_FAIL =
  '확인서 기기를 못 읽어서 창에 보이던 기기로 저장했어요 — 확인서와 연결된 건이면 잠시 뒤 [✏️ 고치기만]으로 한 번 더 저장해 주세요(그때 확인서 기기로 맞춰져요).';
const MSG_SEND_LINK_FAIL_EMPTY = '확인서 기기를 못 읽었고 창에도 보낼 기기가 없어서 보내지 않았어요 — 잠시 뒤 창을 다시 열어 보내 주세요.';
const MSG_ALREADY_SENT = '이 보고는 이미 카톡으로 보냈어요 — 바뀐 내용을 보내려면 [🔁 수정해서 다시 보내기]를 눌러 주세요.';
const ACK_KINDS: readonly PrepReportAckKind[] = ['noUnits', 'dropUnits'];

/** 확인서 기기 출처 읽기 — 표 없음(42P01/PGRST205)은 예전처럼(경고 없음), 그 밖 실패는 failed(F23). 로그는 code 만 */
async function readLinkedSource(
  eventId: string,
  opts: LinkedReportSourceOptions,
): Promise<{ linked: LinkedReportSource | null; failed: boolean }> {
  try {
    return { linked: await linkedReportSource(eventId, opts), failed: false };
  } catch (err) {
    if (isMissingSalesTable(err)) return { linked: null, failed: false };
    console.warn('[prep] 확인서 기기 읽기 실패', (err as { code?: string } | null)?.code ?? 'unknown');
    return { linked: null, failed: true };
  }
}

const hasUnitId = (u: Pick<PrepUnit, 'serial' | 'assetId'>) => !!((u.serial ?? '').trim() || (u.assetId ?? '').trim());

function ackMessage(need: PrepReportAckKind[], dropped: PrepUnitRef[]): string {
  const lines: string[] = [];
  if (need.includes('noUnits')) lines.push('확인서에 자산번호·시리얼을 적은 기기가 없어요. 기기 없이 보낼까요?');
  if (need.includes('dropUnits')) {
    const names = dropped.map((u) => u.assetId || u.serial);
    const list = names.length > 5 ? `${names.slice(0, 5).join(', ')} 외 ${names.length - 5}대` : names.join(', ');
    lines.push(
      `지금 보고에 있는 기기 ${dropped.length}대(${list})는 확인서에 없어서 이번 저장에서 빠져요(카톡·IT재고에도 안 가요). ` +
        '확인서에 적어야 하면 [확인서 빈 칸으로 옮기기]를 먼저 눌러 주세요. 그대로 진행할까요?',
    );
  }
  return lines.join('\n');
}

export async function getPrepReport(
  eventId: string,
): Promise<Result<{ report: PrepReport | null; photoItems: CheckItem[]; linked: LinkedReportSource | null; linkWarning?: string }>> {
  await requireUser();
  const supabase = createAdminClient();
  const [rep, items, link] = await Promise.all([
    supabase.from(REPORTS_TABLE).select('*').eq('event_id', eventId).maybeSingle(),
    supabase
      .from(PHOTO_ITEMS_TABLE)
      .select('label,grp')
      .order('sort_order')
      .order('created_at')
      .then(async (r) =>
        // shipment_prep_checklist.sql 실행 전이면 grp 칸이 없어요 — 묶음 없이 읽기
        r.error ? await supabase.from(PHOTO_ITEMS_TABLE).select('label').order('sort_order').order('created_at') : r,
      ),
    // 4-2: 연결된 확인서 기기(보기용 — 읽기만, 쓰기 없음)
    readLinkedSource(eventId, { withBriefs: true, supabase }),
  ]);
  if (rep.error) return { ok: false, error: /it_prep_reports/.test(rep.error.message) ? 'supabase/shipment_prep_schema.sql 을 먼저 실행해주세요.' : rep.error.message };
  return {
    ok: true,
    report: rep.data ? toReport(rep.data as ReportRow) : null,
    photoItems: ((items.data ?? []) as { label: string; grp?: string }[]).map((i) => ({ label: i.label, grp: i.grp || '기타' })),
    linked: link.linked,
    ...(link.failed ? { linkWarning: MSG_LINK_READ_FAIL } : {}),
  };
}

export type ReportDraft = {
  company: string;
  model: string;
  author: string;
  units: PrepUnit[];
  checkedItems: string[];
  note: string;
};

/** 임시 저장. 4-2: 확인서 모드면 기기는 서버가 확인서에서 다시 만듦 — opts·결과는 lib/salesConfirms/types.ts 4-2 절 주석 */
export async function savePrepReport(
  eventId: string,
  draft: ReportDraft,
  opts?: PrepReportSaveOptions,
): Promise<({ ok: true } & PrepReportSaved) | PrepReportFail> {
  await requireUser();
  return saveReport(eventId, draft, 'save', opts);
}

/**
 * 보고 저장 한 곳(임시 저장·발송·다시 보내기·고치기만이 모두 여기 — 예전 savePrepReport 본문).
 * 4-2: 보고 기기를 확인서 기기로 바꿔 넣는 곳은 아래 update 직전 **이 한 곳**뿐(sendPrepReport 는 저장 뒤 보고 줄을 다시 읽어 씀).
 */
async function saveReport(
  eventId: string,
  draft: ReportDraft,
  mode: 'save' | 'send' | 'resend' | 'fix',
  opts?: PrepReportSaveOptions,
): Promise<({ ok: true } & PrepReportSaved) | PrepReportFail> {
  try {
    const row = await ensureReport(eventId);

    // 4-2: 연결된 확인서(저장 연결·확실 자동 — 후보 아님)에 장비·모니터·기타 칸이 있으면 그 기기로(화면이 보낸 units 는 무시 — F9).
    //   유지보수·소프트웨어만·연결 없음·확인서 표 없음 → 화면 기기 그대로(예전). 확인서를 못 읽음 → 화면 기기 + linkWarning(F23).
    const acks = new Set(Array.isArray(opts?.ack) ? opts.ack.filter((k) => ACK_KINDS.includes(k)) : []);
    const src = await readLinkedSource(eventId, { report: row, withBriefs: true });
    let source: PrepUnit[] = draft.units;
    let unitsFrom: PrepReportSaved['unitsFrom'] = 'draft';
    let linkWarning: string | undefined;
    let inventoryWarning: string | undefined;
    if (src.failed) {
      if ((mode === 'send' || mode === 'resend') && !draft.units.some(hasUnitId)) return { ok: false, error: MSG_SEND_LINK_FAIL_EMPTY };
      linkWarning = MSG_SAVE_LINK_FAIL;
    } else if (src.linked?.mode === 'confirm') {
      inventoryWarning = src.linked.inventoryWarning ?? undefined;
      // 자산번호·시리얼 있는 칸이 0대면 화면 기기 그대로(거절하지 않음) — 보내기 전엔 화면 확인(noUnits)을 거친 요청만
      if (src.linked.units.length) {
        source = src.linked.units;
        unitsFrom = 'confirm';
      }
      const need: PrepReportAckKind[] = [];
      if ((mode === 'send' || mode === 'resend') && !source.some(hasUnitId) && !acks.has('noUnits')) need.push('noUnits');
      // 보고에 있던 기기가 빠지면(확인서에 없음) 조용히 지우지 않고 화면 확인(dropUnits)
      const dropped = droppedReportUnits(row.units ?? [], source);
      if (dropped.length && !acks.has('dropUnits')) need.push('dropUnits');
      if (need.length) return { ok: false, needAck: need, ...(dropped.length ? { dropped } : {}), error: ackMessage(need, dropped) };
    }
    const units = source.map((u) => ({
      serial: u.serial.trim(),
      assetId: u.assetId.trim().toUpperCase(),
      grade: u.grade,
      model: (u.model ?? '').trim(),
      gubun: (u.gubun ?? '').trim(),
      spec: (u.spec ?? '').trim(),
    }));

    const { error } = await createAdminClient()
      .from(REPORTS_TABLE)
      .update({
        company: draft.company.trim(),
        model: draft.model.trim(),
        author: draft.author.trim(),
        units,
        checked_items: draft.checkedItems,
        note: draft.note,
        updated_at: new Date().toISOString(),
      })
      .eq('event_id', eventId);
    if (error) return { ok: false, error: error.message };

    // 4-2(F4): 확실 자동 짝은 사람이 보고를 저장·발송한 지금 'auto' 로 굳힘(③ 이 비어 있을 때만 — 사람이 정한 것 안 덮음).
    //   일정 하나에 자동 짝은 많아야 하나(resolvePrepLinks). 실패해도 보고 저장은 그대로(로그 code 만).
    const autoLinked: PrepReportSaved['autoLinked'] = [];
    const computed = src.linked?.confirms.find((c) => c.link === 'computed');
    if (computed) {
      try {
        const r = await saveComputedAutoLink(computed.confirmId, eventId, draft.author);
        if (r.saved) autoLinked.push({ confirmId: computed.confirmId, workUpdatedAt: r.workUpdatedAt });
      } catch (err) {
        console.warn('[prep] 확인서 자동 연결 저장 실패', (err as { code?: string } | null)?.code ?? 'unknown');
      }
    }

    return {
      ok: true,
      unitsFrom,
      units,
      autoLinked,
      ...(linkWarning ? { linkWarning } : {}),
      ...(inventoryWarning ? { inventoryWarning } : {}),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── 사진 ─────────────────────────────────────────────────────

let bucketReady = false;
async function ensureBucket() {
  if (bucketReady) return;
  const supabase = createAdminClient();
  const { data } = await supabase.storage.getBucket(BUCKET);
  if (!data) {
    const { error } = await supabase.storage.createBucket(BUCKET, { public: true });
    if (error && !/already exists/i.test(error.message)) throw new Error(`사진 저장소 생성 실패: ${error.message}`);
  }
  bucketReady = true;
}

/** 리사이즈된 사진(base64 JPEG)을 올리고 보고에 추가합니다. */
export async function uploadPrepPhoto(eventId: string, base64: string, mediaType: string): Promise<Result<{ photo: PrepPhoto }>> {
  await requireUser();
  try {
    await ensureBucket();
    const report = await ensureReport(eventId);
    const supabase = createAdminClient();
    const path = `${eventId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, Buffer.from(base64, 'base64'), { contentType: mediaType, upsert: false });
    if (error) return { ok: false, error: `사진 업로드 실패: ${error.message}` };
    const url = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    const photo: PrepPhoto = { path, url, at: new Date().toISOString() };
    // 동시에 여러 장 올려도 서로 덮어쓰지 않게 최신 목록을 다시 읽고 붙입니다.
    const { data: fresh } = await supabase.from(REPORTS_TABLE).select('photos').eq('id', report.id).single();
    const photos = [...(((fresh as { photos: PrepPhoto[] } | null)?.photos ?? []) as PrepPhoto[]), photo];
    await supabase.from(REPORTS_TABLE).update({ photos, updated_at: new Date().toISOString() }).eq('id', report.id);
    return { ok: true, photo };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** 저장소에만 올림(DB 안 건드림) — 여러 장을 동시에 올릴 수 있게. 목록 저장은 appendPrepPhotos 한 번. */
export async function storePrepPhotoFile(eventId: string, base64: string, mediaType: string): Promise<Result<{ photo: PrepPhoto }>> {
  await requireUser();
  try {
    await ensureBucket();
    const supabase = createAdminClient();
    const path = `${eventId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, Buffer.from(base64, 'base64'), { contentType: mediaType, upsert: false });
    if (error) return { ok: false, error: `사진 업로드 실패: ${error.message}` };
    const url = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    return { ok: true, photo: { path, url, at: new Date().toISOString() } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** 올린 사진들을 보고서 목록에 한 번에 추가(최신 목록에 이어 붙임). */
export async function appendPrepPhotos(eventId: string, added: PrepPhoto[]): Promise<Result<{ photos: PrepPhoto[] }>> {
  await requireUser();
  const report = await ensureReport(eventId);
  const supabase = createAdminClient();
  const { data: fresh } = await supabase.from(REPORTS_TABLE).select('photos').eq('id', report.id).single();
  const cur = (((fresh as { photos: PrepPhoto[] } | null)?.photos ?? []) as PrepPhoto[]);
  const known = new Set(cur.map((p) => p.path));
  const photos = [...cur, ...added.filter((p) => !known.has(p.path))];
  const { error } = await supabase.from(REPORTS_TABLE).update({ photos, updated_at: new Date().toISOString() }).eq('id', report.id);
  if (error) return { ok: false, error: error.message };
  return { ok: true, photos };
}

export async function deletePrepPhotos(eventId: string, paths: string[]): Promise<Result<{ photos: PrepPhoto[] }>> {
  await requireUser();
  const supabase = createAdminClient();
  const report = await ensureReport(eventId);
  const remove = new Set(paths);
  const photos = (report.photos ?? []).filter((p) => !remove.has(p.path));
  await supabase.storage.from(BUCKET).remove(paths).catch(() => null);
  const { error } = await supabase.from(REPORTS_TABLE).update({ photos }).eq('id', report.id);
  if (error) return { ok: false, error: error.message };
  return { ok: true, photos };
}

/** 사진에서 시리얼·자산번호 읽기(Claude Vision). */
export async function ocrPrepPhoto(base64: string, mediaType: string): Promise<Result<{ serial: string; assetId: string; model: string }>> {
  await requireUser();
  if (!isOcrConfigured()) return { ok: false, error: 'OCR 키(ANTHROPIC_API_KEY)가 설정되지 않았어요.' };
  try {
    const r = await extractSaleInfoFromImage(base64, mediaType);
    return { ok: true, serial: r.serialNumber, assetId: r.assetId.toUpperCase(), model: r.model };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export type UnitLookup = {
  serials: string[];
  /** 제조사(예: 삼성, 조립PC, MSI) */
  brand?: string;
  model: string;
  gubun: string;
  spec: string;
  category: string;
  source: 'inventory' | 'rental' | '';
  /** 같은 자산번호가 다른 탭에도 있으면 그 품목들(예: ['모니터']) */
  duplicates?: string[];
};

/**
 * 자산번호 → 시리얼·모델명·구분값·스펙. IT재고(구글시트)가 구분값/스펙까지 있어 우선,
 * 없으면 임대리스트(firstoa-works 사본)의 모델명·시리얼·옵션.
 */
export async function lookupUnitByAsset(assetId: string, hint = ''): Promise<UnitLookup> {
  await requireUser();
  const key = assetId.trim().toUpperCase();
  const empty: UnitLookup = { serials: [], model: '', gubun: '', spec: '', category: '', source: '' };
  if (!/^[A-Z0-9._-]{2,}$/.test(key)) return empty;
  // 공유 캐시 색인 먼저(시트 읽기 한도 회피), 실패하면 단건 조회.
  const briefs = await findAssetBriefs(key, hint).catch(() => []);
  const brief =
    briefs[0] ??
    (await findPrepAsset(key)
      .then((a) =>
        a ? { serialNo: a.serialNo, brand: a.brand, model: a.model, specLabel: a.specLabel ?? '', gubun: a.gubunCode || '', category: a.category } : null,
      )
      .catch(() => null));
  if (brief) {
    const { data: rental } = await createAdminClient().from(RENTAL_TABLE).select('serial_number').eq('asset_code', key).limit(20);
    const rentalSerials = ((rental ?? []) as { serial_number: string | null }[]).map((r) => (r.serial_number ?? '').trim());
    // IT재고 시트 시리얼을 맨 앞에(자동 입력), 임대리스트 시리얼은 후보로.
    const serials = [...new Set([brief.serialNo, ...rentalSerials].map((x) => (x ?? '').trim()).filter(Boolean))];
    return {
      serials,
      brand: brief.brand,
      model: [brief.brand, brief.model].filter(Boolean).join(' '),
      gubun: brief.gubun,
      spec: brief.specLabel,
      category: brief.category,
      source: 'inventory',
      duplicates: briefs.slice(1).map((b) => `${b.category}(${[b.brand, b.model].filter(Boolean).join(' ')})`),
    };
  }
  const { data } = await createAdminClient()
    .from(RENTAL_TABLE)
    .select('serial_number,model_name,manufacturer,option1,option2,option3,option4,contract_date')
    .eq('asset_code', key)
    .order('contract_date', { ascending: false })
    .limit(50);
  const rows = (data ?? []) as Record<string, string | null>[];
  if (!rows.length) return empty;
  const r = rows[0];
  return {
    serials: [...new Set(rows.map((x) => (x.serial_number ?? '').trim()).filter(Boolean))],
    brand: (r.manufacturer ?? '').trim(),
    model: [r.manufacturer, r.model_name].map((v) => (v ?? '').trim()).filter(Boolean).join(' '),
    gubun: '',
    spec: (() => {
      // 임대리스트 옵션 → IT재고 사양과 같은 "I7/12/16/512/X/4050" 형식
      const cpu = (r.option1 ?? '').trim().replace(/[-\s]+/g, '/');
      const parts = (r.option2 ?? '').split('/').map((v) => v.trim().replace(/\s*(GB|G|TB|T)$/i, ''));
      return [cpu, ...parts, (r.option3 ?? '').trim()].filter(Boolean).join('/');
    })(),
    category: /데스크|desktop/i.test(`${r.model_name}`) ? '데스크탑' : '',
    source: 'rental',
  };
}

/** 자산번호 → 시리얼 후보(임대리스트 = firstoa-works 사본, 없으면 IT재고). */
export async function lookupSerialsByAsset(assetId: string): Promise<string[]> {
  await requireUser();
  const key = assetId.trim().toUpperCase();
  if (!/^[A-Z0-9._-]{2,}$/.test(key)) return [];
  const { data } = await createAdminClient().from(RENTAL_TABLE).select('serial_number').eq('asset_code', key).limit(50);
  const serials = [...new Set(((data ?? []) as { serial_number: string }[]).map((r) => (r.serial_number ?? '').trim()).filter(Boolean))];
  if (serials.length) return serials;
  const asset = await findPrepAsset(key).catch(() => null);
  return asset?.serialNo ? [asset.serialNo] : [];
}

// ── 사진 체크리스트 항목 ─────────────────────────────────────

export async function addPhotoItem(label: string, grp = '기타'): Promise<Result> {
  await requireUser();
  const l = label.trim();
  if (!l) return { ok: false, error: '항목 이름을 입력해주세요.' };
  const supabase = createAdminClient();
  const { count } = await supabase.from(PHOTO_ITEMS_TABLE).select('label', { count: 'exact', head: true });
  const base = grp === '데스크탑&노트북' ? 100 : grp === '모니터' ? 200 : 300;
  let { error } = await supabase.from(PHOTO_ITEMS_TABLE).upsert({ label: l, grp, sort_order: base + 50 + (count ?? 0) }, { onConflict: 'label' });
  if (error && /grp/.test(error.message)) {
    ({ error } = await supabase.from(PHOTO_ITEMS_TABLE).upsert({ label: l, sort_order: (count ?? 0) + 1 }, { onConflict: 'label' }));
  }
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function deletePhotoItem(label: string): Promise<Result> {
  await requireUser();
  const { error } = await createAdminClient().from(PHOTO_ITEMS_TABLE).delete().eq('label', label);
  return error ? { ok: false, error: error.message } : { ok: true };
}

// ── 완료 · 카톡 발송 ─────────────────────────────────────────

const MESSENGER_URL = process.env.MESSENGER_SUPABASE_URL || 'https://kkdiihazgzesbqxjytqv.supabase.co';

/** 메신저 Supabase outbox 에 { room, text } 1행 → 카톡봇이 polling 해서 그 방으로 보냄. */
async function enqueueOutbox(room: string, text: string) {
  const key = process.env.MESSENGER_SUPABASE_ANON_KEY;
  if (!key) throw new Error('카톡 발송 설정(MESSENGER_SUPABASE_ANON_KEY)이 없어요.');
  const res = await fetch(`${MESSENGER_URL}/rest/v1/outbox`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}`, Prefer: 'return=minimal' },
    body: JSON.stringify({ room, text }),
  });
  if (!res.ok) throw new Error(`카톡 발송 요청 실패(${res.status}): ${(await res.text().catch(() => '')).slice(0, 160)}`);
}

async function siteOrigin(): Promise<string> {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, '');
  const h = await headers();
  const host = h.get('x-forwarded-host') || h.get('host') || 'firstoa-it.vercel.app';
  const proto = h.get('x-forwarded-proto') || 'https';
  return `${proto}://${host}`;
}

/**
 * 완료 보고 저장 → 카톡 문구 생성 → outbox 발송 → (납품·교체) IT재고 위치를 '임대중'으로 바꾸고
 * 비고에 "yy.mm.dd 업체명" 이력 추가. 다시 보내면 이미 바꾼 자산번호는 건너뜁니다.
 */
export async function sendPrepReport(
  eventId: string,
  draft: ReportDraft,
  photoItemCount: number,
  /** send = 처음 발송, resend = "[수정]" 붙여 다시 발송, fix = 고치기만(카톡 안 보냄) */
  mode: 'send' | 'resend' | 'fix' = 'send',
  /** 4-2: 화면 확인을 거친 것(noUnits·dropUnits) — lib/salesConfirms/types.ts 4-2 절 */
  opts?: PrepReportSaveOptions,
): Promise<({ ok: true; message: string; stockPending: number } & PrepReportSaved) | PrepReportFail> {
  await requireUser();
  // 4-2(F14): 처음 발송인데 이미 보낸 보고면 저장보다 먼저 거절 — 보낸 뒤 보고 사본(기기)이 안 바뀌게
  if (mode === 'send') {
    const { data: cur, error: curError } = await createAdminClient().from(REPORTS_TABLE).select('sent_at').eq('event_id', eventId).maybeSingle();
    if (curError) return { ok: false, error: curError.message };
    if ((cur as { sent_at: string | null } | null)?.sent_at) return { ok: false, alreadySent: true, error: MSG_ALREADY_SENT };
  }
  const saved = await saveReport(eventId, draft, mode, opts);
  if (!saved.ok) return saved;
  const { ok: _savedOk, ...savedInfo } = saved;
  void _savedOk;
  const supabase = createAdminClient();
  const report = await ensureReport(eventId);
  const { data: ev } = await supabase.from(CALENDAR_TABLE).select('date,title').eq('id', eventId).single();
  const evRow = ev as { date: string; title: string };
  const kind = eventKindOf(evRow.title);
  const albumUrl = `${await siteOrigin()}/album?id=${report.id}`;
  const units = (report.units ?? []).filter((u) => u.serial || u.assetId);
  const built = buildPrepMessage({
    date: evRow.date,
    kind,
    company: report.company,
    model: report.model,
    units,
    checked: (report.checked_items ?? []).length,
    totalItems: photoItemCount,
    author: report.author,
    photoCount: (report.photos ?? []).length,
    albumUrl,
    note: report.note,
  });
  const message = mode === 'resend' ? `[수정] ${built}` : built;

  // 4-2(F14): 처음 발송은 카톡에 넣기 전에 "보냄"을 먼저 차지(sent_at 이 비어 있을 때만) — 두 창·두 사람이 같이 눌러도 카톡은 한 번.
  //   resend·fix 는 안 막음. 차지한 값은 DB 가 돌려준 문자열 그대로 기억(카톡 넣기 실패 때 그 값일 때만 되돌림).
  let claimedAt: string | null = null;
  if (mode === 'send') {
    const { data: claimed, error: claimError } = await supabase
      .from(REPORTS_TABLE)
      .update({ sent_at: new Date().toISOString() })
      .eq('id', report.id)
      .is('sent_at', null)
      .select('sent_at');
    if (claimError) return { ok: false, error: `발송 표시를 못 해서 카톡을 보내지 않았어요: ${claimError.message}` };
    const got = (claimed ?? []) as { sent_at: string | null }[];
    if (!got.length || !got[0].sent_at) return { ok: false, alreadySent: true, error: MSG_ALREADY_SENT };
    claimedAt = got[0].sent_at;
  }

  if (mode !== 'fix') {
    try {
      await enqueueOutbox(KAKAO_ROOM, message);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      if (claimedAt) {
        // 카톡이 안 나갔으니 내가 차지한 "보냄"만 되돌림(그 사이 다른 값으로 바뀌었으면 안 건드림)
        const { error: undoError } = await supabase.from(REPORTS_TABLE).update({ sent_at: null }).eq('id', report.id).eq('sent_at', claimedAt);
        if (undoError) {
          return {
            ok: false,
            error: `${reason}\n카톡은 안 나갔는데 '보냄' 표시를 되돌리지 못했어요(${undoError.message}) — 창을 다시 열어 [🔁 수정해서 다시 보내기]로 보내 주세요.`,
          };
        }
      }
      return { ok: false, error: reason };
    }
  }

  // 보고 저장은 바로 — 응답을 빨리 돌려줘서 창이 닫히게.
  await supabase
    .from(REPORTS_TABLE)
    .update({ message, ...(mode === 'fix' ? {} : { sent_at: new Date().toISOString() }), updated_at: new Date().toISOString() })
    .eq('id', report.id);

  // 재고 위치 변경(철수 제외)은 응답 뒤에 따로 — 여러 대를 구글시트에 한 대씩 쓰면 1분을 넘겨
  // 창이 "처리 중"에서 멈췄어요. 이미 바꾼 자산번호는 stock_applied로 건너뜀.
  // 결과(반영됨 / IT재고에 없음 / 실패)는 한 대씩 보고 행에 적고, 완료 보고 창이 그걸 읽어 알려 줌.
  const pending = stockTargetIds(kind, units).filter((id) => !(report.stock_applied ?? []).includes(id));
  if (pending.length) {
    const ctx = { company: report.company, date: evRow.date, kind };
    after(async () => {
      await applyStockForReport(report.id, pending, ctx);
    });
  }
  return { ok: true, message, stockPending: pending.length, ...savedInfo };
}

// ── IT재고 반영(납품·교체 → 위치 '임대중' + 비고 "yy.mm.dd 업체명") ────────────

type StockContext = { company: string; date: string; kind: string };
export type StockOutcome = {
  id: string;
  result: 'applied' | PrepStockIssue['reason'];
  message: string;
  /** 시트는 처리했는데 결과를 보고 행에 못 적음(다시 반영해도 같은 날 이력은 두 번 안 씀) */
  recordError?: string;
};

function kstStamp(): string {
  const d = new Date(Date.now() + 9 * 3600_000);
  return `${String(d.getUTCFullYear()).slice(2)}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCDate()).padStart(2, '0')}`;
}

/**
 * ③ 출고 반영 뒤 시트 예약 비우기 — 설계 2026-12-15 §6-1ⓑ·§7.
 * 예약이 걸려 있을 때만(shouldReleaseReservation — 스위치가 꺼져 있거나 예약이 없으면 **시트 호출 0**),
 * 시트 예약 칸은 lib/stockReserve/apply.ts applyReservation **한 길**로만(직접 안 씀, expectBy = 방금 읽은 예약자).
 *
 * 재고 반영(위치·비고)은 이미 끝났으므로 **여기서 실패해도 결과는 'applied' 그대로** — 완료 보고 창의 "반영 안 됨"에는
 * 넣지 않고(설계 §7 표), 서버 로그(code 만)와 자산 이력에만 남깁니다. 예약자는 화면에 그대로 남아 사람이 [취소] 할 수 있어요.
 * after() 안에서 도는 길이라 requireUser 를 넣지 않습니다(cookies() 오류).
 */
async function releaseReservationAfterOutbound(
  id: string,
  asset: { category: string; reservedBy?: string; reservedAt?: string },
): Promise<void> {
  if (!shouldReleaseReservation(asset)) return;
  try {
    const r = await applyReservation({
      source: 'it',
      request: {
        assetId: id,
        category: asset.category,
        action: 'release',
        expectBy: String(asset.reservedBy ?? '').trim(),
        note: OUTBOUND_RESERVE_NOTE,
      },
    });
    if (r.ok) return;
    // 값(예약자 이름·업체명)은 로그에 안 찍음 — 자산번호와 code 만
    console.warn('[prep] 출고 예약 풀기 실패:', id, r.code, r.reason ?? '');
    await logAssetMovement({
      assetNumber: id,
      category: asset.category,
      fromLocation: null,
      toLocation: null,
      fromStatus: null,
      toStatus: null,
      memo: `예약 못 풂 · ${OUTBOUND_RESERVE_NOTE} · ${r.code}`,
    });
  } catch (err) {
    console.error('[prep] 출고 예약 풀기 중 오류:', id, err instanceof Error ? err.name : 'unknown');
  }
}

/** IT재고 "지금 값" — 보고 하나에 **한 번** 읽어 기기마다 나눠 씀(③ W-E1 ⓑ) */
type PrepStockRead = { found: Map<string, Asset>; readFailed: boolean };

/**
 * ── 반영한 뒤 되돌려진 기기 찾기(2026-12-29) — **서버 한 곳** ────────────────────────
 * 판정 자체는 순수 `prepStockDrifts` 하나가 하고(화면·서버 공용), 여기서는 그 함수에 넣을 재료만 모읍니다.
 * 비고 읽기는 **서버에서만** — `lib/overhaulSpec/judge.ts historySegments`(날짜 토막 가르기의 원본, 사본 금지)를
 * 그대로 import 합니다. `lib/shipmentPrep.ts` 는 import 0 순수 파일이라 거기에 정규식을 베끼지 않습니다.
 */

/** 기준 날짜 = 보낸 날(한국)과 일정 날짜 중 **늦은 쪽** — 보고를 납품일 며칠 전에 보내는 일이 실제로 있음 */
function driftBaseYmd(sentAt: string | null | undefined, eventDate: string): string {
  const sent = kstDateOf(sentAt ?? '');
  const ev = /^\d{4}-\d{2}-\d{2}$/.test(String(eventDate ?? '')) ? String(eventDate) : '';
  return sent > ev ? sent : ev;
}

/** 읽은 줄로 어긋남 판정 — `철수`(targets 0대)·기간 지남·판매/폐기·정상 회수는 순수 함수가 거름 */
function driftsFrom(input: {
  applied: readonly string[];
  inv: PrepStockRead;
  sentAt: string | null | undefined;
  eventDate: string;
  nowMs?: number;
}): PrepStockDrift[] {
  const locations: Record<string, string> = {};
  const statuses: Record<string, string> = {};
  const baseYmd = driftBaseYmd(input.sentAt, input.eventDate);
  const recovered = new Set<string>();
  for (const [id, asset] of input.inv.found) {
    locations[id] = asset.location ?? '';
    statuses[id] = asset.status ?? '';
    // 기준 날짜 이후(같은 날 포함) `… 회수` 토막 = 정상적으로 반출 회수되어 돌아온 기기(위치만으로는 못 가림)
    if (baseYmd && historySegments(asset.history ?? '').some((s) => s.recovery && s.date >= baseYmd)) recovered.add(id);
  }
  return prepStockDrifts({
    applied: input.applied,
    locations,
    statuses,
    recovered,
    baseYmd,
    todayYmd: kstTodayOf(input.nowMs ?? Date.now()),
  });
}

/**
 * 한 대 반영 — 예전 after() 안의 동작 그대로(무엇을·어디에 쓰는지 같음) + 읽은 줄 재확인.
 * ③ W-E1 ⓑ: IT재고 "지금 값"은 기기마다 읽지 않고 **보고 하나에 한 번 읽은 것**(inv)을 씁니다
 * (반출 회수 lib/withdrawal/stock.ts · 실재고 조사와 같은 모양 — 구글 읽기 N회 → 1회).
 * 쓰기 직전 그 줄 다시 읽기·자산번호 확인·동시 수정 검사는 updateAssetInSheet 가 **그대로** 합니다.
 *
 * `opts.locationOnly` = 반영한 뒤 **사람이 되돌린 위치를 바로잡는 길**(2026-12-29 — 아래 retryPrepStock 의 refix).
 * 안 넘기면 지금까지와 **글자까지 같습니다**.
 */
async function applyStockUnit(
  id: string,
  ctx: StockContext,
  inv: PrepStockRead,
  opts?: { locationOnly?: boolean },
): Promise<StockOutcome> {
  try {
    const asset = inv.found.get(id);
    if (!asset) {
      // 못 읽은 것을 "없음"으로 보지 않음 — not_found 로 적으면 사람이 자산번호가 틀린 줄 압니다
      if (inv.readFailed) {
        console.warn('[prep] IT재고를 못 읽어 재고 반영 못 함:', id);
        return { id, result: 'error', message: 'IT재고를 못 읽었어요 — 잠시 뒤 🔁 재고 다시 반영을 눌러 주세요' };
      }
      console.warn('[prep] IT재고에 없는 자산번호:', id);
      return { id, result: 'not_found', message: 'IT재고에 없는 자산번호예요 — 번호가 맞는지 확인해 주세요' };
    }
    // 기억해 둔 줄 번호가 밀려(그 사이 시트에 줄이 끼거나 빠짐) 다른 기기 줄을 읽었으면 쓰지 않음
    if (asset.assetId.trim().toUpperCase() !== id) {
      console.error('[prep] 읽은 줄의 자산번호가 다름 — 안 씀:', id, '→', asset.assetId);
      return {
        id,
        result: 'error',
        message: `IT재고 줄이 밀려 다른 기기(${asset.assetId || '빈 줄'})가 읽혀서 안 썼어요 — 10분쯤 뒤 다시 반영해 주세요`,
      };
    }
    const tag = `${kstStamp()} ${ctx.company || '출고'}`;
    // 이미 반영된 자산(예전 발송이 중간에 끊긴 경우)은 이력을 두 번 쓰지 않음
    const already = asset.location.trim() === '임대중' && asset.history.includes(tag);
    // ③ 출고될 때 비고의 `새기기` 토막만 뗌(스위치 — 설계 2026-12-15 §3-5·§6).
    //   지금 쓰는 비고 칸에 묻어가므로 **시트 호출 추가 0**. 스위치가 꺼져 있으면 removed=false → 예전과 같은 글자·같은 호출.
    const stripped = OUTBOUND_CLEAR_NEW_TAG ? stripNewTag(asset.history) : { history: asset.history, removed: false };
    // ★ 되돌린 위치를 바로잡을 때(locationOnly)는 **비고 꼬리를 다시 붙이지 않음** — tag 에 오늘 날짜가 들어가
    //   또 붙이면 비고에 출고 토막이 둘이 되어 ⓐ 반출 회수 입고의 "다시 나감" 판정(stockRules.reshippedAfterRecovery)과
    //   ⓑ `새기기`·`실재고체크완료` 배지 숨김(outboundClear)·오버홀 "다시 나감"(judge.reshippedAfterOverhaul)이 흔들립니다.
    //   (나간 기기 집계 lib/assetOutbound.ts 는 비고를 안 읽고 asset_movements 만 봅니다 — 아래 memo 주석 참고)
    const locationOnly = opts?.locationOnly === true;
    const history = already || locationOnly ? stripped.history : [stripped.history.trim(), tag].filter(Boolean).join(' / ');
    if (!already || stripped.removed) await updateInventoryAsset(id, { ...asset, location: '임대중', history }, asset);
    if (!already)
      await logAssetMovement({
        assetNumber: id,
        category: asset.category,
        fromLocation: null,
        toLocation: null,
        fromStatus: null,
        toStatus: null,
        // 바로잡기 줄은 **다른 머리말** — prepStockMemo 글자를 쓰면 parsePrepStockMemo 가 읽어 같은 보고를 두 번 셉니다.
        // (알고 감: 이 줄과 별개로 updateInventoryAsset 이 `위치 수정`(→ 임대중) 이력을 스스로 남겨서, 보낸 지 3일 넘어
        //  바로잡으면 그달 "나간 기기" 수가 1 늘어납니다 — 사람이 기기 수정 창에서 손으로 되돌릴 때와 같은 성질이라 안 막습니다)
        memo: locationOnly ? PREP_STOCK_REFIX_MEMO : prepStockMemo({ company: ctx.company, date: ctx.date, kind: ctx.kind }),
        what: whatOf(asset),
      });
    if (stripped.removed)
      // 지운 비고는 못 되돌리므로 흔적만 남김(나간 기기 집계는 안 셈 — 메모 모양이 다르고 위치 칸이 비어 있음)
      await logAssetMovement({
        assetNumber: id,
        category: asset.category,
        fromLocation: null,
        toLocation: null,
        fromStatus: null,
        toStatus: null,
        memo: OUTBOUND_NEW_TAG_MEMO,
      });
    // ③ 예약 풀기는 시트 쓰기가 끝난 뒤 — 실패해도 재고 반영은 성공 그대로.
    //   바로잡기(locationOnly)에서는 **부르지 않음** — 출고 때 이미 풀렸고, 그 사이 사람이 다음 고객용으로 걸어 둔 예약을 또 풀면 안 됩니다.
    if (!locationOnly) await releaseReservationAfterOutbound(id, asset);
    return { id, result: 'applied', message: '' };
  } catch (err) {
    console.error('[prep] 재고 위치 변경 실패:', id, err);
    // 2026-12-20 ③ 이후 재고는 앱 DB 가 원본 — '시트'라고 적으면 사람이 구글시트를 열어 보러 감(2026-12-29 신고)
    return { id, result: 'error', message: `IT재고에 못 썼어요(${sheetFailReason(err)})` };
  }
}

type StockState = { applied: string[]; issues: PrepStockIssues; issuesReady: boolean };

async function readStockState(reportId: string): Promise<StockState> {
  const supabase = createAdminClient();
  const full = await supabase.from(REPORTS_TABLE).select('stock_applied,stock_issues').eq('id', reportId).single();
  if (!full.error) {
    const r = full.data as { stock_applied: string[] | null; stock_issues: PrepStockIssues | null };
    return { applied: r.stock_applied ?? [], issues: r.stock_issues ?? {}, issuesReady: true };
  }
  if (!isMissingStockIssuesColumn(full.error)) throw new Error(`보고 읽기 실패: ${full.error.message}`);
  // SQL 실행 전 — 반영된 것만 적고, 못 한 것은 화면이 "기기 − stock_applied"로 셈
  const old = await supabase.from(REPORTS_TABLE).select('stock_applied').eq('id', reportId).single();
  if (old.error) throw new Error(`보고 읽기 실패: ${old.error.message}`);
  return { applied: (old.data as { stock_applied: string[] | null }).stock_applied ?? [], issues: {}, issuesReady: false };
}

/** 한 대씩 기록 — 중간에 끊겨도 다시 보낼 때 이미 바꾼 건 건너뜀(stock_applied), 못 한 건 이유(stock_issues). */
async function recordStockOutcome(reportId: string, o: StockOutcome): Promise<void> {
  const state = await readStockState(reportId);
  const applied = new Set(state.applied);
  const issues: PrepStockIssues = { ...state.issues };
  if (o.result === 'applied') {
    applied.add(o.id);
    delete issues[o.id];
  } else {
    if (!state.issuesReady) return; // 적을 칸이 없음 — 화면은 "기기 − stock_applied"로 셈
    issues[o.id] = { reason: o.result, message: o.message, at: new Date().toISOString() };
  }
  const patch = state.issuesReady ? { stock_applied: [...applied], stock_issues: issues } : { stock_applied: [...applied] };
  const { error } = await createAdminClient().from(REPORTS_TABLE).update(patch).eq('id', reportId);
  if (error) throw new Error(`반영 결과 저장 실패: ${error.message}`);
}

/** 다시 시도하는 번호의 예전 이유는 먼저 지움 — 창이 옛 결과 대신 "처리 중"으로 보게(새 결과가 곧 적힘). */
async function clearStockIssues(reportId: string, ids: string[]): Promise<void> {
  const state = await readStockState(reportId);
  if (!state.issuesReady || !ids.some((id) => state.issues[id])) return;
  const issues: PrepStockIssues = { ...state.issues };
  for (const id of ids) delete issues[id];
  const { error } = await createAdminClient().from(REPORTS_TABLE).update({ stock_issues: issues }).eq('id', reportId);
  if (error) throw new Error(`예전 반영 결과 지우기 실패: ${error.message}`);
}

/**
 * opts.refix = **되돌린 위치를 바로잡을 자산번호**(비고 꼬리를 다시 안 붙임 — applyStockUnit locationOnly).
 * opts.inv   = 이미 읽어 둔 IT재고 "지금 값"(refix 를 서버에서 검사하며 읽은 것 재사용 — 읽기 1회 유지).
 * 둘 다 안 넘기면 지금까지와 **같은 동작**입니다.
 */
async function applyStockForReport(
  reportId: string,
  ids: string[],
  ctx: StockContext,
  opts?: { refix?: ReadonlySet<string>; inv?: PrepStockRead },
): Promise<StockOutcome[]> {
  const out: StockOutcome[] = [];
  // 예전 이유 지우기는 화면 표시용 — 실패해도 재고 반영(본 일)은 그대로 하고, 새 결과가 옛 이유를 덮어씀
  try {
    await clearStockIssues(reportId, ids);
  } catch (err) {
    console.error('[prep] 예전 반영 결과 지우기 실패(반영은 계속):', reportId, err);
  }
  const unique = [...new Set(ids)];
  // ③ W-E1 ⓑ — IT재고는 **이 보고에 한 번만** 읽습니다. 읽기가 통째로 실패하면 기기마다 '못 읽음'으로 적고 계속
  let inv: PrepStockRead;
  if (opts?.inv) {
    inv = opts.inv; // refix 검사에서 방금 읽은 것(같은 보고 안 — 읽기 횟수 그대로)
  } else {
    try {
      inv = await findPrepAssets(unique);
    } catch (err) {
      console.error('[prep] IT재고 읽기 실패(기기마다 못 읽음으로 적음):', err instanceof Error ? err.name : 'unknown');
      inv = { found: new Map(), readFailed: true };
    }
  }
  for (const id of unique) {
    const o = await applyStockUnit(id, ctx, inv, opts?.refix?.has(id) ? { locationOnly: true } : undefined);
    try {
      await recordStockOutcome(reportId, o);
    } catch (err) {
      console.error('[prep] 재고 반영 결과 저장 실패:', id, err);
      o.recordError = err instanceof Error ? err.message : String(err);
    }
    out.push(o);
  }
  return out;
}

/**
 * 재고 반영 상태만 다시 읽기(완료 보고 창이 발송 뒤 몇 초마다 확인) — 사진 항목은 안 읽음.
 *
 * `opts.withLocations` 를 켜면 **반영한 뒤 사람이 위치를 되돌린 기기**(drifts)까지 서버가 찾아 줍니다(2026-12-29).
 * ★ 이 옵션은 **창을 열 때 1번 · 사람이 [재고 다시 반영]을 눌렀을 때만** — 발송 직후 3초마다 도는 폴링에는 붙이지 마세요
 *   (lib/inventory/readSource.ts 의 "폴링 금지" 약속 · Supabase 전송량). 기본값은 꺼짐이라 폴링은 지금까지와 같이 DB 한 줄만 읽습니다.
 * 판정은 서버에서 끝냅니다 — 지금 위치·상태·**비고**를 봐야 해서, 그 값들을 브라우저로 보내지 않으려고요.
 * `driftsFailed` = IT재고를 못 읽어 **확인을 못 함**(어긋남 0과 다릅니다 — 화면이 갈라서 알림).
 */
export async function getPrepStock(
  eventId: string,
  opts?: { withLocations?: boolean },
): Promise<Result<{ report: PrepReport | null; drifts?: PrepStockDrift[]; driftsFailed?: boolean }>> {
  await requireUser();
  const supabase = createAdminClient();
  const { data, error } = await supabase.from(REPORTS_TABLE).select('*').eq('event_id', eventId).maybeSingle();
  if (error) return { ok: false, error: error.message };
  const report = data ? toReport(data as ReportRow) : null;
  if (!opts?.withLocations || !report || report.stockApplied.length === 0) return { ok: true, report };
  try {
    const { data: ev, error: evError } = await supabase.from(CALENDAR_TABLE).select('date,title').eq('id', eventId).maybeSingle();
    const evRow = (ev ?? null) as { date: string; title: string } | null;
    // 일정을 못 읽으면 기준 날짜를 몰라 판정 자체를 못 함 → 어긋남을 "없다"고 말하지 않고 "확인 못 했어요"로.
    // (drifts: [] 만 돌려주면 화면이 ✅ n대 모두 바꿨어요 초록 글을 띄워 거짓이 됨 — 2026-12-29 연동희)
    if (evError || !evRow) return { ok: true, report, drifts: [], driftsFailed: true };
    const applied = stockTargetIds(eventKindOf(evRow.title), report.units).filter((id) => report.stockApplied.includes(id));
    if (!applied.length) return { ok: true, report, drifts: [] };
    const inv = await findPrepAssets(applied);
    return {
      ok: true,
      report,
      drifts: driftsFrom({ applied, inv, sentAt: report.sentAt, eventDate: evRow.date }),
      driftsFailed: inv.readFailed,
    };
  } catch (err) {
    console.warn('[prep] 되돌려진 기기 확인 실패:', err instanceof Error ? err.name : 'unknown');
    return { ok: true, report, drifts: [], driftsFailed: true };
  }
}

/**
 * "재고 다시 반영" — 아직 IT재고에 반영 안 된 기기만 지금 바로 다시(카톡은 안 보냄). 발송 때와 같은 반영 함수,
 * stock_applied 에 있는 번호는 건너뜀. skip = 이번에 창에서 이미 시도한 번호(같은 번호를 되풀이하지 않게).
 * 한 번에 최대 6대(한 대에 시트 3번 — 응답이 30초를 안 넘게). 남으면(remaining) 창이 이어서 부름.
 *
 * `opts.refix` = **반영한 뒤 사람이 위치를 되돌린 기기**(2026-12-29) — stock_applied 거르기에서 빼서 다시 대상이 되게.
 * ★ 화면 말을 믿지 않습니다 — 정말 stock_applied 에 있고 `driftsFrom`(기간 14일·판매/폐기·정상 회수까지 봄)이
 *   어긋남이라고 할 때만 통과하고, 아니면 `refixSkipped` 로 돌려줍니다(조용히 다른 기기를 대신 돌리지 않음).
 * ★ **refix 를 보내면 그 기기들만** batch 에 듭니다 — 아직 반영 안 된 기기가 6대 넘어도 누른 기기가 꼭 이번에 처리돼요.
 *   refix 를 안 보내면 지금까지와 **같은 동작**(targets 차례로 앞 6대).
 */
export async function retryPrepStock(
  eventId: string,
  skip: string[] = [],
  opts?: { refix?: string[] },
): Promise<Result<{ outcomes: StockOutcome[]; remaining: number; refixSkipped?: string[] }>> {
  await requireUser();
  try {
    const supabase = createAdminClient();
    const { data: rep, error } = await supabase.from(REPORTS_TABLE).select('*').eq('event_id', eventId).maybeSingle();
    if (error) return { ok: false, error: error.message };
    if (!rep) return { ok: false, error: '완료 보고가 아직 없어요.' };
    const report = rep as ReportRow;
    const { data: ev, error: evError } = await supabase.from(CALENDAR_TABLE).select('date,title').eq('id', eventId).single();
    if (evError) return { ok: false, error: evError.message };
    const evRow = ev as { date: string; title: string };
    const kind = eventKindOf(evRow.title);
    if (kind === '철수') return { ok: false, error: '철수 건은 IT재고 위치를 바꾸지 않아요.' };
    const done = new Set(report.stock_applied ?? []);
    const tried = new Set(skip);
    const targets = stockTargetIds(kind, report.units ?? []);

    // ── 되돌린 위치 바로잡기(refix) — 서버가 지금 위치·상태·비고를 읽어 스스로 판단 ──
    const wanted = [...new Set((opts?.refix ?? []).map((s) => String(s ?? '').trim().toUpperCase()).filter(Boolean))];
    const refixMode = wanted.length > 0;
    const asked = wanted.filter((id) => done.has(id) && targets.includes(id) && !tried.has(id));
    let refix = new Set<string>();
    let inv: PrepStockRead | undefined;
    if (asked.length) {
      try {
        inv = await findPrepAssets(asked);
      } catch (err) {
        console.error('[prep] 되돌려진 기기 확인 실패(바로잡기 안 함):', err instanceof Error ? err.name : 'unknown');
        inv = { found: new Map(), readFailed: true };
      }
      refix = new Set(
        driftsFrom({ applied: asked, inv, sentAt: report.sent_at, eventDate: evRow.date }).map((d) => d.id),
      );
    }

    // refix 를 보냈으면 **그 기기들만** — 안 보냈으면 예전 그대로(아직 반영 안 된 기기 차례로)
    const pending = refixMode
      ? targets.filter((id) => refix.has(id))
      : targets.filter((id) => !done.has(id) && !tried.has(id));
    const batch = pending.slice(0, 6);
    const outcomes = batch.length
      ? await applyStockForReport(report.id, batch, { company: report.company, date: evRow.date, kind }, { refix, inv })
      : [];
    const refixSkipped = refixMode ? wanted.filter((id) => !refix.has(id)) : undefined;
    return { ok: true, outcomes, remaining: pending.length - batch.length, ...(refixSkipped?.length ? { refixSkipped } : {}) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** 공개 앨범 뷰어(/album?id=)용 — 로그인 없이 사진만. */
export async function getAlbum(id: string): Promise<{ title: string; date: string; photos: PrepPhoto[] } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = createAdminClient();
  const { data } = await supabase.from(REPORTS_TABLE).select('company,model,photos,event_id').eq('id', id).maybeSingle();
  if (!data) return null;
  const r = data as { company: string; model: string; photos: PrepPhoto[]; event_id: string };
  const { data: ev } = await supabase.from(CALENDAR_TABLE).select('date').eq('id', r.event_id).maybeSingle();
  return { title: [r.company, r.model].filter(Boolean).join(' · ') || '출고 준비 사진', date: (ev as { date?: string } | null)?.date ?? '', photos: r.photos ?? [] };
}

/** 카톡은 이미 나갔는데 "발송 완료"가 저장되지 않은 보고를 발송됨으로 표시(카톡 다시 안 보냄). */
export async function markPrepReportSent(eventId: string): Promise<Result> {
  await requireUser();
  const report = await ensureReport(eventId);
  if (report.sent_at) return { ok: true };
  const { error } = await createAdminClient()
    .from(REPORTS_TABLE)
    .update({ sent_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', report.id);
  return error ? { ok: false, error: error.message } : { ok: true };
}
