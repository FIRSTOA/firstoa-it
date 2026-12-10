import type { DeliveryHints, WhoGoes } from '@/lib/salesConfirms/deliveryMode';

interface Props {
  /** 한 건의 배송 단서(없으면 아무것도 안 그림) */
  hints?: DeliveryHints | null;
  /** 누가 가는지(없으면 ★·우리가 감 배지 없음) */
  who?: WhoGoes | null;
  /** 📌 앞머리글 줄을 그릴지(기본 true) */
  showHead?: boolean;
  /** 배지만 한 줄로 작게(카드 안 좁은 자리) */
  compact?: boolean;
  className?: string;
}

const HEAD_MAX = 80;

/**
 * 택배·퀵·위탁·직송·누가 가는지 배지 + 앞머리글 한 줄 — 확인서 목록·상세·출고 준비 카드가 같이 씀.
 * 값은 서버가 계산한 것(DeliveryHints·WhoGoes)만 그림. 보여 줄 게 없으면 null.
 * 색: ★ 상대방이 감 = 진회색 채움 · 택배 = 파랑 채움 · 퀵 = 연파랑 · 위탁 = 테두리 · 직송 = 회색. (빨강·주황·보라·남색·초록은 다른 뜻이라 안 씀)
 */
export default function DeliveryBadges({ hints, who, showHead = true, compact = false, className }: Props) {
  if (!hints && !who) return null;
  const direct = !!hints?.direct;
  const askable = !!who?.askable && !direct;
  const consignorGoes = askable && who?.who === 'consignor';
  const oursGoes = askable && who?.who === 'ours';
  const sourceText = who?.from === 'saved' ? '직접 골랐어요' : who?.from === 'star' ? '제목 맨 앞 ★ 로 정해졌어요' : '기본값이에요';

  const head = (hints?.head ?? '').trim();
  const headShown = head.length > HEAD_MAX ? `${head.slice(0, HEAD_MAX)}…` : head;

  const hasBadge = direct || !!hints?.parcel || (!!hints?.consign && !direct) || consignorGoes || oursGoes;
  if (!hasBadge && !(showHead && headShown)) return null;

  return (
    <div className={`dlv${compact ? ' dlv-compact' : ''}${className ? ` ${className}` : ''}`}>
      {hasBadge && (
        <div className="dlv-badges">
          {hints?.parcel === '택배' && (
            <span className="dlv-b dlv-parcel" title="택배로 보내는 건이에요">
              📦 택배
            </span>
          )}
          {hints?.parcel === '퀵' && (
            <span className="dlv-b dlv-quick" title="퀵으로 보내는 건이에요">
              🛵 퀵
            </span>
          )}
          {direct && (
            <span className="dlv-b dlv-direct" title="우리를 안 거치고 매입처에서 고객사로 바로 가는 건이에요">
              직송 · 매입처 {hints?.consignName || '(이름 없음)'}
            </span>
          )}
          {hints?.consign && !direct && (
            <span className="dlv-b dlv-consign" title="위탁 — 상대방(위탁사)이 가져올 수도, 우리가 준비할 수도 있어요">
              🤝 위탁{hints.consignName ? ` · ${hints.consignName}` : ''}
            </span>
          )}
          {consignorGoes && (
            <span className="dlv-b dlv-away-tag" title={`상대방이 가는 건 — ${sourceText}. 준비할 숫자에서 빠져요`}>
              ★ 상대방이 감
            </span>
          )}
          {oursGoes && (
            <span className="dlv-b dlv-ours-tag" title={`우리가 가는 건 — ${sourceText}`}>
              우리가 감
            </span>
          )}
        </div>
      )}
      {showHead && headShown && (
        <div className="dlv-head" title={head}>
          📌 {headShown}
        </div>
      )}
    </div>
  );
}
