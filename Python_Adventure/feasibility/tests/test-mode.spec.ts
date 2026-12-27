import { expect, test, type Page } from '@playwright/test';
import { answerTip, typeCode, withSave, pressEnter, pressEscape } from './helpers.ts';

/** 測試模式：跳關、加金幣、直接過關；正式存檔完全不變 */
const OFFICIAL = { version: 12, hero: 'heroine', cleared: ['v1-01', 'v1-02'], worn: { body: 'body_cloth' }, owned: [], gold: 7, codes: { 'v1-03': 'hero.moveUp()' } };
const read = (page: Page, key = 'python-adventure-save-1.3') => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), key);
const testing = (page: Page) => read(page, 'python-adventure-test-save-1.3');
const bar = (page: Page) => page.locator('#test-bar');

async function start(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.stack ?? e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await withSave(page, OFFICIAL);
  await page.goto('./');
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('#map-screen')).toBeVisible();
  return problems;
}
async function jump(page: Page, to: string, job = to.startsWith('盜賊之路') ? '盜賊' : '勇者', everyone = false): Promise<void> {
  if (!await page.locator('#jump').isVisible()) await page.click('#tools summary');
  await page.selectOption('#jump-to', { label: to });
  await page.selectOption('#jump-job', { label: job });
  if (await page.locator('#jump-all').isEnabled()) await page.locator('#jump-all').setChecked(everyone);
  await page.evaluate(() => { document.body.dataset.old = 'yes'; });
  await page.click('#jump-go');
  await expect(page.locator('body:not([data-old])')).toBeAttached(); // 會重新載入
  await expect(page.locator('#dev-tools')).toBeAttached();
  await expect(bar(page)).toBeVisible();
}
/** 對話一路按到結束，選項都選不要 */
async function skipTalk(page: Page): Promise<void> {
  const dialogue = page.locator('#dialogue');
  const ok = page.locator('#level-gift').getByRole('button', { name: '知道了' });
  for (let i = 0; i < 200; i++) {
    if (await dialogue.isVisible()) await dialogue.press(await page.locator('#dialogue.asking').count() ? 'Escape' : 'Enter');
    else if (await ok.isVisible()) await ok.click();
    else if (await page.locator('#test-clear').isEnabled()) return;
    await page.waitForTimeout(150);
  }
}

test('跳到各關都能直接過關，改金幣與重新整理，離開後正式存檔一個字都沒變', async ({ page }, info) => {
  test.setTimeout(400_000);
  const problems = await start(page);
  await page.reload();
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  const before = await read(page);
  await page.click('#tools summary');
  const places = await page.locator('#jump-to option').allTextContents();
  expect(places).toEqual(expect.arrayContaining(['1 草原起點', '村莊', '酒館', '城堡', '13B 廚房的守衛', '13E 等一下再出手', '9C 討伐 5/5', '9A 看清楚再動手', '城門前的營地', '12A 巨魔的城門', '12B 泉水的守衛']));
  for (const place of places.filter((name) => !/^(村莊|酒館|城堡$|城堡，|結局)/.test(name))) {
    await test.step(place, async () => {
      await jump(page, place);
      await answerTip(page);
      await expect(page.locator('#level-screen')).toBeVisible();
      if (place === '村長家的密語') await expect(page.locator('#level-name')).toHaveText(place);
      await skipTalk(page);
      await page.click('#test-clear');
      const [dialogue, reward, learned] = [page.locator('#dialogue'), page.locator('#reward-screen'), page.locator('#level-gift').getByRole('button', { name: '知道了' })];
      await expect(async () => {
        if (await dialogue.isVisible()) await dialogue.press(await page.locator('#dialogue.asking').count() ? 'Escape' : 'Enter', { timeout: 1000 });
        else if (await learned.isVisible()) await learned.click();
        await expect(reward).toBeVisible({ timeout: 200 });
      }).toPass({ timeout: 30_000, intervals: [450] });
      if (/^(9A|9C|1[01][AB]|12B)/.test(place)) await expect(reward, '直接過關時沒有受傷，也給滿血獎勵').toContainText('滿血過關獎勵');
    });
  }
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath('last.png') });
  await jump(page, '城堡');
  await expect(page.locator('#castle-screen .goal')).toHaveText('去見國王。');
  const gold = (await testing(page)).gold;
  await page.click('#test-gold');
  expect((await testing(page)).gold).toBe(gold + 500);
  // 重新整理後仍在測試模式
  await page.reload();
  await expect(bar(page)).toContainText('測試模式');
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await expect(page.locator('#map-screen')).toBeVisible();
  await page.click('#map-save');
  await page.click('#export-save');
  await expect(page.locator('#save-status')).toContainText('測試模式的進度，不能匯出');
  await page.screenshot({ path: info.outputPath('map.png') });
  expect(await read(page)).toEqual(before);
  await page.click('#test-leave');
  await expect(bar(page)).toBeHidden();
  await expect(page.locator('#map-name')).toContainText('繞過刺牆');
  expect(await read(page)).toEqual(before);
  expect(problems).toEqual([]);
});

test('以同伴跳到中間的關卡：前面都算過了，裝備與夥伴都在，可以照常寫程式玩下去', async ({ page }, info) => {
  const problems = await start(page);
  await jump(page, '10A 重複的階梯', '戰士', true);
  await expect(page.locator('#dialogue')).toContainText('布手套還在背包');
  await page.getByRole('button',{name:'戴上手套'}).click();
  await expect(page.locator('#level-screen')).toBeVisible();
  await expect(page.locator('#level-name, #level-screen h1').first()).toContainText('第十關 A');
  await expect.poll(async()=>(await testing(page)).members.warrior.worn.gloves).toBe('gloves_cloth');
  const save = await testing(page);
  expect(save.job).toBe('warrior');
  expect(Object.keys(save.members)).toEqual(['hero', 'warrior', 'archer']);
  expect([save.members.warrior.cleared, save.members.warrior.worn.gloves, save.events]).toEqual([['v1-09a'], 'gloves_cloth', expect.arrayContaining(['village-elder'])]);
  await skipTalk(page);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, 'while True:\n    enemy = hero.findNearest()\n    hero.attackEnemy(enemy)\n    hero.moveLeft()\n    hero.attackEnemy(enemy)\n    hero.attackEnemy(enemy)\n    hero.attackEnemy(enemy)\n    hero.moveRight()\n    hero.moveDown()');
  await page.screenshot({ path: info.outputPath('10a.png') });
  await page.click('#run');
  await expect(page.locator('#dialogue, #reward-screen').filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
  // 盜賊的 12A；第 9 關起誰都能再走，第 1～8 關只有勇者
  await jump(page, '12A 巨魔的城門', '盜賊');
  await expect(page.locator('#level-screen')).toBeVisible();
  expect((await testing(page)).members.thief.worn.gloves).toBe('gloves_leather');
  await page.click('#tools summary');
  await page.selectOption('#jump-to', { label: '9A 看清楚再動手' });
  await expect(page.locator('#jump-job option')).toHaveText(['勇者', '戰士', '魔法師', '弓箭手', '盜賊', '僧侶']);
  await page.selectOption('#jump-to', { label: '1 草原起點' });
  await expect(page.locator('#jump-job option')).toHaveText(['勇者']);
  // 村莊與酒館
  await jump(page, '酒館', '勇者', false);
  await expect(page.locator('#tavern-screen')).toBeVisible();
  await jump(page, '村莊');
  await expect(page.locator('#dialogue')).toContainText('終於到村莊了', { timeout: 20_000 });
  expect(problems).toEqual([]);
});

test('同一個地方的不同情況：眼鏡、鑰匙、村長家的門、回報與閒聊、村民第 20 與 21 次', async ({ page }, info) => {
  test.setTimeout(300_000);
  const problems = await start(page);
  const talk = page.locator('#dialogue');
  const go = async (place: string, name: string) => { await page.locator(`#village-screen [data-place=${place}]:visible, #castle-screen [data-place=${place}]:visible`).click(); await expect(talk, name).toBeVisible({ timeout: 20_000 }); };
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await jump(page, '9A，還沒拿到眼鏡');
  await expect(talk).toContainText('要確定敵人生命後比較好打', { timeout: 20_000 });
  await jump(page, '9A，眼鏡在背包');
  await expect(talk).toContainText('近視眼鏡還在背包裡喔');
  await jump(page, '9A 看清楚再動手');
  await expect(talk).toContainText('後面兩隻特別大');
  await jump(page, '9C 討伐 5/5');
  await expect(talk).toContainText('需要鑰匙才能打開');
  await jump(page, '9C 討伐 5/5，帶著鑰匙');
  await expect(page.locator('#level-screen')).toBeVisible();
  await expect(talk).not.toContainText('需要鑰匙才能打開');

  await jump(page, '村莊，見過村長（村長家的門還關著）');
  await expect(page.locator('#village-screen')).toBeVisible();
  await go('home', '門關著');
  await expect(talk).toContainText('門關著，裡面有人在找東西');
  await jump(page, '村莊，村長家的門開了');
  await expect(page.locator('#village-screen .goal')).toHaveText('村長家的門開了，進去看看。');
  await shot('door-open');
  await jump(page, '村莊，9C 完成五次，找村長回報');
  await expect(page.locator('#village-screen .goal')).toHaveText('討伐哥布林 5/5！找村長回報。');
  await go('elder', '回報');
  await expect(talk).toContainText('你真的做到了');
  await jump(page, '村莊，回報完成，找村長閒聊');
  await expect(page.locator('#village-screen')).toBeVisible();
  await go('elder', '村長閒聊');
  await expect(talk.getByRole('button', { name: '離開' })).toBeVisible();
  await shot('elder-idle');
  await talk.getByRole('button', { name: '離開' }).click();
  // 每個人都設成 19：下一次是第 20 次，再下一次是彩蛋
  await page.click('#tools summary');
  await page.click('#talk-nineteen');
  await expect(page.locator('#talk-count')).toHaveValue('19');
  await page.click('#tools summary');
  await go('granny', '第 20 次');
  await shot('talk-20');
  await pressEnter(page);
  await shot('talk-21');
  expect((await testing(page)).talks).toMatchObject({ granny: 21, kid: 19, uncle: 19, guard: 19, cook: 19 });

  await jump(page, '城堡，請託都完成，找國王閒聊');
  await expect(page.locator('#castle-screen')).toBeVisible();
  await go('king', '國王閒聊');
  await expect(talk.getByRole('button', { name: '離開' })).toBeVisible();
  await shot('king-idle');
  expect(problems).toEqual([]);
});

test('換裝後的指令清單與跳關補發',async({page},info)=>{
  test.setTimeout(160_000);
  const errors=await start(page);
  for(const name of ['11A 有沒有敵人？','城門前的營地','12A 巨魔的城門','13C 門口的大哥布林','13E 等一下再出手']) {
    await jump(page,name);
    await answerTip(page);
    await skipTalk(page);
    const gloves=(await testing(page)).members.hero.worn.gloves;
    if (name.startsWith('1') && !name.startsWith('11')) expect(gloves).toBe('gloves_leather');
    else expect(gloves).toBeUndefined();
    if (name.startsWith('13E')) {
      await page.click('#to-hero');
      await expect(page.locator('#commands')).toContainText('canCast');
      await page.click('#page-hero .to-code');
    }
    // Python 關鍵字列在編輯器自動完成，角色資料只列 hero 的方法。
    for (const word of name.startsWith('13E') ? ['while','if'] : ['if']) {
      await typeCode(page,'');
      await page.keyboard.type(word.slice(0,-1));
      const popup=page.locator('.cm-tooltip-autocomplete');
      await expect(popup.locator('.cm-completionLabel').filter({hasText:new RegExp('^'+word+'$')})).toBeVisible();
      await page.screenshot({path:info.outputPath(name+'-'+word+'.png')});
      await pressEscape(page);
    }
  }
  expect(errors).toEqual([]);
});
