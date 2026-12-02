import type { SpecCell } from '@/lib/withdrawal/specView';

/** IT재고 간단 사양 글자 한 칸(카드·체크표 공용) — 읽는 중·재고에 없음·못 읽음·사양 안 적힘·사양 */
export default function SpecText({ cell }: { cell: SpecCell }) {
  switch (cell.kind) {
    case 'found':
      return <span className="wd-cf-spec-v">{cell.spec}</span>;
    case 'loading':
      return <span className="wd-cf-spec-m">사양 읽는 중…</span>;
    case 'none':
      return <span className="wd-cf-spec-m">재고에 없음</span>;
    case 'blank':
      return <span className="wd-cf-spec-m">재고에 사양 안 적힘</span>;
    default:
      return <span className="wd-cf-spec-w">사양 못 읽음</span>;
  }
}
