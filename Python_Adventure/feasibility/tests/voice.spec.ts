import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { ROAD_PROGRAMS } from './thief-road.programs.ts';
import { openGame, typeCode, withSave, pressEnter } from './helpers.ts';

/** 盜賊之路的語音：和字幕對上、點下一句就停、跟著音效音量與靜音、說話時警報聲壓低 */
const DONE = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a', 'v1-13a'];
const road = (n: number) => Array.from({ length: n }, (_, i) => `v1-thief-${i + 1}`);
const party = (stages: number) => {
  const own = (cleared: string[], worn: Record<string, string>) => ({ worn, codes: {}, passed: {}, cleared });
  return {
    version: 10, perfect: [], gifts: [], talks: {}, cleared: [...DONE, ...road(stages)], seen: [...DONE, ...road(stages)], gold: 100, job: 'thief', potions: { smoke: 2 },
    owned: ['sword_wood', 'amulet_adventurer', 'glasses_near', 'shoes_normal', 'dagger', 'staff_wood', 'gloves_leather'],
    events: ['village-arrived', 'village-elder', 'castle-king', 'tower-story', 'reminded-thief', 'reminded-mage'],
    members: { hero: own(DONE, { body: 'body_cloth', main: 'sword_wood' }), mage: own([], { body: 'body_cloth', main: 'staff_wood' }), thief: own(road(stages), { body: 'body_cloth', main: 'dagger', shoes: 'shoes_normal' }) },
  };
};
interface Heard { seconds: number; at: number; ended: number | null }
/** 記下每一段播放的聲音，用長度認是哪一句 */
async function listen(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const heard: Heard[] = [];
    interface Heard { seconds: number; at: number; ended: number | null }
    (window as unknown as { heard: Heard[] }).heard = heard;
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, when = 0, ...rest: number[]) {
      const now = this.context.currentTime;
      const sound: Heard = { seconds: this.buffer!.duration, at: Math.max(when, now), ended: null };
      heard.push(sound);
      this.addEventListener('ended', () => { sound.ended = this.context.currentTime; });
      start.call(this, when, ...rest as []);
    };
  });
}
const heard = (page: Page) => page.evaluate(() => (window as unknown as { heard: Heard[] }).heard);
/** 這一句播了幾次 */
const played = async (page: Page, seconds: number) => (await heard(page)).filter((s) => Math.abs(s.seconds - seconds) < 0.03);
const SECONDS = { alarm: 2.56, forgot: 1.885, what: 1.335, guards: 2.205, run: 2.68, smoke: 2.155, berry: 6.175, give: 2.91 };
const talk = (page: Page) => page.locator('#dialogue');

async function enter(page: Page, stage: number): Promise<void> {
  await page.locator('#map-clip').focus();
  for (let n = 0; n < 30 && !await page.locator('.map-node.cellar').isVisible(); n++) await page.keyboard.press('ArrowUp');
  for (let n = 0; n < 3; n++) await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(400);
  await page.locator(`.map-stop[aria-label^="盜賊之路 ${stage}/6"]`).click();
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
}

test('語音檔和台詞表對得上，總共不到 150 KB', async () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const lines = JSON.parse(readFileSync(join(root, 'feasibility/src/audio/voice-lines.json'), 'utf8')) as Record<string, Record<string, string>>;
  const story = [...['main.ts'].map((f) => readFileSync(join(root, 'feasibility/src', f), 'utf8')), readFileSync(join(root, 'feasibility/levels/v1-thief-6.json'), 'utf8')].join('');
  for (const [who, own] of Object.entries(lines)) for (const text of Object.keys(own)) expect(story.replaceAll("'", '"').replaceAll('", "', '","')).toContain(`["${who}","${text}"]`);
  const sizes = Object.values(lines).flatMap((own) => Object.values(own)).map((name) => readFileSync(join(root, 'assets/audio', `${name}.ogg`)).length);
  expect(sizes).toHaveLength(8);
  expect(sizes.reduce((a, b) => a + b)).toBeLessThan(150_000);
});

test('5/6 警報：先響再廣播，點下一句就停掉前一句；靜音時只有字幕', async ({ page }, info) => {
  test.setTimeout(180_000);
  const files: string[] = [];
  page.on('request', (r) => { if (r.url().includes('voice_')) files.push(r.url()); });
  await listen(page);
  await withSave(page, party(4));
  await openGame(page);
  await page.waitForTimeout(500);
  expect(files).toEqual([]); // 還沒進關卡，不下載
  await enter(page, 5);
  await expect.poll(() => files.filter((f) => f.includes('voice_alarm')).length).toBe(4);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, ROAD_PROGRAMS[5]!);
  await page.click('#run');
  await expect(talk(page)).toContainText('警告！有人拿走存錢筒！', { timeout: 40_000 });
  await expect.poll(async () => (await played(page, SECONDS.alarm)).length).toBe(1);
  await page.waitForTimeout(900);
  await page.screenshot({ path: info.outputPath('alarm.png') });
  const [bell] = (await heard(page)).filter((s) => Math.abs(s.seconds - 2) < 0.001).slice(-1);
  const [voice] = await played(page, SECONDS.alarm);
  expect(voice!.at - bell!.at).toBeGreaterThan(0.35);
  expect(voice!.at - bell!.at).toBeLessThan(0.7);
  // 還沒說完就點下一句：停掉
  await pressEnter(page);
  await expect.poll(async () => (await played(page, SECONDS.forgot)).length).toBe(1);
  await expect.poll(async () => (await played(page, SECONDS.alarm))[0]!.ended).not.toBeNull();
  const [cut] = await played(page, SECONDS.alarm);
  expect(cut!.ended! - cut!.at).toBeLessThan(2.3);
  await pressEnter(page);
  await expect.poll(async () => (await played(page, SECONDS.what)).length).toBe(1);
  // 從紀錄再聽一次：對話停在原來那句
  await talk(page).getByRole('button', { name: '對話紀錄' }).click();
  const again = page.locator('#talk-log').getByRole('button', { name: '再聽一次' });
  await expect(again).toHaveCount(3);
  await page.screenshot({ path: info.outputPath('log.png') });
  await again.nth(1).click();
  await expect.poll(async () => (await played(page, SECONDS.forgot)).length).toBe(2);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await played(page, SECONDS.forgot))[1]!.ended, { message: '關掉紀錄就停' }).not.toBeNull();
  await expect(talk(page)).toContainText('你還有什麼忘了說？');
  // 靜音後，下一句只有字幕
  await page.evaluate(() => (document.querySelector('#mute') as HTMLButtonElement).click());
  await pressEnter(page);
  await expect(talk(page)).toContainText('守衛也會醒來');
  await page.waitForTimeout(500);
  expect(await played(page, SECONDS.guards)).toHaveLength(0);
});

test('6/6 開場與結尾共四句都有語音，對話結束就停', async ({ page }) => {
  test.setTimeout(150_000);
  await listen(page);
  await withSave(page, party(5));
  await openGame(page);
  await enter(page, 6);
  await expect(talk(page)).toContainText('守衛醒了！快跑！', { timeout: 20_000 });
  await expect.poll(async () => (await played(page, SECONDS.run)).length).toBe(1);
  await pressEnter(page);
  await expect.poll(async () => (await played(page, SECONDS.smoke)).length).toBe(1);
  await pressEnter(page);
  await expect.poll(async () => (await played(page, SECONDS.smoke))[0]!.ended).not.toBeNull();
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, ROAD_PROGRAMS[6]!);
  await page.click('#run');
  await expect(talk(page)).toContainText('全部都拿出來了！', { timeout: 40_000 });
  await expect.poll(async () => (await played(page, SECONDS.berry)).length).toBe(1);
  await pressEnter(page);
  await expect.poll(async () => (await played(page, SECONDS.give)).length).toBe(1);
  await expect.poll(async () => (await played(page, SECONDS.berry))[0]!.ended).not.toBeNull();
});
