/** 裝備寶箱：全新存檔從第 1 關玩到兩條路的最後一關，中途換職業；舊存檔補發；同伴穿得到共用裝備 */
import { expect, test, type Page } from '@playwright/test';
import { openGame, swapTo, typeCode, withSave, skipTalk, pressEnter, pressEscape } from './helpers.ts';

const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.2')!));
const talk = (page: Page) => page.locator('#dialogue');
const reward = (page: Page) => page.locator('#reward-screen');
const gearCards = (page: Page) => reward(page).locator('section', { hasText: '裝備寶箱' });
const FIRST = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08'];
const MET = ['village-arrived', 'village-elder'];

/** 簡寫轉成程式：R L U D 走幾步，N 打最近的敵人幾下，K 打到倒，J 往前跳，O 開寶箱 */
function py(script: string): string {
  const ways: Record<string, string> = { R: 'Right', L: 'Left', U: 'Up', D: 'Down' };
  return [...script.matchAll(/([A-Z])(\d*)/g)].map(([, code, count]) => {
    const times = Number(count || 1);
    if (code === 'N') return `enemy = hero.findNearest()\nfor i in range(${times}):\n    hero.attackEnemy(enemy)`;
    if (code === 'K') return 'enemy = hero.findNearest()\nwhile enemy.health > 0:\n    hero.attackEnemy(enemy)';
    if (code === 'J') return 'hero.jumpForward()';
    if (code === 'O') return 'hero.openChest(hero.findItem())';
    return `hero.move${ways[code!]}(${times})`;
  }).join('\n');
}
const passTalk = (page: Page) => skipTalk(page, 3000).catch(() => {});
async function enter(page: Page, name: string): Promise<void> {
  await page.locator('.map-node', { hasText: name }).evaluate((el: HTMLElement) => el.click());
  const glasses = talk(page).getByRole('button', { name: /戴上眼鏡|戴上手套/ });
  await expect(page.locator('#level-screen').or(glasses).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  if (await glasses.isVisible()) await glasses.click();
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await passTalk(page);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
}
/** 執行到過關畫面，跳過動畫 */
async function win(page: Page, code: string): Promise<void> {
  await typeCode(page, code);
  await page.click('#run');
  await expect(async () => {
    if (await talk(page).isVisible()) await pressEscape(page); // 盜賊問要不要一起走時是「先不用」
    await expect(reward(page)).toBeVisible({ timeout: 300 });
  }).toPass({ timeout: 90_000 });
  await pressEnter(page);
  await page.waitForTimeout(500);
}

test('全新存檔：第 1 關玩到 12A、12B，夥伴與寶箱道具逐關核對', async ({ page }, info) => {
  test.setTimeout(900_000);
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.setViewportSize({ width: 1366, height: 768 });
  await openGame(page);
  await page.click('#map-depart');
  await page.evaluate(() => document.fonts.ready);
  const early = [
    'hero.moveRight(2)', py('R2 U2 R1'), py('L2 D2 R4 U2 R1'), py('R7 D2 L6'), py('R2 D2 R2 U2 R3 D2 L1'),
    'hero.attackEnemy("Gobu")\nhero.attackEnemy("Gobu")\nhero.moveRight(4)',
    'hero.attackEnemy("Dodo")\nhero.attackEnemy("Dodo")\nhero.moveRight(3)\nhero.moveDown(2)\nhero.attackEnemy("Kiki")\nhero.attackEnemy("Kiki")\nhero.moveLeft(3)',
    'hero.attackEnemy("Taro")\n'.repeat(2) + 'hero.attackEnemy("Momo")\n'.repeat(2) + 'hero.attackEnemy("Bruno")\n'.repeat(8) + 'hero.moveUp()\nhero.moveRight(7)',
  ];
  for (const [i, code] of early.entries()) {
    await passTalk(page);
    await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
    if (i === 4 || i === 7) await shot(`level-${i + 1}-closed`);
    await win(page, code);
    if (i === 4) await expect(gearCards(page).locator('strong')).toHaveText(['木劍']);
    if (i === 4 || i === 7) await shot(`level-${i + 1}-reward`);
    if (i < 7) await reward(page).getByRole('button', { name: '下一關' }).click();
    if (i === 4) expect((await saved(page)).members.hero.worn.main).toBe('sword_wood');
  }
  await expect(gearCards(page).locator('strong')).toHaveText(['皮鞋']);
  let save = await saved(page);
  expect([save.members.hero.worn.accessory1, save.members.hero.worn.shoes]).toEqual([undefined, 'shoes_normal']);
  await reward(page).getByRole('button', { name: '前往村莊' }).click();
  await passTalk(page);
  await page.click('[data-place=elder]');
  await expect(talk(page)).toBeVisible({ timeout: 20_000 });
  await passTalk(page);
  await expect(page.locator('#village-screen .gift')).toContainText('得到冒險者墜飾');
  await expect(page.locator('#talk-guard')).toBeHidden();
  await pressEnter(page);
  await page.waitForTimeout(300);
  await pressEscape(page);

  // 弓箭手走 9B：皮鞋是勇者拿到的，進關時也幫弓箭手穿上
  const invite = async (job: string) => {
    await page.click('[data-place=tavern]');
    await expect(page.locator('#tavern-screen')).toBeVisible({ timeout: 20_000 });
    await page.locator(`#tavern-screen [data-job=${job}]`).click();
    await passTalk(page);
    await talk(page).getByRole('button', { name: '好，以後拜託你了' }).click();
    await expect(page.locator('#tavern-screen .gift')).toBeVisible();
    await expect(page.locator('#talk-guard')).toBeHidden();
    await pressEnter(page);
    await talk(page).getByRole('button', { name: '換上場' }).click();
    for (let i = 0; i < 3 && await talk(page).isVisible(); i++) { await pressEnter(page); await page.waitForTimeout(200); }
    await page.click('#tavern-back');
    await page.click('#village-back');
  };
  const cleared = async (name: string, script: string, gear: string[], state = '') => {
    await enter(page, name);
    await shot(`${name}-start`);
    await win(page, script);
    await expect(gearCards(page).locator('strong')).toHaveText(gear);
    if (state) await expect(gearCards(page)).toContainText(state);
    await shot(`${name}-reward`);
    await pressEscape(page);
    await shot(`${name}-open`);
    await page.click('#back');
  };
  await invite('archer');
  expect((await saved(page)).members.archer.worn.gloves).toBe('gloves_cloth');
  expect((await saved(page)).members.hero.worn.gloves).toBeUndefined();
  const across = 'while True:\n    enemy = hero.findNearest()\n    if not enemy:\n        break\n    hero.shootArrow(enemy)';
  await cleared('9B', `hero.moveRight()\n${across}\nhero.jumpForward()\n${across}\n${py('R1 J R2')}`, ['魔力戒指', '鑰匙 ×1'], '已裝備');
  save = await saved(page);
  expect([save.keys, save.members.archer.worn.shoes, save.members.archer.worn.accessory2 ?? null]).toEqual([1, 'shoes_normal', 'ring_mana']);

  // 戰士走 9A：眼鏡也穿得到，過關戴上皮帽
  await page.locator('.map-node', { hasText: '村莊' }).evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#village-screen')).toBeVisible({ timeout: 20_000 });
  // 第二次到村莊，門開了：說對密語拿到眼鏡
  await page.click('[data-place=home]');
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await passTalk(page);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await win(page, 'hero.moveRight(6)\nhero.sayWords("眼睛亮晶晶")');
  await expect(reward(page)).toContainText('近視眼鏡');
  await reward(page).getByRole('button', { name: '回到村莊' }).click();
  await expect(page.locator('#village-screen')).toBeVisible();
  await invite('warrior');
  await cleared('9A', py('K K N L1 N3 N L1 N3 R9'), ['皮帽'], '已裝備');
  save = await saved(page);
  expect([Object.values(save.members.warrior.worn).includes('glasses_near'), save.members.warrior.worn.head, save.members.hero.worn.gloves ?? null]).toEqual([true, 'head_leather', null]);

  // 換回勇者走完兩條路；9A 的寶箱已經打開過
  await page.click('#map-member');
  await swapTo(page, 'hero');
  await page.click('#equip-back');
  await cleared('9A', py('K K N L1 N3 N L1 N3 R9'), ['皮帽'], '已領過');
  await enter(page, '10A');
  await expect.poll(async ()=>(await saved(page)).members.hero.worn.gloves).toBe('gloves_cloth');
  expect((await saved(page)).members.archer.worn.gloves).toBe('gloves_cloth');
  await shot('10A-dressed');
  await page.click('#back');
  await cleared('10A', 'while True:\n    enemy = hero.findNearest()\n    hero.attackEnemy(enemy)\n    hero.moveLeft()\n    hero.attackEnemy(enemy)\n    hero.attackEnemy(enemy)\n    hero.attackEnemy(enemy)\n    hero.moveRight()\n    hero.moveDown()', ['鑰匙 ×3'], '用來打開金幣寶箱');
  await cleared('11A', py('N L1 N3 K N L1 N3 N L1 N3 R9'), []);
  await cleared('城門前的營地', 'while True:\n    enemy = hero.findNearest()\n    if enemy:\n        hero.attackEnemy(enemy)\n        if hero.x > enemy.x:\n            hero.moveRight()\n        else:\n            hero.moveLeft()\n        for i in range(3):\n            hero.attackEnemy(enemy)\n    else:\n        hero.moveRight()', ['皮護手'], '已裝備');
  await enter(page, '12A');
  await win(page, 'while True:\n    enemy = hero.findNearest()\n    for i in range(3):\n        hero.attackEnemy(enemy)\n    hero.moveLeft()\n    hero.attackEnemy(enemy)');
  expect((await saved(page)).gifts, '打贏巨魔才學會聖光斬').toEqual(['v1-12a']);
  await expect(gearCards(page)).toHaveCount(0);
  await pressEscape(page);
  await page.click('#back');
  await cleared('9B', py('R1 J N1 D1 N3 R1 J N1 D1 N2 D1 N2 D1 N3 R9'), ['魔力戒指', '鑰匙 ×1'], '已領過');
  expect((await saved(page)).keys, '鑰匙整份存檔只給一次').toBe(4);
  await cleared('10B', py('D4 R1 O L1 U2 R1 N1 L1 N3 U2 R2 D1 N1 U1 N3 D3 R2 U1 N1 D1 N3 U3 R1'), ['木盾'], '已裝備');
  save = await saved(page);
  expect([save.keys, save.opened, save.members.hero.worn.off]).toEqual([3, ['v1-10b/chest1'], 'shield_wood']);
  await enter(page, '11B');
  await win(page, py('D2 R6 U3 K D3 R2'));
  await pressEscape(page);
  await page.click('#back');
  await enter(page, '12B');
  await win(page, py('K D1 R5 U3 K D3 R2'));
  await expect(reward(page).locator('section', { hasText: '泉水的禮物' }).locator('strong')).toHaveText(['聖劍']);
  await shot('12B-reward');
  await pressEscape(page);
  await shot('12B-open');
  save = await saved(page);
  expect([save.cleared.length, save.version]).toEqual([18, 11]);
  expect(problems).toEqual([]);
});

test('舊存檔：過了關但沒拿過的，讀入時補上一次；已經有的改給 50 金幣', async ({ page }, info) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await withSave(page, { version: 7, cleared: [...FIRST, 'v1-09a', 'v1-09b', 'v1-10b'], gifts: ['v1-09a', 'v1-09b'], events: MET, gold: 100, owned: ['glasses_near', 'shoes_normal', 'shield_wood', 'amulet_adventurer'], members: { hero: { worn: { body: 'body_cloth', main: 'sword_wood' } } } });
  await page.goto('./');
  const box = page.locator('#map-gift');
  await expect(box).toContainText('魔力戒指、布手套、1 把鑰匙、50 金幣');
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath('restock.png') });
  await pressEnter(page);
  await expect(box).toBeHidden();
  const save = await saved(page);
  expect([save.version, save.gold, save.keys, save.members.hero.worn]).toEqual([11, 150, 1, { body: 'body_cloth', main: 'sword_wood', gloves: 'gloves_cloth', accessory1: 'ring_mana' }]);
  await page.reload();
  await page.waitForTimeout(500);
  await expect(box).toBeHidden();
  expect((await saved(page)).gold).toBe(150);
});

const PARTY_KIT = {
  version: 11, owned: ['amulet_adventurer', 'bow_short', 'arrow_wood','glasses_near','gloves_cloth'],
  members: Object.fromEntries(['hero', 'warrior', 'archer'].map((job) => [job, { cleared: ['v1-09a'], worn: { body: 'body_cloth', accessory1: 'amulet_adventurer', ...(job === 'archer' ? { main: 'bow_short', off: 'arrow_wood' } : { main: 'sword_wood' }) } }])),
};
for (const job of ['hero', 'warrior', 'archer'] as const) test(`共用裝備：${job} 在背包看得到布手套，點一下就戴上`, async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await withSave(page, { cleared: [...FIRST, 'v1-09a'], events: MET, gold: 100, ...PARTY_KIT, job });
  await page.goto('./');
  await page.click('#map-equip');
  await page.locator('#bag').getByRole('button', { name: '布手套', exact: true }).click();
  for (const other of ['近視眼鏡', '皮鞋']) await expect(page.locator('#bag').getByRole('button', { name: other, exact: true })).toBeVisible();
  await page.click('#equip-back');
  await expect.poll(async () => (await saved(page)).members[job].worn.gloves).toBe('gloves_cloth');
});
for (const job of ['warrior', 'archer'] as const) test(`共用裝備：${job} 沒戴布手套時，進 10A 選擇戴上`, async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await withSave(page, { cleared: [...FIRST, 'v1-09a'], events: MET, gold: 100, ...PARTY_KIT, job });
  await page.goto('./');
  await enter(page, '10A');
  await expect(page.locator('#level-name')).toContainText('第十關 A');
  await expect.poll(async ()=>(await saved(page)).members[job].worn.gloves).toBe('gloves_cloth');
});

test('第七版穿著的布手套不被補發護手換掉',async({page})=>{
  await withSave(page,{version:7,cleared:[...FIRST,'v1-09a','v1-10a','v1-11a','v1-camp'],events:MET,keys:2,owned:['gloves_cloth'],members:{hero:{worn:{gloves:'gloves_cloth'}}}});
  await page.goto('./');
  await expect(page.locator('#map-gift')).toContainText('工作手套',{timeout:20000});
  const save=await saved(page);
  expect([save.version,save.members.hero.worn.gloves,save.keys]).toEqual([11,'gloves_cloth',2]);
  expect(save.owned).toEqual(expect.arrayContaining(['gloves_cloth','gloves_leather','gloves_timer']));
});
