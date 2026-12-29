'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import InstallAppButton from '@/components/InstallAppButton';
import SidebarProfile from '@/components/auth/SidebarProfile';
import WhoAmI from '@/components/auth/WhoAmI';
import MobileTableCards from '@/components/MobileTableCards';
import DutyPopup from '@/components/notice/DutyPopup';
import { WORKLOG_EXTERNAL, WORKLOG_LINKS } from '@/lib/worklog/links';
import './sidebarMenu.css';

const SIDEBAR_SECTIONS = [
  {
    label: '재고관리',
    items: [
      { label: 'IT 재고 리스트', href: '/' },
      { label: '입고', href: '/receiving' },
      { label: '출고', href: '/dispatch' },
      // 일하는 순서: 확인서(기기 적기·출력) → 출고 준비 리스트(준비·완료 보고) — 2026-11-27 사용자 요청
      { label: '확인서/출고및반출준비', href: '/confirm-form' },
      { label: '출고 준비 리스트', href: '/shipment-prep' },
      { label: '반출 보고', href: '/withdrawal' },
      { label: '오버홀 사양', href: '/overhaul' },
      { label: '판매리스트', href: '/sales' },
      { label: '자산기번 발번', href: '/asset-no' },
      { label: '자산 이력', href: '/asset-history' },
      { label: '실재고 조사', href: '/stocktake' },
      { label: '재고 현황판', href: '/inventory-status' },
      { label: 'PC 세대·교체 검토', href: '/pc-lifecycle' },
      { label: '소모품 가격표', href: '/consumables' },
      { label: '품목항목', href: '/model-catalog' },
      { label: '재고 DB 옮기기', href: '/inventory-migration' },
    ],
  },
  {
    label: 'ITAS',
    items: [
      { label: 'ITAS 접수·처리', href: '/itas' },
      // 2026-12-16 사용자 요청 — ITAS 접수·처리 바로 아래(업체별 월간·연간 보고서, CLAUDE.md "IT 운영 보고서")
      { label: 'IT 운영 보고서', href: '/ops-report' },
      // 2026-12-23 사용자 요청 — 접수자·IT 처리자별 통계(오늘·이번 주·이번 달). 위 메뉴 탭은 더하지 않음(1280px 자리 없음)
      // 2026-12-29 사용자 "원격 IT 통계라고 이름바꿔주고" — 주소 /itas-stats 와 설명서 key 는 그대로(링크가 깨짐)
      { label: '원격 IT 통계', href: '/itas-stats' },
      { label: '외부AS이관', href: '/external-as' },
    ],
  },
  {
    // 2026-12-16 사용자 요청 — 이번엔 고객 환경 파악 하나만(역피라미드 분석·상품 가격표·제안관리는 만들지 않음). 위 메뉴 탭은 더하지 않음
    label: '매출증대',
    items: [{ label: '고객 환경 파악', href: '/customer-env' }],
  },
  {
    // 2026-12-15: 스위치(lib/worklog/config.ts WORKLOG_EMBED_ENABLED) 꺼짐 = works 업무일지 새 창(①),
    // 켜짐 = 우리 화면 /worklog?p=… 안에 그룹웨어 화면(②) — lib/worklog/links.ts, 설계 docs/tasks/2026-12-15-it-worklog-embed.md
    label: '업무일지',
    items: WORKLOG_LINKS.map((l) => ({ label: l.label, href: l.href, external: WORKLOG_EXTERNAL })),
  },
  {
    label: '공지',
    items: [{ label: '공지·카톡 예약', href: '/notice' }],
  },
  {
    label: '임대·청구',
    items: [
      { label: '임대리스트', href: '/rentals' },
      { label: '청구리스트', href: '/billing' },
    ],
  },
  {
    label: '계약관리',
    items: [
      { label: '소프트웨어 계약', href: '/contracts?tab=sw' },
      { label: 'PC 유지보수', href: '/contracts?tab=pcm' },
      { label: 'AI 구독 결제', href: '/ai-subscription' },
    ],
  },
] as const;

type SidebarItem = (typeof SIDEBAR_SECTIONS)[number]['items'][number];

/** 위 메뉴 — 재고관리·임대·청구·계약관리는 왼쪽 메뉴 묶음과 같은 이름(그 묶음의 첫 화면으로 감) */
const TOP_TABS = [
  { label: '홈', href: '/home' },
  { label: '통합 캘린더', href: '/calendar' },
  { label: 'ITAS', href: '/itas' },
  { label: '공지', href: '/notice' },
  { label: '재고관리', href: '/' },
  { label: '임대·청구', href: '/rentals' },
  { label: '계약관리', href: '/contracts?tab=sw' },
  { label: '사용설명서', href: '/manual' },
] as const;

/** 위 메뉴에 없는 묶음(매출증대)은 왼쪽 메뉴 묶음 이름만 강조 */
type TopTabLabel = (typeof TOP_TABS)[number]['label'] | '매출증대';

/** 주소로 위 메뉴 고르기 — 목록에 없는 화면은 전부 재고관리 */
function tabForPath(pathname: string | null): TopTabLabel {
  const p = pathname ?? '/';
  if (p.startsWith('/home') || p.startsWith('/worklog')) return '홈'; // 업무일지(②)는 위 메뉴에 없음 — 홈 쪽으로
  if (p.startsWith('/calendar')) return '통합 캘린더';
  if (p.startsWith('/itas') || p.startsWith('/ops-report') || p.startsWith('/external-as')) return 'ITAS';
  if (p.startsWith('/customer-env')) return '매출증대';
  if (p.startsWith('/notice')) return '공지';
  if (p.startsWith('/rentals') || p.startsWith('/billing')) return '임대·청구';
  if (p.startsWith('/contracts') || p.startsWith('/ai-subscription')) return '계약관리';
  if (p.startsWith('/manual')) return '사용설명서';
  if (p.startsWith('/inventory-migration') || p.startsWith('/model-catalog')) return '재고관리';
  if (p.startsWith('/asset-no')) return '재고관리';
  return '재고관리';
}

/** 왼쪽 메뉴 묶음을 펴고 접은 것 — 기기마다(2026-12-17 사용자 "접기 펴기"). 값 = { 묶음 이름: 펴짐 } */
const SIDEBAR_OPEN_KEY = 'it_sidebar_open';

function readSidebarOpen(): Record<string, boolean> {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(SIDEBAR_OPEN_KEY) ?? '{}');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const names = new Set<string>(SIDEBAR_SECTIONS.map((x) => x.label));
    return Object.fromEntries(Object.entries(v).filter(([k, b]) => names.has(k) && typeof b === 'boolean')) as Record<string, boolean>;
  } catch {
    return {};
  }
}

function saveSidebarOpen(v: Record<string, boolean>) {
  try {
    window.localStorage.setItem(SIDEBAR_OPEN_KEY, JSON.stringify(v));
  } catch {
    // 저장 못 해도(사생활 보호 창 등) 이 화면에서는 그대로 펴고 접힘
  }
}

/** 지금 화면이 든 왼쪽 묶음 — 메뉴 이름으로 먼저(업무일지처럼 위 메뉴와 다른 묶음), 없으면 위 메뉴와 같은 이름의 묶음 */
function currentSectionOf(activeMenu: string, activeTab: string): string | null {
  for (const sec of SIDEBAR_SECTIONS) if (sec.items.some((i) => i.label === activeMenu)) return sec.label;
  return SIDEBAR_SECTIONS.some((sec) => sec.label === activeTab) ? activeTab : null;
}

type Props = {
  children: ReactNode;
  activeMenu: SidebarItem['label'] | '통합 캘린더' | '홈' | '사용설명서';
  title: string;
  note?: string;
};

/** ERP 공통 껍데기 — 왼쪽 사이드바 + 상단 네비 + 브레드크럼. 여러 페이지가 공유합니다. */
export default function Shell({ children, activeMenu, title, note }: Props) {
  const pathname = usePathname();
  const activeTab = tabForPath(pathname);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // 왼쪽 메뉴 묶음 접기·펴기 — 지금 화면의 묶음(forced)은 저절로 펴짐, 그 밖은 기기에 기억한 값(choices, 처음엔 접힘).
  // 처음 그림은 서버와 같게 기억 없이 → 붙은 뒤 읽음(화면 안 이동은 그리기 전에 맞춰 깜빡임 없음)
  const currentSection = currentSectionOf(activeMenu, activeTab);
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const [forced, setForced] = useState<string | null>(currentSection);
  useLayoutEffect(() => {
    setChoices(readSidebarOpen());
  }, []);
  useEffect(() => {
    setForced(currentSection);
  }, [currentSection]);
  const sectionOpen = (label: string) => label === forced || choices[label] === true;
  function toggleSection(label: string) {
    const next = !sectionOpen(label);
    if (label === forced) setForced(null);
    setChoices((c) => {
      const n = { ...c, [label]: next };
      saveSidebarOpen(n);
      return n;
    });
  }
  function setAllSections(open: boolean) {
    setForced(null);
    const n = Object.fromEntries(SIDEBAR_SECTIONS.map((sec) => [sec.label, open])) as Record<string, boolean>;
    saveSidebarOpen(n);
    setChoices(n);
  }
  // 메뉴를 누른 뒤 다음 화면이 뜰 때까지(서버에서 화면을 만드느라 몇 초 걸림) 진행 막대 + 누른 메뉴 빙글 표시.
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  // 새 화면이 그려지면 끔. 같은 화면에서 주소 뒤쪽만 바뀌는 이동(계약관리 ?tab=sw ↔ ?tab=pcm)은 Next가 Shell 을
  // 새로 만들지 않고 pathname 도 그대로라, 그릴 때마다 실제 주소(경로+?뒤)를 지난번과 비교해 바뀌었으면 끔.
  // (Next 가 주소창을 그리기 직후 useInsertionEffect 로 바꾸므로 여기 useEffect 에선 이미 새 주소)
  const lastUrlRef = useRef('');
  useEffect(() => {
    const url = `${window.location.pathname}${window.location.search}`;
    if (url === lastUrlRef.current) return;
    lastUrlRef.current = url;
    setPendingHref(null);
  });

  // 핸드폰에선 위 메뉴 6개가 옆으로 넘침 → 지금 메뉴가 보이게 그 자리로 밀어 둠
  useEffect(() => {
    const el = document.querySelector<HTMLElement>('.topnav-tab.active');
    el?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [activeTab]);

  function startNav(e: MouseEvent<HTMLAnchorElement>, href: string) {
    // 새 탭으로 여는 클릭(Ctrl/⌘/Shift)이나 지금 보고 있는 화면이면 표시하지 않음
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (href === `${window.location.pathname}${window.location.search}`) return;
    setPendingHref(href);
  }

  return (
    <div className={`shell${pendingHref ? ' navigating' : ''}`}>
      <MobileTableCards />
      <DutyPopup />
      {pendingHref && <div className="nav-progress" aria-hidden />}
      {sidebarOpen && <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar${sidebarOpen ? ' open' : ''}`}>
        <div className="sidebar-collapse" title="닫기" onClick={() => setSidebarOpen(false)}>
          ⟨⟨
        </div>
        <SidebarProfile />
        <div className="sidebar-fav">⭐ 즐겨찾기</div>
        <div className="sidebar-fav-hint">
          메뉴 옆 ☆ 아이콘으로
          <br />
          자주 쓰는 메뉴를 추가하세요
        </div>
        <div className="sb-all">
          <button type="button" onClick={() => setAllSections(true)}>
            모두 펴기
          </button>
          <button type="button" onClick={() => setAllSections(false)}>
            모두 접기
          </button>
        </div>
        {SIDEBAR_SECTIONS.map((section, si) => {
          const open = sectionOpen(section.label);
          const isCurrent = section.label === currentSection;
          return (
          <div
            key={section.label}
            className={['sidebar-section', isCurrent && 'current', !open && 'sb-closed'].filter(Boolean).join(' ')}
          >
            <button
              type="button"
              className="sidebar-section-label sb-toggle"
              aria-expanded={open}
              aria-controls={`sb-sec-${si}`}
              title={open ? `${section.label} 접기` : `${section.label} 펴기`}
              onClick={() => toggleSection(section.label)}
            >
              <span>{section.label}</span>
              {!open && <span className="sb-count">{section.items.length}</span>}
              <span className="sb-chev" aria-hidden>
                {open ? '▾' : '▸'}
              </span>
            </button>
            {open && (
            <ul className="sidebar-menu" id={`sb-sec-${si}`}>
              {section.items.map((item) => {
                const { label, href } = item;
                // 다른 앱 화면(새 창) — 진행 표시·Link 없이 보통 링크로
                if ('external' in item && item.external) {
                  return (
                    <li key={label}>
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`${label} — ERP(works) 새 창`}
                        onClick={() => setSidebarOpen(false)}
                        style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'inherit', textDecoration: 'none', width: '100%' }}
                      >
                        <span className="dot" />
                        {label}
                        <span className="sidebar-ext-mark" aria-label="새 창">
                          ↗
                        </span>
                      </a>
                    </li>
                  );
                }
                const pending = pendingHref === href;
                return (
                  <li
                    key={label}
                    className={[label === activeMenu && 'active', pending && 'pending'].filter(Boolean).join(' ') || undefined}
                  >
                    <Link
                      href={href}
                      onClick={(e) => startNav(e, href)}
                      style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'inherit', textDecoration: 'none', width: '100%' }}
                    >
                      {pending ? <span className="nav-spinner" aria-label="불러오는 중" /> : <span className="dot" />}
                      {label}
                    </Link>
                  </li>
                );
              })}
            </ul>
            )}
          </div>
          );
        })}
        <InstallAppButton />
      </aside>

      <div className="shell-main">
        <header className="topnav">
          <div className="topnav-left">
            <button
              type="button"
              className="hamburger-btn"
              aria-label="메뉴 열기"
              onClick={() => setSidebarOpen(true)}
            >
              ☰
            </button>
            <div className="company-block">
              <div className="company-mark">🐰</div>
              <div className="company-text">
                <div className="name">(주)퍼스트전산</div>
                <div className="sub">FIRSTOA ERP</div>
              </div>
            </div>
            <nav className="topnav-tabs">
              {TOP_TABS.map(({ label, href }) => (
                <Link
                  key={label}
                  href={href}
                  onClick={(e) => startNav(e, href)}
                  className={`topnav-tab${label === activeTab ? ' active' : ''}`}
                  style={{ textDecoration: 'none' }}
                >
                  {label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="topnav-right">
            <a
              className="hr-pill"
              href="https://firstoa-hr.fly.dev/login"
              target="_blank"
              rel="noopener noreferrer"
              title="인사관리시스템(새 창)"
              aria-label="인사관리시스템(새 창)"
              style={{ textDecoration: 'none' }}
            >
              👥 <span>인사관리시스템 ↗</span>
            </a>
            <WhoAmI />
          </div>
        </header>

        <div className="breadcrumb-bar">
          <h1>{title}</h1>
          <div className="team-pills">
            <div className="team-pill active">IT팀</div>
          </div>
          {note && <div className="breadcrumb-note">{note}</div>}
        </div>

        <div className="content-scroll">{children}</div>
      </div>
    </div>
  );
}
