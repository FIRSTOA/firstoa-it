import 'server-only';

/**
 * PC 유지보수 거래처 창 조립 — 설계 docs/tasks/2026-12-21-pcm-client-detail.md §3·§4. 읽기만(쓰기는 점검 저장 때 거래처 만들기 하나 — ensureClient).
 *
 * - works 줄 ↔ 우리 거래처 맞추기는 목록(clients.ts buildContractsOverview('pcm'))과 **같은 함수·같은 품목 거르기**(resolveEntries · PC유지보수 줄만).
 * - 줄은 칸 이름을 적어 PcmLine 으로 옮겨 담음(**펼치기 금지** — 거래처 코드 vendorCodeKey 가 실리지 않게).
 * - 사양 = 오버홀 기록(현장 CMD)뿐 — IT재고는 안 읽음(설계 F5: PC유지보수 M번호 220개 중 IT재고와 맞는 것 0).
 *   `readOverhaulForPcmView` 는 불변식 F 의 일부러 안 좁히는 읽기 — **import 하는 파일은 이 파일 하나**, 결과는 이 창에 보여 주기 전용.
 *   사양 읽기 실패 = specs null + specError("기록 없음"으로 보지 않음).
 * - 점검 기록 표가 없으면(SQL 70번 전) visitsMissing — 나머지(기기·사양)는 그대로.
 * - 쓰지 말 것: SwClientModal·buildClientDetail(비밀 칸·열람 기록 길)·lib/contracts/secrets.ts.
 * - 로그는 `[pcm]` + code 만(주소·업체명·자산번호 금지).
 */
import { isOverhaulStoreError, readOverhaulForPcmView } from '@/lib/overhaulSpec/store';
import {
  UserError,
  ensureClient,
  entryLines,
  isActiveLine,
  isMissingContractTable,
  loadSavedClients,
  matchesNewKey,
  resolveEntries,
  summarizePcmEntry,
  type ContractEntry,
  type SavedClient,
} from './clients';
import { createAdminClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { nameKey } from './nameKey';
import {
  PCM_CLIENT_NAME_MAX,
  PCM_LOG_TAG,
  PCM_UNIT_COUNT_MAX,
  buildPcmSpec,
  cleanPcmLine,
  comparePcmSeq,
  groupPcmAddresses,
  latestPcmRecords,
  pcmAssetLookupKey,
} from './pcmRules';
import { isPcmVisitStoreError, pcmVisitsTableReady, readPcmVisitsForClient } from './pcmVisits';
import { PCM_ITEMS, type PcmClientDetail, type PcmLine, type PcmSpec, type PcmVisit } from './types';
import { loadContractAssets, type ContractAssets } from './worksSource';

export type PcmDetailFailCode = 'not_found' | 'works' | 'db';

/** 사람에게 그대로 보여 줘도 되는 쉬운 말 + code(값 없음) */
export class PcmDetailError extends Error {
  readonly code: PcmDetailFailCode;
  constructor(code: PcmDetailFailCode, message: string) {
    super(message);
    this.name = 'PcmDetailError';
    this.code = code;
  }
}

const NOT_FOUND_TEXT = '거래처를 못 찾았어요 — works 에서 사라졌거나 이름이 바뀌었을 수 있어요. 목록을 다시 열어 주세요.';
const WORKS_DOWN_TEXT = '임대리스트(works)를 못 읽어서 거래처를 못 찾았어요 — 잠시 뒤 다시 해 주세요.';

type Resolved = {
  assets: ContractAssets;
  saved: SavedClient[];
  contractTablesMissing: boolean;
  entry: ContractEntry;
};

/** 거래처 열쇠 하나 → works PC유지보수 줄 묶음 + 저장된 거래처(목록과 같은 맞추기) */
async function resolvePcmClient(key: string): Promise<Resolved> {
  if (!isSupabaseConfigured()) throw new PcmDetailError('db', 'Supabase 설정이 없어요 — 관리자에게 알려 주세요.');
  const supabase = createAdminClient();
  const savedRead = loadSavedClients(supabase).then(
    (saved) => ({ saved, missing: false }),
    (err: unknown) => {
      if (isMissingContractTable(err)) return { saved: [] as SavedClient[], missing: true };
      throw err;
    },
  );
  let assets: ContractAssets;
  let savedResult: { saved: SavedClient[]; missing: boolean };
  try {
    [assets, savedResult] = await Promise.all([loadContractAssets(), savedRead]);
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : 'unknown';
    console.warn(`${PCM_LOG_TAG} 거래처 읽기 실패 code=${code}`);
    throw new PcmDetailError('db', `저장된 거래처를 못 읽었어요(${code}) — 잠시 뒤 다시 해 주세요.`);
  }
  const saved = savedResult.saved;
  const pcmItems: readonly string[] = PCM_ITEMS;
  const entries = resolveEntries(
    assets.lines.filter((l) => pcmItems.includes(l.item)),
    saved,
  );

  let entry: ContractEntry | undefined = entries.find((e) => e.key === key) ?? entries.find((e) => matchesNewKey(e, key));
  if (!entry) {
    let s = saved.find((x) => x.id === key);
    if (!s && key.startsWith('new:')) {
      // 그 사이 다른 사람이 만들어 저장된 거래처에 합쳐졌을 수 있음(ensureClient 와 같은 되찾기)
      const k = key.replace(/^new:(code|name):/, '');
      s = saved.find((x) => x.nameKey === k || x.aliasKeys.includes(k) || x.vendorCodes.includes(k));
      if (s) entry = entries.find((e) => e.saved?.id === s!.id);
    }
    if (!entry && s) entry = { key: s.id, saved: s, groups: [], by: 'new', notices: [] };
  }
  if (!entry) throw new PcmDetailError(assets.source === 'none' ? 'works' : 'not_found', assets.source === 'none' ? WORKS_DOWN_TEXT : NOT_FOUND_TEXT);
  return { assets, saved, contractTablesMissing: savedResult.missing, entry };
}

/** works 줄 → PcmLine(칸 이름을 적어 옮겨 담음 — 펼치기 금지). 임대 중 먼저(순번 차례), 끝난 줄 뒤 */
function toPcmLines(entry: ContractEntry): PcmLine[] {
  const lines: PcmLine[] = entryLines(entry).map((l) => ({
    assetId: l.assetId,
    seq: l.seq,
    assetCode: l.assetCode,
    maker: l.maker,
    modelName: l.modelName,
    serial: l.serial,
    siteName: l.siteName,
    address: l.address,
    status: l.status,
    contractDate: l.contractDate,
    endDate: l.endDate,
    active: isActiveLine(l),
  }));
  lines.sort((a, b) => (a.active === b.active ? comparePcmSeq(a.seq, b.seq) || a.assetId - b.assetId : a.active ? -1 : 1));
  return lines;
}

/** 거래처 이름 열쇠 — 저장 이름·별칭·works 이름(업체 꼬리표 same 판정용) */
function clientNameKeys(entry: ContractEntry): Set<string> {
  const keys = new Set<string>();
  const add = (k: string) => {
    if (k) keys.add(k);
  };
  if (entry.saved) {
    add(entry.saved.nameKey);
    add(nameKey(entry.saved.name));
    entry.saved.aliasKeys.forEach(add);
  }
  for (const g of entry.groups) {
    g.nameKeys.forEach(add);
    add(nameKey(g.name));
  }
  return keys;
}

type SpecRead = { specs: Record<string, PcmSpec> | null; specError: string | null };

/** 줄마다 오버홀 기록 가장 새 것 하나 → 사양. 번호 없는 줄(빈칸·글자뿐)은 안 찾음 */
async function readSpecs(lines: readonly PcmLine[], nameKeys: ReadonlySet<string>): Promise<SpecRead> {
  const keyOf = new Map<number, string>();
  for (const l of lines) {
    const k = pcmAssetLookupKey(l.assetCode);
    if (k) keyOf.set(l.assetId, k);
  }
  if (!keyOf.size) return { specs: {}, specError: null };
  try {
    const rows = await readOverhaulForPcmView([...new Set(keyOf.values())]);
    const latest = latestPcmRecords(rows);
    const specs: Record<string, PcmSpec> = {};
    for (const l of lines) {
      const k = keyOf.get(l.assetId);
      const rec = k ? latest.get(k) : undefined;
      if (rec) specs[String(l.assetId)] = buildPcmSpec(rec, l.serial, nameKeys);
    }
    return { specs, specError: null };
  } catch (err) {
    // 표가 아예 없으면(오버홀 SQL 전) 기록이 있을 수 없음 = "사양 기록 없음"이 참
    if (isOverhaulStoreError(err) && err.missingTable) return { specs: {}, specError: null };
    const code = isOverhaulStoreError(err) ? err.code : 'unknown';
    console.warn(`${PCM_LOG_TAG} 사양(오버홀 기록) 읽기 실패 code=${code}`);
    return { specs: null, specError: `사양(오버홀 기록)을 못 읽었어요(${code}) — 🔄 다시 읽어 주세요.` };
  }
}

type VisitRead = { visits: PcmVisit[]; voided: number; missing: boolean };

/** 점검 기록 — 표 없음은 missing(나머지는 그대로), 그 밖 실패는 창 전체 실패(db) */
async function readVisits(clientId: string | null): Promise<VisitRead> {
  try {
    if (!clientId) return { visits: [], voided: 0, missing: !(await pcmVisitsTableReady()) };
    const r = await readPcmVisitsForClient(clientId);
    return { visits: r.visits, voided: r.voided, missing: false };
  } catch (err) {
    if (isPcmVisitStoreError(err) && err.missingTable) return { visits: [], voided: 0, missing: true };
    if (isPcmVisitStoreError(err)) throw new PcmDetailError('db', err.message);
    throw new PcmDetailError('db', '점검 기록을 읽지 못했어요 — 잠시 뒤 다시 해 주세요.');
  }
}

/** 거래처 창 — 거래처 요약 + 기기 줄 + 사양 + 점검 기록 */
export async function buildPcmClientDetail(key: string): Promise<PcmClientDetail> {
  const r = await resolvePcmClient(key);
  const { entry, assets } = r;
  const lines = toPcmLines(entry);
  const [spec, visits] = await Promise.all([readSpecs(lines, clientNameKeys(entry)), readVisits(entry.saved?.id ?? null)]);
  const summary = summarizePcmEntry(entry, assets.source);
  return {
    key,
    id: entry.saved?.id ?? null,
    name: summary.name,
    worksName: summary.worksName,
    state: summary.state,
    activeCount: summary.activeLines,
    endedCount: summary.endedLines,
    addresses: groupPcmAddresses(lines.filter((l) => l.active)),
    lines,
    specs: spec.specs,
    specError: spec.specError,
    visits: visits.visits,
    voidedVisits: visits.voided,
    visitsMissing: visits.missing,
    source: assets.source,
    sourceError: assets.error,
    readAt: new Date().toISOString(),
  };
}

/**
 * 점검 기록 저장 전 — 거래처 id(아직 우리 표에 없으면 기존 ensureClient 길로 만듦)·이름 사본·그때 임대 중 유지보수 대수.
 * 대수는 **서버가 셈**(화면 값 안 믿음) — works 를 못 읽었으면(사본·없음) null.
 */
export async function resolvePcmVisitTarget(
  key: string,
  actor: string,
): Promise<{ clientId: string; clientName: string; unitCount: number | null }> {
  const r = await resolvePcmClient(key);
  const { entry, assets } = r;
  const active = entryLines(entry).filter(isActiveLine).length;
  const unitCount = assets.source === 'works' ? Math.min(active, PCM_UNIT_COUNT_MAX) : null;
  const worksName = entry.groups[0]?.name ?? '';
  if (entry.saved) {
    return { clientId: entry.saved.id, clientName: nameOrDash(entry.saved.name || worksName), unitCount };
  }
  if (r.contractTablesMissing) throw new PcmDetailError('db', '계약 관리 표가 아직 없어요 — supabase/contracts_schema.sql 을 먼저 실행해 주세요.');
  if (assets.source === 'none') throw new PcmDetailError('works', WORKS_DOWN_TEXT);
  try {
    const clientId = await ensureClient(key, actor);
    return { clientId, clientName: nameOrDash(worksName), unitCount };
  } catch (err) {
    if (err instanceof UserError) throw new PcmDetailError('not_found', err.message);
    const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : 'unknown';
    console.warn(`${PCM_LOG_TAG} 거래처 만들기 실패 code=${code}`);
    throw new PcmDetailError('db', `거래처를 저장하지 못했어요(${code}) — 잠시 뒤 다시 해 주세요.`);
  }
}

function nameOrDash(name: string): string {
  return cleanPcmLine(name, PCM_CLIENT_NAME_MAX) || '(이름 없음)';
}
