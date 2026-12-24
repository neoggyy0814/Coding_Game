/** 世界地圖（主畫面）：上下拖曳看地圖，點關卡走過去，選好後更換裝備或出發。 */
import type { Direction, LevelData } from '../engine/world.ts';
import { roadPoint, type MapNode, type WorldRoute } from '../map/route.ts';
import { Scenery, VIEW, scaleAt, yAt } from '../map/scenery.ts';
import type { Equipped, Sprite } from '../render/sprite.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** 走一段路的時間與腳步輪數 */
const WALK_MS = 1900;
const CYCLES_PER_ROAD = 5;
/** 勇者畫布的大小，以及腳底在畫布中的位置 */
const HERO = { size: 300, x: 150, y: 260, tile: 122 };
/** 站著時讓到節點左下方，不遮住節點 */
const ASIDE = { x: 158, y: 26 };
/** 鏡頭跟隨勇者左右位移的比例；較小時，岔路兩邊都看得到 */
const CAMERA_FOLLOW = 0.2;
/** 節點圖在勇者所在處的大小 */
const NODE = { width: 258, height: 258 * (240 / 560) };
/** 看得到的深度範圍 */
const NEAR = -0.6;
const FAR = 2.5;

// ── 捲動；數值皆為暫定 ──
/** 拖曳多少像素為一段路，約等於畫面下半部一段路的高度 */
const DRAG_PER_ROW = 230;
const WHEEL_PER_ROW = 450;
const KEY_ROWS = 0.5;
/** 移動超過幾像素才算拖曳，否則視為點選 */
const DRAG_THRESHOLD = 6;
/** 鏡頭回到勇者身邊時，每秒剩下的距離比例 */
const RETURN_RATE = 0.002;

export interface MapEvents {
  /** 走到有內容的關卡 */
  arrive(level: LevelData): void;
  step(): void;
}

interface Walk { path: MapNode[]; rows: number; start: number }

export class MapScreen {
  private readonly route: WorldRoute;
  private readonly scenery: Scenery;
  private readonly sprite: Sprite;
  private readonly levels: LevelData[];
  private readonly events: MapEvents;
  private readonly hero = $<HTMLCanvasElement>('map-hero');
  private readonly buttons = new Map<MapNode, HTMLButtonElement>();
  /** 已通關的關卡代號；跟著關卡本身，插入新關卡後不受影響 */
  private readonly cleared = new Set<string>();
  /** 走到每個節點之前所在的節點，供「往回走」使用 */
  private readonly cameFrom = new Map<MapNode, MapNode>();
  private at: MapNode;
  private place: { x: number; row: number };
  /** 目前看到第幾段路；拖曳時與勇者的位置不同 */
  private view: number;
  private returning = false;
  private walk: Walk | null = null;
  private strides = 0;
  private dirty = true;
  private previousTime = 0;
  /** 勇者穿戴的劍、盾 */
  equipped: Equipped = {};

  constructor(route: WorldRoute, images: Record<string, ImageBitmap>, sprite: Sprite, levels: LevelData[], events: MapEvents) {
    this.route = route;
    this.scenery = new Scenery($<HTMLCanvasElement>('map-canvas'), images, route);
    this.sprite = sprite;
    this.levels = levels;
    this.events = events;
    this.at = route.nodes[0]!;
    this.place = { x: this.at.x, row: this.at.row };
    this.view = this.at.row;
    // 遠的先放，近的節點才會蓋在上面
    for (const node of route.nodes.toReversed()) {
      const button = document.createElement('button');
      button.className = 'map-node';
      button.innerHTML = '<span class="disc"></span><span class="name title"></span>';
      button.querySelector('.name')!.textContent = this.label(node);
      button.onclick = () => this.goTo(node);
      this.buttons.set(node, button);
    }
    $('map-nodes').append(...this.buttons.values());
    $('map-return').onclick = () => this.goTo(this.previous!);
    $('map-recenter').onclick = () => { this.returning = true; };
    this.enableScrolling($('map-clip'));
    this.refresh();
  }

  private label(node: MapNode): string { return `${String(node.order).padStart(2, '0')} ${node.name}`; }

  private get previous(): MapNode | undefined { return this.cameFrom.get(this.at) ?? this.route.previous(this.at); }

  // ── 捲動：只移動視線，勇者留在原地 ──

  private enableScrolling(area: HTMLElement): void {
    let drag: { id: number; startY: number; lastY: number; moved: boolean } | null = null;
    area.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && !(e.target as Element).closest('.blue')) drag = { id: e.pointerId, startY: e.clientY, lastY: e.clientY, moved: false };
    });
    area.addEventListener('pointermove', (e) => {
      if (drag?.id !== e.pointerId) return;
      if (!drag.moved) {
        if (Math.abs(e.clientY - drag.startY) < DRAG_THRESHOLD) return;
        drag.moved = true;
        area.setPointerCapture(e.pointerId); // 拖出地圖範圍仍能繼續
      }
      // 往下拖時地圖跟著往下，看到更遠的路
      const scale = area.getBoundingClientRect().height / VIEW.height;
      this.scroll((e.clientY - drag.lastY) / scale / DRAG_PER_ROW);
      drag.lastY = e.clientY;
    });
    let suppressClick = false;
    const end = (e: PointerEvent) => {
      if (drag?.id !== e.pointerId) return;
      suppressClick = drag.moved;
      drag = null;
      setTimeout(() => { suppressClick = false; }); // 點選事件緊接在放開之後
    };
    area.addEventListener('pointerup', end);
    area.addEventListener('pointercancel', end);
    // 從節點上開始拖曳，放開時不算點選
    area.addEventListener('click', (e) => { if (suppressClick) { e.stopPropagation(); e.preventDefault(); } }, true);
    area.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.scroll(-e.deltaY / WHEEL_PER_ROW);
    }, { passive: false });
    area.addEventListener('keydown', (e) => {
      const rows = { ArrowUp: KEY_ROWS, ArrowDown: -KEY_ROWS }[e.key];
      if (rows === undefined) return;
      e.preventDefault();
      this.scroll(rows);
    });
  }

  private scroll(rows: number): void {
    if (this.walk) return;
    this.view = Math.min(this.route.lastRow, Math.max(0, this.view + rows));
    this.returning = false;
    this.dirty = true;
    $('map-hint').hidden = true;
  }

  setCleared(levelIds: Iterable<string>): void {
    this.cleared.clear();
    for (const id of levelIds) this.cleared.add(id);
    this.refresh();
  }

  /** 沿道路走到指定節點；走動時不接受其他點選 */
  private goTo(node: MapNode): void {
    if (this.walk) return;
    this.returning = true;
    if (node === this.at) return;
    const path = this.route.find(this.at, node);
    path.slice(1).forEach((n, i) => { if (n.row > path[i]!.row) this.cameFrom.set(n, path[i]!); });
    const rows = path.slice(1).reduce((sum, n, i) => sum + Math.abs(n.row - path[i]!.row), 0);
    this.walk = { path, rows, start: performance.now() };
    this.strides = 0;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.arrive();
    else this.refresh();
  }

  /** 從關卡回來時，站在剛才的關卡旁；測試場不在地圖上，留在原位 */
  returnFrom(levelId: string): void { this.standAt(this.route.ofLevel(levelId) ?? this.at); }

  private arrive(): void {
    this.standAt(this.walk!.path.at(-1)!);
  }

  private standAt(node: MapNode): void {
    this.at = node;
    this.walk = null;
    this.place = { x: node.x, row: node.row };
    this.view = node.row;
    this.returning = false;
    this.dirty = true;
    this.refresh();
    const level = this.levels.find((l) => l.id === node.levelId);
    if (level) this.events.arrive(level);
  }

  /** 更新下方說明與按鈕 */
  private refresh(): void {
    const node = this.walk?.path.at(-1) ?? this.at;
    const level = this.levels.find((l) => l.id === node.levelId);
    $('map-name').textContent = this.label(node);
    $('map-objective').textContent = level ? `目標：${level.objective}` : '這一關還沒有製作，先看看其他關卡。';
    $('map-depart').hidden = !level;
    $('map-missing').hidden = Boolean(level);
    $<HTMLButtonElement>('map-depart').disabled = $<HTMLButtonElement>('map-equip').disabled = Boolean(this.walk) || !level;
    $('map-return').hidden = Boolean(this.walk) || !this.previous;
    for (const [n, button] of this.buttons) {
      const done = this.cleared.has(n.levelId ?? '');
      button.classList.toggle('done', done);
      button.setAttribute('aria-pressed', String(n === node));
      button.setAttribute('aria-label', `${this.label(n)}，${done ? '已通關' : '未通關'}`);
    }
  }

  /** 每個畫面呼叫一次；風景只在移動或捲動時重畫 */
  render(now: number): void {
    const elapsed = Math.min(0.1, Math.max(0, (now - this.previousTime) / 1000));
    this.previousTime = now;
    const before = this.place.row;
    let facing: Direction = 'down';
    let aside = 1;
    let distance: number | null = null;
    if (this.walk) {
      const { path, rows, start } = this.walk;
      const t = Math.min(1, Math.max(0, (now - start) / (WALK_MS * rows)));
      if (t >= 1) this.arrive();
      else {
        distance = (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2) * rows; // 起步與停下時較慢
        facing = this.moveAlong(path, distance);
        aside = Math.max(0, 1 - 5 * distance, 1 - 5 * (rows - distance));
        this.dirty = true;
        const strides = Math.floor(distance * CYCLES_PER_ROAD * 2);
        if (strides > this.strides) { this.strides = strides; this.events.step(); }
      }
    }
    if (this.returning) {
      // 走動時鏡頭同時跟著勇者前進，原本捲開的距離則逐漸歸零
      const offset = (this.view - before) * RETURN_RATE ** elapsed;
      this.view = this.place.row + offset;
      if (Math.abs(offset) < 0.005 && !this.walk) { this.view = this.place.row; this.returning = false; }
      this.dirty = true;
    }
    if (this.dirty) {
      this.dirty = false;
      this.scenery.draw(this.camera, this.view);
      this.placeNodes();
      $('map-recenter').hidden = Boolean(this.walk) || Math.abs(this.view - this.place.row) < 0.2;
    }
    this.drawHero(now, facing, aside, distance);
  }

  /** 移到路線上離起點 distance 段的位置，傳回面向 */
  private moveAlong(path: MapNode[], distance: number): Direction {
    let left = distance;
    for (let i = 0; ; i++) {
      const [a, b] = [path[i]!, path[i + 1]!];
      const rows = Math.abs(b.row - a.row);
      if (left > rows && i < path.length - 2) { left -= rows; continue; }
      const t = Math.min(1, left / rows);
      const forward = b.row > a.row;
      this.place = forward ? roadPoint({ from: a, to: b }, t) : roadPoint({ from: b, to: a }, 1 - t);
      return forward ? 'up' : 'down';
    }
  }

  /** 鏡頭的左右位置：在勇者附近時跟著勇者，捲開後回到道路中央 */
  private get camera(): number { return this.place.x * CAMERA_FOLLOW * Math.max(0, 1 - Math.abs(this.view - this.place.row)); }

  private placeNodes(): void {
    for (const [node, button] of this.buttons) {
      const depth = node.row - this.view;
      button.hidden = depth <= NEAR || depth >= FAR;
      if (button.hidden) continue;
      const scale = scaleAt(depth);
      const width = NODE.width * scale;
      const height = NODE.height * scale;
      Object.assign(button.style, {
        left: `${VIEW.width / 2 + (node.x - this.camera) * scale - width / 2}px`, top: `${yAt(depth) - height / 2}px`,
        width: `${width}px`, height: `${height}px`, opacity: String(Math.min(1, (FAR - depth) * 4)),
      });
    }
  }

  private drawHero(now: number, facing: Direction, aside: number, distance: number | null): void {
    const depth = this.place.row - this.view;
    this.hero.hidden = depth <= NEAR || depth >= FAR;
    if (this.hero.hidden) return;
    const ctx = this.hero.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.hero.width, this.hero.height);
    ctx.scale(this.hero.width / HERO.size, this.hero.height / HERO.size);
    ctx.fillStyle = 'rgba(25, 55, 15, .42)';
    ctx.beginPath();
    ctx.ellipse(HERO.x, HERO.y, 58, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    const clip = this.sprite.clip(distance === null ? 'idle' : 'walk', facing);
    const frame = distance === null ? this.sprite.frameAt(clip, now / 1000, 0) : Math.floor(distance * CYCLES_PER_ROAD * clip.frames) % clip.frames;
    this.sprite.draw(ctx, clip, frame, HERO.x, HERO.y, HERO.tile, facing, this.equipped);
    const scale = scaleAt(depth);
    const x = VIEW.width / 2 + (this.place.x - this.camera - ASIDE.x * aside) * scale;
    this.hero.style.transform = `translate(${x - HERO.x}px, ${yAt(depth) + ASIDE.y * aside * scale - HERO.y}px) scale(${scale})`;
  }
}
