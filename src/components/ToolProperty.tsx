'use client';

import { useState } from 'react';
import { usePaintStore, type ToolPreset } from '@/state/store';
import { SliderRow } from '@/components/SliderRow';
import { InfoTip } from '@/components/InfoTip';
import { LineRulerProps, ParallelGuideProps } from '@/components/RulerProps';
import { saveToolPresets } from '@/storage/persistence';
import { tip, hint } from '@/components/tipAttrs';
import { BrushDetailProps, CloneProps, MixProps } from '@/components/BrushDetailProps';
import { VectorProps } from '@/components/VectorProps';
import {
  fullSelection,
  invertSelection,
  expandSelection,
  contractSelection,
} from '@/engine/selection';

const TOOL_NAMES: Record<string, string> = {
  brush: 'ブラシ',
  eraser: '消しゴム',
  blur: '色混ぜ',
  clone: 'コピースタンプ',
  liquify: '液状化',
  fill: '塗りつぶし',
  shape: '図形',
  gradient: 'グラデーション',
  text: 'テキスト',
  vector: '線修正',
  select: '選択',
  eyedropper: 'スポイト',
  hand: '手のひら',
};

const TOOL_HELP: Record<string, string> = {
  blur: 'なぞった部分の色を混ぜます。ぼかしは周りの色をならし、指先は触れた色を引きずって伸ばし、色混ぜは筆の範囲の色をなじませます。',
  clone:
    'Alt+クリックでコピー元を指定し、なぞった部分へ複製します。タッチ操作では「コピー元を指定」を押してからタップします。',
  liquify: 'なぞった部分の画像を押し出し・膨張・収縮で変形します。選択範囲があれば範囲内に制限されます。',
  shape: 'Shift: 角度スナップ・正方形/正円。曲線はドラッグ後にマウスを動かして曲げ、クリックで確定。',
  gradient: 'キャンバス上をドラッグして方向と距離を指定します。選択範囲があれば範囲内に制限されます。',
  text: 'キャンバス上をクリックして文字を入力し、他の場所をクリックすると新規レイヤーとして確定します。色はカラーパネルの描画色が使われます。',
  vector:
    'ベクターレイヤーの線を直します。制御点: 線を押して選び、点をドラッグで移動、線の上を押して点を追加、点をダブルクリックで削除。線幅: 点を上下にドラッグ。つなぎ: 2 本の線を順に押す。描き直し: 線を選んでから、直したい部分をなぞる。',
  select:
    '選択中はブラシ・消しゴム・塗りつぶし・図形が範囲内に制限されます。自動はクリックで近似色を選択（Shift 追加 / Alt 削除）。Ctrl+A 全選択 / Ctrl+D 解除 / Ctrl+Shift+I 反転 / Ctrl+T 変形。',
};

export function ToolProperty() {
  const tool = usePaintStore((state) => state.tool);
  const help = TOOL_HELP[tool];

  return (
    <div className="panel">
      <div className="panel-body">
        <div className="tool-name-caption">
          {TOOL_NAMES[tool] ?? tool}
          {help && <InfoTip>{help}</InfoTip>}
        </div>
        {tool === 'fill' ? (
          <FillProps />
        ) : tool === 'shape' ? (
          <ShapeProps />
        ) : tool === 'gradient' ? (
          <GradientProps />
        ) : tool === 'text' ? (
          <TextProps />
        ) : tool === 'select' ? (
          <SelectProps />
        ) : tool === 'blur' ? (
          <MixProps />
        ) : tool === 'clone' ? (
          <CloneProps />
        ) : tool === 'liquify' ? (
          <LiquifyProps />
        ) : tool === 'vector' ? (
          <VectorProps />
        ) : (
          <>
            <BrushProps />
            <BrushDetailProps />
            <div style={{ borderTop: '1px solid var(--border)', margin: '10px 0' }} />
            <ToolPresetPanel />
          </>
        )}
        <div style={{ borderTop: '1px solid var(--border)', margin: '10px 0' }} />
        <SymmetryProps />
        <div style={{ borderTop: '1px solid var(--border)', margin: '10px 0' }} />
        <RadialGuideProps />
        <div style={{ borderTop: '1px solid var(--border)', margin: '10px 0' }} />
        <PerspectiveProps />
        <div style={{ borderTop: '1px solid var(--border)', margin: '10px 0' }} />
        <LineRulerProps />
        <div style={{ borderTop: '1px solid var(--border)', margin: '10px 0' }} />
        <ParallelGuideProps />
      </div>
    </div>
  );
}

const SELECT_KINDS = [
  { kind: 'rect', label: '矩形' },
  { kind: 'ellipse', label: '楕円' },
  { kind: 'lasso', label: '投げ縄' },
  { kind: 'polyline', label: '折れ線' },
  { kind: 'pen', label: '選択ペン' },
  { kind: 'penErase', label: '選択消し' },
  { kind: 'auto', label: '自動' },
] as const;

function SelectProps() {
  const selectKind = usePaintStore((state) => state.selectKind);
  const selection = usePaintStore((state) => state.selection);
  const fillTolerance = usePaintStore((state) => state.fillTolerance);
  const brushSize = usePaintStore((state) => state.brushSize);
  const quickMask = usePaintStore((state) => state.quickMask);
  const store = usePaintStore.getState();

  const resizeSelection = (px: number) => {
    const state = usePaintStore.getState();
    if (!state.selection) {
      return;
    }
    const updated =
      px > 0
        ? expandSelection(state.selection, state.docWidth, state.docHeight, px)
        : contractSelection(state.selection, state.docWidth, state.docHeight, -px);
    state.setSelection(updated);
  };

  return (
    <>
      <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        {SELECT_KINDS.map((entry) => (
          <button
            key={entry.kind}
            className={selectKind === entry.kind ? 'active' : ''}
            onClick={() => store.setSelectKind(entry.kind)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        <button
          onClick={() => {
            const state = usePaintStore.getState();
            state.setSelection(fullSelection(state.docWidth, state.docHeight));
          }}
        >
          全選択
        </button>
        <button disabled={!selection} onClick={() => store.setSelection(null)}>
          解除
        </button>
        <button
          disabled={!selection}
          onClick={() => {
            const state = usePaintStore.getState();
            if (state.selection) {
              state.setSelection(
                invertSelection(state.selection, state.docWidth, state.docHeight),
              );
            }
          }}
        >
          反転
        </button>
      </div>
      {selectKind === 'polyline' && (
        <div className="prop-row">
          <span>クリックで点を追加し、最初の点・ダブルクリック・Enter で確定します</span>
        </div>
      )}
      {(selectKind === 'pen' || selectKind === 'penErase') && (
        <SliderRow
          label="サイズ"
          min={1}
          max={500}
          value={brushSize}
          unit="px"
          onChange={(next) => store.setBrushSize(next)}
        />
      )}
      {selectKind === 'auto' && (
        <div className="prop-row">
          <label>許容誤差</label>
          <input
            type="range"
            min={0}
            max={255}
            value={fillTolerance}
            onChange={(event) => store.setFillTolerance(Number(event.target.value))}
          />
          <span className="value">{fillTolerance}</span>
        </div>
      )}
      <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
        <button disabled={!selection} onClick={() => resizeSelection(1)}>
          拡張 +1px
        </button>
        <button disabled={!selection} onClick={() => resizeSelection(-1)}>
          縮小 -1px
        </button>
      </div>
      <div className="shape-kind-row" style={{ gridTemplateColumns: '1fr' }}>
        <button
          className={quickMask ? 'active' : ''}
          onClick={() => store.toggleQuickMask()}
          {...hint('ブラシで選択範囲を描き、消しゴムで削ります。赤い所が選ばれていない範囲です')}
        >
          クイックマスク
        </button>
      </div>
    </>
  );
}

const SHAPE_KINDS = [
  {
    kind: 'line',
    label: '直線',
    icon: (
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <path d="M2.5 13.5 13.5 2.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      </svg>
    ),
  },
  {
    kind: 'rect',
    label: '矩形',
    icon: (
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <rect x="2.5" y="4" width="11" height="8" rx="0.8" stroke="currentColor" strokeWidth="1.5" fill="none" />
      </svg>
    ),
  },
  {
    kind: 'ellipse',
    label: '楕円',
    icon: (
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <ellipse cx="8" cy="8" rx="5.5" ry="4" stroke="currentColor" strokeWidth="1.5" fill="none" />
      </svg>
    ),
  },
  {
    kind: 'arrow',
    label: '矢印',
    icon: (
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <path
          d="M3 13 13 3M8 3h5v5"
          stroke="currentColor"
          strokeWidth="1.5"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    kind: 'curve',
    label: '曲線',
    icon: (
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <path d="M2 12 C5.5 2.5 10.5 13.5 14 4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
      </svg>
    ),
  },
] as const;

function LiquifyBrushProps() {
  const brushSize = usePaintStore((state) => state.brushSize);
  const brushOpacity = usePaintStore((state) => state.brushOpacity);
  const store = usePaintStore.getState();

  return (
    <>
      <div className="prop-row">
        <label>サイズ</label>
        <input
          type="range"
          min={4}
          max={500}
          value={brushSize}
          onChange={(event) => store.setBrushSize(Number(event.target.value))}
        />
        <span className="value">{brushSize}px</span>
      </div>
      <div className="prop-row">
        <label>強さ</label>
        <input
          type="range"
          min={1}
          max={100}
          value={Math.round(brushOpacity * 100)}
          onChange={(event) => store.setBrushOpacity(Number(event.target.value) / 100)}
        />
        <span className="value">{Math.round(brushOpacity * 100)}%</span>
      </div>
    </>
  );
}

const LIQUIFY_MODES = [
  { mode: 'push', label: '押し出し' },
  { mode: 'bloat', label: '膨張' },
  { mode: 'pinch', label: '収縮' },
] as const;

function LiquifyProps() {
  const liquifyMode = usePaintStore((state) => state.liquifyMode);
  const store = usePaintStore.getState();

  return (
    <>
      <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        {LIQUIFY_MODES.map((entry) => (
          <button
            key={entry.mode}
            className={liquifyMode === entry.mode ? 'active' : ''}
            onClick={() => store.setLiquifyMode(entry.mode)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <LiquifyBrushProps />
    </>
  );
}

function ShapeProps() {
  const shapeKind = usePaintStore((state) => state.shapeKind);
  const brushSize = usePaintStore((state) => state.brushSize);
  const brushOpacity = usePaintStore((state) => state.brushOpacity);
  const store = usePaintStore.getState();

  return (
    <>
      <div className="shape-kind-row">
        {SHAPE_KINDS.map((entry) => (
          <button
            key={entry.kind}
            {...tip(entry.label)}
            className={shapeKind === entry.kind ? 'active' : ''}
            onClick={() => store.setShapeKind(entry.kind)}
          >
            {entry.icon}
          </button>
        ))}
      </div>
      <SliderRow
        label="サイズ"
        min={1}
        max={500}
        value={brushSize}
        unit="px"
        onChange={(next) => store.setBrushSize(next)}
      />
      <SliderRow
        label="不透明度"
        min={1}
        max={100}
        value={Math.round(brushOpacity * 100)}
        unit="%"
        onChange={(next) => store.setBrushOpacity(next / 100)}
      />
    </>
  );
}

const GRADIENT_KINDS = [
  { kind: 'linear', label: '線形' },
  { kind: 'radial', label: '円形' },
] as const;

const GRADIENT_STYLES = [
  { style: 'fgTransparent', label: '描画色→透明' },
  { style: 'fgBg', label: '描画色→背景色' },
] as const;

function GradientProps() {
  const gradientKind = usePaintStore((state) => state.gradientKind);
  const gradientStyle = usePaintStore((state) => state.gradientStyle);
  const bgColor = usePaintStore((state) => state.bgColor);
  const brushOpacity = usePaintStore((state) => state.brushOpacity);
  const store = usePaintStore.getState();

  return (
    <>
      <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
        {GRADIENT_KINDS.map((entry) => (
          <button
            key={entry.kind}
            className={gradientKind === entry.kind ? 'active' : ''}
            onClick={() => store.setGradientKind(entry.kind)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
        {GRADIENT_STYLES.map((entry) => (
          <button
            key={entry.style}
            className={gradientStyle === entry.style ? 'active' : ''}
            onClick={() => store.setGradientStyle(entry.style)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      {gradientStyle === 'fgBg' && (
        <div className="prop-row">
          <label>背景色</label>
          <input
            type="color"
            value={bgColor}
            onChange={(event) => store.setBgColor(event.target.value)}
          />
        </div>
      )}
      <SliderRow
        label="不透明度"
        min={1}
        max={100}
        value={Math.round(brushOpacity * 100)}
        unit="%"
        onChange={(next) => store.setBrushOpacity(next / 100)}
      />
    </>
  );
}

const TEXT_FONTS = [
  { value: 'sans-serif', label: 'ゴシック体' },
  { value: 'serif', label: '明朝体' },
  { value: 'monospace', label: '等幅' },
  { value: '"Hiragino Kaku Gothic ProN", sans-serif', label: 'ヒラギノ角ゴ' },
  { value: '"Yu Mincho", serif', label: '游明朝' },
] as const;

function TextProps() {
  const textFontFamily = usePaintStore((state) => state.textFontFamily);
  const textFontSize = usePaintStore((state) => state.textFontSize);
  const textVertical = usePaintStore((state) => state.textVertical);
  const store = usePaintStore.getState();

  return (
    <>
      <div className="prop-row">
        <label>フォント</label>
        <select
          className="blend-select"
          value={textFontFamily}
          onChange={(event) => store.setTextFontFamily(event.target.value)}
        >
          {TEXT_FONTS.map((entry) => (
            <option key={entry.value} value={entry.value}>
              {entry.label}
            </option>
          ))}
        </select>
      </div>
      <SliderRow
        label="サイズ"
        min={6}
        max={300}
        value={textFontSize}
        unit="px"
        onChange={(next) => store.setTextFontSize(next)}
      />
      <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
        <button
          className={!textVertical ? 'active' : ''}
          onClick={() => store.setTextVertical(false)}
        >
          横書き
        </button>
        <button className={textVertical ? 'active' : ''} onClick={() => store.setTextVertical(true)}>
          縦書き
        </button>
      </div>
    </>
  );
}

function BrushProps() {
  const brushSize = usePaintStore((state) => state.brushSize);
  const brushOpacity = usePaintStore((state) => state.brushOpacity);
  const spacingRatio = usePaintStore((state) => state.spacingRatio);
  const stabilizerStrength = usePaintStore((state) => state.stabilizerStrength);
  const taperIn = usePaintStore((state) => state.taperIn);
  const taperOut = usePaintStore((state) => state.taperOut);
  const pressureSize = usePaintStore((state) => state.pressureSize);
  const pressureOpacity = usePaintStore((state) => state.pressureOpacity);
  const store = usePaintStore.getState();

  return (
    <>
      <SliderRow
        label="サイズ"
        min={1}
        max={500}
        value={brushSize}
        unit="px"
        onChange={(next) => store.setBrushSize(next)}
      />
      <SliderRow
        label="不透明度"
        min={1}
        max={100}
        value={Math.round(brushOpacity * 100)}
        unit="%"
        onChange={(next) => store.setBrushOpacity(next / 100)}
      />
      <SliderRow
        label="間隔"
        min={1}
        max={200}
        value={Math.round(spacingRatio * 100)}
        unit="%"
        onChange={(next) => store.setSpacingRatio(next / 100)}
      />
      <SliderRow
        label="手ブレ補正"
        min={0}
        max={100}
        value={stabilizerStrength}
        onChange={(next) => store.setStabilizerStrength(next)}
      />
      <SliderRow
        label="入り"
        min={0}
        max={200}
        value={taperIn}
        unit="px"
        onChange={(next) => store.setTaperIn(next)}
      />
      <SliderRow
        label="抜き"
        min={0}
        max={200}
        value={taperOut}
        unit="px"
        onChange={(next) => store.setTaperOut(next)}
      />
      <label className="prop-check">
        <input
          type="checkbox"
          checked={pressureSize}
          onChange={(event) => store.setPressureSize(event.target.checked)}
        />
        筆圧でサイズを変える
      </label>
      <label className="prop-check">
        <input
          type="checkbox"
          checked={pressureOpacity}
          onChange={(event) => store.setPressureOpacity(event.target.checked)}
        />
        筆圧で不透明度を変える
      </label>
    </>
  );
}

function ToolPresetPanel() {
  const toolPresets = usePaintStore((state) => state.toolPresets);
  const brushes = usePaintStore((state) => state.brushes);
  const activeBrushId = usePaintStore((state) => state.activeBrushId);
  const [name, setName] = useState('');
  const store = usePaintStore.getState();

  const persist = (presets: ToolPreset[]) => {
    store.setToolPresets(presets);
    void saveToolPresets(presets);
  };

  const saveCurrentAsPreset = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      return;
    }
    const state = usePaintStore.getState();
    const brush = state.brushes.find((entry) => entry.id === state.activeBrushId);
    const preset: ToolPreset = {
      id: crypto.randomUUID(),
      name: trimmed,
      brushId: state.activeBrushId,
      brushName: brush?.name ?? '',
      brushSize: state.brushSize,
      brushOpacity: state.brushOpacity,
      spacingRatio: state.spacingRatio,
      pressureSize: state.pressureSize,
      pressureOpacity: state.pressureOpacity,
    };
    persist([...state.toolPresets, preset]);
    setName('');
  };

  const applyPreset = (preset: ToolPreset) => {
    const state = usePaintStore.getState();
    const brush =
      state.brushes.find((entry) => entry.id === preset.brushId) ??
      state.brushes.find((entry) => entry.name === preset.brushName);
    if (brush) {
      state.setActiveBrush(brush.id);
    }
    state.setBrushSize(preset.brushSize);
    state.setBrushOpacity(preset.brushOpacity);
    state.setSpacingRatio(preset.spacingRatio);
    state.setPressureSize(preset.pressureSize);
    state.setPressureOpacity(preset.pressureOpacity);
  };

  const removePreset = (id: string) => {
    persist(usePaintStore.getState().toolPresets.filter((preset) => preset.id !== id));
  };

  return (
    <div className="tool-preset-panel">
      <div className="tool-name-caption">プリセット</div>
      {toolPresets.length > 0 && (
        <div className="tool-preset-list">
          {toolPresets.map((preset) => (
            <div key={preset.id} className="tool-preset-item" onClick={() => applyPreset(preset)}>
              <span className="tool-preset-name" {...hint(preset.name)}>
                {preset.name}
              </span>
              <button
                className="tool-preset-del"
                {...tip('このプリセットを削除')}
                onClick={(event) => {
                  event.stopPropagation();
                  removePreset(preset.id);
                }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="tool-preset-save-row">
        <input
          type="text"
          className="tool-preset-name-input"
          placeholder="プリセット名"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              saveCurrentAsPreset();
            }
          }}
        />
        <button
          disabled={!name.trim() || !brushes.find((entry) => entry.id === activeBrushId)}
          onClick={saveCurrentAsPreset}
        >
          保存
        </button>
      </div>
    </div>
  );
}

const FILL_KINDS = [
  { kind: 'bucket', label: '塗りつぶし', help: 'クリックした場所とつながる範囲を塗ります' },
  { kind: 'lasso', label: '投げ縄塗り', help: 'ドラッグして囲んだ内側を描画色で塗ります' },
  {
    kind: 'contour',
    label: '等高線塗り',
    help: 'ドラッグして囲んだ内側を、縁から奥へ向かうグラデーションで塗ります',
  },
] as const;

function FillProps() {
  const brushOpacity = usePaintStore((state) => state.brushOpacity);
  const fillTolerance = usePaintStore((state) => state.fillTolerance);
  const fillGapClose = usePaintStore((state) => state.fillGapClose);
  const fillKind = usePaintStore((state) => state.fillKind);
  const gradientStyle = usePaintStore((state) => state.gradientStyle);
  const bgColor = usePaintStore((state) => state.bgColor);
  const store = usePaintStore.getState();

  return (
    <>
      <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        {FILL_KINDS.map((entry) => (
          <button
            key={entry.kind}
            className={fillKind === entry.kind ? 'active' : ''}
            onClick={() => store.setFillKind(entry.kind)}
            {...hint(entry.help)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      {fillKind === 'contour' && (
        <>
          <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
            {GRADIENT_STYLES.map((entry) => (
              <button
                key={entry.style}
                className={gradientStyle === entry.style ? 'active' : ''}
                onClick={() => store.setGradientStyle(entry.style)}
              >
                {entry.label}
              </button>
            ))}
          </div>
          {gradientStyle === 'fgBg' && (
            <div className="prop-row">
              <label>背景色</label>
              <input
                type="color"
                value={bgColor}
                onChange={(event) => store.setBgColor(event.target.value)}
              />
            </div>
          )}
        </>
      )}
      <SliderRow
        label="不透明度"
        min={1}
        max={100}
        value={Math.round(brushOpacity * 100)}
        unit="%"
        onChange={(next) => store.setBrushOpacity(next / 100)}
      />
      {fillKind === 'bucket' && (
        <>
          <SliderRow
            label="許容誤差"
            min={0}
            max={255}
            value={fillTolerance}
            onChange={(next) => store.setFillTolerance(next)}
          />
          <SliderRow
            label="隙間閉じ"
            min={0}
            max={10}
            value={fillGapClose}
            unit="px"
            onChange={(next) => store.setFillGapClose(next)}
          />
        </>
      )}
    </>
  );
}

const SYMMETRY_KINDS = [
  { kind: null, label: 'なし' },
  { kind: 'mirror', label: '左右対称' },
  { kind: 'radial', label: '放射対称' },
] as const;

function SymmetryProps() {
  const symmetry = usePaintStore((state) => state.symmetry);
  const docWidth = usePaintStore((state) => state.docWidth);
  const docHeight = usePaintStore((state) => state.docHeight);
  const store = usePaintStore.getState();

  const selectKind = (kind: 'mirror' | 'radial' | null) => {
    if (kind === null) {
      store.setSymmetry(null);
      return;
    }
    if (symmetry?.kind === kind) {
      return;
    }
    store.setSymmetry({
      kind,
      visible: true,
      center: { x: docWidth / 2, y: docHeight / 2 },
      angle: 90,
      count: 6,
    });
  };

  return (
    <>
      <div className="tool-name-caption">
        対称定規
        <InfoTip>
          キャンバス上の赤いハンドルをドラッグして中心を移動できます。ブラシ・消しゴムのストロークが対称にコピーされます。
        </InfoTip>
      </div>
      <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        {SYMMETRY_KINDS.map((entry) => (
          <button
            key={entry.label}
            className={(symmetry?.kind ?? null) === entry.kind ? 'active' : ''}
            onClick={() => selectKind(entry.kind)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      {symmetry && (
        <>
          {symmetry.kind === 'mirror' ? (
            <SliderRow
              label="角度"
              min={0}
              max={180}
              value={Math.round(symmetry.angle)}
              unit="°"
              onChange={(next) => store.updateSymmetry({ angle: next })}
            />
          ) : (
            <SliderRow
              label="分割数"
              min={2}
              max={16}
              value={symmetry.count}
              onChange={(next) => store.updateSymmetry({ count: next })}
            />
          )}
          <label className="prop-check">
            <input
              type="checkbox"
              checked={symmetry.visible}
              onChange={(event) => store.updateSymmetry({ visible: event.target.checked })}
            />
            定規を表示
          </label>
          <button style={{ width: '100%' }} onClick={() => store.setSymmetry(null)}>
            定規を削除
          </button>
        </>
      )}
    </>
  );
}

function RadialGuideProps() {
  const radialGuide = usePaintStore((state) => state.radialGuide);
  const docWidth = usePaintStore((state) => state.docWidth);
  const docHeight = usePaintStore((state) => state.docHeight);
  const store = usePaintStore.getState();

  const toggle = () => {
    if (radialGuide) {
      store.setRadialGuide(null);
      return;
    }
    store.setRadialGuide({ visible: true, center: { x: docWidth / 2, y: docHeight / 2 } });
  };

  return (
    <>
      <div className="tool-name-caption">
        集中線定規
        <InfoTip>
          キャンバス上のハンドルをドラッグして中心を移動できます。ブラシ・消しゴムのストロークが、ストロークを開始した瞬間の中心からの角度の直線へ拘束されます。
        </InfoTip>
      </div>
      <label className="prop-check">
        <input type="checkbox" checked={!!radialGuide} onChange={toggle} />
        集中線定規を使う
      </label>
      {radialGuide && (
        <>
          <label className="prop-check">
            <input
              type="checkbox"
              checked={radialGuide.visible}
              onChange={(event) => store.updateRadialGuide({ visible: event.target.checked })}
            />
            定規を表示
          </label>
        </>
      )}
    </>
  );
}

function defaultVanishingPoints(count: number, docWidth: number, docHeight: number) {
  if (count === 1) {
    return [{ x: docWidth / 2, y: docHeight / 2 }];
  }
  if (count === 2) {
    return [
      { x: docWidth * 0.15, y: docHeight / 2 },
      { x: docWidth * 0.85, y: docHeight / 2 },
    ];
  }
  return [
    { x: docWidth * 0.15, y: docHeight * 0.4 },
    { x: docWidth * 0.85, y: docHeight * 0.4 },
    { x: docWidth / 2, y: docHeight * 1.3 },
  ];
}

const PERSPECTIVE_COUNTS = [
  { count: null, label: 'なし' },
  { count: 1, label: '1点' },
  { count: 2, label: '2点' },
  { count: 3, label: '3点' },
] as const;

function PerspectiveProps() {
  const perspective = usePaintStore((state) => state.perspective);
  const docWidth = usePaintStore((state) => state.docWidth);
  const docHeight = usePaintStore((state) => state.docHeight);
  const store = usePaintStore.getState();

  const selectCount = (count: number | null) => {
    if (count === null) {
      store.setPerspective(null);
      return;
    }
    if (perspective?.points.length === count) {
      return;
    }
    store.setPerspective({
      visible: true,
      points: defaultVanishingPoints(count, docWidth, docHeight),
    });
  };

  return (
    <>
      <div className="tool-name-caption">
        パース定規
        <InfoTip>
          キャンバス上のハンドルをドラッグして各消失点を移動できます。ブラシ・消しゴムのストロークは、開始点に最も近い消失点への直線へ拘束されます。
        </InfoTip>
      </div>
      <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        {PERSPECTIVE_COUNTS.map((entry) => (
          <button
            key={entry.label}
            className={(perspective?.points.length ?? null) === entry.count ? 'active' : ''}
            onClick={() => selectCount(entry.count)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      {perspective && (
        <>
          <label className="prop-check">
            <input
              type="checkbox"
              checked={perspective.visible}
              onChange={(event) => store.setPerspectiveVisible(event.target.checked)}
            />
            定規を表示
          </label>
        </>
      )}
    </>
  );
}
