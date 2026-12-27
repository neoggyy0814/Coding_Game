import { expect, test, type Page } from '@playwright/test';
import { withSave } from './helpers.ts';

const FIRST = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08'];
const WORN: Record<string, object> = {
  hero: { body: 'body_cloth', main: 'sword_wood' }, warrior: { body: 'body_cloth', main: 'sword_wood' }, archer: { body: 'body_cloth', main: 'bow_short', off: 'arrow_wood' },
  thief: { body: 'body_cloth', main: 'dagger' }, monk: { body: 'body_cloth', main: 'staff_wood' }, mage: { body: 'body_cloth', main: 'staff_wood' },
};
const EVENTS = ['village-arrived', 'village-elder', 'village-shop', 'village-tavern', 'castle-arrived', 'castle-king', 'castle-monk', ...Object.keys(WORN).map((job) => `reminded-${job}`)];
const party = (jobs: string[], hero = 'hero') => ({
  version: 10, hero, gold: 77, cleared: [...FIRST, 'v1-09a', 'v1-09b', 'v1-10a', 'v1-10b', 'v1-11a', 'v1-11b', 'v1-camp', 'v1-12a', 'v1-12b'], events: EVENTS,
  members: Object.fromEntries(jobs.map((job) => [job, { worn: WORN[job], codes: { 'v1-09a': `# ${job} 的程式\n` }, cleared: job === 'hero' ? FIRST : ['v1-09a'] }])),
});
const saved = (page: Page) => page.evaluate(() => { window.dispatchEvent(new Event('pagehide')); return JSON.parse(localStorage.getItem('python-adventure-save-1.2') ?? localStorage.getItem('python-adventure-save')!); });
const names: Record<string, string> = { hero: '勇者', warrior: '戰士', archer: '弓箭手', thief: '盜賊', monk: '僧侶', mage: '魔法師' };

async function open(page: Page, save: Record<string, unknown>): Promise<void> {
  await withSave(page, save);
  await page.goto('./');
  await expect(page.locator('#map-screen')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
}
/** 走進村莊或城堡 */
async function enterTown(page: Page, town: string): Promise<void> {
  const node = page.locator('.map-node', { hasText: town === 'village' ? '村莊' : '城堡' });
  await node.evaluate((el: HTMLElement) => el.click());
  await expect(page.locator(`#${town}-screen`)).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(`#${town}-loading`)).toBeHidden({ timeout: 20_000 });
}
/** 按鈕沒有互相重疊、沒有超出容器、字放得下 */
async function fits(page: Page, bar: string, box: string): Promise<void> {
  expect(await page.locator(`${bar} button`).evaluateAll((all, name) => {
    const frame = document.querySelector(name)!.getBoundingClientRect();
    const boxes = all.map((el) => el.getBoundingClientRect());
    return boxes.flatMap((a, i) => [
      ...(a.left < frame.left || a.right > frame.right || a.top < frame.top || a.bottom > frame.bottom ? [`${i} 超出`] : []),
      ...(all[i]!.scrollWidth > all[i]!.clientWidth ? [`${i} 字太長`] : []),
      ...boxes.slice(i + 1).flatMap((b, k) => (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom ? [`${i} 和 ${i + k + 1} 重疊`] : [])),
    ]);
  }, box)).toEqual([]);
}

for (const [count, jobs] of [[1, ['hero']], [3, ['hero', 'warrior', 'archer']], [5, ['hero', 'warrior', 'archer', 'thief', 'monk']], [6, ['hero', 'warrior', 'mage', 'archer', 'thief', 'monk']]] as const) test(`整裝畫面：${count} 人時的換人按鈕`, async ({ page }, info) => {
  await open(page, party([...jobs], 'heroine'));
  await page.click('#map-equip');
  const buttons = page.locator('#swap-bar button');
  await expect(page.locator('#equip-screen select')).toHaveCount(0);
  await expect(buttons).toHaveCount(count === 1 ? 0 : count);
  await expect(page.locator('#job')).toHaveText('勇者');
  await page.screenshot({ path: info.outputPath(`equip-${count}.png`) });
  if (count === 1) return;
  await expect(buttons).toHaveText(jobs.map((job) => (job === 'hero' ? '上場中' : `換成${names[job]}`)));
  await fits(page, '#swap-bar', '#equip-screen .scene');
  const before = await saved(page);
  for (const job of [...jobs.slice(1), 'hero']) {
    await page.locator(`#swap-bar [data-job=${job}]`).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#job')).toHaveText(names[job]!);
    await expect(page.locator(`#swap-bar [data-job=${job}]`)).toHaveText('上場中');
    await expect(page.locator(`#swap-bar [data-job=${job}]`), '鍵盤焦點留在原處').toBeFocused();
    await expect(page.locator('#portrait')).toHaveAttribute('aria-label', new RegExp(`^${names[job]}，`));
    await page.waitForTimeout(150);
    await page.screenshot({ path: info.outputPath(`equip-${count}-${job}.png`) });
  }
  const after = await saved(page);
  expect(after.hero).toBe('heroine');
  for (const job of jobs) for (const part of ['codes', 'cleared']) expect(after.members[job][part], `${job} ${part}`).toEqual(before.members[job][part]);
  expect([after.gold, after.members.hero.worn], '勇者的裝備與金幣不變').toEqual([before.gold, before.members.hero.worn]);
});

test('整裝畫面：測試場六個職業排得下，不蓋住頭部與裝備格', async ({ page }, info) => {
  await open(page, party(['hero']));
  await page.click('#tools summary');
  await page.selectOption('#level', 'test-03');
  await expect(page.locator('#swap-bar button')).toHaveCount(6);
  await fits(page, '#swap-bar', '#equip-screen .scene');
  for (const job of ['mage', 'archer', 'hero']) {
    await page.click(`#swap-bar [data-job=${job}]`);
    await page.waitForTimeout(400);
    await page.screenshot({ path: info.outputPath(`equip-6-${job}.png`) });
  }
  const [bar, left, right] = await Promise.all(['#swap-bar', '#slots-left', '#slots-right'].map((id) => page.locator(id).boundingBox()));
  expect(bar!.x).toBeGreaterThanOrEqual(left!.x + left!.width - 1);
  expect(bar!.x + bar!.width).toBeLessThanOrEqual(right!.x + 1);
});

for (const town of ['village', 'castle'] as const) test(`${town === 'village' ? '村莊' : '城堡'}：點「現在上場」換人，留在原地`, async ({ page }, info) => {
  await open(page, party(Object.keys(WORN)));
  await enterTown(page, town);
  const [card, box, screen] = [page.locator(`#${town}-member`), page.locator(`#${town}-swap`), page.locator(`#${town}-screen`)];
  await expect(card).toContainText('勇者');
  await expect(box).toBeHidden();
  await card.click();
  await expect(box.locator('button')).toHaveText(['上場中', '換成戰士', '換成魔法師', '換成弓箭手', '換成盜賊', '換成僧侶']);
  await fits(page, `#${town}-swap`, `#${town}-screen .village-panel`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath(`${town}-open.png`) });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(box, 'Esc 收起來').toBeHidden();
  await expect(card).toBeFocused();
  const picture = () => screen.locator('canvas').evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const before = await picture();
  for (const job of ['archer', 'monk']) {
    await card.press('Enter');
    await box.locator(`[data-job=${job}]`).click();
    await expect(box).toBeHidden();
    await expect(card).toContainText(names[job]!);
    await expect(card).toBeFocused();
    await expect(card.locator('img')).toHaveAttribute('src', new RegExp(`face_${job}`));
    await expect(screen).toContainText(`點一個地方，${names[job]}就會走過去。`);
    await expect(screen).toBeVisible();
    await page.waitForTimeout(600);
    expect(await picture()).not.toBe(before);
    await page.screenshot({ path: info.outputPath(`${town}-${job}.png`) });
  }
  if (town === 'castle') await expect(screen.locator('[data-place=monk]'), '僧侶自己在走動，不會有兩個').toBeHidden();
  expect((await saved(page)).job).toBe('monk');
  await page.click(`#${town}-back`);
  await expect(page.locator('#map-member')).toContainText('僧侶');
});

test('村莊：只有勇者時，點卡片說明夥伴在哪裡加入', async ({ page }, info) => {
  await open(page, party(['hero']));
  await enterTown(page, 'village');
  await page.click('#village-member');
  await expect(page.locator('#village-swap')).toContainText('夥伴會在酒館和旅途中加入');
  await expect(page.locator('#village-swap button')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('alone.png') });
});

test('舊存檔沿用原來的勇者，不再問；重新開始才重選', async ({ page }) => {
  await open(page, { ...party(['hero', 'warrior'], 'heroine'), version: 8 });
  await expect(page.locator('#choose-screen')).toBeHidden();
  await expect(page.locator('#face')).toHaveAttribute('src', /face_heroine/);
  await page.click('#map-equip');
  await expect(page.getByRole('button', { name: /換成[男女]勇者/ })).toHaveCount(0);
});
