'use client';

/**
 * 업체 섞임 노란 상자(설계 L10) — 막지 않고 알리기만. vendors 가 2곳 미만이면 아무것도 안 그림.
 * props: vendors = [{ name: '업체 이름', count: 대수 }] (많은 순으로 넘기면 그 순서대로 보임)
 */
export default function VendorMixBox({ vendors }: { vendors: { name: string; count: number }[] }) {
  if (vendors.length < 2) return null;
  return (
    <div className="wd-vmix" role="status">
      <b>업체 {vendors.length}곳</b>
      <span className="wd-vmix-list">
        {vendors.map((v, i) => (
          <span key={`${v.name}-${i}`} className="wd-vmix-item">
            {i > 0 && ' · '}
            {v.name || '(업체 없음)'} {v.count}대
          </span>
        ))}
      </span>
      <span className="wd-vmix-note">한 보고는 한 업체 회수예요. 맞으면 그대로 보내도 돼요.</span>
    </div>
  );
}
