/**
 * 世界地圖的地面：在草地上依道路資料貼出石板路，新增關卡時不必重做圖片。
 * 地面切成一段一段，看到時才畫。
 */
import { roadPoint, type MapNode, type Road, type WorldRoute } from './route.ts';

/** 地面的寬度與每段路的長度，單位與關卡資料的 x 相同 */
export const GROUND_WIDTH = 2400;
export const PIXELS_PER_ROW = 300;
/** 每單位畫幾個像素；草地圖與石板圖都已縮成這個比例 */
export const GROUND_RESOLUTION = 1.5;
const ROW = PIXELS_PER_ROW * GROUND_RESOLUTION;
/** 保留幾段畫好的地面；畫面上同時看得到約五段 */
const KEEP = 9;
/** 貼石板時，每一點往前後各看幾倍的間距 */
const BAND = 4;

export class Ground {
  private readonly grass: ImageBitmap;
  private readonly route: WorldRoute;
  private readonly tile: ImageData;
  /** 彎曲方式相同的道路共用一張圖 */
  private readonly roads = new Map<string, HTMLCanvasElement>();
  private readonly strips = new Map<number, HTMLCanvasElement>();
  private hidden: ReadonlySet<MapNode> = new Set();

  constructor(grass: ImageBitmap, stones: ImageBitmap, route: WorldRoute) {
    this.grass = grass;
    this.route = route;
    const ctx = newCanvas(stones.width, stones.height).getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(stones, 0, 0);
    this.tile = ctx.getImageData(0, 0, stones.width, stones.height);
    for (const road of route.roads) this.roadImage(road); // 先畫好，走動時才不會停頓
  }

  /** 通往這些地方的路先不畫 */
  hide(nodes: ReadonlySet<MapNode>): void {
    this.hidden = nodes;
    this.strips.clear();
  }

  /** 第 index 段地面，涵蓋第 index～index+1 段路，圖的上緣較遠 */
  strip(index: number): HTMLCanvasElement {
    let strip = this.strips.get(index);
    if (strip) this.strips.delete(index); // 重新放到最後，表示最近用過
    else {
      strip = this.paint(index);
      if (this.strips.size >= KEEP) this.strips.delete(this.strips.keys().next().value!);
    }
    this.strips.set(index, strip);
    return strip;
  }

  private paint(index: number): HTMLCanvasElement {
    const canvas = newCanvas(GROUND_WIDTH * GROUND_RESOLUTION, ROW);
    const ctx = canvas.getContext('2d', { alpha: false })!;
    const { grass, tile } = this;
    const pieces = grass.height / ROW;
    const piece = pieces - 1 - (((index % pieces) + pieces) % pieces); // 草地圖四邊可接續
    for (let x = 0; x < canvas.width; x += grass.width) ctx.drawImage(grass, x, -piece * ROW);
    const margin = tile.width / 2;
    for (const road of this.route.roads) {
      if (this.hidden.has(road.to) || this.hidden.has(road.from)) continue;
      if (road.from.row > index + 1.5 || road.to.row < index - 0.5) continue;
      const left = (GROUND_WIDTH / 2 + Math.min(road.from.x, road.to.x)) * GROUND_RESOLUTION - margin;
      ctx.drawImage(this.roadImage(road), Math.round(left), (index + 1 - road.to.row) * ROW - margin);
    }
    return canvas;
  }

  private roadImage(road: Road): HTMLCanvasElement {
    const key = `${road.to.x - road.from.x},${road.to.row - road.from.row}`;
    let image = this.roads.get(key);
    if (!image) this.roads.set(key, image = bendTile(this.tile, road));
    return image;
  }
}

function newCanvas(width: number, height: number): HTMLCanvasElement {
  return Object.assign(document.createElement('canvas'), { width, height });
}

/**
 * 沿道路曲線貼上石板圖。每個像素找最近的道路位置：
 * 離路中央的距離決定取圖的左右，已走的長度決定取圖的上下。
 */
function bendTile(tile: ImageData, road: Road): HTMLCanvasElement {
  const margin = tile.width / 2;
  const start = Math.min(road.from.x, road.to.x);
  const width = Math.abs(road.to.x - road.from.x) * GROUND_RESOLUTION + tile.width;
  const height = (road.to.row - road.from.row) * ROW + tile.width;
  const canvas = newCanvas(Math.ceil(width), Math.ceil(height));
  const ctx = canvas.getContext('2d')!;
  const output = ctx.createImageData(canvas.width, canvas.height);
  const source = new Uint32Array(tile.data.buffer);
  const target = new Uint32Array(output.data.buffer);
  const nearest = new Float32Array(target.length).fill(margin * margin);

  const at = (t: number) => {
    const p = roadPoint(road, t);
    return { x: (p.x - start) * GROUND_RESOLUTION + margin, y: (road.to.row - p.row) * ROW + margin };
  };
  const steps = Math.ceil(Math.hypot(width, height) / 3);
  let length = 0;
  for (let i = 0; i < steps; i++) {
    const [p, next] = [at(i / steps), at((i + 1) / steps)];
    const step = Math.hypot(next.x - p.x, next.y - p.y);
    const [forwardX, forwardY] = [(next.x - p.x) / step, (next.y - p.y) / step];
    // 離這一點最近的像素都在道路的垂直方向附近，只看這一條；兩端的外側沒有別的點，要看整塊
    const band = i === 0 || i === steps - 1 ? Infinity : step * BAND;
    for (let y = Math.max(0, Math.ceil(p.y - margin)); y < Math.min(canvas.height, p.y + margin); y++) {
      const [near, far] = [(-band - (y - p.y) * forwardY) / forwardX, (band - (y - p.y) * forwardY) / forwardX].sort((a, b) => a - b) as [number, number];
      const flat = Math.abs(forwardX) < 1e-6 || band === Infinity;
      if (flat && Math.abs((y - p.y) * forwardY) > band) continue;
      const left = Math.max(0, Math.ceil(flat ? p.x - margin : Math.max(p.x - margin, p.x + near)));
      const right = Math.min(canvas.width, flat ? p.x + margin : Math.min(p.x + margin, p.x + far + 1));
      for (let x = left; x < right; x++) {
        const [dx, dy] = [x - p.x, y - p.y];
        const distance = dx * dx + dy * dy;
        const pixel = y * canvas.width + x;
        if (distance >= nearest[pixel]!) continue;
        nearest[pixel] = distance;
        const across = Math.floor(dy * forwardX - dx * forwardY + margin);
        const along = Math.floor(length + dx * forwardX + dy * forwardY) % tile.height;
        if (across >= 0 && across < tile.width) target[pixel] = source[(tile.height - 1 - (along + tile.height) % tile.height) * tile.width + across]!;
      }
    }
    length += step;
  }
  ctx.putImageData(output, 0, 0);
  return canvas;
}
