/**
 * IT 운영 보고서 종이 글자(순수 — 화면·인쇄·수정 칸 공용). 종이 모양 = 참고 이미지(2026-12-16 사용자).
 * 자동 = ITAS·임대리스트에서 바로 나오는 숫자만(관리 자산·기술지원·완료/진행·자산 변동·영역별 접수 건수).
 * 사람 판단 칸(결론·상태·확인 내용·다음 조치·절감·원격/방문 건수·관리 필요·다음 달 조치)은 담당자 입력 — 비면 빈칸.
 */
import { isMonthPeriod } from './period';
import type { OpsAreaKey, OpsAreaStatus, OpsAuto, OpsManual } from './types';

/** 1234 → '1,234'(서버·브라우저 같은 글자 — toLocaleString 안 씀) */
export function fmtNum(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 머리 오른쪽 기간 — '2026. 11' · '2026'(연간) */
export function periodDot(p: string): string {
  return isMonthPeriod(p) ? `${p.slice(0, 4)}. ${p.slice(5, 7)}` : p;
}

/** 'YYYY-MM-DD' → '2026. 11. 30.'(꼴이 안 맞으면 '') */
export function dateDot(ymd: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd ?? ''));
  return m ? `${m[1]}. ${m[2]}. ${m[3]}.` : '';
}

export type AssetsNow = { total: number | null; pc: number | null; monitor: number | null; manual: boolean };

/** 지금 관리 자산 — 임대리스트로 센 수 → 없으면 담당자가 적은 합계(종류는 모름) → 없으면 전부 null */
export function assetsNow(a: OpsAuto, m: OpsManual): AssetsNow {
  if (a.assets.state === 'ok') return { total: a.assets.total, pc: a.assets.desktop + a.assets.laptop, monitor: a.assets.monitor, manual: false };
  if (typeof m.assetTotal === 'number') return { total: m.assetTotal, pc: null, monitor: null, manual: true };
  return { total: null, pc: null, monitor: null, manual: false };
}

/** 지난 보고서 대비 관리 자산 합계 변동(비교할 수 없으면 null) */
export function assetDiff(a: OpsAuto, m: OpsManual): number | null {
  const now = assetsNow(a, m).total;
  return a.assetsPrev && now != null ? now - a.assetsPrev.total : null;
}

/** 변동 글자 — +1대 · -2대 · 변동 없음 */
export function diffText(d: number): string {
  return d === 0 ? '변동 없음' : `${d > 0 ? '+' : ''}${fmtNum(d)}대`;
}

/**
 * 영역 표 "확인 내용"의 자동 글자(사실만). PC·노트북 = 관리 대수, 자산·서비스 이력 = 자산 변동, 모든 영역 = 그 영역 ITAS 접수 건수.
 * 담당자가 쓴 확인 내용은 이 글자 뒤에 ', '로 붙음.
 */
export function areaAutoText(a: OpsAuto, key: OpsAreaKey, m: OpsManual): string {
  const bits: string[] = [];
  if (key === 'pc') {
    const now = assetsNow(a, m);
    if (now.pc != null) bits.push(`${fmtNum(now.pc)}대 관리`);
    else if (now.total != null) bits.push(`관리 자산 ${fmtNum(now.total)}대`);
  }
  if (key === 'asset') {
    const d = assetDiff(a, m);
    if (d != null) bits.push(d === 0 ? '자산 변동 없음' : `자산 ${diffText(d)} 변동`);
  }
  const row = a.areas.find((x) => x.key === key);
  if (row && row.received > 0) bits.push(`기술지원 ${row.received}건${row.open > 0 ? `(진행 ${row.open})` : ''}`);
  return bits.join(', ');
}

export function areaContent(auto: string, note: string | undefined): string {
  const n = String(note ?? '').trim();
  return auto && n ? `${auto}, ${n}` : auto || n;
}

export type AreaTone = 'ok' | 'warn' | 'bad' | 'none';
export const AREA_TONE: Record<OpsAreaStatus, AreaTone> = { 정상: 'ok', 주의: 'warn', '조치 필요': 'bad', 미확인: 'none' };

export type PaperItem = { title: string; details: string[] };

const BULLET = /^\s*[-·•*‐–]\s*/;
const NUMBER = /^\s*(?:\d{1,2}\s*[.)]|\(\d{1,2}\)|[①-⑳])\s*/;

/**
 * 관리 필요 사항·다음 달 조치 글 → 항목. 한 줄 = 한 항목, '-'(·•)로 시작하는 줄 = 바로 위 항목의 설명.
 * 줄이 전부 '-'로 시작하면(옛 버릇 "- 가\n- 나") 줄마다 항목. 앞 번호(1. · 1) · ①)는 뗌(종이가 다시 매김).
 */
export function parseItems(s: string | undefined): PaperItem[] {
  const lines = String(s ?? '')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l) => l.trim());
  const allBullets = lines.length > 0 && lines.every((l) => BULLET.test(l));
  const out: PaperItem[] = [];
  for (const l of lines) {
    if (!allBullets && BULLET.test(l) && out.length) {
      const d = l.replace(BULLET, '').trim();
      if (d) out[out.length - 1].details.push(d);
      continue;
    }
    const t = l.replace(BULLET, '').replace(NUMBER, '').trim();
    if (t) out.push({ title: t, details: [] });
  }
  return out;
}

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮';
/** 0부터 → ①…⑮, 그 뒤는 '16.' */
export function circled(i: number): string {
  return i < CIRCLED.length ? CIRCLED[i] : `${i + 1}.`;
}

/** 결론 옆 "관리 필요 N건" — 관리 필요 사항 항목 수, 없으면 주의·조치 필요 영역 수(0 이면 안 보임) */
export function needCount(m: OpsManual): number {
  const n = parseItems(m.issues).length;
  if (n > 0) return n;
  return Object.values(m.areas ?? {}).filter((x) => x?.status === '주의' || x?.status === '조치 필요').length;
}
