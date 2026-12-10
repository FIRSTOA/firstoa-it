'use client';

import { agoText } from '@/components/salesConfirms/format';
import { ITAS_FEED_SOURCE, ITAS_PUSH_MODE } from '@/lib/itas/config';
import type { ItasImportState, ItasImportStateRow, ItasPartResult } from '@/lib/itas/types';

/** 가장 최근 받기 결과(방금 돌린 것) — 두 갈래 따로 */
export type ItasLiveRun = { app: ItasPartResult; sheet: ItasPartResult } | null;

type Props = {
  state: ItasImportState | null;
  live: ItasLiveRun;
  /** 라우트를 못 불렀을 때(인터넷·서버 오류) 쉬운 말 */
  netError: string;
  importing: boolean;
  nowMs: number;
  onRefresh: () => void;
};

type Tone = '' | 'is-ok' | 'is-warn' | 'is-off';

const OK_FRESH_MS = 15 * 60_000;

/** 받기는 됐는데 일부만 알려 주는 경고 code(받기 성공 기록에 같이 남음) — 실패가 아님. lib/homeDashboard.ts 와 같은 목록 */
const WARN_CODES = ['need_sql', 'truncated', 'bad_shape'];

function partView(
  label: string,
  row: ItasImportStateRow | null,
  live: ItasPartResult | null,
  nowMs: number,
): { tone: Tone; text: string } {
  // 방금 돌린 결과가 실패면 그 이유를 먼저
  if (live && live.state === 'failed') {
    const off = live.code === 'no_key';
    return { tone: off ? 'is-off' : 'is-warn', text: `${label} · ${live.error}` };
  }
  const ok = row?.lastSuccessAt ?? null;
  const ago = agoText(ok, nowMs);
  // 받기는 성공했고 경고만 있음 → "n분 전 ✓" + 주의 한 줄(실패 글로 안 보이게)
  if (row && row.lastErrorCode && WARN_CODES.includes(row.lastErrorCode) && ok) {
    return { tone: 'is-warn', text: `${label} · ${ago} ✓ · 주의: ${row.lastError || '일부만 받았어요'}` };
  }
  if (row && row.lastErrorCode) {
    const off = row.lastErrorCode === 'no_key';
    const tail = ago ? ` (마지막 성공 ${ago})` : '';
    return { tone: off ? 'is-off' : 'is-warn', text: `${label} · ${row.lastError || '마지막 시도에 문제가 있었어요'}${tail}` };
  }
  if (!ok) return { tone: 'is-off', text: `${label} · 아직 받은 적이 없어요` };
  const fresh = nowMs - Date.parse(ok) <= OK_FRESH_MS;
  return { tone: fresh ? 'is-ok' : '', text: `${label} · ${ago} ✓` };
}

/**
 * 목록 맨 위 연결 띠 두 칸 — "CS 앱 접수 · n분 전 ✓" / "IT AS접수 시트 · n분 전 ✓". 실패는 그 칸만 주황 + 쉬운 이유(저절로 안 닫힘).
 * 받기는 읽기만 — CS 앱·시트에는 아무것도 쓰지 않아요.
 */
export default function CsLinkBand({ state, live, netError, importing, nowMs, onRefresh }: Props) {
  const feed = state?.via === 'feed';
  const app = partView(feed ? 'CS 창구(앱 + 원격 시트)' : 'CS 앱 접수', state?.app ?? null, live?.app ?? null, nowMs);
  const sheet = partView(feed ? 'IT AS접수 누적 시트' : 'IT AS접수 시트', state?.sheet ?? null, live?.sheet ?? null, nowMs);
  // 보내기 안내: 스위치(config.ts 순수 상수)가 켜져 있을 때만 "저절로 보내요" — 꺼짐이면 예전처럼 붙일 값 안내
  const pushOn = ITAS_FEED_SOURCE === 'feed' && ITAS_PUSH_MODE !== 'off';
  return (
    <>
      <div className="itas-bands">
        <div className={`itas-band ${app.tone}`.trim()} role={app.tone === 'is-warn' ? 'alert' : undefined}>
          {/* "n분 전" 은 서버·브라우저 시각이 1분 갈리면 글자가 달라짐 — 영업 확인서 상태 띠와 같은 방식 */}
          <span suppressHydrationWarning>{app.text}</span>
          <button type="button" className="btn btn-ghost" disabled={importing} onClick={onRefresh}>
            {importing ? '받는 중…' : '🔄 새로 받기'}
          </button>
        </div>
        <div className={`itas-band ${sheet.tone}`.trim()} role={sheet.tone === 'is-warn' ? 'alert' : undefined}>
          <span suppressHydrationWarning>{sheet.text}</span>
        </div>
      </div>
      {netError && (
        <div className="itas-band is-warn" role="alert">
          <span>{netError}</span>
        </div>
      )}
      <div className="itas-note">
        {pushOn
          ? ITAS_PUSH_MODE === 'test'
            ? 'ITAS 에 저장하면 CS 앱·원격 시트로도 보내요(시험 중 — 업체 이름에 시험·테스트가 든 접수만, CS 에서 바뀐 칸은 빼고). 그 밖 접수는 상세의 [붙일 값]으로 옮겨 주세요.'
            : 'ITAS 에 저장하면 CS 앱·원격 시트에도 저절로 들어가요(CS 에서 바뀐 칸은 빼고). 못 간 것은 상세 화면에서 다시 보낼 수 있어요.'
          : 'ITAS 는 읽기만 해요 — 적은 처리는 [붙일 값]으로 CS 앱·시트에 옮겨 주세요. 원격 시트에만 있고 \'IT AS접수\' 시트로 아직 안 옮겨진 줄은 옮겨진 뒤에 들어와요.'}
      </div>
    </>
  );
}
