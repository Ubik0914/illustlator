import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});
await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await page.waitForTimeout(900);

const tabs = page.locator('.color-tab-row button');
console.log('tab count:', await tabs.count());
for (let i = 0; i < (await tabs.count()); i++) {
  console.log('tab label:', await tabs.nth(i).textContent());
}

// 円タブ（既定）でホイールが存在するか
console.log('wheel visible (default):', await page.locator('.color-wheel').isVisible());

// 現行タブへ切替
await tabs.nth(1).click();
await page.waitForTimeout(150);
console.log('current tab -> sv square visible:', await page.locator('.color-sv').isVisible());
console.log('current tab -> hue slider visible:', await page.locator('.hue-slider').isVisible());

// RGB タブへ切替
await tabs.nth(2).click();
await page.waitForTimeout(150);
const rgbInputs = page.locator('.rgb-picker input[type="number"]');
console.log('rgb number inputs:', await rgbInputs.count());

// RGB の R を 255 に変更し、色が反映されるか
await rgbInputs.nth(0).fill('255');
await rgbInputs.nth(0).dispatchEvent('change');
await page.waitForTimeout(150);
const swatchColor = await page.locator('.color-swatch').evaluate((el) => getComputedStyle(el).backgroundColor);
console.log('swatch after R=255:', swatchColor);

console.log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close();
