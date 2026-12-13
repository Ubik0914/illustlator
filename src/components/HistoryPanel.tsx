'use client';

import { usePaintStore } from '@/state/store';
import { ColorHistory } from '@/components/color/ColorHistory';
import { hexToHsv } from '@/util/color';
import { saveColorHistory } from '@/storage/persistence';
import { tip } from '@/components/tipAttrs';

/**
 * 色履歴のパネル。
 *
 * カラーパネルの中に入れていた頃は、縦に伸びるとカラーパネルを押し出すので
 * 数を絞って出していた。独立したパネルにしたので、覚えている色をすべて出せる
 */
export function HistoryPanel() {
  const colorHistory = usePaintStore((state) => state.colorHistory);

  const applyHex = (hex: string) => {
    const parsed = hexToHsv(hex);
    if (parsed) {
      usePaintStore.getState().setColor(parsed);
    }
  };

  const clear = () => {
    usePaintStore.getState().setColorHistory([]);
    void saveColorHistory([]);
  };

  return (
    <div className="panel">
      <div className="panel-body">
        <div className="history-tools">
          <span className="history-count">{colorHistory.length} 色</span>
          <button
            onClick={clear}
            disabled={colorHistory.length === 0}
            {...tip('履歴を消去')}
          >
            消去
          </button>
        </div>
        <ColorHistory onSelect={applyHex} />
      </div>
    </div>
  );
}
