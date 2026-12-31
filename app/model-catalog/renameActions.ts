'use server';

/**
 * IT 재고 모델명 통일 — 미리 보기 + 저장 서버 액션(2026-12-31).
 * 설계 `docs/tasks/2026-12-31-model-name-unify.md` §2-3·§2-4 (§0 결정 표 R3·R4·R7·R9·R10·R11·R13·R17).
 *
 * ── 지키는 것 ──
 *   · **쓰기는 `lib/inventory/rowUpdate.ts updateInventoryAsset` 한 길뿐**(`{ noMove:true, noSheet:true }`) — `noSheet` 를 빼면 구글시트에 씁니다.
 *     `assetStore`·`sheets.ts`·`writeThrough` 의 쓰기 함수는 import 하지 않습니다(읽기 함수 + 오류 판정 `isSheetWriteRefused` 만).
 *   · `next` 는 `{ ...before, model }` — 모델명 말고 아무 칸도 안 건드립니다. 비고(history)에는 안 적습니다.
 *   · 자산 이력 한 줄: from/to Location·Status 넷 다 null(나간 기기 집계에 안 세게), what 은 안 넘김.
 *   · 구글시트·네이버·카톡·works·영업웹 호출 0, `revalidatePath` 0.
 *   · 로그는 `[model-rename]` + 건수·ms 만 — 모델명·자산번호·DB 오류 글 금지.
 *
 * 'use server' 파일이라 async 함수만 export 합니다(타입은 허용).
 */
import { headers } from 'next/headers';
import { requireUser } from '@/lib/auth/session';
import { DATA_SOURCE } from '@/lib/dataSource';
import { forgetAssetBriefs } from '@/lib/inventory/assetIndex';
import { dupAssetKey, dupAssetKeySet, noIdDupKeySet } from '@/lib/inventory/assetIdDup';
import { readModelScreenEntries, readStockAssetsFields } from '@/lib/inventory/assetStore';
import { STOCK_READ_SETS } from '@/lib/inventory/config';
import { dbAssetToAsset, type DbAssetSource } from '@/lib/inventory/dbAsset';
import { deriveScreenInch, isScreenDerived } from '@/lib/inventory/derive';
import { catalogModelKey } from '@/lib/inventory/itemCatalog';
import { logAssetMovement } from '@/lib/inventory/movements';
import {
  MODEL_RENAME_DEVICE_MAX,
  MODEL_RENAME_WALL_MS,
  RENAME_PROBLEM_TEXT,
  parseRenamePairs,
  renameMemo,
  renameWarnings,
  type RenamePairRow,
  type RenameWarn,
} from '@/lib/inventory/modelRename';
import { updateInventoryAsset } from '@/lib/inventory/rowUpdate';
import { isSheetWriteRefused } from '@/lib/inventory/sheets';
import { isSupabaseConfigured } from '@/lib/supabase/server';
import { isSameSiteRequest } from '@/lib/withdrawal/requestGuard';

const TAG = '[model-rename]';
const SAMPLE_MAX = 20;

// ───────── 타입(창이 import) ─────────

export type RenamePreviewPair = {
  /** 붙여 넣은 글의 줄 번호 */
  line: number;
  old: string;
  next: string;
  /** 옛 이름 열쇠(catalogModelKey)가 같은 살아 있는 기기 수 */
  hit: number;
  byCategory: { category: string; count: number }[];
  /** 새 이름을 지금 쓰는 기기 수(이미 새 철자인 기기 포함) */
  newHit: number;
  /** 이미 새 철자(글자 그대로)라 쓰기 없이 건너뛸 기기 수 */
  already: number;
  /** 인치 계산이 되는 기기 중 바꾸기 전 인치(사전 기준)가 있는 수 */
  inchBefore: number;
  /** 바꾼 뒤에도 인치가 나오는 수 */
  inchAfter: number;
  /** ★ 인치가 비게 되는 기기 수 — 빨강 */
  inchLoss: number;
  /** 인치가 다른 값으로 바뀌는 기기 수 — 노랑 */
  inchChange: number;
  /** 자산번호가 겹쳐 서버가 거절할 기기 수 */
  blockedDup: number;
  /** 자산번호가 비어 서버가 거절할 기기 수 */
  blockedNoId: number;
  /** 실제로 바뀔 기기 수(위 둘·이미 새 철자 뺀 것) */
  devices: number;
  warns: RenameWarn[];
};

export type RenamePreviewSample = {
  assetId: string;
  category: string;
  old: string;
  next: string;
};

export type RenamePreview = {
  pairs: RenamePreviewPair[];
  /** 문제가 있어 계산에서 뺀 줄(줄 번호·글) */
  problems: { line: number; old: string; next: string; message: string }[];
  /** 바꿀 기기 전체(요청 상한 전) */
  devices: number;
  tooMany: boolean;
  tooManyDevices: boolean;
  sample: RenamePreviewSample[];
  /** 사전에 먼저 넣을 줄(인치가 비는 새 이름 → saveModelDictBatch 의 lines 모양) */
  dictLines: { model: string; item: string; inch: string }[];
  /** 인치가 비는 짝이 있어 ☑ 확인이 필요한가 */
  needAck: boolean;
};

export type RenameRow = {
  assetId: string;
  category: string;
  old: string;
  next: string;
  status: 'done' | 'unchanged' | 'failed' | 'skipped' | 'left';
  message: string;
};

export type RenameResult = {
  done: number;
  unchanged: number;
  failed: number;
  skipped: number;
  left: number;
  /** 연결·표 오류 등으로 루프를 멈췄나 */
  stopped: boolean;
  rows: RenameRow[];
  /** 사람이 알면 좋은 글(이력 못 남김 등) */
  warnings: string[];
  /** 다시 [저장] 할 짝 목록(실패·남음이 있는 짝만, `옛 → 새` 줄) */
  leftPairs: string[];
};

type Fail = { ok: false; code: string; message: string };

// ───────── 공용 계산 ─────────

type Candidate = {
  pairIdx: number;
  assetId: string;
  category: string;
  old: string;
  next: string;
  already: boolean;
  blocked: '' | 'dup' | 'no_id';
};

type Computed = {
  pairs: RenamePreviewPair[];
  problems: RenamePreview['problems'];
  tooMany: boolean;
  candidates: Candidate[];
  dictLines: RenamePreview['dictLines'];
  needAck: boolean;
};

type BriefRow = {
  category: string;
  asset_id?: string | null;
  model?: string | null;
  screen?: string | null;
  spec_label?: string | null;
};

const txt = (v: unknown): string => (v == null ? '' : String(v));

async function loadAndCompute(pairsText: string): Promise<{ ok: true; c: Computed } | Fail> {
  const parsed = parseRenamePairs(pairsText);
  const rowsIn: RenamePairRow[] = parsed.rows;
  const problems: Computed['problems'] = [];
  const valid: RenamePairRow[] = [];
  for (const r of rowsIn) {
    if (r.problem === '') valid.push(r);
    else problems.push({ line: r.line, old: r.old, next: r.next, message: RENAME_PROBLEM_TEXT[r.problem] });
  }

  let rows: BriefRow[];
  let dict: Awaited<ReturnType<typeof readModelScreenEntries>>;
  try {
    [rows, dict] = await Promise.all([
      readStockAssetsFields(['category', 'asset_id', 'model', 'screen', 'spec_label'], {}) as Promise<BriefRow[]>,
      readModelScreenEntries(),
    ]);
  } catch {
    return { ok: false, code: 'db', message: '앱 재고를 읽지 못했어요 — 잠시 뒤 다시 해 주세요.' };
  }
  // ★ 사전을 못 읽으면 인치 위험을 못 재므로 멈춤
  if (dict.kind !== 'ok') {
    return { ok: false, code: 'dict', message: '모델 사전을 읽지 못해 인치가 비는지 알 수 없어요 — 잠시 뒤 다시 해 주세요.' };
  }
  const entries = dict.entries;

  const dupKeys = new Set<string>([...dupAssetKeySet(rows), ...noIdDupKeySet(rows)]);
  const pairs: RenamePreviewPair[] = [];
  const candidates: Candidate[] = [];
  const dictLines: Computed['dictLines'] = [];

  valid.forEach((p, pairIdx) => {
    const oldKey = catalogModelKey(p.old);
    const newKey = catalogModelKey(p.next);
    const hitRows = rows.filter((r) => catalogModelKey(r.model) === oldKey);
    const byCat = new Map<string, number>();
    let already = 0;
    let blockedDup = 0;
    let blockedNoId = 0;
    let devices = 0;
    let inchBefore = 0;
    let inchAfter = 0;
    let inchLoss = 0;
    let inchChange = 0;
    const lossCats = new Map<string, string>(); // category → 옛 인치(사전에 넣을 값)

    for (const r of hitRows) {
      const category = txt(r.category);
      byCat.set(category, (byCat.get(category) ?? 0) + 1);
      const assetId = txt(r.asset_id).trim();
      const isAlready = txt(r.model) === p.next;
      let blocked: Candidate['blocked'] = '';
      if (!isAlready) {
        if (assetId === '') blocked = 'no_id';
        else if (dupKeys.has(dupAssetKey(assetId))) blocked = 'dup';
      }
      if (isAlready) already += 1;
      else if (blocked === 'no_id') blockedNoId += 1;
      else if (blocked === 'dup') blockedDup += 1;
      else devices += 1;

      if (!isAlready && isScreenDerived(category)) {
        const before = deriveScreenInch(txt(r.model), entries);
        const after = deriveScreenInch(p.next, entries);
        if (before !== '') inchBefore += 1;
        if (after !== '') inchAfter += 1;
        if (blocked === '') {
          if (before !== '' && after === '') {
            inchLoss += 1;
            if (!lossCats.has(category)) lossCats.set(category, before);
          } else if (before !== '' && after !== '' && before !== after) inchChange += 1;
        }
      }
      candidates.push({ pairIdx, assetId, category, old: txt(r.model), next: p.next, already: isAlready, blocked });
    }

    // 새 이름을 지금 쓰는 기기 수(이미 새 철자인 기기 포함)
    const newHit = oldKey === newKey ? already : rows.filter((r) => catalogModelKey(r.model) === newKey).length;
    for (const [category, inch] of lossCats) dictLines.push({ model: p.next, item: category, inch });

    pairs.push({
      line: p.line,
      old: p.old,
      next: p.next,
      hit: hitRows.length,
      byCategory: [...byCat].map(([category, count]) => ({ category, count })),
      newHit,
      already,
      inchBefore,
      inchAfter,
      inchLoss,
      inchChange,
      blockedDup,
      blockedNoId,
      devices,
      warns: renameWarnings({ next: p.next, newHit, categoryCount: byCat.size }),
    });
  });

  return {
    ok: true,
    c: {
      pairs,
      problems,
      tooMany: parsed.tooMany,
      candidates,
      dictLines,
      needAck: pairs.some((p) => p.inchLoss > 0),
    },
  };
}

async function guard(): Promise<{ user: Awaited<ReturnType<typeof requireUser>> } | Fail> {
  const user = await requireUser();
  const h = await headers();
  if (!isSameSiteRequest(h)) return { ok: false, code: 'not_same_site', message: '이 앱 화면에서만 할 수 있어요.' };
  if (!isSupabaseConfigured()) return { ok: false, code: 'not_configured', message: '앱 DB 설정이 없어 할 수 없어요.' };
  if (DATA_SOURCE !== 'sheets') return { ok: false, code: 'off', message: '지금은 구글시트 연동 중이 아니라 이 기능이 꺼져 있어요.' };
  return { user };
}

// ───────── 미리 보기 ─────────

export async function previewModelRename(input: {
  pairs: string;
}): Promise<{ ok: true; preview: RenamePreview } | { ok: false; code: string; message: string }> {
  const started = Date.now();
  const g = await guard();
  if ('ok' in g) return g;

  const res = await loadAndCompute(txt(input?.pairs));
  if (!res.ok) return res;
  const c = res.c;

  const actionable = c.candidates.filter((x) => !x.already && x.blocked === '');
  const sample: RenamePreviewSample[] = actionable
    .slice(0, SAMPLE_MAX)
    .map((x) => ({ assetId: x.assetId, category: x.category, old: x.old, next: x.next }));
  const devices = actionable.length;

  console.log(`${TAG} preview pairs=${c.pairs.length} devices=${devices} ${Date.now() - started}ms`);
  return {
    ok: true,
    preview: {
      pairs: c.pairs,
      problems: c.problems,
      devices,
      tooMany: c.tooMany,
      tooManyDevices: devices > MODEL_RENAME_DEVICE_MAX,
      sample,
      dictLines: c.dictLines,
      needAck: c.needAck,
    },
  };
}

// ───────── 저장 ─────────

export async function renameModels(input: {
  pairs: string;
  ack: boolean;
  by: string;
}): Promise<{ ok: true; result: RenameResult } | { ok: false; code: string; message: string }> {
  const started = Date.now();
  const g = await guard();
  if ('ok' in g) return g;

  const by = txt(g.user?.name).trim() || txt(input?.by).trim().slice(0, 50);
  if (by === '') return { ok: false, code: 'no_name', message: '쓰는 분 이름을 적어 주세요.' };

  // 서버가 짝을 다시 검사 — 문제 줄이 있으면 요청째 거절
  const parsed = parseRenamePairs(txt(input?.pairs));
  if (parsed.rows.length === 0) return { ok: false, code: 'empty', message: '바꿀 짝이 없어요.' };
  if (parsed.tooMany) return { ok: false, code: 'too_many', message: '짝은 한 번에 30줄까지예요.' };
  const bad = parsed.rows.find((r) => r.problem !== '');
  if (bad) {
    return {
      ok: false,
      code: 'bad_pairs',
      message: `${bad.line}번째 줄: ${RENAME_PROBLEM_TEXT[bad.problem as Exclude<typeof bad.problem, ''>]}`,
    };
  }

  const res = await loadAndCompute(txt(input?.pairs));
  if (!res.ok) return res;
  const c = res.c;

  // ★ 인치가 비는 짝이 있는데 확인이 없으면 요청째 거절
  if (c.needAck && input?.ack !== true) {
    return {
      ok: false,
      code: 'need_ack',
      message: '인치가 비는 짝이 있어요 — "인치가 비는 것을 알고 있어요"에 체크하거나 사전에 먼저 넣어 주세요.',
    };
  }

  const rows: RenameRow[] = [];
  const skippedRows = c.candidates.filter((x) => !x.already && x.blocked !== '');
  for (const s of skippedRows) {
    rows.push({
      assetId: s.assetId,
      category: s.category,
      old: s.old,
      next: s.next,
      status: 'skipped',
      message: s.blocked === 'no_id' ? '자산번호가 비어 있어요.' : '자산번호가 겹쳐 있어요 — 🔢 자산번호 바꾸기로 먼저 정리해 주세요.',
    });
  }
  for (const a of c.candidates.filter((x) => x.already)) {
    rows.push({ assetId: a.assetId, category: a.category, old: a.old, next: a.next, status: 'unchanged', message: '이미 그 이름이에요.' });
  }

  const todo = c.candidates.filter((x) => !x.already && x.blocked === '');
  const chosen = todo.slice(0, MODEL_RENAME_DEVICE_MAX);
  for (const l of todo.slice(MODEL_RENAME_DEVICE_MAX)) {
    rows.push({ assetId: l.assetId, category: l.category, old: l.old, next: l.next, status: 'left', message: '이번엔 못 해서 남겼어요.' });
  }

  // before — 'list' 묶음으로 고른 기기만 다시 읽음
  const beforeById = new Map<string, ReturnType<typeof dbAssetToAsset>>();
  if (chosen.length > 0) {
    try {
      const got = await readStockAssetsFields(STOCK_READ_SETS.list, { assetIds: chosen.map((x) => x.assetId) });
      for (const r of got) {
        const a = dbAssetToAsset(r as unknown as DbAssetSource);
        beforeById.set(`${a.category}|${a.assetId}`, a);
      }
    } catch {
      return { ok: false, code: 'db', message: '앱 재고를 읽지 못했어요 — 잠시 뒤 다시 해 주세요.' };
    }
  }

  const warnings: string[] = [];
  const failedPairs = new Set<number>();
  let done = 0;
  let unchanged = rows.filter((r) => r.status === 'unchanged').length;
  let failed = 0;
  let stopped = false;
  let memoFail = 0;

  for (let i = 0; i < chosen.length; i += 1) {
    const x = chosen[i];
    const leave = (message: string) => {
      for (let j = i; j < chosen.length; j += 1) {
        const y = chosen[j];
        rows.push({ assetId: y.assetId, category: y.category, old: y.old, next: y.next, status: 'left', message });
        failedPairs.add(y.pairIdx);
      }
    };
    if (Date.now() - started > MODEL_RENAME_WALL_MS) {
      leave('시간이 모자라 남겼어요.');
      break;
    }
    const before = beforeById.get(`${x.category}|${x.assetId}`);
    // 서버가 기기를 다시 확인 — 그 사이 이름이 바뀌었거나 사라졌으면 그 줄만 건너뜀
    if (!before || catalogModelKey(before.model) !== catalogModelKey(x.old)) {
      rows.push({ assetId: x.assetId, category: x.category, old: x.old, next: x.next, status: 'failed', message: '그 사이 기기가 바뀌었어요 — 다시 미리 보기를 해 주세요.' });
      failed += 1;
      failedPairs.add(x.pairIdx);
      continue;
    }
    if (before.model === x.next) {
      rows.push({ assetId: x.assetId, category: x.category, old: before.model, next: x.next, status: 'unchanged', message: '이미 그 이름이에요.' });
      unchanged += 1;
      continue;
    }
    try {
      const out = await updateInventoryAsset(x.assetId, { ...before, model: x.next }, before, { noMove: true, noSheet: true });
      if (out.written.length === 0) {
        rows.push({ assetId: x.assetId, category: x.category, old: before.model, next: x.next, status: 'unchanged', message: '바뀐 칸이 없어요.' });
        unchanged += 1;
        continue;
      }
      done += 1;
      rows.push({ assetId: x.assetId, category: x.category, old: before.model, next: x.next, status: 'done', message: '' });
      for (const w of out.warnings) if (warnings.length < 3 && !warnings.includes(w)) warnings.push(w);
      // 자산 이력 — 위치·상태 칸은 전부 null(나간 기기 집계에 안 세게). 실패해도 이름 바꾸기는 성공 그대로
      const logged = await logAssetMovement({
        assetNumber: x.assetId,
        category: x.category,
        fromLocation: null,
        toLocation: null,
        fromStatus: null,
        toStatus: null,
        actor: by,
        memo: renameMemo(before.model, x.next, by),
      });
      if (!logged) memoFail += 1;
    } catch (err) {
      if (isSheetWriteRefused(err)) {
        rows.push({ assetId: x.assetId, category: x.category, old: before.model, next: x.next, status: 'failed', message: err.message });
        failed += 1;
        failedPairs.add(x.pairIdx);
        continue;
      }
      // 표 없음·연결·"썼는지 모름" — 남은 기기도 같은 까닭으로 막히므로 멈춤
      rows.push({
        assetId: x.assetId,
        category: x.category,
        old: before.model,
        next: x.next,
        status: 'failed',
        message: err instanceof Error ? err.message : '앱 재고에 못 썼어요 — 잠시 뒤 다시 해 주세요.',
      });
      failed += 1;
      failedPairs.add(x.pairIdx);
      stopped = true;
      leave('앞에서 오류가 나 멈췄어요.');
      // leave() 는 현재 기기(i)부터 넣으므로 방금 실패 처리한 줄을 빼고 다시 센다
      for (let k = rows.length - 1; k >= 0; k -= 1) {
        const r = rows[k];
        if (r.status === 'left' && r.assetId === x.assetId && r.category === x.category) {
          rows.splice(k, 1);
          break;
        }
      }
      break;
    }
  }

  if (memoFail > 0) warnings.push(`자산 이력을 ${memoFail}건 못 남겼어요 — 이름은 바뀌었어요.`);
  if (done > 0) forgetAssetBriefs();

  const left = rows.filter((r) => r.status === 'left').length;
  const skipped = rows.filter((r) => r.status === 'skipped').length;
  const valid = parsed.rows;
  const leftPairs: string[] = [];
  valid.forEach((p, idx) => {
    if (failedPairs.has(idx)) leftPairs.push(`${p.old} → ${p.next}`);
  });
  // 상한(60대)으로 남긴 기기가 속한 짝도 다시 저장할 대상
  const leftByLimit = new Set<number>();
  for (const l of todo.slice(MODEL_RENAME_DEVICE_MAX)) leftByLimit.add(l.pairIdx);
  valid.forEach((p, idx) => {
    const line = `${p.old} → ${p.next}`;
    if (leftByLimit.has(idx) && !leftPairs.includes(line)) leftPairs.push(line);
  });

  console.log(
    `${TAG} pairs=${valid.length} devices=${todo.length} done=${done} same=${unchanged} skip=${skipped} fail=${failed} left=${left}` +
      `${stopped ? ' stopped' : ''} ${Date.now() - started}ms`,
  );

  return { ok: true, result: { done, unchanged, failed, skipped, left, stopped, rows, warnings, leftPairs } };
}
