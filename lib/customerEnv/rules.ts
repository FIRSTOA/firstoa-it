/**
 * 고객 환경 파악 — 판정·다듬기·바뀐 내용(순수, 서버·화면 둘 다 씀).
 * - **답이 없는 질문은 절대 정상으로 치지 않음** — 하나라도 비었거나 확인 못함이면 양호가 될 수 없음.
 * - 정품 여부는 판단하지 않음(라이선스 형태는 사람이 고른 값 그대로).
 * - 라이선스 키·시리얼·비밀번호처럼 보이는 글자가 있으면 저장하지 않고 돌려보냄(secretIn).
 */
import {
  CE_ANSWERS,
  CE_ANSWER_LABEL,
  CE_AREA_KEYS,
  CE_CAPTION_MAX,
  CE_CONTENT_MAX,
  CE_DEVICES_MAX,
  CE_FIELDS,
  CE_LICENSES,
  CE_MODEL_MAX,
  CE_NAME_MAX,
  CE_NOTE_MAX,
  CE_PHOTOS_MAX,
  CE_QUANTITY_MAX,
  CE_QUESTIONS,
  CE_REASON_MAX,
  CE_STATUSES,
  CE_STATUS_LABEL,
  CE_VENDOR_MAX,
  type CeAnswer,
  type CeAnswers,
  type CeAreaInput,
  type CeAreaKey,
  type CeAreaRecord,
  type CeDevice,
  type CeLicense,
  type CeStatus,
} from './types';

// ───────── 판정 ─────────

/**
 * 자동 판정 — 문제 있음(무게 action) → 조치 필요 · 문제 있음(watch) → 주의 · 비었거나 확인 못함이 남음 → 미점검
 *   · 남은 것이 "그 자체로 추가 점검 거리"인 질문(unknownText — 복구 시험·백업 기록)뿐이면 주의 · 모두 정상 → 양호.
 */
export function autoStatusOf(area: CeAreaKey, answers: CeAnswers): CeStatus {
  let action = false;
  let watch = false;
  let missing = false;
  let followUp = false;
  for (const q of CE_QUESTIONS[area]) {
    const a = answers[q.id];
    if (a === 'bad') {
      if (q.severity === 'action') action = true;
      else watch = true;
    } else if (a === 'unknown' && q.unknownText) followUp = true;
    else if (a !== 'ok') missing = true;
  }
  if (action) return 'action';
  if (watch) return 'watch';
  if (missing) return 'none';
  return followUp ? 'watch' : 'good';
}

/** 실제로 본 답(정상·문제 있음)이 하나라도 있나 — 담당자가 상태만 바꾼 영역은 점검 완료로 세지 않으려고 */
export function hasConfirmed(area: CeAreaKey, answers: CeAnswers): boolean {
  return CE_QUESTIONS[area].some((q) => answers[q.id] === 'ok' || answers[q.id] === 'bad');
}

/** 점검 완료로 셀 영역인가 — 보이는 상태가 미점검이 아니고, 실제로 본 답이 있음 */
export function isChecked(area: CeAreaKey, answers: CeAnswers, status: CeStatus): boolean {
  return status !== 'none' && hasConfirmed(area, answers);
}

/** 목록의 확인 내용 — 담당자가 안 적었을 때 답으로 만든 글자 */
export function autoContentOf(area: CeAreaKey, answers: CeAnswers): string {
  const qs = CE_QUESTIONS[area];
  const bad = qs.filter((q) => answers[q.id] === 'bad').map((q) => q.badText);
  if (bad.length) return bad.join(' · ');
  const answered = qs.filter((q) => answers[q.id]);
  if (!answered.length) return '확인 전';
  const status = autoStatusOf(area, answers);
  if (status === 'good') return '정상';
  if (status === 'watch') return [...new Set(qs.filter((q) => answers[q.id] === 'unknown').map((q) => q.unknownText ?? ''))].filter(Boolean).join(' · ');
  return `${qs.length - qs.filter((q) => answers[q.id] === 'ok').length}개 확인 필요`;
}

// ───────── 글 다듬기 ─────────

function clip(v: unknown, max: number, multiline = false): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  let s = v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  if (!multiline) s = s.replace(/\s+/g, ' ');
  return Array.from(s.trim()).slice(0, max).join('');
}

/** 사람 이름(20자) — 메일·전화 꼴이면 버림 */
export function cleanPerson(v: unknown): string {
  const s = clip(v, CE_NAME_MAX);
  return /@|\d{3,4}[-\s.]?\d{4}/.test(s) ? '' : s;
}

export function isYmd(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** 저장하면 안 되는 글자처럼 보이나 — 무엇처럼 보이는지 쉬운 말('' = 괜찮음) */
export function secretIn(text: string): string {
  // 제품 키 꼴: 4~6자 묶음 4개 이상을 - 로 이음(예 5-5-5-5-5). (?<! 는 옛 사파리에서 화면 전체가 안 떠서 안 씀)
  if (/(?:^|[^A-Za-z0-9-])[A-Za-z0-9]{4,6}(?:-[A-Za-z0-9]{4,6}){3,}(?![A-Za-z0-9-])/.test(text)) return '라이선스 키';
  if (/(?:라이선스|라이센스|제품|정품|시디|CD|license|product|serial)\s*(?:키|key)\s*[:=：]?\s*[A-Za-z0-9][A-Za-z0-9-]{5,}/i.test(text)) return '라이선스 키';
  if (/(?:시리얼(?:\s*(?:번호|넘버))?|일련\s*번호|serial(?:\s*(?:no|number))?\.?|s\/n)\s*[:=：#]?\s*(?=[A-Za-z0-9-]*\d)[A-Za-z0-9][A-Za-z0-9-]{5,}/i.test(text)) return '시리얼 번호';
  if (/(?:비밀번호|비번|패스워드|password|passwd|\bpw)\s*(?:[:=：]|은|는)\s*\S*[A-Za-z0-9!@#$%^&*]{3,}/i.test(text)) return '비밀번호';
  return '';
}

const ID_FORM = /^[a-z0-9-]{4,40}$/;

type CleanOk = { ok: true; value: CeAreaInput };
type CleanBad = { ok: false; code: 'invalid' | 'secret'; error: string };

/** 빈 장비(아무것도 안 적고 사진도 없음) — 저장하지 않음 */
export function isEmptyDevice(d: { vendor: string; model: string; note: string; license: string; quantity: number | null; expiresOn: string; photos: readonly unknown[] }): boolean {
  return !d.vendor && !d.model && !d.note && !d.license && d.quantity === null && !d.expiresOn && d.photos.length === 0;
}

/** 화면이 보낸 영역 하나를 정해 둔 칸만 다시 만듦(모르는 칸·답 버림). photoOk = 이 업체·영역 폴더의 사진 경로인지 */
export function cleanAreaInput(area: CeAreaKey, raw: unknown, photoOk: (path: string) => boolean): CleanOk | CleanBad {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const bad = (error: string): CleanBad => ({ ok: false, code: 'invalid', error });

  const answers: CeAnswers = {};
  const ans = (src.answers && typeof src.answers === 'object' && !Array.isArray(src.answers) ? src.answers : {}) as Record<string, unknown>;
  for (const q of CE_QUESTIONS[area]) {
    const a = ans[q.id];
    if ((CE_ANSWERS as readonly unknown[]).includes(a)) answers[q.id] = a as CeAnswer;
  }

  const checkedOn = src.checkedOn ? src.checkedOn : '';
  if (checkedOn && !isYmd(checkedOn)) return bad('점검일을 날짜로 적어 주세요');

  const list = Array.isArray(src.devices) ? src.devices : [];
  if (list.length > CE_DEVICES_MAX) return bad(`한 영역에 ${CE_DEVICES_MAX}개까지 적을 수 있어요`);
  const devices: CeAreaInput['devices'] = [];
  const ids = new Set<string>();
  const paths = new Set<string>();
  for (const x of list) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) continue;
    const d = x as Record<string, unknown>;
    const id = typeof d.id === 'string' && ID_FORM.test(d.id) && !ids.has(d.id) ? d.id : '';
    if (!id) return bad('장비 줄이 이상해요 — 화면을 새로 고쳐 주세요');
    ids.add(id);
    const photosIn = Array.isArray(d.photos) ? d.photos : [];
    if (photosIn.length > CE_PHOTOS_MAX) return bad(`사진은 하나에 ${CE_PHOTOS_MAX}장까지예요`);
    const photos: { path: string; caption: string }[] = [];
    for (const p of photosIn) {
      const pp = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
      const path = typeof pp.path === 'string' ? pp.path : '';
      if (!photoOk(path) || paths.has(path)) return bad('이 업체·영역의 사진이 아닌 것이 섞였어요 — 화면을 새로 고쳐 주세요');
      paths.add(path);
      photos.push({ path, caption: clip(pp.caption, CE_CAPTION_MAX) });
    }
    const soft = area === 'software';
    const license = soft && (CE_LICENSES as readonly unknown[]).includes(d.license) ? (d.license as CeLicense) : '';
    let quantity: number | null = null;
    if (soft && d.quantity !== null && d.quantity !== undefined && d.quantity !== '') {
      if (typeof d.quantity !== 'number' || !Number.isInteger(d.quantity) || d.quantity < 0 || d.quantity > CE_QUANTITY_MAX) return bad('사용 수량은 0 이상의 숫자로 적어 주세요');
      quantity = d.quantity;
    }
    const expiresOn = soft && d.expiresOn ? d.expiresOn : '';
    if (expiresOn && !isYmd(expiresOn)) return bad('만료일을 날짜로 적어 주세요');
    const dev = {
      id,
      vendor: clip(d.vendor, CE_VENDOR_MAX),
      model: clip(d.model, CE_MODEL_MAX),
      note: clip(d.note, CE_NOTE_MAX, true),
      license,
      quantity,
      expiresOn: expiresOn as string,
      photos,
    } as const;
    if (!isEmptyDevice(dev)) devices.push({ ...dev, photos });
  }

  let override: CeAreaInput['override'] = null;
  if (src.override && typeof src.override === 'object' && !Array.isArray(src.override)) {
    const o = src.override as Record<string, unknown>;
    if (!(CE_STATUSES as readonly unknown[]).includes(o.status)) return bad('상태를 다시 골라 주세요');
    const reason = clip(o.reason, CE_REASON_MAX);
    if (Array.from(reason).length < 2) return bad('상태를 바꾼 까닭을 적어 주세요');
    override = { status: o.status as CeStatus, reason };
  }

  const value: CeAreaInput = {
    answers,
    content: clip(src.content, CE_CONTENT_MAX),
    checkedOn: checkedOn as string,
    checker: cleanPerson(src.checker),
    devices,
    override,
  };

  const texts = [value.content, override?.reason ?? '', ...devices.flatMap((d) => [d.vendor, d.model, d.note, ...d.photos.map((p) => p.caption)])];
  for (const t of texts) {
    const what = secretIn(t);
    if (what) return { ok: false, code: 'secret', error: `${what}처럼 보이는 글자가 있어요 — 여기에는 저장하지 않아요. 그 글자를 지우고 다시 저장해 주세요` };
  }
  return { ok: true, value };
}

// ───────── DB 에서 읽은 것 확인(모양이 다르면 빈 값) ─────────

export function parseAnswers(area: CeAreaKey, v: unknown): CeAnswers {
  const out: CeAnswers = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const q of CE_QUESTIONS[area]) {
    const a = (v as Record<string, unknown>)[q.id];
    if ((CE_ANSWERS as readonly unknown[]).includes(a)) out[q.id] = a as CeAnswer;
  }
  return out;
}

export function parseDevices(v: unknown): CeDevice[] {
  if (!Array.isArray(v)) return [];
  const s = (x: unknown) => (typeof x === 'string' ? x : '');
  const out: CeDevice[] = [];
  for (const x of v) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) continue;
    const d = x as Record<string, unknown>;
    if (!s(d.id)) continue;
    out.push({
      id: s(d.id),
      vendor: s(d.vendor),
      model: s(d.model),
      note: s(d.note),
      license: (CE_LICENSES as readonly unknown[]).includes(d.license) ? (d.license as CeLicense) : '',
      quantity: typeof d.quantity === 'number' ? d.quantity : null,
      expiresOn: s(d.expiresOn),
      photos: (Array.isArray(d.photos) ? d.photos : [])
        .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && typeof (p as Record<string, unknown>).path === 'string')
        .map((p) => ({ path: s(p.path), caption: s(p.caption), at: s(p.at), by: s(p.by) })),
    });
  }
  return out;
}

/** 업체 열쇠 꼴인가(nameCore 결과처럼 글자·숫자만, 소문자, 80자까지) — 열쇠를 다시 만들지 않고 꼴만 봄 */
export function isCompanyKey(v: unknown): v is string {
  return typeof v === 'string' && /^[\p{L}\p{N}]+$/u.test(v) && Array.from(v).length <= 80 && v === v.toLowerCase();
}

export function statusOf(v: unknown): CeStatus | null {
  return (CE_STATUSES as readonly unknown[]).includes(v) ? (v as CeStatus) : null;
}

// ───────── 수정 이력 글 ─────────

type Side = Pick<CeAreaRecord, 'answers' | 'content' | 'checkedOn' | 'checker' | 'devices' | 'status'>;

function deviceName(area: CeAreaKey, d: { vendor: string; model: string }): string {
  return [d.vendor, d.model].filter(Boolean).join(' ') || CE_FIELDS[area].unit;
}

function fromTo(a: string, b: string): string {
  return `${a || '빈칸'} → ${b || '빈칸'}`;
}

/** 무엇이 바뀌었나 — 이력에 남길 줄들(최대 40줄, 한 줄 200자) */
export function diffLines(area: CeAreaKey, before: Side | null, after: Side): string[] {
  const b: Side = before ?? { answers: {}, content: '', checkedOn: '', checker: '', devices: [], status: 'none' };
  const f = CE_FIELDS[area];
  const out: string[] = [];
  if (b.status !== after.status) out.push(`상태: ${CE_STATUS_LABEL[b.status]} → ${CE_STATUS_LABEL[after.status]}`);
  for (const q of CE_QUESTIONS[area]) {
    const x = b.answers[q.id];
    const y = after.answers[q.id];
    if (x !== y) out.push(`${q.text} ${x ? CE_ANSWER_LABEL[x] : '답 없음'} → ${y ? CE_ANSWER_LABEL[y] : '답 없음'}`);
  }
  if (b.content !== after.content) out.push(`확인 내용: ${fromTo(b.content, after.content)}`);
  if (b.checkedOn !== after.checkedOn) out.push(`점검일: ${fromTo(b.checkedOn, after.checkedOn)}`);
  if (b.checker !== after.checker) out.push(`점검자: ${fromTo(b.checker, after.checker)}`);
  const old = new Map(b.devices.map((d) => [d.id, d]));
  for (const d of after.devices) {
    const o = old.get(d.id);
    old.delete(d.id);
    const name = deviceName(area, d);
    if (!o) {
      out.push(`${f.unit} 추가: ${name}${d.photos.length ? ` (사진 ${d.photos.length}장)` : ''}`);
      continue;
    }
    if (o.vendor !== d.vendor) out.push(`${name} ${f.vendor}: ${fromTo(o.vendor, d.vendor)}`);
    if (o.model !== d.model) out.push(`${name} ${f.model}: ${fromTo(o.model, d.model)}`);
    if (o.license !== d.license) out.push(`${name} 라이선스 형태: ${fromTo(o.license, d.license)}`);
    if (o.quantity !== d.quantity) out.push(`${name} 사용 수량: ${fromTo(o.quantity === null ? '' : String(o.quantity), d.quantity === null ? '' : String(d.quantity))}`);
    if (o.expiresOn !== d.expiresOn) out.push(`${name} 만료일: ${fromTo(o.expiresOn, d.expiresOn)}`);
    if (o.note !== d.note) out.push(`${name} 비고 고침`);
    const was = new Map(o.photos.map((p) => [p.path, p.caption]));
    const now = new Set(d.photos.map((p) => p.path));
    const added = d.photos.filter((p) => !was.has(p.path)).length;
    const gone = o.photos.filter((p) => !now.has(p.path)).length;
    const captions = d.photos.filter((p) => was.has(p.path) && was.get(p.path) !== p.caption).length;
    if (added) out.push(`${name} 사진 ${added}장 추가`);
    if (gone) out.push(`${name} 사진 ${gone}장 삭제`);
    if (captions) out.push(`${name} 사진 설명 고침`);
  }
  for (const o of old.values()) out.push(`${f.unit} 삭제: ${deviceName(area, o)}${o.photos.length ? ` (사진 ${o.photos.length}장 포함)` : ''}`);
  const cut = out.map((s) => Array.from(s).slice(0, 200).join(''));
  return cut.length > 40 ? [...cut.slice(0, 39), `그 밖 ${cut.length - 39}가지`] : cut;
}

// ───────── 사진 경로 ─────────

const PHOTO_PATH = new RegExp(`^[0-9a-f]{32}/(?:${CE_AREA_KEYS.join('|')})/\\d{13}-[0-9a-f]{12}\\.jpg$`);

/** 서버가 만든 사진 경로 꼴인가(업체 폴더 32자 / 영역 / 시각-무작위.jpg) */
export function isCePhotoPath(v: unknown): v is string {
  return typeof v === 'string' && PHOTO_PATH.test(v);
}

/** 화면이 사진을 볼 주소 — 우리 서버를 거쳐서만(저장소 주소를 내보내지 않음) */
export function cePhotoUrl(path: string): string {
  return `/api/customer-env/photo?p=${encodeURIComponent(path)}`;
}
