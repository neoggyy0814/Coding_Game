/** 角色圖片的讀取與繪製。圖檔、格數、步幅、定位點都來自說明檔，不寫死在遊戲邏輯。 */
import type { Direction } from '../engine/world.ts';

/** 會隨裝備改變外觀的部位；其他裝備不影響外觀 */
export type Slot = 'sword' | 'shield';

/** 裝備在某一格的位置。座標為單格像素；角度為順時針度數；behind 表示被身體遮住 */
export interface Mount { x: number; y: number; angle: number; behind: boolean }

/** 一件劍或盾的說明，圖檔以檔名表示 */
export interface EquipmentInfo {
  slot: Slot;
  name: string;
  images: { right: string; up?: string; down?: string };
  grip: { x: number; y: number };
}

/** 一件劍或盾的圖；grip 為握持點在圖中的像素位置，比例與單格圖相同 */
export interface Equipment {
  images: { right: ImageBitmap; up?: ImageBitmap; down?: ImageBitmap };
  grip: { x: number; y: number };
}

export async function loadImage(name: string, urls: Record<string, string>): Promise<ImageBitmap> {
  const url = urls[name];
  if (!url) throw new Error(`找不到圖片「${name}」`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`無法載入圖片「${name}」（HTTP ${response.status}）`);
  return createImageBitmap(await response.blob());
}

export async function loadEquipment(info: EquipmentInfo, urls: Record<string, string>): Promise<Equipment> {
  const images = await Promise.all(Object.entries(info.images).map(async ([side, name]) => [side, await loadImage(name, urls)]));
  return { images: Object.fromEntries(images), grip: info.grip };
}

export type Equipped = Partial<Record<Slot, Equipment>>;

export interface Clip {
  image: string;
  /** 水平排列的格數 */
  frames: number;
  /** 依時間播放的動作：每秒格數 */
  fps?: number;
  /** 依移動距離播放的動作：播完一輪前進幾個地圖格，腳步因此不受移動速度影響 */
  tilesPerCycle?: number;
  /** 單次播放的動作：幾刻播完，之後停在最後一格 */
  ticks?: number;
  /** 以定位點為準的縮放，用來校正不同圖集的身高；預設 1 */
  scale?: number;
  /** 每格的掛載點；沒有提供的部位在此動作不顯示 */
  mounts?: Partial<Record<Slot, Mount[]>>;
  /** 蓋在裝備上面的持物手，排列與 image 相同 */
  hand?: string;
}

export interface CharacterInfo {
  frameWidth: number;
  frameHeight: number;
  /** 骨盆投影到地面的位置，在單格中的比例 */
  anchor: { x: number; y: number };
  /** 單格畫面高度相當於幾個地圖格 */
  heightInTiles: number;
  /** 向左一律由向右鏡像；某方向缺少動作時改用該方向的 idle，再沒有就用向右的 idle */
  animations: { idle: { right: Clip; up?: Clip; down?: Clip } } & Record<string, Partial<Record<Exclude<Direction, 'left'>, Clip>>>;
}

export class Sprite {
  readonly info: CharacterInfo;
  private readonly images: Map<string, ImageBitmap>;

  private constructor(info: CharacterInfo, images: Map<string, ImageBitmap>) {
    this.info = info;
    this.images = images;
  }

  /** urls：檔名對應到實際網址 */
  static async load(info: CharacterInfo, urls: Record<string, string>): Promise<Sprite> {
    const images = new Map<string, ImageBitmap>();
    const clips = Object.values(info.animations).flatMap((directions) => Object.values(directions));
    const files = clips.flatMap((clip) => [clip.image, clip.hand].filter((name) => name !== undefined).map((name) => ({ name, clip })));
    await Promise.all(files.map(async ({ name, clip }) => {
      const image = await loadImage(name, urls);
      if (image.width !== clip.frames * info.frameWidth || image.height !== info.frameHeight) {
        throw new Error(`圖片「${name}」的尺寸與說明檔不符`);
      }
      images.set(name, image);
    }));
    for (const clip of clips) {
      for (const mounts of Object.values(clip.mounts ?? {})) {
        if (mounts.length !== clip.frames) throw new Error(`圖片「${clip.image}」的掛載點數量與格數不符`);
      }
    }
    return new Sprite(info, images);
  }

  clip(animation: string, facing: Direction): Clip {
    const side = facing === 'left' ? 'right' : facing;
    const { idle } = this.info.animations;
    return this.info.animations[animation]?.[side] ?? idle[side] ?? idle.right;
  }

  /** age 為動作已進行的刻數 */
  frameAt(clip: Clip, seconds: number, distance: number, age = 0): number {
    if (clip.ticks) return Math.min(clip.frames - 1, Math.floor((age / clip.ticks) * clip.frames));
    const cycles = clip.tilesPerCycle ? distance / clip.tilesPerCycle : (seconds * (clip.fps ?? 0)) / clip.frames;
    // 微小補正，避免 0.9999… 之類的小數誤差少算一格
    return Math.floor(cycles * clip.frames + 1e-6) % clip.frames;
  }

  /** (x, y) 為腳底定位點的畫布座標 */
  draw(ctx: CanvasRenderingContext2D, clip: Clip, frame: number, x: number, y: number, tile: number, facing: Direction, equipped: Equipped = {}): void {
    const { frameWidth: fw, frameHeight: fh, anchor, heightInTiles } = this.info;
    const scale = ((tile * heightInTiles) / fh) * (clip.scale ?? 1);
    const side = facing === 'left' ? 'right' : facing;
    const layer = (name: string) => ctx.drawImage(this.images.get(name)!, frame * fw, 0, fw, fh, 0, 0, fw, fh);
    const equipment = (behind: boolean) => {
      for (const slot of ['shield', 'sword'] as const) {
        const item = equipped[slot];
        const mount = clip.mounts?.[slot]?.[frame];
        if (!item || !mount || mount.behind !== behind) continue;
        ctx.save();
        ctx.translate(mount.x, mount.y);
        ctx.rotate((mount.angle * Math.PI) / 180);
        ctx.drawImage(item.images[side] ?? item.images.right, -item.grip.x, -item.grip.y);
        ctx.restore();
      }
    };
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(facing === 'left' ? -scale : scale, scale);
    ctx.translate(-fw * anchor.x, -fh * anchor.y);
    equipment(true);
    layer(clip.image);
    equipment(false);
    // 手指只需蓋住拿在身體前方的劍
    if (clip.hand && equipped.sword && clip.mounts?.sword?.[frame]?.behind === false) layer(clip.hand);
    ctx.restore();
  }
}
