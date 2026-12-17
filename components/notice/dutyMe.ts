/**
 * '이 기기에서 나' — 담당 돌아가기 팝업이 내 구역을 찾을 때 쓰는 이름(설계 docs/tasks/2026-12-17-duty-rotation.md §6-2).
 * 브라우저에만 기억(localStorage it_duty_me), 저장이 막힌 기기는 화면이 열려 있는 동안만. **보여 주기만** — 권한·기록에 쓰지 말 것.
 * 공지의 '쓰는 분 이름'(it_notice_by)과 따로 — 남의 PC에서 잠깐 쓴 이름일 수 있음.
 */
import { readWho } from '@/components/auth/WhoAmI';

const KEY = 'it_duty_me';
/** '여럿이 쓰는 기기예요' — 늘 전체 담당표 */
export const DUTY_SHARED = '*all';
/** '담당이 아니에요' — 이 기기엔 안 뜸 */
export const DUTY_NONE = '*none';

let memory: string | null = null;
const listeners = new Set<() => void>();

export function readDutyMe(): string {
  if (memory !== null) return memory;
  try {
    return (window.localStorage.getItem(KEY) ?? '').slice(0, 20);
  } catch {
    return '';
  }
}

export function rememberDutyMe(v: string): void {
  try {
    window.localStorage.setItem(KEY, v);
    memory = null;
  } catch {
    memory = v;
  }
  listeners.forEach((f) => f());
}

/** 같은 브라우저 다른 탭에서 바꾼 것도 받음 */
export function subscribeDutyMe(f: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) f();
  };
  listeners.add(f);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(f);
    window.removeEventListener('storage', onStorage);
  };
}

/** 이 명단에서 나는 누구인가 — 로그인 이름이 명단에 있으면 그것, 아니면 기기에 기억한 것. 명단에 없는 이름은 '' (다시 물어봄) */
export function dutyMeIn(people: readonly string[], stored: string): string {
  const login = typeof document === 'undefined' ? '' : (readWho()?.name ?? '');
  if (login && people.includes(login)) return login;
  if (stored === DUTY_SHARED || stored === DUTY_NONE) return stored;
  return people.includes(stored) ? stored : '';
}
