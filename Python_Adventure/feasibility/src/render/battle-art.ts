/** 戰鬥特效的畫法。全部以程式繪製，正式特效圖完成後可逐項替換。tile 為一個地圖格的像素數。 */
import type { Cell } from '../engine/world.ts';
import { VECTORS, type Moment } from './battle.ts';

type Effect = Moment['effects'][number];
type Popup = Moment['popups'][number];
const TURN = Math.PI * 2;
const FONT = '"Microsoft JhengHei", "Noto Sans TC", sans-serif';

/** 先快後慢 */
const easeOut = (t: number) => 1 - (1 - t) ** 3;
/** 固定的散亂值（0～1），讓每次重播都相同 */
const scatter = (i: number) => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };

/** 向上、向下的攻擊動作圖完成前，讓手上的劍先舉高再揮下；傳回增加的角度 */
export function swordSwing(age: number): number {
  if (age < 2) return -55 * (age / 2);
  if (age < 5) return -55 + 130 * easeOut((age - 2) / 3);
  return 75 * Math.max(0, 1 - (age - 5) / 5);
}

/** 月牙形刀光；progress 控制掃過的角度與淡出 */
function crescent(ctx: CanvasRenderingContext2D, radius: number, thickness: number, sweep: number, progress: number, colors: [string, string]): void {
  const head = -sweep / 2 + sweep * easeOut(Math.min(1, progress * 1.5));
  const tail = -sweep / 2 + sweep * Math.max(0, progress * 1.5 - 0.5);
  if (head <= tail) return;
  ctx.globalAlpha = 1 - progress ** 2;
  for (const [size, color] of [[1, colors[0]], [0.45, colors[1]]] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, radius, tail, head);
    // 內緣往尾端收細
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const angle = head + (tail - head) * t;
      const inner = radius - thickness * size * Math.sin(Math.PI * Math.min(1, 0.15 + (1 - t) * 0.75));
      ctx.lineTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
    }
    ctx.fill();
  }
}

/** 往四周噴出的火花；cone 限制在正前方的角度範圍 */
function sparks(ctx: CanvasRenderingContext2D, seed: number, count: number, reach: number, width: number, progress: number, color: string, cone = TURN): void {
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 1 - progress ** 2;
  for (let i = 0; i < count; i++) {
    const angle = ((i + scatter(seed + i)) / count - 0.5) * cone;
    const far = reach * (0.55 + 0.45 * scatter(seed + i + 50)) * easeOut(progress);
    const near = far * (0.35 + 0.5 * progress);
    ctx.lineWidth = width * (1 - progress * 0.8);
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * near, Math.sin(angle) * near);
    ctx.lineTo(Math.cos(angle) * far, Math.sin(angle) * far);
    ctx.stroke();
  }
}

/** 命中瞬間的星芒 */
function burst(ctx: CanvasRenderingContext2D, radius: number, progress: number, color: string): void {
  const size = radius * (0.6 + 0.4 * easeOut(progress)) * (1 - progress ** 3);
  ctx.globalAlpha = 1 - progress;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const r = i % 2 ? size * 0.38 : size * (i % 4 ? 0.75 : 1);
    ctx.lineTo(Math.cos((i / 16) * TURN) * r, Math.sin((i / 16) * TURN) * r);
  }
  ctx.fill();
}

function ring(ctx: CanvasRenderingContext2D, radius: number, width: number, progress: number, color: string, flat = 1): void {
  ctx.globalAlpha = 1 - progress;
  ctx.strokeStyle = color;
  ctx.lineWidth = width * (1 - progress * 0.7);
  ctx.beginPath();
  ctx.ellipse(0, 0, radius * easeOut(progress), radius * easeOut(progress) * flat, 0, 0, TURN);
  ctx.stroke();
}

/** (x, y) 為演出者腳底的畫布座標 */
export function drawEffect(ctx: CanvasRenderingContext2D, effect: Effect, x: number, y: number, tile: number): void {
  const { kind, progress, strong, start } = effect;
  const [dx, dy] = VECTORS[effect.direction];
  const angle = Math.atan2(dy, dx);
  ctx.save();
  if (kind === 'slash') {
    ctx.translate(x + dx * tile * 0.25, y - tile * 0.45 + dy * tile * 0.25);
    ctx.rotate(angle);
    if (effect.direction === 'left') ctx.scale(1, -1); // 左右揮砍都由上往下
    crescent(ctx, tile * 0.72, tile * 0.3, 2.5, progress, ['rgba(125, 211, 252, .85)', '#fff']);
  } else if (kind === 'hit') {
    const size = strong ? 1.5 : 1;
    ctx.translate(x, y - tile * 0.3);
    sparks(ctx, start, strong ? 16 : 9, tile * 0.75 * size, tile * 0.06 * size, progress, strong ? '#fde047' : '#fff7d6');
    burst(ctx, tile * 0.38 * size, Math.min(1, progress * 2), strong ? '#fde047' : '#fff');
    if (strong) ring(ctx, tile * 0.95, tile * 0.08, progress, '#fff');
  } else if (kind === 'hurt') {
    ctx.translate(x, y - tile * 0.55);
    burst(ctx, tile * 0.42, Math.min(1, progress * 2), '#fca5a5');
    sparks(ctx, start, 10, tile * 0.7, tile * 0.06, progress, '#ef4444');
  } else if (kind === 'block') {
    // 抬高的盾在哪裡：側面在身體前方，正面偏中間，背面在左邊
    ctx.translate(x + (dy ? (dy < 0 ? -0.32 : 0.05) : dx * 0.42) * tile, y - (dy > 0 ? 0.5 : 0.6) * tile);
    ctx.rotate(angle);
    ring(ctx, tile * 0.6, tile * 0.09, progress, '#93c5fd');
    burst(ctx, tile * 0.32, Math.min(1, progress * 2), '#fff');
    sparks(ctx, start, 9, tile * 0.8, tile * 0.05, progress, '#fcd34d', Math.PI * 0.9);
  } else if (kind === 'dodge') {
    ctx.translate(x, y);
    ring(ctx, tile * 0.75, tile * 0.07, progress, '#e0f2fe', 0.35);
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineCap = 'round';
    ctx.globalAlpha = 1 - progress;
    ctx.lineWidth = tile * 0.035;
    for (let i = 0; i < 6; i++) {
      const lineX = (i / 5 - 0.5) * tile * 0.9;
      const bottom = -tile * (0.15 + 0.5 * easeOut(progress) + 0.2 * scatter(i));
      ctx.beginPath();
      ctx.moveTo(lineX, bottom);
      ctx.lineTo(lineX, bottom - tile * 0.3);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** 往上飄的傷害數字與「擋下」「MISS」；ceiling 為畫面上緣 */
export function drawPopup(ctx: CanvasRenderingContext2D, { text, strong, side, progress }: Popup, x: number, y: number, tile: number, ceiling = -Infinity): void {
  const pop = progress < 0.2 ? 0.6 + 2.4 * progress : 1.08 - 0.08 * Math.min(1, (progress - 0.2) * 5);
  const damage = text.startsWith('-');
  ctx.save();
  ctx.translate(x + (damage ? side * tile * 0.2 * easeOut(progress) : 0), Math.max(ceiling + tile * 0.4, y - tile * 0.35 * easeOut(progress))); // 站在最上面一列時不超出畫面
  ctx.scale(pop, pop);
  ctx.globalAlpha = Math.min(1, (1 - progress) * 3);
  ctx.font = `900 ${tile * (strong ? 0.42 : 0.3)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = tile * 0.07;
  ctx.strokeStyle = strong ? '#7c2d12' : '#fff';
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = strong ? '#fde047' : damage ? '#b91c1c' : text.startsWith('+') ? '#15803d' : '#1d4ed8';
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/** 敵人預備出招（黃）或發現勇者（白）的驚嘆號 */
export function drawWarning(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number, age: number, color = '#facc15'): void {
  const size = tile * 0.5 * Math.min(1, 0.4 + age * 0.2) * (1 + 0.1 * Math.sin(age * 1.2));
  ctx.save();
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = tile * 0.06;
  ctx.strokeStyle = '#451a03';
  ctx.strokeText('!', x, y);
  ctx.fillStyle = color;
  ctx.fillText('!', x, y);
  ctx.restore();
}

/** 蓄力時身後越來越大、越來越紅的光；progress 為 0～1 */
export function drawChargeGlow(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number, progress: number): void {
  const radius = tile * (0.6 + 0.6 * progress);
  const glow = ctx.createRadialGradient(x, y, tile * 0.05, x, y, radius);
  glow.addColorStop(0, `rgba(255, 60, 20, ${0.2 + 0.6 * progress})`);
  glow.addColorStop(1, 'rgba(255, 60, 20, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

/** 施法時腳下轉動的魔法陣 */
export function drawCasting(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number, age: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, 0.42);
  ctx.rotate(age * 0.12);
  ctx.globalAlpha = Math.min(1, age / 5);
  ctx.strokeStyle = '#8fd4ff';
  ctx.lineWidth = tile * 0.035;
  for (const radius of [0.62, 0.48]) { ctx.beginPath(); ctx.arc(0, 0, tile * radius, 0, TURN); ctx.stroke(); }
  for (const turn of [0, TURN / 2]) {
    ctx.beginPath();
    for (let i = 0; i < 3; i++) ctx.lineTo(Math.cos(turn + (i * TURN) / 3) * tile * 0.48, Math.sin(turn + (i * TURN) / 3) * tile * 0.48);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

/** 喝藥水時舉在頭旁邊的瓶子，慢慢傾斜、越喝越少 */
export function drawBottle(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number, age: number, color: string): void {
  const progress = Math.min(1, age / 20);
  ctx.save();
  ctx.translate(x + tile * 0.32, y);
  ctx.rotate(-1.9 * Math.min(1, progress * 2.5));
  ctx.scale(tile / 100, tile / 100);
  const glass = new Path2D('M-7 -20V-8a17 17 0 1 0 14 0V-20z');
  ctx.fillStyle = '#eaf6fd';
  ctx.fill(glass);
  ctx.save();
  ctx.clip(glass);
  ctx.fillStyle = color;
  ctx.fillRect(-20, -8 + 34 * progress, 40, 40);
  ctx.restore();
  ctx.strokeStyle = '#2a1409';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.stroke(glass);
  ctx.restore();
}

/** 戰吼生效時身後往上竄的火光 */
export function drawBoost(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number, seconds: number): void {
  ctx.save();
  for (let i = 0; i < 7; i++) {
    const t = (seconds * 1.3 + scatter(i)) % 1;
    const sway = (scatter(i + 20) - 0.5) * tile * 0.9;
    ctx.globalAlpha = 0.75 * (1 - t);
    ctx.fillStyle = i % 2 ? '#ff8a2a' : '#ffd24a';
    const [cx, cy, size] = [x + sway * (1 - t * 0.4), y - t * tile * 1.2, tile * 0.2 * (1 - t * 0.6)];
    ctx.beginPath();
    ctx.moveTo(cx, cy - size * 2);
    ctx.quadraticCurveTo(cx + size * 1.4, cy, cx, cy + size);
    ctx.quadraticCurveTo(cx - size * 1.4, cy, cx, cy - size * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 勇者放在地上的捕獸夾，和場地陷阱的外形不同 */
export function drawOwnTrap(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#2a1409';
  ctx.lineWidth = tile * 0.025;
  ctx.fillStyle = '#c98f52';
  ctx.beginPath(); ctx.ellipse(0, 0, tile * 0.34, tile * 0.17, 0, 0, TURN); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#5a3a22';
  ctx.beginPath(); ctx.ellipse(0, 0, tile * 0.22, tile * 0.1, 0, 0, TURN); ctx.fill();
  ctx.fillStyle = '#eef2f6';
  for (let i = 0; i < 10; i++) {
    const angle = (i * TURN) / 10;
    const [tx, ty] = [Math.cos(angle) * tile * 0.29, Math.sin(angle) * tile * 0.14];
    ctx.beginPath(); ctx.moveTo(tx - tile * 0.045, ty); ctx.lineTo(tx, ty - tile * 0.13); ctx.lineTo(tx + tile * 0.045, ty); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

/** 護盾卷軸張開的光罩 */
export function drawBarrier(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number): void {
  const glow = ctx.createRadialGradient(x, y, tile * 0.3, x, y, tile * 0.75);
  glow.addColorStop(0, 'rgba(140, 240, 200, .05)');
  glow.addColorStop(0.9, 'rgba(120, 230, 190, .5)');
  glow.addColorStop(1, 'rgba(230, 255, 245, .9)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, tile * 0.75, 0, TURN);
  ctx.fill();
}

/** 凍住敵人的冰塊 */
export function drawIce(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number, age: number): void {
  const grow = easeOut(Math.min(1, age / 4)) * tile;
  ctx.save();
  ctx.translate(x, y + tile * 0.08);
  ctx.lineJoin = 'round';
  ctx.lineWidth = tile * 0.03;
  ctx.strokeStyle = '#e9fbff';
  for (const [left, right, height, color] of [[-0.55, -0.12, 0.62, 'rgba(120, 200, 245, .6)'], [0.1, 0.56, 0.7, 'rgba(120, 200, 245, .6)'], [-0.32, 0.34, 0.95, 'rgba(170, 225, 255, .55)']] as const) {
    const middle = (left + right) / 2;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(left * grow, 0);
    ctx.lineTo((left + 0.04) * grow, -height * 0.7 * grow);
    ctx.lineTo(middle * grow, -height * grow);
    ctx.lineTo((right - 0.04) * grow, -height * 0.65 * grow);
    ctx.lineTo(right * grow, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** 箭的長度（地圖格） */
const ARROW_LENGTH = 0.72;

/** 箭與技能；ground 為腳底落在地圖格由上往下的比例；arrow 為箭頭朝右的圖，沒有時用畫的；release 為箭離開弓的位置：從腳底往前、往上幾格 */
export function drawEvent(ctx: CanvasRenderingContext2D, { kind, from, to, progress }: Moment['events'][number], tile: number, ground: number, arrow?: ImageBitmap | null, release: Cell = [0, 0.5]): void {
  const [x, y] = [(to[0] + 0.5) * tile, (to[1] + ground) * tile];
  ctx.save();
  if (kind === 'arrow') {
    const [sx, sy] = [(from[0] + 0.5 + release[0]) * tile, (from[1] + ground - release[1]) * tile];
    const end = y - tile * 0.5;
    ctx.translate(sx + (x - sx) * progress, sy + (end - sy) * progress);
    ctx.rotate(Math.atan2(end - sy, x - sx));
    if (arrow) {
      const width = tile * ARROW_LENGTH;
      ctx.drawImage(arrow, -width / 2, -(width * arrow.height) / arrow.width / 2, width, (width * arrow.height) / arrow.width);
      ctx.restore();
      return;
    }
    ctx.lineCap = 'round';
    for (const [width, color] of [[0.09, '#2a1409'], [0.045, '#e2b274']] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = tile * width;
      ctx.beginPath(); ctx.moveTo(-tile * 0.32, 0); ctx.lineTo(tile * 0.2, 0); ctx.stroke();
    }
    ctx.fillStyle = '#e8eef5';
    ctx.strokeStyle = '#2a1409';
    ctx.lineWidth = tile * 0.02;
    ctx.beginPath(); ctx.moveTo(tile * 0.36, 0); ctx.lineTo(tile * 0.16, -tile * 0.09); ctx.lineTo(tile * 0.16, tile * 0.09); ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (kind === 'holyslash') {
    // 金色的弧光由上往下劈過，再散成星點
    ctx.translate(x, y - tile * 0.5);
    const sweep = Math.min(1, progress * 2.2);
    ctx.globalAlpha = 1 - progress ** 2;
    for (const [width, color] of [[0.3, 'rgba(255, 214, 90, .55)'], [0.13, '#fffbe0']] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = tile * width * (1 - progress * 0.6);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(-tile * 0.25, 0, tile * 0.72, -TURN * 0.21, -TURN * 0.21 + TURN * 0.42 * sweep);
      ctx.stroke();
    }
    if (progress > 0.3) sparks(ctx, 7, 12, tile * 0.95, tile * 0.07, (progress - 0.3) / 0.7, '#ffe45c');
  } else if (kind === 'lightwave') {
    // 三道月牙往前推，前面的最大
    const [sx, sy] = [(from[0] + 0.5) * tile, (from[1] + ground - 0.5) * tile];
    const far = Math.hypot(x - sx, y - tile * 0.5 - sy) + tile * 0.3;
    ctx.translate(sx, sy);
    ctx.rotate(Math.atan2(y - tile * 0.5 - sy, x - sx));
    ctx.lineCap = 'round';
    for (const [delay, size] of [[0.24, 0.22], [0.12, 0.32], [0, 0.44]] as const) {
      const t = (progress - delay) / 0.7;
      if (t <= 0 || t >= 1) continue;
      ctx.globalAlpha = 1 - t ** 3;
      for (const [width, color] of [[0.24, 'rgba(255, 205, 80, .6)'], [0.1, '#fffbe0']] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = tile * width;
        ctx.beginPath();
        ctx.arc(tile * 0.2 + (far - tile * 0.2) * easeOut(t) - tile * size, 0, tile * size, -TURN * 0.17, TURN * 0.17);
        ctx.stroke();
      }
    }
  } else if (kind === 'whirlwind') {
    // 兩道刀光繞著腳邊轉一圈半
    ctx.translate(x, y - tile * 0.35);
    ctx.scale(1, 0.72);
    ctx.globalAlpha = 1 - progress ** 3;
    ctx.lineCap = 'round';
    const turned = TURN * 1.5 * easeOut(progress);
    for (const half of [0, TURN / 2]) for (const [width, color] of [[0.3, 'rgba(255, 140, 50, .6)'], [0.11, '#fff3dc']] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = tile * width * (1 - progress * 0.5);
      ctx.beginPath();
      ctx.arc(0, 0, tile * 1.15, turned + half, turned + half + TURN * 0.32);
      ctx.stroke();
    }
  } else if (kind === 'fireball') {
    const [sx, sy] = [(from[0] + 0.5) * tile, (from[1] + ground) * tile];
    ctx.translate(sx + (x - sx) * progress, sy + (y - sy) * progress - tile * 0.5);
    ctx.rotate(Math.atan2(y - sy, x - sx));
    for (const [length, radius, color] of [[0.75, 0.24, 'rgba(255, 90, 20, .75)'], [0.5, 0.17, '#ffb02e'], [0.25, 0.1, '#fff6c8']] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, tile * radius, -TURN / 4, TURN / 4);
      ctx.lineTo(-tile * length, 0);
      ctx.closePath();
      ctx.fill();
    }
  } else if (kind === 'lightning') {
    ctx.globalAlpha = 1 - progress ** 2;
    ctx.lineJoin = 'round';
    for (const [width, color] of [[0.24, 'rgba(255, 225, 90, .5)'], [0.09, '#fffbe0']] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = tile * width;
      ctx.beginPath();
      ctx.moveTo(x + tile * 0.3, 0);
      const bends = 7;
      for (let i = 1; i < bends; i++) ctx.lineTo(x + (scatter(i + Math.floor(progress * 4) * 9) - 0.5) * tile * 0.7, (y * i) / bends);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    ctx.translate(x, y);
    sparks(ctx, 5, 10, tile * 0.9, tile * 0.06, progress, '#ffe45c');
  } else if (kind === 'smoke') {
    // 一團團往外、往上散開的煙
    ctx.translate(x, y - tile * 0.4);
    for (let i = 0; i < 14; i++) {
      const angle = scatter(i) * Math.PI * 2;
      const reach = tile * (0.12 + 0.5 * scatter(i + 40)) * (0.4 + 0.6 * Math.sqrt(progress));
      const size = tile * (0.2 + 0.16 * scatter(i + 80)) * (0.6 + 0.7 * progress);
      ctx.globalAlpha = 0.85 * Math.min(1, (1 - progress) * 1.8);
      ctx.fillStyle = ['#f3f4f8', '#c9cedb', '#9aa2b6'][i % 3]!;
      ctx.beginPath();
      ctx.arc(Math.cos(angle) * reach, Math.sin(angle) * reach * 0.8 - tile * 0.35 * progress, size, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'coin' || kind === 'drop') {
    ctx.translate(x, y - tile * 0.45);
    sparks(ctx, 6, 8, tile * 0.5, tile * 0.05, progress, '#ffe45c');
  } else if (kind === 'reply' || kind === 'alarm' || kind === 'taunt' || kind === 'unlock' || kind === 'found') {
    // 說的話另外寫在人物旁邊，警報另有演出
  } else if (kind === 'bump') {
    if (progress < 0.5) { ctx.restore(); return; }
    ctx.translate(((from[0] + to[0]) / 2 + 0.5) * tile, ((from[1] + to[1]) / 2 + ground - 0.5) * tile);
    sparks(ctx, 3, 8, tile * 0.42, tile * 0.06, progress * 2 - 1, '#fff6c8');
  } else {
    // 冰凍、照明、探知、傳送與找到陷阱：往外擴散的光圈
    const [color, reach] = ({ freeze: ['#9fe2ff', 0.9], light: ['#ffe9a0', 6], detect: ['#a9b8ff', 9], inspect: ['#a9e4ff', 0.8], teleport: ['#cf9bff', 0.9], reveal: ['#ff8a5c', 0.6], warcry: ['#ff9a3c', 2.2], empower: ['#ffe45c', 1.4], stealth: ['#b08cff', 0.9], heal: ['#8ff0a4', 0.9], trap: ['#e2b274', 0.6], disarm: ['#ffe45c', 0.8], sprung: ['#ff5a3c', 0.8], chest: ['#ffe45c', 0.9], gear: ['#ffe45c', 0.9], drinkHealth: ['#ff7a8a', 0.9], drinkMana: ['#7ab4ff', 0.9] } as const)[kind];
    ctx.strokeStyle = color;
    ctx.globalAlpha = 1 - progress;
    for (const [cx, cy] of kind === 'teleport' ? [from, to] : [to]) {
      ctx.lineWidth = tile * 0.1;
      ctx.beginPath();
      ctx.ellipse((cx + 0.5) * tile, (cy + ground) * tile, tile * reach * easeOut(progress), tile * reach * 0.5 * easeOut(progress), 0, 0, TURN);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** 頭上的短字，例如「蓄力！」 */
export function drawCaption(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, tile: number, age: number): void {
  const size = tile * 0.3 * Math.min(1, 0.5 + age * 0.1);
  ctx.save();
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = tile * 0.06;
  ctx.strokeStyle = '#451a03';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = '#ffb347';
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** 露出破綻時繞著頭轉的星星 */
export function drawStars(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number, age: number): void {
  ctx.save();
  ctx.fillStyle = '#fde047';
  ctx.strokeStyle = '#a16207';
  ctx.lineWidth = tile * 0.015;
  for (let i = 0; i < 3; i++) {
    const turn = age * 0.35 + (i / 3) * TURN;
    const [cx, cy] = [x + Math.cos(turn) * tile * 0.3, y + Math.sin(turn) * tile * 0.09];
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const r = tile * (k % 2 ? 0.035 : 0.08);
      ctx.lineTo(cx + Math.sin((k / 10) * TURN) * r, cy - Math.cos((k / 10) * TURN) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** 拉近時四周略暗，把視線集中到交手的地方 */
export function drawVignette(ctx: CanvasRenderingContext2D, closeness: number): void {
  if (closeness <= 0) return;
  const { width, height } = ctx.canvas;
  const shade = ctx.createRadialGradient(width / 2, height / 2, height * 0.42, width / 2, height / 2, width * 0.62);
  shade.addColorStop(0, 'rgba(10, 6, 20, 0)');
  shade.addColorStop(1, `rgba(10, 6, 20, ${0.6 * closeness})`);
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
}
