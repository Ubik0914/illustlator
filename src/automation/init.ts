import { useAutomationStore } from '@/state/automationStore';
import { loadAutoActions, loadQuickAccess, loadWorkspaces } from '@/storage/persistence';

/** 起動時に、しまっておいたオートアクション・クイックアクセス・ワークスペースを読み込む */
export function loadAutomationState(): void {
  void loadAutoActions().then((actions) => useAutomationStore.getState().setAutoActions(actions));
  void loadQuickAccess().then((items) => {
    if (items) {
      useAutomationStore.getState().setQuickAccess(items);
    }
  });
  void loadWorkspaces().then((workspaces) => useAutomationStore.getState().setWorkspaces(workspaces));
}
