/**
 * 同梱のプラグイン。
 *
 * 仕組みが本当に動くことを、外から足したものと同じ道すじで示すために置く。
 * 中身のフィルターは本体側の実装（src/engine/filters.ts）ではなく、
 * プラグインとして書き直したもの。本体を呼んでいたら「外から足せる」ことの
 * 証しにならないため。
 *
 * この JSON をそのまま保存すれば、配れるプラグインファイルになる
 */

import { parseManifest, PLUGIN_FORMAT, PLUGIN_VERSION, type PluginManifest } from './manifest';

/** 「ふちどり」の処理。不透明なところの外側を、選んだ色で囲む */
const OUTLINE_SOURCE = `
registerFilter(({ data, width, height, params, progress }) => {
  const thickness = Math.max(1, Math.round(params.thickness));
  const color = params.color || '#000000';
  const r = parseInt(color.slice(1, 3), 16);
  const g = parseInt(color.slice(3, 5), 16);
  const b = parseInt(color.slice(5, 7), 16);

  // 中身のあるところからの距離を測る。しきい値までを、ふちとして塗る
  const opaque = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    opaque[i] = data[i * 4 + 3] > 8 ? 1 : 0;
  }

  const out = new Uint8ClampedArray(data);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (opaque[index]) {
        continue;
      }
      // 近くに中身があるかを、四角い範囲で見る。円で測るより粗いが速い
      let near = false;
      for (let dy = -thickness; dy <= thickness && !near; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -thickness; dx <= thickness; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          if (dx * dx + dy * dy > thickness * thickness) continue;
          if (opaque[ny * width + nx]) { near = true; break; }
        }
      }
      if (near) {
        out[index * 4] = r;
        out[index * 4 + 1] = g;
        out[index * 4 + 2] = b;
        out[index * 4 + 3] = 255;
      }
    }
    if ((y & 15) === 0) {
      progress(y / height);
    }
  }
  progress(1);
  return out;
});
`;

/** 同梱プラグインの中身。ファイルに書き出せばそのまま配れる */
export const BUILTIN_PLUGIN_JSON = {
  format: PLUGIN_FORMAT,
  version: PLUGIN_VERSION,
  id: 'outline',
  name: 'ふちどり',
  description: '描かれているところの外側を、選んだ色と太さで囲みます。プラグインの書き方の見本です',
  author: 'abr-paint',
  pluginVersion: '1.0.0',
  parameters: [
    { key: 'thickness', label: '太さ', type: 'number', min: 1, max: 40, step: 1, default: 4, unit: 'px' },
    { key: 'color', label: '色', type: 'color', default: '#000000' },
  ],
  source: OUTLINE_SOURCE,
};

/**
 * 同梱プラグインを読み取ったもの。
 *
 * 外から足すときと同じ検査を通す。同梱だけ特別扱いにすると、
 * 決まり書きが壊れても気づけないため
 */
export function builtinPlugin(): PluginManifest {
  const parsed = parseManifest(BUILTIN_PLUGIN_JSON);
  if (!parsed.ok) {
    // 同梱ぶんが通らないのは作りの誤り。黙って隠さず知らせる
    throw new Error(`同梱プラグインが壊れています: ${parsed.issues[0]?.message}`);
  }
  return parsed.value;
}
