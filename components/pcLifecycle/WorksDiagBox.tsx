'use client';

import { useState, useTransition } from 'react';
import { diagPcLifecycleWorks } from '@/app/pc-lifecycle/actions';
import type { WorksDiagReport } from '@/lib/pcLifecycle/types';

const ERROR_TEXT: Record<string, string> = {
  works_config: '임대리스트(works) 접속 설정이 없어요.',
  works_query: '임대리스트를 읽는 조건이 맞지 않아요.',
  works_timeout: '임대리스트를 읽는 데 너무 오래 걸렸어요 — 잠시 뒤 다시 눌러 주세요.',
  works_http: '임대리스트를 못 읽었어요 — 잠시 뒤 다시 눌러 주세요.',
  works_shape: '임대리스트 응답 모양이 이상해요.',
};

/** 복사할 글 — 칸 이름·날짜꼴 줄 수만(값 없음) */
function diagText(r: WorksDiagReport): string {
  const L: string[] = [];
  L.push(`[임대리스트 칸 점검] ${r.readAt} · ${r.ms}ms · 읽어 본 줄 ${r.sampled}(노트북·데스크탑, 최근 것부터)`);
  L.push(`정해 둔 납품/교체일 칸: ${r.configured ?? '아직 없음'}${r.configured ? (r.configuredFound ? ' (있음)' : ' (works 에 없음)') : ''}`);
  const dates = r.columns.filter((c) => c.dateRows > 0);
  L.push(`날짜꼴 칸: ${dates.length ? dates.map((c) => `${c.name} ${c.dateRows}/${r.sampled}${c.forbidden ? '(쓰지 않음)' : ''}`).join(' · ') : '없음'}`);
  L.push(`모든 칸(채운 줄): ${r.columns.map((c) => `${c.name} ${c.filledRows}`).join(' · ')}`);
  if (r.error) L.push(`실패: ${r.error}`);
  return L.join('\n');
}

/**
 * `🔍 임대리스트 칸 점검`(접힌 상자) — 누를 때만 서버 액션 1번. works 노트북·데스크탑 줄 몇 개의 **칸 이름과 날짜꼴 줄 수만** 보여 줌(값 없음, 쓰기 0).
 * 납품/교체일 칸 이름을 찾으면 개발 담당이 lib/pcLifecycle/config.ts WORKS_DELIVERY_COLUMN 한 줄을 채움(계약일·첫계약일·입력일은 쓰지 않음).
 */
export default function WorksDiagBox({ configured }: { configured: string | null }) {
  const [pending, startTransition] = useTransition();
  const [report, setReport] = useState<WorksDiagReport | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);

  function run() {
    setError('');
    setCopied(null);
    startTransition(async () => {
      try {
        const res = await diagPcLifecycleWorks();
        if (res.ok) setReport(res.report);
        else setError(res.error);
      } catch {
        setError('점검을 하지 못했어요 — 화면을 새로 고친 뒤 다시 눌러 주세요.');
      }
    });
  }

  async function copy() {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(diagText(report));
      setCopied('ok');
    } catch {
      setCopied('fail');
    }
  }

  const dates = report ? report.columns.filter((c) => c.dateRows > 0) : [];
  return (
    <details className="panel pcl-panel pcl-diag">
      <summary>
        <span className="pcl-sum-title">🔍 임대리스트 칸 점검</span>
        <span className="pcl-sub"> · 납품/교체일 칸 {configured ? `= ${configured}` : '아직 안 정함'}</span>
      </summary>
      <p className="pcl-note">
        임대리스트(works)에서 노트북·데스크탑 줄 몇 개를 읽어 <b>칸 이름과 날짜꼴인지만</b> 보여 줘요(값·자산번호·거래처는 안 보여요, 아무것도 안 바꿔요). 기기가 그 임대에 들어간
        날(납품/교체일) 칸을 찾아 개발 담당에게 알려 주세요. 계약일·첫계약일·입력일은 시작일로 쓰지 않아요.
      </p>
      <div className="pcl-diag-actions">
        <button type="button" className="btn btn-ghost" disabled={pending} onClick={run}>
          {pending ? '읽는 중…' : report ? '🔍 다시 점검' : '🔍 점검하기'}
        </button>
        {report ? (
          <button type="button" className="btn btn-ghost" onClick={() => void copy()}>
            📋 결과 복사
          </button>
        ) : null}
        {copied === 'ok' ? <span className="pcl-sub">복사했어요</span> : copied === 'fail' ? <span className="pcl-sub">복사하지 못했어요 — 아래 글을 직접 선택해 복사해 주세요</span> : null}
      </div>
      {error ? <div className="ct-band warn">{error}</div> : null}
      {report ? (
        <div className="pcl-diag-result">
          {report.error ? <div className="ct-band warn">{ERROR_TEXT[report.error] ?? '점검을 하지 못했어요.'}</div> : null}
          {!report.error ? (
            <>
              <p className="pcl-note">
                날짜꼴 칸({dates.length}):{' '}
                {dates.length === 0
                  ? '없어요'
                  : dates.map((c) => (
                      <span key={c.name} className={`pcl-colname${c.forbidden ? ' forbidden' : ''}`} title={c.forbidden ? '시작일로 쓰지 않는 칸' : undefined}>
                        {c.name} {c.dateRows}/{report.sampled}
                        {c.forbidden ? ' · 쓰지 않음' : ''}
                      </span>
                    ))}
              </p>
              <pre className="pcl-diag-pre">{diagText(report)}</pre>
            </>
          ) : null}
        </div>
      ) : null}
    </details>
  );
}
