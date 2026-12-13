'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useAutomationStore } from '@/state/automationStore';
import { commandLabel, executeCommand, startRecording } from '@/automation/commands';
import { tip } from '@/components/tipAttrs';
import { AutoActionDialog } from '@/components/AutoActionDialog';
import { QuickAccessDialog } from '@/components/QuickAccessDialog';

/** よく使う操作とオートアクションを並べて、1 回押すだけで実行できるようにするパネル */
export function QuickAccessPanel() {
  const items = useAutomationStore((state) => state.quickAccess);
  const recording = useAutomationStore((state) => state.recording);
  // 名前を引くためにオートアクションの変化でも描き直す
  useAutomationStore((state) => state.autoActions);
  const [showAutoAction, setShowAutoAction] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const visibleItems = items
    .map((id) => ({ id, label: commandLabel(id) }))
    .filter((item): item is { id: string; label: string } => item.label !== null);

  return (
    <div className="panel">
      <div className="panel-body quick-access">
        <div className="quick-tools">
          <button
            className={recording ? 'recording' : ''}
            {...tip(recording ? `記録中（${recording.length} 件）` : 'オートアクションを記録')}
            onClick={() => {
              if (recording) {
                setShowAutoAction(true);
              } else {
                startRecording();
              }
            }}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              {recording ? (
                <rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor" />
              ) : (
                <circle cx="8" cy="8" r="4.5" fill="currentColor" />
              )}
            </svg>
          </button>
          <button {...tip('オートアクション')} onClick={() => setShowAutoAction(true)}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M4 3 L12 8 L4 13 Z" fill="currentColor" />
            </svg>
          </button>
          <button {...tip('クイックアクセスの設定')} onClick={() => setShowSettings(true)}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path
                d="M3 4.5 H13 M3 8 H13 M3 11.5 H13"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
              <circle cx="6" cy="4.5" r="1.4" fill="currentColor" />
              <circle cx="10.5" cy="8" r="1.4" fill="currentColor" />
              <circle cx="5" cy="11.5" r="1.4" fill="currentColor" />
            </svg>
          </button>
          {recording && <span className="quick-recording">記録中 {recording.length}</span>}
        </div>
        {visibleItems.length === 0 ? (
          <div className="quick-empty">設定から操作を追加してください</div>
        ) : (
          <div className="quick-grid">
            {visibleItems.map((item) => (
              <button key={item.id} onClick={() => executeCommand(item.id)}>
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {/* パネルの枠（スマホでは引き出し）の中に閉じ込めないよう、画面の直下に出す */}
      {showAutoAction &&
        createPortal(<AutoActionDialog onClose={() => setShowAutoAction(false)} />, document.body)}
      {showSettings &&
        createPortal(<QuickAccessDialog onClose={() => setShowSettings(false)} />, document.body)}
    </div>
  );
}
