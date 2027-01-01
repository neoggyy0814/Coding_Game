/** 隱藏錢袋與隱藏寶箱的畫面：藏著時偶爾閃一下金光，找到時金光爆開並跳出大字。全部由程式畫，不另外載入圖。 */
import type { Cell } from '../engine/world.ts';

export type Secret = 'pouch' | 'chest';
/** 找到時的演出；start 為開始的時間（秒），依實際時間播放，不受播放速度影響 */
export interface Cheer { kind: Secret; cell: Cell; start: number }

/** 每隔幾秒閃一次、每次閃多久 */
const GLINT = { every: 3.2, length: 0.9 };
/** 大字停留幾秒、最後幾秒淡出 */
const CHEER = { length: 1.6, fade: 0.35 };
const FONT = '"Microsoft JhengHei", "Noto Sans TC", sans-serif';
const TEXT: Record<Secret, string> = { pouch: '找到隱藏錢袋！', chest: '找到隱藏寶箱！' };

/** 四個尖角的星光 */
function star(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, turn = 0): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const [angle, reach] = [(i * Math.PI) / 4, i % 2 ? size * 0.16 : size];
    ctx.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** 還沒找到：每隔幾秒閃一下；still 為系統要求減少動態，改成淡淡的一點星光 */
export function drawGlint(ctx: CanvasRenderingContext2D, tile: number, [x, y]: Cell, seconds: number, still: boolean): void {
  const age = (seconds + 1) % GLINT.every;
  if (!still && age > GLINT.length) return;
  const shine = still ? 0.45 : Math.sin((age / GLINT.length) * Math.PI);
  const [cx, cy] = [(x + 0.5) * tile, (y + 0.55) * tile];
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, tile * 0.5);
  glow.addColorStop(0, `rgba(255, 214, 90, ${0.55 * shine})`);
  glow.addColorStop(1, 'rgba(255, 190, 40, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - tile / 2, cy - tile / 2, tile, tile);
  ctx.fillStyle = `rgba(255, 247, 205, ${shine})`;
  star(ctx, cx, cy, tile * 0.36 * shine, still ? 0 : age * 0.5);
  star(ctx, cx + tile * 0.2, cy - tile * 0.2, tile * 0.15 * shine);
  ctx.restore();
}

export const isOver = ({ start }: Cheer, seconds: number): boolean => seconds < start || seconds - start > CHEER.length;

/** 找到的那一格爆開金光；在關卡座標裡畫 */
export function drawGoldBurst(ctx: CanvasRenderingContext2D, tile: number, { cell: [x, y], start }: Cheer, seconds: number, still: boolean): void {
  const t = Math.min(1, (seconds - start) / 1.1);
  if (t >= 1) return;
  const out = 1 - (1 - t) ** 3;
  const [cx, cy] = [(x + 0.5) * tile, (y + 0.5) * tile];
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const radius = tile * (0.5 + 0.9 * out);
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  glow.addColorStop(0, `rgba(255, 236, 150, ${0.9 * (1 - t)})`);
  glow.addColorStop(1, 'rgba(255, 180, 30, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  ctx.globalCompositeOperation = 'source-over';
  if (!still) for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2 + (i % 2) * 0.18;
    const reach = tile * (i % 2 ? 1.25 : 0.9) * out;
    ctx.fillStyle = i % 3 ? `rgba(255, 210, 70, ${1 - t})` : `rgba(255, 250, 220, ${1 - t})`;
    star(ctx, cx + Math.cos(angle) * reach, cy + Math.sin(angle) * reach + tile * 0.35 * t * t, tile * (i % 2 ? 0.1 : 0.15), angle);
  }
  ctx.restore();
}

/** 畫面上方的大字；不受鏡頭影響，黑暗的關卡也看得到 */
export function drawCheer(ctx: CanvasRenderingContext2D, { kind, start }: Cheer, seconds: number, still: boolean): void {
  const age = seconds - start;
  const { width, height } = ctx.canvas;
  const pop = still ? 1 : age < 0.18 ? 0.5 + (age / 0.18) * 0.68 : 1 + 0.18 * Math.max(0, 1 - (age - 0.18) / 0.14);
  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0, (CHEER.length - age) / CHEER.fade));
  ctx.translate(width / 2, height * 0.24);
  ctx.scale(pop, pop);
  ctx.font = `900 ${height * 0.115}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#5b2a08';
  ctx.lineWidth = height * 0.03;
  ctx.strokeText(TEXT[kind], 0, 0);
  const gold = ctx.createLinearGradient(0, -height * 0.06, 0, height * 0.06);
  gold.addColorStop(0, '#fffbe0');
  gold.addColorStop(0.5, '#ffdb55');
  gold.addColorStop(1, '#f59a16');
  ctx.fillStyle = gold;
  ctx.fillText(TEXT[kind], 0, 0);
  ctx.restore();
}
