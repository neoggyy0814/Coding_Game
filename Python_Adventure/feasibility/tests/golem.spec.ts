import { probe, started } from './voice-probe.ts';
import { expect, test, type Page } from '@playwright/test';
import { openGame, skipTalk, typeCode, withSave, pressEnter, pressEscape } from './helpers.ts';

const DONE = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a', 'v1-13a', 'v1-14a'];
const talk = (page: Page) => page.locator('#dialogue');
const events = (page: Page): Promise<string[]> => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!).events);
const watch = (page: Page) => { const list: string[] = []; page.on('pageerror', (e) => list.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') list.push(m.text()); }); return list; };

/** 走到 15A 的存檔 */
async function start(page: Page, job: string, { more = [], off, cleared = [] }: { more?: string[]; off?: string; cleared?: string[] } = {}): Promise<void> {
  const tools = { gloves: 'gloves_timer', accessory1: 'amulet_adventurer' };
  await withSave(page, {
    version: 12, perfect: [], gifts: [], talks: {}, cleared: [...DONE, ...cleared], seen: DONE, gold: 100, job,
    owned: ['sword_wood', 'staff_wood', 'gloves_leather', 'gloves_timer', 'glasses_near', 'scroll_light', 'amulet_adventurer', 'shoes_normal', 'ring_power', ...(off ? [off] : [])],
    events: ['village-arrived', 'village-elder', 'castle-king', 'tower-story', 'guard-passed', ...more],
    members: {
      hero: { worn: { body: 'body_cloth', main: 'sword_wood', ...(job === 'hero' && tools) }, codes: {}, cleared: DONE },
      mage: { worn: { body: 'body_cloth', main: 'staff_wood', ...(off && { off }), ...(job === 'mage' && tools) }, codes: {}, cleared: ['v1-13a', 'v1-14a', ...cleared] },
    },
  });
  await openGame(page);
}
async function toGolem(page: Page): Promise<void> {
  await page.locator('.map-node', { hasText: '停不下來的魔像' }).evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
}
async function lose(page: Page): Promise<void> {
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, 'while True:\n    enemy = hero.findNearest()\n    hero.attackEnemy(enemy)');
  await page.click('#run');
  await expect(page.locator('#fallen')).toBeVisible({ timeout: 40_000 });
}
/** 一句一句按下去，記下說了什麼，直到要選擇或說完 */
async function listen(page: Page): Promise<string[]> {
  const heard: string[] = [];
  await expect(talk(page).locator('p')).toBeVisible({ timeout: 20_000 });
  for (let n = 0; n < 40; n++) {
    await expect(talk(page)).not.toHaveClass(/acting/, { timeout: 10_000 });
    if (await talk(page).isHidden()) break;
    const line = `${await talk(page).locator('strong').textContent()}：${await talk(page).locator('p').textContent()}`;
    heard.push(line);
    if (await talk(page).evaluate((el) => el.classList.contains('asking'))) break;
    await pressEnter(page);
    await expect.poll(async () => await talk(page).isHidden() || `${await talk(page).locator('strong').textContent()}：${await talk(page).locator('p').textContent()}` !== line).toBe(true);
  }
  await page.waitForTimeout(450); // 剛換成選項時點了沒有作用
  return heard;
}

test('15A：魔法師第一次輸，露露叫他找廚娘；拿到閃電後打贏，接著演結局', async ({ page }, info) => {
  test.setTimeout(240_000);
  const problems = watch(page);
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await start(page, 'mage');
  await page.waitForTimeout(400);
  await shot('map');
  await toGolem(page);
  expect(await listen(page)).toEqual(['魔像：不要、讓任何人、進來。不要、讓任何人、進來。', '魔法師：它一直重複同一句，因為我忘了幫它寫停下來的那一行。', '勇者：你寫程式都不寫結尾的嗎？']);
  await shot('level');
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, 'while True:\n    enemy = hero.findNearest()\n    hero.attackEnemy(enemy)');
  await page.click('#run');
  await expect(page.locator('#fallen')).toBeVisible({ timeout: 40_000 });
  await expect(page.locator('#fallen')).toContainText('看到魔像張開雙手、寶石變紅，就退一步！');
  await expect(page.locator('#fallen')).not.toContainText('廚娘');
  await shot('fallen');
  await page.click('#fallen-retry');
  await page.waitForTimeout(900);
  await shot('fairy-coming');
  const help = await listen(page);
  await shot('fairy');
  expect(help[0]).toBe('露露：等等！先別急著衝回去！');
  expect(help.at(-1)).toBe('露露：去了就知道！她以前可厲害了！');
  expect(await events(page)).not.toContain('fairy-saved');
  await talk(page).getByRole('button', { name: '回城堡找廚娘' }).click();
  await expect(page.locator('#castle-screen .goal')).toHaveText('廚娘好像有辦法，去找她吧！', { timeout: 20_000 });
  await expect(page.locator('#castle-screen [data-place=cook]')).toHaveClass(/next/);
  await page.waitForTimeout(400);
  await shot('castle');
  await page.locator('#castle-screen [data-place=cook]').click();
  const cook = await listen(page);
  expect([cook[0], cook.at(-1)]).toEqual(['城堡的廚娘：唉呀，怎麼一身灰？今天撒麵粉的人是我耶。', '城堡的廚娘：來，這是我的壓箱寶。我本來想留著爆米花用的。']);
  await page.waitForTimeout(400);
  await shot('shell');
  await page.waitForTimeout(900);
  await shot('shell-open');
  await expect(talk(page)).toContainText('魔法師得到了「閃電卷軸」！', { timeout: 10_000 });
  await pressEnter(page);
  const card = page.locator('#castle-screen .gift').first();
  await expect(card).toContainText('威力 80，消耗魔力 30。施法要 1.5 回合，冷卻 3 回合。');
  await expect(card).toContainText('已經裝在魔法師的副手。');
  await page.waitForTimeout(700);
  await shot('card');
  await card.getByRole('button', { name: '知道了' }).click();
  expect((await listen(page)).at(-1)).toBe('城堡的廚娘：叫我廚娘就好。打完記得回來吃飯！');
  await talk(page).getByRole('button', { name: '回去挑戰魔像' }).click();
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.cm-content')).toContainText('hero.attackEnemy(enemy)'); // 剛才的程式還在
  await typeCode(page, 'while True:\n    enemy = hero.findNearest()\n    if enemy.preparing:\n        hero.moveLeft()\n    elif hero.canCast("lightning"):\n        hero.castSkill("lightning", enemy)\n    elif hero.canCast("fireball"):\n        hero.castSkill("fireball", enemy)\n    else:\n        hero.attackEnemy(enemy)');
  await page.click('#run');
  await expect(talk(page)).toContainText('不要、讓……任何人……進……', { timeout: 60_000 });
  await page.waitForTimeout(900);
  await shot('stopped');
  await skipTalk(page);
  await expect(page.locator('#reward-screen')).toBeVisible();
  await pressEscape(page);
  await page.waitForTimeout(500);
  await shot('reward');
  await page.locator('#reward-screen').getByRole('button', { name: '前往塔頂' }).click();
  await expect(page.locator('#ending-screen')).toBeVisible();
  await expect(talk(page)).toContainText('比房間還大的草莓', { timeout: 20_000 });
  expect(await events(page)).not.toContain('lightning-praise');
  // 途中關掉網頁，下次再從頭演
  await page.reload();
  await expect(page.locator('#ending-screen')).toBeVisible({ timeout: 20_000 });
  expect(problems).toEqual([]);
});

test('15A：再輸只多一行提醒，超過時間也算；勇者輸了不會有小妖精', async ({ page }) => {
  test.setTimeout(200_000);
  const problems = watch(page);
  await start(page, 'mage', { more: ['lightning-help', 'fairy-saved'] });
  await toGolem(page);
  await skipTalk(page);
  await lose(page);
  await expect(page.locator('#fallen')).toContainText('城堡的廚娘好像有辦法。');
  await page.click('#fallen-retry');
  await page.waitForTimeout(600);
  await expect(talk(page)).toBeHidden();
  await page.click('#back');
  await page.evaluate(() => { const key = 'python-adventure-save-1.3'; const save = JSON.parse(localStorage.getItem(key)!); addEventListener('pagehide', () => localStorage.setItem(key, JSON.stringify({ ...save, job: 'hero', events: save.events.filter((e: string) => e !== 'lightning-help') }))); });
  await page.reload();
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await toGolem(page);
  await lose(page);
  await expect(page.locator('#fallen')).not.toContainText('廚娘');
  await page.click('#fallen-retry');
  await page.waitForTimeout(600);
  await expect(talk(page)).toBeHidden();
  expect(problems).toEqual([]);
});

test('15A：沒有閃電就打贏，演完結局回到地圖小妖精才來讚美；副手有東西先問，只給一次', async ({ page }, info) => {
  test.setTimeout(200_000);
  const problems = watch(page);
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await start(page, 'mage', { more: ['fairy-saved', 'lightning-praise', 'ending-seen'], off: 'scroll_light', cleared: ['v1-15a'] });
  await expect(talk(page)).toBeVisible({ timeout: 20_000 });
  const praise = await listen(page);
  expect([praise[0], praise.length]).toEqual(['陽陽：好厲害！沒有新招式，你也打贏魔像了！', 5]);
  await shot('praise');
  await talk(page).getByRole('button', { name: '等一下再去' }).click();
  await expect(page.locator('#visitor')).toBeHidden({ timeout: 10_000 });
  await expect.poll(() => events(page)).toContain('lightning-praised');
  await page.locator('.map-node', { hasText: '城堡' }).first().evaluate((el: HTMLElement) => el.click());
  await page.locator('#castle-screen [data-place=cook]').click({ timeout: 20_000 });
  expect((await listen(page))[0]).toBe('城堡的廚娘：聽說你把魔像打倒了？只用火球和法杖？');
  await expect(talk(page)).toContainText('魔法師得到了「閃電卷軸」！', { timeout: 10_000 });
  await pressEnter(page);
  const card = page.locator('#castle-screen .gift').first();
  await expect(card).toContainText('先放在背包');
  await card.getByRole('button', { name: '知道了' }).click();
  expect((await listen(page)).slice(-2)).toEqual(['城堡的廚娘：還有，滿滿的魔力也只夠放兩次。剩下的，自己補。', '：魔法師的副手已經拿著「照明術」。要換成閃電卷軸嗎？']);
  await talk(page).getByRole('button', { name: '先收進背包' }).click();
  await page.waitForTimeout(450);
  await listen(page);
  await talk(page).getByRole('button', { name: '再去找魔像試試' }).click();
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#message')).toHaveText('閃電卷軸還在背包裡，先裝到副手。');
  await page.click('#back');
  await page.locator('.map-node', { hasText: '城堡' }).first().evaluate((el: HTMLElement) => el.click());
  await page.locator('#castle-screen [data-place=cook]').click({ timeout: 20_000 });
  await expect(talk(page)).toContainText('閃電好用吧？別拿來煮湯。', { timeout: 20_000 });
  await skipTalk(page);
  await page.locator('#castle-screen [data-place=cook]').click();
  await expect(talk(page)).toContainText('魔力就像麵粉', { timeout: 20_000 });
  const save = await page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!));
  expect([save.owned.filter((id: string) => id === 'scroll_lightning').length, save.members.mage.worn.off]).toEqual([1, 'scroll_light']);
  expect(problems).toEqual([]);
});

test('15A 倒下：共用的一句下面，加上職業的一句，每次換一句；拿到閃電後換成閃電的提示', async ({ page }, info) => {
  test.setTimeout(200_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await start(page, 'mage', { more: ['fairy-saved', 'lightning-help'], off: 'scroll_lightning' });
  await toGolem(page);
  await skipTalk(page);
  for (const [at, tip] of ['先問閃電好了沒，好了再 hero.castSkill("lightning", enemy)。', '魔力只夠放兩次閃電，剩下的用火球和法杖補。', '先問閃電好了沒'].entries()) {
    await lose(page);
    await expect(page.locator('#fallen-tip')).toContainText(`看到魔像張開雙手、寶石變紅，就退一步！\n${at === 1 ? '' : 'if hero.canCast("lightning"): '}${tip}`, { useInnerText: true });
    await expect(page.locator('#fallen-tip')).not.toContainText('火球很危險');
    await page.waitForTimeout(400);
    await page.screenshot({ path: info.outputPath(`fallen-${at}.png`) });
    await page.click('#fallen-retry');
  }
});

for (const saved of [true, false]) for (const praise of [true, false]) {
  test(`妖精實際播放：${saved ? '陽陽' : '露露'}，${praise ? '讚美' : '求助'}`, async ({ page }) => {
    await probe(page);
    const more = saved ? ['fairy-saved'] : [];
    if (praise) more.push('lightning-praise', 'ending-seen');
    await start(page, 'mage', { more, cleared: praise ? ['v1-15a'] : [] });
    await page.mouse.click(1, 1);
    if (!praise) {
      await toGolem(page);
      await skipTalk(page);
      await lose(page);
      await page.click('#fallen-retry');
    }
    await expect(talk(page).locator('p')).toBeVisible({ timeout: 20000 });
    await started(page, (praise ? '5-046' : saved ? '5-034' : '5-037') + (saved ? '_yangyang' : '_lulu'));
    await listen(page);
    for (const id of praise ? ['046', '047', '049', '050'] : [saved ? '034' : '037', '043', '045'])
      await started(page, '5-' + id + (saved ? '_yangyang' : '_lulu'));
  });
}
