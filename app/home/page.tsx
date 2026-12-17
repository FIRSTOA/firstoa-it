import Link from 'next/link';
import { after } from 'next/server';
import { Suspense } from 'react';
import Shell from '@/components/Shell';
import AgentTeamCard from '@/components/home/AgentTeamCard';
import FeedbackBoard from '@/components/home/FeedbackBoard';
import DutyHomeBar from '@/components/notice/DutyHomeBar';
import { buildTeamWork } from '@/lib/agentWork';
import { WORKLOG_EXTERNAL, WORKLOG_WRITE_HREF } from '@/lib/worklog/links';
import {
  ContractsCardAsync,
  InventoryCardAsync,
  ReleaseNotes,
  SystemStatusAsync,
  SystemStatusLoading,
  UpcomingShipments,
  WorkCardLoading,
  WorkCardView,
} from '@/components/home/HomeSections';
import { listFeedback } from './feedbackActions';
import {
  kstToday,
  loadAiSubscriptionCard,
  loadBillingCard,
  loadItasCard,
  loadItasImportState,
  loadNoticeCard,
  loadPrepOverview,
  loadReceivingCard,
  loadSalesConfirmCard,
  loadSalesImportState,
  loadStocktakeCard,
  todayHeading,
} from '@/lib/homeDashboard';
import { readSyncState } from '@/lib/inventory/assetStore';
import { INVENTORY_IMPORT_AUTO_GAP_MS, INVENTORY_IMPORT_ENABLED } from '@/lib/inventory/config';
import { runInventoryImport } from '@/lib/inventory/importFromSheets';
import { runItasImport } from '@/lib/itas/importer';
import { runSalesConfirmImport } from '@/lib/salesConfirms/importer';

// 매번 최신 — 숫자는 각 메뉴 원본에서 바로 읽음(보관 안 함)
export const dynamic = 'force-dynamic';

/**
 * 홈 대시보드 — 오늘 할 일과 각 메뉴 상태를 한눈에(참고: 점검AS inspection-finder 홈 구성).
 * Supabase 카드(출고 준비·입고·실재고·청구)는 동시에 읽어 바로, 구글시트 카드(확인서·IT 재고)와
 * 운영·시스템(응답 시간 측정)은 Suspense 로 틀 먼저 띄우고 도착하면 채움.
 */
export default async function HomePage() {
  const today = kstToday();
  const head = todayHeading(today);
  const [prep, receiving, stocktake, billing, salesConfirm, importState, itas, itasState, feedback, notice, aiSub] = await Promise.all([
    loadPrepOverview(today),
    loadReceivingCard(today),
    loadStocktakeCard(today),
    loadBillingCard(today),
    loadSalesConfirmCard(today),
    loadSalesImportState(),
    loadItasCard(),
    loadItasImportState(),
    listFeedback(),
    loadNoticeCard(),
    loadAiSubscriptionCard(today),
  ]);

  // 영업 확인서 가져오기: 마지막 성공이 10분 넘었으면 응답 뒤에 한 번(키·상태 표가 없으면 안 함). 실패는 이유만 서버 로그에.
  const lastOk = importState?.lastSuccessAt ? new Date(importState.lastSuccessAt).getTime() : 0;
  if (process.env.SALES_EXPORT_KEY && importState && Date.now() - lastOk > 10 * 60_000) {
    after(async () => {
      try {
        const r = await runSalesConfirmImport({ trigger: 'home' });
        if (!r.ok) console.warn('[sales-confirms] 홈 가져오기 실패', r.errorCode ?? 'unknown');
      } catch (err) {
        console.warn('[sales-confirms] 홈 가져오기 오류', err instanceof Error ? err.name : 'unknown');
      }
    });
  }
  // ITAS 받기(CS 앱·IT AS접수 시트 읽기만): 마지막 성공이 10분 넘었으면 응답 뒤에 한 번(상태 표가 없으면 안 함). 실패는 이유만 서버 로그에.
  const itasLastOk = itasState?.app?.lastSuccessAt ? new Date(itasState.app.lastSuccessAt).getTime() : 0;
  if (itasState && Date.now() - itasLastOk > 10 * 60_000) {
    after(async () => {
      try {
        const r = await runItasImport({ trigger: 'home' });
        if (!r.ok) console.warn('[itas] 홈 받기 실패', r.code);
      } catch (err) {
        console.warn('[itas] 홈 받기 오류', err instanceof Error ? err.name : 'unknown');
      }
    });
  }
  // IT 재고 시트 → 앱 DB 담기: 마지막 성공이 10분 넘었으면 응답 뒤에 한 번(겹침은 담기 차지가 막음). 홈 응답은 안 기다림.
  if (INVENTORY_IMPORT_ENABLED) {
    after(async () => {
      try {
        const st = await readSyncState();
        const okAt = st?.last_success_at ? new Date(st.last_success_at).getTime() : 0;
        if (Date.now() - okAt <= INVENTORY_IMPORT_AUTO_GAP_MS) return;
        const r = await runInventoryImport({ trigger: 'auto' });
        if (!r.ok && r.code !== 'skipped') console.warn('[inventory-import] 홈 담기 실패', r.code);
      } catch (err) {
        console.warn('[inventory-import] 홈 담기 오류', err instanceof Error ? err.name : 'unknown');
      }
    });
  }
  const fast = [prep.card, salesConfirm, itas, receiving, stocktake, billing, aiSub, notice];
  const todo = fast.filter((c) => c.alert && (c.tone === 'bad' || c.tone === 'warn'));
  const failed = fast.filter((c) => c.error).length;

  return (
    <Shell activeMenu="홈" title="🏠 홈" note="오늘 할 일과 메뉴별 상태를 한눈에">
      <div className="home">
        {/* 먼지 없애는 날 띠 — 그날만(담당이 없으면 아무것도 안 그림) */}
        <DutyHomeBar />
        <header className="home-hero">
          <div>
            <div className="home-date">{head.title}</div>
            <div className="home-date-sub">{head.sub}</div>
          </div>
          <div className="wd-home-side">
            {/* 현장 핸드폰은 홈 화면 앱으로 켜면 /home 부터 — 반출 보고를 바로 쓰게(설계 W29) */}
            <Link href="/withdrawal/new" prefetch={false} className="btn btn-primary wd-home-btn">
              📥 반출 보고 쓰기
            </Link>
            {/* 업무일지(lib/worklog/links.ts — 그룹웨어가 아침 브리핑/퇴근일지를 시각으로 고름): 스위치 꺼짐 = works 새 창, 켜짐 = 우리 화면 */}
            {WORKLOG_EXTERNAL ? (
              <a
                href={WORKLOG_WRITE_HREF}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-ghost wd-home-btn"
                title="ERP(works) 업무일지 — 새 창"
              >
                📝 업무일지 쓰기 ↗
              </a>
            ) : (
              <Link href={WORKLOG_WRITE_HREF} prefetch={false} className="btn btn-ghost wd-home-btn">
                📝 업무일지 쓰기
              </Link>
            )}
            <div className="home-todo">
              {failed > 0 && <span className="home-chip state-waiting">일부 숫자를 못 읽었어요({failed}곳)</span>}
              {todo.length === 0 ? (
                failed === 0 && <span className="home-chip state-done">✓ 지금 급한 일 없음</span>
              ) : (
                todo.map((c) => (
                  <Link key={c.key} href={c.href} className={`home-chip state-${c.tone === 'bad' ? 'bad' : 'waiting'}`}>
                    {c.icon} {c.alert}
                  </Link>
                ))
              )}
            </div>
          </div>
        </header>

        <div className="home-cards">
          <WorkCardView card={prep.card} />
          <WorkCardView card={salesConfirm} />
          <WorkCardView card={itas} />
          <WorkCardView card={receiving} />
          <Suspense fallback={<WorkCardLoading title="IT 재고" icon="🖥️" />}>
            <InventoryCardAsync />
          </Suspense>
          <WorkCardView card={stocktake} />
          <WorkCardView card={billing} />
          <Suspense fallback={<WorkCardLoading title="계약" icon="📑" />}>
            <ContractsCardAsync />
          </Suspense>
          <WorkCardView card={aiSub} />
          <WorkCardView card={notice} />
        </div>

        <div className="home-grid2">
          <UpcomingShipments prep={prep} />
          <Suspense fallback={<SystemStatusLoading />}>
            <SystemStatusAsync />
          </Suspense>
        </div>

        <AgentTeamCard work={buildTeamWork(today)} />
        <ReleaseNotes />
        <FeedbackBoard initial={feedback} />
      </div>
    </Shell>
  );
}
