/**
 * IT 운영 보고서 ← 고객 환경 파악(/customer-env) 점검 잇기(순수). 읽기는 query·generate 가 customerEnv/store.readBriefs 로.
 * - 가져오는 것: 영역 6개의 상태·확인 내용·다음 조치 거리·점검일. **장비·사진·상태를 바꾼 사유·점검자 이름은 안 가져옴**(고객에게 나가는 종이).
 * - 확인하지 않은 영역은 그대로 '미확인'(미점검) — 양호로 바꾸지 않음.
 * - 담당자가 적은 '확인 내용'이 있으면 그 글, 없으면 답으로 만든 글.
 */
import { autoContentOf, autoStatusOf } from '@/lib/customerEnv/rules';
import { CE_QUESTIONS, type CeAnswers, type CeAreaKey, type CeStatus } from '@/lib/customerEnv/types';
import type { OpsAreaStatus, OpsEnv, OpsEnvArea } from './types';

const STATUS: Record<CeStatus, OpsAreaStatus> = { good: '정상', watch: '주의', action: '조치 필요', none: '미확인' };

/** 질문이 전부 정상일 때의 확인 내용 — 그 영역 질문들을 줄인 말 */
const GOOD_TEXT: Record<CeAreaKey, string> = {
  pc: '전원·속도·오류 이상 없음',
  network: '인터넷·공유폴더 접속 정상',
  backup: '저장장치 접속·백업·복구 시험 확인',
  account: '퇴사자 계정·공유폴더 권한 확인',
  security: 'Windows 업데이트·백신 경고 없음',
  software: '업무용 프로그램 실행·라이선스 확인',
};

/** 문제 있음(또는 확인이 더 필요한) 질문 → 다음 조치. 열쇠 = 고객 환경 파악의 질문 id */
const NEXT_TEXT: Record<CeAreaKey, Record<string, string>> = {
  pc: { power: '전원 점검·수리', slow: '느려진 PC 점검', error: '오류 원인 점검' },
  network: { internet: '인터넷 연결 점검', share: '공유폴더 연결 점검' },
  backup: {
    storage: '저장장치 접속 점검',
    space: '저장공간 정리·증설 검토',
    configured: '백업 설정 협의',
    recent: '백업 실행 기록 확인',
    failed: '백업 실패 원인 조치',
    restore: '복구 시험 일정 협의',
  },
  account: { leavers: '퇴사자 계정 정리', access: '공유폴더 권한 점검' },
  security: { update: 'Windows 업데이트 오류 조치', antivirus: '백신 경고 확인' },
  software: { windows: 'Windows 실행 오류 점검', office: '업무용 프로그램 점검', reinstall: '프로그램 오류 조치', license: '라이선스 만료일 확인', list: '업무 필수 프로그램 목록 정리' },
};

function contentOf(area: CeAreaKey, answers: CeAnswers, written: string): string {
  const s = written.replace(/\s+/g, ' ').trim();
  if (s) return s;
  const qs = CE_QUESTIONS[area];
  if (!qs.some((q) => answers[q.id])) return '';
  const auto = autoStatusOf(area, answers);
  if (auto === 'good') return GOOD_TEXT[area];
  if (auto === 'none') return `점검 항목 ${qs.length}개 중 ${qs.filter((q) => answers[q.id] === 'ok').length}개 확인`;
  return autoContentOf(area, answers);
}

function nextsOf(area: CeAreaKey, answers: CeAnswers, status: CeStatus): string[] {
  if (status === 'good') return ['현 상태 유지'];
  if (status === 'none') return CE_QUESTIONS[area].some((q) => answers[q.id]) ? ['남은 항목 점검'] : [];
  const out = CE_QUESTIONS[area].filter((q) => answers[q.id] === 'bad' || (answers[q.id] === 'unknown' && q.unknownText)).map((q) => NEXT_TEXT[area][q.id] ?? '추가 점검');
  return out.length ? [...new Set(out)] : ['추가 점검'];
}

/** 고객 환경 파악의 영역 하나(customerEnv/store.CeAreaBrief) */
export type EnvSource = { area: CeAreaKey; answers: CeAnswers; content: string; checkedOn: string; status: CeStatus; checked: boolean; updatedAt: string };

function kstDay(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms + 9 * 3600_000).toISOString().slice(0, 10) : '';
}

/** 한 업체의 저장된 점검 → 보고서에 넣을 사본(저장한 적 없으면 none) */
export function envOf(list: readonly EnvSource[] | undefined): OpsEnv {
  if (!list?.length) return { state: 'none' };
  const areas: OpsEnvArea[] = list.map((r) => ({
    key: r.area,
    status: STATUS[r.status],
    checked: r.checked,
    content: contentOf(r.area, r.answers, r.content),
    nexts: nextsOf(r.area, r.answers, r.status),
    on: r.checkedOn || kstDay(r.updatedAt),
  }));
  return { state: 'ok', updatedAt: latestOf(list), areas };
}

/** 마지막으로 고친 때(ISO — 글자 비교) */
export function latestOf(list: readonly { updatedAt: string }[]): string {
  return list.reduce((m, r) => (r.updatedAt > m ? r.updatedAt : m), '');
}
