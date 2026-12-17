import type { ReactNode } from 'react';
import { areaLabelOf } from '@/lib/opsReport/aggregate';
import { LINE_KIND_LABEL, LINE_STATE_LABEL, type OpsLine } from '@/lib/opsReport/lines';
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
  savingsOf,
  textOf,
  type PaperItem,
} from '@/lib/opsReport/paperText';
import { OPS_AREA_STATUS_LABEL, OPS_AREAS, type OpsAreaKey, type OpsAssetKey, type OpsAuto, type OpsManual } from '@/lib/opsReport/types';

/**
 * 고객 제출용 IT 운영 보고서 종이 — 사용자 견본(2026-12-16 5차 — "월간 보고서 디자인 및 수정 기능 개선" 이미지 22·23) 모양. hook 없음(서버 인쇄 페이지·화면 상세 둘 다 씀).
 * 순서: 남색 머리 → 고객사·보고일 → 이번 달 운영 결론 → 카드 4개 → 7대 IT 관리영역 상태 → 운영 성과 → 관리 필요사항 | 다음 달 조치 계획
 *   → 관리 자산 변동 현황 → 업무시간·비용 절감 추정 산정 → 고객 맞춤 IT 개선 제안 → 회사 띠 → 부록(기술지원 내역 · 관리 자산 내역).
 * - 한 장씩 나누지 않고 이어 그림 — 인쇄 때 상자·표 줄이 쪽 사이에서 안 갈라지게만 막음(opsReport.css). 보통 첫 장 = 머리~조치 계획.
 * - 저절로 나오는 글·숫자와 담당자 글의 앞뒤는 lib/opsReport/paperText.ts 한 곳(여기선 그리기만).
 * - slots: 상세 수정 모드가 칸 자리에 입력칸을 끼움(없으면 글자).
 * - tools: 화면 상세만 — 자산 변동·개선 제안 제목 옆 [수정](오른쪽 편집 창)과 손으로 적은 수의 '수동' 표시. 인쇄·PDF 에는 안 나옴.
 * - auto·lines = 상세 이력 보정까지 반영한 최종 값(lines.finalOf) — 카드 숫자와 부록 줄이 같은 곳에서 나옴. 제외한 줄과 '취합 상태' 칸은 화면 상세(tools)에만.
 * - 개선 제안은 상품마다 담당자 승인(OpsProposal.ok) — forPrint(고객에게 나가는 PDF)에는 승인한 상품만, 하나도 없으면 상자째 빠짐.
 */

export type OpsPaperSlots = {
  reportDate?: ReactNode;
  conclusion?: ReactNode;
  areaNote?: Partial<Record<OpsAreaKey, ReactNode>>;
  areaStatus?: Partial<Record<OpsAreaKey, ReactNode>>;
  areaNext?: Partial<Record<OpsAreaKey, ReactNode>>;
  remoteCount?: ReactNode;
  visitCount?: ReactNode;
  issues?: ReactNode;
  plan?: ReactNode;
  assetNote?: ReactNode;
  saveCases?: ReactNode;
  saveMinutes?: ReactNode;
  hourlyWage?: ReactNode;
};
/** edit = 본문 수정 중에 자산 숫자 자리를 누르면 편집 창이 열리는 단추로(카드·운영 성과·자산 변동 세 곳 — 같은 값이라 한 창에서 고침) */
export type OpsPaperTools = { assets: ReactNode; proposals: ReactNode; tickets: ReactNode; edit?: (key: OpsAssetKey, text: string) => ReactNode; editTickets?: (text: string) => ReactNode };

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

export default function OpsReportPaper({ auto, lines, manual, companyName, period, writtenOn, slots, tools, forPrint = false, draftMark = false }: Props) {
  const month = isMonthPeriod(period);
  const thisWord = month ? '이번 달' : '올해';
  const nextWord = month ? '다음 달' : '다음 해';
  const c = auto.counts;

  const now = assetsNow(auto, manual);
  const move = assetMoveNow(auto, manual);
  const diff = assetDiff(auto, manual);
  const saving = savingsOf(manual);
  const dates = envDates(auto, manual);
  const proposals = proposalsOf(auto, manual).filter((p) => !forPrint || p.ok);
  const count = (v: number | null | undefined, unit: string, none: string) => (typeof v === 'number' ? `${fmtNum(v)}${unit}` : none);
  const hours = count(saving.hours, '시간', '산정 전');
  const cost = count(saving.cost, '원', '산정 전');
  const change = diff != null ? diffText(diff) : '확인 필요';
  const asset = (key: OpsAssetKey, text: string): ReactNode => tools?.edit?.(key, text) ?? text;
  const ticket = (text: string): ReactNode => tools?.editTickets?.(text) ?? text;
  // 제외한 줄은 화면 상세에서만 흐리게(고객에게 나가는 PDF 엔 없음)
  const seen = lines.filter((x) => tools || x.state !== 'drop');
  const tickets = seen.filter((x) => x.kind === 'ticket');
  const assetLines = seen.filter((x) => x.kind !== 'ticket');
  const ownTickets = lines.some((x) => x.kind === 'ticket' && x.state === 'add');
  const listed = assetLines.filter((x) => x.kind === 'now' && x.state !== 'drop').reduce((n, x) => n + x.vals.qty, 0);
  const stateCell = (x: OpsLine) =>
    tools ? (
      <td className="opr-noprint">
        <span className={`opr-src ${x.state}`}>{LINE_STATE_LABEL[x.state]}</span>
      </td>
    ) : null;
  /** 손으로 적은 수 표시(화면만) */
  const own = (v: number | null | undefined) => (tools && typeof v === 'number' ? <em className="opr-own opr-noprint">수동</em> : null);

  return (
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
            <dd>{companyName}</dd>
          </div>
          <div>
            <dt>보고일</dt>
            <dd>{slots?.reportDate ?? dateDot(manual.reportDate || writtenOn)}</dd>
          </div>
        </dl>

        <section className="opr-concl">
          <h2>{thisWord} 운영 결론</h2>
          {slots?.conclusion ?? <p className="opr-concl-text">{textOf('conclusion', auto, manual)}</p>}
        </section>

        <div className="opr-kpi4">
          <div className="opr-kpi">
            <div className="l">관리 자산</div>
            <div className="v">{asset('assetTotal', count(now.total, '대', '확인 필요'))}</div>
          </div>
          <div className="opr-kpi">
            <div className="l">기술지원</div>
            <div className="v">{ticket(`${fmtNum(c.received)}건`)}</div>
          </div>
          <div className="opr-kpi sage">
            <div className="l">업무시간 절감</div>
            <div className="v">{hours}</div>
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
              <b>{slots?.remoteCount ?? count(manual.remoteCount, '건', '미집계')}</b>
            </div>
            <div>
              <span>방문처리</span>
              <b>{slots?.visitCount ?? count(manual.visitCount, '건', '미집계')}</b>
            </div>
            <div>
              <span>완료 / 진행</span>
              <b>{ticket(`${fmtNum(c.done)} / ${fmtNum(c.open)}`)}</b>
            </div>
            <div>
              <span>자산 변동</span>
              <b>{asset('assetDiff', change)}</b>
            </div>
          </div>
        </section>

        <div className="opr-pair">
          <section className="opr-need">
            <h3>관리 필요사항</h3>
            {slots?.issues ?? <Items items={parseItems(textOf('issues', auto, manual))} />}
          </section>
          <section className="opr-next">
            <h3>{nextWord} 조치 계획</h3>
            {slots?.plan ?? <Items items={parseItems(textOf('plan', auto, manual))} />}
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
              <b>{asset('assetTotal', count(now.total, '대', '확인 필요'))}</b>
            </div>
            <div>
              <span>신규 등록{own(manual.assetNew)}</span>
              <b>{asset('assetNew', count(move.added, '대', '확인 필요'))}</b>
            </div>
            <div>
              <span>회수·폐기{own(manual.assetOut)}</span>
              <b>{asset('assetOut', count(move.removed, '대', '확인 필요'))}</b>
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
          <h3>업무시간·비용 절감 추정 산정</h3>
          <div className="opr-save3">
            <div>
              <span>절감 근거가 확인된 건수</span>
              {slots?.saveCases ?? <div className="opr-inbox">{count(manual.saveCases, '건', '미입력')}</div>}
            </div>
            <div>
              <span>건당 절감시간 (분)</span>
              {slots?.saveMinutes ?? <div className="opr-inbox">{count(manual.saveMinutes, '분', '미입력')}</div>}
            </div>
            <div>
              <span>시간당 인건비 (원)</span>
              {slots?.hourlyWage ?? <div className="opr-inbox">{count(manual.hourlyWage, '원', '미입력')}</div>}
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

        {/* ───── 부록 — 회사 띠 바로 아래부터 이어서(줄이 많으면 다음 쪽으로, 표 머리는 쪽마다) ───── */}
        <section className="opr-appendix">
          <div className="opr-box-top">
            <h2 className="opr-sh">
              부록 · 기술지원 내역{' '}
              <small>
                {ownTickets ? '기술지원' : 'ITAS 접수'} {fmtNum(c.received)}건 · {auto.from} ~ {auto.to}
              </small>
            </h2>
            {tools?.tickets}
          </div>
          {auto.byMonth ? (
            <table className="opr-grid-table opr-months">
              <thead>
                <tr>
                  <th className="opr-aw-n">월</th>
                  {auto.byMonth.map((x) => (
                    <th key={x.month} className="n">
                      {Number(x.month.slice(5))}월
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th className="rowh">접수</th>
                  {auto.byMonth.map((x) => (
                    <td key={x.month} className="n">
                      {x.received}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th className="rowh">완료</th>
                  {auto.byMonth.map((x) => (
                    <td key={x.month} className="n">
                      {x.done}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          ) : null}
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
                  {tools ? <th className="opr-tw-src opr-noprint">취합 상태</th> : null}
                </tr>
              </thead>
              <tbody>
                {tickets.map((x, i) => (
                  <tr key={x.id || i} className={x.state === 'drop' ? 'opr-out opr-noprint' : undefined}>
                    <td className="date">{x.vals.date}</td>
                    <td className="opr-col-area">{areaLabelOf(x.vals.area ?? 'etc')}</td>
                    <td className="opr-col-item">{[x.vals.item, x.vals.model].filter(Boolean).join(' · ') || '—'}</td>
                    <td>
                      {x.vals.text || '—'}
                      {x.vals.qty > 1 ? ` (${fmtNum(x.vals.qty)}건)` : ''}
                    </td>
                    <td>{x.result}</td>
                    {stateCell(x)}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {auto.ticketsMore > 0 ? (
            <p className="opr-dimtext">
              외 {auto.ticketsMore}건은 줄로 적지 않았습니다(기술지원 건수에는 들어 있음).
            </p>
          ) : null}
          {auto.unclassified > 0 ? <p className="opr-dimtext">영역을 정하지 못한 접수 {auto.unclassified}건은 영역 표의 건수에서 빠져 있습니다(기술지원 건수에는 들어 있음).</p> : null}
        </section>

        {assetLines.length ? (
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
                  {tools ? <th className="opr-tw-src opr-noprint">취합 상태</th> : null}
                </tr>
              </thead>
              <tbody>
                {assetLines.map((x, i) => (
                  <tr key={x.id || i} className={x.state === 'drop' ? 'opr-out opr-noprint' : undefined}>
                    <td className="date">{LINE_KIND_LABEL[x.kind]}</td>
                    <td>{x.vals.item}</td>
                    <td>{[x.vals.model, x.vals.text, x.vals.date].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="n">{fmtNum(x.vals.qty)}대</td>
                    {stateCell(x)}
                  </tr>
                ))}
              </tbody>
            </table>
            {tools && now.total != null && now.total !== listed ? (
              <p className="opr-dimtext opr-noprint">
                현재 등록 자산 숫자({fmtNum(now.total)}대)와 이 표의 합({fmtNum(listed)}대)이 달라요{now.manual ? ' — 숫자를 손으로 적어 두었어요. [관리 자산 변동 현황]의 [수정]에서 자동값으로 되돌리거나 상세 이력을 맞춰 주세요.' : '.'}
              </p>
            ) : null}
          </section>
        ) : null}
      </div>
    </article>
  );
}
