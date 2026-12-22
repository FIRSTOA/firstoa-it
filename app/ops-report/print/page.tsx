import type { Metadata } from 'next';
import Link from 'next/link';
import OpsPrintFit from '@/components/opsReport/OpsPrintFit';
import OpsPrintOnOpen from '@/components/opsReport/OpsPrintOnOpen';
import OpsReportPaper from '@/components/opsReport/OpsReportPaper';
import { kstYmd } from '@/lib/itas/normalize';
import { finalOf } from '@/lib/opsReport/lines';
import { periodLabel, reportFileName } from '@/lib/opsReport/period';
import { loadOpsDetail } from '@/lib/opsReport/query';
import { OPS_STATUS_LABEL } from '@/lib/opsReport/types';
import '@/components/opsReport/opsReport.css';

/**
 * IT 운영 보고서 인쇄·PDF `/ops-report/print?c=&p=(&print=1)` — Shell 없음(메뉴·단추 없이 종이만 인쇄). A4 세로(opsReport.css @page opr).
 * 본문(머리 ~ 회사 띠)은 A4 세로 한 장 가운데에 맞춤(OpsPrintFit — 인쇄 직전에 재서 간격·배율 조정), 부록 1·2 는 가로 종이 따로(여러 장).
 * 저장된 보고서가 있으면 그 내용(담당자 글 포함), 없으면 지금 데이터로 계산한 미리보기.
 * 고객에게 나가는 건 **확정 보고서** 기준 — 확정 전에는 쪽마다 '확정 전 — 검토용' 표시가 찍힘(draftMark).
 * 탭 제목 = 파일 이름(업체명_월간IT운영보고서_YYYY-MM) — 브라우저 "PDF로 저장"이 그 이름을 씀(OpsPrintOnOpen).
 * 업체명·AS 내용이 나가는 화면 — 로그인 붙일 때 막을 곳(CLAUDE.md "IT 운영 보고서").
 */
export const metadata: Metadata = { title: { absolute: 'IT 운영 보고서' }, robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type SP = { c?: string | string[]; p?: string | string[]; print?: string | string[] };
const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? '') : (v ?? ''));

export default async function OpsReportPrintPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const companyKey = first(sp.c).slice(0, 80);
  const period = first(sp.p);
  const d = await loadOpsDetail(companyKey, period);
  if (!d.ok) {
    return (
      <div className="opr-print-page">
        <div className="opr-print-empty">
          <b>보고서를 열 수 없어요</b>
          {d.error}
          <div style={{ marginTop: 12 }}>
            <Link href="/ops-report">IT 운영 보고서 목록으로</Link>
          </div>
        </div>
      </div>
    );
  }
  const companyName = d.report?.companyName || d.auto.company.name;
  const fileName = reportFileName(companyName, d.period);
  const updated = d.report?.updatedAt ? kstYmd(Date.parse(d.report.updatedAt)) : '';
  const status = d.report?.status ?? null;
  const manual = d.report?.manual ?? {};
  // 상세 이력 보정까지 반영한 값 — 화면 상세와 같은 함수라 카드·부록·PDF 가 같음
  const fin = finalOf(d.auto, manual);
  return (
    <div className="opr-print-page">
      <div className="opr-print-bar">
        <span className="opr-print-name">
          {companyName} · {periodLabel(d.period)} · {status ? OPS_STATUS_LABEL[status] : '저장 전 미리보기'}
        </span>
        <OpsPrintOnOpen autoPrint={first(sp.print) === '1'} fileName={fileName} />
      </div>
      {status !== 'final' ? (
        <p className="opr-print-hint" style={{ margin: '0 auto 10px' }}>
          아직 확정 전 보고서예요({status ? OPS_STATUS_LABEL[status] : '저장 전'}) — 쪽마다 &apos;확정 전 — 검토용&apos;이 찍혀 나와요. 고객에게는 확정한 뒤 다시 저장한 PDF 를 보내 주세요.
        </p>
      ) : null}
      <OpsPrintFit>
        <OpsReportPaper auto={fin.auto} lines={fin.lines} manual={manual} companyName={companyName} period={d.period} writtenOn={updated || kstYmd(Date.now())} forPrint draftMark={status !== 'final'} final={status === 'final'} />
      </OpsPrintFit>
      <p className="opr-print-hint">
        인쇄 창에서 대상을 &apos;PDF로 저장&apos;으로 고르면 파일로 저장돼요(파일 이름: {fileName}.pdf). &apos;머리글과 바닥글&apos;을 끄고 &apos;배경 그래픽&apos;을 켜면 화면과 같은 색으로
        나와요. 배율·여백을 &apos;기본값&apos;으로 두면 본문이 A4 한 장 가운데에 맞춰지고, 부록은 가로 종이로 이어져요.
      </p>
    </div>
  );
}
