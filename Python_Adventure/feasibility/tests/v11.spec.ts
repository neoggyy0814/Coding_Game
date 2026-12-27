import { expect, test, type Page } from '@playwright/test';
import { closeReward, enterLevel, openGame, typeCode, withSave, skipTalk } from './helpers.ts';

const seek = (page: Page, tick: number) => page.locator('#seek').evaluate((el: HTMLInputElement, t) => { el.value = String(t); el.dispatchEvent(new Event('input')); }, tick);
const last = async (page: Page) => Number(await page.locator('#seek').getAttribute('max'));
/** 執行並等到停下來 */
async function run(page: Page, code: string): Promise<void> {
  await typeCode(page, code);
  await page.click('#run');
  await expect(page.locator('#stop')).toBeVisible();
  await expect(page.locator('#run')).toBeVisible({ timeout: 60_000 });
}
/** 畫面最上緣的圖案，用來分辨鏡頭有沒有拉近 */
const picture = (page: Page) => page.locator('#stage').evaluate((el: HTMLCanvasElement) => [...el.getContext('2d')!.getImageData(0, 0, 1280, 60).data].reduce((sum, v, i) => (sum * 31 + v * (i % 7)) % 1e9, 7));

const WEAR = { hero: { body: 'body_cloth' }, warrior: { body: 'body_cloth', main: 'sword_wood' }, archer: { body: 'body_cloth', main: 'bow_short', off: 'arrow_wood' }, thief: { body: 'body_cloth', main: 'dagger' }, monk: { body: 'body_cloth', main: 'staff_wood' } };
for (const [job, name] of [['hero', '勇者'], ['warrior', '戰士'], ['archer', '弓箭手'], ['thief', '盜賊'], ['monk', '僧侶']] as const) test(`倒下：${name}有倒下動作與說明，再試一次回到開始`, async ({ page }, info) => {
  const members = { hero: { worn: WEAR.hero, codes: {}, cleared: [] }, [job]: { worn: WEAR[job], codes: {}, cleared: [] } };
  await withSave(page, { events: ['village-elder', 'goblin-hunt', 'village-tavern', 'castle-king'], cleared: ['v1-08'], seen: ['v1-09c-5'], job, members });
  await enterLevel(page, 'v1-09c-5');
  await run(page, 'hero.moveRight()\nwhile True:\n    hero.waitMoment()');
  const fallen = page.locator('#fallen');
  await expect(fallen).toBeVisible();
  await expect(fallen.locator('h2')).toHaveText(`${name}倒下了`);
  await expect(page.locator('#health-value')).toHaveText('0');
  await page.waitForTimeout(700);
  await page.screenshot({ path: info.outputPath(`fallen-${job}.png`) });
  await fallen.getByRole('button', { name: '再試一次' }).click();
  await expect(fallen).toBeHidden();
  await expect(page.locator('#health-value')).not.toHaveText('0');
  await expect(page.locator('.cm-content')).toBeFocused();
  expect(await page.locator('.cm-content').textContent(), '程式碼不變').toContain('hero.waitMoment()');
});

test('停下來回到全地圖：程式結束、按停止、出錯都一樣', async ({ page }, info) => {
  await withSave(page, { cleared: ['v1-08'], seen: ['v1-09a'] });
  await enterLevel(page, 'v1-09a');
  await page.waitForTimeout(500);
  const full = await picture(page);
  for (const [name, code] of [['end', ''], ['error', '\nhero.nothing()']] as const) {
    await run(page, `hero.moveRight(3)\nenemy = hero.findNearest()\nhero.attackEnemy(enemy)${code}`);
    await page.waitForTimeout(700);
    await page.locator('#stage').screenshot({ path: info.outputPath(`${name}.png`) });
    expect(await picture(page), name).toBe(full);
  }
  await page.click('#run');
  await expect.poll(() => picture(page), { timeout: 20_000, intervals: [100] }).not.toBe(full);
  await page.waitForTimeout(500);
  await page.click('#stop');
  await page.waitForTimeout(700);
  expect(await picture(page), '按停止').toBe(full);
});

/** 打倒看得到的敵人，再做別的 */
const HUNT = 'enemy = hero.findNearest()\nwhile enemy:\n    if hero.distanceTo(enemy) > 1:\n        if enemy.y > hero.y:\n            hero.moveDown()\n        elif enemy.y < hero.y:\n            hero.moveUp()\n        else:\n            hero.moveRight()\n    else:\n        hero.attackEnemy(enemy)\n    enemy = hero.findNearest()\n';

test('錢袋：站到掉落的地方就撿起來高舉；沒去撿的，過關時一起撿', async ({ page }, info) => {
  await withSave(page, { events: ['village-elder', 'goblin-hunt', 'goblin-hunt-1', 'goblin-hunt-2', 'goblin-hunt-3', 'goblin-hunt-4'], cleared: ['v1-08'], seen: ['v1-09c-5'], worn: { body: 'body_knight', main: 'sword_holy', off: 'shield_knight' } });
  await enterLevel(page, 'v1-09c-5');
  for (const [name, code] of [['walk', 'hero.moveRight()\nhero.waitMoment(2)\nhero.moveDown(2)'], ['skip', 'hero.moveDown(2)\nhero.moveRight()']] as const) {
    await run(page, `${HUNT}${code}`);
    if (name === 'walk') await skipTalk(page); // 第一次過關才說話
    await closeReward(page);
    const end = await last(page);
    for (const back of [70, 60, 50, 40, 30, 20, 10, 0]) {
      await seek(page, end - back);
      await page.waitForTimeout(back === 70 ? 600 : 80);
      await page.locator('#stage').screenshot({ path: info.outputPath(`${name}-${70 - back}.png`) });
    }
  }
});

test('裝備寶箱：停在旁邊打開、高舉裝備，不再彈開', async ({ page }, info) => {
  await withSave(page, { cleared: ['v1-08'], seen: ['v1-09a'], worn: { body: 'body_knight', main: 'sword_holy', off: 'shield_knight', glasses: 'glasses_near' } });
  await enterLevel(page, 'v1-09a');
  await run(page, `${HUNT}hero.moveRight(9)`);
  await skipTalk(page);
  await closeReward(page);
  const end = await last(page);
  for (const back of [46, 42, 38, 34, 30, 26, 20, 0]) {
    await seek(page, end - back);
    await page.waitForTimeout(back === 46 ? 600 : 80);
    await page.locator('#stage').screenshot({ path: info.outputPath(`gear-${46 - back}.png`) });
  }
});

test('存檔：各舊版皆不讀取也不覆蓋', async ({page})=>{
  const keys=['python-adventure-save','python-adventure-save-1.1','python-adventure-save-1.2'];
  const old=keys.map((_,i)=>JSON.stringify({game:'python-adventure',version:9+i,hero:'hero',gold:50+i}));
  await page.addInitScript(({keys,old})=>{if(window===top) keys.forEach((key,i)=>{if(!localStorage.getItem(key)) localStorage.setItem(key,old[i]!);});},{keys,old});
  await page.goto('./');
  await expect(page.locator('#choose-screen')).toBeVisible();
  await page.getByRole('button',{name:'女勇者'}).click();
  await expect(page.locator('#map-screen')).toBeVisible();
  await openGame(page);
  expect(await page.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),keys)).toEqual(old);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('python-adventure-save-1.3')!))).toMatchObject({hero:'heroine',gold:0,cleared:[]});
});

test('存檔：使用本版進度過關，V1.0 的那一份不變', async ({ page }) => {
  await withSave(page, { gold: 77, cleared: ['v1-01'] });
  await openGame(page);
  const read = (key: string) => page.evaluate((k) => localStorage.getItem(k), key);
  await page.evaluate(()=>localStorage.setItem('python-adventure-save','舊版'));
  const old = await read('python-adventure-save');
  expect(JSON.parse((await read('python-adventure-save-1.3'))!)).toMatchObject({ gold: 77, cleared: ['v1-01'] });
  await enterLevel(page, 'v1-02');
  await run(page, 'hero.moveRight(9)');
  await page.reload();
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  expect(await read('python-adventure-save')).toBe(old);
  expect(JSON.parse((await read('python-adventure-save-1.3'))!).gold).toBeGreaterThanOrEqual(77);
});

test('消耗品：背包與技能欄都有，顯示剩餘數量與範例；用完時背包不顯示、技能欄變灰；煙霧彈只有盜賊看得到', async ({ page }, info) => {
  const members = { hero: { worn: { body: 'body_cloth' }, codes: {}, cleared: [] }, thief: { worn: { body: 'body_cloth', main: 'dagger' }, codes: {}, cleared: [] } };
  await withSave(page, { cleared: ['v1-08'], keys: 3, potions: { health: 1, mana: 0, smoke: 2 }, members });
  await openGame(page);
  await page.click('#map-equip');
  const bag = page.locator('#bag');
  await expect(bag.locator('[data-supply]')).toHaveCount(3);
  await page.locator('#bag-tabs').getByRole('button', { name: '消耗品' }).click();
  await bag.getByRole('button', { name: '鑰匙，3 個' }).hover();
  await expect(page.locator('#item-detail strong')).toHaveText('鑰匙');
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('bag.png') });
  await page.click('#equip-back');
  await enterLevel(page, 'v1-01');
  await page.click('#skills-button');
  const row = (id: string) => page.locator(`#skill-list [data-supply="${id}"]`);
  await expect(row('key')).toContainText('剩 3 個');
  await expect(row('key').locator('code')).toHaveText('chest = hero.findItem()\nhero.openChest(chest)');
  await expect(row('potion_mana')).toContainText('剩 0 個');
  await expect(row('potion_mana')).toHaveClass(/empty/);
  await expect(row('smoke_bomb'), '勇者不能用').toHaveCount(0);
  await row('potion_mana').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('skills.png') });
});

test('地圖與按鈕：9C 周圍的數字標出完成幾次，未滿五次不打勾；回到村莊的按鈕在同一個位置', async ({ page }, info) => {
  const events = ['village-arrived', 'village-elder', 'goblin-hunt', 'goblin-hunt-1', 'goblin-hunt-2'];
  await withSave(page, { cleared: Array.from({ length: 8 }, (_, i) => `v1-0${i + 1}`), events: [...events, 'village-tavern'] });
  await openGame(page);
  const node = page.locator('.map-node.hunt');
  await expect(node.locator('.name')).toHaveText('9C 討伐哥布林');
  const stops = page.locator('.map-stop').filter({ visible: true });
  await expect(stops).toHaveText(['1', '2', '3', '4', '5']);
  expect(await stops.evaluateAll((all) => all.map((el) => el.className.split(' ')[1]))).toEqual(['done', 'done', 'now', 'later', 'later']);
  for (const box of await stops.evaluateAll((all) => all.map((el) => { const { width, height } = el.getBoundingClientRect(); return Math.min(width, height); }))) expect(box).toBeGreaterThanOrEqual(28);
  await expect(stops.nth(4)).toBeDisabled();
  await expect(node).not.toHaveClass(/done/);
  await page.screenshot({ path: info.outputPath('map-2.png') });

  await page.click('#map-depart');
  await expect(page.locator('#village-screen')).toBeVisible();
  const place = await page.locator('#village-back').boundingBox();
  for (const [name, screen, back] of [['商店', '#shop-screen', '#shop-back'], ['酒館', '#tavern-screen', '#tavern-back']] as const) {
    await page.locator('#village-screen').getByRole('button', { name, exact: true }).click();
    await expect(page.locator(screen)).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(back)).toHaveText('回到村莊');
    expect(await page.locator(back).boundingBox(), name).toEqual(place);
    await page.waitForTimeout(400);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
    await page.click(back);
  }
  await page.locator('#village-screen').getByRole('button', { name: /告示/ }).click();
  await page.waitForTimeout(3500);
  await page.screenshot({ path: info.outputPath('board.png') });
});

test('地圖：9C 五次都完成就打勾變綠', async ({ page }, info) => {
  await withSave(page, { cleared: Array.from({ length: 8 }, (_, i) => `v1-0${i + 1}`), events: ['village-elder', 'goblin-hunt', 1, 2, 3, 4, 5].map((n) => (typeof n === 'number' ? `goblin-hunt-${n}` : n)) });
  await openGame(page);
  const node = page.locator('.map-node.hunt');
  await expect(node).toHaveClass(/done/);
  await expect(node.locator('.name')).toHaveText('9C 討伐哥布林');
  await expect(page.locator('.map-stop.done')).toHaveCount(5);
  await page.screenshot({ path: info.outputPath('map-5.png') });
  await page.locator('.map-stop').filter({ visible: true }).nth(1).click();
  await expect(page.locator('#program-status'), '沒有留下程式時說明').toHaveText('這一次沒有留下程式。');
});

const SHIELDS = [['shield_wood', '木盾'], ['shield_iron', '鐵盾'], ['shield_knight', '騎士盾']] as const;
for (const who of ['hero', 'heroine'] as const) test(`舉盾：${who} 四個方向與三種盾`, async ({ page }, info) => {
  await withSave(page, { hero: who, cleared: ['v1-08'], worn: { body: 'body_cloth', main: 'sword_wood', off: 'shield_wood' } });
  await openGame(page);
  for (const [id, name] of SHIELDS) {
    await enterLevel(page, 'test-01', id === 'shield_wood' ? [] : [name]);
      // 往四個方向走一步再舉盾，最後連舉兩次
    await run(page, ['Right', 'Left', 'Down', 'Up'].map((way) => `hero.move${way}()\nhero.shieldBlock()`).join('\n') + '\nhero.shieldBlock()');
    for (const tick of [11, 12, 14, 16, 30, 38, 40, 41, 52, 60, 78, 81, 95, 119, 122, 140, 158, 160, 162, 180]) {
      await seek(page, tick);
      await page.waitForTimeout(60);
      await page.locator('#stage').screenshot({ path: info.outputPath(`${id}-${tick}.png`) });
    }
    await page.click('#back');
  }
});

test('舉盾：戰士擋下哥布林，抬好盾才被打到，連續舉盾不重新蹲下', async ({ page }, info) => {
  const members = Object.fromEntries(['hero', 'warrior'].map((id) => [id, { worn: { body: 'body_cloth', main: 'sword_wood', off: 'shield_iron' }, codes: {}, cleared: [] }]));
  await withSave(page, { cleared: ['v1-08'], events: ['village-elder', 'goblin-hunt', 'village-tavern'], job: 'warrior', members });
  await enterLevel(page, 'v1-09c-1');
  await run(page, 'for i in range(4):\n    enemy = hero.findNearest()\n    hero.lookAt(enemy)\n    hero.shieldBlock()');
  const end = await last(page);
  for (let tick = 0; tick <= end; tick += 4) {
    await seek(page, tick);
    await page.waitForTimeout(50);
    await page.locator('#stage').screenshot({ path: info.outputPath(`block-${tick}.png`) });
  }
});

test('滾輪縮放：以滑鼠為中心、可拖曳、不超出地圖；停止回全地圖，重新執行恢復自動', async ({ page }, info) => {
  await withSave(page, { cleared: ['v1-08'], seen: ['v1-09a'], worn: { body: 'body_cloth', main: 'sword_wood' } });
  await enterLevel(page, 'v1-09c-1');
  const stage = page.locator('#stage');
  const box = (await stage.boundingBox())!;
  const shot = (name: string) => stage.screenshot({ path: info.outputPath(`${name}.png`) });
  const full = await picture(page);
  const middle = [box.x + box.width / 2, box.y + box.height / 2] as const;

  await page.mouse.move(...middle);
  await page.mouse.wheel(0, -100);
  await expect(stage).toHaveClass(/zoomed/);
  await shot('in-1');
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, -100);
  await page.waitForTimeout(100);
  await shot('in-max');
  // 往右下拖到底：停在地圖的左上角，不露出外面
  for (let i = 0; i < 4; i++) {
    await page.mouse.move(...middle);
    await page.mouse.down();
    await page.mouse.move(middle[0] + 200, middle[1] + 150, { steps: 5 });
    await page.mouse.up();
  }
  await shot('corner');
  // 滾回最遠就是整張地圖，再滾也不會更小
  for (let i = 0; i < 14; i++) await page.mouse.wheel(0, 100);
  await expect(stage).not.toHaveClass(/zoomed/);
  expect(await picture(page)).toBe(full);

  // 播放中動過就不再自動拉近，暫停時回全地圖
  await typeCode(page, 'while True:\n    enemy = hero.findNearest()\n    hero.attackEnemy(enemy)\n    hero.waitMoment(1)');
  await page.click('#run');
  await expect(page.locator('#seek')).toBeEnabled({ timeout: 40_000 });
  await page.waitForTimeout(1500);
  await page.mouse.move(...middle);
  await page.mouse.wheel(0, -200);
  await expect(stage).toHaveClass(/zoomed/);
  await shot('playing');
  for (let i = 0; i < 14; i++) await page.mouse.wheel(0, 100);
  await page.waitForTimeout(1000);
  await expect(stage, '這次執行不再自動拉近').not.toHaveClass(/zoomed/);
  await shot('stays-full');
  await page.mouse.wheel(0, -300);
  await expect(stage).toHaveClass(/zoomed/);
  await page.click('#stop');
  await expect(stage, '停止後回全地圖').not.toHaveClass(/zoomed/);
  // 重新執行：又會自動拉近
  await page.click('#run');
  await expect(stage).toHaveClass(/zoomed/, { timeout: 40_000 });
});

test('滾輪縮放：已在最遠時往外滾會捲動頁面，往內滾不會；觸控兩指縮放、一指拖曳', async ({ page, context }, info) => {
  await page.setViewportSize({ width: 1100, height: 500 });
  await withSave(page, { cleared: ['v1-08'] });
  await enterLevel(page, 'v1-09c-1');
  const stage = page.locator('#stage');
  await page.evaluate(() => { document.body.style.minHeight = '2000px'; });
  await stage.hover();
  const top = () => page.evaluate(() => document.scrollingElement!.scrollTop);
  const start = await top();
  await page.mouse.wheel(0, 60);
  await expect.poll(top).toBeGreaterThan(start);
  await page.waitForTimeout(300);
  const here = await top();
  await page.mouse.wheel(0, -100);
  await expect(stage).toHaveClass(/zoomed/);
  expect(await top()).toBe(here);
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 40);
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(300);
  await expect(stage).not.toHaveClass(/zoomed/);

  const box = (await stage.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + Math.min(box.height, 400) / 2];
  const cdp = await context.newCDPSession(page);
  const touch = (type: string, points: number[][]) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: points.map(([px, py], id) => ({ x: px!, y: py!, id })) });
  await touch('touchStart', [[x - 30, y], [x + 30, y]]);
  for (let d = 35; d <= 60; d += 5) await touch('touchMove', [[x - d, y], [x + d, y]]);
  await touch('touchEnd', []);
  await expect(stage).toHaveClass(/zoomed/);
  await stage.screenshot({ path: info.outputPath('pinch.png') });
  const before = await picture(page);
  await touch('touchStart', [[x, y]]);
  for (let d = 10; d <= 200; d += 20) await touch('touchMove', [[x + d, y + d / 2]]);
  await touch('touchEnd', []);
  await page.waitForTimeout(100);
  expect(await picture(page)).not.toBe(before);
});
