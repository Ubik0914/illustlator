import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

/**
 * 実行ファイルとして起動できるかを確かめる。
 *
 * ほかのテストは関数を直接呼ぶので、読み込み方の違いで動かなくなる不具合を
 * 見つけられない。実際に一番外側から起動して 1 度だけ確かめる
 */
describe('manga コマンドの起動', () => {
  it('版を表示して終わる', () => {
    const out = execFileSync(
      // Windows では npx をそのまま起動できないので、node に直接読み込ませる
      process.execPath,
      ['--import', 'tsx', 'src/manga/cli/index.ts', '--version'],
      { encoding: 'utf8', timeout: 60_000 },
    );
    expect(out.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
