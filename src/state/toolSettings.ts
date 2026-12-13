import type { ToolId } from '@/state/store';

/** 道具ごとに別々に覚えておく、太さ・不透明度・筆圧の効かせ方 */
export interface ToolSettings {
  size: number;
  opacity: number;
  pressureSize: boolean;
  pressureOpacity: boolean;
}

/**
 * 設定を持つ単位。道具の id に加えて、クイックマスクで塗る間のブラシ・消しゴムは
 * ふだんの塗りと別に持つ
 */
export type ToolSettingsKey = ToolId | 'quickMask';

export type ToolSettingsMap = Record<ToolSettingsKey, ToolSettings>;

export const TOOL_SETTINGS_KEYS: ToolSettingsKey[] = [
  'brush',
  'eraser',
  'blur',
  'clone',
  'liquify',
  'fill',
  'shape',
  'gradient',
  'text',
  'vector',
  'select',
  'eyedropper',
  'hand',
  'quickMask',
];

export const DEFAULT_TOOL_SETTINGS: ToolSettings = {
  size: 24,
  opacity: 1,
  pressureSize: true,
  pressureOpacity: false,
};

export const SIZE_MIN = 1;
export const SIZE_MAX = 500;
export const OPACITY_MIN = 0.01;
export const OPACITY_MAX = 1;

export function clampSize(value: number): number {
  return Math.min(SIZE_MAX, Math.max(SIZE_MIN, value));
}

export function clampOpacity(value: number): number {
  return Math.min(OPACITY_MAX, Math.max(OPACITY_MIN, value));
}

/** いま選んでいる道具の設定がどの単位に入っているかを返す */
export function toolSettingsKey(tool: ToolId, quickMask: boolean): ToolSettingsKey {
  if (quickMask && (tool === 'brush' || tool === 'eraser')) {
    return 'quickMask';
  }
  return tool;
}

/** すべての道具に同じ値を入れた一覧を作る。前の版の共通の値を引き継ぐときにも使う */
export function seedToolSettings(base: ToolSettings = DEFAULT_TOOL_SETTINGS): ToolSettingsMap {
  const map = {} as ToolSettingsMap;
  for (const key of TOOL_SETTINGS_KEYS) {
    map[key] = { ...base };
  }
  return map;
}

/** 1 つの道具の設定だけを書き換えた一覧を返す */
export function patchToolSettings(
  map: ToolSettingsMap,
  key: ToolSettingsKey,
  patch: Partial<ToolSettings>,
): ToolSettingsMap {
  return { ...map, [key]: { ...map[key], ...patch } };
}

function pickNumber(value: unknown, clamp: (value: number) => number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? clamp(value) : fallback;
}

function normalizeOne(raw: unknown, fallback: ToolSettings): ToolSettings {
  const record = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    size: pickNumber(record.size, clampSize, fallback.size),
    opacity: pickNumber(record.opacity, clampOpacity, fallback.opacity),
    pressureSize:
      typeof record.pressureSize === 'boolean' ? record.pressureSize : fallback.pressureSize,
    pressureOpacity:
      typeof record.pressureOpacity === 'boolean' ? record.pressureOpacity : fallback.pressureOpacity,
  };
}

/**
 * 保存されていた道具ごとの設定を読める形に直す。
 * 道具ごとの設定を持たない前の版の保存では、共通で使っていた値を全道具の初期値にする
 */
export function normalizeToolSettings(raw: unknown, legacy: ToolSettings): ToolSettingsMap {
  const stored = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const map = {} as ToolSettingsMap;
  for (const key of TOOL_SETTINGS_KEYS) {
    map[key] = normalizeOne(stored[key], legacy);
  }
  return map;
}
