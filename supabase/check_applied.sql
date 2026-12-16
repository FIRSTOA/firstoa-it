-- ==================================================================
-- SQL 실행 여부 점검 (읽기만) — 2026-12-10
--
-- 목적(쉬운 말): supabase/README.md "SQL 실행 순서표"의 번호마다, 그 SQL 을 이미 실행했는지
--   ✅ 됨 / ❌ 아직 / △ 일부만 으로 한 줄씩 보여 줍니다. 번호는 순서표 번호와 같습니다.
--
-- 실행할 곳: **IT 웹앱 Supabase(서울)** 의 SQL Editor — CS 앱·메신저(카톡)·영업웹 쪽 Supabase 가 아닙니다.
-- 실행 방법: 이 파일 전체를 New query 에 붙여넣고 Run. 몇 번을 돌려도 됩니다.
--
-- 이 파일은 **아무것도 바꾸지 않습니다**: SELECT 한 문장뿐(만들기·지우기·고치기·넣기 없음, DO 블록 없음).
--   표 안의 데이터(줄)는 한 줄도 읽지 않습니다(건수도 안 셈) — DB 의 "목록"(어떤 표·칸·색인·제약·트리거가 있나)만 봅니다.
--   결과에 나오는 글자는 이 파일에 적힌 표·칸·색인 이름뿐이라 고객 정보·비밀 값이 나올 수 없습니다.
--   표가 아직 없어도 오류 없이 "❌ 아직" 으로 나옵니다(이름을 글자로만 찾음).
--
-- 결과 칸: 번호 · 파일·블록 · 결과 · 빠진 것(없는 표·칸·색인·제약·트리거 이름)
--   ✅ 됨       — 그 번호가 만드는 표·칸·색인·제약·트리거가 전부 있음
--   ❌ 아직     — 하나도 없음 → 순서표에서 그 번호의 범위를 실행
--   △ 일부만   — 일부만 있음 → 그 번호를 다시 실행(순서표 "다시 실행" 칸이 '됨'인 것만 — 아니면 팀장에게)
--   — 판정 안 함(데이터 파일) — 표를 만들지 않고 줄만 넣는 파일(2번 seed.sql — 실행 금지)
--   "표 X 없음(n번 먼저)" = 그 번호가 기대는 앞 번호가 아직이라는 뜻 → n번부터.
--
-- 판정 방법: 카탈로그만 — to_regclass(표) · pg_attribute(칸) · pg_indexes(색인) · pg_constraint(제약, 값 목록이
--   바뀐 블록은 pg_get_constraintdef 에 그 글자가 들어 있는지) · pg_trigger(트리거) · to_regprocedure(함수) ·
--   pg_extension(확장 — 44번 pg_cron·pg_net·supabase_vault. 예약 일(cron.job)은 표 안의 줄이라 보지 않음).
--   create table 안에 같이 적힌 칸·제약은 표와 같이 생기므로 따로 보지 않습니다(add column·DO 블록으로 더한 것만 봄).
--
-- 새 SQL 블록을 더하면: 아래 steps 에 순서표와 같은 번호 한 줄 + want 에 그 블록이 만든 대상 전부.
-- 되돌리기: 없음(바꾸는 것이 없음). 이 파일을 지워도 앱·DB 에 영향 없음.
-- ==================================================================

with
-- 순서표 번호 → 이름(supabase/README.md "처음부터 순서" 표와 같은 번호·같은 순서)
steps (no, label) as (
  values
    ( 1, 'schema.sql 본문'),
    ( 2, 'seed.sql (샘플 재고 — 실행 금지)'),
    ( 3, 'dispatch_schema.sql'),
    ( 4, 'asset_lifecycle_schema.sql 본문'),
    ( 5, 'rentals_schema.sql 본문'),
    ( 6, 'sales_schema.sql'),
    ( 7, 'calendar_schema.sql 본문'),
    ( 8, 'calendar_naver_schema.sql'),
    ( 9, 'receiving_schema.sql 본문'),
    (10, 'stocktake_schema.sql'),
    (11, 'staff_names_schema.sql'),
    (12, 'delivery_confirm_form_schema.sql'),
    (13, 'zone_status_schema.sql'),
    (14, 'calendar_schema.sql 뒤쪽 추가(⭐·품목 칸)'),
    (15, 'billing_schema.sql'),
    (16, 'rentals_schema.sql 뒤쪽 추가(기본금액·계약일 칸)'),
    (17, 'shipment_prep_schema.sql 본문'),
    (18, 'shipment_prep_checklist.sql (grp 칸으로 판정)'),
    (19, 'confirm_docs_schema.sql'),
    (20, 'feedback_schema.sql'),
    (21, 'rental_asset_assignments_schema.sql'),
    (22, 'contracts_schema.sql 본문'),
    (23, 'shipment_prep_schema.sql 11-20 추가(stock_issues)'),
    (24, 'sales_confirms_schema.sql 본문'),
    (25, 'sales_confirms_schema.sql 블록 A'),
    (26, 'contracts_schema.sql 블록 B'),
    (27, 'withdrawal_schema.sql 본문'),
    (28, 'withdrawal_schema.sql 블록 C'),
    (29, 'receiving_report_schema.sql'),
    (30, 'withdrawal_schema.sql 블록 D'),
    (31, 'asset_lifecycle_schema.sql 블록 A'),
    (32, 'receiving_schema.sql 블록 S'),
    (33, 'itas_schema.sql 블록 A'),
    (34, 'shipment_prep_schema.sql 블록 W'),
    (35, 'itas_schema.sql 블록 A2'),
    (36, 'overhaul_specs_schema.sql 본문'),
    (37, 'stock_reserve_schema.sql'),
    (38, 'overhaul_specs_schema.sql 블록 B'),
    (39, 'itas_schema.sql 블록 B1'),
    (40, 'itas_schema.sql 블록 B2'),
    (41, 'itas_schema.sql 블록 B3'),
    (42, 'auth_schema.sql'),
    (43, 'notice_schema.sql 본문'),
    (44, 'notice_schema.sql 블록 W (예약 켤 때만 — 전엔 △ 정상)'),
    (45, 'overhaul_specs_schema.sql 블록 C'),
    (46, 'dispatch_schema.sql 블록 A'),
    (47, 'overhaul_specs_schema.sql 블록 D'),
    (48, 'ai_subscription_schema.sql'),
    (49, 'ops_report_schema.sql 블록 A'),
    (50, 'ops_report_schema.sql 블록 B (예약 켤 때만 — 확장만 봄, 일 등록은 블록 B 끝 확인 표로)'),
    (51, 'overhaul_specs_schema.sql 블록 E'),
    (52, 'customer_env_schema.sql')
),
-- 번호마다 그 SQL 이 만드는 대상. kind: fn 함수 · table 표 · col 칸 · idx 색인 · con 제약(검사·열쇠·연결) ·
--   con_has 제약 내용에 needle 글자가 있어야 함(값 목록을 넓힌 블록) · trg 트리거 · ext 확장(tbl 없음, item = 확장 이름)
want (no, kind, tbl, item, needle) as (
  values
    -- 1 schema.sql 본문
    ( 1, 'fn',    null::text,          'set_updated_at',               null::text),
    ( 1, 'table', 'it_assets',         null,                           null),
    ( 1, 'col',   'it_assets',         'spec_code',                    null),
    ( 1, 'col',   'it_assets',         'cpu_type',                     null),
    ( 1, 'col',   'it_assets',         'gen',                          null),
    ( 1, 'col',   'it_assets',         'tier_group',                   null),
    ( 1, 'col',   'it_assets',         'detail_spec',                  null),
    ( 1, 'col',   'it_assets',         'serial_no',                    null),
    ( 1, 'idx',   'it_assets',         'it_assets_created_at_idx',     null),
    ( 1, 'idx',   'it_assets',         'it_assets_status_idx',         null),
    ( 1, 'idx',   'it_assets',         'it_assets_category_idx',       null),
    ( 1, 'trg',   'it_assets',         'it_assets_set_updated_at',     null),
    ( 1, 'table', 'asset_history',     null,                           null),
    ( 1, 'idx',   'asset_history',     'asset_history_asset_id_idx',   null),
    ( 1, 'idx',   'asset_history',     'asset_history_event_date_idx', null),
    -- 2 seed.sql — 줄만 넣는 파일이라 대상 없음(판정 안 함)
    -- 3 dispatch_schema.sql
    ( 3, 'table', 'it_dispatch_log',   null,                             null),
    ( 3, 'idx',   'it_dispatch_log',   'it_dispatch_log_created_at_idx', null),
    ( 3, 'idx',   'it_dispatch_log',   'it_dispatch_log_status_idx',     null),
    ( 3, 'idx',   'it_dispatch_log',   'it_dispatch_log_type_idx',       null),
    ( 3, 'trg',   'it_dispatch_log',   'it_dispatch_log_set_updated_at', null),
    -- 4 asset_lifecycle_schema.sql 본문
    ( 4, 'table', 'asset_movements',        null,                                      null),
    ( 4, 'idx',   'asset_movements',        'asset_movements_asset_number_idx',        null),
    ( 4, 'idx',   'asset_movements',        'asset_movements_moved_at_idx',            null),
    ( 4, 'table', 'asset_overhaul_records', null,                                      null),
    ( 4, 'idx',   'asset_overhaul_records', 'asset_overhaul_records_asset_number_idx', null),
    ( 4, 'trg',   'asset_overhaul_records', 'asset_overhaul_records_set_updated_at',   null),
    -- 5 rentals_schema.sql 본문
    ( 5, 'table', 'it_rental_list', null,                             null),
    ( 5, 'idx',   'it_rental_list', 'it_rental_list_asset_code_idx',  null),
    ( 5, 'idx',   'it_rental_list', 'it_rental_list_vendor_name_idx', null),
    ( 5, 'idx',   'it_rental_list', 'it_rental_list_status_idx',      null),
    -- 6 sales_schema.sql
    ( 6, 'table', 'it_sales_log', null,                          null),
    ( 6, 'col',   'it_sales_log', 'serial_number',               null),
    ( 6, 'idx',   'it_sales_log', 'it_sales_log_created_at_idx', null),
    ( 6, 'idx',   'it_sales_log', 'it_sales_log_asset_id_idx',   null),
    ( 6, 'trg',   'it_sales_log', 'it_sales_log_set_updated_at', null),
    -- 7 calendar_schema.sql 본문
    ( 7, 'table', 'it_calendar_events', null,                                null),
    ( 7, 'idx',   'it_calendar_events', 'it_calendar_events_date_idx',       null),
    ( 7, 'trg',   'it_calendar_events', 'it_calendar_events_set_updated_at', null),
    -- 8 calendar_naver_schema.sql
    ( 8, 'table', 'it_naver_calendars',  null,                                null),
    ( 8, 'col',   'it_calendar_events',  'calendar_id',                       null),
    ( 8, 'idx',   'it_calendar_events',  'it_calendar_events_calendar_id_idx', null),
    ( 8, 'table', 'it_naver_sync_state', null,                                null),
    ( 8, 'idx',   'it_naver_sync_state', 'it_naver_sync_state_uid_idx',       null),
    -- 9 receiving_schema.sql 본문
    ( 9, 'table', 'it_receiving_log', null,                              null),
    ( 9, 'col',   'it_receiving_log', 'purchase_price',                  null),
    ( 9, 'col',   'it_receiving_log', 'quantity',                        null),
    ( 9, 'col',   'it_receiving_log', 'purchase_url',                    null),
    ( 9, 'col',   'it_receiving_log', 'calendar_event_id',               null),
    ( 9, 'idx',   'it_receiving_log', 'it_receiving_log_created_at_idx', null),
    ( 9, 'idx',   'it_receiving_log', 'it_receiving_log_status_idx',     null),
    ( 9, 'idx',   'it_receiving_log', 'it_receiving_log_kind_idx',       null),
    ( 9, 'trg',   'it_receiving_log', 'it_receiving_log_set_updated_at', null),
    -- 10 stocktake_schema.sql
    (10, 'table', 'it_stocktake_sessions', null,                                   null),
    (10, 'idx',   'it_stocktake_sessions', 'it_stocktake_sessions_location_idx',   null),
    (10, 'trg',   'it_stocktake_sessions', 'it_stocktake_sessions_set_updated_at', null),
    -- 11 staff_names_schema.sql
    (11, 'table', 'it_staff_names', null, null),
    -- 12 delivery_confirm_form_schema.sql
    (12, 'table', 'it_delivery_confirm_forms', null,                                       null),
    (12, 'col',   'it_delivery_confirm_forms', 'raw_text',                                 null),
    (12, 'idx',   'it_delivery_confirm_forms', 'it_delivery_confirm_forms_created_at_idx', null),
    (12, 'trg',   'it_delivery_confirm_forms', 'it_delivery_confirm_forms_set_updated_at', null),
    (12, 'col',   'it_dispatch_log',           'delivery_form_id',                         null),
    -- 13 zone_status_schema.sql
    (13, 'table', 'it_zone_status',           null,                           null),
    (13, 'trg',   'it_zone_status',           'it_zone_status_set_updated_at', null),
    (13, 'table', 'it_zone_locations',        null,                           null),
    (13, 'table', 'it_location_floor_map',    null,                           null),
    (13, 'table', 'it_zone_verifications',    null,                           null),
    (13, 'table', 'it_quantity_checks',       null,                           null),
    (13, 'table', 'it_stock_check_overrides', null,                           null),
    (13, 'table', 'it_safety_stock',          null,                           null),
    -- 14 calendar_schema.sql 뒤쪽 추가
    (14, 'col',   'it_calendar_events', 'important', null),
    (14, 'col',   'it_calendar_events', 'items',     null),
    -- 15 billing_schema.sql
    (15, 'table', 'it_asset_purchase_info', null,                                    null),
    (15, 'table', 'it_billing_lines',       null,                                    null),
    (15, 'idx',   'it_billing_lines',       'it_billing_lines_source_idx',           null),
    (15, 'idx',   'it_billing_lines',       'it_billing_lines_asset_id_idx',         null),
    (15, 'idx',   'it_billing_lines',       'it_billing_lines_allocation_idx',       null),
    (15, 'idx',   'it_billing_lines',       'it_billing_lines_rental_sheet_row_idx', null),
    (15, 'trg',   'it_billing_lines',       'it_billing_lines_set_updated_at',       null),
    -- 16 rentals_schema.sql 뒤쪽 추가
    (16, 'col',   'it_rental_list', 'base_amount',         null),
    (16, 'col',   'it_rental_list', 'first_contract_date', null),
    (16, 'col',   'it_rental_list', 'entry_date',          null),
    (16, 'col',   'it_rental_list', 'removal_date',        null),
    -- 17 shipment_prep_schema.sql 본문
    (17, 'col',   'it_calendar_events',  'naver_important',                        null),
    (17, 'idx',   'it_calendar_events',  'it_calendar_events_naver_important_idx', null),
    (17, 'table', 'it_prep_events',      null,                                     null),
    (17, 'table', 'it_prep_people',      null,                                     null),
    (17, 'table', 'it_prep_photo_items', null,                                     null),
    (17, 'table', 'it_prep_reports',     null,                                     null),
    -- 18 shipment_prep_checklist.sql — 항목 교체(데이터)는 못 봄, 같이 더하는 grp 칸으로 판정
    (18, 'col',   'it_prep_photo_items', 'grp', null),
    -- 19 confirm_docs_schema.sql
    (19, 'table', 'it_confirm_docs', null,                                null),
    (19, 'idx',   'it_confirm_docs', 'it_confirm_docs_source_tab_idx',    null),
    (19, 'idx',   'it_confirm_docs', 'it_confirm_docs_delivery_date_idx', null),
    -- 20 feedback_schema.sql
    (20, 'table', 'it_feedback', null,                         null),
    (20, 'idx',   'it_feedback', 'it_feedback_created_idx',    null),
    (20, 'idx',   'it_feedback', 'it_feedback_status_idx',     null),
    (20, 'trg',   'it_feedback', 'it_feedback_set_updated_at', null),
    -- 21 rental_asset_assignments_schema.sql
    (21, 'table', 'it_rental_asset_assignments', null,                                         null),
    (21, 'idx',   'it_rental_asset_assignments', 'it_rental_asset_assignments_asset_id_idx',   null),
    (21, 'trg',   'it_rental_asset_assignments', 'it_rental_asset_assignments_set_updated_at', null),
    -- 22 contracts_schema.sql 본문 (value_text = 예전 판(sealed) 고치기까지 됐는지)
    (22, 'table', 'it_contract_clients',    null,                                     null),
    (22, 'trg',   'it_contract_clients',    'it_contract_clients_set_updated_at',     null),
    (22, 'table', 'it_sw_contracts',        null,                                     null),
    (22, 'idx',   'it_sw_contracts',        'it_sw_contracts_client_id_idx',          null),
    (22, 'idx',   'it_sw_contracts',        'it_sw_contracts_renews_on_idx',          null),
    (22, 'idx',   'it_sw_contracts',        'it_sw_contracts_ends_on_idx',            null),
    (22, 'trg',   'it_sw_contracts',        'it_sw_contracts_set_updated_at',         null),
    (22, 'table', 'it_sw_seats',            null,                                     null),
    (22, 'idx',   'it_sw_seats',            'it_sw_seats_contract_id_idx',            null),
    (22, 'idx',   'it_sw_seats',            'it_sw_seats_pc_asset_code_idx',          null),
    (22, 'idx',   'it_sw_seats',            'it_sw_seats_works_asset_id_idx',         null),
    (22, 'trg',   'it_sw_seats',            'it_sw_seats_set_updated_at',             null),
    (22, 'table', 'it_contract_secrets',    null,                                     null),
    (22, 'col',   'it_contract_secrets',    'value_text',                             null),
    (22, 'trg',   'it_contract_secrets',    'it_contract_secrets_set_updated_at',     null),
    (22, 'table', 'it_contract_secret_log', null,                                     null),
    (22, 'idx',   'it_contract_secret_log', 'it_contract_secret_log_at_idx',          null),
    (22, 'idx',   'it_contract_secret_log', 'it_contract_secret_log_action_at_idx',   null),
    (22, 'idx',   'it_contract_secret_log', 'it_contract_secret_log_ip_hash_at_idx',  null),
    (22, 'table', 'it_contract_settings',   null,                                     null),
    (22, 'trg',   'it_contract_settings',   'it_contract_settings_set_updated_at',    null),
    -- 23 shipment_prep_schema.sql 11-20 추가
    (23, 'col',   'it_prep_reports', 'stock_issues', null),
    -- 24 sales_confirms_schema.sql 본문
    (24, 'table', 'it_sales_confirms',         null,                                      null),
    (24, 'idx',   'it_sales_confirms',         'it_sales_confirms_delivery_date_idx',     null),
    (24, 'idx',   'it_sales_confirms',         'it_sales_confirms_first_seen_at_idx',     null),
    (24, 'table', 'it_sales_confirm_versions', null,                                      null),
    (24, 'table', 'it_sales_confirm_work',     null,                                      null),
    (24, 'idx',   'it_sales_confirm_work',     'it_sales_confirm_work_prep_event_id_idx', null),
    (24, 'trg',   'it_sales_confirm_work',     'it_sales_confirm_work_set_updated_at',    null),
    (24, 'table', 'it_sales_confirm_units',    null,                                      null),
    (24, 'idx',   'it_sales_confirm_units',    'it_sales_confirm_units_asset_id_idx',     null),
    (24, 'trg',   'it_sales_confirm_units',    'it_sales_confirm_units_set_updated_at',   null),
    (24, 'table', 'it_sales_import_state',     null,                                      null),
    (24, 'trg',   'it_sales_import_state',     'it_sales_import_state_set_updated_at',    null),
    -- 25 sales_confirms_schema.sql 블록 A
    (25, 'col',   'it_sales_confirm_units', 'extra',                                     null),
    (25, 'col',   'it_sales_confirm_units', 'diff_ack',                                  null),
    (25, 'con',   'it_sales_confirm_units', 'it_sales_confirm_units_extra_is_object',    null),
    (25, 'con',   'it_sales_confirm_units', 'it_sales_confirm_units_diff_ack_is_object', null),
    (25, 'col',   'it_sales_confirm_work',  'printed_ver',                               null),
    (25, 'col',   'it_sales_confirm_work',  'printed_by',                                null),
    -- 26 contracts_schema.sql 블록 B — 출처 검사에 'sales_confirm' 이 들어 있어야 함
    (26, 'con_has', 'it_sw_contracts', 'it_sw_contracts_source_check', '''sales_confirm'''),
    (26, 'con_has', 'it_sw_seats',     'it_sw_seats_source_check',     '''sales_confirm'''),
    -- 27 withdrawal_schema.sql 본문
    (27, 'table', 'it_withdrawal_reports', null,                                          null),
    (27, 'idx',   'it_withdrawal_reports', 'it_withdrawal_reports_created_idx',           null),
    (27, 'idx',   'it_withdrawal_reports', 'it_withdrawal_reports_date_idx',              null),
    (27, 'idx',   'it_withdrawal_reports', 'it_withdrawal_reports_prep_event_id_idx',     null),
    (27, 'con',   'it_withdrawal_reports', 'it_withdrawal_reports_requester_check_values', null),
    (27, 'con',   'it_withdrawal_reports', 'it_withdrawal_reports_test_not_sent',         null),
    (27, 'con',   'it_withdrawal_reports', 'it_withdrawal_reports_test_no_stock',         null),
    (27, 'trg',   'it_withdrawal_reports', 'it_withdrawal_reports_set_updated_at',        null),
    (27, 'table', 'it_ocr_usage',          null,                                          null),
    (27, 'idx',   'it_ocr_usage',          'it_ocr_usage_at_idx',                         null),
    (27, 'idx',   'it_ocr_usage',          'it_ocr_usage_ref_idx',                        null),
    -- 28 withdrawal_schema.sql 블록 C
    (28, 'col',   'it_withdrawal_reports', 'confirm_ids',                                  null),
    (28, 'col',   'it_withdrawal_reports', 'confirms',                                     null),
    (28, 'col',   'it_withdrawal_reports', 'missing_units',                                null),
    (28, 'col',   'it_withdrawal_reports', 'note',                                         null),
    (28, 'con',   'it_withdrawal_reports', 'it_withdrawal_reports_confirms_is_array',      null),
    (28, 'con',   'it_withdrawal_reports', 'it_withdrawal_reports_missing_units_is_array', null),
    (28, 'con',   'it_withdrawal_reports', 'it_withdrawal_reports_confirm_ids_max',        null),
    (28, 'idx',   'it_withdrawal_reports', 'it_withdrawal_reports_confirm_ids_idx',        null),
    -- 29 receiving_report_schema.sql
    (29, 'table', 'it_receiving_reports', null,                                     null),
    (29, 'idx',   'it_receiving_reports', 'it_receiving_reports_created_idx',       null),
    (29, 'idx',   'it_receiving_reports', 'it_receiving_reports_receiving_ids_idx', null),
    (29, 'con',   'it_receiving_reports', 'it_receiving_reports_receiving_ids_count', null),
    (29, 'trg',   'it_receiving_reports', 'it_receiving_reports_set_updated_at',    null),
    -- 30 withdrawal_schema.sql 블록 D
    (30, 'col',   'it_withdrawal_reports', 'voided_at',                               null),
    (30, 'col',   'it_withdrawal_reports', 'voided_by',                               null),
    (30, 'col',   'it_withdrawal_reports', 'void_reason',                             null),
    (30, 'col',   'it_withdrawal_reports', 'replaces_id',                             null),
    (30, 'con',   'it_withdrawal_reports', 'it_withdrawal_reports_replaces_id_fkey',  null),
    (30, 'con',   'it_withdrawal_reports', 'it_withdrawal_reports_void_only_sent',    null),
    (30, 'con',   'it_withdrawal_reports', 'it_withdrawal_reports_replaces_not_self', null),
    (30, 'idx',   'it_withdrawal_reports', 'it_withdrawal_reports_replaces_id_idx',   null),
    -- 31 asset_lifecycle_schema.sql 블록 A
    (31, 'col',   'asset_movements', 'detail_code', null),
    (31, 'col',   'asset_movements', 'spec_label',  null),
    (31, 'col',   'asset_movements', 'model',       null),
    -- 32 receiving_schema.sql 블록 S
    (32, 'col',   'it_receiving_log', 'spec_label',                    null),
    (32, 'idx',   'it_receiving_log', 'it_receiving_log_completed_idx', null),
    -- 33 itas_schema.sql 블록 A
    (33, 'table', 'it_itas_tickets',      null,                                          null),
    (33, 'idx',   'it_itas_tickets',      'it_itas_tickets_receipt_date_idx',            null),
    (33, 'idx',   'it_itas_tickets',      'it_itas_tickets_sheet_fp_idx',                null),
    (33, 'idx',   'it_itas_tickets',      'it_itas_tickets_open_idx',                    null),
    (33, 'idx',   'it_itas_tickets',      'it_itas_tickets_merged_into_idx',             null),
    (33, 'con',   'it_itas_tickets',      'it_itas_tickets_app_key_form',                null),
    (33, 'con',   'it_itas_tickets',      'it_itas_tickets_sheet_key_form',              null),
    (33, 'con',   'it_itas_tickets',      'it_itas_tickets_has_key',                     null),
    (33, 'con',   'it_itas_tickets',      'it_itas_tickets_merged_not_self',             null),
    (33, 'con',   'it_itas_tickets',      'it_itas_tickets_merged_no_keys',              null),
    (33, 'con',   'it_itas_tickets',      'it_itas_tickets_merged_no_work',              null),
    (33, 'con',   'it_itas_tickets',      'it_itas_tickets_link_rule_values',            null),
    (33, 'con',   'it_itas_tickets',      'it_itas_tickets_via_values',                  null),
    (33, 'con',   'it_itas_tickets',      'it_itas_tickets_symptom_len',                 null),
    (33, 'con',   'it_itas_tickets',      'it_itas_tickets_summary_len',                 null),
    (33, 'con',   'it_itas_tickets',      'it_itas_tickets_photos_shape',                null),
    (33, 'con',   'it_itas_tickets',      'it_itas_tickets_photo_count_nonneg',          null),
    (33, 'con',   'it_itas_tickets',      'it_itas_tickets_cs_handling_is_object',       null),
    (33, 'con',   'it_itas_tickets',      'it_itas_tickets_sheet_handling_is_object',    null),
    (33, 'table', 'it_itas_work',         null,                                          null),
    (33, 'idx',   'it_itas_work',         'it_itas_work_status_idx',                     null),
    (33, 'con',   'it_itas_work',         'it_itas_work_status_values',                  null),
    (33, 'con',   'it_itas_work',         'it_itas_work_handler_len',                    null),
    (33, 'con',   'it_itas_work',         'it_itas_work_start_hm_form',                  null),
    (33, 'con',   'it_itas_work',         'it_itas_work_end_hm_form',                    null),
    (33, 'con',   'it_itas_work',         'it_itas_work_result_len',                     null),
    (33, 'con',   'it_itas_work',         'it_itas_work_handled_len',                    null),
    (33, 'con',   'it_itas_work',         'it_itas_work_transfer_note_len',              null),
    (33, 'con',   'it_itas_work',         'it_itas_work_cs_base_is_object',              null),
    (33, 'con',   'it_itas_work',         'it_itas_work_updated_by_len',                 null),
    (33, 'trg',   'it_itas_work',         'it_itas_work_set_updated_at',                 null),
    (33, 'table', 'it_itas_import_state', null,                                          null),
    (33, 'con',   'it_itas_import_state', 'it_itas_import_state_id_values',              null),
    (33, 'con',   'it_itas_import_state', 'it_itas_import_state_last_counts_is_object',  null),
    (33, 'trg',   'it_itas_import_state', 'it_itas_import_state_set_updated_at',         null),
    -- 34 shipment_prep_schema.sql 블록 W
    (34, 'col',   'it_prep_events', 'consign_prep',                      null),
    (34, 'col',   'it_prep_events', 'consign_prep_by',                   null),
    (34, 'col',   'it_prep_events', 'consign_prep_at',                   null),
    (34, 'con',   'it_prep_events', 'it_prep_events_consign_prep_check', null),
    -- 35 itas_schema.sql 블록 A2 — 블록 A 검사 셋을 넓힌 것까지(cs_sheet_key·'cs' 가 들어 있어야 함)
    (35, 'col',     'it_itas_tickets', 'cs_sheet_key',                      null),
    (35, 'con',     'it_itas_tickets', 'it_itas_tickets_cs_sheet_key_key',  null),
    (35, 'con',     'it_itas_tickets', 'it_itas_tickets_cs_sheet_key_form', null),
    (35, 'con_has', 'it_itas_tickets', 'it_itas_tickets_has_key',           'cs_sheet_key'),
    (35, 'con_has', 'it_itas_tickets', 'it_itas_tickets_merged_no_keys',    'cs_sheet_key'),
    (35, 'con_has', 'it_itas_tickets', 'it_itas_tickets_link_rule_values',  '''cs'''),
    (35, 'table',   'it_itas_push',    null,                                null),
    (35, 'idx',     'it_itas_push',    'it_itas_push_attention_idx',        null),
    (35, 'con',     'it_itas_push',    'it_itas_push_state_values',         null),
    (35, 'con',     'it_itas_push',    'it_itas_push_target_values',        null),
    (35, 'con',     'it_itas_push',    'it_itas_push_db_result_values',     null),
    (35, 'con',     'it_itas_push',    'it_itas_push_sheet_result_values',  null),
    (35, 'con',     'it_itas_push',    'it_itas_push_code_form',            null),
    (35, 'con',     'it_itas_push',    'it_itas_push_key_form',             null),
    (35, 'con',     'it_itas_push',    'it_itas_push_sheet_row_positive',   null),
    (35, 'con',     'it_itas_push',    'it_itas_push_queued_work_at_len',   null),
    (35, 'con',     'it_itas_push',    'it_itas_push_pushed_work_at_len',   null),
    (35, 'con',     'it_itas_push',    'it_itas_push_pushed_by_len',        null),
    (35, 'con',     'it_itas_push',    'it_itas_push_attempts_nonneg',      null),
    (35, 'con',     'it_itas_push',    'it_itas_push_conflict_fields_is_array', null),
    (35, 'con',     'it_itas_push',    'it_itas_push_held_is_object',       null),
    (35, 'con',     'it_itas_push',    'it_itas_push_ack_is_object',        null),
    (35, 'con',     'it_itas_push',    'it_itas_push_history_shape',        null),
    (35, 'trg',     'it_itas_push',    'it_itas_push_set_updated_at',       null),
    -- 36 overhaul_specs_schema.sql 본문
    (36, 'table', 'it_overhaul_specs',    null,                                  null),
    (36, 'idx',   'it_overhaul_specs',    'it_overhaul_specs_asset_day_uq',      null),
    (36, 'idx',   'it_overhaul_specs',    'it_overhaul_specs_sheet_fp_uq',       null),
    (36, 'idx',   'it_overhaul_specs',    'it_overhaul_specs_asset_latest_idx',  null),
    (36, 'idx',   'it_overhaul_specs',    'it_overhaul_specs_recent_idx',        null),
    (36, 'idx',   'it_overhaul_specs',    'it_overhaul_specs_mirror_todo_idx',   null),
    (36, 'con',   'it_overhaul_specs',    'it_overhaul_specs_category_check',    null),
    (36, 'con',   'it_overhaul_specs',    'it_overhaul_specs_source_check',      null),
    (36, 'con',   'it_overhaul_specs',    'it_overhaul_specs_raw_format_check',  null),
    (36, 'con',   'it_overhaul_specs',    'it_overhaul_specs_mirror_state_check', null),
    (36, 'con',   'it_overhaul_specs',    'it_overhaul_specs_serial_check_check', null),
    (36, 'con',   'it_overhaul_specs',    'it_overhaul_specs_spec_unknown_check', null),
    (36, 'con',   'it_overhaul_specs',    'it_overhaul_specs_asset_key_check',   null),
    (36, 'con',   'it_overhaul_specs',    'it_overhaul_specs_hash_check',        null),
    (36, 'con',   'it_overhaul_specs',    'it_overhaul_specs_range_check',       null),
    (36, 'con',   'it_overhaul_specs',    'it_overhaul_specs_mirror_written_check', null),
    (36, 'con',   'it_overhaul_specs',    'it_overhaul_specs_mirror_state_shape', null),
    (36, 'con',   'it_overhaul_specs',    'it_overhaul_specs_void_check',        null),
    (36, 'con',   'it_overhaul_specs',    'it_overhaul_specs_lengths',           null),
    (36, 'trg',   'it_overhaul_specs',    'it_overhaul_specs_set_updated_at',    null),
    (36, 'table', 'it_overhaul_spec_raw', null,                                  null),
    (36, 'con',   'it_overhaul_spec_raw', 'it_overhaul_spec_raw_len',            null),
    -- 37 stock_reserve_schema.sql
    (37, 'table', 'it_stock_reserve_log',   null,                                          null),
    (37, 'idx',   'it_stock_reserve_log',   'it_stock_reserve_log_one_pending',            null),
    (37, 'idx',   'it_stock_reserve_log',   'it_stock_reserve_log_source_created',         null),
    (37, 'idx',   'it_stock_reserve_log',   'it_stock_reserve_log_changed_finished',       null),
    (37, 'idx',   'it_stock_reserve_log',   'it_stock_reserve_log_asset_created',          null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_state_values',           null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_source_values',          null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_action_values',          null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_asset_key_form',         null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_asset_id_len',           null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_category_len',           null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_by_name_len',            null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_sales_by_name',          null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_reserve_has_by',         null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_expect_by_len',          null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_sales_release_expect',   null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_note_len',               null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_sales_id_form',          null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_request_id_len',         null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_prev_len',               null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_code_form',              null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_reason_form',            null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_pending_not_finished',   null),
    (37, 'con',   'it_stock_reserve_log',   'it_stock_reserve_log_changed_finished',       null),
    (37, 'table', 'it_stock_reserve_marks', null,                                          null),
    (37, 'con',   'it_stock_reserve_marks', 'it_stock_reserve_marks_asset_key_form',       null),
    (37, 'con',   'it_stock_reserve_marks', 'it_stock_reserve_marks_asset_id_len',         null),
    (37, 'con',   'it_stock_reserve_marks', 'it_stock_reserve_marks_category_len',         null),
    (37, 'con',   'it_stock_reserve_marks', 'it_stock_reserve_marks_source_values',        null),
    (37, 'con',   'it_stock_reserve_marks', 'it_stock_reserve_marks_by_name_len',          null),
    (37, 'con',   'it_stock_reserve_marks', 'it_stock_reserve_marks_sales_by_name',        null),
    (37, 'con',   'it_stock_reserve_marks', 'it_stock_reserve_marks_note_len',             null),
    (37, 'con',   'it_stock_reserve_marks', 'it_stock_reserve_marks_sales_id_form',        null),
    (37, 'trg',   'it_stock_reserve_marks', 'it_stock_reserve_marks_set_updated_at',       null),
    -- 38 overhaul_specs_schema.sql 블록 B
    (38, 'col',   'it_overhaul_specs', 'work_minutes',                       null),
    (38, 'con',   'it_overhaul_specs', 'it_overhaul_specs_work_minutes_check', null),
    -- 39 itas_schema.sql 블록 B1 (점검표·이관)
    (39, 'table', 'it_itas_checklists', null,                                       null),
    (39, 'idx',   'it_itas_checklists', 'it_itas_checklists_ticket_idx',            null),
    (39, 'con',   'it_itas_checklists', 'it_itas_checklists_source_values',         null),
    (39, 'con',   'it_itas_checklists', 'it_itas_checklists_state_values',          null),
    (39, 'con',   'it_itas_checklists', 'it_itas_checklists_template_key_len',      null),
    (39, 'con',   'it_itas_checklists', 'it_itas_checklists_template_rev_nonneg',   null),
    (39, 'con',   'it_itas_checklists', 'it_itas_checklists_title_len',             null),
    (39, 'con',   'it_itas_checklists', 'it_itas_checklists_by_len',                null),
    (39, 'con',   'it_itas_checklists', 'it_itas_checklists_body_shape',            null),
    (39, 'con',   'it_itas_checklists', 'it_itas_checklists_head_shape',            null),
    (39, 'con',   'it_itas_checklists', 'it_itas_checklists_confirmed_has_at',      null),
    (39, 'con',   'it_itas_checklists', 'it_itas_checklists_void_has_at',           null),
    (39, 'trg',   'it_itas_checklists', 'it_itas_checklists_set_updated_at',        null),
    (39, 'table', 'it_itas_transfers',  null,                                       null),
    (39, 'idx',   'it_itas_transfers',  'it_itas_transfers_live_cs_uq',             null),
    (39, 'idx',   'it_itas_transfers',  'it_itas_transfers_ticket_idx',             null),
    (39, 'idx',   'it_itas_transfers',  'it_itas_transfers_requested_at_idx',       null),
    (39, 'idx',   'it_itas_transfers',  'it_itas_transfers_attention_idx',          null),
    (39, 'con',   'it_itas_transfers',  'it_itas_transfers_target_kind_values',     null),
    (39, 'con',   'it_itas_transfers',  'it_itas_transfers_team_values',            null),
    (39, 'con',   'it_itas_transfers',  'it_itas_transfers_cs_has_team',            null),
    (39, 'con',   'it_itas_transfers',  'it_itas_transfers_visit_time_form',        null),
    (39, 'con',   'it_itas_transfers',  'it_itas_transfers_cal_state_values',       null),
    (39, 'con',   'it_itas_transfers',  'it_itas_transfers_work_state_values',      null),
    (39, 'con',   'it_itas_transfers',  'it_itas_transfers_codes_form',             null),
    (39, 'con',   'it_itas_transfers',  'it_itas_transfers_text_len',               null),
    (39, 'con',   'it_itas_transfers',  'it_itas_transfers_not_cs_no_channels',     null),
    (39, 'con',   'it_itas_transfers',  'it_itas_transfers_test_no_send',           null),
    (39, 'con',   'it_itas_transfers',  'it_itas_transfers_cal_working_has_start',  null),
    (39, 'con',   'it_itas_transfers',  'it_itas_transfers_cancel_has_reason',      null),
    (39, 'trg',   'it_itas_transfers',  'it_itas_transfers_set_updated_at',         null),
    -- 40 itas_schema.sql 블록 B2 (AI 안내 기록·사진 앨범·처리 보고 카톡)
    (40, 'table', 'it_itas_ai_runs',    null,                                       null),
    (40, 'idx',   'it_itas_ai_runs',    'it_itas_ai_runs_at_idx',                   null),
    (40, 'idx',   'it_itas_ai_runs',    'it_itas_ai_runs_ticket_idx',               null),
    (40, 'idx',   'it_itas_ai_runs',    'it_itas_ai_runs_inflight_uq',              null),
    (40, 'con',   'it_itas_ai_runs',    'it_itas_ai_runs_kind_values',              null),
    (40, 'con',   'it_itas_ai_runs',    'it_itas_ai_runs_by_len',                   null),
    (40, 'con',   'it_itas_ai_runs',    'it_itas_ai_runs_error_code_form',          null),
    (40, 'con',   'it_itas_ai_runs',    'it_itas_ai_runs_model_form',               null),
    (40, 'con',   'it_itas_ai_runs',    'it_itas_ai_runs_fp_form',                  null),
    (40, 'con',   'it_itas_ai_runs',    'it_itas_ai_runs_counts_nonneg',            null),
    (40, 'con',   'it_itas_ai_runs',    'it_itas_ai_runs_output_shape',             null),
    (40, 'con',   'it_itas_ai_runs',    'it_itas_ai_runs_ok_output',                null),
    (40, 'con',   'it_itas_ai_runs',    'it_itas_ai_runs_done_when_finished',       null),
    (40, 'table', 'it_itas_albums',     null,                                       null),
    (40, 'con',   'it_itas_albums',     'it_itas_albums_id_key',                    null),
    (40, 'con',   'it_itas_albums',     'it_itas_albums_created_by_len',            null),
    (40, 'table', 'it_itas_reports',    null,                                       null),
    (40, 'con',   'it_itas_reports',    'it_itas_reports_ticket_seq_key',           null),
    (40, 'idx',   'it_itas_reports',    'it_itas_reports_one_unsent_uq',            null),
    (40, 'con',   'it_itas_reports',    'it_itas_reports_seq_range',                null),
    (40, 'con',   'it_itas_reports',    'it_itas_reports_room_len',                 null),
    (40, 'con',   'it_itas_reports',    'it_itas_reports_message_len',              null),
    (40, 'con',   'it_itas_reports',    'it_itas_reports_author_len',               null),
    (40, 'con',   'it_itas_reports',    'it_itas_reports_photo_paths_shape',        null),
    (40, 'con',   'it_itas_reports',    'it_itas_reports_photo_counts',             null),
    (40, 'con',   'it_itas_reports',    'it_itas_reports_work_updated_at_len',      null),
    (40, 'con',   'it_itas_reports',    'it_itas_reports_kakao_error_form',         null),
    (40, 'con',   'it_itas_reports',    'it_itas_reports_kakao_confirmed_by_len',   null),
    (40, 'con',   'it_itas_reports',    'it_itas_reports_confirm_has_sent',         null),
    (40, 'trg',   'it_itas_reports',    'it_itas_reports_set_updated_at',           null),
    -- 41 itas_schema.sql 블록 B3 (멈춘 이유 — 검사는 DO 블록으로 더해서 하나씩)
    (41, 'table', 'it_itas_stall',      null,                                       null),
    (41, 'idx',   'it_itas_stall',      'it_itas_stall_visit_idx',                  null),
    (41, 'con',   'it_itas_stall',      'it_itas_stall_reason_values',              null),
    (41, 'con',   'it_itas_stall',      'it_itas_stall_promise_rule',               null),
    (41, 'con',   'it_itas_stall',      'it_itas_stall_note_len',                   null),
    (41, 'con',   'it_itas_stall',      'it_itas_stall_other_note',                 null),
    (41, 'con',   'it_itas_stall',      'it_itas_stall_cleared_note',               null),
    (41, 'con',   'it_itas_stall',      'it_itas_stall_since_rule',                 null),
    (41, 'con',   'it_itas_stall',      'it_itas_stall_by_len',                     null),
    (41, 'trg',   'it_itas_stall',      'it_itas_stall_set_updated_at',             null),
    -- 42 auth_schema.sql (그룹웨어 로그인 기록 — 검사는 DO 블록으로 더해서 하나씩, 트리거 없음)
    (42, 'table', 'it_auth_sessions',   null,                                       null),
    (42, 'idx',   'it_auth_sessions',   'it_auth_sessions_sub_created_idx',         null),
    (42, 'idx',   'it_auth_sessions',   'it_auth_sessions_created_idx',             null),
    (42, 'con',   'it_auth_sessions',   'it_auth_sessions_sub_len',                 null),
    (42, 'con',   'it_auth_sessions',   'it_auth_sessions_username_len',            null),
    (42, 'con',   'it_auth_sessions',   'it_auth_sessions_name_len',                null),
    (42, 'con',   'it_auth_sessions',   'it_auth_sessions_emp_no_len',              null),
    (42, 'con',   'it_auth_sessions',   'it_auth_sessions_department_len',          null),
    (42, 'con',   'it_auth_sessions',   'it_auth_sessions_position_len',            null),
    (42, 'con',   'it_auth_sessions',   'it_auth_sessions_role_values',             null),
    (42, 'con',   'it_auth_sessions',   'it_auth_sessions_revoked_reason_values',   null),
    (42, 'con',   'it_auth_sessions',   'it_auth_sessions_device_len',              null),
    (42, 'con',   'it_auth_sessions',   'it_auth_sessions_ip_hash_len',             null),
    (42, 'con',   'it_auth_sessions',   'it_auth_sessions_expires_after_created',   null),
    (42, 'con',   'it_auth_sessions',   'it_auth_sessions_revoked_pair',            null),
    -- 43 notice_schema.sql 본문 (공지 표 셋 — 검사는 DO 블록으로 더해서 하나씩, 유일·연결은 표와 같이 생기지만 핵심이라 이름까지)
    (43, 'table', 'it_notices',         null,                                       null),
    (43, 'idx',   'it_notices',         'it_notices_archived_updated_idx',          null),
    (43, 'con',   'it_notices',         'it_notices_album_id_key',                  null),
    (43, 'con',   'it_notices',         'it_notices_title_len',                     null),
    (43, 'con',   'it_notices',         'it_notices_body_len',                      null),
    (43, 'con',   'it_notices',         'it_notices_room_key_form',                 null),
    (43, 'con',   'it_notices',         'it_notices_by_len',                        null),
    (43, 'trg',   'it_notices',         'it_notices_set_updated_at',                null),
    (43, 'table', 'it_notice_rules',    null,                                       null),
    (43, 'idx',   'it_notice_rules',    'it_notice_rules_due_idx',                  null),
    (43, 'con',   'it_notice_rules',    'it_notice_rules_notice_id_key',            null),
    (43, 'con',   'it_notice_rules',    'it_notice_rules_notice_id_fkey',           null),
    (43, 'con',   'it_notice_rules',    'it_notice_rules_days_range',               null),
    (43, 'con',   'it_notice_rules',    'it_notice_rules_at_time_form',             null),
    (43, 'con',   'it_notice_rules',    'it_notice_rules_ends_range',               null),
    (43, 'con',   'it_notice_rules',    'it_notice_rules_next_only_enabled',        null),
    (43, 'con',   'it_notice_rules',    'it_notice_rules_skip_only_enabled',        null),
    (43, 'con',   'it_notice_rules',    'it_notice_rules_rev_positive',             null),
    (43, 'con',   'it_notice_rules',    'it_notice_rules_updated_by_len',           null),
    (43, 'trg',   'it_notice_rules',    'it_notice_rules_set_updated_at',           null),
    (43, 'table', 'it_notice_sends',    null,                                       null),
    (43, 'idx',   'it_notice_sends',    'it_notice_sends_notice_created_idx',       null),
    (43, 'idx',   'it_notice_sends',    'it_notice_sends_created_idx',              null),
    (43, 'idx',   'it_notice_sends',    'it_notice_sends_attention_idx',            null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_occ_key_key',              null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_notice_id_fkey',           null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_rule_id_fkey',             null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_kind_values',              null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_kind_shape',               null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_outcome_values',           null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_skip_reason_form',         null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_skip_reason_rule',         null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_missed_count_range',       null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_room_len',                 null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_message_len',              null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_photo_count_range',        null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_kakao_error_form',         null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_not_sending_clean',        null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_confirm_has_sent',         null),
    (43, 'con',   'it_notice_sends',    'it_notice_sends_by_len',                   null),
    (43, 'trg',   'it_notice_sends',    'it_notice_sends_set_updated_at',           null),
    -- 44 notice_schema.sql 블록 W — 확장 셋만(카탈로그 pg_extension). supabase_vault 는 Supabase 에 기본으로 켜져 있어
    --    실행 전엔 △(pg_cron·pg_net 없음)가 정상. 예약 일 두 개(cron.job)는 표 안의 줄이라 여기서 안 봄 — 블록 끝 확인 표로.
    (44, 'ext',   null,                 'pg_cron',                                  null),
    (44, 'ext',   null,                 'pg_net',                                   null),
    (44, 'ext',   null,                 'supabase_vault',                           null),
    -- 45 overhaul_specs_schema.sql 블록 C (MAC 주소 — add column 으로 더해서 칸·제약 하나씩)
    (45, 'col',   'it_overhaul_specs',  'mac_address',                              null),
    (45, 'con',   'it_overhaul_specs',  'it_overhaul_specs_mac_address_check',      null),
    -- 46 dispatch_schema.sql 블록 A (내부 출고 — add column 으로 더해서 칸·검사 하나씩. 구분은 기존 type 칸이라 새 색인 없음)
    (46, 'col',   'it_dispatch_log',    'out_to',                                   null),
    (46, 'col',   'it_dispatch_log',    'units',                                    null),
    (46, 'col',   'it_dispatch_log',    'stock_started_at',                         null),
    (46, 'col',   'it_dispatch_log',    'stock_applied',                            null),
    (46, 'col',   'it_dispatch_log',    'stock_issues',                             null),
    (46, 'con',   'it_dispatch_log',    'it_dispatch_log_units_shape',              null),
    (46, 'con',   'it_dispatch_log',    'it_dispatch_log_stock_applied_is_array',   null),
    (46, 'con',   'it_dispatch_log',    'it_dispatch_log_stock_issues_is_array',    null),
    (46, 'con',   'it_dispatch_log',    'it_dispatch_log_out_to_len',               null),
    -- 47 overhaul_specs_schema.sql 블록 D (CMD 창구 받은 원문함 — 새 표. 검사는 DO 블록으로 더해서 하나씩, 유일·연결은 표와 같이 생기지만 핵심이라 이름까지)
    (47, 'table', 'it_overhaul_inbox',  null,                                       null),
    (47, 'idx',   'it_overhaul_inbox',  'it_overhaul_inbox_new_idx',                null),
    (47, 'idx',   'it_overhaul_inbox',  'it_overhaul_inbox_state_recent_idx',       null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_raw_hash_key',           null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_spec_id_fkey',           null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_state_values',           null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_raw_format_values',      null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_charset_values',         null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_done_via_values',        null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_raw_hash_form',          null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_raw_text_len',           null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_text_chars_range',       null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_batch_index_range',      null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_problem_form',           null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_via_form',               null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_lengths',                null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_done_shape',             null),
    (47, 'con',   'it_overhaul_inbox',  'it_overhaul_inbox_void_shape',             null),
    (47, 'trg',   'it_overhaul_inbox',  'it_overhaul_inbox_set_updated_at',         null),
    -- 48 ai_subscription_schema.sql (AI 구독 결제 표 셋 — 검사는 DO 블록으로 더해서 하나씩, 유일·연결은 표와 같이 생기지만 핵심이라 이름까지)
    (48, 'table', 'it_ai_import_batches',  null,                                      null),
    (48, 'con',   'it_ai_import_batches',  'it_ai_import_batches_fingerprint_form',   null),
    (48, 'con',   'it_ai_import_batches',  'it_ai_import_batches_mailboxes_values',   null),
    (48, 'con',   'it_ai_import_batches',  'it_ai_import_batches_period_order',       null),
    (48, 'con',   'it_ai_import_batches',  'it_ai_import_batches_aside_session_len',  null),
    (48, 'con',   'it_ai_import_batches',  'it_ai_import_batches_counts_shape',       null),
    (48, 'con',   'it_ai_import_batches',  'it_ai_import_batches_uploaded_by_len',    null),
    (48, 'table', 'it_ai_receipts',        null,                                      null),
    (48, 'idx',   'it_ai_receipts',        'it_ai_receipts_paid_on_idx',              null),
    (48, 'idx',   'it_ai_receipts',        'it_ai_receipts_state_check_idx',          null),
    (48, 'idx',   'it_ai_receipts',        'it_ai_receipts_vendor_paid_idx',          null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_dedup_key_key',            null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_batch_id_fkey',            null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_dedup_key_len',            null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_source_values',            null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_mailbox_values',           null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_from_domain_form',         null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_subject_len',              null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_vendor_key_form',          null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_vendor_text_len',          null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_product_len',              null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_kind_values',              null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_kind_override_values',     null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_state_values',             null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_check_reasons_form',       null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_receipt_no_len',           null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_currency_form',            null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_total_positive',           null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_amount_text_len',          null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_krw_actual_positive',      null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_seats_range',              null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_card_last4_form',          null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_confidence_values',        null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_edited_fields_form',       null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_void_reason_len',          null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_note_len',                 null),
    (48, 'con',   'it_ai_receipts',        'it_ai_receipts_by_len',                   null),
    (48, 'trg',   'it_ai_receipts',        'it_ai_receipts_set_updated_at',           null),
    (48, 'table', 'it_ai_fx',              null,                                      null),
    (48, 'con',   'it_ai_fx',              'it_ai_fx_key_form',                       null),
    (48, 'con',   'it_ai_fx',              'it_ai_fx_rate_range',                     null),
    (48, 'con',   'it_ai_fx',              'it_ai_fx_set_by_len',                     null),
    (48, 'trg',   'it_ai_fx',              'it_ai_fx_set_updated_at',                 null),
    -- 49 ops_report_schema.sql 블록 A (IT 운영 보고서 표 둘 — 검사는 DO 블록으로 더해서 하나씩, 업체+기간 유일은 표와 같이 생기지만 핵심이라 이름까지)
    (49, 'table', 'it_ops_reports',        null,                                      null),
    (49, 'idx',   'it_ops_reports',        'it_ops_reports_period_idx',               null),
    (49, 'con',   'it_ops_reports',        'it_ops_reports_company_period_key',       null),
    (49, 'con',   'it_ops_reports',        'it_ops_reports_company_key_len',          null),
    (49, 'con',   'it_ops_reports',        'it_ops_reports_company_name_len',         null),
    (49, 'con',   'it_ops_reports',        'it_ops_reports_period_form',              null),
    (49, 'con',   'it_ops_reports',        'it_ops_reports_status_values',            null),
    (49, 'con',   'it_ops_reports',        'it_ops_reports_auto_shape',               null),
    (49, 'con',   'it_ops_reports',        'it_ops_reports_manual_shape',             null),
    (49, 'con',   'it_ops_reports',        'it_ops_reports_rev_range',                null),
    (49, 'con',   'it_ops_reports',        'it_ops_reports_created_via_values',       null),
    (49, 'con',   'it_ops_reports',        'it_ops_reports_by_len',                   null),
    (49, 'trg',   'it_ops_reports',        'it_ops_reports_set_updated_at',           null),
    (49, 'table', 'it_ops_report_runs',    null,                                      null),
    (49, 'idx',   'it_ops_report_runs',    'it_ops_report_runs_one_running',          null),
    (49, 'idx',   'it_ops_report_runs',    'it_ops_report_runs_started_idx',          null),
    (49, 'con',   'it_ops_report_runs',    'it_ops_report_runs_period_form',          null),
    (49, 'con',   'it_ops_report_runs',    'it_ops_report_runs_trigger_values',       null),
    (49, 'con',   'it_ops_report_runs',    'it_ops_report_runs_state_values',         null),
    (49, 'con',   'it_ops_report_runs',    'it_ops_report_runs_counts_shape',         null),
    (49, 'con',   'it_ops_report_runs',    'it_ops_report_runs_error_code_form',      null),
    (49, 'con',   'it_ops_report_runs',    'it_ops_report_runs_error_codes_form',     null),
    (49, 'con',   'it_ops_report_runs',    'it_ops_report_runs_by_len',               null),
    -- 50 ops_report_schema.sql 블록 B (예약 일은 cron.job 표 안의 줄이라 안 봄 — 확장만. 44번을 했으면 ✅ 로 보여도 일이 없을 수 있음 → 블록 B 끝 확인 표)
    (50, 'ext',   null,                    'pg_cron',                                 null),
    (50, 'ext',   null,                    'pg_net',                                  null),
    (50, 'ext',   null,                    'supabase_vault',                          null),
    -- 51 overhaul_specs_schema.sql 블록 E (남의 기기 표시 — add column 으로 더한 칸 셋·검사 넷·색인 하나씩.
    --    우리 기기 같은 날 색인 it_overhaul_specs_asset_day_uq 는 **36번과 같은 이름으로 다시 만들 뿐**이라 36번 줄 그대로 두고 여기엔 안 적음
    --    — 이름만 보는 점검이라 36번은 블록 E 뒤에도 ✅. '남의 기기' 조건이 붙었는지는 이름으로 알 수 없음(줄은 안 읽음 — 필요하면 팀장이 pg_indexes 로 직접)
    (51, 'col',   'it_overhaul_specs',     'device_owner',                            null),
    (51, 'col',   'it_overhaul_specs',     'vendor_name',                             null),
    (51, 'col',   'it_overhaul_specs',     'foreign_key',                             null),
    (51, 'idx',   'it_overhaul_specs',     'it_overhaul_specs_foreign_day_uq',        null),
    (51, 'con',   'it_overhaul_specs',     'it_overhaul_specs_device_owner_values',   null),
    (51, 'con',   'it_overhaul_specs',     'it_overhaul_specs_vendor_owner_match',    null),
    (51, 'con',   'it_overhaul_specs',     'it_overhaul_specs_foreign_key_shape',     null),
    (51, 'con',   'it_overhaul_specs',     'it_overhaul_specs_owner_lengths',         null),
    -- 52 customer_env_schema.sql (고객 환경 파악 표 둘 — 검사는 DO 블록으로 더해서 하나씩)
    (52, 'table', 'it_customer_env',         null,                                    null),
    (52, 'con',   'it_customer_env',         'it_customer_env_company_area_key',      null),
    (52, 'con',   'it_customer_env',         'it_customer_env_company_len',           null),
    (52, 'con',   'it_customer_env',         'it_customer_env_area_values',           null),
    (52, 'con',   'it_customer_env',         'it_customer_env_status_values',         null),
    (52, 'con',   'it_customer_env',         'it_customer_env_override_full',         null),
    (52, 'con',   'it_customer_env',         'it_customer_env_shapes',                null),
    (52, 'con',   'it_customer_env',         'it_customer_env_lengths',               null),
    (52, 'trg',   'it_customer_env',         'it_customer_env_set_updated_at',        null),
    (52, 'table', 'it_customer_env_history', null,                                    null),
    (52, 'con',   'it_customer_env_history', 'it_customer_env_history_shapes',        null),
    (52, 'idx',   'it_customer_env_history', 'it_customer_env_history_company_idx',   null)
),
-- 대상마다 있나 없나(카탈로그만 — 표 안의 줄은 안 읽음)
eval as (
  select w.no, w.kind, w.tbl, w.item, w.needle,
         case w.kind
           when 'fn'      then to_regprocedure('public.set_updated_at()') is not null
           when 'table'   then to_regclass('public.' || w.tbl) is not null
           when 'col'     then exists (select 1 from pg_attribute a
                                        where a.attrelid = to_regclass('public.' || w.tbl)
                                          and a.attname = w.item
                                          and a.attnum > 0
                                          and not a.attisdropped)
           when 'idx'     then exists (select 1 from pg_indexes i
                                        where i.schemaname = 'public'
                                          and i.tablename = w.tbl
                                          and i.indexname = w.item)
           when 'con'     then exists (select 1 from pg_constraint k
                                        where k.conrelid = to_regclass('public.' || w.tbl)
                                          and k.conname = w.item)
           when 'con_has' then exists (select 1 from pg_constraint k
                                        where k.conrelid = to_regclass('public.' || w.tbl)
                                          and k.conname = w.item
                                          and strpos(pg_get_constraintdef(k.oid), w.needle) > 0)
           when 'trg'     then exists (select 1 from pg_trigger g
                                        where g.tgrelid = to_regclass('public.' || w.tbl)
                                          and g.tgname = w.item
                                          and not g.tgisinternal)
           when 'ext'     then exists (select 1 from pg_extension x
                                        where x.extname = w.item)
         end as ok
    from want w
),
-- 없는 것의 이름(표가 통째로 없으면 그 표 한 줄로 묶고, 앞 번호가 만드는 표면 "n번 먼저")
miss as (
  select distinct e.no,
         case
           when e.kind = 'fn'    then '함수 public.set_updated_at()'
           when e.kind = 'ext'   then '확장 ' || e.item || ' 없음'
           when e.kind = 'table' then '표 ' || e.tbl || ' 없음'
           when to_regclass('public.' || e.tbl) is null
             then '표 ' || e.tbl || ' 없음'
                  || coalesce('(' || (select min(w2.no) from want w2
                                       where w2.kind = 'table' and w2.tbl = e.tbl and w2.no <> e.no) || '번 먼저)', '')
           when e.kind = 'col'     then '칸 ' || e.tbl || '.' || e.item
           when e.kind = 'idx'     then '색인 ' || e.item
           when e.kind = 'con'     then '제약 ' || e.item
           when e.kind = 'con_has' then '제약 ' || e.item || ' 에 ' || e.needle || ' 없음'
           when e.kind = 'trg'     then '트리거 ' || e.item
         end as txt,
         case when e.kind in ('fn', 'ext', 'table') or to_regclass('public.' || e.tbl) is null then 0 else 1 end as grp
    from eval e
   where not e.ok
)
select s.no    as "번호",
       s.label as "파일·블록",
       case
         when not exists (select 1 from eval e where e.no = s.no)        then '— 판정 안 함(데이터 파일)'
         when (select bool_and(e.ok) from eval e where e.no = s.no)      then '✅ 됨'
         when (select bool_or(e.ok)  from eval e where e.no = s.no)      then '△ 일부만'
         else '❌ 아직'
       end     as "결과",
       coalesce((select string_agg(m.txt, ', ' order by m.grp, m.txt)
                   from miss m
                  where m.no = s.no), '') as "빠진 것"
  from steps s
 order by s.no;
