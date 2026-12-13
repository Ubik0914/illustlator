export interface HistoryEntry {
  label: string;
  bytes: number;
  undo: () => void;
  redo: () => void;
}

const MAX_ENTRIES = 50;
const MAX_BYTES = 256 * 1024 * 1024;

/**
 * 元に戻す履歴。
 *
 * 履歴はページごとに分けて持つ。1 本にまとめると、ページを切り替えたあとの
 * 「元に戻す」が、いま見えていないページの絵を書き換えてしまうため
 */
class HistoryStack {
  private entries: HistoryEntry[] = [];
  private index = 0;
  // しまってあるページごとの履歴。いま使っている分は entries / index の側にある
  private stacks = new Map<string, { entries: HistoryEntry[]; index: number }>();
  private currentKey = '';

  /**
   * 使う履歴を切り替える。
   * いま使っている分をしまってから、行き先の分を取り出す
   */
  switchTo(key: string): void {
    if (key === this.currentKey) {
      return;
    }
    this.stacks.set(this.currentKey, { entries: this.entries, index: this.index });
    const next = this.stacks.get(key);
    this.entries = next ? next.entries : [];
    this.index = next ? next.index : 0;
    this.currentKey = key;
  }

  /** そのページの履歴を捨てる。ページを消したときに使う */
  dropStack(key: string): void {
    this.stacks.delete(key);
    if (key === this.currentKey) {
      this.entries = [];
      this.index = 0;
    }
  }

  push(entry: HistoryEntry): void {
    this.entries.length = this.index;
    this.entries.push(entry);
    this.index = this.entries.length;
    this.trim();
  }

  undo(): boolean {
    if (!this.canUndo()) {
      return false;
    }
    this.index -= 1;
    this.entries[this.index].undo();
    return true;
  }

  redo(): boolean {
    if (!this.canRedo()) {
      return false;
    }
    this.entries[this.index].redo();
    this.index += 1;
    return true;
  }

  canUndo(): boolean {
    return this.index > 0;
  }

  canRedo(): boolean {
    return this.index < this.entries.length;
  }

  clear(): void {
    this.entries = [];
    this.index = 0;
    this.stacks.clear();
  }

  private trim(): void {
    let totalBytes = this.entries.reduce((sum, entry) => sum + entry.bytes, 0);
    while (
      this.entries.length > 0 &&
      (this.entries.length > MAX_ENTRIES || totalBytes > MAX_BYTES)
    ) {
      const removed = this.entries.shift()!;
      totalBytes -= removed.bytes;
      this.index -= 1;
    }
    if (this.index < 0) {
      this.index = 0;
    }
  }
}

export const history = new HistoryStack();

export interface DirtyRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function createStrokeEntry(
  label: string,
  canvas: HTMLCanvasElement,
  rect: DirtyRect,
  before: ImageData,
  after: ImageData,
  onApply: () => void,
): HistoryEntry {
  return {
    label,
    bytes: before.data.byteLength + after.data.byteLength,
    undo: () => {
      canvas.getContext('2d')!.putImageData(before, rect.x, rect.y);
      onApply();
    },
    redo: () => {
      canvas.getContext('2d')!.putImageData(after, rect.x, rect.y);
      onApply();
    },
  };
}
