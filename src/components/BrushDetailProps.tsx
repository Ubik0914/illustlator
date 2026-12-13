'use client';

import { usePaintStore } from '@/state/store';
import { SliderRow } from '@/components/SliderRow';
import { InfoTip } from '@/components/InfoTip';
import { PAPER_TEXTURES, type PaperTextureKind } from '@/engine/texture';
import type { MixKind } from '@/engine/mix';
import type { DynamicsSources } from '@/engine/dynamics';

const MIX_KINDS: Array<{ kind: MixKind; label: string }> = [
  { kind: 'blur', label: 'ぼかし' },
  { kind: 'smudge', label: '指先' },
  { kind: 'blend', label: '色混ぜ' },
];

const DIVIDER = <div style={{ borderTop: '1px solid var(--border)', margin: '10px 0' }} />;

/** 色混ぜツールの設定。ぼかし・指先・色混ぜを切り替える */
export function MixProps() {
  const mixKind = usePaintStore((state) => state.mixKind);
  const brushSize = usePaintStore((state) => state.brushSize);
  const brushOpacity = usePaintStore((state) => state.brushOpacity);
  const store = usePaintStore.getState();

  return (
    <>
      <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        {MIX_KINDS.map((entry) => (
          <button
            key={entry.kind}
            className={mixKind === entry.kind ? 'active' : ''}
            onClick={() => store.setMixKind(entry.kind)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <SliderRow
        label="サイズ"
        min={4}
        max={500}
        value={brushSize}
        unit="px"
        onChange={(next) => store.setBrushSize(next)}
      />
      <SliderRow
        label="強さ"
        min={1}
        max={100}
        value={Math.round(brushOpacity * 100)}
        unit="%"
        onChange={(next) => store.setBrushOpacity(next / 100)}
      />
    </>
  );
}

/** コピースタンプの設定 */
export function CloneProps() {
  const brushSize = usePaintStore((state) => state.brushSize);
  const brushOpacity = usePaintStore((state) => state.brushOpacity);
  const cloneSource = usePaintStore((state) => state.cloneSource);
  const clonePickingSource = usePaintStore((state) => state.clonePickingSource);
  const cloneAllLayers = usePaintStore((state) => state.cloneAllLayers);
  const store = usePaintStore.getState();

  return (
    <>
      <SliderRow
        label="サイズ"
        min={4}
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
      <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
        <button
          className={clonePickingSource ? 'active' : ''}
          onClick={() => store.setClonePickingSource(!clonePickingSource)}
        >
          コピー元を指定
        </button>
        <button disabled={!cloneSource} onClick={() => store.setCloneSource(null)}>
          解除
        </button>
      </div>
      <div className="prop-row">
        <label>コピー元</label>
        <span className="value" style={{ width: 'auto', flex: 1, textAlign: 'right' }}>
          {cloneSource ? `${cloneSource.x}, ${cloneSource.y}` : '未指定'}
        </span>
      </div>
      <label className="prop-check">
        <input
          type="checkbox"
          checked={cloneAllLayers}
          onChange={(event) => store.setCloneAllLayers(event.target.checked)}
        />
        表示レイヤーすべてから複製
      </label>
    </>
  );
}

const DYNAMICS_SOURCES: Array<{ key: keyof DynamicsSources; label: string }> = [
  { key: 'tilt', label: '傾き' },
  { key: 'speed', label: '速度' },
  { key: 'random', label: 'ランダム' },
];

/** ブラシの詳細設定。影響元・紙質・デュアルブラシ */
export function BrushDetailProps() {
  const dynamics = usePaintStore((state) => state.dynamics);
  const paperTexture = usePaintStore((state) => state.paperTexture);
  const paperTextureStrength = usePaintStore((state) => state.paperTextureStrength);
  const dualBrushId = usePaintStore((state) => state.dualBrushId);
  const dualBrushScale = usePaintStore((state) => state.dualBrushScale);
  const dualBrushScatter = usePaintStore((state) => state.dualBrushScatter);
  const brushes = usePaintStore((state) => state.brushes);
  const store = usePaintStore.getState();

  const toggleSource = (target: 'size' | 'opacity', key: keyof DynamicsSources) => {
    const current = usePaintStore.getState().dynamics;
    store.setDynamics({
      ...current,
      [target]: { ...current[target], [key]: !current[target][key] },
    });
  };

  return (
    <>
      {DIVIDER}
      <div className="tool-name-caption">
        影響元
        <InfoTip>
          筆圧のほかに、ペンの傾き・動かす速度・ランダムでサイズと不透明度を変えます。傾けると太く薄く、速く動かすと細く薄くなります。
        </InfoTip>
      </div>
      {(['size', 'opacity'] as const).map((target) => (
        <div className="prop-row" key={target}>
          <label>{target === 'size' ? 'サイズ' : '不透明度'}</label>
          <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)', flex: 1, margin: 0 }}>
            {DYNAMICS_SOURCES.map((source) => (
              <button
                key={source.key}
                className={dynamics[target][source.key] ? 'active' : ''}
                onClick={() => toggleSource(target, source.key)}
              >
                {source.label}
              </button>
            ))}
          </div>
        </div>
      ))}
      {DIVIDER}
      <div className="tool-name-caption">
        紙質
        <InfoTip>描いた線に紙の凹凸の質感を付けます。「ブラシの設定」では鉛筆や水彩などのブラシにだけ付きます。</InfoTip>
      </div>
      <div className="prop-row">
        <label>種類</label>
        <select
          className="blend-select"
          value={paperTexture}
          onChange={(event) => store.setPaperTexture(event.target.value as PaperTextureKind)}
        >
          {PAPER_TEXTURES.map((entry) => (
            <option key={entry.kind} value={entry.kind}>
              {entry.label}
            </option>
          ))}
        </select>
      </div>
      {paperTexture !== 'brush' && paperTexture !== 'none' && (
        <SliderRow
          label="強さ"
          min={0}
          max={100}
          value={Math.round(paperTextureStrength * 100)}
          unit="%"
          onChange={(next) => store.setPaperTextureStrength(next / 100)}
        />
      )}
      {DIVIDER}
      <div className="tool-name-caption">
        デュアルブラシ
        <InfoTip>2 種類目のブラシの形で、描く線をくり抜きます。かすれや割れた毛先の感じを出せます。</InfoTip>
      </div>
      <div className="prop-row">
        <label>ブラシ</label>
        <select
          className="blend-select"
          value={dualBrushId ?? ''}
          onChange={(event) => store.setDualBrushId(event.target.value === '' ? null : event.target.value)}
        >
          <option value="">なし</option>
          {brushes.map((brush) => (
            <option key={brush.id} value={brush.id}>
              {brush.name}
            </option>
          ))}
        </select>
      </div>
      {dualBrushId && (
        <>
          <SliderRow
            label="サイズ"
            min={5}
            max={200}
            value={Math.round(dualBrushScale * 100)}
            unit="%"
            onChange={(next) => store.setDualBrushScale(next / 100)}
          />
          <SliderRow
            label="散布"
            min={0}
            max={200}
            value={Math.round(dualBrushScatter * 100)}
            unit="%"
            onChange={(next) => store.setDualBrushScatter(next / 100)}
          />
        </>
      )}
    </>
  );
}
