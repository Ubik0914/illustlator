/**
 * フィルターの掛け役。
 *
 * スライダーは動かしている間に何十回も値を寄こすが、途中の値の絵は
 * 誰も見ない。順に全部処理すると、指を離してからその回数ぶん待つことになる。
 * だから「いま動いている 1 つ」と「次にやる最新の 1 つ」だけを持ち、
 * 間に挟まった古い値は捨てる。
 *
 * Worker を作れない場所（対応していない環境やテスト）では、その場で
 * 計算する道へ落ちる。掛かるものは同じで、画面が止まるかどうかだけが違う
 */

import { applyFilterWithinSelection, type FilterKind, type FilterSelection } from './filters';

export class FilterRunner {
  private worker: Worker | null = null;
  private nextId = 1;
  /** 返事を待っている番号。null なら手が空いている */
  private inFlight: number | null = null;
  /** 待たせてある最新の注文。古いものはここで上書きして捨てる */
  private queued: { kind: FilterKind; value: number } | null = null;
  private source: ImageData | null = null;
  private selection: FilterSelection | null = null;
  private onResult: (data: Uint8ClampedArray) => void = () => {};

  constructor() {
    try {
      this.worker = new Worker(new URL('./filters.worker.ts', import.meta.url));
      this.worker.onmessage = (event: MessageEvent) => this.receive(event.data);
      // 出先が倒れたら、その場で計算する道へ落ちる。掛からないよりはよい
      this.worker.onerror = () => this.fallBack();
    } catch {
      this.worker = null;
    }
  }

  /** 元の絵を預ける。掛け直しのたびに送り直さずに済むよう、最初に 1 度だけ */
  setSource(source: ImageData, selection: FilterSelection | null): void {
    this.source = source;
    this.selection = selection;
    if (!this.worker) {
      return;
    }
    // 預けるのは写し。こちら側の元の絵は戻すときに要る
    const copy = new Uint8ClampedArray(source.data);
    const alpha = selection ? new Uint8Array(selection.alpha) : null;
    this.worker.postMessage(
      {
        type: 'source',
        data: copy.buffer,
        width: source.width,
        height: source.height,
        selection: selection && alpha ? { bounds: selection.bounds, alpha: alpha.buffer } : null,
      },
      alpha ? [copy.buffer, alpha.buffer] : [copy.buffer],
    );
  }

  /** できあがりの受け取り先。いちばん新しい結果だけが届く */
  onDone(handler: (data: Uint8ClampedArray) => void): void {
    this.onResult = handler;
  }

  /**
   * 掛ける。動いている最中に呼ばれたら、待たせてある注文を上書きする
   */
  request(kind: FilterKind, value: number): void {
    if (!this.worker || !this.source) {
      this.runHere(kind, value);
      return;
    }
    if (this.inFlight !== null) {
      this.queued = { kind, value };
      return;
    }
    this.send(kind, value);
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }

  private send(kind: FilterKind, value: number): void {
    const id = this.nextId++;
    this.inFlight = id;
    this.worker!.postMessage({ type: 'run', id, kind, value });
  }

  private receive(message: { type: string; id: number; data?: ArrayBuffer }): void {
    // 捨てたはずの古い返事は無視する
    if (message.id !== this.inFlight) {
      return;
    }
    this.inFlight = null;
    if (message.type === 'done' && message.data) {
      this.onResult(new Uint8ClampedArray(message.data));
    }
    const next = this.queued;
    this.queued = null;
    if (next) {
      this.send(next.kind, next.value);
    }
  }

  private fallBack(): void {
    this.worker?.terminate();
    this.worker = null;
    this.inFlight = null;
    const next = this.queued;
    this.queued = null;
    if (next) {
      this.runHere(next.kind, next.value);
    }
  }

  private runHere(kind: FilterKind, value: number): void {
    if (!this.source) {
      return;
    }
    this.onResult(applyFilterWithinSelection(this.source, this.selection, kind, value));
  }
}
