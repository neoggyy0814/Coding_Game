/**
 * 世界地圖的風景：以深度換算畫面高度與大小，畫出往遠方延伸的道路。
 */
import { GROUND_RESOLUTION, GROUND_WIDTH, Ground, PIXELS_PER_ROW } from './ground.ts';
import { LANDMARK, roadPoint, type MapNode, type WorldRoute } from './route.ts';

export const VIEW = { width: 1400, height: 570 };
/** 地平線的深度；深度以關卡為單位，勇者所在為 0 */
const HORIZON = 2.6;
const HORIZON_Y = 0.26;
const SLOPE = 0.0843;

export const yAt = (depth: number) => VIEW.height * (HORIZON_Y + SLOPE * (HORIZON - depth) ** 2);
export const scaleAt = (depth: number) => 1 / (1 + 0.25 * depth);
/** 地標縮小得更快，遠看完整、走近變大 */
const landmarkScale = (scale: number) => scale ** 2.2;
/** 景物走近時最寬是畫面寬的幾成；沒列的用 default。快到時放大得越來越慢，不會突然停住（使用者 2026-12-26） */
const WIDEST: Record<string, number> = { default: 0.3, spring: 0.225, castle: 0.3 };
const EASE = 0.75;
export function widthAt(kind: string, width: number, scale: number, landmark = false): number {
  const widest = VIEW.width * (WIDEST[kind] ?? WIDEST.default!);
  const wide = width * (landmark ? landmarkScale(scale) : scale);
  const room = widest * (1 - EASE);
  const over = wide - widest * EASE;
  return over <= 0 ? wide : widest * EASE + room * (1 - Math.exp(-over / room));
}
const depthAt = (y: number) => HORIZON - Math.sqrt(Math.max(0, (y / VIEW.height - HORIZON_Y) / SLOPE));

/** 直立景物的圖檔，底部留有固定的空白 */
const IMAGE_BOTTOM = 24;

interface Prop { kind: string; x: number; row: number; width: number; landmark?: MapNode }

/** 固定的亂數，每次開啟的結果都相同 */
function randomFrom(seed: number): () => number {
  let value = seed;
  return () => (value = (value * 1664525 + 1013904223) % 4294967296) / 4294967296;
}

/** 以固定的亂數擺放景物，每次開啟都相同，並避開道路與關卡 */
function placeProps(route: WorldRoute): Prop[] {
  const random = randomFrom(11);
  const props: Prop[] = [
    ...route.nodes.flatMap((n) => (n.landmark ? [{ ...LANDMARK, ...n.landmark, x: n.x + n.landmark.x, row: n.row + (n.landmark.row ?? LANDMARK.row), landmark: n }] : [])),
    { kind: 'pine', x: -610, row: 0.12, width: 300 }, { kind: 'tree', x: -810, row: 0.95, width: 380 },
    { kind: 'pine', x: 640, row: 0.2, width: 290 }, { kind: 'tree_b', x: 760, row: 1.05, width: 380 },
    { kind: 'blossom', x: -600, row: -0.38, width: 230 }, { kind: 'blossom', x: 600, row: -0.4, width: 240 },
  ];
  const [road, beside] = [route.nodes.filter((n) => !n.ahead), route.nodes.filter((n) => n.ahead)];
  const roads = route.roads.flatMap((road) => { const count = 20 * (road.to.row - road.from.row); return Array.from({ length: count + 1 }, (_, i) => roadPoint(road, i / count)); });
  /** 景物延伸到最後一關之後，才看不到盡頭；數量依地圖長度增加 */
  const depth = route.lastRow + 5.75;
  const nearRoad = (x: number, row: number) => Math.min(...roads.map((p) => Math.hypot(p.x - x, (p.row - row) * 300)));
  const scatter = (kind: string, density: number, width: number, roadGap: number, min: number, max: number) => {
    const count = Math.round((density * depth) / 7);
    for (let tries = 0, placed = 0; placed < count && tries < count * 200; tries++) {
      const x = (random() - 0.5) * 2 * max;
      const row = -0.75 + random() * depth;
      if (Math.abs(x) < min || nearRoad(x, row) < roadGap) continue;
      if (road.some((n) => x > n.x - 300 && x < n.x + 420 && Math.abs(row - n.row) < 0.3)) continue;
      if (props.some((p) => Math.hypot(p.x - x, (p.row - row) * 300) < (p.width + width) * 0.36)) continue;
      props.push({ kind, x, row, width: width * (0.85 + random() * 0.3) });
      placed++;
    }
  };
  scatter('tree', 8, 390, 380, 650, 1250);
  scatter('tree_b', 7, 390, 380, 650, 1250);
  scatter('pine', 22, 290, 340, 600, 1250);
  scatter('bush', 18, 170, 190, 0, 1100);
  scatter('rock', 14, 125, 170, 0, 1000);
  scatter('blossom', 9, 180, 200, 300, 1100);
  scatter('pink', 26, 110, 130, 0, 1000);
  scatter('daisy', 30, 105, 130, 0, 1000);
  // 草地上的關卡：最後才清掉擋住橢圓與名牌的，其他景物的位置不變
  const covers = (p: Prop) => !p.landmark && beside.some((n) => Math.abs(p.x - n.x) < 140 + p.width / 2 && p.row > n.row - 0.75 && p.row < n.row + 0.12);
  return props.filter((p) => !covers(p)).sort((a, b) => b.row - a.row);
}

export class Scenery {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly images: Record<string, ImageBitmap>;
  private readonly props: Prop[];
  private readonly ground: Ground;

  constructor(canvas: HTMLCanvasElement, images: Record<string, ImageBitmap>, route: WorldRoute) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.images = images;
    this.props = placeProps(route);
    this.ground = new Ground(images.grass!, images.road!, route);
  }

  private hidden: ReadonlySet<MapNode> = new Set();
  /** 還看不到的地方：路與後方的景物都不畫 */
  hide(nodes: ReadonlySet<MapNode>): void {
    if (nodes.size === this.hidden.size && [...nodes].every((n) => this.hidden.has(n))) return;
    this.hidden = nodes;
    this.ground.hide(nodes);
  }

  /** 讓位的景物還看得到多少（0～1） */
  private yielding = 1;

  /** camera 為鏡頭左右位置，row 為看到第幾段路；yielding 為讓位的景物還看得到多少 */
  draw(camera: number, row: number, yielding = 1): void {
    this.yielding = yielding;
    const { ctx } = this;
    const ratio = ctx.canvas.width / VIEW.width;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.drawImage(this.images.sky!, 120 + camera * 0.25, 0, 2832, 384, 0, 0, VIEW.width, 190);
    const far = (p: Prop) => p.row - row >= HORIZON;
    for (const p of this.props) if (far(p)) this.drawProp(p, camera, row);
    this.drawGround(camera, row, ratio);
    for (const p of this.props) if (!far(p)) this.drawProp(p, camera, row);
  }

  private drawProp(p: Prop, camera: number, row: number): void {
    if (p.landmark && this.hidden.has(p.landmark)) return;
    const shown = p.landmark?.landmark?.yields === undefined ? 1 : this.yielding;
    if (shown <= 0) return;
    const { ctx } = this;
    const depth = p.row - row;
    if (depth < -1.6 || depth > 4.6) return;
    const image = this.images[p.kind]!;
    const scale = scaleAt(depth);
    const width = widthAt(p.kind, p.width, scale, p.landmark !== undefined);
    const height = (width * image.height) / image.width;
    const x = VIEW.width / 2 + (p.x - camera) * scale;
    if (x + width / 2 < 0 || x - width / 2 > VIEW.width || yAt(depth) - height > VIEW.height) return;
    ctx.globalAlpha = Math.min(1, (4.6 - depth) / 0.8) * shown;
    if (depth < HORIZON) {
      ctx.fillStyle = 'rgba(30, 70, 15, .28)';
      ctx.beginPath();
      ctx.ellipse(x + width * 0.05, yAt(depth) - 2, width * 0.46, width * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.drawImage(image, x - width / 2, yAt(depth) - height * (1 - IMAGE_BOTTOM / image.height), width, height);
    ctx.globalAlpha = 1;
  }

  /** 逐列縮放地面圖；ratio 為畫布像素與版面單位的比例 */
  private drawGround(camera: number, row: number, ratio: number): void {
    const { ctx } = this;
    const top = Math.floor(yAt(HORIZON) * ratio);
    for (let line = top; line < VIEW.height * ratio; line++) {
      const depth = depthAt((line + 0.5) / ratio);
      const scale = scaleAt(depth);
      const index = Math.floor(row + depth);
      const strip = this.ground.strip(index);
      const sourceY = (index + 1 - row - depth) * PIXELS_PER_ROW;
      // 遠方一列涵蓋多列地面；不超出這一段圖
      const sourceHeight = Math.min(PIXELS_PER_ROW - sourceY, Math.max(1, (depth - depthAt((line + 1.5) / ratio)) * PIXELS_PER_ROW));
      const width = GROUND_WIDTH * scale;
      const left = VIEW.width / 2 - (GROUND_WIDTH / 2 + camera) * scale;
      for (const x of [left - width, left, left + width]) {
        if (x < VIEW.width && x + width > 0) ctx.drawImage(strip, 0, sourceY * GROUND_RESOLUTION, strip.width, sourceHeight * GROUND_RESOLUTION, x, line / ratio, width, 1 / ratio + 0.5);
      }
    }
    const horizon = top / ratio;
    const haze = ctx.createLinearGradient(0, horizon, 0, horizon + 90);
    haze.addColorStop(0, 'rgba(190, 232, 200, .6)');
    haze.addColorStop(1, 'rgba(190, 232, 200, 0)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, horizon, VIEW.width, 90);
  }
}
