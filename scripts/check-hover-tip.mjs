import { chromium } from 'playwright';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});
await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
await page.waitForTimeout(900);

const tipBox = async () => {
  const tip = page.locator('.hover-tip');
  if ((await tip.count()) === 0) {
    return null;
  }
  return { text: (await tip.textContent()).trim(), box: await tip.boundingBox() };
};

// 1. ツールバー（縦並び）: ホバーで機能名が右側に出る
const brushButton = page.locator('.tool-bar button').nth(0);
const brushBox = await brushButton.boundingBox();
await brushButton.hover();
console.log('hover 直後（遅延中）:', await tipBox());
await page.waitForTimeout(500);
const toolTip = await tipBox();
console.log('ツールバー:', toolTip?.text);
console.log('  ボタンの右側に出ている?', toolTip.box.x > brushBox.x + brushBox.width);

// 2. 別のツールへ移すと即座に内容が入れ替わる
await page.locator('.tool-bar button').nth(1).hover();
await page.waitForTimeout(60);
console.log('隣のツールへ移動（遅延なしで切替）:', (await tipBox())?.text);

// 3. 離すと消える
await page.mouse.move(700, 500);
await page.waitForTimeout(120);
console.log('離した後:', await tipBox());

// 4. コマンドバー（横並び）: 下側に出る
const undo = page.locator('.command-bar button').nth(0);
const undoBox = await undo.boundingBox();
await undo.hover();
await page.waitForTimeout(500);
const undoTip = await tipBox();
console.log('コマンドバー:', undoTip?.text);
console.log('  ボタンの下側に出ている?', undoTip.box.y > undoBox.y + undoBox.height);

// 5. クリックすると消え、離れるまで再表示しない
await undo.click({ force: true });
await page.waitForTimeout(500);
console.log('クリック後:', await tipBox());

// 6. 右パネル（レイヤー）でも画面内に収まる
const addLayer = page.locator('.layer-actions-top button').nth(0);
await addLayer.hover();
await page.waitForTimeout(500);
const layerTip = await tipBox();
console.log('レイヤーパネル:', layerTip?.text);
console.log('  画面内に収まっている?', layerTip.box.x + layerTip.box.width <= 1400);

// 7. パネル内のスクロール領域からはみ出して表示できる（overflow に切られない）
const eye = page.locator('.layer-eye').first();
await eye.hover();
await page.waitForTimeout(500);
console.log('レイヤー行:', (await tipBox())?.text);

await page.screenshot({ path: 'scripts/hover-tip.png' });

// 8. title 属性は残っていない（ネイティブのツールチップと二重に出ない）
const titled = await page.locator('[title]').count();
console.log('title 属性が残っている要素数:', titled);

console.log('errors:', errors.length ? errors : 'none');
await browser.close();
