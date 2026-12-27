import { expect, test, type Page } from '@playwright/test';
import { enterLevel, openGame, pressEnter, skipTalk, withSave } from './helpers.ts';

const CAVE = Array.from({ length: 8 }, (_, i) => `v1-0${i + 1}`);
const talk = (page: Page) => page.locator('#dialogue');
const line = (page: Page) => talk(page).locator('p');
async function village(page: Page, save: Record<string, unknown> = {}): Promise<void> {
  await withSave(page, { version: 12, perfect: [], gifts: [], talks: {}, cleared: CAVE, owned: ['sword_wood'], worn: { body: 'body_cloth', main: 'sword_wood' }, gold: 100, events: ['village-arrived', 'village-elder'], ...save });
  await openGame(page);
  await page.locator('.map-node', { hasText: '村莊' }).evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#village-screen')).toBeVisible({ timeout: 20_000 });
}

const next = (page: Page) => talk(page).getByRole('button', { name: '下一步' });
/** 等到可以換下一句再按「下一步」 */
async function pressNext(page: Page): Promise<void> {
  await expect(page.locator('#dialogue.fresh')).toHaveCount(0);
  await next(page).click();
}

test('對話：只有「下一步」、Enter、空白鍵到下一句，點別處與 Esc 沒有作用；按兩下、按住不放只算一次；連點不會按到底下', async ({ page }, info) => {
  await withSave(page, { cleared: CAVE.slice(0, 6) });
  await enterLevel(page, 'v1-07');
  await expect(talk(page)).toBeVisible();
  await expect(talk(page).getByRole('button')).toHaveText(['下一步', '對話紀錄']);
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('line.png') });
  const seen = [await line(page).textContent()];
  const changed = async (act: () => Promise<void>) => { await act(); await expect(line(page)).not.toHaveText(seen.at(-1)!); seen.push(await line(page).textContent()); };
  const button = (await next(page).boundingBox())!;
  const at = [button.x + button.width / 2, button.y + button.height / 2] as const;
  await page.mouse.click(12, 12);
  await line(page).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await expect(line(page), '點別處與 Esc 都不動').toHaveText(seen[0]!);
  await changed(() => page.mouse.dblclick(...at)); // 按兩下只換一句
  const second = seen[1]!;
  await page.waitForTimeout(400);
  await expect(line(page)).toHaveText(second);
  await changed(async () => { // 按住 Enter
    await page.keyboard.down('Enter');
    for (let n = 0; n < 5; n++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
  });
  // 連點「下一步」到結束，再多點幾下
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 }).catch(() => {});
  for (let n = 0; n < 60 && await talk(page).isVisible(); n++) { await page.mouse.click(...at); await page.waitForTimeout(60); }
  await expect(talk(page)).toBeHidden();
  for (let n = 0; n < 4; n++) await page.mouse.click(...at);
  await expect(page.locator('#stop'), '沒有開始執行').toBeHidden();
  await expect(page.locator('#talk-guard')).toBeHidden();
  // 重看一次，用空白鍵與 Enter 連按到結束
  await page.click('#to-settings');
  await page.click('#replay-intro');
  await expect(talk(page)).toBeVisible();
  await pressEnter(page, 'Space');
  await expect(line(page)).toHaveText(second);
  for (let n = 0; n < 60 && await talk(page).isVisible(); n++) { await page.keyboard.press('Enter'); await page.waitForTimeout(40); }
  for (let n = 0; n < 4; n++) await page.keyboard.press('Enter');
  await expect(talk(page), '沒有又按到「重看」').toBeHidden();
});

test('有選項的對話：點空白不動，連點與連按 Enter 都不會選到；鍵盤先選再按', async ({ page }, info) => {
  await village(page);
  await page.click('[data-place=elder]');
  await expect(talk(page)).toContainText('最近哥布林越來越囂張', { timeout: 20_000 });
  const yes = talk(page).locator('[data-act=yes]');
  for (let n = 0; n < 60 && !await yes.isVisible(); n++) { await page.keyboard.press('Enter'); await page.waitForTimeout(40); }
  for (let n = 0; n < 4; n++) await page.keyboard.press('Enter');
  await expect(yes).toBeVisible();
  await expect(next(page)).toBeHidden();
  const last = (await line(page).textContent())!;
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await page.mouse.click(12, 12);
  await talk(page).locator('.talk p').click();
  await expect(line(page)).toHaveText(last);
  await page.screenshot({ path: info.outputPath('choice.png') });
  // Tab 到第一個、方向鍵換到另一個
  await page.keyboard.press('Tab');
  await expect(talk(page).locator('[data-act=no]')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(yes).toBeFocused();
  await page.screenshot({ path: info.outputPath('focus.png') });
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(line(page)).toContainText('想好了再來找我');
  await pressNext(page);
  await expect(talk(page)).toBeHidden();

  // 在「下一步」的位置連點：「好」也在那裡，點到選項那一句就停住
  await page.click('[data-place=elder]');
  await skipTalk(page);
  const box = (await yes.boundingBox())!;
  await expect(page.locator('#dialogue.settling')).toHaveCount(0);
  await page.keyboard.press('Escape'); // 有選項時等於不要
  await expect(line(page)).toContainText('想好了再來找我');
  await pressNext(page);
  await expect(page.locator('#talk-guard')).toBeHidden();
  await page.click('[data-place=elder]');
  await expect(talk(page)).toBeVisible({ timeout: 20_000 });
  for (let n = 0; n < 60 && !await yes.isVisible(); n++) { await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await page.waitForTimeout(60); }
  for (let n = 0; n < 4; n++) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(line(page)).toHaveText(last);
  await yes.click();
  await expect(talk(page)).toBeHidden();
});

test('村民：按「下一步」聽下一句，按「離開」才結束；對話中仍可調整聲音', async ({ page }, info) => {
  await village(page);
  await page.click('[data-place=granny]');
  await expect(talk(page)).toBeVisible({ timeout: 20_000 });
  const first = (await line(page).textContent())!;
  await expect(talk(page).getByRole('button')).toHaveText(['離開', '下一步', '對話紀錄']);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('villager.png') });
  const sound = (await page.locator('#village-screen .sound-button').boundingBox())!;
  await page.mouse.click(sound.x + sound.width / 2, sound.y + sound.height / 2);
  await expect(page.locator('#sound-panel')).toBeVisible();
  await page.click('#mute');
  await page.screenshot({ path: info.outputPath('sound.png') });
  await expect(line(page)).toHaveText(first);
  await page.mouse.click(12, 12); // 先關掉面板
  await expect(page.locator('#sound-panel')).toBeHidden();
  await expect(line(page)).toHaveText(first);
  await pressNext(page);
  await expect(line(page)).not.toHaveText(first);
  await talk(page).getByRole('button', { name: '離開' }).click();
  await expect(talk(page)).toBeHidden();
  await expect(page.locator('#talk-guard')).toBeHidden();
  await page.click('[data-place=granny]');
  await expect(talk(page)).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('Escape');
  await expect(talk(page), 'Esc 也能結束').toBeHidden();
});

test('對話紀錄：對話中、村莊、地圖和關卡都能回看；看完回到原來那句，選項不能改，重新開始就清空', async ({ page }, info) => {
  await village(page);
  const log = page.locator('#talk-log');
  const rows = log.locator('li');
  await page.click('#village-screen .open-log');
  await expect(rows).toHaveText(['還沒有人說過話。']);
  await page.keyboard.press('Escape');
  await expect(page.locator('#village-screen .open-log')).toBeFocused();
  await page.click('[data-place=elder]');
  await expect(talk(page)).toBeVisible({ timeout: 20_000 });
  const first = (await line(page).textContent())!;
  await pressNext(page);
  await expect(line(page)).not.toHaveText(first);
  const second = (await line(page).textContent())!;
  await talk(page).getByRole('button', { name: '對話紀錄' }).click();
  await expect(rows.locator('p')).toHaveText([first, second]);
  await expect(rows.first().locator('strong')).toHaveText('村長');
  await expect(rows.first().locator('img')).toBeVisible();
  await page.keyboard.press('Enter'); // 紀錄開著時，後面的對話不動
  await page.keyboard.press('Space');
  await log.getByRole('button', { name: '關閉' }).click();
  await expect(log).toBeHidden();
  await expect(line(page), '回到原來那句').toHaveText(second);
  await skipTalk(page);
  await expect(page.locator('#dialogue.settling')).toHaveCount(0);
  const before = (await page.evaluate(() => localStorage.getItem('python-adventure-save-1.3')))!;
  await talk(page).getByRole('button', { name: '對話紀錄' }).click();
  await expect(log.getByRole('button')).toHaveText(['再聽一次', '再聽一次', '再聽一次', '關閉']);
  await expect(rows.filter({ has: page.getByRole('button', { name: '再聽一次' }) }).locator('strong')).toHaveText(['村長', '村長', '村長']);
  await page.screenshot({ path: info.outputPath('log.png') });
  await page.keyboard.press('Escape');
  await expect(talk(page).locator('[data-act=yes]')).toBeVisible();
  await talk(page).locator('[data-act=no]').click();
  await expect(line(page)).toContainText('想好了再來找我');
  await pressNext(page);
  await expect(page.locator('#talk-guard')).toBeHidden();
  // 結束後：村莊、地圖都看得到，也沒有動到存檔
  await page.click('#village-screen .open-log');
  await expect(log.locator('.chosen')).toHaveText('你選了「等一下」');
  await expect(rows.last()).toContainText('想好了再來找我');
  const count = await rows.count();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => localStorage.getItem('python-adventure-save-1.3'))).toBe(before);
  await page.click('#village-back');
  await page.click('#map-save');
  await page.screenshot({ path: info.outputPath('map.png') });
  await page.click('#settings-save .open-log');
  await expect(rows).toHaveCount(count);
  await page.keyboard.press('Escape');
  await page.click('#restart-game');
  await page.click('#restart-game');
  await page.locator('#choose-screen').getByRole('button', { name: '男勇者' }).click();
  await page.click('#map-save');
  await page.click('#settings-save .open-log');
  await expect(rows, '重新開始就清空').toHaveText(['還沒有人說過話。']);
});

test('對話紀錄：關卡的「關卡目標」分頁打得開；開著時後面開始說話就讓開，最多留 100 句', async ({ page }) => {
  await withSave(page, { cleared: CAVE.slice(0, 6) });
  await enterLevel(page, 'v1-07');
  await skipTalk(page);
  const log = page.locator('#talk-log');
  await page.click('#to-settings');
  const said = await (await page.click('#talks .open-log'), log.locator('li')).count();
  expect(said).toBeGreaterThan(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#talks .open-log')).toBeFocused();
  await page.click('#talks .open-log');
  await page.locator('#replay-intro').evaluate((button: HTMLElement) => button.click());
  await expect(talk(page)).toBeVisible();
  await expect(log).toBeHidden();
  await skipTalk(page);
  for (let n = said * 2; n <= 100; n += said) {
    await page.locator('#replay-intro').evaluate((button: HTMLElement) => button.click());
    await skipTalk(page);
  }
  await page.click('#talks .open-log');
  await expect(log.locator('li')).toHaveCount(100);
});
