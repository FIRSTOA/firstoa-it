'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { fitVars, planPrintFit, type OpsPrintFit as Fit } from '@/lib/opsReport/printFit';

type Note = { kind: 'over'; mm: number; long: string[] } | { kind: 'narrow' };
/** 핸드폰 화면 규칙(opsReport.css @media (max-width:640px))이 걸린 폭 — 그 모양으로 재면 인쇄(PC 모양)와 달라서 맞춤을 안 함 */
const NARROW = '(max-width: 640px)';

/**
 * IT 운영 보고서 인쇄 페이지의 종이 묶음 — 본문(머리 ~ 회사 띠)을 A4 세로 한 장에 맞춤(2026-12-22, 계산은 lib/opsReport/printFit.ts).
 * 인쇄 직전(beforeprint — [인쇄 · PDF 저장] 단추·Ctrl+P 모두)에 본문을 재서 간격·배율을 붙이고(.opr-pr · 간격 변수 --g 등 · --opr-w · --opr-z · 한 장이면 data-one),
 * 인쇄 창을 닫으면(afterprint) 뗌 → 평소 화면 모양은 그대로. 부록(가로 종이)은 손대지 않음.
 * 열 때 한 번 재 보고, 최소 배율에서도 한 장을 넘으면(그때는 예전 크기로 두 장) 화면에만 원인을 알림(인쇄물엔 안 나옴). 쓰기·서버 호출 없음.
 * 핸드폰처럼 좁은 화면(≤640px)은 종이가 핸드폰 모양으로 그려져 잴 수 없음 → 맞춤 없이 예전처럼 인쇄하고 PC 인쇄를 안내.
 */
export default function OpsPrintFit({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState<Note | null>(null);

  useEffect(() => {
    const wrap = ref.current;
    if (!wrap) return;
    const set = (tier: number, width: number) => {
      wrap.dataset.fit = String(tier);
      for (const [k, v] of Object.entries(fitVars(tier))) wrap.style.setProperty(k, v);
      wrap.style.setProperty('--opr-w', `${width}px`);
    };
    /** .opr-pr 가 붙은 채로 재고 결과를 붙임. 본문이 없으면 null(그대로 인쇄) */
    const fit = (): { plan: Fit; long: string[] } | null => {
      const paper = wrap.querySelector<HTMLElement>(':scope > .opr-paper:not(.opr-paper-wide)');
      const banner = paper?.querySelector<HTMLElement>(':scope > .opr-body > .opr-banner');
      if (!paper || !banner) return null;
      const plan = planPrintFit((tier, width) => {
        set(tier, width);
        return banner.getBoundingClientRect().bottom - paper.getBoundingClientRect().top;
      });
      set(plan.tier, plan.width);
      wrap.style.setProperty('--opr-z', String(plan.z));
      // 한 장에 들어가면 여백 0 장 + 종이가 스스로 10mm(opsReport.css data-one) — 예전 부록이 회사 띠 뒤에 붙은 보고서는 다음 장에 여백이 있어야 해서 뺌
      if (!plan.over && !paper.querySelector(':scope > .opr-body > .opr-banner ~ *')) wrap.dataset.one = '1';
      else delete wrap.dataset.one;
      if (!plan.over) return { plan, long: [] };
      // 넘칠 때만 — 담당자 글·제안이 기본 높이(0단계 최소 높이)보다 길어진 곳, 많이 길어진 순(넘칠 땐 0단계로 되돌린 뒤라 0단계 기준)
      const h = (el: Element | null | undefined): number => (el ? el.getBoundingClientRect().height : 0);
      const more = (sel: string, min: number): number => Math.max(0, ...[...paper.querySelectorAll(sel)].map((el) => h(el) - min));
      const rows = [...paper.querySelectorAll('.opr-st-table tbody tr')].reduce((n, tr) => n + Math.max(0, h(tr) - 48), 0);
      const parts: [string, number][] = [
        [`고객 맞춤 IT 개선 제안 ${paper.querySelectorAll('.opr-prop li').length}개`, h(paper.querySelector('.opr-prop')?.closest('.opr-box'))],
        ['관리 필요사항·다음 달 조치 계획', more('.opr-pair .opr-items', 61)],
        ['이번 달 운영 결론', more('.opr-concl', 106)],
        ['7대 IT 관리영역의 확인 내용·다음 조치', rows],
        ['관리 자산 변동 메모', h(paper.querySelector('.opr-box-note'))],
      ];
      const long = parts
        .filter((x) => x[1] > 8)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([name]) => name);
      return { plan, long: long.length ? long : ['본문 전체'] };
    };
    const before = () => {
      if (window.matchMedia(NARROW).matches) return;
      wrap.classList.add('opr-pr');
      fit();
    };
    const after = () => wrap.classList.remove('opr-pr');

    let cancelled = false;
    void (async () => {
      try {
        await document.fonts?.ready;
      } catch {
        /* 글꼴 대기를 못 해도 그대로 */
      }
      if (cancelled) return;
      if (window.matchMedia(NARROW).matches) {
        setNote({ kind: 'narrow' });
        return;
      }
      // 한 번 재 봄 — 같은 순간에 붙였다 떼므로 화면엔 안 보임(인쇄 중이면 그대로 둠)
      const printing = wrap.classList.contains('opr-pr');
      wrap.classList.add('opr-pr');
      const r = fit();
      if (!printing) wrap.classList.remove('opr-pr');
      setNote(r && r.plan.over > 0 ? { kind: 'over', mm: r.plan.over, long: r.long } : null);
    })();
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      cancelled = true;
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      wrap.classList.remove('opr-pr');
    };
  }, []);

  return (
    <>
      {note?.kind === 'over' ? (
        <p className="opr-print-hint opr-print-over" role="status">
          본문이 A4 한 장에 들어가지 않습니다 — 간격을 좁히고 글자를 최소 크기까지 줄여도 약 {note.mm}mm 넘쳐서, 글자를 줄이지 않고 두 장에 나눠 인쇄됩니다(잘리지 않음). 내용이 긴 곳:{' '}
          {note.long.join(', ')}. 이 내용을 줄이면 한 장에 맞춰집니다.
        </p>
      ) : note?.kind === 'narrow' ? (
        <p className="opr-print-hint opr-print-over" role="status">
          좁은 화면에서는 본문을 A4 한 장에 맞추지 않고 예전처럼 나눠 인쇄돼요. 한 장으로 받으려면 PC 의 Chrome 에서 인쇄해 주세요.
        </p>
      ) : null}
      <div ref={ref} className="opr-paper-wrap">
        {children}
      </div>
    </>
  );
}
