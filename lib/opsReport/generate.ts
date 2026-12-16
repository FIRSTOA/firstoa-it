import 'server-only';

/**
 * IT 운영 보고서 — 초안 만들기 한 길(사람 `보고서 초안 생성` 단추 · 매월 자동 깨움 둘 다 이 함수).
 * 순서: 기록 줄(running — 한 번에 하나) → ITAS 접수 · works 임대리스트(거래처명·관리 자산) · 그 기간 보고서 목록을 함께 읽기
 *       → works 를 못 읽으면 아무것도 안 만들고 끝(업체 묶기가 works 거래처명에 기댐 — company.ts ②)
 *       → 업체 묶기 → 앞 기간 관리 자산 · 고객 환경 파악 점검(읽기만) → 업체마다: 없으면 새 초안 / 초안이면 자동 집계만 새로 / 검토 완료·확정은 그대로
 *       → 기록 줄 끝(숫자·실패 code).
 * - 같은 업체·같은 기간은 한 줄(DB 유일 열쇠) — 두 번 눌러도, 자동과 사람이 겹쳐도 중복 없음.
 * - 담당자가 쓴 칸(manual)은 이 길이 절대 안 씀(자동 집계 칸만). 확정은 안 건드림(DB 조건 status='draft').
 * - 업체명 없음·업체 확인 필요(company.ts companyFlagOf)는 자동으로 안 만듦 — 목록에 따로 보임(사람이 상세에서 직접 만들 수 있음, 업체명 없음 제외).
 * - ITAS·works 에 쓰지 않음.
 */
import { codeOf, isMissingTable as envTableMissing, readBriefs, type CeAreaBrief } from '@/lib/customerEnv/store';
import { buildAuto, groupByCompany, type OpsCompanyGroup } from './aggregate';
import { assetsForCompany, assetsReadFailed, loadOpsAssetIndex, type OpsAssetIndex } from './assets';
import { OPS_GENERATE_MAX_COMPANIES } from './config';
import { envOf } from './env';
import { isValidPeriod, prevPeriod } from './period';
import { readOpsTickets } from './source';
import {
  codeOfError,
  finishRun,
  insertReport,
  isMissingTable,
  listReportBriefs,
  readPrevAssets,
  startRun,
  storeReady,
  updateReportAuto,
  type PrevAssets,
} from './store';
import type { OpsAuto, OpsEnv, OpsGenerateCounts, OpsGenerateResult } from './types';

function prevOf(period: string, p: PrevAssets | undefined): OpsAuto['assetsPrev'] {
  return p ? { period: prevPeriod(period), totalOnly: p.totalOnly, total: p.total, desktop: p.desktop, laptop: p.laptop, monitor: p.monitor } : null;
}

/** 고객 환경 파악 점검(읽기만) — 표가 없거나 못 읽어도 보고서는 만듦(상태만 남김) */
export type EnvRead = { state: 'ok'; byKey: Map<string, CeAreaBrief[]> } | { state: 'no_table' | 'error' };
export async function readEnvs(keys: readonly string[]): Promise<EnvRead> {
  try {
    return { state: 'ok', byKey: await readBriefs(keys) };
  } catch (err) {
    if (envTableMissing(err)) return { state: 'no_table' };
    console.warn(`[ops-report] env ${codeOf(err)}`);
    return { state: 'error' };
  }
}
export function envFor(read: EnvRead, key: string): OpsEnv {
  return read.state === 'ok' ? envOf(read.byKey.get(key)) : { state: read.state };
}

export function autoFor(period: string, group: OpsCompanyGroup, index: OpsAssetIndex | null, indexCode: string, prev: PrevAssets | undefined, env: OpsEnv): OpsAuto {
  const { assets, codes } = index ? assetsForCompany(index, group.key, group.tickets, group.names) : assetsReadFailed(indexCode);
  return buildAuto({ period, group, assets, assetsPrev: prevOf(period, prev), assetCodes: codes, prevCodes: prev?.codes ?? null, env, nowIso: new Date().toISOString() });
}

export async function generateOpsDrafts(input: {
  period: string;
  trigger: 'cron' | 'manual';
  by: string;
  /** 한 업체만(목록에서 업체를 골랐을 때) — 없으면 그 기간 전부 */
  companyKey?: string;
}): Promise<OpsGenerateResult> {
  const { period, trigger, by } = input;
  if (!isValidPeriod(period)) return { ok: false, code: 'bad_period', error: '기간이 맞지 않아요' };
  if (!storeReady()) return { ok: false, code: 'db_error', error: 'Supabase 설정이 필요해요' };
  const t0 = Date.now();

  let runId: string | null;
  try {
    runId = await startRun(period, trigger, by);
  } catch (err) {
    const code = codeOfError(err);
    if (isMissingTable(code)) return { ok: false, code: 'no_table', error: '보고서 표가 아직 없어요 — SQL 순서표 49번을 먼저 실행해 주세요' };
    console.warn(`[ops-report] run start ${code}`);
    return { ok: false, code: 'db_error', error: `초안 만들기를 시작하지 못했어요(오류 ${code})` };
  }
  if (!runId) return { ok: false, code: 'busy', error: '다른 초안 만들기가 돌고 있어요 — 1~2분 뒤 다시 눌러 주세요' };

  const counts: OpsGenerateCounts = { companies: 0, created: 0, refreshed: 0, keptReviewed: 0, keptFinal: 0, skippedUnclear: 0, failed: 0 };
  const errors: string[] = [];
  const assetsState: 'ok' | 'error' = 'ok';
  try {
    const [src, idx, briefs] = await Promise.all([readOpsTickets(period), loadOpsAssetIndex(), listReportBriefs(period)]);
    if (!src.ok) {
      errors.push(src.code === 'no_table' ? 'itas_no_table' : 'itas_read');
      await finishRun(runId, 'failed', counts, errors);
      return { ok: false, code: 'db_error', error: src.error };
    }
    // works 거래처명으로 업체를 묶으므로(company.ts ②) 못 읽으면 만들지 않음 — 글자로만 묶어 만들면 나중에 다른 열쇠의 보고서가 따로 생김
    if (!idx.ok) {
      errors.push(`works_${idx.code}`.slice(0, 40));
      await finishRun(runId, 'failed', counts, errors);
      console.warn(`[ops-report] generate ${trigger} period=${period} works_${idx.code}`);
      return { ok: false, code: 'works', error: '임대리스트(works) 거래처명을 못 읽어 업체를 묶을 수 없어요 — 잠시 뒤 다시 해 보세요(만든 것 없음)' };
    }
    const index = idx.index;
    let groups = groupByCompany(src.tickets, { saved: briefs.map((b) => ({ key: b.companyKey, name: b.companyName })), works: index.companies });
    if (input.companyKey) groups = groups.filter((g) => g.key === input.companyKey);
    const usable = groups.filter((g) => g.flag === '' || (input.companyKey && g.flag === 'unclear'));
    counts.skippedUnclear = groups.length - usable.length;
    const targets = usable.slice(0, OPS_GENERATE_MAX_COMPANIES);
    counts.companies = targets.length;
    if (usable.length > targets.length) errors.push('too_many_companies');

    const keys = targets.map((g) => g.key);
    const [prev, envs] = await Promise.all([readPrevAssets(prevPeriod(period), keys), readEnvs(keys)]);
    if (envs.state === 'error') errors.push('env_read');
    const byKey = new Map(briefs.map((b) => [b.companyKey, b]));

    for (const g of targets) {
      const cur = byKey.get(g.key);
      if (cur?.status === 'final') {
        counts.keptFinal += 1;
        continue;
      }
      if (cur?.status === 'reviewed') {
        counts.keptReviewed += 1;
        continue;
      }
      try {
        const auto = autoFor(period, g, index, '', prev.get(g.key), envFor(envs, g.key));
        if (!cur) {
          const made = await insertReport({ companyKey: g.key, companyName: g.name, period, auto, via: trigger, by });
          if (made) counts.created += 1;
          else {
            // 그 사이 누가 만듦 — 초안이면 자동 집계만 새로
            const id = await idOf(period, g.key);
            const r = id ? await updateReportAuto(id, auto, g.name, { allowReviewed: false }) : null;
            if (r) counts.refreshed += 1;
            else if (id) counts.keptReviewed += 1;
            else counts.failed += 1;
          }
        } else {
          const r = await updateReportAuto(cur.id, auto, g.name, { allowReviewed: false });
          if (r) counts.refreshed += 1;
          else counts.keptReviewed += 1; // 그 사이 검토 완료·확정으로 바뀜
        }
      } catch (err) {
        counts.failed += 1;
        errors.push(`db_${codeOfError(err)}`.slice(0, 40));
      }
    }
    const state: 'ok' | 'partial' = counts.failed > 0 || errors.includes('too_many_companies') ? 'partial' : 'ok';
    await finishRun(runId, state, { ...counts }, errors);
    console.log(
      `[ops-report] generate ${trigger} period=${period} state=${state} companies=${counts.companies} created=${counts.created} refreshed=${counts.refreshed} keptReviewed=${counts.keptReviewed} keptFinal=${counts.keptFinal} unclear=${counts.skippedUnclear} failed=${counts.failed} assets=${assetsState} ms=${Date.now() - t0}`,
    );
    return { ok: true, state, period, counts, assetsState };
  } catch (err) {
    const code = codeOfError(err);
    errors.push(`db_${code}`.slice(0, 40));
    try {
      await finishRun(runId, 'failed', { ...counts }, errors);
    } catch {
      console.warn('[ops-report] run finish failed');
    }
    console.warn(`[ops-report] generate failed ${code}`);
    return { ok: false, code: 'db_error', error: `초안 만들기가 중간에 멈췄어요(오류 ${code}) — 만든 것은 남아 있어요. 다시 눌러 주세요` };
  }
}

async function idOf(period: string, key: string): Promise<string> {
  const list = await listReportBriefs(period);
  return list.find((b) => b.companyKey === key)?.id ?? '';
}

/** 깨움 라우트가 스위치 꺼짐일 때 — 기록 한 줄만(표가 없으면 아무것도 안 함) */
export async function recordSwitchOff(period: string): Promise<'ok' | 'no_table' | 'error'> {
  try {
    await startRun(period, 'cron', '자동', 'switch_off');
    return 'ok';
  } catch (err) {
    return isMissingTable(codeOfError(err)) ? 'no_table' : 'error';
  }
}

/** 한국 기준 지난달 'YYYY-MM' */
export function lastMonthKst(nowMs: number): string {
  const d = new Date(nowMs + 9 * 3600_000);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
