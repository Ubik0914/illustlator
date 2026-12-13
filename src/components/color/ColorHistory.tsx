'use client';

import { usePaintStore } from '@/state/store';
import { PaletteGrid } from '@/components/color/PaletteGrid';

/**
 * 直前に使った色の並び。新しいものが先に来る。
 *
 * 並べ替えや削除はできない。使った順そのものが手がかりなので、
 * 並べ替えるとたどれなくなるため
 */
export function ColorHistory({ onSelect }: { onSelect: (hex: string) => void }) {
  const colorHistory = usePaintStore((state) => state.colorHistory);

  if (colorHistory.length === 0) {
    // 空の枠だけが出ていると、壊れているのか使っていないだけなのか分からない
    return <div className="panel-empty">描いた色がここに並びます</div>;
  }

  return (
    <PaletteGrid
      colors={colorHistory}
      onSelect={onSelect}
      titleFor={(hex) => `${hex}（最近使った色）`}
    />
  );
}
