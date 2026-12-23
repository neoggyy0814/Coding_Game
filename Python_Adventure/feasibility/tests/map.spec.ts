import { expect, test } from '@playwright/test';
import { typeCode } from './helpers.ts';

test('世界地圖：過關後打勾，沿道路走到第二關並出發，未製作的關卡不能進入', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 756 });
  await page.goto('./');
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
  await expect(page.locator('#message')).toHaveText('完成目標！', { timeout: 20_000 });
  await page.screenshot({ path: info.outputPath('map-won.png') });
  await page.click('#to-map');
  await expect(node('草原起點')).toHaveAttribute('aria-label', /已通關/);

  // 走動期間的流暢度：每秒畫出的格數
  const fps = page.evaluate(() => new Promise<number>((resolve) => {
    let count = 0;
    const start = performance.now();
    const tick = (now: number) => { count++; if (now - start < 1500) requestAnimationFrame(tick); else resolve((count * 1000) / (now - start)); };
    requestAnimationFrame(tick);
  }));
  await node('森林小徑').click();
  await expect(page.locator('#map-depart'), '走動時不能出發').toBeDisabled();
  await page.waitForTimeout(700);
  await page.screenshot({ path: info.outputPath('map-walking.png') });
  console.log(`${info.project.name} 地圖走動：每秒 ${(await fps).toFixed(1)} 格`);
  await expect(page.locator('#map-depart')).toBeEnabled();
  await expect(name).toHaveText('02 森林小徑');
  await page.screenshot({ path: info.outputPath('map-second.png') });

  await node('精靈之泉').click();
  await expect(page.locator('#map-missing')).toBeVisible();
  await expect(page.locator('#map-return')).toBeVisible();
  await page.screenshot({ path: info.outputPath('map-fork.png') });
  await expect(page.locator('#map-equip')).toBeDisabled();

  // 拖曳只移動視線；再點還沒去過的另一條岔路，勇者沿路繞過去
  const view = (await page.locator('#map-clip').boundingBox())!;
  const middle = view.x + view.width / 2;
  const drag = async (from: number, to: number) => {
    await page.mouse.move(middle, view.y + from);
    await page.mouse.down();
    await page.mouse.move(middle, view.y + to, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(100);
  };
  await drag(150, 520);
  await expect(page.locator('#map-recenter')).toBeHidden(); // 已經是最遠的一關
  await drag(520, 150);
  await expect(name).toHaveText('04 精靈之泉');
  await expect(page.locator('#map-recenter')).toBeVisible();
  await drag(520, 330);
  await expect(node('草原起點')).toBeVisible();
  await page.screenshot({ path: info.outputPath('map-dragged.png') });
  // 從節點上開始拖曳不算點選
  const start = (await node('森林小徑').boundingBox())!;
  await page.mouse.move(start.x + 60, start.y + 20);
  await page.mouse.down();
  await page.mouse.move(start.x + 60, start.y + 120, { steps: 8 });
  await page.mouse.up();
  await expect(name).toHaveText('04 精靈之泉');
  await node('古堡之路').click();
  await expect(name).toHaveText('03 古堡之路');
  await expect(page.locator('#map-return')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#map-depart')).toBeEnabled();
  await page.screenshot({ path: info.outputPath('map-other-fork.png') });

  // 滾輪、方向鍵與「回到勇者」
  await page.mouse.move(middle, view.y + 300);
  await page.mouse.wheel(0, 700);
  await expect(node('草原起點')).toBeVisible();
  await page.click('#map-recenter');
  await expect(page.locator('#map-recenter')).toBeHidden();
  await page.locator('#map-clip').press('ArrowDown');
  await expect(page.locator('#map-recenter')).toBeVisible();

  await page.click('#map-return');
  await expect(name).toHaveText('02 森林小徑');
  await expect(page.locator('#map-depart')).toBeEnabled();
  await page.click('#map-depart');
  await expect(page.locator('#level-name')).toHaveText('第二關');
  await page.click('#back');
  await expect(name).toHaveText('02 森林小徑');
  expect(errors).toEqual([]);
});
