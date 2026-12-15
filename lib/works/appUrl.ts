/**
 * works ERP(firstoa-works) **화면** 주소 — 저장소에서 이 주소를 적는 곳은 여기 한 곳.
 * (works **DB** 읽기는 lib/works/client.ts 의 환경값 — 이 파일과 무관)
 *
 * import 없는 순수 상수 파일 — 서버(임대리스트 '열기 ↗')와 화면(왼쪽 메뉴 업무일지)이 같이 import 함.
 * 주소가 바뀌면 이 줄만 고침. 새 화면에서 works 주소를 따로 적지 말 것.
 */
export const WORKS_APP_ORIGIN = 'https://firstoa-works.vercel.app';

/**
 * works 안 그룹웨어 화면 주소 — works 는 `/groupware?p=<그룹웨어 안쪽 주소>` 로 그룹웨어(/gw)를 띄움
 * (works `nav-tree.ts screenUrl` 과 같은 모양). innerPath 는 `/worklog…` 처럼 `/` 로 시작하는 안쪽 주소.
 */
export function worksGroupwareUrl(innerPath: string): string {
  return `${WORKS_APP_ORIGIN}/groupware?p=${encodeURIComponent(innerPath)}`;
}
