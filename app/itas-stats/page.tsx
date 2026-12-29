/**
 * ITAS 통계 (/itas-stats) — 설계 docs/tasks/2026-12-23-itas-stats.md.
 * 주소를 /itas/stats 로 하지 않은 까닭 = /itas/[id] 를 가리지 않게(§9).
 * 위 메뉴 고르기(Shell tabForPath)는 p.startsWith('/itas') 라 이 주소도 'ITAS' 로 잡힘 — 고칠 것 없음.
 *
 * 값은 전부 화면이 액션으로 읽음(열 때 1번 + 🔄) — 이 page 에서 DB·시트를 읽지 않음.
 * 로그인 붙일 때 같이 막을 곳: 이 화면 · app/itas-stats/actions.ts(업체명·접수자·처리자 이름이 나감).
 */
import Shell from '@/components/Shell';
import ItasStatsClient from './ItasStatsClient';

export const dynamic = 'force-dynamic';
/**
 * 우리 DB 12개월 읽기 + FIRSTOA CS 통계 창구(10초)가 한 요청 안에서 나란히 돎 —
 * 기본 한도로는 플랫폼이 함수를 끊어 **"그 표만 우리 DB 로 되돌림"이 아예 작동하지 않음**(화면 전체가 오류로 덮임).
 */
export const maxDuration = 60;

export default function Page() {
  return (
    <Shell activeMenu="원격 IT 통계" title="📊 원격 IT 통계">
      <ItasStatsClient />
    </Shell>
  );
}
