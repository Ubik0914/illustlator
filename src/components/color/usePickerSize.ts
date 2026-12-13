'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

interface SizeRange {
  min: number;
  max: number;
}

/**
 * カラーホイール・カラーサークルの一辺を、置かれている場所の幅から決める。
 *
 * カラーパネルは左右の境目をドラッグして広さを変えられるうえ、スマホ幅では
 * 引き出しの幅になる。一辺を固定にすると、狭いときははみ出して丸が切れ、
 * 広いときは横に余白ばかりが残ってしまう。
 *
 * 返すのは CSS 画素での一辺。描画もこの大きさで行うので、拡大による
 * ぼやけは出ない。上限を設けているのは、1 画素ずつ色を計算しているため、
 * 大きくしすぎると色を動かすたびの計算が重くなるため
 */
export function usePickerSize(ref: RefObject<HTMLElement | null>, { min, max }: SizeRange): number {
  const [size, setSize] = useState(min);
  // 監視の張り直しで大きさが跳ねないよう、範囲は初回の値に固定する
  const rangeRef = useRef({ min, max });

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') {
      return;
    }
    const range = rangeRef.current;
    const apply = (width: number) => {
      setSize(Math.round(Math.min(range.max, Math.max(range.min, width))));
    };
    apply(element.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      apply(entries[0].contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  return size;
}
