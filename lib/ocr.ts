import 'server-only';
import { normalizeScannedAssetId } from '@/lib/receivingScan';
import { isLikelyAssetId } from '@/lib/stocktake';
import { WITHDRAWAL_OCR_DEVICES_MAX } from '@/lib/withdrawal/config';
import type { PhotoLabelDevice, WithdrawalCategory } from '@/lib/withdrawal/types';

/**
 * 사진(제품 라벨/시리얼 스티커 등)에서 모델명/스펙/자산번호/시리얼번호를 읽어내는 OCR.
 * 별도 OCR 라이브러리 없이 Claude의 이미지 인식(Anthropic Messages API, vision)을 그대로
 * 씁니다 — 단순 글자 인식보다 "이 중 어떤 숫자가 시리얼번호인지" 맥락까지 판단할 수 있어서
 * 더 정확합니다. ANTHROPIC_API_KEY가 없으면 조용히 "미설정"으로 꺼집니다(다른 선택적
 * 연동들과 동일한 패턴).
 */

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-5';

export function isOcrConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export type OcrExtractedFields = {
  model: string;
  spec: string;
  assetId: string;
  serialNumber: string;
};

const EMPTY_RESULT: OcrExtractedFields = { model: '', spec: '', assetId: '', serialNumber: '' };

const PROMPT = `이 사진은 IT 장비(노트북/데스크탑/모니터 등)의 제품 라벨이나 본체, 또는 시리얼 번호
스티커예요. 사진에서 실제로 읽을 수 있는 정보만 뽑아서 아래 JSON 형식으로만 답하세요.
확실하지 않은 값은 빈 문자열로 두세요. 설명이나 다른 텍스트 없이 JSON 객체 하나만 출력하세요.

"assetId"는 회사에서 장비에 붙인 작은 자산번호 스티커에 적힌 코드만 뽑으세요 — 보통
영문자 1글자 + 숫자 4자리 형식입니다(예: P1388, X8744, A5444). 사진에 선반/구역 위치
표시(예: "A3", "B1" 같은 짧은 위치 라벨), 모델번호, 바코드 숫자, 다른 안내문구가 같이
보여도 그런 건 assetId로 쓰지 마세요 — 자산번호 스티커가 명확히 안 보이면 빈 문자열로
두세요.

{
  "model": "모델명(제품명/모델번호)",
  "spec": "사양(CPU/메모리/저장용량 등 라벨에 보이는 스펙 요약)",
  "assetId": "자산번호 스티커 코드(영문 1글자+숫자 4자리 형식, 명확하지 않으면 빈 문자열)",
  "serialNumber": "제조사 시리얼번호(S/N)"
}`;

/** base64Image는 데이터 URL 접두어(data:image/...;base64,) 없이 순수 base64 문자열이어야 합니다. */
export async function extractSaleInfoFromImage(base64Image: string, mediaType: string): Promise<OcrExtractedFields> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('OCR 기능을 쓰려면 관리자가 ANTHROPIC_API_KEY를 설정해야 해요.');

  const res = await fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 512,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64Image } },
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`OCR 요청 실패(${res.status}): ${text.slice(0, 200)}`);
  }

  const data = await res.json();
  const text = (data.content ?? []).map((block: { type: string; text?: string }) => block.text ?? '').join('');
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  // JSON 이 아니면(설명 글만 옴·길이 한도 max_tokens 에서 잘림) 화면엔 "못 읽음"으로 감 — 원인을 가릴 수 있게
  // 이유만 남김(읽은 글자·자산번호는 안 남김). 2026-12-02 입고 사진 스캔 신고 때 로그에 단서가 없었음.
  if (!jsonMatch) {
    console.warn('[ocr] 라벨 응답에 JSON 없음', { stopReason: data.stop_reason ?? null, chars: text.length });
    return EMPTY_RESULT;
  }

  try {
    const parsed = JSON.parse(jsonMatch[0]);
    return {
      model: String(parsed.model ?? '').trim(),
      spec: String(parsed.spec ?? '').trim(),
      assetId: String(parsed.assetId ?? '').trim(),
      serialNumber: String(parsed.serialNumber ?? '').trim(),
    };
  } catch {
    console.warn('[ocr] 라벨 응답 JSON 해석 실패', { stopReason: data.stop_reason ?? null, chars: text.length });
    return EMPTY_RESULT;
  }
}

// ── 반출 확인서(납품/교체/철수 공용 양식) OCR ──────────────────────────────

export type WithdrawalFormItem = {
  category: string; // 품목
  model: string; // 모델명
  serialNumber: string; // 기번
  assetId: string; // 자산번호
};

export type WithdrawalFormFields = {
  companyName: string; // 상호
  date: string; // 반출일/납품일/교체일 (YYYY-MM-DD, 못 읽으면 빈 문자열)
  requester: string; // 요청자/담당자
  reason: string; // 사유 및 특이사항
  items: WithdrawalFormItem[];
};

const EMPTY_WITHDRAWAL_RESULT: WithdrawalFormFields = {
  companyName: '',
  date: '',
  requester: '',
  reason: '',
  items: [],
};

const WITHDRAWAL_FORM_PROMPT = `이 이미지(또는 텍스트)는 "반출 확인서"라는 양식이에요(납품/교체/철수 공용 — 제목 윗줄의
구분 체크박스만 다름). 아래 JSON 형식으로만 답하세요. 확실하지 않은 값은 빈 문자열/빈 배열로
두세요. 설명 없이 JSON 객체 하나만 출력하세요.

{
  "companyName": "상호(거래처명)",
  "date": "반출일 또는 납품일/교체일을 YYYY-MM-DD로 변환(예: '2026년 10월 2일 금요일' → '2026-10-02')",
  "requester": "철수요청자 또는 담당자 이름",
  "reason": "철수사유 & 특이사항 칸의 원문",
  "items": [
    { "category": "품목(노트북/데스크탑/모니터/빔프로젝트/기타주변기기 중 가장 가까운 것)",
      "model": "모델명", "serialNumber": "기번(시리얼번호)", "assetId": "자산번호" }
  ]
}

품목/모델명/기번/자산번호는 표에 여러 칸(보통 2칸)이 있을 수 있어요 — 실제 값이 채워진 칸만
items 배열의 원소 하나로 만드세요(빈 칸은 포함하지 마세요).`;

async function callOcr(
  content: ({ type: 'image'; source: { type: 'base64'; media_type: string; data: string } } | { type: 'text'; text: string })[],
): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('OCR 기능을 쓰려면 관리자가 ANTHROPIC_API_KEY를 설정해야 해요.');

  const res = await fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 1024,
      messages: [{ role: 'user', content }],
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`OCR 요청 실패(${res.status}): ${text.slice(0, 200)}`);
  }

  const data = await res.json();
  return (data.content ?? []).map((block: { type: string; text?: string }) => block.text ?? '').join('');
}

function parseWithdrawalFormJson(text: string): WithdrawalFormFields {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return EMPTY_WITHDRAWAL_RESULT;
  try {
    const parsed = JSON.parse(jsonMatch[0]);
    const items = Array.isArray(parsed.items)
      ? parsed.items
          .map((it: Record<string, unknown>) => ({
            category: String(it?.category ?? '').trim(),
            model: String(it?.model ?? '').trim(),
            serialNumber: String(it?.serialNumber ?? '').trim(),
            assetId: String(it?.assetId ?? '').trim(),
          }))
          .filter((it: WithdrawalFormItem) => it.model || it.assetId || it.serialNumber)
      : [];
    return {
      companyName: String(parsed.companyName ?? '').trim(),
      date: String(parsed.date ?? '').trim(),
      requester: String(parsed.requester ?? '').trim(),
      reason: String(parsed.reason ?? '').trim(),
      items,
    };
  } catch {
    return EMPTY_WITHDRAWAL_RESULT;
  }
}

/** base64Image는 데이터 URL 접두어 없이 순수 base64여야 합니다. */
export async function extractWithdrawalFormFromImage(base64Image: string, mediaType: string): Promise<WithdrawalFormFields> {
  const text = await callOcr([
    { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64Image } },
    { type: 'text', text: WITHDRAWAL_FORM_PROMPT },
  ]);
  return parseWithdrawalFormJson(text);
}

/** 이미지 대신 사람이 직접 붙여넣은 텍스트에서 추출합니다(같은 양식을 텍스트로 옮겨 적은 경우). */
export async function extractWithdrawalFormFromText(rawText: string): Promise<WithdrawalFormFields> {
  const text = await callOcr([{ type: 'text', text: `${WITHDRAWAL_FORM_PROMPT}\n\n--- 원문 ---\n${rawText}` }]);
  return parseWithdrawalFormJson(text);
}

// ── 반출 보고 · 라벨 사진에서 기기 여러 대 읽기(2026-12-02 docs/tasks/2026-12-02-withdrawal-photo-autofill.md L5·L6) ──
// 위 기존 함수·문구는 그대로 — 이 절만 추가. 호출 한도(it_ocr_usage)는 lib/ocrGuard.ts 가 부르는 쪽에서 셈.

export type WithdrawalLabelRead = { kind: 'label' | 'paper' | 'other'; devices: PhotoLabelDevice[] };

const WITHDRAWAL_LABELS_PROMPT = `이 사진은 회수한 IT 장비(데스크탑/노트북/모니터)의 라벨·본체 사진이거나, 서류(확인서 등)이거나, 그 밖의 사진이에요.
한 사진에 기기가 여러 대 찍혀 있을 수 있어요(최대 ${WITHDRAWAL_OCR_DEVICES_MAX}대). 사진에서 실제로 읽을 수 있는 것만 아래 JSON 형식으로만 답하세요.
확실하지 않은 값은 빈 문자열/false 로 두세요. 설명 없이 JSON 객체 하나만 출력하세요.

{
  "kind": "label | paper | other  (기기 라벨·스티커가 보이면 label, 서류·확인서 종이면 paper, 그 밖이면 other)",
  "devices": [
    {
      "assetId": "회사 자산번호 스티커 코드(영문 1글자+숫자 4자리 꼴, 예: A0001)",
      "assetSure": true 또는 false (글자가 또렷해서 틀릴 가능성이 낮으면 true),
      "serial": "제조사 S/N(시리얼번호)",
      "serialSure": true 또는 false (S/N 전체가 또렷하면 true),
      "model": "모델명",
      "maker": "제조사",
      "category": "데스크탑 | 노트북 | 모니터 | 빈 문자열(모르면)"
    }
  ]
}

규칙:
- 기기 한 대당 devices 원소 하나. 같은 기기를 두 번 적지 마세요. 자산번호도 S/N 도 안 보이는 기기는 포함하지 마세요.
- "assetId" 는 작은 자산번호 스티커의 코드만 — 손글씨, 선반/구역 위치 라벨(예: "A3", "B1"), 모델번호, 바코드 숫자, 안내 문구는 assetId 로 쓰지 마세요. 스티커가 명확히 안 보이면 빈 문자열.
- 서류(paper)나 그 밖(other) 사진이면 devices 는 빈 배열.`;

const CATEGORY_WORDS: [RegExp, WithdrawalCategory][] = [
  [/데스크\s*탑|desktop|본체|\bpc\b/i, '데스크탑'],
  [/노트북|laptop|notebook/i, '노트북'],
  [/모니터|monitor|display/i, '모니터'],
];

function categoryOf(raw: unknown): WithdrawalCategory | '' {
  const s = String(raw ?? '');
  for (const [re, c] of CATEGORY_WORDS) if (re.test(s)) return c;
  return '';
}

/**
 * 사진 한 장(JPEG base64, 데이터 URL 접두어 없이)에서 라벨 기기들을 읽음. 못 읽으면 throw(문구엔 HTTP 상태만 — 응답 글 안 실음).
 * JSON 이 아니거나 깨지면 throw(화면은 "다시 읽기"). 자산번호는 normalizeScannedAssetId+isLikelyAssetId 를 통과한 것만, S/N 60자·모델·제조사 100자.
 */
export async function extractWithdrawalLabels(base64Image: string): Promise<WithdrawalLabelRead> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('OCR 기능을 쓰려면 관리자가 ANTHROPIC_API_KEY를 설정해야 해요.');

  const res = await fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 2048,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: base64Image } },
            { type: 'text', text: WITHDRAWAL_LABELS_PROMPT },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`OCR 요청 실패(${res.status})`);

  // 응답 본문을 못 읽으면 고정 문구만(JSON 해석 오류 글엔 본문 조각이 들어가 로그로 샐 수 있음)
  let data: { content?: unknown; stop_reason?: unknown };
  try {
    data = await res.json();
  } catch {
    throw new Error('OCR 응답을 읽지 못했어요');
  }
  const text = ((data.content ?? []) as { type: string; text?: string }[]).map((b) => b.text ?? '').join('');
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    console.warn('[ocr] 반출 라벨 응답에 JSON 없음', { stopReason: data.stop_reason ?? null, chars: text.length });
    throw new Error('OCR 응답을 해석하지 못했어요');
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonMatch[0]);
  } catch {
    console.warn('[ocr] 반출 라벨 응답 JSON 해석 실패', { stopReason: data.stop_reason ?? null, chars: text.length });
    throw new Error('OCR 응답을 해석하지 못했어요');
  }
  const kind = parsed.kind === 'paper' || parsed.kind === 'other' ? parsed.kind : 'label';
  if (kind !== 'label') return { kind, devices: [] };

  const devices: PhotoLabelDevice[] = [];
  const list = Array.isArray(parsed.devices) ? (parsed.devices as unknown[]) : [];
  for (const raw of list.slice(0, WITHDRAWAL_OCR_DEVICES_MAX * 3)) {
    if (devices.length >= WITHDRAWAL_OCR_DEVICES_MAX) break;
    const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const assetId = normalizeScannedAssetId(String(d.assetId ?? ''), isLikelyAssetId);
    const serial = String(d.serial ?? '').trim().slice(0, 60);
    if (!assetId && !serial) continue;
    devices.push({
      assetId,
      serial,
      model: String(d.model ?? '').trim().slice(0, 100),
      maker: String(d.maker ?? '').trim().slice(0, 100),
      category: categoryOf(d.category),
      assetSure: Boolean(assetId) && d.assetSure === true,
      serialSure: Boolean(serial) && d.serialSure === true,
    });
  }
  return { kind: 'label', devices };
}
