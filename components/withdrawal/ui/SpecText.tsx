import type { SpecCell } from '@/lib/withdrawal/specView';

/**
 * IT재고 간단 사양 글자 한 칸(카드·체크표 공용) — 읽는 중·재고에 없음·못 읽음·사양 안 적힘·사양.
 * lineCategory(확인서 줄 품목)와 IT재고 품목(탭)이 다르면 앞에 `재고엔 모니터` 를 붙임(확인서가 세트를 데스크탑 한 줄로 적은 경우 등).
 */
export default function SpecText({ cell, lineCategory }: { cell: SpecCell; lineCategory?: string }) {
  const other =
    (cell.kind === 'found' || cell.kind === 'blank') && cell.category && lineCategory && cell.category.trim() !== lineCategory.trim()
      ? <span className="wd-cf-spec-w">재고엔 {cell.category} · </span>
      : null;
  switch (cell.kind) {
    case 'found':
      return <span className="wd-cf-spec-v">{other}{cell.spec}</span>;
    case 'loading':
      return <span className="wd-cf-spec-m">사양 읽는 중…</span>;
    case 'none':
      return <span className="wd-cf-spec-m">재고에 없음</span>;
    case 'blank':
      return <span className="wd-cf-spec-m">{other}재고에 사양 안 적힘</span>;
    default:
      return <span className="wd-cf-spec-w">사양 못 읽음</span>;
  }
}
