import { expect, test, type Page } from '@playwright/test';
import { typeCode, withSave, skipTalk, pressEnter, pressEscape } from './helpers.ts';

const CLEARED = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08'];
const MET = ['village-arrived', 'village-elder'];
const STRONG = { owned: ['sword_wood', 'sword_iron', 'shield_iron', 'body_chain', 'head_leather', 'amulet_adventurer', 'gloves_leather', 'glasses_near'], worn: { body: 'body_chain', main: 'sword_iron', off: 'shield_iron', head: 'head_leather', accessory1: 'amulet_adventurer' } };
/** 找到就打，看不到就往出口走 */
const program = (x: number, y: number) => `while True:
    enemy = hero.findNearest()
    if enemy:
        hero.attackEnemy(enemy)
    elif hero.x < ${x}:
        hero.moveRight()
    elif hero.x > ${x}:
        hero.moveLeft()
    elif hero.y < ${y}:
        hero.moveDown()
    else:
        hero.moveUp()`;

async function start(page: Page, save: object): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await withSave(page, { cleared: CLEARED, gold: 100, ...STRONG, ...save });
  await page.goto('./');
  await page.evaluate(() => document.fonts.ready);
  return problems;
}
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!) as { gold: number; events: string[] });
const node = (page: Page, name: string) => page.locator('.map-node', { hasText: name });
const walkTo = (page: Page, name: string) => node(page, name).evaluate((el: HTMLElement) => el.click());

for (const [width, height] of [[1366, 768], [1920, 1080]] as const) test(`討伐哥布林：承接、第一次討伐、同一次不重複給（${width}）`, async ({ page }, info) => {
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}-${width}.png`) });
  await page.setViewportSize({ width, height });
  const problems = await start(page, { events: MET });
  const talk = page.locator('#dialogue');
  await expect(node(page, '9C 討伐哥布林')).toBeHidden();
  await walkTo(page, '村莊');
  await expect(page.locator('#village-screen')).toBeVisible();
  await expect(page.locator('[data-place=hunt]')).toBeHidden();
  await page.locator('[data-place=elder]').click();
  await expect(talk).toContainText('咳，有一條花褲子也不見了', { timeout: 20_000 });
  await skipTalk(page);
  await expect(talk.getByRole('button', { name: '接受' })).toBeVisible();
  await shot('hunt-offer');
  await talk.getByRole('button', { name: '接受' }).click();
  await expect(page.locator('#village-screen .goal')).toHaveText('討伐哥布林 0/5');
  await page.waitForTimeout(400);
  await shot('hunt-village');

  await page.click('#village-back');
  await expect(node(page, '9C 討伐哥布林')).toBeVisible();
  await shot('hunt-map');
  await walkTo(page, '9C 討伐哥布林');
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await page.waitForTimeout(800);
  await shot('hunt-level');
  await typeCode(page, program(8, 3));
  await page.click('#run');
  const reward = page.locator('#reward-screen');
  await expect(reward.locator('.summary')).toContainText('得到 30 金幣', { timeout: 60_000 });
  await expect(reward).toContainText('打倒 3 隻');
  await expect(reward.getByRole('button', { name: '下一次討伐' })).toBeVisible();
  await page.waitForTimeout(600);
  await shot('hunt-reward');
  expect(await saved(page)).toMatchObject({ gold: 130, events: [...MET, 'village-left', 'goblin-hunt', 'goblin-hunt-1'] });

  // 同一次再執行一遍，不重複給
  await pressEscape(page);
  await page.click('#run');
  await expect(reward.locator('.summary')).toContainText('已經領過', { timeout: 60_000 });
  expect((await saved(page)).gold).toBe(130);
  await page.waitForTimeout(500);
  await reward.getByRole('button', { name: '下一次討伐' }).click();
  await expect(page.locator('#panel-goal')).toContainText('打倒 3 隻哥布林');
  await page.waitForTimeout(800);
  await shot('hunt-level2');
  await page.click('#back');
  await expect(page.locator('#map-objective')).toContainText('討伐哥布林 1/5');
  expect(problems).toEqual([]);
});

test('討伐哥布林：第五次掉落錢袋、停用、回報只給一次', async ({ page }, info) => {
  test.setTimeout(180_000);
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await page.setViewportSize({ width: 1366, height: 768 });
  const problems = await start(page, { events: [...MET, 'goblin-hunt', ...[1, 2, 3, 4].map((n) => `goblin-hunt-${n}`)] });
  await walkTo(page, '村莊');
  await expect(page.locator('#village-screen .goal')).toHaveText('討伐哥布林 4/5');
  await page.locator('[data-place=hunt]').click();
  await expect(page.locator('#dialogue')).toContainText('需要鑰匙才能打開', { timeout: 20_000 });
  await pressEnter(page);
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await skipTalk(page);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await page.waitForTimeout(600);
  await shot('hunt5-level');
  // 沒過關：不計次、不給
  await typeCode(page, 'hero.moveRight()');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('還沒有完成目標', { timeout: 60_000 });
  expect((await saved(page)).gold).toBe(100);
  await typeCode(page, program(8, 4));
  await page.click('#run');
  const reward = page.locator('#reward-screen');
  await expect(page.locator('#dialogue')).toContainText('這好有味道', { timeout: 60_000 });
  await pressEnter(page);
  await expect(reward.locator('.summary')).toContainText('得到 240 金幣', { timeout: 90_000 });
  await expect(reward).toContainText('大哥布林的錢袋');
  await page.waitForTimeout(600);
  await shot('hunt5-reward');
  await pressEscape(page);
  await page.locator('#seek').evaluate((el: HTMLInputElement) => { el.value = String(Number(el.max) - 12); el.dispatchEvent(new Event('input')); });
  await page.waitForTimeout(200);
  await shot('hunt5-pouch');
  await page.click('#run');
  await expect(reward.locator('.summary')).toContainText('已經領過', {timeout:60000});
  await expect(reward.locator('section',{hasText:'大哥布林的錢袋'})).toContainText('已領過');
  expect((await saved(page)).gold).toBe(340);
  await shot('hunt5-replay');
  await pressEscape(page);
  await page.click('#back');
  await expect(page.locator('#map-objective')).toHaveText('哥布林都跑光了，回村莊找村長回報。');
  await expect(page.locator('#map-depart')).toBeDisabled();
  await shot('hunt5-map');

  await walkTo(page, '村莊');
  await page.locator('[data-place=hunt]').click();
  await expect(page.locator('#dialogue')).toContainText('哥布林都跑光了', { timeout: 20_000 });
  await pressEnter(page);
  await page.locator('[data-place=elder]').click();
  await expect(page.locator('#dialogue')).toContainText('你真的做到了', { timeout: 20_000 });
  await pressEnter(page);
  await pressEnter(page);
  await expect(reward.locator('.summary')).toContainText('得到 500 金幣', { timeout: 20_000 });
  expect((await saved(page)).gold).toBe(840);
  await page.waitForTimeout(500);
  await shot('hunt5-paid');
  await reward.getByRole('button', { name: '知道了' }).click();
  for (const line of ['還有這條花內褲', '村長的臉紅了', '那是我的', '原來是你的']) {
    await expect(page.locator('#dialogue')).toContainText(line);
    await pressEnter(page);
  }
  await expect(page.locator('#dialogue')).toBeHidden();

  await page.reload();
  await walkTo(page, '村莊');
  await page.locator('[data-place=elder]').click();
  await expect(page.locator('#dialogue').getByRole('button', { name: '離開' }), '回報完就閒聊').toBeVisible({ timeout: 20_000 });
  expect((await saved(page)).gold).toBe(840);
  expect(problems).toEqual([]);
});
