'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TIP_ATTR, TIP_SIDE_ATTR, placeHoverTip, type TipSide } from '@/components/tipAttrs';

// 最初は少し待ってから出す。出ている間は隣の項目へ待たずに移る（よくある説明表示の動き）
const SHOW_DELAY_MS = 260;
// 隣のボタンへ移る一瞬だけカーソルがどこにも乗らない。この時間内なら「まだ出ている」とみなす
const HIDE_GRACE_MS = 300;

interface TipState {
  text: string;
  side: TipSide;
  anchor: { left: number; top: number; width: number; height: number };
}

// data-tip が付いた要素にカーソルが乗ったのを画面全体で見張り、機能名の吹き出しを出す。
// パネルの端で切れてしまわないよう、画面を基準にした位置でいちばん手前に描く
export function HoverTipLayer() {
  const [state, setState] = useState<TipState | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<HTMLElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visibleRef = useRef(false);
  const hiddenAtRef = useRef(0);
  const pressedRef = useRef(false);
  // クリックした直後の要素は、一度カーソルが離れるまで吹き出しを出し直さない
  const suppressedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const cancelTimer = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const hide = () => {
      cancelTimer();
      if (visibleRef.current) {
        hiddenAtRef.current = Date.now();
      }
      targetRef.current = null;
      visibleRef.current = false;
      setState(null);
      setPosition(null);
    };

    const show = (element: HTMLElement) => {
      const text = element.getAttribute(TIP_ATTR);
      if (!text || !element.isConnected) {
        hide();
        return;
      }
      const rect = element.getBoundingClientRect();
      visibleRef.current = true;
      hiddenAtRef.current = 0;
      setPosition(null);
      setState({
        text,
        side: element.getAttribute(TIP_SIDE_ATTR) === 'right' ? 'right' : 'bottom',
        anchor: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      });
    };

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        // 指で触れたときは出さない（指に隠れて読めないため）
        hide();
        return;
      }
      const target = event.target as Element | null;
      const element = (target?.closest?.(`[${TIP_ATTR}]`) ?? null) as HTMLElement | null;
      if (element !== suppressedRef.current) {
        suppressedRef.current = null;
      }
      if (!element || element === suppressedRef.current || pressedRef.current) {
        if (targetRef.current) {
          hide();
        }
        return;
      }
      if (element === targetRef.current) {
        return;
      }
      cancelTimer();
      targetRef.current = element;
      if (visibleRef.current || Date.now() - hiddenAtRef.current < HIDE_GRACE_MS) {
        show(element);
        return;
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        if (targetRef.current === element) {
          show(element);
        }
      }, SHOW_DELAY_MS);
    };

    const onPointerOut = (event: PointerEvent) => {
      const related = event.relatedTarget as Node | null;
      if (related && targetRef.current?.contains(related)) {
        return;
      }
      hide();
    };

    const onPointerDown = (event: PointerEvent) => {
      pressedRef.current = true;
      const target = event.target as Element | null;
      suppressedRef.current = (target?.closest?.(`[${TIP_ATTR}]`) ?? null) as HTMLElement | null;
      hide();
    };

    const onPointerUp = () => {
      pressedRef.current = false;
    };

    document.addEventListener('pointerover', onPointerOver);
    document.addEventListener('pointerout', onPointerOut);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('pointercancel', onPointerUp, true);
    document.addEventListener('keydown', hide, true);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('blur', hide);
    window.addEventListener('resize', hide);

    return () => {
      cancelTimer();
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('pointerout', onPointerOut);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      document.removeEventListener('pointercancel', onPointerUp, true);
      document.removeEventListener('keydown', hide, true);
      document.removeEventListener('scroll', hide, true);
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('blur', hide);
      window.removeEventListener('resize', hide);
    };
  }, []);

  useLayoutEffect(() => {
    const element = tipRef.current;
    if (!state || !element) {
      return;
    }
    // 実際に描いた吹き出しの大きさを測り、目印の要素の位置に合わせて置く
    const rect = element.getBoundingClientRect();
    const target = targetRef.current;
    const anchor = target?.isConnected ? target.getBoundingClientRect() : state.anchor;
    setPosition(
      placeHoverTip(
        anchor,
        { width: rect.width, height: rect.height },
        { width: window.innerWidth, height: window.innerHeight },
        state.side,
      ),
    );
  }, [state]);

  if (!state) {
    return null;
  }

  return createPortal(
    <div
      ref={tipRef}
      className="hover-tip"
      aria-hidden="true"
      style={{
        left: position?.left ?? 0,
        top: position?.top ?? 0,
        visibility: position ? 'visible' : 'hidden',
      }}
    >
      {state.text}
    </div>,
    document.body,
  );
}
