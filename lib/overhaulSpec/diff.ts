/**
 * 오버홀 사양 — **"무엇이 어떻게 다른지"** 상자와 막이(확인 창) 글자 — 순수(설계 docs/tasks/2026-12-18-overhaul-serial-mismatch.md §3-2·§5·§7).
 * 실행 import = specLabel(순수)·autoRules(순수)·config(순수) 셋뿐. 시트·DB 를 읽거나 쓰지 않음 — 입력은 부른 쪽이 이미 읽은 값.
 *
 * 하는 일
 *  · buildOverhaulDiff — ① IT재고와 다른 것(시리얼·사양 6조각·구분) + ② 지난 오버홀과 달라진 것(autoRules DIFF_FIELDS 9칸) + 안내 한 줄
 *  · buildOverhaulBlockers — 걸린 막이 목록과 **확인 창 글자**(여기 한 곳 — 사본 금지)
 *  · buildOverhaulConfirm — 위 셋을 얹어 확인 창 한 대(OverhaulConfirmView)로. 네 자리(CMD 보류·미리보기·사양 다름·확인 필요)가 같이 씀
 *  · buildSerialFix — "IT재고 시리얼도 이 번호로 바꾸기" 체크를 보일지·기본으로 켤지(D19 — 값은 서버가 기록에서 다시 가져옴)
 *  · boardAbsenceText — "왜 기기 목록(칩)에 안 떠요?" 한 줄(2026-12-19 W-B D13 — 화면·서버 거절 글이 같은 글자)
 *  · overrideMemoTail / serialMemoTail — 자산 이력 메모 꼬리 `오버홀 사양(확인: 시리얼 다름 · 다시 나감 · 홍길동)`(D12)
 *
 * 지킬 것
 *  · 새 비교 규칙을 만들지 않음 — 시리얼은 judge.checkSerial 결과를 받고, 사양 조각은 specLabel.splitSpecLabel 로 쪼갬.
 *  · 원문(raw_text)·호스트네임·업체명·구입처·매입가·담당자는 **한 글자도 안 담음**. 값은 120자에서 자름.
 *  · 뚫을 수 있는 막이는 넷뿐(D18) — **남의 기기(foreign)와 위치(J)는 여기에 없음**(뚫는 길을 만들지 말 것).
 */
import { splitSpecLabel, SPEC_SLOTS } from '@/lib/inventory/specLabel';
import { diffOverhaulFields } from './autoRules';
import { isGenericSerial, overhaulAssetKey, OVERHAUL_FIELD_MAX } from './config';
import type {
  OverhaulAbsenceCode,
  OverhaulBlockerView,
  OverhaulConfirmView,
  OverhaulDiffLine,
  OverhaulDiffView,
  OverhaulOverrideCode,
  OverhaulSeenValues,
  OverhaulSerialFixView,
  OverhaulTone,
  SerialCheck,
} from './types';

/** 화면 한 줄에 담는 값 길이(§3-2) */
export const OVERHAUL_DIFF_VALUE_MAX = 120;

const cut = (v: string | null | undefined): string => {
  const t = String(v ?? '').trim();
  return t.length > OVERHAUL_DIFF_VALUE_MAX ? `${t.slice(0, OVERHAUL_DIFF_VALUE_MAX)}…` : t;
};

/** 뚫을 수 있는 막이 코드 — 이 넷뿐(D18) */
export const OVERHAUL_OVERRIDE_CODES: readonly OverhaulOverrideCode[] = ['serial', 'sold', 'disposed', 'reshipped'];

export function isOverhaulOverrideCode(v: unknown): v is OverhaulOverrideCode {
  return typeof v === 'string' && (OVERHAUL_OVERRIDE_CODES as readonly string[]).includes(v);
}

const trim = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';

/**
 * 화면이 보낸 막이 뚫기 — **아는 코드만**(모르는 값은 조용히 버림). 서버 apply.ts 가 seen 으로 한 번 더 막습니다.
 * 부르는 곳 = CMD 보류(inboxActions)·저장(actions.saveOverhaulPaste)·사양 쓰기(actions.placeOverhaulDevices) — 사본 금지.
 */
export function parseOverhaulOverrides(v: unknown): OverhaulOverrideCode[] {
  const list = Array.isArray(v) ? v : [];
  const out: OverhaulOverrideCode[] = [];
  for (const one of list) if (isOverhaulOverrideCode(one) && !out.includes(one)) out.push(one);
  return out;
}

/** 화면이 그때 본 두 시리얼·위치 — 글자만(길이 제한). 값이 아니라 **대조용**이라 길이만 맞추면 됨 */
export function parseOverhaulSeen(v: unknown): OverhaulSeenValues | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  return {
    serialRaw: trim(o.serialRaw, OVERHAUL_FIELD_MAX.serial_raw),
    stockSerial: trim(o.stockSerial, OVERHAUL_FIELD_MAX.serial_raw),
    location: trim(o.location, 60),
  };
}

// ───────── ① IT재고와 다른 것 · ② 지난 오버홀과 달라진 것 ─────────

export type OverhaulDiffInput = {
  /** judge.checkSerial 결과(여기서 다시 판정하지 않음) */
  serial: SerialCheck;
  /** 이번에 읽은 시리얼(첫 값) */
  serialRaw: string;
  /** 다른 자리에서 읽은 번호(§11 — 없으면 []) */
  serialAlts?: readonly string[];
  /** IT재고 시리얼(못 찾았으면 '') */
  stockSerial: string;
  /** 넣게 될 번호(원문 번호를 고쳤으면 고친 것) */
  assetId: string;
  /** IT재고 사양(B) 지금 값 */
  stockSpecLabel: string;
  /** IT재고 사양(B) 에 넣게 될 값('' = 넣을 값을 못 만듦 — apply.stockSpecFromRecord 결과) */
  specAfter: string;
  /** IT재고 A 구분(없으면 '') */
  stockGubun: string;
  /** 이번 기록 구분(없으면 '') */
  recordGubun: string;
  /** 이번에 읽은 값(② 비교 — autoRules DIFF_FIELDS 열쇠 그대로) */
  values: Record<string, unknown>;
  /** 지난 오버홀 기록 값(없으면 null) */
  prevValues: Record<string, unknown> | null;
  /** 지난 오버홀 날짜('' = 모름) */
  prevDate: string;
};

/** 사양 조각 이름 — specLabel.SPEC_SLOTS 그대로(사본 금지) */
const SLOT_LABELS = SPEC_SLOTS;

/** 두 글자가 "다르다"고 볼지 — 앞뒤 공백만 무시(사양 조각은 시트 관례 글자라 대소문자도 뜻이 있음) */
function differs(a: string, b: string): boolean {
  return String(a ?? '').trim() !== String(b ?? '').trim();
}

/** ① IT재고와 다른 것 */
function stockLines(i: OverhaulDiffInput): OverhaulDiffLine[] {
  const out: OverhaulDiffLine[] = [];
  // 시리얼 — same·회색(기본값·빈 값·못 찾음)은 "다른 것"이 아님
  if (i.serial.state === 'different' || i.serial.state === 'close') {
    out.push({
      key: 'serial',
      label: '시리얼',
      before: cut(i.stockSerial),
      after: cut(i.serialRaw),
      tone: i.serial.tone,
    });
  }
  // 사양 6조각 — 넣을 값(specAfter)이 있을 때만(못 만들면 비교할 게 없음)
  const after = splitSpecLabel(i.specAfter);
  const before = splitSpecLabel(i.stockSpecLabel);
  if (i.specAfter.trim() !== '' && after && before) {
    for (let k = 0; k < SLOT_LABELS.length; k++) {
      const a = before[k] ?? '';
      const b = after[k] ?? '';
      if (!differs(a, b)) continue;
      out.push({ key: `spec:${SLOT_LABELS[k]}`, label: SLOT_LABELS[k], before: cut(a) || '(빈칸)', after: cut(b), tone: 'warn' });
    }
  }
  // 구분 — 둘 다 값이 있고 다를 때만(한쪽이 비면 수식이 아직 안 돈 것일 수 있어 안 보여 줌)
  if (i.stockGubun.trim() !== '' && i.recordGubun.trim() !== '' && differs(i.stockGubun, i.recordGubun)) {
    out.push({ key: 'gubun', label: '구분', before: cut(i.stockGubun), after: cut(i.recordGubun), tone: 'warn' });
  }
  return out;
}

/** ② 지난 오버홀과 달라진 것 — autoRules 의 같은 목록·같은 판정 */
function prevLines(i: OverhaulDiffInput): OverhaulDiffLine[] {
  if (!i.prevValues) return [];
  return diffOverhaulFields(i.prevValues, i.values).map((f) => ({
    key: `prev:${f.key}`,
    label: f.label,
    before: cut(f.before) || '(빈칸)',
    after: cut(f.after) || '(빈칸)',
    tone: 'muted' as OverhaulTone,
  }));
}

/** 저절로 붙는 한 줄 안내(§5-0) */
function hintsOf(i: OverhaulDiffInput, stock: OverhaulDiffLine[], prev: OverhaulDiffLine[]): string[] {
  const out: string[] = [];
  const serialDiffers = stock.some((l) => l.key === 'serial');
  if (serialDiffers && prev.some((l) => l.key === 'prev:board')) {
    out.push('메인보드를 갈면 시리얼이 바뀔 수 있어요.');
  }
  const alts = (i.serialAlts ?? []).filter((v) => String(v ?? '').trim() !== '');
  if (serialDiffers && alts.length) {
    out.push(`다른 자리에서 읽은 번호 ${alts.length}개도 안 맞아요 — ${alts.map((v) => cut(v)).join(' · ')}`);
  }
  const key = overhaulAssetKey(i.assetId);
  if (key && [i.serialRaw, ...alts].some((v) => overhaulAssetKey(v) === key)) {
    out.push('읽어 온 번호가 자산번호와 같아요 — BIOS 에 자산번호를 적어 둔 기기예요.');
  }
  if (i.serial.state === 'same' && i.serial.text.includes('다른 자리')) {
    out.push('BIOS 번호는 달랐지만 다른 자리에서 읽은 번호가 IT재고와 맞았어요.');
  }
  return out;
}

export function buildOverhaulDiff(i: OverhaulDiffInput): OverhaulDiffView {
  const stock = stockLines(i);
  const prev = prevLines(i);
  return { stock, prev, prevDate: prev.length ? String(i.prevDate ?? '') : '', hints: hintsOf(i, stock, prev) };
}

/** 다른 것이 하나도 없을 때 쓰는 글(D16) — 화면 네 자리가 같이 씀 */
export const OVERHAUL_DIFF_NONE_TEXT = '다른 것이 없어요 — IT재고·지난 기록과 같아요';

export function overhaulDiffCount(d: OverhaulDiffView): number {
  return d.stock.length + d.prev.length;
}

// ───────── 막이(확인 창) ─────────

const BLOCKER_TEXT: Record<OverhaulOverrideCode, { title: string; warn: string; check: string }> = {
  serial: {
    title: '시리얼이 달라도 이 기기가 맞아요',
    warn: '읽어 온 번호가 모두 IT재고와 다릅니다. 라벨을 다시 보고 눌러 주세요.',
    check: '시리얼이 달라도 이 기기가 맞아요',
  },
  sold: {
    title: '판매된 기기인데 넣을게요',
    warn: '이미 판 기기예요. 사양을 바꿔도 우리 재고에는 쓸모가 없고, 잘못 넣으면 되돌릴 근거가 없어요.',
    check: '판매된 기기인데 넣을게요',
  },
  disposed: {
    title: '폐기한 기기인데 넣을게요',
    warn: '폐기로 적힌 기기예요. 번호를 잘못 친 건 아닌지 먼저 봐 주세요.',
    check: '폐기한 기기인데 넣을게요',
  },
  reshipped: {
    title: '오버홀 뒤 다시 나간 기록이 있어도 넣을게요',
    warn: '이 기록은 지금 그 자리에 있는 기기가 아닐 수 있어요 — 그때 그 기기 사양이 덮어써집니다.',
    check: '오버홀 뒤 다시 나간 기록이 있어도 넣을게요',
  },
};

export type OverhaulBlockerInput = {
  /** judge.checkSerial().blocksStock */
  serialBlocks: boolean;
  /** 지금 IT재고 위치에서 나온 상태(judge.locationStatusOf) */
  locationStatus: string;
  /** 오버홀 뒤 다시 나간 날('' = 없음) */
  reshipped: string;
};

/** 걸린 막이만(차례 고정 — 시리얼 → 판매 → 폐기 → 다시 나감). 글자는 이 파일 한 곳 */
export function buildOverhaulBlockers(i: OverhaulBlockerInput): OverhaulBlockerView[] {
  const out: OverhaulBlockerView[] = [];
  const add = (code: OverhaulOverrideCode, tail = '') => {
    const t = BLOCKER_TEXT[code];
    out.push({ code, title: t.title, warn: t.warn, check: tail ? `${t.check}${tail}` : t.check });
  };
  if (i.serialBlocks) add('serial');
  if (i.locationStatus === '판매') add('sold');
  if (i.locationStatus === '폐기') add('disposed');
  if (i.reshipped) add('reshipped', `(${i.reshipped})`);
  return out;
}

// ───────── IT재고 시리얼 고치기(D19·D20) ─────────

export type OverhaulSerialFixInput = {
  /** judge.checkSerial 결과 */
  serial: SerialCheck;
  /** 이번에 읽은 시리얼(첫 값 = BIOS). **이 값만 씁니다** — 다른 자리 번호(alts)는 쓰지 않음 */
  serialRaw: string;
  /** 지금 IT재고 시리얼 */
  stockSerial: string;
  /** IT재고 노트북·데스크탑 탭에서 그 번호를 찾았나 */
  found: boolean;
};

/**
 * "IT재고 시리얼도 이 번호로 바꾸기" 체크를 보일지 — 순수(화면·서버가 같은 판정).
 *  · 비어 있음(stock_empty) = 덮어쓸 값이 없어 **기본 켜짐**
 *  · 다름·거의 같음(different·close) = 사람이 켜야 함(**기본 꺼짐**)
 *  · 같음·기본값·원문 없음·못 찾음 = null(체크 자체가 안 보임)
 * 넣을 값이 비었거나 기본값(`To Be Filled By O.E.M.` 등)이면 **안 보임** — 쓸모없는 글자를 IT재고에 넣지 않게.
 */
export function buildSerialFix(i: OverhaulSerialFixInput): OverhaulSerialFixView | null {
  if (!i.found) return null;
  const after = String(i.serialRaw ?? '').trim();
  if (!after || isGenericSerial(after)) return null;
  const before = String(i.stockSerial ?? '').trim();
  if (i.serial.state === 'stock_empty') {
    return {
      kind: 'empty',
      before: '',
      after: cut(after),
      title: 'IT재고 시리얼 칸이 비어 있어요 — 이 번호를 넣을까요?',
      warn: '덮어쓰는 값이 없어 바로 넣어도 괜찮아요. 라벨과 같은 번호인지만 봐 주세요.',
      defaultOn: true,
    };
  }
  if (i.serial.state === 'different' || i.serial.state === 'close') {
    if (!before) return null; // different·close 는 IT재고 값이 있을 때만 나오지만, 혹시 비면 'empty' 쪽이 맞음
    return {
      kind: 'diff',
      before: cut(before),
      after: cut(after),
      title: 'IT재고 시리얼을 이 번호로 바꿀까요?',
      warn: 'IT재고에 적힌 번호가 지워지고 이번에 읽은 번호로 바뀝니다. 라벨을 보고 어느 쪽이 맞는지 정해 주세요.',
      defaultOn: false,
    };
  }
  return null;
}

/**
 * ② 비교에 넣을 값 묶음 — 열쇠 글자는 **autoRules DIFF_FIELDS 와 같아야** 합니다(다르면 그 칸이 조용히 빠짐).
 * 재료가 어디서 오든(붙여넣기 Prepared · 앱 DB 기록 줄) 같은 모양으로 담게 여기 한 곳에 둡니다.
 */
export type OverhaulDiffValueSource = {
  os: string;
  cpu: string;
  board: string;
  memory: string;
  gpu: string;
  ssd: string;
  hdd: string;
  serialRaw: string;
  macAddress: string;
};

export function overhaulDiffValues(v: OverhaulDiffValueSource): Record<string, string> {
  return {
    os: v.os,
    cpu: v.cpu,
    board: v.board,
    memory: v.memory,
    gpu: v.gpu,
    ssd: v.ssd,
    hdd: v.hdd,
    serial_raw: v.serialRaw,
    mac_address: v.macAddress,
  };
}

// ───────── 확인 창 한 대 묶기(네 자리 공용 — 2026-12-18 2차) ─────────

export type OverhaulConfirmInput = OverhaulDiffInput & {
  /** IT재고 노트북·데스크탑 탭에서 그 번호를 찾았나 */
  found: boolean;
  category: string;
  model: string;
  /** IT재고 위치(= seen.location) */
  location: string;
  /** judge.placeCheck.locationStatus */
  locationStatus: string;
  /** judge.reshipped('' = 없음) */
  reshipped: string;
};

/**
 * 확인 창이 쓰는 한 대 — 위 세 함수(buildOverhaulDiff·buildOverhaulBlockers·buildSerialFix)를 **그대로** 얹기만 합니다(새 판정 0).
 * 네 자리(CMD 보류 · 붙여넣기 미리보기 · `사양 다름` · `확인 필요`)가 **같은 글자·같은 판정**을 보게 하려고 여기 한 곳에 둡니다.
 * `seen` 은 화면이 **그때 본 값** — 서버(apply.ts)가 방금 읽은 값과 글자가 같을 때만 막이를 뚫어 줍니다(§7-3).
 */
export function buildOverhaulConfirm(i: OverhaulConfirmInput): OverhaulConfirmView {
  const diff = buildOverhaulDiff(i);
  const blockers = buildOverhaulBlockers({ serialBlocks: i.serial.blocksStock, locationStatus: i.locationStatus, reshipped: i.reshipped });
  const serialFix = buildSerialFix({ serial: i.serial, serialRaw: i.serialRaw, stockSerial: i.stockSerial, found: i.found });
  const specBefore = String(i.stockSpecLabel ?? '').trim();
  const specAfter = String(i.specAfter ?? '').trim();
  const specWrites = specAfter !== '' && specAfter !== specBefore;
  return {
    assetId: i.assetId,
    found: i.found,
    category: i.category,
    model: i.model,
    location: i.location,
    stockSerial: i.stockSerial,
    serialRaw: i.serialRaw,
    serialAlts: [...(i.serialAlts ?? [])],
    serial: i.serial,
    diff,
    blockers,
    specBefore: i.stockSpecLabel,
    specAfter: i.specAfter,
    serialFix,
    // 넣으면 실제로 바뀌는 칸이 있나 — 사양(B) 또는 시리얼. 위치 J 는 이 길에서 안 씀(§7-2)
    willWrite: specWrites || serialFix !== null,
    seen: { serialRaw: i.serialRaw, stockSerial: i.stockSerial, location: i.location },
  };
}

// ───────── "왜 기기 목록에 안 떠요?" 한 줄(2026-12-19 W-B · D13) ─────────

/**
 * 코드 → 사람에게 보여 줄 한 줄 — **여기 한 곳**(설계 2026-12-19-overhaul-fix-anywhere.md §3-2).
 * 사람이 "분명 다른데 어느 칩에도 없다"로 멈추는 것이 이번 조사의 출발점이라, 그 자리에서 까닭을 알려 줍니다.
 * `not_latest` 는 날짜를 끼워 넣으므로 아래 함수에서 따로 만듭니다.
 */
const ABSENCE_TEXT: Record<OverhaulAbsenceCode, string> = {
  listed: '지금 오버홀 기기 목록에 떠 있어요.',
  hidden: '목록에서 치워 둔 기기예요 — `숨긴 것` 칩에서 다시 보이게 할 수 있어요.',
  nothing: '다른 것이 없어 목록에 안 떠요.',
  old_window: '오버홀 기록이 60일보다 오래됐고 지금 임대중·판매·폐기라 목록에는 안 떠요 — 여기서 바로 고칠 수 있어요.',
  not_in_stock: 'IT재고 노트북·데스크탑 탭에 이 번호가 없어요 — 번호가 바뀌었거나 재고에서 빠진 기기예요.',
  not_pc: 'IT재고에서 노트북·데스크탑이 아니에요(모니터 등) — 사양은 안 넣어요.',
  dup_asset: '자산번호가 겹쳐 어느 줄인지 몰라요 — 🔢 자산번호 바꾸기로 먼저 정리해 주세요.',
  not_latest: '이 기기에 더 새 기록이 있어요 — 그 기록 줄에서 해 주세요.',
  foreign: '남의 기기(업체명이 적힌 기록)는 IT재고와 대조하지 않아요.',
};

/** 보여 주기용 날짜 자르기 — `YYYY-MM-DD` → `MM-DD`(판정이 아니라 글자 모양만. 못 읽으면 '') */
function monthDay(ymd: string | null | undefined): string {
  const m = /^\d{4}-(\d{2}-\d{2})$/.exec(String(ymd ?? '').trim());
  return m ? m[1] : '';
}

export type OverhaulAbsenceOptions = {
  /** `not_latest` 일 때 더 새 기록의 오버홀 날짜('YYYY-MM-DD' — 없으면 날짜를 안 씀) */
  date?: string | null;
};

/** 코드 → 한 줄. 화면(찾기 줄)과 서버 거절 글이 **같은 글자**를 쓰게 여기 한 곳에서 만듭니다. */
export function boardAbsenceText(code: OverhaulAbsenceCode, opts: OverhaulAbsenceOptions = {}): string {
  if (code === 'not_latest') {
    const d = monthDay(opts.date);
    return d ? `이 기기에 더 새 기록(${d})이 있어요 — 그 기록 줄에서 해 주세요.` : ABSENCE_TEXT.not_latest;
  }
  return ABSENCE_TEXT[code] ?? ABSENCE_TEXT.nothing;
}

/** 시리얼이 왜 다를까요 — 확인 창 안내 네 줄(§5-1) */
export const OVERHAUL_SERIAL_WHY: readonly string[] = [
  '메인보드를 갈았다',
  'IT재고 시리얼이 처음부터 틀렸다',
  '번호를 잘못 쳤다',
  '다른 기기다',
];

// ───────── 자산 이력 메모 꼬리(D12) ─────────

const OVERRIDE_MEMO_WORD: Record<OverhaulOverrideCode, string> = {
  serial: '시리얼 다름',
  sold: '판매',
  disposed: '폐기',
  reshipped: '다시 나감',
};

/**
 * 사양 변경 이력 메모 꼬리 — 뚫은 막이가 하나도 없으면 **base 그대로**(예전과 글자까지 같음).
 * 뚫었으면 `오버홀 사양(확인: 시리얼 다름 · 다시 나감 · 홍길동)`. 이름은 본인 확인이 아님 — 권한 판단에 쓰지 말 것.
 */
export function overrideMemoTail(base: string, used: readonly string[], by: string): string {
  const words = OVERHAUL_OVERRIDE_CODES.filter((c) => used.includes(c)).map((c) => OVERRIDE_MEMO_WORD[c]);
  if (!words.length) return base;
  const who = String(by ?? '').trim().slice(0, 40);
  const parts = who ? [...words, who] : words;
  return `${base}(확인: ${parts.join(' · ')})`;
}

/**
 * IT재고 시리얼을 고쳤을 때 쓰는 꼬리 — 막이를 하나도 안 뚫었어도 **사람 이름은 남깁니다**(누가 바꿨는지가 이 줄의 목적).
 * 낱말은 위 overrideMemoTail 과 **같은 한 곳**(OVERRIDE_MEMO_WORD) 을 씀.
 */
export function serialMemoTail(used: readonly string[], by: string): string {
  const base = '오버홀 기록 값으로';
  const words = OVERHAUL_OVERRIDE_CODES.filter((c) => used.includes(c)).map((c) => OVERRIDE_MEMO_WORD[c]);
  const who = String(by ?? '').trim().slice(0, 40);
  const parts = who ? [...words, who] : words;
  return parts.length ? `${base}(확인: ${parts.join(' · ')})` : base;
}
