/**
 * ZIP へまとめる。
 *
 * EPUB も Webtoon の配布物も、中身は ZIP なので 1 か所にまとめてある。
 *
 * EPUB には「mimetype を圧縮せずに先頭へ置く」という決まりがある。
 * これを守らないと、開く側が中身を判断できずに読み込みを断ることがある
 */

import { zipSync } from 'fflate';

export interface ZipEntry {
  path: string;
  data: Uint8Array;
  /** 圧縮せずにそのまま入れる */
  store?: boolean;
}

/**
 * ZIP を作る。
 *
 * 渡された順のまま入れる。EPUB のように順番に意味がある場合があるため
 */
export function makeZip(entries: ZipEntry[]): Uint8Array {
  const files: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  for (const entry of entries) {
    files[entry.path] = [entry.data, { level: entry.store ? 0 : 6 }];
  }
  // mtime を渡さないと今の時刻が入り、同じ中身でも作るたびに別のファイルになる。
  // 作り直しても同じものができるほうが、変わったかどうかを見分けやすい。
  // ZIP が持てる日時は 1980 年からなので、その先頭に合わせる
  return zipSync(files, { mtime: new Date(Date.UTC(1980, 0, 1)) });
}
