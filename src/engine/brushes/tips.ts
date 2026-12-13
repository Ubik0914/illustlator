import { seededRandom } from '@/engine/brush';

/**
 * 先端を作るときの共通の道具。
 *
 * 2 つ以上のブラシで使う作り方だけをここに置く。1 つのブラシしか使わない
 * 作り方は、そのブラシのファイルの中に置いてある
 */

/**
 * インクペンの先。縁の硬さだけを変えられる円を作る。
 *
 * G ペン・丸ペン・ミリペンは、実物でも先端の形はどれも丸い。違いは線の太さと
 * 筆圧での太さの変わり方、そして縁のにじみ具合にある。ここでは縁の硬さだけを
 * 引数にして、太さと筆圧は preset 側の標準設定で分ける。
 *
 * hardness は「どこまで真っ黒のままか」を半径の割合で表す。1 に近いほど
 * インクのにじみがない、製図ペンのような硬い縁になる
 */
export function createInkTip(size: number, hardness: number, opacity = 1): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const radius = size / 2 - 1;
  if (hardness >= 0.999) {
    ctx.fillStyle = `rgba(0,0,0,${opacity})`;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, radius, 0, Math.PI * 2);
    ctx.fill();
    return canvas;
  }
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, radius);
  gradient.addColorStop(0, `rgba(0,0,0,${opacity})`);
  gradient.addColorStop(hardness, `rgba(0,0,0,${opacity})`);
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, radius, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

/**
 * 毛先の隙間を彫る。中心から外へ向かう細い筋を抜くことで、
 * 毛の束の間にできる隙間を作る。
 *
 * 筋はストロークに沿って引き伸ばされ、毛の通った跡として見える。鉛筆では
 * これが「線に沿った筋」として邪魔になるが、筆では逆にこれが毛の跡になる
 */
export function carveHairGaps(
  ctx: CanvasRenderingContext2D,
  radius: number,
  count: number,
  random: () => number,
  strength: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  for (let i = 0; i < count; i++) {
    // 均等に配ったうえで少しずらす。完全な乱数だと隙間が固まって穴に見える
    const angle = ((i + random() * 0.7) / count) * Math.PI * 2;
    const halfWidth = radius * (0.015 + random() * 0.045);
    const inner = radius * (0.05 + random() * 0.45);
    ctx.save();
    ctx.rotate(angle);
    ctx.globalAlpha = strength * (0.35 + random() * 0.65);
    ctx.beginPath();
    ctx.ellipse((inner + radius) / 2, 0, (radius * 1.05 - inner) / 2, halfWidth, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/**
 * 角のとれた四角い先。チョークやパステルのように、
 * 削れた角を紙に当てて描く道具に使う。
 *
 * 縁は大きめの粒で崩す。細かく崩してもブラシサイズへ縮小するときに
 * 平均されて消えてしまうため（createPencilTip と同じ理由）
 */
export function createChunkTip(size: number, alpha: number, seed: number, roughness: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const random = seededRandom(seed);
  const half = size * 0.44;

  ctx.translate(size / 2, size / 2);
  ctx.fillStyle = `rgba(0,0,0,${alpha})`;
  ctx.beginPath();
  ctx.roundRect(-half, -half * 0.86, half * 2, half * 1.72, half * 0.3);
  ctx.fill();

  const chip = (composite: GlobalCompositeOperation, count: number) => {
    ctx.globalCompositeOperation = composite;
    ctx.fillStyle = composite === 'destination-out' ? '#000' : `rgba(0,0,0,${alpha})`;
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const distance = half * (0.75 + random() * 0.35);
      ctx.globalAlpha = 0.35 + random() * 0.65;
      ctx.beginPath();
      ctx.arc(
        Math.cos(angle) * distance,
        Math.sin(angle) * distance * 0.86,
        half * roughness * (0.4 + random()),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  };
  chip('source-over', 20);
  chip('destination-out', 26);

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  return canvas;
}

/**
 * 鉛筆の先。芯が紙に当たる面を「粒の集まり」として作る。
 *
 * 1 画素ごとに濃さをばらつかせる作り方では鉛筆に見えない。ブラシサイズへ縮小
 * するときに周囲の画素と平均されてしまい、細かいばらつきが消えて、ただの少し
 * 薄い円になるため。たとえば 256px の先を 24px で使うと 1 画素あたり約 113 画素
 * 分が平均される。そこで、縮小後も残る大きさの粒を重ねて濃淡を作る。
 *
 * ここで作るのは輪郭のざらつきまで。線全体のざらつきは紙の目が受け持つ
 */
export function createPencilTip(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const random = seededRandom(0x9e3779b9);
  const radius = size / 2;
  const center = radius;

  const fillCircle = (x: number, y: number, r: number, alpha: number) => {
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };

  // 芯の当たる面。真円ではなく少しだけ潰した形にする。真円だと向きを変えても
  // 形が変わらないため、押すたびに回しても意味がない。
  //
  // 面そのものはなめらかに塗る。ここに細かい濃淡を作ると、内部の模様が
  // ストロークに沿って引き伸ばされ、線に沿った筋として見えてしまう。
  // 線のざらつきは紙の目（createPaperGrain）が受け持つ
  const semiMajor = radius * 0.97;
  const semiMinor = radius * 0.82;

  ctx.save();
  ctx.translate(center, center);
  ctx.scale(1, semiMinor / semiMajor);

  const core = ctx.createRadialGradient(0, 0, 0, 0, 0, semiMajor);
  core.addColorStop(0, 'rgba(0,0,0,1)');
  core.addColorStop(0.72, 'rgba(0,0,0,0.95)');
  core.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(0, 0, semiMajor, 0, Math.PI * 2);
  ctx.fill();

  // 輪郭だけをざらつかせる。外へ少し出っ張らせ、内へ少し食い込ませることで、
  // きれいな円ではない、芯が紙に当たったような縁になる
  ctx.fillStyle = '#000';
  for (let i = 0; i < 34; i++) {
    const angle = random() * Math.PI * 2;
    const distance = semiMajor * (0.78 + random() * 0.2);
    fillCircle(
      Math.cos(angle) * distance,
      Math.sin(angle) * distance,
      semiMajor * (0.07 + random() * 0.09),
      0.45 + random() * 0.5,
    );
  }
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 34; i++) {
    const angle = random() * Math.PI * 2;
    const distance = semiMajor * (0.8 + random() * 0.25);
    fillCircle(
      Math.cos(angle) * distance,
      Math.sin(angle) * distance,
      semiMajor * (0.07 + random() * 0.1),
      0.5 + random() * 0.5,
    );
  }

  ctx.restore();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  return canvas;
}
