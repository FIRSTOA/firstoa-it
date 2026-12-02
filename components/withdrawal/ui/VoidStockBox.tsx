'use client';

import Link from 'next/link';

/**
 * 취소한 보고의 "📦 IT재고에서 바뀐 기기" 상자(설계 V15) — 보여 주기만.
 * 기기마다 "새 보고가 이어받음"(대신 쓴 보고에 같은 기기가 있음) / "직접 확인"(실제로 안 들어온 기기일 수 있음) 두 묶음.
 *
 * props
 * - items        : [{ key, label(예 '노트북 A0001'), taken(true = 새 보고가 이어받음), assetId('' 이면 IT재고 링크 없음) }]
 *                  stock_applied 였던 기기만(앱이 재고를 바꿨던 기기)
 * - inventoryHref: (assetId) => IT 재고 화면 주소(예 `/?asset=A0001` — 화면 개발자가 만든 함수). 없으면 링크 안 보임
 * - replacement  : 대신 쓴 보고가 있는지(없으면 이어받음 묶음이 비고 "다시 쓰면 같은 기기는 비고를 고쳐 줘요" 안내)
 * - nowValues    : `📦 IT재고 지금 값 보기` 결과 — { [key]: '지금 위치 임대중 · 비고 26.12.02 OO상사 회수' } 또는 null(안 눌렀음)
 * - nowBusy      : 지금 값 읽는 중
 * - nowError     : 지금 값을 못 읽었을 때 문구(없으면 null) — 실패를 빈 값으로 안 보이게
 * - onReadNow    : 📦 IT재고 지금 값 보기(읽기만 — 누를 때만 시트 읽음)
 */
export type VoidStockItem = { key: string; label: string; taken: boolean; assetId: string };

export default function VoidStockBox({
  items,
  inventoryHref,
  replacement,
  nowValues,
  nowBusy,
  nowError,
  onReadNow,
}: {
  items: VoidStockItem[];
  inventoryHref?: (assetId: string) => string;
  replacement: boolean;
  nowValues: Record<string, string> | null;
  nowBusy: boolean;
  nowError: string | null;
  onReadNow: () => void;
}) {
  const taken = items.filter((i) => i.taken);
  const manual = items.filter((i) => !i.taken);

  const row = (i: VoidStockItem) => (
    <li key={i.key} className="wd-void-stock-item">
      <span className="wd-void-stock-who">{i.label}</span>
      {inventoryHref && i.assetId && (
        <Link className="wd-void-link" href={inventoryHref(i.assetId)}>
          IT 재고에서 보기
        </Link>
      )}
      {nowValues && nowValues[i.key] && <span className="wd-void-stock-now">{nowValues[i.key]}</span>}
    </li>
  );

  return (
    <section className="wd-stock-box wd-void-stock" aria-label="IT재고에서 바뀐 기기">
      <h3 className="wd-void-stock-h">📦 IT재고에서 바뀐 기기</h3>
      {items.length === 0 && <p className="wd-stock-note">이 보고가 IT재고를 바꾼 기기는 없어요.</p>}

      {manual.length > 0 && (
        <div className="wd-void-stock-grp manual">
          <div className="wd-void-stock-gh">
            <span className="wd-badge tone-warn">직접 확인 {manual.length}대</span>
          </div>
          <p className="wd-stock-note">
            실제로 안 들어온 기기면 IT 재고 화면에서 위치(대개 <b>임대중</b>)와 비고의 <b>yy.mm.dd 업체명 회수</b> 를 지워 주세요. 앱은 예전 위치를 몰라서 직접 되돌리지 않아요.
          </p>
          <ul className="wd-void-stock-list">{manual.map(row)}</ul>
        </div>
      )}

      {taken.length > 0 && (
        <div className="wd-void-stock-grp taken">
          <div className="wd-void-stock-gh">
            <span className="wd-badge tone-good">새 보고가 이어받음 {taken.length}대</span>
          </div>
          <ul className="wd-void-stock-list">{taken.map(row)}</ul>
        </div>
      )}

      {!replacement && items.length > 0 && <p className="wd-stock-note">같은 기기를 다시 쓴 보고에 넣으면 비고의 옛 글을 앱이 맞는 글로 바꿔 줘요(위치는 그대로).</p>}

      {nowError && <div className="wd-void-err" role="alert">{nowError}</div>}
      <div className="wd-void-stock-foot">
        <button type="button" className="btn btn-ghost wd-btn" onClick={onReadNow} disabled={nowBusy || items.length === 0}>
          {nowBusy ? '읽는 중…' : '📦 IT재고 지금 값 보기'}
        </button>
        <span className="wd-void-stock-hint">누를 때만 시트를 읽어요(읽기만).</span>
      </div>
    </section>
  );
}
