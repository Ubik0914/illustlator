'use client';

import { useEffect, useRef, useState } from 'react';
import { usePaintStore, type LayerData } from '@/state/store';
import { LAYER_SOURCE_LABELS } from '@/engine/layerSource';
import { hsvToHex } from '@/util/color';
import { tip, hint } from '@/components/tipAttrs';
import {
  addFileObjectLayerFromFile,
  addFillLayer,
  addImageMaterialLayer,
  canLinkFiles,
  pickFileObjectLayer,
  rasterizeSourceLayer,
  reloadFileObject,
  setFillColor,
} from '@/project/sourceLayerActions';

// べた塗り・画像素材・ファイルオブジェクトレイヤーの目印
export const SOURCE_LAYER_ICON = (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
    <rect
      x="2.5"
      y="3"
      width="11"
      height="10"
      rx="1"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
    />
    <path d="M3.5 12 L6.5 8.5 L8.5 10.5 L10.5 8 L12.5 12 Z" fill="currentColor" />
  </svg>
);

function report(error: unknown, action: string) {
  alert(`${action}できませんでした\n${String(error)}`);
}

/** レイヤー一覧の上に置く、べた塗り・画像素材・ファイルオブジェクトレイヤーを足すボタン */
export function AddSourceLayerButton() {
  // 開いている間は、ボタンの位置に合わせて一覧を出す画面上の座標を持つ。
  // パネルの外へはみ出しても切れないよう、画面に固定して出す
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const open = menuAt !== null;
  const setOpen = (next: boolean) => {
    if (!next) {
      setMenuAt(null);
    }
  };
  const wrapRef = useRef<HTMLSpanElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const close = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const addFill = () => {
    setOpen(false);
    addFillLayer(hsvToHex(usePaintStore.getState().color));
  };

  const addFileObject = async () => {
    setOpen(false);
    if (!canLinkFiles()) {
      fileInputRef.current?.click();
      return;
    }
    try {
      await pickFileObjectLayer();
    } catch (error) {
      report(error, 'ファイルを読み込');
    }
  };

  const onPicked = async (
    event: React.ChangeEvent<HTMLInputElement>,
    add: (file: File) => Promise<boolean>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    try {
      await add(file);
    } catch (error) {
      report(error, `画像を読み込`);
    }
  };

  return (
    <span ref={wrapRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        onClick={(event) => {
          if (open) {
            setMenuAt(null);
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          setMenuAt({ x: Math.min(rect.left, window.innerWidth - 200), y: rect.bottom + 2 });
        }}
        {...tip('べた塗り・画像素材レイヤーを追加')}
      >
        {SOURCE_LAYER_ICON}
      </button>
      {open && (
        <div className="context-menu" style={{ left: menuAt.x, top: menuAt.y }}>
          <button className="menu-item" onClick={addFill}>
            べた塗りレイヤー
          </button>
          <button
            className="menu-item"
            onClick={() => {
              setOpen(false);
              imageInputRef.current?.click();
            }}
          >
            画像素材レイヤー
          </button>
          <button className="menu-item" onClick={() => void addFileObject()}>
            ファイルオブジェクトレイヤー
          </button>
        </div>
      )}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => void onPicked(event, addImageMaterialLayer)}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => void onPicked(event, addFileObjectLayerFromFile)}
      />
    </span>
  );
}

/** レイヤーの詳細に出す、元になるもの（色・画像）の設定 */
export function SourceLayerEditor({ layer }: { layer: LayerData }) {
  const source = layer.source;
  if (!source) {
    return null;
  }

  const reload = async () => {
    try {
      await reloadFileObject(layer);
      usePaintStore.getState().showNotice('ファイルを再読み込みしました');
    } catch (error) {
      report(error, 'ファイルを再読み込み');
    }
  };

  return (
    <div style={{ marginTop: 8 }}>
      <div className="prop-row">
        <label>種類</label>
        <span>{LAYER_SOURCE_LABELS[source.type]}</span>
      </div>
      {source.type === 'fill' && (
        <div className="prop-row">
          <label>色</label>
          <input
            type="color"
            value={source.color}
            onChange={(event) => setFillColor(layer, event.target.value)}
          />
        </div>
      )}
      {source.type === 'file' && (
        <div className="prop-row">
          <label>読み込み元</label>
          <span
            style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            {...hint(source.filePath ?? source.fileName)}
          >
            {source.filePath ? source.fileName : `${source.fileName}（埋め込み）`}
          </span>
        </div>
      )}
      {source.type !== 'fill' && (
        <div className="shape-kind-row" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
          <button onClick={() => usePaintStore.getState().requestTransform()}>変形</button>
          {source.type === 'file' && source.filePath && canLinkFiles() ? (
            <button onClick={() => void reload()}>再読み込み</button>
          ) : (
            <span />
          )}
        </div>
      )}
      <button style={{ width: '100%', marginTop: 6 }} onClick={() => rasterizeSourceLayer(layer)}>
        ラスタライズ
      </button>
    </div>
  );
}
