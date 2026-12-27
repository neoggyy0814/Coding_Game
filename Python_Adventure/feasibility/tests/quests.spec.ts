import { expect, test, type Page } from '@playwright/test';
import { openGame, typeCode, withSave, pressEnter, pressEscape } from './helpers.ts';

const TO_CASTLE = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a'];
const SAVE = {
  cleared: TO_CASTLE, seen: TO_CASTLE, owned: ['sword_wood', 'amulet_adventurer', 'glasses_near', 'gloves_timer', 'shoes_normal'],
  worn: { body: 'body_cloth', main: 'sword_wood', accessory1: 'amulet_adventurer', shoes: 'shoes_normal' }, gold: 100, events: ['village-arrived', 'village-elder', 'castle-king', 'tower-story'],
};
const done = (...levels: string[]) => levels.flatMap((id) => [`quest-${id}`, `quest-${id}-won`, `quest-${id}-paid`]);
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!));
const hall = (page: Page) => page.locator('#castle-screen');
const talk = (page: Page) => page.locator('#dialogue');
async function toKing(page: Page): Promise<void> {
  if (await page.locator('#map-screen').isVisible()) {
    const castle = page.locator('.map-node.castle');
    await page.locator('#map-clip').focus();
    for (let n = 0; n < 30 && !await castle.isVisible(); n++) await page.keyboard.press(n < 12 ? 'ArrowUp' : 'ArrowDown');
    await castle.click();
  }
  await expect(hall(page)).toBeVisible({ timeout: 20_000 });
  await hall(page).locator('[data-place=king]').click();
}

const onMap = (page: Page, name: string) => page.locator('.map-node.quest', { hasText: name });
/** 鏡頭移到城堡，看得到四個請託 */
async function lookAtCastle(page: Page): Promise<void> {
  // 從後面往前，停在四個都看得到的地方
  const all = page.locator('.map-node.quest').filter({ visible: true });
  await page.locator('#map-clip').focus();
  for (let n = 0; n < 12; n++) await page.keyboard.press('ArrowDown');
  for (let n = 0; n < 30 && await all.count() < 4; n++) {
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(80); // 等地圖畫好再數
  }
}
const PROGRAMS = {
  b: 'hero.moveUp(2)\nenemy = hero.findNearest()\nhero.castSkill("inspect", enemy)\nwhile enemy.health > 0:\n    hero.attackEnemy(enemy)\nhero.moveRight(3)\nhero.moveDown(3)\nhero.moveRight()\nenemy = hero.findNearest()\nwhile enemy.health > 0:\n    hero.attackEnemy(enemy)\nhero.moveRight(2)\nhero.moveUp(1)',
  c: 'while True:\n    enemy = hero.findNearest()\n    hero.attackEnemy(enemy)\n    hero.moveLeft()\n    hero.attackEnemy(enemy)',
};

test('國王的請託在地圖上：任意順序，先從 13C 進去；兩關一起領謝禮，重玩不再給', async ({ page }, info) => {
  test.setTimeout(240_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await page.setViewportSize({ width: 1440, height: 756 });
  await withSave(page, SAVE);
  await openGame(page);
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  const reward = page.locator('#reward-screen');
  await lookAtCastle(page);
  await expect(page.locator('.map-node.quest').filter({ visible: true })).toHaveCount(4);
  await page.waitForTimeout(400);
  await shot('map');
  // 往回看時也看得到、不重疊
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  await shot('map-back');
  const boxes = await page.locator('.map-node.quest').evaluateAll((all) => all.flatMap((el) => [el, el.querySelector('.name')!].map((part) => { const { left, right, top, bottom } = part.getBoundingClientRect(); return { id: el.textContent, left, right, top, bottom }; })));
  for (const a of boxes) for (const b of boxes) if (a.id !== b.id) expect(a.left < b.right && b.left < a.right && a.top < b.bottom - 6 && b.top < a.bottom - 6, `${a.id} 和 ${b.id} 重疊`).toBe(false);
  await page.keyboard.press('ArrowUp');

  // 13C 是最先進去的：先聽國王說，寶箱那句也在這裡
  await onMap(page, '13C').click();
  await expect(talk(page)).toContainText('大哥布林堵在門口', { timeout: 20_000 });
  await expect(talk(page).getByRole('button')).toHaveText(['下一步', '對話紀錄']);
  await expect(talk(page).locator('strong')).toHaveText('國王');
  await page.waitForTimeout(400);
  await shot('ask');
  await pressEnter(page);
  await pressEnter(page);
  await expect(talk(page)).toContainText('鎖住的寶箱，你打得開就給你吧。鑰匙在商店買得到。');
  await pressEnter(page);
  await expect(page.locator('#level-screen')).toBeVisible();
  await expect(page.locator('#level-name')).toContainText('門口的大哥布林');
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, PROGRAMS.c);
  await page.click('#run');
  await expect(reward).toBeVisible({ timeout: 90_000 });
  await expect(reward).toContainText('國王準備了謝禮，有空回城堡領。');
  await page.waitForTimeout(4500);
  await shot('13c-clear');
  expect((await saved(page)).gold).toBe(100);
  await pressEscape(page);
  await page.click('#back');
  await expect(page.locator('#map-name')).toHaveText('13C 門口的大哥布林');
  await expect(onMap(page, '13C')).toHaveClass(/done/);
  await expect(page.locator('.map-node.castle')).toHaveClass(/has-gift/);
  await page.waitForTimeout(400);
  await shot('map-gift');

  // 沒領謝禮也能接著玩 13B；寶箱那句不再說
  await onMap(page, '13B').click();
  await expect(talk(page)).toContainText('點心全被哥布林搶進廚房', { timeout: 20_000 });
  await pressEnter(page);
  await expect(talk(page)).toContainText('結果是洗碗間');
  await pressEnter(page);
  await expect(page.locator('#level-name')).toContainText('廚房的守衛');
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  // 演過的不重演
  await page.click('#back');
  await onMap(page, '13B').click();
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await expect(talk(page)).toBeHidden();
  await typeCode(page, PROGRAMS.b);
  await page.click('#run');
  await expect(reward).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(4500);
  await reward.getByRole('button', { name: '回到城堡' }).click();
  // 重新整理後還是等著領
  await page.reload();
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.locator('.map-node.castle').click();
  await expect(hall(page).locator('.goal')).toHaveText('國王準備了謝禮，去找國王領吧！', { timeout: 20_000 });
  await expect(hall(page).locator('[data-place=king]')).toHaveClass(/next/);
  await page.waitForTimeout(500);
  await shot('castle-gift');
  await hall(page).locator('[data-place=king]').click();
  await expect(talk(page)).toContainText('這是說好的謝禮', { timeout: 20_000 });
  await pressEnter(page);
  await expect(talk(page)).toContainText('一次辦好這麼多件');
  await pressEnter(page);
  await expect(reward).toContainText('國王的謝禮', { timeout: 20_000 });
  expect((await saved(page)).gold).toBe(200);
  await page.waitForTimeout(4500);
  await shot('paid');
  await reward.getByRole('button', { name: '知道了' }).click();
  const board = page.locator('#quest-board');
  await expect(board).toBeVisible({ timeout: 20_000 });
  await expect(board).toContainText('不急不急。我只是剛好在嘆氣。');
  await expect(board.locator('li')).toHaveText([/第十三關 B　廚房的守衛已完成再玩一次/, /第十三關 C.*已完成再玩一次/, /第十三關 D.*可以挑戰出發/, /第十三關 E.*可以挑戰出發/]);
  await page.waitForTimeout(400);
  await shot('board');
  await pressEscape(page);
  await expect(hall(page).locator('.goal')).toHaveText('去北邊的魔法塔看看吧！國王的請託，有空再做。');
  await expect(hall(page).locator('[data-place=king]')).not.toHaveClass(/next/);
  await shot('castle-open');
  // 完成過的可以再玩，不再給獎勵
  await hall(page).locator('[data-place=king]').click();
  await board.locator('[data-level=v1-13b]').click({ timeout: 20_000 });
  await expect(page.locator('#level-screen')).toBeVisible();
  await page.click('#run');
  await expect(reward).toContainText('已經領過謝禮了', { timeout: 60_000 });
  expect((await saved(page)).gold).toBe(200);
  expect(problems).toEqual([]);
});

test('國王的請託：還沒見過國王時，地圖上看不到', async ({ page }) => {
  await withSave(page, { ...SAVE, events: SAVE.events.filter((e) => e !== 'castle-king') });
  await openGame(page);
  await lookAtCastle(page);
  await expect(page.locator('.map-node.castle')).toBeVisible();
  await expect(page.locator('.map-node.quest').filter({ visible: true })).toHaveCount(0);
});

test('四個都完成（最後做的是 13B）：國王道謝，用紅色寶箱送出生命墜飾，只送一次；附的藥水寫得出來', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await withSave(page, { ...SAVE, events: [...SAVE.events, ...done('v1-13c', 'v1-13d', 'v1-13e'), 'quest-v1-13b', 'quest-v1-13b-won'] });
  await openGame(page);
  await toKing(page);
  const reward = page.locator('#reward-screen');
  await expect(talk(page)).toContainText('這是說好的謝禮', { timeout: 20_000 });
  await pressEnter(page);
  await expect(reward).toContainText('+50', { timeout: 20_000 });
  await page.waitForTimeout(4500);
  await reward.getByRole('button', { name: '知道了' }).click();
  await expect(talk(page)).toContainText('蛋糕找回來了！');
  await pressEnter(page);
  await pressEnter(page);
  await expect(reward).toContainText('生命墜飾');
  await page.waitForTimeout(4500);
  await page.screenshot({ path: info.outputPath('pendant.png') });
  await reward.getByRole('button', { name: '知道了' }).click();
  const save = await saved(page);
  expect([save.gold, save.owned.includes('amulet_health'), Object.values(save.members.hero.worn).includes('amulet_health')]).toEqual([150, true, true]);
  await hall(page).locator('[data-place=king]').click();
  const board = page.locator('#quest-board');
  await expect(board.locator('li.paid')).toHaveCount(4, { timeout: 20_000 });
  await board.locator('[data-level=v1-13d]').click();
  await expect(page.locator('#level-screen')).toBeVisible();
  await expect(page.locator('#stats [data-value=生命藥水]')).toHaveText('2');
  await page.waitForTimeout(700);
  await page.screenshot({ path: info.outputPath('13d.png') });
  await page.click('#to-map, #back');
  await expect(page.locator('#map-name')).toHaveText('13D 點心走道');
  await expect(page.locator('.map-node.castle'), '站在請託旁邊，仍看得到城堡').toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('beside.png') });
});

test('請託關卡的寶箱：四關都看得到，帶鑰匙打開得 500 金幣，第 13C 關 8 行內寫得下；重玩時已經打開', async ({ page }, info) => {
  test.setTimeout(240_000);
  await withSave(page, { ...SAVE, keys: 4, seen: [...TO_CASTLE, 'v1-13b', 'v1-13c', 'v1-13d', 'v1-13e'], events: [...SAVE.events, ...done('v1-13b', 'v1-13c', 'v1-13d', 'v1-13e'), 'quests-done'] });
  const board = page.locator('#quest-board');
  const reward = page.locator('#reward-screen');
  await openGame(page);
  const enter = async (level: string) => {
    if (await page.locator('#level-screen').isVisible()) await page.click('#back');
    if (await page.locator('#map-screen').isVisible() || !await hall(page).isVisible()) await toKing(page); else await hall(page).locator('[data-place=king]').click();
    // 請託都完成了：國王先閒聊，再拿出清單
    await expect(talk(page).or(board).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
    if (await talk(page).isVisible()) await talk(page).getByRole('button', { name: '離開' }).click();
    await board.locator(`[data-level=${level}]`).click({ timeout: 20_000 });
    await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: info.outputPath(`${level}.png`) });
  };
  for (const level of ['v1-13b', 'v1-13d', 'v1-13e']) await enter(level);
  await enter('v1-13c');
  await typeCode(page, 'chest = hero.findItem()\nhero.openChest(chest)\nwhile True:\n    enemy = hero.findNearest()\n    hero.attackEnemy(enemy)\n    hero.moveLeft()\n    hero.attackEnemy(enemy)');
  await page.click('#run');
  await expect(reward).toBeVisible({ timeout: 90_000 });
  await expect(reward.locator('.summary')).toContainText('其中 500 來自寶箱');
  await pressEscape(page);
  await pressEscape(page);
  const save = await saved(page);
  expect([save.gold, save.keys, save.opened]).toEqual([600, 3, ['v1-13c/chest1']]);
  await page.click('#reset');
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('again.png') });
});

test('第 13B 關：寶箱在地圖最左邊的壁龕，走到旁邊用找到的寶箱就能打開', async ({ page }, info) => {
  await withSave(page, { ...SAVE, keys: 1, seen: [...TO_CASTLE, 'v1-13b'], events: [...SAVE.events, 'quest-v1-13b'] });
  await openGame(page);
  await toKing(page);
  await page.locator('#quest-board [data-level=v1-13b]').click({ timeout: 20_000 });
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, 'hero.moveUp(2)\nchest = hero.findItem()\nprint(chest.x, chest.y)\nprint(hero.openChest(chest))\nhero.wait(3)');
  await page.click('#run');
  await expect(page.locator('#output')).toHaveText('0 1\nTrue', { timeout: 30_000 });
  await page.waitForTimeout(1200);
  await page.locator('#stage').screenshot({ path: info.outputPath('open.png') });
  await page.waitForTimeout(2500);
  await page.locator('#stage').screenshot({ path: info.outputPath('opened.png') });
});

test('13B 金幣寶箱與謝禮說明並列，再戰不重複入帳', async ({page},info)=>{
  test.setTimeout(150_000);
  await page.emulateMedia({reducedMotion:'reduce'});
  await withSave(page, {...SAVE,keys:1,seen:[...TO_CASTLE,'v1-13b'],events:[...SAVE.events,'quest-v1-13b']});
  await openGame(page);
  await toKing(page);
  await page.locator('#quest-board [data-level=v1-13b]').click({timeout:20000});
  const screen = page.locator('#reward-screen');
  for (const again of [false,true]) {
    await expect(page.locator('#run')).toBeEnabled({timeout:60000});
    await typeCode(page,again ? PROGRAMS.b : PROGRAMS.b.replace('enemy =', 'hero.openChest(hero.findItem())\nenemy ='));
    await page.click('#run');
    await expect(screen).toBeVisible({timeout:50000});
    await expect(screen).toContainText('國王準備了謝禮，有空回城堡領。');
    await expect(screen.locator('h3')).toHaveText(again?'寶箱所得已領過':'寶箱所得');
    expect((await saved(page)).gold).toBe(600);
    await expect(page.locator('#reward-screen .summary')).not.toBeEmpty({timeout:15000});
    await page.waitForTimeout(400);
    await page.screenshot({path:info.outputPath(again?'again.png':'first.png')});
    await pressEscape(page);
  }
});
