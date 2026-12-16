import type { ReactNode } from 'react';
import { areaLabelOf } from '@/lib/opsReport/aggregate';
import { isMonthPeriod, reportKindLabel } from '@/lib/opsReport/period';
import {
  AREA_TONE,
  areaAutoText,
  areaContent,
  assetDiff,
  assetsNow,
  circled,
  dateDot,
  diffText,
  fmtNum,
  needCount,
  parseItems,
  periodDot,
  type PaperItem,
} from '@/lib/opsReport/paperText';
import { OPS_AREA_STATUS_LABEL, OPS_AREA_STATUS_ORDER, OPS_AREAS, type OpsAreaKey, type OpsAuto, type OpsManual } from '@/lib/opsReport/types';

/**
 * IT 운영 보고서 종이 — 참고 이미지(2026-12-16 사용자 "월간 IT 운영 상태 보고서") 모양. A4 세로. hook 없음(서버 인쇄 페이지·화면 상세 둘 다 씀).
 * 순서: 남색 머리(FIRST TECH · 보고서 이름 · 기간) → 고객사·보고일 → 이번 달 결론(관리 필요 N건) → 카드 4개(관리 자산·기술지원·업무시간 절감·예상 비용 절감)
 *   → 7대 IT 관리영역 상태(확인 내용·상태·다음 조치) → 운영 성과(원격처리·방문대체·완료/진행·자산변동) → 관리 필요 사항 | 다음 달 조치
 *   → 관리 자산 변동 확인 → 회사 띠. 그다음 쪽 = 부록(기술지원 내역 · 연간은 달마다 건수).
 * - 자동 = ITAS·임대리스트 숫자만(lib/opsReport/paperText.ts). 담당자 칸이 비면 **빈칸**(화면·PDF 같음). 절감 시간·금액은 앱이 계산 안 함.
 * - slots: 상세 수정 모드가 칸 자리에 입력칸을 끼움(없으면 글자).
 */

export type OpsPaperSlots = {
  reportDate?: ReactNode;
  conclusion?: ReactNode;
  assetTotal?: ReactNode;
  savedHours?: ReactNode;
  savedCost?: ReactNode;
  areaNote?: Partial<Record<OpsAreaKey, ReactNode>>;
  areaStatus?: Partial<Record<OpsAreaKey, ReactNode>>;
  areaNext?: Partial<Record<OpsAreaKey, ReactNode>>;
  remoteCount?: ReactNode;
  visitCount?: ReactNode;
  issues?: ReactNode;
  plan?: ReactNode;
  assetNote?: ReactNode;
};

type Props = {
  auto: OpsAuto;
  manual: OpsManual;
  companyName: string;
  period: string;
  /** 보고일 기본값(한국 'YYYY-MM-DD' — 마지막 저장일, 저장 전이면 오늘). 담당자가 보고일을 적으면 그 날 */
  writtenOn: string;
  slots?: OpsPaperSlots;
};

function Items({ items, mark }: { items: PaperItem[]; mark: 'num' | 'circle' }) {
  if (!items.length) return null;
  return (
    <ol className="opr-items">
      {items.map((it, i) => (
        <li key={i}>
          <span className="no">{mark === 'num' ? `${i + 1}.` : circled(i)}</span>
          <span className="t">
            {it.title}
            {it.details.map((d, j) => (
              <span key={j} className="d">
                {d}
              </span>
            ))}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Dot({ tone }: { tone: string }) {
  return <i className={`opr-dot ${tone}`} aria-hidden />;
}

/** 회사 띠 아이콘(선 그림 — 글꼴에 기대지 않음) */
function Icon({ kind }: { kind: 'shield' | 'monitor' | 'person' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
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

export default function OpsReportPaper({ auto, manual, companyName, period, writtenOn, slots }: Props) {
  const month = isMonthPeriod(period);
  const thisWord = month ? '이번 달' : '올해';
  const nextWord = month ? '다음 달' : '다음 해';
  const c = auto.counts;

  const now = assetsNow(auto, manual);
  const diff = assetDiff(auto, manual);
  const need = needCount(manual);
  const issues = parseItems(manual.issues);
  const plan = parseItems(manual.plan);
  const num = (v: number | null | undefined) => (typeof v === 'number' ? v : null);
  const savedHours = num(manual.savedHours);
  const savedCost = num(manual.savedCost);
  const remote = num(manual.remoteCount);
  const visit = num(manual.visitCount);

  return (
    <article className="opr-paper">
      <div className="opr-page1">
        {/* 머리 */}
        <header className="opr-hd">
          <div className="opr-hd-l">
            <div className="opr-hd-brand">FIRST TECH</div>
            <h1 className="opr-hd-title">{reportKindLabel(period)}</h1>
            <p className="opr-hd-sub">사후 대응을 넘어 사전점검으로 업무효율을 높입니다.</p>
          </div>
          <div className="opr-hd-r">
            <div className="opr-hd-tag">SMART BUSINESS IT CARE</div>
            <div className="opr-hd-period">{periodDot(period)}</div>
          </div>
        </header>

        <div className="opr-body">
          {/* 고객사 · 보고일 */}
          <dl className="opr-info">
            <dt>고객사</dt>
            <dd>{companyName}</dd>
            <dt>보고일</dt>
            <dd>{slots?.reportDate ?? dateDot(manual.reportDate || writtenOn)}</dd>
          </dl>

          {/* 이번 달 결론 */}
          <section className="opr-concl">
            <div className="opr-concl-main">
              <div className="opr-concl-label">{thisWord} 결론</div>
              {slots?.conclusion ?? <p className="opr-concl-text">{manual.conclusion?.trim() ?? ''}</p>}
            </div>
            {need > 0 ? <div className="opr-concl-need">관리 필요 {need}건</div> : null}
          </section>

          {/* 카드 4개 */}
          <div className="opr-kpi4">
            <div className="opr-kpi blue">
              <div className="l">관리 자산</div>
              <div className="v">{slots?.assetTotal ?? (now.total != null ? `${fmtNum(now.total)}대` : '')}</div>
            </div>
            <div className="opr-kpi blue">
              <div className="l">기술지원</div>
              <div className="v">{fmtNum(c.received)}건</div>
            </div>
            <div className="opr-kpi green">
              <div className="l">업무시간 절감</div>
              <div className="v">{slots?.savedHours ?? (savedHours != null ? `약 ${fmtNum(savedHours)}시간` : '')}</div>
            </div>
            <div className="opr-kpi orange">
              <div className="l">예상 비용 절감</div>
              <div className="v">{slots?.savedCost ?? (savedCost != null ? `약 ${fmtNum(savedCost)}만원` : '')}</div>
            </div>
          </div>

          {/* 7대 IT 관리영역 상태 */}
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
                  const m = manual.areas?.[a.key];
                  const st = m?.status ?? '미확인';
                  const tone = AREA_TONE[st];
                  return (
                    <tr key={a.key}>
                      <td className="area">{a.label}</td>
                      <td>{slots?.areaNote?.[a.key] ?? areaContent(areaAutoText(auto, a.key, manual), m?.note)}</td>
                      <td className="st">
                        {slots?.areaStatus?.[a.key] ?? (
                          <span className={`opr-stat ${tone}`}>
                            <Dot tone={tone} />
                            {OPS_AREA_STATUS_LABEL[st]}
                          </span>
                        )}
                      </td>
                      <td>{slots?.areaNext?.[a.key] ?? (m?.next ?? '')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {/* 운영 성과 */}
          <section className="opr-blk">
            <div className="opr-sh">
              <h2>운영 성과</h2>
            </div>
            <div className="opr-perf">
              <div>
                <span>원격처리</span>
                <b>{slots?.remoteCount ?? (remote != null ? `${fmtNum(remote)}건` : '')}</b>
              </div>
              <div>
                <span>방문대체</span>
                <b>{slots?.visitCount ?? (visit != null ? `${fmtNum(visit)}건` : '')}</b>
              </div>
              <div>
                <span>완료/진행</span>
                <b>
                  {fmtNum(c.done)} / {fmtNum(c.open)}
                </b>
              </div>
              <div>
                <span>자산변동</span>
                <b>{diff != null ? diffText(diff) : ''}</b>
              </div>
            </div>
          </section>

          {/* 관리 필요 사항 | 다음 달 조치 */}
          <div className="opr-pair">
            <section className="opr-need">
              <h3>관리 필요 사항</h3>
              {slots?.issues ?? <Items items={issues} mark="num" />}
            </section>
            <section className="opr-next">
              <h3>{nextWord} 조치</h3>
              {slots?.plan ?? <Items items={plan} mark="circle" />}
            </section>
          </div>

          {/* 관리 자산 변동 확인 */}
          <section className="opr-chg">
            <h3>관리 자산 변동 확인</h3>
            <div className="opr-chg-row">
              <span>
                현재 등록:{' '}
                {now.pc != null
                  ? `PC·노트북 총 ${fmtNum(now.pc)}대${now.monitor ? ` · 모니터 ${fmtNum(now.monitor)}대` : ''}`
                  : now.total != null
                    ? `총 ${fmtNum(now.total)}대`
                    : ''}
              </span>
              <span className="opr-chk">
                <span>
                  <i className="opr-chkbox" aria-hidden />
                  변동 없음
                </span>
                <span>
                  <i className="opr-chkbox" aria-hidden />
                  변동 있음
                </span>
              </span>
            </div>
            {slots?.assetNote ?? (manual.assetNote ? <p className="opr-chg-note">{manual.assetNote}</p> : null)}
            <p className="opr-chg-hint">신규·교체·폐기·사용자 또는 설치 위치 변경 시 알려주시기 바랍니다.</p>
          </section>

          {savedHours != null || savedCost != null || slots?.savedHours ? (
            <p className="opr-fnote">※ 절감시간·절감금액은 원격처리, 방문대체, 작업시간 및 교체 예방 효과를 내부 기준으로 환산한 예상값입니다.</p>
          ) : null}
        </div>

        {/* 회사 띠 */}
        <footer className="opr-banner">
          <div className="opr-bn-kicker">IT SOLUTION PARTNER</div>
          <div className="opr-bn-rows">
            <div className="opr-bn-key">
              <Icon kind="shield" />
              <span>
                기업 전산실의 <em>완벽한</em> 외주화
              </span>
            </div>
            <div className="opr-bn-desc">전문가가 보이지 않는 IT 인프라까지 밀착 관리합니다.</div>
            <div className="opr-bn-key">
              <Icon kind="monitor" />
              <span>PC·MAC·NAS·소프트웨어</span>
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
        </footer>
      </div>

      {/* 부록 — 다음 쪽 */}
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
