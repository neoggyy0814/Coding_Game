import { expect, test, type Page } from '@playwright/test';
import { enterLevel, typeCode, wear, withSave } from './helpers.ts';

interface Played { seconds: number; loop: boolean; loopStart: number; loopEnd: number; offset: number; stopped: boolean }

/** 記下每次實際播放的聲音；以長度辨認是哪個檔案 */
async function listen(page: Page): Promise<() => Promise<Played[]>> {
  await page.addInitScript(() => {
    const played: unknown[] = [];
    (window as unknown as { played: unknown[] }).played = played;
    const { start, stop } = AudioBufferSourceNode.prototype;
    const records = new WeakMap<AudioBufferSourceNode, { stopped: boolean }>();
    AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0) {
      const record = { seconds: this.buffer!.duration, loop: this.loop, loopStart: this.loopStart, loopEnd: this.loopEnd, offset, stopped: false };
      records.set(this, record);
      played.push(record);
      start.call(this, when, offset);
    };
    AudioBufferSourceNode.prototype.stop = function (when = 0) {
      const record = records.get(this);
      if (record) record.stopped = true;
      stop.call(this, when);
    };
  });
  return () => page.evaluate(() => (window as unknown as { played: Played[] }).played);
}

test('音樂依畫面切換並從指定位置循環，結束時播短曲，音效隨播放響起', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const played = await listen(page);
  const loops = async () => (await played()).filter((p) => p.loop);
  await enterLevel(page, 'test-03', ['鐵盾']);
  await expect.poll(async () => (await loops()).map((p) => p.loopEnd)).toContain(65.954542); // 關卡音樂
  await page.click('#run');
  await expect.poll(async () => (await loops()).at(-1)?.loopEnd, { timeout: 30_000 }).toBe(46.214292); // 強敵音樂
  const battle = (await loops()).at(-1)!;
  expect([battle.loopStart, battle.offset]).toEqual([0.5, 0.5]);
  expect((await loops()).slice(0, -1).every((p) => p.stopped), '換曲時前一首要停止').toBe(true);
  // 拚血打法會輸給強敵：背景音樂淡出，播一次失敗短曲，再回到關卡音樂
  const before = (await played()).filter((p) => !p.loop).length;
  await expect(page.locator('#message')).toContainText('勇者倒下了', { timeout: 40_000 });
  expect((await played()).filter((p) => !p.loop).length).toBeGreaterThan(before + 20);
  await expect.poll(async () => (await loops()).at(-1)?.loopEnd, { timeout: 20_000 }).toBe(65.954542);
  // 拖曳時間軸不補播音效
  const count = (await played()).length;
  await page.locator('#seek').evaluate((el: HTMLInputElement) => { el.value = '60'; el.dispatchEvent(new Event('input')); });
  await page.waitForTimeout(500);
  expect((await played()).length).toBe(count);
  expect(errors).toEqual([]);
});

test('聲音設定：調整音量、靜音，重新開啟後仍記得', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  const played = await listen(page);
  await withSave(page);
  await page.goto('./');
  await page.click('#map-equip');
  await page.locator('.bag-panel .sound-button').click();
  await expect(page.locator('#sound-panel')).toBeVisible();
  await page.locator('#music-volume').fill('20');
  await expect(page.locator('#music-value')).toHaveText('20');
  await page.screenshot({ path: info.outputPath('sound-equip.png') });
  await page.click('#mute');
  await expect(page.locator('#mute')).toHaveText('打開聲音');
  await page.keyboard.press('Escape');
  await expect(page.locator('#sound-panel')).toBeHidden();
  await page.waitForTimeout(500);
  const count = (await played()).filter((p) => !p.loop).length;
  await wear(page, '彈力鞋');
  await page.waitForTimeout(300);
  expect((await played()).filter((p) => !p.loop).length, '靜音時不播音效').toBe(count);
  await page.reload();
  await page.click('#map-depart');
  await page.click('#to-settings');
  await page.click('#tab-sound');
  await expect(page.locator('#mute')).toBeVisible();
  await expect(page.locator('#music-value')).toHaveText('20');
  await expect(page.locator('#mute')).toHaveText('打開聲音');
  await page.screenshot({ path: info.outputPath('sound-level.png') });
  await page.click('#back');
  await page.locator('#map-bar .sound-button').click();
  await expect(page.locator('#sound-panel #mute')).toBeVisible();
});

test('勇者台詞：程式寫錯時說一句，重新執行時立即停止', async ({ page }) => {
  const played = await listen(page);
  /** 以長度辨認台詞：寫錯約 2.96 秒 */
  const wrong = async () => (await played()).filter((p) => !p.loop && Math.abs(p.seconds - 2.96) < 0.02);
  await enterLevel(page, 'level-01');
  await typeCode(page, 'hero.moveRigth()');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('第 1 行');
  await expect.poll(async () => (await wrong()).length).toBe(1);
  await page.click('#run');
  await expect.poll(async () => (await wrong())[0]!.stopped).toBe(true);
  await expect.poll(async () => (await wrong()).length, { timeout: 10_000 }).toBe(2);
});
