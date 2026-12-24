import { expect, test } from '@playwright/test';
import { enterLevel, typeCode, wear } from './helpers.ts';

test('裝備畫面：換上、卸下，並反映在關卡的技能與角色資料', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await page.goto('./');
  await page.click('#map-equip');
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('#destination')).toHaveText('第一關');
  await page.screenshot({ path: info.outputPath('equip.png') });

  await wear(page, '鐵劍');
  await expect(page.locator('[data-slot=main]')).toHaveAttribute('aria-label', '主手：鐵劍');
  await expect(page.locator('#bag').getByRole('button', { name: '木劍', exact: true })).toBeVisible();
  await page.locator('[data-slot=off]').click();
  await page.locator('#item-detail button').click(); // 卸下木盾
  await expect(page.locator('[data-slot=off]')).toHaveAttribute('aria-label', '副手：空');
  await expect(page.locator('.cell .fits'), '副手：木盾、鐵盾、騎士盾、照明術、探知術').toHaveCount(5);
  await page.locator('#bag-tabs').getByRole('button', { name: '全部' }).click();
  await wear(page, '飛翔鞋');
  await page.locator('[data-slot=head]').click();
  await expect(page.locator('#item-detail')).toContainText('綠框的道具可以放進來');
  await expect(page.locator('#bag button'), '只列出頭部').toHaveCount(3);
  await page.screenshot({ path: info.outputPath('equip-changed.png') });

  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.click('#depart');
  await page.waitForTimeout(200);
  await expect(page.locator('#skills'), '剛出發時不應自動展開').toBeHidden();
  await page.click('#to-hero');
  await expect(page.locator('#worn')).toHaveText('鐵劍布手套飛翔鞋布衣');
  await expect(page.locator('#commands')).toContainText('jumpPosition');
  await expect(page.locator('#commands')).not.toContainText(/shieldBlock|jumpForward|jumpHere/);
  await page.screenshot({ path: info.outputPath('hero-page.png') });
  await page.click('#page-hero .to-code');
  await page.hover('#skills-button');
  await expect(page.locator('#skill-list')).toContainText('hero.jumpPosition(x, y)');
  await expect(page.locator('#skill-list')).not.toContainText('shieldBlock');
});

test('關卡畫面：切換頁面、技能清單與回到裝備畫面都保留程式', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await enterLevel(page, 'level-01');
  await page.click('#tools summary');
  await typeCode(page, '# 讓勇者往右走\nhero.moveRight()\n');
  await page.keyboard.type('hero.r');
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('moveRight');
  await page.waitForTimeout(200);
  await page.screenshot({ path: info.outputPath('level.png') });
  await page.keyboard.press('Enter');
  const code = await page.locator('.cm-content').innerText();

  const skills = page.locator('#skills');
  await page.hover('#skills-button');
  await expect(skills).toBeVisible();
  await expect(skills).toContainText('祝福');
  await page.screenshot({ path: info.outputPath('skills.png') });
  await page.hover('#skill-list'); // 移進清單仍保持展開
  await expect(skills).toBeVisible();
  await page.hover('#stage');
  await expect(skills).toBeHidden();
  await page.click('#skills-button');
  await page.hover('#stage');
  await expect(skills, '點一下會固定').toBeVisible();
  await page.keyboard.press('Escape');
  await expect(skills).toBeHidden();

  await page.click('#to-settings');
  await expect(page.locator('#panel-goal')).toContainText('往右走到發光的出口');
  await page.screenshot({ path: info.outputPath('goal.png') });
  await page.keyboard.press('Tab');
  await page.locator('#tab-goal').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#panel-goal')).toBeHidden();
  await expect(page.locator('#hints .open')).toHaveCount(0);
  await page.click('#next-hint');
  await page.click('#next-hint');
  await expect(page.locator('#hints .open')).toHaveCount(2);
  await page.screenshot({ path: info.outputPath('hints.png') });
  await page.click('#to-settings');
  expect(await page.locator('.cm-content').innerText()).toBe(code);

  await page.click('#back');
  await expect(page.locator('#map-name')).toHaveText('01 草原起點');
  await page.click('#map-equip');
  await page.click('#equip-back');
  await page.click('#map-depart');
  expect(await page.locator('.cm-content').innerText()).toBe(code);
  await page.click('#run');
  await expect(page.locator('#message')).toHaveText('完成目標！', { timeout: 20_000 });
  await page.screenshot({ path: info.outputPath('won.png') });

  // 錯誤訊息與輸出同時出現時，都要看得到
  await typeCode(page, 'for n in range(6):\n    print("第", n, "次")\nhero.moveRigth()');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('第 3 行');
  await expect(page.locator('#output')).toContainText('第 5 次');
  await page.screenshot({ path: info.outputPath('error.png') });
});

test('縮放：常見視窗大小都完整顯示，縮放後編輯器仍可準確點選', async ({ page }, info) => {
  await enterLevel(page, 'level-01');
  await page.click('#tools summary');
  await typeCode(page, 'aaaa\nbbbb\ncccc\n');
  for (const [width, height] of [[1366, 625], [1280, 595], [1920, 945]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(200);
    const box = (await page.locator('#game').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.height).toBeLessThanOrEqual(height);
    // 點第 2 行最後面再輸入，文字應接在該行
    const line = (await page.locator('.cm-line').nth(1).boundingBox())!;
    await page.mouse.click(line.x + line.width - 4, line.y + line.height / 2);
    await page.keyboard.type('.');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('hero.r');
    const popup = page.locator('.cm-tooltip-autocomplete');
    await expect(popup).toBeVisible();
    await page.waitForTimeout(200);
    const typed = (await page.locator('.cm-line').nth(2).boundingBox())!;
    const list = (await popup.boundingBox())!;
    expect(Math.abs(list.y - (typed.y + typed.height)), '候選清單緊接在輸入的那一行下方').toBeLessThan(12);
    await page.screenshot({ path: info.outputPath(`${width}x${height}.png`) });
    await typeCode(page, 'aaaa\nbbbb\ncccc\n');
  }
});

test('重設：播放中按一下，程式碼與關卡都回到最初，Ctrl+Z 可復原程式碼', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await enterLevel(page, 'level-02');
  await page.click('#tools summary');
  const code = page.locator('.cm-content');
  const starter = await code.innerText();
  await typeCode(page, 'hero.moveDown(2)\nhero.waitMoment(6)\n');
  const written = await code.innerText();
  await page.click('#run');
  await expect(page.locator('#health-value'), '播到勇者受傷').not.toHaveText('105', { timeout: 40_000 });
  await page.screenshot({ path: info.outputPath('reset-before.png') });

  await page.click('#reset');
  await expect(page.locator('#health-value')).toHaveText('105');
  await expect(page.locator('#clock')).toHaveText('0.0 秒');
  await expect(page.locator('#seek')).toBeDisabled();
  await expect(page.locator('#pause')).toBeDisabled();
  await expect(page.locator('#message')).toHaveText('');
  expect(await code.innerText()).toBe(starter);
  await page.waitForTimeout(500);
  await expect(page.locator('#clock'), '不會繼續播放').toHaveText('0.0 秒');
  await page.screenshot({ path: info.outputPath('reset-after.png') });

  await page.keyboard.press('ControlOrMeta+z');
  expect(await code.innerText()).toBe(written);
  await page.click('#run'); // 重設後照常執行
  await expect(page.locator('#pause')).toBeEnabled({ timeout: 30_000 });
});

test('職業與裝備：換職業、背包分類、能力總和，沒戴護手時不列出但仍可使用', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await page.goto('./');
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.click('#tools summary');
  await page.selectOption('#level', 'test-06');
  await expect(page.locator('#totals')).toContainText('生命105魔力20攻擊10防禦6');
  await page.selectOption('#job', 'archer');
  await expect(page.locator('[data-slot=main]')).toHaveAttribute('aria-label', '主手：空');
  await wear(page, '長弓');
  await wear(page, '鐵箭');
  await page.locator('[data-slot=gloves]').click();
  await page.locator('#item-detail button').click(); // 卸下布手套
  await expect(page.locator('#totals')).toContainText('射擊15');
  await page.locator('#bag-tabs').getByRole('button', { name: '飾品' }).click();
  await expect(page.locator('#bag button')).toHaveCount(7);
  await page.screenshot({ path: info.outputPath('equip-archer.png') });
  await page.selectOption('#job', 'mage');
  await wear(page, '木法杖');
  await page.locator('#bag').getByRole('button', { name: '冰凍卷軸', exact: true }).click();
  await page.screenshot({ path: info.outputPath('equip-mage.png') });
  await page.locator('#item-detail button').click();
  await wear(page, '魔法帽');
  await page.click('#depart');

  await expect(page.locator('#mana-value')).toHaveText('105');
  await page.click('#to-settings');
  await expect(page.locator('#tab-hints'), '女神提示只給勇者').toBeHidden();
  await page.click('#to-settings');
  await page.click('#skills-button');
  await expect(page.locator('#skill-list')).toContainText('hero.castSkill("freeze", enemy)');
  await page.screenshot({ path: info.outputPath('skills-mage.png') });
  await page.keyboard.press('Escape');

  // 法杖的「比較」：條件寫到一半時列出符號
  await typeCode(page, 'enemy = hero.findNearest()\n');
  await page.keyboard.type('if enemy.health ');
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('等於，要寫兩個等號');
  await page.waitForTimeout(200);
  await page.screenshot({ path: info.outputPath('compare.png') });
  await page.keyboard.type('> 10:');
  await expect(page.locator('.cm-tooltip-autocomplete')).toBeHidden();
  await expect(page.locator('.cm-content')).toContainText('if enemy.health > 10:');

  // 沒戴護手：不列出 while，自己寫仍然能用；引號裡列出卷軸的技能
  const popup = page.locator('.cm-tooltip-autocomplete');
  await typeCode(page, '');
  await page.keyboard.type('whi');
  await page.waitForTimeout(400);
  await expect(popup).toBeHidden();
  await typeCode(page, 'enemy = hero.findNearest()\n');
  await page.keyboard.type('hero.castSkill("');
  await expect(popup).toContainText('freeze');
  await typeCode(page, 'enemy = hero.findNearest()\nn = 0\nwhile n < 1:\n    hero.castSkill("freeze", enemy)\n    n = n + 1\nprint(enemy.health)\nhero.waitMoment(2)');
  await page.click('#run');
  await expect(page.locator('#output')).toHaveText('50', { timeout: 30_000 });
  const seek = (tick: number) => page.locator('#seek').evaluate((el: HTMLInputElement, t) => { el.value = String(t); el.dispatchEvent(new Event('input')); }, tick);
  for (const tick of [15, 22, 40]) {
    await seek(tick);
    await page.waitForTimeout(100);
    await page.locator('#stage').screenshot({ path: info.outputPath(`freeze-${tick}.png`) });
  }
  await expect(page.locator('#mana-value')).toHaveText('85');

  await page.click('#back');
  await page.selectOption('#level', 'test-07');
  await wear(page, '照明術');
  await page.click('#depart');
  await typeCode(page, 'hero.castSkill("light")\nhero.searchGround()\nhero.moveRight(3)');
  await page.click('#run');
  await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
  for (const tick of [5, 30]) {
    await seek(tick);
    await page.waitForTimeout(100);
    await page.locator('#stage').screenshot({ path: info.outputPath(`fog-${tick}.png`) });
  }
});

test('職業技能：五個職業各施放一次，技能清單與畫面', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await page.goto('./');
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.click('#tools summary');
  const cases = [
    ['warrior', '戰吼', 'hero.castSkill("warcry")\nhero.waitMoment(1)', [20], '5'],
    ['mage', '火球', 'hero.waitMoment(1)\nhero.castSkill("fireball", 7, 2)', [38, 39, 42], '70'],
    ['archer', '設置', 'hero.castSkill("trap")\nhero.moveDown(2)', [30, 50], '15'],
    ['thief', '解除', 'hero.moveRight()\nhero.castSkill("disarm")\nhero.moveRight(2)\nprint(hero.health)', [5, 55], '20'],
    ['monk', '恢復', 'hero.moveRight(2)\nhero.castSkill("heal", hero)\nprint(hero.health)', [35, 44], '40'],
  ] as const;
  for (const [job, name, code, ticks, mana] of cases) {
    await page.selectOption('#level', 'test-08');
    await page.selectOption('#job', job);
    await page.click('#depart');
    await page.click('#skills-button');
    await expect(page.locator('#skill-list')).toContainText(`${name}`);
    await page.keyboard.press('Escape');
    await typeCode(page, code);
    await page.click('#run');
    await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
    for (const tick of ticks) {
      await page.locator('#seek').evaluate((el: HTMLInputElement, t) => { el.value = String(t); el.dispatchEvent(new Event('input')); }, tick);
      await page.waitForTimeout(100);
      await page.locator('#stage').screenshot({ path: info.outputPath(`${job}-${tick}.png`) });
    }
    await page.locator('#seek').evaluate((el: HTMLInputElement) => { el.value = el.max; el.dispatchEvent(new Event('input')); });
    await expect(page.locator('#mana-value')).toHaveText(mana);
    await page.click('#back');
  }
});

test('寶箱與存檔：過關才得到金幣，重新整理後還在，匯出、重新開始再匯入', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  const open = async () => {
    await page.goto('./');
    await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
    await page.click('#tools summary');
  };
  await open();
  await page.screenshot({ path: info.outputPath('map.png') });
  await page.selectOption('#level', 'test-09');
  await expect(page.locator('#purse')).toHaveText('金幣 0　鑰匙 3');
  await page.screenshot({ path: info.outputPath('purse.png') });
  await page.click('#depart');
  await expect(page.locator('.cm-content')).toContainText('hero.openChest(chest)');
  await page.locator('#stage').screenshot({ path: info.outputPath('closed.png') });
  const code = 'chest = hero.findItem()\nhero.openChest(chest)\nenemy = hero.findNearest()\nhero.attackEnemy(enemy)\nhero.moveRight()\nhero.moveUp()\nhero.moveRight()';
  await typeCode(page, code);
  await page.click('#run');
  await expect(page.locator('#message')).toHaveText('完成目標！得到 100 金幣。', { timeout: 40_000 });
  await page.locator('#stage').screenshot({ path: info.outputPath('opened.png') });
  await page.click('#replay');
  await expect(page.locator('#message'), '重看不會再得到').toHaveText('完成目標！', { timeout: 40_000 });

  await open();
  await page.selectOption('#level', 'test-09');
  await expect(page.locator('#purse')).toHaveText('金幣 100　鑰匙 2');
  await wear(page, '鐵劍');
  await page.click('#depart');
  await expect(page.locator('.cm-content')).toContainText('hero.attackEnemy(enemy)');

  await page.click('#to-settings');
  await page.click('#tab-save');
  await page.waitForTimeout(200);
  await page.screenshot({ path: info.outputPath('save-tab.png') });
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export-save')]);
  expect(download.suggestedFilename()).toMatch(/^Python冒險_存檔_\d{4}-\d\d-\d\d\.json$/);
  const file = info.outputPath('save.json');
  await download.saveAs(file);

  await page.click('#restart-game');
  await expect(page.locator('#save-status')).toContainText('先匯出存檔');
  await page.screenshot({ path: info.outputPath('restart.png') });
  await page.click('#restart-game');
  await expect(page.locator('#map-screen')).toBeVisible();
  await page.selectOption('#level', 'test-09');
  await expect(page.locator('#purse')).toHaveText('金幣 0　鑰匙 3');
  await expect(page.locator('[data-slot=main]')).toHaveAttribute('aria-label', '主手：木劍');
  await page.click('#equip-back');

  await page.click('#map-save');
  await page.locator('#save-file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
  await expect(page.locator('#save-status')).toHaveText('這不是這個遊戲的存檔，請選別的檔案。');
  await page.screenshot({ path: info.outputPath('map-save.png') });
  await page.locator('#save-file').setInputFiles(file);
  await expect(page.locator('#save-status')).toContainText('匯入完成');
  await page.selectOption('#level', 'test-09');
  await expect(page.locator('#purse')).toHaveText('金幣 100　鑰匙 2');
  await expect(page.locator('[data-slot=main]')).toHaveAttribute('aria-label', '主手：鐵劍');
});

test('角色資料隨播放變化；觀察敵人後才列出它的資料', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await enterLevel(page, 'test-06', ['近視眼鏡']);
  await page.hover('#skills-button');
  await expect(page.locator('#skill-list')).toContainText('觀察');
  await page.mouse.move(400, 300);
  await typeCode(page, 'enemy = hero.findNearest()\nhero.castSkill("inspect", enemy)\nhero.attackEnemy(enemy)\nprint(enemy.attack, enemy.defense)\nhero.waitMoment(3)');
  await expect(page.locator('#foes li')).toHaveCount(0);
  await page.click('#run');
  await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
  const seek = (value: string) => page.locator('#seek').evaluate((el: HTMLInputElement, v) => { el.value = v === 'max' ? el.max : v; el.dispatchEvent(new Event('input')); }, value);
  await page.click('#to-hero');
  await seek('5');
  await expect(page.locator('#foes li')).toHaveCount(0);
  await expect(page.locator('#stats')).toContainText('位置(1, 2)');
  await seek('11');
  await expect(page.locator('#foes li')).toContainText('攻擊');
  const before = [await page.locator('#stats').innerText(), await page.locator('#foes').innerText()];
  await seek('max');
  await page.waitForTimeout(200);
  expect(await page.locator('#stats').innerText()).not.toBe(before[0]);
  expect(await page.locator('#foes').innerText()).not.toBe(before[1]);
  await page.screenshot({ path: info.outputPath('inspect.png') });
});

test('多敵人：擠到同一格仍看得清楚，指定座標的火球打中整格，撞到敵人會彈回', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await enterLevel(page, 'test-10');
  const seek = async (tick: number, name: string) => {
    await page.locator('#seek').evaluate((el: HTMLInputElement, t) => { el.value = String(t); el.dispatchEvent(new Event('input')); }, tick);
    await page.waitForTimeout(100);
    await page.locator('#stage').screenshot({ path: info.outputPath(`${name}.png`) });
  };
  const run = async (code: string) => {
    await typeCode(page, code);
    await page.click('#run');
    await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
    await expect(page.locator('#stop')).toBeHidden();
  };
  await run('hero.moveRight(2)\nhero.waitMoment(1.5)\nhero.moveRight()\nprint(hero.x)');
  await seek(12, 'coming');
  await seek(33, 'crowd');
  await seek(55, 'bump');
  await seek(57, 'bump-hit');
  await page.locator('#seek').evaluate((el: HTMLInputElement) => { el.value = el.max; el.dispatchEvent(new Event('input')); });
  await expect(page.locator('#output')).toHaveText('3');

  await page.click('#back');
  await page.selectOption('#level', 'test-11');
  await page.click('#depart');
  await run('hero.moveRight()\nhero.moveUp()\nprint(hero.health)');
  await seek(17, 'spikes');
  await expect(page.locator('#health-value')).toHaveText('95');

  await page.click('#back');
  await page.selectOption('#level', 'test-10');
  await page.selectOption('#job', 'mage');
  await page.click('#depart');
  await run('hero.waitMoment(2)\nhero.castSkill("fireball", hero.x + 1, hero.y)\nprint([e for e in [hero.findNearest().health]])');
  await seek(61, 'fire');
});
