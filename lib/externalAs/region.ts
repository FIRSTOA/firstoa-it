/**
 * 외부AS이관 — 시·도 정리(순수, import 없음 · 화면·서버 공용 · Node 로 바로 시험 가능).
 * 설계 docs/tasks/2026-12-14-external-as-vendors.md G5·G6 (사용자 답 Q4 — 충청 = 대전·세종·충북·충남).
 *  - provinceOf: works province 글(긴·옛 이름 다 받음) → 17개 짧은 이름. 못 읽으면 주소 첫 낱말 → 그래도 모르면 '지역 모름'(빼지 않음).
 *  - coverProvinces: 업체 '커버지역(시)' 글(실제로는 도·광역시) → 17개 이름 집합. 묶음 말(전라·호남/경상·영남/충청/수도권/전국)도 풂.
 *    못 읽은 낱말은 버림(어느 시·도에도 안 셈 — 업체가 있다고 잘못 보는 것보다 "없음"이 안전).
 *  - cityOf: works city_district 첫 낱말에서 시·군·구 꼬리를 뗀 이름(시·군 참고용 — 기본 판정엔 안 씀, G6).
 *    2026-12-15 사용자 "도는 지역이 크니깐 세부 주소(시·군·구)가 중요" → 업체 없는 지역 표가 시·도 아래 시·군별 줄을 이 이름으로 묶음.
 *  - SKIP_REGIONS: 서울·경기·인천은 업체 없는 지역에서 아예 안 봄(사용자 2026-12-15).
 */

export const PROVINCES = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'] as const;
export type Province = (typeof PROVINCES)[number];
export const UNKNOWN_PROVINCE = '지역 모름' as const;
export type ProvinceOrUnknown = Province | typeof UNKNOWN_PROVINCE;

/** 충청(우리 지역) — 사용자 답 Q4. 바꾸려면 이 한 줄 */
export const HOME_REGIONS: readonly Province[] = ['대전', '세종', '충북', '충남'];

/**
 * 업체 없는 지역에서 아예 안 보는 시·도 — 사용자 2026-12-15 "외부AS이관 서울 경기 인천은 필요없고".
 * 충청과 달리 [같이 보기] 칩도 없음(표·칩·숫자 카드·거래처 목록 전부에서 뺌). 바꾸려면 이 한 줄.
 */
export const SKIP_REGIONS: readonly Province[] = ['서울', '경기', '인천'];

export function isSkipRegion(p: ProvinceOrUnknown): boolean {
  return p !== UNKNOWN_PROVINCE && SKIP_REGIONS.includes(p);
}

/** 시·군·구를 못 읽은 기기 묶음 이름(시·군별 줄에서 맨 아래) */
export const UNKNOWN_CITY = '시·군 모름' as const;

/**
 * 낱말 앞머리 → 시·도. 위에서부터 봄(앞머리만 — "충청남도"·"충남"·"충청남"·"강원특별자치도"·"전북특별자치도"·"대전광역시"·"제주특별자치도" 등).
 * '충청'·'전라'·'경상'(남·북 없음)은 여기서 안 받음 → 지역 모름(업체 쪽은 묶음 말로 따로 풂).
 */
const PROVINCE_HEADS: ReadonlyArray<[RegExp, Province]> = [
  [/^서울/, '서울'],
  [/^부산/, '부산'],
  [/^대구/, '대구'],
  [/^인천/, '인천'],
  [/^광주/, '광주'],
  [/^대전/, '대전'],
  [/^울산/, '울산'],
  [/^세종/, '세종'],
  [/^경기/, '경기'],
  [/^강원/, '강원'],
  [/^(충북|충청북)/, '충북'],
  [/^(충남|충청남)/, '충남'],
  [/^(전북|전라북)/, '전북'],
  [/^(전남|전라남)/, '전남'],
  [/^(경북|경상북)/, '경북'],
  [/^(경남|경상남)/, '경남'],
  [/^제주/, '제주'],
];

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/g;

/** 낱말 하나(공백 없는 글)의 시·도 — 앞머리로만. 모르면 null */
function headProvince(token: string): Province | null {
  const t = token.replace(CONTROL, '').replace(/^[\s[\](){}（）【】<>"'`·.,]+/, '').trim();
  if (!t) return null;
  for (const [re, p] of PROVINCE_HEADS) if (re.test(t)) return p;
  return null;
}

/** 시·도 글 한 칸(공백이 끼어 있어도 — "충청 남도"·"강원 특별자치도") */
function provinceOfText(raw: string): Province | null {
  const s = String(raw ?? '').replace(CONTROL, ' ').trim();
  if (!s) return null;
  // 붙여 읽기 먼저("충청 남도" → "충청남도"), 안 되면 첫 낱말만
  return headProvince(s.replace(/\s+/g, '')) ?? headProvince(s.split(/\s+/)[0]);
}

/** 주소 첫 낱말 — 앞의 우편번호·괄호 머리("[12345]"·"(12345)"·"12345")를 뗀 뒤 */
function provinceOfAddress(address: string): Province | null {
  let s = String(address ?? '').replace(CONTROL, ' ').trim();
  if (!s) return null;
  for (let i = 0; i < 3; i++) {
    const next = s.replace(/^[[(（【]\s*[\d-]{3,7}\s*[\])）】]\s*/, '').replace(/^\d{5}(?:-\d{1,3})?\s+/, '').trim();
    if (next === s) break;
    s = next;
  }
  const first = s.split(/\s+/)[0] ?? '';
  return headProvince(first);
}

/**
 * works province 글 → 17개 짧은 이름. 비거나 못 읽으면 주소(addressFallback) 첫 낱말 → 그래도 모르면 '지역 모름'.
 * '광주'·'광주시'·'광주광역시' = 광주(광역시) — 경기 광주시는 province 칸이 '경기'로 오는 게 보통이라 그대로 둠.
 */
export function provinceOf(raw: string, addressFallback?: string): ProvinceOrUnknown {
  return provinceOfText(raw) ?? (addressFallback ? provinceOfAddress(addressFallback) : null) ?? UNKNOWN_PROVINCE;
}

export function isProvince(v: unknown): v is Province {
  return typeof v === 'string' && (PROVINCES as readonly string[]).includes(v);
}

export function isHomeRegion(p: ProvinceOrUnknown): boolean {
  return p !== UNKNOWN_PROVINCE && HOME_REGIONS.includes(p);
}

/** 묶음 말(G5 — 백오피스 REGION_HINTS 와 같은 뜻 + 전국). 시·도 하나로 먼저 읽히면 묶음 말로 안 봄("전라남도" = 전남만) */
const GROUP_WORDS: ReadonlyArray<[RegExp, readonly Province[]]> = [
  [/전국/, PROVINCES],
  [/전라|호남/, ['전남', '전북', '광주']],
  [/경상|영남/, ['경남', '경북', '대구', '부산', '울산']],
  [/충청/, ['대전', '세종', '충북', '충남']],
  [/수도권/, ['서울', '경기', '인천']],
];

/** 업체 커버지역(시) 글 나누는 자리 — '/'·쉼표·가운뎃점·공백(+ 비슷한 기호) */
const COVER_SPLIT = /[/／,，、·・ㆍ;|+&\s]+/;

/**
 * 업체 '커버지역(시)' 글 → 맡는 시·도(PROVINCES 순서, 겹침 없음).
 * 예: "경남/부산" → 경남·부산, "충청남도, 대전광역시" → 대전·충남, "호남" → 광주·전북·전남, "전국" → 17개.
 * 못 읽은 낱말은 버림. 비면 빈 배열.
 */
export function coverProvinces(raw: string): Province[] {
  const s = String(raw ?? '').replace(CONTROL, ' ').trim();
  if (!s) return [];
  const got = new Set<Province>();
  for (const token of s.split(COVER_SPLIT)) {
    if (!token) continue;
    const one = headProvince(token);
    if (one) {
      got.add(one);
      continue;
    }
    for (const [re, list] of GROUP_WORDS) {
      if (re.test(token)) {
        for (const p of list) got.add(p);
        break;
      }
    }
  }
  return PROVINCES.filter((p) => got.has(p));
}

/**
 * works city_district → 시·군·구 꼬리를 뗀 이름(참고용).
 * "천안시 동남구" → "천안", "수원시" → "수원", "고성군" → "고성", "강남구" → "강남", "중구" → "중구"(한 글자가 되면 안 뗌),
 * "세종특별자치시" → "세종", 앞에 시·도 낱말이 있으면 건너뜀("경기도 수원시" → "수원"). 비면 ''.
 */
export function cityOf(cityDistrict: string): string {
  const words = String(cityDistrict ?? '')
    .replace(CONTROL, ' ')
    .replace(/[[\](){}（）【】<>"'`]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return '';
  let w = words[0];
  // 앞 낱말이 시·도 이름 자체(짧은 이름 "경기" 또는 …도·…특별시·…광역시 — 경기도·서울특별시·충청남도·제주특별자치도)이고 뒤 낱말이 있으면 뒤 낱말.
  // "광주시"(경기 광주)·"세종시"·"세종특별자치시"는 시·도 낱말로 안 봄(그 자체가 시 이름).
  const head = headProvince(w);
  if (words.length > 1 && head && (w === head || /(도|특별시|광역시)$/.test(w))) w = words[1];
  const m = w.match(/^(.{2,}?)(특별자치시|특별시|광역시|시|군)/);
  if (m) return m[1];
  if (w.length >= 3 && w.endsWith('구')) return w.slice(0, -1);
  return w;
}
