import { expect, test, type Page } from '@playwright/test';
import { answerTip, openGame, skipTalk, typeCode, withSave, pressEnter, pressEscape } from './helpers.ts';

/** 第 12A 關的彩色任務寶箱：勇者打贏後救出小妖精、學會聖光斬；其他職業是一箱金幣，兩份分開 */
const PATH = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp'];
const KIT = { owned: ['sword_wood', 'amulet_adventurer', 'gloves_timer'], worn: { body: 'body_cloth', main: 'sword_wood', accessory1: 'amulet_adventurer', gloves: 'gloves_timer' }, gold: 100, events: ['village-arrived', 'village-elder'] };
const WARRIOR = { hero: { worn: KIT.worn, cleared: PATH, codes: {} }, warrior: { worn: { body: 'body_cloth', main: 'sword_wood', accessory1: 'amulet_adventurer' }, cleared: PATH, codes: {} } };
const WIN = 'while True:\n    enemy = hero.findNearest()\n    for i in range(3):\n        hero.attackEnemy(enemy)\n    hero.moveLeft()\n    hero.attackEnemy(enemy)';
const SKILL = 'enemy = hero.findNearest()\nhero.castSkill("holyslash", enemy)';
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.2')!));
const talk = (page: Page) => page.locator('#dialogue');
const reward = (page: Page) => page.locator('#reward-screen');
async function run(page: Page, code: string): Promise<void> {
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, code);
  await page.click('#run');
}
/** 在地圖上走到這一關，進去 */
async function walkTo(page: Page, name: string): Promise<void> {
  await page.locator('.map-node', { hasText: name }).evaluate((el: HTMLElement) => el.click());
  await answerTip(page);
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
}
/** 到下一句 */
async function next(page: Page, text: string): Promise<void> {
  await expect(talk(page).locator('p'), text).toContainText(text, { timeout: 60_000 });
  await expect(talk(page).getByRole('button')).toHaveText(['下一步', '對話紀錄']);
  await pressEnter(page);
}

for (const old of [false, true]) test(`勇者打贏巨魔才學會聖光斬，只演一次（${old ? '以前就學會的舊存檔' : '新的進度'}）`, async ({ page }, info) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 756 });
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await withSave(page, { ...KIT, cleared: old ? [...PATH, 'v1-12a'] : PATH, seen: PATH, ...(old && { gifts: ['v1-12a'] }) });
  await openGame(page);
  await walkTo(page, '12A 巨魔的城門');
  await next(page, '先吃我一拳！');
  await expect(talk(page).locator('.talk')).toBeHidden();
  await shot('stir');
  await next(page, '彩色寶箱，輕輕晃了一下');
  await expect(talk(page).locator('strong')).toHaveText('？？？');
  await next(page, '唔……唔唔！');
  await next(page, '寶箱裡有聲音？');
  await next(page, '那是我的肚子在叫！');
  await expect(page.locator('#level-screen')).toBeVisible();
  await expect(page.locator('#page-hero, #hints').first()).not.toContainText('holyslash');
  await run(page, SKILL);
  await expect(page.locator('#message'), '打贏以前還不能用').toContainText('還沒學會聖光斬。', { timeout: 30_000 });
  await run(page, WIN);
  await next(page, '哎喲，我認輸！別打了！');
  // 立刻存檔，中途關掉也不會漏掉
  expect([(await saved(page)).gifts, (await saved(page)).events.includes('fairy-saved'), (await saved(page)).events.includes('troll-gold')]).toEqual([['v1-12a'], true, false]);
  await shot('surrender');
  await next(page, '寶箱裡到底關著誰？');
  await page.waitForTimeout(1900);
  await shot('open');
  await expect(talk(page).locator('p')).toContainText('一道小小的光', { timeout: 10_000 });
  await shot('opened');
  await next(page, '一道小小的光');
  for (const at of [250, 700, 1300]) { await page.waitForTimeout(at === 250 ? 200 : 500); await shot(`fly-${at}`); }
  await next(page, '得救了！裡面都是臭襪子的味道！');
  await next(page, '會說話的螢火蟲？');
  await shot('fairy');
  await expect(talk(page).locator('strong')).toHaveText('陽陽');
  await next(page, '女神派我去找真正的勇者');
  await next(page, '我晚上怕黑');
  await next(page, '把劍舉起來！');
  await page.waitForTimeout(1500);
  await shot('light');
  await next(page, '勇者學會了「聖光斬」！');
  const card = page.locator('#level-gift');
  await expect(card.locator('h2')).toHaveText('習得：聖光斬');
  await expect(card.locator('pre')).toHaveText('hero.castSkill("holyslash", enemy)');
  await page.waitForTimeout(700);
  await shot('card');
  await card.getByRole('button', { name: '知道了' }).click();
  await next(page, '要等 3 回合才能再用');
  await next(page, '沒有這招我也打贏了耶');
  await next(page, '所以才有資格學呀！');
  await page.waitForTimeout(700);
  await shot('leave');
  await next(page, '門開著啦，自己進去。');
  await next(page, '早說嘛！');
  await expect(reward(page)).toBeVisible();
  await reward(page).click({ position: { x: 700, y: 60 } });
  await expect(reward(page)).toContainText('聖光斬');
  await expect(reward(page)).not.toContainText('+500');
  await page.waitForTimeout(500);
  await shot('reward');
  await reward(page).press('Escape');
  // 同一關再打一次：招式可以用，只說兩句，不再演
  await run(page, 'enemy = hero.findNearest()\nprint(hero.castSkill("holyslash", enemy))');
  await expect(page.locator('#output')).toContainText('True', { timeout: 30_000 });
  await run(page, WIN);
  await next(page, '你是不是拿我當沙包？');
  await next(page, '切磋一下嘛，別生氣！');
  await expect(reward(page)).toBeVisible();
  await expect(reward(page)).not.toContainText('習得');
  await expect(page.locator('#reward-screen .summary')).not.toBeEmpty({timeout:15000});
  await page.waitForTimeout(400);
  await page.screenshot({path: info.outputPath('hero-again.png')});
  // 重新進來：沒有寶箱，提示也不變
  await reward(page).press('Escape');
  await pressEscape(page);
  await page.click('#back');
  await walkTo(page, '12A 巨魔的城門');
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await expect(talk(page)).toBeHidden();
  await page.waitForTimeout(600);
  await shot('again');
  expect(problems).toEqual([]);
});

test('其他職業打贏得到一箱 500 金幣，只有一次；勇者之後仍看得到小妖精', async ({ page }, info) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 756 });
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await withSave(page, { ...KIT, cleared: PATH, seen: PATH, joined: ['warrior'], job: 'warrior', members: WARRIOR });
  await openGame(page);
  await walkTo(page, '12A 巨魔的城門');
  await next(page, '先吃我一拳！');
  await next(page, '要看準時機再出手');
  await page.waitForTimeout(500);
  await shot('no-chest');
  await run(page, WIN);
  await next(page, '那箱金幣給你，別再打了。');
  await page.waitForTimeout(2300);
  await shot('gold');
  await expect(talk(page)).toContainText('門開著啦，自己進去。', { timeout: 10000 });
  await shot('gold-open');
  await next(page, '門開著啦，自己進去。');
  await next(page, '早說嘛！');
  await expect(reward(page)).toBeVisible();
  await expect(reward(page)).toContainText('+500');
  await expect(reward(page)).not.toContainText('聖光斬');
  await expect(page.locator('#reward-screen .summary')).not.toBeEmpty({timeout:15000});
  await page.waitForTimeout(400);
  await shot('warrior-reward');
  const { gold, events, gifts } = await saved(page);
  expect([gold, events.includes('troll-gold'), events.includes('fairy-saved'), gifts]).toEqual([650, true, false, []]);
  await page.waitForTimeout(1500);
  await reward(page).press('Escape');
  await reward(page).press('Escape');
  await run(page, WIN);
  await next(page, '你是不是拿我當沙包？');
  await skipTalk(page);
  await expect(reward(page)).toBeVisible();
  await expect(reward(page)).not.toContainText('+500');
  await expect(reward(page).locator('section', {hasText:'任務寶箱'})).toContainText('已領過');
  expect((await saved(page)).gold).toBe(650);
  await expect(page.locator('#reward-screen .summary')).not.toBeEmpty({timeout:15000});
  await page.waitForTimeout(400);
  await shot('warrior-again');
  // 換勇者來
  await page.waitForTimeout(1500);
  await reward(page).press('Escape');
  await reward(page).press('Escape');
  await page.click('#back');
  await page.click('#map-member');
  await page.locator('#equip-screen [data-job=hero]').first().click();
  await page.click('#equip-back');
  await walkTo(page, '12A 巨魔的城門');
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await skipTalk(page);
  await run(page, WIN);
  await next(page, '哎喲，我認輸！別打了！');
  await pressEscape(page); // 按到結尾，招式照樣學會
  await expect(reward(page)).toBeVisible();
  expect([(await saved(page)).gold, (await saved(page)).gifts]).toEqual([700, ['v1-12a']]);
});

for (const [job, main, off, tip] of [['archer', 'bow_short', 'arrow_wood', '貼著打會輸。蓄力時往旁邊躲開，再回來打。'], ['mage', 'staff_wood', undefined, '站遠一點放 hero.castSkill("fireball", enemy)，牠靠近了就先躲開。'], ['hero', 'sword_wood', undefined, '看看敵人什麼時候出手，再改改程式。']] as const) test(`第 12A 關倒下：${job} 看得到自己的提示`, async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const own = { body: 'body_cloth', main, ...(off && { off }), accessory1: 'amulet_adventurer', gloves: 'gloves_timer' };
  await withSave(page, { ...KIT, owned: [...KIT.owned, main, ...(off ? [off] : [])], cleared: PATH, seen: [...PATH, 'v1-12a'], joined: job === 'hero' ? [] : [job], job, members: { hero: { worn: KIT.worn, cleared: PATH, codes: {} }, [job]: { worn: own, cleared: PATH, codes: {} } } });
  await openGame(page);
  await walkTo(page, '12A 巨魔的城門');
  for (let n = 0; n < 2; n++) {
    await run(page, 'while True:\n    enemy = hero.findNearest()\n    hero.attackEnemy(enemy)');
    await expect(page.locator('#fallen')).toBeVisible({ timeout: 40_000 });
    await expect(page.locator('#fallen-tip')).toHaveText(tip);
    await page.waitForTimeout(400);
    await page.screenshot({ path: info.outputPath(`fallen-${job}.png`) });
    await page.click('#fallen-retry');
  }
});

for (const [job, main] of [['hero','sword_wood'],['warrior','sword_wood'],['archer','bow_short'],['thief','dagger'],['monk','staff_wood'],['mage','staff_wood']] as const) test('右上角寶箱實戰 ' + job, async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const worn = { ...KIT.worn, main, ...(job === 'archer' ? { off: 'arrow_wood' } : {}) };
  await withSave(page, { ...KIT, version: 11, cleared: PATH, seen: [...PATH,'v1-12a'], job,
    potions: { health: 9, mana: 0 }, events: [...KIT.events, 'reminded-' + job],
    owned: [...new Set([...KIT.owned, main, 'arrow_wood', 'glasses_near', 'gloves_leather'])],
    members: { hero: WARRIOR.hero, [job]: { worn, cleared: PATH, codes: {} } } });
  await openGame(page);
  await walkTo(page, '12A 巨魔的城門');
  if (await talk(page).isVisible()) await skipTalk(page);
  await run(page, job === 'mage' ? `while True:
    enemy = hero.findNearest()
    for i in range(6):
        if hero.health <= 30:
            hero.usePotion("health")
        elif i == 5:
            hero.moveLeft()
        else:
            hero.attackEnemy(enemy)` : `while True:
    enemy = hero.findNearest()
    if hero.health <= ${job === 'monk' ? 30 : 50}:
        hero.usePotion("health")
    else:
        hero.attackEnemy(enemy)`);
  await expect(talk(page).locator('p')).toContainText('我認輸', { timeout: 60000 });
  const hp = Number(await page.locator('#health-value').innerText());
  expect(hp).toBeGreaterThan(0);
  console.log('12A', job, hp);
  expect((await saved(page)).members[job].cleared).toContain('v1-12a');
  if (job === 'thief' || job === 'hero') {
    await pressEnter(page);
    if (job === 'hero') await next(page, '寶箱裡到底關著誰？');
    await expect(talk(page).locator('p')).toContainText(job === 'hero' ? '一道小小的光' : '門開著啦', { timeout: 15000 });
    await page.screenshot({ path: info.outputPath(job + '-box.png') });
  }
  await skipTalk(page);
  await expect(reward(page)).toBeVisible({ timeout: 15000 });
  await expect(reward(page)).toContainText(job === 'hero' ? '聖光斬' : '+500');
  await page.waitForTimeout(3000);
  await page.screenshot({ path: info.outputPath(job + '-won.png') });
});
