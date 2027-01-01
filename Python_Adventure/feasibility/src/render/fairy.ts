/**
 * 小妖精、彩色任務寶箱與女神的光怎麼畫。大小、格數與路徑來自 assets/fairy/fairy.json 等說明檔；
 * 什麼時候出現由 ui/rescue.ts 決定。只供畫面使用，不影響規則與時間。
 */
import info from '../../../assets/fairy/fairy.json' with { type: 'json' };
import type { Cell } from '../engine/world.ts';
import { loadImage } from './sprite.ts';

type Motion = keyof typeof info.animations;
type Key = [seconds: number, dx: number, dy: number, scale: number];
/** 小妖精中心的位置（地圖格） */
export interface Spot { x: number; y: number; scale: number }

export interface FairyArt {
  motions: Record<Motion, ImageBitmap>;
  halo: ImageBitmap;
  beam: ImageBitmap;
  sparkles: ImageBitmap;
  /** 各種劍的發光圖，以裝備圖的代號查；沒有的用一般光暈 */
  swords: Record<string, ImageBitmap>;
  chest: { closed: ImageBitmap; open: ImageBitmap; seam: ImageBitmap; inside: ImageBitmap };
}

/** 有發光圖的劍：裝備圖的代號 → 圖檔 */
const SWORDS = { sword_wood: 'wood', sword_iron: 'iron', held_sword_knight: 'knight', held_sword_holy: 'holy' };
/** 寶箱：寬幾格、底部中央在圖中與格子裡的高度，以及開口中央在格子裡的位置 */
const CHEST = { width: 1.4, anchor: 0.9688, ground: 0.87, mouth: [0.5, 0.327] as Cell };
/** 光柱對準的點在圖中的高度，以及光柱寬幾格 */
const BEAM = { aim: 0.84, width: 1.93 };
const SHAKE = { degrees: 3, period: 0.3, burst: 0.6, every: 2 };
const PULSE = 1.6;

/** 兩位小妖精：fairy 是寶箱裡救出來的陽陽，spring 是泉水的露露，動作相同，只有圖不同 */
export type FairyWho = 'fairy' | 'spring';
export const fairyImage = (who: FairyWho, name: string): string => (who === 'spring' ? name.replace(/^fairy_/, 'lulu_') : name);
const loaded: Partial<Record<FairyWho, Promise<FairyArt>>> = {};
export function loadFairy(urls: Record<string, string>, who: FairyWho): Promise<FairyArt> {
  let loading = loaded[who];
  if (!loading) {
    const load = (name: string) => loadImage(name, urls);
    const all = async <T extends Record<string, string>>(names: T) => Object.fromEntries(await Promise.all(Object.entries(names).map(async ([key, name]) => [key, await load(name)]))) as Record<keyof T, ImageBitmap>;
    const { hover, emerge, fly_up } = info.animations;
    loading = Promise.all([
      all({ hover: fairyImage(who, hover.image), emerge: fairyImage(who, emerge.image), fly_up: fairyImage(who, fly_up.image) }),
      all({ halo: info.glow.image, beam: 'goddess_beam_384x768.webp', sparkles: 'goddess_sparkles_384x768.webp' }),
      all(Object.fromEntries(Object.entries(SWORDS).map(([id, name]) => [id, `sword_glow_${name}_256.webp`]))),
      all({ closed: 'quest_chest_closed_256.webp', open: 'quest_chest_open_256.webp', seam: 'quest_chest_glow_256.webp', inside: 'quest_chest_open_glow_256.webp' }),
    ]).then(([motions, light, swords, chest]) => ({ motions, ...light, swords, chest }));
    loaded[who] = loading;
    loading.catch(() => { delete loaded[who]; }); // 下次進關卡時再試
  }
  return loading;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
/** 說明檔裡的路徑走了 age 秒後，離起點多遠、多大 */
function along(keys: Key[], age: number): Spot {
  const i = keys.findIndex(([at]) => at > age);
  if (i <= 0) { const [, x, y, scale] = keys.at(i)!; return { x, y, scale }; }
  const [[t0, x0, y0, s0], [t1, x1, y1, s1]] = [keys[i - 1]!, keys[i]!];
  const t = (age - t0) / (t1 - t0);
  return { x: mix(x0, x1, t), y: mix(y0, y1, t), scale: mix(s0, s1, t) };
}
const pathOf = (motion: 'emerge' | 'fly_up') => info.animations[motion].suggestedPath.keys as Key[];

/** 飛出寶箱、繞勇者半圈到肩旁各要幾秒；往上飛走要幾秒 */
export const FLIGHT = { out: pathOf('emerge').at(-1)![0], round: 1.5, away: pathOf('fly_up').at(-1)![0] };

/** 任務寶箱的開口中央 */
export const mouthOf = ([x, y]: Cell): Cell => [x + CHEST.mouth[0], y + CHEST.mouth[1]];
/** 從箱口或水面飛出來 age 秒後在哪裡：先出來，再繞過勇者身前與頭上，停在肩旁；turn 為繞行的起訖角度 */
export function flightAt(mouth: Cell, hero: Cell, age: number, turn: [number, number] = [65, -180]): Spot & { motion: Motion } {
  const from = (seconds: number): Spot => { const step = along(pathOf('emerge'), seconds); return { x: mouth[0] + step.x, y: mouth[1] + step.y * Math.min(1, (mouth[1] - 0.55) / 1.28), scale: step.scale }; };
  if (age < FLIGHT.out) return { ...from(age), motion: 'emerge' };
  const t = Math.min(1, (age - FLIGHT.out) / FLIGHT.round);
  const angle = mix(...turn, ease(t)) * (Math.PI / 180);
  const ring = { x: hero[0] + 0.5 + Math.cos(angle) * 0.86, y: hero[1] - 0.2 + Math.sin(angle) * 0.95 };
  const start = from(FLIGHT.out);
  const joined = ease(t / 0.35); // 由箱口上方順著接上繞行的路線
  const bob = Math.sin((age - FLIGHT.out - FLIGHT.round) * 2.4) * 0.04 * ease((age - FLIGHT.out - FLIGHT.round) * 2);
  return { x: mix(start.x, ring.x, joined), y: mix(start.y, ring.y, joined) + bob, scale: 1, motion: 'hover' };
}
/** 從 from 往上飛走 age 秒後在哪裡 */
export function leavingAt(from: Spot, age: number): Spot {
  const step = along(pathOf('fly_up'), age);
  return { x: from.x + step.x, y: from.y + step.y, scale: from.scale * step.scale };
}

/** 小妖精與她的光暈；age 為這個動作開始後幾秒 */
export function drawFairy(ctx: CanvasRenderingContext2D, art: FairyArt, tile: number, { x, y, scale }: Spot, motion: Motion, age: number, alpha = 1): void {
  const { frames, fps, loop } = info.animations[motion];
  const step = Math.floor(age * fps);
  const frame = loop ? step % frames : Math.min(frames - 1, step);
  const size = info.widthInTiles * tile * scale * 1.35; // 說明檔的寬是翅膀張開的人物，單格四周還有留白
  const { pulse, scale: wide } = info.glow;
  const [low, high] = pulse.alpha as [number, number];
  const glow = size * wide * 0.8;
  ctx.save();
  ctx.translate(x * tile, y * tile);
  ctx.globalAlpha = alpha * mix(low, high, 0.5 + 0.5 * Math.sin((age / pulse.seconds) * Math.PI * 2));
  ctx.drawImage(art.halo, -glow / 2, -glow / 2, glow, glow);
  ctx.globalAlpha = alpha;
  ctx.drawImage(art.motions[motion], frame * info.frameWidth, 0, info.frameWidth, info.frameHeight, -size / 2, -size / 2, size, size);
  ctx.restore();
}

/** 任務寶箱；shake 為這次晃動開始後幾秒，沒有就不晃；light 為光的強度 0～1，不填時隨時間明暗 */
export function drawQuestChest(ctx: CanvasRenderingContext2D, { chest }: FairyArt, tile: number, [x, y]: Cell, seconds: number, opened: boolean, { shake, light }: { shake?: number; light?: number } = {}): void {
  const size = CHEST.width * tile;
  ctx.save();
  ctx.translate((x + 0.5) * tile, (y + CHEST.ground) * tile);
  ctx.fillStyle = 'rgba(20, 30, 25, .35)';
  ctx.beginPath();
  ctx.ellipse(0, -tile * 0.02, tile * 0.6, tile * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();
  if (!opened && shake !== undefined && shake < SHAKE.burst) ctx.rotate(((SHAKE.degrees * Math.PI) / 180) * Math.sin((shake / SHAKE.period) * Math.PI * 2) * (1 - shake / SHAKE.burst));
  const layer = (image: ImageBitmap) => ctx.drawImage(image, -size / 2, -size * CHEST.anchor, size, size);
  layer(opened ? chest.open : chest.closed);
  ctx.globalAlpha *= light ?? 0.65 + 0.35 * Math.sin((seconds / PULSE) * Math.PI * 2);
  layer(opened ? chest.inside : chest.seam);
  ctx.restore();
}
/** 平常每隔幾秒晃一下：現在是這次晃動的第幾秒 */
export const shakeAt = (seconds: number) => seconds % SHAKE.every;

/** 光柱（光點另外疊在人物上面）；(x, y) 為劍身中央，fall 為光落下來多少 0～1 */
export function drawBeam(ctx: CanvasRenderingContext2D, image: ImageBitmap, tile: number, [x, y]: Cell, alpha: number, fall: number): void {
  const [width, height] = [BEAM.width * tile, (y * tile) / BEAM.aim];
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.rect(x * tile - width / 2, 0, width, height * fall);
  ctx.clip();
  ctx.drawImage(image, x * tile - width / 2, 0, width, height);
  ctx.restore();
}

/** 沒有專用發光圖的武器與空手：劍身附近一團柔光 */
export function drawSoftGlow(ctx: CanvasRenderingContext2D, tile: number, [x, y]: Cell, alpha: number): void {
  const [cx, cy, r] = [x * tile, y * tile, tile * 0.62];
  const light = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  light.addColorStop(0, 'rgba(255, 248, 205, .85)');
  light.addColorStop(0.5, 'rgba(255, 232, 150, .4)');
  light.addColorStop(1, 'rgba(255, 226, 130, 0)');
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = light;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  ctx.restore();
}

/** 由編號算出固定的 0～1，光點才不會每次都不同 */
const spread = (i: number, salt: number) => { const x = Math.sin((i + 1) * salt * 127.1) * 43758.5; return x - Math.floor(x); };
/** 泉水的光、漣漪、光點與水珠；(x, y) 為水面中央，age 為開始後幾秒，不動時為 null */
export function drawSpring(ctx: CanvasRenderingContext2D, tile: number, [x, y]: Cell, age: number | null, alpha: number): void {
  const [cx, cy] = [x * tile, y * tile];
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const pool = (r: number, flat: number, strength: number) => {
    const light = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    light.addColorStop(0, `rgba(190, 245, 255, ${strength})`);
    light.addColorStop(1, 'rgba(120, 220, 255, 0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, flat);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = light;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  };
  pool(tile * 1.15, 0.9, 0.4);
  pool(tile * 0.42, 0.42, 0.8);
  if (age !== null) {
    // 漣漪一圈一圈往外
    for (let i = 0; i < 3; i++) {
      const t = (age / 1.8 + i / 3) % 1;
      ctx.globalAlpha = alpha * Math.sin(t * Math.PI) * 0.8;
      ctx.strokeStyle = '#d6fbff';
      ctx.lineWidth = tile * 0.018;
      ctx.beginPath();
      ctx.ellipse(cx, cy, tile * (0.06 + 0.3 * t), tile * (0.024 + 0.12 * t), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 光點慢慢升起，水珠跳起來再落下
    for (let i = 0; i < 14; i++) {
      const t = (age * (0.28 + 0.16 * spread(i, 0.618)) + spread(i, 0.377)) % 1;
      const side = (spread(i, 0.733) - 0.5) * 0.75;
      ctx.globalAlpha = alpha * Math.sin(t * Math.PI) * 0.9;
      ctx.fillStyle = i % 3 ? '#e8fdff' : '#fff3b8';
      ctx.beginPath();
      ctx.arc(cx + (side + Math.sin(t * 5 + i) * 0.05) * tile, cy - t * tile * 1.25, tile * (0.016 + 0.018 * spread(i, 0.271)), 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 6; i++) {
      const t = (age * 0.9 + i / 6) % 1;
      const way = (spread(i, 0.447) - 0.5) * 0.55;
      ctx.globalAlpha = alpha * 0.9 * (1 - t * t);
      ctx.fillStyle = '#a8efff';
      ctx.beginPath();
      ctx.ellipse(cx + way * t * tile, cy - Math.sin(t * Math.PI) * tile * (0.3 + 0.18 * spread(i, 0.911)), tile * 0.018, tile * 0.028, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** 四角小星星 */
function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const [angle, far] = [(i * Math.PI) / 4, i % 2 ? r * 0.28 : r];
    ctx.lineTo(x + Math.sin(angle) * far, y - Math.cos(angle) * far);
  }
  ctx.closePath();
  ctx.fill();
}

/** 飄在空中的裝備：柔和發光，周圍有小星星慢慢明暗；age 為 0 時不動 */
export function drawGift(ctx: CanvasRenderingContext2D, tile: number, image: ImageBitmap, { x, y }: { x: number; y: number }, age: number, alpha: number): void {
  const size = tile * 0.62;
  const bob = Math.sin(age * 2.6) * 0.025;
  const [cx, cy] = [x * tile, (y + bob) * tile];
  drawSoftGlow(ctx, tile, [x, y + bob], alpha * 0.9);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = 'rgba(255, 236, 160, .95)';
  ctx.shadowBlur = tile * 0.2;
  ctx.drawImage(image, cx - size / 2, cy - (size * image.height) / image.width / 2, size, (size * image.height) / image.width);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fffbe0';
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + age * 0.5;
    ctx.globalAlpha = alpha * (0.35 + 0.6 * (0.5 + 0.5 * Math.sin(age * 2.4 + i * 1.9)));
    drawStar(ctx, cx + Math.cos(angle) * size * 0.68, cy + Math.sin(angle) * size * 0.62, tile * (0.045 + 0.02 * spread(i, 0.618)));
  }
  ctx.restore();
}

/** 接住的那一刻：星星往外散開，之後留幾顆慢慢明暗；since 為接住後幾秒，不動時為 null */
export function drawBurst(ctx: CanvasRenderingContext2D, tile: number, { x, y }: { x: number; y: number }, since: number | null, alpha: number): void {
  ctx.save();
  ctx.fillStyle = '#fff6c4';
  for (let i = 0; i < 8; i++) {
    const angle = ((i + 0.5) / 8) * Math.PI * 2;
    const far = tile * (0.24 + 0.34 * (since === null ? 1 : ease(since / 0.7)));
    ctx.globalAlpha = alpha * (since === null ? 0.7 : Math.min(1, since / 0.2) * (0.45 + 0.45 * Math.sin(since * 2.4 + i * 2.1)));
    drawStar(ctx, x * tile + Math.cos(angle) * far, y * tile + Math.sin(angle) * far, tile * (0.05 + 0.025 * spread(i, 0.618)));
  }
  ctx.restore();
}
