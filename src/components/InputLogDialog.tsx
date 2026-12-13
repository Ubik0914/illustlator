'use client';

import { useEffect, useRef, useState } from 'react';
import { inputLog } from '@/debug/inputLog';

/**
 * 入力ログの操作画面（不具合報告用）。
 *
 * 記録を始める・止める、たまった件数を見る、まとめてコピーする、の 3 つだけ。
 * 不具合が出た直後に、そのままコピーして送れることを目的にしている
 */
export function InputLogDialog({ onClose }: { onClose: () => void }) {
  const [, setTick] = useState(0);
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  const [text, setText] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // 記録中は件数が増えていくので、画面もそれに合わせて描き直す
  useEffect(() => inputLog.subscribe(() => setTick((value) => value + 1)), []);

  const copy = async () => {
    const report = inputLog.format();
    setText(report);
    setCopied(null);
    try {
      // iPad などでは、画面に触れた流れの中でしかコピーできない。
      // ボタンを押した流れのまま呼ぶ必要があるので、ここで待たずに投げる
      await navigator.clipboard.writeText(report);
      setCopied('yes');
      return;
    } catch {
      // 許可されていない・古い環境では下の選択用の欄から手でコピーしてもらう
    }
    setCopied('failed');
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.select();
    });
  };

  const entries = inputLog.size;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal log-modal" onClick={(event) => event.stopPropagation()}>
        <h2>入力ログ（不具合報告用）</h2>
        <p className="help-intro">
          ペンや指が触れてから離れるまでに何が起きたかを記録します。
          記録を開始してから不具合を再現し、コピーして送ってください。
          止めている間は動作に影響しません。
        </p>

        <div className="log-status">
          <span className={`log-state ${inputLog.enabled ? 'on' : 'off'}`}>
            {inputLog.enabled ? '記録中' : '停止中'}
          </span>
          <span className="log-count">{entries} 件</span>
          {inputLog.dropped > 0 && (
            <span className="log-count">（古い {inputLog.dropped} 件は捨てました）</span>
          )}
        </div>

        <div className="log-buttons">
          <button
            className={inputLog.enabled ? '' : 'primary'}
            onClick={() => {
              inputLog.setEnabled(!inputLog.enabled);
              setCopied(null);
            }}
          >
            {inputLog.enabled ? '記録を止める' : '記録を始める'}
          </button>
          <button onClick={() => void copy()} disabled={entries === 0}>
            コピー
          </button>
          <button
            onClick={() => {
              inputLog.clear();
              setText(null);
              setCopied(null);
            }}
            disabled={entries === 0}
          >
            消す
          </button>
        </div>

        {copied === 'yes' && <p className="log-note ok">コピーしました。そのまま貼り付けられます</p>}
        {copied === 'failed' && (
          <p className="log-note">
            自動でコピーできませんでした。下の欄はすべて選んであるので、長押しなどでコピーしてください
          </p>
        )}
        {text !== null && (
          <textarea ref={textareaRef} className="log-text" readOnly value={text} />
        )}

        <details className="log-help">
          <summary>記録される内容</summary>
          <ul>
            <li>ペン・指が触れた／動いた／離れた通知（筆圧・傾き・ボタン・時刻・座標）</li>
            <li>触れたときにどの分かれ目で処理が止まったか、その理由</li>
            <li>線の始まりと終わり、置いたスタンプの数、移動量、かかった時間</li>
            <li>入力の取りこぼし、受け取り設定の失敗、画面更新が重かった回</li>
            <li>端末・画面の情報（機種名などの個人情報は含みません）</li>
          </ul>
        </details>

        <div className="modal-actions">
          <button className="primary" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
