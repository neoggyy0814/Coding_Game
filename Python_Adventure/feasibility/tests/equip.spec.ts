import { expect, test, type Page } from '@playwright/test';
import { enterLevel, openGame, swapTo, wear, withSave } from './helpers.ts';

const slot = (page: Page, id: string) => page.locator(`[data-slot=${id}]`);
const cell = (page: Page, name: string) => page.locator('#bag').getByRole('button', { name, exact: true });
const detail = (page: Page) => page.locator('#item-detail');

test('點背包的圖示直接裝備：空欄位、替換、連點、鍵盤、按鈕、重新整理後保留', async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await withSave(page, { owned: ['sword_wood', 'sword_iron', 'shield_wood', 'head_leather'], worn: { body: 'body_cloth' } });
  await openGame(page);
  await page.click('#map-equip');

  // 移上只看說明，不換裝
  await cell(page, '木劍').hover();
  await expect(detail(page)).toContainText('近戰攻擊 +5');
  await expect(slot(page, 'main')).toHaveAttribute('aria-label', '主手：空');

  await wear(page, '木劍');
  await expect(slot(page, 'main')).toHaveAttribute('aria-label', '主手：木劍');
  await page.waitForTimeout(120);
  await page.screenshot({ path: info.outputPath('just-worn.png') });
  await cell(page, '鐵劍').dblclick();
  await expect(slot(page, 'main'), '連點不會又換回來').toHaveAttribute('aria-label', '主手：鐵劍');
  await expect(cell(page, '木劍')).toBeVisible();

  // 點身上的圖示不會卸下；卸下要按按鈕
  await slot(page, 'main').click();
  await expect(slot(page, 'main')).toHaveAttribute('aria-label', '主手：鐵劍');
  await detail(page).getByRole('button', { name: '卸下' }).click();
  await expect(slot(page, 'main')).toHaveAttribute('aria-label', '主手：空');
  await page.locator('#bag-tabs').getByRole('button', { name: '全部' }).click();

  // 鍵盤：聚焦顯示說明，Enter 與空白鍵都會裝備
  await cell(page, '木盾').focus();
  await expect(detail(page)).toContainText('木盾');
  await page.keyboard.press('Enter');
  await expect(slot(page, 'off')).toHaveAttribute('aria-label', '副手：木盾');
  await cell(page, '皮帽').focus();
  await page.keyboard.press('Space');
  await expect(slot(page, 'head')).toHaveAttribute('aria-label', '頭部：皮帽');

  // 移往按鈕途中經過其他圖示，不換掉原本選的那一件
  await cell(page, '鐵劍').hover();
  await expect(detail(page)).toContainText('鐵劍');
  const [from, to] = [(await cell(page, '鐵劍').boundingBox())!, (await detail(page).getByRole('button').boundingBox())!];
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 25 });
  await expect(detail(page)).toContainText('鐵劍');
  await detail(page).getByRole('button', { name: '裝備' }).click();
  await expect(slot(page, 'main')).toHaveAttribute('aria-label', '主手：鐵劍');

  await page.reload();
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.click('#map-equip');
  for (const [id, name] of [['main', '主手：鐵劍'], ['off', '副手：木盾'], ['head', '頭部：皮帽']] as const) await expect(slot(page, id)).toHaveAttribute('aria-label', name);
});

test('飾品兩格：先放空格，滿了換第一格，點過欄位就換那一格；雙匕首；說明都放得下', async ({ page }, info) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await enterLevel(page, 'test-09');
  await page.click('#back');
  await page.selectOption('#level', 'test-09');
  for (const id of ['accessory1', 'accessory2']) {
    await slot(page, id).click();
    const off = detail(page).getByRole('button', { name: '卸下' });
    if (await off.isVisible()) await off.click();
  }
  await page.locator('#bag-tabs').getByRole('button', { name: '飾品' }).click();
  const names = async () => [await slot(page, 'accessory1').getAttribute('aria-label'), await slot(page, 'accessory2').getAttribute('aria-label')].map((text) => text!.slice(3));
  // 剛才點過第二格，第一件放那裡
  await wear(page, '力量戒指');
  expect(await names()).toEqual(['空', '力量戒指']);
  await wear(page, '魔力戒指');
  expect(await names()).toEqual(['魔力戒指', '力量戒指']);
  await wear(page, '生命墜飾');
  expect(await names(), '滿了換第一格').toEqual(['生命墜飾', '力量戒指']);
  await slot(page, 'accessory2').click();
  await wear(page, '魔力戒指');
  expect(await names(), '換點過的那一格').toEqual(['生命墜飾', '魔力戒指']);

  await swapTo(page, 'thief');
  const daggers = await page.locator('#bag button').evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')!).filter((name) => name.includes('匕首')));
  for (const name of daggers.slice(0, 2)) await wear(page, name);
  await expect(slot(page, 'main')).toHaveAttribute('aria-label', /匕首/);
  if (daggers.length > 1) await expect(slot(page, 'off')).toHaveAttribute('aria-label', /匕首/);

  // 每個職業的每件道具，說明與比較都不會被切掉
  for (const job of ['hero', 'warrior', 'mage', 'archer', 'thief', 'monk']) {
    await swapTo(page, job);
    const cut = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#bag button')].flatMap((button) => {
      button.focus();
      const box = document.querySelector('#item-detail')!;
      const text = box.querySelector('div')!;
      return text.scrollHeight > box.clientHeight || box.scrollWidth > box.clientWidth ? [`${button.getAttribute('aria-label')} ${text.scrollHeight}/${box.clientHeight}`] : [];
    }));
    expect.soft(cut, job).toEqual([]);
  }
  await page.screenshot({ path: info.outputPath('detail.png') });
});

test('商店：移上就看說明，點了不會購買或裝備，確認購買時不換', async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openGame(page);
  await page.click('#tools summary');
  await page.click('#try-shop');
  const shop = page.locator('#shop-screen');
  const good = (name: string) => shop.locator('.goods').getByRole('button', { name: new RegExp(`^${name}，`) });
  await good('皮帽').hover();
  await expect(shop.locator('.detail')).toContainText('皮帽');
  await good('木盾').click();
  await expect(shop.locator('.detail')).toContainText('木盾');
  await expect(shop.locator('.gold')).toHaveText('5000');
  await shop.getByRole('button', { name: '購買', exact: true }).click();
  await good('皮帽').hover();
  await page.waitForTimeout(300);
  await expect(shop.locator('.detail')).toContainText('木盾');
  await page.screenshot({ path: info.outputPath('shop.png') });
  await shop.getByRole('button', { name: '確定購買' }).click();
  await expect(good('木盾')).toHaveAttribute('aria-label', /已擁有/);
});
