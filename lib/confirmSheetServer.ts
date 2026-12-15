import 'server-only';

/**
 * 확인서리스트 구글시트 설정 — 영업 확인서 목록의 '시트와 비교'(lib/salesConfirms/sheetCompare.ts, 읽기만)가 씁니다.
 * 예전 방식 화면(시트에 출고시 기재 칸을 쓰던 것)은 2026-12-15 에 없앴어요 — 이 파일엔 시트에 쓰는 코드가 없습니다.
 */
// 시트 ID 는 환경값만(Vercel GOOGLE_CONFIRM_SHEET_ID) — 공개 저장소라 코드에 적지 않음(2026-12-10). 비면 시트를 읽기 전에 멈춤.
export const CONFIRM_SHEET_ID = (process.env.GOOGLE_CONFIRM_SHEET_ID ?? '').trim();

export function isConfirmSheetConfigured(): boolean {
  return CONFIRM_SHEET_ID !== '';
}
