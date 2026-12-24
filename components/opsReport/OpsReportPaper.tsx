import { Fragment, type ReactNode } from 'react';
import { areaLabelOf } from '@/lib/opsReport/aggregate';
import { BLANK_NONE, blankTickets, isBlank, type BlankTickets } from '@/lib/opsReport/blank';
import { branchRows } from '@/lib/opsReport/branches';
import { HOW_LABEL, makerModel, minText, NEED_ACTION, NEED_ASSET, NO_TIME, sumText, supportText, type SupportSum } from '@/lib/opsReport/detail';
import { canFix, isOut, LINE_KIND_LABEL, LINE_STATE_LABEL, supportOf, type OpsLine } from '@/lib/opsReport/lines';
import { isMonthPeriod } from '@/lib/opsReport/period';
import {
  AREA_TONE,
  areaAutoText,
  areaContent,
  areaNextOf,
  areaNoteOf,
  areaStatusOf,
  assetDiff,
  assetMoveNow,
  assetsNow,
  dateDot,
  diffText,
  envDates,
  fmtNum,
  noCheckText,
  parseItems,
  periodText,
  proposalDetails,
  proposalLine,
  proposalsOf,
  textOf,
  type PaperItem,
} from '@/lib/opsReport/paperText';
import { costFormula, hoursFormula, SAVING_NOTICE, savingOf, savingText, wonOf, type Saving } from '@/lib/opsReport/saving';
import { OPS_AREA_STATUS_LABEL, OPS_AREAS, type OpsAreaKey, type OpsAssetKey, type OpsAuto, type OpsManual, type OpsSavingKey } from '@/lib/opsReport/types';

/**
 * 고객 제출용 IT 운영 보고서 종이 — 사용자 견본(2026-12-16 5차 — "월간 보고서 디자인 및 수정 기능 개선" 이미지 22·23) 모양. hook 없음(서버 인쇄 페이지·화면 상세 둘 다 씀).
 * 순서: 남색 머리 → 고객사·보고일 → 이번 달 운영 결론 → 카드 4개 → 7대 IT 관리영역 상태 → 운영 성과 → 관리 필요사항 | 다음 달 조치 계획
 *   → 관리 자산 변동 현황 → 업무시간·비용 절감 추정 산정 → 고객 맞춤 IT 개선 제안 → 회사 띠 → 부록 1 기술지원 상세 내역 · 부록 2 관리 자산 상세 목록.
 * - 부록은 **가로 종이 따로**(2026-12-17 — 칸이 여덟이라 세로면 글자가 잘림. 본문은 세로 그대로). 부록을 나누기 전에 취합한 사본(auto.detail 없음)은 예전 부록 그대로(OldAppendix) — 확정 전 보고서는 열 때 새로 취합하므로(query.renewAuto) 확정본만 이 모양.
 * - 한 장씩 나누지 않고 이어 그림 — 인쇄 때 상자·표 줄이 쪽 사이에서 안 갈라지게만 막음(opsReport.css). 보통 첫 장 = 머리~조치 계획.
 * - 저절로 나오는 글·숫자와 담당자 글의 앞뒤는 lib/opsReport/paperText.ts 한 곳(여기선 그리기만).
 * - slots: 상세 수정 모드가 칸 자리에 입력칸을 끼움(없으면 글자).
 * - 통합 보고서(auto.branches — 2026-12-21): 고객사 옆 '지점 n곳 통합', 부록 1 위 지점별 표, 부록 1·2 에 '지점' 칸(부록 2 는 지점 순). 보통 보고서는 전과 같음.
 * - tools: 화면 상세만 — 자산 변동·개선 제안 제목 옆 [수정](오른쪽 편집 창)과 손으로 적은 수의 '수동' 표시. 인쇄·PDF 에는 안 나옴.
 * - auto·lines = 상세 이력 보정까지 반영한 최종 값(lines.finalOf) — 카드 숫자와 부록 줄이 같은 곳에서 나옴. 제외한 줄·'취합 상태' 칸·보류한 조치 글 안내는 화면 상세(tools)에만.
 * - 업무시간·비용 절감(2026-12-22): 원격지원 건수·방문지원 횟수·현장 작업시간 → 예상 비용 절감(단가 환산), 업무시간 절감(자동 또는 담당자 확정) — 계산은 lib/opsReport/saving.ts 한 곳.
 *   카드·운영 성과·산정 상자가 같은 값(savingOf). 예전 산정으로 확정한 보고서(final + savingV 없음)는 그때 모양 그대로.
 * - 개선 제안은 상품마다 담당자 승인(OpsProposal.ok) — forPrint(고객에게 나가는 PDF)에는 승인한 상품만, 하나도 없으면 상자째 빠짐.
 * - 빈 양식 보고서(auto.blank — 2026-12-24): 같은 디자인. 담당자가 안 적은 숫자·글은 '미입력'(0 을 적으면 0건) — ITAS 문장·숫자를 안 씀(blank.ts · paperText).
 *   부록 1 은 손으로 적은 지점이 있으면 '지점' 칸, 부록 2 안내는 '담당자가 직접 적은 목록'.
 */

export type OpsPaperSlots = {
  reportDate?: ReactNode;
  conclusion?: ReactNode;
  areaNote?: Partial<Record<OpsAreaKey, ReactNode>>;
  areaStatus?: Partial<Record<OpsAreaKey, ReactNode>>;
  areaNext?: Partial<Record<OpsAreaKey, ReactNode>>;
  issues?: ReactNode;
  plan?: ReactNode;
  assetNote?: ReactNode;
  /** 빈 양식만 — 기술지원 카드 · 운영 성과 '완료 / 진행' 자리에 숫자 입력칸 */
  ticketTotal?: ReactNode;
  ticketDoneOpen?: ReactNode;
};
/** edit = 본문 수정 중에 자산 숫자 자리를 누르면 편집 창이 열리는 단추로(카드·운영 성과·자산 변동 세 곳 — 같은 값이라 한 창에서 고침) */
/** saving = 절감 산정 제목 옆 [수정] · editSaving = 본문 수정 중에 절감 숫자 자리(카드·운영 성과·산정 상자)를 누르면 절감 편집 창이 열리는 단추로 */
export type OpsPaperTools = {
  assets: ReactNode;
  proposals: ReactNode;
  tickets: ReactNode;
  assetList: ReactNode;
  saving?: ReactNode;
  edit?: (key: OpsAssetKey, text: string) => ReactNode;
  editTickets?: (text: string) => ReactNode;
  editSaving?: (key: OpsSavingKey, text: string) => ReactNode;
};

type Props = {
  auto: OpsAuto;
  lines: readonly OpsLine[];
  manual: OpsManual;
  companyName: string;
  period: string;
  /** 보고일 기본값(한국 'YYYY-MM-DD' — 마지막 저장일, 저장 전이면 오늘). 담당자가 보고일을 적으면 그 날 */
  writtenOn: string;
  slots?: OpsPaperSlots;
  tools?: OpsPaperTools;
  forPrint?: boolean;
  /** 확정 전 인쇄 — 쪽마다 '확정 전 — 검토용' 표시(종이 배치는 그대로) */
  draftMark?: boolean;
  /** 확정한 보고서인가 — 예전 절감 산정으로 확정한 것을 그때 모양 그대로 보이려고(saving.isLegacySaving) */
  final?: boolean;
};

/** 관리 필요사항·조치 계획의 하얀 칸 — 한 항목이면 점 없이, 여럿이면 점 목록 */
function Items({ items }: { items: PaperItem[] }) {
  return (
    <ul className={`opr-items${items.length > 1 ? ' many' : ''}`}>
      {items.map((it, i) => (
        <li key={i}>
          {it.title}
          {it.details.map((d, j) => (
            <span key={j} className="d">
              {d}
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}

/** 회사 띠의 노트북 그림(선 그림 — 글꼴·이모지에 기대지 않음) */
function Laptop() {
  return (
    <svg className="opr-bn-img" viewBox="0 0 48 40" aria-hidden>
      <rect x="8" y="4" width="32" height="24" rx="2.5" fill="#c9d2da" />
      <rect x="10.5" y="6.5" width="27" height="19" rx="1" fill="#1f2a36" />
      <path d="M12.5 8.5h11l-9 15h-2z" fill="#36475a" />
      <path d="M5 29h38l3 5.2c.5.9-.1 1.8-1.1 1.8H3.1c-1 0-1.6-.9-1.1-1.8z" fill="#aab6c1" />
      <path d="M8.5 30.5h31l1.2 2.5H7.3z" fill="#5d6b79" />
    </svg>
  );
}

function Months({ list }: { list: OpsAuto['byMonth'] }) {
  if (!list) return null;
  return (
    <table className="opr-grid-table opr-months">
      <thead>
        <tr>
          <th className="opr-aw-n">월</th>
          {list.map((x) => (
            <th key={x.month} className="n">
              {Number(x.month.slice(5))}월
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {([['접수', 'received'], ['완료', 'done']] as const).map(([label, k]) => (
          <tr key={k}>
            <th className="rowh">{label}</th>
            {list.map((x) => (
              <td key={x.month} className="n">
                {x[k]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 부록 아래 공통 안내 — 줄로 못 적은 접수 · 영역을 못 정한 접수 */
function TicketNotes({ auto, more = auto.ticketsMore }: { auto: OpsAuto; more?: number }) {
  return (
    <>
      {more > 0 ? <p className="opr-dimtext">외 {fmtNum(more)}건은 줄로 적지 않았습니다(기술지원 건수에는 들어 있음).</p> : null}
      {auto.unclassified > 0 ? <p className="opr-dimtext">영역을 정하지 못한 접수 {auto.unclassified}건은 영역 표의 건수에서 빠져 있습니다(기술지원 건수에는 들어 있음).</p> : null}
    </>
  );
}

function StateCell({ x }: { x: OpsLine }) {
  return (
    <td className="opr-noprint src" data-l="취합 상태">
      <span className={`opr-src ${x.state}`}>{LINE_STATE_LABEL[x.state]}</span>
    </td>
  );
}
const StateHead = <th className="opr-tw-src opr-noprint">취합 상태</th>;
const rowClass = (x: OpsLine): string | undefined => (x.state === 'drop' ? 'opr-out opr-noprint' : undefined);

/** ' · ' 로 이은 글 — 줄이 바뀌면 이은 자리에서만('미기록 / 12건'처럼 안 갈라지게) */
function Parts({ text }: { text: string }) {
  return text.split(' · ').map((x, i) => (
    <Fragment key={x}>
      {i ? ' · ' : ''}
      <span className="opr-nb">{x}</span>
    </Fragment>
  ));
}

/** 지원 방식·시간 집계 — 적힌 시간만 더하고 빠진 건수를 같이 밝힘. 혼합은 양쪽 시간에 들어가지만 접수로는 한 건 */
function SupportTable({ s, more }: { s: SupportSum; more: number }) {
  const min = s.remoteMin + s.visitMin + s.otherMin;
  const cells: [string, string][] = [
    ['원격지원', `${fmtNum(s.remote)}건`],
    ['방문지원', `${fmtNum(s.visit)}건`],
    ['혼합지원', `${fmtNum(s.both)}건`],
    ['방식 미확인', `${fmtNum(s.unknown)}건`],
    ['총 원격지원 시간', sumText(s.remoteMin, s.remote + s.both, s.remoteMiss)],
    ['총 방문지원 시간', sumText(s.visitMin, s.visit + s.both, s.visitMiss)],
    ['전체 기록된 지원시간', min ? minText(min) : NO_TIME],
    ['지원시간 미기록', `${fmtNum(s.miss)}건`],
  ];
  return (
    <>
      <dl className="opr-sup">
        {cells.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>
              <Parts text={v} />
            </dd>
          </div>
        ))}
      </dl>
      <p className="opr-hint">
        ※ 지원시간은 처리 기록에 적힌 실제 작업 시간만 더한 것으로, 접수부터 완료까지 걸린 시간이 아닙니다. 기록이 없는 건은 0분이 아니라 &apos;{NO_TIME}&apos;으로 셉니다. 혼합지원은 접수 1건으로 셉니다.
        {s.canceled ? ` 취소·중복 ${fmtNum(s.canceled)}건은 이 집계에서 뺐습니다.` : ''}
        {more ? ` 줄로 적지 않은 ${fmtNum(more)}건은 이 집계에 들어 있지 않습니다.` : ''}
      </p>
    </>
  );
}

type AppendixProps = { auto: OpsAuto; lines: readonly OpsLine[]; listed: number; total: number | null; hand: boolean; tools?: OpsPaperTools; bt: BlankTickets | null };

/** 부록 1 · 2(2026-12-17 작업서 "부록 개선" + "방문·원격 및 지원시간") — 빈 값은 지어내지 않고 '자산 확인 필요'·'조치 내용 확인 필요'·'미확인'·'미기록'·'미등록'으로 */
function Appendix({ auto, lines, listed, total, hand, tools, bt }: AppendixProps) {
  const brs = auto.branches?.length ? auto.branches : null;
  // 통합 보고서 — 지점 이름(손으로 더한 줄 = 지점 미지정), 자산은 지점 순(같은 지점 안은 원래 순서)
  const brName = (x: OpsLine): string => (x.br !== undefined && brs?.[x.br] ? brs[x.br].name : '지점 미지정');
  const brRank = (x: OpsLine): number => (x.br !== undefined && brs?.[x.br] ? x.br : 999);
  const byBr = (list: OpsLine[]): OpsLine[] => (brs ? list.map((x, i) => [x, i] as const).sort(([a, i], [b, j]) => brRank(a) - brRank(b) || i - j).map(([x]) => x) : list);
  const tickets = lines.filter((x) => x.kind === 'ticket');
  const now = byBr(lines.filter((x) => x.kind === 'now'));
  const moved = byBr(lines.filter((x) => x.kind === 'new' || x.kind === 'out'));
  const brTable = brs
    ? branchRows(
        brs,
        tickets.filter((x) => !isOut(x)).map((x) => ({ br: x.br, qty: x.vals.qty, outcome: x.vals.outcome })),
        now.map((x) => ({ br: x.br, qty: x.vals.qty, out: isOut(x) })),
        canFix(auto) && auto.ticketsMore === 0,
      )
    : null;
  const brCell = (x: OpsLine) => (brs ? <td data-l="지점">{brName(x)}</td> : null);
  const brHead = brs ? <th className="w-br">지점</th> : null;
  // 빈 양식 — 손으로 적은 지점(한 줄이라도 있으면 칸을 냄)
  const handBr = !!bt && tickets.some((x) => !isOut(x) && !!x.vals.branch);
  const tBrCell = (x: OpsLine) => (handBr ? <td data-l="지점">{x.vals.branch || '—'}</td> : brCell(x));
  const tBrHead = handBr ? <th className="w-br">지점</th> : brHead;
  // 빈 양식 — 적은 건수가 줄보다 많으면 그만큼은 '줄로 적지 않은 건'
  const more1 = bt ? (bt.received !== null ? Math.max(0, bt.received - auto.counts.received) : 0) : auto.ticketsMore;
  const head1 = bt ? (bt.received === null ? BLANK_NONE : `${fmtNum(bt.received)}건`) : `${fmtNum(auto.counts.received)}건`;
  const none1 = !bt || bt.received === 0 ? '이 기간 접수된 기술지원 요청이 없습니다.' : bt.received === null ? `기술지원 상세 내역 — ${BLANK_NONE}` : `기술지원 ${fmtNum(bt.received)}건 — 상세 내역은 적지 않았습니다.`;
  const held = new Map(auto.tickets.filter((t) => t.hold).map((t) => [t.id, t.hold!]));
  const more = auto.assetsMore ?? 0;
  const need = (text: string) => <span className="opr-need-t">{text}</span>;
  const device = (x: OpsLine): string => [x.vals.item, makerModel(x.vals.maker ?? '', x.vals.model)].filter(Boolean).join(' · ') || '—';
  const why = bt
    ? '빈 양식 보고서예요 — 제목 옆 단추로 자산을 한 대씩 더하면 여기에 나와요.'
    : auto.assetsHeld
      ? '접수에 적힌 자산번호가 임대리스트에 다른 업체명으로 올라가 있어요 — 남의 자산이 섞이지 않게 목록은 싣지 않았어요. 업체명을 확인해 주세요.' : auto.assets.state === 'error' ? '임대리스트를 읽지 못해 목록이 비어 있어요 — [자동 집계 다시 하기]를 눌러 주세요.' : '임대리스트에서 이 업체의 데스크탑·노트북·모니터를 찾지 못했어요.';
  return (
    <>
      <section className="opr-appendix">
        <div className="opr-box-top">
          <h2 className="opr-sh">
            부록 1 · 기술지원 상세 내역{' '}
            <small>
              접수 {head1} · {auto.from} ~ {auto.to}
            </small>
          </h2>
          {tools?.tickets}
        </div>
        <Months list={auto.byMonth} />
        {brTable ? (
          <>
            <h3 className="opr-ap-sub">지점별 현황 · {fmtNum(brs!.length)}개 지점 통합</h3>
            <table className="opr-grid-table opr-ap opr-brs">
              <thead>
                <tr>
                  <th>지점</th>
                  <th className="w-n">AS 접수</th>
                  <th className="w-n">완료</th>
                  <th className="w-n">진행 중</th>
                  <th className="w-n">관리 자산</th>
                </tr>
              </thead>
              <tbody>
                {brTable.map((r, i) => (
                  <tr key={i}>
                    <td data-l="지점">{r.name}</td>
                    <td className="num" data-l="AS 접수">
                      {fmtNum(r.received)}건
                    </td>
                    <td className="num" data-l="완료">
                      {fmtNum(r.done)}건
                    </td>
                    <td className="num" data-l="진행 중">
                      {fmtNum(r.open)}건
                    </td>
                    <td className="num" data-l="관리 자산">
                      {r.assets === null ? need('확인 필요') : `${fmtNum(r.assets)}대`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="opr-hint">※ 같은 계약의 지점 접수를 합친 숫자입니다. 같은 접수는 한 번, 같은 자산번호의 기기는 한 대로 셉니다.</p>
          </>
        ) : null}
        {tickets.length ? (
          <>
            <SupportTable s={supportOf(auto, tickets).sum} more={more1} />
            <div className="opr-ap1-box">
              <table className={`opr-grid-table opr-ap opr-ap1${brs || handBr ? ' has-br' : ''}`}>
                <thead>
                  <tr>
                    <th className="w-date">접수일</th>
                    {tBrHead}
                    <th className="w-no">자산번호</th>
                    <th className="w-dev">장비명</th>
                    <th className="w-how">지원 방식</th>
                    <th className="w-time">지원시간</th>
                    <th className="w-sym">장애 증상</th>
                    <th>실제 조치 내용</th>
                    <th className="w-res">처리 결과</th>
                    {tools ? StateHead : null}
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((x, i) => {
                    const t = supportText(x.vals);
                    const hold = tools && !x.vals.act ? held.get(x.id) : undefined;
                    return (
                      <tr key={x.id || i} className={rowClass(x)}>
                        <td className="date" data-l="접수일">
                          {x.vals.date}
                        </td>
                        {tBrCell(x)}
                        <td data-l="자산번호">{x.vals.code || need(NEED_ASSET)}</td>
                        <td data-l="장비명">{device(x)}</td>
                        <td data-l="지원 방식">{x.vals.how ? HOW_LABEL[x.vals.how] : need(HOW_LABEL[''])}</td>
                        <td data-l="지원시간">
                          {t.main === NO_TIME ? need(t.main) : t.main}
                          {t.sub ? (
                            <small>
                              <Parts text={t.sub} />
                            </small>
                          ) : null}
                        </td>
                        <td data-l="장애 증상">
                          {x.vals.text || '—'}
                          {x.vals.qty > 1 ? ` (${fmtNum(x.vals.qty)}건)` : ''}
                        </td>
                        <td data-l="실제 조치 내용">
                          {x.vals.act || (x.vals.outcome === 'done' ? need(NEED_ACTION) : '—')}
                          {hold ? <small className="opr-noprint">처리내용에 {hold}가 있어 자동으로 싣지 않았어요 — [상세 이력 보정]에서 확인</small> : null}
                        </td>
                        <td data-l="처리 결과">{x.result}</td>
                        {tools ? <StateCell x={x} /> : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="opr-dimtext">{none1}</p>
        )}
        <TicketNotes auto={auto} more={more1} />
        {tools && auto.linkMiss ? <p className="opr-dimtext warn opr-noprint">임대리스트를 다 읽지 못해 자산번호를 못 이은 접수가 있을 수 있어요 — [자동 집계 다시 하기]를 눌러 주세요.</p> : null}
      </section>

      {now.length || moved.length || tools ? (
        <section className="opr-appendix">
          <div className="opr-box-top">
            <h2 className="opr-sh">
              부록 2 · 관리 자산 상세 목록 <small>{now.length ? `${fmtNum(listed + more)}대` : '목록 없음'}</small>
            </h2>
            {tools?.assetList}
          </div>
          {now.length ? (
            <table className={`opr-grid-table opr-ap opr-ap2${brs ? ' has-br' : ''}`}>
              <thead>
                <tr>
                  {brHead}
                  <th className="w-no">자산번호</th>
                  <th className="w-item">품목</th>
                  <th>제조사·모델명</th>
                  {auto.assetSn ? <th className="w-sn">기기 S/N</th> : null}
                  <th className="w-place">사용자·설치 위치</th>
                  <th className="w-state">관리 상태</th>
                  {tools ? StateHead : null}
                </tr>
              </thead>
              <tbody>
                {now.map((x, i) => (
                  <tr key={x.id || i} className={rowClass(x)}>
                    {brCell(x)}
                    <td className="date" data-l="자산번호">
                      {x.vals.code || '미등록'}
                    </td>
                    <td data-l="품목">{x.vals.item}</td>
                    <td data-l="제조사·모델명">
                      {makerModel(x.vals.maker ?? '', x.vals.model) || '미등록'}
                      {x.vals.qty > 1 ? ` (${fmtNum(x.vals.qty)}대)` : ''}
                    </td>
                    {auto.assetSn ? <td data-l="기기 S/N">{x.vals.sn || '확인 필요'}</td> : null}
                    <td data-l="사용자·설치 위치">{x.vals.place || x.vals.text || '미등록'}</td>
                    <td data-l="관리 상태">{x.vals.state || '확인 필요'}</td>
                    {tools ? <StateCell x={x} /> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : tools ? (
            <p className="opr-dimtext warn opr-noprint">{why}</p>
          ) : null}
          {now.length ? (
            <p className="opr-hint">
              {bt ? '※ 담당자가 확인해 직접 적은 관리 자산 목록입니다.' : '※ 임대 계약으로 등록된 데스크탑·노트북·모니터 목록입니다. 고객사 소유 장비와 그 밖의 품목(복합기·소프트웨어 등)은 들어 있지 않습니다.'}
            </p>
          ) : null}
          {more ? <p className="opr-dimtext">외 {fmtNum(more)}대는 줄로 적지 않았습니다.</p> : null}
          {moved.length ? (
            <>
              <h3 className="opr-ap-sub">신규 등록 · 회수·폐기</h3>
              <table className="opr-grid-table opr-ap opr-ap3">
                <thead>
                  <tr>
                    <th className="w-kind">구분</th>
                    {brHead}
                    <th className="w-no">자산번호</th>
                    <th className="w-item">품목</th>
                    <th>제조사·모델명 · 내용</th>
                    {tools ? StateHead : null}
                  </tr>
                </thead>
                <tbody>
                  {moved.map((x, i) => (
                    <tr key={x.id || i} className={rowClass(x)}>
                      <td className="date" data-l="구분">
                        {LINE_KIND_LABEL[x.kind]}
                      </td>
                      {brCell(x)}
                      <td data-l="자산번호">{x.vals.code || '미등록'}</td>
                      <td data-l="품목">{x.vals.item}</td>
                      <td data-l="제조사·모델명 · 내용">
                        {[makerModel(x.vals.maker ?? '', x.vals.model), x.vals.text, x.vals.date].filter(Boolean).join(' · ') || '—'}
                        {x.vals.qty > 1 ? ` (${fmtNum(x.vals.qty)}대)` : ''}
                      </td>
                      {tools ? <StateCell x={x} /> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : null}
          {tools && auto.assetDup ? <p className="opr-dimtext opr-noprint">임대리스트에 자산번호와 S/N 이 같은 줄이 겹쳐 있어 {auto.assetDup}줄은 한 대로 셌어요.</p> : null}
          {tools && now.length && total != null && total !== listed + more ? (
            <p className="opr-dimtext warn opr-noprint">
              현재 등록 자산 숫자({fmtNum(total)}대)와 이 목록({fmtNum(listed + more)}대)이 달라요{hand ? ' — 숫자를 손으로 적어 두었어요. [관리 자산 변동 현황]의 [수정]에서 자동값으로 되돌리거나 목록을 맞춰 주세요.' : '.'}
            </p>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

/** 부록을 한 건·한 대씩으로 나누기 전(2026-12-17 까지)에 취합한 사본의 부록 — 그때 확정한 보고서가 바뀌지 않게 그대로 둠 */
function OldAppendix({ auto, lines, listed, total, hand, tools }: AppendixProps) {
  const tickets = lines.filter((x) => x.kind === 'ticket');
  const assets = lines.filter((x) => x.kind !== 'ticket');
  return (
    <>
      <section className="opr-appendix">
        <div className="opr-box-top">
          <h2 className="opr-sh">
            부록 · 기술지원 내역{' '}
            <small>
              {lines.some((x) => x.kind === 'ticket' && x.state === 'add') ? '기술지원' : 'ITAS 접수'} {fmtNum(auto.counts.received)}건 · {auto.from} ~ {auto.to}
            </small>
          </h2>
          {tools?.tickets}
        </div>
        <Months list={auto.byMonth} />
        {tickets.length === 0 ? (
          <p className="opr-dimtext">이 기간 접수된 기술지원 요청이 없습니다.</p>
        ) : (
          <table className="opr-grid-table opr-tickets">
            <thead>
              <tr>
                <th className="opr-tw-date">접수일</th>
                <th className="opr-tw-area opr-col-area">영역</th>
                <th className="opr-tw-item opr-col-item">품목·모델</th>
                <th>내용</th>
                <th className="opr-tw-res">결과</th>
                {tools ? StateHead : null}
              </tr>
            </thead>
            <tbody>
              {tickets.map((x, i) => (
                <tr key={x.id || i} className={rowClass(x)}>
                  <td className="date">{x.vals.date}</td>
                  <td className="opr-col-area">{areaLabelOf(x.vals.area ?? 'etc')}</td>
                  <td className="opr-col-item">{[x.vals.item, x.vals.model].filter(Boolean).join(' · ') || '—'}</td>
                  <td>
                    {x.vals.text || '—'}
                    {x.vals.qty > 1 ? ` (${fmtNum(x.vals.qty)}건)` : ''}
                  </td>
                  <td>{x.result}</td>
                  {tools ? <StateCell x={x} /> : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <TicketNotes auto={auto} />
      </section>
      {assets.length ? (
        <section className="opr-appendix">
          <h2 className="opr-sh">
            부록 · 관리 자산 내역 <small>품목·모델별 대수</small>
          </h2>
          <table className="opr-grid-table opr-assets">
            <thead>
              <tr>
                <th className="opr-tw-kind">구분</th>
                <th className="opr-tw-cat">품목</th>
                <th>모델 · 내용</th>
                <th className="opr-tw-qty n">수량</th>
                {tools ? StateHead : null}
              </tr>
            </thead>
            <tbody>
              {assets.map((x, i) => (
                <tr key={x.id || i} className={rowClass(x)}>
                  <td className="date">{LINE_KIND_LABEL[x.kind]}</td>
                  <td>{x.vals.item}</td>
                  <td>{[x.vals.model, x.vals.text, x.vals.date].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="n">{fmtNum(x.vals.qty)}대</td>
                  {tools ? <StateCell x={x} /> : null}
                </tr>
              ))}
            </tbody>
          </table>
          {tools && total != null && total !== listed ? (
            <p className="opr-dimtext opr-noprint">
              현재 등록 자산 숫자({fmtNum(total)}대)와 이 표의 합({fmtNum(listed)}대)이 달라요{hand ? ' — 숫자를 손으로 적어 두었어요. [관리 자산 변동 현황]의 [수정]에서 자동값으로 되돌리거나 상세 이력을 맞춰 주세요.' : '.'}
            </p>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

/** 업무시간·비용 절감 추정 산정 — 입력 셋(원격·방문·현장) → 업무시간 절감·예상 비용 절감 + 산식·안내 */
function SavingBox({
  sv,
  hours,
  cost,
  svEdit,
  own,
  screen,
  svText = savingText,
}: {
  sv: Saving;
  hours: string;
  cost: string;
  svEdit: (key: OpsSavingKey, text: string) => ReactNode;
  own: (v: number | null) => ReactNode;
  screen: boolean;
  svText?: (key: OpsSavingKey, v: number | null) => string;
}) {
  const r = sv.rows;
  const byHand = r.saveHours.own !== null;
  const hoursWhy = byHand
    ? '담당자가 확인한 값'
    : sv.hoursAuto !== null
      ? hoursFormula(sv)
      : r.saveMinutes.shown === null
        ? '산정 전(건당 절감시간 기준 미설정)'
        : '산정 전(원격·방문 건수 미집계)';
  const empty = [...sv.missing.map((k) => `${k === 'siteHours' ? '현장 작업시간' : k === 'remoteCount' ? '원격지원 건수' : '방문지원 횟수'}(${svText(k, null)})`), ...(sv.hours === null && r.saveMinutes.shown === null ? ['건당 절감시간 기준'] : [])];
  return (
    <>
      <div className="opr-save3">
        <div>
          <span>원격지원 건수{own(r.remoteCount.own)}</span>
          <div className="opr-inbox">{svEdit('remoteCount', svText('remoteCount', r.remoteCount.shown))}</div>
        </div>
        <div>
          <span>방문지원 횟수{own(r.visitCount.own)}</span>
          <div className="opr-inbox">{svEdit('visitCount', svText('visitCount', r.visitCount.shown))}</div>
        </div>
        <div>
          <span>현장 작업시간 (시간){own(r.siteHours.own)}</span>
          <div className="opr-inbox">{svEdit('siteHours', svText('siteHours', r.siteHours.shown))}</div>
        </div>
      </div>
      <div className="opr-save-sum">
        <span>
          업무시간 절감{own(r.saveHours.own)} <b>{svEdit('saveHours', hours)}</b>
        </span>
        <span>
          예상 비용 절감 <b>{cost}</b>
        </span>
      </div>
      <p className="opr-hint">산식: {costFormula(sv)}</p>
      <p className="opr-hint">업무시간 절감: {hoursWhy} — 현장 작업시간은 업무시간 절감에 넣지 않습니다.</p>
      {r.siteHours.own === null && sv.base.siteHours !== null && sv.base.siteMiss ? <p className="opr-hint">※ 현장 작업시간은 처리 기록에 적힌 방문 작업시간 합계입니다(시간 미기록 {fmtNum(sv.base.siteMiss)}건 제외).</p> : null}
      {screen && sv.base.unknown && (r.remoteCount.own === null || r.visitCount.own === null) ? (
        <p className="opr-hint opr-noprint opr-save-need">※ 처리 기록에 방식이 안 적힌 접수 {fmtNum(sv.base.unknown)}건은 원격·방문에 넣지 않았어요 — 맞는 수인지 [수정]에서 확인해 주세요.</p>
      ) : null}
      {screen && empty.length ? <p className="opr-hint opr-noprint opr-save-need">※ 비어 있는 값: {empty.join(' · ')} — 제목 옆 [수정]에서 적으면 바로 계산돼요.</p> : null}
      <p className="opr-hint opr-save-notice">{SAVING_NOTICE}</p>
    </>
  );
}

export default function OpsReportPaper({ auto, lines, manual, companyName, period, writtenOn, slots, tools, forPrint = false, draftMark = false, final = false }: Props) {
  const month = isMonthPeriod(period);
  const thisWord = month ? '이번 달' : '올해';
  const nextWord = month ? '다음 달' : '다음 해';
  const c = auto.counts;
  // 빈 양식 — 기술지원 건수는 담당자가 적은 수(→ 부록 1 줄로 센 수 → '미입력'), 안 적은 칸은 '미입력'(0 과 다름)
  const blank = isBlank(auto);
  const bt = blank ? blankTickets(auto, manual) : null;
  const unk = blank ? BLANK_NONE : '확인 필요';
  const nOr = (v: number | null): string => (v === null ? BLANK_NONE : fmtNum(v));
  const svText = (k: OpsSavingKey, v: number | null): string => (blank && v === null ? BLANK_NONE : savingText(k, v));
  const noText = (k: 'conclusion' | 'issues' | 'plan'): boolean => blank && manual[k] === undefined && !textOf(k, auto, manual).trim();
  const unkText = <span className="opr-unk">{BLANK_NONE}</span>;

  const now = assetsNow(auto, manual);
  const move = assetMoveNow(auto, manual);
  const diff = assetDiff(auto, manual);
  const dates = envDates(auto, manual);
  const proposals = proposalsOf(auto, manual).filter((p) => !forPrint || p.ok);
  const count = (v: number | null | undefined, unit: string, none: string) => (typeof v === 'number' ? `${fmtNum(v)}${unit}` : none);
  const change = diff != null ? diffText(diff) : unk;
  const asset = (key: OpsAssetKey, text: string): ReactNode => tools?.edit?.(key, text) ?? text;
  const ticket = (text: string): ReactNode => tools?.editTickets?.(text) ?? text;
  // 제외한 줄은 화면 상세에서만 흐리게(고객에게 나가는 PDF 엔 없음). 예전 묶음 보정은 종이에 안 그림(보정 창에서만)
  const seen = lines.filter((x) => !isOut(x) || (tools && x.state === 'drop' && x.src));
  const listed = seen.filter((x) => x.kind === 'now' && !isOut(x)).reduce((n, x) => n + x.vals.qty, 0);
  const appendix: AppendixProps = { auto, lines: seen, listed, total: now.total, hand: now.manual, tools, bt };
  const detail = canFix(auto);
  // 원격·방문 건수 — 담당자가 적은 수 → 처리 기록에 방식이 적힌 접수만 센 수(미확인 건수는 아래 글에 같이) → 하나도 없으면 '미집계'
  const sup = supportOf(auto, seen);
  /** 손으로 적은 수 표시(화면만) */
  const own = (v: number | null | undefined) => (tools && typeof v === 'number' ? <em className="opr-own opr-noprint">수동</em> : null);
  // 업무시간·비용 절감 — 카드·운영 성과·산정 상자가 같은 값(예전 산정 확정본은 그때 산식)
  const sv = savingOf(auto, seen, manual, final);
  const hours = sv.legacy ? count(sv.hours, '시간', '산정 전') : savingText('saveHours', sv.hours);
  const cost = sv.cost === null ? '산정 전' : wonOf(sv.cost);
  const svEdit = (key: OpsSavingKey, text: string): ReactNode => (sv.legacy ? text : (tools?.editSaving?.(key, text) ?? text));

  return (
    <>
      <article className={`opr-paper${draftMark ? ' draft' : ''}`}>
        {draftMark ? (
          <div className="opr-draft-mark" aria-hidden>
            확정 전 — 검토용
          </div>
        ) : null}
        <header className="opr-hd">
          <div className="opr-hd-l">
            <div className="opr-hd-brand">FIRST TECH</div>
            <h1 className="opr-hd-title">{month ? '월간' : '연간'} IT 운영 상태 보고서</h1>
            <p className="opr-hd-sub">사후 대응을 넘어 사전점검으로 업무효율을 높입니다.</p>
          </div>
          <div className="opr-hd-r">
            <div className="opr-hd-tag">SMART BUSINESS IT CARE</div>
            <div className="opr-hd-period">{periodText(period)}</div>
          </div>
        </header>

        <div className="opr-body">
          <dl className="opr-info">
            <div>
              <dt>고객사</dt>
              <dd>
                {companyName}
                {auto.branches?.length ? <small className="opr-info-br"> · 지점 {fmtNum(auto.branches.length)}곳 통합</small> : null}
              </dd>
            </div>
            <div>
              <dt>보고일</dt>
              <dd>{slots?.reportDate ?? dateDot(manual.reportDate || writtenOn)}</dd>
            </div>
          </dl>

          <section className="opr-concl">
            <h2>{thisWord} 운영 결론</h2>
            {slots?.conclusion ?? <p className="opr-concl-text">{noText('conclusion') ? unkText : textOf('conclusion', auto, manual)}</p>}
          </section>

          <div className="opr-kpi4">
            <div className="opr-kpi">
              <div className="l">관리 자산</div>
              <div className="v">{asset('assetTotal', count(now.total, '대', unk))}</div>
            </div>
            <div className="opr-kpi">
              <div className="l">기술지원</div>
              <div className="v">{slots?.ticketTotal ?? ticket(bt ? (bt.received === null ? BLANK_NONE : `${fmtNum(bt.received)}건`) : `${fmtNum(c.received)}건`)}</div>
            </div>
            <div className="opr-kpi sage">
              <div className="l">업무시간 절감</div>
              <div className="v">{svEdit('saveHours', hours)}</div>
            </div>
            <div className="opr-kpi peach">
              <div className="l">예상 비용 절감</div>
              <div className="v">{cost}</div>
            </div>
          </div>

          <section>
            <h2 className="opr-sh">7대 IT 관리영역 상태</h2>
            <table className={`opr-st-table${slots ? ' editing' : ''}`}>
              <colgroup>
                <col className="opr-stw-area" />
                <col />
                <col className="opr-stw-st" />
                <col className="opr-stw-next" />
              </colgroup>
              <thead>
                <tr>
                  <th>관리영역</th>
                  <th>{thisWord} 확인 내용</th>
                  <th>상태</th>
                  <th>다음 조치</th>
                </tr>
              </thead>
              <tbody>
                {OPS_AREAS.map((a) => {
                  const st = areaStatusOf(auto, manual, a.key);
                  const content = areaContent(areaAutoText(auto, a.key, manual), areaNoteOf(auto, manual, a.key));
                  const none = noCheckText(auto, manual, a.key);
                  return (
                    <tr key={a.key}>
                      <td className="area">{a.label}</td>
                      <td>{slots?.areaNote?.[a.key] ?? (content || (none ? <span className="opr-unk">{none}</span> : null))}</td>
                      <td className="st">{slots?.areaStatus?.[a.key] ?? <span className={`opr-stat ${AREA_TONE[st]}`}>{OPS_AREA_STATUS_LABEL[st]}</span>}</td>
                      <td>{slots?.areaNext?.[a.key] ?? areaNextOf(auto, manual, a.key)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {dates ? <p className="opr-hint">※ 관리영역 상태는 고객 환경 점검({dates}) 기준입니다.</p> : null}
          </section>

          <section className="opr-keep">
            <h2 className="opr-sh">운영 성과</h2>
            <div className="opr-perf">
              <div>
                <span>원격처리</span>
                <b>{svEdit('remoteCount', count(sv.rows.remoteCount.shown, '건', blank ? BLANK_NONE : '미집계'))}</b>
              </div>
              <div>
                <span>방문처리</span>
                <b>{svEdit('visitCount', count(sv.rows.visitCount.shown, '건', blank ? BLANK_NONE : '미집계'))}</b>
              </div>
              <div>
                <span>완료 / 진행</span>
                <b>{slots?.ticketDoneOpen ?? ticket(bt ? (bt.done === null && bt.open === null ? BLANK_NONE : `${nOr(bt.done)} / ${nOr(bt.open)}`) : `${fmtNum(c.done)} / ${fmtNum(c.open)}`)}</b>
              </div>
              <div>
                <span>자산 변동</span>
                <b>{asset('assetDiff', change)}</b>
              </div>
            </div>
            {sup.notes.map((t) => (
              <p key={t} className="opr-hint opr-perf-n">
                ※ {t}
              </p>
            ))}
          </section>

          <div className="opr-pair">
            <section className="opr-need">
              <h3>관리 필요사항</h3>
              {slots?.issues ?? (noText('issues') ? unkText : <Items items={parseItems(textOf('issues', auto, manual))} />)}
            </section>
            <section className="opr-next">
              <h3>{nextWord} 조치 계획</h3>
              {slots?.plan ?? (noText('plan') ? unkText : <Items items={parseItems(textOf('plan', auto, manual))} />)}
            </section>
          </div>

          <section className="opr-box">
            <div className="opr-box-top">
              <h3>관리 자산 변동 현황</h3>
              {tools?.assets}
            </div>
            <div className="opr-asset4">
              <div>
                <span>현재 등록 자산{own(manual.assetTotal)}</span>
                <b>{asset('assetTotal', count(now.total, '대', unk))}</b>
              </div>
              <div>
                <span>신규 등록{own(manual.assetNew)}</span>
                <b>{asset('assetNew', count(move.added, '대', unk))}</b>
              </div>
              <div>
                <span>회수·폐기{own(manual.assetOut)}</span>
                <b>{asset('assetOut', count(move.removed, '대', unk))}</b>
              </div>
              <div>
                <span>
                  {month ? '전월' : '전년'} 대비{own(manual.assetDiff)}
                </span>
                <b>{asset('assetDiff', change)}</b>
              </div>
            </div>
            {slots?.assetNote ?? (manual.assetNote ? <p className="opr-box-note">{manual.assetNote}</p> : null)}
            <p className="opr-hint">자산대장과 실제 장비를 대조하며, 미연동 수치는 임의로 계산하지 않습니다.</p>
          </section>

          <section className="opr-box">
            <div className="opr-box-top">
              <h3>업무시간·비용 절감 추정 산정</h3>
              {tools?.saving}
            </div>
            {sv.legacy ? (
              // 예전 산정으로 확정한 보고서 — 그때 모양·글 그대로
              <>
                <div className="opr-save3">
                  <div>
                    <span>절감 근거가 확인된 건수</span>
                    <div className="opr-inbox">{count(manual.saveCases, '건', '미입력')}</div>
                  </div>
                  <div>
                    <span>건당 절감시간 (분)</span>
                    <div className="opr-inbox">{count(manual.saveMinutes, '분', '미입력')}</div>
                  </div>
                  <div>
                    <span>시간당 인건비 (원)</span>
                    <div className="opr-inbox">{count(manual.hourlyWage, '원', '미입력')}</div>
                  </div>
                </div>
                <div className="opr-save-sum">
                  <span>
                    예상 절감시간 <b>{hours}</b>
                  </span>
                  <span>
                    예상 비용 절감 <b>{cost}</b>
                  </span>
                </div>
                <p className="opr-hint">산식: 확인된 건수 × 건당 절감시간 ÷ 60 × 시간당 인건비. 실제 현금 절감액이 아닌 업무시간 환산 추정치입니다.</p>
              </>
            ) : (
              <SavingBox sv={sv} hours={hours} cost={cost} svEdit={svEdit} own={own} screen={!!tools} svText={svText} />
            )}
          </section>

          {tools?.proposals || proposals.length ? (
            <section className="opr-box">
              <div className="opr-box-top">
                <h3>고객 맞춤 IT 개선 제안</h3>
                {tools?.proposals}
              </div>
              {forPrint ? null : <p className="opr-hint top">담당자가 승인한 상품만 PDF에 표시합니다.</p>}
              <ul className="opr-prop">
                {proposals.map((p, i) => (
                  <li key={i}>
                    {forPrint ? null : (
                      <i className={`opr-tick${p.ok ? ' on' : ''}`} role="img" aria-label={p.ok ? '승인함' : '승인 전'}>
                        {p.ok ? '✓' : ''}
                      </i>
                    )}
                    <div>
                      <b>{p.title}</b>
                      <span>{proposalLine(p)}</span>
                      {proposalDetails(p).map((d) => (
                        <span key={d.label} className="x">
                          <em>{d.label}</em> {d.text}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <footer className="opr-banner">
            <Laptop />
            <div className="opr-bn-l">
              <div className="opr-bn-kicker">IT SOLUTION PARTNER</div>
              <div>기업 전산실의 완벽한 외주화</div>
              <div>PC · MAC · NAS · 소프트웨어</div>
            </div>
            <div className="opr-bn-r">
              <div>전문가가 보이지 않는 IT 인프라까지 밀착 관리합니다.</div>
              <div>구축부터 라이선스 관리까지 One-Stop 관리</div>
              <b>(주)퍼스트전산</b>
            </div>
          </footer>

          {detail ? null : <OldAppendix {...appendix} />}
        </div>
      </article>
      {detail ? (
        <article className={`opr-paper opr-paper-wide${draftMark ? ' draft' : ''}`}>
          <div className="opr-body">
            <div className="opr-ap-hd">
              <b>{companyName}</b>
              <span>
                {periodText(period)} {month ? '월간' : '연간'} IT 운영 상태 보고서 · 부록
              </span>
            </div>
            <Appendix {...appendix} />
          </div>
        </article>
      ) : null}
    </>
  );
}
