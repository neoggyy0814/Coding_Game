import { lit, towerCode } from './tower.programs.ts';
import { probe, started, quiet, sounds } from './voice-probe.ts';
import { expect, test, type Page } from '@playwright/test';
import { closeReward, openGame, skipTalk, typeCode, withSave, pressEnter } from './helpers.ts';

const DONE = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a', 'v1-13a'];
const talk = (page: Page) => page.locator('#dialogue');
const errorsOf = (page: Page) => { const list: string[] = []; page.on('pageerror', (e) => list.push(e.message)); return list; };
async function jump(page: Page, to: string, job?: string): Promise<void> {
  if (await page.locator('#tools').getAttribute('open') === null) await page.click('#tools summary');
  await page.selectOption('#jump-to', { label: to });
  if (job) await page.selectOption('#jump-job', job);
  await page.click('#jump-go');
  await expect(page.locator('#test-bar')).toBeVisible({ timeout: 20_000 });
}

test('第 14A 關：魔法師加入後出現，迷霧裡用照明術；過關後接到第 15A 關', async ({ page }, info) => {
  const problems = errorsOf(page);
  const worn = { body: 'body_knight', main: 'sword_wood', off: 'scroll_light', gloves: 'gloves_leather' };
  await withSave(page, {
    version: 12, perfect: [], gifts: [], talks: {}, cleared: DONE, seen: DONE, gold: 100, owned: ['sword_wood', 'sword_knight', 'body_knight', 'staff_wood', 'gloves_leather', 'glasses_near', 'scroll_light', 'amulet_adventurer', 'shoes_normal'],
    events: ['village-arrived', 'village-elder', 'castle-king', 'tower-story'],
    members: { hero: { worn, codes: {}, cleared: DONE }, mage: { worn: { body: 'body_cloth', main: 'staff_wood' }, codes: {}, cleared: [] } },
  });
  await openGame(page);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('map.png') });
  await expect(page.locator('.map-node', { hasText: '停不下來的魔像' })).toBeHidden();
  await page.locator('.map-node', { hasText: '停電的魔法塔' }).evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await expect(talk(page)).toContainText('魔力都被草莓吸走了', { timeout: 20_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('dark.png') });
  await skipTalk(page);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, towerCode(lit));
  await page.click('#run');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath('light.png') });
  await expect(talk(page)).toContainText('一枚力量戒指', { timeout: 60_000 });
  await skipTalk(page);
  await expect(page.locator('#reward-screen')).toContainText('力量戒指');
  await expect(page.locator('#reward-screen').getByRole('button', { name: '下一關' })).toBeVisible();
  await closeReward(page);
  await page.click('#back');
  await page.locator('.map-node', { hasText: '停不下來的魔像' }).evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#map-name')).toContainText('停不下來的魔像');
  await expect(page.locator('#map-depart')).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('top.png') });
  await expect(page.locator('#ending-screen')).toBeHidden();
  expect(problems).toEqual([]);
});

test('結局：選錯草莓變大，選對後走完派對與過關', async ({ page }, info) => {
  const problems = errorsOf(page);
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await openGame(page);
  await probe(page);
  await jump(page, '結局');
  const screen = page.locator('#ending-screen');
  await expect(screen).toBeVisible();
  await expect(talk(page)).toContainText('比房間還大的草莓', { timeout: 20_000 });
  await page.waitForTimeout(700);
  await shot('berry');
  await pressEnter(page);
  const berry = async () => (await screen.locator('.berry').boundingBox())!.height;
  const small = await berry();
  await screen.getByRole('button', { name: 'print("好吃")' }).click();
  await expect(screen.locator('.spell p')).toContainText('草莓又變大了');
  await expect.poll(berry).toBeGreaterThan(small * 1.1);
  await screen.getByRole('button', { name: '草莓 = 草莓 + 100' }).click();
  await page.waitForTimeout(700);
  await shot('bigger');
  await screen.getByRole('button', { name: 'break' }).click();
  await expect(screen.locator('.spell pre')).toContainText('        break');
  await expect(talk(page)).toContainText('大史萊姆變回小史萊姆', { timeout: 10_000 });
  await page.waitForTimeout(500);
  await shot('gate');
  const lines = ['請進。記得擦鞋。', '大家一起吃！', '國王您咬到舌頭了？', '別動！我來治療！', '原來我的恢復術不只盆栽有效！', '不好意思，這些錢還給你。', '好像沒那麼想要錢了', '還有第二塊嗎', '最上面那顆草莓', '我是排隊拿的', '這次我會吃飽就好', '天空突然傳來了聲音。', '都是你自己寫出來的'];
  const heard: string[] = [];
  for (let n = 0; n < lines.length; n++) {
    const before = await talk(page).locator('p').textContent();
    await pressEnter(page);
    if (before === '別動！我來治療！') { // 光落在國王身上，演完自動接下一句
      await expect(screen.locator('[data-id=king] .heal b')).toBeVisible();
      await expect(talk(page).getByRole('button', { name: '下一步' })).toBeHidden();
      await page.waitForTimeout(550);
      await quiet(page);
      await shot('heal');
      await page.keyboard.press('Enter');
    }
    await expect(talk(page).locator('p')).not.toHaveText(before!);
    if (n >= 2 && n <= 4) await started(page, '5-084' + 'abc'[n - 2] + '_monk');
    if (n === 5) await expect(screen.locator('.pouch')).toBeVisible();
    await expect(talk(page).locator('p')).toContainText(lines[n]!);
    heard.push((await talk(page).locator('p').textContent())!);
    if (n === 0) { await page.waitForTimeout(500); await shot('troll'); }
    if (n === 3) { await page.waitForTimeout(500); await shot('party'); }
  }
  for (const line of lines) expect(heard.some((text) => text.includes(line)), line).toBe(true);
  await expect(screen.locator('.heal')).toHaveCount(0);
  await shot('goddess');
  await talk(page).getByRole('button', { name: '對話紀錄' }).click();
  await expect(page.locator('#talk-log li', { hasText: /治療|恢復術/ }).locator('p')).toHaveText(['別動！我來治療！', '原來我的恢復術不只盆栽有效！']);
  await expect(page.locator('#talk-log')).toContainText('國王您咬到舌頭了？');
  for (const text of ['不好意思，這些錢還給你。','天空突然傳來了聲音。']) {
    const line = page.locator('#talk-log li',{hasText:text});
    await expect(line).toBeVisible();
    await expect(line.getByRole('button')).toHaveCount(0);
  }
  await page.locator('#talk-log li',{hasText:'別動！我來治療！'}).getByRole('button',{name:'再聽一次'}).click();
  await expect.poll(async()=> (await sounds(page)).filter(v=>v.name==='voice_5-084b_monk').length).toBe(2);
  await page.keyboard.press('Escape');
  await pressEnter(page);
  await expect(page.locator('#reward-screen')).toContainText('之後所有關卡都能重玩。');
  await expect(screen.locator('.cast .portrait')).toHaveCount(6);
  await page.waitForTimeout(500);
  await shot('photo');
  await page.locator('#reward-screen').getByRole('button', { name: '回到地圖' }).click();
  await expect(page.locator('#map-screen')).toBeVisible();
  expect(problems).toEqual([]);
});

test('結局：減少動態時，治療的光只淡入淡出；重看時照樣演出', async ({ page }, info) => {
  const problems = errorsOf(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openGame(page);
  for (const time of ['first', 'again']) {
    await jump(page, '結局');
    const screen = page.locator('#ending-screen');
    await expect(talk(page)).toContainText('比房間還大的草莓', { timeout: 20_000 });
    await pressEnter(page);
    await screen.getByRole('button', { name: 'break' }).click();
    const line = talk(page).locator('p');
    await expect(line).toContainText('大史萊姆變回小史萊姆');
    for (let n = 0; n < 20 && await line.textContent() !== '別動！我來治療！'; n++) await pressEnter(page);
    await pressEnter(page);
    const light = screen.locator('[data-id=king] .heal');
    await expect(light.locator('b')).toBeVisible();
    await expect(light.locator('u')).toBeHidden();
    await page.waitForTimeout(500);
    expect(await light.locator('b').evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.3);
    await page.screenshot({ path: info.outputPath(`${time}.png`) });
    await expect(line).toHaveText('原來我的恢復術不只盆栽有效！');
    await expect(light).toHaveCount(0);
    for (const text of ['不好意思','沒關係','第二塊','射下','排隊','吃飽','天空突然','一步一步']) {
      await pressEnter(page);
      await expect(line).toContainText(text);
    }
    await pressEnter(page);
    await page.locator('#reward-screen').getByRole('button', { name: '回到地圖' }).click();
    await expect(page.locator('#map-screen')).toBeVisible();
  }
  expect(problems).toEqual([]);
});

test('測試模式：跳到盜賊之路只能選盜賊，第六關帶著煙霧彈', async ({ page }) => {
  await openGame(page);
  await page.click('#tools summary');
  await page.selectOption('#jump-to', 'v1-thief-6');
  await expect(page.locator('#jump-job option:enabled')).toHaveText(['盜賊']);
  await jump(page, await page.locator('#jump-to option:checked').textContent() as string);
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#level-name')).toContainText('6/6');
  const save = await page.evaluate(() => JSON.parse(Object.entries(localStorage).find(([key]) => key.includes('test'))![1] as string));
  expect([save.potions.smoke, save.members.thief.cleared.filter((id: string) => id.startsWith('v1-thief')).length]).toEqual([1, 5]);
});
