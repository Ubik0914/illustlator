import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await page.waitForTimeout(900);

await page.evaluate(() => {
  const el = document.querySelector('.canvas-area');
  el.setPointerCapture = () => {};
  el.releasePointerCapture = () => {};
});

async function dispatchPointer(type, x, y, pressure, pointerId) {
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
      const data = ctx.getImageData(cx - radius, cy - radius, radius * 2, radius * 2).data;
      let dark = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 100) dark++;
      }
      return dark;
    },
    { areaX, areaY, radius },
  );
}

// Apple Pencil を模して同一 pointerId(77) を使い回す。
// 1本目のストロークの pointerup を意図的に落とし、2本目が描けるか確認する
await dispatchPointer('pointerdown', 300, 300, 0.8, 77);
await dispatchPointer('pointermove', 340, 300, 0.8, 77);
await dispatchPointer('pointermove', 380, 300, 0.8, 77);
// pointerup を送らない（ドロップを再現）
await page.waitForTimeout(150);

await dispatchPointer('pointerdown', 600, 300, 0.8, 77);
await dispatchPointer('pointermove', 640, 300, 0.8, 77);
await dispatchPointer('pointerup', 640, 300, 0.8, 77);
await page.waitForTimeout(400);

const firstStroke = await darkCountAt(340, 300);
const secondStroke = await darkCountAt(620, 300);
console.log('first stroke (lost pointerup) dark px:', firstStroke);
console.log('second stroke (same pointerId) dark px:', secondStroke);
console.log(
  firstStroke > 0 && secondStroke > 0
    ? 'OK recovered from lost pointerup with reused pointerId'
    : 'FAIL second stroke blocked',
);
console.log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close();
