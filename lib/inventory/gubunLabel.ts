/**
 * 기기 한 대의 "구분" 글자 — IT 재고 리스트 '구분' 칸 · 자산 상세 창 · 엑셀 내려받기 · 품목항목 PC 모델 사양 · 확인서 종이 `모델명 (구분)` 이
 * **모두 이 파일**을 부름(사본 금지 — 같은 기기가 화면마다 다른 구분으로 보이면 안 됨). 설계 docs/tasks/2026-12-23-gubun-spec-display.md G1~G3·Q4.
 * 순수(import 는 순수 둘뿐) — 화면·서버 둘 다.
 *
 * - 노트북·데스크탑 = **저장된** 구분 코드(앱 DB `gubun_code` — 쓰기 때 derive.deriveGubun 이 채운 값). **다시 계산하지 않음**(G2).
 *   코드 꼴이 아니면(빈칸·확인필요·#VALUE!) kind 'none' — 화면은 흐린 `구분 없음`, 종이는 괄호를 안 붙임(G3).
 * - 모니터 = 화면크기 + 부가기능(`27인치 높이조절` — assetWhat.whatOf 와 같은 글자, 재고 현황판 세부 구분과 같음).
 * - 기타주변기기 = 세부 품목(나스 …) · 빔프로젝트·그 밖 = ''.
 */
import type { Asset } from '@/lib/types';
import { whatOf } from './assetWhat';
import { isGubunCode } from './gubunRule';

/** code = PC 구분 코드 · none = PC 인데 코드가 없음 · size = 모니터 화면크기 · sub = 세부 품목 · '' = 구분을 안 씀 */
export type GubunLabelKind = 'code' | 'none' | 'size' | 'sub' | '';
export type GubunLabel = { text: string; kind: GubunLabelKind };

export type GubunLabelInput = Pick<Asset, 'category' | 'gubunCode' | 'specLabel' | 'model' | 'screen' | 'subItem'>;

const t = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export function gubunLabelOf(a: Partial<GubunLabelInput> | null | undefined): GubunLabel {
  const category = t(a?.category);
  if (category === '노트북' || category === '데스크탑') {
    const code = t(a?.gubunCode);
    return isGubunCode(code) ? { text: code, kind: 'code' } : { text: '', kind: 'none' };
  }
  if (category === '모니터') {
    const d = whatOf(a).detailCode.trim();
    return d ? { text: d, kind: 'size' } : { text: '', kind: '' };
  }
  if (category === '기타주변기기') {
    const s = t(a?.subItem);
    return s ? { text: s, kind: 'sub' } : { text: '', kind: '' };
  }
  return { text: '', kind: '' };
}

/**
 * 종이 모델명 뒤에 붙일 글자 — `' (I5일사노)'`. 구분이 비었거나 모델명에 이미 그 글자가 들어 있으면 ''
 * (조립PC 요청 모델이 `A5고사데` 인 경우 `A5고사데 (A5고사데)` 가 되지 않게 — 띄어쓰기·대소문자 무시). 설계 G20.
 */
export function gubunSuffix(model: string, gubun: string): string {
  const g = t(gubun);
  if (!g) return '';
  const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();
  if (norm(model).includes(norm(g))) return '';
  return ` (${g})`;
}
