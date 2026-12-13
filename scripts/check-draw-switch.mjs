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

const toolButton = (label) => page.locator(`.tool-bar button[aria-label*="${label}"]`);

// 1. ブラシに切替
await toolButton('ブラシ').click();
await page.waitForTimeout(150);

// 2. キャンバスに描画（ドラッグ）
const area = page.locator('.canvas-area');
const box = await area.boundingBox();
const cx = box.x + box.width / 2;
const cy = box.y + box.height / 2;
await page.mouse.move(cx - 80, cy);
await page.mouse.down();
for (let i = 1; i <= 10; i++) {
  await page.mouse.move(cx - 80 + i * 16, cy + Math.sin(i) * 20);
}
await page.mouse.up();
await page.waitForTimeout(300);

// 3. 別ツールへ切替できるか
await toolButton('選択').click();
await page.waitForTimeout(150);
const selectClass = await toolButton('選択').getAttribute('class');
console.log('after draw, select tool class:', JSON.stringify(selectClass));

// 4. さらにブラシへ戻す
await toolButton('ブラシ').click();
await page.waitForTimeout(150);
const penClass = await page
  .locator('.tool-bar button')
  .first()
  .getAttribute('class');
console.log('back to pen class:', JSON.stringify(penClass));

// 5. 全消しボタン
const clearButton = page.locator('.command-bar button').nth(2);
const disabledBefore = await clearButton.isDisabled();
console.log('clear disabled?', disabledBefore);
if (!disabledBefore) {
  await clearButton.click();
  await page.waitForTimeout(300);
}

// キャンバスに描画が残っているか（クリア後は消えているはず）
const pixels = await page.evaluate(() => {
  const canvas = document.querySelector('canvas.doc');
  const ctx = canvas.getContext('2d');
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let nonWhite = 0;
  for (let i = 0; i < data.length; i += 40) {
    if (data[i + 3] > 0 && (data[i] < 240 || data[i + 1] < 240 || data[i + 2] < 240)) {
      nonWhite++;
    }
  }
  return nonWhite;
});
console.log('non-white samples after clear:', pixels);
console.log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close();
