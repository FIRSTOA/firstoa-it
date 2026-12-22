/**
 * 오버홀 사양 — 붙여 넣은 글을 기기별 조각으로 나누기(M2·M3) + 원문 판·원문 속 자산번호·원문 속 업체명.
 * 순수(실행 import 는 같은 폴더 config.ts·owner.ts 만 — 둘 다 순수, 화면·서버·Node 시험 같이). 로그 없음(원문에 직원 이름·호스트네임이 섞일 수 있음).
 * 설계 docs/tasks/2026-12-10-spec-paste-overhaul.md §A M2·M3, §0-3.
 *
 * 나누기 규칙(M3): 줄바꿈 정리(CRLF → LF) 뒤, 줄 하나가 머리말이면 새 조각 시작.
 *   머리말 = `[자산번호]` · `[호스트네임…]`(`[호스트네임 (PC 이름)]` 포함) · `--- PC 정보 보고서 ---`
 *   (시트 칸을 복사하면 앞에 `"` 가 붙으므로 줄 앞 `"` 하나는 봐줌. 실측 2026-12-10: 1,047줄 중 `[자산번호]`와 `[호스트네임]`이 한 원문에 같이 있는 줄 0)
 *   첫 머리말 앞 글 = 'headless' 조각(못 읽음 — 보여 주기만, 저장 안 함). 단 빈 줄·`ECHO is off.`·따옴표만 있는 글(수집 스크립트 잡음)은 조각을 만들지 않음.
 * 한도(M2 — config): 전체 400KB(UTF-8) 넘음·조각 40개 넘음·빈 글 = ok:false. 조각 하나 20,000자 넘음 = 그 조각만 tooLong(저장 안 함).
 * 조각 원문은 overhaulRawCanonical(config — raw_hash·raw_text 재료, 바꾸지 말 것)을 거친 글.
 */
import {
  OVERHAUL_FIELD_MAX,
  OVERHAUL_PASTE_DATE_PAST_DAYS,
  OVERHAUL_PASTE_MAX_BLOCKS,
  OVERHAUL_PASTE_MAX_BYTES,
  overhaulAssetKey,
  overhaulRawCanonical,
} from './config';
import type { OverhaulRawFormat } from './config';
import { cleanVendorName } from './owner';
import type { PasteBlock, PasteFormat, PasteSplitResult } from './types';

// ───────── 머리말 ─────────

/** 새 판 머리말 `[자산번호]` */
const HEAD_NEW_RE = /^\s*"?\s*\[\s*자산번호\s*\]\s*$/;
/** 호스트네임 판 머리말 `[호스트네임]`·`[호스트네임 (PC 이름)]` */
const HEAD_HOST_RE = /^\s*"?\s*\[\s*호스트네임[^\]]*\]\s*$/;
/** 옛 판 머리말 `--- PC 정보 보고서 ---`(앞 `-` 가 덜 복사된 줄도) */
const HEAD_OLD_RE = /^\s*"?\s*-*\s*PC\s*정보\s*보고서\s*-+\s*$/;
/** 수집 스크립트 잡음 줄(조각 앞에 끼는 것) — 빈 줄·`ECHO is off.`·따옴표만 */
const NOISE_LINE_RE = /^\s*(?:"+|ECHO is (?:off|on)\.?)?\s*$/i;
/**
 * 옛 판 블록 머리말 줄 — 줄 전체가 `이름:`(값 없음, `OS:`·`CPU:`·`메인보드:`·`호스트네임:` …). parse.ts 블록 나누기와 아래 옛 판 자산번호가 같이 씀.
 * 옛 판 값 줄은 늘 `키=값`(wmic /format:list — 실측 116줄 전부)이라 값 줄과 안 헷갈림. 새 판(`Key : value`)엔 쓰지 않음.
 */
export const OLD_SECTION_HEAD_RE = /^\s*"?\s*([^\s=:"[\]][^=:"[\]]{0,29}?)\s*:\s*$/;

/** 줄 하나가 머리말이면 그 판, 아니면 null */
export function headerFormatOfLine(line: string): Exclude<OverhaulRawFormat, 'other' | 'none'> | null {
  const l = String(line ?? '');
  if (HEAD_NEW_RE.test(l)) return 'new';
  if (HEAD_HOST_RE.test(l)) return 'hostname';
  if (HEAD_OLD_RE.test(l)) return 'old';
  return null;
}

/**
 * 원문 한 덩어리의 판(시트 N 칸·붙여넣기 조각 공용). 앞쪽 잡음 줄(빈 줄·ECHO·따옴표)을 건너뛴 첫 줄이 머리말이면 그 판,
 * 아니어도 `PC 정보 보고서` 줄이 어디든 있으면 'old'(실측 옛 판 115줄 전부), 그 밖 'other', 빈 글 'none'.
 */
export function rawFormatOf(text: string): OverhaulRawFormat {
  const t = overhaulRawCanonical(text);
  if (!t) return 'none';
  const lines = t.split('\n');
  for (const line of lines) {
    if (NOISE_LINE_RE.test(line)) continue;
    const f = headerFormatOfLine(line);
    if (f) return f;
    break;
  }
  return lines.some((l) => HEAD_OLD_RE.test(l)) ? 'old' : 'other';
}

// ───────── 원문 속 자산번호 ─────────

/** 자산번호 꼴(실측: 영문 1자 + 숫자 4자가 1,039/1,047 — 넉넉히 영문 1~3자 + 숫자 3~6자, 하이픈 하나 허용) */
const ASSET_ID_LIKE_RE = /^[A-Za-z]{1,3}-?\d{3,6}$/;

/** 자산번호 꼴인지(호스트네임을 자산번호로 볼지 — `DESKTOP-…` 같은 컴퓨터 이름은 아님) */
export function looksLikeAssetId(v: string): boolean {
  return ASSET_ID_LIKE_RE.test(String(v ?? '').normalize('NFKC').trim());
}

/** `[이름]` 블록 첫 값 줄(앞뒤 공백·따옴표 뗌) — 없으면 '' */
function firstLineOfBlock(lines: string[], nameRe: RegExp): string {
  let inBlock = false;
  for (const line of lines) {
    const m = /^\s*"?\s*\[([^\]]+)\]\s*$/.exec(line);
    if (m) {
      if (inBlock) return '';
      inBlock = nameRe.test(m[1].replace(/\s+/g, ' ').trim());
      continue;
    }
    if (!inBlock) continue;
    const v = line.replace(/^[\s"]+|[\s"]+$/g, '');
    if (v) return v;
  }
  return '';
}

/**
 * 원문 속 자산번호(PasteBlock.rawAssetId·ParsedRaw.rawAssetId 같은 규칙):
 *  새 판 = `[자산번호]` 블록 첫 줄 그대로(꼴 검사 없음 — 사람이 적은 번호).
 *  호스트네임 판 = `[호스트네임]` 첫 줄이 자산번호 꼴일 때만(실측 218/218 이 자산번호 — 컴퓨터 이름이 다른 PC 는 '').
 *  옛 판 = `호스트네임:` 값이 자산번호 꼴일 때만 — 값은 같은 줄, 비었으면 다음 빈 줄 아닌 줄(옛 스크립트는 다음 줄에 씀 — 실측 116/116,
 *    그 줄이 `이름:` 머리말이면 값 없음). 그 밖 ''. 길이는 OVERHAUL_FIELD_MAX.raw_asset_id 까지(넘으면 '').
 *  (2026-12-10 고침: 같은 줄만 봐서 옛 판은 늘 '' — 붙여 넣을 때마다 자산번호를 손으로 적어야 했음.
 *   시트 옛 판 116줄은 B 가 전부 차 있어 시트 줄 지문·들여오기 자산번호는 안 바뀜을 확인함)
 */
export function rawAssetIdOf(text: string, format?: OverhaulRawFormat): string {
  const t = overhaulRawCanonical(text);
  const fmt = format ?? rawFormatOf(t);
  const lines = t.split('\n');
  let v = '';
  if (fmt === 'new') v = firstLineOfBlock(lines, /^자산번호$/);
  else if (fmt === 'hostname') {
    const h = firstLineOfBlock(lines, /^호스트네임/);
    v = looksLikeAssetId(h) ? h : '';
  } else if (fmt === 'old') {
    for (let i = 0; i < lines.length; i++) {
      const m = /^\s*호스트네임\s*[:=]\s*(.*)$/.exec(lines[i]);
      if (m) {
        let h = m[1].trim();
        if (!h) {
          const next = lines.slice(i + 1).find((l) => l.trim() !== '') ?? '';
          h = OLD_SECTION_HEAD_RE.test(next) ? '' : next.replace(/^[\s"]+|[\s"]+$/g, '');
        }
        v = looksLikeAssetId(h) ? h : '';
        break;
      }
    }
  }
  v = v.normalize('NFKC').trim();
  return v.length <= OVERHAUL_FIELD_MAX.raw_asset_id ? v : '';
}

// ───────── 원문 속 업체명(남의 기기 — 2026-12-16) ─────────

/**
 * 원문 속 업체명 = `[업체명]` 블록 첫 값 줄(설계 docs/tasks/2026-12-16-overhaul-foreign-device.md §5-4).
 * 수집 스크립트가 "우리 자산이 아니면 적어 주세요"에 적은 글이 여기로 올라옵니다 — 값이 있으면 **남의 기기**(owner.ts decideOwner).
 *
 * **블록 이름으로만** 찾으므로 세 판(새 판·호스트네임 판·옛 판) 어디에 끼워 넣어도 똑같이 읽힙니다
 * (`[업체명]` 은 조각을 가르는 머리말이 아니고 — headerFormatOfLine — 부품 블록 이름(parse.ts BLOCK_NAMES)에도,
 *  옛 판 머리말(OLD_SECTION_HEAD_RE)에도 안 걸립니다 → **자산번호·조각 나누기·지문은 한 글자도 안 바뀜**).
 * format 은 rawAssetIdOf 와 같은 꼴로 부르라고 받아 둡니다(판과 상관없이 같은 규칙 — 원문이 없을 때만 바로 '').
 */
export function rawVendorOf(text: string, format?: OverhaulRawFormat): string {
  if (format === 'none') return '';
  const lines = overhaulRawCanonical(text).split('\n');
  return cleanVendorName(firstLineOfBlock(lines, /^업체명$/));
}

// ───────── 원문 속 작업자(2026-12-22) ─────────

/**
 * 원문 속 작업자 이니셜 = `[작업자]` 블록 첫 값 줄. 수집 스크립트(.bat)가 "오버홀 작업자"에 적은 값이 여기로 올라옵니다.
 *
 * `[업체명]` 과 **똑같이** 블록 이름으로만 찾으므로 세 판 어디에 끼워 넣어도 읽히고, 조각을 가르는 머리말
 * (headerFormatOfLine)·부품 블록 이름(parse.ts BLOCK_NAMES)·옛 판 머리말(OLD_SECTION_HEAD_RE) 어디에도 안 걸립니다
 * → **자산번호·조각 나누기·지문(raw_hash)은 한 글자도 안 바뀜**.
 *
 * 영문 소문자만 대문자로 바꿉니다(`kjs` → `KJS` — 스크립트의 ToUpper 와 같은 결). 한글 이름은 그대로 둡니다.
 * 너무 길면(OVERHAUL_FIELD_MAX.worker) 자르지 않고 ''(사람이 화면에서 적게 — 조용히 잘린 이름을 남기지 않음).
 */
export function rawWorkerOf(text: string, format?: OverhaulRawFormat): string {
  if (format === 'none') return '';
  const lines = overhaulRawCanonical(text).split('\n');
  const v = firstLineOfBlock(lines, /^작업자$/)
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[a-z]/g, (c) => c.toUpperCase());
  return v.length <= OVERHAUL_FIELD_MAX.worker ? v : '';
}

// ───────── 나누기 ─────────

/** UTF-8 바이트 수(TextEncoder 없이 — 어디서나 같은 값) */
export function utf8Bytes(text: string): number {
  let n = 0;
  for (const ch of String(text ?? '')) {
    const c = ch.codePointAt(0) ?? 0;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

function isNoiseOnly(lines: string[]): boolean {
  return lines.every((l) => NOISE_LINE_RE.test(l));
}

/**
 * 붙여 넣은 글 → 조각들(M3). 서버는 [저장] 때 이 함수로 **다시 나눔**(화면이 보낸 결과를 믿지 않음 — M4).
 * 같은 글이면 같은 조각·같은 index(순수·결정적).
 */
export function splitOverhaulPaste(text: string): PasteSplitResult {
  const raw = String(text ?? '');
  if (utf8Bytes(raw) > OVERHAUL_PASTE_MAX_BYTES) {
    return {
      ok: false,
      code: 'too_big',
      message: `붙여 넣은 글이 너무 길어요(${Math.round(OVERHAUL_PASTE_MAX_BYTES / 1024)}KB까지) — 나눠서 붙여 넣어 주세요`,
    };
  }
  const lines = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (lines.every((l) => l.trim() === '')) {
    return { ok: false, code: 'empty', message: '붙여 넣은 글이 없어요' };
  }

  const groups: { format: PasteFormat; lines: string[] }[] = [];
  let cur: { format: PasteFormat; lines: string[] } = { format: 'headless', lines: [] };
  for (const line of lines) {
    const f = headerFormatOfLine(line);
    if (f) {
      groups.push(cur);
      cur = { format: f, lines: [line] };
    } else {
      cur.lines.push(line);
    }
  }
  groups.push(cur);

  const kept = groups.filter((g) => !(g.format === 'headless' && isNoiseOnly(g.lines)));
  if (!kept.length) return { ok: false, code: 'empty', message: '붙여 넣은 글이 없어요' };
  if (kept.length > OVERHAUL_PASTE_MAX_BLOCKS) {
    return {
      ok: false,
      code: 'too_many',
      message: `한 번에 ${OVERHAUL_PASTE_MAX_BLOCKS}대까지예요(지금 ${kept.length}조각) — 나눠서 붙여 넣어 주세요`,
    };
  }

  const blocks: PasteBlock[] = kept.map((g, index) => {
    const canonical = overhaulRawCanonical(g.lines.join('\n'));
    const fmt: PasteFormat = g.format;
    return {
      index,
      format: fmt,
      text: canonical,
      rawAssetId: fmt === 'headless' ? '' : rawAssetIdOf(canonical, fmt),
      tooLong: canonical.length > OVERHAUL_FIELD_MAX.raw_text,
    };
  });
  return { ok: true, blocks };
}

// ───────── 묶음 칸(날짜·작업자 — M2) ─────────

/**
 * 붙여넣기 오버홀 날짜 검사(M2 — 오늘·30일 전~오늘, 한국 날짜). today = 'YYYY-MM-DD'(부르는 쪽이 KST 로).
 * 맞으면 null, 아니면 쉬운 말.
 */
export function checkPasteDate(date: string, today: string): string | null {
  const d = String(date ?? '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return '오버홀 날짜를 골라 주세요';
  const [y, mo, da] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const real = new Date(Date.UTC(y, mo - 1, da)).toISOString().slice(0, 10);
  if (real !== d) return '오버홀 날짜가 달력에 없는 날이에요';
  if (d > today) return '오버홀 날짜는 오늘보다 뒤일 수 없어요';
  const [ty, tm, td] = today.split('-').map(Number);
  const earliest = new Date(Date.UTC(ty, tm - 1, td - OVERHAUL_PASTE_DATE_PAST_DAYS)).toISOString().slice(0, 10);
  if (d < earliest) return `오버홀 날짜는 ${OVERHAUL_PASTE_DATE_PAST_DAYS}일 전까지만 고를 수 있어요`;
  return null;
}

/** 작업자 이름 정리 — 앞뒤 공백 뗌·겹친 띄어쓰기 하나로. 비거나 40자 넘거나 제어 문자면 { error } */
export function cleanWorkerName(name: string): { value: string } | { error: string } {
  const v = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!v) return { error: '작업자 이름을 적어 주세요' };
  if (/[\u0000-\u001f\u007f-\u009f]/.test(v)) return { error: '작업자 이름에 보이지 않는 글자는 못 써요' };
  if (v.length > OVERHAUL_FIELD_MAX.worker) return { error: `작업자 이름은 ${OVERHAUL_FIELD_MAX.worker}자까지예요` };
  return { value: v };
}

/**
 * 한 번에 붙인 조각끼리 번호 겹침(M3) — 같은 asset_key 가 앞에 이미 있으면 뒤 것만 true. 빈 번호는 겹침으로 안 봄.
 * 서버는 사람이 고친 번호를 넣어 다시 부름(고친 뒤 겹침도 막음).
 */
export function duplicateFlags(assetIds: readonly string[]): boolean[] {
  const seen = new Set<string>();
  return assetIds.map((id) => {
    const k = overhaulAssetKey(id);
    if (!k) return false;
    if (seen.has(k)) return true;
    seen.add(k);
    return false;
  });
}
