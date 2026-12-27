import { expect, test } from '@playwright/test';
import { enterLevel, typeCode, withSave } from './helpers.ts';

test('哥布林弓手測試場：一直追能打倒他，走到出口過關', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 756 });
  await withSave(page);
  await enterLevel(page, 'test-12');
  await typeCode(page, 'enemy = hero.findNearest()\nwhile enemy.health > 0:\n    hero.attackEnemy(enemy)\nprint("剩下的生命", hero.health)\nwhile hero.x < 8:\n    hero.moveRight()\nwhile hero.y < 4:\n    hero.moveDown()\n');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('完成目標！', { timeout: 40_000 });
  await page.screenshot({ path: info.outputPath('archer.png') });
  expect(errors).toEqual([]);
});
