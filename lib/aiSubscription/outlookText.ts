/**
 * AI 구독 결제 — 예상 설명 글: 사실 목록 만들기 · 틀 문장 · AI 지시문 · **AI 답 검사** · 값 끼우기. 순수(server-only 금지 — 화면도 틀 문장을 씀).
 * 설계 docs/tasks/2026-12-16-ai-subscription-auto.md §5-3 · §5-4.
 *
 * 숫자를 못 지어내게 — AI 는 금액·날짜를 `{mid}` 같은 자리표시로만 쓰고, 코드가 진짜 값을 끼움. 자리표시 밖에 숫자·%·금액 낱말이 하나라도 있거나,
 *   모르는 자리표시·목록에 없는 서비스·코드와 다른 방향이면 **통째로 버리고 틀 문장**. 검사를 느슨하게 하지 말 것(틀린 금액이 화면에 나가는 유일한 길).
 * AI 에게 가는 것 = AiOutlookFacts 뿐. 서비스는 사전(vendors.ts) 이름만 — 모르는 서비스는 메일에서 온 글자 대신 '목록에 없는 서비스'로.
 */
import { formatWon } from './money';
import type { AiKind } from './types';
import { AI_SIGNAL_TEXT } from './outlookTypes';
import type { AiDirection, AiForecast, AiLean, AiOutlookFacts, AiOutlookReject, AiOutlookText } from './outlookTypes';
import { directionOf } from './forecast';
import { AI_KINDS, AI_VENDORS, vendorByKey } from './vendors';

const HEADLINE_MAX = 60;
const LINE_MAX = 100;
const WHY_MAX = 3;
const DUE_MAX = 3;
const SIGNAL_MAX = 5;

// ───────── 값 글 ─────────

const man = (won: number) => `${Math.round(won / 10_000).toLocaleString('ko-KR')}만`;
/** 예상은 만 원 단위로 — `약 123만 원`, 만 원보다 작으면 `약 9,800원` */
export function aboutWon(won: number): string {
  return Math.abs(won) >= 10_000 ? `약 ${man(won)} 원` : `약 ${formatWon(won)}`;
}
/** `110만~140만 원`(같으면 하나만) */
export function rangeWon(low: number, high: number): string {
  if (low < 10_000) return `${formatWon(low)}~${high >= 10_000 ? `${man(high)} 원` : formatWon(high)}`;
  return man(low) === man(high) ? `약 ${man(low)} 원` : `${man(low)}~${man(high)} 원`;
}
const mdOf = (ymd: string) => `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`;

/** AI·저장 글에 쓰는 이름 — 사전 이름만(모르는 서비스의 글자는 메일에서 온 것이라 안 보냄) */
const safeVendor = (vendorKey: string) => vendorByKey(vendorKey)?.name ?? '목록에 없는 서비스';
const safeLabel = (vendorKey: string, kind: AiKind) => `${safeVendor(vendorKey)} ${AI_KINDS[kind].short}`;

// ───────── 사실 목록 ─────────

/** 예상 → AI 에 줄(그리고 저장할) 사실 목록. before = 오늘 전에 저장된 가장 최근 줄(같은 달 것만 씀) */
export function buildOutlookFacts(f: AiForecast, before: { day: string; mid: number } | null = null): AiOutlookFacts {
  const values: Record<string, string> = {
    mid: aboutWon(f.mid),
    range: rangeWon(f.low, f.high),
    paid: aboutWon(f.paid),
    next: aboutWon(f.nextMid),
    next_range: rangeWon(f.nextLow, f.nextHigh),
  };
  if (f.hasPrev) {
    values.prev = aboutWon(f.prevActual);
    values.diff = aboutWon(Math.abs(f.diff));
  }
  const services = f.reasons.map((r, i): AiOutlookFacts['services'][number] => {
    const ph = `svc${i + 1}`;
    values[ph] = safeLabel(r.vendorKey, r.kind);
    values[`${ph}_diff`] = aboutWon(Math.abs(r.diff));
    return { ph, vendorKey: r.vendorKey, kind: r.kind, dir: r.diff > 0 ? 'up' : 'down', cause: r.cause };
  });
  // 급한 것부터(안 온 것 → 확인 전 → 올 예정)
  const rank = { missing: 0, unconfirmed: 1, due: 2 } as const;
  const due = [...f.expected]
    .sort((a, b) => rank[a.status] - rank[b.status])
    .slice(0, DUE_MAX)
    .map((e, i): AiOutlookFacts['due'][number] => {
      const ph = `due${i + 1}`;
      values[ph] = safeLabel(e.vendorKey, e.kind);
      values[`${ph}_on`] = mdOf(e.on);
      return { ph, vendorKey: e.vendorKey, status: e.status, yearly: e.yearly };
    });
  const last = before && before.day.startsWith(f.month) && before.day < f.today ? before : null;
  if (last) values.before = aboutWon(last.mid);
  return {
    v: 1,
    day: f.today,
    month: f.month,
    dataThrough: f.dataThrough,
    daysLeft: Number(monthEndDay(f.month)) - Number(f.today.slice(8)),
    direction: f.direction,
    nextDirection: directionOf(f.nextMid, f.mid),
    few: f.few,
    values,
    services,
    due,
    signals: f.signals.slice(0, SIGNAL_MAX).map(({ vendorKey, type, count, lastOn }) => ({ vendorKey, type, count, lastOn })),
    before: last ? { day: last.day, dir: directionOf(f.mid, last.mid) } : null,
  };
}
function monthEndDay(month: string): number {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
}

// ───────── 틀 문장(AI 없이) ─────────

const PLACEHOLDER = /\{([a-z][a-z0-9_]*)\}/g;
const fill = (s: string, values: Record<string, string>) => s.replace(PLACEHOLDER, (_, k: string) => values[k] ?? '');

const JOSA: readonly [withFinal: string, noFinal: string][] = [['은', '는'], ['이', '가'], ['을', '를'], ['과', '와'], ['으로', '로']];
const PLACEHOLDER_JOSA = /\{([a-z][a-z0-9_]*)\}(은|는|이|가|을|를|과|와|으로|로)(?=[\s.,!?]|$)/g;
/** AI 글 채우기 — 이름 바로 뒤 조사를 값의 끝소리에 맞춤("구독는" → "구독은"). 값이 한글로 안 끝나면 그대로 둠 */
const fillJosa = (s: string, values: Record<string, string>) =>
  fill(
    s.replace(PLACEHOLDER_JOSA, (whole, k: string, josa: string) => {
      const code = (values[k] ?? '').charCodeAt((values[k] ?? '').length - 1) - 0xac00;
      const pair = JOSA.find((x) => x.includes(josa));
      if (!pair || !(code >= 0 && code <= 11171)) return whole;
      const final = code % 28;
      return `{${k}}${pair[final === 0 || (josa.endsWith('로') && final === 8) ? 1 : 0]}`;
    }),
    values,
  );

/** 종류 이름 끝소리 — 구독·충전·사용량(이/은), 인프라(가/는). vendors.AI_KINDS 의 short 를 바꾸면 여기도 */
const IGA: Record<AiKind, string> = { sub: '이', credit: '이', api: '이', infra: '가' };
const EUN: Record<AiKind, string> = { sub: '은', credit: '은', api: '은', infra: '는' };

/** AI 를 안 쓰거나 실패한 날의 글. 화면도 저장된 글이 없을 때 이것을 씀(buildOutlookFacts(forecast) 를 넘기면 됨) */
export function ruleOutlookText(f: AiOutlookFacts): AiOutlookText {
  const why: string[] = [];
  const main = f.services.find((s) => s.dir === f.direction);
  for (const s of main ? [main, ...f.services.filter((x) => x !== main)] : f.services) {
    const { ph, kind, dir, cause } = s;
    const verb = dir === 'up' ? '늘어요' : '줄어요';
    if (cause === 'yearly') {
      why.push(dir === 'up' ? `1년에 한 번 내는 {${ph}} 결제가 있는 달이에요({${ph}_diff}).` : `지난달엔 1년에 한 번 내는 {${ph}} 결제가 있었어요({${ph}_diff} ${verb}).`);
    } else if (cause === 'new') why.push(`{${ph}} 결제가 새로 생겼어요({${ph}_diff}).`);
    else if (cause === 'gone') why.push(`{${ph}} 결제가 이번 달엔 없어요({${ph}_diff} ${verb}).`);
    else if (s === main) why.push(`{${ph}}${IGA[kind]} 가장 많이 ${verb}({${ph}_diff}).`);
    else why.push(`{${ph}}${EUN[kind]} {${ph}_diff} ${verb}.`);
  }
  for (const d of f.due) if (d.status === 'missing') why.push(`{${d.ph}} 결제가 아직 안 보여요(예정일 {${d.ph}_on}).`);
  for (const s of f.signals) why.push(`${safeVendor(s.vendorKey)} ${AI_SIGNAL_TEXT[s.type]} 메일이 ${s.count}번 왔어요.`);
  if (why.length === 0 && f.values.prev) why.push('크게 달라진 서비스가 없어요.');
  const headline = !f.values.prev
    ? '이번 달은 {mid} 나갈 것 같아요(지난달 자료가 없어 견주지 못했어요)'
    : { up: '이번 달은 지난달보다 늘어요', down: '이번 달은 지난달보다 줄어요', same: '이번 달은 지난달과 비슷해요' }[f.direction];
  return {
    headline: fill(headline, f.values),
    why: why.slice(0, WHY_MAX).map((s) => fill(s, f.values)),
    // 값은 늘 '원'으로 끝남 → '으로'
    next: fill(f.values.next_range === f.values.next ? '다음 달은 {next}으로 예상해요.' : '다음 달은 {next}으로 예상해요({next_range}).', f.values),
    leanWhy: '',
  };
}

// ───────── AI 지시문 ─────────

/** 답 모양(json_schema). 글자 수·개수·내용은 checkOutlookAnswer 가 다시 봄 */
export const OUTLOOK_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['headline', 'why', 'next', 'lean', 'leanWhy'],
  properties: {
    headline: { type: 'string' },
    why: { type: 'array', items: { type: 'string' } },
    next: { type: 'string' },
    lean: { type: 'string', enum: ['more', 'same', 'less'] },
    leanWhy: { type: 'string' },
  },
};

const SYSTEM = `너는 회사 IT팀에 AI·클라우드 서비스 결제 비용을 쉬운 한국어로 설명하는 사람이야. 금액 계산은 이미 끝났어. 너는 왜 그런지 설명하고, 남은 날에 예상보다 더 나올지 의견만 내.

[값 쓰는 법 — 하나라도 어기면 글 전체를 버려]
- 금액·날짜·서비스 이름은 [쓸 수 있는 값]의 자리표시로만 써. 예: "이번 달은 {mid} 나갈 것 같아요." 목록에 없는 자리표시는 만들지 마.
- 숫자를 직접 쓰지 마. 퍼센트·만 원·몇 배·절반처럼 양을 나타내는 말도 쓰지 마. 값끼리 더하거나 빼거나 견줘서 새 양을 만들지도 마.
- 자리표시 값에는 "약"과 "원"이 이미 들어 있으니 앞뒤에 덧붙이지 마. 조사(은/는, 이/가)는 값의 끝소리에 맞춰.
- [사실]에 없는 일(새 직원, 프로젝트, 요금 인상 등)을 까닭으로 지어내지 마. 모르면 "쓴 만큼 내는 돈이 늘었어요"처럼 사실만.

[칸]
- headline: 이번 달이 지난달보다 어떤지 한 문장, 40자 안. [사실]의 방향과 같은 말을 써 — 늘어남이면 "늘어요", 줄어듦이면 "줄어요", 비슷이면 "비슷해요".
- why: 까닭 한 줄에 하나씩, 큰 것부터 최대 세 줄, 한 줄 70자 안. 되도록 {svc1} 과 {svc1_diff} 를 같이 써.
- next: 다음 달 예상 한 문장, 70자 안. {next} 나 {next_range} 를 써.
- lean: 이번 달이 끝났을 때 예상({mid})보다 더 나올 것 같으면 more, 비슷하면 same, 덜 나올 것 같으면 less. 근거가 없으면 same.
- leanWhy: lean 의 이유 한 문장, 50자 안. 화면이 "예상과 비슷할 것 같아요" 같은 결론을 앞에 붙이니 결론은 되풀이하지 말고 까닭만. 예: "남은 결제가 거의 정해진 요금이에요."

"~해요"로 끝나는 쉬운 말로 써. 호칭·인사·구독을 끊으라는 조언은 쓰지 마.`;

const DIR_TEXT: Record<AiDirection, string> = { up: '늘어남', down: '줄어듦', same: '비슷' };
const CAUSE_TEXT: Record<AiOutlookFacts['services'][number]['cause'], string> = {
  usage: '쓴 만큼 내는 돈이 달라짐',
  plan: '정해진 요금의 금액이나 건수가 달라짐',
  new: '이번 달에 처음 나온 서비스',
  gone: '지난달엔 있었는데 이번 달엔 없음',
  yearly: '한 해에 한 번 내는 결제',
};
const STATUS_TEXT: Record<AiOutlookFacts['due'][number]['status'], string> = {
  missing: '예정일이 지났는데 아직 안 보임',
  unconfirmed: '영수증 메일이 안 오는 결제라 아직 확인 전(낸 것으로 보고 예상에 넣음)',
  due: '곧 올 예정',
};
const VALUE_TEXT: Record<string, string> = {
  mid: '이번 달 예상',
  range: '이번 달 예상 범위',
  paid: '이번 달에 이미 낸 돈',
  prev: '지난달 실제로 낸 돈',
  diff: '이번 달 예상과 지난달의 차이',
  next: '다음 달 예상',
  next_range: '다음 달 예상 범위',
  before: '지난번에 낸 이번 달 예상',
};

/** 사실 목록 → 지시문(system 은 늘 같은 글) */
export function buildOutlookPrompt(f: AiOutlookFacts): { system: string; user: string } {
  const lines = [
    '[사실]',
    `- 오늘 ${mdOf(f.day)}, 이번 달은 ${f.daysLeft}일 남음`,
    `- 방향(이번 달 예상 ↔ 지난달 실제): ${DIR_TEXT[f.direction]}`,
    `- 다음 달 예상은 이번 달 예상보다: ${DIR_TEXT[f.nextDirection]}`,
    ...f.services.map((s) => `- {${s.ph}} 는 지난달보다 {${s.ph}_diff} ${s.dir === 'up' ? '늘어남' : '줄어듦'} — ${CAUSE_TEXT[s.cause]}`),
    ...f.due.map((d) => `- 아직 안 온 결제 {${d.ph}}, 예정일 {${d.ph}_on} — ${STATUS_TEXT[d.status]}${d.yearly ? ', 한 해에 한 번 내는 것' : ''}`),
    ...(f.signals.length
      ? f.signals.map((s) => `- 알림 메일: ${safeVendor(s.vendorKey)} ${AI_SIGNAL_TEXT[s.type]} ${s.count}번, 마지막 ${mdOf(s.lastOn)}`)
      : ['- 알림 메일: 없음']),
    ...(f.before ? [`- 지난번(${mdOf(f.before.day)}) 예상 {before} 과 견주면 오늘 예상은: ${DIR_TEXT[f.before.dir]}`] : []),
    ...(f.few ? ['- 지난 자료가 적어 예상이 많이 빗나갈 수 있음'] : []),
    '',
    '[쓸 수 있는 값]',
    ...Object.entries(f.values).map(([k, v]) => `- {${k}} = ${v}${VALUE_TEXT[k] ? ` (${VALUE_TEXT[k]})` : ''}`),
  ];
  return { system: SYSTEM, user: lines.join('\n') };
}

// ───────── AI 답 검사(§5-4) ─────────

/** 자리표시 밖의 숫자 — ½·²·① 같은 글자까지 */
const NUMBER_RE = /\p{N}/u;
/** 양을 나타내는 말. '배'는 배포·배치처럼 다른 낱말만 봐줌 */
const AMOUNT_RE =
  /[%％‰$₩€]|퍼센트|프로\s*(?:정도|가량|쯤|나|더|늘|줄|증|감)|절반|반으로|반토막|반값|(?:^|\s)반\s*(?:정도|쯤|가량|이상|이하)|[이삼사오육칠팔구십]\s*분의|배(?!포|치|분|경|달|송|정|제|열)|갑절|곱절|자릿수|(?:[십백천만억조]|푼)\s*원|수[십백천만]|몇\s*[십백천만]|[일이삼사오육칠팔구]?[십백천]만|달러/;
const BAD_CHAR_RE = /[\u0000-\u001f\u007f<>@\\`]|https?:|www\./i;

/** 글의 방향 낱말. '오늘'의 늘, '것 같아요'의 같은 빼고 봄 */
function tiltOf(s: string): { up: boolean; down: boolean; same: boolean; not: boolean } {
  const sameNot = /(?:다르|달라지|변하|바뀌)지\s*(?:는\s*)?않/g;
  const t = s.replace(PLACEHOLDER, ' ').replace(/오늘|하늘/g, ' ').replace(/것\s*같/g, ' ');
  const u = t.replace(sameNot, ' ');
  return {
    up: /늘|증가|올라|올랐|오르|오른|오를|상승|불어|초과|많아(?:요|지|져|졌|질)|커(?:요|지|져|졌|질)|더\s*(?:나|들|쓰|써|많|낼|냈|내요)/.test(u),
    down: /줄|감소|내려|내렸|떨어|하락|적어(?:요|지|져|졌|질)|적게|덜|작아|아꼈|아껴/.test(u),
    same: /비슷|그대로|똑같|변함|차이가?\s*(?:거의\s*)?없|같(?:은|아요|습)/.test(u) || u !== t,
    not: /않|안\s+(?:늘|줄|오르|커)/.test(u),
  };
}

const clean = (v: unknown): string | null =>
  typeof v !== 'string'
    ? null
    : v
        .trim()
        .replace(/[  　]+/g, ' ')
        // 값에 이미 든 '약'·'원'을 또 붙인 것은 떼어 줌(글을 버릴 일은 아님)
        .replace(/약\s*(?=\{(?:mid|paid|prev|diff|next|before|svc\d_diff)\})/g, '')
        .replace(/(\{(?:mid|range|paid|prev|diff|next|next_range|before|svc\d_diff)\})\s*원(?=[\s.,!은이을의으정쯤]|$)/g, '$1');

export type AiOutlookCheck = { ok: true; text: AiOutlookText; lean: AiLean } | { ok: false; code: AiOutlookReject };

/**
 * AI 답(JSON 글) → 검사를 다 통과한 것만 값을 끼워 돌려줌. 하나라도 걸리면 **통째로** 버림(부르는 쪽이 틀 문장을 씀) —
 * 일부만 살리면 남은 글이 앞뒤가 안 맞을 수 있음.
 */
export function checkOutlookAnswer(raw: string, f: AiOutlookFacts): AiOutlookCheck {
  const no = (code: AiOutlookReject): AiOutlookCheck => ({ ok: false, code });
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return no('bad_json');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return no('bad_shape');
  const a = parsed as Record<string, unknown>;
  const headline = clean(a.headline);
  const next = clean(a.next);
  const leanWhy = clean(a.leanWhy);
  const why = Array.isArray(a.why) ? a.why.map(clean).filter((s) => s !== '').slice(0, WHY_MAX) : null;
  const lean = a.lean;
  if (!headline || !next || !leanWhy || !why || why.length === 0 || why.includes(null)) return no('bad_shape');
  if (lean !== 'more' && lean !== 'same' && lean !== 'less') return no('bad_shape');
  const whyLines = why as string[];

  const size = (s: string) => [...s].length;
  if (size(headline) > HEADLINE_MAX || [...whyLines, next, leanWhy].some((s) => size(s) > LINE_MAX)) return no('too_long');

  const known = new Set([...f.services, ...f.due, ...f.signals].map((x) => x.vendorKey));
  for (const s of [headline, ...whyLines, next, leanWhy]) {
    if (BAD_CHAR_RE.test(s)) return no('bad_char');
    for (const m of s.matchAll(PLACEHOLDER)) if (!Object.hasOwn(f.values, m[1])) return no('unknown_placeholder');
    const bare = s.replace(PLACEHOLDER, ' ');
    if (/[{}]/.test(bare)) return no('unknown_placeholder');
    if (NUMBER_RE.test(bare)) return no('number');
    if (AMOUNT_RE.test(bare)) return no('amount_word');
    if (AI_VENDORS.some((v) => !known.has(v.key) && v.re.test(bare))) return no('other_service');
  }

  const h = tiltOf(headline);
  if (h.not || (f.direction !== 'up' && h.up) || (f.direction !== 'down' && h.down) || (f.direction !== 'same' && h.same) || !h[f.direction]) return no('direction');

  // 서비스 줄·다음 달 줄 — 코드와 반대로만 말하면 버림
  const against = (s: string, dir: AiDirection) => {
    const t = tiltOf(s);
    return dir === 'up' ? t.down && !t.up : dir === 'down' ? t.up && !t.down : (t.up || t.down) && !t.same;
  };
  for (const s of whyLines) {
    const dirs = new Set(f.services.filter((x) => s.includes(`{${x.ph}}`) || s.includes(`{${x.ph}_diff}`)).map((x) => x.dir));
    if (dirs.size === 1 && against(s, [...dirs][0])) return no('line_direction');
  }
  if (against(next, f.nextDirection)) return no('line_direction');

  const put = (s: string) => fillJosa(s, f.values);
  return { ok: true, lean, text: { headline: put(headline), why: whyLines.map(put), next: put(next), leanWhy: put(leanWhy) } };
}
