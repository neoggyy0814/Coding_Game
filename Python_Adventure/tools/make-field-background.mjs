// 合成沒有洞口與道路的草地背景（1280×768），給討伐哥布林與第 9～12 關暫用。材料取自第 8 關的正式背景（天空與村莊）與世界地圖的草地，沒有外來圖。
// 用法：node tools/make-field-background.mjs（使用電腦上的 Chrome）。正式圖完成後以同名檔案替換。
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const assets = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const read = async (path, type) => `data:image/${type};base64,${(await readFile(join(assets, path))).toString('base64')}`;
const sources = [await read('levels/level08_background_1280.webp', 'webp'), await read('worldmap/grass.jpg', 'jpeg')];
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const made = await page.evaluate(async (sources) => {
  const [W, H, HORIZON] = [1280, 768, 146];
  const [scene, grass] = await Promise.all(sources.map(async (src) => { const i = new Image(); i.src = src; await i.decode(); return i; }));
  const out = document.createElement('canvas');
  [out.width, out.height] = [W, H];
  const ctx = out.getContext('2d');
  // 草地縮小一點，草葉和角色的大小才相稱
  const scale = 0.62;
  ctx.filter = 'saturate(.68) brightness(.93) contrast(.8)'; // 比世界地圖柔和，角色才明顯
  for (let y = 0; y < H; y += grass.height * scale) for (let x = 0; x < W; x += grass.width * scale) ctx.drawImage(grass, x, y, grass.width * scale + 1, grass.height * scale + 1);
  ctx.filter = 'none';
  // 天空、遠山與村莊：去掉左邊的岩壁後拉滿，下緣淡出接到草地
  const top = document.createElement('canvas');
  [top.width, top.height] = [W, HORIZON + 12];
  const t = top.getContext('2d');
  t.drawImage(scene, 128, 0, W - 128, HORIZON + 12, 0, 0, W, HORIZON + 12);
  t.globalCompositeOperation = 'destination-in';
  const fade = t.createLinearGradient(0, HORIZON - 14, 0, HORIZON + 12);
  fade.addColorStop(0, '#000');
  fade.addColorStop(1, 'transparent');
  t.fillStyle = fade;
  t.fillRect(0, 0, W, HORIZON + 12);
  ctx.drawImage(top, 0, 0);
  return out.toDataURL('image/webp', 0.84);
}, sources);
await browser.close();
await writeFile(join(assets, 'levels', 'field_draft.webp'), Buffer.from(made.split(',')[1], 'base64'));
