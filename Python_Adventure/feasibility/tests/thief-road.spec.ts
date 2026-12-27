import { expect, test, type Page } from '@playwright/test';
import { ROAD_PROGRAMS } from './thief-road.programs.ts';
import { closeReward, openGame, typeCode, withSave, pressEnter, pressEscape } from './helpers.ts';

const DONE = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a', 'v1-13a'];
const road = (n: number) => Array.from({ length: n }, (_, i) => `v1-thief-${i + 1}`);
/** 魔法師與盜賊都加入了，盜賊過了前幾關 */
function party(stages: number, job = 'thief', extra: Record<string, unknown> = {}): Record<string, unknown> {
  const own = (cleared: string[], worn: Record<string, string>) => ({ worn, codes: {}, passed: {}, cleared });
  const dress = { body: 'body_cloth', main: 'dagger', accessory1: 'amulet_adventurer' };
  return {
    version: 12, perfect: [], gifts: [], talks: {}, cleared: [...DONE, ...road(stages)], seen: [...DONE, ...road(6)], gold: 100, job,
    owned: ['sword_wood', 'amulet_adventurer', 'glasses_near', 'shoes_normal', 'dagger', 'staff_wood', 'gloves_leather'],
    events: ['village-arrived', 'village-elder', 'castle-king', 'tower-story', 'reminded-thief', 'reminded-mage'],
    members: { hero: own(DONE, { body: 'body_cloth', main: 'sword_wood' }), mage: own([], { body: 'body_cloth', main: 'staff_wood' }), thief: own(road(stages), dress) }, ...extra,
  };
}
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!));
const talk = (page: Page) => page.locator('#dialogue');
const cellar = (page: Page) => page.locator('.map-node.cellar');
const stop = (page: Page, n: number) => page.locator(`.map-stop[aria-label^="盜賊之路 ${n}/6"]`);
async function toCellar(page: Page): Promise<void> {
  await page.locator('#map-clip').focus();
  for (let n = 0; n < 30 && !await cellar(page).isVisible(); n++) await page.keyboard.press('ArrowUp');
  for (let n = 0; n < 3; n++) await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(400);
}
/** 站到地下室門口，進入某一關 */
async function enter(page: Page, stage: number): Promise<void> {
  await toCellar(page);
  await stop(page, stage).click();
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#stage-loading')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
}
/** 拖到第幾回合 */
const seek = (page: Page, turn: number) => page.locator('#seek').evaluate((el: HTMLInputElement, tick) => { el.value = String(tick); el.dispatchEvent(new Event('input', { bubbles: true })); }, turn * 20);

test('盜賊之路的入口：魔法師加入後才出現；別的職業來時，按鈕直接換盜賊上場', async ({ page }, info) => {
  await withSave(page, party(2, 'hero'));
  await openGame(page);
  await toCellar(page);
  await page.screenshot({ path: info.outputPath('map.png') });
  await cellar(page).click();
  await expect(page.locator('#map-objective')).toHaveText('這裡的鎖只有盜賊會開。換盜賊上場吧！');
  await expect(page.locator('.map-stop.done')).toHaveCount(2);
  await expect(stop(page, 3)).toBeEnabled();
  await expect(stop(page, 4)).toBeDisabled();
  await expect(page.locator('#map-hero-back')).toHaveText('換盜賊上場');
  await page.click('#map-hero-back');
  await expect(page.locator('#map-objective')).toContainText('盜賊之路 3/6', { timeout: 20_000 });
  await expect(page.locator('#map-hero-back')).toBeHidden();
  await expect(page.locator('#map-depart')).toBeEnabled();
  expect((await saved(page)).job).toBe('thief');
});

test('盜賊還沒加入：說明在哪裡，按鈕帶勇者走去村莊', async ({ page }) => {
  const { members, ...rest } = party(0, 'hero') as { members: Record<string, unknown> };
  await withSave(page, { ...rest, members: { hero: members.hero, mage: members.mage } });
  await openGame(page);
  await toCellar(page);
  await cellar(page).click();
  await expect(page.locator('#map-objective')).toHaveText('這裡的鎖只有盜賊會開。盜賊在村莊的酒館等你。');
  await page.locator('#map-hero-back', { hasText: '前往村莊' }).click();
  await expect(page.locator('#map-depart')).toHaveText('進入村莊', { timeout: 30_000 });
});

test('婉拒魔法師時，還看不到盜賊之路', async ({ page }) => {
  const { members, ...rest } = party(0, 'hero') as { members: Record<string, unknown> };
  await withSave(page, { ...rest, members: { hero: members.hero, thief: members.thief } });
  await openGame(page);
  await page.locator('#map-clip').focus();
  for (let n = 0; n < 12; n++) await page.keyboard.press('ArrowUp');
  await expect(page.locator('.map-node.mage')).toBeVisible();
  await expect(cellar(page)).toBeHidden();
});

for (const stage of [1, 2, 3, 4]) {
  test(`盜賊之路 ${stage}/6：參考程式過關，記下進度`, async ({ page }, info) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    await withSave(page, party(stage - 1));
    await openGame(page);
    await enter(page, stage);
    await page.waitForTimeout(500);
    await page.screenshot({ path: info.outputPath('start.png') });
    if (stage === 1) { // 剛好 11 行可以執行；12 行不開始
      await typeCode(page, `${ROAD_PROGRAMS[1]}\n${'hero.sayWords("a")\n'.repeat(3)}`);
      await page.click('#run');
      await expect(page.locator('#message')).toHaveText('盜賊動作要快！這關最多 11 行，你寫了 12 行。');
      await expect(page.locator('#seek')).toBeDisabled();
      await typeCode(page, `${ROAD_PROGRAMS[1]}\n${'hero.sayWords("a")\n'.repeat(2)}`);
    } else await typeCode(page, ROAD_PROGRAMS[stage]!);
    await page.click('#run');
    await page.waitForTimeout(stage === 4 ? 1600 : 3000);
    await page.screenshot({ path: info.outputPath('playing.png') });
    await closeReward(page);
    await seek(page, 100);
    await page.waitForTimeout(300);
    await page.screenshot({ path: info.outputPath('later.png') });
    expect((await saved(page)).members.thief.cleared).toContain(`v1-thief-${stage}`);
    expect(problems).toEqual([]);
  });
}

test('盜賊之路 5/6：掉下去、警報、重玩仍會響但不重複給', async ({ page }, info) => {
  test.setTimeout(180_000);
  await withSave(page, party(4));
  await openGame(page);
  await enter(page, 5);
  await typeCode(page, 'hero.jumpForward()\nhero.waitMoment(1.5)\nhero.jumpForward()');
  await page.click('#run');
  await expect(page.locator('#fallen')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#fallen h2')).toHaveText('盜賊掉下去了');
  await expect(page.locator('#fallen-tip')).toHaveText('第 2.5 回合掉下去了。那時石台不在那裡。先寫 hero.waitMoment(12)，看清楚它什麼時候停。');
  await seek(page, 2.7);
  await page.waitForTimeout(200);
  await page.screenshot({ path: info.outputPath('falling.png') });
  await typeCode(page, ROAD_PROGRAMS[5]!);
  await page.click('#run');
  await page.waitForTimeout(4200);
  await page.screenshot({ path: info.outputPath('platforms.png') });
  await expect(page.locator('#seek-marks i').first()).toBeVisible();
  await expect(talk(page)).toContainText('警告！有人拿走存錢筒！', { timeout: 40_000 });
  await expect(talk(page)).toHaveClass(/warning/);
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('warning.png') });
  const clock = await page.locator('#clock').textContent();
  await page.waitForTimeout(1500);
  await expect(page.locator('#clock')).toHaveText(clock!); // 時間停住
  await expect(talk(page)).not.toHaveClass(/shaking/);
  for (const line of ['我忘了關警報', '你還有什麼忘了說？', '守衛也會醒來']) {
    await pressEnter(page);
    await expect(talk(page)).toContainText(line);
    await expect(talk(page)).not.toHaveClass(/warning/);
  }
  await pressEnter(page);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath('return.png') });
  await expect(page.locator('#reward-screen')).toBeVisible({ timeout: 40_000 });
  await pressEscape(page);
  await expect(page.locator('#reward-screen')).toContainText('飛翔鞋');
  await page.screenshot({ path: info.outputPath('reward.png') });
  await closeReward(page);
  const { gold, owned } = await saved(page);
  expect(owned).toContain('shoes_upgraded');
  // 再玩一次：金幣不再增加
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('again.png') });
  await page.click('#run');
  await expect(talk(page)).toContainText('警告！', { timeout: 40_000 });
  await pressEscape(page);
  await expect(talk(page)).toBeHidden();
  await closeReward(page);
  expect((await saved(page)).gold).toBe(gold);
});

test('盜賊之路 6/6：沒有煙霧彈先提醒；失敗不扣，過關才扣；說完話沒有下一關', async ({ page }, info) => {
  test.setTimeout(150_000);
  const save = party(5, 'thief', { potions: { smoke: 1 }, seen: [...DONE, ...road(5)] });
  (save as { members: { thief: { worn: Record<string, string> } } }).members.thief.worn.shoes = 'shoes_normal';
  await withSave(page, save);
  await openGame(page);
  await toCellar(page);
  await cellar(page).click();
  await expect(talk(page)).toContainText('守衛醒了！快跑！', { timeout: 20_000 });
  await pressEscape(page);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath('start.png') });
  await typeCode(page, 'hero.useItem("smoke")\nhero.moveDown()\nhero.waitMoment(5)');
  await page.click('#run');
  await expect(page.locator('#fallen')).toBeVisible({ timeout: 30_000 });
  expect((await saved(page)).potions.smoke).toBe(1);
  await typeCode(page, ROAD_PROGRAMS[6]!);
  await page.click('#run');
  await page.waitForTimeout(2300);
  await page.screenshot({ path: info.outputPath('running.png') });
  await expect(talk(page)).toContainText('全部都拿出來了！', { timeout: 40_000 });
  await pressEnter(page);
  await expect(talk(page)).toContainText('這次是我「給」別人東西');
  await pressEnter(page);
  await expect(page.locator('#reward-screen')).toBeVisible();
  await pressEscape(page);
  await expect(page.locator('#reward-screen').getByRole('button', { name: '下一關' })).toBeHidden();
  expect((await saved(page)).potions.smoke ?? 0).toBe(0);
  await pressEscape(page);
  await page.click('#back');
  await toCellar(page);
  await expect(page.locator('.map-stop.done')).toHaveCount(6);
  await expect(page.locator('#map-objective')).toHaveText('六關都完成了。點數字可以再玩一次。');
});

test('6/6 身上沒有煙霧彈：提醒後照樣可以進去；減少動態時泛紅固定', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await withSave(page, party(5));
  await openGame(page);
  await toCellar(page);
  await stop(page, 6).click();
  await expect(talk(page)).toContainText('這關需要用到煙霧彈躲避敵人，記得是 40 金幣。');
  await pressEnter(page);
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#stage-loading')).toBeHidden({ timeout: 20_000 });
  const corner = () => page.locator('#stage').evaluate((el: HTMLCanvasElement) => [...el.getContext('2d')!.getImageData(3, el.height - 3, 1, 1).data].join());
  await page.waitForTimeout(500);
  const first = await corner();
  await page.waitForTimeout(700);
  expect(await corner()).toBe(first);
});
