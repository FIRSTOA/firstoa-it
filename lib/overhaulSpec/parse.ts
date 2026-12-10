/**
 * 오버홀 사양 — 원문(사내 PC 정보 수집 스크립트 출력) → 읽은 값(ParsedRaw). 규칙만(AI 안 씀 — V5).
 * 순수(실행 import 는 같은 폴더 config·paste 만). 로그 없음. 호스트네임 값은 결과에 담지 않음(자산번호 꼴일 때 rawAssetId 로만).
 * 설계 docs/tasks/2026-12-10-spec-paste-overhaul.md §0-3·V5. 규칙 출처 = 데이터실 시제품(저장소 밖 proto.cjs) + 실측(2026-12-10).
 *
 * 읽는 판: 새 판(`[자산번호]`)·호스트네임 판(`[호스트네임]`)·옛 판(`--- PC 정보 보고서 ---`)이 부품을 읽음(readable). 그 밖(맥·손으로 친 글)은
 *   rawAssetId·serialRaw 만(부품 못 읽음 — 앱 붙여넣기면 "칸을 직접 적어 주세요", 시트 줄이면 시트 값 그대로).
 *   (2026-12-10 고침: 처음엔 옛 판도 못 읽는 판이었는데, 아직 옛 스크립트를 쓰는 PC 가 있어 붙여 넣으면 CPU~HDD 가 전부 '?' 였음 — 사용자 신고)
 * 블록: 새·호스트네임 판 = `[이름]` 줄, 옛 판 = 값 없이 `이름:` 만 있는 줄(`OS:`·`CPU:`·`메인보드:`·`메모리(RAM):`·`그래픽카드:`·`저장장치(SSD/HDD):`).
 *   그 아래 `Key : value`·`Key=value` 줄 묶음(빈 줄 또는 같은 키가 다시 나오면 다음 묶음). 메모리는 표(BankLabel Capacity Manufacturer Speed).
 *   옛 판 차이(실측 시트 116줄 전부 같은 모양): 보드 = `메인보드:` 의 Manufacturer + **Product**(새 판은 `[제조사 및 모델]` 의 Model),
 *   메모리 Capacity·디스크 Size 는 바이트, S/N 줄 없음(serialRaw ''), 호스트네임 값은 다음 줄(자산번호 꼴일 때만 rawAssetId — paste.ts rawAssetIdOf).
 */
import { overhaulRawCanonical } from './config';
import { OLD_SECTION_HEAD_RE, rawAssetIdOf, rawFormatOf } from './paste';
import type { ParsedCpu, ParsedDisk, ParsedGpu, ParsedMemoryModule, ParsedRaw } from './types';

// ───────── 블록·키 값 ─────────

/** `[이름]` 블록 → { 이름(띄어쓰기 정리): 줄 배열 }. 같은 이름이 또 나오면 이어 붙임 */
export function splitRawBlocks(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let cur: string[] | null = null;
  for (const line of overhaulRawCanonical(text).split('\n')) {
    const m = /^\s*"?\s*\[([^\]]+)\]\s*$/.exec(line);
    if (m) {
      const name = m[1].replace(/\s+/g, ' ').trim();
      cur = out.get(name) ?? [];
      out.set(name, cur);
      continue;
    }
    if (cur) cur.push(line);
  }
  return out;
}

/**
 * 옛 판 원문 → { 머리말 이름(띄어쓰기 정리): 줄 배열 }. 머리말 = paste.ts OLD_SECTION_HEAD_RE(줄 전체가 `이름:` — 자산번호 읽기와 같은 규칙).
 * 첫 머리말 앞(`--- PC 정보 보고서 ---`)은 버림, 같은 이름이 또 나오면 이어 붙임.
 * **빈 줄은 담지 않음** — wmic 출력을 파일로 받아 메모장에서 복사하면 줄 끝이 `\r\r\n` 이라 줄마다 빈 줄이 끼는데(canonical 이 `\n\n` 으로 만듦),
 * 빈 줄로 묶음을 나누면 Model 과 Size·메모리 표 둘째 줄이 떨어져 용량을 못 읽음. 옛 판 묶음은 같은 키가 다시 나올 때(kvRecords) 나뉘므로 빈 줄이 필요 없음.
 */
export function splitOldRawBlocks(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let cur: string[] | null = null;
  for (const line of overhaulRawCanonical(text).split('\n')) {
    const m = OLD_SECTION_HEAD_RE.exec(line);
    if (m) {
      const name = m[1].replace(/\s+/g, ' ').trim();
      cur = out.get(name) ?? [];
      out.set(name, cur);
      continue;
    }
    if (cur && line.trim()) cur.push(line);
  }
  return out;
}

/** 판마다 블록 이름·보드 모델 키 — 새·호스트네임 판 값은 처음 그대로(바꾸면 시트 관례 실측 841/907 이 흔들림) */
const BLOCK_NAMES = {
  bracket: { board: /^제조사/, boardModelKey: 'Model', os: /^운영체제/, cpu: /^CPU$/i, memory: /^메모리/, gpu: /^그래픽/, disk: /^저장장치/ },
  old: { board: /^메인보드/, boardModelKey: 'Product', os: /^(?:OS|운영체제)$/i, cpu: /^CPU$/i, memory: /^메모리/, gpu: /^그래픽/, disk: /^저장장치/ },
} as const;

function pickBlock(blocks: Map<string, string[]>, re: RegExp): string[] {
  for (const [k, v] of blocks) if (re.test(k)) return v;
  return [];
}

/** `Key : value`·`Key=value` 줄 → 묶음 배열(빈 줄·같은 키 다시 나오면 새 묶음). 키 = 영문(+ `(GB)` 꼴 꼬리), 띄어쓰기 뺌 */
export function kvRecords(lines: readonly string[]): Record<string, string>[] {
  const recs: Record<string, string>[] = [];
  let cur: Record<string, string> = {};
  for (const l of lines) {
    const m = /^\s*([A-Za-z][A-Za-z]*(?:\s*\([A-Za-z]+\))?)\s*[:=]\s*(.*)$/.exec(l);
    if (m) {
      const k = m[1].replace(/\s+/g, '');
      if (k in cur) {
        recs.push(cur);
        cur = {};
      }
      cur[k] = m[2].trim();
    } else if (!l.trim() && Object.keys(cur).length) {
      recs.push(cur);
      cur = {};
    }
  }
  if (Object.keys(cur).length) recs.push(cur);
  return recs;
}

const oneSpace = (s: string) => String(s ?? '').replace(/\s+/g, ' ').trim();

function intOrNull(s: string | undefined): number | null {
  const t = String(s ?? '').trim();
  return /^\d{1,4}$/.test(t) ? Number(t) : null;
}

// ───────── 메모리 표 ─────────

/** span 과 겹치는 낱말(들)을 통째로 — 값이 칸 밖으로 한두 글자 밀려도 잘리지 않게. 위치도 같이 */
function tokenAt(line: string, span: [number, number]): { text: string; start: number; end: number } | null {
  const [s, e] = span;
  let a = s;
  let b = Math.min(e, line.length - 1);
  if (b < a) return null;
  while (a <= b && line[a] === ' ') a++;
  while (b >= a && line[b] === ' ') b--;
  if (a > b) {
    // span 이 비었으면 바로 오른쪽으로 밀린 값
    let k = e + 1;
    while (k < line.length && line[k] === ' ') k++;
    if (k >= line.length || k > e + 2) return null;
    a = k;
    b = k;
  }
  while (a > 0 && line[a - 1] !== ' ') a--;
  while (b < line.length - 1 && line[b + 1] !== ' ') b++;
  return { text: line.slice(a, b + 1).trim(), start: a, end: b + 1 };
}

/** 줄 맞춤이 깨진 붙여넣기("BANK 0 4 Samsung 8533") — 뱅크 이름 꼴 뒤 첫 숫자 */
const BANK_ROW_RE =
  /^(\s*(?:BANK\s*\d+(?:\/\d+)?|P\d\s+CHANNEL\s+[A-Z]|Channel[A-Z]\d?(?:-DIMM\d)?|Controller\d+Channel[A-Z]Dimm\d+|DIMM\s*\d+)?\s+)(\d+(?:\.\d+)?)(?=\s+\S)/i;
const NUM_RE = /^\d+(?:\.\d+)?$/;

/**
 * 메모리 블록 → 모듈들. 표(머리줄 BankLabel·Capacity)면 줄마다 용량(Capacity(GB) = GB, Capacity = 바이트 → GiB)·제조사·속도,
 * 표가 없으면 `Capacity(GB) : n` 꼴 한 줄(맥 등). 한 줄이라도 용량을 못 읽으면 null(합계를 믿을 수 없음).
 */
export function parseMemory(lines: readonly string[]): ParsedMemoryModule[] | null {
  const L = lines.map((l) => l.replace(/\t/g, '    '));
  const hi = L.findIndex((l) => /BankLabel/.test(l) && /Capacity/.test(l));
  if (hi < 0) {
    for (const r of kvRecords(L)) {
      const v = r['Capacity(GB)'] ?? r.Capacity;
      if (v !== undefined) {
        const m = /^(\d+(?:\.\d+)?)\s*(GB)?$/i.exec(v);
        return m ? [{ gb: Number(m[1]), maker: '', speed: null }] : null;
      }
    }
    return null;
  }
  const head = L[hi];
  const gbUnit = /Capacity\(GB\)/.test(head);
  const capStart = head.indexOf('Capacity');
  const after = head.slice(capStart).search(/\s\S/);
  const nextStart = after < 0 ? head.length : capStart + after + 1;
  let span: [number, number];
  let di = hi + 1;
  if (L[di] && /^[\s-]+$/.test(L[di]) && /-/.test(L[di])) {
    const groups: [number, number][] = [];
    const re = /-+/g;
    let g: RegExpExecArray | null;
    while ((g = re.exec(L[di]))) groups.push([g.index, g.index + g[0].length - 1]);
    const found = groups.find(([s, e]) => s <= capStart + 2 && e >= capStart);
    di++;
    if (!found) return null;
    span = found;
  } else {
    span = [capStart, nextStart - 1];
  }
  const out: ParsedMemoryModule[] = [];
  for (let i = di; i < L.length; i++) {
    const line = L[i];
    if (!line.trim()) {
      if (out.length) break;
      continue;
    }
    let tok = tokenAt(line, span);
    if (!tok || !NUM_RE.test(tok.text)) {
      const m = BANK_ROW_RE.exec(line);
      tok = m ? { text: m[2], start: m[1].length, end: m[1].length + m[2].length } : null;
    }
    if (!tok || !NUM_RE.test(tok.text)) return null;
    let v = Number(tok.text);
    if (!gbUnit || v > 4096) v = v / 1024 ** 3;
    const rest = line.slice(tok.end);
    const sp = /\s(\d{3,5})\s*$/.exec(rest);
    const maker = (sp ? rest.slice(0, sp.index) : rest).trim();
    out.push({ gb: v, maker, speed: sp ? Number(sp[1]) : null });
  }
  return out.length ? out : null;
}

/** 모듈 합계 GB — 정수에 0.05 안으로 가까울 때만(아니면 null) */
export function memoryTotalGb(mods: readonly ParsedMemoryModule[] | null): number | null {
  if (!mods || !mods.length) return null;
  const sum = mods.reduce((a, m) => a + m.gb, 0);
  const r = Math.round(sum);
  return r > 0 && Math.abs(r - sum) < 0.05 ? r : null;
}

// ───────── 디스크 ─────────

/** 회전 HDD 모델 이름 꼴(WD·Seagate·Toshiba·HGST·삼성 HM …) */
const HDD_MODEL_RE =
  /\bWD\d{2,4}[A-Z]{4}\b|\bST\d{3,5}[A-Z]{2}\d{3}\b|\bDT01[A-Z]{3}\d{3}|\bMQ0\d[A-Z]{3}\d{3}|\bHTS\d{6}|\bHGST\b|\bHM\d{3}[A-Z]{2}\b|\bHDD\b/i;
/** 칸에 안 세는 디스크: USB·카드 리더·가상·iSCSI. `SCSI Disk Device` 는 외장(USB 케이스)인데, 이름에 NVMe 가 있으면 내부(RAID 모드) */
const EXCLUDE_DISK_RE = /USB|Card\s*Reader|Virtual|iSCSI|Multi-?Card/i;
const SCSI_DEVICE_RE = /SCSI Disk Device/i;

function diskKind(model: string): ParsedDisk['kind'] {
  if (EXCLUDE_DISK_RE.test(model)) return 'excluded';
  if (SCSI_DEVICE_RE.test(model) && !/NVMe/i.test(model)) return 'excluded';
  return HDD_MODEL_RE.test(model) ? 'hdd' : 'ssd';
}

/** 같은 순서가 통째로 되풀이된 목록(스크립트를 두세 번 이어 돌린 출력)이면 한 번만 */
function dedupeRepeated(list: ParsedDisk[]): ParsedDisk[] {
  const n = list.length;
  const same = (a: ParsedDisk, b: ParsedDisk) => a.model === b.model && a.gib === b.gib;
  for (let p = 1; p < n; p++) {
    if (n % p !== 0) continue;
    let ok = true;
    for (let i = p; i < n && ok; i++) ok = same(list[i], list[i % p]);
    if (ok) return list.slice(0, p);
  }
  return list;
}

export function parseDisks(lines: readonly string[]): ParsedDisk[] {
  const out: ParsedDisk[] = [];
  for (const r of kvRecords(lines)) {
    if (r.Model === undefined) continue;
    const model = oneSpace(r.Model);
    let gib: number | null = null;
    if (r['Size(GB)'] !== undefined && NUM_RE.test(r['Size(GB)'])) gib = Number(r['Size(GB)']);
    else if (r.Size !== undefined && /^\d+$/.test(r.Size)) gib = Number(r.Size) / 1024 ** 3;
    out.push({ model, gib, kind: diskKind(model) });
  }
  return dedupeRepeated(out);
}

// ───────── 그래픽 ─────────

const VIRTUAL_GPU_RE = /Virtual|Mirage|Remote|Parsec|Meta\s|IddSample|Spacedesk|DisplayLink|Citrix|Duet|Splashtop|Indirect/i;
const BASIC_GPU_RE = /Microsoft Basic|Microsoft 기본|기본 디스플레이|비디오 컨트롤러|Video Controller/i;

/** 그래픽 이름 하나 → 종류·외장이면 6조각 글자 */
export function classifyGpu(name: string): ParsedGpu {
  const n = oneSpace(name);
  let m: RegExpExecArray | null;
  if (!n || VIRTUAL_GPU_RE.test(n)) return { name: n, kind: 'virtual', slot: '' };
  if (BASIC_GPU_RE.test(n)) return { name: n, kind: 'basic', slot: '' };
  if ((m = /RTX\s+A(\d{3,4})\b/i.exec(n))) return { name: n, kind: 'dgpu', slot: m[1] };
  if ((m = /Quadro\s+[A-Z]*?(\d{3,4})\b/i.exec(n))) return { name: n, kind: 'dgpu', slot: m[1] };
  if ((m = /(?:GeForce|NVIDIA)\s+(?:RTX|GTX|GT|MX)?\s*(\d{3,4})\s*(Ti|SUPER)?\b/i.exec(n))) {
    const suf = m[2] ? (/^ti$/i.test(m[2]) ? 'TI' : 'S') : '';
    return { name: n, kind: 'dgpu', slot: m[1] + suf };
  }
  if ((m = /Radeon\s+(?:\(TM\)\s+)?RX\s*(\d{3,4})\s*(XT)?/i.exec(n))) return { name: n, kind: 'dgpu', slot: m[1] + (m[2] ? 'XT' : '') };
  if (/Arc\(TM\)\s+[AB]\d{3}\b/i.test(n)) return { name: n, kind: 'unknown', slot: '' }; // 외장 Arc A·B 시리즈 — 관례 없음
  if (/\bArc\b/i.test(n)) return { name: n, kind: 'arc', slot: '' };
  if (/Intel/i.test(n) && /(UHD|HD|Iris|Graphics)/i.test(n)) return { name: n, kind: 'igpu', slot: '' };
  if (/Radeon/i.test(n) && /(Graphics|Vega)/i.test(n) && !/RX|Pro\s|HD\s\d/i.test(n)) return { name: n, kind: 'igpu', slot: '' };
  if (/Adreno/i.test(n)) return { name: n, kind: 'igpu', slot: '' };
  return { name: n, kind: 'unknown', slot: '' };
}

// ───────── 원문 하나 ─────────

function firstValueLine(lines: readonly string[]): string {
  for (const l of lines) {
    const v = l.trim();
    if (v) return v;
  }
  return '';
}

/**
 * 원문 → ParsedRaw. 같은 글이면 같은 결과(서버가 [저장] 때 다시 부름 — 화면 결과를 믿지 않음).
 * 못 읽은 값은 ''·null·[] — 6조각 '?' 판단은 summary.ts.
 */
export function parseOverhaulRaw(text: string): ParsedRaw {
  const canonical = overhaulRawCanonical(text);
  const format = rawFormatOf(canonical);
  const rawAssetId = rawAssetIdOf(canonical, format);
  const blocks = splitRawBlocks(canonical);
  const serialRaw = firstValueLine(pickBlock(blocks, /^시리얼/));
  const empty: ParsedRaw = {
    format,
    rawAssetId,
    serialRaw,
    readable: false,
    boardMaker: '',
    boardModel: '',
    osCaption: '',
    osArch: '',
    cpu: null,
    memory: [],
    memoryTotalGb: null,
    gpus: [],
    disks: [],
    mac: false,
  };
  if (format !== 'new' && format !== 'hostname' && format !== 'old') return empty;

  const names = format === 'old' ? BLOCK_NAMES.old : BLOCK_NAMES.bracket;
  const sections = format === 'old' ? splitOldRawBlocks(canonical) : blocks;
  const board = kvRecords(pickBlock(sections, names.board))[0] ?? {};
  const os = kvRecords(pickBlock(sections, names.os))[0] ?? {};
  const cpuRec = kvRecords(pickBlock(sections, names.cpu))[0] ?? {};
  const cpuName = oneSpace(cpuRec.Name ?? '');
  const cpu: ParsedCpu | null = cpuName
    ? { name: cpuName, cores: intOrNull(cpuRec.NumberOfCores), threads: intOrNull(cpuRec.NumberOfLogicalProcessors) }
    : null;
  const memory = parseMemory(pickBlock(sections, names.memory));
  const gpus = kvRecords(pickBlock(sections, names.gpu))
    .map((r) => r.Name)
    .filter((x): x is string => x !== undefined)
    .map(classifyGpu);
  return {
    ...empty,
    readable: true,
    boardMaker: oneSpace(board.Manufacturer ?? ''),
    boardModel: oneSpace(board[names.boardModelKey] ?? ''),
    osCaption: oneSpace(os.Caption ?? ''),
    osArch: oneSpace(os.OSArchitecture ?? ''),
    cpu,
    memory: memory ?? [],
    memoryTotalGb: memoryTotalGb(memory),
    gpus,
    disks: parseDisks(pickBlock(sections, names.disk)),
    mac: /^Apple\b/i.test(cpuName),
  };
}
