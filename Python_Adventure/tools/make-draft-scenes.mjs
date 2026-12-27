// 合成白天場景的暫用背景（1280×768）：第 8 關「洞口的埋伏」與村莊。材料取自已驗收的世界地圖素材與 level01 背景，沒有外來圖。
// 規格見 docs/關卡規格_第1至8關.md 的「第 8 關新版」與 docs/製作需求_存檔村莊弓手.md。用法：node tools/make-draft-scenes.mjs（使用電腦上的 Chrome）。正式圖完成後以同名檔案替換。
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = { soil: 'levels/level01_background_1280.webp' };
for (const name of ['grass.jpg', 'sky.jpg', 'tree.webp', 'tree_b.webp', 'pine.webp', 'bush.webp', 'blossom.webp', 'pink.webp', 'daisy.webp', 'rock.webp']) files[name.split('.')[0]] = `worldmap/${name}`;
const sources = {};
for (const [name, path] of Object.entries(files)) sources[name] = `data:image/${path.split('.').pop().replace('jpg', 'jpeg')};base64,${(await readFile(join(root, 'assets', path))).toString('base64')}`;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const compose = (scene) => page.evaluate(async ({ sources, scene }) => {
  const [W, H, T] = [1280, 768, 128];
  const image = {};
  for (const [name, src] of Object.entries(sources)) { image[name] = new Image(); image[name].src = src; await image[name].decode(); }
  const make = (w = W, h = H) => { const c = document.createElement('canvas'); [c.width, c.height] = [w, h]; return [c, c.getContext('2d', { willReadFrequently: true })]; };
  /** 每次結果都相同的亂數 */
  const scatter = (i) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
  const [out, ctx] = make();
  /** 以底部中央為準貼上一張圖 */
  const place = (name, x, bottom, width, flip = false, filter = 'none') => {
    const from = image[name];
    const height = (width * from.height) / from.width;
    ctx.save();
    ctx.filter = filter;
    ctx.translate(x, bottom - height);
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(from, -width / 2, 0, width, height);
    ctx.restore();
  };
  const shade = (x, y, rx, ry, alpha) => { ctx.save(); ctx.filter = 'blur(6px)'; ctx.fillStyle = `rgba(16,40,20,${alpha})`; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); };

  // 泥土：取 level01 的泥土，去掉大範圍明暗後四向鏡射平鋪，沒有接縫
  const [sw, sh] = [240, 54];
  const [soil, s] = make(sw, sh);
  s.drawImage(image.soil, 400, 424, sw, sh, 0, 0, sw, sh);
  const pixels = s.getImageData(0, 0, sw, sh);
  const [padded, p] = make(sw * 3, sh * 5);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 5; j++) { p.save(); p.translate((i + (i === 1 ? 0 : 1)) * sw, (j + j % 2) * sh); p.scale(i === 1 ? 1 : -1, j % 2 ? -1 : 1); p.drawImage(soil, 0, 0); p.restore(); }
  const [smooth, m] = make(sw * 3, sh * 5);
  m.filter = 'blur(14px)'; m.drawImage(padded, 0, 0);
  const base = m.getImageData(sw, sh * 2, sw, sh);
  pixels.data.forEach((value, i) => { if (i % 4 < 3) pixels.data[i] = (value - base.data[i]) * 0.8 + [200, 146, 94][i % 4]; }); // 均色約為原本的 1.25 倍
  s.putImageData(pixels, 0, 0);
  const [road, r] = make();
  for (let j = 0; j * sh < H; j++) for (let i = 0; i * sw < W; i++) { r.save(); r.translate((i + i % 2) * sw, (j + j % 2) * sh); r.scale(i % 2 ? -1 : 1, j % 2 ? -1 : 1); r.drawImage(soil, 0, 0); r.restore(); }
  /** 村莊：一排樹、廣場與岔路；房屋、村長、告示牌、路牌另外畫，見 make-draft-village.mjs */
  function paintVillage() {
    const fade = ctx.createLinearGradient(0, 158, 0, 235);
    fade.addColorStop(0, '#7fb935'); fade.addColorStop(1, 'rgba(127,185,53,0)');
    ctx.fillStyle = fade; ctx.fillRect(0, 158, W, 77);
    [['pine', 40, 196, 104], ['tree', 128, 190, 128], ['bush', 440, 186, 96], ['tree_b', 500, 192, 120], ['pine', 812, 192, 92], ['tree', 900, 194, 126], ['blossom', 985, 186, 88], ['tree_b', 1070, 192, 118], ['pine', 1158, 194, 96], ['tree', 1244, 198, 124]]
      .forEach(([name, x, bottom, width], i) => { shade(x, bottom - 3, width * 0.4, 7, 0.35); place(name, x, bottom, width, i % 2 === 1); });
    const [mask, k] = make();
    k.strokeStyle = k.fillStyle = '#fff'; k.lineCap = k.lineJoin = 'round';
    const lay = (width, ...points) => {
      k.lineWidth = width; k.beginPath(); k.moveTo(...points[0]);
      for (let i = 1; i < points.length - 1; i++) k.quadraticCurveTo(...points[i], (points[i][0] + points[i + 1][0]) / 2, (points[i][1] + points[i + 1][1]) / 2);
      k.lineTo(...points.at(-1)); k.stroke();
    };
    k.filter = 'blur(2px)';
    lay(80, [-40, 566], [160, 566], [420, 540], [900, 540]); // 主要道路
    k.beginPath(); k.ellipse(540, 540, 250, 74, 0, 0, Math.PI * 2); k.fill(); // 廣場
    lay(58, [290, 415], [292, 470], [330, 540]); // 往村長家
    lay(58, [650, 415], [650, 470], [640, 540]); // 往商店
    lay(70, [880, 540], [1000, 520], [1070, 420], [1180, 392], [1320, 372]); // 往古堡之路
    lay(70, [880, 540], [980, 560], [1040, 660], [1160, 684], [1320, 690]); // 往精靈之泉
    ctx.save(); ctx.filter = 'blur(7px)'; ctx.globalAlpha = 0.6;
    const [dark, d] = make(); d.drawImage(mask, 0, 0); d.globalCompositeOperation = 'source-in'; d.fillStyle = 'rgb(52,66,18)'; d.fillRect(0, 0, W, H);
    ctx.drawImage(dark, 0, 0); ctx.restore();
    // 大片道路鏡射平鋪會看出重複的橫紋：疊上一層錯開位置、半透明的泥土
    const [again, g] = make(); g.drawImage(road, 97, 23); g.drawImage(road, 97 - W, 23); g.drawImage(road, 97, 23 - H); g.drawImage(road, 97 - W, 23 - H);
    r.globalAlpha = 0.5; r.drawImage(again, 0, 0); r.globalAlpha = 1;
    // 路邊較深
    const [rim, e] = make(); e.fillStyle = 'rgba(95,58,24,.6)'; e.fillRect(0, 0, W, H); e.globalCompositeOperation = 'destination-out'; e.filter = 'blur(9px)'; e.drawImage(mask, 0, 0);
    r.drawImage(rim, 0, 0);
    r.globalCompositeOperation = 'destination-in'; r.drawImage(mask, 0, 0);
    ctx.drawImage(road, 0, 0);
    [[80, 470, 'daisy'], [470, 640, 'daisy'], [700, 668, 'pink'], [240, 660, 'pink'], [860, 640, 'daisy'], [960, 470, 'pink'], [1210, 520, 'daisy'], [1160, 590, 'pink'], [520, 398, 'pink'], [905, 330, 'daisy'], [60, 330, 'pink']]
      .forEach(([x, bottom, name], i) => place(name, x, bottom, 44 + scatter(i) * 12, i % 2 === 1));
    [[60, 130], [210, 150], [370, 120], [520, 150], [680, 132], [830, 150], [980, 120]].forEach(([x, w], i) => place(i % 3 === 1 ? 'blossom' : 'bush', x, 768 + (i % 2) * 10, w, i % 2 === 1, 'brightness(.92)'));
    for (const [name, x, bottom, w] of [['bush', 96, 404, 96], ['blossom', 1246, 300, 92], ['rock', 1236, 470, 70], ['bush', 1220, 618, 96], ['bush', 1240, 766, 110]]) { shade(x, bottom - 4, w * 0.42, 7, 0.3); place(name, x, bottom, w); }
  }
  const png = () => out.toDataURL('image/webp', 0.9);

  // 1. 草地，稍微壓暗，角色才看得清楚
  ctx.filter = 'brightness(.86) saturate(.82)';
  for (let y = 0; y < H; y += 450) for (let x = 0; x < W; x += 450) ctx.drawImage(image.grass, x, y, 450, 450);
  ctx.filter = 'none';

  // 2. 天空與兩層丘陵
  ctx.drawImage(image.sky, 700, 0, 2300, 384, 0, -70, 1320, 220);
  const hill = (base, height, wave, shift, top, bottom) => {
    const fill = ctx.createLinearGradient(0, base - height, 0, 160);
    fill.addColorStop(0, top); fill.addColorStop(1, bottom);
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.moveTo(0, 160);
    for (let x = 0; x <= W; x += 8) ctx.lineTo(x, base - height * (0.5 + 0.5 * Math.sin(x / wave + shift)));
    ctx.lineTo(W, 160); ctx.fill();
  };
  hill(118, 38, 150, 0.6, '#7fb98a', '#8cc77a');
  hill(142, 30, 210, 2.4, '#7cbf57', '#7fb935');
  const seam = ctx.createLinearGradient(0, 140, 0, 185);
  seam.addColorStop(0, '#7fb935'); seam.addColorStop(1, 'rgba(127,185,53,0)');
  ctx.fillStyle = seam; ctx.fillRect(0, 140, W, 45);

  if (scene === 'village') {
    paintVillage();
    return png();
  }

  // 3. 右上角的村莊：六棟小房子
  const house = (x, bottom, w, wall, roof) => {
    const h = w * 0.55;
    ctx.fillStyle = 'rgba(20,45,20,.25)'; ctx.beginPath(); ctx.ellipse(x, bottom, w * 0.62, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 1.6; ctx.strokeStyle = '#4a2c1a';
    ctx.fillStyle = wall; ctx.fillRect(x - w / 2, bottom - h, w, h); ctx.strokeRect(x - w / 2, bottom - h, w, h);
    ctx.fillStyle = roof; ctx.beginPath(); ctx.moveTo(x - w * 0.62, bottom - h); ctx.lineTo(x - w * 0.3, bottom - h - w * 0.45); ctx.lineTo(x + w * 0.3, bottom - h - w * 0.45); ctx.lineTo(x + w * 0.62, bottom - h); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#6b4222'; ctx.fillRect(x - w * 0.09, bottom - h * 0.62, w * 0.18, h * 0.62);
    ctx.fillStyle = '#ffe79a'; for (const side of [-1, 1]) ctx.fillRect(x + side * w * 0.3 - w * 0.07, bottom - h * 0.68, w * 0.14, h * 0.32);
  };
  for (const h of [[1040, 122, 34, '#f0dfb8', '#b5523c'], [1096, 118, 38, '#efe2c4', '#8a5a35'], [1152, 122, 36, '#f3e6c8', '#c0603f'], [1214, 118, 40, '#ecdcb2', '#a6483a'], [1072, 142, 44, '#f5e8cc', '#c26a3e'], [1186, 144, 46, '#f2e3c0', '#9a4a38']]) house(...h);

  // 4. 丘陵前的樹與草叢
  const row = [['pine', 168, 172, 92], ['tree', 262, 170, 116], ['bush', 335, 166, 92], ['tree_b', 420, 172, 118], ['blossom', 505, 168, 88], ['pine', 575, 170, 84], ['tree', 668, 172, 112], ['bush', 748, 168, 96], ['tree_b', 836, 170, 110], ['pine', 925, 168, 78], ['blossom', 990, 168, 74], ['bush', 1262, 172, 84]];
  row.forEach(([name, x, bottom, width], i) => { shade(x, bottom - 3, width * 0.4, 7, 0.35); place(name, x, bottom, width, i % 2 === 1); });

  // 5. 泥土路
  const bend = (x) => 6 * Math.sin(x / 190 + 0.8) + 2 * Math.sin(x / 47);
  const outline = (c, grow) => { c.beginPath(); c.moveTo(60, 292 - grow); for (let x = 60; x <= W + 20; x += 6) c.lineTo(x, 292 - grow + bend(x)); for (let x = W + 20; x >= 60; x -= 6) c.lineTo(x, 384 + grow + bend(x + 80)); c.closePath(); };
  const [mask, k] = make();
  k.filter = 'blur(3px)'; k.fillStyle = '#fff'; outline(k, 0); k.fill();
  ctx.save(); ctx.filter = 'blur(7px)'; ctx.fillStyle = 'rgba(52,66,18,.6)'; outline(ctx, 3); ctx.fill(); ctx.restore();
  r.save(); r.filter = 'blur(6px)'; r.lineWidth = 12; r.strokeStyle = 'rgba(95,58,24,.55)'; outline(r, 0); r.stroke(); r.restore();
  r.globalCompositeOperation = 'destination-in'; r.drawImage(mask, 0, 0);
  ctx.drawImage(road, 0, 0);

  // 6. 可以走的格子：很淡的橢圓
  for (let y = 1; y <= 4; y++) for (let x = 1; x <= 8; x++) {
    ctx.fillStyle = y === 2 ? 'rgba(255,240,205,.34)' : 'rgba(245,255,205,.24)';
    ctx.beginPath(); ctx.ellipse(x * T + 64, y * T + 109, 35, 11, 0, 0, Math.PI * 2); ctx.fill();
  }

  // 7. 地面零星的小花，避開格點
  [[384, 268, 'daisy'], [768, 262, 'pink'], [1152, 270, 'daisy'], [256, 520, 'pink'], [512, 532, 'daisy'], [900, 524, 'pink'], [1152, 408, 'daisy'], [640, 404, 'daisy'], [1024, 640, 'daisy'], [384, 645, 'pink']]
    .forEach(([x, bottom, name], i) => place(name, x, bottom, 40 + scatter(i) * 12, i % 2 === 1));

  // 8. 底部與右側的草叢，不擋到可以走的格子與出口
  [[210, 60], [330, 66], [452, 52], [560, 70], [690, 58], [812, 68], [930, 54], [1050, 70], [1170, 76], [1262, 90]].forEach(([x, w], i) => {
    const width = w * 2.1;
    place(i % 4 === 2 ? 'blossom' : 'bush', x, 764 + (i % 2) * 12, width, i % 2 === 1, 'brightness(.92)');
  });
  for (const [x, bottom, w] of [[1256, 560, 104], [1262, 668, 120], [1252, 258, 78]]) { shade(x, bottom - 4, w * 0.42, 7, 0.3); place('bush', x, bottom, w, true); }

  // 9. 左側岩壁：一塊塊岩石由上往下疊，去掉顏色成為灰色
  const [cliff, c] = make();
  c.fillStyle = '#5c6068'; c.fillRect(0, 96, 92, H);
  for (let i = 0; i < 46; i++) {
    const width = 92 + scatter(i) * 46;
    const height = (width * image.rock.height) / image.rock.width;
    const x = (i % 3) * 38 - 16 + scatter(i + 70) * 14;
    const y = 90 + Math.floor(i / 3) * 46 + scatter(i + 140) * 18;
    c.save();
    c.filter = `saturate(.18) brightness(${0.74 + scatter(i + 200) * 0.2})`;
    c.translate(x, y); if (i % 2) c.scale(-1, 1);
    c.drawImage(image.rock, 0, 0, image.rock.width, image.rock.height * 0.9, -width / 2, -height / 2, width, height);
    c.restore();
  }
  c.globalCompositeOperation = 'source-atop';
  const tone = c.createLinearGradient(0, 0, 130, 0);
  tone.addColorStop(0, 'rgba(12,16,28,.55)'); tone.addColorStop(1, 'rgba(12,16,28,0)');
  c.fillStyle = tone; c.fillRect(0, 0, 130, H);
  ctx.save(); ctx.filter = 'blur(9px)'; ctx.globalAlpha = 0.4; ctx.drawImage(cliff, 10, 6); ctx.restore();
  ctx.drawImage(cliff, 0, 0);

  // 10. 洞口：第 2 列，左接岩壁、右接道路
  const hole = (grow) => { ctx.beginPath(); ctx.moveTo(-10, 386 + grow); ctx.lineTo(-10, 226 - grow); ctx.quadraticCurveTo(70, 196 - grow, 104 + grow, 262); ctx.quadraticCurveTo(122 + grow, 318, 116 + grow, 386 + grow); ctx.closePath(); };
  ctx.save(); ctx.filter = 'blur(4px)'; ctx.fillStyle = 'rgba(30,32,40,.95)'; hole(7); ctx.fill(); ctx.restore();
  const depth = ctx.createLinearGradient(20, 0, 124, 0);
  depth.addColorStop(0, '#050609'); depth.addColorStop(0.62, '#0a0b10'); depth.addColorStop(1, '#2a221c');
  ctx.fillStyle = depth; hole(0); ctx.fill();
  shade(66, 402, 60, 9, 0.5);
  place('rock', 48, 446, 108, false, 'saturate(.3) brightness(.92)');
  place('rock', 112, 262, 58, true, 'saturate(.3) brightness(.95)');
  return png();
}, { sources, scene });
for (const [scene, file, delivery, game] of [['level08', 'level08_draft.webp', 'level_draft_v01', 'levels'], ['village', 'village_background.webp', 'village_draft_v01', 'village']]) {
  const bytes = Buffer.from((await compose(scene)).split(',')[1], 'base64');
  for (const folder of [join(root, '..', 'Art_Assets', 'delivery', delivery), join(root, 'assets', game)]) {
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, file), bytes);
  }
  console.log(`${file}：${Math.round(bytes.length / 1024)} KB`);
}
await browser.close();
