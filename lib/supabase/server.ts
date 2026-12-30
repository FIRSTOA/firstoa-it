import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

/**
 * 환경변수가 모두 채워졌는지 확인합니다.
 * 설정 전에도 앱이 죽지 않고 안내 화면을 띄우기 위해 사용합니다.
 */
export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SERVICE_ROLE_KEY);
}

/**
 * service_role 키를 쓰는 서버 전용 클라이언트입니다.
 * RLS 를 우회하므로 서버(Server Component / Server Action)에서만 호출해야 합니다.
 * `import 'server-only'` 덕분에 클라이언트 컴포넌트에서 임포트하면 빌드가 실패합니다.
 */
export function createAdminClient(): SupabaseClient {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    throw new Error(
      'Supabase 환경변수가 없습니다. NEXT_PUBLIC_SUPABASE_URL 과 SUPABASE_SERVICE_ROLE_KEY 를 설정하세요.',
    );
  }
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const ASSETS_TABLE = 'it_assets';
export const DISPATCH_TABLE = 'it_dispatch_log';
export const RECEIVING_TABLE = 'it_receiving_log';
export const SALES_TABLE = 'it_sales_log';
export const CALENDAR_TABLE = 'it_calendar_events';
export const RENTAL_TABLE = 'it_rental_list';
export const ASSET_HISTORY_TABLE = 'asset_history';
export const ASSET_MOVEMENTS_TABLE = 'asset_movements';
export const ASSET_OVERHAUL_TABLE = 'asset_overhaul_records';
export const STOCKTAKE_TABLE = 'it_stocktake_sessions';
export const STAFF_NAMES_TABLE = 'it_staff_names';
export const DELIVERY_CONFIRM_FORM_TABLE = 'it_delivery_confirm_forms';
export const ZONE_STATUS_TABLE = 'it_zone_status';
export const ZONE_LOCATIONS_TABLE = 'it_zone_locations';
export const ZONE_VERIFICATIONS_TABLE = 'it_zone_verifications';
export const LOCATION_FLOOR_MAP_TABLE = 'it_location_floor_map';
export const QUANTITY_CHECKS_TABLE = 'it_quantity_checks';
export const STOCK_CHECK_OVERRIDES_TABLE = 'it_stock_check_overrides';
export const SAFETY_STOCK_TABLE = 'it_safety_stock';
export const ASSET_PURCHASE_INFO_TABLE = 'it_asset_purchase_info';
export const BILLING_LINES_TABLE = 'it_billing_lines';
/** 임대 건별 사람이 정한 자산번호(supabase/rental_asset_assignments_schema.sql) — 청구 "자산번호 확인" */
export const RENTAL_ASSET_ASSIGNMENTS_TABLE = 'it_rental_asset_assignments';
/** 계약 관리(supabase/contracts_schema.sql, 설계 docs/tasks/2026-11-20-contract-management.md) */
export const CONTRACT_CLIENTS_TABLE = 'it_contract_clients';
export const SW_CONTRACTS_TABLE = 'it_sw_contracts';
export const SW_SEATS_TABLE = 'it_sw_seats';
/** 비밀 칸 암호문 — lib/contracts/secrets.ts 한 파일만 읽고 씀 */
export const CONTRACT_SECRETS_TABLE = 'it_contract_secrets';
export const CONTRACT_SECRET_LOG_TABLE = 'it_contract_secret_log';
/** 기록 IP 지문용 서명 값('cookie_secret') — lib/contracts/secrets.ts 만 읽고 씀(옛 비밀번호 해시 'sw_password_hash' 는 2026-12-15 부터 안 씀) */
export const CONTRACT_SETTINGS_TABLE = 'it_contract_settings';
/** PC 유지보수 점검 기록(supabase/pcm_visits_schema.sql — 순서표 70) — lib/contracts/pcmVisits.ts 한 파일만 읽고 씀 */
export const PCM_VISITS_TABLE = 'it_pcm_visits';
/**
 * 영업 확인서 가져오기(supabase/sales_confirms_schema.sql, 설계 docs/tasks/2026-11-26-sales-confirm-import.md)
 * ①② = 영업 원본 — lib/salesConfirms/importer.ts 만 씀. ③④ = IT 값 — 화면 액션만 씀(가져오기 코드는 import 도 안 함, D3).
 */
export const SALES_CONFIRMS_TABLE = 'it_sales_confirms';
export const SALES_CONFIRM_VERSIONS_TABLE = 'it_sales_confirm_versions';
export const SALES_CONFIRM_WORK_TABLE = 'it_sales_confirm_work';
export const SALES_CONFIRM_UNITS_TABLE = 'it_sales_confirm_units';
export const SALES_IMPORT_STATE_TABLE = 'it_sales_import_state';
/** 반출(회수) 보고(supabase/withdrawal_schema.sql, 설계 docs/tasks/2026-11-30-it-withdrawal-report.md) — lib/withdrawal/store.ts·album.ts 만 씀 */
export const WITHDRAWAL_REPORTS_TABLE = 'it_withdrawal_reports';
/** OCR 하루 한도(②단계 — lib/ocr.ts 한 곳만 씀). id 는 DB 가 매김(보내면 428C9) */
export const OCR_USAGE_TABLE = 'it_ocr_usage';
/** 입고 보고 카톡 '! IT 입고'(supabase/receiving_report_schema.sql, 설계 docs/tasks/2026-12-02-receiving-kakao.md) — lib/receivingReport/store.ts·album.ts 만 씀. id 는 서버가 정함(DB 기본값 없음) */
export const RECEIVING_REPORTS_TABLE = 'it_receiving_reports';
/** ITAS(supabase/itas_schema.sql 블록 A, 설계 docs/tasks/2026-12-03-itas.md 「①' 읽기만」) — 접수 사본·상태는 lib/itas/importer.ts 만 씀(has_work 만 work.ts), 처리 기록은 화면만(가져오기 코드는 import 도 안 함 — I6) */
export const ITAS_TICKETS_TABLE = 'it_itas_tickets';
export const ITAS_WORK_TABLE = 'it_itas_work';
export const ITAS_IMPORT_STATE_TABLE = 'it_itas_import_state';
/** ITAS ② CS 로 보내기 결과(블록 A2, 설계 docs/tasks/2026-12-10-itas-window.md M29) — lib/itas/push.ts 만 씀(work.ts 는 ack 읽기만) */
export const ITAS_PUSH_TABLE = 'it_itas_push';
/** ITAS ⑥-a 점검표·이관(블록 B1, 설계 docs/tasks/2026-12-10-itas-stage3.md §8) — 점검표는 lib/itas/checklist.ts 만 읽고 씀 */
export const ITAS_CHECKLISTS_TABLE = 'it_itas_checklists';
export const ITAS_TRANSFERS_TABLE = 'it_itas_transfers';
/** ITAS 🤖 AI 안내 기록(블록 B2, 설계 docs/tasks/2026-12-11-itas-ai-guide-photos.md §6 ①) — lib/itas/ai.ts 만 읽고 씀 */
export const ITAS_AI_RUNS_TABLE = 'it_itas_ai_runs';
/** ITAS 처리 사진 앨범 열쇠(블록 B2 ② — 앨범 id ≠ 접수 id) — lib/itas/photoStore.ts·album.ts 만 */
export const ITAS_ALBUMS_TABLE = 'it_itas_albums';
/** ITAS 처리 보고 카톡(블록 B2 ③) — lib/itas/reportStore.ts 만 씀 */
export const ITAS_REPORTS_TABLE = 'it_itas_reports';
/** ITAS ⏸ 멈춘 이유(블록 B3 · 순서표 41, 설계 docs/tasks/2026-12-11-stalled-reasons.md §4-1 — 우리 DB 에만, CS 로 안 감) — lib/itas/stallStore.ts 만 읽고 씀 */
export const ITAS_STALL_TABLE = 'it_itas_stall';
/** 오버홀 사양 기록 — 앱 DB 가 원본(supabase/overhaul_specs_schema.sql, 설계 docs/tasks/2026-12-10-spec-paste-overhaul.md §A) — lib/overhaulSpec/store.ts 만 읽고 씀 */
export const OVERHAUL_SPECS_TABLE = 'it_overhaul_specs';
/** 오버홀 사양 원문(직원 이름·컴퓨터 이름이 섞일 수 있음) — lib/overhaulSpec/rawStore.ts 만 읽고 씀(브라우저·로그로 안 보냄) */
export const OVERHAUL_SPEC_RAW_TABLE = 'it_overhaul_spec_raw';
/**
 * 창구가 받은 원문(SQL 47 — supabase/overhaul_specs_schema.sql 블록 D, 설계 docs/tasks/2026-12-15-overhaul-collect.md §3)
 * — lib/overhaulSpec/collectStore.ts 만 읽고 씀. raw_text 는 올라온 원문의 **유일한 사본**이라 목록 select·로그·응답에 넣지 말 것.
 */
export const OVERHAUL_INBOX_TABLE = 'it_overhaul_inbox';
/** IT 기기 예약 걸기·풀기 기록·잠금(supabase/stock_reserve_schema.sql, 설계 docs/tasks/2026-12-10-it-stock-reserve.md RS9·RS11) — lib/stockReserve/store.ts 만 읽고 씀 */
export const STOCK_RESERVE_LOG_TABLE = 'it_stock_reserve_log';
/** 지금 걸린 예약 중 앱이 건 것의 표식(자산번호마다 한 줄) — lib/stockReserve/store.ts 만 읽고 씀 */
export const STOCK_RESERVE_MARKS_TABLE = 'it_stock_reserve_marks';
/** 자산번호 바꾼 기록·잠금(SQL 59 — supabase/asset_id_change_schema.sql, 설계 docs/tasks/2026-12-17-asset-id-change.md §4-1) — lib/inventory/assetIdChange.ts 만 읽고 씀 */
export const IT_ASSET_ID_CHANGES_TABLE = 'it_asset_id_changes';
/** 그룹웨어 로그인 기록(SQL 42 — supabase/auth_schema.sql, 설계 docs/tasks/2026-12-11-groupware-login.md §7) — lib/auth/sessionStore.ts 만 읽고 씀 */
export const AUTH_SESSIONS_TABLE = 'it_auth_sessions';
/** 공지·카톡 예약(SQL 43 — supabase/notice_schema.sql, 설계 docs/tasks/2026-12-11-notice-kakao.md §4) — 공지·규칙은 lib/notice/store.ts, 보낸 기록은 lib/notice/sendStore.ts·dispatch.ts */
export const NOTICES_TABLE = 'it_notices';
export const NOTICE_RULES_TABLE = 'it_notice_rules';
export const NOTICE_SENDS_TABLE = 'it_notice_sends';
export const NOTICE_DUTIES_TABLE = 'it_notice_duties'; // 담당 돌아가기(SQL 59 — supabase/notice_duty_schema.sql) — lib/notice/dutyStore.ts 만 읽고 씀
/** AI 구독 결제 — 메일 영수증(SQL 48 — supabase/ai_subscription_schema.sql, 설계 docs/tasks/2026-12-15-ai-subscription-mail.md §5) — lib/aiSubscription/store.ts 만 읽고 씀 */
export const AI_RECEIPTS_TABLE = 'it_ai_receipts';
export const AI_IMPORT_BATCHES_TABLE = 'it_ai_import_batches';
export const AI_FX_TABLE = 'it_ai_fx';
/** AI 구독 결제 — 매일 자동 받기 기록·아는 메일함·남겨 둔 영수증(SQL 53 — supabase/ai_subscription_schema.sql 블록 A, 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §6) — lib/aiSubscription/autoStore.ts 만 읽고 씀(실행 기록의 signals 칸만 outlookStore.ts 도 읽기) */
export const AI_AUTO_RUNS_TABLE = 'it_ai_auto_runs';
export const AI_AUTO_BOXES_TABLE = 'it_ai_auto_boxes';
export const AI_HOLDS_TABLE = 'it_ai_holds';
/** AI 구독 결제 — 하루 한 줄 비용 예상(SQL 54 — 같은 파일 블록 B) — lib/aiSubscription/outlookStore.ts 만 읽고 씀 */
export const AI_OUTLOOKS_TABLE = 'it_ai_outlooks';
/** AI 구독 결제 — 자동 받기 멈춤 카톡 점검 기록, 점검일 하루 한 줄(SQL 74 — 같은 파일 블록 C, 설계 docs/tasks/2026-12-30-ai-auto-stop-kakao.md §4) — lib/aiSubscription/watchStore.ts 만 읽고 씀 */
export const AI_AUTO_WATCH_TABLE = 'it_ai_auto_watch';
/** AI 구독 결제 — 새 결제 카톡 보고, 하루 한 줄(SQL 75 — 같은 파일 블록 D, 설계 docs/tasks/2026-12-30-ai-new-payment-kakao.md N9) — lib/aiSubscription/watchStore.ts 만 읽고 씀 */
export const AI_REPORT_SENDS_TABLE = 'it_ai_report_sends';
/** IT 운영 보고서 — 업체 × 기간 보고서·초안 만들기 기록(SQL 49 — supabase/ops_report_schema.sql 블록 A) — lib/opsReport/store.ts 만 읽고 씀 */
export const OPS_REPORTS_TABLE = 'it_ops_reports';
export const OPS_REPORT_RUNS_TABLE = 'it_ops_report_runs';
/** 보고서 관리 대상 업체 · 상태·전송 기록(더하기만) — SQL 순서표 55 */
export const OPS_COMPANIES_TABLE = 'it_ops_companies';
export const OPS_REPORT_EVENTS_TABLE = 'it_ops_report_events';
/** 고객 환경 파악 — 업체 × 관리영역 점검·장비·사진 목록 + 수정 이력(SQL 52 — supabase/customer_env_schema.sql) — lib/customerEnv/store.ts 만 읽고 씀 */
export const CUSTOMER_ENV_TABLE = 'it_customer_env';
export const CUSTOMER_ENV_HISTORY_TABLE = 'it_customer_env_history';
