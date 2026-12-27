import { writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { enterLevel, typeCode } from './helpers.ts';

async function open(page: Page, items: string[] = []): Promise<string[]> {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await enterLevel(page, 'test-01', items);
  return requests;
}

/** 網站的根網址；放在子目錄時也適用 */
const siteOf = (page: Page) => new URL('./', page.url()).href;

test('自動檢測全部通過（一般 HTTP 網站，無特殊標頭）', async ({ page }, info) => {
  const requests = await open(page);
  expect(await page.evaluate(() => isSecureContext)).toBe(false);
  await page.click('#check');
  await expect(page.locator('#summary')).toContainText('項中通過', { timeout: 60_000 });
  const report = await page.locator('#results').getAttribute('data-report');
  await writeFile(info.outputPath('report.json'), report!);
  await page.screenshot({ path: info.outputPath('checks.png'), fullPage: true });
  console.log(report);
  expect(await page.locator('#results tr.failed').allTextContents()).toEqual([]);
  expect(await page.locator('#results tr').count()).toBeGreaterThanOrEqual(13);
  expect(requests.filter((u) => /^https?:/.test(u) && !u.startsWith(siteOf(page)))).toEqual([]);
});

test('實際操作：輸入程式、執行、標示行號、過關', async ({ page }, info) => {
  await open(page);
  await page.click('#run');
  await expect(page.locator('.running-line')).toBeVisible();
  await page.waitForTimeout(2600);
  await page.screenshot({ path: info.outputPath('playing.png') });
  await expect(page.locator('#message')).toHaveText('完成目標！', { timeout: 40_000 });
  await expect(page.locator('#output')).toContainText('打倒了 測試史萊姆');

  await typeCode(page, 'hero.moveRight()\nhero.moveRigth()');
  await page.click('#run');
  await expect(page.locator('#message')).toHaveText('第 2 行：沒有「moveRigth」這個指令。你是不是要寫「moveRight」？');
  await expect(page.locator('.cm-lintRange-error')).toBeVisible();
});

test('自動完成會列出角色指令', async ({ page }) => {
  await open(page);
  await typeCode(page, '');
  await page.keyboard.type('hero.at');
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('attackEnemy');
});

test('只用鍵盤：輸入代表字母，按 Enter 完成指令', async ({ page }, info) => {
  await open(page, ['生命墜飾']); // 首飾才會列出尋敵、轉向與說話
  await typeCode(page, '');
  const popup = page.locator('.cm-tooltip-autocomplete');
  const selected = popup.locator('li[aria-selected]');
  /** 輸入、確認第一個候選、按鍵完成 */
  const pick = async (typed: string, label: string, key = 'Enter') => {
    await page.keyboard.type(typed);
    await expect(selected).toContainText(label);
    await page.waitForTimeout(120); // 候選剛出現時，編輯器會短暫忽略 Enter 以防誤按
    await page.keyboard.press(key);
    await expect(popup).toBeHidden();
  };
  await page.keyboard.type('r');
  await expect(selected).toContainText('moveRight');
  await page.screenshot({ path: info.outputPath('candidates.png') });
  await page.waitForTimeout(120);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await pick('D', 'moveDown');
  await page.keyboard.press('Enter');
  await pick('w', 'sayWords');
  await page.keyboard.type('hi r');
  await page.waitForTimeout(300);
  await expect(popup, '文字裡不應出現候選').toBeHidden();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('enemy = ');
  await pick('hero.n', 'findNearest');
  await page.keyboard.press('Enter');
  await pick('at', 'attackEnemy', 'Tab');
  await pick('e', 'enemy');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await pick('a', 'lookAt');
  await pick('l', '"left"');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await pick('m', 'waitMoment');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x = 1');
  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  await page.waitForTimeout(300);
  await expect(popup, '完整打完的名稱不應再跳出候選').toBeHidden();
  await expect.poll(() => page.locator('.cm-line').allTextContents()).toEqual([
    'hero.moveRight()', 'hero.moveDown()', 'hero.sayWords("hi r")', 'enemy = hero.findNearest()', 'hero.attackEnemy(enemy)', 'hero.lookAt("left")', 'hero.waitMoment()', 'x = 1', 'x',
  ]);
});

test('卡死時按「停止」可中止，之後正常執行', async ({ page }) => {
  await open(page);
  await typeCode(page, 'sum(iter(int, 1))');
  await page.click('#run');
  await page.waitForTimeout(500);
  await page.click('#stop');
  await expect(page.locator('#message')).toContainText('可以修改後再執行', { timeout: 30_000 });
  await typeCode(page, 'print("恢復")');
  await page.click('#run');
  await expect(page.locator('#output')).toHaveText('恢復');
});

test('隔離由瀏覽器執行：背景執行緒內的原生 JavaScript 也不能連網或存取本站', async ({ page }) => {
  await open(page);
  const probe = async (site: string) => {
    const attempt = async (action: () => unknown) => {
      try { return `可用：${await action()}`; } catch (e) { return `擋下：${(e as Error).name}`; }
    };
    return {
      來源: self.origin,
      同站連線: await attempt(() => {
        const x = new XMLHttpRequest();
        x.open('GET', `${site}index.html`, false);
        x.send();
        return x.status;
      }),
      載入程式: await attempt(async () => Object.keys(await import(/* @vite-ignore */ `${site}runtime/pyodide.js`))),
      資料庫: await attempt(() => indexedDB.open('x')),
      動態程式碼: await attempt(() => new Function('return 1')()),
    };
  };
  expect(page.workers()).toHaveLength(1);
  const inside = await page.workers()[0]!.evaluate(probe, siteOf(page));
  console.log(inside);
  expect(inside.來源).toBe('null');
  for (const key of ['同站連線', '載入程式', '資料庫', '動態程式碼'] as const) expect(inside[key], key).toMatch(/^擋下/);
  // 對照組：同一段檢查在主頁面可以連線，證明上面的失敗來自隔離
  expect((await page.evaluate(probe, siteOf(page))).同站連線).toBe('可用：200');
});
