/**
 * 組み込みブラシの一覧。
 *
 * ブラシ 1 つが 1 つのファイルになっている。書き味を直すときも足すときも、
 * ほかのブラシに触らずに済むようにするため。ここはそれを並べるだけにする。
 *
 * 並びはカテゴリの順（BRUSH_CATEGORIES）とそろえてある。ブラシ一覧は
 * この並びのままカテゴリごとに区切って表示する
 */

import type { BrushPreset } from '@/engine/brush';
import type { BuiltinBrushSpec } from './types';

import { hardRound } from './hardRound';
import { softRound } from './softRound';
import { gPen } from './gPen';
import { maruPen } from './maruPen';
import { fineliner } from './fineliner';
import { ballpoint } from './ballpoint';
import { feltPen } from './feltPen';
import { brushPen } from './brushPen';
import { marker } from './marker';
import { calligraphy } from './calligraphy';
import { pencil } from './pencil';
import { mechanicalPencil } from './mechanicalPencil';
import { colorPencil } from './colorPencil';
import { roundBristle } from './roundBristle';
import { flatBristle } from './flatBristle';
import { dryBrush } from './dryBrush';
import { watercolor } from './watercolor';
import { chalk } from './chalk';
import { charcoal } from './charcoal';
import { airbrush } from './airbrush';
import { spatter } from './spatter';

export type { BuiltinBrushSpec } from './types';

export const BUILTIN_BRUSH_SPECS: BuiltinBrushSpec[] = [
  // 基本
  hardRound,
  softRound,
  // ペン
  gPen,
  maruPen,
  fineliner,
  ballpoint,
  feltPen,
  brushPen,
  marker,
  calligraphy,
  // 鉛筆
  pencil,
  mechanicalPencil,
  colorPencil,
  // 筆
  roundBristle,
  flatBristle,
  dryBrush,
  watercolor,
  // 乾いた画材
  chalk,
  charcoal,
  // スプレー
  airbrush,
  spatter,
];

export function createBuiltinBrushes(): BrushPreset[] {
  return BUILTIN_BRUSH_SPECS.map(({ createTip, ...spec }) => ({
    ...spec,
    tip: createTip(),
    builtin: true,
  }));
}
