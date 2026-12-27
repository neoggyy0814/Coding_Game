import { expect, test } from '@playwright/test';
import { openGame, withSave, skipTalk, pressEnter } from './helpers.ts';

const EIGHT = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08'];
const TO_CASTLE = [...EIGHT, 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a'];
const SAVE = { cleared: TO_CASTLE, seen: TO_CASTLE, owned: ['sword_wood', 'amulet_adventurer'], worn: { body: 'body_cloth', main: 'sword_wood' }, gold: 900, events: ['village-arrived', 'village-elder'] };

test('過了巨魔的城門才能進城堡，地圖上看得到原因', async ({ page }) => {
  await withSave(page, { ...SAVE, cleared: TO_CASTLE.slice(0, -1) });
  await openGame(page);
  await page.locator('#map-clip').focus();
  const castle = page.locator('.map-node.castle');
  await expect(castle).toBeVisible();
  await expect(castle).toHaveClass(/locked/);
  await castle.click();
  await expect(page.locator('#map-objective')).toHaveText('過了第十二關 A才能進去。');
  await expect(page.locator('#map-depart')).toBeDisabled();
});

test('城堡：地圖點城堡走進大廳，見國王、逛商店，從大門回地圖', async ({ page }, info) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await page.setViewportSize({ width: 1440, height: 756 });
  await withSave(page, SAVE);
  await openGame(page);
  const talk = page.locator('#dialogue');
  const hall = page.locator('#castle-screen');
  const place = (id: string) => hall.locator(`[data-place=${id}]`);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!));
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await expect(page.locator('#map-depart')).toHaveText('進入城堡');
  await expect(page.locator('#map-objective')).toContainText('國王住的城堡');
  await shot('castle-map');
  await page.click('#map-depart');
  await expect(hall).toBeVisible();
  await expect(hall.locator('.goal')).toHaveText('去見國王。');
  await page.waitForTimeout(300);
  await shot('castle-enter');
  await place('king').click();
  await expect(talk).toContainText('打敗巨魔的就是你？', { timeout: 20_000 });
  await shot('castle-king');
  await pressEnter(page);
  await expect(talk).toContainText('國王也走後門');
  await expect(place('monk')).toBeHidden();
  await pressEnter(page);
  await pressEnter(page);
  await expect(talk).toContainText('偷偷探出頭來');
  await page.waitForTimeout(700);
  await shot('castle-peek');
  await pressEnter(page);
  await expect(talk).toContainText('只在盆栽上試過');
  await page.waitForTimeout(900);
  await shot('castle-monk');
  // 先不答應：僧侶留在城堡，隨時可以再談
  await skipTalk(page);
  await expect(talk).toContainText('我更不想只站在旁邊看');
  await shot('king-options');
  await talk.getByRole('button', { name: '再想想' }).click();
  await expect(talk).toContainText('不急，這孩子會在這裡等你。');
  await pressEnter(page);
  await expect(talk).toBeHidden();
  expect((await saved()).members.monk).toBeUndefined();

  await place('stall').click();
  const shop = page.locator('#shop-screen');
  await expect(shop).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#shop-back')).toContainText('回到城堡');
  // 還沒有同伴：共用的 9 樣，加上勇者能用的 6 樣
  await expect(shop.locator('.goods button')).toHaveCount(13);
  await expect(shop.locator('.goods')).not.toContainText('長弓');
  await shot('castle-shop');
  await shop.locator('[data-good=head_iron]').click();
  await shop.locator('.deal button').first().click();
  await shop.locator('.deal [data-act]').first().click();
  await expect(shop.locator('.gold')).toHaveText('750');
  await page.click('#shop-back');
  await expect(hall).toBeVisible();
  await place('gate').click();
  await expect(page.locator('#map-screen')).toBeVisible({ timeout: 20_000 });

  // 重新整理後不重演，再談就能一起走
  await page.reload();
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  expect((await saved()).events).toContain('castle-king');
  expect(problems).toEqual([]);
});

test('僧侶加入：答應後換上場，由 9B 接續，城堡商店多出僧侶的裝備；匯出匯入後都在', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await withSave(page, { ...SAVE, events: [...SAVE.events, 'castle-king', 'tower-story'] });
  await openGame(page);
  const talk = page.locator('#dialogue');
  const hall = page.locator('#castle-screen');
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!));
  await page.locator('#jump').count();
  const castle = page.locator('.map-node.castle');
  await page.locator('#map-clip').focus();
  for (let n = 0; n < 30 && !await castle.isVisible(); n++) await page.keyboard.press(n < 12 ? 'ArrowUp' : 'ArrowDown');
  await castle.click();
  await expect(hall).toBeVisible({ timeout: 20_000 });
  await hall.locator('[data-place=monk]').click();
  await expect(talk).toContainText('我更不想只站在旁邊看', { timeout: 20_000 });
  await talk.getByRole('button', { name: '那就一起走吧！' }).click();
  const gift = hall.locator('.gift').first();
  await expect(gift).toContainText('僧侶加入了！');
  await expect(gift).toContainText('得到木法杖。');
  await page.waitForTimeout(700);
  await page.screenshot({ path: info.outputPath('monk-join.png') });
  await pressEnter(page);
  await expect(talk).toContainText('現在就換我上場嗎？');
  await talk.getByRole('button', { name: '換上場' }).click();
  await expect(talk).toContainText('僧侶上場了！從 9B 開始。');
  await pressEnter(page);
  await pressEnter(page);
  await expect(talk).toBeHidden();
  expect((await saved()).members.monk.worn).toEqual({ body: 'body_cloth', main: 'staff_wood', accessory1: 'amulet_adventurer' });
  // 加入後的國王與僧侶
  await hall.locator('[data-place=king]').click();
  await expect(page.locator('#quest-board')).toContainText('廚房的守衛', { timeout: 20_000 });
  await page.locator('#quest-board').getByRole('button', { name: '離開' }).click();
  // 僧侶上場時是他在走動，原地不再站一位；換回勇者後，走到旁邊仍可以換他上場
  await expect(hall.locator('[data-place=monk]')).toBeHidden();
  await page.click('#castle-member');
  await page.click('#castle-swap [data-job=hero]');
  await hall.locator('[data-place=monk]').click();
  await talk.getByRole('button', { name: '換上場' }).click({ timeout: 20_000 });
  await expect(page.locator('#castle-member')).toContainText('僧侶');
  await hall.locator('[data-place=stall]').click();
  await expect(page.locator('#shop-screen .goods button')).toHaveCount(19, { timeout: 20_000 });
  await page.click('#shop-back');
  await page.click('#castle-back');
  await page.reload();
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await expect(page.locator('#map-member')).toContainText('僧侶');
  expect((await saved()).job).toBe('monk');
  await page.screenshot({ path: info.outputPath('monk-map.png') });
});

for (const [name, town] of [['城堡', 'castle'], ['村莊', 'village']] as const) test(`從地圖走進${name}：圖已經先載入好，人物都在，可以說話`, async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.setViewportSize({ width: 1440, height: 756 });
  await withSave(page, name === '城堡' ? SAVE : { ...SAVE, cleared: EIGHT, seen: EIGHT, events: ['village-arrived'] });
  await openGame(page);
  await expect(page.locator('#map-depart')).toHaveText(`進入${name}`);
  await page.click('#map-equip'); // 回到地圖時會先載入站著的地方
  await page.click('#equip-back');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  await page.click('#map-return'); // 往回走一關，再走過去
  await page.waitForTimeout(1500);
  await page.locator(`.map-node.${town}`).evaluate((el: HTMLElement) => el.click());
  await expect(page.locator(`#${town}-screen`)).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  expect(problems).toEqual([]);
  await page.locator(`#${town}-screen [data-place=${town === 'castle' ? 'king' : 'elder'}]`).click();
  await expect(page.locator('#dialogue')).toBeVisible({ timeout: 20_000 });
});

for(const town of ['village','castle']) test('新商品逐件購買並核對已擁有 '+town,async({page},info)=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await withSave(page,{...SAVE,version: 12,gold:6500,events:[...SAVE.events,'castle-king','tower-story']});
  await openGame(page);
  await page.locator('.map-node.'+town).evaluate((e:HTMLElement)=>e.click());
  await page.locator('#'+town+'-screen [data-place='+(town==='castle'?'stall':'shop')+']').click();
  const shop=page.locator('#shop-screen');
  const goods=town==='castle'?['gloves_timer','head_iron','head_knight']:['amulet_guard'];
  await expect(shop.locator('[data-good=glasses_mystic],[data-good=gloves_magic],[data-good=scroll_teleport]')).toHaveCount(0);
  for(const id of goods){
    const button=shop.locator('[data-good='+id+']');
    await button.click();
    await shop.locator('.deal button').first().click();
    await shop.locator('[data-act=confirm]').click();
    await expect(button).toContainText('已擁有');
  }
  await expect(shop.locator('.gold')).toHaveText(town==='castle'?'5250':'6100');
  await page.screenshot({path:info.outputPath('goods.png')});
});
