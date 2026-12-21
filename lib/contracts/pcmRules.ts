/**
 * PC 유지보수 거래처 창 — 순수 규칙(설계 docs/tasks/2026-12-21-pcm-client-detail.md §3-1·§3-3·§3-4).
 * 화면·서버가 같이 쓸 수 있음. **실행 import 는 순수 파일 넷뿐**(server-only·Supabase·시트 0):
 *   overhaulSpec/config(번호 열쇠·S/N 기본값) · contracts/nameKey(업체 이름 열쇠) · inventory/assetIdDup(번호 아닌 글자) · customerEnv/rules(비밀 글자).
 * 규칙 원본은 **import 만** — 사본을 만들지 말 것.
 *
 * 이름 정리(전화·메일 꼴 거르기)는 서버 액션이 lib/notice/by.ts typedNoticeBy 로 먼저 함 — 그 파일은 끌어오는 것이 많아
 * 화면 묶음이 커지지 않게 여기서는 import 하지 않고 길이·빈칸만 봄(checkPcmChecker).
 *
 * 로그 없음(주소·업체명·자산번호가 섞임). 예시 값은 전부 가짜(OO상사 · 홍길동 · M0001).
 */
import { isGenericSerial, overhaulAssetKey } from '@/lib/overhaulSpec/config';
import { nameKey } from '@/lib/contracts/nameKey';
import { isNoAssetIdText } from '@/lib/inventory/assetIdDup';
import { secretIn } from '@/lib/customerEnv/rules';
import type { PcmAddressGroup, PcmSerialTag, PcmSpec, PcmVendorTag } from './types';

// ───────── 한도(supabase/pcm_visits_schema.sql 검사와 같은 값 — 고치면 둘 다) ─────────

export const PCM_LOG_TAG = '[pcm]';
/** 점검한 사람 이름 */
export const PCM_CHECKER_MAX = 20;
/** 메모 */
export const PCM_MEMO_MAX = 1000;
/** 지움 이유 */
export const PCM_VOID_REASON_MAX = 200;
/** 거래처 이름 사본 */
export const PCM_CLIENT_NAME_MAX = 200;
/** 주소 한 줄(works 원문 정리 뒤) */
export const PCM_ADDRESS_MAX = 300;
/** 목록 줄에 싣는 주소 수 */
export const PCM_LIST_ADDRESSES_MAX = 8;
/** 창에 보여 주는 점검 기록 수 */
export const PCM_VISITS_SHOW_MAX = 50;
/** 점검 날짜 바닥(DB 검사 `visited_on >= '2020-01-01'`) */
export const PCM_DATE_MIN = '2020-01-01';
/** 대수 칸(DB 검사 0~9999) */
export const PCM_UNIT_COUNT_MAX = 9999;
/** 오버홀 기록에 적힌 업체명(오버홀 vendor_name 60자) */
export const PCM_VENDOR_WRITTEN_MAX = 60;

// ───────── 글자 정리 ─────────

const CONTROL = /[\u0000-\u001f\u007f]/g;
const CONTROL_KEEP_NL = /[\u0000-\u0009\u000b-\u001f\u007f]/g;

/** 코드포인트 기준으로 자름(DB char_length 와 같은 셈) */
export function cutChars(s: string, max: number): string {
  const a = Array.from(s);
  return a.length > max ? a.slice(0, max).join('') : s;
}

const charLen = (s: string) => Array.from(s).length;

/** 한 줄 글자 — 제어 글자 → 빈칸 · 겹친 빈칸 하나 · 앞뒤 자름 · max 자 */
export function cleanPcmLine(v: unknown, max: number): string {
  if (v === null || v === undefined) return '';
  return cutChars(String(v).replace(CONTROL, ' ').replace(/\s+/g, ' ').trim(), max);
}

/** works 주소 한 칸 정리(300자) — 외부AS gapSource 와 같은 정리 */
export function cleanPcmAddress(v: unknown): string {
  return cleanPcmLine(v, PCM_ADDRESS_MAX);
}

/** works 주소 = address_raw → 비면 delivery_address_basic(외부AS gapSource.addressOf 와 같은 차례) */
export function pcmAddressOf(addressRaw: unknown, deliveryBasic: unknown): string {
  return cleanPcmAddress(addressRaw) || cleanPcmAddress(deliveryBasic);
}

/** 앞 우편번호 — `(12345)`·`[123-456]`·`12345 `·`123-456 ` */
const POSTAL_HEAD = /^(?:[[(（【]\s*\d{3}-?\d{2,3}\s*[\])）】]\s*|\d{5}(?:-\d{1,3})?\s+|\d{3}-\d{3}\s+)/;

/** 같은 주소 판정 열쇠 — 앞 우편번호 뗌 · 빈칸 전부 지움 · NFKC · 소문자. 빈 주소는 '' */
export function pcmAddressKey(address: string): string {
  const s = String(address ?? '').normalize('NFKC').trim().replace(POSTAL_HEAD, '');
  return s.replace(/\s+/g, '').toLowerCase();
}

/**
 * 줄들을 주소별로 묶음 — 많은 차례(같으면 먼저 나온 차례), **주소가 빈 줄은 address '' 한 묶음으로 맨 뒤**.
 * 묶음의 보이는 주소 = 그 묶음 안에서 가장 많이 나온 원래 글자(같으면 먼저 나온 것). sites = 그 주소 줄의 현장(나온 차례, 빈칸 뺌).
 */
export function groupPcmAddresses(lines: readonly { address: string; siteName: string }[]): PcmAddressGroup[] {
  type Acc = { first: number; count: number; texts: Map<string, number>; sites: string[] };
  const byKey = new Map<string, Acc>();
  lines.forEach((l, i) => {
    const text = cleanPcmAddress(l.address);
    const key = pcmAddressKey(text);
    let acc = byKey.get(key);
    if (!acc) {
      acc = { first: i, count: 0, texts: new Map(), sites: [] };
      byKey.set(key, acc);
    }
    acc.count += 1;
    if (text) acc.texts.set(text, (acc.texts.get(text) ?? 0) + 1);
    const site = cleanPcmLine(l.siteName, 200);
    // works 현장 칸의 '-' 같은 빈 표시는 현장으로 안 봄(목록 PcmClientList.realSites 와 같은 기준)
    if (site && !/^[-–—.·\s]+$/.test(site) && !acc.sites.includes(site)) acc.sites.push(site);
  });
  const out = [...byKey.entries()].map(([key, acc]) => {
    let best = '';
    let bestN = 0;
    for (const [t, n] of acc.texts) {
      if (n > bestN) {
        best = t;
        bestN = n;
      }
    }
    return { key, first: acc.first, group: { address: key ? best : '', sites: acc.sites, count: acc.count } };
  });
  out.sort((a, b) => {
    if (!a.key !== !b.key) return a.key ? -1 : 1; // 빈 주소 맨 뒤
    return b.group.count - a.group.count || a.first - b.first;
  });
  return out.map((x) => x.group);
}

/** 목록 줄용 — 주소(빈 것 뺌, 많은 차례, 최대 8) + 서로 다른 주소 수 */
export function summarizePcmAddresses(lines: readonly { address: string; siteName: string }[]): { addresses: string[]; addressCount: number } {
  const groups = groupPcmAddresses(lines).filter((g) => g.address);
  return { addresses: groups.slice(0, PCM_LIST_ADDRESSES_MAX).map((g) => g.address), addressCount: groups.length };
}

// ───────── 입력 검사(서버가 화면 값을 다시 봄) ─────────

export type PcmCheck<T> = { ok: true; value: T } | { ok: false; error: string };

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 점검 날짜 — YYYY-MM-DD · 달력에 있는 날 · 2020-01-01 이후 · **오늘(한국, 인자) 이후 거절** */
export function checkPcmVisitDate(v: unknown, todayYmd: string): PcmCheck<string> {
  const s = typeof v === 'string' ? v.trim() : '';
  const m = YMD.exec(s);
  if (!m) return { ok: false, error: '점검 날짜를 골라 주세요(예: 2026-12-21).' };
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return { ok: false, error: '점검 날짜가 달력에 없는 날이에요.' };
  }
  if (s < PCM_DATE_MIN) return { ok: false, error: '점검 날짜가 너무 옛날이에요(2020-01-01 이후만).' };
  if (YMD.test(todayYmd) && s > todayYmd) return { ok: false, error: '앞날로는 적을 수 없어요 — 점검한 날을 골라 주세요.' };
  return { ok: true, value: s };
}

/** 점검한 사람 — 정리 뒤 빈 글자면 거절, 20자로 자름(서버가 typedNoticeBy 로 먼저 거른 값을 넘김) */
export function checkPcmChecker(v: unknown): PcmCheck<string> {
  const s = cutChars(cleanPcmLine(v, 200), PCM_CHECKER_MAX);
  if (!s) return { ok: false, error: '점검한 사람 이름을 적어 주세요.' };
  return { ok: true, value: s };
}

/** 메모 — 줄바꿈은 살림(\r\n → \n), 그 밖 제어 글자는 빈칸, 앞뒤 자름. 1,000자 넘으면 거절(자르지 않음) · 라이선스 키·비밀번호 꼴이면 거절 */
export function checkPcmMemo(v: unknown): PcmCheck<string> {
  const raw = v === null || v === undefined ? '' : String(v);
  const s = raw
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_KEEP_NL, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (charLen(s) > PCM_MEMO_MAX) return { ok: false, error: `메모가 너무 길어요(${PCM_MEMO_MAX.toLocaleString('ko-KR')}자까지).` };
  const secret = secretIn(s);
  if (secret) return { ok: false, error: `메모에 ${secret}처럼 보이는 글자가 있어요 — 그 부분은 빼고 적어 주세요.` };
  return { ok: true, value: s };
}

/** 지움 이유 — 빈 글자 금지 · 200자 넘으면 거절 */
export function checkPcmVoidReason(v: unknown): PcmCheck<string> {
  const s = cleanPcmLine(v, 10_000);
  if (!s) return { ok: false, error: '지우는 이유를 골라 주세요.' };
  if (charLen(s) > PCM_VOID_REASON_MAX) return { ok: false, error: `이유가 너무 길어요(${PCM_VOID_REASON_MAX}자까지).` };
  return { ok: true, value: s };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** uuid 꼴만(소문자로 돌려줌), 아니면 null */
export function parsePcmUuid(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  return UUID.test(s) ? s : null;
}

// ───────── 사양(오버홀 기록) 맞추기 ─────────

/** works 자산번호 → 오버홀 기록 찾는 열쇠. 빈칸·번호 아닌 글자(미부착 같은 말)는 '' = 안 찾음 */
export function pcmAssetLookupKey(assetCode: string): string {
  const s = String(assetCode ?? '').trim();
  if (!s || isNoAssetIdText(s)) return '';
  return overhaulAssetKey(s);
}

/** S/N 비교 글자 — 기본값 S/N('Default string' 등)은 빈 것으로 */
function serialKey(v: string): string {
  const s = String(v ?? '').trim();
  if (!s || isGenericSerial(s)) return '';
  return overhaulAssetKey(s);
}

/** works S/N ↔ 기록 S/N: 한쪽이라도 비면(또는 기본값) unknown · 같으면 same · 다르면 diff(사양 칸을 비움) */
export function pcmSerialTag(worksSerial: string, recordSerial: string): PcmSerialTag {
  const a = serialKey(worksSerial);
  const b = serialKey(recordSerial);
  if (!a || !b) return 'unknown';
  return a === b ? 'same' : 'diff';
}

/**
 * 업체 꼬리표 — 남의 기기(foreign) 기록에 적힌 업체명 열쇠가 거래처 이름 열쇠들(저장 이름·별칭·works 이름) 중 하나와 같으면 same,
 * foreign 인데 다르면 other(적힌 이름을 같이 돌려줌), 우리 기기(ours — 업체명 없이 올린 기록)면 none.
 */
export function pcmVendorTag(
  record: { device_owner: string; vendor_name: string },
  clientNameKeys: ReadonlySet<string>,
): { tag: PcmVendorTag; written: string } {
  if (record.device_owner !== 'foreign') return { tag: 'none', written: '' };
  const written = cleanPcmLine(record.vendor_name, PCM_VENDOR_WRITTEN_MAX);
  const key = nameKey(written);
  if (key && clientNameKeys.has(key)) return { tag: 'same', written: '' };
  return { tag: 'other', written };
}

/** 오버홀 기록 중 이 화면이 쓰는 칸(lib/overhaulSpec/store.ts OverhaulPcmViewRow 와 같은 모양 — 타입만 맞춤) */
export type PcmRecordLike = {
  id: string;
  asset_key: string;
  device_owner: string;
  vendor_name: string;
  overhaul_date: string | null;
  gubun: string;
  spec_label: string;
  serial_raw: string;
  created_at: string;
};

/** a 가 b 보다 새 기록인가 — 오버홀 날짜(없으면 가장 옛날) → 적은 때 */
function newer(a: PcmRecordLike, b: PcmRecordLike): boolean {
  const da = a.overhaul_date ?? '';
  const db = b.overhaul_date ?? '';
  if (da !== db) return da > db;
  return String(a.created_at ?? '') > String(b.created_at ?? '');
}

/** 번호 열쇠마다 가장 새 기록 하나 */
export function latestPcmRecords<R extends PcmRecordLike>(rows: readonly R[]): Map<string, R> {
  const out = new Map<string, R>();
  for (const r of rows) {
    if (!r.asset_key) continue;
    const cur = out.get(r.asset_key);
    if (!cur || newer(r, cur)) out.set(r.asset_key, r);
  }
  return out;
}

/** 기기 한 대의 사양 칸 — S/N 이 다르면 요약 사양을 비움(다른 기기일 수 있음) */
export function buildPcmSpec(record: PcmRecordLike, worksSerial: string, clientNameKeys: ReadonlySet<string>): PcmSpec {
  const serialTag = pcmSerialTag(worksSerial, record.serial_raw);
  const vendor = pcmVendorTag(record, clientNameKeys);
  return {
    gubun: serialTag === 'diff' ? '' : cleanPcmLine(record.gubun, 60),
    specLabel: serialTag === 'diff' ? '' : cleanPcmLine(record.spec_label, 200),
    overhaulDate: String(record.overhaul_date ?? '').slice(0, 10),
    vendorTag: vendor.tag,
    vendorWritten: vendor.written,
    serialTag,
  };
}

// ───────── 집계(화면 칩용) ─────────

/** 모델별 대수(많은 차례, 같으면 이름 차례). 모델이 빈 줄은 '(모델 없음)' */
export function countPcmModels(lines: readonly { modelName: string }[]): { name: string; count: number }[] {
  const m = new Map<string, number>();
  for (const l of lines) {
    const k = cleanPcmLine(l.modelName, 200) || '(모델 없음)';
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'));
}

/**
 * 사양별 대수 — specs 가 null(못 읽음)이면 빈 목록. 사양이 없는 줄 = '사양 기록 없음', S/N 다름으로 비운 줄 = 'S/N 다름'.
 * lines 는 assetId 를 가진 줄, specs 열쇠 = String(assetId).
 */
export function countPcmSpecs(
  lines: readonly { assetId: number }[],
  specs: Readonly<Record<string, PcmSpec>> | null,
): { name: string; count: number }[] {
  if (!specs) return [];
  const m = new Map<string, number>();
  for (const l of lines) {
    const s = specs[String(l.assetId)];
    const k = !s ? '사양 기록 없음' : s.serialTag === 'diff' ? 'S/N 다름' : s.specLabel || '사양 기록 없음';
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'));
}

/** 순번 차례(숫자로 읽히면 숫자 차례) */
export function comparePcmSeq(a: string, b: string): number {
  return String(a ?? '').localeCompare(String(b ?? ''), 'ko', { numeric: true });
}
