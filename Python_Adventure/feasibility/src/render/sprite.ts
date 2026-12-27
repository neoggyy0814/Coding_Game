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
  /** 弓：不跟著握劍的角度，永遠直立 */
  upright?: boolean;
}

/** 一件劍或盾的圖；grip 為握持點在圖中的像素位置，比例與單格圖相同 */
export interface Equipment {
  /** 說明檔裡的代號；弓弦圖層依此選圖 */
  id?: string;
  slot: Slot;
  images: { right: ImageBitmap; up?: ImageBitmap; down?: ImageBitmap };
  grip: { x: number; y: number };
  upright?: boolean;
}

export async function loadImage(name: string, urls: Record<string, string>): Promise<ImageBitmap> {
  const url = urls[name];
  if (!url) throw new Error(`找不到圖片「${name}」`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`無法載入圖片「${name}」（HTTP ${response.status}）`);
  return createImageBitmap(await response.blob());
}

export async function loadEquipment(info: EquipmentInfo, urls: Record<string, string>, id?: string): Promise<Equipment> {
  const images = await Promise.all(Object.entries(info.images).map(async ([side, name]) => [side, await loadImage(name, urls)]));
  return { id, slot: info.slot, images: Object.fromEntries(images), grip: info.grip, upright: info.upright };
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
  /**
   * 依步幅播放的走路：播完一輪前進單格寬的幾倍，由畫面上的實際大小換算成地圖格，腳底才不會滑。
   */
  stride?: number;
  /** 單次播放的動作：幾刻播完，之後停在最後一格 */
  ticks?: number;
  /** 單次播放時依序顯示的格（從 0 起算），可重複以延長某一格；預設每格一次 */
  order?: number[];
  /** 單次播放完，從第幾步起循環，每步幾刻；蓄力到出招前一直動 */
  loopFrom?: number;
  loopTicks?: number;
  /** 重擊：第幾步（從 0 算）砸到地；傷害就在這一步 */
  hitStep?: number;
  /** 以定位點為準的縮放，用來校正不同圖集的身高；預設 1 */
  scale?: number;
  /** 每格的掛載點；沒有提供的部位在此動作不顯示，某一格填 null 就是那一格已經離手 */
  mounts?: Partial<Record<Slot, (Mount | null)[]>>;
  /** 蓋在裝備上面的持物手，排列與 image 相同 */
  hand?: string;
  /** 拉弓時蓋在最上面的弓弦、箭與手指，依弓的代號選圖，排列與 image 相同 */
  bow?: Record<string, string>;
  /** 施法：這一格起是往前揮出去，之前的格是舉起來；舉著等到技能生效才揮 */
  point?: number;
  /** 舉盾：這一格是抬高定住，之前的格是抬起來，之後的格是持盾微動；怎麼播見 battle.ts */
  raised?: number;
  /** 開箱與拾取：東西從第幾格起拿在手上、每格的中心位置（單格像素，向左時鏡像）、哪幾格畫在人物後面 */
  item?: number;
  itemAt?: { x: number; y: number }[];
  itemBehind?: boolean[];
  /** 射箭時，箭離開弓的位置（單格像素，向左時鏡像） */
  release?: { x: number; y: number };
  /** 會發光的眼睛與寶石：每格的中心（單格像素），以及每格的亮度；heat 為變紅的程度 0～1 */
  lights?: { eyes: { x: number; y: number }[][]; gem?: { x: number; y: number }[]; heat?: number[]; glow: number[] };
}

export interface CharacterInfo {
  frameWidth: number;
  frameHeight: number;
  /** 骨盆投影到地面的位置，在單格中的比例 */
  anchor: { x: number; y: number };
  /** 單格畫面高度相當於幾個地圖格 */
  heightInTiles: number;
  /** 體型是小型敵人的幾倍：名字、血條、陰影與標示依此加高加大，不影響圖的大小；預設 1 */
  bulk?: number;
  /** 血條與名字離腳底多高（地圖格）；頭上戴了東西時填高一點 */
  top?: number;
  /** 倒下時從頭上掉下來的東西，接著變成掉落的道具：倒下後第幾刻離開畫面裡的人物，那時在身後多遠、離地多高（地圖格） */
  sheds?: { tick: number; back: number; height: number };
  /** 蓄力到最滿時放大幾倍；高大的角色填小一點，頭才不會超出畫面 */
  charged?: number;
  /** 倒下後停在原地不消失，例如關掉的魔像 */
  stays?: boolean;
  /** 敵人每走一格彈跳一次的高度（地圖格）；走路圖已有起伏時不填 */
  hop?: number;
  /** 向右射箭時，箭離開弓的位置（單格像素） */
  release?: { x: number; y: number };
  /** 對話的頭像 */
  face?: string;
  /** 向左一律由向右鏡像；某方向缺少動作時改用該方向的 idle，再沒有就用向右的 idle */
  animations: { idle: { right: Clip; up?: Clip; down?: Clip } } & Record<string, Partial<Record<Exclude<Direction, 'left'>, Clip>>>;
}

/** 劍身發光的圖裡握把的位置 */
const SHINE_GRIP = { x: 192, y: 256 };
/** 舉起法杖共幾刻；揮出去之後每格幾刻 */
const RAISE_TICKS = 8;
const THROW_TICKS = 3;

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
    const files = clips.flatMap((clip) => [clip.image, clip.hand, ...Object.values(clip.bow ?? {})].filter((name) => name !== undefined).map((name) => ({ name, clip })));
    await Promise.all(files.map(async ({ name, clip }) => {
      const image = await loadImage(name, urls);
      if (image.width !== clip.frames * info.frameWidth || image.height !== info.frameHeight) {
        throw new Error(`圖片「${name}」的尺寸與說明檔不符`);
      }
      images.set(name, image);
    }));
    for (const clip of clips) {
      if (clip.order?.some((frame) => !(frame >= 0 && frame < clip.frames))) throw new Error(`圖片「${clip.image}」的播放順序超出格數`);
      for (const mounts of Object.values(clip.mounts ?? {})) {
        if (mounts.length !== clip.frames) throw new Error(`圖片「${clip.image}」的掛載點數量與格數不符`);
      }
    }
    return new Sprite(info, images);
  }

  /** 有沒有圖可以畫 */
  get ready(): boolean { return Boolean(this.info.animations.idle); }

  clip(animation: string, facing: Direction): Clip {
    const side = facing === 'left' ? 'right' : facing;
    const { idle } = this.info.animations;
    return this.info.animations[animation]?.[side] ?? idle[side] ?? idle.right;
  }

  /** 播完一輪走路前進幾個地圖格；size 為畫面上放大的倍數。不是走路時為 0 */
  cycleLength(clip: Clip, size = 1): number {
    if (!clip.stride) return clip.tilesPerCycle ?? 0;
    const { frameWidth, frameHeight, heightInTiles } = this.info;
    return clip.stride * (frameWidth / frameHeight) * heightInTiles * (clip.scale ?? 1) * size;
  }

  /** 施法的格：raised 為開始施法後幾刻，thrown 為技能發出後幾刻，還沒發出時不填 */
  castFrame({ frames, point = frames }: Clip, raised: number, thrown?: number): number {
    if (thrown !== undefined) return Math.min(frames - 1, point + Math.floor(thrown / THROW_TICKS));
    return Math.min(point - 1, Math.floor((raised / RAISE_TICKS) * point));
  }

  /** age 為動作已進行的刻數 */
  frameAt(clip: Clip, seconds: number, distance: number, age = 0, size = 1): number {
    if (clip.ticks) {
      if (clip.loopTicks && clip.loopFrom !== undefined && age >= clip.ticks) {
        const list = clip.order ?? [...Array(clip.frames).keys()];
        return list[clip.loopFrom + (Math.floor((age - clip.ticks) / clip.loopTicks) % (list.length - clip.loopFrom))]!;
      }
      const steps = clip.order?.length ?? clip.frames;
      const step = Math.min(steps - 1, Math.floor((age / clip.ticks) * steps));
      return clip.order?.[step] ?? step;
    }
    const length = this.cycleLength(clip, size);
    const cycles = length ? distance / length : (seconds * (clip.fps ?? 0)) / clip.frames;
    // 微小補正，避免 0.9999… 之類的小數誤差少算一格
    return Math.floor(cycles * clip.frames + 1e-6) % clip.frames;
  }

  /** 單格圖裡的位置，離腳底往右、往下幾個地圖格 */
  offsetOf(clip: Clip, point: { x: number; y: number }, facing: Direction): [number, number] {
    const { frameWidth, frameHeight, anchor, heightInTiles } = this.info;
    const scale = (heightInTiles / frameHeight) * (clip.scale ?? 1);
    return [(point.x - anchor.x * frameWidth) * scale * (facing === 'left' ? -1 : 1), (point.y - anchor.y * frameHeight) * scale];
  }

  /** (x, y) 為腳底定位點的畫布座標 */
  draw(ctx: CanvasRenderingContext2D, clip: Clip, frame: number, x: number, y: number, tile: number, facing: Direction, equipped: Equipped = {}, shine: { image: ImageBitmap; alpha: number } | null = null): void {
    const { frameWidth: fw, frameHeight: fh, anchor, heightInTiles } = this.info;
    const scale = ((tile * heightInTiles) / fh) * (clip.scale ?? 1);
    const side = facing === 'left' ? 'right' : facing;
    const layer = (name: string) => ctx.drawImage(this.images.get(name)!, frame * fw, 0, fw, fh, 0, 0, fw, fh);
    const equipment = (behind: boolean) => {
      for (const slot of ['shield', 'sword'] as const) {
        const item = equipped[slot];
        const mount = clip.mounts?.[slot]?.[frame];
        // 副手拿匕首：一律畫在身體後面，由身體圖的手蓋住握柄；角度跟著主手，正面與背面左右相反
        const second = slot === 'shield' && item?.slot === 'sword';
        if (!item || !mount || (second || mount.behind) !== behind) continue;
        const angle = second ? (clip.mounts?.sword?.[frame]?.angle ?? 0) * (side === 'right' ? 1 : -1) : mount.angle;
        ctx.save();
        ctx.translate(mount.x, mount.y);
        if (!item.upright) ctx.rotate((angle * Math.PI) / 180);
        else if (side === 'up') ctx.scale(-1, 1); // 弓弦朝外，才不會擋住身體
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
    const grip = clip.mounts?.sword?.[frame];
    if (shine && grip) { // 劍身發光的圖四周各多 64，角度與劍相同
      ctx.save();
      ctx.globalAlpha *= shine.alpha;
      ctx.translate(grip.x, grip.y);
      ctx.rotate((grip.angle * Math.PI) / 180);
      ctx.drawImage(shine.image, -SHINE_GRIP.x, -SHINE_GRIP.y);
      ctx.restore();
    }
    // 手指只需蓋住拿在身體前方的劍
    if (clip.hand && equipped.sword && clip.mounts?.sword?.[frame]?.behind === false) layer(clip.hand);
    const string = clip.bow?.[equipped.sword?.id ?? ''];
    if (string) layer(string);
    ctx.restore();
  }
}
