'use client';

import { useState } from 'react';
import type { GapDiagCount, GapDiagFill, GapDiagReport } from '@/lib/externalAs/gap';

const pct = (f: GapDiagFill) => (f.total > 0 ? `${f.filled}/${f.total} (${Math.round((f.filled / f.total) * 100)}%)` : '0/0');
const counts = (list: GapDiagCount[]) => (list.length ? list.map((c) => `${c.label} ${c.count}`).join(' · ') : '없음');

/** 복사할 글 — 숫자·칸 있음 여부·분류 글만(거래처명·주소는 원래 report 에 없음) */
export function gapDiagText(r: GapDiagReport): string {
  const L: string[] = [];
  L.push(`[임대리스트 칸 점검] ${r.readAt} · ${r.ms}ms · 접속 설정 ${r.configured ? '있음' : '없음'}`);
  L.push(`칸: ${r.columns.map((c) => `${c.name} ${c.ok === null ? '확인 못 함' : c.ok ? '있음' : '없음'}`).join(' · ')}`);
  if (r.active) {
    L.push(`임대 중 ${r.active.rows}줄 · 패턴 밖인데 IT 품목 ${r.active.missedByPattern}줄`);
    L.push(`품목 글자: ${r.active.items.map((i) => `${i.label} ${i.count}${i.pattern ? '(패턴)' : ''}${i.category ? `→${i.category}` : ''}`).join(' · ')}`);
    if (r.active.itFlag) L.push(`IT여부 글자: ${counts(r.active.itFlag)} · 패턴 밖 ${r.active.itFlagNotPattern ?? '-'}줄`);
  }
  if (r.it) {
    const t = r.it;
    L.push(`IT 읽은 줄 ${t.rows} (데스크탑 ${t.desktop} · 노트북 ${t.laptop} · 모니터 ${t.monitor} · 그 밖 ${t.other}) · 거래처 ${t.customers}곳`);
    L.push(`시/도 글자: ${counts(t.provinceRaw)}`);
    L.push(`정리 뒤 시·도: ${counts(t.provinceNorm)} · 주소로 채움 ${t.provinceFromAddress}`);
    L.push(`채움: 시/도 ${pct(t.province)} · 시군구 ${pct(t.cityDistrict)} · 주소 ${pct(t.addressRaw)} · 배송주소 ${pct(t.deliveryAddress)} · 위탁/유지보수 ${pct(t.maintenance)} · 담당지역 ${pct(t.manager)} · 거래처코드 ${pct(t.ecountCode)}`);
  }
  if (r.errors.length) L.push(`실패: ${r.errors.map((e) => `${e.step}:${e.code}`).join(' · ')}`);
  return L.join('\n');
}

/** [임대리스트 칸 점검] 결과 — 펼침 상자. 숫자·칸 있음 여부만, [📋 결과 복사] 하나 */
export default function GapDiagBox({ report, onClose }: { report: GapDiagReport; onClose: () => void }) {
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  const text = gapDiagText(report);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('ok');
    } catch {
      setCopied('fail');
    }
  }
  return (
    <div className="panel xg-diag" style={{ padding: 14, marginBottom: 12, fontSize: 13, lineHeight: 1.7 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong>🔎 임대리스트 칸 점검 (숫자만 — 거래처 이름·주소는 없어요)</strong>
        <button type="button" className="btn btn-ghost" onClick={() => void copy()}>
          📋 결과 복사
        </button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          닫기
        </button>
        {copied === 'ok' ? <span>복사했어요</span> : copied === 'fail' ? <span>복사하지 못했어요 — 아래 글을 직접 선택해 복사해 주세요</span> : null}
      </div>
      <pre className="xg-diag-pre" style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontFamily: 'inherit', userSelect: 'text' }}>
        {text}
      </pre>
    </div>
  );
}
