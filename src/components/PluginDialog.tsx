'use client';

import { useEffect, useRef, useState } from 'react';
import { FloatingDialog } from '@/components/FloatingDialog';
import { InfoTip } from '@/components/InfoTip';
import { SliderRow } from '@/components/SliderRow';
import { applyAlphaLock } from '@/engine/alphaLock';
import { createStrokeEntry, history } from '@/history/history';
import { PluginError, runPlugin } from '@/plugins/host';
import {
  defaultValues,
  normalizeValues,
  type ParameterValues,
  type PluginManifest,
} from '@/plugins/manifest';
import { isSourceLayer, isTextLayer, isVectorLayer, usePaintStore } from '@/state/store';

const TEXT_LAYER_ALERT =
  'テキストレイヤーには直接かけられません。レイヤー一覧を右クリックして「ラスタライズ」してください';

/**
 * プラグインを動かす画面。
 *
 * 設定は決まり書き（マニフェスト）から作るので、プラグインごとに
 * 画面を用意しなくてよい。
 *
 * 内蔵のフィルターと違って、動かすのに時間がかかることがある。
 * その場でなぞるように反映すると詰まるので、「かける」を押したときだけ動かし、
 * 待っている間は進み具合を出して、取り消せるようにしてある
 */
export function PluginDialog({
  plugin,
  onClose,
}: {
  plugin: PluginManifest;
  onClose: () => void;
}) {
  const [values, setValues] = useState<ParameterValues>(() => defaultValues(plugin.parameters));
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const sessionRef = useRef<{ layerId: string; original: ImageData } | null>(null);

  useEffect(() => {
    const state = usePaintStore.getState();
    const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
    if (!layer || layer.kind === 'folder' || layer.kind === 'adjustment') {
      alert('対象レイヤーがありません');
      onClose();
      return;
    }
    if (isTextLayer(layer)) {
      alert(TEXT_LAYER_ALERT);
      onClose();
      return;
    }
    if (isVectorLayer(layer)) {
      alert('ベクターレイヤーには使えません。レイヤー一覧の右クリックメニューからラスタライズしてください');
      onClose();
      return;
    }
    if (isSourceLayer(layer)) {
      alert(
        'べた塗り・画像素材・ファイルオブジェクトレイヤーには直接かけられません。レイヤー一覧を右クリックして「ラスタライズ」してください',
      );
      onClose();
      return;
    }
    const ctx = layer.canvas.getContext('2d', { willReadFrequently: true })!;
    sessionRef.current = {
      layerId: layer.id,
      original: ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height),
    };
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const targetLayer = () => {
    const state = usePaintStore.getState();
    return state.layers.find((entry) => entry.id === sessionRef.current?.layerId) ?? null;
  };

  const restoreOriginal = () => {
    const session = sessionRef.current;
    const layer = targetLayer();
    if (session && layer) {
      layer.canvas.getContext('2d')!.putImageData(session.original, 0, 0);
      usePaintStore.getState().bumpRevision();
    }
  };

  const run = async () => {
    const session = sessionRef.current;
    const layer = targetLayer();
    if (!session || !layer) {
      return;
    }
    // かけ直すときは、いつも元の絵から始める。重ねがけになると戻せなくなるため
    restoreOriginal();
    setError(null);
    setProgress(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await runPlugin(
        plugin,
        {
          data: session.original.data,
          width: session.original.width,
          height: session.original.height,
        },
        normalizeValues(plugin.parameters, values),
        { onProgress: setProgress, signal: controller.signal },
      );
      const ctx = layer.canvas.getContext('2d', { willReadFrequently: true })!;
      const target = ctx.getImageData(0, 0, session.original.width, session.original.height);
      target.data.set(result);
      ctx.putImageData(target, 0, 0);
      // ロック中は、透明だったところへにじませない
      applyAlphaLock(layer.alphaLock, ctx, { x: 0, y: 0 }, session.original, target);
      usePaintStore.getState().bumpRevision();
      setApplied(true);
    } catch (failure) {
      setError(failure instanceof PluginError ? failure.message : String(failure));
      restoreOriginal();
      setApplied(false);
    } finally {
      abortRef.current = null;
      setProgress(null);
    }
  };

  const confirm = () => {
    const session = sessionRef.current;
    const layer = targetLayer();
    if (!session || !layer || !applied) {
      restoreOriginal();
      onClose();
      return;
    }
    const ctx = layer.canvas.getContext('2d', { willReadFrequently: true })!;
    const rect = { x: 0, y: 0, width: layer.canvas.width, height: layer.canvas.height };
    const after = ctx.getImageData(0, 0, rect.width, rect.height);
    history.push(
      createStrokeEntry(`プラグイン: ${plugin.name}`, layer.canvas, rect, session.original, after, () =>
        usePaintStore.getState().bumpRevision(),
      ),
    );
    usePaintStore.getState().bumpRevision();
    onClose();
  };

  const cancel = () => {
    abortRef.current?.abort();
    restoreOriginal();
    onClose();
  };

  const running = progress !== null;

  return (
    <FloatingDialog
      title={
        <>
          {plugin.name}
          {plugin.description && <InfoTip>{plugin.description}</InfoTip>}
        </>
      }
      onCancel={cancel}
    >
      {plugin.parameters.length === 0 && <p className="plugin-empty">設定できる項目はありません。</p>}
      {plugin.parameters.map((parameter) => {
        if (parameter.type === 'number') {
          return (
            <SliderRow
              key={parameter.key}
              label={parameter.label}
              min={parameter.min}
              max={parameter.max}
              step={parameter.step}
              unit={parameter.unit ?? undefined}
              value={Number(values[parameter.key] ?? parameter.default)}
              onChange={(next) => setValues((current) => ({ ...current, [parameter.key]: next }))}
            />
          );
        }
        if (parameter.type === 'boolean') {
          return (
            <label key={parameter.key} className="prop-check">
              <input
                type="checkbox"
                checked={values[parameter.key] === true}
                onChange={(event) =>
                  setValues((current) => ({ ...current, [parameter.key]: event.target.checked }))
                }
              />
              {parameter.label}
            </label>
          );
        }
        if (parameter.type === 'color') {
          return (
            <div key={parameter.key} className="prop-row">
              <label>{parameter.label}</label>
              <input
                type="color"
                value={String(values[parameter.key] ?? parameter.default)}
                onChange={(event) =>
                  setValues((current) => ({ ...current, [parameter.key]: event.target.value }))
                }
              />
            </div>
          );
        }
        return (
          <div key={parameter.key} className="prop-row">
            <label>{parameter.label}</label>
            <select
              className="blend-select"
              value={String(values[parameter.key] ?? parameter.default)}
              onChange={(event) =>
                setValues((current) => ({ ...current, [parameter.key]: event.target.value }))
              }
            >
              {parameter.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        );
      })}

      {running && (
        <div className="plugin-progress">
          <div className="plugin-progress-bar" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
      {error && <p className="plugin-error">{error}</p>}

      <div className="modal-actions">
        <button onClick={() => void run()} disabled={running}>
          {running ? `かけています… ${Math.round(progress * 100)}%` : applied ? 'かけ直す' : 'かける'}
        </button>
        {running ? (
          <button onClick={() => abortRef.current?.abort()}>中止</button>
        ) : (
          <button onClick={cancel}>キャンセル</button>
        )}
        <button className="primary" onClick={confirm} disabled={running || !applied}>
          確定
        </button>
      </div>
    </FloatingDialog>
  );
}
