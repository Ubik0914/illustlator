/**
 * 不透明度ロック（透明ピクセルのロック）の適用。
 *
 * ロック中のレイヤーは「透明度を変えない」というのが約束なので、編集後の画素の
 * 透明度を編集前の値へ戻す。色は編集結果のまま残るため、すでに描かれている部分
 * だけが塗り替わり、透明な部分は透明のままになる。消しゴムで穴も開かない。
 *
 * 元が完全に透明だった画素は色ごと元に戻す。透明なまま色だけ変わっても見た目に
 * 影響はないが、見えないデータが溜まると書き出しや後の処理で紛らわしいため。
 *
 * @param before 編集前の画素（この透明度が正解として扱われる）
 * @param after 編集後の画素。この配列を直接書き換えて返す
 * @return 透明度を戻した after
 */
export function restoreLockedAlpha(before: ImageData, after: ImageData): ImageData {
  if (before.width !== after.width || before.height !== after.height) {
    throw new Error('before と after の大きさが一致していません');
  }
  const source = before.data;
  const target = after.data;
  for (let i = 3; i < target.length; i += 4) {
    const originalAlpha = source[i];
    if (originalAlpha === 0) {
      target[i - 3] = source[i - 3];
      target[i - 2] = source[i - 2];
      target[i - 1] = source[i - 1];
    }
    target[i] = originalAlpha;
  }
  return after;
}

/**
 * ロックが有効なら、編集した範囲の透明度を編集前へ戻してレイヤーへ書き戻す。
 * 戻した結果を返すので、そのまま履歴（元に戻す・やり直し）へ渡せる
 *
 * @param locked レイヤーの不透明度ロックが有効か
 * @param ctx 編集したレイヤーの描画コンテキスト
 * @param rect 編集した範囲
 * @param before 編集前の画素
 * @param after 編集後の画素
 * @return 履歴に積むべき最終的な画素
 */
export function applyAlphaLock(
  locked: boolean | undefined,
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number },
  before: ImageData,
  after: ImageData,
): ImageData {
  if (!locked) {
    return after;
  }
  const restored = restoreLockedAlpha(before, after);
  ctx.putImageData(restored, rect.x, rect.y);
  return restored;
}
