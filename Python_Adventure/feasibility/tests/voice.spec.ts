import { probe, quiet, sounds, started } from './voice-probe.ts';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { ROAD_PROGRAMS } from './thief-road.programs.ts';
import { openGame, typeCode, withSave, pressEnter, skipTalk } from './helpers.ts';

/** 盜賊之路的語音：和字幕對上、點下一句就停、跟著音效音量與靜音、說話時警報聲壓低 */
const DONE = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a', 'v1-13a'];
const road = (n: number) => Array.from({ length: n }, (_, i) => `v1-thief-${i + 1}`);
const party = (stages: number) => {
  const own = (cleared: string[], worn: Record<string, string>) => ({ worn, codes: {}, passed: {}, cleared });
  return {
    version: 12, perfect: [], gifts: [], talks: {}, cleared: [...DONE, ...road(stages)], seen: [...DONE, ...road(stages)], gold: 100, job: 'thief', potions: { smoke: 2 },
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
const SECONDS = { alarm: 2.56, forgot: 2.379, what: 1.298, guards: 1.513, run: 1.883, smoke: 2.091, berry: 4.600, give: 2.756 };
const talk = (page: Page) => page.locator('#dialogue');

async function enter(page: Page, stage: number): Promise<void> {
  await page.locator('#map-clip').focus();
  for (let n = 0; n < 30 && !await page.locator('.map-node.cellar').isVisible(); n++) await page.keyboard.press('ArrowUp');
  for (let n = 0; n < 3; n++) await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(400);
  await page.locator(`.map-stop[aria-label^="盜賊之路 ${stage}/6"]`).click();
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const report = JSON.parse(readFileSync(join(root, 'docs/證據/語音匯入結果.json'), 'utf8')) as {
  清單筆數: number; 接入: { 語音名稱: string; 秒: number; SHA256: string }[]; 跳過: unknown[];
};
test('逐句核對說話者、字幕、雙向檔案清單、雜湊與容量', () => {
  execFileSync(process.execPath, ['tools/import-voices.mjs', '--check'], { cwd: root });
  const lines = JSON.parse(readFileSync(join(root, 'feasibility/src/audio/voice-lines.json'), 'utf8')) as Record<string, Record<string, string>>;
  const names = Object.values(lines).flatMap(own => Object.values(own)).sort();
  const files = readdirSync(join(root, 'assets/audio')).filter(f => /^voice_/.test(f) && !/^voice_(block|clear|error|opening|retry)\.ogg$/.test(f));
  expect(report.清單筆數).toBe(282);
  expect(report.接入.length + report.跳過.length).toBe(report.清單筆數);
  expect(names).toEqual(['voice_alarm_1', ...report.接入.map(r => r.語音名稱)].sort());
  expect(files.sort()).toEqual(names.map(n => n + '.ogg').sort());
  const bytes = (name: string) => readFileSync(join(root, 'assets/audio', name + '.ogg'));
  for (const r of report.接入) expect(createHash('sha256').update(bytes(r.語音名稱)).digest('hex')).toBe(r.SHA256);
  expect(names.reduce((sum, n) => sum + bytes(n).length, 0)).toBeLessThan(5_450_000);
});

test('Chrome 逐一解碼建置後的語音，時間正確且非靜音', async ({ page }) => {
  const dist = readdirSync(join(root, process.env.PAGE_DIR ?? 'dist-v1.3', 'assets'));
  await openGame(page);
  const errors = await page.evaluate(async rows => {
    const ctx = new OfflineAudioContext(1, 1, 48000);
    const bad = [];
    for (const { file, seconds } of rows) {
      const buffer = await ctx.decodeAudioData(await (await fetch('assets/' + file)).arrayBuffer());
      if (Math.abs(buffer.duration - seconds) > 0.1 || !buffer.getChannelData(0).some(x => Math.abs(x) > 0.001)) bad.push(file);
    }
    return bad;
  }, report.接入.map(r => ({ file: dist.find(f => f.startsWith(r.語音名稱 + '-')), seconds: r.秒 })));
  expect(errors).toEqual([]);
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
  await expect.poll(() => files.filter((f) => /voice_(alarm_1|6-01[012]_)/.test(f)).length).toBe(4);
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

import { VoiceBuffers } from '../src/audio/voices.ts';
test('劇情快取上限 30，保留播放中、最近使用與非劇情聲音', () => {
  const cache = new VoiceBuffers();
  const names = report.接入.map(r => r.語音名稱);
  const other = ['voice_retry', 'bgm_world', 'step'];
  for (const name of [...other, ...names]) {
    cache.set(name, Promise.resolve({} as AudioBuffer));
    cache.touch(name, names[0]);
    if (cache.has(names[1]!)) cache.touch(names[1]!, names[0]);
    expect(cache.size).toBeLessThanOrEqual(33);
  }
  expect([...cache.keys()]).toEqual([...other, ...names.slice(0, 2), ...names.slice(-28)]);
});

async function jumpVoice(page: Page, label: RegExp, job = 'hero') {
  await probe(page);
  await openGame(page);
  await page.click('#tools summary');
  const place = (await page.locator('#jump-to option').allTextContents()).find(t => label.test(t));
  expect(place).toBeTruthy();
  await page.selectOption('#jump-to', { label: place! });
  await page.selectOption('#jump-job', job);
  await page.click('#jump-go');
  await expect(page.locator('#test-bar')).toBeVisible({ timeout: 20000 });
  await page.mouse.click(1, 1);
}

for (const town of ['village', 'castle']) test(town + ' 商店問候，離開立即停', async ({ page }) => {
  await jumpVoice(page, town === 'village' ? /^村莊，見過/ : /^城堡，請託/);
  await page.click('#' + town + '-screen [data-place=' + (town === 'castle' ? 'stall' : 'shop') + ']');
  await started(page, '2-059_shop_' + town);
  await page.click('#shop-back');
  await quiet(page);
});

for (const job of ['warrior', 'archer', 'hero']) test('9B 同一句由上場的人說 ' + job, async ({ page }) => {
  await jumpVoice(page, /^9B /, job);
  await expect(talk(page)).toContainText('拿到的皮鞋');
  await pressEnter(page);
  await expect(talk(page)).toContainText('穿著它就能跳過小溪了！');
  if (job === 'hero') {
    await page.waitForTimeout(500);
    expect(await sounds(page)).toEqual([]);
    await talk(page).getByText('對話紀錄').click();
    await expect(page.locator('#talk-log').getByText('再聽一次')).toHaveCount(0);
  } else {
    await started(page, '3-059_' + job);
    await talk(page).getByText('下一步').click();
    await quiet(page);
  }
});

for (const far of [true, false]) test('密語失敗時說完回話 ' + (far ? '太遠' : '錯字'), async ({ page }) => {
  await jumpVoice(page, /^村長家的密語$/);
  await skipTalk(page);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60000 });
  await typeCode(page, (far ? '' : 'hero.moveRight(6)\n') + 'hero.sayWords("錯")');
  await page.click('#run');
  const name = far ? '2-039_son' : '2-040_son';
  await expect.poll(async () => (await sounds(page)).at(-1)?.name, { timeout: 20000 }).toBe('voice_' + name);
  await page.waitForTimeout(4000);
  await quiet(page);
  expect((await sounds(page)).map(v => v.name)).not.toContain('voice_retry');
});

for (const [place, names] of [
  ['6 ', ['1-003_gobu']], ['7 ', ['1-005_dodo', '1-006_kiki']],
  ['8 ', ['1-008_taro', '1-009_momo', '1-010_bruno']],
  ['12B ', ['3-068_goblin_big', '3-069_goblin_archer']],
] as const) test('試聽開場 ' + place, async ({ page }) => {
  await jumpVoice(page, new RegExp('^' + place));
  await expect(talk(page).locator('p')).toBeVisible({ timeout: 20000 });
  for (const name of names) {
    await started(page, name);
    await pressEnter(page);
  }
});

test('試聽城堡見國王後在路口遇見衛兵', async ({ page }) => {
  await jumpVoice(page, /^城堡$/);
  await page.click('#castle-screen [data-place=king]');
  await skipTalk(page);
  await talk(page).getByText('再想想').click();
  await skipTalk(page);
  await page.click('#castle-screen [data-place=gate]');
  await page.locator('.map-node.guard').click();
  await started(page, '5-001_guard');
});

for (const saved of [true, false]) test('試聽 15A 跳關與廚娘，救過陽陽 ' + saved, async ({ page }) => {
  await jumpVoice(page, /^15A /, 'mage');
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20000 });
  await expect(talk(page)).toContainText('不要、讓任何人', { timeout: 20000 });
  await started(page, '5-029_golem');
  await skipTalk(page);
  if (!saved) {
    await expect(page.locator('#test-bar')).toBeVisible();
    await page.click('#to-settings');
    await page.click('#tab-save');
    await page.locator('#save-file').setInputFiles({name:'露露試聽.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...JSON.parse(readFileSync(join(root, 'docs/證據/露露試聽存檔.json'),'utf8')),version:12}))});
    await page.locator('.map-node', { hasText: '停不下來的魔像' }).click();
  }

  await expect(page.locator('#run')).toBeEnabled({ timeout: 60000 });
  await typeCode(page, 'while True:\n    enemy = hero.findNearest()\n    hero.attackEnemy(enemy)');
  await page.click('#run');
  await page.click('#fallen-retry', { timeout: 40000 });
  await expect(talk(page)).toContainText('等等！', { timeout: 20000 });
  await started(page, saved ? '5-034_yangyang' : '5-037_lulu');
  await skipTalk(page);
  await talk(page).getByText('回城堡找廚娘', { exact: true }).click();
  await page.click('#castle-screen [data-place=cook]');
  await expect(talk(page)).toContainText('唉呀', { timeout: 20000 });
  await started(page, '5-051_cook');
});

for (const stage of [5, 6]) test('試聽跳到盜賊之路 ' + stage, async ({ page }) => {
  await jumpVoice(page, new RegExp('^盜賊之路 ' + stage), 'thief');
  if (stage === 6) {
    await expect(talk(page)).toContainText('守衛醒了', { timeout: 20000 });
    await started(page, '6-014_mage');
    await skipTalk(page);
  }
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60000 });
  await typeCode(page, ROAD_PROGRAMS[stage]!);
  await page.click('#run');
  await expect(talk(page)).toContainText(stage === 5 ? '警告！' : '全部都拿出來了', { timeout: 40000 });
  await started(page, stage === 5 ? 'alarm_1' : '6-016_mage');
});
