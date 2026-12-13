'use client';

import { useState } from 'react';
import { usePaintStore } from '@/state/store';
import { useAutomationStore } from '@/state/automationStore';
import {
  cleanWorkspaceName,
  removeWorkspace,
  upsertWorkspace,
  WORKSPACE_NAME_MAX,
  type Workspace,
} from '@/automation/workspace';
import {
  normalizePanelLayout,
  normalizeSettings,
  savePanelLayout,
  saveQuickAccess,
  saveSettings,
  saveWorkspaces,
} from '@/storage/persistence';
import { InfoTip } from '@/components/InfoTip';

/** しまっておいた画面の組み方に切り替える。メニューからも直接呼ぶ */
export function applyWorkspace(workspace: Workspace): void {
  const paint = usePaintStore.getState();
  const layout = normalizePanelLayout(workspace.panelLayout);
  const settings = normalizeSettings(workspace.settings);
  paint.setPanelLayout(layout);
  paint.setSettings(settings);
  useAutomationStore.getState().setQuickAccess(workspace.quickAccess);
  void savePanelLayout(layout);
  void saveSettings(settings);
  void saveQuickAccess(workspace.quickAccess);
  paint.showNotice(`ワークスペース「${workspace.name}」に切り替えました`);
}

function persist(workspaces: Workspace[]): void {
  useAutomationStore.getState().setWorkspaces(workspaces);
  void saveWorkspaces(workspaces);
}

/** パネルの並び・幅・表示と環境設定、クイックアクセスの並びに名前を付けて登録する窓 */
export function WorkspaceDialog({ onClose }: { onClose: () => void }) {
  const workspaces = useAutomationStore((state) => state.workspaces);
  const [name, setName] = useState('');
  const cleanName = cleanWorkspaceName(name);

  const register = () => {
    if (!cleanName) {
      return;
    }
    if (
      workspaces.some((workspace) => workspace.name === cleanName) &&
      !window.confirm(`「${cleanName}」を今の画面の組み方で上書きしますか？`)
    ) {
      return;
    }
    const paint = usePaintStore.getState();
    persist(
      upsertWorkspace(
        workspaces,
        {
          name: cleanName,
          panelLayout: paint.panelLayout,
          settings: paint.settings,
          quickAccess: useAutomationStore.getState().quickAccess,
        },
        () => crypto.randomUUID(),
      ),
    );
    setName('');
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal workspace-modal" onClick={(event) => event.stopPropagation()}>
        <h2 className="dialog-title-row">
          ワークスペース
          <InfoTip>
            パネルの並び・幅・表示と環境設定、クイックアクセスの並びを名前を付けて登録します。
            同じ名前で登録すると上書きします
          </InfoTip>
        </h2>
        <div className="workspace-row">
          <input
            type="text"
            value={name}
            maxLength={WORKSPACE_NAME_MAX}
            placeholder="名前"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                register();
              }
            }}
          />
          <button className="primary" disabled={!cleanName} onClick={register}>
            今の画面を登録
          </button>
        </div>
        <div className="workspace-list">
          {workspaces.length === 0 && <div className="quick-empty">登録したワークスペースはありません</div>}
          {workspaces.map((workspace) => (
            <div key={workspace.id} className="workspace-row">
              <span className="workspace-name">{workspace.name}</span>
              <button onClick={() => applyWorkspace(workspace)}>切り替え</button>
              <button
                onClick={() => {
                  if (window.confirm(`「${workspace.name}」を削除しますか？`)) {
                    persist(removeWorkspace(workspaces, workspace.id));
                  }
                }}
              >
                削除
              </button>
            </div>
          ))}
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
