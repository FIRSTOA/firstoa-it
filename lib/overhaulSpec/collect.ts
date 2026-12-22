/**
 * CMD 올리기 창구 — **순수**(실행 import 는 같은 폴더 config·paste 만, 타입은 types). 로그 없음·DB 없음·시트 없음.
 * 설계 docs/tasks/2026-12-15-overhaul-collect.md §2-2(인코딩) · §2-4(손볼 것 이유) · §2-5(응답 글).
 *
 * 하는 일 셋:
 *   ① 바이트 → 글자        decodeCollectBody — BOM 뗌 → UTF-8(fatal) / euc-kr 둘 다 풀어 보고 **머리말이 보이는 쪽**을 고름
 *   ② 글자 → 조각          splitCollectBody — splitOverhaulPaste 뒤 머리말 없는 조각(headless)은 버림 + `[업체명]`·잡음 번호 거르기
 *   ③ 결과 → 사람이 읽는 글 buildCollectReply / collectFailReply — 첫 낱말은 ASCII `OK`/`FAIL`(콘솔 코드페이지가 어긋나도 알아보게)
 *
 * 남의 기기(2026-12-16, 설계 docs/tasks/2026-12-16-overhaul-foreign-device.md §3·§5-4·§9-4):
 *   · 조각마다 `[업체명]` 블록 값을 `rawVendorOf` 로 읽어 둠(rawVendor) — **판정은 안 함**(owner.ts decideOwner 가 prepare 에서).
 *   · 번호 자리에 번호가 아닌 글자(`ECHO is off.`·따옴표만)는 **창구에서만** "번호 없음"으로 봄(COLLECT_NOISE_ASSET_RE —
 *     paste.ts rawAssetIdOf·NOISE_LINE_RE 는 한 글자도 안 고침). 그래야 우리 기기는 손볼 것 `no_asset_id`,
 *     남의 기기는 잡음을 자산번호로 저장하지 않음.
 *   · 응답 글은 번호가 없으면 **업체명**을 그 자리에(§9-4).
 *
 * 원문·호스트네임은 돌려주는 글에 **절대 안 담음**(기기 줄은 자산번호·업체명만 — §2-5·§9-4. 로그에는 둘 다 금지 — 라우트가 건수만 남김).
 * Node 로 바로 돌려 볼 수 있음(브라우저 전용 API 안 씀 — TextDecoder 는 Node 18+ 에 있음).
 */
import {
  OVERHAUL_COLLECT_BROKEN_FFFD_MAX,
  OVERHAUL_COLLECT_BROKEN_LATIN_MAX,
  OVERHAUL_COLLECT_REPLY_MAX_BYTES,
  isOverhaulInboxRawFormat,
  type OverhaulCollectCharset,
  type OverhaulInboxProblem,
  type OverhaulInboxRawFormat,
} from './config';
import { isAutoHoldReason } from './autoRules';
import { rawFormatOf, rawVendorOf, rawWorkerOf, splitOverhaulPaste, utf8Bytes } from './paste';

// ───────── ① 바이트 → 글자(§2-2) ─────────

/** 거절 코드(§2-5 표) — 창구가 HTTP 상태·응답 머리 x-it-collect 에 싣는 값 */
export type CollectFailCode =
  | 'off'
  | 'not_configured'
  | 'unauthorized'
  | 'method_not_allowed'
  | 'empty'
  | 'too_big'
  | 'too_many'
  | 'no_header'
  | 'bad_encoding'
  | 'inbox_full'
  | 'rate_limited'
  | 'no_table'
  | 'db_unavailable'
  | 'internal';

export type CollectDecode =
  | {
      ok: true;
      /** 고른 쪽으로 푼 글(정리는 아직 — paste 가 조각마다 overhaulRawCanonical 을 함) */
      text: string;
      charset: OverhaulCollectCharset;
      /** 글자가 깨진 것 같음 → 원문함에는 담고 기록은 안 만듦(§2-2 (2)5) */
      broken: boolean;
    }
  | { ok: false; code: Extract<CollectFailCode, 'empty' | 'no_header' | 'bad_encoding'> };

/** BOM(EF BB BF) 떼기 — 글자 BOM 은 overhaulRawCanonical 이 한 번 더 뗌 */
function stripBom(bytes: Uint8Array): Uint8Array {
  return bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
}

/** 못 푸는 글자·런타임에 그 인코딩이 없으면 null */
function tryDecode(bytes: Uint8Array, label: string, fatal: boolean): string | null {
  try {
    return new TextDecoder(label, { fatal }).decode(bytes);
  } catch {
    return null;
  }
}

/** 머리말(`[자산번호]`·`[호스트네임…]`·`--- PC 정보 보고서 ---`)이 보이는 글인가 — 인코딩 고르기의 오라클 */
function hasHeader(text: string): boolean {
  const f = rawFormatOf(text);
  return f !== 'other' && f !== 'none';
}

/** 깨짐 의심(§2-2 (2)5) — `�` 3개 이상 / euc-kr 쪽인데 서유럽 글자(U+00C0~U+00FF)가 20자 넘음 */
export function looksBroken(text: string, charset: OverhaulCollectCharset): boolean {
  let fffd = 0;
  let latin = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    if (c === 0xfffd) {
      fffd += 1;
      if (fffd >= OVERHAUL_COLLECT_BROKEN_FFFD_MAX) return true;
    } else if (c >= 0x00c0 && c <= 0x00ff) {
      latin += 1;
    }
  }
  return charset === 'euc-kr' && latin > OVERHAUL_COLLECT_BROKEN_LATIN_MAX;
}

/**
 * 받은 바이트 → 글자(§2-2 (2)). `.bat` 가 아무것도 변환하지 않으므로 서버가 고름:
 *   1 BOM 뗌 → 2 UTF-8(엄격) → 3 euc-kr(런타임에 없으면 그 후보는 버림)
 *   4 고르는 기준 = **머리말이 보이는 쪽**(둘 다 보이면 UTF-8 우선) → 둘 다 안 보이면 no_header, 후보가 하나도 없으면 bad_encoding
 *   5 고른 글이 깨진 것 같으면 broken(기록은 안 만들고 손볼 것으로)
 */
export function decodeCollectBody(input: Uint8Array): CollectDecode {
  const bytes = stripBom(input);
  if (bytes.length === 0) return { ok: false, code: 'empty' };

  const utf8 = tryDecode(bytes, 'utf-8', true);
  const euckr = tryDecode(bytes, 'euc-kr', false);
  if (utf8 === null && euckr === null) return { ok: false, code: 'bad_encoding' };
  // 공백·줄바꿈만(어느 쪽으로 읽어도 같음) — 머리말 없음이 아니라 "글이 없음"
  if (!(utf8 ?? euckr ?? '').trim()) return { ok: false, code: 'empty' };

  let text: string | null = null;
  let charset: OverhaulCollectCharset = 'utf-8';
  if (utf8 !== null && hasHeader(utf8)) {
    text = utf8;
    charset = 'utf-8';
  } else if (euckr !== null && hasHeader(euckr)) {
    text = euckr;
    charset = 'euc-kr';
  }
  if (text === null) return { ok: false, code: 'no_header' };
  if (!text.trim()) return { ok: false, code: 'empty' };
  return { ok: true, text, charset, broken: looksBroken(text, charset) };
}

// ───────── ② 글자 → 조각 ─────────

/** 받은 원문함에 담을 조각(원문 포함 — **서버 안에서만**) */
export type CollectBlock = {
  /** 붙인 글 안 순서(0~) */
  index: number;
  format: OverhaulInboxRawFormat;
  /** 조각 원문(overhaulRawCanonical 적용 — raw_hash·raw_text 재료) */
  text: string;
  /** 원문 속 자산번호(없거나 **잡음 글자**면 '' — COLLECT_NOISE_ASSET_RE) */
  rawAssetId: string;
  /** 원문 `[업체명]` 블록 값(없으면 '') — 있으면 남의 기기(판정은 owner.ts decideOwner 가 prepare 에서) */
  rawVendor: string;
  /** 원문 `[작업자]` 블록 값(없으면 '') — 기록의 worker 칸으로(2026-12-22). 창구는 사람을 모르므로 이 값이 유일한 근거 */
  rawWorker: string;
  /** 20,000자를 넘음 — 표 검사(raw_text 1~20,000)에 걸려 **담지 못함** */
  tooLong: boolean;
};

/**
 * 번호 자리에 들어온 **번호가 아닌 글자**(§5-4) — cmd 가 빈 변수를 echo 하면 `ECHO is off.`(한국어 Windows 는 `ECHO 가 …`),
 * 따옴표·공백만 남기도 함. **창구에서만** 씀 — 화면 [저장] 길은 사람이 보고 누르므로 지금 그대로입니다.
 * (`paste.ts` 의 `rawAssetIdOf`·`NOISE_LINE_RE` 는 **한 글자도 안 고침** — 시트 줄 지문 재료라서)
 */
export const COLLECT_NOISE_ASSET_RE = /^(?:ECHO\b|["'\s]+$)/i;

/** 그 글자를 자산번호로 보지 않음 → 우리 기기면 손볼 것 `no_asset_id`, 남의 기기면 번호 없이 기록 */
export function isCollectNoiseAsset(rawAssetId: string): boolean {
  return COLLECT_NOISE_ASSET_RE.test(String(rawAssetId ?? ''));
}

export type CollectSplit =
  | { ok: true; blocks: CollectBlock[] }
  | { ok: false; code: Extract<CollectFailCode, 'empty' | 'too_big' | 'too_many' | 'no_header'> };

/**
 * 조각 나누기 — 화면 [저장]과 **같은 함수**(splitOverhaulPaste)를 씀.
 * 머리말 앞 글(headless — 수집 스크립트 앞머리)은 버리고, 남은 조각이 없으면 no_header.
 * raw_format 은 표가 받는 셋(new·hostname·old)인지 **여기서 확인**(아니면 그 조각을 버림 — 23514 로 묶음이 통째 실패하지 않게).
 * 조각마다 `[업체명]`(rawVendor)·`[작업자]`(rawWorker)도 같이 읽고, 잡음 번호는 여기서 ''(§5-4) — 원문 글자(text)는 **그대로**(raw_hash 재료).
 */
export function splitCollectBody(text: string): CollectSplit {
  const split = splitOverhaulPaste(text);
  if (!split.ok) return { ok: false, code: split.code };
  const blocks: CollectBlock[] = [];
  for (const b of split.blocks) {
    if (b.format === 'headless' || !isOverhaulInboxRawFormat(b.format)) continue;
    if (!b.text) continue;
    blocks.push({
      index: b.index,
      format: b.format,
      text: b.text,
      rawAssetId: isCollectNoiseAsset(b.rawAssetId) ? '' : b.rawAssetId,
      rawVendor: rawVendorOf(b.text, b.format),
      rawWorker: rawWorkerOf(b.text, b.format),
      tooLong: b.tooLong,
    });
  }
  if (!blocks.length) return { ok: false, code: 'no_header' };
  return { ok: true, blocks };
}

// ───────── ③ 사람이 읽는 응답 글(§2-5) ─────────

/**
 * 기기 한 대 결과 — saved 기록함 · already 이미 받은 원문 · pending 손볼 것 · rejected 아예 못 받음(너무 긺)
 * · **voided 치운 글이라 안 받음**(2026-12-17 사용자 "받은 사양중 지운건 다시 표시안되게" — 되살리지 않고 알리기만).
 */
export type CollectLineKind = 'saved' | 'already' | 'pending' | 'rejected' | 'voided';

export type CollectResultLine = {
  /** 원문에서 읽은 자산번호 힌트만('' = 못 읽음·잡음). 원문·호스트네임은 담지 않음 */
  assetHint: string;
  /** 남의 기기 업체명('' = 우리 기기) — **검은 창 응답 한 줄에만**(로그·DB 원문함엔 안 담음, §9-4·§12-1) */
  vendorHint: string;
  kind: CollectLineKind;
  /** pending·rejected 일 때 이유 코드 */
  problem: OverhaulInboxProblem | '';
  /**
   * 자동 처리 결과 한 마디(2026-12-18 — 예: `사양 넣음(메모리·SSD)`). **자동 스위치가 꺼져 있으면 늘 없음**(= 예전 글자 그대로).
   * 값(자산번호·MAC·원문)은 안 넣음 — 칸 이름·쉬운 말만.
   */
  note?: string;
};

/** 손볼 것 이유 코드 → 쉬운 말(화면 글과 따로 — 여기는 검은 창에 한 줄) */
export function collectProblemText(problem: OverhaulInboxProblem | ''): string {
  switch (problem) {
    case 'no_asset_id':
      return '자산번호를 못 읽었어요';
    case 'unreadable':
      return '원문에서 부품을 못 읽었어요';
    case 'broken_text':
      return '글자가 깨진 것 같아요 - 수집 스크립트(.bat)를 UTF-8 로 저장해 주세요';
    case 'too_long':
      return '원문이 너무 길어요(2만 자까지)';
    case 'same_day':
      return '오늘 이 기기 기록이 이미 있어요(다른 원문)';
    case 'stock_read_failed':
      return 'IT재고를 못 읽었어요';
    case 'db_error':
      return '앱에 저장하지 못했어요';
    case 'no_vendor_column':
      return '남의 기기를 적을 칸이 아직 없어요 - 담당자에게 SQL 51번을 알려 주세요';
    // ── ④ 자동 처리 보류(기록은 해 뒀어요 — IT재고만 안 바꿨어요)
    case 'dup_asset':
      return '기록은 했어요. IT재고에 같은 번호가 2줄 이상이라 사양은 안 바꿨어요';
    case 'not_in_stock':
      return '기록은 했어요. IT재고에 없는 번호라 사양은 안 바꿨어요';
    case 'not_pc':
      return '기록은 했어요. 노트북·데스크탑이 아닌 탭의 번호라 사양은 안 바꿨어요';
    case 'mac_other':
      return '기록은 했어요. 번호와 MAC 이 서로 다른 기기를 가리켜 사양은 안 바꿨어요';
    case 'mac_many':
      return '기록은 했어요. MAC 이 여러 기기를 가리켜 사양은 안 바꿨어요';
    case 'serial_different':
      return '기록은 했어요. 시리얼이 IT재고와 달라 사양은 안 바꿨어요';
    case 'auto_limit':
      return '기록은 했어요. 한 번에 자동으로 넣는 대수(6대)를 넘어 사양은 웹앱에서 넣어 주세요';
    case 'sheet_quota':
      return '기록은 했어요. 구글시트가 바빠 사양은 안 바꿨어요 - 웹앱에서 다시 넣어 주세요';
    default:
      return '웹앱에서 확인해 주세요';
  }
}

/**
 * 기기 한 대를 뭐라고 부를지 — `업체명 자산번호` / 번호가 없으면 **업체명**이 그 자리(§9-4) / 둘 다 없으면 `(번호 없음)`.
 * 한 줄이 두 줄이 되지 않게 띄어쓰기만 추림(업체명은 cleanVendorName 이 이미 60자·한 줄).
 */
function whoOf(line: CollectResultLine): string {
  const one = (v: string) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const vendor = one(line.vendorHint);
  const asset = one(line.assetHint);
  if (vendor && asset) return `${vendor} ${asset}`;
  return vendor || asset || '(번호 없음)';
}

function lineText(line: CollectResultLine): string {
  const who = whoOf(line);
  if (line.kind === 'saved') return `    ${who}  기록했어요${line.note ? ` - ${line.note}` : ''}`;
  if (line.kind === 'already') return `    ${who}  이미 받은 원문이에요`;
  if (line.kind === 'voided') return `    ${who}  치운 글이라 안 받았어요 - 다시 받으려면 웹앱에서 되살려 주세요`;
  if (line.kind === 'rejected') return `    ${who}  못 받았어요 - ${collectProblemText(line.problem)}`;
  return `    ${who}  웹앱에서 손봐 주세요 - ${collectProblemText(line.problem)}`;
}

/** 4KB 안으로 자르기(기기 40대여도) — 자른 줄 수를 맨 끝에 알려 줌 */
function clampReply(head: string, lines: readonly string[]): string {
  const out: string[] = [head];
  let bytes = utf8Bytes(head);
  for (let i = 0; i < lines.length; i++) {
    const add = utf8Bytes(lines[i]) + 1;
    if (bytes + add > OVERHAUL_COLLECT_REPLY_MAX_BYTES - 60) {
      out.push(`    ... 그 밖 ${lines.length - i}대는 웹앱에서 봐 주세요`);
      break;
    }
    out.push(lines[i]);
    bytes += add;
  }
  return out.join('\n');
}

/**
 * 성공 응답 글. 한 대이고 기록까지 됐으면 한 줄(`OK  A0001 기록했어요 (1대)` · 남의 기기면 `OK  OO상사 A0001 기록했어요 (1대)`),
 * 아니면 머리줄 + 기기 줄(§2-5 보기 그대로). broken 이거나 **치운 글이 있으면** 머리에 (주의)
 * — 실패는 아니지만(글은 멀쩡히 올라왔음) 사람이 "안 받았다"를 눈으로 알아채야 해서. 첫 낱말은 ASCII 그대로.
 */
export function buildCollectReply(lines: readonly CollectResultLine[], opts: { broken?: boolean } = {}): string {
  const saved = lines.filter((l) => l.kind === 'saved').length;
  const already = lines.filter((l) => l.kind === 'already').length;
  const pending = lines.filter((l) => l.kind === 'pending').length;
  const rejected = lines.filter((l) => l.kind === 'rejected').length;
  const voided = lines.filter((l) => l.kind === 'voided').length;
  // 자동 처리 보류(기록은 했지만 IT재고 사양은 안 넣음)도 눈에 띄게 — 자동 스위치가 꺼져 있으면 이 이유 코드가 안 나와 예전 그대로
  const autoHold = lines.some((l) => l.kind === 'pending' && l.problem !== 'stock_read_failed' && isAutoHoldReason(l.problem));
  const warn = opts.broken || voided > 0 || autoHold ? 'OK(주의)' : 'OK';

  if (lines.length === 1 && saved === 1 && !opts.broken) {
    return `OK  ${whoOf(lines[0])} 기록했어요 (1대)${lines[0].note ? ` - ${lines[0].note}` : ''}`;
  }

  const parts: string[] = [];
  if (saved) parts.push(`기록 ${saved}`);
  if (already) parts.push(`이미 받음 ${already}`);
  if (pending) parts.push(`손볼 것 ${pending}`);
  if (rejected) parts.push(`못 받음 ${rejected}`);
  if (voided) parts.push(`치운 글 ${voided}`);
  const head = `${warn}  ${lines.length}대 받음${parts.length ? ` - ${parts.join(' · ')}` : ''}`;
  const body = lines.map(lineText);
  // 기기 줄이 이미 이유를 말하고 있으면 겹쳐 쓰지 않음
  if (opts.broken && !lines.some((l) => l.problem === 'broken_text')) {
    body.push('    글자가 깨진 것 같아요 - 수집 스크립트(.bat)를 UTF-8 로 저장한 뒤 다시 해 주세요');
  }
  return clampReply(head, body);
}

/** 거절 응답 글(§2-5) — 첫 낱말 FAIL + 한국어 한 줄 + (HTTP) */
export function collectFailReply(code: CollectFailCode, http: number): string {
  const text = ((): string => {
    switch (code) {
      case 'off':
        return '지금은 사양 올리기를 받지 않아요';
      case 'not_configured':
        return '창구 설정이 아직 안 됐어요 - 담당자에게 알려 주세요';
      case 'unauthorized':
        return '열쇠가 맞지 않아요';
      case 'method_not_allowed':
        return 'POST 로만 보내 주세요';
      case 'empty':
        return '올라온 글이 없어요';
      case 'too_big':
        return '글이 너무 길어요(400KB까지) - 나눠서 보내 주세요';
      case 'too_many':
        return '한 번에 40대까지예요 - 나눠서 보내 주세요';
      case 'no_header':
        return '글자가 깨졌거나 머리말([자산번호])이 없어요 - 수집 스크립트(.bat)를 UTF-8 로 저장한 뒤 다시 해 주세요';
      case 'bad_encoding':
        return '글자를 풀지 못했어요 - 수집 스크립트(.bat)를 UTF-8 로 저장한 뒤 다시 해 주세요';
      case 'inbox_full':
        return '웹앱에 손볼 것이 많이 쌓였어요 - 먼저 치운 뒤에 다시 해 주세요';
      case 'rate_limited':
        return '너무 자주 올라왔어요 - 잠시 뒤에 다시 해 주세요';
      case 'no_table':
        return '웹앱 준비가 아직 안 됐어요(표 없음) - 담당자에게 알려 주세요';
      case 'db_unavailable':
        return '웹앱 저장소에 못 닿았어요 - 잠시 뒤에 다시 해 주세요';
      default:
        return '처리하지 못했어요 - 잠시 뒤에 다시 해 주세요';
    }
  })();
  return `FAIL  ${text} (${http})`;
}
