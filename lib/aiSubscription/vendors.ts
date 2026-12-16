/**
 * AI 구독 결제 — 서비스 사전(이름·보낸 곳·회사 이름·기본 종류)과 종류 규칙. **서비스를 더하거나 고칠 곳은 여기 하나**. 순수(타입 import 만).
 * 설계 docs/tasks/2026-12-15-ai-subscription-mail.md §3-4 · AM16.
 *
 * 출처: 표시 이름·종류 4가지(이름·설명)·"구독 글자를 API 글자보다 먼저 본다" 순서는 firstoa-system app/lib/ai-subscription/{vendors,classify}.ts 와
 *   같은 글자·같은 순서(나중에 카드 결의서와 맞춰 보려고). 정규식은 새로 씀 — 그쪽은 카드사 표기(예 `OPENAI *CHATGPT`)를, 여기는 메일에 적힌 서비스 이름을 읽음.
 *   그쪽과 일부러 다른 것: 'Google' 만 적힌 것은 Workspace 로 보지 않음(같은 주소에서 클라우드·플레이·원 영수증도 옴 → 상품·제목에 Workspace 가 있을 때만),
 *   솔라피·다이렉트센드·Microsoft 365 는 1차 목록에서 뺌(설계 "정해 둔 것").
 *
 * 보낸 곳 도메인은 공개 정보로 짐작한 것 — 첫 몰아 읽기 결과의 보낸 주소를 보고 고칠 것. **우리 계정 메일 주소는 여기에 적지 않음.**
 */
import type { AiKind, AiReceiptRow } from './types';

/** 종류 이름표 — firstoa-system KINDS 와 같은 글자 */
export const AI_KINDS: Record<AiKind, { name: string; short: string; desc: string }> = {
  sub: { name: '구독·계정', short: '구독', desc: '월정액 계정 요금' },
  api: { name: 'API·추가 사용', short: 'API·사용량', desc: '쓴 만큼 나가는 비용(API·토큰, 요금제 한도를 넘겨 쓴 추가 사용량 충전)' },
  credit: { name: '충전·발송', short: '충전', desc: '문자·메일 발송 크레딧' },
  infra: { name: '인프라', short: '인프라', desc: '서버·DB 사용료' },
};
export const AI_KIND_KEYS: readonly AiKind[] = ['sub', 'api', 'credit', 'infra'];

/** 여러 서비스가 같이 쓰는 결제 대행 — 이 도메인만으로는 어느 서비스인지 모름(회사 이름으로 고름) */
export const SHARED_SENDERS: readonly string[] = ['stripe.com'];

export type AiVendor = {
  key: string;
  /** 화면 이름(firstoa-system 과 같은 글자) */
  name: string;
  kind: AiKind;
  /** API·토큰 결제가 따로 있는 서비스(상품에 API·credit 이 보이면 종류 api) */
  hasApi: boolean;
  /** 보낸 곳 도메인(아래 하위 도메인 포함) — fromDomain 대조용 */
  domains: readonly string[];
  /** domains 말고도 이 서비스의 영수증이 진짜로 오는 곳 — 보낸 곳 대조(senderOk)만 씀. domains 에 넣으면 서비스 알아보기까지 바뀌므로 따로 둠 */
  autoSenders?: readonly string[];
  /** 결제 대행(stripe.com)으로 안 오는 서비스 */
  noShared?: boolean;
  /** 메일 검색에 쓸 글자(도메인 또는 주소) */
  search: readonly string[];
  /** 결제 대행(stripe.com) 영수증 제목에 나오는 회사 이름 */
  companies: readonly string[];
  /** 서비스 글자(vendor) 대조 */
  re: RegExp;
  /** 서비스 글자가 이것뿐이면 상품·제목에 confirm 이 있어야 인정(예 'Google' 만 적힘) */
  needsConfirm?: { re: RegExp; confirm: RegExp };
};

export const AI_VENDORS: readonly AiVendor[] = [
  {
    key: 'anthropic', name: 'Anthropic (Claude)', kind: 'sub', hasApi: true,
    domains: ['anthropic.com', 'claude.ai', 'claude.com'], search: ['anthropic.com'], companies: ['Anthropic'],
    re: /anthropic|claude/i,
  },
  {
    key: 'openai', name: 'OpenAI (ChatGPT)', kind: 'sub', hasApi: true,
    domains: ['openai.com'], search: ['openai.com'], companies: ['OpenAI'],
    re: /open\s*ai|chat\s*gpt/i,
  },
  {
    key: 'supabase', name: 'Supabase', kind: 'infra', hasApi: false,
    domains: ['supabase.com', 'supabase.io'], search: ['supabase.com', 'supabase.io'], companies: ['Supabase'],
    re: /supabase/i,
  },
  {
    key: 'vercel', name: 'Vercel', kind: 'infra', hasApi: false,
    domains: ['vercel.com'], search: ['vercel.com'], companies: ['Vercel'],
    re: /vercel/i,
  },
  {
    key: 'google_ws', name: 'Google Workspace', kind: 'sub', hasApi: false,
    // google.com 은 다른 구글 결제도 오는 주소라 domains 에 넣지 않음(도메인만으로 Workspace 라고 보지 않게)
    domains: [], autoSenders: ['google.com'], noShared: true, search: ['payments-noreply@google.com'], companies: [],
    re: /google\s*workspace|\bgws\b|g\s?suite/i,
    needsConfirm: { re: /google|구글/i, confirm: /workspace|워크스페이스|g\s?suite/i },
  },
  {
    key: 'cursor', name: 'Cursor', kind: 'sub', hasApi: false,
    domains: ['cursor.com', 'cursor.sh'], search: ['cursor.com'], companies: ['Cursor', 'Anysphere'],
    re: /\bcursor\b|anysphere/i,
  },
  {
    key: 'perplexity', name: 'Perplexity', kind: 'sub', hasApi: false,
    domains: ['perplexity.ai'], search: ['perplexity.ai'], companies: ['Perplexity'],
    re: /perplexity/i,
  },
  {
    key: 'genspark', name: 'Genspark', kind: 'sub', hasApi: false,
    domains: ['genspark.ai'], search: ['genspark.ai'], companies: ['Genspark', 'MainFunc'],
    re: /genspark|mainfunc/i,
  },
  {
    key: 'manus', name: 'Manus', kind: 'sub', hasApi: false,
    domains: ['manus.im'], search: ['manus.im'], companies: ['Manus', 'Butterfly Effect'],
    re: /\bmanus\b|butterfly\s*effect/i,
  },
  {
    // 'make' 는 흔한 낱말이라 이름이 딱 그것일 때만
    key: 'make', name: 'Make', kind: 'sub', hasApi: false,
    domains: ['make.com', 'integromat.com'], autoSenders: ['celonis.com'], search: ['make.com'], companies: ['Make.com', 'Celonis'],
    re: /^\s*make\s*$|\bmake\.com\b|integromat|celonis/i,
  },
  {
    key: 'gamma', name: 'Gamma', kind: 'sub', hasApi: false,
    domains: ['gamma.app'], search: ['gamma.app'], companies: ['Gamma'],
    re: /\bgamma\b/i,
  },
  {
    key: 'figma', name: 'Figma', kind: 'sub', hasApi: false,
    domains: ['figma.com'], search: ['figma.com'], companies: ['Figma'],
    re: /\bfigma\b/i,
  },
];

const BY_KEY = new Map(AI_VENDORS.map((v) => [v.key, v]));

export function vendorByKey(key: string): AiVendor | null {
  return BY_KEY.get(key) ?? null;
}
export function isVendorKey(key: string): boolean {
  return BY_KEY.has(key);
}

/** 고르기 목록(고치기 창·직접 넣기·칩) */
export const AI_VENDOR_OPTIONS: readonly { key: string; name: string }[] = AI_VENDORS.map((v) => ({ key: v.key, name: v.name }));

/** 처음 12개월을 나눠 돌릴 때의 서비스 묶음(부록 B 아래) */
export type AiVendorGroupKey = 'all' | 'claude_gpt' | 'infra' | 'rest';
export const AI_VENDOR_GROUPS: readonly { key: AiVendorGroupKey; label: string; vendors: readonly string[] }[] = [
  { key: 'all', label: '전부 한 번에', vendors: AI_VENDORS.map((v) => v.key) },
  { key: 'claude_gpt', label: 'Claude · ChatGPT', vendors: ['anthropic', 'openai'] },
  { key: 'infra', label: 'Supabase · Vercel', vendors: ['supabase', 'vercel'] },
  {
    key: 'rest', label: '나머지',
    vendors: AI_VENDORS.map((v) => v.key).filter((k) => !['anthropic', 'openai', 'supabase', 'vercel'].includes(k)),
  },
];

/** 도메인이 그 도메인이거나 그 아래인지(`mail.anthropic.com` ⊂ `anthropic.com`, `notanthropic.com` 은 아님) */
export function domainIn(domain: string, base: string): boolean {
  const d = domain.trim().toLowerCase();
  return d === base || d.endsWith(`.${base}`);
}

/** 이 서비스의 영수증이 진짜로 오는 곳인지(보낸 곳 대조) — 서비스 주소·결제 대행. 모르는 서비스·빈 보낸 곳은 false */
export function senderOk(vendorKey: string, fromDomain: string): boolean {
  const v = BY_KEY.get(vendorKey);
  if (!v || !fromDomain) return false;
  return [...v.domains, ...(v.autoSenders ?? []), ...(v.noShared ? [] : SHARED_SENDERS)].some((d) => domainIn(fromDomain, d));
}

/**
 * 서비스 글자·보낸 도메인 → 사전 열쇠('' = 모름 → 사람이 고름).
 * ① 서비스 글자가 사전의 **딱 하나**에 맞으면 그것(둘 이상 맞으면 모름) ② 'Google' 처럼 넓은 이름은 상품·제목에 확인 글자가 있을 때만
 * ③ 서비스 글자가 비었을 때만 보낸 도메인 → 제목의 회사 이름. 적힌 글자가 사전에 없는데 다른 근거로 바꿔 부르지 않음.
 */
export function resolveVendorKey(input: { vendorText: string; fromDomain?: string; product?: string; subject?: string }): string {
  const text = input.vendorText.trim();
  const rest = `${input.product ?? ''} ${input.subject ?? ''}`;
  if (text) {
    const hits = AI_VENDORS.filter((v) => v.re.test(text));
    if (hits.length === 1) return hits[0].key;
    if (hits.length > 1) return '';
    const wide = AI_VENDORS.filter((v) => v.needsConfirm && v.needsConfirm.re.test(text) && v.needsConfirm.confirm.test(rest));
    return wide.length === 1 ? wide[0].key : '';
  }
  const domain = input.fromDomain ?? '';
  if (domain && !SHARED_SENDERS.some((s) => domainIn(domain, s))) {
    const hit = AI_VENDORS.find((v) => v.domains.some((d) => domainIn(domain, d)));
    if (hit) return hit.key;
  }
  const bySubject = AI_VENDORS.filter((v) => v.re.test(input.subject ?? ''));
  return bySubject.length === 1 ? bySubject[0].key : '';
}

/** 화면 이름 — 사전에 있으면 표시 이름, 없으면 적힌 글자, 그것도 없으면 '모르는 서비스' */
export function vendorName(vendorKey: string, vendorText = ''): string {
  return BY_KEY.get(vendorKey)?.name ?? (vendorText.trim() || '모르는 서비스');
}

// 구독 글자를 API 글자보다 먼저 본다(firstoa-system classify.kindOf 와 같은 순서 — 바꾸지 말 것)
const SUB_RE = /subscription|\bsub\b|\bteam\b|\bplan\b|\bplus\b|\bpro\b|\bmax\b|\bbusiness\b|\benterprise\b|\bseats?\b|구독|요금제|플랜|좌석/i;
const API_RE = /\bapi\b|\btokens?\b|\bcredits?\b|토큰|크레딧/i;
/**
 * 구독 글자보다 먼저 — 요금제 한도를 넘겨 쓴 만큼 저절로 충전된 것. 상품이 'Auto recharge extra usage, Team plan' 이라 'Team plan' 때문에
 * 구독으로 잡히던 것(2026-12-16 — 11월에만 31건. 구독료가 부풀어 보이고, 예상이 다음 달 같은 날 또 올 결제로 셌음).
 */
const USAGE_RE = /\bextra\s+usage\b|\bauto[-\s]?recharge\b|추가\s*사용|자동\s*충전/i;

/** 종류 규칙 — 사전 기본 종류, API 가 있는 서비스는 상품(비면 제목)에 추가 사용량 충전이 보이거나, API·credit 이 보이고 구독 글자가 없을 때 api */
export function kindOf(vendorKey: string, product: string, subject = ''): AiKind {
  const v = BY_KEY.get(vendorKey);
  if (!v) return 'sub';
  if (!v.hasApi) return v.kind;
  const s = product.trim() || subject;
  if (USAGE_RE.test(s)) return 'api';
  if (SUB_RE.test(s)) return 'sub';
  return API_RE.test(s) ? 'api' : v.kind;
}

/** DB 에 적힌 규칙 종류 읽기 — USAGE_RE 가 없던 때 '구독'으로 저장된 추가 사용량 충전을 바로잡음(store 가 줄을 읽을 때만. 사람이 바꾼 종류는 그대로 우선) */
export function storedKind(vendorKey: string, product: string, kind: AiKind): AiKind {
  return kind === 'sub' && BY_KEY.get(vendorKey)?.hasApi && USAGE_RE.test(product) ? 'api' : kind;
}

/** 사람이 바꾼 종류가 있으면 그것, 없으면 규칙 종류 */
export function effectiveKind(row: Pick<AiReceiptRow, 'kind' | 'kindOverride'>): AiKind {
  return row.kindOverride ?? row.kind;
}

/** 지시문에 넣을 검색 글자(중복 없음, 결제 대행은 맨 뒤) */
export function searchSendersOf(vendorKeys: readonly string[]): string[] {
  const own = vendorKeys.flatMap((k) => BY_KEY.get(k)?.search ?? []);
  return [...new Set([...own, ...SHARED_SENDERS])];
}

/** 지시문에 넣을 회사 이름(결제 대행 영수증 고르기용, 중복 없음) */
export function companiesOf(vendorKeys: readonly string[]): string[] {
  return [...new Set(vendorKeys.flatMap((k) => BY_KEY.get(k)?.companies ?? []))];
}
