import { create } from 'zustand';
import type { AutoAction } from '@/automation/macro';
import type { Workspace } from '@/automation/workspace';

/** クイックアクセスを一度も触っていないときの並び */
export const DEFAULT_QUICK_ACCESS: string[] = [
  'tool:brush',
  'tool:eraser',
  'tool:fill',
  'edit:undo',
  'edit:redo',
  'select:none',
];

/**
 * オートアクション・クイックアクセス・ワークスペースの状態。
 * 絵の状態とは別に持ち、描画まわりの store を太らせない
 */
interface AutomationState {
  workspaces: Workspace[];
  quickAccess: string[];
  autoActions: AutoAction[];
  // 記録中の操作の並び。記録していないときは null
  recording: string[] | null;
  setWorkspaces: (workspaces: Workspace[]) => void;
  setQuickAccess: (items: string[]) => void;
  setAutoActions: (actions: AutoAction[]) => void;
  setRecording: (steps: string[] | null) => void;
}

export const useAutomationStore = create<AutomationState>((set) => ({
  workspaces: [],
  quickAccess: DEFAULT_QUICK_ACCESS,
  autoActions: [],
  recording: null,
  setWorkspaces: (workspaces) => set({ workspaces }),
  setQuickAccess: (items) => set({ quickAccess: items }),
  setAutoActions: (actions) => set({ autoActions: actions }),
  setRecording: (steps) => set({ recording: steps }),
}));
