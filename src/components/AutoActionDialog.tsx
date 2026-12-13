'use client';

import { useState } from 'react';
import { useAutomationStore } from '@/state/automationStore';
import { usePaintStore } from '@/state/store';
import {
  commandLabel,
  executeCommand,
  listCommands,
  playAutoAction,
  startRecording,
  stopRecording,
} from '@/automation/commands';
import { AUTO_ACTION_NAME_MAX, AUTO_ACTION_PREFIX, moveItem, toggleItem } from '@/automation/macro';
import { saveAutoActions, saveQuickAccess } from '@/storage/persistence';
import { InfoTip } from '@/components/InfoTip';
import { tip } from '@/components/tipAttrs';

function describeSteps(steps: string[]): string {
  if (steps.length === 0) {
    return '（操作なし）';
  }
  return steps.map((id) => commandLabel(id) ?? '（不明な操作）').join(' → ');
}

function persist(): void {
  void saveAutoActions(useAutomationStore.getState().autoActions);
}

/** 操作の並びを記録して名前を付け、あとで同じ順に再生するための窓 */
export function AutoActionDialog({ onClose }: { onClose: () => void }) {
  const actions = useAutomationStore((state) => state.autoActions);
  const recording = useAutomationStore((state) => state.recording);
  const quickAccess = useAutomationStore((state) => state.quickAccess);
  const [name, setName] = useState('');
  const [stepToAdd, setStepToAdd] = useState(listCommands()[0]?.id ?? '');

  const commandGroups = Array.from(new Set(listCommands().map((command) => command.group)));

  const saveRecording = () => {
    const steps = stopRecording();
    if (steps.length === 0) {
      usePaintStore.getState().showNotice('操作が記録されていないため、保存しませんでした');
      return;
    }
    const trimmed = name.trim().slice(0, AUTO_ACTION_NAME_MAX);
    const store = useAutomationStore.getState();
    store.setAutoActions([
      ...store.autoActions,
      {
        id: crypto.randomUUID(),
        name: trimmed || `オートアクション ${store.autoActions.length + 1}`,
        steps,
      },
    ]);
    setName('');
    persist();
  };

  const discardRecording = () => {
    stopRecording();
    setName('');
  };

  const removeAction = (id: string) => {
    const store = useAutomationStore.getState();
    store.setAutoActions(store.autoActions.filter((action) => action.id !== id));
    // クイックアクセスに置いていた分も外す
    const pinned = `${AUTO_ACTION_PREFIX}${id}`;
    if (store.quickAccess.includes(pinned)) {
      store.setQuickAccess(store.quickAccess.filter((item) => item !== pinned));
      void saveQuickAccess(useAutomationStore.getState().quickAccess);
    }
    persist();
  };

  const moveAction = (index: number, direction: 1 | -1) => {
    const store = useAutomationStore.getState();
    store.setAutoActions(moveItem(store.autoActions, index, direction));
    persist();
  };

  const togglePin = (id: string) => {
    const store = useAutomationStore.getState();
    store.setQuickAccess(toggleItem(store.quickAccess, `${AUTO_ACTION_PREFIX}${id}`));
    void saveQuickAccess(useAutomationStore.getState().quickAccess);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal auto-action-modal" onClick={(event) => event.stopPropagation()}>
        <h2 className="dialog-title-row">
          オートアクション
          <InfoTip>
            記録中は、クイックアクセスやこの窓から実行した操作と、道具の切り替えを順に記録します。
            保存したオートアクションは、記録した順に操作を実行します
          </InfoTip>
        </h2>
        {recording ? (
          <div className="auto-action-recording">
            <div className="auto-action-steps">
              記録中（{recording.length} 件）: {describeSteps(recording)}
            </div>
            <div className="auto-action-row">
              <select value={stepToAdd} onChange={(event) => setStepToAdd(event.target.value)}>
                {commandGroups.map((group) => (
                  <optgroup key={group} label={group}>
                    {listCommands()
                      .filter((command) => command.group === group)
                      .map((command) => (
                        <option key={command.id} value={command.id}>
                          {command.label}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
              <button onClick={() => executeCommand(stepToAdd)}>実行して記録</button>
            </div>
            <div className="auto-action-row">
              <input
                type="text"
                value={name}
                maxLength={AUTO_ACTION_NAME_MAX}
                placeholder="名前"
                onChange={(event) => setName(event.target.value)}
              />
              <button className="primary" onClick={saveRecording}>
                停止して保存
              </button>
              <button onClick={discardRecording}>破棄</button>
            </div>
          </div>
        ) : (
          <div className="auto-action-row">
            <button className="primary" onClick={startRecording}>
              記録開始
            </button>
          </div>
        )}
        <div className="auto-action-list">
          {actions.length === 0 && <div className="quick-empty">保存したオートアクションはありません</div>}
          {actions.map((action, index) => {
            const pinned = quickAccess.includes(`${AUTO_ACTION_PREFIX}${action.id}`);
            return (
              <div key={action.id} className="auto-action-item">
                <div className="auto-action-head">
                  <span className="auto-action-name">{action.name}</span>
                  <button
                    disabled={recording !== null}
                    onClick={() => playAutoAction(action)}
                    {...tip('再生')}
                  >
                    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                      <path d="M4 3 L12 8 L4 13 Z" fill="currentColor" />
                    </svg>
                  </button>
                  <button
                    className={pinned ? 'active' : ''}
                    onClick={() => togglePin(action.id)}
                    {...tip(pinned ? 'クイックアクセスから外す' : 'クイックアクセスに置く')}
                  >
                    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                      <path
                        d="M5 2.5 H11 L10 7 L12.5 9.5 H3.5 L6 7 Z M8 9.5 V14"
                        fill={pinned ? 'currentColor' : 'none'}
                        stroke="currentColor"
                        strokeWidth="1.3"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                  <button disabled={index === 0} onClick={() => moveAction(index, -1)} {...tip('上へ')}>
                    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                      <path d="M3.5 10 8 5.5 12.5 10" fill="none" stroke="currentColor" strokeWidth="1.6" />
                    </svg>
                  </button>
                  <button
                    disabled={index === actions.length - 1}
                    onClick={() => moveAction(index, 1)}
                    {...tip('下へ')}
                  >
                    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                      <path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" strokeWidth="1.6" />
                    </svg>
                  </button>
                  <button onClick={() => removeAction(action.id)} {...tip('削除')}>
                    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                      <path d="M4 4 12 12 M12 4 4 12" fill="none" stroke="currentColor" strokeWidth="1.6" />
                    </svg>
                  </button>
                </div>
                <div className="auto-action-steps">{describeSteps(action.steps)}</div>
              </div>
            );
          })}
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
