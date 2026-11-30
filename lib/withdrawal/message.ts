/**
 * 반출 보고 — 카톡 글·날짜·카톡 상태 계산(순수, import 는 타입만). 서버가 글을 만들고(§5-3 4번), 화면은 미리 보기에 같은 함수를 씀.
 * 글 모양: 설계 §5-4 + 사용자 답 Q7(줄 이름 '회수사유'). 빈 칸은 "(미입력)".
 */
import type { WithdrawalKakaoState } from './types';

const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
export const EMPTY_MARK = '(미입력)';

/** 오늘(한국 날짜) 'YYYY-MM-DD' — 아침 9시 전에도 하루 어긋나지 않게(lib/homeDashboard.ts kstToday 와 같은 규칙) */
export function kstToday(nowMs: number = Date.now()): string {
  return new Date(nowMs + 9 * 3600_000).toISOString().slice(0, 10);
}

/** 'YYYY-MM-DD' 가 실제 있는 날짜인지 */
export function isValidYmd(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** 'YYYY-MM-DD' → '11/30(일)' (못 읽으면 원문) */
export function reportDateLabel(ymd: string): string {
  if (!isValidYmd(ymd)) return ymd;
  const [y, m, d] = ymd.split('-').map(Number);
  return `${m}/${d}(${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
}

/** 한 줄 값 — 줄바꿈·여러 칸 공백을 한 칸으로(글 모양이 안 깨지게), 비면 (미입력) */
function one(v: string | null | undefined): string {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  return s || EMPTY_MARK;
}

export type WithdrawalMessageUnit = {
  category: string;
  model: string;
  serial: string;
  assetId: string;
  broken: boolean;
  /** 임대리스트에 없는 기기(체크해서 보낸 기기) */
  notInList: boolean;
};

export type WithdrawalMessageInput = {
  /** 회수일 'YYYY-MM-DD' */
  date: string;
  company: string;
  requester: string;
  reason: string;
  author: string;
  units: readonly WithdrawalMessageUnit[];
  photoCount: number;
  /** 공개 앨범 주소(https://<앱>/album?id=<보고 id>) */
  albumUrl: string;
};

function unitTags(u: WithdrawalMessageUnit): string[] {
  const tags: string[] = [];
  if (u.broken) tags.push('고장');
  if (u.notInList) tags.push('임대리스트 없음');
  return tags;
}

/**
 * 카톡 글 — 1대면 지침의 글 모양 그대로(+ 고장·임대리스트 없음이면 '비고' 한 줄), 여러 대면 기기 줄을 번호로.
 *
 * [IT 반출 보고] 11/30(일)
 * 업체명 : OO상사
 * 모델명 : 삼성 NT950XXX          ← 여러 대면 이 4줄 대신
 * 시리얼 : ABC12345                  기기 : 3대 (품목 / 모델명 / 시리얼 / 자산번호)
 * 자산번호 : A0001                    1) 노트북 / NT950XXX / ABC12345 / A0001 (고장)
 * 요청자 : 홍길동                     2) 모니터 / (미입력) / XYZ98765 / A0002 (임대리스트 없음)
 * 회수사유 : 계약 종료
 * 작성자 : 홍길동
 *
 * 📷 현장사진 3장 모아보기:
 * https://<앱 주소>/album?id=<보고 id>
 */
export function buildWithdrawalMessage(input: WithdrawalMessageInput): string {
  const lines: string[] = [`[IT 반출 보고] ${reportDateLabel(input.date)}`, `업체명 : ${one(input.company)}`];
  if (input.units.length === 1) {
    const u = input.units[0];
    lines.push(`모델명 : ${one(u.model)}`, `시리얼 : ${one(u.serial)}`, `자산번호 : ${one(u.assetId)}`);
    const tags = unitTags(u);
    if (tags.length) lines.push(`비고 : ${tags.join(' · ')}`);
  } else {
    lines.push(`기기 : ${input.units.length}대 (품목 / 모델명 / 시리얼 / 자산번호)`);
    input.units.forEach((u, i) => {
      const tags = unitTags(u);
      lines.push(
        `${i + 1}) ${[u.category, u.model, u.serial, u.assetId].map(one).join(' / ')}${tags.map((t) => ` (${t})`).join('')}`,
      );
    });
  }
  lines.push(`요청자 : ${one(input.requester)}`, `회수사유 : ${one(input.reason)}`, `작성자 : ${one(input.author)}`);
  lines.push('', `📷 현장사진 ${input.photoCount}장 모아보기:`, input.albumUrl);
  return lines.join('\n');
}

/** 카톡 상태(types.ts WithdrawalKakaoState 설명) — 줄의 is_test·sent_at·kakao_error 로만 계산 */
export function withdrawalKakaoState(r: { isTest: boolean; sentAt: string | null; kakaoError: string }): WithdrawalKakaoState {
  if (r.isTest) return 'test';
  if (r.sentAt) return r.kakaoError ? 'uncertain' : 'sent';
  return r.kakaoError ? 'failed' : 'pending';
}
