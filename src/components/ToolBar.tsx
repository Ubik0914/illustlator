'use client';

import { usePaintStore, type ToolId } from '@/state/store';
import { tip } from '@/components/tipAttrs';

const BRUSH_ICON = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M20 4 L9 15 L6.5 18.5 C5.5 20 3.5 20.5 3.5 20.5 C3.5 20.5 4 18.5 5.5 17.5 L9 15" />
    <path d="M15 9 L20 4" />
  </svg>
);

const ERASER_ICON = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M4 16 L12 8 L19 15 L14 20 L8 20 Z" />
    <path d="M4 20 L20 20" />
  </svg>
);

const TOOLS: Array<{ id: ToolId; label: string; icon: React.ReactNode }> = [
  {
    id: 'blur',
    label: '色混ぜ',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M12 3 C12 3 6 10 6 14.5 a6 6 0 0 0 12 0 C18 10 12 3 12 3 Z" />
        <path d="M9.5 14.5 a2.5 2.5 0 0 0 2.5 2.5" strokeWidth="1.5" />
      </svg>
    ),
  },
  {
    id: 'clone',
    label: 'コピースタンプ (Alt+クリックでコピー元)',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M9 4 h6 v4 a2 2 0 0 1 -1 1.7 L14 13 H10 L10 9.7 A2 2 0 0 1 9 8 Z" />
        <path d="M5 13 h14 v4 H5 Z" />
        <path d="M6 20 h12" />
      </svg>
    ),
  },
  {
    id: 'liquify',
    label: '液状化',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M3 8 C7 4 10 12 14 8 S20 5 21 7" strokeLinecap="round" />
        <path d="M3 16 C7 12 10 20 14 16 S20 13 21 15" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'select',
    label: '選択 (M)',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="3 2.5">
        <rect x="4" y="4" width="16" height="16" rx="1" />
      </svg>
    ),
  },
  {
    id: 'shape',
    label: '図形 (U)',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="3" width="11" height="11" rx="1" />
        <circle cx="16" cy="16" r="5" />
      </svg>
    ),
  },
  {
    id: 'gradient',
    label: 'グラデーション',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <defs>
          <linearGradient id="tool-gradient-icon" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="1" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect x="3.5" y="3.5" width="17" height="17" rx="1.5" fill="url(#tool-gradient-icon)" />
      </svg>
    ),
  },
  {
    id: 'text',
    label: 'テキスト',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M5 5h14" strokeLinecap="round" />
        <path d="M12 5v14" strokeLinecap="round" />
        <path d="M9 19h6" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'vector',
    label: '線修正（ベクターレイヤー）',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 19 C8 6 16 18 20 5" />
        <rect x="2.5" y="17.5" width="3" height="3" fill="currentColor" stroke="none" />
        <rect x="10.5" y="10.5" width="3" height="3" fill="currentColor" stroke="none" />
        <rect x="18.5" y="3.5" width="3" height="3" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    id: 'fill',
    label: '塗りつぶし (G)',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M10 3 L18 11 L11 18 a2 2 0 0 1 -2.8 0 L4 13.8 a2 2 0 0 1 0 -2.8 Z" />
        <path d="M4.5 12.5 L15.5 12.5" />
        <path d="M20.5 15.5 c0 1.5 -1 2.8 -1 2.8 s-1 -1.3 -1 -2.8 c0 -1 1 -2.2 1 -2.2 s1 1.2 1 2.2 Z" />
      </svg>
    ),
  },
  {
    id: 'eyedropper',
    label: 'スポイト (I / Alt+クリック)',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M19 5 a2.2 2.2 0 0 0 -3.1 0 L13.5 7.4 L16.6 10.5 L19 8.1 a2.2 2.2 0 0 0 0 -3.1 Z" />
        <path d="M14.5 8.5 L6 17 L5 20 L8 19 L15.5 11.5" />
      </svg>
    ),
  },
  {
    id: 'hand',
    label: '手のひら (Space)',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M7 11 V6 a1.5 1.5 0 0 1 3 0 V10 M10 10 V4.5 a1.5 1.5 0 0 1 3 0 V10 M13 10 V6 a1.5 1.5 0 0 1 3 0 V12 M16 12 l2-2 a1.4 1.4 0 0 1 2 2 l-4 6 a5 5 0 0 1 -4.5 3 H11 a5 5 0 0 1 -4-2 L5 16 a1.6 1.6 0 0 1 2.4-2 L7 11" />
      </svg>
    ),
  },
];

export function toolCursorIcon(tool: ToolId): React.ReactNode {
  if (tool === 'brush') {
    return BRUSH_ICON;
  }
  if (tool === 'eraser') {
    return ERASER_ICON;
  }
  return TOOLS.find((entry) => entry.id === tool)?.icon ?? null;
}

export function ToolBar() {
  const tool = usePaintStore((state) => state.tool);
  const setTool = usePaintStore((state) => state.setTool);

  const isPenActive = tool === 'brush' || tool === 'eraser';

  return (
    <div className="tool-bar">
      <button
        {...tip(
          tool === 'eraser'
            ? '消しゴム ／ タップでブラシに切替 (B)'
            : 'ブラシ ／ タップで消しゴムに切替 (E)',
          'right',
        )}
        className={isPenActive ? 'active' : ''}
        onClick={() => setTool(tool === 'brush' ? 'eraser' : 'brush')}
      >
        {tool === 'eraser' ? ERASER_ICON : BRUSH_ICON}
      </button>
      {TOOLS.map((entry) => (
        <button
          key={entry.id}
          {...tip(entry.label, 'right')}
          className={tool === entry.id ? 'active' : ''}
          onClick={() => setTool(entry.id)}
        >
          {entry.icon}
        </button>
      ))}
    </div>
  );
}
