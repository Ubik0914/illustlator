export type KeyAction =
  | 'brush'
  | 'eraser'
  | 'fill'
  | 'shape'
  | 'eyedropper'
  | 'select'
  | 'hand'
  | 'sizeDown'
  | 'sizeUp';

export type Keymap = Record<KeyAction, string>;

export const DEFAULT_KEYMAP: Keymap = {
  brush: 'b',
  eraser: 'e',
  fill: 'g',
  shape: 'u',
  eyedropper: 'i',
  select: 'm',
  hand: 'h',
  sizeDown: '[',
  sizeUp: ']',
};

export const KEY_ACTION_LABELS: Array<{ action: KeyAction; label: string }> = [
  { action: 'brush', label: 'ブラシ' },
  { action: 'eraser', label: '消しゴム' },
  { action: 'fill', label: '塗りつぶし' },
  { action: 'shape', label: '図形' },
  { action: 'eyedropper', label: 'スポイト' },
  { action: 'select', label: '選択' },
  { action: 'hand', label: '手のひら' },
  { action: 'sizeDown', label: 'ブラシサイズを小さく' },
  { action: 'sizeUp', label: 'ブラシサイズを大きく' },
];

export function normalizeKeymap(raw: unknown): Keymap {
  const result: Keymap = { ...DEFAULT_KEYMAP };
  if (typeof raw !== 'object' || raw === null) {
    return result;
  }
  const record = raw as Record<string, unknown>;
  for (const action of Object.keys(DEFAULT_KEYMAP) as KeyAction[]) {
    const value = record[action];
    if (typeof value === 'string' && value.length <= 1) {
      result[action] = value.toLowerCase();
    }
  }
  return result;
}

export function assignKey(keymap: Keymap, action: KeyAction, key: string): Keymap {
  const normalized = key.toLowerCase();
  const next: Keymap = { ...keymap };
  for (const other of Object.keys(next) as KeyAction[]) {
    if (other !== action && next[other] === normalized) {
      // 同じキーの二重割り当てを防ぐため、既存の割り当てを解除する
      next[other] = '';
    }
  }
  next[action] = normalized;
  return next;
}
