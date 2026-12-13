'use client';

import { useState } from 'react';
import { hsvToHex, hexToHsv, interpolateColors, approximateColors } from '@/util/color';
import { InfoTip } from '@/components/InfoTip';
import { tip } from '@/components/tipAttrs';
import { PaletteGrid } from './PaletteGrid';
import type { PickerProps } from './types';

const BLEND_GRID_SIZE = 8;
const APPROX_COUNT = 7;

type BlendMode = 'mix' | 'approx';

// 2 つのタブを切り替えて色を選ぶ。
// 「中間色」は指定した色と色の間をつないだ色並び、
// 「近似色」は今の色から色あい・鮮やかさ・明るさを少しずつずらした色並び
export function BlendPicker({ color, setColor }: PickerProps) {
  const [mode, setMode] = useState<BlendMode>('mix');
  const [stops, setStops] = useState<string[]>([hsvToHex(color), '#ffffff']);

  const mixColors = interpolateColors(stops, BLEND_GRID_SIZE);
  const hueRow = approximateColors(color, 'h', APPROX_COUNT, 30);
  const satRow = approximateColors(color, 's', APPROX_COUNT, 40);
  const valRow = approximateColors(color, 'v', APPROX_COUNT, 40);

  const selectHex = (hex: string) => {
    const parsed = hexToHsv(hex);
    if (parsed) {
      setColor(parsed);
    }
  };

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <div className="shape-kind-row" style={{ flex: 1, gridTemplateColumns: 'repeat(2, 1fr)' }}>
          <button className={mode === 'mix' ? 'active' : ''} onClick={() => setMode('mix')}>
            中間色
          </button>
          <button className={mode === 'approx' ? 'active' : ''} onClick={() => setMode('approx')}>
            近似色
          </button>
        </div>
        <InfoTip>
          {mode === 'mix'
            ? '2〜4色を指定すると、その間を補間したグリッドを表示します。'
            : '現在の描画色から色相・彩度・明度をそれぞれ微変化させた候補です。'}
        </InfoTip>
      </div>
      {mode === 'mix' ? (
        <>
          <div className="blend-stops-row">
            {stops.map((stop, index) => (
              <div key={index} className="blend-stop">
                <input
                  type="color"
                  value={stop}
                  onChange={(event) => {
                    const next = [...stops];
                    next[index] = event.target.value;
                    setStops(next);
                  }}
                />
                {stops.length > 2 && (
                  <button
                    className="blend-stop-remove"
                    {...tip('この色を削除')}
                    onClick={() => setStops(stops.filter((_, i) => i !== index))}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            {stops.length < 4 && (
              <button
                className="blend-stop-add"
                {...tip('色を追加（現在色）')}
                onClick={() => setStops([...stops, hsvToHex(color)])}
              >
                ＋
              </button>
            )}
          </div>
          <PaletteGrid colors={mixColors} onSelect={selectHex} />
        </>
      ) : (
        <>
          {[
            { label: '色相', values: hueRow },
            { label: '彩度', values: satRow },
            { label: '明度', values: valRow },
          ].map((row) => (
            <div key={row.label}>
              <div className="palette-row-label">{row.label}</div>
              <PaletteGrid
                colors={row.values.map((hsv) => hsvToHex(hsv))}
                onSelect={selectHex}
              />
            </div>
          ))}
        </>
      )}
    </>
  );
}
