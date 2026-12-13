/**
 * ブラシの土台。
 *
 * 先端を色付けして置く仕組み、筆圧の効き方、紙の目だけを持つ。
 * どんなブラシがあるかは engine/brushes/ の側にまとめてある
 */

import { dualPlacements, type DualBrushSettings } from './dualBrush';

/**
 * ブラシの種類。ブラシ一覧をこの単位でまとめて表示する。
 * imported は ABR から取り込んだブラシ用
 */
export type BrushCategory =
  | 'basic'
  | 'pen'
  | 'pencil'
  | 'brush'
  | 'dry'
  | 'spray'
  | 'imported';

// 道具ごとの「ふつうの使い方」。ペンの種類は先端の形よりも、太さと筆圧の効き方で
// 決まる部分が大きいので、選んだ時点でその設定へ合わせられるようにしておく。
// 値を持たない項目は今の設定のままにする
export interface BrushDefaults {
  size?: number;
  opacity?: number;
  pressureSize?: boolean;
  pressureOpacity?: boolean;
}

/**
 * 筆圧の効き方。
 *
 * 道具の書き味は、先端の形よりも「押したときにどう変わるか」で決まる部分が
 * 大きい。G ペンはぐっと押し込んで初めて太くなり、筆ペンは触れた瞬間から
 * 応える。同じ倍率で一律に太くしていては、どのペンも同じ書き味になってしまう
 */
export interface PressureResponse {
  /** 筆圧が最も弱いときの倍率 */
  min: number;
  /** 筆圧が最も強いときの倍率 */
  max: number;
  /**
   * 効き方の曲がり具合。
   * 1 で素直、1 より大きいと強く押したときだけ効き、
   * 1 より小さいと軽く触れただけでも大きく効く
   */
  curve: number;
}

/** 道具ごとの書き味。指定のない項目は DEFAULT_FEEL の値を使う */
export interface BrushFeel {
  /** 筆圧から太さへの効き方（ブラシサイズに対する倍率） */
  sizeResponse: PressureResponse;
  /** 筆圧から濃さへの効き方 */
  opacityResponse: PressureResponse;
  /**
   * 1 回置くごとの濃さ。1 より小さいと一度では色が乗りきらず、
   * 重ねるほど濃くなる。絵の具や粉を使う道具の感じを出すのに使う
   */
  flow: number;
  /** 置くたびの太さのばらつき（太さに対する割合）。粉っぽい道具のざらつきになる */
  sizeJitter: number;
  /** 置くたびの位置のばらつき（太さに対する割合）。飛沫やかすれになる */
  scatter: number;
  /** 紙の目の食い込む強さ。0 でまったく効かず、1 で紙の目そのまま */
  grainStrength: number;
}

export const NEUTRAL_RESPONSE: PressureResponse = { min: 1, max: 1, curve: 1 };

/**
 * 何も指定しないときの書き味。
 * これまでの「筆圧で 1〜2 倍の太さ／濃さは筆圧そのまま」を保つ値にしてある
 */
export const DEFAULT_FEEL: BrushFeel = {
  sizeResponse: { min: 1, max: 2, curve: 1 },
  opacityResponse: { min: 0, max: 1, curve: 1 },
  flow: 1,
  sizeJitter: 0,
  scatter: 0,
  grainStrength: 1,
};

export function resolveFeel(feel?: Partial<BrushFeel>): BrushFeel {
  return { ...DEFAULT_FEEL, ...feel };
}

/** 筆圧（0〜1）を、その道具の効き方に通した倍率にする */
export function applyPressure(response: PressureResponse, pressure: number): number {
  const clamped = Math.min(1, Math.max(0, pressure));
  const shaped = response.curve === 1 ? clamped : Math.pow(clamped, response.curve);
  return response.min + (response.max - response.min) * shaped;
}

export interface BrushPreset {
  id: string;
  name: string;
  tip: HTMLCanvasElement;
  spacingRatio: number;
  builtin: boolean;
  /** ブラシ一覧での分け方。持たないブラシは「読み込んだブラシ」として扱う */
  category?: BrushCategory;
  defaults?: BrushDefaults;
  /** 書き味。指定した項目だけが既定から置き換わる */
  feel?: Partial<BrushFeel>;
  // 紙の目を乗せて描くか。鉛筆のようなざらつきのあるブラシで使う
  textured?: boolean;
  // 押すたびに先端の向きをばらつかせるか。
  // 同じ輪郭を等間隔で押し続けると、縁のざらつきが線に沿って揃ってしまい、
  // 両側が規則的に毛羽立って落ち着かない線になる。向きを変えると崩れる
  rotateJitter?: boolean;
}

export class BrushStamper {
  private readonly tinted: HTMLCanvasElement;
  private readonly smoothing: boolean;
  private readonly dual: DualBrushSettings | null;
  // デュアルブラシで 1 回ぶんを組み立てる作業用のキャンバス。置くたびに作らず使い回す
  private dualMask: HTMLCanvasElement | null = null;
  private dualOut: HTMLCanvasElement | null = null;

  constructor(
    tip: HTMLCanvasElement,
    color: string,
    smoothing = true,
    dual: DualBrushSettings | null = null,
  ) {
    this.smoothing = smoothing;
    this.dual = dual;
    this.tinted = document.createElement('canvas');
    this.tinted.width = tip.width;
    this.tinted.height = tip.height;
    const ctx = this.tinted.getContext('2d')!;
    ctx.drawImage(tip, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, tip.width, tip.height);
  }

  drawStamp(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    sizePx: number,
    alpha: number,
    angle = 0,
  ): void {
    const scale = sizePx / Math.max(this.tinted.width, this.tinted.height);
    const width = this.tinted.width * scale;
    const height = this.tinted.height * scale;
    ctx.imageSmoothingEnabled = this.smoothing;
    ctx.globalAlpha = alpha;
    const source = this.dual ? this.composeDual(width, height, sizePx) : this.tinted;
    if (angle === 0) {
      ctx.drawImage(source, x - width / 2, y - height / 2, width, height);
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.drawImage(source, -width / 2, -height / 2, width, height);
    ctx.restore();
  }

  // 1 種類目の先端を、2 種類目の先端を散らした形でくり抜いたものを作る
  private composeDual(width: number, height: number, sizePx: number): HTMLCanvasElement {
    const dual = this.dual!;
    const w = Math.max(1, Math.ceil(width));
    const h = Math.max(1, Math.ceil(height));
    const prepare = (canvas: HTMLCanvasElement | null) => {
      const target = canvas ?? document.createElement('canvas');
      if (target.width !== w || target.height !== h) {
        target.width = w;
        target.height = h;
      }
      const targetCtx = target.getContext('2d')!;
      targetCtx.setTransform(1, 0, 0, 1, 0, 0);
      targetCtx.globalAlpha = 1;
      targetCtx.globalCompositeOperation = 'source-over';
      targetCtx.clearRect(0, 0, w, h);
      targetCtx.imageSmoothingEnabled = this.smoothing;
      return target;
    };
    this.dualMask = prepare(this.dualMask);
    this.dualOut = prepare(this.dualOut);
    const maskCtx = this.dualMask.getContext('2d')!;
    const dualTip = dual.tip;
    const dualRatio = Math.max(dualTip.width, dualTip.height);
    for (const placement of dualPlacements(Math.random, sizePx, dual.scale, dual.scatter, dual.count)) {
      const scale = placement.size / dualRatio;
      const dw = dualTip.width * scale;
      const dh = dualTip.height * scale;
      maskCtx.save();
      maskCtx.translate(w / 2 + placement.dx, h / 2 + placement.dy);
      maskCtx.rotate(placement.angle);
      maskCtx.drawImage(dualTip, -dw / 2, -dh / 2, dw, dh);
      maskCtx.restore();
    }
    const outCtx = this.dualOut.getContext('2d')!;
    outCtx.drawImage(this.tinted, 0, 0, w, h);
    outCtx.globalCompositeOperation = 'destination-in';
    outCtx.drawImage(this.dualMask, 0, 0);
    outCtx.globalCompositeOperation = 'source-over';
    return this.dualOut;
  }
}

/**
 * 紙の目のタイル。鉛筆の「ざらつき」を作るための、細かい濃淡の模様。
 *
 * これはブラシの先端ではなくキャンバス側に貼り付けて使う。紙の目は紙に固定
 * されていて、鉛筆を動かしても一緒には動かないため。先端の側に粒を持たせると、
 * 同じ模様がストロークに沿って等間隔に並び、規則的な網目に見えてしまう。
 *
 * 同じ模様を敷き詰めて使うので、上下左右がつながるように作る
 */
// 種を固定した乱数。ブラシの見た目が起動のたびに変わらないようにする
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
}

export function createPaperGrain(size = 256): HTMLCanvasElement {
  const random = seededRandom(0x85ebca6b);

  // 格子の頂点に乱数を置き、その間をなめらかにつないで濃淡を作る。
  // 端の頂点を反対側と共有することで、敷き詰めても継ぎ目が出ないようにする
  const octave = (cells: number): Float32Array => {
    const grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) {
      grid[i] = random();
    }
    const at = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)];
    const smooth = (t: number) => t * t * (3 - 2 * t);
    const out = new Float32Array(size * size);
    const scale = cells / size;
    for (let y = 0; y < size; y++) {
      const fy = y * scale;
      const y0 = Math.floor(fy);
      const ty = smooth(fy - y0);
      for (let x = 0; x < size; x++) {
        const fx = x * scale;
        const x0 = Math.floor(fx);
        const tx = smooth(fx - x0);
        const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
        const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
        out[y * size + x] = top + (bottom - top) * ty;
      }
    }
    return out;
  };

  // 粗い凹凸と細かいざらつきを重ねる。粗いほうを強くすると、
  // 一様な砂目ではなく、紙の凹凸に沿った塊のあるざらつきになる
  const coarse = octave(size / 8);
  const medium = octave(size / 4);
  const fine = octave(size / 2);

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    // 細かい目を強めに混ぜる。粗い側を強くしすぎると木炭のような塊になる
    const value = coarse[i] * 0.26 + medium[i] * 0.38 + fine[i] * 0.36;
    // 乱数を足し合わせた値は中央に寄って差が出にくいので、真ん中あたりを
    // 引き伸ばして濃淡をはっきりさせる。そのうえで、全体はしっかり乗せつつ
    // 谷の部分にだけ紙の白が残るよう、濃いほうへ寄せる
    const spread = Math.min(1, Math.max(0, (value - 0.33) / 0.34));
    const alpha = 0.34 + 0.66 * Math.pow(spread, 0.5);
    image.data[i * 4 + 3] = Math.round(alpha * 255);
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * 紙の目の食い込みを弱めたものを作る。
 *
 * 紙の目そのままだと、鉛筆も色鉛筆も水彩も同じざらつき方になってしまう。
 * 透けている谷の部分だけを持ち上げて（1 に近づけて）、道具ごとに
 * 「どれだけ紙に食い込むか」を変えられるようにする
 */
export function softenGrain(tile: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = tile.width;
  canvas.height = tile.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(tile, 0, 0);
  if (strength >= 1) {
    return canvas;
  }
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const clamped = Math.max(0, strength);
  for (let i = 3; i < image.data.length; i += 4) {
    const grain = image.data[i] / 255;
    image.data[i] = Math.round((1 - clamped * (1 - grain)) * 255);
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
