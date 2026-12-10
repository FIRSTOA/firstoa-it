import type { Metadata } from 'next';
import ChecklistPaper from '@/components/itas/ChecklistPaper';
import { readPublicChecklist } from '@/lib/itas/checklist';
import PrintOnOpen from './PrintOnOpen';

/**
 * 공개 점검표 `/checklist?id=<uuid>` — 로그인 없이 열림(링크 열쇠 = 점검표 id), Shell 없음.
 * 확정된 점검표의 제목·본문·머리 세 칸만 읽음(접수 표·연락처·주소·증상·자산 0 — readPublicChecklist 가 칸을 고정해 읽음).
 * 틀린 id·없는 id·확정 아님·읽기 실패는 모두 같은 "없는 점검표예요" 화면.
 * 설계 docs/tasks/2026-12-10-itas-stage3.md §7-4. 로그인 붙일 때도 이 페이지는 예외(링크 열쇠).
 */
export const metadata: Metadata = { title: '현장 점검표', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

type SP = { id?: string | string[]; print?: string | string[] };
const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? '') : (v ?? ''));

function Empty() {
  return (
    <div className="ck-public">
      <div className="ck-public-empty">
        <b>없는 점검표예요</b>
        주소가 잘못됐거나, 확정되지 않았거나, 지워진 점검표예요. 보내 준 사람에게 다시 물어봐 주세요.
      </div>
    </div>
  );
}

export default async function ChecklistPublicPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const id = first(sp.id).trim();
  if (!id) return <Empty />;
  const res = await readPublicChecklist(id);
  if (res.kind !== 'ok') return <Empty />;
  const { checklist } = res;
  return (
    <div className="ck-public">
      <div className="ck-public-bar">
        <span className="ck-public-name">퍼스트전산 IT · 현장 점검표</span>
        <PrintOnOpen autoPrint={first(sp.print) === '1'} shareTitle={checklist.title} />
      </div>
      <div className="ck-public-sheet">
        <ChecklistPaper body={checklist.body} head={checklist.head} />
      </div>
      <p className="ck-public-hint">인쇄 창에서 &apos;머리글·바닥글&apos;을 끄면 종이가 더 깔끔하게 나와요.</p>
    </div>
  );
}
