/**
 * 제목 비교용 — 담당자 태그·시간 문구 등 앞부분을 떼고 "IT/…"부터, 공백·★ 제거.
 * (app/calendar/duplicateActions.ts 가 씀. 예전 확인서리스트 시트 기재 코드는 2026-12-15 에 없앴어요.)
 */
export function titleBody(title: string): string {
  const m = title.match(/(^|[^A-Za-z])(IT\/.*)$/);
  return (m ? m[2] : title).replace(/[\s★☆]/g, '').toLowerCase();
}
