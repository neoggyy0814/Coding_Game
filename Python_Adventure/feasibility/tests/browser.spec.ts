import { writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page): Promise<string[]> {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('/');
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  return requests;
}

async function typeCode(page: Page, code: string): Promise<void> {
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(code);
}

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
  expect(requests.filter((u) => /^https?:/.test(u) && !u.startsWith('http://school.test:4173/'))).toEqual([]);
});

test('實際操作：輸入程式、執行、標示行號、過關', async ({ page }, info) => {
  await open(page);
  await page.click('#run');
  await expect(page.locator('.running-line')).toBeVisible();
  await page.waitForTimeout(2600);
  await page.screenshot({ path: info.outputPath('playing.png') });
  await expect(page.locator('#message')).toHaveText('完成目標！', { timeout: 40_000 });
  await expect(page.locator('#output')).toContainText('打倒了 測試史萊姆');

  await typeCode(page, 'hero.right()\nhero.rigth()');
  await page.click('#run');
  await expect(page.locator('#message')).toHaveText('第 2 行：沒有「rigth」這個指令。你是不是要寫「right」？');
  await expect(page.locator('.cm-lintRange-error')).toBeVisible();
});

test('自動完成會列出角色指令', async ({ page }) => {
  await open(page);
  await typeCode(page, '');
  await page.keyboard.type('hero.at');
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('attack');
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
  const probe = async (origin: string) => {
    const attempt = async (action: () => unknown) => {
      try { return `可用：${await action()}`; } catch (e) { return `擋下：${(e as Error).name}`; }
    };
    return {
      來源: self.origin,
      同站連線: await attempt(() => {
        const x = new XMLHttpRequest();
        x.open('GET', `${origin}/index.html`, false);
        x.send();
        return x.status;
      }),
      載入程式: await attempt(async () => Object.keys(await import(/* @vite-ignore */ `${origin}/runtime/pyodide.js`))),
      資料庫: await attempt(() => indexedDB.open('x')),
      動態程式碼: await attempt(() => new Function('return 1')()),
    };
  };
  expect(page.workers()).toHaveLength(1);
  const inside = await page.workers()[0]!.evaluate(probe, 'http://school.test:4173');
  console.log(inside);
  expect(inside.來源).toBe('null');
  for (const key of ['同站連線', '載入程式', '資料庫', '動態程式碼'] as const) expect(inside[key], key).toMatch(/^擋下/);
  // 對照組：同一段檢查在主頁面可以連線，證明上面的失敗來自隔離
  expect((await page.evaluate(probe, 'http://school.test:4173')).同站連線).toBe('可用：200');
});
