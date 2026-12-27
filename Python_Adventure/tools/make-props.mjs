// 把 Art_Assets/delivery 的 props_v01、equip_icons_v01（256×256）、reward_v01 與 shop_v01 的原圖縮成遊戲用的大小，寫入交付資料夾與遊戲素材。原圖不改動。
// 裝備圖示置中；同一種地圖物件的各款共用一個範圍，換款式時大小與落地位置才會一致。以預乘透明度縮圖，並清掉主體以外的零星像素。
// 新增款式：放進 chest_02.png 或 spiked_wall_02.png 後執行 node tools/make-props.mjs（使用電腦上的 Chrome），再登記到 assets/props/props.json。
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const delivery = join(root, '..', 'Art_Assets', 'delivery');
/** 原圖資料夾、輸出資料夾 */
const FOLDERS = [['props_v01', '01_原圖1024', '02_遊戲用256'], ['equip_icons_v01', '01_原圖1024', '02_遊戲用256'], ['reward_v01', '01_原圖', '02_遊戲用'], ['shop_v01', '01_原圖', '02_遊戲用'], ['skills_v01', '01_原圖', '02_遊戲用'], ['level_backgrounds_v01', '01_原圖', '02_遊戲用'], ['tiles_v01', '01_原圖1024', '02_遊戲用256'], ['goblin_archer_v01', '01_箭原圖', '02_箭遊戲用']];
/** 放進 assets/ui 的圖示，統一成 256×256 */
const ICONS = { item_adventurer_pendant: 'icon_adventurer_pendant', feather_hat: 'icon_head_feather', flat_cap: 'icon_head_flat', feather_outfit: 'icon_body_feather', spring_shoes: 'icon_shoes_spring' };
/** 裝備圖示主體的最長邊，與既有圖示相同 */
const ICON_SIZE = 216;
/** 地圖物件在 1024 原圖中的左緣、右緣與落地的高度；葉子等裝飾可以超出 */
const FRAMES = { chest: { left: 167, right: 852, ground: 822, width: 226 }, spiked_wall: { left: 100, right: 925, ground: 852, width: 240 }, tile_wall: { left: 217, right: 807, ground: 853, width: 232 } }; // width 為在遊戲圖中的寬度
FRAMES.chest_open = FRAMES.chest_gear_closed = FRAMES.chest_gear_open = FRAMES.chest; // 開、關共用同一個範圍，打開時才不會跳動
/** 過關畫面的圖：輸出的寬與高，主體撐滿 */
const REWARDS = { victory_emblem: [800, 400], reward_frame: [340, 340], reward_coin: [192, 192], reward_coin_pile: [256, 256], reward_coin_pouch: [256, 256], reward_coin_chest: [256, 256] };
/** 商店的圖：輸出的寬與高，放進 assets/ui。背景不透明，撐滿後存成 WebP */
const SHOP = { icon_shop: [256, 256], shop_keeper: [256, 256] };
const BACKGROUNDS = { shop_background: [1440, 810] };
/** 關卡背景，放進 assets/levels */
const sceneSize = (name) => (/^level(\d+[a-e]?|_camp)_background/.test(name) ? [1280, 768] : undefined);
/** 職業技能的圖，放進 assets/ui；圓形與外框同大 */
const SKILL = [192, 192];
/** 平躺在地上的圖：主體置中、撐滿，放進 assets/props */
const FLAT = ['tile_thorns', 'tile_trap', 'tile_player_trap', 'tile_pit'];
/** 飛行中的箭，放進 assets/equipment */
const ARROWS = { held_arrow: [192, 44] };
/** 遊戲圖中落地的高度（render/props.ts 的 GROUND 要相同） */
const GROUND = 244;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const files = [];
for (const [folder, from, to] of FOLDERS) {
  await mkdir(join(delivery, folder, to), { recursive: true });
  for (const file of (await readdir(join(delivery, folder, from))).filter((name) => name.endsWith('.png')).sort()) files.push({ file, from: join(delivery, folder, from), to: join(delivery, folder, to) });
}
for (const name of ['props', 'reward']) await mkdir(join(root, 'assets', name), { recursive: true });
for (const { file, from, to } of files) {
  const name = file.replace('.png', '');
  const skill = name.startsWith('skill_') ? SKILL : null;
  const icon = SHOP[name] || skill || name.startsWith('icon_') ? name : ICONS[name];
  const source = (await readFile(join(from, file))).toString('base64');
  const scene = BACKGROUNDS[name] ?? sceneSize(name);
  if (scene) {
    const url = await page.evaluate(async ({ source, size: [width, height] }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${source}`;
      await image.decode();
      const out = document.createElement('canvas');
      [out.width, out.height] = [width, height];
      const draw = out.getContext('2d');
      draw.imageSmoothingQuality = 'high';
      draw.drawImage(image, 0, 0, width, height);
      return out.toDataURL('image/webp', 0.85);
    }, { source, size: scene });
    const bytes = Buffer.from(url.split(',')[1], 'base64');
    for (const folder of [to, join(root, 'assets', BACKGROUNDS[name] ? 'ui' : 'levels')]) await writeFile(join(folder, `${name}.webp`), bytes);
    console.log(`${name}.webp：${Math.round(bytes.length / 1024)} KB`);
    continue;
  }
  const reward = REWARDS[name] ?? SHOP[name] ?? ARROWS[name] ?? skill ?? (FLAT.includes(name) ? [256, 256] : undefined);
  const frame = icon || reward ? null : FRAMES[name.replace(/_\d+$/, '')];
  if (!icon && !reward && !frame) throw new Error(`不認得「${file}」，請在 ICONS、FRAMES 或 REWARDS 登記`);
  const { url, info } = await page.evaluate(async ({ source, size, frame, ground, box }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${source}`;
    await image.decode();
    const { width: w, height: h } = image;
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, w, h);
    const { data } = pixels;
    // 找出相連的區塊，只留夠大的
    const mark = new Int32Array(w * h);
    const sizes = [0];
    for (let start = 0; start < mark.length; start++) {
      if (mark[start] || !data[start * 4 + 3]) continue;
      const id = sizes.length;
      const queue = [start];
      let count = 0;
      mark[start] = id;
      while (queue.length) {
        const at = queue.pop();
        const x = at % w;
        count++;
        for (const next of [x > 0 ? at - 1 : -1, x < w - 1 ? at + 1 : -1, at - w, at + w]) {
          if (next >= 0 && next < mark.length && !mark[next] && data[next * 4 + 3]) { mark[next] = id; queue.push(next); }
        }
      }
      sizes.push(count);
    }
    let [left, top, right, bottom, removed] = [w, h, 0, 0, 0];
    for (let at = 0; at < mark.length; at++) {
      if (!mark[at]) continue;
      if (sizes[mark[at]] < 200) { data[at * 4 + 3] = 0; removed++; continue; }
      if (data[at * 4 + 3] < 128) continue;
      const [x, y] = [at % w, Math.floor(at / w)];
      [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
    }
    ctx.putImageData(pixels, 0, 0);
    const scale = frame ? frame.width / (frame.right - frame.left) : box ? Math.min((box[0] - 4) / (right - left), (box[1] - 4) / (bottom - top)) : size / Math.max(right - left, bottom - top);
    const [width, height] = [(right - left) * scale, (bottom - top) * scale];
    const out = document.createElement('canvas');
    [out.width, out.height] = box ?? [256, 256];
    const draw = out.getContext('2d');
    draw.imageSmoothingQuality = 'high';
    // 整張一起畫，邊緣的半透明像素才不會被切掉
    const [dx, dy] = frame ? [128 - ((frame.left + frame.right) / 2) * scale, ground - frame.ground * scale] : [out.width / 2 - width / 2 - left * scale, out.height / 2 - height / 2 - top * scale];
    draw.drawImage(canvas, dx, dy, w * scale, h * scale);
    const cut = left * scale + dx < 0 || right * scale + dx > out.width || top * scale + dy < 0 || bottom * scale + dy > out.height;
    return { url: out.toDataURL('image/png'), info: `主體 ${Math.round(width)}×${Math.round(height)}，清除 ${removed} 個零星像素${cut ? '，有一部分超出範圍被裁掉' : ''}` };
  }, { source, size: ICON_SIZE, frame, ground: GROUND, box: reward });
  const bytes = Buffer.from(url.split(',')[1], 'base64');
  const target = `${icon ?? name}.png`;
  await writeFile(join(to, target), bytes);
  await writeFile(join(root, 'assets', icon ? 'ui' : ARROWS[name] ? 'equipment' : FLAT.includes(name) ? 'props' : reward ? 'reward' : 'props', target), bytes);
  console.log(`${target}：${info}，${Math.round(bytes.length / 1024)} KB`);
}
await browser.close();
