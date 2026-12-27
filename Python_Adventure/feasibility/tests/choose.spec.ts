import { expect, test, type Page } from '@playwright/test';
import { enterLevel, typeCode, withSave } from './helpers.ts';

/** 這次下載了哪些勇者的圖 */
function heroFiles(page: Page): Set<string> {
  const files = new Set<string>();
  page.on('request', (r) => { const name = /\/(hero(?:ine)?_[a-z]+_[a-z_]+_sheet)/.exec(r.url())?.[1]; if (name) files.add(name); });
  return files;
}

test('新的進度先選勇者：可用鍵盤、只載入選的那一位，全部畫面跟著換', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const files = heroFiles(page);
  await page.setViewportSize({ width: 1440, height: 756 });
  await page.goto('./');
  const choose = page.locator('#choose-screen');
  await expect(choose).toBeVisible();
  await expect(choose).toContainText('兩位勇者能力完全相同');
  await expect(choose.getByRole('heading')).toBeFocused();
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('choose.png') });
  expect([...files].sort()).toEqual(['hero_idle_down_sheet', 'heroine_idle_down_sheet']);
  await page.reload(); // 還沒選就離開，回來仍要選
  await expect(choose).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.locator('#map-screen')).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('map.png') });
  expect([...files].filter((name) => name.startsWith('heroine_')).length, '待機、走路、受傷、倒下、開箱、拾取等').toBe(26);
  expect([...files].filter((name) => /^hero_/.test(name) && !name.includes('_hand') && name !== 'hero_idle_down_sheet')).toEqual([]);
  await expect(page.locator('#face')).toHaveAttribute('src', /face_heroine/);
  await page.click('#map-equip');
  await page.screenshot({ path: info.outputPath('equip.png') });
  await expect(page.getByRole('button', { name: /換成/ }), '選定以後不再更換').toHaveCount(0);
  await expect(page.locator('#portrait img').first()).toHaveAttribute('src', /heroine_front/);
  await page.waitForTimeout(700); // 自動存檔
  await page.reload();
  await expect(page.locator('#map-screen')).toBeVisible();
  await expect(page.locator('#face')).toHaveAttribute('src', /face_heroine/);
  expect(errors).toEqual([]);
});

test('男女勇者執行同一份程式，過程與結果完全相同', async ({ browser }, info) => {
  const results = [];
  for (const hero of ['hero', 'heroine']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 756 } });
    await withSave(page, { hero });
    await enterLevel(page, 'test-12');
    await typeCode(page, 'enemy = hero.findNearest()\nwhile enemy.health > 0:\n    hero.attackEnemy(enemy)\n    print(hero.x, hero.y, hero.health, enemy.x, enemy.health)\nhero.moveDown()\nhero.moveLeft()\n');
    await page.click('#run');
    await expect(page.locator('#message')).toContainText('還沒有完成目標', { timeout: 40_000 });
    await page.locator('#stage').screenshot({ path: info.outputPath(`${hero}.png`) });
    results.push([await page.locator('#seek').getAttribute('max'), await page.locator('#output').textContent(), await page.locator('#totals').textContent()]);
    await page.close();
  }
  expect(results[0]![1]).toContain('89 7 0');
  expect(results[1]).toEqual(results[0]);
});
