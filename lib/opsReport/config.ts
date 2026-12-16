/**
 * IT 운영 보고서 스위치 — 순수 상수 파일(import 없음).
 *
 * OPS_REPORT_AUTO_ENABLED: 매월 1일 09:00(한국) 전월 초안 자동 만들기(GET /api/cron/ops-report-draft)가 **실제로 만들지**.
 *   false = 깨워도 기록 표에 'switch_off' 한 줄만 남기고 아무것도 안 만듦.
 *   **2026-12-16 false 로 배포**(사용자 "예약 기능은 코드를 준비하더라도 실제 운영 스케줄을 바로 활성화하지 마세요").
 *   켜는 순서 = SQL 순서표 49(표) → 50(pg_cron 일 — Vault 값은 공지 예약 것을 같이 씀) → 사용자 승인 뒤 이 줄 true 커밋.
 *   사람이 누르는 `보고서 초안 생성` 단추는 이 스위치와 상관없이 됨.
 */
export const OPS_REPORT_AUTO_ENABLED = false;

/** 한 번에 만드는 업체 상한(초안 만들기 한 번 — 넘으면 앞에서부터, 나머지는 다음에) */
export const OPS_GENERATE_MAX_COMPANIES = 400;
