import type { ReactNode } from 'react';

/** IT 운영 보고서 관리 — 화면 제목 줄(사용자 견본 2026-12-16). Shell 의 제목 줄은 이 화면에서만 숨김(opsReport.css). 읽는 동안에도 같은 제목 */
export default function OpsManageHead({ action }: { action?: ReactNode }) {
  return (
    <header className="opr-mh">
      <div>
        <h1>IT 운영 보고서 관리</h1>
        <p>유지보수 고객 등록 · 월별 보고서 · 전송 현황</p>
      </div>
      {action}
    </header>
  );
}