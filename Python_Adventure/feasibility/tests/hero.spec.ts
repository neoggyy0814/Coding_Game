import { expect, test } from '@playwright/test';
import { closeReward, enterLevel, wear, typeCode, withSave } from './helpers.ts';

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
  // 每格 10 刻：下 0～20、右 20～40、左 40～50、上 50～60
  const shots: [string, number][] = [
    ['down', 5], ['right-1', 21], ['right-2', 23], ['right-3', 26], ['right-4', 28], ['left', 43], ['up', 55], ['end', 60],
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
  await enterLevel(page, 'v1-01');
  const solve = async (code: string) => {
    await page.locator('.cm-content').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(code);
    await page.click('#run');
  };
  await solve('hero.moveRight()');
  await expect(page.locator('#message')).toHaveText('程式執行完畢，還沒有完成目標。', { timeout: 20_000 });
  await solve('hero.moveRight()\nhero.moveRight()');
  await expect(page.locator('#message')).toHaveText('完成目標！得到 40 金幣。', { timeout: 20_000 });
  await closeReward(page);
  await page.screenshot({ path: info.outputPath('level-01.png') });
  // 每格 10 刻；第 13 刻在第二格途中
  await page.locator('#seek').evaluate((el: HTMLInputElement) => { el.value = '13'; el.dispatchEvent(new Event('input')); });
  await expect(page.locator('#clock')).toHaveText(/^0\.[67] 秒$/);
  await page.locator('#stage').screenshot({ path: info.outputPath('level-01-walking.png') });
});

test('第二關：史萊姆發現勇者後追上來，攻擊時自動走過去，一次就打倒', async ({ page }, info) => {
  await withSave(page);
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
  for (const [name, tick] of [['alert', 25], ['chase', 35], ['fight', 45]] as const) {
    await page.locator('#seek').evaluate((el: HTMLInputElement, value) => { el.value = String(value); el.dispatchEvent(new Event('input')); }, tick);
    await page.waitForTimeout(200);
    await page.screenshot({ path: info.outputPath(`level-02-${name}.png`) });
  }
});

test('跳躍與閃避：切換彈力鞋，躲過持續攻擊', async ({ page }, info) => {
  await enterLevel(page, 'test-02');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('要穿上彈力鞋', { timeout: 30_000 });
  await page.click('#back');
  await page.selectOption('#level', 'test-02');
  await wear(page, '彈力鞋');
  await page.click('#depart');
  await page.click('#run');
  await expect(page.locator('#output')).toContainText('剩下的生命 100', { timeout: 40_000 });
  // 走 8 格共 80 刻，之後開始閃避；逐刻截圖觀察預備、離地與 MISS
  for (const tick of [82, 92, 98, 104, 110, 115]) {
    await page.locator('#seek').evaluate((el: HTMLInputElement, t) => { el.value = String(t); el.dispatchEvent(new Event('input')); }, tick);
    await page.waitForTimeout(100);
    await page.locator('#stage').screenshot({ path: info.outputPath(`dodge-${tick}.png`) });
  }
});

test('戰鬥比較：格擋與閃避都能無傷打倒小怪和強敵', async ({ page }, info) => {
  await enterLevel(page, 'test-03', ['鐵劍', '鐵盾', '彈力鞋']);
  const code = await page.evaluate(() => [...document.querySelectorAll('.cm-line')].map((l) => l.textContent).join('\n'));
  for (const [style, name, ticks] of [['格擋', 'block', [22, 38, 42]], ['閃避', 'dodge', [22, 32, 41, 46]]] as const) {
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
  await withSave(page);
  await enterLevel(page, 'level-03');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('完成目標', { timeout: 40_000 });
  await expect(page.locator('#health-value')).toHaveText('50');
  for (const [name, tick] of [['start', 0], ['thorn', 21], ['trap', 41], ['water', 55], ['wall', 65], ['pit', 141], ['stuck', 148], ['jump', 160]] as const) {
    await page.locator('#seek').evaluate((el: HTMLInputElement, t) => { el.value = String(t); el.dispatchEvent(new Event('input')); }, tick);
    await page.waitForTimeout(100);
    await page.screenshot({ path: info.outputPath(`obstacle-${name}.png`) });
  }
});

test('頭目蓄力：照快攻的節奏舉盾會被重擊打中；看懂順序後不受傷', async ({ page }, info) => {
  await enterLevel(page, 'test-04');
  await page.click('#run');
  await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
  await expect(page.locator('#run')).toBeEnabled({ timeout: 30_000 });
  const seek = (tick: number) => page.locator('#seek').evaluate((el: HTMLInputElement, t) => { el.value = String(t); el.dispatchEvent(new Event('input')); }, tick);
  // 第 30 刻走到頭目旁；第 90 刻開始蓄力，第 130 刻重擊
  for (const [name, tick] of [['quick', 36], ['charge-1', 95], ['charge-2', 115], ['charge-3', 128], ['heavy-1', 131], ['heavy-2', 134], ['rest', 145]] as const) {
    await seek(tick);
    await page.waitForTimeout(100);
    await page.locator('#stage').screenshot({ path: info.outputPath(`boss-${name}.png`) });
  }
  await seek(131);
  await expect(page.locator('#health-value')).toHaveText('50');

  await typeCode(page, `hero.moveRight(3)
enemy = hero.findNearest()
while enemy.health > 0:
    for n in range(2):
        hero.shieldBlock()
        hero.attackEnemy(enemy)
    for n in range(3):
        hero.attackEnemy(enemy)
    hero.shieldBlock()
    for n in range(3):
        hero.attackEnemy(enemy)
hero.moveRight(4)`);
  await page.click('#run');
  await expect(page.locator('#message')).toHaveText('完成目標！', { timeout: 60_000 });
  await expect(page.locator('#health-value')).toHaveText('100');
});

// 勇者往右走 6 格，敵人就在正下方或正上方；第 60 刻開始揮劍，第 65 刻命中
for (const [title, facing, level] of [['向下揮劍：使用正面揮劍圖', 'down', 'test-11'], ['向上揮劍：使用背面揮劍圖', 'up', 'test-09']] as const) test(`${title}，命中時是揮下的姿勢，結束後回到站立`, async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  const sheets = new Set<string>();
  page.on('response', (r) => { const name = new RegExp(`hero_attack_${facing}(_hand)?_sheet_256`).exec(r.url())?.[0]; if (name && r.ok()) sheets.add(name); });
  await enterLevel(page, level);
  for (const [name, items] of [['木劍木盾', []], ['鐵劍鐵盾', ['鐵劍', '鐵盾']], ['匕首鐵盾', ['匕首']], ['空手', ['']]] as [string, string[]][]) {
    if (items.length) {
      await page.click('#back');
      await page.selectOption('#level', level);
      for (const item of items.filter(Boolean)) await wear(page, item);
      if (name === '空手') for (const slot of ['main', 'off']) {
        await page.click(`[data-slot=${slot}]`);
        await page.locator('#item-detail button').click();
      }
      await page.click('#depart');
    }
    await typeCode(page, 'hero.moveRight(6)\nhero.attackEnemy(hero.findNearest())\nhero.waitMoment(1)');
    await page.click('#run');
    await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
    await expect(page.locator('#run')).toBeEnabled({ timeout: 30_000 });
    const images = new Set<string>();
    const ticks = [59, 61, 65, 67, 69, 75];
    for (const tick of ticks) {
      await page.locator('#seek').evaluate((el: HTMLInputElement, t) => { el.value = String(t); el.dispatchEvent(new Event('input')); }, tick);
      await page.waitForTimeout(100);
      images.add((await page.locator('#stage').screenshot({ path: info.outputPath(`${name}-${tick}.png`) })).toString('base64'));
    }
    expect(images.size).toBe(ticks.length);
  }
  expect([...sheets].sort()).toEqual([`hero_attack_${facing}_hand_sheet_256`, `hero_attack_${facing}_sheet_256`]);
  expect(errors).toEqual([]);
});
