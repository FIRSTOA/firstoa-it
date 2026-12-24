/**
 * IT 운영 보고서 — 부록(기술지원 상세 내역 · 관리 자산 상세 목록)의 자동 값 규칙(순수). 사용자 2026-12-17 "부록 개선" + "방문·원격 및 지원시간".
 * - 자산 잇기: **같은 업체의 임대리스트 줄 안에서만** 자산번호 → 기기 S/N → (순번 + 모델)이 딱 맞을 때. 업체명·모델명만으로는 안 이음(못 이으면 '자산 확인 필요').
 *   자산번호와 S/N 은 다른 값 — S/N 으로 찾아도 종이엔 임대리스트의 자산번호가 나감.
 * - 조치 내용: ITAS 처리내용 그대로에서 사내 양식(작성자·난이도·자산번호 줄)과 '다음액션'(할 일 — 한 일이 아님)을 뺀 것. 없는 내용을 만들지 않음(비면 '조치 내용 확인 필요').
 *   처리내용은 사내 메모라 비밀번호·금액·인터넷 주소가 섞여 있음(2026-12-17 실측) → 그런 글은 **고객 종이에 저절로 안 나감**(holdOf — 담당자가 편집 창에서 고쳐 적어야 나감).
 * - 지원 방식: 처리내용에 원격·방문을 **했다고 적힌 것만**. 접수 경로·출처·처리여부('방문이관')로는 안 정함(미확인).
 * - 지원시간: 처리내용에 적힌 '원격 30분'·'방문 1시간'·'처리시간 : 14분' → 없으면 ITAS·CS 의 작업 시작~종료 칸(사람이 적은 시각). 접수~완료 차이는 안 씀. 어느 방식의 시간인지 모르면 방식별로 나누지 않음. 못 쓰는 값은 0분이 아니라 '미기록'.
 */
import { maskPhones } from '../itas/rules';

export type OpsHow = 'remote' | 'visit' | 'both';
export const OPS_HOWS: readonly OpsHow[] = ['remote', 'visit', 'both'];
export const HOW_LABEL: Record<OpsHow | '', string> = { remote: '원격', visit: '방문', both: '혼합', '': '미확인' };

export const NEED_ASSET = '자산 확인 필요';
export const NEED_ACTION = '조치 내용 확인 필요';
export const NO_TIME = '미기록';

const bare = (s: unknown): string => String(s ?? '').normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');

// ───────── 자산 ─────────

/** 자산번호 비교 열쇠 — 숫자가 하나도 없는 글('미부착'·'위탁')은 번호가 아님 */
export function assetNoKey(s: unknown): string {
  const k = bare(s);
  return Array.from(k).length >= 3 && /\d/.test(k) ? k : '';
}
/** 기기 S/N 비교 열쇠('확인불가' 같은 글·너무 짧은 것은 뺌) */
export function serialNoKey(s: unknown): string {
  const k = bare(s);
  return k.length >= 5 && /\d/.test(k) ? k : '';
}

/**
 * 고객 종이에 내보낼 기기 S/N — 임대리스트 S/N 칸에 옛 번호·날짜·메모·연락처가 섞인 줄이 있어(2026-12-17 실측 3,710대 중 148대) 깨끗한 S/N 하나만 씀.
 * 뒤에 다른 글이 붙었으면 앞 토막이 8자 이상일 때만. 아니면 ''(종이엔 '확인 필요' — 지어내지 않음)
 */
export function serialOut(s: unknown): string {
  const raw = String(s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  const head = (/^[A-Za-z0-9][A-Za-z0-9\-_./]*/.exec(raw)?.[0] ?? '').replace(/[-_./]+$/, '');
  if (!serialNoKey(head) || head.length > 40 || /^01\d[-.]?\d{3,4}[-.]?\d{4}$/.test(head)) return '';
  return head === raw || bare(head).length >= 8 ? head : '';
}

/** 임대리스트 한 줄에서 쓰는 값 — no = 자산코드 원문, seq(순번)·sn 은 잇기에만 쓰고 저장하지 않음. ended = 끝난 임대(지금 임대 중인 줄이 없을 때만 씀) */
export type LinkAsset = { id: string; no: string; sn: string; seq: string; item: string; maker: string; model: string; ended?: boolean };
export type LinkBy = 'no' | 'sn' | 'seq';

/** 한 업체의 자산들 → 접수를 잇는 함수 */
export function assetLinker(list: readonly LinkAsset[]): (t: { assetNo: string; serial: string; leaseNo: string; model: string }) => { asset: LinkAsset; by: LinkBy } | null {
  const maps = { no: new Map<string, LinkAsset[]>(), sn: new Map<string, LinkAsset[]>(), seq: new Map<string, LinkAsset[]>() };
  const seen = new Set<string>();
  for (const a of list) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    for (const [m, k] of [[maps.no, assetNoKey(a.no)], [maps.sn, serialNoKey(a.sn)], [maps.seq, bare(a.seq)]] as const) {
      if (!k) continue;
      const l = m.get(k);
      if (l) l.push(a);
      else m.set(k, [a]);
    }
  }
  const only = (l: LinkAsset[] | undefined): LinkAsset | null => (l?.length === 1 ? l[0] : null);
  const find = (m: Map<string, LinkAsset[]>, k: string): LinkAsset[] => {
    const l = (k && m.get(k)) || [];
    const live = l.filter((a) => !a.ended);
    return live.length ? live : l;
  };
  return (t) => {
    const no = assetNoKey(t.assetNo);
    const sn = serialNoKey(t.serial);
    const hits = find(maps.no, no);
    if (hits.length) {
      // 같은 번호가 여러 줄이면 S/N 으로 하나가 될 때, 또는 어느 줄이든 기기 이름이 같을 때만
      const pick = only(hits) ?? only(hits.filter((a) => sn && serialNoKey(a.sn) === sn)) ?? (new Set(hits.map((a) => bare(a.item + a.maker + a.model))).size === 1 ? hits[0] : null);
      return pick ? { asset: pick, by: 'no' } : null;
    }
    const bySn = only(find(maps.sn, sn)) ?? only(find(maps.sn, serialNoKey(t.assetNo)));
    if (bySn) return { asset: bySn, by: 'sn' };
    // 순번은 임대 한 줄마다 하나지만 접수할 때 다른 줄을 고르는 일이 있어 모델까지 같을 때만. 번호를 적었는데 없는 번호면 안 이음
    const s = !no ? only(find(maps.seq, bare(t.leaseNo))) : null;
    return s && bare(t.model) && bare(s.model) === bare(t.model) ? { asset: s, by: 'seq' } : null;
  };
}

/** 제조사 + 모델명(모델명에 제조사가 이미 있으면 한 번만). 없는 이름은 만들지 않음 */
export function makerModel(maker: string, model: string): string {
  const a = maker.trim();
  const b = model.trim();
  return a && b && bare(b).startsWith(bare(a)) ? b : [a, b].filter(Boolean).join(' ');
}

// ───────── 글 다듬기 ─────────

const cutChars = (s: string, max: number): string => (Array.from(s).length > max ? `${Array.from(s).slice(0, max - 1).join('')}…` : s);
/** '○○○ 프로'(현장 담당자)로 보이지만 제품 이름인 것 */
const PRODUCT_PRO = /(?:윈도우|서피스|맥북|아이폰|아이맥|아이패드|갤럭시|갤럭시북|어도비|아크로뱃|오피스|에어팟|그램|레티나|한글)$/;

/** 고객에게 나가는 글 — 전화·비밀번호 값은 가리고, 직원 이름과 @부르기는 뺌. 뜻을 바꾸거나 더하지 않음 */
export function forCustomer(raw: string, people: readonly string[] = []): string {
  let s = maskPhones(String(raw ?? ''));
  s = s.replace(/(비밀\s?번호|비번|암호|패스워드|password|pass|\bpw)(\s*[:：=]\s*|\s+)(?=[!-~]{4,})(?=[!-~]*\d)[!-~]+/gi, '$1$2****');
  s = s.replace(/(?<![\w.])@\s?[가-힣A-Za-z]{2,10}/g, ' ');
  for (const p of people) if (/^[가-힣]{3,4}$/.test(p)) s = s.split(new RegExp(`(?<![가-힣])${p}(?:\\s?(?:프로|매니저|대리|과장|차장|부장|팀장|실장|주임|사원|기사)?님?)(?![가-힣])`)).join('담당자');
  s = s.replace(/(?<![가-힣])([가-힣]{1,4})\s?프로(?:님)?(?![가-힣])/g, (m, n: string) => (PRODUCT_PRO.test(n) ? m : '담당자'));
  return s.replace(/[ \t]+/g, ' ').trim();
}

/** 사내 카톡 양식을 붙여 넣은 글인가(작성자·난이도·자산번호 줄이 있음) */
const FORM_LABEL = /^(?:작성자|난이도|긴급도|등급|자산\s?번호|시리얼\s?번호|시리얼|접수자|연락처|주소|목표|(?:처리|소요|작업|지원)\s?시간)(?=\s|[:：]|$)/;
/** 자산번호만 있는 줄(앞줄 = 업체명) — 붙여 넣은 머리 */
const CODE_ONLY = /^(?:자산번호\s*)?[A-Za-z]{1,2}\d{4,6}(?:\s*(?:데스크탑|노트북|모니터|PC))?$/i;
const FORM_HEAD = /^IT\s+AS(?:\s|$)|매월\s?마감|말일\s?마감/;
/** 양식 안의 작은 제목 — 제목만 있는 줄, 또는 ':'·여러 칸 띄움 뒤에 글이 이어지는 줄 */
const HEADING = /^[[<(■▶●*\-\s]*(증상|고객\s?요청|요청\s?사항|다음\s?액션|다음\s?조치|초기\s?대응|초기\s?조치|방문\s?조치|현장\s?조치|원격\s?조치|추가\s?조치|후속\s?조치|조치\s?내용|조치\s?사항|조치\s?결과|조치|처리\s?내용|처리\s?결과|처리)[\]>)]?(?:\s*[:：]\s*|\s{2,}|\s*$)(.*)$/;

type Part = { head: string; lines: string[] };
function partsOf(raw: string): { form: boolean; parts: Part[] } {
  const lines = String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/^[\s"]+|[\s"]+$/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const form = lines.some((l) => FORM_LABEL.test(l)) || lines.slice(0, 2).some((l) => FORM_HEAD.test(l));
  const parts: Part[] = [{ head: '', lines: [] }];
  for (const l of lines) {
    const h = HEADING.exec(l);
    if (h) parts.push({ head: h[1].replace(/\s/g, ''), lines: h[2] ? [h[2].trim()] : [] });
    else if (!FORM_LABEL.test(l)) parts[parts.length - 1].lines.push(l);
  }
  const code = parts[0].lines.slice(0, 3).findIndex((l) => CODE_ONLY.test(l));
  if (code >= 0) parts[0].lines.splice(0, code + 1);
  return { form, parts };
}
const joinLines = (lines: readonly string[]): string => lines.reduce((s, l) => (!s ? l : `${s}${/^(?:\d+[.)]|[-·•ㄴ>→])/.test(l) ? ' ' : ' / '}${l}`), '');
const NOT_ACTION = /^(?:증상|고객요청|요청사항|다음액션|다음조치)$/;

/** 실제 조치 내용 — 처리내용에서 한 일만(사내 양식·증상·다음 할 일은 뺌). 남는 것이 없으면 '' */
export function actionOf(raw: string, people: readonly string[], max: number): string {
  const { form, parts } = partsOf(raw);
  const keep = parts.filter((p) => (p.head ? !NOT_ACTION.test(p.head) : !form));
  return cutChars(forCustomer(joinLines(keep.flatMap((p) => p.lines)), people), max);
}

/**
 * 고객 종이에 저절로 내보내지 않을 글인가 — 그 까닭(없으면 ''). 사내 처리내용에 비밀번호·금액·주소가 섞여 있을 때.
 * 담당자가 편집 창에서 고쳐 적으면 그 글은 나감(사람이 본 것).
 */
export function holdOf(text: string): string {
  if (/\*{3,}|\badmin\b|(?:비밀\s?번호|비번|암호|password|\bpw)\s*[:：=]/i.test(text)) return '전화번호나 계정·비밀번호';
  if (/https?:|www\.|[\w.+-]+@[\w-]+\.\w|\\\\|[A-Z]:\\/i.test(text)) return '인터넷·메일 주소나 파일 경로';
  if (/activat|\bMAS_|\birm\b|\biex\b|\bKMS|크랙|인증\s?(?:툴|프로그램|우회)|정품\s?(?:이\s?)?(?:아님|아닌)|비정품/i.test(text)) return '정품 인증 이야기';
  if (/\d\s?만?\s?원(?![가-힣])|견적|비용|금액|청구|무료|유상|무상/.test(text)) return '금액 이야기';
  if (/캘린더|영업|임대리스트|소유주|수리\s?배정|내부|사장님|고인돌|지역팀|협력업체|퍼스트|저희|우리가|순번|확장성|키맨|판매건|발주/.test(text)) return '사내 이야기';
  return '';
}

/**
 * 장애 증상 — 접수 제목 + 증상 글(같은 말이면 한 번만). 양식을 붙여 넣은 글이면 '증상' 칸만.
 * 접수 글에 사내 메모가 섞였거나 max 자보다 길면 제목(없으면 첫 줄)만 — 예전 부록과 같은 짧은 글.
 */
export function symptomOf(title: string, symptom: string, people: readonly string[], max: number): string {
  const { form, parts } = partsOf(symptom);
  const own = parts.filter((p) => p.head === '증상').flatMap((p) => p.lines);
  const body = joinLines(form ? own : parts.flatMap((p) => (p.head === '다음액션' ? [] : p.lines)));
  const head = title.replace(/\s+/g, ' ').trim();
  const text = forCustomer(!head || bare(body).includes(bare(head)) ? body : body ? `${head} — ${body}` : head, people);
  if (Array.from(text).length <= max && !holdOf(text) && !/ㄴ|참고\s?부탁|매칭/.test(text)) return text;
  const first = forCustomer(head || (form ? own : parts.flatMap((p) => p.lines))[0] || '', people);
  return cutChars(first || text, max);
}

// ───────── 지원 방식 ─────────

/** 시각만 있고 날짜가 없어 하루 넘긴 것을 알 수 없음 — 이보다 길면 안 씀 */
const WORK_MIN_MAX = 480;

/** 하지 않은 일·앞으로 할 일·값 안내 */
const NOT_DONE = /예정|필요|요청|이관|불가|비용|출장비|방문비|견적|예약|문의|겠|할게|드릴|할지|가능|안내|여부|려고|려 했|하려|실패|거부|또는|혹은|\bvs\b|못\s?(?:함|했|하)|안\s?(?:됨|되|돼|함|했)|않|없이|없어|시간에|무제한/i;
const DID = /완료|조치|교체|설치|장착|점검|수리|처리|해결|지원|접속|설정|연결|복구|확인|삭제|제거|세팅|셋팅|업데이트|정상/;

/** '원격 30분' · '방문 1시간 20분' 처럼 방식과 시간을 같이 적은 것('방문 30분 전'·'10분 정도' 같은 글은 아님). 이동·대기 시간은 안 셈 */
function saidMinutes(raw: string, word: '원격' | '방문' | '(?:처리|소요|작업|지원)'): number | null {
  const tail = word.startsWith('(') ? '\\s?시간\\s*[:：]?' : '(?:\\s?(?:지원|작업|조치|처리))?(?:\\s?시간)?\\s*[:：]?';
  const m = new RegExp(`(?<!재)${word}${tail}\\s*(?=\\d)(?:(\\d{1,2})\\s?시간)?\\s*(?:(\\d{1,3})\\s?분)?(?!\\s*(?:\\d|[:：~]|전|후|뒤|이내|안에|정도|거리|이상|예정|예상|넘))`).exec(raw);
  const n = m ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : 0;
  return n >= 1 && n <= WORK_MIN_MAX ? n : null;
}

/** 처리내용에 적힌 지원시간 — 방식별 · 방식을 안 적은 것 */
export function saidTimes(raw: string): { remote: number | null; visit: number | null; work: number | null } {
  return { remote: saidMinutes(raw, '원격'), visit: saidMinutes(raw, '방문'), work: saidMinutes(raw, '(?:처리|소요|작업|지원)') };
}

/** 처리내용에 원격·방문으로 **한 일**이 적혀 있으면 그 방식. 애매하면 ''(미확인) */
export function howOf(raw: string): OpsHow | '' {
  const said = saidTimes(raw);
  let remote = said.remote !== null;
  let visit = said.visit !== null;
  for (const p of partsOf(raw).parts) {
    if (NOT_ACTION.test(p.head)) continue;
    const text = p.lines.join(' ');
    if (/^(?:방문|현장)조치$/.test(p.head) && text && !NOT_DONE.test(text)) visit = true;
    if (p.head === '원격조치' && text && !NOT_DONE.test(text)) remote = true;
    // 줄 통째로 한 번, 줄 안의 마디로 한 번 — 마디 하나에 '예정' 이 있어도 다른 마디의 한 일은 봄
    for (const c of p.lines.flatMap((l) => [l, ...l.split(/[>,;/]|(?<=[다함음됨])\.|\.\s/)])) {
      if (NOT_DONE.test(c) || !DID.test(c)) continue;
      if (/원격(?:으로|지원|접속|조치|\s)/.test(c)) remote = true;
      if (/(?<!재)방문(?:하여|해서|하셔서|해|후|조치|지원|점검|설치|교체|\s)/.test(c)) visit = true;
    }
  }
  return remote && visit ? 'both' : remote ? 'remote' : visit ? 'visit' : '';
}

// ───────── 지원시간 ─────────

const hm = (s: string): number | null => {
  const m = /^\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*$/.exec(s);
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null;
};
/** 작업 시작~종료(분). 한쪽이 없거나 같거나 거꾸로이거나 너무 길면 null(= 미기록 — 0분으로 안 셈) */
export function workMinutes(start: string, end: string): number | null {
  const a = hm(start);
  const b = hm(end);
  if (a === null || b === null) return null;
  return b - a >= 1 && b - a <= WORK_MIN_MAX ? b - a : null;
}

/** 90 → '1시간 30분' */
export function minText(n: number): string {
  const h = Math.floor(n / 60);
  const m = n % 60;
  return [h ? `${h}시간` : '', m || !h ? `${m}분` : ''].filter(Boolean).join(' ');
}

/** 지원 방식·시간 칸 — remote·visit 은 그 방식으로 일한 분(null = 미기록), work = 방식을 모르는 작업 시간(시작~종료) */
export type Support = { how?: OpsHow | ''; remote?: number | null; visit?: number | null; work?: number | null };
export type SupportTime = { total: number | null; /** 총합에 안 들어간 미기록이 있나 */ partial: boolean };

export function supportTime(v: Support): SupportTime {
  const how = v.how ?? '';
  if (!how) return { total: v.work ?? null, partial: (v.work ?? null) === null };
  const need = [...(how !== 'visit' ? [v.remote ?? null] : []), ...(how !== 'remote' ? [v.visit ?? null] : [])];
  const known = need.filter((x): x is number => x !== null);
  return { total: known.length ? known.reduce((a, b) => a + b, 0) : null, partial: known.length < need.length };
}

/** 종이의 지원시간 칸 — '1시간 30분' / 혼합이면 둘째 줄에 나눈 시간, 한쪽만 적혔으면 그대로 밝힘 */
export function supportText(v: Support): { main: string; sub: string } {
  const t = supportTime(v);
  if (t.total === null) return { main: NO_TIME, sub: '' };
  if (v.how !== 'both') return { main: minText(t.total), sub: '' };
  const one = (label: string, n: number | null | undefined): string => `${label} ${typeof n === 'number' ? minText(n) : NO_TIME}`;
  return { main: t.partial ? `${minText(t.total)} 기록` : minText(t.total), sub: `${one('원격', v.remote)} · ${one('방문', v.visit)}` };
}

export type SupportSum = {
  /** 접수 건수(취소·중복 뺌) — 네 갈래의 합. 혼합은 한 건으로 셈 */
  total: number;
  remote: number;
  visit: number;
  both: number;
  unknown: number;
  canceled: number;
  /** 기록된 시간 합계(분) — 전체 = 원격 + 방문 + 방식을 모르는 작업 시간 */
  remoteMin: number;
  visitMin: number;
  otherMin: number;
  /** 시간이 빠진 건수 */
  remoteMiss: number;
  visitMiss: number;
  miss: number;
};

/** 한 달 지원 집계 — 제외한 줄은 부르는 쪽이 뺌 */
export function supportSum(list: readonly (Support & { qty: number; outcome?: string })[]): SupportSum {
  const s: SupportSum = { total: 0, remote: 0, visit: 0, both: 0, unknown: 0, canceled: 0, remoteMin: 0, visitMin: 0, otherMin: 0, remoteMiss: 0, visitMiss: 0, miss: 0 };
  for (const v of list) {
    if (v.outcome === 'cancel') {
      s.canceled += v.qty;
      continue;
    }
    const how = v.how ?? '';
    s.total += v.qty;
    s[how || 'unknown'] += v.qty;
    if (supportTime(v).partial) s.miss += v.qty;
    if (!how) s.otherMin += v.work ?? 0;
    if (how === 'remote' || how === 'both') {
      s.remoteMin += v.remote ?? 0;
      if ((v.remote ?? null) === null) s.remoteMiss += v.qty;
    }
    if (how === 'visit' || how === 'both') {
      s.visitMin += v.visit ?? 0;
      if ((v.visit ?? null) === null) s.visitMiss += v.qty;
    }
  }
  return s;
}

/** 시간 합계 글 — 다 적혔으면 '3시간 20분', 빠진 것이 있으면 '기록된 시간 3시간 20분 · 미기록 2건' */
export function sumText(min: number, count: number, miss: number): string {
  if (!count) return '—';
  if (!miss) return minText(min);
  return min ? `기록된 시간 ${minText(min)} · 미기록 ${miss}건` : `${NO_TIME} ${miss}건`;
}

/** (2026-12-24 전) 운영 성과 아래 한두 줄 — 지금 종이엔 안 그림, 함수는 남김.  처리 기록에 방식이나 시간이 하나라도 적혀 있을 때만(없으면 빈 목록). 미확인·미기록 건수를 늘 같이 밝힘 */
export function supportNotes(s: SupportSum): string[] {
  const known = s.total - s.unknown;
  const min = s.remoteMin + s.visitMin + s.otherMin;
  if (!known && !min) return [];
  const n = (x: number): string => x.toLocaleString('ko-KR');
  const part = (label: string, count: number, sum: number, miss: number): string[] => (count ? [`${label} ${sum ? minText(sum) : NO_TIME}${sum && miss ? `(미기록 ${n(miss)}건 제외)` : ''}`] : []);
  return [
    `지원 방식: 원격 ${n(s.remote)}건 · 방문 ${n(s.visit)}건 · 혼합 ${n(s.both)}건${s.both ? '(접수로는 한 건, 원격·방문처리에는 양쪽 다 셈)' : ''} · 미확인 ${n(s.unknown)}건`,
    `지원시간: ${[...part('원격', s.remote + s.both, s.remoteMin, s.remoteMiss), ...part('방문', s.visit + s.both, s.visitMin, s.visitMiss), `전체 기록된 시간 ${min ? minText(min) : '없음'}`, `미기록 ${n(s.miss)}건`].join(' · ')}`,
  ];
}

// ───────── 처리 결과 ─────────

/** 고객에게 보이는 처리 결과 — 접수 건수의 완료·진행·취소와 짝(카드 숫자와 안 어긋나게) */
export const OPS_RESULTS = { 완료: 'done', '진행 중': 'open', 취소: 'cancel', '방문 이관': 'done', '교체 이관': 'done', 이관: 'done', 재접수: 'done', '중복 접수': 'cancel' } as const;
export type OpsResultLabel = keyof typeof OPS_RESULTS;
export const isResult = (v: unknown): v is OpsResultLabel => typeof v === 'string' && Object.hasOwn(OPS_RESULTS, v);

/** 처리여부 원문(사람이 쓴 글이 섞여 있음) → 정해 둔 글자 */
export function resultOf(outcome: 'open' | 'done' | 'cancel', raw: string, kind: string): OpsResultLabel {
  const k = bare(raw);
  if (outcome === 'open') return '진행 중';
  if (outcome === 'cancel') return k.includes('중복') ? '중복 접수' : '취소';
  if (kind === 'swap') return '교체 이관';
  if (kind === 'transfer') return k.includes('방문') ? '방문 이관' : '이관';
  return k.includes('재접수') ? '재접수' : '완료';
}
