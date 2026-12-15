import 'server-only';
/**
 * 앱 기록 → 오버홀 시트 '오버홀사양' 거울 쓰기 — **시트에 쓰는 곳은 이 파일 한 곳**(설계 docs/tasks/2026-12-10-spec-paste-overhaul.md M10·M11·M13, §8 A1~A7).
 * 계획(어느 줄·어느 칸)은 순수 mirrorPlan.ts, 여기는 차지·읽기·쓰기·결과 기록만.
 *
 *  A1 시트 ID = config overhaulSheetId()(환경값)만. 스위치 OVERHAUL_SHEET_MIRROR=false 거나 환경값이 없으면 **시트 호출 0**(DB 차지도 안 함).
 *  A2 쓰기 직전 같은 실행에서 탭을 다시 읽음(1회 — source.readOverhaulSheet) + 머리줄 A1~S1 확인 → 다르면 아무것도 안 씀.
 *     R(MAC IP, 2026-12-12)는 머리줄 검사에 **안 넣음** — R1 이 'MAC IP' 일 때만(sheet.macReady) 쓰고, 아니면 나머지 칸만 평소대로.
 *  A3 새 줄 = 마지막 값 있는 줄 바로 아래부터(같은 읽기에서 A~T 가 빈 줄 — values.get 이 끝 빈 줄을 안 주므로 그 아래는 빈 줄),
 *     범위 A{n}:Q{n}(O 는 '', R·S 는 범위 밖). T 는 그 줄에 한 칸 따로(같은 batchUpdate) — 범위를 A:T 로 넓혀 R·S 를 덮지 않게.
 *     격자가 모자라면 appendDimension(끝에 줄 더하기)만.
 *     values.append · insertDimension · deleteDimension · 정렬 · 서식 · 탭 조작 없음.
 *  A4 같은 기기·같은 날·같은 원문 줄이 이미 있으면 새 줄 대신 연결(mirrorPlan). 차지(M13) = store.claimOverhaulMirror 조건부 update 를 이긴 실행만 씀.
 *     두 실행이 서로 다른 기록으로 같은 "맨 아래 빈 줄"을 겹쳐 쓰지 않게, 차지 뒤 지금 쓰는 중인 다른 차지(5분 안)가 있으면
 *     가장 먼저 차지한 실행 하나만 쓰고 나머지는 'pending' 으로 돌려 둠(다음 저장·🔁 때).
 *  A5 이미 있는 줄 = 칸마다 빈 칸이거나 mirror_written 과 글자까지 같을 때만(mirrorPlan). N·O·R·S 안 씀(config 가 범위에서 막음).
 *  A6 values.batchUpdate RAW 한 번(새 줄 범위 + 칸 하나씩). A 날짜 = `yyyy. m. d` 글자(config overhaulDateText — 한국 날짜 그대로).
 *  A7 쓴 뒤에만 done + sheet_fingerprint·mirror_written·mirrored_at(내 차지 값일 때만). 확실한 거절 = 'error'(code),
 *     응답 모름(시간 초과·끊김·5xx) = 'writing' 그대로 → 5분 뒤 다음 실행이 다시 읽어 지문 줄이 있으면 done, 없을 때만 다시 붙임.
 * 로그 = `[overhaul-spec]` + 단계·건수·code 만(자산번호·원문·시트 ID 없음). mirror_note = code·칸 이름만.
 */
import { getSheetsClient } from '@/lib/googleAuth';
import {
  newRowValues,
  OVERHAUL_COLUMNS,
  OVERHAUL_LOG_TAG,
  OVERHAUL_TAB,
  overhaulFillCellA1,
  overhaulNewRowA1,
  overhaulSheetId,
  overhaulSheetSwitches,
  type OverhaulCol,
  type OverhaulFillCol,
  type OverhaulNewRowCol,
} from './config';
import { planOverhaulMirror } from './mirrorPlan';
import { readOverhaulRaws, sha256Hex } from './rawStore';
import { overhaulSheetFailure, readOverhaulSheet } from './source';
import {
  claimOverhaulMirror,
  finishOverhaulMirror,
  readOverhaulActiveClaims,
  readOverhaulMirrorTodo,
  type OverhaulSpecMirrorRow,
} from './store';
import type { MirrorPlan, MirrorRecord, MirrorResult } from './types';

/** 한 번에 거울 기록 수(새 줄 + 칸 채우기 — 쓰기 요청은 늘 1번) */
const MIRROR_BATCH = 40;
const WRITE_OPTS = { timeout: 20_000, retry: false } as const;

export type OverhaulMirrorRun = {
  /** off = 스위치·환경값 꺼짐(시트 호출 0) · ran = 실행함 · blocked = 시트 읽기 실패·머리줄 다름(아무것도 안 씀) */
  state: 'off' | 'ran' | 'blocked';
  message: string;
  /** 기록 id → 결과 */
  byId: Map<string, MirrorResult>;
  counts: { done: number; conflict: number; error: number; pending: number };
};

const MSG = {
  off: '시트 거울이 아직 꺼져 있어요 — 앱에만 저장했어요.',
  done: '오버홀 시트에 적었어요.',
  linked: '오버홀 시트에 이미 있는 줄과 이었어요.',
  busy: '다른 저장이 오버홀 시트에 쓰는 중이라 이번엔 안 적었어요 — 잠시 뒤 🔁 다시 적기를 눌러 주세요.',
  taken: '다른 창이 이 기록을 시트에 적는 중이에요.',
  uncertain: '오버홀 시트에 적었는지 응답을 못 받았어요 — 5분 뒤 🔁 다시 적기를 누르면 시트를 다시 읽어 맞춰요(두 줄 안 생김).',
  conflict: '시트에 사람이 다른 글자를 적은 칸은 안 바꿨어요',
  refuse: {
    no_key: '자산번호나 날짜가 없어 오버홀 시트에 줄을 못 만들어요.',
    no_raw: '원문이 없어 오버홀 시트에 새 줄을 못 만들어요.',
    row_gone: '이어 둔 오버홀 시트 줄이 사라졌어요 — 시트를 확인해 주세요(앱은 새 줄을 다시 만들지 않아요).',
    too_long: '칸 글자가 너무 길어 오버홀 시트에 못 적어요.',
  } as Record<string, string>,
};

function emptyRun(state: OverhaulMirrorRun['state'], message: string): OverhaulMirrorRun {
  return { state, message, byId: new Map(), counts: { done: 0, conflict: 0, error: 0, pending: 0 } };
}

function toMirrorRecord(r: OverhaulSpecMirrorRow, rawText: string): MirrorRecord {
  return {
    id: r.id,
    assetId: r.asset_id,
    overhaulDate: r.overhaul_date,
    gubun: r.gubun,
    os: r.os,
    cpu: r.cpu,
    board: r.board,
    memory: r.memory,
    gpu: r.gpu,
    ssd: r.ssd,
    hdd: r.hdd,
    power: r.power,
    caseName: r.case_name,
    worker: r.worker,
    specLabel: r.spec_label,
    serialRaw: r.serial_raw,
    macAddress: r.mac_address ?? '',
    rawText,
    rawHash: r.raw_hash,
    sheetFingerprint: r.sheet_fingerprint,
    mirrorWritten: r.mirror_written as Partial<Record<OverhaulCol, string>>,
  };
}

/** 구글 쓰기 실패 → 확실히 안 써짐(definite) / 모름(uncertain) */
function writeOutcome(err: unknown): { definite: boolean; code: string } {
  const f = overhaulSheetFailure(err, '쓰지');
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const name = typeof err === 'object' && err !== null ? String((err as { name?: unknown }).name ?? '') : '';
  if (f.status !== null && f.status >= 400 && f.status < 500 && f.status !== 408) return { definite: true, code: `write_${f.status}` };
  if (name === 'TimeoutError' || name === 'AbortError' || /timed? ?out|ETIMEDOUT|ECONNRESET|socket hang up|network|fetch failed/i.test(raw)) {
    return { definite: false, code: 'write_unknown' };
  }
  if (f.status !== null && f.status >= 500) return { definite: false, code: `write_${f.status}` };
  // 요청을 보내기 전 실패(인증·설정 등)는 status 없음 — 구글에 안 닿았을 가능성이 크지만 확실하지 않으면 모름으로
  return { definite: false, code: 'write_unknown' };
}

/** 격자 줄 수·탭 번호(gid) — 새 줄이 격자를 넘을 때만 읽음(메타데이터 1번) */
async function readGrid(spreadsheetId: string): Promise<{ sheetId: number; rowCount: number } | null> {
  const res = await getSheetsClient().spreadsheets.get(
    { spreadsheetId, fields: 'sheets(properties(sheetId,title,gridProperties(rowCount)))' },
    WRITE_OPTS,
  );
  const sheet = (res.data.sheets ?? []).find((s) => s.properties?.title === OVERHAUL_TAB);
  const sheetId = sheet?.properties?.sheetId;
  const rowCount = sheet?.properties?.gridProperties?.rowCount;
  return typeof sheetId === 'number' && typeof rowCount === 'number' ? { sheetId, rowCount } : null;
}

/**
 * 거울 한 번 — ids 가 있으면 그 기록만(저장 직후), 없으면 할 일 전부(오래된 것부터 MIRROR_BATCH 개, 🔁).
 * includeConflict = 🔁 다시 적기(사람이 시트 칸을 고쳤을 수 있음).
 */
export async function runOverhaulMirror(opts: { ids?: readonly string[]; includeConflict?: boolean } = {}): Promise<OverhaulMirrorRun> {
  const switches = overhaulSheetSwitches();
  const spreadsheetId = overhaulSheetId();
  if (!switches.mirror || !spreadsheetId) {
    const run = emptyRun('off', MSG.off);
    for (const id of opts.ids ?? []) run.byId.set(id, { state: 'off', text: MSG.off });
    return run;
  }

  // 1) 할 일 → 차지(이긴 것만)
  const todo = await readOverhaulMirrorTodo({ ids: opts.ids, includeConflict: opts.includeConflict, limit: MIRROR_BATCH });
  const run = emptyRun('ran', '');
  const claimed: { row: OverhaulSpecMirrorRow; token: string }[] = [];
  for (const row of todo) {
    const token = await claimOverhaulMirror(row);
    if (token) claimed.push({ row, token });
    else {
      run.byId.set(row.id, { state: 'writing', text: MSG.taken });
      run.counts.pending += 1;
    }
  }
  if (!claimed.length) return run;

  const finish = async (id: string, token: string, f: Parameters<typeof finishOverhaulMirror>[2], result: MirrorResult) => {
    const res = await finishOverhaulMirror(id, token, f);
    if (res === 'fp_taken') {
      // 같은 시트 줄을 다른 기록이 이미 가짐 — done 으로 못 적음
      await finishOverhaulMirror(id, token, { state: 'error', note: 'fp_taken' });
      result = { state: 'error', text: '이 시트 줄은 다른 기록과 이어져 있어요 — 기록을 확인해 주세요.' };
    } else if (res === 'lost') {
      result = { state: 'writing', text: MSG.taken };
    }
    run.byId.set(id, result);
    if (result.state === 'done') run.counts.done += 1;
    else if (result.state === 'conflict') run.counts.conflict += 1;
    else if (result.state === 'error') run.counts.error += 1;
    else run.counts.pending += 1;
  };
  const releaseAll = async (note: string, result: MirrorResult, state: 'pending' | 'error') => {
    for (const c of claimed) await finish(c.row.id, c.token, { state, note }, result);
  };

  // 2) 다른 실행이 쓰는 중이면(먼저 차지한 쪽 하나만) 이번엔 물러남
  const mine = new Set(claimed.map((c) => c.row.id));
  const claims = await readOverhaulActiveClaims();
  const order = (a: { id: string; claimedAt: string }) => `${a.claimedAt}|${a.id}`;
  const first = claims.reduce<{ id: string; claimedAt: string } | null>((m, c) => (m === null || order(c) < order(m) ? c : m), null);
  if (first && !mine.has(first.id)) {
    console.info(`${OVERHAUL_LOG_TAG} mirror busy — 물러남`, claimed.length);
    await releaseAll('busy', { state: 'pending', text: MSG.busy }, 'pending');
    run.message = MSG.busy;
    return run;
  }

  // 3) 원문(N — 새 줄에만) + 쓰기 직전 시트 다시 읽기(A2)
  let raws: Map<string, string>;
  try {
    raws = await readOverhaulRaws(claimed.map((c) => c.row.id));
  } catch {
    await releaseAll('raw_read', { state: 'error', text: '원문을 못 읽어 오버홀 시트에 안 적었어요 — 잠시 뒤 🔁 다시 적기.' }, 'error');
    return { ...run, state: 'blocked', message: '원문을 못 읽어 오버홀 시트에 안 적었어요.' };
  }
  const sheet = await readOverhaulSheet();
  if (!sheet.ok) {
    const note = sheet.code === 'header' ? 'header' : `read_${sheet.code}`;
    await releaseAll(note, { state: 'error', text: sheet.message }, 'error');
    return { ...run, state: 'blocked', message: sheet.message };
  }

  // 4) 계획(순수)
  const records = claimed.map((c) => toMirrorRecord(c.row, raws.get(c.row.id) ?? ''));
  // 새 줄 자리 = max(값 있는 마지막 줄, values.get 줄 수) + 1 — 공백만 든 줄도 덮지 않게
  // macReady = 사람이 시트 R1 에 'MAC IP' 를 적었을 때만 R 을 씀(2026-12-12 — 아니면 나머지 칸만 평소대로)
  const batch = planOverhaulMirror(records, sheet.rows, sheet.lastValueRow, sha256Hex, sheet.macReady);
  const tokenOf = new Map(claimed.map((c) => [c.row.id, c.token]));

  // 5) 쓸 범위 만들기(칸 검사는 config 가 throw — 허용 밖 칸이면 아무것도 안 씀)
  type Data = { range: string; values: string[][] };
  const data: Data[] = [];
  let maxRow = 0;
  try {
    for (const p of batch.plans) {
      if (p.kind === 'new_row') {
        const obj: Partial<Record<OverhaulNewRowCol, string>> = {};
        OVERHAUL_COLUMNS.slice(0, 17).forEach((col, i) => {
          if (col !== 'O') (obj as Record<string, string>)[col] = String(p.values[i] ?? '');
        });
        data.push({ range: overhaulNewRowA1(p.rowNumber), values: [newRowValues(obj)] });
        // R(MAC IP)는 새 줄 범위(A~Q) 밖이라 같은 batchUpdate 안에서 한 칸 따로 — 사이 S(작업내역)·T(난이도)는 안 건드림
        for (const c of p.extraCells) data.push({ range: overhaulFillCellA1(c.col as OverhaulFillCol, p.rowNumber), values: [[c.value]] });
        maxRow = Math.max(maxRow, p.rowNumber);
      } else if (p.kind === 'fill') {
        for (const c of p.cells) data.push({ range: overhaulFillCellA1(c.col as OverhaulFillCol, p.rowNumber), values: [[c.value]] });
      }
    }
  } catch {
    console.error(`${OVERHAUL_LOG_TAG} mirror 계획에 허용 밖 칸 — 아무것도 안 씀`);
    await releaseAll('bad_plan', { state: 'error', text: '오버홀 시트에 쓸 칸 계획이 이상해 아무것도 안 적었어요 — 관리자에게 알려 주세요.' }, 'error');
    return { ...run, state: 'blocked', message: '거울 계획 오류' };
  }

  // 6) 격자 줄이 모자라면 끝에 줄 더하기(appendDimension 만)
  if (maxRow > 0) {
    try {
      const grid = await readGrid(spreadsheetId);
      if (!grid) throw new Error('grid');
      if (grid.rowCount < maxRow) {
        await getSheetsClient().spreadsheets.batchUpdate(
          {
            spreadsheetId,
            requestBody: { requests: [{ appendDimension: { sheetId: grid.sheetId, dimension: 'ROWS', length: maxRow - grid.rowCount } }] },
          },
          WRITE_OPTS,
        );
      }
    } catch (err) {
      const o = writeOutcome(err);
      console.warn(`${OVERHAUL_LOG_TAG} mirror 격자 확인·줄 더하기 실패`, o.code);
      // 줄 더하기만 실패 — 값은 아직 안 씀. 응답을 모르면 빈 줄이 더해졌을 수 있지만 값 쓰기 전이라 다시 해도 겹치지 않음
      await releaseAll(`grid_${o.code}`, { state: 'error', text: '오버홀 시트 줄을 늘리지 못했어요 — 잠시 뒤 🔁 다시 적기.' }, 'error');
      return { ...run, state: 'blocked', message: '오버홀 시트 줄을 늘리지 못했어요.' };
    }
  }

  // 7) 값 쓰기 — 한 번(RAW)
  let written = false;
  if (data.length) {
    try {
      await getSheetsClient().spreadsheets.values.batchUpdate(
        { spreadsheetId, requestBody: { valueInputOption: 'RAW', data } },
        WRITE_OPTS,
      );
      written = true;
    } catch (err) {
      const o = writeOutcome(err);
      console.warn(`${OVERHAUL_LOG_TAG} mirror 쓰기 실패`, o.code, data.length);
      if (!o.definite) {
        // 응답 모름 — 'writing' 그대로(5분 뒤 다음 실행이 다시 읽어 판단). 바로 다시 붙이지 않음(A7)
        for (const c of claimed) {
          run.byId.set(c.row.id, { state: 'writing', text: MSG.uncertain });
          run.counts.pending += 1;
        }
        run.message = MSG.uncertain;
        return run;
      }
      await releaseAll(o.code, { state: 'error', text: '오버홀 시트에 못 적었어요 — 잠시 뒤 🔁 다시 적기.' }, 'error');
      return { ...run, state: 'blocked', message: '오버홀 시트에 못 적었어요.' };
    }
  }

  // 8) 결과 기록(내 차지일 때만)
  for (const p of batch.plans) {
    const token = tokenOf.get(p.recordId);
    if (!token) continue;
    await finishPlan(p, token, written, finish);
  }
  if (batch.plans.length || written) {
    console.info(`${OVERHAUL_LOG_TAG} mirror`, `done=${run.counts.done}`, `conflict=${run.counts.conflict}`, `error=${run.counts.error}`, `cells=${data.length}`);
  }
  return run;
}

async function finishPlan(
  p: MirrorPlan,
  token: string,
  written: boolean,
  finish: (id: string, token: string, f: Parameters<typeof finishOverhaulMirror>[2], result: MirrorResult) => Promise<void>,
): Promise<void> {
  if (p.kind === 'refuse') {
    await finish(p.recordId, token, { state: 'error', note: p.code }, { state: 'error', text: MSG.refuse[p.code] ?? '오버홀 시트에 못 적었어요.' });
    return;
  }
  if (p.kind === 'new_row') {
    await finish(
      p.recordId,
      token,
      { state: 'done', sheetFingerprint: p.fingerprint, sheetRowHint: p.rowNumber, written: p.written as Record<string, string>, note: 'new_row', touched: written },
      { state: 'done', text: MSG.done },
    );
    return;
  }
  const conflict = p.conflicts.length > 0;
  const note = [p.link ? 'linked' : 'fill', p.duplicateRows ? 'dup_rows' : '', conflict ? `conflict:${p.conflicts.join(',')}` : ''].filter(Boolean).join(' ');
  await finish(
    p.recordId,
    token,
    {
      state: conflict ? 'conflict' : 'done',
      sheetFingerprint: p.fingerprint,
      sheetRowHint: p.rowNumber,
      written: p.written as Record<string, string>,
      note,
      touched: true,
    },
    conflict
      ? { state: 'conflict', conflicts: p.conflicts, text: `${MSG.conflict}(${p.conflicts.join('·')}).` }
      : { state: 'done', text: p.link ? MSG.linked : MSG.done },
  );
}
