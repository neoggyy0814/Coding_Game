/** 戰鬥特效的畫法。全部以程式繪製，正式特效圖完成後可逐項替換。tile 為一個地圖格的像素數。 */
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
    ctx.translate(x + dx * tile * 0.38, y - tile * 0.45 + dy * tile * 0.3);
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

/** 往上飄的傷害數字與「擋下」「MISS」 */
export function drawPopup(ctx: CanvasRenderingContext2D, { text, strong, side, progress }: Popup, x: number, y: number, tile: number): void {
  const pop = progress < 0.2 ? 0.6 + 2.4 * progress : 1.08 - 0.08 * Math.min(1, (progress - 0.2) * 5);
  const damage = text.startsWith('-');
  ctx.save();
  ctx.translate(x + (damage ? side * tile * 0.2 * easeOut(progress) : 0), y - tile * 0.35 * easeOut(progress));
  ctx.scale(pop, pop);
  ctx.globalAlpha = Math.min(1, (1 - progress) * 3);
  ctx.font = `900 ${tile * (strong ? 0.42 : 0.3)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = tile * 0.07;
  ctx.strokeStyle = strong ? '#7c2d12' : '#fff';
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = strong ? '#fde047' : damage ? '#b91c1c' : '#1d4ed8';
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
