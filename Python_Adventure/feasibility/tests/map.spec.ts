import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { closeReward, openGame, typeCode, withSave, pressEscape } from './helpers.ts';

test('世界地圖：過關後打勾，點第二關走過去直接進入，不能進去的地方不走動', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // 八關都做好了：測試時拿掉最後一關的關卡檔
  await page.route('**/assets/index-*.js', async (route) => {
    const body = await readFile(new URL(`../../${process.env.PAGE_DIR ?? 'dist-v1.2'}/assets/${route.request().url().split('/').pop()}`, import.meta.url), 'utf8');
    const without = body.replace(/,levelId:(["'`])v1-08\1/, '');
    expect(without).not.toBe(body);
    await route.fulfill({ body: without, contentType: 'text/javascript' });
  });
  await page.setViewportSize({ width: 1440, height: 756 });
  await openGame(page);
  const name = page.locator('#map-name');
  const node = (label: string) => page.getByRole('button', { name: new RegExp(label) });
  await expect(name).toHaveText('01 草原起點');
  await expect(page.locator('#map-return')).toBeHidden();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath('map-start.png') });

  await page.click('#map-depart');
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, 'hero.moveRight(2)');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('完成目標！', { timeout: 20_000 });
  await page.screenshot({ path: info.outputPath('map-won.png') });
  await closeReward(page);
  await page.click('#to-map');
  await expect(node('草原起點')).toHaveAttribute('aria-label', /已通關/);

  // 走動期間的流暢度：每秒畫出的格數
  const fps = page.evaluate(() => new Promise<number>((resolve) => {
    let count = 0;
    const start = performance.now();
    const tick = (now: number) => { count++; if (now - start < 1500) requestAnimationFrame(tick); else resolve((count * 1000) / (now - start)); };
    requestAnimationFrame(tick);
  }));
  await node('三叉路口').click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: info.outputPath('map-walking.png') });
  await expect(page.locator('#level-name'), '走完直接進入').toHaveText('第二關');
  console.log(`${info.project.name} 地圖走動：每秒 ${(await fps).toFixed(1)} 格`);
  await page.click('#back');
  await expect(name).toHaveText('02 三叉路口');
  await page.screenshot({ path: info.outputPath('map-second.png') });

  // 拖曳只移動視線；最遠的一關還沒有關卡檔，只顯示說明
  const view = (await page.locator('#map-clip').boundingBox())!;
  const middle = view.x + view.width / 2;
  const drag = async (from: number, to: number) => {
    await page.mouse.move(middle, view.y + from);
    await page.mouse.down();
    await page.mouse.move(middle, view.y + to, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(100);
  };
  for (let n = 0; n < 8 && !await node('洞口的埋伏').isVisible(); n++) await drag(150, 520);
  await expect(name).toHaveText('02 三叉路口');
  await expect(page.locator('#map-recenter')).toBeVisible();
  await page.screenshot({ path: info.outputPath('map-dragged.png') });
  // 從節點上開始拖曳不算點選
  const start = (await node('洞口的埋伏').boundingBox())!;
  await page.mouse.move(start.x + 60, start.y + 20);
  await page.mouse.down();
  await page.mouse.move(start.x + 60, start.y + 60, { steps: 8 });
  await page.mouse.up();
  await expect(name).toHaveText('02 三叉路口');
  await node('洞口的埋伏').click();
  await expect(name).toHaveText('08 洞口的埋伏');
  await page.waitForTimeout(300);
  await expect(page.locator('#map-return'), '沒有走動').toBeVisible();
  await expect(page.locator('#map-missing')).toBeVisible();
  await expect(page.locator('#map-depart')).toBeHidden();
  await page.screenshot({ path: info.outputPath('map-missing.png') });

  // 滾輪、方向鍵與「回到勇者」
  await page.mouse.move(middle, view.y + 300);
  await page.mouse.wheel(0, 700);
  await expect(page.locator('#map-recenter')).toBeVisible();
  await page.click('#map-recenter');
  await expect(page.locator('#map-recenter')).toBeHidden();
  await page.locator('#map-clip').press('ArrowDown');
  await expect(page.locator('#map-recenter')).toBeVisible();
  await page.click('#map-return');
  await expect(name, '往回走只走過去，不進入').toHaveText('01 草原起點');
  await expect(page.locator('#map-depart')).toBeEnabled();

  // 重新整理後站在下一個要玩的關卡
  await page.reload();
  await expect(name).toHaveText('02 三叉路口');
  await page.click('#map-depart');
  await expect(page.locator('#level-name')).toHaveText('第二關');
  await page.click('#back');
  await expect(name).toHaveText('02 三叉路口');
  expect(errors).toEqual([]);
});

test('世界地圖：快速走過去、點一下略過、減少動態時直接進入；村莊相同', async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await withSave(page, { cleared: ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08'], owned: [], worn: { body: 'body_cloth' } });
  await openGame(page);
  const node = (label: string) => page.locator('.map-node', { hasText: label });
  const level = page.locator('#level-name');
  await page.evaluate(() => document.fonts.ready);

  // 站在村莊縮圖中間的路上；關卡則站在橢圓的正中心
  const feet = () => page.evaluate(() => {
    const [hero, disc] = [document.querySelector('#map-hero')!.getBoundingClientRect(), document.querySelector('.map-node[aria-pressed=true]')!.getBoundingClientRect()];
    return [hero.left + hero.width * (150 / 300) - (disc.left + disc.width / 2), hero.top + hero.height * (260 / 300) - (disc.top + disc.height * (document.querySelector('.map-node[aria-pressed=true]')!.classList.contains('village') ? 0.844 : 0.5))];
  });
  expect(Math.max(...(await feet()).map(Math.abs)), '村莊').toBeLessThan(3);
  await page.screenshot({ path: info.outputPath('village.png') });
  await page.click('#map-return');
  await expect(page.locator('#map-name')).toHaveText('08 洞口的埋伏');
  await expect(page.locator('#map-depart')).toBeEnabled();
  expect(Math.max(...(await feet()).map(Math.abs)), '第 8 關').toBeLessThan(3);
  // 村莊的屋頂不會蓋到後面關卡的名牌
  const [roof, name] = await Promise.all([page.locator('.map-node.village').boundingBox(), page.locator('.map-node', { hasText: '9A' }).locator('.name').boundingBox()]);
  expect(name!.x + name!.width).toBeLessThan(roof!.x);
  await page.screenshot({ path: info.outputPath('village-behind.png') });

  // 走兩段路，最長 1.5 秒；走動時不能按「出發」
  let start = Date.now();
  await node('路口的哨兵').evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#map-depart')).toBeDisabled();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('walking.png') });
  await expect(level).toHaveText('第六關');
  expect(Date.now() - start).toBeLessThan(2600);
  await pressEscape(page);

  // 走動時點一下，直接到達
  await page.click('#back');
  start = Date.now();
  await node('草原起點').evaluate((el: HTMLElement) => el.click());
  await page.locator('#map-clip').click({ position: { x: 40, y: 200 } });
  await expect(level).toHaveText('第一關', { timeout: 1000 });

  // 點目前所站的關卡，直接進入
  await page.click('#back');
  await node('草原起點').click();
  await expect(page.locator('#level-screen')).toBeVisible();

  await page.click('#back');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await node('村莊').evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#village-screen')).toBeVisible({ timeout: 300 });
  await expect(page.locator('#dialogue')).toContainText('終於到村莊了'); // 圖片載入後才說話
  await pressEscape(page);
  await page.click('#village-back');
  await expect(page.locator('#map-depart')).toHaveText('進入村莊');
  await page.waitForTimeout(200);
  await page.screenshot({ path: info.outputPath('at-village.png') });
});
