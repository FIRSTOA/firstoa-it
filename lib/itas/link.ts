/**
 * 같은 접수 한 줄로 합치기 규칙 — 순수(import 없음, Node 로 바로 시험 가능). 설계 「①'-L」 K12·K13.
 *  - matchCases: 확실할 때만(1:1) 저절로 합칠 짝 — T(같은 날 + 접수 시각 ±2분 + 자산/시리얼 또는 상호 앞 5자) · A(같은 날 + 자산/시리얼 + 그날 그 번호가 양쪽에 딱 하나)
 *    남는 쪽 = 앱(기본), 시트 줄에만 처리 기록이 있으면 시트 줄. 둘 다 처리 기록이면 안 냄.
 *  - maybeSameCases: "같은 건일 수 있어요" 표시만(저장 안 함) — 같은 날 + (상호 앞 5자 또는 자산/시리얼) 인 앱만 줄 ↔ 시트만 줄
 * CS isSameItCase(같은 날 + 자산 또는 상호 앞 5자)보다 좁음 — 우리는 처리 기록이 붙어 틀리면 손해가 큼.
 */

export type LinkCand = {
  id: string;
  side: 'app' | 'sheet';
  date: string; // 'YYYY-MM-DD'
  time: string; // 'HH:mm' 또는 ''(모름)
  vendor: string;
  asset: string;
  serial: string;
  hasWork: boolean;
};

const TIME_GAP_MIN = 2;
const MIN_NUM_LEN = 4;

/** 상호 비교키 — 괄호 속·법인 표기((주)·주식회사·㈜ 등)·공백·기호를 뺀 소문자 */
export function vendorKey(name: string): string {
  return (name ?? '')
    .normalize('NFKC') // ㈜ → (주), 전각 괄호 → 반각
    .replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g, '')
    .replace(/주식회사|유한회사|유한책임회사|합자회사|합명회사|사단법인|재단법인/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();
}

/** 상호 앞 5자 같음(짧은 쪽 4자 이상 — 짧은 쪽이 4자면 4자 비교) */
export function vendorNear(a: string, b: string): boolean {
  const ka = Array.from(vendorKey(a));
  const kb = Array.from(vendorKey(b));
  const n = Math.min(5, ka.length, kb.length);
  if (n < 4) return false;
  return ka.slice(0, n).join('') === kb.slice(0, n).join('');
}

/** 자산번호·시리얼 정리 — 대문자, 글자·숫자만, 4자 이상만 */
function numKeys(c: Pick<LinkCand, 'asset' | 'serial'>): string[] {
  const out: string[] = [];
  for (const v of [c.asset, c.serial]) {
    const k = (v ?? '').normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (Array.from(k).length >= MIN_NUM_LEN && !out.includes(k)) out.push(k);
  }
  return out;
}

function minutes(hm: string): number | null {
  const m = /^([01]?[0-9]|2[0-3]):([0-5][0-9])$/.exec(hm ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function timeNear(a: string, b: string): boolean {
  const x = minutes(a);
  const y = minutes(b);
  return x !== null && y !== null && Math.abs(x - y) <= TIME_GAP_MIN;
}

function sharedNums(a: string[], b: string[]): string[] {
  return a.filter((k) => b.includes(k));
}

type Strong = { a: LinkCand; s: LinkCand; rule: 'time' | 'asset' };

/** 같은 날 짝마다 T·A 판정 */
function strongPairs(app: LinkCand[], sheet: LinkCand[]): Strong[] {
  // 그날 그 번호를 가진 줄 수(A 규칙 — 양쪽에 딱 하나)
  const countApp = new Map<string, number>();
  const countSheet = new Map<string, number>();
  const appNums = new Map<string, string[]>();
  const sheetNums = new Map<string, string[]>();
  for (const c of app) {
    const ks = numKeys(c);
    appNums.set(c.id, ks);
    for (const k of ks) countApp.set(`${c.date}|${k}`, (countApp.get(`${c.date}|${k}`) ?? 0) + 1);
  }
  for (const c of sheet) {
    const ks = numKeys(c);
    sheetNums.set(c.id, ks);
    for (const k of ks) countSheet.set(`${c.date}|${k}`, (countSheet.get(`${c.date}|${k}`) ?? 0) + 1);
  }
  const out: Strong[] = [];
  for (const a of app) {
    for (const s of sheet) {
      if (!a.date || a.date !== s.date) continue;
      const shared = sharedNums(appNums.get(a.id) ?? [], sheetNums.get(s.id) ?? []);
      const numMatch = shared.length > 0;
      if (timeNear(a.time, s.time) && (numMatch || vendorNear(a.vendor, s.vendor))) {
        out.push({ a, s, rule: 'time' });
        continue;
      }
      const uniqueNum = shared.some((k) => countApp.get(`${a.date}|${k}`) === 1 && countSheet.get(`${a.date}|${k}`) === 1);
      if (uniqueNum) out.push({ a, s, rule: 'asset' });
    }
  }
  return out;
}

/**
 * K12·K13 — 저절로 합칠 짝(1:1 만). app = 시트 열쇠 없는 앱 접수, sheet = 앱 열쇠 없는 시트 줄(부르는 쪽이 지움·IT 아님·사라짐을 뺌).
 * 한 줄에 확실한 짝이 둘 이상이면 그 줄은 안 합침. 남는 쪽: 둘 다 처리 기록 → 안 냄 / 시트에만 기록 → 시트 줄 / 그 밖 → 앱 줄.
 */
export function matchCases(app: LinkCand[], sheet: LinkCand[]): Array<{ keepId: string; absorbId: string; rule: 'time' | 'asset' }> {
  const pairs = strongPairs(
    app.filter((c) => c.side === 'app'),
    sheet.filter((c) => c.side === 'sheet'),
  );
  const perApp = new Map<string, number>();
  const perSheet = new Map<string, number>();
  for (const p of pairs) {
    perApp.set(p.a.id, (perApp.get(p.a.id) ?? 0) + 1);
    perSheet.set(p.s.id, (perSheet.get(p.s.id) ?? 0) + 1);
  }
  const out: Array<{ keepId: string; absorbId: string; rule: 'time' | 'asset' }> = [];
  for (const p of pairs) {
    if (perApp.get(p.a.id) !== 1 || perSheet.get(p.s.id) !== 1) continue;
    if (p.a.hasWork && p.s.hasWork) continue;
    if (p.s.hasWork && !p.a.hasWork) out.push({ keepId: p.s.id, absorbId: p.a.id, rule: p.rule });
    else out.push({ keepId: p.a.id, absorbId: p.s.id, rule: p.rule });
  }
  return out;
}

/**
 * "같은 건일 수 있어요"(표시만) — 앱만 줄 ↔ 시트만 줄, 같은 날 + (상호 앞 5자 또는 자산·시리얼 같음).
 * 확실한 짝인데 아직 안 합친 것(둘 다 처리 기록 등)도 여기 들어감. 돌려주는 값: 접수 id → 같은 건일 수 있는 다른 접수 id 들.
 */
export function maybeSameCases(rows: LinkCand[]): Map<string, string[]> {
  const app = rows.filter((r) => r.side === 'app');
  const sheet = rows.filter((r) => r.side === 'sheet');
  const byDate = new Map<string, LinkCand[]>();
  for (const s of sheet) {
    if (!s.date) continue;
    const list = byDate.get(s.date) ?? [];
    list.push(s);
    byDate.set(s.date, list);
  }
  const out = new Map<string, string[]>();
  const add = (x: string, y: string) => {
    const list = out.get(x) ?? [];
    if (!list.includes(y)) list.push(y);
    out.set(x, list);
  };
  for (const a of app) {
    const an = numKeys(a);
    for (const s of byDate.get(a.date) ?? []) {
      const near = vendorNear(a.vendor, s.vendor) || sharedNums(an, numKeys(s)).length > 0;
      if (!near) continue;
      add(a.id, s.id);
      add(s.id, a.id);
    }
  }
  return out;
}
