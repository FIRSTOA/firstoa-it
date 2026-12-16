import type { ReactNode } from 'react';
import { areaLabelOf } from '@/lib/opsReport/aggregate';
import { isMonthPeriod } from '@/lib/opsReport/period';
import {
  AREA_TONE,
  areaAutoText,
  areaContent,
  areaNextOf,
  areaNoteOf,
  areaStatusOf,
  areaStatusText,
  assetDiff,
  assetMoveNow,
  assetsNow,
  dateDot,
  diffText,
  envDates,
  fmtNum,
  needCount,
  parseItems,
  periodDot,
  proposalsOf,
  savingsOf,
  textOf,
  type PaperItem,
} from '@/lib/opsReport/paperText';
import { OPS_AREA_STATUS_LABEL, OPS_AREA_STATUS_ORDER, OPS_AREAS, type OpsAreaKey, type OpsAuto, type OpsManual } from '@/lib/opsReport/types';

/**
 * IT 운영 보고서 종이 — 사용자 견본(2026-12-16 2차 이미지 2장) 모양. A4 세로 두 장 + 부록. hook 없음(서버 인쇄 페이지·화면 상세 둘 다 씀).
 * 첫 장: 크림색 머리((주)퍼스트전산 · 보고서 이름 · 기간) → 고객사·보고일 → 이번 달 핵심 요약(관리 필요 N건) → 카드 4개 → 7대 IT 관리영역 상태 → 운영 성과
 * 둘째 장: 관리 필요 사항 | 다음 달 조치 계획 → 관리 자산 변동 현황 → 업무시간·비용 절감 추정 산정 → 맞춤 IT 개선 제안 → 회사 띠(토끼)
 * 그다음 쪽 = 부록(기술지원 내역 · 연간은 달마다 건수).
 * - 저절로 나오는 글·숫자와 담당자 글의 앞뒤는 lib/opsReport/paperText.ts 한 곳(여기선 그리기만).
 * - slots: 상세 수정 모드가 칸 자리에 입력칸을 끼움(없으면 글자).
 * - 맞춤 제안은 담당자 승인(proposalsOk) 전에는 forPrint(고객에게 나가는 PDF)에서 통째로 빠짐.
 */

export type OpsPaperSlots = {
  reportDate?: ReactNode;
  conclusion?: ReactNode;
  assetTotal?: ReactNode;
  areaNote?: Partial<Record<OpsAreaKey, ReactNode>>;
  areaStatus?: Partial<Record<OpsAreaKey, ReactNode>>;
  areaNext?: Partial<Record<OpsAreaKey, ReactNode>>;
  remoteCount?: ReactNode;
  visitCount?: ReactNode;
  issues?: ReactNode;
  plan?: ReactNode;
  assetNew?: ReactNode;
  assetOut?: ReactNode;
  assetNote?: ReactNode;
  saveCases?: ReactNode;
  saveMinutes?: ReactNode;
  hourlyWage?: ReactNode;
  proposals?: ReactNode;
};

type Props = {
  auto: OpsAuto;
  manual: OpsManual;
  companyName: string;
  period: string;
  /** 보고일 기본값(한국 'YYYY-MM-DD' — 마지막 저장일, 저장 전이면 오늘). 담당자가 보고일을 적으면 그 날 */
  writtenOn: string;
  slots?: OpsPaperSlots;
  forPrint?: boolean;
};

function Items({ items }: { items: PaperItem[] }) {
  if (!items.length) return null;
  return (
    <ul className="opr-items">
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

function Dot({ tone }: { tone: string }) {
  return <i className={`opr-dot ${tone}`} aria-hidden />;
}

/** 그림 글자(선 그림 — 글꼴에 기대지 않음) */
function Icon({ kind }: { kind: 'spark' | 'hub' | 'heart' | 'shield' | 'monitor' | 'person' }) {
  if (kind === 'spark' || kind === 'hub' || kind === 'heart') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        {kind === 'spark' ? (
          <path d="M12 2c.9 5.6 4.4 9.1 10 10-5.6.9-9.1 4.4-10 10-.9-5.6-4.4-9.1-10-10 5.6-.9 9.1-4.4 10-10z" />
        ) : kind === 'hub' ? (
          <circle cx="12" cy="12" r="8" />
        ) : (
          <path d="M12 21C5.5 16.5 2.5 13 2.5 8.8 2.5 5.9 4.7 4 7.2 4c2 0 3.7 1.1 4.8 3 1.1-1.9 2.8-3 4.8-3 2.5 0 4.7 1.9 4.7 4.8 0 4.2-3 7.7-9.5 12.2z" />
        )}
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {kind === 'shield' ? (
        <>
          <path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z" />
          <path d="M8.5 12l2.5 2.5 4.5-5" />
        </>
      ) : kind === 'monitor' ? (
        <>
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M8 20h8M12 16v4" />
        </>
      ) : (
        <>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21c1.2-4 4.3-6 8-6s6.8 2 8 6" />
        </>
      )}
    </svg>
  );
}

/** 모르는 값 — 숫자 자리에 작은 회색 글자 */
function Unknown({ children }: { children: string }) {
  return <span className="opr-unk">{children}</span>;
}

export default function OpsReportPaper({ auto, manual, companyName, period, writtenOn, slots, forPrint = false }: Props) {
  const month = isMonthPeriod(period);
  const thisWord = month ? '이번 달' : '올해';
  const nextWord = month ? '다음 달' : '다음 해';
  const c = auto.counts;

  const now = assetsNow(auto, manual);
  const move = assetMoveNow(auto, manual);
  const diff = assetDiff(auto, manual);
  const need = needCount(auto, manual);
  const saving = savingsOf(manual);
  const dates = envDates(auto, manual);
  const proposals = proposalsOf(auto, manual);
  const approved = manual.proposalsOk === true;
  const showProposals = !!slots?.proposals || (proposals.length > 0 && (approved || !forPrint));
  const count = (v: number | null | undefined, unit: string) => (typeof v === 'number' ? `${fmtNum(v)}${unit}` : null);
  const hours = saving.hours != null ? `${fmtNum(saving.hours)}시간` : null;
  const cost = saving.cost != null ? `${fmtNum(saving.cost)}원` : null;

  return (
    <article className="opr-paper">
      {/* ───── 첫 장 ───── */}
      <div className="opr-sheet first">
        <header className="opr-hd">
          <div className="opr-hd-l">
            <div className="opr-hd-brand">
              <span className="logo" aria-hidden>
                F
              </span>
              <b>(주)퍼스트전산</b>
              <small>FIRST OA</small>
            </div>
            <h1 className="opr-hd-title">
              {month ? '월간' : '연간'} <em>IT 운영</em> 상태 보고서
            </h1>
            <p className="opr-hd-sub">기업 전산실의 든든한 IT 파트너 · 한눈에 보는 {month ? '월간' : '연간'} 관리 현황</p>
            <ul className="opr-hd-points">
              <li>
                <Icon kind="spark" />
                IT 토탈 케어
              </li>
              <li>
                <Icon kind="hub" />
                원스톱 통합 창구
              </li>
              <li>
                <Icon kind="heart" />
                선한 영향력
              </li>
            </ul>
          </div>
          <div className="opr-hd-r">
            <div className="opr-hd-tag">ONE CLICK · ONE STOP IT CARE</div>
            <div className="opr-hd-period">{periodDot(period)}</div>
          </div>
        </header>

        <div className="opr-body">
          <dl className="opr-info">
            <dt>고객사</dt>
            <dd>{companyName}</dd>
            <dt>보고일</dt>
            <dd>{slots?.reportDate ?? dateDot(manual.reportDate || writtenOn)}</dd>
          </dl>

          <section className="opr-concl">
            <div className="opr-concl-main">
              <div className="opr-concl-label">{thisWord} 핵심 요약</div>
              {slots?.conclusion ?? <p className="opr-concl-text">{textOf('conclusion', auto, manual)}</p>}
            </div>
            {need > 0 ? <div className="opr-concl-need">관리 필요 {need}건</div> : null}
          </section>

          <div className="opr-kpi4">
            <div className="opr-kpi">
              <div className="l">관리 자산</div>
              <div className="v">{slots?.assetTotal ?? count(now.total, '대') ?? <Unknown>확인 필요</Unknown>}</div>
            </div>
            <div className="opr-kpi">
              <div className="l">기술지원</div>
              <div className="v">{fmtNum(c.received)}건</div>
            </div>
            <div className="opr-kpi sky">
              <div className="l">업무시간 절감</div>
              <div className="v">{hours ?? <Unknown>산정 전</Unknown>}</div>
            </div>
            <div className="opr-kpi peach">
              <div className="l">예상 비용 절감</div>
              <div className="v">{cost ?? <Unknown>산정 전</Unknown>}</div>
            </div>
          </div>

          <section className="opr-blk">
            <div className="opr-sh">
              <h2>7대 IT 관리영역 상태</h2>
              <div className="opr-legend">
                {OPS_AREA_STATUS_ORDER.map((s) => (
                  <span key={s}>
                    <Dot tone={AREA_TONE[s]} />
                    {OPS_AREA_STATUS_LABEL[s]}
                  </span>
                ))}
              </div>
            </div>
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
                  const tone = AREA_TONE[st];
                  return (
                    <tr key={a.key}>
                      <td className="area">{a.label}</td>
                      <td>{slots?.areaNote?.[a.key] ?? areaContent(areaAutoText(auto, a.key, manual), areaNoteOf(auto, manual, a.key))}</td>
                      <td className="st">
                        {slots?.areaStatus?.[a.key] ?? (
                          <span className={`opr-stat ${tone}`}>
                            <Dot tone={tone} />
                            {areaStatusText(a.key, st)}
                          </span>
                        )}
                      </td>
                      <td>{slots?.areaNext?.[a.key] ?? areaNextOf(auto, manual, a.key)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {dates ? <p className="opr-hint">※ 관리영역 상태는 고객 환경 점검({dates}) 기준입니다.</p> : null}
          </section>

          <section className="opr-blk">
            <div className="opr-sh">
              <h2>운영 성과</h2>
            </div>
            <div className="opr-perf">
              <div>
                <span>원격처리</span>
                <b>{slots?.remoteCount ?? count(manual.remoteCount, '건')}</b>
              </div>
              <div>
                <span>방문처리</span>
                <b>{slots?.visitCount ?? count(manual.visitCount, '건')}</b>
              </div>
              <div>
                <span>완료 / 진행</span>
                <b>
                  {fmtNum(c.done)} / {fmtNum(c.open)}
                </b>
              </div>
              <div>
                <span>자산 변동</span>
                <b>{diff != null ? diffText(diff) : <Unknown>확인 필요</Unknown>}</b>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* ───── 둘째 장 ───── */}
      <div className="opr-sheet second">
        <div className="opr-body">
          <div className="opr-pair">
            <section className="opr-need">
              <h3>관리 필요 사항</h3>
              {slots?.issues ?? <Items items={parseItems(textOf('issues', auto, manual))} />}
            </section>
            <section className="opr-next">
              <h3>{nextWord} 조치 계획</h3>
              {slots?.plan ?? <Items items={parseItems(textOf('plan', auto, manual))} />}
            </section>
          </div>

          <section className="opr-box">
            <h3>관리 자산 변동 현황</h3>
            <div className="opr-asset4">
              <div>
                <span>현재 등록 자산</span>
                <b>{count(now.total, '대') ?? <Unknown>확인 필요</Unknown>}</b>
              </div>
              <div>
                <span>신규 등록</span>
                <b>{slots?.assetNew ?? count(move.added, '대') ?? <Unknown>확인 필요</Unknown>}</b>
              </div>
              <div>
                <span>회수·폐기</span>
                <b>{slots?.assetOut ?? count(move.removed, '대') ?? <Unknown>확인 필요</Unknown>}</b>
              </div>
              <div>
                <span>{month ? '전월' : '전년'} 대비</span>
                <b>{diff != null ? diffText(diff) : <Unknown>확인 필요</Unknown>}</b>
              </div>
            </div>
            {slots?.assetNote ?? (manual.assetNote ? <p className="opr-box-note">{manual.assetNote}</p> : null)}
            <p className="opr-hint">장비별 제조사·모델명·자산번호·상태는 자산관리 원본에서 조회하며, 미연동 시 &lsquo;확인 필요&rsquo;로 표시합니다.</p>
          </section>

          <section className="opr-box">
            <h3>
              업무시간·비용 절감 추정 산정 <em>(근거 입력 후 표시)</em>
            </h3>
            <div className="opr-save3">
              <div>
                <span>절감 근거가 확인된 건수</span>
                {slots?.saveCases ?? <div className="opr-inbox">{count(manual.saveCases, '건') ?? <Unknown>미입력</Unknown>}</div>}
              </div>
              <div>
                <span>건당 절감시간 (분)</span>
                {slots?.saveMinutes ?? <div className="opr-inbox">{count(manual.saveMinutes, '분') ?? <Unknown>미입력</Unknown>}</div>}
              </div>
              <div>
                <span>시간당 인건비 (원)</span>
                {slots?.hourlyWage ?? <div className="opr-inbox">{count(manual.hourlyWage, '원') ?? <Unknown>미입력</Unknown>}</div>}
              </div>
            </div>
            <div className="opr-save-sum">
              <span>
                예상 절감시간 <b>{hours ?? '산정 전'}</b>
              </span>
              <span>
                예상 비용 절감 <b>{cost ?? '산정 전'}</b>
              </span>
            </div>
            <p className="opr-hint">
              산식: 확인된 건수 × 건당 절감시간 ÷ 60 = 절감시간, 절감시간 × 시간당 인건비 = 추정 절감금액. 실제 현금 절약액이 아닌 업무시간 환산 추정치입니다.
            </p>
            {slots ? <p className="opr-hint">예시: 10건 × 30분 = 5시간, 5시간 × 30,000원 = 150,000원. 예시 값은 보고서에 자동 입력하지 않습니다.</p> : null}
          </section>

          {showProposals ? (
            <section className="opr-box">
              <h3>맞춤 IT 개선 제안{approved ? null : <small> · 담당자 승인 후 표시</small>}</h3>
              {slots?.proposals ?? (
                <div className="opr-prop">
                  {proposals.map((p, i) => (
                    <div key={i}>
                      <b>{p.title}</b>
                      <span>{p.reason}</span>
                      {p.price ? <i>{p.price}</i> : null}
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : null}

          <p className="opr-hint">※ ITAS 접수 이력과 고객 환경 점검 결과를 기준으로 산정하며, 근거 없는 절감 효과는 표시하지 않습니다.</p>
        </div>

        {/* 회사 띠 — 토끼 그림은 견본에서 잘라 쓴 것(public/ops-report/partner.png) */}
        <footer className="opr-banner">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="opr-bn-img" src="/ops-report/partner.png" alt="" width={184} height={150} />
          <div className="opr-bn-main">
            <div className="opr-bn-kicker">IT SOLUTION PARTNER</div>
            <div className="opr-bn-rows">
              <div className="opr-bn-key">
                <Icon kind="shield" />
                <span>
                  기업 전산실의 <em>완벽한 외주화</em>
                </span>
              </div>
              <div className="opr-bn-desc">전문가가 보이지 않는 IT 인프라까지 밀착 관리합니다.</div>
              <div className="opr-bn-key">
                <Icon kind="monitor" />
                <span>PC · MAC · NAS · 소프트웨어</span>
              </div>
              <div className="opr-bn-desc">구축부터 라이선스 관리까지 One-Stop 관리</div>
              <div className="opr-bn-key">
                <Icon kind="person" />
                <span>
                  업무 공백을 제로로 만드는 <em>밀착 관리</em>
                </span>
              </div>
              <div className="opr-bn-desc">현장 장애 대응부터 정기 점검까지 완벽 지원</div>
            </div>
            <div className="opr-bn-foot">
              <span>FIRSTOA Co., Ltd.</span>
              <b>(주)퍼스트전산</b>
            </div>
          </div>
        </footer>
        <div className="opr-bn-band">퍼스트전산 · IT SOLUTION PARTNER</div>
      </div>

      {/* ───── 부록 — 다음 쪽 ───── */}
      <section className="opr-appendix">
        <h2 className="opr-ap-h">
          부록 · 기술지원 내역 <small>ITAS 접수 {fmtNum(c.received)}건 · {auto.from} ~ {auto.to}</small>
        </h2>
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
        {auto.tickets.length === 0 ? (
          <p className="opr-dimtext">이 기간 접수된 기술지원 요청이 없어요.</p>
        ) : (
          <table className="opr-grid-table opr-tickets">
            <thead>
              <tr>
                <th className="opr-tw-date">접수일</th>
                <th className="opr-tw-area opr-col-area">영역</th>
                <th className="opr-tw-item opr-col-item">품목·모델</th>
                <th>내용</th>
                <th className="opr-tw-res">결과</th>
              </tr>
            </thead>
            <tbody>
              {auto.tickets.map((t, i) => (
                <tr key={i}>
                  <td>{t.date}</td>
                  <td className="opr-col-area">{areaLabelOf(t.area)}</td>
                  <td className="opr-col-item">{[t.item, t.model].filter(Boolean).join(' · ') || '—'}</td>
                  <td>{t.summary || '—'}</td>
                  <td>{t.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {auto.ticketsMore > 0 ? <p className="opr-dimtext">외 {auto.ticketsMore}건(앞 {auto.tickets.length}건만 적었어요).</p> : null}
        {auto.unclassified > 0 ? <p className="opr-dimtext">영역을 정하지 못한 접수 {auto.unclassified}건은 영역 표의 건수에서 빠져 있어요(기술지원 건수에는 들어 있음).</p> : null}
      </section>
    </article>
  );
}
