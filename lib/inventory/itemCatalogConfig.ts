/**
 * '품목항목' 탭(모델 사전) 쓰기 스위치·탭 이름·칸 자리 — 비상 끄기는 **이 파일 한 줄**.
 * 설계 docs/tasks/2026-12-16-screen-inch-register.md §12.
 *
 * 끄면(=false) 목록·창은 **보기만** 되고 등록·고치기는 시트를 부르기 전에 멈춥니다(키도 안 읽음).
 * 켜는 커밋은 **사용자 승인 뒤 + integration-rules(연동희) 검사 뒤**, 첫 1건은 사용자와 같이 봅니다.
 * (시트 → 앱 DB 이사 ②단계에서 인치가 앱 DB 칸이 되면 이 한 줄로 끕니다)
 */

/**
 * 시트 '품목항목' 에 줄을 쓸 수 있는지.
 * **2026-12-24 끔** — 인치 등록이 앱 사전(`it_model_dict`)으로 옮겨져 **이 길을 부르는 곳이 0곳**이 됐습니다
 *   (사용자 결정 2026-12-18 "구글시트는 연동을 끊을거야"). `itemCatalogSheet.ts` 의 쓰기 두 함수는
 *   되돌릴 때를 위해 **지우지 않고 남겨 뒀습니다** — 부르는 곳만 없앴습니다.
 *   이 줄은 이제 **안전핀**입니다: 누가 그 함수를 다시 부르더라도 시트를 건드리기 전에 멈춥니다.
 * 되돌리기 = true + integration-rules(연동희). 이미 시트에 쓴 값은 그대로 남아 있습니다.
 * (2026-12-17~24 동안은 켜져 있었습니다 — 그때 넣은 줄은 시트 '품목항목' 탭에 있고 담기가 계속 읽어 옵니다)
 */
export const ITEM_CATALOG_WRITE_ENABLED = false;

/** 탭 이름 — IT재고 워크북 안의 모델 사전 탭(시트 ID 는 환경값, 여기엔 없음) */
export const ITEM_CATALOG_TAB = '품목항목';

/**
 * 칸 자리·약속은 순수 파일(itemCatalog.ts)이 원본이고 여기서 다시 내보내기만 합니다
 * — 그 파일은 실행 import 0 이어야 Node 로 바로 시험할 수 있어서입니다.
 */
export {
  ITEM_CATALOG_COLS,
  ITEM_CATALOG_LABELS,
  ITEM_CATALOG_MAX_WRITE_COL,
  ITEM_CATALOG_ROW_WIDTH,
  ITEM_CATALOG_SOURCE,
  ITEM_CATALOG_HEADER_EXACT,
  ITEM_CATALOG_HEADER_PREFIX,
  ITEM_CATALOG_HEADER_SEARCH_ROWS,
  ITEM_CATALOG_CATEGORIES,
} from './itemCatalog';

// ───────── 모델 사전 앱 줄(SQL 순서표 72번 `it_model_dict`) — 2026-12-24 ─────────

/**
 * ③ — **앱 사전 줄을 볼지·쓸지**(설계 docs/tasks/2026-12-18-item-catalog-app-source.md §6).
 * 켜짐 = 앱에서 정한 인치가 시트 사본을 이깁니다(`readModelScreenEntries` 가 앱 줄을 맨 앞에).
 * 비상 끄기 = 이 줄을 false — 시트 사본만 보고, 이미 적은 앱 줄은 **지워지지 않고 남습니다**(다시 켜면 그대로 돎).
 */
export const MODEL_DICT_APP_ROWS = true;

/**
 * ④ — 시트 거울(`it_stock_model_screen`) 줄을 볼지. 거울을 끊는 단계에서 false 로.
 * 지금은 켜 둡니다 — 앱 줄은 사람이 고친 몇 줄뿐이고 나머지는 거울이 원본입니다.
 */
export const MODEL_DICT_USE_MIRROR = true;

/** 앱 사전 표 이름(SQL 순서표 72번 = `supabase/model_dict_schema.sql`) */
export const MODEL_DICT_TABLE = 'it_model_dict';

/** 한 번에 읽는 앱 사전 줄 수 — 사람이 고친 줄만 쌓이므로 수백 줄을 넘지 않습니다 */
export const MODEL_DICT_READ_MAX = 2000;

/** 까닭(why) 글자 수 — DB 검사와 같은 값(넘으면 23514 라 앱이 먼저 거절) */
export const MODEL_DICT_WHY_MAX = 300;

/** 앱 사전 로그 꼬리표 — code·건수·ms 만 찍습니다(모델명·사람 이름·Supabase 오류 글 금지) */
export const MODEL_DICT_LOG_TAG = '[model-dict]';
