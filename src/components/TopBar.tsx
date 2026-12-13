'use client';

import { useEffect, useRef, useState } from 'react';
import {
  usePaintStore,
  createLayer,
  createLayerCanvas,
  createMaskCanvas,
  isTextLayer,
  isVectorLayer,
  isSourceLayer,
  type PanelId,
  DEFAULT_PANEL_LAYOUT,
} from '@/state/store';
import { translateVectorContent } from '@/engine/vector';
import { buildVectorSvg, importSvgAsVectorLayer } from '@/project/vectorActions';
import { history } from '@/history/history';
import { SliderRow } from '@/components/SliderRow';
import { CurveEditor } from '@/components/CurveEditor';
import { InfoTip } from '@/components/InfoTip';
import { HelpDialog } from '@/components/HelpDialog';
import { FloatingDialog } from '@/components/FloatingDialog';
import { InputLogDialog } from '@/components/InputLogDialog';
import { PluginDialog } from '@/components/PluginDialog';
import { PluginManagerDialog } from '@/components/PluginManagerDialog';
import { AlignDialog } from '@/components/AlignDialog';
import { AutoActionDialog } from '@/components/AutoActionDialog';
import { QuickAccessDialog } from '@/components/QuickAccessDialog';
import { WorkspaceDialog, applyWorkspace } from '@/components/WorkspaceDialog';
import { useAutomationStore } from '@/state/automationStore';
import type { PluginManifest } from '@/plugins/manifest';
import { inputLog } from '@/debug/inputLog';
import { UI_THEMES } from '@/theme/palettes';
import { hint } from '@/components/tipAttrs';
import { DEFAULT_KEYMAP, KEY_ACTION_LABELS, type KeyAction } from '@/config/keymap';
import { saveKeymap, saveSettings, savePanelLayout } from '@/storage/persistence';
import {
  applyBrightnessContrast,
  applyHsvAdjust,
  applyLevels,
  applyCurve,
  type CurvePoint,
} from '@/engine/adjust';
import { createStrokeEntry } from '@/history/history';
import { applyAlphaLock } from '@/engine/alphaLock';
import { type FilterKind } from '@/engine/filters';
import { FilterRunner } from '@/engine/filterRunner';
import { buildPsd, importPsd } from '@/psd/io';
import { saveFile as downloadBlob } from '@/platform/tauri';
import { appVersion, checkForUpdate } from '@/platform/update';
import { parseAbr, UnsupportedAbrError } from '@/abr/parser';
import { tipToCanvas } from '@/abr/tip';
import { saveBrushes } from '@/storage/persistence';
import {
  serializeProject,
  deserializeProject,
  compositeImage,
  InvalidProjectFileError,
} from '@/project/file';
import { addImageLayer } from '@/project/placeImage';
import { copySelection, cutSelection, pasteFromClipboard } from '@/project/clipboardActions';
import type { BrushPreset } from '@/engine/brush';
import {
  anchorOffset,
  clampCanvasSize,
  clampCropRect,
  CANVAS_SIZE_LIMIT,
  CENTER_ANCHOR,
  type AnchorX,
  type AnchorY,
  type CanvasAnchor,
} from '@/engine/canvasSize';
import { pageIndexOf } from '@/engine/pages';
import {
  buildPagesPdf,
  buildPagesZip,
  pageFileName,
  type PageExportFormat,
} from '@/project/pageExport';
import {
  activePageSnapshot,
  addBlankPage,
  deletePage,
  duplicateCurrentPage,
  goToNeighborPage,
} from '@/project/pageActions';
import {
  DEFAULT_DPI,
  DPI_CHOICES,
  PAPER_GROUP_LABELS,
  PAPER_PRESETS,
  describeRatio,
  naturalOrientation,
  presetToPixels,
} from '@/config/paperSizes';

interface MenuItem {
  label: string;
  action: () => void;
  disabled?: boolean;
  checked?: boolean;
}

const PANEL_TOGGLES: Array<{ id: PanelId; label: string }> = [
  { id: 'color', label: 'カラー' },
  { id: 'history', label: '色履歴' },
  { id: 'toolprop', label: 'ツールプロパティ' },
  { id: 'brush', label: 'ブラシ' },
  { id: 'layer', label: 'レイヤー' },
  { id: 'page', label: 'ページ' },
  { id: 'quick', label: 'クイックアクセス' },
];

type MenuEntry = MenuItem | 'separator';

interface MenuDefinition {
  title: string;
  items: MenuEntry[];
}

export function TopBar() {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    void appVersion().then(setVersion);
  }, []);
  usePaintStore((state) => state.revision);
  const hiddenPanels = usePaintStore((state) => state.panelLayout.hidden);
  const selection = usePaintStore((state) => state.selection);
  const pages = usePaintStore((state) => state.pages);
  const activePageId = usePaintStore((state) => state.activePageId);
  const psdInputRef = useRef<HTMLInputElement>(null);
  const abrInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const svgInputRef = useRef<HTMLInputElement>(null);
  const menuBarRef = useRef<HTMLDivElement>(null);
  const [showNewDialog, setShowNewDialog] = useState(false);
  const [showCanvasSizeDialog, setShowCanvasSizeDialog] = useState(false);
  const [showPageExportDialog, setShowPageExportDialog] = useState(false);
  const [showExportDialog, setShowExportDialog] = useState(false);
  const [showKeymapDialog, setShowKeymapDialog] = useState(false);
  const [showSettingsDialog, setShowSettingsDialog] = useState(false);
  const [showHelpDialog, setShowHelpDialog] = useState(false);
  const [showInputLogDialog, setShowInputLogDialog] = useState(false);
  const [showAlignDialog, setShowAlignDialog] = useState(false);
  const [showAutoActionDialog, setShowAutoActionDialog] = useState(false);
  const [showQuickAccessDialog, setShowQuickAccessDialog] = useState(false);
  const [showWorkspaceDialog, setShowWorkspaceDialog] = useState(false);
  const workspaces = useAutomationStore((state) => state.workspaces);
  // 記録中であることを画面に出しておく。付けっぱなしに気づけるようにするため
  const [, setLogTick] = useState(0);
  const [markedStroke, setMarkedStroke] = useState<number | null>(null);
  useEffect(() => inputLog.subscribe(() => setLogTick((value) => value + 1)), []);
  // 押したあとの表示は少しだけ残す。押せたことが分かればよい
  useEffect(() => {
    if (markedStroke === null) {
      return;
    }
    const timer = setTimeout(() => setMarkedStroke(null), 2000);
    return () => clearTimeout(timer);
  }, [markedStroke]);
  const [adjustMode, setAdjustMode] = useState<'bc' | 'hsv' | 'levels' | 'curve' | null>(null);
  const [filterMode, setFilterMode] = useState<FilterKind | null>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [showPluginDialog, setShowPluginDialog] = useState(false);
  const [runningPlugin, setRunningPlugin] = useState<PluginManifest | null>(null);
  const plugins = usePaintStore((state) => state.plugins);

  useEffect(() => {
    if (!openMenu) {
      return;
    }
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (menuBarRef.current && !menuBarRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsidePress);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePress);
  }, [openMenu]);

  // Ctrl/Cmd+S は、ブラウザのページ保存ではなく画像書き出しに使う
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 's' || !(event.ctrlKey || event.metaKey) || event.altKey) {
        return;
      }
      event.preventDefault();
      if (event.repeat) {
        return;
      }
      setOpenMenu(null);
      setShowExportDialog(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 選択範囲を囲む四角形の大きさに用紙を切り詰める
  const cropToSelection = () => {
    const state = usePaintStore.getState();
    if (!state.selection) {
      return;
    }
    const rect = clampCropRect(state.selection.bounds, {
      width: state.docWidth,
      height: state.docHeight,
    });
    if (!rect) {
      alert('切り抜ける範囲がありません');
      return;
    }
    if (rect.width === state.docWidth && rect.height === state.docHeight) {
      return;
    }
    state.setSelection(null);
    applyCanvasGeometry(
      '選択範囲でトリミング',
      { width: rect.width, height: rect.height },
      { x: -rect.x, y: -rect.y },
    );
  };

  const saveProjectFile = () => {
    const state = usePaintStore.getState();
    // 見ているページの絵は docWidth・layers 側が最新なので、書き戻してから保存する
    const snapshot = activePageSnapshot();
    const pages = state.pages.map((page) =>
      snapshot && page.id === snapshot.id ? snapshot : page,
    );
    downloadBlob(serializeProject(pages, state.activePageId), 'artwork.illust');
  };

  const openProjectFile = async (file: File) => {
    try {
      const restored = await deserializeProject(await file.text());
      usePaintStore
        .getState()
        .setPages(restored.pages, restored.pages[restored.activePageIndex]?.id);
      history.clear();
    } catch (error) {
      const reason = error instanceof InvalidProjectFileError ? error.message : String(error);
      alert(`プロジェクトを読み込めませんでした (${file.name})\n${reason}`);
    }
  };

  // 知らせはキャンバスの隅に出る。メニューから操作したときも同じ場所に出す
  const notify = (message: string) => usePaintStore.getState().showNotice(message);

  // 取り込みも貼り付けも、置き方は同じにしたいので共通の処理へ渡す
  const importImage = async (file: File) => {
    try {
      await addImageLayer(file, file.name.replace(/\.[^.]+$/, '') || '画像');
    } catch (error) {
      alert(`画像を読み込めませんでした (${file.name})\n${String(error)}`);
    }
  };

  const exportSvg = () => {
    const svg = buildVectorSvg();
    if (!svg) {
      alert('書き出せるベクターレイヤーがありません');
      return;
    }
    void downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), 'artwork.svg');
  };

  const importSvg = async (file: File) => {
    try {
      importSvgAsVectorLayer(await file.text(), file.name.replace(/\.svg$/i, '') || 'SVG');
    } catch (error) {
      alert(`SVG を読み込めませんでした (${file.name})\n${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const exportPsd = () => {
    const { docWidth, docHeight, layers: allLayers } = usePaintStore.getState();
    const layers = allLayers.filter((layer) => !layer.excludeFromExport);
    const buffer = buildPsd(docWidth, docHeight, layers);
    downloadBlob(new Blob([buffer], { type: 'image/vnd.adobe.photoshop' }), 'artwork.psd');
  };

  const openPsd = async (file: File) => {
    try {
      const imported = importPsd(await file.arrayBuffer());
      usePaintStore.getState().setDocument(imported.width, imported.height, imported.layers);
      history.clear();
      if (imported.skipped.length > 0) {
        alert(`対応していないレイヤーを読み飛ばしました:\n${imported.skipped.join('\n')}`);
      }
    } catch (error) {
      alert(`PSD を読み込めませんでした (${file.name})\n${String(error)}`);
    }
  };

  const openAbr = async (files: File[]) => {
    const added: BrushPreset[] = [];
    const failed: string[] = [];
    for (const file of files) {
      try {
        const baseName = file.name.replace(/\.abr$/i, '');
        for (const brush of parseAbr(await file.arrayBuffer(), baseName)) {
          added.push({
            id: crypto.randomUUID(),
            name: brush.name,
            tip: tipToCanvas(brush),
            spacingRatio: brush.spacing / 100,
            builtin: false,
            category: 'imported',
          });
        }
      } catch (error) {
        const reason = error instanceof UnsupportedAbrError ? error.message : String(error);
        failed.push(`${file.name}: ${reason}`);
      }
    }
    if (added.length > 0) {
      usePaintStore.getState().addBrushes(added);
      void saveBrushes(usePaintStore.getState().brushes);
    }
    if (failed.length > 0) {
      alert(`読み込めなかった ABR:\n${failed.join('\n')}`);
    }
  };

  const menus: MenuDefinition[] = [
    {
      title: 'ファイル',
      items: [
        { label: '新規...', action: () => setShowNewDialog(true) },
        { label: 'プロジェクトを開く...', action: () => projectInputRef.current?.click() },
        { label: 'プロジェクト保存', action: saveProjectFile },
        'separator',
        { label: 'PSD を開く...', action: () => psdInputRef.current?.click() },
        { label: 'PSD 書き出し', action: exportPsd },
        { label: '画像書き出し (PNG / JPEG)... (Ctrl+S)', action: () => setShowExportDialog(true) },
        'separator',
        { label: '画像を取り込み (PNG / JPEG)...', action: () => imageInputRef.current?.click() },
        { label: 'ABR 読み込み...', action: () => abrInputRef.current?.click() },
        'separator',
        { label: 'SVG を読み込み（ベクターレイヤー）...', action: () => svgInputRef.current?.click() },
        { label: 'SVG 書き出し（ベクターレイヤー）', action: exportSvg },
      ],
    },
    {
      title: '編集',
      items: [
        { label: '元に戻す', action: () => history.undo(), disabled: !history.canUndo() },
        { label: 'やり直し', action: () => history.redo(), disabled: !history.canRedo() },
        'separator',
        { label: 'コピー (Ctrl+C)', action: () => copySelection(notify) },
        { label: '切り取り (Ctrl+X)', action: () => cutSelection(notify) },
        { label: '貼り付け (Ctrl+V)', action: () => void pasteFromClipboard(notify) },
        'separator',
        { label: '変形 (Ctrl+T)', action: () => usePaintStore.getState().requestTransform() },
        { label: '整列・分布...', action: () => setShowAlignDialog(true) },
        { label: 'オートアクション...', action: () => setShowAutoActionDialog(true) },
        'separator',
        { label: '色調補正: 明るさ・コントラスト...', action: () => setAdjustMode('bc') },
        { label: '色調補正: 色相・彩度・明度...', action: () => setAdjustMode('hsv') },
        { label: '色調補正: レベル補正...', action: () => setAdjustMode('levels') },
        { label: '色調補正: トーンカーブ...', action: () => setAdjustMode('curve') },
        'separator',
        { label: 'フィルター: ガウスぼかし...', action: () => setFilterMode('blur') },
        { label: 'フィルター: シャープ...', action: () => setFilterMode('sharpen') },
        { label: 'フィルター: ノイズ...', action: () => setFilterMode('noise') },
        { label: 'フィルター: モザイク...', action: () => setFilterMode('mosaic') },
        'separator',
        ...plugins.map((plugin) => ({
          label: `${plugin.name}...`,
          action: () => setRunningPlugin(plugin),
        })),
        { label: 'プラグイン...', action: () => setShowPluginDialog(true) },
      ],
    },
    {
      title: 'キャンバス',
      items: [
        { label: 'キャンバスサイズ変更...', action: () => setShowCanvasSizeDialog(true) },
        {
          label: '選択範囲でトリミング',
          action: cropToSelection,
          disabled: selection === null,
        },
      ],
    },
    {
      title: 'ページ',
      items: [
        { label: 'ページを追加', action: addBlankPage },
        { label: 'ページを複製', action: duplicateCurrentPage },
        {
          label: 'ページを削除',
          action: () => void deletePage(activePageId, (message) => window.confirm(message)),
          disabled: pages.length <= 1,
        },
        'separator',
        {
          label: '前のページ',
          action: () => goToNeighborPage(-1),
          disabled: pageIndexOf(pages, activePageId) <= 0,
        },
        {
          label: '次のページ',
          action: () => goToNeighborPage(1),
          disabled: pageIndexOf(pages, activePageId) >= pages.length - 1,
        },
        'separator',
        { label: '全ページを書き出し...', action: () => setShowPageExportDialog(true) },
      ],
    },
    {
      title: 'ウィンドウ',
      items: [
        ...PANEL_TOGGLES.map((panel) => ({
          label: panel.label,
          checked: !hiddenPanels.includes(panel.id),
          action: () => {
            const state = usePaintStore.getState();
            state.setPanelHidden(panel.id, !state.panelLayout.hidden.includes(panel.id));
            void savePanelLayout(usePaintStore.getState().panelLayout);
          },
        })),
        'separator' as const,
        {
          label: 'パネル配置を初期化',
          action: () => {
            usePaintStore.setState({ panelLayout: DEFAULT_PANEL_LAYOUT });
            void savePanelLayout(DEFAULT_PANEL_LAYOUT);
          },
        },
        'separator' as const,
        ...workspaces.map((workspace) => ({
          label: `ワークスペース: ${workspace.name}`,
          action: () => applyWorkspace(workspace),
        })),
        { label: 'ワークスペース登録...', action: () => setShowWorkspaceDialog(true) },
      ],
    },
    {
      title: 'ヘルプ',
      items: [
        { label: '使い方ガイド...', action: () => setShowHelpDialog(true) },
        {
          label: version ? `更新を確認... (v${version})` : '更新を確認...',
          action: () => void checkForUpdate(false, usePaintStore.getState().showNotice),
        },
        'separator',
        {
          label: '入力ログ（不具合報告用）...',
          action: () => setShowInputLogDialog(true),
          checked: inputLog.enabled,
        },
      ],
    },
    {
      title: '設定',
      items: [
        { label: '環境設定...', action: () => setShowSettingsDialog(true) },
        { label: 'ショートカット設定...', action: () => setShowKeymapDialog(true) },
        { label: 'クイックアクセス設定...', action: () => setShowQuickAccessDialog(true) },
      ],
    },
  ];

  return (
    <div className="top-bar" ref={menuBarRef}>
      <span
        className="beta-badge"
        {...hint('ベータ版のため、まれに不具合が発生することがあります')}
      >
        <span className="beta-tag">ベータ版</span>
      </span>
      {inputLog.enabled && (
        <>
          <button
            className="log-rec"
            onClick={() => setShowInputLogDialog(true)}
            {...hint('入力ログを記録中です。押すとコピー・停止できます')}
          >
            ● 記録中 {inputLog.size}
          </button>
          {/*
            線が引けているのに画面に出ない場合、記録の上では成功と区別が付かない。
            どれが失敗だったかは操作した人にしか分からないので、その場で押してもらう。
            ダイアログを開かずに押せる場所に置くのは、開くと canvas から離れて
            記録が操作で埋まってしまうため
          */}
          <button
            className={`log-mark ${markedStroke === null ? '' : 'done'}`}
            onClick={() => setMarkedStroke(inputLog.mark())}
            {...hint('直前の線が画面に出なかったときに押してください')}
          >
            {markedStroke === null ? '今の線が出なかった' : `印を付けました（${markedStroke}本目）`}
          </button>
        </>
      )}
      {menus.map((menu) => (
        <div key={menu.title} className="menu">
          <button
            className={`menu-title ${openMenu === menu.title ? 'open' : ''}`}
            onClick={() => setOpenMenu(openMenu === menu.title ? null : menu.title)}
            onPointerEnter={() => {
              if (openMenu !== null) {
                setOpenMenu(menu.title);
              }
            }}
          >
            {menu.title}
          </button>
          {openMenu === menu.title && (
            <div className="menu-dropdown">
              {menu.items.map((item, itemIndex) =>
                item === 'separator' ? (
                  <div key={`separator-${itemIndex}`} className="menu-separator" />
                ) : (
                  <button
                    key={item.label}
                    className="menu-item"
                    disabled={item.disabled}
                    onClick={() => {
                      setOpenMenu(null);
                      item.action();
                    }}
                  >
                    <span className="menu-check">
                      {item.checked !== undefined && item.checked && (
                        <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
                          <path
                            d="M2 6.5 5 9.5 10 3"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                          />
                        </svg>
                      )}
                    </span>
                    {item.label}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      ))}
      <input
        ref={psdInputRef}
        type="file"
        accept=".psd"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            void openPsd(file);
          }
          event.target.value = '';
        }}
      />
      <input
        ref={svgInputRef}
        type="file"
        accept=".svg,image/svg+xml"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            void importSvg(file);
          }
          event.target.value = '';
        }}
      />
      <input
        ref={projectInputRef}
        type="file"
        accept=".illust,.abrpaint"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            void openProjectFile(file);
          }
          event.target.value = '';
        }}
      />
      <input
        ref={abrInputRef}
        type="file"
        accept=".abr"
        multiple
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          if (files.length > 0) {
            void openAbr(files);
          }
          event.target.value = '';
        }}
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            void importImage(file);
          }
          event.target.value = '';
        }}
      />
      {showNewDialog && <NewDocDialog onClose={() => setShowNewDialog(false)} />}
      {showCanvasSizeDialog && <CanvasSizeDialog onClose={() => setShowCanvasSizeDialog(false)} />}
      {showPageExportDialog && <PageExportDialog onClose={() => setShowPageExportDialog(false)} />}
      {showExportDialog && <ExportImageDialog onClose={() => setShowExportDialog(false)} />}
      {showKeymapDialog && <KeymapDialog onClose={() => setShowKeymapDialog(false)} />}
      {showSettingsDialog && <SettingsDialog onClose={() => setShowSettingsDialog(false)} />}
      {showHelpDialog && <HelpDialog onClose={() => setShowHelpDialog(false)} />}
      {showInputLogDialog && <InputLogDialog onClose={() => setShowInputLogDialog(false)} />}
      {showAlignDialog && <AlignDialog onClose={() => setShowAlignDialog(false)} />}
      {showAutoActionDialog && <AutoActionDialog onClose={() => setShowAutoActionDialog(false)} />}
      {showQuickAccessDialog && (
        <QuickAccessDialog onClose={() => setShowQuickAccessDialog(false)} />
      )}
      {showWorkspaceDialog && <WorkspaceDialog onClose={() => setShowWorkspaceDialog(false)} />}
      {adjustMode && <AdjustDialog mode={adjustMode} onClose={() => setAdjustMode(null)} />}
      {filterMode && <FilterDialog mode={filterMode} onClose={() => setFilterMode(null)} />}
      {showPluginDialog && <PluginManagerDialog onClose={() => setShowPluginDialog(false)} />}
      {runningPlugin && (
        <PluginDialog plugin={runningPlugin} onClose={() => setRunningPlugin(null)} />
      )}
    </div>
  );
}

function SettingsDialog({ onClose }: { onClose: () => void }) {
  const settings = usePaintStore((state) => state.settings);

  const update = (patch: Partial<typeof settings>) => {
    usePaintStore.getState().setSettings(patch);
    void saveSettings(usePaintStore.getState().settings);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <h2 className="dialog-title-row">
          環境設定
          <InfoTip>オフにするとスタンプの縁が補間なしで描かれ、ドット絵向きの硬い線になります。</InfoTip>
        </h2>
        <label className="prop-check">
          <input
            type="checkbox"
            checked={settings.antialias}
            onChange={(event) => update({ antialias: event.target.checked })}
          />
          アンチエイリアス（ブラシ描画・塗りつぶし境界）
        </label>
        <div className="prop-row" style={{ marginTop: 8 }}>
          <label>テーマ</label>
          <select
            className="blend-select"
            value={settings.uiTheme}
            onChange={(event) => update({ uiTheme: event.target.value })}
          >
            <optgroup label="ダーク系">
              {UI_THEMES.filter((theme) => theme.variant === 'dark').map((theme) => (
                <option key={theme.id} value={theme.id}>
                  {theme.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="ライト系">
              {UI_THEMES.filter((theme) => theme.variant === 'light').map((theme) => (
                <option key={theme.id} value={theme.id}>
                  {theme.name}
                </option>
              ))}
            </optgroup>
          </select>
          <InfoTip>
            テキストエディター「Mery」の配色テーマ集から取り込んだ配色を、アプリ全体の色として適用します。
          </InfoTip>
        </div>
        <div className="modal-actions">
          <button className="primary" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}

const TEXT_LAYER_ALERT =
  'テキストレイヤーには使えません。レイヤー一覧の右クリックメニューからラスタライズしてください';
const SOURCE_LAYER_ALERT =
  'べた塗り・画像素材・ファイルオブジェクトレイヤーには使えません。レイヤー一覧の右クリックメニューからラスタライズしてください';

const VECTOR_LAYER_ALERT =
  'ベクターレイヤーには使えません。レイヤー一覧の右クリックメニューからラスタライズしてください';

type AdjustMode = 'bc' | 'hsv' | 'levels' | 'curve';

const ADJUST_TITLES: Record<AdjustMode, string> = {
  bc: '明るさ・コントラスト',
  hsv: '色相・彩度・明度',
  levels: 'レベル補正',
  curve: 'トーンカーブ',
};

function defaultAdjustValues(mode: AdjustMode): number[] {
  if (mode === 'levels') {
    return [0, 255, 1, 0, 255];
  }
  return [0, 0, 0];
}

const DEFAULT_CURVE_POINTS: CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 255, y: 255 },
];

function AdjustDialog({ mode, onClose }: { mode: AdjustMode; onClose: () => void }) {
  const [values, setValues] = useState<number[]>(() => defaultAdjustValues(mode));
  const [curvePoints, setCurvePoints] = useState<CurvePoint[]>(DEFAULT_CURVE_POINTS);
  const sessionRef = useRef<{ layerId: string; original: ImageData } | null>(null);

  useEffect(() => {
    const state = usePaintStore.getState();
    const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
    if (!layer) {
      alert('対象レイヤーがありません');
      onClose();
      return;
    }
    if (isTextLayer(layer)) {
      // 文字を残したまま絵を書き換えると、書き直したときに書き換えが消えてしまう
      alert(TEXT_LAYER_ALERT);
      onClose();
      return;
    }
    if (isVectorLayer(layer)) {
      // 線から描き直すと書き換えが消えてしまうので、先に絵にしてもらう
      alert(VECTOR_LAYER_ALERT);
      onClose();
      return;
    }
    if (isSourceLayer(layer)) {
      alert(SOURCE_LAYER_ALERT);
      onClose();
      return;
    }
    const ctx = layer.canvas.getContext('2d', { willReadFrequently: true })!;
    sessionRef.current = {
      layerId: layer.id,
      original: ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const targetLayer = () => {
    const state = usePaintStore.getState();
    return state.layers.find((entry) => entry.id === sessionRef.current?.layerId) ?? null;
  };

  const applyPreview = (vals: number[], points: CurvePoint[]) => {
    const session = sessionRef.current;
    const layer = targetLayer();
    if (!session || !layer) {
      return;
    }
    const data = new Uint8ClampedArray(session.original.data);
    if (mode === 'bc') {
      applyBrightnessContrast(data, vals[0], vals[1]);
    } else if (mode === 'hsv') {
      applyHsvAdjust(data, vals[0], vals[1], vals[2]);
    } else if (mode === 'levels') {
      applyLevels(data, vals[0], vals[1], vals[2], vals[3], vals[4]);
    } else {
      applyCurve(data, points);
    }
    layer.canvas
      .getContext('2d')!
      .putImageData(new ImageData(data, session.original.width, session.original.height), 0, 0);
    usePaintStore.getState().bumpRevision();
  };

  const restoreOriginal = () => {
    const session = sessionRef.current;
    const layer = targetLayer();
    if (session && layer) {
      layer.canvas.getContext('2d')!.putImageData(session.original, 0, 0);
      usePaintStore.getState().bumpRevision();
    }
  };

  const confirm = () => {
    const session = sessionRef.current;
    const layer = targetLayer();
    if (!session || !layer) {
      onClose();
      return;
    }
    const ctx = layer.canvas.getContext('2d', { willReadFrequently: true })!;
    const rect = { x: 0, y: 0, width: layer.canvas.width, height: layer.canvas.height };
    const adjusted = ctx.getImageData(0, 0, rect.width, rect.height);
    const after = applyAlphaLock(layer.alphaLock, ctx, rect, session.original, adjusted);
    history.push(
      createStrokeEntry('色調補正', layer.canvas, rect, session.original, after, () =>
        usePaintStore.getState().bumpRevision(),
      ),
    );
    usePaintStore.getState().bumpRevision();
    onClose();
  };

  const sliders =
    mode === 'bc'
      ? [
          { label: '明るさ', min: -100, max: 100, step: 1 },
          { label: 'コントラスト', min: -100, max: 100, step: 1 },
        ]
      : mode === 'hsv'
        ? [
            { label: '色相', min: -180, max: 180, step: 1 },
            { label: '彩度', min: -100, max: 100, step: 1 },
            { label: '明度', min: -100, max: 100, step: 1 },
          ]
        : mode === 'levels'
          ? [
              { label: '入力：黒', min: 0, max: 254, step: 1 },
              { label: '入力：白', min: 1, max: 255, step: 1 },
              { label: 'ガンマ', min: 0.1, max: 3, step: 0.01 },
              { label: '出力：黒', min: 0, max: 254, step: 1 },
              { label: '出力：白', min: 1, max: 255, step: 1 },
            ]
          : [];

  const cancel = () => {
    restoreOriginal();
    onClose();
  };

  // 調整値を初期値へ戻す。初期値は何も変えない状態なので、絵も元へ戻る
  const reset = () => {
    const defaults = defaultAdjustValues(mode);
    setValues(defaults);
    setCurvePoints(DEFAULT_CURVE_POINTS);
    applyPreview(defaults, DEFAULT_CURVE_POINTS);
  };

  return (
    <FloatingDialog title={ADJUST_TITLES[mode]} onCancel={cancel}>
      {mode === 'curve' ? (
        <CurveEditor
          points={curvePoints}
          onChange={(points) => {
            setCurvePoints(points);
            applyPreview(values, points);
          }}
        />
      ) : (
        sliders.map((slider, index) => (
          <SliderRow
            key={slider.label}
            label={slider.label}
            min={slider.min}
            max={slider.max}
            step={slider.step}
            value={values[index]}
            onChange={(next) => {
              const nextValues = [...values];
              nextValues[index] = Math.round(next * 100) / 100;
              setValues(nextValues);
              applyPreview(nextValues, curvePoints);
            }}
          />
        ))
      )}
      <div className="modal-actions">
        <button className="aside" onClick={reset} {...hint('調整値を初期値へ戻します')}>
          リセット
        </button>
        <button onClick={cancel}>キャンセル</button>
        <button className="primary" onClick={confirm}>
          OK
        </button>
      </div>
    </FloatingDialog>
  );
}


const FILTER_TITLES: Record<FilterKind, string> = {
  blur: 'ガウスぼかし',
  sharpen: 'シャープ',
  noise: 'ノイズ',
  mosaic: 'モザイク',
};

const FILTER_SLIDER: Record<FilterKind, { label: string; min: number; max: number; unit: string }> = {
  blur: { label: '半径', min: 1, max: 100, unit: 'px' },
  sharpen: { label: '強さ', min: 0, max: 200, unit: '%' },
  noise: { label: '量', min: 0, max: 100, unit: '%' },
  mosaic: { label: 'ブロックサイズ', min: 2, max: 100, unit: 'px' },
};

const FILTER_DEFAULTS: Record<FilterKind, number> = {
  blur: 8,
  sharpen: 50,
  noise: 20,
  mosaic: 12,
};

function FilterDialog({ mode, onClose }: { mode: FilterKind; onClose: () => void }) {
  const [value, setValue] = useState(FILTER_DEFAULTS[mode]);
  const hasSelection = usePaintStore((state) => state.selection !== null);
  const sessionRef = useRef<{
    layerId: string;
    original: ImageData;
    selection: ReturnType<typeof usePaintStore.getState>['selection'];
  } | null>(null);
  const runnerRef = useRef<FilterRunner | null>(null);

  useEffect(() => {
    const state = usePaintStore.getState();
    const layer = state.layers.find((entry) => entry.id === state.activeLayerId);
    if (!layer) {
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
      alert(VECTOR_LAYER_ALERT);
      onClose();
      return;
    }
    if (isSourceLayer(layer)) {
      alert(SOURCE_LAYER_ALERT);
      onClose();
      return;
    }
    const ctx = layer.canvas.getContext('2d', { willReadFrequently: true })!;
    const original = ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
    sessionRef.current = { layerId: layer.id, original, selection: state.selection };

    // 掛けるのは別の糸に任せる。スライダーを動かしている間、画面が止まらない
    const runner = new FilterRunner();
    runner.setSource(original, state.selection);
    runner.onDone(paint);
    runnerRef.current = runner;
    // 開いた時点の見た目を作る
    runner.request(mode, FILTER_DEFAULTS[mode]);
    return () => runner.dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const targetLayer = () => {
    const state = usePaintStore.getState();
    return state.layers.find((entry) => entry.id === sessionRef.current?.layerId) ?? null;
  };

  /** できあがった画素を絵に載せる */
  function paint(result: Uint8ClampedArray): void {
    const session = sessionRef.current;
    const layer = targetLayer();
    if (!session || !layer) {
      return;
    }
    const ctx = layer.canvas.getContext('2d')!;
    const target = ctx.getImageData(0, 0, session.original.width, session.original.height);
    target.data.set(result);
    ctx.putImageData(target, 0, 0);
    // ロック中はぼかしなどが透明部分へにじまないよう、元の透明度へ戻す
    applyAlphaLock(layer.alphaLock, ctx, { x: 0, y: 0 }, session.original, target);
    usePaintStore.getState().bumpRevision();
  }

  const applyPreview = (next: number) => {
    runnerRef.current?.request(mode, next);
  };

  const restoreOriginal = () => {
    const session = sessionRef.current;
    const layer = targetLayer();
    if (session && layer) {
      layer.canvas.getContext('2d')!.putImageData(session.original, 0, 0);
      usePaintStore.getState().bumpRevision();
    }
  };

  const confirm = () => {
    const session = sessionRef.current;
    const layer = targetLayer();
    if (!session || !layer) {
      onClose();
      return;
    }
    const ctx = layer.canvas.getContext('2d', { willReadFrequently: true })!;
    const rect = { x: 0, y: 0, width: layer.canvas.width, height: layer.canvas.height };
    const after = ctx.getImageData(0, 0, rect.width, rect.height);
    history.push(
      createStrokeEntry(`フィルター: ${FILTER_TITLES[mode]}`, layer.canvas, rect, session.original, after, () =>
        usePaintStore.getState().bumpRevision(),
      ),
    );
    usePaintStore.getState().bumpRevision();
    onClose();
  };

  const slider = FILTER_SLIDER[mode];

  const cancel = () => {
    restoreOriginal();
    onClose();
  };

  const reset = () => {
    setValue(FILTER_DEFAULTS[mode]);
    applyPreview(FILTER_DEFAULTS[mode]);
  };

  return (
    <FloatingDialog
      title={
        <>
          {FILTER_TITLES[mode]}
          {hasSelection && <InfoTip>選択範囲内のみに適用されます。</InfoTip>}
        </>
      }
      onCancel={cancel}
    >
      <SliderRow
        label={slider.label}
        min={slider.min}
        max={slider.max}
        unit={slider.unit}
        value={value}
        onChange={(next) => {
          setValue(next);
          applyPreview(next);
        }}
      />
      <div className="modal-actions">
        <button className="aside" onClick={reset} {...hint('調整値を初期値へ戻します')}>
          リセット
        </button>
        <button onClick={cancel}>キャンセル</button>
        <button className="primary" onClick={confirm}>
          OK
        </button>
      </div>
    </FloatingDialog>
  );
}

/**
 * 用紙の大きさを変え、今ある絵を offset の位置へ置き直す。
 * トリミングも「小さい用紙に負の位置で置き直す」ことなので、同じ処理で扱える。
 *
 * レイヤーの中身は差分では戻せないので、前後のレイヤー一式をそのまま持って
 * 入れ替える。元に戻すときは古いほうを差し直す
 */
function applyCanvasGeometry(
  label: string,
  size: { width: number; height: number },
  offset: { x: number; y: number },
): void {
  const state = usePaintStore.getState();
  const before = {
    width: state.docWidth,
    height: state.docHeight,
    layers: state.layers,
    activeLayerId: state.activeLayerId,
  };
  const layers = state.layers.map((layer) => {
    const canvas = createLayerCanvas(size.width, size.height);
    canvas.getContext('2d')!.drawImage(layer.canvas, offset.x, offset.y);
    // マスクは白が「見える」なので、広げた部分は白で埋めてから元のマスクを重ねる
    const mask = layer.mask ? createMaskCanvas(size.width, size.height) : null;
    if (mask && layer.mask) {
      mask.getContext('2d')!.drawImage(layer.mask, offset.x, offset.y);
    }
    // ベクターレイヤーの線も絵と同じだけずらす。ずらさないと次に描き直したとき位置が戻る
    const vector = layer.vector ? translateVectorContent(layer.vector, offset.x, offset.y) : layer.vector;
    return { ...layer, canvas, mask, vector };
  });
  const after = { width: size.width, height: size.height, layers, activeLayerId: state.activeLayerId };

  const swapTo = (target: typeof before) => {
    usePaintStore
      .getState()
      .setPageContent(target.width, target.height, target.layers, target.activeLayerId);
  };
  swapTo(after);
  history.push({
    label,
    // 前後どちらのレイヤー一式も抱えたままになる
    bytes:
      (before.width * before.height + size.width * size.height) * 4 * Math.max(1, layers.length),
    undo: () => swapTo(before),
    redo: () => swapTo(after),
  });
}

function KeymapDialog({ onClose }: { onClose: () => void }) {
  const keymap = usePaintStore((state) => state.keymap);
  const [capturing, setCapturing] = useState<KeyAction | null>(null);

  useEffect(() => {
    if (!capturing) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setCapturing(null);
        return;
      }
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        usePaintStore.getState().setKeyBinding(capturing, event.key);
        void saveKeymap(usePaintStore.getState().keymap);
      }
      setCapturing(null);
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [capturing]);

  const resetAll = () => {
    usePaintStore.getState().setKeymap({ ...DEFAULT_KEYMAP });
    void saveKeymap(DEFAULT_KEYMAP);
    setCapturing(null);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal keymap-modal" onClick={(event) => event.stopPropagation()}>
        <h2 className="dialog-title-row">
          ショートカット設定
          <InfoTip>
            固定: Ctrl+Z 元に戻す / Ctrl+Shift+Z・Ctrl+Y やり直し / Ctrl+T 変形 / Ctrl+A 全選択 /
            Ctrl+D 選択解除 / Ctrl+S 画像書き出し / Space 移動
          </InfoTip>
        </h2>
        {KEY_ACTION_LABELS.map((entry) => (
          <div key={entry.action} className="keymap-row">
            <span className="keymap-label">{entry.label}</span>
            <span className="keymap-key">
              {capturing === entry.action ? 'キーを入力...' : keymap[entry.action] || '未割当'}
            </span>
            <button onClick={() => setCapturing(entry.action)}>変更</button>
          </div>
        ))}
        <div className="modal-actions">
          <button onClick={resetAll}>初期値に戻す</button>
          <button className="primary" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}

function ExportImageDialog({ onClose }: { onClose: () => void }) {
  const [format, setFormat] = useState<'png' | 'jpeg'>('png');
  const [quality, setQuality] = useState(90);

  const buildBlob = async () => {
    const { docWidth, docHeight, layers: allLayers } = usePaintStore.getState();
    const layers = allLayers.filter((layer) => !layer.excludeFromExport);
    const isJpeg = format === 'jpeg';
    const blob = await compositeImage(docWidth, docHeight, layers, {
      type: isJpeg ? 'image/jpeg' : 'image/png',
      quality: isJpeg ? quality / 100 : undefined,
      background: isJpeg ? '#ffffff' : undefined,
    });
    return { blob, filename: isJpeg ? 'artwork.jpg' : 'artwork.png' };
  };

  const exportImage = async () => {
    const { blob, filename } = await buildBlob();
    downloadBlob(blob, filename);
    onClose();
  };

  const shareImage = async () => {
    const { blob, filename } = await buildBlob();
    const file = new File([blob], filename, { type: blob.type });
    if (!navigator.canShare?.({ files: [file] })) {
      alert('この環境は共有保存に対応していません。「ダウンロード」を使ってください。');
      return;
    }
    try {
      await navigator.share({ files: [file] });
      onClose();
    } catch (error) {
      if ((error as DOMException).name !== 'AbortError') {
        alert(`共有に失敗しました\n${String(error)}`);
      }
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <h2 className="dialog-title-row">
          画像書き出し
          {format === 'jpeg' && <InfoTip>透明部は白背景に合成されます</InfoTip>}
        </h2>
        <div className="prop-row">
          <label>形式</label>
          <label className="prop-check" style={{ marginBottom: 0 }}>
            <input
              type="radio"
              name="export-format"
              checked={format === 'png'}
              onChange={() => setFormat('png')}
            />
            PNG
          </label>
          <label className="prop-check" style={{ marginBottom: 0 }}>
            <input
              type="radio"
              name="export-format"
              checked={format === 'jpeg'}
              onChange={() => setFormat('jpeg')}
            />
            JPEG
          </label>
        </div>
        {format === 'jpeg' && (
          <SliderRow
            label="品質"
            min={1}
            max={100}
            value={quality}
            onChange={(next) => setQuality(next)}
          />
        )}
        <div className="modal-actions">
          <button onClick={onClose}>キャンセル</button>
          <button onClick={() => void shareImage()} {...hint('iOS では写真アルバムへ保存できます')}>
            共有 / アルバム保存
          </button>
          <button className="primary" onClick={() => void exportImage()}>
            ダウンロード
          </button>
        </div>
      </div>
    </div>
  );
}

function SizePreview({ width, height }: { width: number; height: number }) {
  // 用紙のかたちを見た目で示す。長辺を一定の高さにそろえて、
  // 縦横の比だけが分かるようにする
  const longest = Math.max(width, height, 1);
  const boxWidth = Math.round((width / longest) * 92);
  const boxHeight = Math.round((height / longest) * 92);
  return (
    <div className="size-preview">
      <div className="size-preview-frame" style={{ width: boxWidth, height: boxHeight }} />
      <div className="size-preview-text">
        <strong>
          {width} × {height} px
        </strong>
        <span>比率 {describeRatio(width, height)}</span>
      </div>
    </div>
  );
}

function NewDocDialog({ onClose }: { onClose: () => void }) {
  const [presetId, setPresetId] = useState('a4');
  const [dpi, setDpi] = useState<number>(DEFAULT_DPI);
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [widthText, setWidthText] = useState('');
  const [heightText, setHeightText] = useState('');

  const parseSize = (text: string, fallback: number) => {
    // 全角の数字を半角に直してから読み取る。数字として読めなければ既定の大きさにする
    const normalized = text.replace(/[０-９]/g, (char) =>
      String.fromCharCode(char.charCodeAt(0) - 0xfee0),
    );
    const value = parseInt(normalized, 10);
    if (!Number.isFinite(value) || value < 1) {
      return fallback;
    }
    return Math.min(CANVAS_SIZE_LIMIT, value);
  };

  const preset = PAPER_PRESETS.find((entry) => entry.id === presetId) ?? null;
  // 規格から求めた大きさを既定にし、数値を直接いじったときはそちらを優先する
  const fromPreset = preset
    ? presetToPixels(preset, dpi, orientation)
    : { width: 1600, height: 1200 };
  const size = clampCanvasSize({
    width: widthText === '' ? fromPreset.width : parseSize(widthText, fromPreset.width),
    height: heightText === '' ? fromPreset.height : parseSize(heightText, fromPreset.height),
  });

  const choosePreset = (id: string) => {
    const next = PAPER_PRESETS.find((entry) => entry.id === id);
    setPresetId(id);
    // 規格を選び直したら、手で入れた数値は捨てて規格の大きさに戻す
    setWidthText('');
    setHeightText('');
    // フル HD のように本来横で使うものは、選んだ時点でその向きにする
    if (next) {
      setOrientation(naturalOrientation(next));
    }
  };

  const swapOrientation = (next: 'portrait' | 'landscape') => {
    setOrientation(next);
    if (widthText !== '' || heightText !== '') {
      setWidthText(String(size.height));
      setHeightText(String(size.width));
    }
  };

  const create = () => {
    try {
      const paper = createLayer('用紙', size.width, size.height, '#ffffff');
      const drawing = createLayer('レイヤー 1', size.width, size.height);
      usePaintStore.getState().setDocument(size.width, size.height, [paper, drawing], drawing.id);
      history.clear();
      onClose();
    } catch (error) {
      alert(`キャンバスを作成できませんでした\n${String(error)}`);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal new-doc-modal" onClick={(event) => event.stopPropagation()}>
        <h2>新規キャンバス</h2>
        {(['print', 'screen'] as const).map((group) => (
          <div key={group} className="preset-group">
            <div className="preset-group-label">{PAPER_GROUP_LABELS[group]}</div>
            <div className="preset-grid">
              {PAPER_PRESETS.filter((entry) => entry.group === group).map((entry) => {
                // 一覧では規格そのものの向きで見せる。向きの切り替えは選んだあとに効く
                const entrySize = presetToPixels(entry, dpi, naturalOrientation(entry));
                return (
                  <button
                    key={entry.id}
                    className={entry.id === presetId ? 'active' : ''}
                    onClick={() => choosePreset(entry.id)}
                    {...hint(
                      entry.mm
                        ? `${entry.mm.width} × ${entry.mm.height} mm${entry.note ? ` / ${entry.note}` : ''}`
                        : `${entry.px!.width} × ${entry.px!.height} px${entry.note ? ` / ${entry.note}` : ''}`,
                    )}
                  >
                    {/* かたちを添えて、選ぶ前から縦横の比が分かるようにする */}
                    <span
                      className="preset-shape"
                      style={{
                        width: Math.max(6, Math.round((entrySize.width / Math.max(entrySize.width, entrySize.height)) * 22)),
                        height: Math.max(6, Math.round((entrySize.height / Math.max(entrySize.width, entrySize.height)) * 22)),
                      }}
                    />
                    <span className="preset-name">{entry.name}</span>
                    <span className="preset-ratio">{describeRatio(entrySize.width, entrySize.height)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <div className="prop-row">
          <label>向き</label>
          <div className="shape-kind-row" style={{ flex: 1, gridTemplateColumns: 'repeat(2, 1fr)' }}>
            <button
              className={orientation === 'portrait' ? 'active' : ''}
              onClick={() => swapOrientation('portrait')}
            >
              縦
            </button>
            <button
              className={orientation === 'landscape' ? 'active' : ''}
              onClick={() => swapOrientation('landscape')}
            >
              横
            </button>
          </div>
        </div>
        {preset?.mm && (
          <div className="prop-row">
            <label>解像度</label>
            <select
              className="blend-select"
              value={dpi}
              onChange={(event) => {
                setDpi(Number(event.target.value));
                setWidthText('');
                setHeightText('');
              }}
            >
              {DPI_CHOICES.map((choice) => (
                <option key={choice} value={choice}>
                  {choice} dpi
                </option>
              ))}
            </select>
            <InfoTip>
              印刷用の原稿では 350 dpi がよく指定されます。数値が大きいほど細かく描けますが、
              その分だけ重くなります。
            </InfoTip>
          </div>
        )}
        <div className="prop-row">
          <label>幅 (px)</label>
          <input
            type="number"
            inputMode="numeric"
            value={widthText === '' ? size.width : widthText}
            min={1}
            max={CANVAS_SIZE_LIMIT}
            onChange={(event) => setWidthText(event.target.value)}
          />
        </div>
        <div className="prop-row">
          <label>高さ (px)</label>
          <input
            type="number"
            inputMode="numeric"
            value={heightText === '' ? size.height : heightText}
            min={1}
            max={CANVAS_SIZE_LIMIT}
            onChange={(event) => setHeightText(event.target.value)}
          />
        </div>
        <SizePreview width={size.width} height={size.height} />
        <div className="modal-actions">
          <button onClick={onClose}>キャンセル</button>
          <button className="primary" onClick={create}>
            作成
          </button>
        </div>
      </div>
    </div>
  );
}

function PageExportDialog({ onClose }: { onClose: () => void }) {
  const pages = usePaintStore((state) => state.pages);
  const [format, setFormat] = useState<PageExportFormat>('png');
  const [target, setTarget] = useState<'zip' | 'pdf'>('zip');
  const [quality, setQuality] = useState(90);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      // 見ているページの中身は store 側が最新なので、書き出す前に取り込む
      const snapshot = activePageSnapshot();
      const all = pages.map((page) => (snapshot && page.id === snapshot.id ? snapshot : page));
      const options = { format, quality };
      if (target === 'pdf') {
        downloadBlob(await buildPagesPdf(all, options), 'pages.pdf');
      } else {
        downloadBlob(await buildPagesZip(all, options), 'pages.zip');
      }
      onClose();
    } catch (error) {
      alert(`書き出せませんでした\n${String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <h2 className="dialog-title-row">
          全ページを書き出し
          <InfoTip>ページ一覧の並び順で、1 から始まる連番を付けて書き出します。</InfoTip>
        </h2>
        <div className="prop-row">
          <label>まとめ方</label>
          <div className="shape-kind-row" style={{ flex: 1, gridTemplateColumns: 'repeat(2, 1fr)' }}>
            <button className={target === 'zip' ? 'active' : ''} onClick={() => setTarget('zip')}>
              ZIP（画像）
            </button>
            <button className={target === 'pdf' ? 'active' : ''} onClick={() => setTarget('pdf')}>
              PDF（1 冊）
            </button>
          </div>
        </div>
        <div className="prop-row">
          <label>形式</label>
          <label className="prop-check" style={{ marginBottom: 0 }}>
            <input
              type="radio"
              name="page-export-format"
              checked={format === 'png'}
              onChange={() => setFormat('png')}
            />
            PNG
          </label>
          <label className="prop-check" style={{ marginBottom: 0 }}>
            <input
              type="radio"
              name="page-export-format"
              checked={format === 'jpeg'}
              onChange={() => setFormat('jpeg')}
            />
            JPEG
          </label>
        </div>
        {format === 'jpeg' && (
          <SliderRow label="品質" min={1} max={100} value={quality} onChange={setQuality} />
        )}
        <div className="size-preview">
          <div className="size-preview-text">
            <strong>{pages.length} ページ</strong>
            <span>
              {target === 'pdf'
                ? 'pages.pdf'
                : `pages.zip（${pageFileName(0, pages.length, format === 'jpeg' ? 'jpg' : 'png')} 〜）`}
            </span>
          </div>
        </div>
        <div className="modal-actions">
          <button onClick={onClose} disabled={busy}>
            キャンセル
          </button>
          <button className="primary" onClick={() => void run()} disabled={busy}>
            {busy ? '書き出し中...' : '書き出し'}
          </button>
        </div>
      </div>
    </div>
  );
}

const ANCHOR_ROWS: AnchorY[] = ['top', 'middle', 'bottom'];
const ANCHOR_COLUMNS: AnchorX[] = ['left', 'center', 'right'];

function CanvasSizeDialog({ onClose }: { onClose: () => void }) {
  const docWidth = usePaintStore((state) => state.docWidth);
  const docHeight = usePaintStore((state) => state.docHeight);
  const [widthText, setWidthText] = useState(String(docWidth));
  const [heightText, setHeightText] = useState(String(docHeight));
  const [anchor, setAnchor] = useState<CanvasAnchor>(CENTER_ANCHOR);

  const size = clampCanvasSize({
    width: Number(widthText) || docWidth,
    height: Number(heightText) || docHeight,
  });
  const shrinking = size.width < docWidth || size.height < docHeight;

  const apply = () => {
    if (size.width === docWidth && size.height === docHeight) {
      onClose();
      return;
    }
    const offset = anchorOffset({ width: docWidth, height: docHeight }, size, anchor);
    applyCanvasGeometry('キャンバスサイズ変更', size, offset);
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <h2>キャンバスサイズ変更</h2>
        <div className="prop-row">
          <label>幅 (px)</label>
          <input
            type="number"
            inputMode="numeric"
            value={widthText}
            min={1}
            max={CANVAS_SIZE_LIMIT}
            onChange={(event) => setWidthText(event.target.value)}
          />
        </div>
        <div className="prop-row">
          <label>高さ (px)</label>
          <input
            type="number"
            inputMode="numeric"
            value={heightText}
            min={1}
            max={CANVAS_SIZE_LIMIT}
            onChange={(event) => setHeightText(event.target.value)}
          />
        </div>
        <div className="prop-row" style={{ alignItems: 'flex-start' }}>
          <label>基準</label>
          <div className="anchor-grid">
            {ANCHOR_ROWS.map((row) =>
              ANCHOR_COLUMNS.map((column) => (
                <button
                  key={`${row}-${column}`}
                  className={anchor.x === column && anchor.y === row ? 'active' : ''}
                  onClick={() => setAnchor({ x: column, y: row })}
                  aria-label={`基準 ${row} ${column}`}
                />
              )),
            )}
          </div>
          <InfoTip>
            今ある絵を新しい用紙のどこに残すかを選びます。小さくしたときは、
            反対側からはみ出した部分が切り落とされます。
          </InfoTip>
        </div>
        <SizePreview width={size.width} height={size.height} />
        {shrinking && <div className="dialog-warning">用紙からはみ出した部分は切り落とされます。</div>}
        <div className="modal-actions">
          <button onClick={onClose}>キャンセル</button>
          <button className="primary" onClick={apply}>
            変更
          </button>
        </div>
      </div>
    </div>
  );
}
