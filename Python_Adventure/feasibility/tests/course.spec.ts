import { expect, test, type Page } from '@playwright/test';
import { closeReward, enterLevel, openGame, typeCode, withSave, skipTalk, pressEnter, pressEscape } from './helpers.ts';

const message = (page: Page) => page.locator('#message');
const lines = (page: Page) => page.locator('#line-count');
const run = async (page: Page, code: string) => { await typeCode(page, code); await page.click('#run'); };

test('從新存檔依序玩第 1～8 關：獎勵、撿到的金幣、對話、木劍、名字攻擊與開場演出', async ({ page }, info) => {
  test.setTimeout(400_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(r.url()); });
  await page.setViewportSize({ width: 1366, height: 768 });
  await openGame(page);
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.click('#map-depart');
  const reward = page.locator('#reward-screen');
  const solve = async (code: string, cards: string[], total: number) => {
    await run(page, code);
    await expect(reward).toBeVisible({ timeout: 60_000 });
    await pressEnter(page); // 跳過動畫
    await expect(reward.locator('.card strong')).toHaveText(cards);
    await expect(reward.locator('.sum b')).toHaveText(String(total));
    await page.waitForTimeout(400);
  };
  const next = async () => { await reward.getByRole('button', { name: '下一關' }).click(); await expect(page.locator('#level-screen')).toBeVisible(); await expect(reward).toBeHidden(); };
  await solve('hero.moveRight(2)', ['+20', '+20'], 40);
  await next();
  await solve('hero.moveRight(3)\nhero.moveLeft()\nhero.moveDown(2)\nhero.moveRight()\nhero.moveLeft()\nhero.moveUp(4)\nhero.moveRight()', ['+20', '+60'], 120);
  await next();
  await solve('hero.moveLeft(2)\nhero.moveDown(2)\nhero.moveRight(2)\nhero.moveDown()\nhero.moveUp()\nhero.moveRight(2)\nhero.moveUp(2)\nhero.moveRight()', ['+20', '+28'], 168);
  // 重玩同一關，過關獎勵和金幣都不再給
  await reward.getByRole('button', { name: '再看一次' }).click();
  await expect(message(page)).toHaveText('完成目標！', { timeout: 40_000 });
  await page.click('#run');
  await expect(reward).toBeVisible({ timeout: 40_000 });
  await pressEnter(page);
  await expect(reward.locator('.sum b')).toHaveText('168');
  await page.waitForTimeout(400);
  await next();

  const talk = page.locator('#dialogue');
  await expect(talk).toContainText('小偷！把錢還來！');
  await expect(page.locator('#level-screen')).toHaveJSProperty('inert', true);
  await page.screenshot({ path: info.outputPath('talk.png') });
  await pressEnter(page);
  await expect(talk).toContainText('糟了，快跑！');
  await pressEnter(page, 'Space');
  await expect(talk).toBeHidden();
  await page.click('#to-settings');
  await page.click('#replay-intro');
  await expect(talk).toBeVisible();
  await pressEscape(page);
  await expect(talk).toBeHidden();
  await page.click('#to-settings');
  // 7 個敘述：被追上，不發獎勵，程式留著
  const long = 'hero.moveRight(3)\nhero.moveRight(4)\nhero.moveDown()\nhero.moveDown()\nhero.moveLeft(2)\nhero.moveLeft(2)\nhero.moveLeft(2)';
  await run(page, long);
  await expect(message(page)).toHaveText('太慢了，被追上！試試一次走好幾步', { timeout: 40_000 });
  await expect(reward).toBeHidden();
  await expect(page.locator('.cm-line')).toHaveText(long.split('\n'));
  await page.screenshot({ path: info.outputPath('caught.png') });
  await solve('hero.moveRight(7)\nhero.moveDown(2)\nhero.moveLeft(6)', ['+20', '+34'], 222);
  await next();
  await solve('hero.moveDown(4)\nhero.moveRight(4)\nhero.moveLeft(4)\nhero.moveUp(4)\nhero.moveRight(2)\nhero.moveDown(2)\nhero.moveRight(2)\nhero.moveUp(2)\nhero.moveRight(3)\nhero.moveDown(2)\nhero.moveLeft()', ['+20', '木劍', '+34'], 276);
  await page.screenshot({ path: info.outputPath('sword.png') });
  // 主手空著，木劍直接裝備上；第 6 關開場說話時偷聽到名字
  await expect(reward.locator('.card').nth(1)).toContainText('已裝備');
  await next();
  await expect(talk.locator('strong')).toHaveText('Gobu');
  await expect(talk).toContainText('我 Gobu 才不會睡著');
  await page.screenshot({ path: info.outputPath('level-06-talk.png') });
  await pressEnter(page);
  await pressEnter(page);
  await run(page, 'hero.attackEnemy(Gobu)');
  await expect(message(page)).toContainText('名字要放在引號裡，請寫 "Gobu"。', { timeout: 20_000 });
  await run(page, 'hero.attackEnemy("gobu")');
  await expect(message(page)).toContainText('大小寫和空白要完全相同，請寫 "Gobu"。', { timeout: 20_000 });
  await run(page, 'hero.attackEnemy()');
  await expect(message(page)).toContainText('括號裡要放敵人的名字', { timeout: 20_000 });
  // 提示清單帶出含半形引號的名字，游標停在括號後面
  await typeCode(page, 'x');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('hero.a');
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('attackEnemy');
  await expect(page.locator('.cm-tooltip-autocomplete')).not.toContainText('findNearest');
  await page.waitForTimeout(150);
  await pressEnter(page);
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('"Gobu"');
  await page.waitForTimeout(150);
  await page.screenshot({ path: info.outputPath('level-06-names.png') });
  await pressEnter(page);
  await pressEnter(page);
  await page.keyboard.type('hero.attackEnemy(');
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('"Gobu"');
  await page.waitForTimeout(150);
  await pressEnter(page);
  await expect(page.locator('.cm-line')).toHaveText(['hero.attackEnemy("Gobu")', 'hero.attackEnemy("Gobu")']);
  await solve('hero.attackEnemy("Gobu")\nhero.attackEnemy("Gobu")\nhero.moveRight(4)', ['+20', '+20'], 316);
  await next();
  for (const line of ['Kiki，有人來嗎？', '沒有啦，Dodo！', '一個 Dodo，一個 Kiki。']) {
    await expect(talk).toContainText(line);
    await pressEnter(page);
  }
  await run(page, 'hero.attackEnemy("Kiki")');
  await expect(message(page)).toContainText('現在看不到', { timeout: 20_000 });
  await page.screenshot({ path: info.outputPath('level-07.png') });
  await solve('hero.attackEnemy("Dodo")\nhero.attackEnemy("Dodo")\nhero.moveRight(3)\nhero.moveDown(2)\nhero.attackEnemy("Kiki")\nhero.attackEnemy("Kiki")\nhero.moveLeft(3)', ['+20', '+20'], 356);

  await next();

  // 第 8 關：洞外三隻先說話，勇者走出來後被發現，再前後包圍
  for (const line of ['那個小偷跑去哪裡了？', '一定還在洞裡', '守在洞口']) {
    await expect(talk).toContainText(line);
    if (line.startsWith('那個')) await page.screenshot({ path: info.outputPath('level-08-1.png') });
    await pressEnter(page);
  }
  await page.waitForTimeout(550);
  await page.screenshot({ path: info.outputPath('level-08-2.png') });
  await pressEnter(page, 'Space'); // 演出途中按下一句沒有作用
  await page.waitForTimeout(900);
  await page.screenshot({ path: info.outputPath('level-08-3.png') });
  await expect(talk).toContainText('啊！小偷出來了！', { timeout: 5_000 });
  await pressEnter(page);
  await expect(talk).toContainText('我繞到後面');
  await pressEnter(page);
  await expect(talk).toContainText('小鬼，把錢還來！', { timeout: 5_000 });
  await expect(talk.locator('strong')).toHaveText('大哥布林 Bruno');
  await page.screenshot({ path: info.outputPath('level-08-4.png') });
  await pressEnter(page);
  await expect(talk).toContainText('最大隻的是 Bruno');
  await page.screenshot({ path: info.outputPath('level-08-5.png') });
  await pressEnter(page);
  await pressEnter(page);
  await expect(talk).toBeHidden();
  await page.screenshot({ path: info.outputPath('level-08-start.png') });
  await run(page, 'hero.attackEnemy("Taro")\n'.repeat(2) + 'hero.attackEnemy("Momo")\n'.repeat(2) + 'hero.attackEnemy("Bruno")\n'.repeat(8) + 'hero.moveUp()\nhero.moveRight(7)');
  await page.waitForTimeout(6000);
  await page.screenshot({ path: info.outputPath('level-08-fight.png') });
  // 過關後先說完話才出現獎勵
  for (const line of ['那傢伙怎麼知道我們的名字', '寫在衣服上啦', '誰都不准說名字', '以後要自己找敵人了']) {
    await expect(talk).toContainText(line, { timeout: 40_000 });
    await pressEnter(page);
  }
  await expect(reward).toBeVisible();
  await pressEnter(page);
  await expect(reward.locator('.sum b')).toHaveText('576');
  const kept = JSON.parse(await page.evaluate(() => localStorage.getItem('python-adventure-save-1.3')!)) as { gold: number; picked: string[] };
  expect([kept.gold, kept.picked.length], '存檔裡的金幣與撿過的 28 堆').toEqual([576, 28]);
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('level-08-won.png') });
  await expect(reward.getByRole('button', { name: '下一關' })).toBeHidden();
  // 過第 8 關後直接前往村莊，不經過地圖
  await reward.getByRole('button', { name: '前往村莊' }).click();
  await expect(page.locator('#village-screen')).toBeVisible();
  await expect(talk).toContainText('終於到村莊了');
  await pressEnter(page);
  await page.click('[data-place=elder]');
  await expect(talk).toContainText('你從哥布林的洞窟走出來的', { timeout: 20_000 });
  await skipTalk(page);
  await expect(page.locator('#village-screen .gift')).toContainText('得到冒險者墜飾');
  await pressEnter(page);
  await pressEnter(page);
  await page.click('[data-place=shop]');
  const shop = page.locator('#shop-screen');
  await expect(shop.locator('.gold')).toHaveText('576', { timeout: 20_000 });
  await shop.locator('.goods').getByRole('button', { name: /^木盾，/ }).click();
  await shop.getByRole('button', { name: '購買', exact: true }).click();
  await shop.getByRole('button', { name: '確定購買' }).click();
  await expect(shop.locator('.gold')).toHaveText('526');
  await page.click('#shop-back');
  await page.click('#village-back');
  await expect(page.locator('#map-name'), '地圖上站在村莊').toHaveText('村莊');
  await page.screenshot({ path: info.outputPath('map-village.png') });
  for (const name of ['08 洞口的埋伏', '07 轉角的兄弟', '06 路口的哨兵', '05 彎彎曲曲', '04 長長的路']) {
    await page.click('#map-return');
    await expect(page.locator('#map-name')).toHaveText(name);
    await expect(page.locator('#map-depart')).toBeEnabled({ timeout: 20_000 });
  }
  await page.click('#map-depart');
  await page.waitForTimeout(300);
  await expect(talk, '過關後重玩不再自動播放').toBeHidden();
  expect(problems).toEqual([]);
});

test('第 8 關：看完、演出途中按 Esc、重玩不播，起始位置與結果都相同；倒下時依打法提示', async ({ page }) => {
  test.setTimeout(240_000);
  await withSave(page, { cleared: ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07'], owned: ['sword_wood'], worn: { body: 'body_cloth', main: 'sword_wood' } });
  await enterLevel(page, 'v1-08');
  const talk = page.locator('#dialogue');
  const front = 'print(hero.x, hero.y)\n' + 'hero.attackEnemy("Momo")\n'.repeat(2) + 'hero.attackEnemy("Bruno")\n'.repeat(8) + 'hero.attackEnemy("Taro")\n'.repeat(2) + 'print(hero.health)';
  const result = async () => {
    await run(page, front);
    await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
    await expect(page.locator('#run')).toBeEnabled({ timeout: 30_000 });
    await page.locator('#seek').evaluate((el: HTMLInputElement) => { el.value = el.max; el.dispatchEvent(new Event('input')); });
    await expect(page.locator('#output')).toHaveText('3 2\n22', { timeout: 30_000 });
  };
  await pressEscape(page); // 一路按到結束
  await expect(talk).toBeHidden();
  await result();
  // 重看；勇者走出洞口的途中按 Esc 不會跳過
  await page.click('#to-settings');
  await page.click('#replay-intro');
  for (let n = 0; n < 3; n++) await pressEnter(page);
  await page.waitForTimeout(400);
  await expect(talk).toHaveClass(/acting/);
  await page.keyboard.press('Escape');
  await expect(talk).toBeVisible();
  await pressEscape(page);
  await expect(talk).toBeHidden();
  await page.click('#to-settings');
  await result();

  const lose = async (code: string, tip: string) => {
    await run(page, code);
    await expect(message(page)).toHaveText(tip, { timeout: 30_000 });
  };
  await lose('hero.attackEnemy("Bruno")\n'.repeat(8) + 'hero.attackEnemy("Taro")\nhero.attackEnemy("Taro")', '倒下了！先把小隻的清掉，圍攻的敵人就變少');
  await lose('for n in range(10):\n    hero.attackEnemy("Taro")\n    hero.attackEnemy("Momo")\n    hero.attackEnemy("Bruno")', '倒下了！每隻都打一下，敵人一直沒變少');
});

test('程式行數以敘述計算：分號分開算、多行算一個、分支與函式逐一算，畫面與判定一致', async ({ page }) => {
  await enterLevel(page, 'v1-04');
  await pressEscape(page);
  const cases: [string, number][] = [
    ['# 註解\n\nhero.moveRight(7)\nhero.moveDown(2)  # 後面的註解\nhero.moveLeft(6)', 3],
    ['hero.moveRight(7); hero.moveDown(2); hero.moveLeft(6)', 3],
    ['hero.moveRight(\n    7\n)', 1],
    ['def go():\n    hero.moveRight(7)\n    hero.moveDown(2)\n\ngo()', 4],
    ['if hero.x > 5:\n    pass\nelif hero.x > 3:\n    pass\nelse:\n    pass', 6],
    ['if hero.x > 5:\n    pass\nelse:\n    if hero.x > 3:\n        pass', 5],
    ['for n in range(2):\n    while hero.x < 3:\n        hero.moveRight()\n    else:\n        pass', 5],
    ['try:\n    pass\nexcept Exception:\n    pass\nfinally:\n    pass', 6],
    ['hero.moveRight(\n# 還沒寫完\nhero.moveDown(2)', 2], // 看不懂時，暫用非空白、非註解的行數
  ];
  for (const [code, count] of cases) {
    await typeCode(page, code);
    await expect(lines(page), code).toHaveText(`程式行數 ${count}/6`);
  }
  // 同一行用分號塞 7 個指令，一樣會被追上
  await run(page, 'hero.moveRight(3); hero.moveRight(4); hero.moveDown(); hero.moveDown(); hero.moveLeft(2); hero.moveLeft(2); hero.moveLeft(2)');
  await expect(lines(page)).toHaveText('程式行數 7/6');
  await expect(lines(page)).toHaveClass('over');
  await expect(message(page)).toHaveText('太慢了，被追上！試試一次走好幾步', { timeout: 40_000 });
  // 語法錯誤照原本的提示，不算被追上
  await run(page, 'hero.moveRight(3)\n'.repeat(7) + 'hero.moveDown(');
  await expect(message(page)).toContainText('括號', { timeout: 20_000 });
  // 自己寫的函式可以用
  await run(page, 'def go():\n    hero.moveRight(7)\n    hero.moveDown(2)\n    hero.moveLeft(6)\n\ngo()');
  await expect(lines(page)).toHaveText('程式行數 5/6');
  await closeReward(page);
  await expect(message(page)).toContainText('完成目標！');
});

test('停不下來的程式：都會停下並說明原因，之後可以立刻重新執行', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await enterLevel(page, 'v1-01');
  const cases: [string, string][] = [
    ['while True:\n    pass', '迴圈一直重複，卻沒有讓勇者做任何動作'],
    ['while True:\n    hero.moveLeft()', '時間到'],
    ['def go():\n    go()\n\ngo()', '函式一直呼叫自己，停不下來'],
    ['def go():\n    hero.moveLeft()\n    go()\n\ngo()', '時間到'],
  ];
  for (const [code, text] of cases) {
    await run(page, code);
    await expect(page.locator('#seek')).toBeEnabled({ timeout: 30_000 });
    await expect(page.locator('#run')).toBeEnabled({ timeout: 30_000 });
    console.log(JSON.stringify(code), '→', await page.locator('#seek').getAttribute('max'), await message(page).textContent());
    await expect(message(page), code).toContainText(text, { timeout: 70_000 });
    await run(page, 'print("可以繼續")');
    await expect(page.locator('#output'), code).toContainText('可以繼續', { timeout: 20_000 });
  }
  await run(page, 'hero.moveRight(2)');
  await closeReward(page);
  await expect(message(page)).toContainText('完成目標！');
  expect(errors).toEqual([]);
});
