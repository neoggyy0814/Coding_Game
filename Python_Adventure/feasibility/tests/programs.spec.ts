import { expect, test, type Page } from '@playwright/test';
import { closeReward, enterLevel, openGame, typeCode, withSave } from './helpers.ts';

/** 「我的程式」：每關、每次討伐、每個職業各留最後一次過關的程式 */
const CAVE = Array.from({ length: 8 }, (_, i) => `v1-0${i + 1}`);
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!));
const WIN = 'hero.moveRight(2)  # 第一次';

test('我的程式：過關留下那一份，之後改寫、按重設都不受影響；關卡裡看完回到原本的程式', async ({ page }, info) => {
  await enterLevel(page, 'v1-01');
  await page.click('#to-settings');
  await page.click('#tab-programs');
  await expect(page.locator('#program-status')).toHaveText('過關以後，這裡會留下你的程式。');
  await page.locator('#page-settings .to-code').click();
  await typeCode(page, WIN);
  await page.click('#run');
  await closeReward(page);
  await page.click('#reset');
  await typeCode(page, 'hero.moveLeft()');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('還沒有完成目標', { timeout: 20_000 });
  await typeCode(page, 'hero.moveUp()  # 正在寫');
  await page.click('#to-settings');
  await page.click('#tab-programs');
  const list = page.locator('#program-list button');
  await expect(list).toHaveText(['第一關　草原起點勇者']);
  await list.click();
  await expect(page.locator('#program-code')).toHaveText(WIN);
  await page.screenshot({ path: info.outputPath('level.png') });
  // 複製後可以貼到程式碼裡
  await page.click('#copy-program');
  await expect(page.locator('#program-status')).toContainText('複製好了');
  await page.locator('#page-settings .to-code').click();
  await expect(page.locator('.cm-content')).toHaveText('hero.moveUp()  # 正在寫');
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(page.locator('.cm-content')).toHaveText(WIN);
  // 再過一次就換成新的
  await typeCode(page, 'hero.moveRight(2)  # 第二次');
  await page.click('#run');
  await expect.poll(async () => (await saved(page)).members.hero.passed['v1-01'], { timeout: 30_000 }).toBe('hero.moveRight(2)  # 第二次');
});

test('我的程式：未記錄過關程式時帶入現有的；地圖上點 9C 的數字打開那一次，不同職業分開', async ({ page }, info) => {
  const wear = { body: 'body_cloth', main: 'sword_wood' };
  const long = Array.from({ length: 40 }, (_, i) => `hero.moveRight(${i})`).join('\n');
  await withSave(page, {
    cleared: CAVE, seen: ['v1-09c-3'], events: ['village-elder', 'village-tavern', 'goblin-hunt', 'goblin-hunt-1', 'goblin-hunt-2'],
    members: {
      hero: { worn: wear, cleared: CAVE, codes: { 'v1-02': long, 'v1-09b': '# 還沒過關', 'v1-09c-1': 'print("勇者一")', 'v1-09c-2': 'print("勇者二")', 'v1-09c-3': '# 還沒打' } },
      warrior: { worn: wear, cleared: [], codes: { 'v1-09c-2': 'print("戰士二")' } },
    },
  });
  await openGame(page);
  await page.locator('.map-stop').filter({ visible: true }).nth(1).click();
  const panel = page.locator('#save-panel');
  await expect(panel).toBeVisible();
  await expect(page.locator('#program-code')).toHaveText('print("勇者二")');
  await expect(panel.locator('#program-list button')).toHaveText([/^第二關.*勇者$/, '討伐哥布林 1/5勇者', '討伐哥布林 2/5勇者', '討伐哥布林 2/5戰士']);
  await page.screenshot({ path: info.outputPath('map.png') });
  await panel.getByRole('button', { name: /戰士/ }).click();
  await expect(page.locator('#program-code')).toHaveText('print("戰士二")');
  await panel.getByRole('button', { name: /第二關/ }).click();
  await page.screenshot({ path: info.outputPath('long.png') });
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  // 「遊戲設置」先看到存檔，用方向鍵換到我的程式
  await page.click('#map-save');
  await expect(page.locator('#export-save')).toBeVisible();
  await page.locator('#set-save').press('ArrowRight');
  await expect(page.locator('#program-list')).toBeVisible();
  await page.keyboard.press('Escape');
  expect(Object.keys((await saved(page)).members.hero.passed)).toEqual(['v1-02', 'v1-09c-1', 'v1-09c-2']);
  // 現在要打的數字等同點關卡
  await page.locator('.map-stop.now').filter({ visible: true }).click();
  await expect(page.locator('#level-name')).toHaveText('討伐哥布林 3/5', { timeout: 20_000 });
});
