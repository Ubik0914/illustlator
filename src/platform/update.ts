// アプリ内アップデート。配布物は公開の illust-releases に置いている
import { getVersion } from '@tauri-apps/api/app';
import { isTauri } from '@tauri-apps/api/core';
import { flushPendingSave } from '@/project/autosave';

export const RELEASES_URL = 'https://github.com/Ubik0914/illust-releases/releases/latest';

let busy = false;

export async function appVersion(): Promise<string | null> {
  return isTauri() ? getVersion() : null;
}

/**
 * 新しい版があれば、確認してから入れ替える。
 * silent は起動時の確認用で、更新があるときだけ声をかける
 */
export async function checkForUpdate(silent: boolean, status: (text: string) => void): Promise<void> {
  if (!isTauri() || busy) {
    return;
  }
  const { ask, message } = await import('@tauri-apps/plugin-dialog');
  const { openUrl } = await import('@tauri-apps/plugin-opener');
  // スマホ版にはアプリ内の入れ替えがないので、配布ページへ案内する
  if (/Android|iPhone|iPad/.test(navigator.userAgent)) {
    if (!silent) await openUrl(RELEASES_URL);
    return;
  }
  busy = true;
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) {
      if (!silent) await message(`最新版です (v${await getVersion()})`, { title: 'illust' });
      return;
    }
    const ok = await ask(`v${update.version} があります。更新して再起動しますか?`, {
      title: 'アップデート',
      okLabel: '更新する',
      cancelLabel: 'あとで',
    });
    if (!ok) return;

    await flushPendingSave();
    let total = 0;
    let received = 0;
    await update.downloadAndInstall((event) => {
      if (event.event === 'Started') total = event.data.contentLength ?? 0;
      if (event.event === 'Progress') {
        received += event.data.chunkLength;
        status(total ? `更新をダウンロード中 ${Math.round((received / total) * 100)}%` : '更新をダウンロード中');
      }
      if (event.event === 'Finished') status('更新をインストール中');
    });
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  } catch (error) {
    console.error(error);
    if (!silent) {
      const open = await ask(`更新できませんでした: ${String(error)}\n\n配布ページを開きますか?`, {
        title: 'アップデート',
        kind: 'error',
      });
      if (open) await openUrl(RELEASES_URL);
    }
  } finally {
    busy = false;
  }
}
