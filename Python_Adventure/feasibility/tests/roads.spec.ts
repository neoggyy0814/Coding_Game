import { expect, test, type Page } from '@playwright/test';
import { answerTip, typeCode, withSave, skipTalk, pressEnter, pressEscape } from './helpers.ts';

const FIRST = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08'];
const MET = ['village-arrived', 'village-elder'];
const KIT = { owned: ['sword_wood', 'amulet_adventurer'], worn: { body: 'body_cloth', main: 'sword_wood', accessory1: 'amulet_adventurer' } };

async function start(page: Page, save: object): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await withSave(page, { cleared: FIRST, events: MET, gold: 100, ...KIT, ...save });
  await page.goto('./');
  await page.evaluate(() => document.fonts.ready);
  return problems;
}
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!));
const node = (page: Page, name: string) => page.locator('.map-node', { hasText: name });
const walkTo = (page: Page, name: string) => node(page, name).evaluate((el: HTMLElement) => el.click());
/** 從地圖進入關卡，略過開場 */
async function enter(page: Page, name: string): Promise<void> {
  await walkTo(page, name);
  await answerTip(page);
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await skipTalk(page);
}
/** 等打完，略過過關對話，出現過關畫面 */
async function win(page: Page): Promise<void> {
  await skipTalk(page, 60_000);
  await expect(page.locator('#reward-screen')).toBeVisible();
}
const gift = (page: Page) => page.locator('#level-gift');

for (const [width, height] of [[1366, 768], [1920, 1080]] as const) test(`八關的地圖與進關時穿上的裝備（${width}）`, async ({ page }, info) => {
  test.setTimeout(180_000);
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}-${width}.png`) });
  await page.setViewportSize({ width, height });
  const problems = await start(page, { cleared: [...FIRST, 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-09b', 'v1-10b', 'v1-11b'] });
  await expect(page.locator('#map-screen')).toBeVisible();
  await page.waitForTimeout(3000);
  await shot('map');
  // 前一關寶箱裡的裝備：空著的欄位進關時穿上，已經穿著或滿了就不動
  const places: [string, string, string[]][] = [
    ['9A 看清楚再動手', '', []], ['10A 重複的階梯', '', []], ['11A 有沒有敵人？', '', []], ['12A 巨魔的城門', '已經幫你穿上皮護手', []],
    ['9B 跳過小溪', '', []], ['10B 荊棘迷宮', '', []], ['11B 射箭的哥布林', '', []], ['12B 泉水的守衛', '', []],
  ];
  for (const [name, dressed, titles] of places) {
    const id = name.split(' ')[0]!;
    await walkTo(page, name);
    await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
    // 過了的關卡不再演開場；12A、12B 還沒過
    if (id.startsWith('12')) {
      await page.waitForTimeout(500);
      await shot(`${id}-intro`);
      await skipTalk(page);
    }
    if (dressed) await expect(page.locator('#message')).toContainText(dressed);
    for (const title of titles) {
      await expect(gift(page).locator('h2')).toContainText(title);
      await page.waitForTimeout(800);
      await shot(`${id}-gift${titles.indexOf(title)}`);
      await pressEnter(page);
    }
    await expect(gift(page)).toBeHidden();
    await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
    await page.waitForTimeout(500);
    await shot(`${id}-level`);
    await page.click('#back');
  }
  expect((await saved(page)).gifts, '打贏才學會').toEqual([]);
  expect(problems).toEqual([]);
});

test('第 9A 關：從村莊路牌進入，穿上眼鏡，倒下提示，過關後開放 10A', async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const problems = await start(page, { owned: [...KIT.owned, 'glasses_near'] });
  await walkTo(page, '10A 重複的階梯');
  await expect(page.locator('#map-objective')).toHaveText('過了第九關 A才能進去。', { timeout: 20_000 });
  await walkTo(page, '村莊');
  await page.locator('[data-place=castle]').click();
  await expect(page.locator('#dialogue')).toContainText('近視眼鏡還在背包裡喔', { timeout: 20_000 });
  await page.locator('#dialogue').getByRole('button', { name: '戴上眼鏡' }).click();
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#dialogue')).toContainText('後面兩隻特別大');
  await skipTalk(page);
  await expect.poll(async () => Object.values((await saved(page)).members.hero.worn)).toContain('glasses_near');
  await expect(gift(page)).toBeHidden();

  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, 'for i in range(3):\n    hero.attackEnemy(hero.findNearest())\nwhile True:\n    hero.waitMoment()'); // 站在大史萊姆旁邊不動
  for (const tip of ['敵人出手前，躲開一格就打不到你', '村莊商店的木盾、皮帽、生命藥水會有幫助']) {
    await page.click('#run');
    await expect(page.locator('#message')).toContainText(tip, { timeout: 60_000 });
  }
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('9A-lost.png') });
  await typeCode(page, `for i in range(2):
    hero.attackEnemy(hero.findNearest())
for i in range(2):
    enemy = hero.findNearest()
    hero.attackEnemy(enemy)
    hero.moveLeft()
    for j in range(3):
        hero.attackEnemy(enemy)
while hero.x < 8:
    hero.moveRight()`);
  await page.click('#run');
  await win(page);
  await pressEscape(page);
  await pressEscape(page);
  await page.click('#back');
  await walkTo(page, '10A 重複的階梯');
  await expect(page.locator('#map-objective')).toContainText('打倒三隻大史萊姆', { timeout: 20_000 });
  // 重新整理後再進 9A，不再說明
  await page.reload();
  await walkTo(page, '9A 看清楚再動手');
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(600);
  await expect(gift(page)).toBeHidden();
  expect(problems).toEqual([]);
});

test('第 10A 關：超過 16 行只顯示提示，用循環過關', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const problems = await start(page, { version: 12, cleared: [...FIRST, 'v1-09a'] });
  await walkTo(page, '10A 重複的階梯');
  const reminder = page.locator('#dialogue');
  await expect(reminder).toContainText('聽說酒館的弓箭手',{timeout:20000});
  await reminder.getByRole('button',{name:'直接挑戰'}).click();
  await expect(page.locator('#level-screen')).toBeVisible({timeout:20000});
  await skipTalk(page);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await expect(page.locator('#line-count')).toHaveText('程式行數 3/16');
  await typeCode(page, Array(17).fill('print(1)').join('\n'));
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('寫太多行了！把重複的事放進循環', { timeout: 60_000 });
  await typeCode(page, 'while True:\n    enemy = hero.findNearest()\n    hero.attackEnemy(enemy)\n    hero.moveLeft()\n    hero.attackEnemy(enemy)\n    hero.attackEnemy(enemy)\n    hero.attackEnemy(enemy)\n    hero.moveRight()\n    hero.moveDown()');
  await page.click('#run');
  await win(page);
  expect(problems).toEqual([]);
});

test('第 10B 關：有鑰匙就列出寶箱指令；已有木盾時，出口的裝備寶箱改給 50 金幣', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const problems = await start(page, { cleared: [...FIRST, 'v1-09b'], keys: 1, owned: [...KIT.owned, 'shield_wood'] });
  await enter(page, '10B 荊棘迷宮');
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await page.click('#to-hero');
  await expect(page.locator('#commands')).toContainText('findItem');
  await expect(page.locator('#commands')).toContainText('openChest');
  await page.click('#page-hero .to-code');
  await typeCode(page, 'def hit(times):\n    enemy = hero.findNearest()\n    for i in range(times):\n        hero.attackEnemy(enemy)\nhero.moveDown(2)\nhero.moveRight()\nhit(1)\nhero.moveLeft()\nhit(3)\nhero.moveUp(2)\nhero.moveRight(2)\nhero.moveDown()\nhit(1)\nhero.moveUp()\nhit(3)\nhero.moveDown(3)\nhero.moveRight(2)\nhero.moveUp()\nhit(1)\nhero.moveDown()\nhit(3)\nhero.moveUp(3)\nhero.moveRight()');
  await page.click('#run');
  await win(page);
  await pressEnter(page);
  await expect(page.locator('#reward-screen')).toContainText('已經有木盾了，換成金幣');
  expect((await saved(page)).gold, '過關 30、換成金幣 50、滿血 30').toBe(210);
  expect(problems).toEqual([]);
});

test('第 12A 關：學會聖光斬以後重玩，打倒巨魔立刻過關', async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const problems = await start(page, { cleared: [...FIRST, 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a'], gifts: ['v1-12a'], events: ['village-arrived', 'village-elder', 'fairy-saved'] });
  await walkTo(page, '12A 巨魔的城門'); // 過關後重玩沒有開場
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, 'while True:\n    enemy = hero.findNearest()\n    if hero.canCast("holyslash"):\n        hero.castSkill("holyslash", enemy)\n    else:\n        hero.attackEnemy(enemy)');
  await page.click('#run');
  await win(page);
  await pressEscape(page);
  await pressEscape(page);
  const frame = await page.locator('#seek').evaluate((el: HTMLInputElement) => Number(el.max));
  for (const at of [50, 54, 58, 62, 66, 70]) {
    await page.locator('#seek').evaluate((el: HTMLInputElement, v) => { el.value = String(v); el.dispatchEvent(new Event('input')); }, Math.min(at, frame));
    await page.waitForTimeout(80);
    await page.locator('#stage').screenshot({ path: info.outputPath(`slash-${at}.png`) });
  }
  expect(problems).toEqual([]);
});

test('10A 背包只有其他護手時用該雙名稱提醒與穿戴',async({page})=>{
  await start(page,{version: 12,cleared:[...FIRST,'v1-09a'],owned:[...KIT.owned,'gloves_timer']});
  await walkTo(page,'10A 重複的階梯');
  await expect(page.locator('#dialogue')).toContainText('工作手套還在背包裡喔！',{timeout:20000});
  await page.getByRole('button',{name:'戴上手套'}).click();
  await expect(page.locator('#level-screen')).toBeVisible({timeout:20000});
  await skipTalk(page);
  await expect.poll(async ()=>(await saved(page)).members.hero.worn.gloves).toBe('gloves_timer');
});
