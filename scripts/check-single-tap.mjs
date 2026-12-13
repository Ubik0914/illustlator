import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);
// 既定ツールは既にブラシなので、トグルボタンには触れない

const area = await page.locator('.canvas-area').boundingBox();
const p = { x: area.x + area.width / 2, y: area.y + area.height / 2 };

await page.mouse.move(p.x, p.y);
await page.mouse.down();
await page.mouse.up();
await page.waitForTimeout(500);

const result = await page.evaluate(({ px, py }) => {
  const canvas = document.querySelector('canvas.doc');
  const ctx = canvas.getContext('2d');
  const rect = canvas.getBoundingClientRect();
  const cx = Math.round(((px - rect.left) / rect.width) * canvas.width);
  const cy = Math.round(((py - rect.top) / rect.height) * canvas.height);
  const data = ctx.getImageData(cx - 15, cy - 15, 30, 30).data;
  let dark = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] < 100) dark++;
  }
  return { dark, canvasSize: `${canvas.width}x${canvas.height}` };
}, { px: p.x, py: p.y });
console.log(result);
await browser.close();
