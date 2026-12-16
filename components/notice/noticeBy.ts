/**
 * 공지 화면의 '쓰는 분 이름' 한 곳 — 브라우저에 기억(localStorage it_notice_by), 저장이 막힌 기기는 화면이 열려 있는 동안만.
 * 서버가 다시 검사함(lib/notice/by.ts) — 로그인했으면 로그인 이름이 우선.
 */
import { NOTICE_BY_MAX } from '@/lib/notice/config';

const KEY = 'it_notice_by';
let memory: string | null = null;
const listeners = new Set<() => void>();

export function readNoticeBy(): string {
  if (memory !== null) return memory;
  try {
    return (window.localStorage.getItem(KEY) ?? '').slice(0, NOTICE_BY_MAX);
  } catch {
    return '';
  }
}

export function rememberNoticeBy(v: string): void {
  memory = v;
  try {
    window.localStorage.setItem(KEY, v);
  } catch {
    // 저장이 막힌 기기 — memory 만 씀
  }
  listeners.forEach((f) => f());
}

export function subscribeNoticeBy(f: () => void): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
