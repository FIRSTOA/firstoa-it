/**
 * IT 운영 보고서 — 신규 업체 수동 등록 규칙(순수 — 서버 검사·화면 미리 검사가 같이 씀). 사용자 2026-12-24 "ITAS 에 등록되지 않은 신규 유지보수 고객".
 * - 업체명(필수 2~60자) · 지점명 · 고객 담당자 · 연락처 · 계약 시작일 · 비고. 보고서에 보이는 업체명 = '업체명 지점명'(지점명이 있으면).
 * - 업체 열쇠 = 보이는 업체명의 nameCore(ITAS 업체 묶기와 같은 정리) — 이름만 보고 다른 업체와 합치지 않게 서버가 따로 막음(query.registerOpsManualCompany).
 * - 저장 꼴(it_ops_companies.profile, SQL 71): { manual: true, base, branch, contact, phone, since, note, at, by }.
 *   연락처는 전화번호일 수 있어 목록 응답·로그·오류 글에 넣지 않음.
 */
import { companyFlagOf, nameCore, NO_NAME_KEY, PREFIX_MIN } from './company';
import { OPS_PROFILE_MAX, type OpsCompanyProfile, type OpsProfileInput } from './types';

const len = (s: string): number => Array.from(s).length;
const line = (v: unknown): string => (typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim() : '');
const block = (v: unknown): string =>
  typeof v === 'string'
    ? v
        .normalize('NFC')
        .replace(/\r\n?/g, '\n')
        .replace(/[^\S\n]+/g, ' ')
        .split('\n')
        .map((x) => x.trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    : '';

export const PROFILE_LABEL: Record<keyof OpsProfileInput, string> = { base: '업체명', branch: '지점명', contact: '담당자', phone: '연락처', since: '계약 시작일', note: '비고' };

/** 보고서에 보이는 업체명 */
export const manualNameOf = (p: Pick<OpsProfileInput, 'base' | 'branch'>): string => (p.branch ? `${p.base} ${p.branch}` : p.base);

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
function realDate(s: string): boolean {
  const m = DATE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) && Number(m[1]) >= 1990 && Number(m[1]) <= 2100;
}

export type ProfileCheck = { ok: true; value: OpsProfileInput; name: string; key: string } | { ok: false; field: keyof OpsProfileInput; error: string };

/** 화면이 보낸 칸 → 정리한 값·보이는 이름·열쇠, 틀린 칸이 있으면 그 칸과 까닭(글자를 몰래 자르지 않음) */
export function checkProfileInput(v: unknown): ProfileCheck {
  const s = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const value: OpsProfileInput = { base: line(s.base), branch: line(s.branch), contact: line(s.contact), phone: line(s.phone), since: line(s.since), note: block(s.note) };
  for (const f of ['base', 'branch', 'contact', 'phone', 'note'] as const) {
    if (len(value[f]) > OPS_PROFILE_MAX[f]) return { ok: false, field: f, error: `${PROFILE_LABEL[f]}은 ${OPS_PROFILE_MAX[f]}자까지 적을 수 있어요(지금 ${len(value[f])}자)` };
  }
  if (!value.base) return { ok: false, field: 'base', error: '업체명을 적어 주세요(필수)' };
  if (len(value.base) < 2) return { ok: false, field: 'base', error: '업체명은 2자 이상 적어 주세요' };
  if (value.phone && !/^[0-9+\-() ]+$/.test(value.phone)) return { ok: false, field: 'phone', error: '연락처는 숫자와 - + ( ) 만 적어 주세요' };
  if (value.since && !realDate(value.since)) return { ok: false, field: 'since', error: '계약 시작일은 달력에서 골라 주세요(예 2026-01-31)' };
  const name = manualNameOf(value);
  const key = nameCore(name);
  if (!key || key === NO_NAME_KEY || companyFlagOf(key) !== '') return { ok: false, field: 'base', error: '업체로 보기 어려운 이름이에요(개인·테스트·숫자만 …) — 고객사의 실제 상호를 적어 주세요' };
  return { ok: true, value, name, key };
}

/** 저장된 profile 칸 → 손으로 등록한 업체의 정보(아니면 null — 예전처럼 ITAS 목록에서 등록한 업체) */
export function cleanProfile(raw: unknown): OpsCompanyProfile | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const s = raw as Record<string, unknown>;
  if (s.manual !== true) return null;
  const t = (x: unknown): string => (typeof x === 'string' ? x : '');
  return { manual: true, base: t(s.base), branch: t(s.branch), contact: t(s.contact), phone: t(s.phone), since: t(s.since), note: t(s.note), at: t(s.at), by: t(s.by) };
}

/** 같은 열쇠는 아니지만 헷갈릴 만한 업체 — 한쪽이 다른 쪽을 품거나(3자 이상) 앞 3자 이상이 같음. 이름만 돌려줌(최대 max) */
export function similarTo(key: string, others: readonly { key: string; name: string }[], max = 5): string[] {
  const out: string[] = [];
  const k = Array.from(key);
  for (const o of others) {
    if (!o.key || o.key === key || o.key === NO_NAME_KEY) continue;
    const b = Array.from(o.key);
    const short = Math.min(k.length, b.length);
    let same = 0;
    while (same < short && k[same] === b[same]) same += 1;
    const holds = short >= PREFIX_MIN && (key.includes(o.key) || o.key.includes(key));
    if (holds || same >= PREFIX_MIN) {
      if (!out.includes(o.name)) out.push(o.name);
      if (out.length >= max) break;
    }
  }
  return out;
}
