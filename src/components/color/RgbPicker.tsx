'use client';

import { hsvToRgb, rgbToHsv } from '@/util/color';
import type { PickerProps } from './types';

// 赤・緑・青の値を数字で直接指定する方式
export function RgbPicker({ color, setColor }: PickerProps) {
  const [r, g, b] = hsvToRgb(color);

  const updateChannel = (index: 0 | 1 | 2, value: number) => {
    const clamped = Math.min(255, Math.max(0, Math.round(value)));
    const rgb: [number, number, number] = [r, g, b];
    rgb[index] = clamped;
    setColor(rgbToHsv(rgb[0], rgb[1], rgb[2]));
  };

  const channels: Array<{ key: 0 | 1 | 2; label: string; value: number }> = [
    { key: 0, label: 'R', value: r },
    { key: 1, label: 'G', value: g },
    { key: 2, label: 'B', value: b },
  ];

  return (
    <div className="rgb-picker">
      {channels.map((channel) => (
        <div className="prop-row" key={channel.key}>
          <label>{channel.label}</label>
          <input
            type="range"
            min={0}
            max={255}
            value={channel.value}
            onChange={(event) => updateChannel(channel.key, Number(event.target.value))}
          />
          <input
            type="number"
            className="rgb-number"
            min={0}
            max={255}
            value={channel.value}
            onChange={(event) => updateChannel(channel.key, Number(event.target.value))}
          />
        </div>
      ))}
    </div>
  );
}
