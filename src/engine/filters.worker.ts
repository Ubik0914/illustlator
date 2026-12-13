/**
 * フィルターを別の糸で動かすための出先。
 *
 * ぼかしのような重い処理を画面と同じ糸で動かすと、計算が終わるまで
 * 何も反応しなくなる。スライダーを動かしている間はそれが続くので、
 * 掛け値なしに「固まっている」ように見える。
 *
 * 元の絵は最初に 1 度だけ渡して、こちら側で持っておく。以降のやり取りは
 * 「いくつで掛けるか」だけになるので、動かすたびに何メガもの画素を
 * 送り直さずに済む
 */

import { applyFilterWithinSelection, type FilterKind, type FilterSelection } from './filters';

interface SetSourceMessage {
  type: 'source';
  data: ArrayBuffer;
  width: number;
  height: number;
  selection: { bounds: FilterSelection['bounds']; alpha: ArrayBuffer } | null;
}

interface RunMessage {
  type: 'run';
  id: number;
  kind: FilterKind;
  value: number;
}

type Incoming = SetSourceMessage | RunMessage;

/**
 * 出先の自分自身。型の定義は画面側のものが入っているので、
 * ここで使う分だけを書いて置き換える
 */
interface WorkerScope {
  onmessage: ((event: MessageEvent<Incoming>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}
const scope = self as unknown as WorkerScope;

let source: ImageData | null = null;
let selection: FilterSelection | null = null;

scope.onmessage = (event) => {
  const message = event.data;

  if (message.type === 'source') {
    source = new ImageData(
      new Uint8ClampedArray(message.data),
      message.width,
      message.height,
    );
    selection = message.selection
      ? { bounds: message.selection.bounds, alpha: new Uint8Array(message.selection.alpha) }
      : null;
    return;
  }

  if (message.type === 'run') {
    if (!source) {
      scope.postMessage({ type: 'error', id: message.id, message: '元の絵を受け取っていません' });
      return;
    }
    try {
      const result = applyFilterWithinSelection(source, selection, message.kind, message.value);
      // 持ち主ごと渡す（写さない）ので、何メガあっても受け渡しは一瞬で済む
      const buffer = result.buffer as ArrayBuffer;
      scope.postMessage({ type: 'done', id: message.id, data: buffer }, [buffer]);
    } catch (error) {
      scope.postMessage({
        type: 'error',
        id: message.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
};

export {};
