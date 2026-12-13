import { describe, expect, it } from 'vitest';
import { StrokeSpacer, StrokeStabilizer, taperFactors } from '@/engine/stroke';

describe('StrokeSpacer', () => {
  it('最初の点で即スタンプする', () => {
    const spacer = new StrokeSpacer(10);
    const stamps = spacer.addPoint({ x: 5, y: 5, pressure: 0.8 });
    expect(stamps).toEqual([{ x: 5, y: 5, pressure: 0.8 }]);
  });

  it('間隔ごとにスタンプを補間する', () => {
    const spacer = new StrokeSpacer(10);
    spacer.addPoint({ x: 0, y: 0, pressure: 1 });
    const stamps = spacer.addPoint({ x: 25, y: 0, pressure: 1 });
    expect(stamps.map((s) => s.x)).toEqual([10, 20]);
  });

  it('セグメントをまたいで残距離を持ち越す', () => {
    const spacer = new StrokeSpacer(10);
    spacer.addPoint({ x: 0, y: 0, pressure: 1 });
    spacer.addPoint({ x: 25, y: 0, pressure: 1 });
    const stamps = spacer.addPoint({ x: 30, y: 0, pressure: 1 });
    expect(stamps.map((s) => s.x)).toEqual([30]);
  });

  it('筆圧を距離比で補間する', () => {
    const spacer = new StrokeSpacer(10);
    spacer.addPoint({ x: 0, y: 0, pressure: 0 });
    const stamps = spacer.addPoint({ x: 20, y: 0, pressure: 1 });
    expect(stamps).toHaveLength(2);
    expect(stamps[0].pressure).toBeCloseTo(0.5);
    expect(stamps[1].pressure).toBeCloseTo(1);
  });

  it('短い移動ではスタンプしない', () => {
    const spacer = new StrokeSpacer(10);
    spacer.addPoint({ x: 0, y: 0, pressure: 1 });
    const stamps = spacer.addPoint({ x: 3, y: 0, pressure: 1 });
    expect(stamps).toHaveLength(0);
  });
});

describe('taperFactors', () => {
  /** 0 から total まで step ごとの距離を作る */
  function distances(total: number, step = 1): number[] {
    const list: number[] = [];
    for (let d = 0; d <= total; d += step) {
      list.push(d);
    }
    if (list[list.length - 1] !== total) {
      list.push(total);
    }
    return list;
  }

  it('入り抜きを指定しなければ、どこも設定した太さのまま', () => {
    expect(taperFactors(distances(100), 0, 0)).toEqual(distances(100).map(() => 1));
  });

  it('長い線では、指定した長さで細りきって以降は設定どおりの太さになる', () => {
    const list = distances(1000, 10);
    const factors = taperFactors(list, 200, 200);
    expect(factors[0]).toBe(0);
    expect(factors[factors.length - 1]).toBe(0);
    // 200px 進んだところで設定どおりの太さになる
    expect(factors[list.indexOf(200)]).toBe(1);
    expect(factors[list.indexOf(500)]).toBe(1);
    // 終わりの 200px で細っていく
    expect(factors[list.indexOf(900)]).toBeCloseTo(0.5, 5);
  });

  it('短い線でも、必ず設定どおりの太さになる区間が残る', () => {
    // 入り抜き 200px に対して 40px の線。そのままだと最大でも 1 割の太さになり、
    // 線が見えなくなる（短く速く引いた線だけ描かれない不具合の原因）
    const factors = taperFactors(distances(40), 200, 200);
    expect(Math.max(...factors)).toBe(1);
  });

  it('短い線でも、始まりと終わりは細いまま', () => {
    const factors = taperFactors(distances(40), 200, 200);
    expect(factors[0]).toBe(0);
    expect(factors[factors.length - 1]).toBe(0);
  });

  it('縮めるのは線の長さを超える分だけで、収まっていれば指定どおり', () => {
    // 1000px の線に 200px の入り抜きなら、4 割（400px）に収まっているのでそのまま
    const list = distances(1000, 10);
    expect(taperFactors(list, 200, 200)[list.indexOf(100)]).toBeCloseTo(0.5, 5);
  });

  it('入りだけ・抜きだけも指定できる', () => {
    const list = distances(100, 10);
    const headOnly = taperFactors(list, 200, 0);
    expect(headOnly[0]).toBe(0);
    expect(headOnly[headOnly.length - 1]).toBe(1);
    const tailOnly = taperFactors(list, 0, 200);
    expect(tailOnly[0]).toBe(1);
    expect(tailOnly[tailOnly.length - 1]).toBe(0);
  });

  it('長さが 0 の線は、そのままの太さとして扱う', () => {
    expect(taperFactors([0, 0, 0], 200, 200)).toEqual([1, 1, 1]);
    expect(taperFactors([], 200, 200)).toEqual([]);
  });

  it('倍率は 0 から 1 の間に収まる', () => {
    for (const total of [1, 10, 40, 100, 400, 2000]) {
      for (const factor of taperFactors(distances(total), 200, 200)) {
        expect(factor).toBeGreaterThanOrEqual(0);
        expect(factor).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('影響元の値の補間', () => {
  it('傾きと速さを筆圧と同じく距離比で補間する', () => {
    const spacer = new StrokeSpacer(10);
    spacer.addPoint({ x: 0, y: 0, pressure: 1, tilt: 0, speed: 0 });
    const stamps = spacer.addPoint({ x: 20, y: 0, pressure: 1, tilt: 1, speed: 0.5 });
    expect(stamps[0].tilt).toBeCloseTo(0.5);
    expect(stamps[0].speed).toBeCloseTo(0.25);
  });

  it('値を持たない点からは値を付けない', () => {
    const spacer = new StrokeSpacer(10);
    spacer.addPoint({ x: 0, y: 0, pressure: 1 });
    const stamps = spacer.addPoint({ x: 20, y: 0, pressure: 1 });
    expect(stamps[0]).not.toHaveProperty('tilt');
  });

  it('手ブレ補正を通しても傾きを保つ', () => {
    const stabilizer = new StrokeStabilizer(50);
    stabilizer.addPoint({ x: 0, y: 0, pressure: 1, tilt: 0.2 });
    const next = stabilizer.addPoint({ x: 10, y: 0, pressure: 1, tilt: 0.2 });
    expect(next.tilt).toBeCloseTo(0.2);
  });
});
