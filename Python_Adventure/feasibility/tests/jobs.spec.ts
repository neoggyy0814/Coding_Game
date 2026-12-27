/** 盜賊、魔法師、僧侶的動作圖：只在測試場與裝備畫面用到，用到才載入 */
import { expect, test } from '@playwright/test';
import { openGame, swapTo, typeCode, wear } from './helpers.ts';

const BESIDE = 'enemy = hero.findNearest()\nhero.moveUp()\nhero.moveRight(3)\nhero.attackEnemy(enemy)\n';
const RUNS = [
  { job: 'thief', items: ['匕首', '銀匕首'], code: `${BESIDE}hero.moveLeft()\nhero.moveDown(2)\nhero.moveRight()\nhero.attackEnemy(enemy)` },
  { job: 'mage', items: ['銀法杖'], code: `${BESIDE}hero.moveUp()\nhero.castSkill("fireball", enemy)` },
  { job: 'monk', items: ['木法杖'], code: 'hero.lookAt("down")\nhero.castSkill("heal")\nhero.waitMoment(3)\nhero.lookAt("up")\nhero.castSkill("heal")\nhero.waitMoment(1)' },
];
for (const { job, items, code } of RUNS) test(`${job}：裝備畫面與動作用自己的圖，換上才載入`, async ({ page }, info) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const problems: string[] = [];
  const sheets = new Set<string>();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('request', (r) => { const name = /(thief|mage|monk)_\w+_sheet/.exec(r.url()); if (name) sheets.add(name[1]!); });
  await openGame(page);
  await page.click('#tools summary');
  await page.selectOption('#level', 'test-03');
  expect([...sheets]).toEqual([]);
  await swapTo(page, job);
  await expect(page.locator(`#portrait img[src*="${job}_front_512"]`)).toBeVisible();
  for (const item of items) await wear(page, item);
  await page.click('#depart');
  await typeCode(page, code);
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('程式執行完畢', { timeout: 60_000 });
  expect([...sheets]).toEqual([job]);
  const last = await page.locator('#seek').evaluate((el: HTMLInputElement) => Number(el.max));
  for (let at = 0; at <= last; at += 3) {
    await page.locator('#seek').evaluate((el: HTMLInputElement, v) => { el.value = String(v); el.dispatchEvent(new Event('input')); }, at);
    await page.locator('#stage').screenshot({ path: info.outputPath(`f${String(at).padStart(3, '0')}.png`) });
  }
  expect(problems).toEqual([]);
});
