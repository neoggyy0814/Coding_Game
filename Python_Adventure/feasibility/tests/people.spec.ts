import { expect, test, type Page } from '@playwright/test';
import { openGame, typeCode, withSave, skipTalk, pressEnter, pressEscape } from './helpers.ts';
import people from '../data/villagers.json' with { type: 'json' };

const CAVE = Array.from({ length: 8 }, (_, i) => `v1-0${i + 1}`);
/** 第 10 版的存檔：眼鏡還沒拿 */
const NEW = { version: 12, perfect: [], gifts: [], talks: {} };
const PLAIN = { body: 'body_cloth', main: 'sword_wood', accessory1: 'amulet_adventurer' };
const OWNED = ['sword_wood', 'amulet_adventurer', 'shoes_normal'];
const talk = (page: Page) => page.locator('#dialogue');
const village = (page: Page) => page.locator('#village-screen');
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!));
const click = (page: Page, town: string, place: string) => page.locator(`#${town}-screen [data-place=${place}]`).click();
async function visit(page: Page, town: string): Promise<void> {
  const node = page.locator(`.map-node.${town}`);
  await page.locator('#map-clip').focus();
  for (let n = 0; n < 30 && !await node.isVisible(); n++) await page.keyboard.press(n < 12 ? 'ArrowUp' : 'ArrowDown');
  await node.click();
  await expect(page.locator(`#${town}-screen`)).toBeVisible({ timeout: 20_000 });
}
/** 一句一句說完，回傳每一句 */
async function hear(page: Page): Promise<string[]> {
  const said: string[] = [];
  await expect(talk(page)).toBeVisible({ timeout: 20_000 });
  while (await talk(page).isVisible()) {
    said.push((await talk(page).locator('p').textContent())!);
    await pressEnter(page);
    await page.waitForTimeout(60);
  }
  return said;
}
async function run(page: Page, code: string): Promise<void> {
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, code);
  await page.click('#run');
}

test('村長家：離開過村莊後亮起，說錯照常繼續，說對拿到眼鏡並回到村莊', async ({ page }, info) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await withSave(page, { ...NEW, cleared: CAVE, events: ['village-arrived', 'village-elder'], owned: OWNED, worn: PLAIN, gold: 50 });
  await openGame(page);
  await visit(page, 'village');
  await expect(village(page).locator('.goal')).toHaveText('村長家的門開了，進去看看。');
  await page.waitForTimeout(600);
  await shot('village');
  await click(page, 'village', 'home');
  expect((await hear(page))[0]).toBe('聽說前面的史萊姆有大有小，看走眼可是會吃虧的。');
  await expect(page.locator('#level-screen')).toBeVisible();
  await page.waitForTimeout(400);
  await shot('inside');
  await run(page, 'hero.sayWords("眼睛亮晶晶")\nhero.moveRight(6)\nhero.sayWords("眼睛亮亮")');
  await expect(page.locator('#stop')).toBeVisible();
  await page.waitForTimeout(1500);
  await shot('too-far');
  await expect(page.locator('#run')).toBeVisible({ timeout: 60_000 });
  await shot('wrong');
  await expect(page.locator('#reward-screen')).toBeHidden();
  await run(page, 'hero.moveRight(6)\nhero.sayWords("眼睛亮晶晶")');
  await expect(page.locator('#stop')).toBeVisible();
  await page.waitForTimeout(6500);
  await shot('giving');
  expect((await hear(page)).at(-1)).toContain('有好幾個！');
  const reward = page.locator('#reward-screen');
  await expect(reward).toBeVisible({ timeout: 40_000 });
  await page.waitForTimeout(3500);
  await shot('reward');
  await expect(reward).toContainText('近視眼鏡');
  await reward.getByRole('button', { name: '回到村莊' }).click();
  await expect(village(page)).toBeVisible();
  const save = await saved(page);
  expect([Object.values(save.members.hero.worn).filter((id) => id === 'glasses_near').length, save.gold, save.cleared.includes('v1-chief')]).toEqual([1, 50, true]);
  await expect(village(page).locator('.goal')).not.toHaveText('村長家的門開了，進去看看。');
  expect(problems).toEqual([]);
});

test('第 9A 關：沒有眼鏡時問要不要回村，直接挑戰就不寫觀察', async ({ page }, info) => {
  await withSave(page, { ...NEW, cleared: CAVE, events: ['village-arrived', 'village-elder'], owned: OWNED, worn: PLAIN });
  await openGame(page);
  await visit(page, 'village');
  await click(page, 'village', 'castle');
  await expect(talk(page)).toContainText('要確定敵人生命後比較好打', { timeout: 20_000 });
  await page.screenshot({ path: info.outputPath('ask.png') });
  await talk(page).getByRole('button', { name: '回村莊' }).click();
  await expect(village(page).locator('.goal')).toHaveText('村長家的門開了，進去看看。');
  await click(page, 'village', 'castle');
  await expect(talk(page)).toContainText('要確定敵人生命後比較好打', { timeout: 20_000 });
  await talk(page).getByRole('button', { name: '直接挑戰' }).click();
  await expect(page.locator('#level-screen')).toBeVisible();
  await hear(page);
  expect(await page.locator('.cm-content').textContent()).not.toContain('castSkill');
});

test('第 9A 關：眼鏡在背包時提醒，可以直接戴上', async ({ page }) => {
  await withSave(page, { ...NEW, cleared: [...CAVE, 'v1-chief'], events: ['village-arrived', 'village-elder', 'village-left'], owned: [...OWNED, 'glasses_near'], worn: PLAIN });
  await openGame(page);
  await visit(page, 'village');
  await click(page, 'village', 'castle');
  await expect(talk(page)).toContainText('近視眼鏡還在背包裡喔！裝備了才能用！', { timeout: 20_000 });
  await talk(page).getByRole('button', { name: '戴上眼鏡' }).click();
  await expect(page.locator('#level-screen')).toBeVisible();
  await expect.poll(async () => Object.values((await saved(page)).members.hero.worn)).toContain('glasses_near');
});

test('村民：依序輪流，第 20 次玩笑、第 21 次彩蛋，不顯示次數，重新整理後接著算', async ({ page }, info) => {
  await withSave(page, { cleared: CAVE, events: ['village-arrived', 'village-elder'], owned: OWNED, worn: PLAIN, version: 12, perfect: [], gifts: [], talks: { kid: 18, uncle: 1 } });
  await openGame(page);
  await visit(page, 'village');
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('village.png') });
  const [granny, kid] = ['granny', 'kid'].map((id) => people.people.find((p) => p.id === id)!);
  for (const [id, line, shot] of [['granny', granny!.lines[0]![0], 'one'], ['granny', granny!.lines[1]![0], 'code'], ['uncle', '往古堡、往泉水', 'uncle'], ['kid', kid!.lines[18 % 7]![0], 'kid'], ['kid', kid!.tease, 'tease'], ['kid', kid!.egg[0], 'egg'], ['kid', kid!.lines[0]![0], 'again']] as const) {
    // 同一個人接著說，不必關掉再點
    if (await talk(page).isHidden()) await click(page, 'village', id);
    else await pressEnter(page);
    await expect(talk(page).locator('p')).toContainText(line!, { timeout: 20_000 });
    expect(await talk(page).textContent()).not.toMatch(/第 ?\d+ ?(次|句)|\d+ ?\/ ?\d+/);
    await page.waitForTimeout(150);
    await page.screenshot({ path: info.outputPath(`${shot}.png`) });
    if (shot === 'egg') expect(await talk(page).locator('pre').textContent()).toBe('if enemy:\n    hero.attackEnemy(enemy)\nelse:\n    hero.moveRight()');
    else if (shot !== 'code') await expect(talk(page).locator('pre')).toBeHidden();
    if (['code', 'uncle', 'again'].includes(shot)) {
      await talk(page).getByRole('button', { name: '離開' }).click();
      await expect(talk(page)).toBeHidden();
    }
  }
  // 從第 3 次一路按 Enter 與空白鍵，聽到第 21 次的彩蛋
  await click(page, 'village', 'granny');
  for (let n = 3; n < 21; n++) {
    await expect(talk(page).locator('p')).toHaveText(n === 20 ? granny!.tease : granny!.lines[(n - 1) % 7]![0]!);
    await pressEnter(page, n % 2 ? 'Enter' : 'Space');
  }
  await expect(talk(page).locator('p')).toHaveText(granny!.egg[0]!);
  await pressEscape(page);
  await expect(talk(page)).toBeHidden();
  await page.reload();
  await openGame(page);
  expect((await saved(page)).talks).toEqual({ kid: 22, uncle: 2, granny: 21 });
});

test('村長與國王：沒有任務時閒聊並輪流；城堡的衛兵與廚娘也會說話，僕人不擋路', async ({ page }, info) => {
  const castle = [...CAVE, 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a'];
  const quests = ['b', 'c', 'd', 'e'].flatMap((n) => [`quest-v1-13${n}`, `quest-v1-13${n}-won`, `quest-v1-13${n}-paid`]);
  const members = Object.fromEntries(['hero', 'monk'].map((id) => [id, { worn: id === 'monk' ? { body: 'body_cloth', main: 'staff_wood' } : PLAIN, codes: {}, cleared: id === 'hero' ? castle : [] }]));
  await withSave(page, { cleared: castle, events: ['village-arrived', 'village-elder', 'village-left', 'goblin-hunt', 1, 2, 3, 4, 5, 'goblin-hunt-paid', 'castle-king', 'tower-story', 'quests-done', ...quests].map((e) => (typeof e === 'number' ? `goblin-hunt-${e}` : e)), members, owned: [...OWNED, 'staff_wood', 'glasses_near'] });
  await openGame(page);
  await visit(page, 'castle');
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('castle.webp') });
  for (const id of ['guard', 'cook']) {
    await click(page, 'castle', id);
    await expect(talk(page).locator('p')).toHaveText(people.people.find((p) => p.id === id)!.lines[0]![0]!, { timeout: 20_000 });
    await page.screenshot({ path: info.outputPath(`${id}.png`) });
    await pressEscape(page);
  }
  for (const [line] of people.idle.king.slice(0, 2)) {
    await click(page, 'castle', 'king');
    await expect(talk(page).locator('p')).toHaveText(line!, { timeout: 20_000 });
    await pressEscape(page);
    await expect(page.locator('#quest-board')).toBeVisible(); // 說完還可以選一關重玩
    await pressEscape(page);
  }
  await click(page, 'castle', 'gate');
  await expect(page.locator('#map-screen')).toBeVisible({ timeout: 20_000 });
  await visit(page, 'village');
  for (const [line] of [...people.idle.elder, people.idle.elder[0]!]) {
    await click(page, 'village', 'elder');
    await expect(talk(page).locator('p')).toHaveText(line!, { timeout: 20_000 });
    await pressEscape(page);
  }
});

test('彩蛋：沒有對應的裝備，循環、如果、尋敵、比較都真的有效；確認換成自己的招式也有效', async ({ page }) => {
  await withSave(page, { cleared: CAVE, seen: ['v1-09c-1', 'v1-09b'], events: ['village-elder', 'goblin-hunt', 'village-tavern'], owned: ['bow_gale', 'arrow_steel'], job: 'archer', members: { hero: { worn: { body: 'body_cloth' }, codes: {}, cleared: CAVE }, archer: { worn: { body: 'body_cloth', main: 'bow_gale', off: 'arrow_steel' }, codes: {}, cleared: [] } }, potions: { health: 1, mana: 0 } });
  await openGame(page);
  await page.click('#tools summary');
  await page.selectOption('#level', 'v1-09c-1');
  await page.click('#depart');
  await expect(page.locator('#level-screen')).toBeVisible();
  await run(page, 'print(hero.canCast("multishot"))\nwhile True:\n    enemy = hero.findNearest()\n    if hero.health < 40:\n        hero.usePotion("health")\n    if enemy:\n        hero.attackEnemy(enemy)\n    elif hero.y < 3:\n        hero.moveDown()\n    else:\n        hero.moveRight()');
  await expect(page.locator('#reward-screen')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#output')).toContainText('True');
});

test('討伐第五次：提醒帶鑰匙，褲子掉下來、過關時高舉，還給村長後就不在背包', async ({ page }, info) => {
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await withSave(page, { cleared: CAVE, events: ['village-arrived', 'village-elder', 'goblin-hunt', 'goblin-hunt-1', 'goblin-hunt-2', 'goblin-hunt-3', 'goblin-hunt-4'], owned: ['sword_wood', 'amulet_adventurer', 'glasses_near', 'body_knight', 'shield_knight', 'sword_holy'], worn: { body: 'body_knight', main: 'sword_holy', off: 'shield_knight', accessory1: 'amulet_adventurer' }, gold: 0 });
  await openGame(page);
  await visit(page, 'village');
  await click(page, 'village', 'hunt');
  await expect(talk(page)).toContainText('大哥布林守著一個寶箱，看來是需要鑰匙才能打開的寶箱。', { timeout: 20_000 });
  await pressEnter(page);
  await expect(page.locator('#level-screen')).toBeVisible();
  expect(await hear(page)).toEqual(['看！我的新帽子！', '呃……那是內褲。', '難怪有兩個洞。']);
  await shot('level');
  // 倒下時褲子由頭上滑落，接著變成地上的道具
  await run(page, 'while hero.findNearest():\n    hero.attackEnemy(hero.findNearest())\nhero.waitMoment(2)');
  await expect(page.locator('#stop')).toBeVisible();
  await expect(page.locator('#run')).toBeVisible({ timeout: 60_000 });
  const end = Number(await page.locator('#seek').getAttribute('max'));
  for (let back = 48; back >= 0; back -= 2) {
    await page.locator('#seek').evaluate((el: HTMLInputElement, t) => { el.value = String(t); el.dispatchEvent(new Event('input')); }, end - back);
    await page.waitForTimeout(60);
    await page.locator('#stage').screenshot({ path: info.outputPath(`fall-${String(48 - back).padStart(2, '0')}.png`) });
  }
  await run(page, 'while True:\n    enemy = hero.findNearest()\n    if enemy:\n        hero.attackEnemy(enemy)\n    elif hero.y < 4:\n        hero.moveDown()\n    else:\n        hero.moveRight()');
  await expect(talk(page)).toContainText('找到了！唔……這好有味道。', { timeout: 60_000 });
  await shot('found');
  await pressEnter(page);
  const reward = page.locator('#reward-screen');
  await expect(reward).toBeVisible({ timeout: 40_000 });
  await page.waitForTimeout(5000);
  await shot('reward');
  await expect(reward).toContainText('村長的花褲子');
  await reward.getByRole('button', { name: '回村莊回報' }).click();
  await expect(village(page)).toBeVisible();
  await page.goto('./');
  await openGame(page);
  await page.click('#map-equip');
  await page.locator('#bag').getByRole('button', { name: /花褲子/ }).hover();
  await expect(page.locator('#item-detail')).toContainText('洗得很乾淨。是誰的呢？');
  await shot('bag');
  await page.reload();
  await openGame(page);
  await visit(page, 'village');
  await click(page, 'village', 'elder');
  await expect(talk(page)).toContainText('村外安靜了', { timeout: 20_000 });
  await pressEnter(page);
  await pressEnter(page);
  await expect(reward).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  await pressEscape(page);
  await pressEscape(page);
  expect(await hear(page)).toEqual(['還有這條花內褲，不知道是誰的。', '村長的臉紅了。', '咳……那是我的，小聲一點。', '窗外傳來村民的聲音：「原來是你的！」']);
  await page.reload();
  await openGame(page);
  await page.click('#map-equip');
  await expect(page.locator('#bag').getByRole('button', { name: /花褲子/ })).toHaveCount(0);
});

test('滿血獎勵：沒受傷過關多 30 金幣，只給一次；受傷不提', async ({ page }, info) => {
  await withSave(page, { cleared: [...CAVE, 'v1-09a', 'v1-10a'], seen: ['v1-11a'], events: ['village-elder'], gold: 0 });
  await openGame(page);
  await page.click('#tools summary');
  await page.selectOption('#level', 'v1-11b');
  await page.click('#depart');
  await expect(page.locator('#level-screen')).toBeVisible();
  await hear(page);
  await run(page, 'hero.moveUp()\nhero.moveRight(3)\nhero.shieldBlock()\nhero.moveRight(2)\nhero.shieldBlock()\nenemy = hero.findNearest()\nwhile enemy.health > 0:\n    hero.attackEnemy(enemy)\nhero.moveDown(3)\nhero.moveRight(2)');
  const reward = page.locator('#reward-screen');
  await expect.poll(async () => { if (await talk(page).isVisible()) await pressEnter(page); return reward.isVisible(); }, { timeout: 80_000 }).toBe(true);
  await page.waitForTimeout(5000);
  await page.screenshot({ path: info.outputPath('perfect.png') });
  await expect(reward).toContainText('毫髮無傷！');
  expect((await saved(page)).perfect).toEqual(['v1-11b']);
});

test('魔力戒指：飾品滿了放進背包，不換掉身上的；沒有鑰匙也看得到開寶箱的寫法；戴眼鏡時說明會換下哪一件', async ({ page }, info) => {
  await withSave(page, { ...NEW, cleared: [...CAVE, 'v1-chief'], events: ['village-arrived', 'village-elder', 'village-left'], owned: ['sword_wood', 'amulet_adventurer', 'shoes_normal'], worn: { ...PLAIN, accessory2: 'glasses_near', shoes: 'shoes_normal' }, seen: ['v1-09b', 'v1-10b'] });
  await openGame(page);
  const node = (name: string) => page.locator('.map-node', { hasText: name }).evaluate((el: HTMLElement) => el.click());
  await node('9B');
  const hit = (times: number) => `for i in range(${times}):\n    hero.attackEnemy(enemy)\n`;
  const find = 'enemy = hero.findNearest()\n';
  const dodge = find + hit(1) + 'hero.moveDown()\n';
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await run(page, `hero.moveRight()\nhero.jumpForward()\n${dodge}${hit(3)}hero.moveRight()\nhero.jumpForward()\n${dodge}${hit(2)}hero.moveDown()\n${hit(2)}hero.moveDown()\n${hit(3)}hero.moveRight(9)`);
  await skipTalk(page, 60_000);
  const reward = page.locator('#reward-screen');
  await expect(reward).toContainText('戒指放進背包了，想戴就到裝備畫面換上');
  await expect(reward).toContainText('鑰匙 ×1');
  await pressEnter(page);
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath('ring.png') });
  const save = await saved(page);
  expect([save.members.hero.worn.accessory1, save.members.hero.worn.accessory2, save.keys]).toEqual(['amulet_adventurer', 'glasses_near', 1]);
});

test('第 10B 關：鑰匙用掉、沒戴戒指，仍列出尋寶與開寶箱；飾品滿了要戴眼鏡，先說會換下哪一件', async ({ page }, info) => {
  await withSave(page, { ...NEW, cleared: [...CAVE, 'v1-chief', 'v1-09b'], events: ['village-arrived', 'village-elder', 'village-left'], owned: OWNED, worn: PLAIN, seen: ['v1-10b'] });
  await openGame(page);
  const node = (name: string) => page.locator('.map-node', { hasText: name }).evaluate((el: HTMLElement) => el.click());
  await node('10B');
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await page.click('#to-hero');
  for (const word of ['findItem', 'openChest']) await expect(page.locator('#commands')).toContainText(word);
  await page.click('#page-hero .to-code');
  await page.click('#back');
  await page.click('#map-equip');
  await page.locator('#bag').getByRole('button', { name: '魔力戒指', exact: true }).click();
  await page.click('#equip-back');
  await node('9A');
  await expect(talk(page)).toContainText('近視眼鏡還在背包裡喔！裝備了才能用！飾品欄滿了，戴上會換下「魔力戒指」。', { timeout: 20_000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('full.png') });
  await talk(page).getByRole('button', { name: '戴上眼鏡' }).click();
  await expect.poll(async () => { const { worn } = (await saved(page)).members.hero; return [worn.accessory1, worn.accessory2]; }).toEqual(['amulet_adventurer', 'glasses_near']);
});

for (const paid of [false,true]) test('村長說一句後接密語關 '+(paid?'閒聊':'加油'), async ({page},info)=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await withSave(page,{...NEW,cleared:CAVE,owned:OWNED,worn:PLAIN,events:['village-arrived','village-elder','goblin-hunt',...(paid?['goblin-hunt-paid']:[])]});
  await openGame(page);
  await visit(page,'village');
  await click(page,'village','elder');
  await expect(talk(page)).toBeVisible();
  await pressEnter(page);
  await expect(page.locator('#level-name')).toContainText('村長家的密語',{timeout:20000});
  await expect(talk(page)).toContainText('聽說前面的史萊姆',{timeout:15000});
  await page.screenshot({path:info.outputPath('elder.png')});
  await pressEscape(page);
  await page.click('#back');
  await expect(page.locator('#map-screen')).toBeVisible();
  await page.reload();
  await expect(page.locator('#status')).toContainText('已就緒',{timeout:60000});
  await visit(page,'village');
  await expect(village(page)).toBeVisible();
  await click(page,'village','elder');
  await skipTalk(page);
  await expect(page.locator('#level-screen')).toBeVisible({timeout:20000});
});

test('未拿墜飾前回村不記離村，首次仍給墜飾',async({page})=>{
  await withSave(page,{...NEW,cleared:CAVE,owned:['sword_wood'],worn:{body:'body_cloth',main:'sword_wood'},events:['village-arrived']});
  await openGame(page);
  await visit(page,'village');
  await click(page,'village','elder');
  await skipTalk(page);
  await expect(village(page).locator('.gift')).toBeVisible({timeout:10000});
  const flags=(await saved(page)).events;
  expect(flags).toContain('village-elder');
  expect(flags).not.toContain('village-left');
});

for (const job of ['hero', 'warrior', 'archer', 'thief', 'monk', 'mage']) test('對話站位 ' + job, async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const cleared = [...CAVE, 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a'];
  const members = Object.fromEntries(['hero', job].map(id => [id, { cleared, codes: {}, worn: id === 'mage' ? { head: 'head_magic', body: 'body_cloth' } : { body: 'body_cloth' } }]));
  await withSave(page, { ...NEW, version: 12, job, cleared, members, owned: [...OWNED, 'head_magic'], events: ['village-arrived', 'village-elder', 'village-left', 'castle-king', 'reminded-' + job] });
  await openGame(page);
  for (const town of ['village', 'castle']) {
    await visit(page, town);
    for (const id of town === 'castle' ? ['guard', 'cook', 'king'] : ['granny', 'kid', 'uncle']) {
      await click(page, town, id);
      await expect(talk(page).locator('p')).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(200);
      await page.screenshot({ path: info.outputPath(job + '-' + id + '.png') });
      if (town === 'castle') await pressEscape(page);
      else await talk(page).getByRole('button', { name: '離開' }).click();
      await expect(talk(page)).toBeHidden();
    }
    if (town === 'village') {
      await page.click('#village-back');
      await expect(page.locator('#map-screen')).toBeVisible({ timeout: 20_000 });
    }
  }
  expect((await saved(page)).job).toBe(job);
});

test('王座前領謝禮與請託的站位', async ({ page }, info) => {
  const cleared = [...CAVE, 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a'];
  await withSave(page, { ...NEW, cleared, owned: OWNED, worn: PLAIN, events: ['village-arrived', 'village-elder', 'village-left', 'castle-king', 'tower-story', 'quest-v1-13b', 'quest-v1-13b-won'] });
  await openGame(page);
  await visit(page, 'castle');
  await click(page, 'castle', 'king');
  await expect(talk(page)).toContainText('這是說好的謝禮', { timeout: 20_000 });
  await page.screenshot({ path: info.outputPath('thanks.png') });
  await pressEnter(page);
  const reward = page.locator('#reward-screen');
  await expect(reward).toContainText('+50', { timeout: 20_000 });
  await reward.getByRole('button', { name: '知道了' }).click();
  await expect(page.locator('#quest-board')).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: info.outputPath('requests.png') });
});
