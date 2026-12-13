/**
 * 画像の大きさを、先頭の数バイトから読み取る。
 *
 * 中身を全部展開せずに幅と高さだけ分かればよい場面がある。固定レイアウトの
 * EPUB では 1 ページごとに画素数と同じ表示領域を書く必要があり、ページ数だけ
 * 画像を展開していると時間がかかるため
 */

export interface ImageSize {
  width: number;
  height: number;
}

/** PNG の大きさ。最初のかたまり（IHDR）に入っている */
function pngSize(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 24) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

// 大きさが書かれている印。JPEG は種類ごとに印が違うので、まとめて拾う
const JPEG_SIZE_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

/** JPEG の大きさ。印を先頭から順にたどって探す */
function jpegSize(bytes: Uint8Array): ImageSize | null {
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    if (JPEG_SIZE_MARKERS.has(marker)) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
    }
    // 印の直後に、そのかたまりの長さが入っている
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (length < 2) {
      return null;
    }
    offset += 2 + length;
  }
  return null;
}

/**
 * 画像の大きさを読む。読み取れなければ null。
 * 拡張子ではなく中身で見分けるのは、名前と食い違っていても正しく扱うため
 */
export function readImageSize(bytes: Uint8Array): ImageSize | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    return pngSize(bytes);
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return jpegSize(bytes);
  }
  return null;
}

/** ファイル名から、EPUB へ書くときの種類を決める */
export function mediaTypeOf(file: string): string | null {
  const matched = /\.([a-zA-Z0-9]+)$/.exec(file);
  switch (matched ? matched[1].toLowerCase() : '') {
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    default:
      return null;
  }
}
