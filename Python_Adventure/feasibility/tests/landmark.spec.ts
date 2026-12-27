import { expect, test } from '@playwright/test';
import { VIEW, scaleAt, widthAt } from '../src/map/scenery.ts';
import { openGame, withSave } from './helpers.ts';

test('地圖景物走近時的大小：到上限就不再變大，走遠照常縮小，中間沒有突然停住', () => {
  const sizes = (kind: string, width: number, landmark: boolean) => Array.from({ length: 81 }, (_, i) => widthAt(kind, width, scaleAt(2.5 - i * 0.05), landmark) / VIEW.width);
  for (const [kind, width, landmark, widest] of [['spring', 600, true, 0.225], ['castle', 380, true, 0.3], ['tree', 390, false, 0.3]] as const) {
    const all = sizes(kind, width, landmark);
    const steps = all.slice(1).map((size, i) => size - all[i]!);
    expect(Math.max(...all), kind).toBeLessThanOrEqual(widest);
    expect(Math.min(...steps), `${kind} 走近不會變小`).toBeGreaterThanOrEqual(0);
    expect(Math.max(...steps.slice(1).map((step, i) => Math.abs(step - steps[i]!))), `${kind} 變化平順`).toBeLessThan(0.004);
  }
});

test('地圖：泉水在 11B、12B、12A、城堡看起來大小相稱', async ({ page }, info) => {
  const cleared = [...Array.from({ length: 8 }, (_, i) => `v1-0${i + 1}`), 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a', 'v1-09b', 'v1-10b', 'v1-11b', 'v1-12b'];
  await page.setViewportSize({ width: 1600, height: 850 });
  await withSave(page, { version: 12, perfect: [], gifts: [], talks: {}, cleared, seen: cleared, owned: ['sword_wood'], worn: { body: 'body_cloth', main: 'sword_wood' }, gold: 100, events: ['village-arrived', 'village-elder', 'castle-king'] });
  await openGame(page);
  await page.locator('#map-clip').focus();
  for (let n = 0; n < 12; n++) await page.keyboard.press('ArrowDown'); // 從後面往前看
  for (const name of ['11B', '12B', '12A', '城堡']) {
    const node = page.locator('.map-node', { hasText: name });
    const canvas = (await page.locator('#map-screen canvas').first().boundingBox())!;
    // 捲到那裡，看得到橢圓
    for (let n = 0; n < 40 && !(await node.isVisible() && await node.boundingBox().then((box) => box!.y + box!.height > canvas.y + canvas.height * 0.7)); n++) {
      await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
      await page.mouse.wheel(0, -120);
      await page.waitForTimeout(60);
    }
    await expect(node).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
  }
});
