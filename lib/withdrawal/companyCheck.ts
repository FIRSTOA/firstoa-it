/**
 * 반출 보고 — 위 칸 업체명이 붙인 확인서·이은 임대 기록의 업체와 같은지(2026-12-23). 순수(화면·서버·목록·상세 공용 — 규칙은 이 파일 한 곳).
 *
 * 생긴 일(2026-12-21 보고): 위 칸(업체·요청자·사유)은 A 업체 교체 확인서에서 채워졌는데, 붙은 확인서·기기는 B 업체 철수 확인서였음.
 *   확인서를 바꿔도 위 칸은 "비어 있을 때만" 채우므로 A 가 남았고, 업체명과 확인서 업체를 견주는 곳이 없어 섞인 채 카톡까지 감.
 *
 * 견주기 = photoPlace.sameVendor(㈜·주식회사·띄어쓰기·기호를 떼고 한쪽이 다른 쪽을 품으면 같음):
 *   'OO상사' 와 'OO상사-현장' 은 같음 · 'OO-김포' 와 'OO-대전' 은 다름(다른 현장).
 * - 확인서 줄로 들어온 기기는 **확인서 업체만** 봄(그 기기의 임대 기록은 확인서 순번으로 이은 것 — 영업·works 이름 차이로 시끄럽지 않게).
 * - 확인서 밖 기기(사람·사진으로 이은 임대 기록)는 그 기록의 거래처를 봄.
 * - 업체명·상호 전체 중 하나라도 같으면 같음(짧은 이름 ↔ 긴 상호 차이 허용).
 * 같은 업체인데 이름이 아예 다르게 적히는 곳(영문·약칭)은 사람이 '업체가 달라도 맞아요'를 체크해 보냄.
 */
import { sameVendor, vendorKey } from './photoPlace';

export type CompanyOther =
  | { from: 'confirm'; name: string; confirmId: string; docNo: string }
  | { from: 'record'; name: string; region: string; seq: string };

export type CompanyCheckConfirm = { id: string; docNo: string; company: string };
export type CompanyCheckRecord = { vendor: string; region: string; seq: string };

/** 위 칸 업체와 다른 확인서·기록 업체(같은 업체 이름은 한 번만). 위 칸이 비었으면 [](업체명 빈칸은 따로 막음) */
export function companyOthers(
  head: { company: string; companyFull: string },
  confirms: readonly CompanyCheckConfirm[],
  records: readonly CompanyCheckRecord[],
): CompanyOther[] {
  if (vendorKey(head.company).length < 2 && vendorKey(head.companyFull).length < 2) return [];
  const same = (name: string) => sameVendor(head.company, name) || sameVendor(head.companyFull, name);
  const seen = new Set<string>();
  const out: CompanyOther[] = [];
  const fresh = (name: string): boolean => {
    const k = vendorKey(name);
    if (k.length < 2 || seen.has(k) || same(name)) return false;
    seen.add(k);
    return true;
  };
  for (const c of confirms) {
    if (fresh(c.company)) out.push({ from: 'confirm', name: c.company.trim(), confirmId: c.id, docNo: c.docNo });
  }
  for (const r of records) {
    if (fresh(r.vendor)) out.push({ from: 'record', name: r.vendor.trim(), region: r.region, seq: r.seq });
  }
  return out;
}

/** 확인함 체크가 지금 값에도 맞는지 — 업체명이나 다른 업체 목록이 바뀌면 다시 체크해야 함 */
export function companyAckSig(head: { company: string; companyFull: string }, others: readonly CompanyOther[]): string {
  return [vendorKey(head.company), vendorKey(head.companyFull), ...others.map((o) => vendorKey(o.name)).sort()].join('|');
}

/** 한 줄 글 — "확인서 R-…(B 업체)" · "임대 기록(B 업체)" */
export function companyOtherLabel(o: CompanyOther): string {
  return o.from === 'confirm' ? `확인서 ${o.docNo || '(번호 없음)'}(${o.name})` : `임대 기록(${o.name})`;
}

/** 서버 거절·상세 띠에 쓰는 글 */
export function companyMismatchText(company: string, others: readonly CompanyOther[]): string {
  return `업체명 '${company || '(빈칸)'}'이(가) ${others.map(companyOtherLabel).join(', ')} 업체와 달라요`;
}

/** 저장된 보고에서 — 확인서 사본(confirms)과 확인서 밖 기기의 임대 기록 */
export function storedCompanyOthers(r: {
  company: string;
  companyFull: string;
  confirms?: readonly CompanyCheckConfirm[] | null;
  units: readonly { confirmLine?: unknown; match: { state: string } & Partial<CompanyCheckRecord> }[];
}): CompanyOther[] {
  const records: CompanyCheckRecord[] = [];
  for (const u of r.units) {
    if (u.confirmLine || u.match.state !== 'matched') continue;
    records.push({ vendor: u.match.vendor ?? '', region: u.match.region ?? '', seq: u.match.seq ?? '' });
  }
  return companyOthers({ company: r.company, companyFull: r.companyFull }, r.confirms ?? [], records);
}
