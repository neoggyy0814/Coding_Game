import { expect, test, type Page } from '@playwright/test';
import { answerTip, openGame, skipTalk, typeCode, pressEnter, pressEscape } from './helpers.ts';
import { readFileSync } from 'node:fs';
import { ROAD_PROGRAMS } from './thief-road.programs.ts';

const KEY = process.env.KEY!;
const V12 = KEY.endsWith('1.2') || KEY.endsWith('1.3');
/** 邊打邊喝藥水，打倒後走下路 */
const WIN_12B = `def beat():
    enemy = hero.findNearest()
    while enemy.health > 0:
        if hero.health < 40:
            hero.usePotion("health")
        else:
            hero.attackEnemy(enemy)
beat()
while hero.y < 4:
    hero.moveDown()
while hero.x < 7:
    hero.moveRight()
hero.moveUp(3)
beat()
while hero.y < 4:
    hero.moveDown()
hero.moveRight(2)`;

/** 錯誤訊息與載不到的檔案 */
function watch(page: Page): string[] {
  const list: string[] = [];
  page.on('pageerror', (e) => list.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') list.push(m.text()); });
  page.on('requestfailed', (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? '')) list.push(`${r.url()} ${r.failure()?.errorText}`); });
  page.on('response', (r) => { if (r.status() >= 400) list.push(`${r.status()} ${r.url()}`); });
  return list;
}
const saved = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), KEY);
const talk = (page: Page) => page.locator('#dialogue');
const go = (page: Page, name: string) => page.locator('.map-node', { hasText: name }).evaluate((el: HTMLElement) => el.click());

test('新的進度：選角色、過第 1 關，看不到測試工具', async ({ page }, info) => {
  const problems = watch(page);
  await openGame(page);
  await expect(page.locator('#dev-tools')).toBeHidden();
  await expect(page.locator('#tools')).toBeHidden();
  await expect(page.getByText(/Python.*(載入|就緒)/).filter({ visible: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true); // 下方沒有留空白
  await expect(page.locator('#jump-to')).toBeHidden();
  await go(page, '01 ');
  await answerTip(page);
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await skipTalk(page, 4000).catch(() => {});
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, 'hero.moveRight(9)');
  await page.click('#run');
  await expect.poll(async () => (await saved(page)).cleared, { timeout: 60_000 }).toContain('v1-01');
  await expect(page.getByText('測試工具').filter({ visible: true })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('first.png') });
  expect(problems).toEqual([]);
});

/** 不經過選單直接進第 1 關；Python 可以還沒備妥 */
async function firstLevel(page: Page): Promise<void> {
  await page.goto('./');
  await page.locator('#choose-screen').getByRole('button', { name: '男勇者' }).click({ timeout: 30_000 });
  await expect(page.locator('#map-screen')).toBeVisible();
  await go(page, '01 ');
  await answerTip(page);
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await skipTalk(page, 4000).catch(() => {});
}

test('Python 載入很慢：執行按鈕寫著準備中，備妥後就能執行', async ({ page }, info) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/runtime/**', async (route) => { await held; await route.continue(); });
  await firstLevel(page);
  await expect(page.locator('#run')).toBeDisabled();
  await expect(page.locator('#run')).toHaveText('準備中…');
  await expect(page.locator('#tools')).toBeHidden();
  await expect(page.locator('#boot-failed')).toBeHidden();
  await page.screenshot({ path: info.outputPath('slow.png') });
  release();
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await expect(page.locator('#run')).toHaveText('執行');
  await typeCode(page, 'hero.moveRight(9)');
  await page.click('#run');
  await expect.poll(async () => (await saved(page)).cleared, { timeout: 60_000 }).toContain('v1-01');
});

test('Python 載入失敗：看得到說明，重新載入後恢復', async ({ page }, info) => {
  let broken = true;
  await page.route('**/runtime/**', (route) => (broken ? route.abort() : route.continue()));
  await firstLevel(page);
  const failed = page.locator('#boot-failed');
  await expect(failed).toBeVisible({ timeout: 60_000 });
  await expect(failed).toContainText('重新載入');
  await expect(page.locator('#run')).toBeDisabled();
  await expect(page.locator('#run')).toHaveText('未就緒');
  await page.screenshot({ path: info.outputPath('failed.png') });
  broken = false;
  await failed.getByRole('button', { name: '重新載入' }).click();
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await expect(failed).toBeHidden();
});

test('V1.2 存檔不影響新進度，本版測試，12A 小妖精、聖光斬、換人、國王的請託', async ({ page }, info) => {
  const problems = watch(page);
  const old = readFileSync(process.env.OLD!, 'utf8');
  await page.addInitScript(([key, text]) => { if (window === top && localStorage.getItem(key!) === null) localStorage.setItem(key!, text!); }, [process.env.OLDKEY!, old]);
  await openGame(page);
  const before = JSON.parse(old);
  expect(await saved(page)).toMatchObject({gold:0,cleared:[]});
  expect(await page.evaluate(k=>localStorage.getItem(k),process.env.OLDKEY!)).toBe(old);
  // 離開網頁時會自動存檔，所以在下一次開啟、遊戲讀檔以前才換上測試用的進度
  await page.addInitScript(([k,text])=>{ if(window===top&&!sessionStorage.getItem('swapped')) { sessionStorage.setItem('swapped','1'); localStorage.setItem(k!,text!); } },[KEY,JSON.stringify({...before,version:12})]);
  await openGame(page);
  const now = await saved(page);
  expect([now.cleared.slice(0, before.cleared.length), now.gold]).toEqual([before.cleared, before.gold]);
  expect(await page.evaluate((key) => localStorage.getItem(key), process.env.OLDKEY!) !== null).toBe(true);
  // 國王的請託在地圖上
  await page.locator('#map-clip').focus();
  const quests = page.locator('.map-node.quest').filter({ visible: true });
  for (let n = 0; n < 30 && await quests.count() < 4; n++) { await page.keyboard.press('ArrowUp'); await page.waitForTimeout(60); }
  for (let n = 0; n < 40 && await quests.count() < 4; n++) { await page.keyboard.press('ArrowDown'); await page.waitForTimeout(60); }
  await expect(quests).toHaveCount(4);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('map.png') });
  // 換人
  await page.click('#map-member');
  await expect(page.locator('#equip-screen [data-job=warrior]').first()).toBeVisible();
  await page.locator('#equip-screen [data-job=warrior]').first().click();
  await expect.poll(async () => (await saved(page)).job).toBe('warrior');
  await page.screenshot({ path: info.outputPath('swap.png') });
  await skipTalk(page); // 第一次換人的說明
  await page.getByRole('button', { name: '換成勇者' }).click();
  await expect.poll(async () => (await saved(page)).job).toBe('hero');
  await page.click('#equip-back');
  // 12A
  await go(page, '12A 巨魔的城門');
  await answerTip(page);
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await expect(talk(page).locator('p')).toContainText('先吃我一拳', { timeout: 20_000 });
  await skipTalk(page);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, 'while True:\n    enemy = hero.findNearest()\n    for i in range(3):\n        hero.attackEnemy(enemy)\n    hero.moveLeft()\n    hero.attackEnemy(enemy)');
  await page.click('#run');
  await expect(talk(page).locator('p')).toContainText('我認輸', { timeout: 60_000 });
  const heard: string[] = [];
  for (let n = 0; n < 60 && !await page.locator('#reward-screen').isVisible(); n++) {
    if (await talk(page).isVisible()) { const text = await talk(page).locator('p').textContent(); if (text && heard.at(-1) !== text) heard.push(text); if (text?.includes('會說話的螢火蟲')) await page.screenshot({ path: info.outputPath('fairy.png') }); }
    await pressEnter(page);
    await page.waitForTimeout(700);
  }
  expect(heard.join('')).toContain('得救了');
  await expect(page.locator('#reward-screen')).toContainText('聖光斬');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath('reward.png') });
  const after = await saved(page);
  expect([after.gifts.includes('v1-12a'), after.events.includes('fairy-saved')]).toEqual([true, true]);
  await pressEscape(page);
  await pressEscape(page);
  await expect(page.locator('#run')).toBeVisible({ timeout: 20_000 });
  await typeCode(page, 'enemy = hero.findNearest()\nprint(hero.castSkill("holyslash", enemy))');
  await page.click('#run');
  await expect(page.locator('#output')).toContainText('True', { timeout: 40_000 });
  await expect(page.getByText('測試工具').filter({ visible: true })).toHaveCount(0);
  expect(problems).toEqual([]);
});


test('V1.2：進地下室過盜賊之路 1/6，進得去 14A，15A 倒下看得到職業提示', async ({ page }, info) => {
  test.skip(!V12);
  const problems = watch(page);
  const DONE = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a', 'v1-13a', 'v1-14a'];
  const own = (cleared: string[], worn: Record<string, string>) => ({ worn, codes: {}, passed: {}, cleared });
  const save = { game: 'python-adventure', hero: 'hero', opened: [], picked: [], keys: 0, version: 12, perfect: [], gifts: [], talks: {}, cleared: DONE, seen: DONE, gold: 100, job: 'thief',
    owned: ['sword_wood', 'amulet_adventurer', 'glasses_near', 'shoes_normal', 'dagger', 'staff_wood', 'gloves_leather', 'gloves_timer'], events: ['village-arrived', 'village-elder', 'castle-king', 'tower-story', 'guard-passed', 'reminded-thief', 'reminded-mage'],
    members: { hero: own(DONE, { body: 'body_cloth', main: 'sword_wood' }), mage: own([], { body: 'body_cloth', main: 'staff_wood' }), thief: own(['v1-13a', 'v1-14a'], { body: 'body_cloth', main: 'dagger', accessory1: 'amulet_adventurer', gloves: 'gloves_timer' }) } };
  await page.addInitScript(([key, text]) => { if (window === top && localStorage.getItem(key!) === null) localStorage.setItem(key!, text!); }, [KEY, JSON.stringify(save)]);
  await openGame(page);
  const ready = async () => {
    await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
    await skipTalk(page, 6000).catch(() => {});
    await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  };
  for (const name of ['14A', '停不下來的魔像']) {
    await go(page, name);
    await ready();
    if (name === '14A') { await page.click('#back'); await expect(page.locator('#map-screen')).toBeVisible(); continue; }
    await typeCode(page, 'while True:\n    enemy = hero.findNearest()\n    hero.attackEnemy(enemy)');
    await page.click('#run');
    await expect(page.locator('#fallen')).toContainText('看到魔像張開雙手、寶石變紅，就退一步！', { timeout: 60_000 });
    await page.screenshot({ path: info.outputPath('fallen.png') });
  }
  // 存檔退回剛過 13A，地下室就在旁邊
  const early = JSON.parse(JSON.stringify(save));
  early.cleared = early.seen = DONE.slice(0, -1);
  early.members.hero.cleared = early.cleared;
  early.members.thief.cleared = ['v1-13a'];
  const second = await page.context().newPage();
  const more = watch(second);
  await page.close();
  await second.addInitScript(([key, text]) => { if (window === top) localStorage.setItem(key!, text!); }, [KEY, JSON.stringify(early)]);
  page = second;
  await openGame(page);
  const cellar = page.locator('.map-node.cellar');
  await page.locator('#map-clip').focus();
  for (let n = 0; n < 30 && !await cellar.isVisible(); n++) await page.keyboard.press('ArrowUp');
  for (let n = 0; n < 3; n++) await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('map12.png') });
  await page.locator('.map-stop[aria-label^="盜賊之路 1/6"]').click();
  await ready();
  await typeCode(page, ROAD_PROGRAMS[1]!);
  await page.click('#run');
  await expect.poll(async () => (await saved(page)).members.thief.cleared, { timeout: 60_000 }).toContain('v1-thief-1');
  expect([...problems, ...more]).toEqual([]);
});

test('V1.2：魔法師第一次過 12B，接住魔法書後回得了地圖，重新整理進度還在', async ({ page }, info) => {
  test.skip(!V12);
  const problems = watch(page);
  const DONE = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09b', 'v1-10b', 'v1-11b'];
  const own = { codes: {}, cleared: DONE };
  const dress = { body: 'body_cloth', accessory1: 'amulet_adventurer' };
  const save = { game: 'python-adventure', hero: 'hero', opened: [], picked: [], keys: 0, version: 12, perfect: [], gifts: [], talks: {}, cleared: DONE, seen: [...DONE, 'v1-12b'], gold: 100, job: 'mage', potions: { health: 9 },
    owned: ['sword_wood', 'staff_wood', 'amulet_adventurer', 'shoes_normal', 'gloves_leather', 'body_plate'], events: ['village-arrived', 'village-elder', 'reminded-mage'],
    members: { hero: { ...own, worn: { ...dress, main: 'sword_wood' } }, mage: { ...own, worn: { ...dress, main: 'staff_wood' } } } };
  await page.addInitScript(([key, text]) => { if (window === top && localStorage.getItem(key!) === null) localStorage.setItem(key!, text!); }, [KEY, JSON.stringify(save)]);
  await openGame(page);
  await go(page, '12B');
  await answerTip(page);
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await skipTalk(page, 4000).catch(() => {});
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, WIN_12B);
  await page.click('#run');
  await expect(talk(page).locator('p')).toContainText('小妖精把一件寶物送給你', { timeout: 90_000 });
  await page.screenshot({ path: info.outputPath('caught.png') });
  await pressEnter(page);
  await expect(page.locator('#reward-screen')).toContainText('魔法書', { timeout: 20_000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath('reward.png') });
  await page.locator('#reward-screen').getByRole('button', { name: '回到地圖' }).click();
  await expect(page.locator('#map-screen')).toBeVisible({ timeout: 20_000 });
  const before = await saved(page);
  expect(before.members.mage.cleared).toContain('v1-12b');
  await page.reload();
  await expect(page.locator('#map-screen')).toBeVisible({ timeout: 30_000 });
  const after = await saved(page);
  expect([after.gold, after.members.mage.cleared, after.job]).toEqual([before.gold, before.members.mage.cleared, 'mage']);
  expect(problems).toEqual([]);
});
