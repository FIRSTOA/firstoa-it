import type { ReactNode } from 'react';
import { areaLabelOf, autoAchievements, autoConclusion, autoIssues, autoPlan } from '@/lib/opsReport/aggregate';
import { isMonthPeriod, periodLabel, reportKindLabel } from '@/lib/opsReport/period';
import { OPS_AREAS, OPS_STATUS_LABEL, type OpsAreaKey, type OpsAreaStatus, type OpsAuto, type OpsManual, type OpsReportStatus } from '@/lib/opsReport/types';

/**
 * IT 운영 보고서 종이 — FIRST TECH 월간 IT 운영 상태 보고서 모양(A4 세로). hook 없음(서버 인쇄 페이지·화면 상세 둘 다 씀).
 * 순서(사용자 요청 ①~⑧): 머리(고객사·기간) → 결론 → 주요 현황 → 영역별 상태 → 운영 성과 · 관리 필요 사항 → 다음 달 계획 → 관리 자산 변동 → 부록(기술지원 내역).
 * - 숫자는 auto(자동 집계)만. 업무시간·비용 절감은 계산하지 않음(근거 없음 — 사용자 요청).
 * - 담당자가 쓴 칸(manual)이 있으면 그 글, 없으면 자동 문장. 화면에선 칸마다 "자동"/"담당자 작성" 표시(인쇄에선 숨김).
 * - 확인할 수 없는 것: 영역 상태 기본 '미확인', 관리 자산 수 못 찾으면 '미확인'(담당자가 수를 적으면 그 수 — "수동 입력").
 * - slots: 상세 수정 모드가 칸 자리에 입력칸을 끼움(없으면 글자).
 */

export type OpsPaperSlots = {
  conclusion?: ReactNode;
  engineer?: ReactNode;
  areaStatus?: Partial<Record<OpsAreaKey, ReactNode>>;
  areaNote?: Partial<Record<OpsAreaKey, ReactNode>>;
  achievements?: ReactNode;
  issues?: ReactNode;
  plan?: ReactNode;
  assetTotal?: ReactNode;
  assetNote?: ReactNode;
};

type Props = {
  auto: OpsAuto;
  manual: OpsManual;
  companyName: string;
  period: string;
  status: OpsReportStatus | null;
  /** 작성일(한국 'YYYY-MM-DD') */
  writtenOn: string;
  slots?: OpsPaperSlots;
};

type Tone = '' | 'ok' | 'warn' | 'bad';

function toneOf(s: OpsAreaStatus | undefined): Tone {
  if (s === '정상') return 'ok';
  if (s === '주의') return 'warn';
  if (s === '조치 필요') return 'bad';
  return '';
}

/** 전체 판정 — 담당자가 고른 영역 상태로만(조치 필요 하나라도 → 조치 필요, 주의 → 주의, 전부 정상 → 정상, 그 밖 → 미확인) */
function overallOf(manual: OpsManual): { label: OpsAreaStatus; tone: Tone } {
  const sts = OPS_AREAS.map((a) => manual.areas?.[a.key]?.status ?? '미확인');
  if (sts.includes('조치 필요')) return { label: '조치 필요', tone: 'bad' };
  if (sts.includes('주의')) return { label: '주의', tone: 'warn' };
  if (sts.every((s) => s === '정상')) return { label: '정상', tone: 'ok' };
  return { label: '미확인', tone: '' };
}

/** 여러 줄 글 → 목록 줄(앞의 -·•·* 뗌, 빈 줄 뺌) */
function linesOf(s: string | undefined): string[] {
  return String(s ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*[-•*·]\s*/, '').trim())
    .filter(Boolean);
}

function Src({ manual }: { manual: boolean }) {
  return <span className={`opr-src${manual ? ' manual' : ''}`}>{manual ? '담당자 작성' : '자동 집계'}</span>;
}

/** 비었을 때 — 화면 "수동 입력", 인쇄 "—" */
function Blank({ text = '수동 입력' }: { text?: string }) {
  return (
    <>
      <span className="opr-manual-mark opr-screen-only">{text}</span>
      <span className="opr-print-only">—</span>
    </>
  );
}

function List({ items }: { items: string[] }) {
  return (
    <ul className="opr-ul">
      {items.map((t, i) => (
        <li key={i}>{t}</li>
      ))}
    </ul>
  );
}

function kstYmdHm(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + 9 * 3600_000).toISOString();
  return `${d.slice(0, 10)} ${d.slice(11, 16)}`;
}

const VIA_LABEL = { asset: '자산번호로 연결', lease: '임대 순번으로 연결', name: '거래처명으로 연결' } as const;
const ASSET_FAIL_LABEL: Record<string, string> = {
  unlinked: '임대리스트에서 이 업체를 찾지 못했어요',
  multi: '같은 이름의 거래처가 여럿이라 정하지 못했어요',
  error: '임대리스트를 읽지 못했어요',
};

function diffCell(prev: number | null, cur: number | null) {
  if (prev == null || cur == null) return <td className="n">—</td>;
  const d = cur - prev;
  if (d === 0) return <td className="n">변동 없음</td>;
  return <td className={`n ${d > 0 ? 'plus' : 'minus'}`}>{d > 0 ? `+${d}` : d}</td>;
}

export default function OpsReportPaper({ auto, manual, companyName, period, status, writtenOn, slots }: Props) {
  const month = isMonthPeriod(period);
  const thisWord = month ? '이번 달' : '올해';
  const nextWord = month ? '다음 달' : '다음 해';
  const c = auto.counts;
  const overall = overallOf(manual);

  const conclusionText = manual.conclusion?.trim() || '';
  const achievements = linesOf(manual.achievements);
  const issues = linesOf(manual.issues);
  const plan = linesOf(manual.plan);
  const autoAch = autoAchievements(auto);
  const autoIss = autoIssues(auto);
  const autoPl = autoPlan(auto);

  // 관리 자산 수: 임대리스트로 센 수 → 없으면 담당자가 적은 수 → 없으면 미확인
  const assetsOk = auto.assets.state === 'ok' ? auto.assets : null;
  const manualTotal = typeof manual.assetTotal === 'number' ? manual.assetTotal : null;
  const curTotal = assetsOk ? assetsOk.total : manualTotal;
  const prev = auto.assetsPrev;

  return (
    <article className="opr-paper">
      {/* ① 머리 — 고객사·기간 */}
      <header className="opr-head">
        <div className="opr-head-top">
          <div className="opr-brand">
            <span className="opr-logo">FIRST TECH</span>
            <span className="opr-brand-sub">IT OPERATIONS REPORT</span>
          </div>
          {status ? <span className="opr-doc-status opr-screen-only">{OPS_STATUS_LABEL[status]}</span> : <span className="opr-doc-status opr-screen-only">저장 전 미리보기</span>}
        </div>
        <h1 className="opr-title">{reportKindLabel(period)}</h1>
        <dl className="opr-meta">
          <div>
            <dt>고객사</dt>
            <dd className="big">{companyName}</dd>
          </div>
          <div>
            <dt>보고 기간</dt>
            <dd>
              {periodLabel(period)} <span className="opr-dimtext">({auto.from} ~ {auto.to})</span>
            </dd>
          </div>
          <div>
            <dt>담당 엔지니어</dt>
            <dd>{slots?.engineer ?? (manual.engineer ? manual.engineer : <Blank />)}</dd>
          </div>
          <div>
            <dt>작성일</dt>
            <dd>{writtenOn}</dd>
          </div>
        </dl>
      </header>

      {/* ② 결론 */}
      <section className="opr-sec">
        <h2 className="opr-h">
          <span className="no">1</span>
          {thisWord} 결론
          <Src manual={!!conclusionText} />
        </h2>
        <div className="opr-conclusion">
          <div className={`opr-verdict ${overall.tone}`}>
            <small>전체 상태</small>
            {overall.label}
          </div>
          {slots?.conclusion ?? <p className="opr-text">{conclusionText || autoConclusion(auto)}</p>}
        </div>
      </section>

      {/* ③ 주요 현황 */}
      <section className="opr-sec">
        <h2 className="opr-h">
          <span className="no">2</span>
          주요 현황
          <Src manual={!assetsOk && manualTotal != null} />
        </h2>
        <div className="opr-kgrid">
          <div className="opr-k">
            {slots?.assetTotal ? (
              <div className="opr-k-num">{slots.assetTotal}</div>
            ) : curTotal != null ? (
              <div className="opr-k-num">
                {curTotal}
                <small>대</small>
              </div>
            ) : (
              <div className="opr-k-num dim">미확인</div>
            )}
            <div className="opr-k-label">관리 자산 수</div>
            <div className="opr-k-sub">
              {assetsOk ? `임대리스트 기준 · ${VIA_LABEL[assetsOk.via]}` : manualTotal != null ? '담당자 입력' : <span className="opr-screen-only">수동 입력 필요</span>}
            </div>
          </div>
          <div className="opr-k">
            <div className="opr-k-num">
              {c.received}
              <small>건</small>
            </div>
            <div className="opr-k-label">기술지원</div>
            <div className="opr-k-sub">ITAS 접수{c.cancel > 0 ? ` · 취소·중복 ${c.cancel}건 포함` : ''}</div>
          </div>
          <div className="opr-k">
            <div className="opr-k-num">
              {c.done}
              <small>건</small>
            </div>
            <div className="opr-k-label">처리 완료</div>
            <div className="opr-k-sub">{c.received - c.cancel > 0 ? `완료율 ${Math.round((c.done / (c.received - c.cancel)) * 100)}%` : '—'}</div>
          </div>
          <div className="opr-k">
            <div className="opr-k-num">
              {c.open}
              <small>건</small>
            </div>
            <div className="opr-k-label">진행 중</div>
            <div className="opr-k-sub">{c.open > 0 ? `${nextWord}에 이어서 조치` : '남은 요청 없음'}</div>
          </div>
        </div>
        {auto.byMonth ? (
          <table className="opr-grid-table" style={{ marginTop: 10 }}>
            <thead>
              <tr>
                <th className="opr-aw-n">월</th>
                {auto.byMonth.map((m) => (
                  <th key={m.month} className="n">
                    {Number(m.month.slice(5))}월
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th className="rowh">접수</th>
                {auto.byMonth.map((m) => (
                  <td key={m.month} className="n">
                    {m.received}
                  </td>
                ))}
              </tr>
              <tr>
                <th className="rowh">완료</th>
                {auto.byMonth.map((m) => (
                  <td key={m.month} className="n">
                    {m.done}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        ) : null}
      </section>

      {/* ④ 영역별 상태 */}
      <section className="opr-sec">
        <h2 className="opr-h">
          <span className="no">3</span>
          영역별 상태
          <Src manual={OPS_AREAS.some((a) => manual.areas?.[a.key])} />
        </h2>
        <table className="opr-grid-table opr-areas">
          <thead>
            <tr>
              <th className="opr-aw-area">영역</th>
              <th className="opr-aw-status">상태</th>
              <th className="opr-aw-n n opr-col-n">접수</th>
              <th className="opr-aw-n n opr-col-n">완료</th>
              <th className="opr-aw-n n opr-col-n">진행</th>
              <th className="opr-mw">담당자 의견</th>
            </tr>
          </thead>
          <tbody>
            {OPS_AREAS.map((a) => {
              const row = auto.areas.find((x) => x.key === a.key) ?? { received: 0, done: 0, open: 0 };
              const m = manual.areas?.[a.key];
              const st = m?.status ?? '미확인';
              return (
                <tr key={a.key}>
                  <th className="rowh">{a.label}</th>
                  <td>{slots?.areaStatus?.[a.key] ?? <span className={`opr-st ${toneOf(st)}`}>{st}</span>}</td>
                  <td className="n opr-col-n">{row.received}</td>
                  <td className="n opr-col-n">{row.done}</td>
                  <td className="n opr-col-n">{row.open}</td>
                  <td className="note">{slots?.areaNote?.[a.key] ?? (m?.note ? m.note : row.received > 0 ? <span className="opr-dimtext">{`${thisWord} 접수 ${row.received}건`}</span> : <Blank text="수동 입력" />)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {auto.unclassified > 0 ? <p className="opr-dimtext" style={{ margin: '6px 0 0' }}>영역을 정하지 못한 접수 {auto.unclassified}건은 위 표에서 빠져 있어요(전체 건수에는 들어 있음).</p> : null}
      </section>

      {/* ⑤ 운영 성과 · ⑥ 관리 필요 사항 */}
      <div className="opr-two">
        <section className="opr-sec">
          <h2 className="opr-h">
            <span className="no">4</span>
            운영 성과
            <Src manual={achievements.length > 0} />
          </h2>
          <div className="opr-box">{slots?.achievements ?? <List items={achievements.length ? achievements : autoAch} />}</div>
        </section>
        <section className="opr-sec">
          <h2 className="opr-h">
            <span className="no">5</span>
            관리 필요 사항
            <Src manual={issues.length > 0} />
          </h2>
          <div className="opr-box">
            {slots?.issues ?? (issues.length ? <List items={issues} /> : autoIss.length ? <List items={autoIss} /> : <span className="opr-dimtext">자동 집계로 찾은 관리 필요 사항이 없어요.</span>)}
          </div>
        </section>
      </div>

      {/* ⑦ 다음 달 조치 계획 */}
      <section className="opr-sec">
        <h2 className="opr-h">
          <span className="no">6</span>
          {nextWord} 조치 계획
          <Src manual={plan.length > 0} />
        </h2>
        <div className="opr-box">{slots?.plan ?? (plan.length ? <List items={plan} /> : autoPl.length ? <List items={autoPl} /> : <Blank />)}</div>
      </section>

      {/* ⑧ 관리 자산 변동 */}
      <section className="opr-sec">
        <h2 className="opr-h">
          <span className="no">7</span>
          관리 자산 변동
          <Src manual={!!manual.assetNote || (!assetsOk && manualTotal != null)} />
        </h2>
        <table className="opr-grid-table">
          <thead>
            <tr>
              <th className="opr-aw-area">구분</th>
              <th className="n">지난 보고{prev ? ` (${periodLabel(prev.period)})` : ''}</th>
              <th className="n">{thisWord}</th>
              <th className="n">변동</th>
            </tr>
          </thead>
          <tbody>
            {(
              [
                ['합계', prev ? prev.total : null, curTotal],
                ['데스크톱', prev && !prev.totalOnly ? prev.desktop : null, assetsOk ? assetsOk.desktop : null],
                ['노트북', prev && !prev.totalOnly ? prev.laptop : null, assetsOk ? assetsOk.laptop : null],
                ['모니터', prev && !prev.totalOnly ? prev.monitor : null, assetsOk ? assetsOk.monitor : null],
              ] as const
            ).map(([label, p, cur]) => (
              <tr key={label}>
                <th className="rowh">{label}</th>
                <td className="n">{p == null ? '—' : p}</td>
                <td className="n">{cur == null ? '미확인' : cur}</td>
                {diffCell(p, cur)}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="opr-dimtext" style={{ margin: '6px 0 0' }}>
          {!prev ? '지난 보고서가 없어 변동은 비교하지 않았어요. ' : prev.totalOnly ? '지난 보고는 담당자가 적은 합계만 있어 종류별 변동은 비교하지 않았어요. ' : ''}
          {!assetsOk ? <span className="opr-screen-only">{ASSET_FAIL_LABEL[auto.assets.state] ?? ''} — 관리 자산 수는 담당자가 적어 주세요.</span> : null}
        </p>
        {slots?.assetNote ? (
          <div style={{ marginTop: 6 }}>{slots.assetNote}</div>
        ) : manual.assetNote ? (
          <div className="opr-box" style={{ marginTop: 6, minHeight: 0 }}>
            <p className="opr-text">{manual.assetNote}</p>
          </div>
        ) : null}
      </section>

      {/* 부록 — 기술지원 내역 */}
      <section className="opr-sec flow opr-appendix">
        <h2 className="opr-h">
          부록 · 기술지원 내역
          <Src manual={false} />
        </h2>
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
        {auto.ticketsMore > 0 ? <p className="opr-dimtext" style={{ margin: '6px 0 0' }}>외 {auto.ticketsMore}건(앞 {auto.tickets.length}건만 적었어요).</p> : null}
      </section>

      <footer className="opr-foot">
        <span>
          이 보고서의 숫자는 ITAS 접수·처리 기록을 자동 집계한 것이고, 상태·의견·계획은 담당 엔지니어가 작성했습니다.
          <br />
          집계 기준 {kstYmdHm(auto.computedAt)}
        </span>
        <b>FIRST TECH</b>
      </footer>
    </article>
  );
}
