/** 圖集讀取與繪製。動作、格率、定位點都來自圖集說明檔，不寫死在遊戲邏輯。 */
export interface AtlasInfo {
  frameWidth: number;
  frameHeight: number;
  /** 腳底中心在單格中的比例位置 */
  anchor: { x: number; y: number };
  /** 單格畫面高度相當於幾個地圖格 */
  heightInTiles: number;
  /** 原圖面向；另一側以水平鏡像產生 */
  facing: 'right' | 'left';
  animations: Record<string, { row: number; frames: number; fps: number }>;
}

export class Sprite {
  readonly info: AtlasInfo;
  readonly image: ImageBitmap;

  private constructor(info: AtlasInfo, image: ImageBitmap) {
    this.info = info;
    this.image = image;
  }

  static async load(imageUrl: string, info: AtlasInfo): Promise<Sprite> {
    const response = await fetch(imageUrl);
    if (!response.ok) throw new Error(`無法載入圖集（HTTP ${response.status}）`);
    const image = await createImageBitmap(await response.blob());
    for (const [name, a] of Object.entries(info.animations)) {
      if (a.frames * info.frameWidth > image.width || (a.row + 1) * info.frameHeight > image.height) {
        throw new Error(`圖集尺寸不足以容納動作「${name}」`);
      }
    }
    return new Sprite(info, image);
  }

  frameAt(animation: string, seconds: number): number {
    const a = this.info.animations[animation] ?? this.info.animations.idle!;
    return Math.floor(seconds * a.fps) % a.frames;
  }

  /** (x, y) 為腳底中心的畫布座標 */
  draw(ctx: CanvasRenderingContext2D, animation: string, frame: number, x: number, y: number, tile: number, facing: 'right' | 'left'): void {
    const { frameWidth: fw, frameHeight: fh, anchor, heightInTiles } = this.info;
    const row = (this.info.animations[animation] ?? this.info.animations.idle!).row;
    const h = tile * heightInTiles;
    const w = (h * fw) / fh;
    ctx.save();
    ctx.translate(x, y);
    if (facing !== this.info.facing) ctx.scale(-1, 1);
    ctx.drawImage(this.image, frame * fw, row * fh, fw, fh, -w * anchor.x, -h * anchor.y, w, h);
    ctx.restore();
  }
}
