import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { enterLevel, typeCode, withSave, pressEnter, pressEscape } from './helpers.ts';

const screen = (page: Page) => page.locator('#reward-screen');
const sum = (page: Page) => screen(page).locator('.sum b');
/** 粒子畫布上有顏色的像素數 */
const particles = (page: Page) => screen(page).locator('canvas').evaluate((el: HTMLCanvasElement) => el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data.filter((v, i) => i % 4 === 3 && v > 0).length);
async function win(page: Page, code = 'hero.moveRight(2)'): Promise<void> {
  await typeCode(page, code);
  await page.click('#run');
  await expect(screen(page)).toBeVisible({ timeout: 40_000 });
}

test('過關畫面：獎勵依序彈出，跑完才出現按鈕，下一關直接進入', async ({ page }, info) => {
  const errors: string[] = [];
  const missing: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => { if (r.status() >= 400) missing.push(r.url()); });
  await page.setViewportSize({ width: 1366, height: 768 });
  await enterLevel(page, 'v1-01');
  await page.click('#tools summary');
  await win(page);
  await expect(page.locator('#level-screen')).toHaveJSProperty('inert', true);
  const start = Date.now();
  for (const ms of [800, 1000, 1350, 1500, 1900, 2400, 2700, 3000]) {
    await page.waitForTimeout(Math.max(0, ms - (Date.now() - start)));
    await page.screenshot({ path: info.outputPath(`t${ms}.png`) });
  }
  await expect(screen(page).locator('.summary')).toHaveText('過關！第一關。得到 40 金幣，其中 20 在路上撿到。隊伍金幣總數 40。', { timeout: 10_000 });
  await expect(sum(page)).toHaveText('40');
  await expect(screen(page).locator('.card strong')).toHaveText(['+20', '+20']);
  const next = screen(page).getByRole('button', { name: '下一關' });
  await expect(next).toBeFocused();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('done.png') });
  for (const name of ['回到地圖', '再看一次', '下一關']) {
    await page.keyboard.press('Tab');
    await expect(screen(page).getByRole('button', { name })).toBeFocused();
  }
  await pressEnter(page);
  await expect(page.locator('#level-name')).toHaveText('第二關');
  await expect(screen(page)).toBeHidden();
  await page.click('#back');
  await expect(page.locator('#map-name'), '地圖上站在新的關卡').toHaveText('02 三叉路口');
  await page.click('#map-equip');
  await expect(page.locator('#purse')).toHaveText('金幣 40　鑰匙 0');
  expect(errors).toEqual([]);
  expect(missing).toEqual([]);
});

test('過關畫面：跳過動畫不會誤按、不重複發錢；重看不再跳出，重玩標示已領過', async ({ page }, info) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await enterLevel(page, 'v1-01');
  await page.click('#tools summary');
  await win(page);
  // 連點兩下：第一下跳過，第二下落在按鈕上也不執行
  const box = (await page.locator('#game').boundingBox())!;
  await page.mouse.dblclick(box.x + box.width * 0.42, box.y + box.height * 0.915);
  await expect(sum(page)).toHaveText('40');
  expect(await particles(page), '跳過後不殘留粒子').toBe(0);
  await page.waitForTimeout(500);
  await expect(screen(page), '沒有誤按離開').toBeVisible();
  await page.screenshot({ path: info.outputPath('skipped-1920.png') });

  await screen(page).getByRole('button', { name: '再看一次' }).click();
  await expect(screen(page)).toBeHidden();
  await expect(page.locator('#message')).toHaveText('完成目標！', { timeout: 20_000 });
  await page.waitForTimeout(300);
  await expect(screen(page), '重看不再跳出').toBeHidden();
  await expect(page.locator('#level-screen')).toHaveJSProperty('inert', false);

  await page.click('#run');
  await expect(screen(page)).toBeVisible({ timeout: 20_000 });
  await pressEnter(page, 'Space');
  await expect(screen(page).locator('h3')).toHaveText(['過關獎勵已領過','路上撿到已領過']);
  await expect(sum(page), '不再加錢').toHaveText('40');
  await expect(screen(page).locator('.summary')).toHaveText('過關！第一關。過關獎勵已經領過。隊伍金幣總數 40。');
  await page.waitForTimeout(450);
  await page.screenshot({ path: info.outputPath('claimed.png') });
  await pressEscape(page);
  await expect(screen(page)).toBeHidden();
  await expect(page.locator('#level-screen')).toBeVisible();

  // 動畫播到一半重新整理：獎勵已經存好，也不會重複
  await page.click('#back');
  await page.locator('#map-save').click();
  await page.click('#restart-game');
  await page.click('#restart-game');
  await page.getByRole('button', { name: '男勇者', exact: true }).click(); // 重新開始時再選一次勇者
  await page.click('#map-depart');
  await win(page);
  await page.waitForTimeout(900);
  await page.reload();
  await page.click('#map-equip');
  await expect(page.locator('#purse')).toHaveText('金幣 40　鑰匙 0');
  await expect(page.locator('#bag button')).toHaveCount(0);
});

test('過關畫面：寶箱另外列出，一起結算；減少動態時直接顯示結果', async ({ page }, info) => {
  // 正式關卡還沒有寶箱：測試時在第一關的路旁放一個
  await page.route('**/assets/index-*.js', async (route) => {
    const file = new URL(`../../${process.env.PAGE_DIR ?? 'dist-v1.2'}/assets/${route.request().url().split('/').pop()}`, import.meta.url);
    const body = (await readFile(file, 'utf8')).replace(/id:(["'`])v1-01\1,[^\]]*\]/, (text) => text.replace('id:', 'chests:[{id:"a",x:4,y:4}],id:')
      .replace(/(###\.{3}####(["'`]),\2)##########/, '$1####.#####'));
    expect(body).toMatch(/chests:\[\{id:"a",x:4,y:4\}\],id:.v1-01.[^\]]*####\.#####/);
    await route.fulfill({ body, contentType: 'text/javascript' });
  });
  await withSave(page, { owned: [], worn: { body: 'body_cloth' }, gold: 20, keys: 1 });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enterLevel(page, 'v1-01');
  await page.click('#tools summary');
  await win(page, 'hero.moveRight()\nhero.openChest(hero.findItem())\nhero.moveRight()');
  await expect(sum(page), '不播動畫').toHaveText('560', { timeout: 300 });
  const still = async () => [await screen(page).locator('.rays').evaluate((el) => el.style.rotate), await particles(page)];
  const now = await still();
  await page.waitForTimeout(2200);
  expect(await still(), '減少動態時沒有光芒轉動與粒子').toEqual(now);
  expect(now[1]).toBe(0);
  await expect(screen(page).locator('h3')).toHaveText(['過關獎勵', '路上撿到', '寶箱所得']);
  await expect(screen(page).locator('.card strong')).toHaveText(['+20', '+20', '+500']);
  await expect(screen(page).locator('.summary')).toHaveText('過關！第一關。得到 540 金幣，其中 500 來自寶箱，其中 20 在路上撿到。隊伍金幣總數 560。');
  await page.screenshot({ path: info.outputPath('chest.png') });
  await screen(page).getByRole('button', { name: '回到地圖' }).click();
  await expect(page.locator('#map-screen')).toBeVisible();
  await page.click('#map-equip');
  await expect(page.locator('#purse')).toHaveText('金幣 560　鑰匙 0');
});

test('過關畫面：有動畫時，寶箱與過關獎勵的數字分開跑', async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await enterLevel(page, 'test-09');
  await win(page, 'hero.moveRight(3)\nhero.openChest(hero.findItem())\nhero.attackEnemy(hero.findNearest())\nhero.moveRight()\nhero.moveUp()\nhero.moveRight()');
  await expect(screen(page).locator('h3'), '測試場只顯示寶箱').toHaveText(['寶箱所得']);
  await expect(sum(page)).toHaveText('500', { timeout: 10_000 });
  await expect(screen(page).getByRole('button', { name: '下一關' })).toBeHidden();
  await page.screenshot({ path: info.outputPath('trial.png') });
});

test('第八關錢袋首次與再戰', async ({page}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await withSave(page, { cleared: ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07'], owned: ['sword_wood'], worn: { body: 'body_cloth', main: 'sword_wood' } });
  await enterLevel(page, 'v1-08');
  await pressEscape(page);
  await typeCode(page, 'hero.attackEnemy("Taro")\n'.repeat(2) + 'hero.attackEnemy("Momo")\n'.repeat(2) + 'hero.attackEnemy("Bruno")\n'.repeat(8) + 'hero.moveUp()\nhero.moveRight(7)');
  for (const turn of ['首次', '再戰']) {
    await page.click('#run');
    await expect(screen(page).or(page.locator('#dialogue')).filter({visible:true}).first()).toBeVisible({timeout:30000});
    if (await page.locator('#dialogue').isVisible()) await pressEscape(page);
    await expect(screen(page)).toBeVisible({timeout:30000});
    for (const [width,height] of [[1366,768],[1440,720]]) {
      await page.setViewportSize({width,height});
      await page.waitForTimeout(350);
      await expect(screen(page).locator('h3').filter({hasText:'敵人掉落'})).toHaveText(turn==='首次'?'敵人掉落':'敵人掉落已領過');
      await expect(screen(page)).toContainText('大哥布林的錢袋');
      await page.screenshot({path:'../../Codex_1227_截圖/1_後_8_'+turn+width+'.png'});
    }
    await expect(sum(page)).toHaveText('220');
    await pressEscape(page);
  }
});

import { ROAD_PROGRAMS } from './thief-road.programs.ts';
const DONE = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a', 'v1-13a'];
const road = (n: number) => Array.from({ length: n }, (_, i) => `v1-thief-${i + 1}`);
/** 魔法師與盜賊都加入了，盜賊過了前幾關 */
function party(stages: number, job = 'thief', extra: Record<string, unknown> = {}): Record<string, unknown> {
  const own = (cleared: string[], worn: Record<string, string>) => ({ worn, codes: {}, passed: {}, cleared });
  const dress = { body: 'body_cloth', main: 'dagger', accessory1: 'amulet_adventurer' };
  return {
    version: 10, perfect: [], gifts: [], talks: {}, cleared: [...DONE, ...road(stages)], seen: [...DONE, ...road(6)], gold: 100, job,
    owned: ['sword_wood', 'amulet_adventurer', 'glasses_near', 'shoes_normal', 'dagger', 'staff_wood', 'gloves_leather'],
    events: ['village-arrived', 'village-elder', 'castle-king', 'tower-story', 'reminded-thief', 'reminded-mage'],
    members: { hero: own(DONE, { body: 'body_cloth', main: 'sword_wood' }), mage: own([], { body: 'body_cloth', main: 'staff_wood' }), thief: own(road(stages), dress) }, ...extra,
  };
}

test('盜賊之路第五關，警報存錢筒與飛翔鞋各領一次',async({page},info)=>{
  test.setTimeout(150_000);
  await page.emulateMedia({reducedMotion:'reduce'});
  await withSave(page,party(4));
  await enterLevel(page,'v1-thief-5');
  await typeCode(page,ROAD_PROGRAMS[5]!);
  let balance = '';
  for (const again of [false,true]) {
    await page.click('#run');
    await expect(page.locator('#dialogue:visible')).toContainText('警告！',{timeout:40000});
    await pressEscape(page);
    await expect(screen(page)).toBeVisible({timeout:40000});
    await expect(screen(page)).toContainText('飛翔鞋');
    await expect(screen(page).locator('h3').filter({hasText:'存錢筒'})).toHaveText(again?'存錢筒已領過':'存錢筒');
    if (again) await expect(sum(page)).toHaveText(balance);
    else balance = await sum(page).innerText();
    await expect(page.locator('#reward-screen .summary')).not.toBeEmpty({timeout:15000});
    await page.waitForTimeout(400);
    await page.screenshot({path:info.outputPath(again?'again.png':'first.png')});
    await pressEscape(page);
  }
});
