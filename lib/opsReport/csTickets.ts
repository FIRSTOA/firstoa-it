/**
 * IT 운영 보고서 — AS 접수·처리 완료를 **CS 서비스(FIRSTOA CS 접수리스트의 IT 탭)** 기준으로 고르기(순수). 사용자 2026-12-17.
 * - CS 가 화면에 보여 주는 상태(접수·진행중·완료)는 DB status 글자 하나가 아님: 이어진 원격 시트 줄이 있으면 그 처리여부가, 없으면 status·처리여부·종료가 정함.
 *   DB status 에는 '전송완료'·'취소' 도 있어 글자로 거르면 빠짐 → CS 창구(R1)가 CS 규칙으로 계산해 준 open(안 끝남)을 그대로 씀.
 * - 우리 접수 표(it_itas_tickets)는 이름표(id)·상호·기기 글을 얻는 데만 씀. 보고서의 줄 보정이 이 id 에 붙어 있어 바꾸지 않음.
 */
import type { ItasWindowRow } from '@/lib/itas/types';

/** CS 에 IT 접수(앱 + 원격 시트 탭)가 다 있는 첫날 — 그 전은 누적 'IT AS접수' 시트 기록뿐이라 예전 방식 그대로 */
export const CS_FROM = '2026-10-01';

export type CsLabel = '접수' | '진행중' | '완료';

const bare = (s: string): string => s.replace(/\s+/g, '');

/** CS 접수리스트가 보여 주는 상태 */
export function csLabelOf(r: ItasWindowRow): CsLabel {
  if (!r.open) return '완료';
  const sheet = r.kind === 'sheet' ? r.state : r.sheet?.seq ? r.sheet.state : null;
  if (sheet !== null) return /^(진행중|처리중|보류)$/.test(bare(sheet)) ? '진행중' : '접수';
  return bare(r.state) === '진행중' || bare(r.handling.start ?? '') ? '진행중' : '접수';
}

/** 끝난 접수의 처리여부 글자(취소·중복·이관을 가르는 데 씀) */
export function csResultOf(r: ItasWindowRow): string {
  const done = bare(r.state) === '취소' ? '취소' : '';
  return (r.handling.result ?? '').trim() || (r.sheet?.state ?? '').trim() || (r.kind === 'sheet' ? r.state.trim() : done);
}

export type CsCopy = { app_key: string | null; cs_sheet_key?: string | null; receipt_date: string; cs_deleted: boolean | null; cs_not_it: boolean | null };

/**
 * 우리 표의 줄 ↔ 방금 CS 에서 읽은 줄 맞추기(CS_FROM 부터의 줄만 넣을 것).
 * - picked: 셀 줄. hits = 그 줄의 CS 값(없으면 우리가 받아 둔 값으로).
 * - fresh: CS 에는 있는데 우리 표(이 기간)에 아직 없는 줄.
 * - ledgerOnly: CS 에 없고 누적 시트에만 있는 줄(안 셈).
 * 같은 CS 접수는 한 번만 셈. goneFrom 이 날짜면 그날부터의 줄은 CS 목록에 없을 때 뺌(CS 에서 지웠거나 IT 가 아니게 된 것), '' 이면 받아 둔 표시로만 뺌.
 */
export function matchCs<T extends CsCopy>(copy: readonly T[], live: readonly ItasWindowRow[], goneFrom: string): { picked: { row: T; hits: ItasWindowRow[] }[]; fresh: ItasWindowRow[]; ledgerOnly: T[] } {
  const byKey = new Map<string, ItasWindowRow>();
  for (const r of live) if (r.kind === 'app' && r.sheet?.seq) byKey.set(`sheet:${r.sheet.month.trim()}:${r.sheet.seq.trim()}`, r);
  for (const r of live) byKey.set(r.key, r);
  const taken = new Set<ItasWindowRow>();
  const picked: { row: T; hits: ItasWindowRow[] }[] = [];
  const ledgerOnly: T[] = [];
  // 앱 열쇠가 있는 줄 먼저 — 앱 줄과 시트 줄이 따로 남아 있으면 앱 줄로 한 번만
  for (const row of [...copy.filter((r) => r.app_key), ...copy.filter((r) => !r.app_key)]) {
    if (!row.app_key && !row.cs_sheet_key) {
      ledgerOnly.push(row);
      continue;
    }
    const own = row.app_key ? byKey.get(row.app_key) : undefined;
    const sheet = row.cs_sheet_key ? byKey.get(row.cs_sheet_key) : undefined;
    // 우리가 이어 둔 시트 줄을 CS 는 다른 앱 접수에 이었으면 CS 를 따름(그 접수를 여기서 세어 버리지 않게)
    const found = own ? (sheet?.kind === 'sheet' ? [own, sheet] : [own]) : sheet ? [sheet] : [];
    const hits = found.filter((r) => !taken.has(r));
    for (const r of found) taken.add(r);
    if (found.length ? !hits.length || hits.every((r) => r.deleted) : row.cs_deleted || row.cs_not_it || (goneFrom && row.receipt_date >= goneFrom)) continue;
    picked.push({ row, hits: hits.filter((r) => !r.deleted) });
  }
  return { picked, fresh: live.filter((r) => !taken.has(r) && !r.deleted), ledgerOnly };
}
