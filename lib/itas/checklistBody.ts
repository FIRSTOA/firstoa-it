/*
 * ITAS ⑥-a 점검표 본문 모양 검사 + 꾸밈 조각 나누기(순수 — 타입만 import). 설계 docs/tasks/2026-12-10-itas-stage3.md §7-1.
 * 화면·서버·(⑥-b)AI 결과가 같은 validateBody 를 씀. 꾸밈은 `**굵게**` · `!!빨강!!` 두 가지뿐 — 화면은 parseRich 조각을 React 글로 그림
 * (HTML 문자열·dangerouslySetInnerHTML 을 쓰지 말 것).
 */
import type { ChecklistBody, ChecklistHead, CkBox, CkCell, CkLine, CkOutcome } from './checklists/types';

export const CK_LIMITS = {
  title: 40,
  subtitle: 60,
  warning: 240,
  boxesMin: 1,
  boxesMax: 6,
  boxTitle: 24,
  boxLines: 8,
  line: 160,
  foot: 160,
  outcomes: 4,
  when: 24,
  then: 80,
  flowMax: 7,
  flowItem: 16,
  recordRows: 8,
  cellLabel: 12,
  options: 5,
  option: 8,
  principle: 80,
  shortName: 30,
  /** UTF-8 바이트(한글 3바이트) — DB 검사 pg_column_size(body) < 32768 보다 넉넉히 낮게(sql-review 12-10) */
  bodyBytes: 24000,
  headVendor: 60,
  headDate: 20,
  headPerson: 20,
} as const;

const LINE_KINDS = ['bullet', 'text', 'code', 'note', 'head', 'quote'] as const;
const OUTCOME_TONES = ['ok', 'bad', 'warn'] as const;

/** 꾸밈 조각 — 화면이 {t, bold, red} 마다 <span>/<strong> 으로 그림 */
export type RichPiece = { t: string; bold: boolean; red: boolean };

/** `**`·`!!` 가 짝수 개인가(짝이 맞아야 저장 가능) */
export function richPaired(s: string): boolean {
  const count = (m: string) => s.split(m).length - 1;
  return count('**') % 2 === 0 && count('!!') % 2 === 0;
}

/** 글 → 꾸밈 조각(기호는 조각에서 빠짐, 빈 조각 없음). 짝이 안 맞는 글이 와도 throw 없이 남은 기호를 글자로 둠 */
export function parseRich(text: string): RichPiece[] {
  const s = text ?? '';
  if (!richPaired(s)) return s ? [{ t: s, bold: false, red: false }] : [];
  const out: RichPiece[] = [];
  let bold = false;
  let red = false;
  let buf = '';
  const flush = () => {
    if (buf) out.push({ t: buf, bold, red });
    buf = '';
  };
  for (let i = 0; i < s.length; ) {
    const two = s.slice(i, i + 2);
    if (two === '**') {
      flush();
      bold = !bold;
      i += 2;
    } else if (two === '!!') {
      flush();
      red = !red;
      i += 2;
    } else {
      buf += s[i];
      i += 1;
    }
  }
  flush();
  return out;
}

/** 줄 종류에 맞는 조각 — code 줄은 꾸밈 없이 글자 그대로 한 조각 */
export function lineRich(line: CkLine): RichPiece[] {
  if (line.k === 'code') return line.t ? [{ t: line.t, bold: false, red: false }] : [];
  return parseRich(line.t);
}

/** 꾸밈 기호를 뺀 보이는 글(길이·검색용) */
export function plainOf(text: string): string {
  return parseRich(text)
    .map((p) => p.t)
    .join('');
}

export type ValidateResult = { ok: true; body: ChecklistBody } | { ok: false; error: string };

function str(v: unknown, max: number, label: string, opts: { required?: boolean; rich?: boolean } = {}): { v: string } | { err: string } {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') return { err: `${label} 은(는) 글이어야 해요` };
  // 제어 문자(줄바꿈·탭 포함) 제거 — 한 줄 글만
  const s = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (opts.required && !s) return { err: `${label} 을(를) 적어 주세요` };
  if (s.length > max) return { err: `${label} 은(는) ${max}자까지예요` };
  if (opts.rich && !richPaired(s)) return { err: `${label} 의 꾸밈 기호(** 또는 !!)가 짝이 안 맞아요` };
  return { v: s };
}

/** 본문 모양 검사 + 다듬기(JSON → ChecklistBody). 알 수 없는 칸은 버림. 화면·서버·AI 결과 공용 */
export function validateBody(input: unknown): ValidateResult {
  const fail = (error: string): ValidateResult => ({ ok: false, error });
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('점검표 본문이 올바르지 않아요');
  const b = input as Record<string, unknown>;
  if (b.v !== 1) return fail('점검표 본문 버전이 맞지 않아요');

  const title = str(b.title, CK_LIMITS.title, '제목', { required: true });
  if ('err' in title) return fail(title.err);
  const subtitle = str(b.subtitle, CK_LIMITS.subtitle, '부제');
  if ('err' in subtitle) return fail(subtitle.err);
  const warning = str(b.warning, CK_LIMITS.warning, '경고', { rich: true });
  if ('err' in warning) return fail(warning.err);
  const principle = str(b.principle, CK_LIMITS.principle, '원칙', { rich: true });
  if ('err' in principle) return fail(principle.err);
  const shortName = str(b.shortName, CK_LIMITS.shortName, '짧은 이름');
  if ('err' in shortName) return fail(shortName.err);

  if (!Array.isArray(b.boxes) || b.boxes.length < CK_LIMITS.boxesMin || b.boxes.length > CK_LIMITS.boxesMax)
    return fail(`상자는 ${CK_LIMITS.boxesMin}~${CK_LIMITS.boxesMax}개예요`);
  const boxes: CkBox[] = [];
  for (let bi = 0; bi < b.boxes.length; bi++) {
    const raw = b.boxes[bi] as Record<string, unknown> | null;
    const at = `상자 ${bi + 1}`;
    if (!raw || typeof raw !== 'object') return fail(`${at} 이(가) 올바르지 않아요`);
    const bt = str(raw.title, CK_LIMITS.boxTitle, `${at} 제목`, { required: true });
    if ('err' in bt) return fail(bt.err);
    if (!Array.isArray(raw.lines ?? [])) return fail(`${at} 줄이 올바르지 않아요`);
    const rawLines = (raw.lines ?? []) as unknown[];
    if (rawLines.length > CK_LIMITS.boxLines) return fail(`${at} 줄은 ${CK_LIMITS.boxLines}개까지예요`);
    const lines: CkLine[] = [];
    for (const rl of rawLines) {
      const l = rl as Record<string, unknown> | null;
      if (!l || typeof l !== 'object' || !(LINE_KINDS as readonly unknown[]).includes(l.k)) return fail(`${at} 줄 종류가 올바르지 않아요`);
      const k = l.k as CkLine['k'];
      const t = str(l.t, CK_LIMITS.line, `${at} 줄`, { required: true, rich: k !== 'code' });
      if ('err' in t) return fail(t.err);
      lines.push({ k, t: t.v });
    }
    if (!Array.isArray(raw.outcomes ?? [])) return fail(`${at} 결과 뜻이 올바르지 않아요`);
    const rawOut = (raw.outcomes ?? []) as unknown[];
    if (rawOut.length > CK_LIMITS.outcomes) return fail(`${at} 결과 뜻은 ${CK_LIMITS.outcomes}개까지예요`);
    const outcomes: CkOutcome[] = [];
    for (const ro of rawOut) {
      const o = ro as Record<string, unknown> | null;
      if (!o || typeof o !== 'object' || !(OUTCOME_TONES as readonly unknown[]).includes(o.tone)) return fail(`${at} 결과 뜻 색이 올바르지 않아요`);
      const when = str(o.when, CK_LIMITS.when, `${at} 결과 조건`, { required: true });
      if ('err' in when) return fail(when.err);
      const then = str(o.then, CK_LIMITS.then, `${at} 결과 뜻`, { required: true, rich: true });
      if ('err' in then) return fail(then.err);
      outcomes.push({ when: when.v, then: then.v, tone: o.tone as CkOutcome['tone'] });
    }
    let foot: CkBox['foot'] = null;
    if (raw.foot !== null && raw.foot !== undefined) {
      const f = raw.foot as Record<string, unknown>;
      if (typeof f !== 'object' || (f.tone !== 'info' && f.tone !== 'bad')) return fail(`${at} 바닥 글이 올바르지 않아요`);
      const ft = str(f.t, CK_LIMITS.foot, `${at} 바닥 글`, { required: true, rich: true });
      if ('err' in ft) return fail(ft.err);
      foot = { t: ft.v, tone: f.tone };
    }
    boxes.push({ title: bt.v, lines, outcomes, foot });
  }

  const rawFlow = b.flow ?? [];
  if (!Array.isArray(rawFlow) || rawFlow.length > CK_LIMITS.flowMax) return fail(`작업 순서는 ${CK_LIMITS.flowMax}칸까지예요`);
  const flow: string[] = [];
  for (const f of rawFlow) {
    const s = str(f, CK_LIMITS.flowItem, '작업 순서 칸', { required: true });
    if ('err' in s) return fail(s.err);
    flow.push(s.v);
  }

  const rawRec = b.record ?? [];
  if (!Array.isArray(rawRec) || rawRec.length > CK_LIMITS.recordRows) return fail(`현장 결과 표는 ${CK_LIMITS.recordRows}줄까지예요`);
  const record: CkCell[][] = [];
  for (let ri = 0; ri < rawRec.length; ri++) {
    const row = rawRec[ri];
    if (!Array.isArray(row) || row.length < 1 || row.length > 2) return fail(`현장 결과 ${ri + 1}줄은 칸 1~2개예요`);
    const cells: CkCell[] = [];
    for (const rc of row) {
      const c = rc as Record<string, unknown> | null;
      if (!c || typeof c !== 'object' || (c.kind !== 'blank' && c.kind !== 'check')) return fail(`현장 결과 ${ri + 1}줄 칸이 올바르지 않아요`);
      const label = str(c.label, CK_LIMITS.cellLabel, '현장 결과 칸 이름', { required: true });
      if ('err' in label) return fail(label.err);
      const rawOpt = c.options ?? [];
      if (!Array.isArray(rawOpt) || rawOpt.length > CK_LIMITS.options) return fail(`현장 결과 고르기는 ${CK_LIMITS.options}개까지예요`);
      const options: string[] = [];
      for (const o of rawOpt) {
        const s = str(o, CK_LIMITS.option, '현장 결과 고르기', { required: true });
        if ('err' in s) return fail(s.err);
        options.push(s.v);
      }
      if (c.kind === 'blank' && options.length > 0) return fail('빈칸 칸에는 고르기를 둘 수 없어요');
      cells.push({ label: label.v, kind: c.kind, options, other: c.kind === 'check' && c.other === true });
    }
    record.push(cells);
  }

  const body: ChecklistBody = {
    v: 1,
    title: title.v,
    subtitle: subtitle.v,
    warning: warning.v,
    boxes,
    flow,
    record,
    principle: principle.v,
    shortName: shortName.v,
  };
  if (new TextEncoder().encode(JSON.stringify(body)).length > CK_LIMITS.bodyBytes) return fail('점검표가 너무 길어요');
  return { ok: true, body };
}

/** 머리(업체명·점검일·담당자) 다듬기 — 빈칸 허용(종이에 빈 줄). 모르는 값은 빈 글 */
export function cleanHead(input: unknown): ChecklistHead {
  const h = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const one = (v: unknown, max: number) =>
    (typeof v === 'string' ? v : '')
      .replace(/[\u0000-\u001f\u007f]+/g, ' ')
      .trim()
      .slice(0, max);
  return { vendor: one(h.vendor, CK_LIMITS.headVendor), date: one(h.date, CK_LIMITS.headDate), person: one(h.person, CK_LIMITS.headPerson) };
}
