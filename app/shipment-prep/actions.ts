'use server';

import { getEventWithEtag, isNaverCalDavConfigured, putEventByHref, rewriteSummaryTags } from '@/lib/naverCaldav';
import { syncNaverCalendars } from '@/lib/naverCalendarSync';
import {
  applyPrepStage,
  eventKindOf,
  guessCompany,
  isItPrepTarget,
  isMissingStockIssuesColumn,
  parseEventTitle,
  parseItemsFromMemo,
  prepStockView,
  prepTitleTags,
  type PrepChecks,
  type PrepStage,
  type PrepStockIssues,
  type PrepUnit,
} from '@/lib/shipmentPrep';
import { CALENDAR_TABLE, createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import {
  EMPTY_CONSIGN_PREP,
  consignPrepOf,
  eventDeliveryHints,
  isMissingConsignPrepColumn,
  whoGoes,
  withLinkedEventTitle,
  type ConsignPrep,
  type ConsignPrepState,
  type DeliveryHints,
} from '@/lib/salesConfirms/deliveryMode';
import { readDeliveryModes, salesDeliveryHints } from '@/lib/salesConfirms/listQuery';
import { readEventConfirmBadges, saveComputedAutoLink } from '@/lib/salesConfirms/prepLink';
import type { PrepConfirmBadgeItem } from '@/lib/salesConfirms/types';
import { requireUser } from '@/lib/auth/session';

const PREP_EVENTS_TABLE = 'it_prep_events';
const PREP_PEOPLE_TABLE = 'it_prep_people';
const PREP_REPORTS_TABLE = 'it_prep_reports';
const SYNC_STATE_TABLE = 'it_naver_sync_state';

export type PrepEventRow = {
  id: string;
  date: string;
  time: string;
  createdAt: string;
  title: string;
  description: string;
  location: string;
  company: string;
  kind: string;
  items: string[];
  naverUid: string | null;
  prepChecks: PrepChecks;
  reportSent: boolean;
  photoCount: number;
  /** 보낸 보고 중 IT재고 위치를 못 바꾼 기기 수(IT재고에 없음·실패·끊김) — 0이면 문제 없음 */
  stockProblem: number;
  /**
   * (2026-12-10) 택배·퀵·★·위탁·앞머리글 — 제목만으로(eventDeliveryHints). 누가 가는지는 화면·홈이
   * whoGoes(delivery, consignPrep.value) 로 계산(단추를 누르면 consignPrep 만 바뀜).
   */
  delivery: DeliveryHints;
  /** 이 일정에 저장한 "누가 가는지"(it_prep_events consign_prep·_by·_at). SQL 블록 W 전이면 columnMissing(단추 잠금, ★ 기본값대로) */
  consignPrep: ConsignPrepState;
};

export type PrepListResult = { ok: true; events: PrepEventRow[] } | { ok: false; error: string };

function ymdOffset(days: number): string {
  const d = new Date(Date.now() + 9 * 3600_000); // KST
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

type PrepEventDbRow = {
  event_id: string;
  prep_checks: PrepChecks | null;
  consign_prep?: string | null;
  consign_prep_by?: string | null;
  consign_prep_at?: string | null;
};

/**
 * it_prep_events 줄(준비 체크 + 누가 가는지). SQL 블록 W 전(DM7 — 42703/PGRST204 + 칸 이름 consign_prep)이면 옛 칸으로 한 번 더 →
 * columnMissing(저장값 '' = ★ 기본값대로). 그 밖 오류는 error 로 돌려줌(부르는 쪽이 정함). 'use server' 파일이라 export 안 함.
 */
async function loadPrepRows(
  supabase: ReturnType<typeof createAdminClient>,
  ids: string[],
): Promise<{ rows: PrepEventDbRow[]; columnMissing: boolean; error: { code?: string; message?: string } | null }> {
  const full = await supabase
    .from(PREP_EVENTS_TABLE)
    .select('event_id,prep_checks,consign_prep,consign_prep_by,consign_prep_at')
    .in('event_id', ids);
  if (!full.error) return { rows: (full.data ?? []) as unknown as PrepEventDbRow[], columnMissing: false, error: null };
  if (!isMissingConsignPrepColumn(full.error)) return { rows: [], columnMissing: false, error: full.error };
  const old = await supabase.from(PREP_EVENTS_TABLE).select('event_id,prep_checks').in('event_id', ids);
  if (old.error) return { rows: [], columnMissing: true, error: old.error };
  return { rows: (old.data ?? []) as unknown as PrepEventDbRow[], columnMissing: true, error: null };
}

/** 별표(네이버 ★ 또는 앱 ⭐) 일정 중 IT 출고 대상만 — 네이버 목록 순서(날짜 → 시각(종일 먼저) → 등록순). */
export async function listPrepEvents(): Promise<PrepListResult> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase 설정이 필요해요.' };
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from(CALENDAR_TABLE)
    .select('id,date,time,created_at,title,description,location,naver_uid,important,naver_important')
    .or('naver_important.eq.true,important.eq.true')
    .gte('date', ymdOffset(-14))
    .lte('date', ymdOffset(60))
    .limit(1000);
  if (error) {
    if (/naver_important/.test(error.message)) {
      return { ok: false, error: 'DB 준비가 안 됐어요 — supabase/shipment_prep_schema.sql 을 먼저 실행해주세요.' };
    }
    return { ok: false, error: error.message };
  }
  type Row = {
    id: string; date: string; time: string; created_at: string; title: string; description: string;
    location: string; naver_uid: string | null;
  };
  const rows = ((data ?? []) as Row[]).filter((r) => isItPrepTarget(r.title, r.description));
  rows.sort(
    (a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '') || a.created_at.localeCompare(b.created_at),
  );

  const ids = rows.map((r) => r.id);
  type ReportBrief = {
    event_id: string;
    sent_at: string | null;
    photos: unknown[];
    units: PrepUnit[] | null;
    stock_applied: string[] | null;
    stock_issues?: PrepStockIssues | null;
    updated_at: string | null;
  };
  // 재고 반영 결과(stock_issues)도 같이 — SQL 실행 전이라 칸이 없을 때만 그 칸 빼고 다시 읽음
  const loadReports = async () => {
    const cols = 'event_id,sent_at,photos,units,stock_applied,updated_at';
    const full = await supabase.from(PREP_REPORTS_TABLE).select(`${cols},stock_issues`).in('event_id', ids);
    if (!isMissingStockIssuesColumn(full.error)) return full;
    return supabase.from(PREP_REPORTS_TABLE).select(cols).in('event_id', ids);
  };
  const [prepRes, reportRes] = ids.length
    ? await Promise.all([loadPrepRows(supabase, ids), loadReports()])
    : [{ rows: [], columnMissing: false, error: null }, { data: [] }];
  if (prepRes.error) {
    console.warn('[shipment-prep] 출고 준비 기록 읽기 실패', prepRes.error.code ?? 'unknown');
    return { ok: false, error: '출고 준비 기록을 못 읽었어요 — 잠시 뒤 다시 열어 주세요.' };
  }
  const checksById = new Map(prepRes.rows.map((r) => [r.event_id, (r.prep_checks ?? {}) as PrepChecks]));
  const consignById = new Map(prepRes.rows.map((r) => [r.event_id, consignPrepOf(r, prepRes.columnMissing)]));
  const noConsign = prepRes.columnMissing ? consignPrepOf(null, true) : EMPTY_CONSIGN_PREP;
  const reportById = new Map(((reportRes.data ?? []) as unknown as ReportBrief[]).map((r) => [r.event_id, r]));

  return {
    ok: true,
    events: rows.map((r) => {
      const rep = reportById.get(r.id);
      return {
        id: r.id,
        date: r.date,
        time: r.time ?? '',
        createdAt: r.created_at,
        title: r.title,
        description: r.description ?? '',
        location: r.location ?? '',
        company: guessCompany(r.title),
        kind: eventKindOf(r.title),
        items: (() => {
          const fromTitle = parseEventTitle(r.title).items;
          return fromTitle.length ? fromTitle : parseItemsFromMemo(r.description ?? '');
        })(),
        naverUid: r.naver_uid,
        prepChecks: checksById.get(r.id) ?? {},
        delivery: eventDeliveryHints(r.title),
        consignPrep: consignById.get(r.id) ?? noConsign,
        reportSent: !!rep?.sent_at,
        photoCount: Array.isArray(rep?.photos) ? rep!.photos.length : 0,
        stockProblem: rep
          ? prepStockView({
              kind: eventKindOf(r.title),
              units: rep.units ?? [],
              applied: rep.stock_applied ?? [],
              issues: rep.stock_issues ?? {},
              attempted: !!rep.sent_at || (rep.stock_applied ?? []).length > 0 || Object.keys(rep.stock_issues ?? {}).length > 0,
              updatedAt: rep.updated_at,
            }).problemCount
          : 0,
      };
    }),
  };
}

/**
 * 4-2: 일정 하나의 출고 준비 줄 — 확인서 상세에서 완료 보고 창(PrepReportModal)을 열 때. listPrepEvents 한 줄과 같은 모양·같은 계산
 * (listPrepEvents 는 안 바꿈 — 홈도 씀). ★·IT 거르기 없음: 연결된 일정이면 ★ 가 없어도 보고는 열림(설계 위험 10). 읽기만.
 */
export async function getPrepEventRow(eventId: string): Promise<{ ok: true; event: PrepEventRow } | { ok: false; error: string }> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase 설정이 필요해요.' };
  const id = String(eventId ?? '').trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return { ok: false, error: '출고 일정을 못 찾았어요 — 새로고침해 주세요.' };
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from(CALENDAR_TABLE)
    .select('id,date,time,created_at,title,description,location,naver_uid')
    .eq('id', id)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: '출고 일정을 못 찾았어요 — 네이버에서 지워졌을 수 있어요. 새로고침해 주세요.' };
  const r = data as {
    id: string; date: string; time: string | null; created_at: string; title: string; description: string | null;
    location: string | null; naver_uid: string | null;
  };
  type ReportBrief = {
    sent_at: string | null;
    photos: unknown[];
    units: PrepUnit[] | null;
    stock_applied: string[] | null;
    stock_issues?: PrepStockIssues | null;
    updated_at: string | null;
  };
  // 재고 반영 결과(stock_issues)도 같이 — SQL 실행 전이라 칸이 없을 때만 그 칸 빼고 다시 읽음(listPrepEvents 와 같게)
  const cols = 'sent_at,photos,units,stock_applied,updated_at';
  const [prepRes, reportRes] = await Promise.all([
    loadPrepRows(supabase, [id]),
    supabase
      .from(PREP_REPORTS_TABLE)
      .select(`${cols},stock_issues`)
      .eq('event_id', id)
      .maybeSingle()
      .then(async (full) => (isMissingStockIssuesColumn(full.error) ? await supabase.from(PREP_REPORTS_TABLE).select(cols).eq('event_id', id).maybeSingle() : full)),
  ]);
  if (prepRes.error) return { ok: false, error: prepRes.error.message ?? '출고 준비 기록을 못 읽었어요 — 잠시 뒤 다시 해 주세요.' };
  if (reportRes.error) return { ok: false, error: reportRes.error.message };
  const prepRow = prepRes.rows[0] ?? null;
  const rep = (reportRes.data ?? null) as unknown as ReportBrief | null;
  const title = r.title ?? '';
  return {
    ok: true,
    event: {
      id: r.id,
      date: r.date,
      time: r.time ?? '',
      createdAt: r.created_at,
      title,
      description: r.description ?? '',
      location: r.location ?? '',
      company: guessCompany(title),
      kind: eventKindOf(title),
      items: (() => {
        const fromTitle = parseEventTitle(title).items;
        return fromTitle.length ? fromTitle : parseItemsFromMemo(r.description ?? '');
      })(),
      naverUid: r.naver_uid,
      prepChecks: (prepRow?.prep_checks ?? {}) as PrepChecks,
      delivery: eventDeliveryHints(title),
      consignPrep: prepRow ? consignPrepOf(prepRow, prepRes.columnMissing) : prepRes.columnMissing ? consignPrepOf(null, true) : EMPTY_CONSIGN_PREP,
      reportSent: !!rep?.sent_at,
      photoCount: Array.isArray(rep?.photos) ? rep!.photos.length : 0,
      stockProblem: rep
        ? prepStockView({
            kind: eventKindOf(title),
            units: rep.units ?? [],
            applied: rep.stock_applied ?? [],
            issues: rep.stock_issues ?? {},
            attempted: !!rep.sent_at || (rep.stock_applied ?? []).length > 0 || Object.keys(rep.stock_issues ?? {}).length > 0,
            updatedAt: rep.updated_at,
          }).problemCount
        : 0,
    },
  };
}

export type TitleTagResult = { ok: true; title?: string; skipped?: string } | { ok: false; error: string };

/** 담당자 단계 체크 저장(DB만 — 빠르게). */
export async function setPrepStage(
  eventId: string,
  person: string,
  stage: PrepStage,
  on: boolean,
): Promise<{ ok: true; checks: PrepChecks } | { ok: false; error: string }> {
  await requireUser();
  const supabase = createAdminClient();
  const { data: cur } = await supabase.from(PREP_EVENTS_TABLE).select('prep_checks').eq('event_id', eventId).maybeSingle();
  const checks = applyPrepStage(((cur as { prep_checks?: PrepChecks } | null)?.prep_checks ?? {}) as PrepChecks, person, stage, on, new Date().toISOString());
  const { error } = await supabase
    .from(PREP_EVENTS_TABLE)
    .upsert({ event_id: eventId, prep_checks: checks, updated_at: new Date().toISOString() }, { onConflict: 'event_id' });
  if (error) return { ok: false, error: `저장 실패: ${error.message}` };
  // 네이버 제목 태그는 /api/shipment-prep/title-tag 로 따로(버튼 응답을 붙잡지 않게).
  return { ok: true, checks };
}

export type ConsignPrepResult = { ok: true; state: ConsignPrepState } | { ok: false; error: string; columnMissing?: boolean };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MSG_CONSIGN_EVENT_GONE = '출고 일정을 못 찾았어요 — 네이버에서 지워졌을 수 있어요. 새로고침해 주세요.';
const MSG_CONSIGN_FAIL = '저장하지 못했어요 — 잠시 뒤 다시 해 주세요.';

/**
 * (2026-12-10 DM5~DM9) 위탁·★ 일정은 누가 가는지 — [우리가 가요] 'ours' · [상대방이 가요] 'consignor' · [기본값으로] ''(제목 ★ 대로).
 * 출고 준비 리스트·확인서 상세 단추가 부름. 쓰는 것은 it_prep_events 의 consign_prep·_by·_at·updated_at 네 칸뿐(DM6 upsert —
 * 줄이 없으면 새 줄(prep_checks 기본 {}), 있으면 prep_checks 안 건드림). 네이버·시트·카톡 쓰기 0, syncPrepTitleTag·revalidatePath 안 부름.
 *   ① 서버가 고를 수 있는 건인지 다시 판정(DM4): 일정 제목(★·위탁 구분 칸·★ 건의 위탁사) → 아니면 이 일정에 이어진 확인서(저장 연결·화면 계산 자동)의
 *      위탁사 칸. 아니면 거절. '' (기본값으로 되돌리기)는 판정 없이 받음(남은 저장값을 지우는 것뿐).
 *   ② upsert. SQL 블록 W 전(칸 없음 — 42703/PGRST204 + consign_prep)이면 columnMissing.
 *   ③ 화면 계산 자동 연결(computed)인 확인서는 'auto' 로 굳힘(DM9 — saveComputedAutoLink, 최선노력: 실패는 로그 code 만, 단추는 성공).
 * 로그인 전이라 누구나 부를 수 있음(다른 출고 준비 액션과 같음) — 누가·언제를 남김. 로그는 code 만.
 */
export async function setConsignPrep(eventId: string, who: ConsignPrep, actor: string): Promise<ConsignPrepResult> {
  await requireUser();
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase 설정이 필요해요.' };
  const id = String(eventId ?? '').trim().toLowerCase();
  if (!UUID_RE.test(id)) return { ok: false, error: MSG_CONSIGN_EVENT_GONE };
  if (who !== '' && who !== 'ours' && who !== 'consignor') return { ok: false, error: '고를 수 없는 값이에요 — 새로고침해 주세요.' };
  const name = String(actor ?? '').trim().slice(0, 40);
  if (!name) return { ok: false, error: '누가 고르는지 이름을 먼저 골라 주세요.' };
  const supabase = createAdminClient();

  // 이 일정에 이어진 확인서(저장 연결 + 화면 계산 자동) — ①의 확인서 쪽 판정과 ③에 씀. 한 번만 읽음
  let linked: PrepConfirmBadgeItem[] | null = null;
  const readLinked = async (): Promise<PrepConfirmBadgeItem[]> => {
    if (linked === null) linked = ((await readEventConfirmBadges([id]))[id]?.linked ?? []).filter((it) => !!it.link && !it.other);
    return linked;
  };

  let state: ConsignPrepState;
  try {
    const { data: ev, error: evError } = await supabase.from(CALENDAR_TABLE).select('id,title').eq('id', id).maybeSingle();
    if (evError) throw evError;
    if (!ev) return { ok: false, error: MSG_CONSIGN_EVENT_GONE };
    const title = (ev as { title: string | null }).title ?? '';

    // ① DM4 다시 판정
    if (who !== '' && !whoGoes(eventDeliveryHints(title), '').askable) {
      const items = await readLinked();
      let askable = false;
      if (items.length) {
        const modes = await readDeliveryModes(
          supabase,
          items.map((it) => it.confirmId),
        );
        if (modes.failed) return { ok: false, error: '이어진 확인서를 못 읽어서 확인하지 못했어요 — 잠시 뒤 다시 해 주세요.' };
        askable = items.some((it) => {
          const h = salesDeliveryHints({ id: it.confirmId, type: it.type }, modes.map.get(it.confirmId)?.fields);
          return whoGoes(h, '').askable || whoGoes(withLinkedEventTitle(h, title), '').askable;
        });
      }
      if (!askable) return { ok: false, error: '위탁이나 ★ 건이 아니라서 고를 수 없어요 — 새로고침해 주세요.' };
    }

    // ② DM6 upsert — 이 네 칸 + event_id 만
    const at = new Date().toISOString();
    const { data, error } = await supabase
      .from(PREP_EVENTS_TABLE)
      .upsert({ event_id: id, consign_prep: who, consign_prep_by: name, consign_prep_at: at, updated_at: at }, { onConflict: 'event_id' })
      .select('event_id,consign_prep,consign_prep_by,consign_prep_at')
      .single();
    if (error) {
      if (isMissingConsignPrepColumn(error)) return { ok: false, columnMissing: true, error: 'SQL 블록 W 실행 전이라 아직 고를 수 없어요' };
      if (error.code === '23503') return { ok: false, error: MSG_CONSIGN_EVENT_GONE };
      throw error;
    }
    state = consignPrepOf(data);
  } catch (err) {
    console.warn('[shipment-prep] 누가 가는지 저장 실패', (err as { code?: string } | null)?.code ?? 'unknown');
    return { ok: false, error: MSG_CONSIGN_FAIL };
  }

  // ③ DM9 — 화면 계산 자동 연결을 'auto' 로 굳힘(최선노력)
  try {
    for (const it of await readLinked()) {
      if (it.link !== 'computed') continue;
      try {
        await saveComputedAutoLink(it.confirmId, id, name);
      } catch (err) {
        console.warn('[shipment-prep] 누가 가는지 — 자동 연결 굳히기 실패', (err as { code?: string } | null)?.code ?? 'unknown');
      }
    }
  } catch (err) {
    console.warn('[shipment-prep] 누가 가는지 — 이어진 확인서 읽기 실패', (err as { code?: string } | null)?.code ?? 'unknown');
  }
  return { ok: true, state };
}

/** 네이버 일정 제목 앞에 "이름오버홀/준비중/완료" 반영 — 원본 Edge Function prep_tag 이식. */
export async function syncPrepTitleTag(eventId: string): Promise<TitleTagResult> {
  await requireUser();
  try {
    if (!isNaverCalDavConfigured()) return { ok: true, skipped: '네이버 연동 설정 없음' };
    const supabase = createAdminClient();
    // (2026-12-10 연동 검사 조건 A) 준비 단추 기록(사람 키)이 하나도 없는 일정은 네이버를 읽기 전에 끝냄 — '누가 가는지'(consign_prep)만 있는 줄이
    // 통합 캘린더 제목 수정·복제본 정리에서 여기로 와도 제목의 담당자 태그(우리·백오피스)를 지우지 않게. 판단은 키 개수(체크를 다 끈 줄은 예전처럼 태그 지움).
    const { data: prepHead, error: prepHeadError } = await supabase.from(PREP_EVENTS_TABLE).select('prep_checks').eq('event_id', eventId).maybeSingle();
    if (prepHeadError) return { ok: false, error: '출고 준비 기록을 못 읽었어요 — 잠시 뒤 다시 시도해주세요.' };
    if (Object.keys((prepHead as { prep_checks?: PrepChecks | null } | null)?.prep_checks ?? {}).length === 0) {
      return { ok: true, skipped: '출고 준비 담당자 기록 없음' };
    }
    const { data: ev } = await supabase.from(CALENDAR_TABLE).select('naver_uid,title').eq('id', eventId).maybeSingle();
    const uid = (ev as { naver_uid: string | null } | null)?.naver_uid;
    if (!uid) return { ok: true, skipped: '네이버에서 온 일정이 아님' };

    const { data: hrefRows } = await supabase.from(SYNC_STATE_TABLE).select('href').eq('uid', uid);
    const href = ((hrefRows ?? []) as { href: string }[])[0]?.href;
    if (!href) return { ok: false, error: '네이버 일정 주소를 아직 몰라요 (동기화 후 다시 시도해주세요)' };

    const [{ data: prep }, { data: people }] = await Promise.all([
      supabase.from(PREP_EVENTS_TABLE).select('prep_checks').eq('event_id', eventId).maybeSingle(),
      supabase.from(PREP_PEOPLE_TABLE).select('name'),
    ]);
    const checks = ((prep as { prep_checks?: PrepChecks } | null)?.prep_checks ?? {}) as PrepChecks;
    const tags = prepTitleTags(checks);
    // 우리 담당자 이름 태그만 지우고 붙입니다(백오피스 담당자 태그는 그대로).
    const names = [...new Set([...Object.keys(checks), ...((people ?? []) as { name: string }[]).map((p) => p.name)])].filter(Boolean);

    for (let attempt = 0; attempt < 2; attempt++) {
      const { ics, etag } = await getEventWithEtag(href);
      const next = rewriteSummaryTags(ics, names, tags);
      if (!next) return { ok: true };
      const r = await putEventByHref(href, next.ics, etag);
      if (r === 'conflict') continue; // 그 사이 누가 고침 → 다시 읽어서 재시도
      await supabase.from(CALENDAR_TABLE).update({ title: next.title.slice(0, 300) }).eq('id', eventId);
      return { ok: true, title: next.title };
    }
    return { ok: false, error: '다른 사람이 동시에 고쳐서 수정하지 못했어요. 다시 시도해주세요.' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

let lastFullSync = 0;

/** 화면을 열어두면 60초마다 호출 — 네이버 → 통합캘린더 동기화. */
export async function triggerPrepSync(): Promise<{ ok: boolean; error?: string; results?: unknown }> {
  await requireUser();
  try {
    // ctag가 별표·완료 같은 속성 변경에 안 바뀔 수 있어, 5분에 한 번은 ctag와 무관하게 전체 대조.
    const full = Date.now() - lastFullSync > 5 * 60_000;
    if (full) lastFullSync = Date.now();
    const r = await syncNaverCalendars(full);
    return r.ok ? { ok: true, results: 'results' in r ? r.results : undefined } : { ok: false, error: 'error' in r ? r.error : '' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── 담당자 관리 ──────────────────────────────────────────────

export type PrepPerson = { name: string; sortOrder: number; isActive: boolean };

export async function listPrepPeople(): Promise<PrepPerson[]> {
  await requireUser();
  const supabase = createAdminClient();
  const { data } = await supabase.from(PREP_PEOPLE_TABLE).select('name,sort_order,is_active').order('sort_order').order('name');
  return ((data ?? []) as { name: string; sort_order: number; is_active: boolean }[]).map((p) => ({
    name: p.name,
    sortOrder: p.sort_order,
    isActive: p.is_active,
  }));
}

export async function savePrepPeople(people: PrepPerson[]): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireUser();
  const supabase = createAdminClient();
  const clean = people
    .map((p, i) => ({ name: p.name.trim(), sort_order: i, is_active: p.isActive }))
    .filter((p) => p.name);
  const { data: existing } = await supabase.from(PREP_PEOPLE_TABLE).select('name');
  const keep = new Set(clean.map((p) => p.name));
  const removed = ((existing ?? []) as { name: string }[]).map((r) => r.name).filter((n) => !keep.has(n));
  if (removed.length) await supabase.from(PREP_PEOPLE_TABLE).delete().in('name', removed);
  if (clean.length) {
    const { error } = await supabase.from(PREP_PEOPLE_TABLE).upsert(clean, { onConflict: 'name' });
    if (error) return { ok: false, error: error.message };
  }
  return { ok: true };
}
