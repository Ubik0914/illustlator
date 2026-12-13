import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});

async function stubPointerCapture() {
  await page.evaluate(() => {
    const el = document.querySelector('.canvas-area');
    el.setPointerCapture = () => {};
    el.releasePointerCapture = () => {};
  });
}

// x, y は canvas-area 基準のオフセット。実クライアント座標に変換して dispatch する
async function dispatchPointer(type, x, y, pressure, pointerId = 101) {
  await page.evaluate(
    ({ type, x, y, pressure, pointerId }) => {
      const area = document.querySelector('.canvas-area');
      const rect = area.getBoundingClientRect();
      area.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId,
          pointerType: 'pen',
          pressure,
          clientX: rect.left + x,
          clientY: rect.top + y,
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
        }),
      );
    },
    { type, x, y, pressure, pointerId },
  );
}

// areaX, areaY は canvas-area 基準のオフセット。canvas.doc 側の rect と正しく対応付けて画素を見る
async function darkCountAt(areaX, areaY, radius = 20) {
  return page.evaluate(
    ({ areaX, areaY, radius }) => {
      const area = document.querySelector('.canvas-area');
      const areaRect = area.getBoundingClientRect();
      const clientX = areaRect.left + areaX;
      const clientY = areaRect.top + areaY;
      const canvas = document.querySelector('canvas.doc');
      const canvasRect = canvas.getBoundingClientRect();
      const cx = Math.round(((clientX - canvasRect.left) / canvasRect.width) * canvas.width);
      const cy = Math.round(((clientY - canvasRect.top) / canvasRect.height) * canvas.height);
      const ctx = canvas.getContext('2d');
      const data = ctx.getImageData(
        Math.max(0, cx - radius),
        Math.max(0, cy - radius),
        radius * 2,
        radius * 2,
      ).data;
      let dark = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 100 && data[i + 1] < 100 && data[i + 2] < 100) dark++;
      }
      return dark;
    },
    { areaX, areaY, radius },
  );
}

// --- Case 1: pointerdown 筆圧0 → 即動かさずそのまま離す（純タップ）。何かしら描かれるべき
await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await stubPointerCapture();
await dispatchPointer('pointerdown', 300, 300, 0);
await page.waitForTimeout(30);
await dispatchPointer('pointerup', 300, 300, 0);
await page.waitForTimeout(300);
const case1 = await darkCountAt(300, 300);
console.log('case1 (zero-pressure tap, no move) dark px:', case1, case1 > 0 ? 'OK drawn' : 'FAIL nothing drawn');

// --- Case 2: pointerdown 筆圧0 → 直後の pointermove で筆圧1 → 離す（始点と終点の両方が描かれるべき）
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await stubPointerCapture();
await dispatchPointer('pointerdown', 500, 300, 0);
await dispatchPointer('pointermove', 505, 300, 1);
await dispatchPointer('pointermove', 560, 300, 1);
await dispatchPointer('pointerup', 560, 300, 1);
await page.waitForTimeout(300);
const startDark = await darkCountAt(500, 300, 6);
const endDark = await darkCountAt(560, 300, 15);
console.log('case2 (drag after zero pointerdown) start dark px:', startDark, 'end dark px:', endDark);

// --- Case 3: pointerdown 筆圧0.8（通常のペン） → 即座に描かれるべき（従来通り、非回帰確認）
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await stubPointerCapture();
await dispatchPointer('pointerdown', 700, 300, 0.8);
await page.waitForTimeout(30);
await dispatchPointer('pointerup', 700, 300, 0.8);
await page.waitForTimeout(300);
const case3 = await darkCountAt(700, 300);
console.log('case3 (normal pressure tap) dark px:', case3, case3 > 0 ? 'OK drawn' : 'FAIL nothing drawn');

// --- Case 4: 極小・高速ストローク。頭(低圧)→中間(高圧)→尻尾(低圧) の3サンプルを
//     短時間で送り、ストローク全体が中間の高圧サイズで統一されるべき
async function avgDarkRadius(areaX, areaY) {
  return page.evaluate(
    ({ areaX, areaY }) => {
      const area = document.querySelector('.canvas-area');
      const areaRect = area.getBoundingClientRect();
      const clientX = areaRect.left + areaX;
      const clientY = areaRect.top + areaY;
      const canvas = document.querySelector('canvas.doc');
      const canvasRect = canvas.getBoundingClientRect();
      const cx = Math.round(((clientX - canvasRect.left) / canvasRect.width) * canvas.width);
      const cy = Math.round(((clientY - canvasRect.top) / canvasRect.height) * canvas.height);
      const ctx = canvas.getContext('2d');
      const size = 60;
      const data = ctx.getImageData(cx - size / 2, cy - size / 2, size, size).data;
      let dark = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 100 && data[i + 1] < 100 && data[i + 2] < 100) dark++;
      }
      return dark;
    },
    { areaX, areaY },
  );
}

await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await stubPointerCapture();
await dispatchPointer('pointerdown', 900, 300, 0.05); // 頭: 弱い
await dispatchPointer('pointermove', 906, 300, 0.9); // 中間: 強い
await dispatchPointer('pointermove', 912, 300, 0.05); // 尻尾: 弱い
await dispatchPointer('pointerup', 912, 300, 0.02);
await page.waitForTimeout(300);
const headDark = await avgDarkRadius(900, 300);
const tailDark = await avgDarkRadius(912, 300);
console.log('case4 (tiny fast stroke) head dark px:', headDark, 'tail dark px:', tailDark);
console.log(
  headDark > 100 && tailDark > 100
    ? 'OK head/tail both reflect peak pressure'
    : 'FAIL head or tail still using low pressure',
);

// --- Case 5: 極短タップで筆圧が終始ほぼゼロしか観測できないケース。
//     ハードウェアが実際の圧力に達する前に離してしまった想定。
//     観測値をそのまま使うと点がほぼ見えなくなるため、視認できる最低筆圧が適用されるべき
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await stubPointerCapture();
await dispatchPointer('pointerdown', 1100, 300, 0.01);
await dispatchPointer('pointermove', 1102, 300, 0.02);
await dispatchPointer('pointerup', 1102, 300, 0.01);
await page.waitForTimeout(300);
const case5 = await darkCountAt(1100, 300, 15);
console.log(
  'case5 (never-reaches-real-pressure tap) dark px:',
  case5,
  case5 > 80 ? 'OK visibly drawn' : 'FAIL invisible/near-invisible',
);

// --- Case 6: 高速だが移動距離の長いフリック。頭は弱圧のまま残るべき
//     （タップ補正の対象外。全体を最大筆圧で描き直すと離した瞬間に太さが跳ねる）
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await stubPointerCapture();
await dispatchPointer('pointerdown', 300, 500, 0.05);
for (let i = 1; i <= 10; i++) {
  await dispatchPointer('pointermove', 300 + i * 25, 500, i < 5 ? 0.1 : 0.9);
}
await dispatchPointer('pointerup', 550, 500, 0.9);
await page.waitForTimeout(300);
const flickHead = await darkCountAt(302, 500, 20);
const flickTail = await darkCountAt(545, 500, 20);
console.log('case6 (fast long flick) head dark px:', flickHead, 'tail dark px:', flickTail);
console.log(
  flickHead < flickTail && flickTail > 100
    ? 'OK head stays thin, tail thick (no uniform rewrite)'
    : 'FAIL flick was rewritten uniformly or tail missing',
);

// --- Case 7: 弱いタップ(0.25)と強いタップ(0.95)で点の太さが変わるべき
//     （観測できた筆圧をそのまま使う。従来は下限0.5に持ち上げられ一律だった）
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await stubPointerCapture();
await dispatchPointer('pointerdown', 300, 700, 0);
await dispatchPointer('pointermove', 301, 700, 0.25);
await dispatchPointer('pointerup', 301, 700, 0.25);
await page.waitForTimeout(200);
await dispatchPointer('pointerdown', 500, 700, 0, 202);
await dispatchPointer('pointermove', 501, 700, 0.95, 202);
await dispatchPointer('pointerup', 501, 700, 0.95, 202);
await page.waitForTimeout(300);
const lightTap = await darkCountAt(300, 700, 25);
const firmTap = await darkCountAt(500, 700, 25);
console.log('case7 light tap(0.25) dark px:', lightTap, '/ firm tap(0.95) dark px:', firmTap);
console.log(
  lightTap > 0 && firmTap > lightTap * 2
    ? 'OK tap thickness follows detected pressure'
    : 'FAIL tap thickness does not follow pressure',
);

console.log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close();
