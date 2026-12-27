/** 第 12B 關的專用武器：過關得到、裝備後才有招式，各種招式的畫面 */
import { expect, test, type Page } from '@playwright/test';
import { answerTip, typeCode, withSave, skipTalk, pressEscape } from './helpers.ts';

const ROAD_B = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09b', 'v1-10b', 'v1-11b'];
const EVENTS = ['village-arrived', 'village-elder', 'reminded-warrior', 'reminded-archer', 'reminded-thief', 'reminded-monk'];
const BASE = { body: 'body_cloth', accessory1: 'amulet_adventurer' };
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('python-adventure-save-1.3')!));

async function open(page: Page, save: Record<string, unknown>): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await withSave(page, { events: EVENTS, gold: 100, seen: ['v1-12b', 'v1-09a'], gifts: ['v1-09a'], owned: ['sword_wood', 'amulet_adventurer', 'bow_short', 'arrow_wood'], ...save });
  await page.goto('./');
  await page.evaluate(() => document.fonts.ready);
  return problems;
}
async function enter(page: Page, name = '12B'): Promise<void> {
  await page.locator('.map-node', { hasText: name }).evaluate((el: HTMLElement) => el.click());
  await answerTip(page);
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await skipTalk(page, 2000).catch(() => {}); // 看過開場就沒有
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
}
const KILL = 'enemy = hero.findNearest()\nwhile enemy.health > 0:\n    hero.attackEnemy(enemy)\n';

for (const [width, height] of [[1366, 768], [1920, 1080]] as const) test(`聖劍 ${width}：第一次過 12B 得到，換上才會聖光波，再過一次不重複`, async ({ page }, info) => {
  test.setTimeout(180_000);
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await page.setViewportSize({ width, height });
  const problems = await open(page, { cleared: ROAD_B, worn: { ...BASE, main: 'sword_wood' } });
  await enter(page);
  const win = async () => {
    await typeCode(page, `${KILL}hero.moveDown()\nhero.moveRight(5)\nhero.moveUp(3)\n${KILL}hero.moveDown(3)\nhero.moveRight(2)`);
    await page.click('#run');
  };
  await win();
  await expect(page.locator('#dialogue')).toContainText('小妖精把一件寶物送給你', { timeout: 90_000 });
  await skipTalk(page);
  const treasure = page.locator('#reward-screen section', { hasText: '泉水的禮物' });
  await expect(treasure).toContainText('聖劍');
  await expect(treasure).toContainText('裝備後會聖光波');
  await expect(treasure).not.toContainText('已領過');
  await page.waitForTimeout(4500);
  await shot('reward');
  await page.reload();
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 }); // 程式載入前選關卡不會有反應
  await page.click('#tools summary');
  await page.selectOption('#level', 'v1-12b');
  const item = page.locator('#equip-screen [data-item=sword_holy]');
  await expect(item).toHaveCount(1);
  await item.hover();
  await shot('equip');
  await item.click();
  await expect.poll(async () => (await saved(page)).members.hero.worn.main).toBe('sword_holy');
  await page.waitForTimeout(400);
  await shot('worn');
  await page.click('#depart');
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await win();
  await expect(page.locator('#reward-screen')).toBeVisible({ timeout: 90_000 });
  await expect(treasure).toContainText('已領過');
  expect((await saved(page)).owned).not.toContain('sword_holy');
  expect(problems).toEqual([]);
});

const FIGHTS = [
  { job: 'hero', name: '勇者', worn: { ...BASE, main: 'sword_holy' }, code: 'hero.moveDown()\nenemy = hero.findNearest()\nwhile hero.distanceTo(enemy) > 2:\n    hero.waitMoment(0.5)\nhero.castSkill("lightwave", enemy)\nhero.waitMoment(1)', skill: '聖光波' },
  { job: 'warrior', name: '戰士', worn: { ...BASE, main: 'axe_quake' }, code: 'hero.waitMoment(2)\nhero.castSkill("whirlwind")\nhero.waitMoment(1)', skill: '迴旋斬' },
  { level: '9A', job: 'archer', name: '弓箭手', worn: { ...BASE, main: 'bow_gale', off: 'arrow_wood' }, code: 'hero.waitMoment(1)\nhero.castSkill("multishot", hero.findNearest())\nhero.waitMoment(1)', skill: '連射' },
  { job: 'thief', name: '盜賊', worn: { ...BASE, main: 'dagger_shadow' }, code: 'hero.castSkill("stealth")\nhero.waitMoment(3)', skill: '忍足' },
  { job: 'monk', name: '僧侶', worn: { ...BASE, main: 'staff_wood', off: 'scroll_holy' }, code: 'hero.castSkill("empower")\nhero.waitMoment(3)', skill: '增強' },
];
for (const { level, job, name, worn, code, skill } of FIGHTS) test(`${name}以前過了 12B，讀檔補上專用武器，${skill}放得出來`, async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const own = { codes: {}, cleared: [...ROAD_B, 'v1-12b'] };
  const problems = await open(page, { version: 12, cleared: [...own.cleared, 'v1-09a'], job, members: { hero: { ...own, worn: { ...BASE, main: 'sword_wood' } }, [job]: { ...own, worn } } });
  await enter(page, level);
  await page.click('#skills-button');
  await expect(page.locator('#skill-list')).toContainText(skill);
  await page.screenshot({ path: info.outputPath('skills.png') });
  await pressEscape(page);
  await typeCode(page, code);
  await page.click('#run');
  await expect(page.locator('#seek')).toBeEnabled({ timeout: 60_000 });
  await page.waitForTimeout(4500);
  await expect(page.locator('#message')).not.toContainText('第 ');
  for (let at = 14; at <= 72; at += 2) {
    await page.locator('#seek').evaluate((el: HTMLInputElement, v) => { el.value = String(v); el.dispatchEvent(new Event('input')); }, at);
    await page.waitForTimeout(60);
    await page.locator('#stage').screenshot({ path: info.outputPath(`f${at}.png`) });
  }
  expect(problems).toEqual([]);
});
