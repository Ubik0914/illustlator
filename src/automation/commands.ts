import { usePaintStore, type ToolId } from '@/state/store';
import { useAutomationStore } from '@/state/automationStore';
import { history } from '@/history/history';
import { fullSelection, invertSelection } from '@/engine/selection';
import { copySelection, cutSelection, pasteFromClipboard } from '@/project/clipboardActions';
import { addBlankPage, goToNeighborPage } from '@/project/pageActions';
import { alignLayers, distributeLayers } from '@/project/alignActions';
import { ALIGN_LABELS, DISTRIBUTE_LABELS, type AlignKind, type DistributeKind } from '@/engine/align';
import { AUTO_ACTION_PREFIX, appendStep, runSteps, type AutoAction } from '@/automation/macro';

/** クイックアクセスに置けて、オートアクションに記録できる操作 */
export interface AppCommand {
  id: string;
  label: string;
  group: string;
  run: () => void;
}

const notify = (message: string) => usePaintStore.getState().showNotice(message);

const TOOL_LABELS: Array<[ToolId, string]> = [
  ['brush', 'ブラシ'],
  ['eraser', '消しゴム'],
  ['blur', 'ぼかし'],
  ['fill', '塗りつぶし'],
  ['shape', '図形'],
  ['gradient', 'グラデーション'],
  ['text', 'テキスト'],
  ['select', '選択'],
  ['eyedropper', 'スポイト'],
  ['hand', '手のひら'],
];

function changeBrushSize(direction: 1 | -1): void {
  const state = usePaintStore.getState();
  // キーで変えるときと同じ刻みにする
  const step = Math.max(1, Math.round(state.brushSize * 0.1));
  state.setBrushSize(state.brushSize + step * direction);
}

function buildCommands(): AppCommand[] {
  const commands: AppCommand[] = TOOL_LABELS.map(([tool, label]) => ({
    id: `tool:${tool}`,
    label,
    group: 'ツール',
    run: () => usePaintStore.getState().setTool(tool),
  }));
  commands.push(
    { id: 'edit:undo', label: '元に戻す', group: '編集', run: () => history.undo() },
    { id: 'edit:redo', label: 'やり直し', group: '編集', run: () => history.redo() },
    { id: 'edit:copy', label: 'コピー', group: '編集', run: () => copySelection(notify) },
    { id: 'edit:cut', label: '切り取り', group: '編集', run: () => cutSelection(notify) },
    {
      id: 'edit:paste',
      label: '貼り付け',
      group: '編集',
      run: () => void pasteFromClipboard(notify),
    },
    {
      id: 'edit:transform',
      label: '変形',
      group: '編集',
      run: () => usePaintStore.getState().requestTransform(),
    },
    {
      id: 'select:all',
      label: 'すべてを選択',
      group: '選択範囲',
      run: () => {
        const state = usePaintStore.getState();
        state.setSelection(fullSelection(state.docWidth, state.docHeight));
      },
    },
    {
      id: 'select:none',
      label: '選択解除',
      group: '選択範囲',
      run: () => usePaintStore.getState().setSelection(null),
    },
    {
      id: 'select:invert',
      label: '選択範囲を反転',
      group: '選択範囲',
      run: () => {
        const state = usePaintStore.getState();
        if (state.selection) {
          state.setSelection(invertSelection(state.selection, state.docWidth, state.docHeight));
        }
      },
    },
    {
      id: 'brush:sizeDown',
      label: 'ブラシサイズを小さく',
      group: 'ブラシ',
      run: () => changeBrushSize(-1),
    },
    {
      id: 'brush:sizeUp',
      label: 'ブラシサイズを大きく',
      group: 'ブラシ',
      run: () => changeBrushSize(1),
    },
  );
  for (const kind of Object.keys(ALIGN_LABELS) as AlignKind[]) {
    commands.push({
      id: `align:${kind}`,
      label: ALIGN_LABELS[kind],
      group: '整列・分布',
      run: () => alignLayers(kind, notify),
    });
  }
  for (const kind of Object.keys(DISTRIBUTE_LABELS) as DistributeKind[]) {
    commands.push({
      id: `distribute:${kind}`,
      label: DISTRIBUTE_LABELS[kind],
      group: '整列・分布',
      run: () => distributeLayers(kind, notify),
    });
  }
  commands.push(
    { id: 'page:add', label: 'ページを追加', group: 'ページ', run: addBlankPage },
    { id: 'page:prev', label: '前のページ', group: 'ページ', run: () => goToNeighborPage(-1) },
    { id: 'page:next', label: '次のページ', group: 'ページ', run: () => goToNeighborPage(1) },
  );
  return commands;
}

let cachedCommands: AppCommand[] | null = null;

export function listCommands(): AppCommand[] {
  cachedCommands ??= buildCommands();
  return cachedCommands;
}

export function findCommand(id: string): AppCommand | undefined {
  return listCommands().find((command) => command.id === id);
}

/** 画面に出す名前。消えた操作・オートアクションは null */
export function commandLabel(id: string): string | null {
  if (id.startsWith(AUTO_ACTION_PREFIX)) {
    const actionId = id.slice(AUTO_ACTION_PREFIX.length);
    const action = useAutomationStore.getState().autoActions.find((entry) => entry.id === actionId);
    return action ? action.name : null;
  }
  return findCommand(id)?.label ?? null;
}

// 再生中・操作の実行中は、道具の切り替えを別に記録しない（同じ操作を 2 回数えないため）
let suppressToolRecord = false;
let playing = false;
let stopToolWatch: (() => void) | null = null;

function record(id: string): void {
  const automation = useAutomationStore.getState();
  if (automation.recording && !playing) {
    automation.setRecording(appendStep(automation.recording, id));
  }
}

/** 操作を 1 つ実行する。記録中なら並びに足す。オートアクションも受け付ける */
export function executeCommand(id: string): void {
  if (id.startsWith(AUTO_ACTION_PREFIX)) {
    const actionId = id.slice(AUTO_ACTION_PREFIX.length);
    const action = useAutomationStore.getState().autoActions.find((entry) => entry.id === actionId);
    if (action) {
      playAutoAction(action);
    }
    return;
  }
  const command = findCommand(id);
  if (!command) {
    return;
  }
  suppressToolRecord = true;
  try {
    command.run();
  } finally {
    suppressToolRecord = false;
  }
  record(id);
}

/** 記録を始める。ツールバーやキーでの道具の切り替えも拾う */
export function startRecording(): void {
  useAutomationStore.getState().setRecording([]);
  stopToolWatch?.();
  stopToolWatch = usePaintStore.subscribe((state, previous) => {
    if (state.tool !== previous.tool && !suppressToolRecord) {
      record(`tool:${state.tool}`);
    }
  });
  notify('オートアクションの記録を始めました');
}

/** 記録を止めて、記録した並びを返す */
export function stopRecording(): string[] {
  stopToolWatch?.();
  stopToolWatch = null;
  const steps = useAutomationStore.getState().recording ?? [];
  useAutomationStore.getState().setRecording(null);
  return steps;
}

export function playAutoAction(action: AutoAction): void {
  if (playing) {
    return;
  }
  playing = true;
  try {
    const { skipped } = runSteps(action.steps, (id) => findCommand(id)?.run);
    if (skipped.length > 0) {
      notify(`「${action.name}」の ${skipped.length} 件の操作を実行できませんでした`);
    }
  } finally {
    playing = false;
  }
}
