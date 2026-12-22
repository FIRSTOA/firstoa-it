import 'server-only';

/**
 * IT 재고 — **새 기기를 만들기 전에 "앱 DB 에도 그 자산번호가 있나" 보기**(③단계 W-F0, 2026-12-20).
 * 설계 `docs/tasks/2026-12-19-inventory-write-to-db.md` §4 W-F("겹친 자산번호 막기 = 앱 쓰기 길에서" W13).
 *
 * ── 왜 필요한가(검사실 연동희가 찾은 구멍 둘) ──
 *  ⓐ **W-G 로 앱에서 자산번호를 바꾸면 구글시트에는 옛 번호가 그대로** 남습니다. 그 **새 번호**로 기기를 등록하면
 *     `createAssetInSheet` 의 중복 검사(시트 색인 `rowByAssetId`)가 못 잡아 **시트에도 앱 DB 에도 줄이 하나 더** 생깁니다.
 *  ⓑ **W-E2 로 앱에서 지운 줄은 시트에 남습니다**(일부러 — 시트 줄을 지우면 아래 줄 번호가 밀림).
 *     그래서 같은 번호로 다시 등록하면 시트 검사가 "이미 존재하는 자산번호예요."로 **잘못 거절**합니다.
 *     여기서는 **앱에서 지운 줄을 "없음"으로** 보므로(읽기 쪽 `readLiveAssetIdRows` 가 걸러 줌) 다시 등록할 수 있습니다.
 *
 * ── 지키는 것 ──
 *  · **스위치가 꺼져 있으면 첫 줄에서 돌아옵니다**(Supabase 왕복 0 — 예전과 글자까지 같음).
 *  · **읽기가 실패하거나 표·칸이 없으면 "없음"으로 보지 않고 막습니다** — 모르는 채로 만들면 중복 줄이 생깁니다.
 *  · 이미 있으면 글자가 **`'이미 존재하는 자산번호예요.'` 그대로** — `lib/inventory/rentalGapRegister.ts` 가
 *    `createAssetInSheet` 가 던지는 **그 글자**로 '이미 있음'을 가립니다(한 글자도 바꾸지 말 것).
 *  · 바깥(구글시트·네이버·카톡·works)을 **부르지 않습니다**. Supabase 읽기 한 번뿐이고 **쓰기는 0** 입니다.
 *  · 로그는 code 만(자산번호·모델·업체명 금지).
 *
 * ── 붙이지 않는 곳 ──
 *  **품목 바꾸기**(`sheets.ts moveRowToCategory` — 같은 번호를 다른 탭으로 옮김)에는 붙이면 안 됩니다.
 *  옮길 그 기기 자신이 "이미 있는 번호"로 잡혀 늘 거절됩니다(품목 바꾸기는 `moveCategory.ts` 가 따로 — 2026-12-22 켬, 그 길은 `createGuard` 대신 `insertAppStockAsset({ignoreIds})` 로 자기 줄을 뺍니다).
 */
import { dupAssetKey } from './assetIdDup';
import { readLiveAssetIdRows } from './assetStore';
import { INVENTORY_CREATE_DB_GUARD, INVENTORY_WRITE_LOG_TAG } from './config';

/**
 * ★ `lib/inventory/sheets.ts createAssetInSheet` 이 던지는 글자와 **똑같아야 합니다**
 *   (`rentalGapRegister.DUPLICATE_MESSAGE` 가 이 글자로 '이미 있음'을 가립니다).
 */
export const CREATE_DUPLICATE_MESSAGE = '이미 존재하는 자산번호예요.';

/** 못 살펴봤을 때 — "없음"으로 보지 않고 막습니다(모르는 채로 만들면 중복 줄) */
const READ_FAIL_MESSAGE =
  '그 자산번호가 이미 있는지 확인하지 못했어요 — 아무것도 안 만들었어요. 잠시 뒤 다시 해 주세요.';
const NO_TABLE_MESSAGE =
  'IT재고 표(앱 DB)가 아직 준비되지 않았어요 — SQL 67번을 먼저 해 주세요. 아무것도 안 만들었어요.';

export type CreateGuardBlock = { code: 'no_table' | 'read_failed'; message: string };

export type CreateGuardResult =
  /** 스위치가 꺼짐 — 아무것도 안 봤습니다(앱 DB 를 한 번도 안 읽음) */
  | { kind: 'off' }
  /** 살펴봄 — `taken` 에 든 **느슨한 열쇠**(`dupAssetKey`)는 앱 DB 에 살아 있는 줄이 있습니다 */
  | { kind: 'ok'; taken: ReadonlySet<string>; where: ReadonlyMap<string, string> }
  /** 못 살펴봄 — 부르는 쪽이 **만들지 말아야** 합니다 */
  | { kind: 'blocked'; code: CreateGuardBlock['code']; message: string };

/** 번호를 묶는 열쇠 — 규칙은 `./assetIdDup` 한 곳(사본 금지) */
export const createGuardKey = dupAssetKey;

/**
 * 자산번호 여러 개를 **한 번에** 살펴봅니다(묶음 등록용 — 기기마다 왕복이 늘지 않게).
 * 돌려주는 `taken` 은 **느슨한 열쇠**(`createGuardKey`) 집합이고, `where` 는 열쇠 → 품목(안내 글용)입니다.
 */
export async function checkNewAssetIds(assetIds: readonly string[]): Promise<CreateGuardResult> {
  if (!INVENTORY_CREATE_DB_GUARD) return { kind: 'off' };

  const wantKeys = new Set<string>();
  const texts: string[] = [];
  for (const raw of assetIds) {
    const text = String(raw ?? '').trim();
    if (!text) continue;
    const key = createGuardKey(text);
    if (!key || wantKeys.has(key)) continue;
    wantKeys.add(key);
    texts.push(text);
  }
  if (!texts.length) return { kind: 'ok', taken: new Set(), where: new Map() };

  const read = await readLiveAssetIdRows(texts);
  if (read.kind === 'no_table') {
    console.warn(`${INVENTORY_WRITE_LOG_TAG} code=create_guard_no_table`);
    return { kind: 'blocked', code: 'no_table', message: NO_TABLE_MESSAGE };
  }
  if (read.kind !== 'ok') {
    console.warn(`${INVENTORY_WRITE_LOG_TAG} code=create_guard_read_failed pg=${read.code}`);
    return { kind: 'blocked', code: 'read_failed', message: READ_FAIL_MESSAGE };
  }

  const taken = new Set<string>();
  const where = new Map<string, string>();
  for (const row of read.rows) {
    const key = createGuardKey(row.assetId);
    if (!key || !wantKeys.has(key)) continue;
    taken.add(key);
    if (!where.has(key)) where.set(key, row.category);
  }
  return { kind: 'ok', taken, where };
}

/**
 * 한 대짜리 — **만들면 안 되는 까닭(사람이 읽을 글)** 또는 `null`(만들어도 됨).
 * 스위치가 꺼져 있으면 앱 DB 를 **한 번도 안 읽고** 바로 `null` 입니다.
 */
export async function newAssetIdProblem(assetId: string): Promise<string | null> {
  const text = String(assetId ?? '').trim();
  if (!text) return null; // 빈 번호는 부르는 쪽(validate)이 이미 막습니다
  const res = await checkNewAssetIds([text]);
  if (res.kind === 'off') return null;
  if (res.kind === 'blocked') return res.message;
  return res.taken.has(createGuardKey(text)) ? CREATE_DUPLICATE_MESSAGE : null;
}
