import type { AssetWhat } from '@/lib/inventory/assetWhat';
import { bucketOf, isEmptyWhat } from '@/lib/inventory/assetWhat';
import { gubunFromLabel, isGubunCode } from '@/lib/inventory/gubunRule';

/**
 * 나간 기기 집계(설계 2026-12-02-asset-history-spec-forecast B·N1~N3) — 순수 함수(시트·DB 안 읽음).
 * "나감" = IT재고 위치가 '임대중'으로 바뀐 기기. 자산 이력의 두 종류 줄을 합쳐 셈:
 *  ① 출고 준비 완료 보고 메모 줄(보고) — 날짜는 메모 안의 납품일  ② 위치가 임대중으로 바뀐 줄(손) — 날짜는 기록한 날(한국)
 */

// ───────── 출고 준비 재고 반영 메모(글자는 이 한 곳에서만 — 바꾸면 옛 줄과 안 맞음) ─────────

export const PREP_STOCK_MEMO_HEAD = '출고 준비 완료 보고 — ';

/** app/shipment-prep/reportActions.ts applyStockUnit 이 쓰던 템플릿 그대로(company 는 가공 없이 원본) */
export function prepStockMemo(ctx: { company: string; date: string; kind: string }): string {
  return `출고 준비 완료 보고 — ${ctx.company} (${ctx.date} ${ctx.kind})`;
}

/** prepStockMemo 의 글자를 되읽음 — 업체명에 괄호가 있어도 맨 끝 "(날짜 종류)" 만 떼어 냄. 이 모양이 아니면 null */
export function parsePrepStockMemo(memo: string): { company: string; date: string; kind: string } | null {
  if (typeof memo !== 'string' || !memo.startsWith(PREP_STOCK_MEMO_HEAD)) return null;
  const m = /^출고 준비 완료 보고 — ([\s\S]*) \(([^ ()]*) ([^()]*)\)$/.exec(memo);
  if (!m) return null;
  return { company: m[1], date: m[2], kind: m[3] };
}

// ───────── 타입 ─────────

export type OutboundEvent = {
  assetNumber: string;
  category: string;
  /** 나간 날(납품일 / 손으로 바꾼 날 — 'YYYY-MM-DD' 한국) */
  date: string;
  source: 'report' | 'manual';
  company: string;
  kind: string;
  what: AssetWhat;
  whatFrom: 'record' | 'pair' | 'live' | 'none';
  movementIds: string[];
};

export type OutboundSummary = {
  from: string;
  to: string;
  total: number;
  report: number;
  manual: number;
  groups: { category: string; total: number; rows: { bucket: string; count: number; events: OutboundEvent[] }[] }[];
};

/** 집계가 읽는 이력 줄(AssetMovement 의 일부) */
export type OutboundMovement = {
  id: string;
  assetNumber: string;
  category: string;
  movedAt: string;
  fromLocation: string | null;
  toLocation: string | null;
  memo: string;
  detailCode: string;
  specLabel: string;
  model: string;
};

export type LiveWhatMap = Record<string, AssetWhat & { category: string }>;

// ───────── 규칙 ─────────

const OUT = '임대중';
const PAIR_MS = 10 * 60_000; // 같은 기기 위치 수정 줄과 메모 줄(같은 반영)
const MERGE_MS = 3 * 24 * 3600_000; // N2: 손 줄과 보고 줄이 3일 안이면 보고 하나로
const MOVE_MEMO = '위치 수정';

export function kstYmd(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Date(t + 9 * 3600_000).toISOString().slice(0, 10);
}

const PC_CATEGORIES = new Set(['노트북', '데스크탑']);

/**
 * 노트북·데스크탑인데 구분이 우리 구분코드 꼴이 아닌가(빈칸·확인필요 등).
 * 이런 기록은 bucketOf 가 모델명으로 묶어 버림 — 2026-12-10 신고: 출고 때 사양(B)이 비어 시트 A 구분이 빈 값이라
 * 이력에 모델명만 남은 노트북이 집계에 구분 대신 모델명 줄로 나옴. 그래서 기록이 있어도 구분을 더 찾아봄(bucketOf 는 그대로 — 재고 현황판과 같은 글자).
 */
export function needsPcGubun(category: string, w: AssetWhat): boolean {
  return PC_CATEGORIES.has(category) && !isGubunCode(w.detailCode);
}

/** 기록된 사양으로 구분 계산(시트 A 수식 사본 — 시트 읽기 0). 우리 구분코드 꼴이 나올 때만, 아니면 '' */
function gubunFromRecordedSpec(category: string, w: AssetWhat): string {
  if (!PC_CATEGORIES.has(category) || !w.specLabel.trim()) return '';
  const code = gubunFromLabel(category as '노트북' | '데스크탑', w.specLabel.trim());
  return isGubunCode(code) ? code : '';
}

const tOf = (r: OutboundMovement) => Date.parse(r.movedAt);
const hasRecord = (r: OutboundMovement) => !isEmptyWhat({ detailCode: r.detailCode, specLabel: r.specLabel, model: r.model });
const whatOfRow = (r: OutboundMovement): AssetWhat => ({ detailCode: r.detailCode, specLabel: r.specLabel, model: r.model });

type Cand = { row: OutboundMovement; source: 'report' | 'manual'; date: string; company: string; kind: string; ids: string[] };

/**
 * 이력 줄 → 나간 기기 목록 합치기.
 * N1 보고(메모 줄)·손(임대중으로 바뀐 줄) / N2 같은 기기 같은 날 1대·손+보고 3일 안이면 보고 하나·같은 날 되돌림은 안 셈.
 * rows 는 기간 앞 7일·뒤 하루 여유를 두고 읽은 것(날짜 거르기는 여기서 range 로).
 */
export function buildOutboundEvents(
  rows: readonly OutboundMovement[],
  range: { from: string; to: string },
  live?: LiveWhatMap,
): OutboundEvent[] {
  const byAsset = new Map<string, OutboundMovement[]>();
  for (const r of rows) {
    if (!r.assetNumber) continue;
    const list = byAsset.get(r.assetNumber) ?? [];
    list.push(r);
    byAsset.set(r.assetNumber, list);
  }

  const events: OutboundEvent[] = [];
  for (const [assetNumber, list] of byAsset) {
    const reports: Cand[] = [];
    const manuals: Cand[] = [];
    for (const r of list) {
      if (!Number.isFinite(tOf(r))) continue;
      const parsed = parsePrepStockMemo(r.memo);
      if (parsed) {
        // 납품일을 못 읽으면(예전 글) 기록한 날로
        reports.push({ row: r, source: 'report', date: /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : kstYmd(r.movedAt), company: parsed.company, kind: parsed.kind, ids: [r.id] });
      } else if (r.toLocation === OUT && r.fromLocation !== OUT) {
        manuals.push({ row: r, source: 'manual', date: kstYmd(r.movedAt), company: '', kind: '', ids: [r.id] });
      }
    }

    // N2: 손 줄 뒤 같은 날 임대중에서 다시 나왔으면(잘못 누름) 안 셈
    const returns = list.filter((r) => r.fromLocation === OUT && r.toLocation !== OUT && Number.isFinite(tOf(r)));
    const keptManuals = manuals.filter(
      (m) => !returns.some((x) => tOf(x) > tOf(m.row) && kstYmd(x.movedAt) === m.date),
    );

    // 손 줄이 3일 안 보고 줄과 겹치면 보고 하나로 합침(ids 만 더함)
    const solo: Cand[] = [];
    for (const m of keptManuals) {
      const near = reports
        .filter((rp) => Math.abs(tOf(rp.row) - tOf(m.row)) <= MERGE_MS)
        .sort((a, b) => Math.abs(tOf(a.row) - tOf(m.row)) - Math.abs(tOf(b.row) - tOf(m.row)))[0];
      if (near) near.ids.push(m.row.id);
      else solo.push(m);
    }

    // 같은 기기 같은 날 = 1대(보고가 손보다 앞)
    const byDay = new Map<string, Cand>();
    for (const c of [...reports, ...solo]) {
      const prev = byDay.get(c.date);
      if (!prev) byDay.set(c.date, { ...c, ids: [...c.ids] });
      else {
        for (const id of c.ids) if (!prev.ids.includes(id)) prev.ids.push(id);
        if (prev.source === 'manual' && c.source === 'report') {
          byDay.set(c.date, { ...c, ids: prev.ids });
        }
      }
    }

    for (const c of byDay.values()) {
      if (c.date < range.from || c.date > range.to) continue;
      const category = c.row.category;
      // 구분·사양: ① 그 줄(또는 같은 날 합쳐진 줄)에 기록 ② 같은 기기 10분 안 위치 수정 줄 ③ 지금 시트 값 ④ 없음
      const own = [c.row, ...list.filter((r) => c.ids.includes(r.id) && r.id !== c.row.id)].find(hasRecord);
      let what: AssetWhat = { detailCode: '', specLabel: '', model: '' };
      let whatFrom: OutboundEvent['whatFrom'] = 'none';
      if (own) {
        what = whatOfRow(own);
        whatFrom = 'record';
      } else {
        const pair = list
          .filter((r) => r.memo === MOVE_MEMO && hasRecord(r) && Math.abs(tOf(r) - tOf(c.row)) <= PAIR_MS)
          .sort((a, b) => Math.abs(tOf(a) - tOf(c.row)) - Math.abs(tOf(b) - tOf(c.row)))[0];
        const lv = live?.[assetNumber];
        if (pair) {
          what = whatOfRow(pair);
          whatFrom = 'pair';
        } else if (lv) {
          what = { detailCode: lv.detailCode, specLabel: lv.specLabel, model: lv.model };
          whatFrom = 'live';
        }
      }
      // PC 인데 구분이 구분코드 꼴이 아니면(모델명·사양만 기록된 줄 등):
      // ⓐ 기록된 사양으로 계산(시트 A 수식 사본, 출고 때 값) → ⓑ 지금 IT재고 구분(같은 품목, 그 요청에서 이미 읽은 값) → ⓒ 그대로(bucketOf 가 모델명으로)
      if (needsPcGubun(category, what)) {
        const calc = gubunFromRecordedSpec(category, what);
        const now = live?.[assetNumber];
        if (calc) {
          what = { ...what, detailCode: calc };
        } else if (now && now.category === category && isGubunCode(now.detailCode)) {
          what = { detailCode: now.detailCode, specLabel: now.specLabel, model: now.model };
          whatFrom = 'live';
        }
      }
      events.push({
        assetNumber,
        category,
        date: c.date,
        source: c.source,
        company: c.company,
        kind: c.kind,
        what,
        whatFrom,
        movementIds: c.ids,
      });
    }
  }
  return events;
}

const CATEGORY_ORDER = ['노트북', '데스크탑', '모니터'];

/** 이력 줄 → 품목 → 구분 → 대수 */
export function buildOutboundSummary(
  rows: readonly OutboundMovement[],
  range: { from: string; to: string },
  live?: LiveWhatMap,
): OutboundSummary {
  const events = buildOutboundEvents(rows, range, live);
  const byCat = new Map<string, Map<string, OutboundEvent[]>>();
  for (const e of events) {
    const b = bucketOf(e.category, e.what);
    const m = byCat.get(e.category) ?? new Map<string, OutboundEvent[]>();
    byCat.set(e.category, m);
    const arr = m.get(b) ?? [];
    arr.push(e);
    m.set(b, arr);
  }
  const rank = (c: string) => {
    const i = CATEGORY_ORDER.indexOf(c);
    return i < 0 ? CATEGORY_ORDER.length : i;
  };
  const groups = [...byCat.entries()]
    .map(([category, m]) => {
      const rowsOut = [...m.entries()]
        .map(([bucket, evs]) => ({
          bucket,
          count: evs.length,
          events: evs.sort((a, b) => (a.date === b.date ? a.assetNumber.localeCompare(b.assetNumber) : b.date.localeCompare(a.date))),
        }))
        .sort((a, b) => b.count - a.count || a.bucket.localeCompare(b.bucket, 'ko'));
      return { category, total: rowsOut.reduce((s, r) => s + r.count, 0), rows: rowsOut };
    })
    .sort((a, b) => rank(a.category) - rank(b.category) || a.category.localeCompare(b.category, 'ko'));
  return {
    from: range.from,
    to: range.to,
    total: events.length,
    report: events.filter((e) => e.source === 'report').length,
    manual: events.filter((e) => e.source === 'manual').length,
    groups,
  };
}
