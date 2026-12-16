/**
 * 구글시트에는 "상태" 컬럼이 따로 없고, "위치" 컬럼 값(예: '임대중', 'J2', '오버홀대기',
 * '판매', '폐기', 사람 이름 등 자유 텍스트)으로부터 상태를 판정합니다.
 *
 * 이 파일은 원본 앱스크립트의 parseLocationStatus_/isMonitorLike_ 를 그대로 이식한 것으로,
 * 서버(lib/inventory/sheets.ts)와 클라이언트(AssetModal의 실시간 미리보기)가 같이 씁니다.
 * server-only 가 아닙니다 — Google API 호출이 없는 순수 문자열 로직이라 브라우저에서도 돌아갑니다.
 */

export function isMonitorLike_(category: string): boolean {
  return category === '모니터' || category === '빔프로젝트';
}

/**
 * 재고로 안 세는 선반 — K(파손·스크래치 자리, 2026-12-09) · I(2026-12-16 사용자 "재고 조사할때 I열은 아예 빼줘 재고에서도 빼주고").
 * **품목을 가리지 않음**(2026-12-16 사용자 결정) — 예전엔 모니터만 빠져서 I·K 에 놓인 노트북·데스크탑은 재고로 셌음.
 * 받는 값은 위치 전체('K1') 또는 앞 글자만('K'·'IT') 둘 다.
 *
 * **선반 글자를 더하거나 뺄 때는 이 함수만 고칠 것** — 정규식 사본을 다른 파일에 만들지 말 것.
 * 부르는 곳: 아래 parseLocationStatus_(재고 판정) · lib/zoneStatus.ts looksLikeShelfLocation(실재고 조사·1차 수량 체크)
 * · lib/withdrawal/stock.ts readZoneLocationNames(반출 위치 제안). lib/withdrawal/stockRules.ts isShelfLikeLocation 의 글자 목록도 같이 볼 것.
 */
export function isNonStockShelf(raw: string | null | undefined): boolean {
  return /^[IK]/i.test(String(raw ?? '').trim());
}

export type LocationStatus = {
  status: string;
  statusRaw?: string;
  locationCode?: string;
};

export function parseLocationStatus_(
  raw: string | null | undefined,
  category: string,
  bigoRaw: string | null | undefined,
): LocationStatus {
  if (!raw) return { status: '미정' };
  const v = String(raw).trim();
  if (v === '임대중') return { status: '임대중' };

  if (isMonitorLike_(category)) {
    // 위치값이 이미 "판매"/"폐기"처럼 확정적인 값이면, 비고의 파손 메모보다 이 값을
    // 우선합니다 — 파손 메모는 "상품화완료로 보여도 되는지" 판단용 보조 정보일 뿐이라,
    // 이미 폐기/판매로 확정된 자산까지 기타로 뭉개면 안 됩니다.
    if (/판매/i.test(v)) {
      return { status: '판매' };
    }
    if (/폐기/i.test(v)) {
      return { status: '폐기' };
    }
    if (bigoRaw && /파손|스크래치|스크레치|기스/.test(String(bigoRaw))) {
      return { status: '기타', statusRaw: v };
    }
    // K 선반 = 파손·스크래치 모니터 자리(사용자 2026-12-09) · I 선반(2026-12-16 사용자) — 재고로 안 셈. 글자 목록은 isNonStockShelf 한 곳
    if (isNonStockShelf(v) || /IT/i.test(v)) {
      return { status: '기타', statusRaw: v };
    }
    // 모니터 재고 선반 = A~F·L + M·N(2026-12-09 사용자 결정 — 반출로 회수한 모니터를 두는 M·N 선반이 '기타'로 빠지던 것.
    // 원본 앱스크립트는 A~F·I·L 만. I 는 2026-12-16 사용자 결정으로 뺌 — 위 isNonStockShelf 가 먼저 걸러 냄).
    // 선반 꼴 정규식을 다른 파일에 따로 만들지 말 것 — 이 함수를 부를 것.
    if (/^[A-FLMN]\d+$/i.test(v)) {
      return { status: '상품화완료', locationCode: v.toUpperCase() };
    }
    if (/수리/i.test(v)) {
      return { status: '수리중' };
    }
    if (/오버홀|PM/i.test(v)) {
      return { status: '상품화준비중' };
    }
    return { status: '기타', statusRaw: v };
  }

  if (/판매/i.test(v)) {
    return { status: '판매' };
  }
  if (/폐기/i.test(v)) {
    return { status: '폐기' };
  }
  // I·K 선반은 품목을 가리지 않고 재고로 안 셈(2026-12-16 사용자) — 예전엔 모니터만 빠져서 여기 놓인 노트북·데스크탑이 재고로 셌음.
  // 선반 코드 꼴('I1'·'K2')일 때만 — 'K1 수리중' 같은 글은 아래 '수리중' 판정 그대로.
  if (isNonStockShelf(v) && /^[A-Za-z]\d+$/.test(v)) {
    return { status: '기타', statusRaw: v };
  }
  if (/^[A-Za-z]\d+$/.test(v)) {
    return { status: '상품화완료', locationCode: v.toUpperCase() };
  }
  if (/수리/i.test(v)) {
    return { status: '수리중' };
  }
  if (/오버홀|PM/i.test(v)) {
    return { status: '상품화준비중' };
  }
  return { status: '기타', statusRaw: v };
}

/** 비고 첫 세그먼트가 "새기기"인지 (원본 checkIsNewDevice_ 이식) */
export function deriveIsNew(remark: string | null | undefined): boolean {
  if (!remark) return false;
  const first = String(remark).split('/')[0]?.trim();
  return first === '새기기';
}

/** 비고에 "/*"가 포함되면 악성(불량) 표시 (원본 checkIsMalignant_ 이식) */
export function deriveMalicious(remark: string | null | undefined): boolean {
  if (!remark) return false;
  return String(remark).includes('/*');
}
