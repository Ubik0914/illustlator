import { describe, expect, it } from 'vitest';
import { applyPressure, resolveFeel, DEFAULT_FEEL, NEUTRAL_RESPONSE } from '@/engine/brush';
import { BUILTIN_BRUSH_SPECS, type BuiltinBrushSpec } from '@/engine/brushes';

describe('applyPressure', () => {
  const response = { min: 0.5, max: 2.5, curve: 1 };

  it('筆圧 0 で最小、1 で最大になる', () => {
    expect(applyPressure(response, 0)).toBeCloseTo(0.5);
    expect(applyPressure(response, 1)).toBeCloseTo(2.5);
  });

  it('曲がりが 1 なら筆圧に素直に比例する', () => {
    expect(applyPressure(response, 0.5)).toBeCloseTo(1.5);
  });

  it('曲がりが 1 より大きいと、押し込んで初めて効く', () => {
    const late = applyPressure({ ...response, curve: 2 }, 0.5);
    expect(late).toBeLessThan(1.5);
  });

  it('曲がりが 1 より小さいと、軽く触れただけで大きく効く', () => {
    const early = applyPressure({ ...response, curve: 0.5 }, 0.5);
    expect(early).toBeGreaterThan(1.5);
  });

  it('範囲の外の筆圧は 0〜1 に収める', () => {
    expect(applyPressure(response, -1)).toBeCloseTo(0.5);
    expect(applyPressure(response, 5)).toBeCloseTo(2.5);
  });

  it('効かせない指定なら、どの筆圧でも 1 倍のまま', () => {
    for (const pressure of [0, 0.3, 1]) {
      expect(applyPressure(NEUTRAL_RESPONSE, pressure)).toBe(1);
    }
  });
});

describe('resolveFeel', () => {
  it('指定がなければ、これまでどおり筆圧で 1〜2 倍になる', () => {
    const feel = resolveFeel();
    expect(feel).toEqual(DEFAULT_FEEL);
    expect(applyPressure(feel.sizeResponse, 0)).toBe(1);
    expect(applyPressure(feel.sizeResponse, 1)).toBe(2);
  });

  it('指定した項目だけが置き換わる', () => {
    const feel = resolveFeel({ flow: 0.4 });
    expect(feel.flow).toBe(0.4);
    expect(feel.sizeResponse).toEqual(DEFAULT_FEEL.sizeResponse);
    expect(feel.grainStrength).toBe(1);
  });
});

// 書き味がぶつかっていないことを、値のうえでも見張る。
// 「見た目が違う」は測って確かめたが、あとから設定を触ったときに
// 気づかないまま同じ書き味へ戻ってしまうのを防ぐ
describe('組み込みブラシの書き味', () => {
  const brushes: BuiltinBrushSpec[] = BUILTIN_BRUSH_SPECS;
  const byId = new Map(brushes.map((brush) => [brush.id, brush]));
  const feelOf = (id: string) => resolveFeel(byId.get(id)!.feel);

  it('id が重複していない', () => {
    expect(new Set(brushes.map((b) => b.id)).size).toBe(brushes.length);
  });

  it('名前が重複していない', () => {
    expect(new Set(brushes.map((b) => b.name)).size).toBe(brushes.length);
  });

  // 筆圧で太さを変えるペンは、その「幅の広さ」で見分けられる必要がある
  const sizeSpan = (id: string) => {
    const feel = feelOf(id);
    return feel.sizeResponse.max / feel.sizeResponse.min;
  };

  it('G ペンは押し込んでから大きく開く', () => {
    const feel = feelOf('builtin-g-pen');
    expect(sizeSpan('builtin-g-pen')).toBeGreaterThan(5);
    expect(feel.sizeResponse.curve).toBeGreaterThan(1.4);
  });

  it('筆ペンは触れた瞬間から効く。G ペンとは効き始めが逆になる', () => {
    const brush = feelOf('builtin-brush-pen');
    expect(brush.sizeResponse.curve).toBeLessThan(1);
    expect(feelOf('builtin-g-pen').sizeResponse.curve).toBeGreaterThan(1);
  });

  it('丸ペンは G ペンより幅が狭い', () => {
    expect(sizeSpan('builtin-maru-pen')).toBeLessThan(sizeSpan('builtin-g-pen') / 2);
  });

  it('ミリペンは太さも濃さもまったく変わらない', () => {
    const feel = feelOf('builtin-fineliner');
    expect(feel.sizeResponse).toEqual(NEUTRAL_RESPONSE);
    expect(feel.opacityResponse).toEqual(NEUTRAL_RESPONSE);
  });

  it('ボールペンは太さは変わらず濃さだけが変わる', () => {
    const brush = byId.get('builtin-ballpoint')!;
    expect(brush.defaults?.pressureSize).toBe(false);
    expect(brush.defaults?.pressureOpacity).toBe(true);
    expect(feelOf('builtin-ballpoint').opacityResponse.min).toBeLessThan(0.5);
  });

  it('サインペンはミリペンと違って、わずかに太さが変わる', () => {
    const felt = feelOf('builtin-felt-pen');
    expect(felt.sizeResponse.max).toBeGreaterThan(1);
    expect(felt.sizeResponse.max).toBeLessThan(1.6);
  });

  // 紙の目を使う道具は「食い込みの強さ」で描き味が分かれる
  it('紙の目を使う道具は、食い込みの強さが互いに違う', () => {
    const textured = brushes.filter((brush) => brush.textured);
    expect(textured.length).toBeGreaterThan(4);
    const pencil = feelOf('builtin-pencil').grainStrength;
    const mechanical = feelOf('builtin-mechanical-pencil').grainStrength;
    const chalk = feelOf('builtin-chalk').grainStrength;
    // 硬い芯ほど紙の谷に届かない
    expect(mechanical).toBeLessThan(pencil);
    expect(chalk).toBeLessThan(pencil);
  });

  it('木炭とかすれ筆は、ばらつきと乗り方で分かれている', () => {
    const charcoal = feelOf('builtin-charcoal');
    const dry = feelOf('builtin-dry-brush');
    expect(charcoal.sizeJitter).toBeGreaterThan(dry.sizeJitter + 0.1);
    expect(dry.grainStrength).toBeLessThan(charcoal.grainStrength);
  });

  it('重ねて濃くする道具は、1 回で乗りきらない', () => {
    for (const id of [
      'builtin-airbrush',
      'builtin-color-pencil',
      'builtin-chalk',
      'builtin-round-bristle',
      'builtin-watercolor',
    ]) {
      expect(feelOf(id).flow).toBeLessThan(0.75);
    }
  });

  it('ばらつきや飛び散りは 0〜1 の範囲に収まっている', () => {
    for (const brush of brushes) {
      const feel = resolveFeel(brush.feel);
      expect(feel.flow).toBeGreaterThan(0);
      expect(feel.flow).toBeLessThanOrEqual(1);
      expect(feel.sizeJitter).toBeGreaterThanOrEqual(0);
      expect(feel.sizeJitter).toBeLessThan(1);
      expect(feel.scatter).toBeGreaterThanOrEqual(0);
      expect(feel.scatter).toBeLessThan(1);
      expect(feel.grainStrength).toBeGreaterThan(0);
      expect(feel.grainStrength).toBeLessThanOrEqual(1);
      expect(feel.sizeResponse.min).toBeGreaterThan(0);
      expect(feel.sizeResponse.max).toBeGreaterThanOrEqual(feel.sizeResponse.min);
    }
  });

  // 「筆圧の効き方」がまるごと同じペンが並んでいないかを見張る
  it('筆圧で太さを変えるペンの効き方が、互いに重なっていない', () => {
    const seen = new Map<string, string>();
    for (const brush of brushes) {
      if (brush.defaults?.pressureSize !== true) {
        continue;
      }
      const feel = resolveFeel(brush.feel);
      const key = `${feel.sizeResponse.min}/${feel.sizeResponse.max}/${feel.sizeResponse.curve}`;
      expect(seen.has(key), `${brush.name} と ${seen.get(key)} の筆圧の効き方が同じ`).toBe(false);
      seen.set(key, brush.name);
    }
    expect(seen.size).toBeGreaterThan(5);
  });
});
