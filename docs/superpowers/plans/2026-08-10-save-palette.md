# バッチ1（プロジェクト保存・PNG 書き出し・カラーパレット）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** プロジェクトの .abrpaint ファイル保存/読み込み、PNG 書き出し、登録式カラーパレットを追加する。

**Architecture:** ファイル入出力ロジックは新規 `src/project/file.ts` に集約し、JSON 構造検証（canvas 非依存）と canvas 依存処理を関数単位で分離する。UI は既存 TopBar / ColorPanel への追記。パレットは Zustand store ＋既存 IndexedDB kv ストアで永続化する。

**Tech Stack:** Next.js / React / Zustand / TypeScript / vitest（node 環境、canvas 非依存部のみ）

**UI 規約:** 絵文字は使用禁止。アイコンはインライン SVG で記述する。

---

### Task 1: プロジェクトファイル検証ロジック（TDD）

**Files:**
- Create: `src/project/file.ts`
- Test: `tests/project.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`tests/project.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { validateProjectJson, InvalidProjectFileError } from '@/project/file';

function baseProject() {
  return {
    format: 'abrpaint',
    version: 1,
    width: 100,
    height: 80,
    activeIndex: 0,
    layers: [{ name: 'レイヤー 1', opacity: 1, visible: true, png: 'aGVsbG8=' }],
  };
}

describe('validateProjectJson', () => {
  it('正しい構造を受理する', () => {
    const data = validateProjectJson(baseProject());
    expect(data.width).toBe(100);
    expect(data.layers).toHaveLength(1);
  });

  it('範囲を超えるアクティブ番号は最終レイヤーに丸める', () => {
    const data = validateProjectJson({ ...baseProject(), activeIndex: 5 });
    expect(data.activeIndex).toBe(0);
  });

  it('形式名が一致しない場合は拒否する', () => {
    expect(() => validateProjectJson({ ...baseProject(), format: 'psd' })).toThrow(
      InvalidProjectFileError,
    );
  });

  it('未対応のバージョンは拒否する', () => {
    expect(() => validateProjectJson({ ...baseProject(), version: 2 })).toThrow(
      InvalidProjectFileError,
    );
  });

  it('レイヤーが空の場合は拒否する', () => {
    expect(() => validateProjectJson({ ...baseProject(), layers: [] })).toThrow(
      InvalidProjectFileError,
    );
  });

  it('レイヤーのフィールド欠損は拒否する', () => {
    const project = baseProject();
    project.layers = [{ name: 'x', opacity: 1, visible: true } as never];
    expect(() => validateProjectJson(project)).toThrow(InvalidProjectFileError);
  });

  it('オブジェクトでない入力は拒否する', () => {
    expect(() => validateProjectJson(null)).toThrow(InvalidProjectFileError);
    expect(() => validateProjectJson('text')).toThrow(InvalidProjectFileError);
  });

  it('キャンバスサイズが範囲を外れる場合は拒否する', () => {
    expect(() => validateProjectJson({ ...baseProject(), width: 0 })).toThrow(
      InvalidProjectFileError,
    );
    expect(() => validateProjectJson({ ...baseProject(), height: 9000 })).toThrow(
      InvalidProjectFileError,
    );
  });
});
```

- [ ] **Step 2: テストが失敗することを確認する**

Run: `npm test -- tests/project.test.ts`
Expected: FAIL（`src/project/file.ts` が存在しない）

- [ ] **Step 3: 検証ロジックを実装する**

`src/project/file.ts`:

```ts
const FORMAT_NAME = 'abrpaint';
const SUPPORTED_VERSION = 1;
const MAX_CANVAS_SIZE = 8000;

export interface ProjectFileLayer {
  name: string;
  opacity: number;
  visible: boolean;
  png: string;
}

export interface ProjectFileData {
  format: string;
  version: number;
  width: number;
  height: number;
  activeIndex: number;
  layers: ProjectFileLayer[];
}

export class InvalidProjectFileError extends Error {}

/**
 * プロジェクトファイルの JSON 構造を検証
 * 構造が不正な場合は例外を投げ、アクティブレイヤー番号が範囲を超える場合はレイヤー数の範囲に丸める
 */
export function validateProjectJson(raw: unknown): ProjectFileData {
  if (typeof raw !== 'object' || raw === null) {
    throw new InvalidProjectFileError('プロジェクトファイルの形式が不正です');
  }
  const data = raw as Record<string, unknown>;
  if (data.format !== FORMAT_NAME) {
    throw new InvalidProjectFileError('このアプリのプロジェクトファイルと認識できません');
  }
  if (data.version !== SUPPORTED_VERSION) {
    throw new InvalidProjectFileError(`未対応のバージョンです (${String(data.version)})`);
  }
  const width = data.width;
  const height = data.height;
  if (!isCanvasSize(width) || !isCanvasSize(height)) {
    throw new InvalidProjectFileError('キャンバスサイズが不正です');
  }
  if (!Array.isArray(data.layers) || data.layers.length === 0) {
    throw new InvalidProjectFileError('レイヤーがありません');
  }
  const layers = data.layers.map((layer) => validateLayer(layer));
  const activeIndex =
    typeof data.activeIndex === 'number' && Number.isInteger(data.activeIndex)
      ? Math.min(Math.max(0, data.activeIndex), layers.length - 1)
      : 0;
  return {
    format: FORMAT_NAME,
    version: SUPPORTED_VERSION,
    width,
    height,
    activeIndex,
    layers,
  };
}

function isCanvasSize(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_CANVAS_SIZE
  );
}

function validateLayer(raw: unknown): ProjectFileLayer {
  if (typeof raw !== 'object' || raw === null) {
    throw new InvalidProjectFileError('レイヤーの形式が不正です');
  }
  const layer = raw as Record<string, unknown>;
  if (
    typeof layer.name !== 'string' ||
    typeof layer.opacity !== 'number' ||
    layer.opacity < 0 ||
    layer.opacity > 1 ||
    typeof layer.visible !== 'boolean' ||
    typeof layer.png !== 'string'
  ) {
    throw new InvalidProjectFileError('レイヤーの形式が不正です');
  }
  return {
    name: layer.name,
    opacity: layer.opacity,
    visible: layer.visible,
    png: layer.png,
  };
}
```

- [ ] **Step 4: テストが通ることを確認する**

Run: `npm test -- tests/project.test.ts`
Expected: PASS（8件）

- [ ] **Step 5: コミット**

```bash
git add src/project/file.ts tests/project.test.ts
git commit -m "feat: プロジェクトファイルの構造検証を追加"
```

---

### Task 2: 直列化・復元・PNG 合成（canvas 依存部）

**Files:**
- Modify: `src/project/file.ts`

- [ ] **Step 1: canvas 依存関数を追記する**

`src/project/file.ts` の先頭に import を追加:

```ts
import { createLayerCanvas, type LayerData } from '@/state/store';
import type { RestoredProject } from '@/storage/persistence';
```

末尾に追記:

```ts
/**
 * 現在のドキュメントをプロジェクトファイル（JSON）の Blob に直列化
 */
export function serializeProject(
  width: number,
  height: number,
  layers: LayerData[],
  activeLayerId: string,
): Blob {
  const data: ProjectFileData = {
    format: FORMAT_NAME,
    version: SUPPORTED_VERSION,
    width,
    height,
    activeIndex: Math.max(
      0,
      layers.findIndex((layer) => layer.id === activeLayerId),
    ),
    layers: layers.map((layer) => ({
      name: layer.name,
      opacity: layer.opacity,
      visible: layer.visible,
      png: layer.canvas.toDataURL('image/png').split(',')[1],
    })),
  };
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

/**
 * プロジェクトファイルのテキストからドキュメントを復元
 * 構造不正・画像復元失敗の場合は例外を投げる
 *
 * @param text プロジェクトファイルの中身（JSON 文字列）
 * @return 復元したドキュメント
 */
export async function deserializeProject(text: string): Promise<RestoredProject> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new InvalidProjectFileError('JSON として読み取れません');
  }
  const data = validateProjectJson(parsed);
  const layers: LayerData[] = await Promise.all(
    data.layers.map(async (layer) => ({
      id: crypto.randomUUID(),
      name: layer.name,
      opacity: layer.opacity,
      visible: layer.visible,
      canvas: await pngBase64ToCanvas(layer.png, data.width, data.height),
    })),
  );
  return {
    width: data.width,
    height: data.height,
    layers,
    activeIndex: data.activeIndex,
    savedAt: Date.now(),
  };
}

async function pngBase64ToCanvas(
  png: string,
  width: number,
  height: number,
): Promise<HTMLCanvasElement> {
  let bitmap: ImageBitmap;
  try {
    const binary = atob(png);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  } catch {
    throw new InvalidProjectFileError('レイヤー画像を復元できません');
  }
  const canvas = createLayerCanvas(width, height);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

/**
 * 表示中レイヤーを不透明度を適用して合成した PNG を生成
 */
export function compositePng(width: number, height: number, layers: LayerData[]): Promise<Blob> {
  const canvas = createLayerCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  for (const layer of layers) {
    if (!layer.visible) {
      continue;
    }
    ctx.globalAlpha = layer.opacity;
    ctx.drawImage(layer.canvas, 0, 0);
  }
  ctx.globalAlpha = 1;
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('PNG の生成に失敗しました'));
      }
    }, 'image/png');
  });
}
```

- [ ] **Step 2: 既存テストが通ることを確認する**

Run: `npm test`
Expected: PASS（abr / stroke / project すべて）

- [ ] **Step 3: コミット**

```bash
git add src/project/file.ts
git commit -m "feat: プロジェクトの直列化・復元と PNG 合成を追加"
```

---

### Task 3: TopBar にプロジェクト保存・読み込み・PNG 書き出しを追加

**Files:**
- Modify: `src/components/TopBar.tsx`

- [ ] **Step 1: import とハンドラを追加する**

import に追記:

```ts
import { serializeProject, deserializeProject, compositePng, InvalidProjectFileError } from '@/project/file';
```

`TopBar` 内に ref とハンドラを追加（`abrInputRef` の下）:

```ts
const projectInputRef = useRef<HTMLInputElement>(null);

const saveProjectFile = () => {
  const { docWidth, docHeight, layers, activeLayerId } = usePaintStore.getState();
  downloadBlob(serializeProject(docWidth, docHeight, layers, activeLayerId), 'artwork.abrpaint');
};

const openProjectFile = async (file: File) => {
  try {
    const restored = await deserializeProject(await file.text());
    usePaintStore
      .getState()
      .setDocument(
        restored.width,
        restored.height,
        restored.layers,
        restored.layers[restored.activeIndex]?.id,
      );
    history.clear();
  } catch (error) {
    const reason = error instanceof InvalidProjectFileError ? error.message : String(error);
    alert(`プロジェクトを読み込めませんでした (${file.name})\n${reason}`);
  }
};

const exportPng = async () => {
  const { docWidth, docHeight, layers } = usePaintStore.getState();
  downloadBlob(await compositePng(docWidth, docHeight, layers), 'artwork.png');
};
```

- [ ] **Step 2: ボタンと file input を追加する**

「PSD を開く」ボタンの前に追加:

```tsx
<button className="tb" onClick={saveProjectFile}>
  プロジェクト保存
</button>
<button className="tb" onClick={() => projectInputRef.current?.click()}>
  プロジェクトを開く
</button>
```

「PSD 書き出し」ボタンの後に追加:

```tsx
<button className="tb" onClick={() => void exportPng()}>
  PNG 書き出し
</button>
```

`psdInputRef` の input の後に追加:

```tsx
<input
  ref={projectInputRef}
  type="file"
  accept=".abrpaint"
  hidden
  onChange={(event) => {
    const file = event.target.files?.[0];
    if (file) {
      void openProjectFile(file);
    }
    event.target.value = '';
  }}
/>
```

- [ ] **Step 3: ビルド確認**

Run: `npm run build`
Expected: エラーなし

- [ ] **Step 4: コミット**

```bash
git add src/components/TopBar.tsx
git commit -m "feat: プロジェクト保存・読み込みと PNG 書き出しを TopBar に追加"
```

---

### Task 4: パレットの状態と永続化

**Files:**
- Modify: `src/state/store.ts`
- Modify: `src/storage/persistence.ts`
- Modify: `app/page.tsx`

- [ ] **Step 1: store に palette を追加する**

`PaintState` インターフェースに追記（`savedAt` の下）:

```ts
palette: string[];
setPalette: (palette: string[]) => void;
```

store 実装に追記（`savedAt: null,` の下と `setSavedAt` の下）:

```ts
palette: [],
```

```ts
setPalette: (palette) => set({ palette }),
```

- [ ] **Step 2: persistence に palette キーを追加する**

`src/storage/persistence.ts` の `BRUSHES_KEY` の下に追記:

```ts
const PALETTE_KEY = 'palette';
```

末尾に追記:

```ts
export async function savePalette(palette: string[]): Promise<void> {
  await put(PALETTE_KEY, palette);
}

export async function loadPalette(): Promise<string[]> {
  return (await get<string[]>(PALETTE_KEY)) ?? [];
}
```

- [ ] **Step 3: 起動時に復元する**

`app/page.tsx` の import を変更:

```ts
import { loadProject, loadBrushes, loadPalette, saveProject } from '@/storage/persistence';
```

初期化 useEffect の `loadBrushes()` 呼び出しの下に追記:

```ts
void loadPalette().then((palette) => {
  if (palette.length > 0) {
    usePaintStore.getState().setPalette(palette);
  }
});
```

- [ ] **Step 4: ビルド確認とコミット**

Run: `npm run build`
Expected: エラーなし

```bash
git add src/state/store.ts src/storage/persistence.ts app/page.tsx
git commit -m "feat: カラーパレットの状態と永続化を追加"
```

---

### Task 5: ColorPanel にパレット UI を追加

**Files:**
- Modify: `src/components/ColorPanel.tsx`
- Modify: `app/globals.css`

- [ ] **Step 1: ColorPanel にパレット UI を追加する**

import を変更:

```ts
import { savePalette } from '@/storage/persistence';
```

モジュールスコープに定数を追加（`SV_HEIGHT` の下）:

```ts
const MAX_PALETTE_SIZE = 64;
```

`ColorPanel` 内にステートとハンドラを追加（`setColor` の下）:

```ts
const palette = usePaintStore((state) => state.palette);
const setPalette = usePaintStore((state) => state.setPalette);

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
```

JSX の `color-row` の div の後に追加:

```tsx
<div className="palette-grid">
  {palette.map((hex, index) => (
    <button
      key={`${hex}-${index}`}
      className="palette-swatch"
      style={{ background: hex }}
      title={`${hex}（右クリックで削除）`}
      onClick={() => {
        const parsed = hexToHsv(hex);
        if (parsed) {
          setColor(parsed);
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        removePaletteColor(index);
      }}
    />
  ))}
  <button
    className="palette-add"
    title="現在の色を登録"
    disabled={palette.length >= MAX_PALETTE_SIZE}
    onClick={addCurrentColor}
  >
    <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
      <path d="M6 1v10M1 6h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none" />
    </svg>
  </button>
</div>
```

- [ ] **Step 2: CSS を追加する**

`app/globals.css` の `.color-row input[type='text']` ブロックの後に追加（配色は既存パネルの値に合わせて調整する）:

```css
.palette-grid {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 3px;
  margin-top: 8px;
}

.palette-swatch,
.palette-add {
  width: 100%;
  aspect-ratio: 1;
  border: 1px solid #555;
  border-radius: 2px;
  padding: 0;
  cursor: pointer;
}

.palette-add {
  background: #3a3a3a;
  color: #ccc;
  display: flex;
  align-items: center;
  justify-content: center;
}

.palette-add:hover {
  background: #4a4a4a;
}

.palette-add:disabled {
  opacity: 0.4;
  cursor: default;
}
```

- [ ] **Step 3: ビルド・テスト確認とコミット**

Run: `npm run build && npm test`
Expected: どちらもエラーなし

```bash
git add src/components/ColorPanel.tsx app/globals.css
git commit -m "feat: ColorPanel に登録式カラーパレットを追加"
```

---

### Task 6: 手動確認

- [ ] `npm run dev` で起動し、次を確認する
  - 描画 → プロジェクト保存 → 新規 → プロジェクトを開く、でレイヤー名・不透明度・表示状態・描画内容・アクティブレイヤーが一致する
  - 壊れた .abrpaint（テキストファイルを改名）を開くとエラーメッセージのみで現ドキュメントが保持される
  - PNG 書き出しの見た目がキャンバス表示と一致する（非表示レイヤーが含まれない）
  - パレット登録・クリック選択・右クリック削除が動作し、リロード後も保持される
