// 把 assets 裡的 PNG 轉成 WebP，並改好程式、資料與測試裡的檔名。有新的 PNG 就再執行一次；已經是 WebP 的不會重複轉。
// 用法：node tools/make-webp.mjs（使用電腦上的 Chrome）。make-props、make-temp-items 等工具照樣產生 PNG，最後再執行這一支。
// 每張有兩種做法：高品質壓縮（透明度完整保留），或完全不失真；取比較小的。轉完和原圖逐點比對，差太多就停下來。
// 原圖不能遺失：Art_Assets 裡找不到相同內容的 PNG，先搬到 Art_Assets/delivery/game_png_v01，照 assets 的資料夾放。
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'assets');
const originals = join(root, '..', 'Art_Assets', 'delivery');
const keep = join(originals, 'game_png_v01');
const QUALITY = 0.92;
/** 疊到底色後，每個顏色平均可以差多少（0～255）；alpha 為透明度，要完全一樣 */
const LIMIT = { average: 7, alpha: 0 };

const files = async (folder, match) => (await readdir(folder, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && match.test(entry.name)).map((entry) => join(entry.parentPath, entry.name));
const hashOf = async (file) => createHash('sha1').update(await readFile(file)).digest('hex');

const pngs = await files(assets, /\.png$/);
if (!pngs.length) { console.log('沒有要轉的 PNG。'); process.exit(); }
const known = new Set(await Promise.all((await files(originals, /\.png$/)).map(hashOf)));
let kept = 0;
for (const file of pngs) {
  if (known.has(await hashOf(file))) continue;
  const to = join(keep, relative(assets, file));
  await mkdir(dirname(to), { recursive: true });
  await copyFile(file, to);
  kept++;
}

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
let [before, after, worst] = [0, 0, { average: 0, name: '' }];
const made = [];
for (const file of pngs) {
  const source = await readFile(file);
  const { url, average, alpha } = await page.evaluate(async ({ source, quality }) => {
    const load = async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [image.width, image.height];
      canvas.getContext('2d', { willReadFrequently: true }).drawImage(image, 0, 0);
      return canvas;
    };
    const pixels = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const original = await load(`data:image/png;base64,${source}`);
    const [small, exact] = [original.toDataURL('image/webp', quality), original.toDataURL('image/webp', 1)]; // 1 為不失真
    const url = exact.length <= small.length ? exact : small;
    const [a, b] = [pixels(original), pixels(await load(url))];
    let [sum, count, alpha] = [0, 0, 0];
    for (let i = 0; i < a.length; i += 4) {
      if (!a[i + 3] && !b[i + 3]) continue;
      count += 3;
      alpha = Math.max(alpha, Math.abs(a[i + 3] - b[i + 3]));
      for (let k = 0; k < 3; k++) sum += Math.abs(a[i + k] * a[i + 3] - b[i + k] * b[i + 3]) / 255;
    }
    return { url, average: count ? sum / count : 0, alpha };
  }, { source: source.toString('base64'), quality: QUALITY });
  if (average > LIMIT.average || alpha > LIMIT.alpha) throw new Error(`${relative(assets, file)} 轉檔後差太多：顏色平均差 ${average.toFixed(2)}，透明度最多差 ${alpha}`);
  const bytes = Buffer.from(url.split(',')[1], 'base64');
  made.push([file, bytes]);
  before += source.length;
  after += bytes.length;
  if (average > worst.average) worst = { average, name: relative(assets, file) };
}
await browser.close();
for (const [file, bytes] of made) {
  await writeFile(file.replace(/\.png$/, '.webp'), bytes);
  await rm(file);
}

// 程式裡的檔名有的由變數組成，整個 src 一起換；其他地方只換剛轉好的檔名
const named = new Set((await files(assets, /\.webp$/)).map((file) => basename(file).replace(/\.webp$/, ".png")));
const swap = async (file, all) => {
  const text = await readFile(file, 'utf8');
  const next = text.replace(/([\w-]*)\.png\b/g, (match, name) => (all || named.has(`${name}.png`) ? `${name}.webp` : match));
  if (next !== text) await writeFile(file, next);
};
const src = join(root, 'feasibility', 'src');
for (const file of await files(src, /\.(ts|css)$/)) await swap(file, true);
for (const folder of ['map', 'data', 'levels', 'tests']) for (const file of await files(join(root, 'feasibility', folder), /\.(json|ts)$/)) await swap(file, false);
for (const file of await files(assets, /\.json$/)) await swap(file, false);
console.log(`轉了 ${pngs.length} 張：${(before / 1048576).toFixed(2)} MB → ${(after / 1048576).toFixed(2)} MB；顏色平均差最大 ${worst.average.toFixed(2)}（${worst.name}）；另外搬了 ${kept} 張原圖到 Art_Assets。`);
