import { expect, test, type Page } from '@playwright/test';
import { answerTip, closeReward, openGame, skipTalk, typeCode, withSave, pressEnter, pressEscape } from './helpers.ts';

const TO_CASTLE = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a'];
const SAVE = {
  version: 12, perfect: [], gifts: [], talks: {}, cleared: TO_CASTLE, seen: TO_CASTLE, owned: ['sword_wood', 'amulet_adventurer', 'glasses_near', 'shoes_normal'],
  worn: { body: 'body_cloth', main: 'sword_wood', accessory1: 'amulet_adventurer' }, gold: 100, keys: 1, events: ['village-arrived', 'village-elder', 'castle-king'],
};
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!));
const talk = (page: Page) => page.locator('#dialogue');
const inHall = (page: Page, id: string) => page.locator(`#castle-screen [data-place=${id}]`).click();
async function goTo(page: Page, name: string): Promise<void> {
  const node = page.locator('.map-node', { hasText: name });
  await page.locator('#map-clip').focus();
  for (let n = 0; n < 30 && !await node.isVisible(); n++) await page.keyboard.press(n < 12 ? 'ArrowUp' : 'ArrowDown');
  await node.click();
}
const FIXED = 'while True:\n    enemy = hero.findNearest()\n    if hero.health < 40:\n        hero.usePotion("health")\n    elif enemy:\n        hero.attackEnemy(enemy)\n    else:\n        hero.moveRight()';

test('魔法塔：衛兵擋路，國王說完才讓路；修好程式過關，先婉拒，再到塔門口找魔法師加入', async ({ page }, info) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await page.setViewportSize({ width: 1440, height: 756 });
  await withSave(page, SAVE);
  await openGame(page);
  await page.waitForTimeout(400);
  await shot('map-before');
  const guard = page.locator('.map-node.guard');
  await goTo(page, '寫錯的咒語');
  await expect(talk(page)).toContainText('站住！……啊，是你呀。國王還有話跟你說。');
  await shot('guard');
  await pressEnter(page);
  await pressEnter(page);
  await talk(page).getByRole('button', { name: '等一下' }).click();
  await expect(talk(page)).toBeHidden();
  await expect(page.locator('#map-screen')).toBeVisible();
  await guard.click();
  await expect(talk(page)).toContainText('國王在城堡等你喔……嗯？我沒有睡！');
  await talk(page).getByRole('button', { name: '去城堡' }).click();
  await expect(page.locator('#castle-screen .goal')).toHaveText('國王有話跟你說。', { timeout: 20_000 });
  await inHall(page, 'king');
  await expect(talk(page)).toContainText('三年前的哥布林只到我膝蓋', { timeout: 20_000 });
  for (const words of ['三年前發生了什麼事？', '北邊的魔法塔亮了一整晚', '那個應該是蛋糕的關係', '你可以去塔那邊看看嗎？', '反正我的廚房被占了', '聽起來很有事', '真的沒事！']) {
    await pressEnter(page);
    await expect(talk(page)).toContainText(words);
  }
  await pressEnter(page);
  const board = page.locator('#quest-board');
  await expect(board).toContainText('不急不急。我只是剛好在嘆氣。');
  await pressEscape(page);
  await expect(page.locator('#castle-screen .goal')).toHaveText('去北邊的魔法塔看看吧！國王的請託，有空再做。');
  await inHall(page, 'king');
  await expect(board).toContainText('你忙你的。我聞聞蛋糕的盤子就好。', { timeout: 20_000 });
  await pressEscape(page);
  await inHall(page, 'gate');
  await expect(page.locator('#map-screen')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  await shot('map-tower');
  await goTo(page, '寫錯的咒語');
  await expect(talk(page)).toContainText('國王說你可以過去了。前面路很暗，小心腳邊！');
  await pressEnter(page);
  await page.waitForTimeout(700);
  await shot('guard-aside');
  await answerTip(page);
  await expect(talk(page)).toContainText('這個咒語怪怪的', { timeout: 20_000 });
  await pressEscape(page);
  await expect(page.locator('.cm-content')).toContainText('hero.usePotion("health")');
  await page.waitForTimeout(600);
  await shot('13a');
  await expect(page.locator('.chest-tip')).toHaveCount(1);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, `chest = hero.findItem()\nhero.openChest(chest)\n${FIXED}`);
  await page.click('#run');
  await expect(talk(page)).toContainText('門打開了，走出一位戴著尖帽子的人。', { timeout: 60_000 });
  await skipTalk(page);
  await expect(talk(page)).toContainText('結果它連我也不讓進');
  await page.waitForTimeout(300);
  await shot('mage-ask');
  await expect(page.locator('.chest-tip')).toHaveCount(0);
  if(process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/塔門開箱後魔法師空手.png'});
  await talk(page).getByRole('button', { name: '我先準備一下' }).click();
  await expect(talk(page)).toContainText('我連自己的塔都進不去');
  await pressEnter(page);
  await closeReward(page);
  expect(await saved(page)).toMatchObject({ gold: 650, keys: 0 });
  expect((await saved(page)).members.mage).toBeUndefined();

  // 重新整理後還在門口等
  await page.reload();
  await openGame(page);
  await page.waitForTimeout(500);
  await shot('mage-door');
  await goTo(page, '魔法師');
  await expect(talk(page)).toContainText('準備好了嗎？我還在門口', { timeout: 20_000 });
  await talk(page).getByRole('button', { name: '一起上去' }).click();
  await expect(talk(page)).toContainText('那就一起上去吧！');
  await pressEnter(page);
  await pressEnter(page);
  const gift = page.locator('#map-gift');
  await expect(gift).toContainText('魔法師加入了！');
  await page.waitForTimeout(500);
  await shot('mage-join');
  await pressEnter(page);
  await talk(page).getByRole('button', { name: '換上場' }).click();
  await expect(talk(page)).toContainText('魔法師上場了！從 14A 開始');
  await pressEscape(page);
  await expect(talk(page)).toBeHidden();
  await expect(page.locator('.map-node', { hasText: '魔法師' })).toBeHidden();
  await page.waitForTimeout(900);
  expect((await saved(page)).members.mage.worn).toEqual({ body: 'body_cloth', main: 'staff_wood', accessory1: 'amulet_adventurer' });
  await shot('mage-map');

  // 廚娘第一次先說那一句，不算次數
  await page.locator('#map-clip').focus();
  for (let n = 0; n < 2; n++) await page.keyboard.press('ArrowDown');
  await goTo(page, '城堡');
  await inHall(page, 'cook');
  await expect(talk(page).locator('p')).toHaveText('那孩子的咒語，跟我當年一樣少寫一行。', { timeout: 20_000 });
  await pressEscape(page);
  await expect(talk(page)).toBeHidden();
  expect((await saved(page)).talks.cook).toBeUndefined();
  await inHall(page, 'cook');
  await expect(talk(page).locator('p')).not.toHaveText('那孩子的咒語，跟我當年一樣少寫一行。', { timeout: 20_000 });
  expect((await saved(page)).talks.cook).toBe(1);
  expect(problems).toEqual([]);
});

test('魔法書：第一個 def 裡的技能省魔力，頭上顯示名稱；其他函式、迴圈外、超過 4 行都不省', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await withSave(page, {
    ...SAVE, cleared: [...TO_CASTLE, 'v1-13a'], seen: [...TO_CASTLE, 'v1-13a'], events: [...SAVE.events, 'tower-story'], owned: [...SAVE.owned, 'staff_wood', 'book_magic'], job: 'mage',
    members: { hero: { worn: SAVE.worn, codes: {}, cleared: [...TO_CASTLE, 'v1-13a'] }, mage: { worn: { body: 'body_cloth', main: 'staff_wood', off: 'book_magic' }, codes: {}, cleared: [] } },
  });
  await openGame(page);
  await page.click('#tools summary');
  await page.selectOption('#level', 'v1-13a');
  await page.waitForTimeout(500);
  await page.locator('#equip-screen [data-slot=off]').click();
  await expect(page.locator('#item-detail')).toContainText('def fireStep(enemy):');
  await page.screenshot({ path: info.outputPath('mage-worn.png') });
  await page.click('#depart');
  await answerTip(page);
  if (await talk(page).isVisible()) await pressEscape(page);
  await expect(page.locator('#level-screen')).toBeVisible();
  await page.click('#to-settings');
  await page.click('#tab-goal');
  await page.click('#replay-outro');
  await expect(talk(page)).toContainText('門打開了');
  await page.screenshot({ path: info.outputPath('solo.png') });
  await pressEscape(page);
  await page.click('#page-settings .to-code');
  await page.getByRole('button', { name: '技能' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('skills.png') });
  await expect(page.locator('#skill-list')).toContainText('自創魔法');
  await pressEscape(page);
  let times = 0;
  const used = async (code: string): Promise<string> => {
    const mark = `第 ${++times} 次剩`;
    await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
    await typeCode(page, `${code}\nprint("${mark}", hero.mana)`);
    await page.click('#run');
    await expect(page.locator('#output')).toContainText(mark, { timeout: 30_000 });
    return (await page.locator('#output').textContent())!.replace(mark, '剩').trim();
  };
  const book = 'def fireStep(enemy):\n    # 註解不算\n\n    hero.castSkill("fireball", enemy)\n    hero.lookAt("up")\n    hero.lookAt("down")\n';
  const find = 'enemy = hero.findNearest()\n';
  await typeCode(page, `${book}${find}fireStep(enemy)`);
  await page.click('#run');
  await page.waitForTimeout(700);
  await page.screenshot({ path: info.outputPath('spell-name.png') });
  expect(await used(`${book}${find}fireStep(enemy)`)).toBe('剩 77');
  expect(await used(`${book}${find}hero.castSkill("fireball", enemy)`)).toBe('剩 75');
  expect(await used(`${book}def other(enemy):\n    hero.castSkill("fireball", enemy)\n${find}other(enemy)`)).toBe('剩 75');
  expect(await used(`def long(enemy):\n    hero.castSkill("fireball", enemy)\n    hero.lookAt("up"); hero.lookAt("down")\n    if enemy:\n        hero.lookAt("up")\n${find}long(enemy)`)).toBe('剩 75');
  expect(await used(`def four(enemy):\n    hero.castSkill("fireball", enemy)\n    hero.lookAt("up"); hero.lookAt("down")\n    hero.lookAt("up")\n${find}four(enemy)`)).toBe('剩 77');
});

test('塔門前直接加入，減少動態效果及重看', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await withSave(page, { ...SAVE, events: [...SAVE.events, 'tower-story'] });
  await openGame(page);
  await page.click('#tools summary');
  await page.selectOption('#level', 'v1-13a');
  await page.click('#depart');
  await answerTip(page);
  await expect(talk(page)).toContainText('這個咒語怪怪的', { timeout: 20_000 });
  await pressEscape(page);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, `chest = hero.findItem()\nhero.openChest(chest)\n${FIXED}`);
  await page.click('#run');
  await expect(talk(page)).toContainText('門打開了，走出一位戴著尖帽子的人。', { timeout: 60_000 });
  await page.screenshot({ path: info.outputPath('stood.png') });
  await skipTalk(page);
  await talk(page).getByRole('button', { name: '一起上去' }).click();
  await expect(talk(page)).toContainText('那就一起上去吧！');
  await pressEnter(page);
  await expect(talk(page)).toContainText('戴在頭上');
  await pressEnter(page);
  await expect(page.locator('#level-gift')).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('gift.png') });
  await page.locator('#level-gift').getByRole('button', { name: '知道了' }).click();
  await closeReward(page);
  expect((await saved(page)).members.mage.worn.main).toBe('staff_wood');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.click('#to-settings');
  await page.click('#tab-goal');
  await page.click('#replay-outro');
  await page.mouse.click(300, 220);
  await expect(talk(page)).toContainText('門打開了');
  await page.screenshot({ path: info.outputPath('replay.png') });
  await pressEscape(page);
  await expect(talk(page)).toBeHidden();
  await page.waitForTimeout(250);
  await page.screenshot({ path: info.outputPath('gone.png') });
});
