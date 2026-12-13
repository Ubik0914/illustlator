'use client';

import { useState } from 'react';
import { tip } from '@/components/tipAttrs';

interface EditableOptions {
  onReorder: (fromIndex: number, toIndex: number) => void;
  onRemove: (index: number) => void;
}

interface AddOptions {
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}

interface PaletteGridProps {
  colors: string[];
  onSelect: (hex: string) => void;
  titleFor?: (hex: string) => string;
  editable?: EditableOptions;
  onAdd?: AddOptions;
}

// パレット・履歴・中間色など、色の見本を格子状に並べて表示する共通部品。
// editable を渡すとドラッグでの並べ替えと右クリック削除ができ、
// onAdd を渡すと末尾に追加ボタンが出る
export function PaletteGrid({ colors, onSelect, titleFor, editable, onAdd }: PaletteGridProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  return (
    <div className="palette-grid">
      {colors.map((hex, index) => (
        <button
          key={`${hex}-${index}`}
          className="palette-swatch"
          style={{ background: hex }}
          {...tip(
            titleFor ? titleFor(hex) : editable ? `${hex}（右クリックで削除・ドラッグで並べ替え）` : hex,
          )}
          draggable={!!editable}
          onClick={() => onSelect(hex)}
          onContextMenu={
            editable
              ? (event) => {
                  event.preventDefault();
                  editable.onRemove(index);
                }
              : undefined
          }
          onDragStart={
            editable
              ? (event) => {
                  setDragIndex(index);
                  event.dataTransfer.effectAllowed = 'move';
                }
              : undefined
          }
          onDragOver={
            editable
              ? (event) => {
                  if (dragIndex !== null && dragIndex !== index) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                  }
                }
              : undefined
          }
          onDrop={
            editable
              ? (event) => {
                  event.preventDefault();
                  if (dragIndex !== null) {
                    editable.onReorder(dragIndex, index);
                  }
                  setDragIndex(null);
                }
              : undefined
          }
          onDragEnd={editable ? () => setDragIndex(null) : undefined}
        />
      ))}
      {onAdd && (
        <button
          className="palette-add"
          {...tip(onAdd.title ?? '現在の色を登録')}
          disabled={onAdd.disabled}
          onClick={onAdd.onClick}
        >
          <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
            <path
              d="M6 1v10M1 6h10"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              fill="none"
            />
          </svg>
        </button>
      )}
    </div>
  );
}
