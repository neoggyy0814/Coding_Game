import { expect, type Page } from '@playwright/test';
import data from '../data/items.json' with { type: 'json' };

/** 開啟前先放好存檔；沒有指定時擁有全部道具，並穿好木劍、木盾、布衣、布手套與皮鞋。重新整理不會再放一次 */
export async function withSave(page: Page, save: Record<string, unknown> = {}): Promise<void> {
  // 沒寫 members 時，最外層的 worn、codes、cleared 就是勇者的
  const own = { worn: data.trial.worn, codes: {}, cleared: [], ...save };
  // 過了第 9B 關就拿過戒指，免得開啟時跳出「補上」的說明；要測補發時自己寫 version
  if (!('version' in save) && Array.isArray(save.cleared) && save.cleared.includes('v1-09b') && Array.isArray(save.owned)) save = { ...save, owned: [...save.owned, 'ring_mana'] };
  const text = JSON.stringify({
    game: 'python-adventure', version: 8, members: { hero: { worn: own.worn, codes: own.codes, cleared: own.cleared } }, hero: 'hero', cleared: [], job: 'hero', opened: [], picked: [], seen: [], events: [], gold: 0, keys: 0,
    owned: data.items.map((item) => item.id), ...save,
  });
  await page.addInitScript((value) => { if (window === top && localStorage.getItem('python-adventure-save') === null) localStorage.setItem('python-adventure-save', value); }, text);
}

/** 開啟遊戲等 Python 就緒；沒有存檔時先選男勇者 */
export async function openGame(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  const choose = page.locator('#choose-screen');
  if (await choose.isHidden()) return;
  await choose.getByRole('button', { name: '男勇者' }).click();
  await expect(page.locator('#map-screen')).toBeVisible();
}

/** 進關前的提醒：沒帶鑰匙就按過去，沒戴眼鏡就直接挑戰；沒有提醒也可以 */
export async function answerTip(page: Page): Promise<void> {
  const talk = page.locator('#dialogue');
  await expect(page.locator('#level-screen').or(talk).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  if (await page.locator('#level-screen').isVisible()) return;
  const challenge = talk.getByRole('button', { name: '直接挑戰' });
  if (await challenge.isVisible()) await challenge.click();
  else await pressEnter(page);
}

/** 開啟測試頁，選關卡、換上指定道具後出發 */
export async function enterLevel(page: Page, level: string, items: string[] = []): Promise<void> {
  await openGame(page);
  await page.click('#tools summary');
  await page.selectOption('#level', level);
  for (const item of items) await wear(page, item);
  await page.click('#depart');
  await answerTip(page);
  await expect(page.locator('#level-screen')).toBeVisible();
}

/** 一句一句按到這段對話結束，或到要選擇的那一句；一直聊的對話直接離開 */
export async function skipTalk(page: Page, timeout = 30_000): Promise<void> {
  await expect(page.locator('#dialogue')).toBeVisible({ timeout });
  await page.locator('#dialogue').evaluate(async (box: HTMLElement) => {
    let closed = false; // 緊接著開始的下一段對話不算在內
    const seen = new MutationObserver((changes) => { closed ||= changes.some((c) => c.oldValue === null); });
    seen.observe(box, { attributeFilter: ['hidden'], attributeOldValue: true });
    const press = (target: HTMLElement, key: string) => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    const shown = (act: string) => !box.querySelector<HTMLElement>(`[data-act=${act}]`)!.hidden;
    for (const end = Date.now() + 60_000; Date.now() < end; await new Promise((done) => setTimeout(done, 20))) {
      const card = document.querySelector<HTMLElement>('#level-gift');
      if (box.hidden && card && !card.hidden && card.textContent!.includes('習得')) { // 劇情中間的卡片，關掉後接著說
        card.querySelector('button')!.click();
        closed = false;
        await new Promise((done) => setTimeout(done, 100));
        seen.takeRecords();
        closed = false;
        continue;
      }
      if (closed) return seen.disconnect();
      if (box.matches('.fresh, .acting')) continue;
      if (box.matches('.asking')) return seen.disconnect();
      press(box, shown('no') ? 'Escape' : 'Enter');
    }
    throw new Error('對話一直沒有結束');
  });
}

/** 按 Enter 或空白鍵；剛換句或剛說完時先等一下 */
export async function pressEnter(page: Page, key: 'Enter' | 'Space' = 'Enter'): Promise<void> {
  await expect(page.locator('#dialogue.fresh:not([hidden]), #talk-guard:not([hidden])')).toHaveCount(0);
  await page.keyboard.press(key);
}

/** 有對話時按到結束或要選擇的那一句，其他時候按 Esc */
export async function pressEscape(page: Page): Promise<void> {
  if (await page.locator('#dialogue:not(.asking)').isVisible()) await skipTalk(page);
  else await page.keyboard.press('Escape');
}

/** 移到圖示上，等說明換成這一件 */
export async function lookAtItem(page: Page, item: string): Promise<void> {
  await page.locator('#bag').getByRole('button', { name: item, exact: true }).hover();
  await expect(page.locator('#item-detail strong')).toHaveText(item);
}

/** 點背包裡的圖示直接裝備 */
export async function wear(page: Page, item: string): Promise<void> {
  await page.locator('#bag').getByRole('button', { name: item, exact: true }).click();
}

export async function typeCode(page: Page, code: string): Promise<void> {
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(code);
}

/** 等過關畫面出現，跳過動畫後關掉，回到關卡畫面 */
export async function closeReward(page: Page): Promise<void> {
  const screen = page.locator('#reward-screen');
  await expect(screen).toBeVisible({ timeout: 40_000 });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(screen).toBeHidden();
}

/** 在整裝畫面換人；已經在場上就不動 */
export async function swapTo(page: Page, job: string): Promise<void> {
  const button = page.locator(`#swap-bar [data-job=${job}]`);
  if (await button.getAttribute('aria-disabled') === null) await button.click();
}
