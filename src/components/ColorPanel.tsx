'use client';

import { useEffect, useState } from 'react';
import { usePaintStore } from '@/state/store';
import { hsvToHex, hexToHsv } from '@/util/color';
import { savePalette } from '@/storage/persistence';
import { PaletteGrid } from '@/components/color/PaletteGrid';
import { WheelPicker } from '@/components/color/WheelPicker';
import { CirclePicker } from '@/components/color/CirclePicker';
import { CurrentPicker } from '@/components/color/CurrentPicker';
import { RgbPicker } from '@/components/color/RgbPicker';
import { BlendPicker } from '@/components/color/BlendPicker';
import { tip, hint } from '@/components/tipAttrs';

const MAX_PALETTE_SIZE = 64;

type ColorTab = 'wheel' | 'circle' | 'current' | 'rgb' | 'blend';

const COLOR_TABS: Array<{ id: ColorTab; label: string; icon: React.ReactNode }> = [
  {
    id: 'wheel',
    label: 'カラーホイール',
    icon: (
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="8" cy="8" r="2" fill="currentColor" />
        <path d="M8 2v3M8 11v3M2 8h3M11 8h3" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    ),
  },
  {
    id: 'circle',
    label: 'カラーサークル',
    icon: (
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M9.6 4.6 12.2 9.4 5.8 9.4Z" fill="none" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    ),
  },
  {
    id: 'current',
    label: '四角形（SV＋色相バー）',
    icon: (
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <rect x="2.5" y="2" width="11" height="8" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <rect x="2.5" y="12" width="11" height="2.5" rx="1" fill="currentColor" />
      </svg>
    ),
  },
  {
    id: 'rgb',
    label: 'RGB スライダー',
    icon: (
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <g stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
          <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
        </g>
        <g fill="currentColor">
          <circle cx="5" cy="4" r="1.8" />
          <circle cx="10" cy="8" r="1.8" />
          <circle cx="7" cy="12" r="1.8" />
        </g>
      </svg>
    ),
  },
  {
    id: 'blend',
    label: '中間色・近似色',
    icon: (
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <circle cx="5" cy="8" r="4" fill="currentColor" opacity="0.55" />
        <circle cx="10" cy="8" r="4" fill="currentColor" opacity="0.55" />
      </svg>
    ),
  },
];

export function ColorPanel() {
  const color = usePaintStore((state) => state.color);
  const setColor = usePaintStore((state) => state.setColor);
  const tool = usePaintStore((state) => state.tool);
  const palette = usePaintStore((state) => state.palette);
  const setPalette = usePaintStore((state) => state.setPalette);
  const [hexInput, setHexInput] = useState(hsvToHex(color));
  const [activeTab, setActiveTab] = useState<ColorTab>('wheel');

  useEffect(() => {
    setHexInput(hsvToHex(color));
  }, [color]);

  const addCurrentColor = () => {
    const updated = [...palette, hsvToHex(color)];
    setPalette(updated);
    void savePalette(updated);
  };

  const removePaletteColor = (removeIndex: number) => {
    const updated = palette.filter((_, itemIndex) => itemIndex !== removeIndex);
    setPalette(updated);
    void savePalette(updated);
  };

  const reorderPalette = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) {
      return;
    }
    const updated = [...palette];
    const [moved] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, moved);
    setPalette(updated);
    void savePalette(updated);
  };

  const applyHex = (hex: string) => {
    const parsed = hexToHsv(hex);
    if (parsed) {
      setColor(parsed);
    }
  };

  return (
    <div className="panel">
      <div className="panel-body">
        <div className="color-tab-row">
          {COLOR_TABS.map((tabEntry) => (
            <button
              key={tabEntry.id}
              {...tip(tabEntry.label)}
              className={activeTab === tabEntry.id ? 'active' : ''}
              onClick={() => setActiveTab(tabEntry.id)}
            >
              {tabEntry.icon}
            </button>
          ))}
        </div>
        {activeTab === 'wheel' && <WheelPicker color={color} setColor={setColor} />}
        {activeTab === 'circle' && <CirclePicker color={color} setColor={setColor} />}
        {activeTab === 'current' && <CurrentPicker color={color} setColor={setColor} />}
        {activeTab === 'rgb' && <RgbPicker color={color} setColor={setColor} />}
        {activeTab === 'blend' && <BlendPicker color={color} setColor={setColor} />}
        <div className="color-row">
          <div
            className="color-swatch"
            style={{ background: hsvToHex(color) }}
            {...hint(`現在の描画色 ${hsvToHex(color)}`)}
          />
          <button
            className={`color-eyedropper ${tool === 'eyedropper' ? 'active' : ''}`}
            {...tip('スポイト（キャンバスの色を拾う）')}
            onClick={() => usePaintStore.getState().setTool('eyedropper')}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M19 5 a2.2 2.2 0 0 0 -3.1 0 L13.5 7.4 L16.6 10.5 L19 8.1 a2.2 2.2 0 0 0 0 -3.1 Z" />
              <path d="M14.5 8.5 L6 17 L5 20 L8 19 L15.5 11.5" />
            </svg>
          </button>
          <input
            type="text"
            {...hint('カラーコード（16 進数）')}
            value={hexInput}
            onChange={(event) => setHexInput(event.target.value)}
            onBlur={() => {
              const parsed = hexToHsv(hexInput);
              if (parsed) {
                setColor(parsed);
              } else {
                setHexInput(hsvToHex(color));
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.currentTarget.blur();
              }
            }}
          />
        </div>
        <PaletteGrid
          colors={palette}
          onSelect={applyHex}
          editable={{ onReorder: reorderPalette, onRemove: removePaletteColor }}
          onAdd={{ onClick: addCurrentColor, disabled: palette.length >= MAX_PALETTE_SIZE }}
        />
      </div>
    </div>
  );
}
