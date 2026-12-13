import type { BrushCategory, BrushDefaults, BrushFeel } from '@/engine/brush';

/**
 * 組み込みブラシ 1 つぶんの定義。
 *
 * 先端の絵はキャンバスがないと作れないので、作り方だけを持たせて定義そのものは
 * 素のデータにしてある。こうしておくと、書き味やカテゴリの設定がぶつかって
 * いないかを、絵を作らずに確かめられる
 */
export interface BuiltinBrushSpec {
  id: string;
  name: string;
  /** ブラシ一覧での分け方 */
  category: BrushCategory;
  spacingRatio: number;
  /** 紙の目を乗せて描くか */
  textured?: boolean;
  /** 押すたびに先端の向きをばらつかせるか */
  rotateJitter?: boolean;
  defaults?: BrushDefaults;
  /** 書き味。指定した項目だけが既定から置き換わる */
  feel?: Partial<BrushFeel>;
  createTip: () => HTMLCanvasElement;
}
