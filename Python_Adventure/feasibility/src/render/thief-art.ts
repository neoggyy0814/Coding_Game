/** 盜賊之路的畫面：石台上的方向與倒數、警報的泛紅、小魔像的眼睛。只供畫面使用。 */
/** 每一座石台的顏色與號碼，時間軸上的標記相同 */
export const PLATFORM_COLORS = ['#1f6fd1', '#1c8a45', '#c2571a'];
/** 泛紅的週期（秒）；不可快速閃爍 */
export const ALARM_SECONDS = 2;

/** 警報泛紅的濃淡：一個週期內慢慢變濃再退去；still 為固定淡紅 */
export const alarmLevel = (seconds: number, still = false): number => (still ? 0.3 : 0.12 + 0.38 * (0.5 - 0.5 * Math.cos((seconds / ALARM_SECONDS) * Math.PI * 2)));

/** 石台上的箭頭、號碼，以及停留時還剩幾個半回合 */
export function drawPlatform(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number, [dx, dy]: [number, number], dots: number, index: number): void {
  const color = PLATFORM_COLORS[index % PLATFORM_COLORS.length]!;
  ctx.save();
  ctx.translate(x, y);
  ctx.save();
  ctx.rotate(Math.atan2(dy, dx));
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  for (const [px, py] of [[0.42, 0], [0.22, -0.2], [0.22, -0.08], [-0.34, -0.08], [-0.34, 0.08], [0.22, 0.08], [0.22, 0.2]] as const) ctx.lineTo(px * tile, py * tile);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(-0.4 * tile, -0.36 * tile, 0.115 * tile, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `bold ${tile * 0.17}px "Microsoft JhengHei", "Noto Sans TC", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(index + 1), -0.4 * tile, -0.35 * tile);
  for (let i = 0; i < dots; i++) {
    ctx.fillStyle = '#ffd34d';
    ctx.strokeStyle = '#5a3d05';
    ctx.lineWidth = tile * 0.02;
    ctx.beginPath();
    ctx.arc((0.42 - i * 0.16) * tile, -0.36 * tile, tile * 0.055, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** 眼睛與寶石周圍的光；關掉以後不亮。heat 為變紅的程度，radius 為光的大小（地圖格） */
export function drawEyes(ctx: CanvasRenderingContext2D, eyes: number[][], glow: number, tile: number, heat = 0, radius = 0.16): void {
  if (glow <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const [x, y] of eyes as [number, number][]) {
    const reach = tile * radius;
    const light = ctx.createRadialGradient(x, y, 0, x, y, reach);
    light.addColorStop(0, `rgba(255, ${Math.round(226 - 170 * heat)}, ${Math.round(90 - 60 * heat)}, ${Math.min(1, 0.5 * glow)})`);
    light.addColorStop(1, `rgba(255, ${Math.round(200 - 160 * heat)}, ${Math.round(60 - 40 * heat)}, 0)`);
    ctx.fillStyle = light;
    ctx.fillRect(x - reach, y - reach, reach * 2, reach * 2);
  }
  ctx.restore();
}

/** 重擊砸地：從落點往兩旁揚起的塵土與飛起的碎石；(x, y) 為落點，progress 為 0～1 */
export function drawDust(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number, progress: number): void {
  const out = 1 - (1 - progress) ** 2;
  ctx.save();
  ctx.lineWidth = tile * 0.05 * (1 - progress);
  ctx.strokeStyle = `rgba(226, 214, 190, ${0.8 * (1 - progress)})`;
  ctx.beginPath();
  ctx.ellipse(x, y, tile * (0.3 + 1.1 * out), tile * (0.1 + 0.32 * out), 0, 0, Math.PI * 2);
  if (progress < 1) ctx.stroke();
  for (let i = 0; i < 14; i++) {
    const side = i % 2 ? 1 : -1;
    const spread = 0.25 + ((i * 37) % 100) / 100;
    const [px, py] = [x + side * spread * out * tile * 1.05, y - (((i * 53) % 100) / 100) * 0.35 * out * tile + ((i % 3) - 1) * tile * 0.06];
    const size = tile * (0.1 + 0.16 * out) * (0.7 + ((i * 29) % 60) / 100);
    ctx.fillStyle = `rgba(${i % 3 ? '214, 203, 182' : '176, 168, 156'}, ${0.55 * (1 - progress)})`;
    ctx.beginPath();
    ctx.arc(px, py, size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = `rgba(92, 104, 116, ${1 - progress ** 2})`;
  for (let i = 0; i < 7; i++) {
    const across = (i - 3) * 0.24 * out;
    const high = (0.5 + ((i * 41) % 50) / 100) * 4 * progress * (1 - progress);
    const size = tile * (0.05 + ((i * 17) % 5) / 100);
    ctx.fillRect(x + across * tile - size / 2, y - high * tile - size / 2, size, size);
  }
  ctx.restore();
}

/** 警報：畫面邊緣泛紅 */
export function drawAlarm(ctx: CanvasRenderingContext2D, seconds: number, still: boolean): void {
  const { width, height } = ctx.canvas;
  const edge = ctx.createRadialGradient(width / 2, height / 2, height * 0.42, width / 2, height / 2, width * 0.62);
  edge.addColorStop(0, 'rgba(220, 20, 20, 0)');
  edge.addColorStop(1, `rgba(220, 20, 20, ${alarmLevel(seconds, still)})`);
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, width, height);
}
