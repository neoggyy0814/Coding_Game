import { expect, type Page } from '@playwright/test';

/** 開啟測試頁，選關卡、換上指定道具後出發 */
export async function enterLevel(page: Page, level: string, items: string[] = []): Promise<void> {
  await page.goto('./');
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.click('#tools summary');
  await page.selectOption('#level', level);
  for (const item of items) await wear(page, item);
  await page.click('#depart');
  await expect(page.locator('#level-screen')).toBeVisible();
}

export async function wear(page: Page, item: string): Promise<void> {
  await page.locator('#bag').getByRole('button', { name: item, exact: true }).click();
  await page.locator('#item-detail button').click();
}

export async function typeCode(page: Page, code: string): Promise<void> {
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(code);
}
