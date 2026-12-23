import { expect, test } from '@playwright/test';
import { enterLevel, wear, typeCode } from './helpers.ts';

/** 勇者實際走路的截圖：四個方向、撞牆，以及走一格的逐格畫面 */
test('勇者畫面：四方向站立與行走', async ({ page }, info) => {
  await enterLevel(page, 'test-01', ['鐵劍', '鐵盾']);
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('hero.moveDown(2)\nhero.moveRight(2)\nhero.moveLeft()\nhero.moveUp()');
  await page.click('#run');
  await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
  const seek = (tick: number) => page.locator('#seek').evaluate((el: HTMLInputElement, t) => {
    el.step = 'any';
    el.value = String(t);
    el.dispatchEvent(new Event('input'));
  }, tick);
  // 每格 14 刻：下 0～28、右 28～56、左 56～70、上 70～84
  const shots: [string, number][] = [
    ['down', 7], ['right-1', 29], ['right-2', 32], ['right-3', 36], ['right-4', 40], ['left', 60], ['up', 77], ['end', 84],
  ];
  const images = new Set<string>();
  for (const [name, tick] of shots) {
    await seek(tick);
    await page.waitForTimeout(100);
    images.add((await page.locator('#stage').screenshot({ path: info.outputPath(`${name}.png`) })).toString('base64'));
  }
  expect(images.size).toBe(shots.length);
});

test('第一關：往右走兩步到出口就過關', async ({ page }, info) => {
  await enterLevel(page, 'level-01');
  const solve = async (code: string) => {
    await page.locator('.cm-content').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(code);
    await page.click('#run');
  };
  await solve('hero.moveRight()');
  await expect(page.locator('#message')).toHaveText('程式執行完畢，還沒有完成目標。', { timeout: 20_000 });
  await solve('hero.moveRight()\nhero.moveRight()');
  await expect(page.locator('#message')).toHaveText('完成目標！', { timeout: 20_000 });
  await page.screenshot({ path: info.outputPath('level-01.png') });
  // 每格 14 刻；第 17 刻在第二格途中
  await page.locator('#seek').evaluate((el: HTMLInputElement) => { el.value = '17'; el.dispatchEvent(new Event('input')); });
  await expect(page.locator('#clock')).toHaveText(/^0\.[89] 秒$/);
  await page.locator('#stage').screenshot({ path: info.outputPath('level-01-walking.png') });
});

test('第二關：史萊姆發現勇者後追上來，攻擊時自動走過去，一次就打倒', async ({ page }, info) => {
  await enterLevel(page, 'level-02', ['鐵劍', '鐵盾']);
  await typeCode(page, 'enemy = hero.findNearest()\nhero.attackEnemy(enemy)');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('還看不到敵人');
  await typeCode(page, `hero.moveDown(2)
enemy = hero.findNearest()
hero.attackEnemy(enemy)
hero.moveRight(5)`);
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('完成目標', { timeout: 30_000 });
  for (const [name, tick] of [['alert', 26], ['chase', 48], ['fight', 61]] as const) {
    await page.locator('#seek').evaluate((el: HTMLInputElement, value) => { el.value = String(value); el.dispatchEvent(new Event('input')); }, tick);
    await page.waitForTimeout(200);
    await page.screenshot({ path: info.outputPath(`level-02-${name}.png`) });
  }
});

test('跳躍與閃避：切換特殊鞋，躲過持續攻擊', async ({ page }, info) => {
  await enterLevel(page, 'test-02');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('要穿上特殊鞋', { timeout: 30_000 });
  await page.click('#back');
  await page.selectOption('#level', 'test-02');
  await wear(page, '特殊鞋');
  await page.click('#depart');
  await page.click('#run');
  await expect(page.locator('#output')).toContainText('剩下的生命 100', { timeout: 40_000 });
  // 走 8 格共 112 刻，之後開始閃避；逐刻截圖觀察預備、離地與 MISS
  for (const tick of [114, 122, 126, 132, 138, 142]) {
    await page.locator('#seek').evaluate((el: HTMLInputElement, t) => { el.value = String(t); el.dispatchEvent(new Event('input')); }, tick);
    await page.waitForTimeout(100);
    await page.locator('#stage').screenshot({ path: info.outputPath(`dodge-${tick}.png`) });
  }
});

test('戰鬥比較：格擋與閃避都能無傷打倒小怪和強敵', async ({ page }, info) => {
  await enterLevel(page, 'test-03', ['鐵劍', '鐵盾', '特殊鞋']);
  const code = await page.evaluate(() => [...document.querySelectorAll('.cm-line')].map((l) => l.textContent).join('\n'));
  for (const [style, name, ticks] of [['格擋', 'block', [32, 46, 52]], ['閃避', 'dodge', [32, 50, 62, 72]]] as const) {
    await page.locator('.cm-content').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(code.replace('style = "拚血"', `style = "${style}"`));
    await page.click('#run');
    await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
    await expect(page.locator('#run')).toBeEnabled({ timeout: 30_000 });
    const seek = (tick: number) => page.locator('#seek').evaluate((el: HTMLInputElement, t) => {
      el.value = String(t);
      el.dispatchEvent(new Event('input'));
    }, tick);
    if (style === '格擋') {
      // 戰鬥演出播放中的流暢度，只記錄不判定
      const fps = await page.evaluate(() => new Promise<number>((resolve) => {
        const start = performance.now();
        let frames = 0;
        const step = (now: number) => { frames++; if (now - start < 2000) requestAnimationFrame(step); else resolve((frames * 1000) / (now - start)); };
        requestAnimationFrame(step);
      }));
      console.log(`${info.project.name} 戰鬥播放：每秒 ${fps.toFixed(1)} 格`);
    }
    for (const tick of ticks) {
      await seek(tick);
      await page.waitForTimeout(100);
      await page.locator('#stage').screenshot({ path: info.outputPath(`${name}-${tick}.png`) });
    }
    await seek(Number(await page.locator('#seek').getAttribute('max')));
    await expect(page.locator('#output')).toContainText('打倒 強敵 ，剩下的生命 100');
  }
});

test('第三關：荊棘、陷阱、水面、牆、坑洞依序觸發，跳出坑洞後過關', async ({ page }, info) => {
  await enterLevel(page, 'level-03');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('完成目標', { timeout: 40_000 });
  await expect(page.locator('#health-value')).toHaveText('50');
  for (const [name, tick] of [['start', 0], ['thorn', 30], ['trap', 58], ['water', 76], ['wall', 90], ['pit', 202], ['stuck', 212], ['jump', 228]] as const) {
    await page.locator('#seek').evaluate((el: HTMLInputElement, t) => { el.value = String(t); el.dispatchEvent(new Event('input')); }, tick);
    await page.waitForTimeout(100);
    await page.screenshot({ path: info.outputPath(`obstacle-${name}.png`) });
  }
});
