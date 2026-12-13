import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});
await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);
// 既定ツールは既にブラシなのでトグルボタンには触れない

const area = await page.locator('.canvas-area').boundingBox();
const p1 = { x: area.x + area.width / 2 - 60, y: area.y + area.height / 2 };
const p2 = { x: area.x + area.width / 2 + 60, y: area.y + area.height / 2 };

async function tapAt(point) {
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.up();
}

for (const gap of [90, 40, 15]) {
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await tapAt(p1);
  await page.waitForTimeout(gap);
  await tapAt(p2);
  await page.waitForTimeout(400);

  const result = await page.evaluate(({ ax, ay, bx, by }) => {
    const canvas = document.querySelector('canvas.doc');
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    const toCanvas = (x, y) => ({
      x: Math.round(((x - rect.left) / rect.width) * canvas.width),
      y: Math.round(((y - rect.top) / rect.height) * canvas.height),
    });
    const a = toCanvas(ax, ay);
    const b = toCanvas(bx, by);
    const sample = (p) => Array.from(ctx.getImageData(p.x - 12, p.y - 12, 24, 24).data);
    const hasDark = (arr) => {
      for (let i = 0; i < arr.length; i += 4) {
        if (arr[i] < 100 && arr[i + 1] < 100 && arr[i + 2] < 100) return true;
      }
      return false;
    };
    return { first: hasDark(sample(a)), second: hasDark(sample(b)) };
  }, { ax: p1.x, ay: p1.y, bx: p2.x, by: p2.y });

  console.log(`gap=${gap}ms first=${result.first} second=${result.second}`);
}
console.log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close();
