/** 酒館、同伴加入與換職業 */
import { expect, test, type Page } from '@playwright/test';
import { answerTip, swapTo, typeCode, withSave, skipTalk, pressEnter, pressEscape } from './helpers.ts';

const FIRST = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08'];
const MET = ['village-arrived', 'village-elder'];
const KIT = { owned: ['sword_wood', 'shield_wood', 'amulet_adventurer'], worn: { body: 'body_cloth', main: 'sword_wood', off: 'shield_wood', accessory1: 'amulet_adventurer' } };

const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!));
const person = (page: Page, job: string) => page.locator(`#tavern-screen [data-job=${job}]`);
const talk = (page: Page) => page.locator('#dialogue');

async function openVillage(page: Page, save: Record<string, unknown> = {}): Promise<void> {
  await withSave(page, { cleared: FIRST, events: MET, gold: 100, ...KIT, ...save });
  await page.goto('./');
  await page.locator('.map-node', { hasText: '村莊' }).evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#village-screen')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}
async function openTavern(page: Page, save: Record<string, unknown> = {}): Promise<void> {
  await openVillage(page, save);
  await page.click('[data-place=tavern]');
  await expect(page.locator('#tavern-screen')).toBeVisible({ timeout: 20_000 });
}
/** 略過見面的話，直接答應 */
async function invite(page: Page, job: string): Promise<void> {
  await person(page, job).click();
  await skipTalk(page);
  await talk(page).getByRole('button', { name: '好，以後拜託你了' }).click();
  await expect(page.locator('#tavern-screen .gift')).toBeVisible();
}
/** 關掉加入的畫面，再回答要不要現在上場 */
async function answer(page: Page, choice: '換上場' | '先不用'): Promise<void> {
  await expect(page.locator('#talk-guard')).toBeHidden(); // 剛答應完的一下子，連按沒有作用
  await pressEnter(page);
  await expect(talk(page)).toContainText('現在就換我上場嗎？');
  await talk(page).getByRole('button', { name: choice }).click();
}
async function swapIn(page: Page, job: string): Promise<void> {
  await person(page, job).click();
  await talk(page).getByRole('button', { name: '換上場' }).click();
}

test('酒館：和村長談過才開放', async ({ page }) => {
  await openVillage(page, { events: ['village-arrived'] });
  await page.click('[data-place=tavern]');
  await expect(talk(page)).toContainText('先去找村長吧。', { timeout: 20_000 });
});

for (const [width, height] of [[1366, 768], [1920, 1080]] as const) {
  test(`酒館 ${width}：兩人先後加入，換弓箭手上場，道具與外觀正確，重新整理相同`, async ({ page }, info) => {
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
    await page.setViewportSize({ width, height });
    await openTavern(page);
    await shot('tavern');
    // 先說再想想
    await person(page, 'archer').click();
    await expect(talk(page)).toContainText('噓，小聲點');
    await shot('archer-talk');
    for (let i = 0; i < 3; i++) await pressEnter(page);
    await shot('archer-ask');
    await talk(page).getByRole('button', { name: '再想想' }).click();
    expect((await saved(page)).members.archer).toBeUndefined();
    await invite(page, 'archer');
    await expect(page.locator('#tavern-screen .gift')).toContainText('弓箭手加入了！');
    await expect(page.locator('#tavern-screen .gift')).toContainText('得到短弓、木箭、布手套。布手套每個職業都能戴。');
    await page.waitForTimeout(700);
    await shot('archer-joined');
    await answer(page, '先不用');
    await invite(page, 'warrior');
    await expect(page.locator('#tavern-screen .gift')).not.toContainText('得到短弓');
    await answer(page, '先不用');
    await expect(page.locator('#tavern-screen .on-stage')).toContainText('勇者');
    await swapIn(page, 'archer');
    await expect(talk(page)).toContainText('弓箭手上場了！從第九關開始');
    await expect(page.locator('#tavern-screen .on-stage'), '說話時就已經換人').toContainText('弓箭手');
    await shot('archer-swap');
    await pressEnter(page);
    await expect(talk(page)).toContainText('弓箭手沒有女神的提示，要靠自己想。隨時可以換回勇者。');
    await pressEnter(page);
    await expect(page.locator('#tavern-screen .on-stage')).toContainText('弓箭手');
    await shot('archer-on');
    let save = await saved(page);
    expect(save.job).toBe('archer');
    expect(save.gold).toBe(100);
    expect(save.members.archer.worn).toEqual({ body: 'body_cloth', main: 'bow_short', off: 'arrow_wood', gloves: 'gloves_cloth', accessory1: 'amulet_adventurer' });
    expect(save.members.warrior.worn).toEqual({ body: 'body_cloth', main: 'sword_wood', accessory1: 'amulet_adventurer' });
    expect(save.members.hero.worn).toEqual(KIT.worn);
    // 村莊裡走動的還是勇者，世界地圖上是弓箭手
    await page.click('#tavern-back');
    await page.waitForTimeout(300);
    await expect(page.locator('#village-member')).toContainText('弓箭手');
    await shot('village');
    await page.click('[data-place=shop]');
    const iron = page.locator('#shop-screen .goods').getByRole('button', { name: /鐵箭/ });
    await expect(iron, '弓箭手加入後才賣').toBeVisible({ timeout: 20_000 });
    await iron.click();
    await shot('shop-iron-arrow');
    await page.click('#shop-back');
    await page.click('#village-back');
    await page.waitForTimeout(500);
    await expect(page.locator('#map-member')).toContainText('弓箭手');
    await expect(page.locator('#map-objective')).toContainText('弓箭手從第九關開始');
    await shot('map');
    // 勇者走過的路
    await page.locator('.map-node', { hasText: '08' }).evaluate((el: HTMLElement) => el.click());
    await expect(page.locator('#map-objective')).toContainText('這是勇者走過的路');
    await expect(page.locator('#map-depart')).toBeHidden();
    await shot('map-hero-only');
    await page.reload();
    await page.locator('.map-node', { hasText: '9B' }).evaluate((el: HTMLElement) => el.click());
    await answerTip(page);
    await expect(page.locator('#level-screen')).toBeVisible();
    await expect(talk(page)).toBeVisible();
    await skipTalk(page);
    if (await page.locator('#level-gift').isVisible()) await pressEnter(page);
    save = await saved(page);
    expect(save.job).toBe('archer');
    await expect(page.locator('.cm-content'), '弓箭手的起始程式用射箭').toContainText('hero.shootArrow(enemy)');
    await shot('9B-archer');
    await page.click('#to-hero');
    await page.waitForTimeout(400);
    await shot('sheet-archer');
    await page.selectOption('#switch-job', 'warrior');
    await expect(talk(page)).toContainText('戰士沒有女神的提示');
    await pressEnter(page);
    await expect(page.locator('#face')).toHaveAttribute('src', /face_warrior/);
    await page.waitForTimeout(400);
    await shot('sheet-warrior');
    await page.click('#page-hero .to-code');
    await page.click('#skills-button');
    await expect(page.locator('#skill-list')).toContainText('戰吼');
    await page.click('#to-settings');
    await expect(page.locator('#tab-hints')).toBeHidden();
  });
}

test('酒館坐姿：平常坐著，點了才站起來拿武器說話，說完坐回去；連點不重播，途中離開再進來也坐著', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await openTavern(page, { cleared: [...FIRST, 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp'] });
  const poses = () => page.locator('#tavern-screen [data-job]').evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.pose));
  const warrior = person(page, 'warrior');
  expect(await poses()).toEqual(['sit', 'sit', 'sit']);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('sit.png') });
  await expect(warrior.locator('.portrait')).toBeHidden(); // 坐著時看不到武器
  await warrior.evaluate((el) => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => { const { pose } = (el as HTMLElement).dataset; if (seen.at(-1) !== pose) seen.push(pose!); }).observe(el, { attributes: true, attributeFilter: ['data-pose'] });
  });
  await warrior.dblclick();
  await expect(talk(page)).toContainText('聽說有人從哥布林洞窟走出來');
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(['rise', 'stand']);
  expect(await poses()).toEqual(['stand', 'sit', 'sit']);
  await expect(warrior.locator('.portrait')).toBeVisible();
  await page.waitForTimeout(200);
  await page.screenshot({ path: info.outputPath('stand.png') });
  await skipTalk(page);
  await talk(page).getByRole('button', { name: '再想想' }).click();
  await expect(warrior).toHaveAttribute('data-pose', 'rise');
  await page.screenshot({ path: info.outputPath('rise.png') });
  await expect(warrior).toHaveAttribute('data-pose', 'sit');
  // 坐下途中再點，接著站起來
  for (const job of ['thief', 'archer']) {
    await person(page, job).click();
    await expect(talk(page)).toBeVisible();
    await page.screenshot({ path: info.outputPath(`stand-${job}.png`) });
    if (job === 'archer') await skipTalk(page); // 盜賊只有一句
    await talk(page).getByRole('button', { name: job === 'archer' ? '再想想' : '先不用' }).click();
    await expect(person(page, job)).toHaveAttribute('data-pose', 'sit');
  }
  // 起身途中離開
  await warrior.click();
  await page.locator('#tavern-back').evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#village-screen')).toBeVisible();
  await page.waitForTimeout(700);
  await expect(talk(page)).toBeHidden();
  await page.click('[data-place=tavern]');
  await expect(page.locator('#tavern-screen')).toBeVisible({ timeout: 20_000 });
  expect(await poses()).toEqual(['sit', 'sit', 'sit']);
  await invite(page, 'warrior');
  await answer(page, '換上場');
  for (let i = 0; i < 2; i++) await pressEnter(page);
  await expect(warrior).toHaveAttribute('data-pose', 'sit');
  await expect(warrior).toContainText('上場中');
  await page.screenshot({ path: info.outputPath('joined.png') });
});

test('酒館坐姿：系統設定減少動態時，直接換姿勢', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openTavern(page);
  await person(page, 'archer').click();
  await expect(talk(page)).toContainText('噓，小聲點');
  await expect(person(page, 'archer')).toHaveAttribute('data-pose', 'stand');
  await skipTalk(page);
  await talk(page).getByRole('button', { name: '再想想' }).click();
  await expect(person(page, 'archer')).toHaveAttribute('data-pose', 'sit');
});

test('換回勇者：點走過的關卡，按一下就換人並走過去，有女神提示', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openTavern(page);
  await invite(page, 'warrior');
  await answer(page, '換上場');
  for (let i = 0; i < 2; i++) await pressEnter(page);
  // 再問一次時可以換回勇者
  await person(page, 'warrior').click();
  await expect(talk(page)).toContainText('我準備好了');
  await talk(page).getByRole('button', { name: '由戰士上場' }).click();
  await page.click('#tavern-back');
  await page.click('#village-back');
  await page.locator('.map-node', { hasText: '08' }).evaluate((el: HTMLElement) => el.click());
  await page.click('#map-hero-back');
  await expect(page.locator('#map-hero-back')).toBeHidden();
  expect((await saved(page)).job).toBe('hero');
  await expect(page.locator('#map-depart')).toBeEnabled({ timeout: 10_000 });
  // 在走過的關卡前換人，改去這個人接著要玩的地方，不會卡在不能走的關卡
  await page.click('#map-equip');
  await swapTo(page, 'warrior');
  await expect(page.locator('#portrait')).toHaveAttribute('aria-label', /^戰士/);
  await expect(page.locator('#destination')).toHaveText('村莊');
  await page.click('#depart');
  await expect(page.locator('#village-screen')).toBeVisible();
  await page.click('#village-back');
  // 站在村莊也能換人
  await page.click('#map-member');
  await swapTo(page, 'hero');
  await page.click('#equip-back');
  await expect(page.locator('#map-name')).toHaveText('村莊');
  await page.locator('.map-node', { hasText: '08' }).evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 10_000 });
  await page.click('#to-hero');
  await expect(page.locator('#on-stage')).toContainText('這一關由勇者走');
  await page.click('#to-settings');
  await expect(page.locator('#tab-hints')).toBeVisible();
});

test('換職業過同一關：程式分開，過關金幣與路上的金幣不重複，9C 的次數接著算', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await openTavern(page, { events: [...MET, 'goblin-hunt', 'goblin-hunt-1'] });
  await invite(page, 'warrior');
  await answer(page, '換上場');
  for (let i = 0; i < 2; i++) await pressEnter(page);
  await page.click('#tavern-back');
  await page.click('[data-place=hunt]');
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  if (await talk(page).isVisible()) await skipTalk(page);
  await expect(page.locator('#level-name')).toContainText('討伐');
  await typeCode(page, 'while True:\n    enemy = hero.findNearest()\n    if enemy:\n        hero.attackEnemy(enemy)\n    elif hero.x < 8:\n        hero.moveRight()\n    elif hero.y < 1:\n        hero.moveDown()\n    else:\n        hero.moveUp()\n');
  await page.click('#run');
  await expect(page.locator('#reward-screen')).toBeVisible({ timeout: 120_000 });
  const save = await saved(page);
  expect(save.events).toContain('goblin-hunt-2');
  expect(save.members.warrior.codes).not.toEqual({});
  expect(save.members.hero.codes).toEqual({});
});

test('換人後身上沒有武器：補上他帶來的武器、箭與墜飾，已經有的不換', async ({ page }) => {
  await openVillage(page, { version: 12, owned: [...KIT.owned, 'bow_short', 'arrow_wood', 'glasses_near', 'gloves_cloth'], members: { hero: { worn: KIT.worn, codes: {}, cleared: FIRST }, archer: { worn: { body: 'body_cloth', gloves: 'gloves_cloth' }, codes: {}, cleared: [] }, warrior: { worn: { main: 'sword_wood', accessory2: 'glasses_near' }, codes: {}, cleared: [] } } });
  await page.click('#village-back');
  await page.click('#map-equip');
  await swapTo(page, 'archer');
  await pressEnter(page);
  await pressEnter(page);
  expect((await saved(page)).members.archer.worn).toEqual({ body: 'body_cloth', main: 'bow_short', off: 'arrow_wood', gloves: 'gloves_cloth', accessory1: 'amulet_adventurer' });
  await swapTo(page, 'warrior');
  await pressEnter(page);
  await pressEnter(page);
  expect((await saved(page)).members.warrior.worn).toEqual({ main: 'sword_wood', accessory2: 'glasses_near' });
});

const PARTY_KIT = {
  version: 12, owned: ['sword_wood', 'amulet_adventurer', 'bow_short', 'arrow_wood'],
  members: {
    hero: { worn: { body: 'body_cloth', main: 'sword_wood', accessory1: 'amulet_adventurer' } },
    warrior: { worn: { body: 'body_cloth', main: 'sword_wood', accessory1: 'amulet_adventurer' } },
    archer: { worn: { body: 'body_cloth', main: 'bow_short', off: 'arrow_wood', accessory1: 'amulet_adventurer' } },
  },
};
/** 站在原地打一下、往下躲一格；弓箭手隔著小溪射 */
const MELEE = `def hit(times):
    for i in range(times):
        enemy = hero.findNearest()
        if enemy and hero.distanceTo(enemy) < 3:
            hero.attackEnemy(enemy)
hero.moveRight()
hero.jumpForward()
hit(1)
hero.moveDown()
hit(3)
hero.moveRight()
hero.jumpForward()
hit(1)
hero.moveDown()
hit(2)
hero.moveDown()
hit(2)
hero.moveDown()
hit(3)
hero.moveRight(9)`;
const ACROSS = `hero.moveRight()
while True:
    enemy = hero.findNearest()
    if not enemy:
        break
    hero.shootArrow(enemy)
hero.jumpForward()
while True:
    enemy = hero.findNearest()
    if not enemy:
        break
    hero.shootArrow(enemy)
hero.moveRight()
hero.jumpForward()
hero.moveRight(2)`;

for (const [job, code] of [['hero', MELEE], ['warrior', MELEE], ['archer', ACROSS]] as const) test(`第 9B 關：${job} 打倒大史萊姆與巨大史萊姆，沒有護手也能用循環`, async ({ page }, info) => {
  await page.setViewportSize(job === 'warrior' ? { width: 1920, height: 1080 } : { width: 1366, height: 768 });
  await withSave(page, { cleared: FIRST, events: MET, gold: 100, ...PARTY_KIT, job });
  await page.goto('./');
  await page.locator('.map-node', { hasText: '9B' }).evaluate((el: HTMLElement) => el.click());
  await skipTalk(page, 20_000);
  await expect(page.locator('#message')).toContainText('已經幫你穿上皮鞋');
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath(`9B-${job}.png`) });
  await typeCode(page, code);
  await page.click('#run');
  await page.waitForTimeout(6000);
  await page.screenshot({ path: info.outputPath(`9B-${job}-fight.png`) });
  await skipTalk(page, 60_000);
  await expect(page.locator('#reward-screen')).toBeVisible();
  expect((await saved(page)).cleared).toContain('v1-09b');
});

test('過關獎勵每個職業各領一次：戰士重玩勇者過的 9B 得到 30，第二次沒有；路上的金幣、裝備寶箱與勇者的都不重給', async ({ page }, info) => {
  test.setTimeout(180_000);
  // 存檔裡分不出是誰過的關，算在勇者身上
  const { hero, ...others } = PARTY_KIT.members;
  await withSave(page, { ...PARTY_KIT, members: { hero: { worn: { ...hero.worn, shoes: 'shoes_normal' } }, ...others }, version: 12, cleared: [...FIRST, 'v1-09b'], seen: ['v1-09b'], events: [...MET, 'reminded-warrior'], gold: 100, owned: [...PARTY_KIT.owned, 'ring_mana'], picked: ['v1-09b/4,3', 'v1-09b/7,3'], perfect: ['v1-09b'], job: 'warrior' });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('./');
  await page.locator('.map-node', { hasText: '9B' }).evaluate((el: HTMLElement) => el.click());
  await answerTip(page);
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  const reward = page.locator('#reward-screen');
  const play = async () => {
    await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
    await typeCode(page, MELEE);
    await page.click('#run');
    await expect(reward).toBeVisible({ timeout: 90_000 });
    await expect(reward.locator('.summary')).not.toBeEmpty({ timeout: 20_000 });
  };
  await play();
  await expect(reward.locator('.summary')).toContainText('得到 30 金幣。');
  await expect(reward.locator('section', { hasText: '路上撿到' })).toContainText('已領過');
  await expect(reward.locator('section', { hasText: '裝備寶箱' })).toContainText('已領過');
  await page.screenshot({ path: info.outputPath('again.png') });
  let save = await saved(page);
  expect([save.gold, save.keys, save.members.warrior.cleared, save.members.hero.cleared.includes('v1-09b')]).toEqual([130, 0, ['v1-09b'], true]);
  await pressEscape(page);
  await pressEscape(page);
  await play();
  await expect(reward.locator('.summary')).toContainText('過關獎勵已經領過');
  await pressEscape(page);
  await pressEscape(page);
  await page.click('#to-hero');
  await page.selectOption('#switch-job', 'hero');
  await page.click('#page-hero .to-code');
  await play();
  await expect(reward.locator('.summary')).toContainText('過關獎勵已經領過');
  save = await saved(page);
  expect(save.gold).toBe(130);
});
