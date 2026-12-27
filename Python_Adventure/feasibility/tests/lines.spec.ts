/** 劇情台詞：由誰說、依情況換句，以及長句在對話框裡看得完 */
import { expect, test, type Page } from '@playwright/test';
import { enterLevel, answerTip, openGame, withSave, pressEnter } from './helpers.ts';

const PATH = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08'];
const TOWER = [...PATH, 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a', 'v1-13a'];
const DRESS = { body: 'body_cloth', accessory1: 'amulet_adventurer' };
const talk = (page: Page) => page.locator('#dialogue');

async function enter(page: Page, node: string, job: string, cleared: string[], worn: Record<string, string> = {}): Promise<void> {
  const own = { codes: {}, cleared };
  await withSave(page, {
    version: 10, cleared, seen: cleared, job, gold: 100, perfect: [], gifts: [], talks: {}, events: ['village-arrived', 'village-elder', 'castle-king', 'tower-story', 'guard-passed', `reminded-${job}`],
    owned: ['sword_wood', 'staff_wood', 'dagger', 'amulet_adventurer', 'shoes_normal', 'shoes_upgraded', 'gloves_leather', 'scroll_light'],
    members: { hero: { ...own, worn: { ...DRESS, main: 'sword_wood', ...worn } }, mage: { ...own, worn: { ...DRESS, main: 'staff_wood' } }, thief: { ...own, worn: { ...DRESS, main: 'dagger' } } },
  });
  await openGame(page);
  await page.locator('.map-node', { hasText: node }).evaluate((el: HTMLElement) => el.click());
}
/** 一句一句聽完；每一句都要整句在對話框裡 */
async function hear(page: Page, count: number): Promise<string[]> {
  const heard: string[] = [];
  for (let n = 0; n < count; n++) {
    await expect(talk(page).locator('p')).not.toHaveText(heard.at(-1)?.split('：').slice(1).join('：') ?? '', { timeout: 20_000 });
    heard.push(`${await talk(page).locator('strong').textContent()}：${await talk(page).locator('p').textContent()}`);
    await fits(page);
    if (n < count - 1) await pressEnter(page);
  }
  return heard;
}
async function fits(page: Page): Promise<void> {
  const [box, words] = [await talk(page).locator('.talk').boundingBox(), await talk(page).locator('p').boundingBox()];
  expect(words!.y >= box!.y && words!.y + words!.height <= box!.y + box!.height && box!.y >= 0, '整句都看得到').toBe(true);
}

// 鞋子欄空著時，進關會自動穿上皮鞋；只有穿著別的鞋子才會看到第二種
for (const [shoes, first] of [['shoes_normal', '拿到的皮鞋派上用場了。'], ['shoes_upgraded', '這裡應該可以用皮鞋跳過小溪。']] as const) {
  test(`9B 開場：穿${shoes === 'shoes_normal' ? '皮鞋' : '別的鞋子'}`, async ({ page }) => {
    await enter(page, '9B', 'hero', PATH, { shoes });
    await answerTip(page);
    await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
    expect(await hear(page, 2)).toEqual([`：${first}`, '勇者：穿著它就能跳過小溪了！']);
  });
}

test('9A 進關前的長句看得完', async ({ page }, info) => {
  await enter(page, '9A', 'hero', PATH);
  await expect(talk(page).locator('p')).toContainText('要確定敵人生命後比較好打。', { timeout: 20_000 });
  await fits(page);
  await page.screenshot({ path: info.outputPath('long.png') });
});

for (const [job, name] of [['mage', '勇者'], ['thief', '盜賊']] as const) {
  test(`14A：${job} 上場時，「什麼都看不到」由${name}說`, async ({ page }) => {
    await enter(page, '14A', job, TOWER);
    await answerTip(page);
    expect((await hear(page, 2))[1]).toBe(`${name}：什麼都看不到。`);
  });
}

test('盜賊之路第一關：盜賊上場，勇者也會說話', async ({ page }, info) => {
  await enter(page, '14A', 'thief', TOWER);
  await page.goto('./');
  await page.locator('#map-clip').focus();
  for (let n = 0; n < 12; n++) await page.keyboard.press('ArrowUp');
  await page.locator('.map-stop[aria-label^="盜賊之路 1/6"]').evaluate((el: HTMLElement) => el.click());
  expect((await hear(page, 2))[1]).toBe('勇者：上鎖了，應該很安全。');
  await page.screenshot({ path: info.outputPath('hero.png') });
});

test('第六關名字字幕完整呈現',async({page},info)=>{
  await enterLevel(page,'v1-06');
  await expect(talk(page).locator('p')).toHaveText('我 Gobu 才不會睡著……');
  await page.screenshot({path:info.outputPath('gobu.png')});
});

test('討伐第五次第二句字幕',async({page},info)=>{
  await enterLevel(page,'v1-09c-5');
  await expect(talk(page)).toContainText('看！我的新帽子！');
  await pressEnter(page);
  await expect(talk(page).locator('p')).toHaveText('呃……那是內褲。');
  await page.screenshot({path:info.outputPath('pants.png')});
});
