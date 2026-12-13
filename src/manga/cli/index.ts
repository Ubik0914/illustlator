/**
 * manga コマンドの入口。
 *
 * ここだけが実際のファイルと画面を触る。中身（run.ts）は読み書きの手段を
 * 受け取る形にしてあるので、この層は薄く保つ
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { runCliAsync, type CliIO } from './run';

const io: CliIO = {
  readFile(path) {
    try {
      return readFileSync(resolve(path), 'utf8');
    } catch {
      // 無い場合と読めない場合を分けても、呼び出し側の扱いは同じ
      return null;
    }
  },
  writeFile(path, content) {
    const full = resolve(path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  },
  exists(path) {
    return existsSync(resolve(path));
  },
  listDir(path) {
    try {
      return readdirSync(resolve(path));
    } catch {
      return null;
    }
  },
  stat(path) {
    try {
      const info = statSync(resolve(path));
      return { size: info.size, mtimeMs: info.mtimeMs };
    } catch {
      return null;
    }
  },
  copyFile(from, to) {
    const target = resolve(to);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(resolve(from), target);
  },
  readBinary(path) {
    try {
      return new Uint8Array(readFileSync(resolve(path)));
    } catch {
      return null;
    }
  },
  writeBinary(path, data) {
    const full = resolve(path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, data);
  },
  env() {
    return process.env;
  },
  run(command, args, cwd) {
    const done = spawnSync(command, args, { cwd: resolve(cwd), encoding: 'utf8' });
    if (done.error) {
      // コマンドそのものが無い場合。呼び出し側は終了コードだけを見る
      return { code: 127, stdout: '', stderr: done.error.message };
    }
    return { code: done.status ?? 1, stdout: done.stdout ?? '', stderr: done.stderr ?? '' };
  },
};

// 一番外側で await を書くと、CommonJS へ変換して動かす場面で読み込めなくなる。
// 関数の中に入れておけば、どちらの形でも動く
async function main(): Promise<void> {
  const result = await runCliAsync(process.argv.slice(2), io);
  for (const line of result.stdout) {
    process.stdout.write(`${line}\n`);
  }
  for (const line of result.stderr) {
    process.stderr.write(`${line}\n`);
  }
  process.exit(result.code);
}

void main();
