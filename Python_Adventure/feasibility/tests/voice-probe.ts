import { expect, type Page } from '@playwright/test';

interface Voice { name: string; ended: boolean }
declare global { interface Window { voices: Voice[] } }

/** 追蹤實際啟動的 AudioBuffer，不把預載當成播放。 */
export async function probe(page: Page) {
  await page.addInitScript(() => {
    window.voices = [];
    const names = new WeakMap<AudioBuffer, string>();
    const set = Map.prototype.set;
    Map.prototype.set = function (key, value) {
      if (typeof key === 'string' && key.startsWith('voice_') && value instanceof Promise)
        value.then(buffer => names.set(buffer, key), () => {});
      return set.call(this, key, value);
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
      const name = this.buffer && names.get(this.buffer);
      if (name) {
        const voice = { name, ended: false };
        window.voices.push(voice);
        this.addEventListener('ended', () => { voice.ended = true; });
      }
      start.call(this, when, offset, duration);
    };
  });
}
export const sounds = (page: Page) => page.evaluate(() => window.voices);
export const started = (page: Page, name: string) => expect.poll(async () => (await sounds(page)).map(v => v.name)).toContain('voice_' + name);
export const quiet = (page: Page) => expect.poll(async () => (await sounds(page)).filter(v => !v.ended)).toEqual([]);
