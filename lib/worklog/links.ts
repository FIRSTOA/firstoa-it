import { worksGroupwareUrl } from '@/lib/works/appUrl';

/**
 * IT 업무일지 — ①단계(2026-12-15): 왼쪽 메뉴·홈 단추를 누르면 works ERP 의 「업무일지 · IT」 화면이 **새 창**으로 열림.
 * 글은 그룹웨어 한 곳에 저장(works 에서 쓰는 것과 같은 글 — 우리 앱은 읽지도 저장하지도 않음).
 * ②단계(우리 화면 안에 띄우기)는 그룹웨어 쪽 IT용 /gw 배포가 생긴 뒤 — 설계 docs/tasks/2026-12-15-it-worklog-embed.md.
 *
 * 그룹웨어 안쪽 주소 = works `nav-tree.ts` 「업무일지 · IT」 묶음과 같음(2026-12-15 확인).
 * 다른 부서 직원이 it 주소로 들어가면 그룹웨어가 자기 부서 양식으로 넘김.
 */
export const WORKLOG_LINKS = [
  { label: '아침 브리핑', href: worksGroupwareUrl('/worklog/f/it/morning') },
  { label: '퇴근일지', href: worksGroupwareUrl('/worklog/f/it/log') },
  { label: '일지 조회', href: worksGroupwareUrl('/worklog/history') },
  { label: '내 통계', href: worksGroupwareUrl('/worklog/stats') },
] as const;

/** 홈 [업무일지 쓰기] — 옛 주소 /worklog 는 그룹웨어가 알아서 고름(오후 2시 전 + 오늘 브리핑 안 씀 → 아침 브리핑, 아니면 퇴근일지) */
export const WORKLOG_WRITE_HREF = worksGroupwareUrl('/worklog');
