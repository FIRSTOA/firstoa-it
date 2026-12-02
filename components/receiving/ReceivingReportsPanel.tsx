'use client';

import { useState } from 'react';
import {
  confirmReceivingKakao,
  getReceivingReportMessage,
  retryReceivingKakao,
} from '@/app/receiving/reportActions';
import { reportDateLabel } from '@/lib/receivingReport/message';
import type { ReceivingKakaoState, ReceivingReportListItem } from '@/lib/receivingReport/types';
import { copyText } from '@/components/withdrawal/wdFormat';

export type ReceivingReportsStatus = 'loading' | 'ready' | 'missingTable' | 'error';

type Props = {
  items: ReceivingReportListItem[];
  status: ReceivingReportsStatus;
  errorText: string;
  /** 목록 다시 읽기(화면 열 때 1번 + 보낸 뒤·다시 보내기·확인함 뒤만 — 자동 새로 고침 없음) */
  onReload: () => void;
  onToast: (msg: string, warn?: boolean) => void;
};

const KAKAO_LABEL: Record<ReceivingKakaoState, { text: string; tone: string }> = {
  sent: { text: '카톡 보냄', tone: 'good' },
  uncertain: { text: '확인 필요', tone: 'warn' },
  failed: { text: '못 보냄', tone: 'bad' },
  pending: { text: '아직 안 보냄', tone: 'muted' },
};

/** 표 위 "📨 입고 보고 (최근 14일)" 접기 상자 — 카톡 상태 · 글 복사 · 다시 보내기 · 확인함 · 앨범 */
export default function ReceivingReportsPanel({ items, status, errorText, onReload, onToast }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const attention = items.filter((i) => i.kakao !== 'sent').length;

  async function run(id: string, fn: () => Promise<void>) {
    if (busy) return;
    setBusy(id);
    try {
      await fn();
    } catch {
      onToast('연결이 끊겼어요 — 잠시 뒤 다시 해 주세요.', true);
    } finally {
      setBusy(null);
    }
  }

  function copy(id: string) {
    void run(id, async () => {
      const res = await getReceivingReportMessage(id);
      if (!res.ok) {
        onToast(res.error, true);
        return;
      }
      const ok = await copyText(res.message);
      onToast(ok ? '카톡 글을 복사했어요. 카톡방에 붙여넣기 하세요.' : '복사가 안 됐어요 — 직접 눌러 복사해 주세요.', !ok);
    });
  }

  function retry(id: string) {
    void run(id, async () => {
      const res = await retryReceivingKakao(id);
      if (!res.ok) onToast(res.error, true);
      else if (res.kakao === 'sent') onToast(res.kakaoMessage ?? '카톡 보냄');
      else onToast(res.kakaoMessage ?? '카톡 상태를 확인해 주세요.', true);
      onReload();
    });
  }

  function confirmSeen(item: ReceivingReportListItem) {
    void run(item.id, async () => {
      const res = await confirmReceivingKakao(item.id, item.sentAt);
      onToast(res.ok ? '확인함으로 표시했어요.' : res.error, !res.ok);
      onReload();
    });
  }

  /** 실패·아직인데 📋 글 복사로 직접 보낸 경우 — 보냄으로 표시(이후 🔁 막힘) */
  function sentByHand(item: ReceivingReportListItem) {
    if (!window.confirm('카톡방에 직접 보냈나요? 보냄으로 표시하면 🔁 다시 보내기는 막혀요.')) return;
    void run(item.id, async () => {
      const res = await confirmReceivingKakao(item.id, null);
      onToast(res.ok ? '보냄으로 표시했어요.' : res.error, !res.ok);
      onReload();
    });
  }

  return (
    <details className="panel rr-panel">
      <summary className="rr-panel-sum">
        <span>📨 입고 보고 (최근 14일)</span>
        {status === 'ready' && (
          <span className="rr-panel-count">
            {items.length}건{attention > 0 ? ` · 확인할 것 ${attention}` : ''}
          </span>
        )}
        {status === 'loading' && <span className="rr-panel-count">읽는 중…</span>}
      </summary>

      {status === 'missingTable' && (
        <div className="rr-hint" style={{ padding: '8px 2px' }}>
          SQL 먼저 — Supabase 에서 <code>supabase/receiving_report_schema.sql</code> 을 실행하면 켜져요. 입고완료는 그대로 돼요.
        </div>
      )}
      {status === 'error' && (
        <div className="rr-warn" style={{ margin: '8px 0' }}>
          {errorText || '입고 보고 목록을 못 읽었어요.'}{' '}
          <button type="button" className="rr-link" onClick={onReload}>
            다시 읽기
          </button>
        </div>
      )}
      {status === 'ready' && items.length === 0 && <div className="rr-hint" style={{ padding: '8px 2px' }}>최근 14일에 보낸 입고 보고가 없어요.</div>}
      {status === 'ready' && items.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table className="rr-table m-cards">
            <thead>
              <tr>
                <th data-m="title">날짜</th>
                <th data-m="badge">카톡</th>
                <th data-m="inline">대수</th>
                <th data-m="inline">사진</th>
                <th data-m="inline">작성자</th>
                <th data-m="actions" />
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const k = KAKAO_LABEL[it.kakao];
                const rowBusy = busy === it.id;
                return (
                  <tr key={it.id}>
                    <td>{reportDateLabel(it.reportDate)}</td>
                    <td>
                      <span className={`rr-badge tone-${k.tone}`} title={it.kakaoError || undefined}>
                        {k.text}
                      </span>
                    </td>
                    <td>{it.unitCount}대</td>
                    <td>{it.hasPhotos ? '있음' : '-'}</td>
                    <td>{it.author || '-'}</td>
                    <td>
                      <div className="rr-acts">
                        <button type="button" className="btn btn-ghost rr-btn" disabled={rowBusy} onClick={() => copy(it.id)}>
                          📋 글 복사
                        </button>
                        {(it.kakao === 'failed' || it.kakao === 'pending') && (
                          <>
                            <button type="button" className="btn btn-ghost rr-btn" disabled={rowBusy} onClick={() => retry(it.id)}>
                              🔁 카톡 다시 보내기
                            </button>
                            <button type="button" className="btn btn-ghost rr-btn" disabled={rowBusy} onClick={() => sentByHand(it)}>
                              직접 보냈어요
                            </button>
                          </>
                        )}
                        {it.kakao === 'uncertain' && (
                          <button type="button" className="btn btn-ghost rr-btn" disabled={rowBusy} onClick={() => confirmSeen(it)}>
                            확인함
                          </button>
                        )}
                        {it.hasPhotos && (
                          <a className="btn btn-ghost rr-btn" href={`/album?id=${encodeURIComponent(it.id)}`} target="_blank" rel="noreferrer">
                            🖼 앨범
                          </a>
                        )}
                      </div>
                      {it.kakao !== 'sent' && it.kakaoError && <div className="rr-err-line">{it.kakaoError}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="rr-hint" style={{ padding: '4px 2px 2px' }}>
        &apos;확인 필요&apos; = 카톡이 갔는지 모르는 상태예요. 카톡방 &apos;! IT 입고&apos;를 보고, 안 왔으면 📋 글 복사로 직접 보낸 뒤 [확인함]을 눌러 주세요.
      </div>
    </details>
  );
}
