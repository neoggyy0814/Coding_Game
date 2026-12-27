import { readFile } from 'node:fs/promises';
import { expect, test, type Locator } from '@playwright/test';
import { closeReward, enterLevel, lookAtItem, openGame, swapTo, typeCode, wear, withSave } from './helpers.ts';

test('裝備畫面：換上、卸下，並反映在關卡的技能與角色資料', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await withSave(page);
  await openGame(page);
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
  await expect(page.locator('#worn button')).toHaveCount(8);
  await expect(page.locator('#worn').getByRole('button', { name: /^主手：鐵劍/ })).toBeVisible();
  await expect(page.locator('[data-worn=head]')).toHaveAttribute('aria-label', '頭部：空');
  await page.hover('[data-worn=shoes]');
  await expect(page.locator('#item-tip')).toContainText('飛翔鞋');
  await page.click('[data-worn=shoes]');
  await expect(page.locator('[data-worn=shoes]'), '只能看，不能換').toHaveAttribute('aria-label', /飛翔鞋/);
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
  await enterLevel(page, 'v1-01');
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
  await expect(page.locator('#message')).toHaveText('完成目標！得到 40 金幣。', { timeout: 20_000 });
  await closeReward(page);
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
  await expect(page.locator('#health-value'), '播到勇者受傷').not.toHaveText('100', { timeout: 40_000 });
  await page.screenshot({ path: info.outputPath('reset-before.png') });

  await page.click('#reset');
  await expect(page.locator('#health-value')).toHaveText('100');
  await expect(page.locator('#clock')).toHaveText('0.0 秒');
  await expect(page.locator('#seek')).toBeDisabled();
  await expect(page.locator('#run')).toBeVisible();
  await expect(page.locator('#message')).toHaveText('');
  expect(await code.innerText()).toBe(starter);
  await page.waitForTimeout(500);
  await expect(page.locator('#clock'), '不會繼續播放').toHaveText('0.0 秒');
  await page.screenshot({ path: info.outputPath('reset-after.png') });

  await page.keyboard.press('ControlOrMeta+z');
  expect(await code.innerText()).toBe(written);
  await page.click('#run'); // 重設後照常執行
  await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
});

test('職業與裝備：換職業、背包分類、能力總和，沒戴護手時不列出但仍可使用', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await openGame(page);
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.click('#tools summary');
  await page.selectOption('#level', 'test-06');
  await expect(page.locator('#totals')).toContainText('生命100魔力20攻擊10防禦1');
  await swapTo(page, 'archer');
  await expect(page.locator('[data-slot=main]')).toHaveAttribute('aria-label', '主手：空');
  await wear(page, '長弓');
  await wear(page, '鐵箭');
  await page.locator('[data-slot=gloves]').click();
  await page.locator('#item-detail button').click(); // 卸下布手套
  await expect(page.locator('#totals')).toContainText('射擊15');
  await page.locator('#bag-tabs').getByRole('button', { name: '飾品' }).click();
  await expect(page.locator('#bag button')).toHaveCount(8);
  await page.screenshot({ path: info.outputPath('equip-archer.png') });
  await swapTo(page, 'mage');
  await wear(page, '木法杖');
  await lookAtItem(page, '冰凍卷軸');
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
  await typeCode(page, 'hero.castSkill("light")\nhero.search()\nhero.moveRight(3)');
  await page.click('#run');
  await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
  for (const tick of [5, 30]) {
    await seek(tick);
    await page.waitForTimeout(100);
    await page.locator('#stage').screenshot({ path: info.outputPath(`fog-${tick}.png`) });
  }
});

test('常用指令分配到首飾、戒指、帽子：沒戴時不列出但仍可使用，戴上才列出', async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await enterLevel(page, 'test-09');
  const [commands, skills] = [page.locator('#commands'), page.locator('#skill-list')];
  const six = ['findNearest', 'lookAt', 'sayWords', 'findItem', 'countKeys', 'distanceTo'];
  /** 指令清單、技能清單與自動完成，列出的都要相同 */
  const expectListed = async (listed: string[]) => {
    // 技能清單沒展開時內容也已經排好
    for (const name of six) {
      await (listed.includes(name) ? expect(commands).toContainText(name) : expect(commands).not.toContainText(name));
      // 鑰匙的使用範例會提到 findItem，不算列出指令
      await expect(skills.locator('li:not([data-supply])', { hasText: name })).toHaveCount(listed.includes(name) ? 1 : 0);
    }
    for (const name of ['moveRight', 'attackEnemy', 'waitMoment', 'openChest']) await expect(commands).toContainText(name);
    for (const name of six) {
      await typeCode(page, '');
      await page.keyboard.type(`hero.${name.slice(0, -1)}`);
      const option = page.locator('.cm-tooltip-autocomplete li', { hasText: name });
      if (listed.includes(name)) await expect(option).toBeVisible();
      else { await page.waitForTimeout(250); await expect(option).toBeHidden(); }
      await page.keyboard.press('Escape');
    }
  };
  await expectListed([]);

  // 沒戴也能用，不會出現錯誤
  await typeCode(page, 'enemy = hero.findNearest()\nchest = hero.findItem()\nhero.lookAt("up")\nhero.sayWords("hi")\nprint(hero.countKeys(), hero.distanceTo(chest) > 0)\n');
  await page.click('#run');
  await expect(page.locator('#output')).toHaveText('3 True', { timeout: 30_000 });
  await expect(page.locator('.cm-lintRange-error')).toBeHidden();

  for (const [items, listed] of [[['守護護符'], six.slice(0, 3)], [['魔力戒指', '皮帽'], six]] as const) {
    await page.click('#back');
    await page.selectOption('#level', 'test-09');
    for (const item of items) {
      if (item.endsWith('戒指')) await page.locator('[data-slot=accessory2]').click(); // 首飾留在另一格
      await page.locator('#bag-tabs').getByRole('button', { name: item.endsWith('帽') ? '頭部' : '飾品' }).click();
      await lookAtItem(page, item);
      await page.screenshot({ path: info.outputPath(`item-${item}.png`) });
      expect(await page.locator('#item-detail').evaluate((el) => el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth), item).toBe(false);
      await page.locator('#item-detail button').click();
    }
    await page.click('#depart');
    await expectListed(listed.slice());
  }
  await page.click('#skills-button');
  await page.waitForTimeout(200);
  await page.screenshot({ path: info.outputPath('skills.png') });
  await skills.locator('li').last().scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('skills-end.png') });
  expect(await skills.locator('li').evaluateAll((all) => all.some((el) => el.scrollWidth > el.clientWidth)), '技能清單有文字超出').toBe(false);
});

test('參數總表：換職業顯示特色，新裝備與背包放得下，有鑰匙時列出開寶箱', async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openGame(page);
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.click('#tools summary');
  await page.selectOption('#level', 'test-09');
  const detail = page.locator('#item-detail');
  const fits = async (name: string) => {
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
    expect(await detail.evaluate((el) => el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth), name).toBe(false);
  };
  await page.screenshot({ path: info.outputPath('bag.png') });
  for (const [job, text] of [['warrior', '容錯高'], ['mage', '上手難度高'], ['monk', '恢復魔法'], ['thief', '不需消耗鑰匙'], ['hero', '女神祝福'], ['archer', '遠程攻擊']] as const) {
    await swapTo(page, job);
    await expect(detail).toContainText(text);
    await fits(`job-${job}`);
  }
  for (const [tab, item, text] of [['頭部', '平頂帽', '視野 +1、射程 +1'], ['頭部', '羽毛帽', '300 金幣'], ['身體', '羽毛服', '600 金幣'], ['飾品', '冒險者墜飾', '尋敵、轉向、說話']] as const) {
    await page.locator('#bag-tabs').getByRole('button', { name: tab }).click();
    await lookAtItem(page, item);
    await expect(detail).toContainText(text);
    await fits(`item-${item}`);
  }

  await page.click('#depart');
  await expect(page.locator('#commands')).toContainText('openChest');
});

test('技能很多時，技能清單不超出畫面，可以捲動', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openGame(page);
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.click('#tools summary');
  await page.selectOption('#level', 'test-06');
  await swapTo(page, 'mage');
  for (const item of ['木法杖', '近視眼鏡']) await wear(page, item);
  await page.click('#depart');
  await page.click('#skills-button');
  await expect(page.locator('#skill-list')).toContainText('只記下當時的數字');
  expect((await page.locator('#skills .paper').boundingBox())!.y).toBeGreaterThan(0);
  await page.locator('#skill-list li').last().scrollIntoViewIfNeeded();
  await expect(page.locator('#skill-list li').last()).toBeInViewport({ ratio: 0.99 });
});

test('職業技能：五個職業各施放一次，技能清單與畫面', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await openGame(page);
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.click('#tools summary');
  const cases = [
    ['warrior', '戰吼', 'hero.castSkill("warcry")\nhero.waitMoment(1)', [20], '5'],
    ['mage', '火球', 'hero.waitMoment(1)\nhero.castSkill("fireball", 7, 2)', [38, 39, 42], '70'],
    ['archer', '設置', 'hero.castSkill("trap")\nhero.moveDown(2)', [30, 50], '20'],
    ['thief', '解除', 'hero.moveRight()\nhero.castSkill("disarm")\nhero.moveRight(2)\nprint(hero.health)', [5, 55], '20'],
    ['monk', '恢復', 'hero.moveRight(2)\nhero.castSkill("heal", hero)\nprint(hero.health)', [35, 44], '40'],
  ] as const;
  for (const [job, name, code, ticks, mana] of cases) {
    await page.selectOption('#level', 'test-08');
    await swapTo(page, job);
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

test('寶箱測試場：過關得到寶箱的金幣，重玩不會再得到，不影響玩家自己的進度', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await openGame(page);
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.click('#tools summary');
  await page.selectOption('#level', 'test-09');
  await expect(page.locator('.bag-panel h2')).toHaveText('試用背包');
  await expect(page.locator('#purse')).toHaveText('金幣 0　鑰匙 3　生命藥水 2　魔力藥水 2');
  await page.click('#depart');
  await expect(page.locator('.cm-content')).toContainText('hero.openChest(chest)');
  // 太遠時提示先走過去
  await typeCode(page, 'chest = hero.findItem()\nhero.openChest(chest)');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('要先走到寶箱旁邊', { timeout: 40_000 });
  await typeCode(page, 'chest = hero.findItem()\nhero.moveRight(3)\nhero.openChest(chest)\nenemy = hero.findNearest()\nhero.attackEnemy(enemy)\nhero.moveRight()\nhero.moveUp()\nhero.moveRight()');
  await page.click('#run');
  await expect(page.locator('#message')).toHaveText('完成目標！得到 500 金幣。', { timeout: 40_000 });
  await page.locator('#stage').screenshot({ path: info.outputPath('opened.png') });
  await expect(page.locator('#reward-screen')).toBeVisible({ timeout: 40_000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400); // 跳過動畫後，按鈕要等一下才能按
  await page.locator('#reward-screen').getByRole('button', { name: '再看一次' }).click();
  await expect(page.locator('#message'), '重看不會再得到').toHaveText('完成目標！', { timeout: 40_000 });
  await page.click('#back');
  await page.selectOption('#level', 'test-09');
  await expect(page.locator('#purse')).toHaveText('金幣 500　鑰匙 2　生命藥水 2　魔力藥水 2');

  await page.selectOption('#level', 'v1-01');
  await expect(page.locator('.bag-panel h2')).toHaveText('背包');
  await expect(page.locator('#purse'), '玩家自己的金錢不變').toHaveText('金幣 0　鑰匙 0');
  await expect(page.locator('#bag button')).toHaveCount(0);
  await expect(page.locator('#swap-bar button'), '只有勇者時不顯示換人').toHaveCount(0);
  await page.screenshot({ path: info.outputPath('starting.png') });
});

test('存檔：第一次過關才得到獎勵，重新整理後還在；匯出、重新開始再匯入', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  const equip = async () => {
    await page.click('#map-equip');
    await expect(page.locator('#equip-screen')).toBeVisible();
  };
  await withSave(page, { cleared: ['v1-01', 'v1-02', 'v1-03', 'v1-04'], owned: [], worn: { body: 'body_cloth' } });
  await enterLevel(page, 'v1-05');
  await typeCode(page, 'hero.moveRight(2)\nhero.moveDown(2)\nhero.moveRight(2)\nhero.moveUp(2)\nhero.moveRight(3)\nhero.moveDown(2)\nhero.moveLeft()');
  await page.click('#run');
  await expect(page.locator('#message')).toHaveText('完成目標！得到 32 金幣、木劍。', { timeout: 40_000 });
  await page.reload(); // 剛過關就重新整理，也不會漏掉
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  // 站在下一個要玩的關卡，走回剛才那一關
  await expect(page.locator('#map-name')).toHaveText('06 路口的哨兵');
  await page.click('#map-return');
  await expect(page.locator('#map-equip')).toBeEnabled({ timeout: 20_000 });
  await equip();
  await expect(page.locator('#purse')).toHaveText('金幣 32　鑰匙 0');
  await expect(page.locator('#bag button')).toHaveCount(0);
  await expect(page.locator('[data-slot=main]'), '主手空著，過關時直接裝備').toHaveAttribute('aria-label', '主手：木劍');
  await page.click('#depart');
  await expect(page.locator('.cm-content')).toContainText('hero.moveRight(2)');
  await page.click('#run');
  await expect(page.locator('#message'), '重玩不會再得到').toHaveText('完成目標！', { timeout: 40_000 });
  await closeReward(page);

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
  await page.getByRole('button', { name: '男勇者', exact: true }).click(); // 重新開始時再選一次勇者
  await expect(page.locator('#map-screen')).toBeVisible();
  await equip();
  await expect(page.locator('#purse')).toHaveText('金幣 0　鑰匙 0');
  await expect(page.locator('[data-slot=main]')).toHaveAttribute('aria-label', '主手：空');
  await expect(page.locator('#bag button')).toHaveCount(0);
  await page.click('#equip-back');

  await page.click('#map-save');
  await page.locator('#save-file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
  await expect(page.locator('#save-status')).toHaveText('這不是這個遊戲的存檔，請選別的檔案。');
  await page.screenshot({ path: info.outputPath('map-save.png') });
  await page.locator('#save-file').setInputFiles(file);
  await expect(page.locator('#save-status')).toContainText('匯入完成');
  await equip();
  await expect(page.locator('#purse')).toHaveText('金幣 32　鑰匙 0');
  await expect(page.locator('[data-slot=main]')).toHaveAttribute('aria-label', '主手：木劍');
});

test('存檔：全部欄位匯出、重新開始、匯入後完全一致；壞掉或新版的檔案不影響現有進度', async ({ page }, info) => {
  await withSave(page, {
    cleared: ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08'], codes: { 'v1-02': 'hero.moveRight(9)' }, picked: ['v1-02/6,3'], seen: ['v1-04', 'v1-06', 'v1-08'], events: ['elder'],
    gold: 196, keys: 2, potions: { health: 2, mana: 1 }, owned: ['shield_wood', 'head_leather'], worn: { body: 'body_cloth', main: 'sword_wood', off: 'shield_wood' },
  });
  await openGame(page);
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.click('#map-save');
  const save = async (name: string) => {
    if (await page.locator('#save-panel').isHidden()) await page.click('#map-save'); // 換進度後會收起來
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export-save')]);
    await download.saveAs(info.outputPath(name));
    return JSON.parse(await readFile(info.outputPath(name), 'utf8')) as Record<string, unknown>;
  };
  const before = await save('before.json');
  expect(before).toMatchObject({ version: 12, hero: 'hero', seen: ['v1-04', 'v1-06', 'v1-08'], events: ['elder'], gold: 196, keys: 2, potions: { health: 2, mana: 1 } });
  expect((before.cleared as string[]).length).toBe(8);
  expect(Object.keys(before).sort(), '沒有個人資料的欄位').toEqual(['cleared', 'events', 'game', 'gifts', 'gold', 'hero', 'job', 'keys', 'members', 'opened', 'owned', 'perfect', 'picked', 'potions', 'seen', 'talks', 'version']);
  const status = page.locator('#save-status');
  for (const [text, message] of [
    [JSON.stringify(before).slice(0, 200), '這不是這個遊戲的存檔，請選別的檔案。'],
    [JSON.stringify({ ...before, version: 11 }), '這是舊版遊戲的存檔，V1.3 要從頭開始，不能匯入。'],
    [JSON.stringify({ ...before, version: 99 }), '這個存檔的版本和現在的遊戲不同，不能使用。'],
  ] as const) {
    await page.locator('#save-file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await expect(status).toHaveText(message);
    expect(await save('same.json'), '現有進度沒有變').toEqual(before);
  }
  await page.click('#restart-game');
  await page.click('#restart-game');
  await expect(page.locator('#map-screen'), '重新開始時再選一次').toBeHidden();
  await page.getByRole('button', { name: '女勇者' }).click();
  expect(await save('empty.json')).toMatchObject({ hero: 'heroine', cleared: [], picked: [], seen: [], events: [], gold: 0, owned: [] });
  await page.locator('#save-file').setInputFiles(info.outputPath('before.json'));
  await expect(status).toContainText('匯入完成');
  expect(await save('after.json')).toEqual(before);
});

test('角色資料隨播放變化；觀察敵人後才顯示名字，移上看數值、點一下固定並放進寫法', async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await enterLevel(page, 'test-06', ['近視眼鏡']);
  await page.hover('#skills-button');
  await expect(page.locator('#skill-list')).toContainText('觀察');
  await page.mouse.move(400, 300);
  const code = 'enemy = hero.findNearest()\nhero.castSkill("inspect", enemy)\nhero.attackEnemy(enemy)\nprint(enemy.attack, enemy.defense)\nhero.waitMoment(3)\n';
  await typeCode(page, code);
  await page.click('#run');
  await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
  const seek = (value: string) => page.locator('#seek').evaluate((el: HTMLInputElement, v) => { el.value = v === 'max' ? el.max : v; el.dispatchEvent(new Event('input')); }, value);
  const [foe, card] = [page.locator('.foe:visible'), page.locator('#foe-card')];
  const cell = (name: string) => card.locator('tr', { hasText: name }).locator('td').nth(2);
  const usage = card.getByRole('button', { name: '把 enemy.health 放進程式' });
  await page.click('#to-hero');
  await seek('5');
  await expect(foe).toHaveCount(0);
  await expect(card).toBeHidden();
  await expect(page.locator('#stats')).toContainText('位置(1, 2)');
  const before = await page.locator('#stats').innerText();

  // 觀察後：平時的鏡頭，滑鼠移上才顯示
  await seek('11');
  await expect(foe).toHaveCount(1);
  await expect(card).toBeHidden();
  await foe.hover();
  await expect(card).toContainText('強敵');
  await expect(card.locator('p:visible'), '沒戴首飾，不提尋敵的寫法').toHaveCount(1);
  await expect(cell('生命')).toHaveText('60/60');
  await expect(cell('攻擊')).toHaveText('20');
  const far = (await foe.boundingBox())!;

  // 從敵人移到卡片，卡片不消失；移到別處才收起
  await usage.hover();
  await page.waitForTimeout(600);
  await expect(card).toBeVisible();
  await page.mouse.move(700, 740);
  await expect(card).toBeHidden();

  // 固定後拖到交手時：數字跟著變；停著時是全地圖，用滾輪放大，位置跟著變，按鈕沒有重建
  await foe.click();
  await page.mouse.move(700, 740);
  const button = (await usage.elementHandle())!;
  await seek('max');
  await expect(cell('生命')).not.toHaveText('60/60');
  await foe.hover();
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(100);
  expect((await foe.boundingBox())!.width).toBeGreaterThan(far.width * 1.2);
  expect(await button.evaluate((el) => el.isConnected)).toBe(true);
  expect(await page.locator('#stats').innerText()).not.toBe(before);
  await page.screenshot({ path: info.outputPath('inspect.png') });

  // 播放中不能放，暫停後可以；一次復原
  await page.click('#page-hero .to-code');
  await page.click('#run');
  await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
  await page.click('#to-hero');
  await expect(foe).toHaveCount(1);
  await foe.evaluate((el: HTMLElement) => el.click());
  await expect(card).toBeVisible();
  await expect(card).toContainText('先按「停止」');
  await button.evaluate((el: HTMLElement) => el.click()); // 卡片跟著敵人移動，直接觸發
  await expect(page.locator('#page-hero')).toBeVisible();
  await page.click('#stop-here');
  await expect(card).toContainText('點一下寫法');
  await button.click();
  await expect(page.locator('#page-code')).toBeVisible();
  await expect(page.locator('.cm-content')).toBeFocused();
  await expect(page.locator('.cm-content')).toContainText('enemy.health');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.cm-content')).not.toContainText('enemy.health');

  // 點別處、再點一次、按 Esc 都會取消固定；鍵盤也能打開
  await page.locator('#stage').click({ position: { x: 30, y: 30 } });
  await expect(card).toBeHidden();
  await foe.click();
  await foe.click();
  await expect(card).toBeHidden();
  await page.mouse.move(700, 740);
  await foe.focus();
  await page.keyboard.press('Enter');
  await expect(usage).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(foe).toBeFocused();
});

test('同一格的敵人：卡片一次列出觀察過的，沒觀察過的不列，也不蓋住敵人', async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await enterLevel(page, 'test-10', ['近視眼鏡', '騎士鎧甲']) // 穿厚一點，才撐得到觀察完四隻;
  const card = page.locator('#foe-card');
  for (const count of [2, 4]) {
    await typeCode(page, `Foe = type(hero.findNearest())\nfor n in range(1, ${count + 1}):\n    while not hero.canCast("inspect"):\n        hero.waitMoment(0.5)\n    hero.castSkill("inspect", Foe("slime-" + str(n)))\nhero.waitMoment(1)\n`);
    await page.click('#run');
    await expect(page.locator('#seek')).toBeEnabled();
    await page.locator('#seek').evaluate((el: HTMLInputElement) => { el.value = String(Number(el.max) - 1); el.dispatchEvent(new Event('input')); });
    await expect(page.locator('.foe:visible')).toHaveCount(count);
    const box = (await page.locator('.foe:visible').last().boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(card.locator('th')).toHaveText(['史萊姆 1', '史萊姆 2', '史萊姆 3', '史萊姆 4'].slice(0, count));
    for (const width of [1366, 1920]) {
      await page.setViewportSize({ width, height: width === 1366 ? 768 : 1080 });
      const at = (await page.locator('.foe:visible').last().boundingBox())!;
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await page.waitForTimeout(150);
      await page.screenshot({ path: info.outputPath(`crowd-${count}-${width}.png`) });
      const problems = await card.evaluate((el) => {
        const [c, s] = [el.getBoundingClientRect(), el.parentElement!.getBoundingClientRect()];
        const covered = [...document.querySelectorAll<HTMLElement>('.foe')].filter((f) => !f.hidden).map((f) => f.getBoundingClientRect())
          .filter((f) => f.left < c.right - 1 && f.right > c.left + 1 && f.top < c.bottom - 1 && f.bottom > c.top + 1).length;
        return { covered, outside: c.left < s.left || c.right > s.right || c.top < s.top || c.bottom > s.bottom, cut: el.scrollWidth > el.clientWidth };
      });
      expect(problems, `${count} 個敵人，${width} 寬`).toEqual({ covered: 0, outside: false, cut: false });
      await page.mouse.move(5, 5);
    }
    await page.setViewportSize({ width: 1366, height: 768 });
  }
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
  await expect(page.locator('#health-value')).toHaveText('90');

  await page.click('#back');
  await page.selectOption('#level', 'test-10');
  await swapTo(page, 'mage');
  await page.click('#depart');
  await run('hero.waitMoment(2)\nhero.castSkill("fireball", hero.x + 1, hero.y)\nprint([e for e in [hero.findNearest().health]])');
  await seek(61, 'fire');
});

test('角色資料的寫法：點一下放進程式、可復原，播放中按鈕不重建也不改程式', async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await enterLevel(page, 'test-06');
  const code = () => page.locator('.cm-line').allTextContents();
  const usage = (text: string) => page.locator('#stats').getByRole('button', { name: `把 ${text} 放進程式` });
  await typeCode(page, 'print()');
  await page.keyboard.press('ArrowLeft');
  await page.click('#to-hero');
  await expect(page.locator('#stats button'), '沒戴戒指，鑰匙不標寫法；兩種藥水各有寫法').toHaveCount(8);
  await expect(page.locator('#stats')).toContainText('鑰匙3');
  await expect(page.locator('#usage')).toHaveCount(0);
  await usage('hero.health').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#page-code')).toBeVisible();
  await expect(page.locator('.cm-content')).toBeFocused();
  expect(await code()).toEqual(['print(hero.health)']);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await code()).toEqual(['print()']);

  // 自動完成也列得出數值，而且不加括號
  await typeCode(page, '');
  await page.keyboard.type('hero.de');
  await expect(page.locator('.cm-tooltip-autocomplete li[aria-selected]')).toContainText('數值：勇者的防禦');
  await page.waitForTimeout(120);
  await page.keyboard.press('Enter');
  expect(await code()).toEqual(['hero.defense']);

  const walk = ['hero.moveRight(3)', 'hero.moveLeft(3)', 'hero.moveRight(3)', 'hero.moveLeft(3)', ''];
  await typeCode(page, walk.join('\n'));
  await page.click('#run');
  await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
  await page.click('#to-hero');
  await expect(page.locator('#usage-note')).toContainText('先按「停止」');
  const [button, place] = [await usage('hero.x').elementHandle(), page.locator('[data-value=位置]')];
  await usage('hero.x').focus();
  const before = await place.innerText();
  await expect(place).not.toHaveText(before);
  await expect(usage('hero.x')).toBeFocused();
  expect(await button!.evaluate((el) => el.isConnected)).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.locator('#page-hero')).toBeVisible();
  await page.click('#stop-here');
  await expect(page.locator('#usage-note')).toContainText('點一下寫法');
  await button!.click();
  expect(await code()).toEqual([...walk.slice(0, 4), 'hero.x']);

  // 數值最多的情況：弓箭手拿弓和箭、戴護手，兩種螢幕大小都不能切掉文字
  await page.click('#back');
  await page.selectOption('#level', 'test-06');
  await swapTo(page, 'archer');
  for (const item of ['短弓', '木箭', '皮護手', '生命墜飾']) await wear(page, item);
  await page.locator('[data-slot=accessory2]').click();
  await wear(page, '力量戒指');
  await page.click('#depart');
  await page.click('#to-hero');
  await expect(page.locator('#stats button')).toHaveCount(9);
  for (const [width, height] of [[1366, 768], [1920, 1080]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(100);
    await page.screenshot({ path: info.outputPath(`usage-${width}.png`) });
    const cut = await page.locator('#stats button, #stats > div').evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0).map((el) => el.textContent));
    expect(cut, `${width} 寬時被切掉的文字`).toEqual([]);
  }
});

test('正式素材：寶箱、帶刺石牆與四件裝備都載入得到，打開的寶箱看得出來', async ({ page }, info) => {
  const failed: string[] = [];
  const loaded: string[] = [];
  page.on('response', (r) => { (r.status() >= 400 ? failed : loaded).push(r.url()); });
  await page.setViewportSize({ width: 1366, height: 768 });
  await enterLevel(page, 'test-09');
  const shot = (name: string) => page.locator('#stage').screenshot({ path: info.outputPath(`${name}.png`) });
  /** 箱蓋附近一小塊的平均亮度：打開後露出深色的內側 */
  const light = (x: number, y: number) => page.locator('#stage').evaluate((el: HTMLCanvasElement, [cx, cy]) => {
    const { data } = el.getContext('2d')!.getImageData(cx! * 128 + 40, cy! * 128 + 8, 48, 24);
    return data.reduce((sum, value, i) => (i % 4 === 3 ? sum : sum + value), 0) / (48 * 24 * 3);
  }, [x, y]);
  await expect.poll(() => light(4, 4)).toBeGreaterThan(50);
  const before = await light(4, 4);
  await shot('chest-closed');
  await typeCode(page, 'hero.moveRight(3)\nhero.openChest(hero.findItem())\nhero.waitMoment(2)');
  await page.click('#run');
  await expect(page.locator('#seek')).toBeEnabled({ timeout: 40_000 });
  await page.locator('#seek').evaluate((el: HTMLInputElement) => { el.value = el.max; el.dispatchEvent(new Event('input')); });
  await page.waitForTimeout(100);
  await shot('chest-opened');
  expect(await light(4, 4), '看得到打開的箱蓋').toBeLessThan(before * 0.7);

  await page.click('#back');
  await page.selectOption('#level', 'test-11');
  await page.click('#depart');
  await shot('spikes');
  await page.screenshot({ path: info.outputPath('spikes-page.png') });

  await page.click('#back');
  await page.selectOption('#level', 'test-09');
  for (const [job, tab, item] of [['archer', '頭部', '平頂帽'], ['archer', '頭部', '羽毛帽'], ['archer', '身體', '羽毛服'], ['archer', '鞋子', '彈力鞋']] as const) {
    await swapTo(page, job);
    await page.locator('#bag-tabs').getByRole('button', { name: tab }).click();
    await lookAtItem(page, item);
    await page.screenshot({ path: info.outputPath(`detail-${item}.png`) });
    await page.locator('#item-detail button').click();
  }
  await page.locator('#bag-tabs').getByRole('button').first().click();
  await page.screenshot({ path: info.outputPath('worn.png') });
  await page.click('#depart');
  await page.screenshot({ path: info.outputPath('skills.png') });
  for (const name of ['chest_01', 'chest_02', 'chest_03', 'chest_04', 'spiked_wall_01', 'spiked_wall_02', 'spiked_wall_03', 'spiked_wall_04', 'icon_head_flat', 'icon_head_feather', 'icon_body_feather', 'icon_shoes_spring']) {
    expect(loaded.some((url) => url.includes(name)), name).toBe(true);
  }
  expect(failed).toEqual([]);
});

test('執行與停止：播放中可停在目前畫面，不算過關；換速度回到最初，設定保留', async ({ page }) => {
  await withSave(page);
  await enterLevel(page, 'v1-01');
  await page.keyboard.press('Escape');
  const [run, stop, speed, seek] = ['#run', '#stop', '#speed', '#seek'].map((id) => page.locator(id)) as [Locator, Locator, Locator, Locator];
  await expect(page.locator('#pause, #replay')).toHaveCount(0);
  await expect(speed).toHaveText('1 倍速');
  await typeCode(page, 'hero.moveRight(2)');
  await run.focus();
  await page.keyboard.press('Enter');
  await expect(seek).toBeEnabled({ timeout: 30_000 });
  await expect(stop).toBeVisible();
  await expect(stop, '鍵盤焦點跟著換').toBeFocused();
  await expect(run).toBeHidden();
  await stop.click();
  await expect(run).toBeVisible();
  const at = await seek.inputValue();
  await page.waitForTimeout(500);
  expect(await seek.inputValue(), '停在目前畫面').toBe(at);
  await expect(page.locator('#message')).toHaveText('');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!).cleared)).toEqual([]);
  // 拉到最後也只是查看
  await seek.evaluate((el: HTMLInputElement) => { el.value = el.max; el.dispatchEvent(new Event('input')); });
  await page.waitForTimeout(300);
  await expect(page.locator('#reward-screen')).toBeHidden();

  await run.click();
  await expect(seek).toBeEnabled({ timeout: 30_000 });
  await speed.click();
  await expect(speed).toHaveText('2 倍速');
  await expect(run).toBeVisible();
  await expect(seek).toHaveValue('0');
  for (const label of ['4 倍速', '逐格', '0.5 倍速', '1 倍速', '2 倍速', '4 倍速']) { await speed.click(); await expect(speed).toHaveText(label); }
  await run.click();
  await closeReward(page);
  await expect(page.locator('#message')).toContainText('完成目標！');
  await expect(run).toBeVisible();
  await page.reload();
  await expect(page.locator('#speed')).toHaveText('4 倍速');
});

test('逐格：一次一個動作並標示那一行，改了程式就從頭執行，最後照常過關', async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await withSave(page);
  await page.addInitScript(() => localStorage.setItem('python-adventure-speed', 'step'));
  await enterLevel(page, 'v1-02');
  await page.keyboard.press('Escape');
  const [run, seek] = [page.locator('#run'), page.locator('#seek')];
  const step = async () => {
    await run.click();
    await expect(seek).toBeEnabled({ timeout: 30_000 });
    await expect(run).toBeVisible({ timeout: 10_000 });
    return Number(await seek.inputValue());
  };
  await expect(page.locator('#speed-hint')).toHaveText('按一次走一步');
  await typeCode(page, 'hero.moveRight()\nhero.waitMoment(0.5)\nhero.moveLeft()');
  expect(await step()).toBe(10);
  await expect(page.locator('.running-line')).toContainText('moveRight');
  expect(await step()).toBe(20);
  await page.screenshot({ path: info.outputPath('step.png') });
  await typeCode(page, 'hero.moveRight(2)');
  expect(await step(), '改了程式，從頭開始').toBe(10);
  expect(await step()).toBe(20);
  await expect(page.locator('#message')).toContainText('還沒有完成目標');
  expect(await step(), '播完後再按就重新開始').toBe(10);
});
