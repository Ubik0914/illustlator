import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

const activeRow = page.locator('.layer-item.active').first();
await activeRow.click();
await page.waitForTimeout(600);

const metrics = await page.evaluate(() => {
  const wrap = document.querySelector('.layer-detail-wrap');
  const detail = document.querySelector('.layer-detail');
  if (!wrap || !detail) {
    return { wrap: null };
  }
  const wrapStyle = getComputedStyle(wrap);
  return {
    wrapClass: wrap.className,
    wrapRows: wrapStyle.gridTemplateRows,
    wrapHeight: wrap.getBoundingClientRect().height,
    detailHeight: detail.getBoundingClientRect().height,
    detailScrollHeight: detail.scrollHeight,
  };
});
console.log(JSON.stringify(metrics, null, 2));
console.log('errors:', errors.length ? errors : 'none');
await page.screenshot({
  path: 'scripts/layer-detail.png',
  clip: { x: 1150, y: 300, width: 250, height: 400 },
});
await browser.close();
