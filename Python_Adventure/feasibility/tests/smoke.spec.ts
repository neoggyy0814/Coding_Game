import { expect, test } from '@playwright/test';
import { typeCode, withSave, skipTalk, pressEscape } from './helpers.ts';

const ROAD = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp'];
const THIEF = { body: 'body_cloth', main: 'dagger', accessory1: 'amulet_adventurer', gloves: 'gloves_timer' };

test('煙霧彈：在村莊商店買，盜賊的指令與技能清單才列出，打 12A 用掉一個，過關才扣', async ({ page }, info) => {
  test.setTimeout(180_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.setViewportSize({ width: 1366, height: 768 });
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await withSave(page, {
    version: 12, cleared: ROAD, events: ['village-arrived', 'village-elder', 'reminded-thief'], gold: 100, owned: ['dagger', 'amulet_adventurer', 'gloves_timer'], job: 'thief',
    members: { hero: { worn: { body: 'body_cloth' }, codes: {}, cleared: ROAD }, thief: { worn: THIEF, codes: {}, cleared: [] } },
  });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!));
  const enter = (name: string) => page.locator('.map-node', { hasText: name }).evaluate((el: HTMLElement) => el.click());
  await page.goto('./');
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await enter('村莊');
  await expect(page.locator('#village-screen')).toBeVisible({ timeout: 20_000 });
  await page.click('[data-place=shop]');
  await expect(page.locator('#shop-screen')).toBeVisible({ timeout: 20_000 });
  for (let i = 0; i < 2; i++) {
    await page.locator('[data-good=smoke_bomb]').click();
    await page.locator('#shop-screen [data-act=buy]').click();
    await page.locator('#shop-screen [data-act=confirm]').click();
  }
  await expect(page.locator('#shop-screen .deal')).toContainText('最多帶 2 個');
  await shot('shop');
  await page.click('#shop-back');
  await page.click('#village-back');
  await page.click('#map-equip');
  await expect(page.locator('#purse')).toContainText('煙霧彈 2');
  await shot('equip');
  await page.click('#equip-back');
  await enter('12A 巨魔的城門');
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await skipTalk(page, 5000).catch(() => {});
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await page.click('#to-hero');
  await expect(page.locator('#commands')).toContainText('useItem');
  await expect(page.locator('#stats [data-value="煙霧彈"]')).toHaveText('2');
  await page.getByRole('button', { name: '技能' }).first().click();
  await expect(page.locator('#skill-list')).toContainText('敵人 2 回合內找不到你');
  await shot('skills');
  await page.locator('.to-code:visible').click();
  await typeCode(page, 'enemy = hero.findNearest()\nfor i in range(9):\n    hero.attackEnemy(enemy)\nhero.useItem("smoke")\nwhile True:\n    hero.attackEnemy(enemy)');
  await page.click('#run');
  await expect.poll(async () => (await saved()).cleared.length + (await page.locator('#dialogue').isVisible() ? 1 : 0), { timeout: 60_000 }).toBeGreaterThan(ROAD.length);
  await skipTalk(page, 3000).catch(() => {});
  await expect(page.locator('#reward-screen')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await saved()).potions.smoke).toBe(1);
  await pressEscape(page);
  await pressEscape(page);
  for (const at of [126, 131, 136, 144, 152]) {
    await page.locator('#seek').evaluate((el: HTMLInputElement, v) => { el.value = String(v); el.dispatchEvent(new Event('input')); }, at);
    await page.waitForTimeout(80);
    await page.locator('#stage').screenshot({ path: info.outputPath(`smoke-${at}.png`) });
  }
  expect(problems).toEqual([]);
});
