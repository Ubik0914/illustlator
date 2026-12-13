import { isTauri } from '@tauri-apps/api/core';

export { isTauri };

/**
 * ファイルを保存する。
 *
 * アプリの WebView はリンクからのダウンロードを扱えないので、
 * 保存ダイアログで選んだ場所へ直接書き込む。ブラウザでは従来どおり
 */
export async function saveFile(data: Blob, filename: string): Promise<void> {
  if (!isTauri()) {
    const url = URL.createObjectURL(data);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
    return;
  }
  try {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeFile } = await import('@tauri-apps/plugin-fs');
    const extension = filename.slice(filename.lastIndexOf('.') + 1);
    const path = await save({
      defaultPath: filename,
      filters: [{ name: extension, extensions: [extension] }],
    });
    if (path) {
      await writeFile(path, new Uint8Array(await data.arrayBuffer()));
    }
  } catch (error) {
    alert(`保存できませんでした\n${String(error)}`);
  }
}
