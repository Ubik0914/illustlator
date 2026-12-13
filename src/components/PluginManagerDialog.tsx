'use client';

import { saveFile } from '@/platform/tauri';
import { useRef, useState } from 'react';
import { InfoTip } from '@/components/InfoTip';
import { BUILTIN_PLUGIN_JSON } from '@/plugins/builtin';
import { parseManifest, type PluginManifest } from '@/plugins/manifest';
import { usePaintStore } from '@/state/store';
import { savePlugins } from '@/storage/persistence';

/** 同梱ぶんは覚え直さない。毎回コードから作るので、消しても次に立ち上げれば戻る */
const BUILTIN_IDS = new Set([BUILTIN_PLUGIN_JSON.id]);

export function PluginManagerDialog({ onClose }: { onClose: () => void }) {
  const plugins = usePaintStore((state) => state.plugins);
  const fileRef = useRef<HTMLInputElement>(null);
  const [issues, setIssues] = useState<string[]>([]);

  const persist = (next: PluginManifest[]) => {
    usePaintStore.getState().setPlugins(next);
    void savePlugins(next.filter((plugin) => !BUILTIN_IDS.has(plugin.id)));
  };

  const install = async (file: File) => {
    setIssues([]);
    let raw: unknown;
    try {
      raw = JSON.parse(await file.text());
    } catch {
      setIssues([`${file.name}: JSON として読めません`]);
      return;
    }
    const parsed = parseManifest(raw);
    if (!parsed.ok) {
      setIssues(parsed.issues.map((issue) => `${issue.path}: ${issue.message}`));
      return;
    }
    // 同じ id は入れ替える。作り直したものを足すたびに増えていくと選びにくい
    const current = usePaintStore.getState().plugins;
    persist([...current.filter((plugin) => plugin.id !== parsed.value.id), parsed.value]);
  };

  const remove = (plugin: PluginManifest) => {
    persist(usePaintStore.getState().plugins.filter((entry) => entry.id !== plugin.id));
  };

  const downloadSample = () => {
    const blob = new Blob([JSON.stringify(BUILTIN_PLUGIN_JSON, null, 2)], {
      type: 'application/json',
    });
    void saveFile(blob, `${BUILTIN_PLUGIN_JSON.id}.plugin.json`);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal plugin-modal" onClick={(event) => event.stopPropagation()}>
        <h2 className="dialog-title-row">
          プラグイン
          <InfoTip>
            フィルターを JSON ファイル 1 つで足せます。処理は画面や保存したものに触れない場所（worker）で動かし、時間がかかりすぎたときは止めます。ただし中身は書いた人が自由に書けるので、確かめたものだけを入れてください。
          </InfoTip>
        </h2>

        <ul className="plugin-list">
          {plugins.map((plugin) => (
            <li key={plugin.id} className="plugin-entry">
              <div className="plugin-entry-main">
                <span className="plugin-entry-name">{plugin.name}</span>
                <span className="plugin-entry-meta">
                  {plugin.id}
                  {plugin.pluginVersion ? ` / ${plugin.pluginVersion}` : ''}
                  {plugin.author ? ` / ${plugin.author}` : ''}
                  {BUILTIN_IDS.has(plugin.id) ? ' / 同梱' : ''}
                </span>
                {plugin.description && (
                  <span className="plugin-entry-desc">{plugin.description}</span>
                )}
              </div>
              <button onClick={() => remove(plugin)}>削除</button>
            </li>
          ))}
          {plugins.length === 0 && <li className="plugin-entry-desc">入っているプラグインはありません。</li>}
        </ul>

        {issues.length > 0 && (
          <div className="plugin-issues">
            <p>読み込めませんでした</p>
            <ul>
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </div>
        )}

        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              void install(file);
            }
            event.target.value = '';
          }}
        />
        <div className="modal-actions">
          <button onClick={() => fileRef.current?.click()}>ファイルから追加...</button>
          <button onClick={downloadSample}>見本を書き出す</button>
          <button className="primary" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
