import { describe, expect, it } from 'vitest';
import { placeHoverTip, tip, hint, TIP_GAP, TIP_MARGIN } from '@/components/tipAttrs';

const VIEWPORT = { width: 1000, height: 800 };
const SIZE = { width: 120, height: 20 };

describe('placeHoverTip（下側）', () => {
  it('アンカーの真下・中央に置く', () => {
    const anchor = { left: 400, top: 100, width: 40, height: 24 };
    expect(placeHoverTip(anchor, SIZE, VIEWPORT)).toEqual({
      left: 400 + 20 - 60,
      top: 100 + 24 + TIP_GAP,
    });
  });

  it('下に入らないときは上へ逃がす', () => {
    const anchor = { left: 400, top: 760, width: 40, height: 24 };
    expect(placeHoverTip(anchor, SIZE, VIEWPORT).top).toBe(760 - TIP_GAP - SIZE.height);
  });

  it('左右にはみ出す場合は画面内へ寄せる', () => {
    expect(placeHoverTip({ left: 0, top: 100, width: 20, height: 20 }, SIZE, VIEWPORT).left).toBe(
      TIP_MARGIN,
    );
    expect(placeHoverTip({ left: 990, top: 100, width: 20, height: 20 }, SIZE, VIEWPORT).left).toBe(
      VIEWPORT.width - TIP_MARGIN - SIZE.width,
    );
  });

  it('上下どちらにも入らないときは画面下端に収める', () => {
    const anchor = { left: 400, top: 0, width: 40, height: 795 };
    expect(placeHoverTip(anchor, SIZE, VIEWPORT).top).toBe(
      VIEWPORT.height - TIP_MARGIN - SIZE.height,
    );
  });
});

describe('placeHoverTip（右側）', () => {
  it('アンカーの右・高さ中央に置く', () => {
    const anchor = { left: 4, top: 200, width: 32, height: 32 };
    expect(placeHoverTip(anchor, SIZE, VIEWPORT, 'right')).toEqual({
      left: 4 + 32 + TIP_GAP,
      top: 200 + 16 - 10,
    });
  });

  it('右に入らないときは左へ逃がす', () => {
    const anchor = { left: 900, top: 200, width: 32, height: 32 };
    expect(placeHoverTip(anchor, SIZE, VIEWPORT, 'right').left).toBe(900 - TIP_GAP - SIZE.width);
  });

  it('左右どちらにも入らないときは画面右端に収める', () => {
    const anchor = { left: 0, top: 200, width: 995, height: 32 };
    expect(placeHoverTip(anchor, SIZE, VIEWPORT, 'right').left).toBe(
      VIEWPORT.width - TIP_MARGIN - SIZE.width,
    );
  });

  it('縦方向は画面内に収める', () => {
    const anchor = { left: 4, top: 795, width: 32, height: 32 };
    expect(placeHoverTip(anchor, SIZE, VIEWPORT, 'right').top).toBe(
      VIEWPORT.height - TIP_MARGIN - SIZE.height,
    );
  });
});

describe('tip / hint', () => {
  it('tip はホバー文言と読み上げ名をそろえる', () => {
    expect(tip('ぼかし')).toEqual({ 'data-tip': 'ぼかし', 'aria-label': 'ぼかし' });
  });

  it('右側表示は data-tip-side を付ける', () => {
    expect(tip('ぼかし', 'right')).toEqual({
      'data-tip': 'ぼかし',
      'data-tip-side': 'right',
      'aria-label': 'ぼかし',
    });
  });

  it('hint は読み上げ名を上書きしない', () => {
    expect(hint('レイヤーを削除')).toEqual({ 'data-tip': 'レイヤーを削除' });
  });
});
