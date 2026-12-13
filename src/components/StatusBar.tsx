'use client';

import { usePaintStore } from '@/state/store';
import { hint } from '@/components/tipAttrs';

export function StatusBar() {
  const docWidth = usePaintStore((state) => state.docWidth);
  const docHeight = usePaintStore((state) => state.docHeight);
  const scale = usePaintStore((state) => state.view.scale);
  const savedAt = usePaintStore((state) => state.savedAt);

  return (
    <div className="status-bar">
      <span {...hint('表示倍率')}>{Math.round(scale * 100)}%</span>
      <span {...hint('キャンバスサイズ')}>
        {docWidth} × {docHeight} px
      </span>
      <span {...hint('自動保存の状況')}>
        {savedAt ? `自動保存 ${new Date(savedAt).toLocaleTimeString('ja-JP')}` : '未保存'}
      </span>
      <span style={{ marginLeft: 'auto' }}>
        ホイール: ズーム ／ Space ドラッグ: 移動 ／ Ctrl+Z: 元に戻す
      </span>
    </div>
  );
}
