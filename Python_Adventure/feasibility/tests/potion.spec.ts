import { expect, test } from '@playwright/test';
import { enterLevel, typeCode, withSave } from './helpers.ts';

test('藥水：有帶才列出指令，過關才扣，再看一次不重複扣', async ({ page }, info) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await withSave(page, { potions: { health: 0, mana: 2 }, worn: { body: 'body_cloth', shoes: 'shoes_upgraded' } });
  await enterLevel(page, 'v1-01');
  await page.click('#to-hero');
  const stat = page.locator('#stats [data-value="魔力藥水"]');
  await expect(stat).toHaveText('2');
  await expect(page.locator('#stats [data-value="生命藥水"]')).toHaveCount(0);
  await expect(page.locator('#commands')).toContainText('usePotion');
  await page.screenshot({ path: info.outputPath('potion-stats.png') });
  await page.locator('#stats').getByRole('button', { name: '把 hero.usePotion("mana") 放進程式' }).click();
  await expect(page.locator('.cm-content')).toContainText('hero.usePotion("mana")');

  await typeCode(page, 'hero.usePotion("health")');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('身上沒有生命藥水了。可以到商店買。', { timeout: 20_000 });
  await typeCode(page, 'hero.jumpPosition(4, 3)\nhero.usePotion("mana")\nhero.waitMoment()');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('還沒', { timeout: 30_000 });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.2')!).potions.mana);
  expect(await saved(), '沒過關不扣').toBe(2);
  await typeCode(page, 'hero.jumpPosition(4, 3)\nhero.usePotion("mana")\nhero.moveRight()');
  await page.click('#run');
  await expect(page.locator('#reward-screen')).toBeVisible({ timeout: 40_000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400); // 跳過動畫後，按鈕要等一下才能按
  await page.locator('#reward-screen').getByRole('button', { name: '再看一次' }).click();
  expect(await saved()).toBe(1);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath('potion-drink.png') });
  await page.waitForTimeout(4000); // 播放約 3 秒
  expect(await saved(), '再看一次不重複扣').toBe(1);
});
