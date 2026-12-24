/**
 * IT 운영 보고서 종이 글자(순수 — 화면·인쇄·수정 칸 공용). 종이 모양 = 사용자 견본(2026-12-16 5차).
 * 저절로 나오는 것 = ① ITAS·임대리스트 숫자(관리 자산·변동·기술지원·완료/진행·영역별 접수 건수)와 그 숫자로 만든 문장(진행 중인 요청)
 *   ② 고객 환경 파악 점검(영역 상태·확인 내용·다음 조치, 그걸로 만든 결론·관리 필요·다음 달 조치·제안 — env.ts).
 * 담당자가 쓴 칸이 있으면 그 글이 대신함(빈 글자도 '일부러 비움'). 그 밖의 칸은 안 적으면 '점검 기록 없음'·'미집계'·'산정 전'·'미입력'·'확인 필요'.
 * 빈 양식 보고서(auto.blank — blank.ts): ITAS 숫자로 만든 문장은 안 씀(접수 0건이라고 지어내지 않게) — 안 적은 글 칸은 '미입력'.
 */
import { autoConclusion, autoIssues, autoPlan } from './aggregate';
import { BLANK_NONE, isBlank } from './blank';
import { isMonthPeriod } from './period';
import { OPS_AREAS, OPS_PRICE_QUOTE, OPS_PROPOSALS_MAX, type OpsAreaKey, type OpsAreaStatus, type OpsAuto, type OpsEnvArea, type OpsManual, type OpsProposal } from './types';

/** 1234 → '1,234'(서버·브라우저 같은 글자 — toLocaleString 안 씀) */
export function fmtNum(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 머리 오른쪽 기간 — '2026년 11월' · '2026년'(연간) */
export function periodText(p: string): string {
  return isMonthPeriod(p) ? `${p.slice(0, 4)}년 ${Number(p.slice(5, 7))}월` : `${p}년`;
}

/** 'YYYY-MM-DD' → '2026. 11. 30.'(꼴이 안 맞으면 '') */
export function dateDot(ymd: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd ?? ''));
  return m ? `${m[1]}. ${m[2]}. ${m[3]}.` : '';
}

// ───────── 관리 자산 ─────────

export type AssetsNow = { total: number | null; pc: number | null; monitor: number | null; manual: boolean };

/** 지금 관리 자산 — 합계는 담당자가 적은 수(사유와 함께) → 임대리스트로 센 수 → null. 종류(PC·모니터)는 임대리스트로 센 것만 */
export function assetsNow(a: OpsAuto, m: OpsManual): AssetsNow {
  const auto = a.assets.state === 'ok' ? a.assets : null;
  const own = typeof m.assetTotal === 'number' ? m.assetTotal : null;
  return { total: own ?? auto?.total ?? null, pc: auto ? auto.desktop + auto.laptop : null, monitor: auto ? auto.monitor : null, manual: own != null };
}

/** 신규 등록·회수 대수 — 담당자가 적은 수 → 앞 보고서와 자산번호를 견준 수 → null */
export function assetMoveNow(a: OpsAuto, m: OpsManual): { added: number | null; removed: number | null } {
  return { added: typeof m.assetNew === 'number' ? m.assetNew : (a.assetMove?.added ?? null), removed: typeof m.assetOut === 'number' ? m.assetOut : (a.assetMove?.removed ?? null) };
}

/** 앞 기간 대비 — 담당자가 적은 값 → 앞 보고서의 합계와 비교 → 신규 − 회수 → null */
export function assetDiff(a: OpsAuto, m: OpsManual): number | null {
  return typeof m.assetDiff === 'number' ? m.assetDiff : assetDiffCalc(a, m);
}

/** 앞 기간 대비를 지금 수량으로 계산한 값(담당자가 적은 '대비'는 안 봄) */
export function assetDiffCalc(a: OpsAuto, m: OpsManual): number | null {
  const now = assetsNow(a, m).total;
  if (a.assetsPrev && now != null) return now - a.assetsPrev.total;
  const mv = assetMoveNow(a, m);
  return mv.added != null && mv.removed != null ? mv.added - mv.removed : null;
}

/** 변동 글자 — +1대 · -2대 · 변동 없음 */
export function diffText(d: number): string {
  return d === 0 ? '변동 없음' : `${d > 0 ? '+' : ''}${fmtNum(d)}대`;
}

// ───────── 관리영역 표 ─────────

/** 이 영역의 고객 환경 파악 점검(없으면 null) */
export function envAreaOf(a: OpsAuto, key: OpsAreaKey): OpsEnvArea | null {
  return a.env.state === 'ok' ? (a.env.areas.find((x) => x.key === key) ?? null) : null;
}

/** 영역 상태 — 담당자가 고른 것 → 점검 결과 → 미확인 */
export function areaStatusOf(a: OpsAuto, m: OpsManual, key: OpsAreaKey): OpsAreaStatus {
  return m.areas?.[key]?.status ?? envAreaOf(a, key)?.status ?? '미확인';
}

/** "확인 내용" 앞의 자동 숫자 — PC·노트북 = 관리 대수, 자산관리 = 등록·신규·회수 대수, 모든 영역 = 그 영역 ITAS 접수 건수 */
export function areaAutoText(a: OpsAuto, key: OpsAreaKey, m: OpsManual): string {
  const bits: string[] = [];
  const now = assetsNow(a, m);
  if (key === 'pc' && now.pc != null) bits.push(`${fmtNum(now.pc)}대 관리`);
  if (key === 'asset') {
    if (now.total != null) bits.push(`등록 자산 ${fmtNum(now.total)}대`);
    const mv = assetMoveNow(a, m);
    if (mv.added != null && mv.removed != null) bits.push(mv.added || mv.removed ? `신규 ${fmtNum(mv.added)}대·회수 ${fmtNum(mv.removed)}대` : '신규·회수 없음');
  }
  const row = a.areas.find((x) => x.key === key);
  if (row && row.received > 0) bits.push(`기술지원 ${row.received}건${row.open > 0 ? `(진행 ${row.open})` : ''}`);
  return bits.join(', ');
}

/** 확인 내용 글 — 담당자가 쓴 것 → 점검 내용 */
export function areaNoteOf(a: OpsAuto, m: OpsManual, key: OpsAreaKey): string {
  return m.areas?.[key]?.note ?? envAreaOf(a, key)?.content ?? '';
}

/** 확인 내용이 빈 미점검 영역에 보일 글자 — 담당자가 일부러 비운 칸('')은 빈칸 그대로 */
export const NO_CHECK_TEXT = '점검 기록 없음';
export function noCheckText(a: OpsAuto, m: OpsManual, key: OpsAreaKey): string {
  return m.areas?.[key]?.note === undefined && areaStatusOf(a, m, key) === '미확인' ? (isBlank(a) ? BLANK_NONE : NO_CHECK_TEXT) : '';
}

/** 다음 조치 — 담당자가 쓴 것 → 점검에서 나온 조치(표에는 둘까지) */
export function areaNextOf(a: OpsAuto, m: OpsManual, key: OpsAreaKey): string {
  return m.areas?.[key]?.next ?? (envAreaOf(a, key)?.nexts ?? []).slice(0, 2).join(', ');
}

export function areaContent(auto: string, note: string | undefined): string {
  const n = String(note ?? '').trim();
  return auto && n ? `${auto}, ${n}` : auto || n;
}

export type AreaTone = 'ok' | 'warn' | 'bad' | 'none';
export const AREA_TONE: Record<OpsAreaStatus, AreaTone> = { 정상: 'ok', 주의: 'warn', '조치 필요': 'bad', 미확인: 'none' };

/** 종이에 쓴 점검의 날짜('2026. 12. 10.' 또는 '2026. 12. 01. ~ 2026. 12. 10.') — 점검 결과를 그대로 쓴 영역이 없으면 '' */
export function envDates(a: OpsAuto, m: OpsManual): string {
  if (a.env.state !== 'ok') return '';
  const days = a.env.areas.filter((x) => x.status !== '미확인' && !m.areas?.[x.key]?.status && x.on).map((x) => x.on).sort();
  if (!days.length) return '';
  const first = dateDot(days[0]);
  const last = dateDot(days[days.length - 1]);
  return first === last ? last : `${first} ~ ${last}`;
}

// ───────── 요약 · 관리 필요 · 다음 조치 · 제안 ─────────

const ATTENTION: readonly OpsAreaStatus[] = ['조치 필요', '주의'];

/** 조치 필요 → 주의 순의 영역들(담당자가 고친 상태 기준) */
function attentionAreas(a: OpsAuto, m: OpsManual) {
  return ATTENTION.flatMap((s) => OPS_AREAS.filter((x) => areaStatusOf(a, m, x.key) === s).map((x) => ({ ...x, status: s })));
}

/** 영역 상태로 만든 요약(본 영역이 하나도 없으면 '') */
function autoSummary(a: OpsAuto, m: OpsManual): string {
  const seen = OPS_AREAS.filter((x) => m.areas?.[x.key]?.status || x.key === 'asset' || envAreaOf(a, x.key)?.checked).filter((x) => areaStatusOf(a, m, x.key) !== '미확인');
  if (!seen.length) return '';
  const good = seen.filter((x) => areaStatusOf(a, m, x.key) === '정상').length;
  const left = OPS_AREAS.filter((x) => x.key !== 'asset' && !seen.includes(x)).length;
  const names = (s: OpsAreaStatus) => seen.filter((x) => areaStatusOf(a, m, x.key) === s).map((x) => x.label).join(', ');
  const out = [good === seen.length ? `점검한 관리영역 ${good}개가 모두 양호합니다.` : good ? `점검한 관리영역 ${seen.length}개 중 ${good}개가 양호합니다.` : `관리영역 ${seen.length}개를 점검했습니다.`];
  if (names('조치 필요')) out.push(`조치가 필요한 영역: ${names('조치 필요')}.`);
  if (names('주의')) out.push(`추가 확인이 필요한 영역: ${names('주의')}.`);
  if (left) out.push(`나머지 ${left}개 영역은 점검 전입니다.`);
  return out.join(' ');
}

export type TextKey = 'conclusion' | 'issues' | 'plan';

/** 점검 결과(와 담당자가 고른 상태) + ITAS 접수 숫자로 만든 글 — 담당자가 그 칸을 안 썼을 때 종이에 나옴. 결론은 점검이 없을 때만 접수 문장 */
export function autoTextOf(k: TextKey, a: OpsAuto, m: OpsManual): string {
  // 빈 양식 — 담당자가 고른 영역 상태로 만든 글만(ITAS 접수 문장은 안 씀)
  const itas = !isBlank(a);
  if (k === 'conclusion') return autoSummary(a, m) || (itas ? autoConclusion(a) : '');
  const list = attentionAreas(a, m);
  if (k === 'issues') return [...list.map((x) => `${x.label} — ${areaNoteOf(a, m, x.key).trim() || '추가 확인 필요'}`), ...(itas ? autoIssues(a) : [])].join('\n');
  const nexts = list.flatMap((x) => {
    const own = m.areas?.[x.key]?.next;
    return own !== undefined ? [own.trim()] : (envAreaOf(a, x.key)?.nexts ?? []);
  });
  return [...new Set(nexts.filter(Boolean))]
    .slice(0, 8)
    .concat(itas ? autoPlan(a) : [])
    .join('\n');
}

/** 종이에 나올 글 — 담당자가 쓴 것(빈 글자도) → 저절로 만든 글 */
export function textOf(k: TextKey, a: OpsAuto, m: OpsManual): string {
  return m[k] ?? autoTextOf(k, a, m);
}

/** 영역마다 권할 상품. when 이 있는 셋은 견본의 기본 상품(늘 후보로 보임) — when 은 '이럴 때 권함'이지 고객 상태가 아님 */
const PRODUCTS: Record<OpsAreaKey, { title: string; when?: string }> = {
  pc: { title: 'PC 예방점검', when: 'SSD 반복 장애 또는 장비 노후 점검' },
  network: { title: '네트워크 점검' },
  backup: { title: 'NAS 백업·복구 점검', when: '복구 시험 미실시 또는 백업 실패 확인' },
  account: { title: '계정·권한 정리' },
  security: { title: '보안·업데이트 점검' },
  software: { title: '소프트웨어 자산관리', when: '프로그램·라이선스 관리 미흡' },
  asset: { title: '자산 현황 점검' },
};

/**
 * 고객 맞춤 IT 개선 제안 — 담당자가 저장한 목록 → 없으면 후보(주의·조치 필요 영역 + 기본 상품 셋, 전부 승인 전).
 * 금액은 안 지어냄('별도 견적'). ok 인 것만 PDF 에 나옴(옛 저장의 '전체 승인' proposalsOk 는 전부 승인으로 읽음).
 */
export function proposalsOf(a: OpsAuto, m: OpsManual): OpsProposal[] {
  if (m.proposals) return m.proposalsOk === true ? m.proposals.map((p) => ({ ...p, ok: true })) : m.proposals;
  const need = attentionAreas(a, m).map((x) => x.key);
  const keys = [...new Set([...need, ...OPS_AREAS.map((x) => x.key).filter((k) => PRODUCTS[k].when)])].slice(0, OPS_PROPOSALS_MAX);
  return OPS_AREAS.filter((x) => keys.includes(x.key)).map((x) => {
    const found = need.includes(x.key) ? areaNoteOf(a, m, x.key).trim() : '';
    return { id: x.key, title: PRODUCTS[x.key].title, reason: Array.from(found || PRODUCTS[x.key].when || '추가 확인 필요').slice(0, 120).join(''), price: OPS_PRICE_QUOTE };
  });
}

/** 상품 이름 아래 한 줄 — '까닭 · 금액' */
export function proposalLine(p: OpsProposal): string {
  return [p.reason, p.price].filter(Boolean).join(' · ');
}

/** 그 아래 덧붙는 줄 — 담당자가 적은 것만(안 적으면 견본대로 이름 + 한 줄) */
export function proposalDetails(p: OpsProposal): { label: string; text: string }[] {
  return [
    { label: '확인 근거', text: p.problem ?? '' },
    { label: '제안 내용', text: p.offer ?? '' },
    { label: '예상 효과', text: p.effect ?? '' },
  ].filter((x) => x.text.trim());
}

// ───────── 절감 추정 ─────────

/**
 * 확인된 건수 × 건당 절감시간(분) ÷ 60 = 절감시간, × 시간당 인건비 = 추정 절감금액(견본의 산식). 세 값 모두 담당자 입력 —
 * 빠진 것이 있으면 null('산정 전'). 앱이 근거 값을 지어내지 않음.
 */
export function savingsOf(m: OpsManual): { hours: number | null; cost: number | null } {
  if (typeof m.saveCases !== 'number' || typeof m.saveMinutes !== 'number') return { hours: null, cost: null };
  const minutes = m.saveCases * m.saveMinutes;
  return { hours: Math.round(minutes / 6) / 10, cost: typeof m.hourlyWage === 'number' ? Math.round((minutes * m.hourlyWage) / 60) : null };
}

// ───────── 줄글 → 항목 ─────────

export type PaperItem = { title: string; details: string[] };

const BULLET = /^\s*[-·•*‐–]\s*/;
const NUMBER = /^\s*(?:\d{1,2}\s*[.)]|\(\d{1,2}\)|[①-⑳])\s*/;

/**
 * 관리 필요 사항·다음 달 조치 글 → 항목. 한 줄 = 한 항목, '-'(·•)로 시작하는 줄 = 바로 위 항목의 설명.
 * 줄이 전부 '-'로 시작하면("- 가\n- 나") 줄마다 항목. 앞 번호(1. · 1) · ①)는 뗌.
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
