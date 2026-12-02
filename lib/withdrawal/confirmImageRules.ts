/**
 * 반출 보고 — 영업 확인서 그림(JPEG) 파일 이름·고르기 규칙 (순수 — import 없음, Node·브라우저·서버 어디서나).
 * 설계 docs/tasks/2026-12-01-withdrawal-confirm-image.md I10·I11·I17·I24.
 *
 * 저장소(prep-photos) 경로: withdrawal/<보고 id>/cf-<확인서 id>-<batch 13자리>-p<k>of<n>-<16진 8>.jpg
 *   batch = 화면이 캡처를 시작한 시각(ms). 같은 확인서를 다시 만들면 batch 가 새로 생김.
 *   "다 갖춘" batch = p1~pn 이 전부 올라가 있는 것. 새 batch 가 중간에 끊겼으면 옛 다 갖춘 batch 를 씀.
 * 현장 사진 이름(`<13자리>-<16진 12>.jpg`)과 절대 안 겹침 — 맨 앞이 `cf-`.
 */

/** 확인서 한 건에서 만드는 최대 장 수(I7) */
export const CONFIRM_IMAGE_MAX_PAGES = 6;
/** 보고 하나에 쌓이는 확인서 그림 파일 수 상한 — 모든 batch 합(I24) */
export const CONFIRM_IMAGE_MAX_FILES_PER_REPORT = 20;
/** 장 가로 px(A4 150dpi) */
export const CONFIRM_IMAGE_WIDTH = 1240;
/** JPEG 품질 — 장이 2MB 를 넘으면 RETRY 로 한 번 더 */
export const CONFIRM_IMAGE_QUALITY = 0.8;
export const CONFIRM_IMAGE_QUALITY_RETRY = 0.65;
/** 한 장 상한(현장 사진 한도와 같음) */
export const CONFIRM_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
/** 캡처 iframe 이 보낸 blob 의 받아 줄 상한(부모가 다시 구우므로 넉넉히) */
export const CONFIRM_IMAGE_RAW_MAX_BYTES = 3 * 1024 * 1024;
/** 받은 그림 크기 검사 범위 */
export const CONFIRM_IMAGE_RAW_MIN_W = 600;
export const CONFIRM_IMAGE_RAW_MAX_W = 2400;
export const CONFIRM_IMAGE_RAW_MIN_H = 600;
export const CONFIRM_IMAGE_RAW_MAX_H = 4000;
/** batch 가 지금 시각에서 이만큼(±24시간) 안이어야 서버가 받음 */
export const CONFIRM_IMAGE_BATCH_WINDOW_MS = 24 * 60 * 60 * 1000;

/** 확인서 id 꼴 = config.ts WITHDRAWAL_CONFIRM_ID_PATTERN 과 같게(그 파일은 안 건드려 여기에 따로) */
export const CONFIRM_ID_SHAPE = /^[a-z0-9]{6,32}$/;

/** 파일 이름(폴더 뺀 이름) */
export const CONFIRM_FILE_NAME = /^cf-([a-z0-9]{6,32})-(\d{13})-p([1-6])of([1-6])-[0-9a-f]{8}\.jpg$/;

export interface ParsedConfirmFile {
  name: string;
  confirmId: string;
  batch: string;
  page: number;
  total: number;
}

/** 파일 이름 만들기 — 값이 규칙에 안 맞으면 null(서버가 이걸로 이름을 정함) */
export function buildConfirmFileName(a: { confirmId: string; batch: string; page: number; total: number; hex8: string }): string | null {
  const name = `cf-${a.confirmId}-${a.batch}-p${a.page}of${a.total}-${a.hex8}.jpg`;
  const p = parseConfirmFileName(name);
  return p && p.page <= p.total ? name : null;
}

/** 이름 읽기 — 꼴이 틀렸거나 k > n 이면 null. 경로(`/` 든 것)는 거절 — 폴더 뺀 이름만 */
export function parseConfirmFileName(name: unknown): ParsedConfirmFile | null {
  if (typeof name !== 'string') return null;
  const m = CONFIRM_FILE_NAME.exec(name);
  if (!m) return null;
  const page = Number(m[3]);
  const total = Number(m[4]);
  if (page > total) return null;
  return { name, confirmId: m[1], batch: m[2], page, total };
}

/** batch 가 지금 ±24시간 안인지(13자리 ms 글자) */
export function isFreshBatch(batch: unknown, nowMs: number): boolean {
  if (typeof batch !== 'string' || !/^\d{13}$/.test(batch)) return false;
  const t = Number(batch);
  return Number.isFinite(t) && Math.abs(nowMs - t) <= CONFIRM_IMAGE_BATCH_WINDOW_MS;
}

export interface ConfirmImageBatch {
  confirmId: string;
  batch: string;
  total: number;
  /** 파일 이름(폴더 뺀) — p1..pn 순, 길이 = total */
  names: string[];
}

/**
 * 파일 이름 목록 → 확인서별 **가장 새 다 갖춘** batch(p1~pn 전부 있음).
 * - confirmIds 를 주면 그 확인서만(결과도 그 순서), 안 주면 이름에 나온 모든 확인서(확인서 id 글자 순).
 * - 같은 (확인서, batch) 에서 total 이 서로 다른 파일이 섞였으면(이름 규칙 밖 — 비정상) 그 batch 는 버림.
 * - 같은 장(p k)이 둘이면(hex 다름 — 재시도 중복) 이름 글자 순 첫 번째만.
 * - 다 갖춘 batch 가 없는 확인서는 결과에 없음.
 */
export function pickCompleteBatches(names: readonly string[], confirmIds?: readonly string[]): ConfirmImageBatch[] {
  const want = confirmIds ? new Set(confirmIds) : null;
  // 확인서 → batch → { total, pages: Map<k,name>, bad }
  type Acc = { total: number; pages: Map<number, string>; bad: boolean };
  const byConfirm = new Map<string, Map<string, Acc>>();
  for (const n of names) {
    const p = parseConfirmFileName(n);
    if (!p) continue;
    if (want && !want.has(p.confirmId)) continue;
    let batches = byConfirm.get(p.confirmId);
    if (!batches) byConfirm.set(p.confirmId, (batches = new Map()));
    let acc = batches.get(p.batch);
    if (!acc) batches.set(p.batch, (acc = { total: p.total, pages: new Map(), bad: false }));
    if (acc.total !== p.total) {
      acc.bad = true;
      continue;
    }
    const prev = acc.pages.get(p.page);
    if (prev === undefined || p.name < prev) acc.pages.set(p.page, p.name);
  }
  const out = new Map<string, ConfirmImageBatch>();
  for (const [confirmId, batches] of byConfirm) {
    const sorted = [...batches.entries()].sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0)); // 새 batch 먼저
    for (const [batch, acc] of sorted) {
      if (acc.bad) continue;
      const list: string[] = [];
      for (let k = 1; k <= acc.total; k += 1) {
        const nm = acc.pages.get(k);
        if (nm === undefined) break;
        list.push(nm);
      }
      if (list.length === acc.total) {
        out.set(confirmId, { confirmId, batch, total: acc.total, names: list });
        break;
      }
    }
  }
  if (confirmIds) {
    const ordered: ConfirmImageBatch[] = [];
    const seen = new Set<string>();
    for (const id of confirmIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const b = out.get(id);
      if (b) ordered.push(b);
    }
    return ordered;
  }
  return [...out.values()].sort((a, b) => (a.confirmId < b.confirmId ? -1 : a.confirmId > b.confirmId ? 1 : 0));
}

/**
 * 보낸 뒤 지울 확인서 그림 파일 — `picked`(pickCompleteBatches 결과) 에 안 들어간 cf- 파일 전부:
 * 고르지 않은 확인서의 것 + 고른 확인서의 옛 batch·덜 올라간 batch. cf- 꼴이 아닌 이름(현장 사진 등)은 절대 안 넣음.
 */
export function pickConfirmFilesToDelete(names: readonly string[], picked: readonly ConfirmImageBatch[]): string[] {
  const keep = new Set<string>();
  for (const b of picked) for (const n of b.names) keep.add(n);
  const del: string[] = [];
  for (const n of names) {
    if (parseConfirmFileName(n) && !keep.has(n)) del.push(n);
  }
  return del;
}

/** 한 확인서 그림 전부(모든 batch)의 파일 이름 — 확인서를 뺄 때 DELETE 용 */
export function pickConfirmFilesOf(names: readonly string[], confirmId: string): string[] {
  const out: string[] = [];
  for (const n of names) {
    const p = parseConfirmFileName(n);
    if (p && p.confirmId === confirmId) out.push(n);
  }
  return out;
}

/** 지금 있는 cf- 파일 수 + 더할 수로 한도(보고당 20개)를 넘는지 */
export function overConfirmFileLimit(existing: readonly string[], adding = 1): boolean {
  let n = 0;
  for (const x of existing) if (parseConfirmFileName(x)) n += 1;
  return n + adding > CONFIRM_IMAGE_MAX_FILES_PER_REPORT;
}

/** 장 순서(p1..pn)로 정렬한 복사본 — cf- 아닌 이름은 뺌 */
export function sortConfirmPages(names: readonly string[]): ParsedConfirmFile[] {
  const list: ParsedConfirmFile[] = [];
  for (const n of names) {
    const p = parseConfirmFileName(n);
    if (p) list.push(p);
  }
  return list.sort((a, b) =>
    a.confirmId !== b.confirmId ? (a.confirmId < b.confirmId ? -1 : 1) : a.batch !== b.batch ? (a.batch < b.batch ? -1 : 1) : a.page - b.page,
  );
}
