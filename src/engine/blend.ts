import type { BlendMode as PsdBlendMode } from 'ag-psd';

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'add'
  | 'lighten'
  | 'darken';

export const BLEND_MODES: Array<{ mode: BlendMode; label: string }> = [
  { mode: 'normal', label: '通常' },
  { mode: 'multiply', label: '乗算' },
  { mode: 'screen', label: 'スクリーン' },
  { mode: 'overlay', label: 'オーバーレイ' },
  { mode: 'add', label: '加算（発光）' },
  { mode: 'lighten', label: '比較（明）' },
  { mode: 'darken', label: '比較（暗）' },
];

const CANVAS_OPERATION: Record<BlendMode, GlobalCompositeOperation> = {
  normal: 'source-over',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  add: 'lighter',
  lighten: 'lighten',
  darken: 'darken',
};

const TO_PSD: Record<BlendMode, PsdBlendMode> = {
  normal: 'normal',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  add: 'linear dodge',
  lighten: 'lighten',
  darken: 'darken',
};

const FROM_PSD: Partial<Record<PsdBlendMode, BlendMode>> = {
  normal: 'normal',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  'linear dodge': 'add',
  lighten: 'lighten',
  darken: 'darken',
};

export function canvasOperationOf(mode: BlendMode | undefined): GlobalCompositeOperation {
  return CANVAS_OPERATION[mode ?? 'normal'] ?? 'source-over';
}

export function toPsdBlendMode(mode: BlendMode | undefined): PsdBlendMode {
  return TO_PSD[mode ?? 'normal'] ?? 'normal';
}

export function fromPsdBlendMode(mode: PsdBlendMode | undefined): BlendMode {
  return FROM_PSD[mode ?? 'normal'] ?? 'normal';
}

export function isBlendMode(value: unknown): value is BlendMode {
  return typeof value === 'string' && value in CANVAS_OPERATION;
}
