/**
 * プラグインを動かす側。
 *
 * 処理は worker の中で動かす。worker からは画面も、開いている絵も、
 * 保存したものも触れないので、渡した画素の写しだけを見て、返ってきた画素だけを
 * 受け取る形にできる。止めたいときは worker ごと終わらせる。
 * 無限に回り続ける処理でも、これなら確実に止まる。
 *
 * ただし、これは「安全な檻」ではない。相手を選ばずに何でも動かしてよい、
 * という作りにはしていない。docs/plugins.md に書いたとおり、
 * 中身を確かめたプラグインだけを入れてもらう前提にしてある
 */

import type { ParameterValues, PluginManifest } from './manifest';

/** 動かし続けてよい時間。これを過ぎたら止める */
export const DEFAULT_TIMEOUT_MS = 20000;

export interface PluginImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface RunOptions {
  onProgress?: (value: number) => void;
  /** 途中でやめたいときに立てる */
  signal?: AbortSignal;
  timeoutMs?: number;
}

export class PluginError extends Error {}

/**
 * worker の中で最初に動く下ごしらえ。
 *
 * 外へ出る手立てを先に取り上げてから、プラグインの処理を読み込む。
 * うっかり通信するプラグインを止めるためのもので、隠して呼ぶ道を
 * すべて塞げるわけではない
 */
const BOOTSTRAP = `
for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'indexedDB', 'caches']) {
  try {
    Object.defineProperty(self, name, { value: undefined, configurable: false, writable: false });
  } catch (error) {
    // 取り上げられない環境でも、動かすこと自体は続ける
  }
}

let filter = null;
self.registerFilter = (fn) => {
  filter = fn;
};

self.onmessage = (event) => {
  const { data, width, height, params } = event.data;
  const pixels = new Uint8ClampedArray(data);
  if (typeof filter !== 'function') {
    self.postMessage({ type: 'error', message: 'registerFilter が呼ばれていません' });
    return;
  }
  let last = -1;
  const progress = (value) => {
    // 進み具合は 100 段より細かく送らない。送りすぎると本体が描き直しに追われる
    const step = Math.round(Math.min(1, Math.max(0, value)) * 100);
    if (step !== last) {
      last = step;
      self.postMessage({ type: 'progress', value: step / 100 });
    }
  };
  try {
    const returned = filter({ data: pixels, width, height, params, progress });
    const out = returned instanceof Uint8ClampedArray ? returned : pixels;
    if (out.length !== pixels.length) {
      self.postMessage({ type: 'error', message: '返ってきた画素の数が合いません' });
      return;
    }
    const buffer = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
    self.postMessage({ type: 'result', data: buffer }, [buffer]);
  } catch (error) {
    self.postMessage({ type: 'error', message: String((error && error.message) || error) });
  }
};
`;

function workerSource(plugin: PluginManifest): string {
  // プラグインの処理は下ごしらえのあとに置く。先に外への手立てを取り上げるため
  return `${BOOTSTRAP}\n;(function(){\n${plugin.source}\n})();`;
}

/**
 * プラグインに画素を渡して、返ってきた画素を受け取る
 *
 * @returns 加工後の画素。元の配列は変えない
 */
export function runPlugin(
  plugin: PluginManifest,
  image: PluginImage,
  params: ParameterValues,
  options: RunOptions = {},
): Promise<Uint8ClampedArray> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise<Uint8ClampedArray>((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new PluginError('取り消しました'));
      return;
    }
    let url: string;
    let worker: Worker;
    try {
      url = URL.createObjectURL(new Blob([workerSource(plugin)], { type: 'text/javascript' }));
      worker = new Worker(url);
    } catch (error) {
      reject(new PluginError(`プラグインを動かせませんでした: ${String(error)}`));
      return;
    }

    let done = false;
    const finish = (action: () => void) => {
      if (done) {
        return;
      }
      done = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      worker.terminate();
      URL.revokeObjectURL(url);
      action();
    };

    const timer = setTimeout(
      () => finish(() => reject(new PluginError(`時間がかかりすぎたので止めました（${Math.round(timeoutMs / 1000)} 秒）`))),
      timeoutMs,
    );
    const onAbort = () => finish(() => reject(new PluginError('取り消しました')));
    options.signal?.addEventListener('abort', onAbort);

    worker.onmessage = (event: MessageEvent) => {
      const message = event.data as { type: string; value?: number; data?: ArrayBuffer; message?: string };
      if (message.type === 'progress') {
        options.onProgress?.(message.value ?? 0);
        return;
      }
      if (message.type === 'result' && message.data) {
        const result = new Uint8ClampedArray(message.data);
        finish(() => resolve(result));
        return;
      }
      finish(() => reject(new PluginError(message.message ?? 'プラグインが失敗しました')));
    };
    worker.onerror = (event: ErrorEvent) => {
      finish(() => reject(new PluginError(event.message || 'プラグインが失敗しました')));
    };

    // 画素は写しを渡す。元の絵をプラグインから直接触らせないため
    const copy = new Uint8ClampedArray(image.data);
    worker.postMessage(
      { data: copy.buffer, width: image.width, height: image.height, params },
      [copy.buffer],
    );
  });
}
