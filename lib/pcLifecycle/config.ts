/**
 * PC 세대·교체 검토(/pc-lifecycle) — 스위치·기준값 한 곳. 순수(import 없음 — 화면·서버·Node 시험 같이 읽음, 비밀 없음).
 * 설계 docs/tasks/2026-12-15-pc-generation-lifecycle.md — 맨 위 사용자 답(Q1~Q5 추천안)·팀장 결정 → §4 → §5.
 *
 * ── works '납품/교체일' 칸 이름(WORKS_DELIVERY_COLUMN) ──
 *   2026-12-15 팀장 결정: works assets 에서 '납품/교체일'(기기가 그 임대 건에 들어간 날)이 어느 칸인지 아직 모름 → null 로 1차 배포.
 *   null 이면 사용 기간 시작일 = 구매일(입고 대장 구매입고 입고완료일)만, 나머지는 '날짜 없음 — 임대리스트 납품일 칸 확인 전'.
 *   이름 확인 = 화면 맨 아래 `🔍 임대리스트 칸 점검`(읽기만 — works 몇 줄의 **칸 이름과 날짜꼴 여부만**, 값은 안 돌려줌).
 *   확인한 뒤 이 한 줄에 칸 이름(영문 소문자·숫자·밑줄)을 적는 커밋 → 시작일 규칙(구매일 → 처음 나간 날, 처음 나간 날 < 구매일이면 '날짜 안 맞음')이 그대로 돎.
 *   2026-12-15 칸 점검 결과: `delivery_or_replacement_date`(노트북·데스크탑 최근 30줄 전부 날짜꼴) → 채움.
 *   **계약일(contract_date)·첫계약일(first_contract_date)·입력일(entry_date)로 대신하지 말 것** — 교체로 들어간 기기에 고객의 옛 계약일이 붙어
 *   실제보다 훨씬 오래돼 보임(설계 Q1 — 실측 데스크탑 568대 중 333대가 계약일이 더 이름). 칸 이름 꼴이 틀리면 칸 없이 읽음(load.ts).
 *
 * ── 교체 기준(Q2 — 1차는 '기준 미확정') ──
 *   REPLACE_YEARS: 사용 기간이 이 해 수 이상이면 교체 검토(null = 미확정).
 *   REPLACE_GEN_AT_OR_BELOW: 인텔 Core i N세대가 이 숫자 이하면 교체 검토(null = 미확정). 울트라·인텔 Core 1xx·2xx·라이젠·애플은 세대 기준에서 빠짐(연수로만).
 *   둘 다 null 이면 화면은 "교체 기준이 아직 정해지지 않았어요". 화면에서 골라 보는 값은 주소(?years=&gen=)에만 남고 저장하지 않음.
 *   기준이 정해지면 이 두 줄만 고침(SQL 없음).
 */

/** works assets 의 '납품/교체일' 칸 이름 — null = 아직 모름(칸 점검으로 이름 확인 뒤 채움). 계약일·첫계약일·입력일로 대신하지 말 것 */
export const WORKS_DELIVERY_COLUMN: string | null = 'delivery_or_replacement_date';

/** 교체 기준 — 사용 기간(해). null = 미확정 */
export const REPLACE_YEARS: number | null = null;

/** 교체 기준 — 인텔 Core i N세대 이하(인텔 i 세대끼리만 비교). null = 미확정 */
export const REPLACE_GEN_AT_OR_BELOW: number | null = null;

/** 화면에서 골라 볼 수 있는 연수 */
export const REPLACE_YEAR_CHOICES: readonly number[] = [3, 4, 5, 6];

/** 화면에서 골라 볼 수 있는 인텔 세대(…세대 이하) */
export const REPLACE_GEN_CHOICES: readonly number[] = [6, 7, 8, 9, 10, 11, 12];

/** works 칸 이름 꼴(영문 소문자·숫자·밑줄) — 아니면 칸 없이 읽음 */
export const WORKS_COLUMN_NAME_RE = /^[a-z_][a-z0-9_]{0,62}$/;

/** WORKS_DELIVERY_COLUMN 을 꼴 검사해서 돌려줌(null = 안 씀). 계약일류 이름이면 null(대신하지 않음) */
export function worksDeliveryColumn(): string | null {
  const c = WORKS_DELIVERY_COLUMN;
  if (c === null) return null;
  if (!WORKS_COLUMN_NAME_RE.test(c)) return null;
  if (FORBIDDEN_START_COLUMNS.includes(c)) return null;
  return c;
}

/** 시작일로 쓰면 안 되는 works 칸(설계 Q1·§4-5) — 칸 점검 화면도 이 목록으로 "쓰지 않음" 표시 */
export const FORBIDDEN_START_COLUMNS: readonly string[] = ['contract_date', 'first_contract_date', 'entry_date', 'input_date_raw', 'end_date', 'removal_date'];
