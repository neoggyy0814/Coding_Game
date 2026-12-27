// 水藍色史萊姆：由紫色史萊姆的動作圖換色，形狀、嫩葉、眼白與腮紅不變。
// 用法：node tools/make-blue-slime.mjs，再執行 node tools/make-webp.mjs
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = process.argv[2] ?? join(root, '..', 'Art_Assets', 'delivery', 'slime_v01');
const to = join(root, 'assets', 'characters', 'slime_blue');
await mkdir(to, { recursive: true });
const names = (await readdir(from, { recursive: true })).filter((name) => /slime_\w+_right_sheet_256\.png$/.test(name));
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const name of names) {
  const source = (await readFile(join(from, name))).toString('base64');
  const url = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.width, image.height];
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = pixels.data;
    const ease = (v, a, b) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    // 每一格裡史萊姆的上緣與下緣：腮紅在下半部，上半部的粉紅是亮點的邊緣，也要換
    const size = canvas.height;
    const spans = Array.from({ length: canvas.width / size }, (_, n) => {
      const rows = [];
      for (let y = 0; y < size; y++) for (let x = n * size; x < (n + 1) * size; x++) if (d[(y * canvas.width + x) * 4 + 3] > 40) { rows.push(y); break; }
      return [rows[0], rows.at(-1)];
    });
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const [x, y] = [(i / 4) % canvas.width, Math.floor(i / 4 / canvas.width)];
      const [top, bottom] = spans[Math.floor(x / size)];
      const low = (y - top) / (bottom - top) > 0.57;
      const [r, g, b] = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255];
      const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
      const c = max - min;
      if (c < 0.02) continue;
      const hue = 60 * (max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4);
      const light = (max + min) / 2;
      const saturation = c / (1 - Math.abs(2 * light - 1));
      // 只換紫色；腮紅（偏粉紅）與嫩葉（綠）留著，深色的外框一起換
      const amount = ease(hue, 215, 240) * (low && light > 0.3 ? 1 - ease(hue, 306, 322) : 1 - ease(hue, 350, 359));
      if (!amount) continue;
      const h = 199 + Math.min(15, hue - 285) * 0.3;
      const l = light ** 0.68;
      const s = Math.min(1, saturation * 1.4);
      const k = (n) => (n + h / 30) % 12;
      const channel = (n) => l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
      [r, g, b].forEach((old, j) => { d[i + j] = Math.round(255 * (old + (channel([0, 8, 4][j]) - old) * amount)); });
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas.toDataURL('image/png');
  }, source);
  await writeFile(join(to, name.split(/[\\/]/).at(-1).replace('slime_', 'slime_blue_')), Buffer.from(url.split(',')[1], 'base64'));
}
await browser.close();
console.log(`${names.length} 張`);
