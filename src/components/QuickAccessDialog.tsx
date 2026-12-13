'use client';

import { DEFAULT_QUICK_ACCESS, useAutomationStore } from '@/state/automationStore';
import { commandLabel, listCommands } from '@/automation/commands';
import { AUTO_ACTION_PREFIX, moveItem, toggleItem } from '@/automation/macro';
import { saveQuickAccess } from '@/storage/persistence';
import { tip } from '@/components/tipAttrs';

function update(items: string[]): void {
  useAutomationStore.getState().setQuickAccess(items);
  void saveQuickAccess(items);
}

/** クイックアクセスに置く操作と、その並びを決める窓 */
export function QuickAccessDialog({ onClose }: { onClose: () => void }) {
  const items = useAutomationStore((state) => state.quickAccess);
  const actions = useAutomationStore((state) => state.autoActions);
  const commands = listCommands();
  const groups = Array.from(new Set(commands.map((command) => command.group)));
  // 消えたオートアクションなど、名前を引けない項目は並びに出さない
  const placed = items.filter((id) => commandLabel(id) !== null);

  const renderCheck = (id: string, label: string) => (
    <label key={id} className="quick-check">
      <input type="checkbox" checked={items.includes(id)} onChange={() => update(toggleItem(items, id))} />
      {label}
    </label>
  );

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal quick-access-modal" onClick={(event) => event.stopPropagation()}>
        <h2>クイックアクセスの設定</h2>
        <div className="quick-section-label">並び</div>
        <div className="quick-order">
          {placed.length === 0 && <div className="quick-empty">何も置いていません</div>}
          {placed.map((id) => {
            const index = items.indexOf(id);
            return (
              <div key={id} className="quick-order-row">
                <span>{commandLabel(id)}</span>
                <button
                  disabled={index === 0}
                  onClick={() => update(moveItem(items, index, -1))}
                  {...tip('上へ')}
                >
                  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                    <path d="M3.5 10 8 5.5 12.5 10" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                </button>
                <button
                  disabled={index === items.length - 1}
                  onClick={() => update(moveItem(items, index, 1))}
                  {...tip('下へ')}
                >
                  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                    <path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                </button>
                <button onClick={() => update(items.filter((item) => item !== id))} {...tip('外す')}>
                  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                    <path d="M4 4 12 12 M12 4 4 12" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
        <div className="quick-choices">
          {groups.map((group) => (
            <div key={group} className="quick-choice-group">
              <div className="quick-section-label">{group}</div>
              {commands
                .filter((command) => command.group === group)
                .map((command) => renderCheck(command.id, command.label))}
            </div>
          ))}
          {actions.length > 0 && (
            <div className="quick-choice-group">
              <div className="quick-section-label">オートアクション</div>
              {actions.map((action) => renderCheck(`${AUTO_ACTION_PREFIX}${action.id}`, action.name))}
            </div>
          )}
        </div>
        <div className="modal-actions">
          <button className="aside" onClick={() => update([...DEFAULT_QUICK_ACCESS])}>
            初期値に戻す
          </button>
          <button className="primary" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
