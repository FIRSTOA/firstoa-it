/**
 * 소요시간(오버홀에 걸린 시간) — 분 단위 정수. 화면·서버 공용 순수 함수(import 없음).
 * 2026-12-10 사용자 "오버홀 날짜는 나오는데 얼마나 걸렸는지 쓰는 란이 없네" — 시트 O '소요시간' 칸과 짝(그 칸은 지금까지 0줄).
 * DB = it_overhaul_specs.work_minutes(SQL 블록 B — 검사 1~WORK_MINUTES_MAX 와 같은 값).
 *
 * 받는 꼴(띄어쓰기·대소문자 무시): `40` `40분` `1시간` `1시간 20분` `1시간20` `1.5시간` `1:20` `1h30m` `90m`
 * 숫자만 = 분. 빈 칸 = 안 적음(null).
 */

/** 72시간 — DB 검사(it_overhaul_specs_work_minutes_check)와 같은 값 */
export const WORK_MINUTES_MAX = 4320;

/** 입력칸 글자 수 한도(서버도 이 길이 넘으면 거절) */
export const WORK_TIME_INPUT_MAX = 20;

export type WorkTimeParse = { ok: true; minutes: number | null } | { ok: false; error: string };

const BAD_FORM = '예: 40분 · 1시간 20분 · 1:20 꼴로 적어 주세요';

/** 사람이 적은 글 → 분. 빈 칸 = null(안 적음) */
export function parseWorkTime(input: unknown): WorkTimeParse {
  if (input === undefined || input === null) return { ok: true, minutes: null };
  if (typeof input !== 'string') return { ok: false, error: BAD_FORM };
  if (input.length > WORK_TIME_INPUT_MAX) return { ok: false, error: `${WORK_TIME_INPUT_MAX}자까지 적어 주세요` };
  const s = input.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  if (s === '') return { ok: true, minutes: null };

  let minutes: number | null = null;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{1,4})(?:분|m|min)?$/.exec(s))) {
    minutes = Number(m[1]);
  } else if ((m = /^(\d{1,2})(?:\.(\d))?(?:시간|h|hr|hour)(?:(\d{1,3})(?:분|m|min)?)?$/.exec(s))) {
    // 1.5시간 = 90분(소수는 한 자리까지 — "1.5시간20분" 처럼 섞이면 소수 시간 + 분)
    minutes = Number(m[1]) * 60 + (m[2] ? Number(m[2]) * 6 : 0) + (m[3] ? Number(m[3]) : 0);
  } else if ((m = /^(\d{1,2}):([0-5]\d)$/.exec(s))) {
    minutes = Number(m[1]) * 60 + Number(m[2]);
  } else {
    return { ok: false, error: BAD_FORM };
  }
  if (!Number.isInteger(minutes) || minutes < 1) return { ok: false, error: '1분 이상으로 적어 주세요' };
  if (minutes > WORK_MINUTES_MAX) return { ok: false, error: `${WORK_MINUTES_MAX / 60}시간까지 적을 수 있어요` };
  return { ok: true, minutes };
}

/** 분 → `40분` · `1시간` · `1시간 20분` (null·0 이하 = '') */
export function workTimeText(minutes: number | null | undefined): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) return '';
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const r = total % 60;
  if (h === 0) return `${r}분`;
  return r ? `${h}시간 ${r}분` : `${h}시간`;
}
