/**
 * 文字を絵として描く。
 *
 * テキストツールと、文字を貼り付けたときの両方から使う。同じ設定なら同じ形に
 * なってほしいので、描き方は 1 か所にまとめてある。
 *
 * テキストレイヤーは描いたあとも元の文字と体裁（TextContent）を持ち続ける。
 * こうしておくと、確定したあとでも文字を直して描き直せる
 */

export interface TextStyle {
  color: string;
  fontSize: number;
  fontFamily: string;
  /** 縦書きにするか */
  vertical: boolean;
}

/** テキストレイヤーが持つ、文字と体裁と書き始めの位置 */
export interface TextContent extends TextStyle {
  text: string;
  /** 書き始めの位置（横書きは左端、縦書きは 1 列目の位置） */
  x: number;
  y: number;
}

/** 行の高さ。字の大きさに対する割合 */
export const LINE_HEIGHT_RATIO = 1.3;

export function lineHeightOf(style: Pick<TextStyle, 'fontSize'>): number {
  return style.fontSize * LINE_HEIGHT_RATIO;
}

export function textLines(text: string): string[] {
  return text.split('\n');
}

/**
 * 文字を描く
 *
 * @param x 書き始めの位置（横書きは左端、縦書きは 1 列目の位置）
 * @param y 書き始めの位置（上端）
 */
export function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  style: TextStyle,
): void {
  ctx.fillStyle = style.color;
  ctx.font = `${style.fontSize}px ${style.fontFamily}`;
  ctx.textBaseline = 'top';
  const lineHeight = lineHeightOf(style);
  const lines = textLines(text);

  if (style.vertical) {
    // 縦書きは行ごとに列を作り、右から左へ並べる（1 行目が右端）
    let columnX = x;
    for (const line of lines) {
      let charY = y;
      for (const char of Array.from(line)) {
        ctx.fillText(char, columnX, charY);
        charY += lineHeight;
      }
      columnX -= lineHeight;
    }
    return;
  }

  let lineY = y;
  for (const line of lines) {
    ctx.fillText(line, x, lineY);
    lineY += lineHeight;
  }
}

/**
 * 描いたときのおおよその大きさ。
 * 貼り付けた文字が絵の外へ出ないよう、置き場所を決めるのに使う
 */
export function measureText(
  ctx: CanvasRenderingContext2D,
  text: string,
  style: TextStyle,
): { width: number; height: number } {
  ctx.font = `${style.fontSize}px ${style.fontFamily}`;
  const lineHeight = lineHeightOf(style);
  const lines = textLines(text);
  if (style.vertical) {
    const longest = Math.max(...lines.map((line) => Array.from(line).length));
    return { width: lines.length * lineHeight, height: longest * lineHeight };
  }
  const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
  return { width: widest, height: lines.length * lineHeight };
}

/** レイヤーのキャンバスを一度消してから、持っている文字を描き直す */
export function renderTextLayer(canvas: HTMLCanvasElement, content: TextContent): void {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawText(ctx, content.text, content.x, content.y, content);
}

/**
 * 文字が収まる四角形。書き直すときに、押した場所が文字の上かを見るのに使う。
 *
 * 幅は字の形を測らないと分からないので、測り方は呼ぶ側から渡してもらう
 */
export function textBounds(
  content: TextContent,
  measureLine: (line: string) => number,
): { x: number; y: number; width: number; height: number } {
  const lines = textLines(content.text);
  const lineHeight = lineHeightOf(content);
  if (content.vertical) {
    const longest = lines.reduce((max, line) => Math.max(max, Array.from(line).length), 0);
    // 列は右から左へ伸びるので、左端は書き始めから列数ぶん戻った位置になる
    return {
      x: content.x - (lines.length - 1) * lineHeight,
      y: content.y,
      width: lines.length * lineHeight,
      height: longest * lineHeight,
    };
  }
  return {
    x: content.x,
    y: content.y,
    width: lines.reduce((max, line) => Math.max(max, measureLine(line)), 0),
    height: lines.length * lineHeight,
  };
}

/** レイヤー名に使う短い見出し。長い文章は途中で切る */
export function textLayerName(text: string): string {
  const firstLine = textLines(text)[0] ?? '';
  const trimmed = firstLine.trim() || text.trim();
  return `テキスト: ${trimmed.slice(0, 12)}`;
}
