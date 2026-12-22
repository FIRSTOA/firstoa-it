/**
 * 영업 확인서 — 판매 확인서를 IT 확인서 리스트(출고 준비)로 넣는 스위치.
 * 순수 상수(import 0줄 — 화면·서버 둘 다 읽음, 비밀 없음). 저장소 관례: lib/withdrawal/config.ts · lib/overhaulSpec/config.ts.
 * 설계 docs/tasks/2026-12-22-sales-confirm-to-it-list.md — 맨 위 §0-답 표 → §0 결정 표 S15 → §3-4.
 *
 * ── 비상 끄기 = SALES_PREP_INCLUDE_SALE 를 false 로 되돌리는 **한 줄** ──
 *   판매 확인서가 다시 목록 '철수·이전·판매' 칩으로 돌아가고 상세 기기 칸이 사라짐.
 *   ④ 에 이미 적어 둔 자산번호·시리얼은 표에 그대로 남음(화면에서만 안 보임 — 다시 켜면 그대로 나옴, R9).
 *   꺼져 있는 동안은 normalize 가 판매 formDoc 를 안 만들고 품목구분도 예전('판매')이라 **지금과 글자까지 같음**.
 *
 * 구글시트·네이버·카톡·works·영업웹에 **쓰는 코드는 이 스위치로 한 줄도 안 바뀜**(조각 1·2 는 읽기·화면뿐).
 * 조각 4(SALES_PREP_SALE_LINK)를 켤 때만 완료 보고를 통해 기존 카톡 `! IT 출고`·IT재고 길로 기기가 더 흐름 → 그때 integration-rules.
 */

/**
 * 조각 1~3 — 퍼스트가 가는 IT 판매 확인서를 '출고 준비 확인서'로(목록·상세·기기 칸).
 * 켜는 커밋은 **사용자 승인 뒤**. 켜면 목록 칩·준비하는 날 숫자·홈 숫자가 한 번 크게 움직임(설계 §2-4).
 */
export const SALES_PREP_INCLUDE_SALE: boolean = false;

/**
 * 'YYYY-MM-DD' — 납품(판매)일이 이 날짜**부터**인 판매만 출고 준비로 봄(사용자 답 A3 "켜는 날부터만").
 * 빈 값이면 날짜 제한 없음(최근 120일 판매가 한꺼번에 들어와 홈 '새로 들어옴'이 크게 튐 — §2-4·R1).
 * 이 값이 있으면 **납품일이 비어 있는 판매도 안 들어옴**(날짜를 모르니 "켜는 날부터"를 못 가림).
 */
export const SALES_PREP_SALE_FROM: string = '';

/**
 * 조각 4 — 출고 준비 일정 짝짓기·완료 보고(카톡 `! IT 출고` · IT재고 위치 `임대중` 까지 닿음).
 * **아직 어느 코드도 이 값을 읽지 않음**(prepLink·prepLinkActions 는 이번 범위 밖 — 설계 §5 조각 4).
 */
export const SALES_PREP_SALE_LINK: boolean = false;
