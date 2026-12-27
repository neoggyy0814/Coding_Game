// 依關卡檔的 tiles 合成第 2 關之後的暫用背景（1280×768）。材料全部取自已驗收的 level01 背景，沒有外來圖。
// 規格見 docs/關卡規格_第1至8關.md 的「訊息二」。刺牆由遊戲繪製，不畫進背景。
// 用法：node tools/make-draft-backgrounds.mjs（使用電腦上的 Chrome）。只處理 background 為 levelNN_draft 的關卡，第 8 關另有場景；正式圖完成後以同名檔案替換。
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const delivery = join(root, '..', 'Art_Assets', 'delivery', 'level_draft_v01');
await mkdir(delivery, { recursive: true });
const source = (await readFile(join(root, 'assets', 'levels', 'level01_background_1280.webp'))).toString('base64');
const levels = [];
for (const file of await readdir(join(root, 'feasibility', 'levels'))) {
  const level = JSON.parse(await readFile(join(root, 'feasibility', 'levels', file), 'utf8'));
  if (/^level\d+_draft\.webp$/.test(level.background ?? '') && level.background !== 'level08_draft.webp') levels.push(level);
}

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const { background, tiles, goal } of levels) {
  const url = await page.evaluate(async ({ source, tiles, goal }) => {
    const [W, H, T] = [1280, 768, 128];
    const image = new Image();
    image.src = `data:image/webp;base64,${source}`;
    await image.decode();
    const make = (w = W, h = H) => { const c = document.createElement('canvas'); [c.width, c.height] = [w, h]; return [c, c.getContext('2d', { willReadFrequently: true })]; };
    /** 每次結果都相同的亂數 */
    const scatter = (i) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
    const blurred = (from, pixels) => { const [c, ctx] = make(from.width, from.height); ctx.filter = `blur(${pixels}px)`; ctx.drawImage(from, 0, 0); return c; };
    const tileAt = (x, y) => tiles[y]?.[x] ?? '#';
    const isRoad = (x, y) => tileAt(x, y) !== '#';
    const cells = tiles.flatMap((row, y) => [...row].flatMap((tile, x) => (tile === '#' ? [] : [[x, y, tile]])));
    const [out, ctx] = make();

    // 1. 草叢：由上而下一列列疊
    const [bush, b] = make(270, 116);
    b.drawImage(image, 385, 296, 270, 116, 0, 0, 270, 116);
    b.globalCompositeOperation = 'destination-in';
    let fade = b.createLinearGradient(0, 0, 270, 0);
    for (const [at, alpha] of [[0, 0], [40 / 270, 1], [230 / 270, 1], [1, 0]]) fade.addColorStop(at, `rgba(0,0,0,${alpha})`);
    b.fillStyle = fade; b.fillRect(0, 0, 270, 116);
    fade = b.createLinearGradient(0, 0, 0, 45);
    fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, '#000');
    b.fillStyle = fade; b.fillRect(0, 0, 270, 116);
    ctx.fillStyle = 'rgb(8,28,14)'; ctx.fillRect(0, 0, W, H);
    for (let row = 0; row * 64 - 60 < H; row++) for (let col = 0; col * 215 - 110 < W; col++) {
      ctx.save();
      ctx.translate(col * 215 - (row % 2 ? 110 : 0) - 20, row * 64 - 60);
      if (scatter(row * 31 + col) > 0.5) { ctx.translate(270, 0); ctx.scale(-1, 1); }
      ctx.drawImage(bush, 0, 0);
      ctx.restore();
    }

    // 2. 泥土：去掉大範圍的明暗，再鏡射平鋪，看不出接縫
    const [soil, s] = make(240, 54);
    s.drawImage(image, 400, 424, 240, 54, 0, 0, 240, 54);
    const detail = s.getImageData(0, 0, 240, 54);
    const [padded, p] = make(400, 214); // 往外鏡射，邊緣模糊時才不會變淡
    for (const i of [-1, 0, 1]) for (let j = -2; j <= 2; j++) { p.save(); p.translate(80 + i * 240 + (i ? 240 : 0), 80 + j * 54 + (j % 2 ? 54 : 0)); p.scale(i ? -1 : 1, j % 2 ? -1 : 1); p.drawImage(soil, 0, 0); p.restore(); }
    const smooth = blurred(padded, 14).getContext('2d').getImageData(80, 80, 240, 54);
    detail.data.forEach((value, i) => { if (i % 4 < 3) detail.data[i] = value - smooth.data[i] + [160, 115, 72][i % 4]; });
    s.putImageData(detail, 0, 0);
    const [ground, g] = make();
    for (let j = 0; j * 54 < H; j++) for (let i = 0; i * 240 < W; i++) { g.save(); g.translate((i + i % 2) * 240, (j + j % 2) * 54); g.scale(i % 2 ? -1 : 1, j % 2 ? -1 : 1); g.drawImage(soil, 0, 0); g.restore(); }

    // 3. 路面
    const [shape, m] = make();
    m.fillStyle = '#fff';
    for (const [x, y] of cells) {
      const top = y * T + (isRoad(x, y - 1) ? 0 : 26);
      const bottom = y * T + T + (isRoad(x, y + 1) ? 30 : 8);
      m.beginPath(); m.roundRect(x * T - 10, top, T + 20, bottom - top, 22); m.fill();
    }
    const mask = blurred(shape, 5);
    const edge = mask.getContext('2d').getImageData(0, 0, W, H);
    for (let i = 3; i < edge.data.length; i += 4) edge.data[i] = Math.min(255, Math.max(0, (edge.data[i] - 128) * 3 + 128));
    mask.getContext('2d').putImageData(edge, 0, 0);
    const tinted = (from, color) => { const [c, t] = make(); t.drawImage(from, 0, 0); t.globalCompositeOperation = 'source-in'; t.fillStyle = color; t.fillRect(0, 0, W, H); return c; };
    ctx.globalAlpha = 0.55; ctx.drawImage(blurred(tinted(mask, '#000'), 12), 0, 0); ctx.globalAlpha = 1;
    // 上緣的陰影：路面減去往下移 16 像素的自己
    const [rim, r] = make();
    r.drawImage(mask, 0, 0);
    r.globalCompositeOperation = 'destination-out'; r.drawImage(mask, 0, 16);
    g.globalAlpha = 0.5; g.drawImage(blurred(tinted(rim, '#000'), 6), 0, 0); g.globalAlpha = 1;
    g.globalCompositeOperation = 'destination-in'; g.drawImage(mask, 0, 0);
    ctx.drawImage(ground, 0, 0);

    // 4. 格點
    ctx.fillStyle = 'rgba(214,184,140,.67)';
    for (const [x, y, tile] of cells) {
      if (tile !== '.' || (x === goal.x && y === goal.y)) continue;
      ctx.beginPath(); ctx.ellipse(x * T + 64, y * T + 109, 35, 11, 0, 0, Math.PI * 2); ctx.fill();
    }

    // 5. 出口
    const [exit, e] = make(336, 298);
    const [hole, h] = make(336, 298);
    h.beginPath(); h.roundRect(34, 26, 336 - 34 - 40, 298 - 26 - 34, 30); h.fill();
    e.drawImage(blurred(hole, 14), 0, 0);
    e.globalCompositeOperation = 'source-in'; e.drawImage(image, 600, 262, 336, 298, 0, 0, 336, 298);
    const y = 262 + (goal.y - 3) * T;
    if (tileAt(goal.x - 1, goal.y) === '.') ctx.drawImage(exit, 600 + (goal.x - 5) * T, y);
    else { ctx.save(); ctx.translate(goal.x * T + 64 - 232 + 336, y); ctx.scale(-1, 1); ctx.drawImage(exit, 0, 0); ctx.restore(); }

    // 6. 離路越遠越暗
    const [lit, l] = make();
    l.strokeStyle = l.fillStyle = '#fff'; l.lineWidth = 190; l.lineJoin = 'round';
    for (const [x, y] of cells) { l.beginPath(); l.rect(x * T, y * T + 20, T, T - 20); l.fill(); l.stroke(); }
    const [dark, d] = make();
    d.fillStyle = 'rgb(3,7,8)'; d.fillRect(0, 0, W, H);
    d.globalCompositeOperation = 'destination-out'; d.drawImage(blurred(lit, 48), 0, 0);
    ctx.drawImage(dark, 0, 0);
    return out.toDataURL('image/webp', 0.9);
  }, { source, tiles, goal });
  const bytes = Buffer.from(url.split(',')[1], 'base64');
  for (const folder of [delivery, join(root, 'assets', 'levels')]) await writeFile(join(folder, background), bytes);
  console.log(`${background}：${Math.round(bytes.length / 1024)} KB`);
}
await browser.close();
