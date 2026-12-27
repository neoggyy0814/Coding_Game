import { expect, test } from '@playwright/test';
import { withSave } from './helpers.ts';

test('商店：分類、鑰匙上限與鍵盤操作；試用不影響玩家', async ({ page }, info) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await withSave(page, { owned: [], worn: { body: 'body_cloth' }, gold: 120, keys: 3 });
  await page.goto('./');
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.click('#tools summary');
  await page.click('#try-shop');
  const shop = page.locator('#shop-screen');
  await expect(shop.locator('.gold')).toHaveText('5000');
  await shop.locator('.tabs').getByRole('button', { name: '消耗品' }).click();
  for (let n = 0; n < 5; n++) {
    await shop.getByRole('button', { name: '購買', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(shop.getByRole('button', { name: '確定購買' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(shop.locator('.keys')).toHaveText(String(n + 1));
  }
  await expect(shop.locator('.deal')).toContainText('最多帶 5 個');
  await page.screenshot({ path: info.outputPath('shop-supplies.png') });
  await expect(shop.locator('.gold')).toHaveText('4950');
  await shop.locator('.tabs').getByRole('button', { name: '主手' }).click();
  await shop.locator('.goods').getByRole('button', { name: /^騎士劍，/ }).click();
  await shop.getByRole('button', { name: '購買', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(shop.getByRole('button', { name: '購買', exact: true }), 'Esc 取消').toBeVisible();
  await shop.locator('.tabs').getByRole('button', { name: '全部' }).click();
  await shop.locator('.goods').getByRole('button', { name: /^羽毛帽，/ }).click();
  await page.screenshot({ path: info.outputPath('shop-1920.png') });
  await page.click('#shop-back');
  await page.click('#map-equip');
  await expect(page.locator('#purse'), '玩家自己的金幣不變').toHaveText('金幣 120　鑰匙 3');
  await expect(page.locator('#bag button')).toHaveCount(1); // 自己原有的鑰匙
  await expect(page.locator('#bag button')).toHaveAttribute('aria-label', '鑰匙，3 個');
});
