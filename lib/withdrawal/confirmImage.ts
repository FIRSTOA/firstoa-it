/**
 * 반출 보고 — 영업 확인서를 그림(JPEG)으로 뜨는 **브라우저 전용** 모듈.
 * 설계 docs/tasks/2026-12-01-withdrawal-confirm-image.md (맨 위 머리 — 스파이크 결과: html-to-image 1.11.13 — 가 §3 I5·I6·I9 보다 우선).
 *
 * 'use client' 화면·훅에서만 부름. server 파일을 import 하지 말 것(여기서도 server 파일을 안 부름 — 타입 import 만).
 *
 * 흐름(화면/훅이 순서대로 부름):
 *   fetchFormHtml(id)                       영업 실시간 양식 HTML 을 중계 라우트로 받음(JSON 으로만 — 우리 화면 DOM 에 안 넣음)
 *   buildCaptureDoc(html, origin)           DOMParser(스크립트 안 도는 빈 문서) → itFill.applyFillPlan(빈 plan — 원본 보기와 같은 한 길)
 *                                           → 우리 /confirm/… 그림(토끼)을 data URL 로 → html-to-image 사본 <script src> + CAPTURE_JS → serializeFilled
 *   buildFontCss(text)                      문서 글자에 걸리는 Pretendard 동적 서브셋 woff2 만 받아 data URL @font-face 글자(fontEmbedCSS)
 *   captureInFrame(iframe, doc, css, opts)  화면 컴포넌트가 준 **보이는** iframe(sandbox="allow-scripts" 뿐)에 srcDoc → size 신호 → 캡처 신호
 *                                           → 장마다 받은 blob 검사·다시 굽기 → { blobs, truncated }
 *   uploadConfirmPage / deleteConfirmImages / fetchSavedConfirmImages   사진 라우트(/api/withdrawal/photo) 약속
 *
 * 안전 규칙(CLAUDE.md 「출력 1차」와 같음): iframe 에 allow-same-origin·allow-modals 절대 금지 · HTML 정규식 고치기·innerHTML 금지(값은 DOM API 만) ·
 * 부모는 iframe DOM 을 못 만짐 — postMessage 로 blob 만 받고, 받은 blob 은 부모가 새 캔버스에 다시 구워 올림(우리가 올리는 건 늘 우리 코드가 만든 JPEG).
 */

import type { SalesFillPlan, SalesFormHtmlResult } from '@/lib/salesConfirms/types';
import {
  CONFIRM_IMAGE_MAX_BYTES,
  CONFIRM_IMAGE_MAX_PAGES,
  CONFIRM_IMAGE_QUALITY,
  CONFIRM_IMAGE_QUALITY_RETRY,
  CONFIRM_IMAGE_RAW_MAX_BYTES,
  CONFIRM_IMAGE_RAW_MAX_H,
  CONFIRM_IMAGE_RAW_MAX_W,
  CONFIRM_IMAGE_RAW_MIN_H,
  CONFIRM_IMAGE_RAW_MIN_W,
  CONFIRM_IMAGE_WIDTH,
} from '@/lib/withdrawal/confirmImageRules';

// ───────────────────────── 상수 ─────────────────────────

/** html-to-image 사본(public/vendor — npm 1.11.13 dist 파일 + 머리 주석 한 줄). 판 번호가 이름에 있음 */
export const HTML_TO_IMAGE_PATH = '/vendor/html-to-image-1.11.13.min.js';

/** 캡처 iframe 에 줄 권한 — 이 글자 그대로(같은 출처 허용 값은 절대 넣지 말 것: 영업 HTML 안 스크립트가 앱 쿠키·서버 액션에 손댐) */
export const CAPTURE_FRAME_SANDBOX = 'allow-scripts';

/** iframe 안 문서 폭(A4 = 210mm = 794px, 96dpi) — 화면이 transform: scale 로 줄여 보여 줌(보이는 자리에 있어야 크롬이 끝까지 그림) */
export const CAPTURE_FRAME_WIDTH = 794;

const WD_SOURCE = 'wd-confirm';
export const WD_CAPTURE_MSG_CAPTURE = 'wd-confirm:capture';
export const WD_CAPTURE_MSG_PAGE = 'wd-confirm:page';
export const WD_CAPTURE_MSG_FAIL = 'wd-confirm:fail';
/** itFill FILL_JS 가 내는 신호 이름(itFill 의 SALES_PRINT_MSG_* 와 같은 값 — 여기선 itFill 을 정적으로 안 불러 글자로 둠) */
const SALES_MSG_SOURCE = 'sales-confirm';
const SALES_MSG_SIZE = 'sales-confirm:size';

/** 글꼴(영업 양식 FONT_LINK 와 같은 jsdelivr Pretendard — 정확한 판 번호). 문서 글자에 걸리는 woff2 조각만 받음 */
const PRETENDARD_BASE = 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/';
const PRETENDARD_DYNAMIC_CSS = `${PRETENDARD_BASE}pretendardvariable-dynamic-subset.min.css`;
/** 문서 글자와 별개로 꼭 글꼴 조각을 받아 둘 기호(제목 → 가 -> 로 찍히지 않게, 체크박스 등) */
const EXTRA_GLYPHS = '→←⇒↑↓☐☑☒■□✓✔·※○●◎◇◆';

const DEFAULT_TIMEOUT_MS = 30000;
const MAX_FRAME_HEIGHT = 20000;

// ───────────────────────── 영업 양식 HTML 받기 ─────────────────────────
// components/salesConfirms/SalesPrintDialog.tsx 의 같은 규칙을 복사(그 파일은 안 고침). 'busy'(⑤ 2초 간격)면 2.1초 뒤 한 번 더.

type FormHtmlFail = Extract<SalesFormHtmlResult, { ok: false }>;
type FormHtmlReason = FormHtmlFail['reason'];

const FORM_REASON_TEXT: Record<FormHtmlReason, string> = {
  copy_only: '지금은 받아 둔 양식으로만 뽑도록 해 뒀어요',
  busy: '방금 다른 화면이 영업 양식을 받아 가서 잠깐 쉬었어요',
  not_found: '영업 웹앱에서 이 확인서 양식을 못 찾았어요',
  too_big: '영업 양식이 너무 커서 받지 않았어요',
  no_key: '영업 웹앱 연결 키가 설정되지 않았어요',
  unauthorized: '영업 웹앱이 연결 키를 받아 주지 않았어요',
  unreachable: '영업 웹앱에 연결이 안 돼요',
  bad_request: '영업 양식을 받지 못했어요',
  db_error: '영업 양식을 받지 못했어요',
};
const FORM_REASONS = Object.keys(FORM_REASON_TEXT) as FormHtmlReason[];

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function fetchFormHtmlOnce(id: string): Promise<SalesFormHtmlResult> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 9000);
  try {
    const res = await fetch('/api/sales-confirms/form-html', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
      cache: 'no-store',
      signal: ctl.signal,
    });
    let j: unknown = null;
    try {
      j = await res.json();
    } catch {
      j = null;
    }
    if (j && typeof j === 'object') {
      const o = j as Record<string, unknown>;
      if (o.ok === true && typeof o.html === 'string') return { ok: true, html: o.html };
      if (o.ok === false) {
        const reason = FORM_REASONS.includes(o.reason as FormHtmlReason) ? (o.reason as FormHtmlReason) : 'unreachable';
        return { ok: false, reason, message: typeof o.message === 'string' ? o.message : '' };
      }
    }
    return { ok: false, reason: 'unreachable', message: `영업 양식을 받지 못했어요(응답 ${res.status})` };
  } catch {
    return { ok: false, reason: 'unreachable', message: ctl.signal.aborted ? '영업 웹앱이 늦게 답해요' : '' };
  } finally {
    clearTimeout(timer);
  }
}

/** 영업 실시간 양식 HTML 한 건 — 'busy' 면 2.1초 뒤 한 번만 더 */
export async function fetchFormHtml(id: string): Promise<SalesFormHtmlResult> {
  const first = await fetchFormHtmlOnce(id);
  if (first.ok || first.reason !== 'busy') return first;
  await wait(2100);
  return fetchFormHtmlOnce(id);
}

/** 실패 결과 → 쉬운 말 한 줄 */
export function formFailText(r: FormHtmlFail): string {
  return (r.message || FORM_REASON_TEXT[r.reason] || '영업 양식을 받지 못했어요').replace(/[.。]\s*$/, '');
}

// ───────────────────────── 캡처 스크립트(iframe 안에서 돎) ─────────────────────────

/**
 * iframe(출처 없음) 안 스크립트. 부모의 capture 신호가 오면 `.page` 마다(없으면 body 하나, 최대 6장)
 * htmlToImage.toCanvas → JPEG blob 을 부모로. style.margin '0' 필수(없으면 오른쪽이 잘림), fontEmbedCSS 는 부모가 만든 글자.
 * 이 글자 안에 '</' 를 넣지 말 것(<script> 가 끝남 — itFill FILL_JS 와 같은 규칙).
 */
export const CAPTURE_JS = `(function(){var S='${WD_SOURCE}';
function send(o){o.source=S;try{window.parent.postMessage(o,'*');}catch(_){}}
function fail(r){send({type:'${WD_CAPTURE_MSG_FAIL}',reason:String(r&&r.message||r)});}
window.addEventListener('message',function(e){if(e.source!==window.parent)return;var m=e.data;if(m&&m.type==='${WD_CAPTURE_MSG_CAPTURE}')run(Number(m.width)||${CONFIRM_IMAGE_WIDTH},typeof m.fontCSS==='string'?m.fontCSS:'');});
function run(W,FC){try{
if(!window.htmlToImage){fail('capture lib missing');return;}
var list=document.querySelectorAll('.page');var els=list.length?Array.prototype.slice.call(list,0,${CONFIRM_IMAGE_MAX_PAGES}):[document.body];var n=els.length;var i=0;
(function next(){if(i>=n)return;var el=els[i],idx=i+1;i++;var w=el.getBoundingClientRect().width||${CAPTURE_FRAME_WIDTH};
window.htmlToImage.toCanvas(el,{pixelRatio:W/w,backgroundColor:'#fff',style:{margin:'0'},fontEmbedCSS:FC}).then(function(c){
c.toBlob(function(b){if(!b){fail('toBlob null');return;}send({type:'${WD_CAPTURE_MSG_PAGE}',index:idx,total:n,all:list.length||1,blob:b});setTimeout(next,0);},'image/jpeg',${CONFIRM_IMAGE_QUALITY});
}).catch(fail);})();
}catch(err){fail(err);}}
})();`;

// ───────────────────────── 그림(data URL) ─────────────────────────

const dataUrlCache = new Map<string, Promise<string>>();

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error ?? new Error('read fail'));
    fr.readAsDataURL(blob);
  });
}

/** 같은 주소는 창마다 한 번만 받음(실패는 기억하지 않음) */
function toDataUrl(url: string, maxBytes: number): Promise<string> {
  const hit = dataUrlCache.get(url);
  if (hit) return hit;
  const p = (async () => {
    const res = await fetch(url, { credentials: 'omit' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (blob.size > maxBytes) throw new Error('too big');
    return blobToDataUrl(blob);
  })();
  dataUrlCache.set(url, p);
  p.catch(() => dataUrlCache.delete(url));
  return p;
}

// ───────────────────────── 캡처용 문서 만들기 ─────────────────────────

export interface CaptureDoc {
  /** iframe srcDoc 에 넣을 글자 */
  docHtml: string;
  /** 문서 글자(글꼴 조각 고르기용) */
  text: string;
  /** 쉬운 말 알림(그림 하나를 못 바꿔 끼움 등 — 비어 있으면 정상) */
  notes: string[];
}

const emptyPlan = (): SalesFillPlan => ({
  cells: {},
  back: null,
  stamp: '',
  svcSheet: null,
  extraSheet: null,
  regionFill: null,
  notes: [],
  blocked: null,
});

/**
 * 영업 양식이 쓰는 정적 Pretendard 는 `->`·`<-`·`=>` 를 화살표(→ ← ⇒)로 이어 그리는 글꼴 기능(ligature)이 있는데,
 * 캡처에 쓰는 동적 서브셋(작게 받으려고)에는 그 기능이 없어 `->` 글자 그대로 찍힘(2026-12-02 실측).
 * 영업 화면에 보이는 모습과 같게 하려고, 캡처용 문서의 글자 조각(text node)에서만 그 세 가지를 화살표 글자로 바꿈(DOM API — HTML 문자열은 안 건드림).
 * `<->` 는 정적 글꼴도 어색하게 그려서 그대로 둠.
 */
function useArrowGlyphs(doc: Document): void {
  const body = doc.body;
  if (!body) return;
  const walker = doc.createTreeWalker(body, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = (n as Text).parentElement;
    const tag = el?.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE') continue;
    if (/->|<-|=>/.test((n as Text).data)) nodes.push(n as Text);
  }
  for (const t of nodes) {
    t.data = t.data.replace(/(?<!<)->/g, '→').replace(/<-(?!>)/g, '←').replace(/=>/g, '⇒');
  }
}

/**
 * 영업 HTML → 캡처용 문서. 값은 DOM API 로만 더함(문자열 치환 없음).
 *  1) DOMParser(스크립트가 안 도는 빈 문서)  2) itFill.applyFillPlan(빈 plan) — 토끼 로고를 우리 public/confirm 사본으로(원본 보기와 같은 한 길)
 *  3) 우리 /confirm/… 그림을 data URL 로(sandbox 문서는 출처가 없어 다른 출처 그림이 캔버스를 오염시키거나 빠짐)
 *  4) <script src=html-to-image 사본> + CAPTURE_JS  5) serializeFilled
 */
export async function buildCaptureDoc(html: string, origin: string): Promise<CaptureDoc> {
  let base: string;
  try {
    base = new URL(origin).origin;
  } catch {
    throw new Error('주소를 읽지 못했어요');
  }
  const it = await import('@/lib/salesConfirms/salesForm/itFill');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  it.applyFillPlan(doc, emptyPlan(), 'confirm');
  useArrowGlyphs(doc);

  const notes: string[] = [];
  const own: HTMLImageElement[] = [];
  for (const img of Array.from(doc.querySelectorAll('img[src]'))) {
    const src = img.getAttribute('src') ?? '';
    if (src.startsWith('data:')) continue;
    let u: URL;
    try {
      u = new URL(src, base);
    } catch {
      continue;
    }
    if (u.origin === base && u.pathname.startsWith('/confirm/')) own.push(img as HTMLImageElement);
  }
  for (const img of own) {
    try {
      const u = new URL(img.getAttribute('src') ?? '', base);
      img.setAttribute('src', await toDataUrl(`${base}${u.pathname}`, 1024 * 1024));
    } catch {
      notes.push('로고 그림을 못 받아 빠졌어요');
    }
  }

  const head = doc.head ?? doc.documentElement;
  const lib = doc.createElement('script');
  lib.setAttribute('src', `${base}${HTML_TO_IMAGE_PATH}`);
  head.appendChild(lib);
  const cap = doc.createElement('script');
  cap.textContent = CAPTURE_JS;
  head.appendChild(cap);

  return { docHtml: it.serializeFilled(doc), text: doc.body?.textContent ?? '', notes };
}

// ───────────────────────── 글꼴(fontEmbedCSS) ─────────────────────────

interface FaceRule {
  ranges: [number, number][];
  rawRange: string;
  url: string;
}

let faceRulesPromise: Promise<FaceRule[]> | null = null;

function parseFaceRules(css: string): FaceRule[] {
  const out: FaceRule[] = [];
  for (const block of css.match(/@font-face\s*\{[^}]*\}/g) ?? []) {
    const ur = /unicode-range\s*:\s*([^;}]*)/.exec(block);
    const url = /url\(\s*['"]?([^'")]+)['"]?\s*\)/.exec(block);
    if (!ur || !url) continue;
    const ranges: [number, number][] = [];
    for (const part of ur[1].split(',')) {
      const m = /U\+([0-9a-f]+)(?:-([0-9a-f]+))?/i.exec(part.trim());
      if (!m) continue;
      const a = parseInt(m[1], 16);
      ranges.push([a, m[2] ? parseInt(m[2], 16) : a]);
    }
    if (!ranges.length) continue;
    let abs: string;
    try {
      abs = new URL(url[1], PRETENDARD_DYNAMIC_CSS).href;
    } catch {
      continue;
    }
    out.push({ ranges, rawRange: ur[1].trim(), url: abs });
  }
  return out;
}

function loadFaceRules(): Promise<FaceRule[]> {
  if (!faceRulesPromise) {
    faceRulesPromise = (async () => {
      const res = await fetch(PRETENDARD_DYNAMIC_CSS, { credentials: 'omit' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return parseFaceRules(await res.text());
    })();
    faceRulesPromise.catch(() => {
      faceRulesPromise = null;
    });
  }
  return faceRulesPromise;
}

export interface FontCssResult {
  /** @font-face 글자들(data URL woff2) — 실패하면 '' (시스템 글꼴로 대신 그려짐) */
  css: string;
  /** 일부 또는 전부 못 받았음 */
  failed: boolean;
  /** 받은 조각 수 */
  files: number;
}

/**
 * 문서 글자(+ 기호 EXTRA_GLYPHS)에 걸리는 Pretendard 동적 서브셋 woff2 만 받아 fontEmbedCSS 글자로.
 * 기본값(전체 글꼴 4.6~21MB)과 skipFonts(줄바꿈·체크박스 깨짐)는 쓰지 않음. 조각 data URL 은 창마다 기억.
 */
export async function buildFontCss(text: string): Promise<FontCssResult> {
  let rules: FaceRule[];
  try {
    rules = await loadFaceRules();
  } catch {
    return { css: '', failed: true, files: 0 };
  }
  const cps = new Set<number>();
  for (const ch of `${text}${EXTRA_GLYPHS}`) cps.add(ch.codePointAt(0) ?? 0);
  let css = '';
  let files = 0;
  let failed = false;
  for (const r of rules) {
    let hit = false;
    for (const c of cps) {
      if (r.ranges.some(([a, b]) => c >= a && c <= b)) {
        hit = true;
        break;
      }
    }
    if (!hit) continue;
    try {
      const du = await toDataUrl(r.url, 2 * 1024 * 1024);
      css += `@font-face{font-family:Pretendard;font-style:normal;font-weight:45 920;src:url(${du}) format("woff2");unicode-range:${r.rawRange}}`;
      files += 1;
    } catch {
      failed = true;
    }
  }
  return { css, failed: failed || files === 0, files };
}

// ───────────────────────── 받은 그림 검사·다시 굽기 ─────────────────────────

function canvasToJpeg(c: HTMLCanvasElement, q: number): Promise<Blob | null> {
  return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/jpeg', q));
}

async function decodeBitmap(blob: Blob): Promise<{ w: number; h: number; draw: (ctx: CanvasRenderingContext2D, dw: number, dh: number) => void; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bm = await createImageBitmap(blob);
      return { w: bm.width, h: bm.height, draw: (ctx, dw, dh) => ctx.drawImage(bm, 0, 0, dw, dh), close: () => bm.close() };
    } catch {
      // 아래 Image 로 한 번 더
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('image decode fail'));
      img.src = url;
    });
    return { w: img.naturalWidth, h: img.naturalHeight, draw: (ctx, dw, dh) => ctx.drawImage(img, 0, 0, dw, dh), close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * iframe 이 보낸 blob 한 장 → 우리가 올릴 JPEG.
 * 형식(image/jpeg)·크기(3MB 이하)·가로 600~2400·세로 600~4000px 검사 → 우리 캔버스에 가로 1240px 로 다시 구움 → JPEG 0.8 (2MB 넘으면 0.65, 그래도 넘으면 실패).
 */
export async function rebakeJpeg(blob: unknown): Promise<Blob> {
  if (!(blob instanceof Blob)) throw new Error('받은 그림 모양이 이상해요');
  if (blob.type !== 'image/jpeg') throw new Error('받은 그림이 JPEG 가 아니에요');
  if (blob.size <= 0 || blob.size > CONFIRM_IMAGE_RAW_MAX_BYTES) throw new Error('받은 그림 크기가 이상해요');
  const bm = await decodeBitmap(blob);
  try {
    if (bm.w < CONFIRM_IMAGE_RAW_MIN_W || bm.w > CONFIRM_IMAGE_RAW_MAX_W || bm.h < CONFIRM_IMAGE_RAW_MIN_H || bm.h > CONFIRM_IMAGE_RAW_MAX_H) {
      throw new Error(`받은 그림 가로세로가 이상해요(${bm.w}×${bm.h})`);
    }
    const c = document.createElement('canvas');
    c.width = CONFIRM_IMAGE_WIDTH;
    c.height = Math.max(1, Math.round((bm.h * CONFIRM_IMAGE_WIDTH) / bm.w));
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('그림 도구를 못 열었어요');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    bm.draw(ctx, c.width, c.height);
    let out = await canvasToJpeg(c, CONFIRM_IMAGE_QUALITY);
    if (out && out.size > CONFIRM_IMAGE_MAX_BYTES) out = await canvasToJpeg(c, CONFIRM_IMAGE_QUALITY_RETRY);
    if (!out) throw new Error('그림을 JPEG 로 만들지 못했어요');
    if (out.size > CONFIRM_IMAGE_MAX_BYTES) throw new Error('그림이 너무 커요(2MB 넘음)');
    c.width = 1; // 메모리 바로 돌려줌
    return out;
  } finally {
    bm.close();
  }
}

// ───────────────────────── iframe 에서 캡처 ─────────────────────────

export interface CaptureOptions {
  timeoutMs?: number;
  /** 장 하나 처리 끝날 때마다(k = 끝난 장 수, n = 전체) */
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

export interface CaptureResult {
  /** 우리가 다시 구운 JPEG — 장 순서(p1..pn) */
  blobs: Blob[];
  /** 영업 양식이 6장을 넘어 앞 6장만 만들었음 */
  truncated: boolean;
}

const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/** 쓰고 난 iframe 비우기(메모리) */
export function releaseFrame(iframe: HTMLIFrameElement): void {
  try {
    iframe.srcdoc = '';
  } catch {
    // 이미 사라짐
  }
}

/**
 * 화면 컴포넌트가 준 iframe 에 캡처용 문서를 넣고 장마다 JPEG 를 받음.
 * - iframe 은 **화면에 보이는 자리**에 있어야 함(크롬은 화면 밖·display:none 다른 출처 iframe 의 그리기를 멈춤) — 축소 미리보기(transform scale)는 됨.
 * - 이 함수가 sandbox 를 `allow-scripts` 뿐으로 고정하고(srcDoc 바꾸기 전에), 폭 794px·높이는 size 신호 값으로 키움.
 * - 받는 쪽: e.source 가 이 iframe 의 contentWindow 일 때만 · source/type · 정수 범위 · blob 형식 · 3MB 이하 · 가로세로 검사 · 다시 굽기.
 */
export function captureInFrame(iframe: HTMLIFrameElement, doc: CaptureDoc, fontCSS: string, opts: CaptureOptions = {}): Promise<CaptureResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return new Promise<CaptureResult>((resolve, reject) => {
    let settled = false;
    let capSent = false;
    let total = 0;
    let all = 0;
    let finished = 0;
    const blobs: (Blob | undefined)[] = [];
    let chain: Promise<void> = Promise.resolve();

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
    };
    const done = (err: Error | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) reject(err);
      else resolve({ blobs: blobs.filter((b): b is Blob => !!b), truncated: all > total });
    };
    const onAbort = () => done(new Error('취소했어요'));
    const timer = setTimeout(() => done(new Error('그림 만들기가 너무 오래 걸려 멈췄어요')), timeoutMs);
    if (opts.signal) {
      if (opts.signal.aborted) {
        clearTimeout(timer);
        reject(new Error('취소했어요'));
        return;
      }
      opts.signal.addEventListener('abort', onAbort);
    }

    function onMessage(e: MessageEvent) {
      if (settled) return;
      const win = iframe.contentWindow;
      if (!win || e.source !== win) return; // 이 iframe 이 보낸 것만
      const m = e.data as Record<string, unknown> | null;
      if (!m || typeof m !== 'object') return;

      if (m.source === SALES_MSG_SOURCE && m.type === SALES_MSG_SIZE) {
        if (capSent) return;
        const h = m.height;
        if (typeof h !== 'number' || !Number.isFinite(h) || h < 100) return;
        iframe.style.height = `${Math.min(Math.ceil(h), MAX_FRAME_HEIGHT)}px`; // 높이를 키워야 아래 장이 안 잘림
        capSent = true;
        win.postMessage({ source: WD_SOURCE, type: WD_CAPTURE_MSG_CAPTURE, width: CONFIRM_IMAGE_WIDTH, fontCSS }, '*');
        return;
      }
      if (m.source !== WD_SOURCE) return;
      if (m.type === WD_CAPTURE_MSG_FAIL) {
        done(new Error(typeof m.reason === 'string' && m.reason ? `그림을 못 떴어요(${m.reason.slice(0, 120)})` : '그림을 못 떴어요'));
        return;
      }
      if (m.type !== WD_CAPTURE_MSG_PAGE) return;
      if (!capSent) return;
      const { index, total: t, all: a, blob } = m;
      if (!isInt(t, 1, CONFIRM_IMAGE_MAX_PAGES) || !isInt(index, 1, t) || !isInt(a, 1, 1000)) {
        done(new Error('받은 그림의 장 번호가 이상해요'));
        return;
      }
      if (total && total !== t) {
        done(new Error('받은 그림의 장 수가 서로 달라요'));
        return;
      }
      if (blobs[index - 1]) return; // 같은 장 두 번 — 무시
      total = t;
      all = a;
      chain = chain
        .then(async () => {
          if (settled) return;
          blobs[index - 1] = await rebakeJpeg(blob);
          finished += 1;
          opts.onProgress?.(finished, total);
          if (finished >= total) done(null);
        })
        .catch((err: unknown) => done(err instanceof Error ? err : new Error('받은 그림을 처리하지 못했어요')));
    }

    window.addEventListener('message', onMessage);

    // 권한은 srcDoc 을 바꾸기 *전에* 고정(이미 다른 값이 있어도 덮어씀)
    iframe.setAttribute('sandbox', CAPTURE_FRAME_SANDBOX);
    iframe.style.width = `${CAPTURE_FRAME_WIDTH}px`;
    iframe.style.border = '0';
    iframe.srcdoc = doc.docHtml;
  });
}

// ───────────────────────── 올리기·지우기·되살리기(사진 라우트 약속) ─────────────────────────

const PHOTO_API = '/api/withdrawal/photo';

export type UploadConfirmPageResult = { ok: true; path: string } | { ok: false; error: string };

/** 장 하나 올리기 — POST FormData { id, kind:'confirm', confirmId, batch, page, total, file } (같은 사이트 요청 — 브라우저가 Sec-Fetch-Site 를 붙임). 연결 끊김이면 한 번만 다시 */
export async function uploadConfirmPage(a: {
  reportId: string;
  confirmId: string;
  batch: string;
  page: number;
  total: number;
  blob: Blob;
}): Promise<UploadConfirmPageResult> {
  const attempt = async (): Promise<UploadConfirmPageResult> => {
    const fd = new FormData();
    fd.append('id', a.reportId);
    fd.append('kind', 'confirm');
    fd.append('confirmId', a.confirmId);
    fd.append('batch', a.batch);
    fd.append('page', String(a.page));
    fd.append('total', String(a.total));
    fd.append('file', a.blob, `confirm-p${a.page}.jpg`);
    const res = await fetch(PHOTO_API, { method: 'POST', body: fd });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; path?: unknown; error?: unknown } | null;
    if (body?.ok === true && typeof body.path === 'string') return { ok: true, path: body.path };
    return { ok: false, error: typeof body?.error === 'string' ? body.error : `올리기 응답을 못 읽었어요(HTTP ${res.status})` };
  };
  try {
    return await attempt();
  } catch {
    try {
      return await attempt();
    } catch {
      return { ok: false, error: '연결이 끊겨 그림을 못 올렸어요' };
    }
  }
}

/** 그 확인서의 그림 전부 지우기 — DELETE ?id=&confirm= (안 보낸 보고만 서버가 받음) */
export async function deleteConfirmImages(reportId: string, confirmId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetch(`${PHOTO_API}?id=${encodeURIComponent(reportId)}&confirm=${encodeURIComponent(confirmId)}`, { method: 'DELETE' });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: unknown } | null;
    if (body?.ok === true) return { ok: true };
    return { ok: false, error: typeof body?.error === 'string' ? body.error : `HTTP ${res.status}` };
  } catch {
    return { ok: false, error: '연결이 끊겼어요' };
  }
}

export interface SavedConfirmImage {
  confirmId: string;
  batch: string;
  pages: { path: string; url: string }[];
}

export type SavedConfirmImagesResult =
  | { ok: true; images: SavedConfirmImage[]; saved: boolean }
  | { ok: false; error: string };

/** 다시 열었을 때 "준비됨" 되살리기 — GET ?id= 의 confirmImages(서버가 확인서별 가장 새 다 갖춘 batch 만 줌). 모양이 안 맞는 항목은 버림 */
export async function fetchSavedConfirmImages(reportId: string): Promise<SavedConfirmImagesResult> {
  try {
    const res = await fetch(`${PHOTO_API}?id=${encodeURIComponent(reportId)}`, { cache: 'no-store' });
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || body.ok !== true) return { ok: false, error: typeof body?.error === 'string' ? body.error : `HTTP ${res.status}` };
    const images: SavedConfirmImage[] = [];
    if (Array.isArray(body.confirmImages)) {
      for (const it of body.confirmImages) {
        if (!it || typeof it !== 'object') continue;
        const o = it as Record<string, unknown>;
        if (typeof o.confirmId !== 'string' || typeof o.batch !== 'string' || !Array.isArray(o.pages)) continue;
        const pages: { path: string; url: string }[] = [];
        for (const p of o.pages) {
          const po = p as Record<string, unknown> | null;
          if (po && typeof po.path === 'string' && typeof po.url === 'string') pages.push({ path: po.path, url: po.url });
        }
        if (pages.length) images.push({ confirmId: o.confirmId, batch: o.batch, pages });
      }
    }
    return { ok: true, images, saved: body.saved === true };
  } catch {
    return { ok: false, error: '연결이 끊겼어요' };
  }
}
