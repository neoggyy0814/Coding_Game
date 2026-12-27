/** 第 12B 關：第一次用自己過關時，小妖精從泉水裡送出專用裝備 */
import { expect, test, type Page } from '@playwright/test';
import { answerTip, openGame, typeCode, withSave, pressEnter, pressEscape } from './helpers.ts';

const KEY = 'python-adventure-save-1.3';
const PATH = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09b', 'v1-10b', 'v1-11b'];
const BASE = { body: 'body_cloth', accessory1: 'amulet_adventurer' };
const JOBS = [
  { job: 'hero', main: 'sword_wood', gift: '聖劍', item: 'sword_holy' },
  { job: 'warrior', main: 'sword_wood', gift: '裂地巨斧', item: 'axe_quake' },
  { job: 'archer', main: 'bow_short', off: 'arrow_wood', gift: '獵風長弓', item: 'bow_gale' },
  { job: 'thief', main: 'dagger', gift: '影牙匕首', item: 'dagger_shadow' },
  { job: 'monk', main: 'staff_wood', gift: '聖力卷軸', item: 'scroll_holy' },
  { job: 'mage', main: 'staff_wood', gift: '魔法書', item: 'book_magic' },
];
const saved = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), KEY);
const talk = (page: Page) => page.locator('#dialogue');

/** 上場的人帶著夠多的生命藥水進 12B，打贏走到出口 */
async function win(page: Page, { job, main, off }: { job: string; main: string; off?: string }): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  const own = { codes: {}, cleared: PATH };
  await withSave(page, {
    version: 12, cleared: PATH, seen: [...PATH, 'v1-12b'], job, gold: 100, perfect: [], potions: { health: 9 }, gifts: [], talks: {}, events: ['village-arrived', 'village-elder', `reminded-${job}`],
    owned: ['sword_wood', 'amulet_adventurer', 'bow_short', 'arrow_wood', 'dagger', 'staff_wood', 'shoes_normal', 'gloves_leather', 'shield_wood', 'body_plate'],
    members: { hero: { ...own, worn: { ...BASE, main: 'sword_wood' } }, [job]: { ...own, worn: { ...BASE, main, ...(off && { off }) } } },
  });
  await openGame(page);
  await enter(page);
  await run(page);
  return problems;
}
async function enter(page: Page): Promise<void> {
  await page.locator('.map-node', { hasText: '12B' }).evaluate((el: HTMLElement) => el.click());
  await answerTip(page);
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
}
/** 邊打邊喝藥水，打倒後走下路；程式有錯時在這裡就停 */
async function run(page: Page): Promise<void> {
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, `def beat():
    enemy = hero.findNearest()
    while enemy.health > 0:
        if hero.health < 40:
            hero.usePotion("health")
        else:
            hero.attackEnemy(enemy)
beat()
while hero.y < 4:
    hero.moveDown()
while hero.x < 7:
    hero.moveRight()
hero.moveUp(3)
beat()
while hero.y < 4:
    hero.moveDown()
hero.moveRight(2)`);
  await page.click('#run');
}

const reward = (page: Page) => page.locator('#reward-screen');
const gift = (page: Page) => reward(page).locator('section', { hasText: '泉水的禮物' });

for (const who of JOBS) test(`第一次過 12B：${who.job} 從小妖精手上接住「${who.gift}」，只演一次`, async ({ page }, info) => {
  test.setTimeout(150_000);
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await page.setViewportSize({ width: 1440, height: 756 });
  const problems = await win(page, who);
  await expect(talk(page)).toHaveClass(/acting/, { timeout: 90_000 });
  if (who.job === 'hero') for (const [i, wait] of [700, 900, 900, 900, 700, 500].entries()) { await page.waitForTimeout(wait); await shot(`step${i}`); }
  await expect(talk(page).locator('p')).toContainText('寶物送給你', { timeout: 20_000 });
  await expect(talk(page).locator('strong')).toHaveText(''); // 小妖精不說話也不顯示名字
  await page.waitForTimeout(300);
  await shot('caught');
  const hp=Number(await page.locator('#health-value').innerText());
  expect(hp).toBeGreaterThan(0);
  console.log('12B',who.job,hp,who.gift);
  const save = await saved(page);
  expect([save.events.includes('fairy-saved'), save.members[who.job].cleared.includes('v1-12b')]).toEqual([false, true]);
  await pressEnter(page);
  await expect(reward(page)).toBeVisible({ timeout: 10_000 });
  await expect(gift(page)).toContainText(who.gift);
  await page.waitForTimeout(3500);
  await shot('reward');
  expect(problems).toEqual([]);
});

test('第一次過 12B：演到一半點一下，直接接住；重玩不再演，寫著已領過', async ({ page }, info) => {
  test.setTimeout(180_000);
  const problems = await win(page, JOBS[0]!);
  await expect(talk(page)).toHaveClass(/acting/, { timeout: 90_000 });
  await page.waitForTimeout(500);
  const before = Date.now();
  await pressEnter(page);
  await expect(talk(page).locator('p')).toContainText('寶物送給你');
  expect(Date.now() - before).toBeLessThan(2500);
  await page.screenshot({ path: info.outputPath('hurried.png') });
  await pressEnter(page);
  await expect(gift(page)).toContainText('聖劍', { timeout: 10_000 });
  await pressEscape(page);
  await pressEscape(page);
  await expect(reward(page)).toBeHidden();
  await run(page);
  await expect(reward(page)).toBeVisible({ timeout: 90_000 });
  await expect(gift(page)).toContainText('已領過');
  await expect(talk(page)).toBeHidden();
  expect(problems).toEqual([]);
});

test('第一次過 12B，減少動態效果：不繞飛，淡入後接住', async ({ page }, info) => {
  test.setTimeout(150_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const problems = await win(page, JOBS[2]!);
  await expect(talk(page).locator('p')).toContainText('寶物送給你', { timeout: 90_000 });
  await page.screenshot({ path: info.outputPath('still.png') });
  await pressEnter(page);
  await expect(gift(page)).toContainText('獵風長弓', { timeout: 10_000 });
  expect(problems).toEqual([]);
});
