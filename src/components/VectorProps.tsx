'use client';

import { useEffect, useRef } from 'react';
import { isVectorLayer, usePaintStore } from '@/state/store';
import { useVectorToolStore, type VectorEditMode } from '@/state/vectorTool';
import { SliderRow } from '@/components/SliderRow';
import { tip } from '@/components/tipAttrs';
import { hsvToHex } from '@/util/color';
import {
  deletePoint,
  findStroke,
  removeStroke,
  setStrokeColor,
  setStrokeWidth,
  simplifyContent,
  strokeMaxWidth,
  type VectorContent,
} from '@/engine/vector';
import {
  addVectorLayer,
  applyVectorContent,
  commitVectorChange,
} from '@/project/vectorActions';

const MODES: Array<{ mode: VectorEditMode; label: string; help: string }> = [
  { mode: 'point', label: '制御点', help: '制御点の移動・追加・削除' },
  { mode: 'width', label: '線幅', help: '制御点を上下にドラッグして、その点の線幅を変える' },
  { mode: 'join', label: 'つなぎ', help: '2 本の線を順に押して 1 本につなぐ' },
  { mode: 'redraw', label: '描き直し', help: '選んだ線の直したい部分をなぞる' },
];

// 太さのスライダーは動かしている間ずっと値が変わる。そのたびに履歴へ積むと
// 元に戻すのに何十回も押すことになるので、止まってから 1 回だけ積む
const WIDTH_COMMIT_DELAY_MS = 400;

/** 線修正ツールの設定。ベクターレイヤーを選んでいるときだけ中身を出す */
export function VectorProps() {
  const layer = usePaintStore(
    (state) => state.layers.find((entry) => entry.id === state.activeLayerId) ?? null,
  );
  const mode = useVectorToolStore((state) => state.mode);
  const selectedStrokeId = useVectorToolStore((state) => state.selectedStrokeId);
  const selectedPointIndex = useVectorToolStore((state) => state.selectedPointIndex);
  const tolerance = useVectorToolStore((state) => state.simplifyTolerance);
  const pendingWidthRef = useRef<{ layerId: string; before: VectorContent; timer: number } | null>(null);

  const flushWidth = () => {
    const pending = pendingWidthRef.current;
    if (!pending) {
      return;
    }
    window.clearTimeout(pending.timer);
    pendingWidthRef.current = null;
    const current = usePaintStore.getState().layers.find((entry) => entry.id === pending.layerId);
    if (current?.vector) {
      commitVectorChange(pending.layerId, pending.before, current.vector, '線幅の変更');
    }
  };

  // 画面を離れるときは、積み残した太さの変更を履歴に残す
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => flushWidth(), []);

  if (!layer || !isVectorLayer(layer)) {
    return (
      <>
        <div className="prop-row">ベクターレイヤーを選ぶと使えます。</div>
        <div className="shape-kind-row" style={{ gridTemplateColumns: '1fr' }}>
          <button onClick={() => addVectorLayer()}>ベクターレイヤーを追加</button>
        </div>
      </>
    );
  }

  const content = layer.vector!;
  const selected = selectedStrokeId ? findStroke(content, selectedStrokeId) : undefined;
  const vectorTool = useVectorToolStore.getState();

  const change = (after: VectorContent, label: string) => {
    flushWidth();
    commitVectorChange(layer.id, content, after, label);
  };

  const changeWidth = (width: number) => {
    if (!selected) {
      return;
    }
    const pending = pendingWidthRef.current;
    if (pending && pending.layerId !== layer.id) {
      flushWidth();
    }
    const before = pendingWidthRef.current?.before ?? content;
    if (pendingWidthRef.current) {
      window.clearTimeout(pendingWidthRef.current.timer);
    }
    applyVectorContent(layer.id, setStrokeWidth(content, selected.id, width));
    pendingWidthRef.current = {
      layerId: layer.id,
      before,
      timer: window.setTimeout(flushWidth, WIDTH_COMMIT_DELAY_MS),
    };
  };

  return (
    <>
      <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        {MODES.map((entry) => (
          <button
            key={entry.mode}
            className={mode === entry.mode ? 'active' : ''}
            onClick={() => vectorTool.setMode(entry.mode)}
            {...tip(entry.help)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <div className="prop-row">
        {selected ? `選択中の線: 制御点 ${selected.points.length} 個` : `線 ${content.strokes.length} 本（未選択）`}
      </div>
      {selected && (
        <>
          <SliderRow
            label="線の太さ"
            min={1}
            max={200}
            unit="px"
            value={Math.round(strokeMaxWidth(selected))}
            onChange={changeWidth}
          />
          <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            <button
              onClick={() =>
                change(
                  setStrokeColor(content, selected.id, hsvToHex(usePaintStore.getState().color)),
                  '線の色の変更',
                )
              }
              {...tip('選んだ線の色を描画色にする')}
            >
              描画色にする
            </button>
            <button
              disabled={selectedPointIndex === null}
              onClick={() => {
                if (selectedPointIndex === null) {
                  return;
                }
                change(deletePoint(content, selected.id, selectedPointIndex), '制御点の削除');
                vectorTool.select(
                  selected.points.length > 1 ? selected.id : null,
                  null,
                );
              }}
            >
              点を削除
            </button>
            <button
              onClick={() => {
                change(removeStroke(content, selected.id), '線の削除');
                vectorTool.select(null);
              }}
            >
              線を削除
            </button>
          </div>
        </>
      )}
      <SliderRow
        label="単純化"
        min={0.5}
        max={20}
        step={0.5}
        unit="px"
        value={tolerance}
        onChange={(value) => vectorTool.setSimplifyTolerance(value)}
      />
      <div className="shape-kind-row" style={{ gridTemplateColumns: '1fr' }}>
        <button
          disabled={content.strokes.length === 0}
          onClick={() => {
            change(simplifyContent(content, tolerance, selected?.id), '線の単純化');
            vectorTool.select(selected?.id ?? null, null);
          }}
          {...tip('形を保ったまま制御点を減らす。数値が大きいほど減る')}
        >
          {selected ? '選んだ線を単純化' : 'すべての線を単純化'}
        </button>
      </div>
    </>
  );
}
