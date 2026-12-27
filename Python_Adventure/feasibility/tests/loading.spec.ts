import { expect, test } from '@playwright/test';
import { openGame, typeCode, withSave, pressEscape } from './helpers.ts';

/** 用到才載入：剛開啟時不下載村莊、城堡、關卡物件與語音；進去時有提示，載入好才畫 */
const TO_CASTLE = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a'];

test('剛開啟只載入地圖與第 1 關，後面的地方與別的職業都不下載', async ({ page }) => {
  const files: string[] = [];
  page.on('request', (r) => files.push(decodeURIComponent(r.url().split('/').pop()!)));
  await withSave(page, { owned: [], worn: { body: 'body_cloth' } });
  await openGame(page);
  await page.waitForTimeout(2000);
  const early = files.filter((name) => /^(village_|castle_|king|chest_\d|spiked_wall|tile_|voice_|victory_|warrior_|archer_|thief_|monk_|mage_|troll_|hobgoblin_|level(0[3-9]|1))/.test(name));
  expect(early).toEqual([]);
  // 進了第 1 關，在背後先載入第 2 關
  await page.click('#map-depart');
  await expect(page.locator('#stage-loading')).toBeHidden();
  await expect.poll(() => files.some((name) => name.startsWith('level02_background'))).toBe(true);
  expect(files.filter((name) => /^level(0[3-9]|1)/.test(name))).toEqual([]);
});

test('城堡的圖還沒載入好時顯示「載入中」，好了才能逛；載入失敗會說明，再進來會重試', async ({ page }) => {
  let mode: 'fail' | 'slow' = 'fail';
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/castle_background/, async (route) => {
    if (mode === 'fail') return route.abort();
    await held;
    return route.continue();
  });
  await withSave(page, { cleared: TO_CASTLE, seen: TO_CASTLE, events: ['village-arrived', 'village-elder'] });
  await openGame(page);
  const [hall, hint] = [page.locator('#castle-screen'), page.locator('#castle-loading')];
  await page.click('#map-depart');
  await expect(hint).toContainText('圖片沒有載入成功，請回到地圖再進來一次。');
  mode = 'slow';
  await page.click('#castle-back');
  await page.click('#map-depart');
  await expect(hint).toHaveText('載入中…');
  release();
  await expect(hint).toBeHidden();
  await hall.locator('[data-place=king]').click();
  await expect(page.locator('#dialogue')).toContainText('打敗巨魔的就是你？', { timeout: 20_000 });
});

test('關卡的圖還沒載入好就按「執行」：先等圖，載入好才開始播，照常過關', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/level01_background/, async (route) => { await held; return route.continue(); });
  await withSave(page, { owned: [], worn: { body: 'body_cloth' } });
  await openGame(page);
  await page.click('#map-depart');
  await expect(page.locator('#stage-loading')).toBeVisible();
  await pressEscape(page);
  await typeCode(page, 'hero.moveRight(2)');
  await page.click('#run');
  await expect(page.locator('#stop')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.locator('#clock')).toHaveText('0.0 秒');
  release();
  await expect(page.locator('#reward-screen')).toBeVisible({ timeout: 20_000 });
});
