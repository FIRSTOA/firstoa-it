'use client';

import { WITHDRAWAL_KAKAO_ROOM } from '@/lib/withdrawal/config';

/** 시험 모드 띠(설계 W11) — 스위치가 꺼져 있으면 카톡·IT재고에 아무것도 안 씀 */
export function TestModeBand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="wd-test-band" role="note">
      <b>🧪 시험 모드</b> — 카톡·IT재고에 아무것도 안 써요.{compact ? '' : ' 보내기를 누르면 보고와 "보낼 글"만 저장하고, 화면에 "시험" 표시가 붙어요(지울 수 있어요).'}
    </div>
  );
}

/**
 * 보낼 카톡 글 그대로 미리 보기(lib/withdrawal/message.ts buildWithdrawalMessage — 서버와 같은 함수).
 * 사진 주소는 서버가 정하므로 실제 글의 앞부분(https://…)은 조금 다를 수 있음.
 */
export default function SendPreview({ message, testMode, notes }: { message: string; testMode: boolean; notes?: string[] }) {
  return (
    <div className="wd-preview">
      {testMode && <TestModeBand />}
      <div className="wd-preview-label">
        {testMode ? '카톡으로 갈 뻔한 글(시험이라 안 가요)' : `카톡방 "${WITHDRAWAL_KAKAO_ROOM}" 에 갈 글`}
      </div>
      <pre className="wd-msg">{message}</pre>
      {notes?.map((n) => (
        <div key={n} className="wd-preview-note">
          {n}
        </div>
      ))}
    </div>
  );
}
