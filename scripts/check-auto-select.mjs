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

const area = await page.locator('.canvas-area').boundingBox();
const cx = area.x + area.width / 2;
const cy = area.y + area.height / 2;

// 黒い線を描く（境界を作る）
await page.mouse.move(cx - 80, cy);
await page.mouse.down();
await page.mouse.move(cx + 80, cy, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(300);

// 選択ツール → 自動 に切替
await page.locator('.tool-bar button[aria-label*="選択"]').click();
await page.waitForTimeout(150);
await page.locator('.select-toolbar button', { hasText: '自動' }).click();
await page.waitForTimeout(150);

// 白い背景をクリック → 白領域が選択されるはず
await page.mouse.click(cx, cy - 120);
await page.waitForTimeout(400);

const releaseDisabled = await page
  .locator('.select-toolbar button', { hasText: '解除' })
  .isDisabled();
console.log('auto-select created selection (解除 enabled)?', !releaseDisabled);

// 選択枠（白黒破線）が表示されているか
const outline = await page.evaluate(() => {
  const canvas = document.querySelector('canvas.doc');
  const ctx = canvas.getContext('2d');
  // 表示キャンバスではなく、選択境界の視覚確認は困難なため選択の存在だけ確認済み
  return canvas != null && ctx != null;
});
console.log('canvas ok:', outline);

// ブラシに戻して選択範囲外（黒線の下側は選択外のはず）に描けないこと
// 黒線が横断しているため、上半分クリック選択なら下半分は選択外
await page.locator('.tool-bar button').first().click();
await page.waitForTimeout(150);
await page.mouse.move(cx, cy + 120);
await page.mouse.down();
await page.mouse.move(cx + 40, cy + 120, { steps: 4 });
await page.mouse.up();
await page.waitForTimeout(300);

const belowDark = await page.evaluate(() => {
  const canvas = document.querySelector('canvas.doc');
  const ctx = canvas.getContext('2d');
  const rect = canvas.getBoundingClientRect();
  const cw = canvas.width;
  const midY = Math.round(canvas.height / 2);
  const data = ctx.getImageData(Math.round(cw / 2) - 20, midY + 150, 80, 30).data;
  let dark = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] < 100) dark++;
  }
  return dark;
});
console.log('stroke below line (outside selection, should be 0):', belowDark);
console.log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close();
