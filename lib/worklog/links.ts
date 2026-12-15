import { worksGroupwareUrl } from '@/lib/works/appUrl';
import { WORKLOG_EMBED_ENABLED } from './config';
import { worklogPageHref } from './rules';

/**
 * IT 업무일지 메뉴 — 왼쪽 메뉴 '업무일지' 묶음 · 홈 맨 위 [업무일지 쓰기].
 * 글은 그룹웨어 한 곳에 저장(works 에서 쓰는 것과 같은 글 — 우리 앱은 읽지도 저장하지도 않음).
 *  - 스위치 꺼짐(①, 2026-12-15): works ERP 「업무일지 · IT」를 **새 창**으로.
 *  - 스위치 켜짐(②): 우리 화면 /worklog?p=… 안에 그룹웨어 화면(iframe) — 설계 docs/tasks/2026-12-15-it-worklog-embed.md.
 *
 * 그룹웨어 안쪽 주소 = works `nav-tree.ts` 「업무일지 · IT」 묶음과 같음(2026-12-15 확인).
 * 다른 부서 직원이 it 주소로 들어가면 그룹웨어가 자기 부서 양식으로 넘김.
 */
const PAGES = [
  { label: '아침 브리핑', path: '/worklog/f/it/morning' },
  { label: '퇴근일지', path: '/worklog/f/it/log' },
  { label: '일지 조회', path: '/worklog/history' },
  { label: '내 통계', path: '/worklog/stats' },
] as const;

/** 메뉴 항목이 새 창(다른 앱)인지 — 스위치 꺼짐이면 true */
export const WORKLOG_EXTERNAL = !WORKLOG_EMBED_ENABLED;

function hrefOf(path: string): string {
  return WORKLOG_EMBED_ENABLED ? worklogPageHref(path) : worksGroupwareUrl(path);
}

export const WORKLOG_LINKS = PAGES.map((p) => ({ label: p.label, path: p.path, href: hrefOf(p.path) }));

/** 홈 [업무일지 쓰기] — 옛 주소 /worklog 는 그룹웨어가 알아서 고름(오후 2시 전 + 오늘 브리핑 안 씀 → 아침 브리핑, 아니면 퇴근일지) */
export const WORKLOG_WRITE_HREF = hrefOf('/worklog');
