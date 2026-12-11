import 'server-only';
import { createAdminClient, isSupabaseConfigured, ITAS_TICKETS_TABLE, ITAS_WORK_TABLE } from '@/lib/supabase/server';
import { kstYmd, shiftYmd } from './normalize';
import { maskPhones } from './rules';
import { isSkippedResult, pickFirst, scoreCase, summarizeSimilar, termsOf, type SimilarCand, type SimilarHit, type SimilarSummary } from './similar';
import { SYMPTOM_TAGS } from './symptomTerms';
import { pickChecklists } from './checklistPick';
import { CHECKLIST_TEMPLATES } from './checklists';

/*
 * ITAS ③-a 비슷한 지난 접수 읽기 — 읽기만(쓰기·CS·시트·카톡·네이버 호출 0). 설계 docs/tasks/2026-12-10-itas-stage3.md §5-2.
 * 상세가 열릴 때 1번 + 🔄 만 부름(받기·저장·폴링에 안 붙임). 읽는 양: 후보 최대 300 + 같은 기기 10 + 처리 2차 30.
 * select 는 필요한 칸만 — 증상 원문·연락처·주소·jsonb 통째는 안 읽음(처리여부·처리내용은 ->> 한 칸씩). 화면으로 가는 글은 전화 꼴을 가림.
 * 로그엔 code·건수만.
 */

const DAYS = 365;
const CAND_LIMIT = 300;
const DEVICE_LIMIT = 10;
const WORK_TOP = 25;
const SHOW_MAX = 8; // 화면 카드 최대(3건 먼저 + 더 보기 — 설계 2026-12-11 N18). AI 근거는 opts.max(1~12)로 따로
const OPTS_MAX_CAP = 12;
const MAX_QUERY_TERMS = 8;

type Supa = ReturnType<typeof createAdminClient>;
type DbError = { code?: string | null } | null | undefined;

export type ItasSimilarResult =
  | {
      ok: true;
      terms: { tags: string[]; labels: string[]; words: string[] };
      device: SimilarHit[];
      symptom: SimilarHit[];
      summary: SimilarSummary;
      /** 추천 점검표(⑥-a) — 문턱을 넘은 양식만(빈 양식은 안 넣음), 최대 3 */
      templates: { key: string; rev: number; title: string; why: string[] }[];
      scanned: number;
      days: number;
    }
  | { ok: false; code: 'no_table' | 'db_error' | 'not_found'; error: string };

class SimilarDbError extends Error {
  constructor(readonly pgCode: string) {
    super('itas-similar-db');
  }
}
function check(error: DbError): void {
  if (error) throw new SimilarDbError(String(error.code ?? '?').slice(0, 12));
}

type CandRow = {
  id: string;
  receipt_date: string | null;
  vendor: string | null;
  item: string | null;
  model: string | null;
  title: string | null;
  summary: string | null;
  asset_no: string | null;
  serial: string | null;
  cs_result: string | null;
  sheet_result: string | null;
};
const CAND_COLS =
  'id, receipt_date, vendor, item, model, title, summary, asset_no, serial, cs_result:cs_handling->>result, sheet_result:sheet_handling->>result';

function toCand(r: CandRow): SimilarCand {
  return {
    id: r.id,
    date: (r.receipt_date ?? '').slice(0, 10),
    vendor: (r.vendor ?? '').slice(0, 60),
    item: (r.item ?? '').slice(0, 40),
    model: (r.model ?? '').slice(0, 60),
    title: maskPhones((r.title ?? '').slice(0, 100)),
    summary: maskPhones((r.summary ?? '').slice(0, 120)),
    assetNo: (r.asset_no ?? '').slice(0, 40),
    serial: (r.serial ?? '').slice(0, 40),
    result: pickFirst([r.cs_result, r.sheet_result], 20),
  };
}

/** PostgREST or·eq 값에 안전한 글자만(영숫자·한글·하이픈) — 다른 글자가 끼면 그 열쇠는 안 씀 */
function safeKey(v: string | null | undefined): string {
  const s = (v ?? '').trim();
  return s.length >= 4 && s.length <= 40 && /^[A-Za-z0-9가-힣-]+$/.test(s) ? s : '';
}

async function readTicketWorks(sb: Supa, ids: string[]): Promise<Map<string, { w: string; wr: string; cs: string | null; sh: string | null; csr: string | null; shr: string | null }>> {
  const out = new Map<string, { w: string; wr: string; cs: string | null; sh: string | null; csr: string | null; shr: string | null }>();
  if (ids.length === 0) return out;
  const [w, t] = await Promise.all([
    sb.from(ITAS_WORK_TABLE).select('ticket_id, result, handled').in('ticket_id', ids),
    sb
      .from(ITAS_TICKETS_TABLE)
      .select('id, cs_handled:cs_handling->>handled, sheet_handled:sheet_handling->>handled, cs_result:cs_handling->>result, sheet_result:sheet_handling->>result')
      .in('id', ids),
  ]);
  check(w.error);
  check(t.error);
  const work = new Map<string, { result: string | null; handled: string | null }>();
  for (const r of (w.data ?? []) as { ticket_id: string; result: string | null; handled: string | null }[]) work.set(r.ticket_id, r);
  for (const r of (t.data ?? []) as { id: string; cs_handled: string | null; sheet_handled: string | null; cs_result: string | null; sheet_result: string | null }[]) {
    const x = work.get(r.id);
    out.set(r.id, { w: x?.handled ?? '', wr: x?.result ?? '', cs: r.cs_handled, sh: r.sheet_handled, csr: r.cs_result, shr: r.sheet_result });
  }
  return out;
}

export async function loadItasSimilar(ticketId: string, opts?: { max?: number }): Promise<ItasSimilarResult> {
  const m = opts?.max;
  const showMax = typeof m === 'number' && Number.isInteger(m) ? Math.max(1, Math.min(OPTS_MAX_CAP, m)) : SHOW_MAX;
  if (!isSupabaseConfigured()) return { ok: false, code: 'no_table', error: 'ITAS 표가 아직 없어요 — SQL 을 먼저 실행해 주세요' };
  const id = (ticketId ?? '').trim().toLowerCase();
  if (!/^[0-9a-f-]{36}$/.test(id)) return { ok: false, code: 'not_found', error: '접수를 찾을 수 없어요' };
  try {
    const sb = createAdminClient();
    const own = await sb.from(ITAS_TICKETS_TABLE).select('id, title, symptom, item, model, asset_no, serial').eq('id', id).maybeSingle();
    check(own.error);
    if (!own.data) return { ok: false, code: 'not_found', error: '접수를 찾을 수 없어요' };
    const me = own.data as { title: string | null; symptom: string | null; item: string | null; model: string | null; asset_no: string | null; serial: string | null };
    const text = `${me.title ?? ''} ${(me.symptom ?? '').slice(0, 1500)}`;
    const terms = termsOf(text);
    const since = shiftYmd(kstYmd(Date.now()), -DAYS);

    // ⓐ 같은 기기(자산번호·시리얼이 정확히 같음)
    const keys = [safeKey(me.asset_no) && `asset_no.eq.${safeKey(me.asset_no)}`, safeKey(me.serial) && `serial.eq.${safeKey(me.serial)}`].filter(Boolean) as string[];
    const devQ =
      keys.length === 0
        ? Promise.resolve({ data: [] as CandRow[], error: null as DbError })
        : sb
            .from(ITAS_TICKETS_TABLE)
            .select(CAND_COLS)
            .neq('id', id)
            .is('merged_into', null)
            .gte('receipt_date', since)
            .or(keys.join(','))
            .order('receipt_date', { ascending: false })
            .limit(DEVICE_LIMIT);

    // ⓑ 비슷한 증상 — 태그 낱말 + 사전 밖 낱말을 title·symptom ilike 로 거름(최근순 300줄)
    // 태그 낱말이 너무 많으면 앞쪽만(태그마다 고르게) — 사전 밖 낱말은 뒤에 붙임
    const perTag: string[] = [];
    for (let i = 0; i < 4; i++) for (const tag of terms.tags) {
      const w = SYMPTOM_TAGS.find((t) => t.tag === tag)?.words.filter((x) => /^[가-힣a-z0-9]{2,}$/.test(x))[i];
      if (w && !perTag.includes(w)) perTag.push(w);
    }
    const orWords = [...perTag, ...terms.words.filter((w) => /^[가-힣a-z0-9]{2,}$/.test(w))].slice(0, MAX_QUERY_TERMS);
    const sympQ =
      orWords.length === 0
        ? Promise.resolve({ data: [] as CandRow[], error: null as DbError })
        : sb
            .from(ITAS_TICKETS_TABLE)
            .select(CAND_COLS)
            .neq('id', id)
            .is('merged_into', null)
            .gte('receipt_date', since)
            .or(orWords.flatMap((w) => [`title.ilike.%${w}%`, `symptom.ilike.%${w}%`]).join(','))
            .order('receipt_date', { ascending: false })
            .limit(CAND_LIMIT);

    const [dv, sp] = await Promise.all([devQ, sympQ]);
    check(dv.error);
    check(sp.error);
    const devCands = ((dv.data ?? []) as CandRow[]).map(toCand);
    const devIds = new Set(devCands.map((c) => c.id));
    const sympCands = ((sp.data ?? []) as CandRow[]).map(toCand).filter((c) => !devIds.has(c.id));

    const q = { tags: terms.tags, words: terms.words, text, item: me.item ?? '', model: me.model ?? '' };
    const scored = sympCands
      .map((c) => ({ c, ...scoreCase(q, c) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || (a.c.date < b.c.date ? 1 : -1))
      .slice(0, WORK_TOP);

    // 처리 2차 읽기(위 25 + 같은 기기 10, id in)
    const works = await readTicketWorks(sb, [...scored.map((x) => x.c.id), ...devCands.map((c) => c.id)]);
    const fill = (c: SimilarCand): { handled: string; result: string } => {
      const x = works.get(c.id);
      return {
        handled: maskPhones(pickFirst([x?.w, x?.cs, x?.sh], 300)),
        result: pickFirst([x?.wr, x?.csr, x?.shr, c.result], 20),
      };
    };
    const symptom: SimilarHit[] = [];
    for (const s of scored) {
      const f = fill(s.c);
      if (isSkippedResult(f.result)) continue;
      symptom.push({ ...s.c, score: s.score + (f.handled ? 1 : 0), matched: s.matched, handled: f.handled, result: f.result || s.c.result, via: 'symptom' });
    }
    symptom.sort((a, b) => b.score - a.score || (a.date < b.date ? 1 : -1));
    const device: SimilarHit[] = devCands
      .map((c) => {
        const f = fill(c);
        return { ...c, score: 0, matched: [], handled: f.handled, result: f.result || c.result, via: 'device' as const };
      })
      .filter((h) => !isSkippedResult(h.result));

    // 요약은 증상으로 찾은 것 전부(상위 25 중 거른 뒤) 기준, 카드는 showMax 개만(화면 8 · AI 근거 opts.max)
    const summary = summarizeSimilar(symptom);
    return {
      ok: true,
      terms: { tags: terms.tags, labels: terms.tags.map((t) => SYMPTOM_TAGS.find((x) => x.tag === t)?.label ?? t), words: terms.words },
      device,
      symptom: symptom.slice(0, showMax),
      summary,
      templates: pickChecklists(text, CHECKLIST_TEMPLATES).filter((t) => t.score > 0).map((t) => ({ key: t.key, rev: t.rev, title: t.title, why: t.why })),
      scanned: sympCands.length + devCands.length,
      days: DAYS,
    };
  } catch (err) {
    const code = err instanceof SimilarDbError ? err.pgCode : 'exception';
    if (code === '42P01' || code === 'PGRST205') return { ok: false, code: 'no_table', error: 'ITAS 표가 아직 없어요 — SQL 을 먼저 실행해 주세요' };
    console.warn(`[itas-similar] 읽기 실패(${code})`);
    return { ok: false, code: 'db_error', error: `비슷한 접수를 못 읽었어요(오류 ${code}) — 🔄 로 다시 해 보세요` };
  }
}
