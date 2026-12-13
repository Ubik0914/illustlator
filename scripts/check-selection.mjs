import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
page.on('console', (message) => {
  if (message.type() === 'error') {
    errors.push(`console: ${message.text()}`);
  }
});
await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

// 選択ツールに切替（aria-label に「選択」）
await page.locator('.tool-bar button[aria-label*="選択"]').click();
await page.waitForTimeout(150);

// 矩形選択をドラッグ
const area = await page.locator('.canvas-area').boundingBox();
const cx = area.x + area.width / 2;
const cy = area.y + area.height / 2;
await page.mouse.move(cx - 100, cy - 80);
await page.mouse.down();
await page.mouse.move(cx + 100, cy + 80, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(400);

// 表示キャンバスに選択枠（白黒パターン）が描かれているか
const stats = await page.evaluate(() => {
  const canvas = document.querySelector('canvas.doc');
  const ctx = canvas.getContext('2d');
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let dark = 0;
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    total++;
    if (data[i] < 100 && data[i + 1] < 100 && data[i + 2] < 100) {
      dark++;
    }
  }
  return { dark, total };
});
console.log('dark pixels on display canvas:', stats.dark);

// 選択ツールバーの解除ボタンが有効になっているか（=選択が存在するか）
const releaseDisabled = await page
  .locator('.select-toolbar button', { hasText: '解除' })
  .isDisabled()
  .catch(() => 'toolbar-not-found');
console.log('解除 disabled?:', releaseDisabled);

// ブラシに切替→選択範囲の内側に描画→外側に描画→制限確認
await page.locator('.tool-bar button').first().click();
await page.waitForTimeout(150);
await page.mouse.move(cx - 150, cy);
await page.mouse.down();
await page.mouse.move(cx + 150, cy, { steps: 12 });
await page.mouse.up();
await page.waitForTimeout(400);
const after = await page.evaluate(() => {
  const canvas = document.querySelector('canvas.doc');
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const mid = Math.floor(canvas.height / 2);
  const center = ctx.getImageData(Math.floor(w / 2), mid, 1, 1).data;
  const left = ctx.getImageData(Math.floor(w / 2) - 220, mid, 1, 1).data;
  return { center: Array.from(center), outsideLeft: Array.from(left) };
});
console.log('stroke inside selection (should be dark):', after.center);
console.log('stroke outside selection (should be white):', after.outsideLeft);
console.log('errors:', errors.length ? errors.join('\n') : 'none');
await page.screenshot({ path: 'scripts/selection.png' });
await browser.close();
