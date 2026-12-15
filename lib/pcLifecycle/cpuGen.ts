/**
 * PC CPU 세대 읽기 — 순수(실행 import = specLabel·gens, 둘 다 순수). 세대 규칙은 **이 파일 한 곳**(새 CPU 가 들어오면 여기만 고침).
 * 설계 docs/tasks/2026-12-15-pc-generation-lifecycle.md §4-2(사양 B 앞 두 조각) · §4-3(오버홀 CPU R 긴 글과 맞는지) · 사용자 답 Q4.
 *
 * 쓰지 말 것: specClassification.ts parseGubunAndSpec_ 의 gen(둘째 조각 parseInt — `225` 를 225세대로 봄),
 *             gubunRule.genFromLabel(시트 MID(B,4,2) 흉내 — `225` → 22). 둘 다 그 화면 목적엔 맞지만 세대 묶음엔 틀림.
 *
 * ── 사양(B '사양(PC라벨)') 앞 두 조각 ──
 *   CPU 조각     세대 조각                         묶음
 *   I3·I5·I7·I9  숫자 1~2자리 2~14                 인텔 N세대 (그 밖 숫자 — 예 15 — 는 확인 필요)
 *   I3·I5·I7·I9  1xx·2xx(+영문 꼬리 2자까지)        인텔 Core Nxx(울트라 아님) — 사양 `I7/240` 꼴
 *   U3·U5·U7·U9  1xx·2xx·3xx(+영문 꼬리)           울트라 시리즈N
 *   A3·A5·A7·A9  숫자 2자리                         라이젠 (첫 자리)000번대
 *   A3·A5·A7·A9  숫자 3자리(+영문 꼬리)             라이젠 (첫 자리)xx(3자리 모델 — 따로 줄)
 *   M1~M9(+PRO·MAX·ULTRA)  (둘째 조각 = 코어 수라 안 봄)  애플 MN
 *   그 밖 · 빈칸 · 빗금 없음                        정보 확인 필요(이유 글)
 *   6조각이면 splitSpecLabel 그대로, 6조각이 아니면(맥 등) 빗금으로 나눈 앞 두 조각만 봄.
 *
 * ── 오버홀 CPU(R — 오버홀 펼침 긴 글, Asset.cpu)와 맞는지 ──
 *   R 에서 같은 묶음 열쇠를 뽑음(i5-10500 → 인텔 10세대, i7-1165G7 → 11세대, Core Ultra 5 225 → 울트라 시리즈2, Core 7 240H → Core 2xx,
 *   Ryzen 5 5600G → 5000번대, Apple M4 → 애플 M4).
 *   - B·R 둘 다 읽히고 다르면 '정보 확인 필요(사양 라벨 ≠ 오버홀 CPU)' — 어느 쪽이 맞는지 고르지 않음.
 *   - B 가 비고 R 만 읽히면 '정보 확인 필요(사양 없음 · 오버홀 CPU 는 ○)' — R 을 세대로 쓰지 않음.
 *   - B 만 읽히면(R 빈칸·못 읽음) B 그대로.
 *   A '구분'은 B 의 수식이라 따로 안 맞춰 봄.
 */
import { splitSpecLabel } from '@/lib/inventory/specLabel';
import { genInfo, genKeyOf } from './gens';

export type GenCheckCode = 'gen_blank' | 'gen_unknown' | 'gen_mismatch' | 'gen_oh_only';

/** 세대 읽기 결과 — key 가 있으면 확실, null 이면 정보 확인 필요(code·reason) */
export type GenRead = { key: string; code: null; reason: '' } | { key: null; code: GenCheckCode; reason: string };

type Part = { key: string; why: '' } | { key: null; why: string };

const I_CPU = /^I[3579]$/;
const U_CPU = /^U[3579]$/;
const A_CPU = /^A[3579]$/;
const M_CPU = /^M([1-9])(?:PRO|MAX|ULTRA)?$/;

/** 사양 B 앞 두 조각 → 묶음 열쇠 */
export function genFromSpecLabel(label: string | null | undefined): Part {
  const raw = String(label ?? '').trim();
  if (!raw) return { key: null, why: '사양 빈칸' };
  const six = splitSpecLabel(raw);
  const parts = six ?? raw.split('/');
  if (parts.length < 2) return { key: null, why: '사양 글자 꼴이 아니에요(빗금 없음)' };
  const cpu = parts[0].replace(/\s+/g, '').toUpperCase();
  const g = parts[1].replace(/\s+/g, '').toUpperCase();

  const mApple = M_CPU.exec(cpu);
  if (mApple) return { key: genKeyOf('apple', Number(mApple[1])), why: '' };

  if (I_CPU.test(cpu)) {
    if (/^\d{1,2}$/.test(g)) {
      const n = Number(g);
      return n >= 2 && n <= 14 ? { key: genKeyOf('intel', n), why: '' } : { key: null, why: `인텔 i 세대 숫자가 이상해요(${n})` };
    }
    if (/^[12]\d{2}[A-Z]{0,2}$/.test(g)) return { key: genKeyOf('core', Number(g[0])), why: '' };
    return { key: null, why: '인텔 i 세대 글자를 못 읽어요' };
  }
  if (U_CPU.test(cpu)) {
    if (/^[1-3]\d{2}[A-Z]{0,2}$/.test(g)) return { key: genKeyOf('ultra', Number(g[0])), why: '' };
    return { key: null, why: '울트라 세대 글자를 못 읽어요' };
  }
  if (A_CPU.test(cpu)) {
    if (/^\d{2}$/.test(g)) return { key: genKeyOf('ryzen', Number(g[0])), why: '' };
    if (/^\d{3}[A-Z]{0,2}$/.test(g)) return { key: genKeyOf('ryzen3', Number(g[0])), why: '' };
    return { key: null, why: '라이젠 세대 글자를 못 읽어요' };
  }
  return { key: null, why: 'CPU 글자를 못 읽어요' };
}

/** 오버홀 CPU 긴 글(R) → 묶음 열쇠(못 읽으면 key null — 이유 글은 화면에 안 씀) */
export function genFromCpuText(text: string | null | undefined): Part {
  const t = String(text ?? '').trim();
  if (!t) return { key: null, why: '빈칸' };
  let m = /ULTRA\s*([3579])\s*(\d)(\d{2})/i.exec(t);
  if (m) return { key: genKeyOf('ultra', Number(m[2])), why: '' };
  m = /\bI([3579])[-\s]?(\d{4,5})/i.exec(t);
  if (m) {
    const d = m[2];
    // 5자리(10500·12400·14500) = 앞 두 자리 · 4자리 1[0-4]xx(1165·1235·1340) = 앞 두 자리 · 그 밖 4자리(8500·7200) = 앞 한 자리
    const n = d.length === 5 ? Number(d.slice(0, 2)) : d[0] === '1' && /^[0-4]$/.test(d[1]) ? Number(d.slice(0, 2)) : Number(d[0]);
    return n >= 2 && n <= 14 ? { key: genKeyOf('intel', n), why: '' } : { key: null, why: '인텔 세대 숫자 이상' };
  }
  m = /CORE(?:\(TM\))?\s*([3579])\s+(\d)(\d{2})[A-Z]/i.exec(t);
  if (m) return { key: genKeyOf('core', Number(m[2])), why: '' };
  m = /RYZEN\s*(?:AI\s*)?([3579])\s*(?:PRO\s*)?(\d)(\d{3})/i.exec(t);
  if (m) return { key: genKeyOf('ryzen', Number(m[2])), why: '' };
  m = /RYZEN\s*(?:AI\s*)?([3579])\s*(?:PRO\s*)?(\d)(\d{2})\b/i.exec(t);
  if (m) return { key: genKeyOf('ryzen3', Number(m[2])), why: '' };
  m = /APPLE\s*M(\d)/i.exec(t);
  if (m) return { key: genKeyOf('apple', Number(m[1])), why: '' };
  return { key: null, why: '형식 모름' };
}

/** 한 기기의 세대 — 사양(B)과 오버홀 CPU(R)를 같이 봄(위 머리 주석 규칙) */
export function readPcGen(specLabel: string | null | undefined, overhaulCpu: string | null | undefined): GenRead {
  const a = genFromSpecLabel(specLabel);
  const b = genFromCpuText(overhaulCpu);
  if (a.key !== null) {
    if (b.key !== null && b.key !== a.key) {
      return {
        key: null,
        code: 'gen_mismatch',
        reason: `사양 라벨(${genInfo(a.key)?.label ?? '?'}) ≠ 오버홀 CPU(${genInfo(b.key)?.label ?? '?'})`,
      };
    }
    return { key: a.key, code: null, reason: '' };
  }
  const blank = String(specLabel ?? '').trim() === '';
  if (b.key !== null) {
    return {
      key: null,
      code: 'gen_oh_only',
      reason: blank ? `사양 없음 · 오버홀 CPU 는 ${genInfo(b.key)?.label ?? '?'}` : `사양 못 읽음(${a.why}) · 오버홀 CPU 는 ${genInfo(b.key)?.label ?? '?'}`,
    };
  }
  return blank ? { key: null, code: 'gen_blank', reason: '사양 빈칸' } : { key: null, code: 'gen_unknown', reason: a.why };
}
