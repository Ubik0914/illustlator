import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
await page.waitForTimeout(1500);

const buttons = page.locator('.tool-bar button');
const count = await buttons.count();
console.log('tool buttons:', count);

const report = [];
for (let i = 0; i < count; i++) {
  const title = await buttons.nth(i).getAttribute('aria-label');
  await buttons.nth(i).click({ force: false, timeout: 3000 }).catch((e) => {
    report.push(`${title}: CLICK FAILED ${e.message.split('\n')[0]}`);
  });
  await page.waitForTimeout(120);
  const active = await buttons.nth(i).getAttribute('class');
  report.push(`${title}: class=${active}`);
}
console.log(report.join('\n'));
console.log('--- errors:');
console.log(errors.length ? errors.join('\n') : 'none');
await page.screenshot({ path: join(tmpdir(), 'tools.png') });
await browser.close();
