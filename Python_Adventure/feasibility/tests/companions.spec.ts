import { expect, test, type Page } from '@playwright/test';
import { swapTo, typeCode, withSave, skipTalk, pressEnter, pressEscape } from './helpers.ts';

/** 路上與城堡加入的同伴：盜賊 */
const FIRST = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08'];
const MET = ['village-arrived', 'village-elder'];
const ROAD = [...FIRST, 'v1-09a', 'v1-10a', 'v1-11a'];
const WORN = { body: 'body_cloth', head: 'head_leather', main: 'sword_wood', off: 'shield_wood', gloves: 'gloves_leather', accessory1: 'amulet_adventurer' };
const BEAT = 'while True:\n    enemy = hero.findNearest()\n    if enemy:\n        hero.attackEnemy(enemy)\n    else:\n        hero.moveRight()';

async function start(page: Page, save: object): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await withSave(page, { version: 12, events: MET, gold: 100, worn: WORN, owned: Object.values(WORN), ...save });
  await page.goto('./');
  await page.evaluate(() => document.fonts.ready);
  return problems;
}
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!));
const node = (page: Page, name: string) => page.locator('.map-node', { hasText: name });
const talk = (page: Page) => page.locator('#dialogue');
const press = (page: Page, name: string) => talk(page).getByRole('button', { name, exact: true }).click();
/** 打贏盜賊，停在最後的選擇 */
async function beatThief(page: Page): Promise<void> {
  await node(page, '城門前的營地').evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await skipTalk(page);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, BEAT);
  await page.click('#run');
  await skipTalk(page, 60_000);
  await expect(talk(page)).toContainText('從來沒有人「給」過我東西');
}

test('盜賊關：沒寫 if 的程式在煙霧時停下並說明原因', async ({ page }) => {
  await start(page, { cleared: ROAD });
  await node(page, '城門前的營地').evaluate((el: HTMLElement) => el.click());
  await skipTalk(page);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('第 3 行：沒有敵人可以攻擊', { timeout: 40_000 });
  await expect(page.locator('#message')).toContainText('if enemy:');
});

test('盜賊關：答應一起走就加入，由 12A 接續，盜賊不能和自己打', async ({ page }, info) => {
  const problems = await start(page, { cleared: ROAD });
  await beatThief(page);
  await page.screenshot({ path: info.outputPath('ask.png') });
  await press(page, '一起走吧');
  await expect(talk(page)).toContainText('不能再偷東西');
  await skipTalk(page);
  const gift = page.locator('#level-gift');
  await expect(gift.locator('h2')).toHaveText('盜賊加入了！');
  await page.screenshot({ path: info.outputPath('join.png') });
  await gift.getByRole('button').click();
  await expect(page.locator('#reward-screen')).toContainText('已經有皮護手了，換成金幣');
  const save = await saved(page);
  expect(save.members.thief.worn).toEqual({ body: 'body_cloth', main: 'dagger', accessory1: 'amulet_adventurer' });
  expect([save.cleared.includes('v1-camp'), save.members.hero.worn.gloves]).toEqual([true, 'gloves_leather']);
  await page.screenshot({ path: info.outputPath('reward.png') });
  await pressEscape(page);
  await pressEscape(page);
  // 對手就是盜賊，這一關不能換盜賊上場
  await page.getByRole('button', { name: '角色資料' }).click();
  await expect(page.locator('#switch-job option[value=thief]')).toBeDisabled();
  await expect(page.locator('#switch-job option[value=thief]')).toHaveText('盜賊（對手就是盜賊）');
  await page.reload();
  // 換盜賊上場：12A 可以進去，前面的算走過了
  await expect(page.locator('#map-screen')).toBeVisible();
  await page.click('#map-member');
  await swapTo(page, 'thief');
  await expect(talk(page)).toContainText('盜賊上場了！從 12A 開始');
  await skipTalk(page);
  await page.locator('#equip-screen').getByRole('button', { name: /回/ }).first().click();
  await node(page, '城門前的營地').evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#map-objective')).toHaveText('這關的對手就是盜賊自己，換別人上場吧！');
  await expect(page.locator('#level-screen')).toBeHidden();
  await expect(node(page, '城門前的營地')).toHaveClass(/done/);
  await page.screenshot({ path: info.outputPath('camp-thief.png') });
  await node(page, '12A 巨魔的城門').evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: info.outputPath('12a.png') });
  expect(problems).toEqual([]);
});

test('盜賊關：先不用也照樣過關，之後在酒館可以再談', async ({ page }, info) => {
  const problems = await start(page, { cleared: ROAD });
  await beatThief(page);
  await press(page, '先不用');
  await expect(talk(page)).toContainText('我會付錢');
  await pressEnter(page);
  await expect(page.locator('#reward-screen')).toContainText('已經有皮護手了，換成金幣');
  expect(Object.keys((await saved(page)).members)).toEqual(['hero']);
  await page.reload();
  await node(page, '村莊').evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#village-screen')).toBeVisible({ timeout: 20_000 });
  await page.locator('#village-screen [data-place=tavern]').click();
  const thief = page.locator('#tavern-screen [data-job=thief]');
  await expect(thief).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('tavern.png') });
  await thief.click();
  await press(page, '一起走吧');
  await expect(talk(page)).toContainText('不能再偷東西');
  await skipTalk(page);
  await page.locator('#tavern-screen .gift').getByRole('button').click();
  await press(page, '換上場');
  await expect(thief).toContainText('上場中');
  expect((await saved(page)).job).toBe('thief');
  expect(problems).toEqual([]);
});
