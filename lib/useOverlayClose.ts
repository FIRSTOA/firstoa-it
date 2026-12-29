'use client';

import { useRef } from 'react';
import type { MouseEvent } from 'react';

/**
 * 팝업(모달) 바깥을 눌러 닫을 때 쓰는 훅 — overlay div 에 그대로 펼쳐 붙인다.
 *
 *   const overlay = useOverlayClose(() => { if (!pending && !dirty) onClose(); });
 *   <div className="modal-overlay open" {...overlay}> … </div>
 *
 * ★ overlay 에 `onClick` 만 달면 안 되는 까닭(2026-12-29 운영 신고 "복사 붙여넣기 하려고 하면 팝업이 닫혀"):
 *   모달 안 입력칸에서 글자를 마우스로 **끌어 선택**하다가 손을 모달 **밖**에서 떼면,
 *   브라우저가 mousedown 타깃과 mouseup 타깃의 '가장 가까운 공통 조상'에서 click 을 낸다
 *   = 그 조상이 바로 overlay → `e.target === e.currentTarget` 이 참이 되어 창이 닫히고 적던 값이 사라진다.
 *   입고 등록 창은 1920 폭에서 입력칸 끝이 모달 끝에서 20px 남짓이라 아주 쉽게 걸린다.
 *   그래서 **mousedown 도 overlay 에서 시작했을 때만** 닫는다.
 *
 * ★ "모달 안인가"를 `ref.contains(e.target)` 으로 재지 말 것 —
 *   createPortal 로 overlay 밖에 그려지는 자식(겹친 창·드롭다운)이 '밖'으로 잡힌다.
 *   양쪽 다 `e.target === e.currentTarget` 으로만 본다.
 *
 * ★ 닫기는 **click 시점 그대로** 둔다(mousedown 에서 닫지 않음) —
 *   mousedown 에서 닫으면 입력칸 `blur` 가 안 돌아 값 정리(금액 콤마 등)가 빠진다.
 *
 * ★ 다른 창(엑셀·카톡)에 갔다가 **브라우저 창을 다시 누르는 클릭**이 어두운 영역에 떨어지는 경우는
 *   mousedown·click 이 둘 다 overlay 라 이 훅으로 못 막는다 → 부르는 쪽에서 `dirty`(적던 값이 있음)를
 *   같이 보라. 선례: `components/aiSubscription/ReceiptEditDialog.tsx` 의 `!busy && !dirty`.
 */
export function useOverlayClose(onClose: () => void) {
  const downOnOverlay = useRef(false);

  return {
    onMouseDown: (e: MouseEvent) => {
      // 왼쪽 단추만 — 오른쪽 클릭(컨텍스트 메뉴)이 깃발을 더럽히지 않게
      downOnOverlay.current = e.button === 0 && e.target === e.currentTarget;
    },
    onClick: (e: MouseEvent) => {
      const startedOnOverlay = downOnOverlay.current;
      downOnOverlay.current = false; // 묵은 참이 다음 클릭에 남지 않게 반드시 리셋
      if (startedOnOverlay && e.target === e.currentTarget) onClose();
    },
  };
}
