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
 * **2026-12-17 켬** — 사용자 승인("둘다해") + integration-rules(연동희) 통과 뒤.
 * 비상 끄기 = 이 줄을 false 로. 이미 시트에 쓴 값은 되돌아가지 않습니다(사람이 시트에서 고침).
 */
export const ITEM_CATALOG_WRITE_ENABLED = true;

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
