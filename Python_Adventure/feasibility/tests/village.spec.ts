import { expect, test } from '@playwright/test';
import { withSave, skipTalk, pressEnter, pressEscape } from './helpers.ts';

const CLEARED = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08'];

test('村莊：第一次對話給墜飾、商店初期與中期、岔路提示，重新整理後不重演', async ({ page }, info) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await page.setViewportSize({ width: 1440, height: 756 });
  await withSave(page, { cleared: CLEARED, owned: ['sword_wood'], worn: { body: 'body_cloth', main: 'sword_wood' }, gold: 196 });
  await page.goto('./');
  const talk = page.locator('#dialogue');
  const place = (id: string) => page.locator(`[data-place=${id}]`);
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  const enter = async () => {
    await page.getByRole('button', { name: '村莊', exact: true }).click();
    await expect(page.locator('#village-screen')).toBeVisible();
  };
  await page.evaluate(() => document.fonts.ready);
  await enter();
  await expect(talk).toContainText('終於到村莊了');
  await shot('village-arrive');
  await pressEnter(page);
  await expect(talk).toBeHidden();

  // 還沒見過村長時，岔路不開放
  await expect(place('castle')).toHaveAttribute('aria-label', '古堡之路，還沒開放');
  await place('castle').click();
  await page.waitForTimeout(900);
  await shot('village-walking');
  await expect(talk).toContainText('先問問村長該怎麼辦', { timeout: 20_000 });
  await pressEnter(page);
  await expect(page.locator('#talk-guard')).toBeHidden();

  // 用鍵盤選村長
  await place('elder').focus();
  await pressEnter(page);
  await expect(talk).toContainText('你從哥布林的洞窟走出來的', { timeout: 20_000 });
  await shot('village-elder');
  for (const line of ['我好像拿了他們的錢', '本來就是他們從村裡搶走的', '我要怎麼叫出敵人', '戴上這個冒險者墜飾']) {
    await pressEnter(page);
    await expect(talk).toContainText(line);
  }
  await pressEnter(page);
  const gift = page.locator('#village-screen .gift');
  await expect(gift).toContainText('得到冒險者墜飾');
  await expect(gift).toContainText('已經幫你戴在身上');
  await expect(gift.locator('pre')).toHaveText('enemy = hero.findNearest()\nhero.attackEnemy(enemy)');
  await page.waitForTimeout(800);
  await shot('village-gift');
  await pressEnter(page);
  await expect(talk).toContainText('或選一條路出發');
  await pressEnter(page);
  await expect(place('castle')).toHaveAttribute('aria-label', '古堡之路');

  await place('shop').click();
  const shop = page.locator('#shop-screen');
  await expect(shop).toBeVisible({ timeout: 20_000 });
  await expect(shop.locator('.goods button')).toHaveCount(9);
  await expect(shop.locator('.goods h3')).toHaveText(['初期', '中期']);
  await expect(shop.locator('.tabs button')).toHaveText(['全部', '主手', '副手', '頭部', '身體', '飾品', '消耗品']);
  await shot('village-shop');
  await page.click('#shop-back');
  await expect(page.locator('#village-screen')).toBeVisible();
  await place('spring').click();
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await expect(talk).toContainText('拿到的皮鞋派上用場了');
  await skipTalk(page);
  await expect(page.locator('#message')).toContainText('已經幫你穿上皮鞋');
  await shot('village-spring');
  await pressEnter(page);

  // 重新整理：墜飾與事件都在，不重演
  await page.reload();
  await enter();
  await place('elder').click();
  await expect(talk).toContainText('最近哥布林越來越囂張', { timeout: 20_000 });
  await pressEscape(page); // 停在要選擇的那一句
  await expect(talk).toContainText('再送上 500 金幣');
  await talk.getByRole('button', { name: '等一下' }).click();
  await expect(talk).toContainText('想好了再來找我');
  await pressEnter(page);
  await page.click('#village-back');
  await page.click('#map-return');
  await expect(page.locator('#map-equip')).toBeEnabled({ timeout: 20_000 });
  await page.click('#map-equip');
  await expect(page.locator('#equip-screen').getByRole('button', { name: '飾品：冒險者墜飾' })).toBeVisible();
  await shot('village-equip');
  expect(problems).toEqual([]);
});

test('村莊：過第 8 關前不能進去', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await withSave(page, { cleared: CLEARED.slice(0, 7), owned: ['sword_wood'] });
  await page.goto('./');
  await page.getByRole('button', { name: '村莊', exact: true }).click();
  await expect(page.locator('#map-objective')).toHaveText('過了第八關才能進去。');
  await expect(page.locator('#map-return')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#map-depart')).toBeDisabled();
});

test('村莊：飾品欄滿時，墜飾放進背包', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await withSave(page, { cleared: CLEARED, owned: ['ring_mana', 'amulet_health'], worn: { body: 'body_cloth', accessory1: 'ring_mana', accessory2: 'amulet_health' } });
  await page.goto('./');
  await page.getByRole('button', { name: '村莊', exact: true }).click();
  await expect(page.locator('#dialogue')).toBeVisible();
  await pressEnter(page);
  await page.click('[data-place=elder]');
  await skipTalk(page, 20_000);
  await expect(page.locator('#village-screen .gift'), '說完就拿得到').toContainText('飾品欄滿了');
});

for (const [width, height] of [[1366, 768], [1920, 1080]] as const) {
  test(`村莊商店 ${width}：306 金幣買不起中期裝備，350 金幣買得到鐵劍並裝備；酒館可以進出，承接任務後才有討伐路牌`, async ({ page }, info) => {
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
    const gold = width === 1366 ? 306 : 350;
    await page.setViewportSize({ width, height });
    await withSave(page, { cleared: CLEARED, owned: ['sword_wood', 'amulet_adventurer', 'glasses_near'], worn: { body: 'body_cloth', main: 'sword_wood' }, gold, events: ['village-arrived', 'village-elder', ...(gold === 350 ? ['goblin-hunt'] : [])] });
    await page.goto('./');
    const place = (id: string) => page.locator(`[data-place=${id}]`);
    await page.locator('.map-node', { hasText: '村莊' }).evaluate((el: HTMLElement) => el.click());
    await expect(page.locator('#village-screen')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    if (gold === 350) await expect(place('hunt')).toBeVisible();
    else await expect(place('hunt')).toBeHidden();
    await place('tavern').click();
    await expect(page.locator('#tavern-screen')).toBeVisible({ timeout: 20_000 });
    await page.click('#tavern-back');
    await expect(page.locator('#village-screen')).toBeVisible();
    await place('board').click();
    await expect(page.locator('#dialogue')).toContainText('古堡之路', { timeout: 20_000 });
    await pressEscape(page);
    await expect(page.locator('#dialogue')).toBeHidden();

    await place('shop').click();
    const shop = page.locator('#shop-screen');
    await expect(shop).toBeVisible({ timeout: 20_000 });
    const good = (name: string) => shop.locator('.goods').getByRole('button', { name: new RegExp(`^${name}，`) });
    if (gold === 306) {
      for (const [name, missing, effect] of [['鐵劍', 44, '近戰攻擊'], ['偏光眼鏡', 44, '搜尋'], ['鐵盾', 94, '防禦'], ['鎖子甲', 144, '防禦']] as const) {
        await good(name).hover();
        await expect(shop.locator('.detail strong')).toHaveText(name);
        await expect(shop.locator('.detail')).toContainText(effect);
        await expect(shop.locator('.deal')).toContainText(`還差 ${missing} 金幣`);
        await expect(shop.getByRole('button', { name: '購買', exact: true })).toBeDisabled();
      }
      await shot('shop');
      return;
    }
    await good('鐵劍').click();
    await shot('shop');
    await shop.getByRole('button', { name: '購買', exact: true }).click();
    await shop.getByRole('button', { name: '確定購買' }).click();
    await shop.getByRole('button', { name: '穿上' }).click();
    await expect(shop.locator('.deal')).toContainText('正穿在身上');
    await expect(shop.locator('.gold')).toHaveText('0');
    await page.click('#shop-back');
    await place('castle').click();
    await expect(page.locator('#dialogue')).toContainText('近視眼鏡還在背包裡喔', { timeout: 20_000 });
    await page.locator('#dialogue').getByRole('button', { name: '戴上眼鏡' }).click();
    await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#dialogue')).toContainText('後面兩隻特別大');
  });
}
