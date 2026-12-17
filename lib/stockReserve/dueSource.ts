import 'server-only';

/**
 * IT 재고 리스트(app/page.tsx)가 화면을 열 때 **1번** 읽는 예약 업체명·출고예상일 — Supabase 표식 표만(구글시트 호출 0).
 * 실패하거나 표·칸이 없으면 빈 지도(예약자·예약일 표시는 시트 값 그대로 — 업체명·출고일만 `—`). 예외를 던지지 않음.
 */
import { isSupabaseConfigured } from '@/lib/supabase/server';
import type { DueMarkMap } from './dueAttach';
import { readDueMarks } from './store';

const EMPTY: DueMarkMap = new Map();

export async function loadDueMarkMap(): Promise<DueMarkMap> {
  if (!isSupabaseConfigured()) return EMPTY;
  try {
    const r = await readDueMarks();
    return r.ok ? r.marks : EMPTY;
  } catch {
    // 로그는 store 가 code 만 남김 — 여기서는 예약 표시를 시트 값 그대로 두고 계속
    console.warn('[it-stock-reserve] due marks read threw');
    return EMPTY;
  }
}
