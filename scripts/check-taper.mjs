import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await page.waitForTimeout(900);

// React の range へ値を流し込む（native setter + input イベント）
async function setSlider(labelText, value) {
  await page.evaluate(
    ({ labelText, value }) => {
      const rows = [...document.querySelectorAll('.prop-row')];
      const row = rows.find((r) => r.textContent.includes(labelText));
      const input = row.querySelector('input[type="range"]');
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value',
      ).set;
      setter.call(input, String(value));
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
    { labelText, value },
  );
}

await setSlider('入り', 80);
await setSlider('抜き', 80);
await page.waitForTimeout(200);

// マウスで長い水平線を描く（マウスは筆圧一定なのでテーパーだけが太さを変える）
const area = await page.locator('.canvas-area').boundingBox();
const y = area.y + area.height / 2;
const x0 = area.x + area.width / 2 - 200;
const x1 = area.x + area.width / 2 + 200;
await page.mouse.move(x0, y);
await page.mouse.down();
for (let i = 1; i <= 20; i++) {
  await page.mouse.move(x0 + ((x1 - x0) * i) / 20, y);
}
await page.mouse.up();
await page.waitForTimeout(500);

// 縦方向の太さ（ダーク画素の縦カウント）を頭・中間・尻尾で比較
async function thicknessAt(clientX) {
  return page.evaluate(
    ({ clientX, clientY }) => {
      const canvas = document.querySelector('canvas.doc');
      const ctx = canvas.getContext('2d');
      const rect = canvas.getBoundingClientRect();
      const cx = Math.round(((clientX - rect.left) / rect.width) * canvas.width);
      const cy = Math.round(((clientY - rect.top) / rect.height) * canvas.height);
      const data = ctx.getImageData(cx, cy - 60, 1, 120).data;
      let dark = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 100) dark++;
      }
      return dark;
    },
    { clientX, clientY: y },
  );
}

const head = await thicknessAt(x0 + 8);
const mid = await thicknessAt((x0 + x1) / 2);
const tail = await thicknessAt(x1 - 8);
console.log('thickness head:', head, 'mid:', mid, 'tail:', tail);
console.log(
  head < mid * 0.6 && tail < mid * 0.6 && mid > 10
    ? 'OK taper in/out thins both ends'
    : 'FAIL taper not applied',
);
console.log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close();
