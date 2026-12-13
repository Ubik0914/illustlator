import { describe, expect, it } from 'vitest';
import { parseAbr, UnsupportedAbrError } from '@/abr/parser';

class BufferBuilder {
  private bytes: number[] = [];

  int16(value: number): this {
    this.bytes.push((value >> 8) & 0xff, value & 0xff);
    return this;
  }

  int32(value: number): this {
    this.bytes.push((value >> 24) & 0xff, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff);
    return this;
  }

  int8(value: number): this {
    this.bytes.push(value & 0xff);
    return this;
  }

  raw(values: number[]): this {
    this.bytes.push(...values);
    return this;
  }

  ascii(text: string): this {
    for (const char of text) {
      this.bytes.push(char.charCodeAt(0));
    }
    return this;
  }

  build(): ArrayBuffer {
    return new Uint8Array(this.bytes).buffer;
  }
}

describe('parseAbr v2 (旧形式)', () => {
  it('サンプルブラシを読み込む', () => {
    const name = 'AB';
    const pixels = [0, 128, 255, 64];
    const bodySize =
      4 + 2 + (4 + name.length * 2) + 1 + 8 + 16 + 2 + pixels.length;
    const builder = new BufferBuilder()
      .int16(2)
      .int16(1)
      .int16(2)
      .int32(bodySize)
      .int32(0)
      .int16(25)
      .int32(name.length);
    for (const char of name) {
      builder.int16(char.charCodeAt(0));
    }
    builder
      .int8(1)
      .int16(0)
      .int16(0)
      .int16(2)
      .int16(2)
      .int32(0)
      .int32(0)
      .int32(2)
      .int32(2)
      .int16(8)
      .raw(pixels);
    const brushes = parseAbr(builder.build(), 'fallback');
    expect(brushes).toHaveLength(1);
    expect(brushes[0].name).toBe('AB');
    expect(brushes[0].width).toBe(2);
    expect(brushes[0].height).toBe(2);
    expect(brushes[0].spacing).toBe(25);
    expect(Array.from(brushes[0].alpha)).toEqual(pixels);
  });

  it('計算型ブラシのみのファイルはエラーにする', () => {
    const buffer = new BufferBuilder().int16(1).int16(1).int16(1).int32(4).int32(0).build();
    expect(() => parseAbr(buffer)).toThrow(UnsupportedAbrError);
  });
});

describe('parseAbr v6', () => {
  it('samp セクションから非圧縮ブラシを読み込む', () => {
    const pixels = [10, 20];
    const brushBody = 47 + 16 + 2 + 1 + pixels.length;
    const builder = new BufferBuilder()
      .int16(6)
      .int16(1)
      .ascii('8BIM')
      .ascii('samp')
      .int32(4 + brushBody + ((4 - (brushBody % 4)) % 4))
      .int32(brushBody)
      .raw(new Array(47).fill(0))
      .int32(0)
      .int32(0)
      .int32(1)
      .int32(2)
      .int16(8)
      .int8(0)
      .raw(pixels)
      .raw(new Array((4 - (brushBody % 4)) % 4).fill(0));
    const brushes = parseAbr(builder.build(), 'myabr');
    expect(brushes).toHaveLength(1);
    expect(brushes[0].width).toBe(2);
    expect(brushes[0].height).toBe(1);
    expect(brushes[0].name).toBe('myabr 1');
    expect(Array.from(brushes[0].alpha)).toEqual(pixels);
  });

  it('RLE 圧縮ブラシを展開する', () => {
    const width = 4;
    const height = 1;
    const rle = [3, 0xaa];
    const brushBody = 47 + 16 + 2 + 1 + height * 2 + rle.length;
    const builder = new BufferBuilder()
      .int16(6)
      .int16(1)
      .ascii('8BIM')
      .ascii('samp')
      .int32(4 + brushBody + ((4 - (brushBody % 4)) % 4))
      .int32(brushBody)
      .raw(new Array(47).fill(0))
      .int32(0)
      .int32(0)
      .int32(height)
      .int32(width)
      .int16(8)
      .int8(1)
      .int16(rle.length)
      .int8(-3)
      .int8(0xaa)
      .raw(new Array((4 - (brushBody % 4)) % 4).fill(0));
    const brushes = parseAbr(builder.build());
    expect(brushes).toHaveLength(1);
    expect(Array.from(brushes[0].alpha)).toEqual([0xaa, 0xaa, 0xaa, 0xaa]);
  });

  it('未対応バージョンはエラーにする', () => {
    const buffer = new BufferBuilder().int16(3).int16(0).build();
    expect(() => parseAbr(buffer)).toThrow(UnsupportedAbrError);
  });
});
