import { chromium, devices } from 'playwright';

const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['iPad Pro 11'] });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

const buttons = page.locator('.tool-bar button');
const count = await buttons.count();
const report = [];
for (let i = 0; i < count; i++) {
  const box = await buttons.nth(i).boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(120);
  const cls = await buttons.nth(i).getAttribute('class');
  const title = await buttons.nth(i).getAttribute('aria-label');
  report.push(`${title}: ${cls || '(none)'}`);
}
console.log(report.join('\n'));

// タッチで描画 → 全消し
const penBox = await buttons.first().boundingBox();
await page.touchscreen.tap(penBox.x + 10, penBox.y + 10);
await page.waitForTimeout(150);
const area = await page.locator('.canvas-area').boundingBox();
const cx = area.x + area.width / 2;
const cy = area.y + area.height / 2;
await page.touchscreen.tap(cx, cy);
await page.waitForTimeout(250);
const clearButton = page.locator('.command-bar button').nth(2);
console.log('clear disabled?', await clearButton.isDisabled());
const clearBox = await clearButton.boundingBox();
await page.touchscreen.tap(clearBox.x + 5, clearBox.y + 5);
await page.waitForTimeout(250);
console.log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close();
