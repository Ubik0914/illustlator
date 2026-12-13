'use client';

import { tip } from '@/components/tipAttrs';

interface SliderRowProps {
  label: string;
  min: number;
  max: number;
  value: number;
  unit?: string;
  step?: number;
  style?: React.CSSProperties;
  onChange: (value: number) => void;
}

export function SliderRow({
  label,
  min,
  max,
  value,
  unit = '',
  step = 1,
  style,
  onChange,
}: SliderRowProps) {
  const clamp = (next: number) => Math.min(max, Math.max(min, next));

  return (
    <div className="prop-row" style={style}>
      <label>{label}</label>
      <button
        className="slider-step"
        {...tip('減らす')}
        disabled={value <= min}
        onClick={() => onChange(clamp(value - step))}
      >
        <svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true">
          <path d="M1 5h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none" />
        </svg>
      </button>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <button
        className="slider-step"
        {...tip('増やす')}
        disabled={value >= max}
        onClick={() => onChange(clamp(value + step))}
      >
        <svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true">
          <path
            d="M5 1v8M1 5h8"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
      </button>
      <span className="value">
        {value}
        {unit}
      </span>
    </div>
  );
}
