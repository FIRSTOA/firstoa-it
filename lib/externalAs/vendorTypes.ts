/**
 * 외부AS이관 — 유지보수업체 한 줄 타입(순수, import 없음 · 화면·서버 공용).
 * 설계 docs/tasks/2026-12-14-external-as-vendors.md §8 B 창구 `external-as-vendors/1` 의 vendors 한 줄 칸 그대로(이름·순서).
 * ①에서는 창구가 아직 없어 순수 함수 시험(vendorRules·gap)에만 씀 — 응답 읽기(vendorParse.ts)는 ②에서.
 *  - 빈 값은 null(창구 약속). 숫자로 올 수 있는 칸(순번·이용건수·금액)도 ②의 응답 읽기가 글로 바꿔 담음(sheetRow 만 숫자).
 *  - createdAt·updatedAt 은 DB 글자 그대로(고치기 before 비교에 그대로 씀 — Date 로 바꾸지 말 것).
 */

export const EXTERNAL_AS_VENDOR_SCHEMA = 'external-as-vendors/1' as const;

export type ExternalAsVendorTeam = 'mfp' | 'it';
export type ExternalAsVendorVia = 'backoffice' | 'it';

export type ExternalAsVendor = {
  id: string;
  /** 처음 누가 더한 업체인지 — 모르는 값은 null */
  team: ExternalAsVendorTeam | null;
  createdVia: ExternalAsVendorVia | null;
  /** 시트에서 옮겨 온 줄이면 시트 줄 번호 */
  sheetRow: number | null;
  /** 순번 */
  no: string | null;
  /** 커버지역(시) 글 그대로 — 실제로는 도·광역시("경남/부산"). 풀기는 region.coverProvinces */
  region: string | null;
  /** 커버지역(군,도) 글 그대로 — 시·군 자유 글(참고만, G6) */
  area: string | null;
  /** 업체명 */
  name: string;
  /** 담당자 */
  contactName: string | null;
  /** 핸드폰 */
  mobile: string | null;
  /** 전화번호 */
  phone: string | null;
  /** 카톡채널 */
  kakao: string | null;
  /** 설문조사 */
  survey: string | null;
  /** 취급브랜드 */
  brands: string | null;
  /** 취급안하는브랜드 */
  noBrands: string | null;
  /** PC유지보수 — 판정은 vendorRules.pcCareOf 한 곳 */
  pcCare: string | null;
  /** 단기렌탈 */
  rental: string | null;
  /** 소모품 */
  supplies: string | null;
  /** 점검(출장비) */
  feeCheck: string | null;
  /** AS(출장비) */
  feeAs: string | null;
  /** 기준출장비 */
  baseFee: string | null;
  /** 비고 */
  note: string | null;
  /** 협력상태(사용가능·신규검증·중단 …) — 판정은 vendorRules.coopStatusOf 한 곳 */
  coopStatus: string | null;
  /** 서비스레벨(평가 — 백오피스 몫, IT 는 보기만) */
  serviceLevel: string | null;
  /** 친절도 */
  kindness: string | null;
  /** 응답속도 */
  responseSpeed: string | null;
  /** 가격경쟁력 */
  priceLevel: string | null;
  /** 종합레벨 */
  totalLevel: string | null;
  /** 업체등록 */
  registered: string | null;
  /** 최종평가/메모 */
  evalMemo: string | null;
  /** 최근거래일자 'YYYY-MM-DD' */
  lastDealDate: string | null;
  /** 최근거래금액 */
  lastDealAmount: string | null;
  /** 올해 이용건수(시트 값) */
  useCount: string | null;
  createdByName: string | null;
  updatedByName: string | null;
  updatedVia: ExternalAsVendorVia | null;
  /** DB 글자 그대로 */
  createdAt: string | null;
  /** DB 글자 그대로 */
  updatedAt: string | null;
};
