/** 世界地圖（主畫面）：上下拖曳看地圖，點關卡就快速走過去並直接進入；「出發」進入目前所站的地方。 */
import type { Direction, LevelData } from '../engine/world.ts';
import { HUNT } from '../map/hunt.ts';
import { roadPoint, type MapNode, type WorldRoute } from '../map/route.ts';
import { Scenery, VIEW, scaleAt, widthAt, yAt } from '../map/scenery.ts';
import type { Equipped, Sprite } from '../render/sprite.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** 走一段路的時間、一次最長的時間，以及每秒的腳步輪數；數值暫定 */
const WALK_MS = 600;
const LONGEST_WALK_MS = 1500;
const CYCLES_PER_SECOND = 3.5;
/** 勇者畫布的大小，以及腳底在畫布中的位置 */
const HERO = { size: 300, x: 150, y: 260, tile: 122 };
/** 鏡頭跟隨勇者左右位移的比例；較小時，岔路兩邊都看得到 */
const CAMERA_FOLLOW = 0.2;
/** 節點圖在勇者所在處的大小 */
const NODE = { width: 258, height: 258 * (240 / 560) };
/** 國王的請託排成兩排，比路上的關卡小一點 */
const QUEST = { width: 200, height: 200 * (240 / 560), y: 0.5 };
/** 村莊用縮圖代替橢圓形；y 為圖上對準節點中心、也就是勇者腳底的高度比例 */
const VILLAGE = { width: 280, height: 280 * (613 / 1024), y: 0.844 };
/** 城堡畫在風景裡，按鈕只是可以點的範圍，和圖一樣大 */
const CASTLE = { width: 380, height: 380 * (1024 / 1216), y: 1 - 24 / 1024 };
/** 站在路邊等的人 */
const PERSON = { width: 158, height: 158, y: 0.93 };
/** 路口的衛兵；讓路時走到旁邊要多久 */
const GUARD = { width: 74, height: 74 * (480 / 300), y: 0.96, ms: 900 };
/** 魔法塔旁的地下室入口；y 為圖上對準節點中心的高度比例 */
const CELLAR = { width: 230, height: 230 * (472 / 1024), y: 0.62 };
/** 看得到的深度範圍 */
const NEAR = -0.6;
const FAR = 2.5;
/** 泉水和請託的關卡在幾段路之內交替 */
const SWAP_ROWS = 0.04;

// ── 捲動；數值皆為暫定 ──
/** 拖曳多少像素為一段路，約等於畫面下半部一段路的高度 */
const DRAG_PER_ROW = 230;
const WHEEL_PER_ROW = 450;
const KEY_ROWS = 0.5;
/** 移動超過幾像素才算拖曳，否則視為點選 */
const DRAG_THRESHOLD = 6;
/** 鏡頭回到勇者身邊時，每秒剩下的距離比例 */
const RETURN_RATE = 0.002;

/** 兩個相鄰的節點相隔幾段路；並排的算半段 */
const rowsBetween = (a: MapNode, b: MapNode): number => Math.abs(b.row - a.row) || 0.5;

/** 要打好幾次的關卡，其中的一次 */
export interface Stop {
  state: 'done' | 'now' | 'later';
  /** 給輔助工具讀的說明 */
  label: string;
  /** 點了做什麼；現在要打的不寫，和點關卡一樣 */
  open?: () => void;
}
/** 小橢圓的大小與間隔；太遠的不顯示 */
const STOP = { width: 44, height: 32, gap: 50, far: 0.75 };

export interface MapEvents {
  /** 這個地方分成幾次；不分的為空 */
  stops(node: MapNode): Stop[];
  /** 現在上場的職業不能走的關卡，要換人 */
  barred(levelId: string): string | null;
  /** 走到有內容的關卡 */
  arrive(level: LevelData): void;
  /** 「討伐哥布林」的狀態；還沒承接時為 null，地圖上不顯示。open 為還能不能進去 */
  done(event: string): boolean;
  /** 國王的請託過關了沒 */
  questDone(level: string): boolean;
  /** 有謝禮等著領的地方，旁邊顯示禮物 */
  gift(node: MapNode): boolean;
  hunt(): { open: boolean; level?: LevelData; /** 完成幾次 */ done: number; text: string } | null;
  /** 「盜賊之路」的狀態：能不能進去、接下來的關卡、說明 */
  road(): { open: boolean; level?: LevelData; done: boolean; text: string };
  /** 路上有人擋著：由他說話，不走過去；沒有人擋時回傳 false */
  stopped(node: MapNode): boolean;
  /** 進入目前所站的關卡或地點 */
  enter(): void;
  step(): void;
}

/** enter：走到後直接進入 */
interface Walk { path: MapNode[]; rows: number; start: number; enter: boolean }

export class MapScreen {
  private readonly route: WorldRoute;
  private readonly scenery: Scenery;
  /** 勇者；更換外觀時換掉 */
  sprite: Sprite;
  /** 上場的不是勇者時，說明可以從哪裡開始 */
  private away: string | null = null;
  set awayText(text: string | null) {
    this.away = text;
    this.refresh();
  }
  private readonly levels: LevelData[];
  private readonly events: MapEvents;
  private readonly hero = $<HTMLCanvasElement>('map-hero');
  private readonly buttons = new Map<MapNode, HTMLButtonElement>();
  private readonly stops = new Map<MapNode, HTMLButtonElement[]>();
  /** 已通關的關卡代號；跟著關卡本身，插入新關卡後不受影響 */
  private readonly cleared = new Set<string>();
  /** 走到每個節點之前所在的節點，供「往回走」使用 */
  private readonly cameFrom = new Map<MapNode, MapNode>();
  private at: MapNode;
  /** 點了還不能進去的地方：只顯示說明，不走過去 */
  private asked: MapNode | null = null;
  /** 勇者站的位置；back 為鏡頭留在後面幾段路，站在國王的請託旁時仍看得到城堡 */
  private place: { x: number; row: number; back?: number };
  /** 鏡頭跟著勇者時，看到第幾段路 */
  private get home(): number { return this.place.row - (this.place.back ?? 0); }
  /** 目前看到第幾段路；拖曳時與勇者的位置不同 */
  private view: number;
  private opening: HTMLElement | null = null;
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
      button.className = node.place ? `map-node ${node.place}` : 'map-node';
      button.classList.toggle('name-left', node.nameLeft === true);
      button.classList.toggle('name-below', node.nameBelow === true);
      button.classList.toggle('name-above', node.nameAbove === true);
      button.hidden = true; // 第一次畫的時候再決定，不先載入還沒走到的地方的圖
      button.innerHTML = '<span class="disc"></span><span class="name title"></span>';
      button.querySelector('.name')!.textContent = this.label(node);
      button.onclick = () => this.choose(node);
      this.buttons.set(node, button);
    }
    $('map-nodes').append(...this.buttons.values());
    $('map-return').onclick = () => this.goTo(this.previous!, false);
    $('map-depart').onclick = () => events.enter();
    $('map-hero-back').onclick = () => {
      this.goTo(this.route.node('village'), false); // 換人要到村莊
      $('map-depart').focus();
    };
    $('map-recenter').onclick = () => { this.returning = true; };
    this.enableScrolling($('map-clip'));
    this.refresh();
  }

  /** 還沒過第 1 關：黃色箭頭和女神的話指著那裡；null 為不顯示 */
  set guide(text: string | null) {
    this.opening?.remove();
    this.opening = null;
    if (!text) return;
    const box = this.opening = document.createElement('span');
    box.className = 'start-guide';
    box.innerHTML = '<span class="words"><b>女神</b><span></span></span><i></i>';
    box.querySelector('.words span')!.textContent = text;
    this.buttons.get(this.route.nodes[0]!)!.append(box);
  }

  private label(node: MapNode): string {
    return node.place || node.unnumbered ? node.name : `${node.line ? node.order + node.line : String(node.order).padStart(2, '0')} ${node.name}`;
  }

  /** 分成好幾次的地方，現在是哪一次 */
  private partOf({ place }: MapNode) { return place === 'hunt' ? this.events.hunt() : place === 'cellar' ? this.events.road() : null; }
  private levelAt(node: MapNode): LevelData | undefined {
    const part = this.partOf(node);
    return part ? part.level : this.levels.find((l) => l.id === node.levelId);
  }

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
    // 從節點上開始拖曳，放開時不算點選；走動時點一下直接到達，連點的第二下不算
    area.addEventListener('click', (e) => {
      if (!suppressClick && !this.walk) return;
      e.stopPropagation();
      e.preventDefault();
      if (this.walk && !suppressClick && e.detail < 2) this.arrive();
    }, true);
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

  /** 還沒出現在地圖上的地方 */
  private isHidden(node: MapNode): boolean {
    return (node.place === 'cellar' && !SHOW_THIEF_ROAD) || (node.place === 'hunt' && !this.events.hunt()) || (node.appears !== undefined && !this.events.done(node.appears));
  }

  private scroll(rows: number): void {
    if (this.walk) return;
    const last = Math.max(...this.route.nodes.filter((n) => !this.isHidden(n)).map((n) => n.row));
    this.view = Math.min(last, Math.max(0, this.view + rows));
    this.returning = false;
    this.dirty = true;
    $('map-hint').hidden = true;
  }

  setCleared(levelIds: Iterable<string>): void {
    this.cleared.clear();
    for (const id of levelIds) this.cleared.add(id);
    this.refresh();
  }

  /** 舊存檔可能跳過前面的關卡。已過的可重玩，新關依序補齊。 */
  firstMissing(node: MapNode): MapNode | undefined {
    if (!node.levelId || node.line || node.place || this.cleared.has(node.levelId)) return;
    let missing: MapNode | undefined;
    for (let prev = this.route.previous(node); prev?.levelId && !prev.line && !prev.place; prev = this.route.previous(prev)) {
      if (!this.cleared.has(prev.levelId)) missing = prev;
    }
    return missing;
  }

  private canEnter(node: MapNode): boolean {
    if (node.place === 'hunt') return this.events.hunt()?.open ?? false;
    if (node.place === 'cellar') return this.events.road().open;
    return (Boolean(node.place) || this.levels.some((l) => l.id === node.levelId)) && this.lockOf(node) === null;
  }

  /** 現在上場的人還不能進這一關的原因；可以進去，或地圖上沒有自己的位置時為 null */
  whyLocked(levelId: string): string | null {
    const node = this.route.ofLevel(levelId);
    return node ? this.lockOf(node) : null;
  }

  /** 還不能進去的原因；可以進去時為 null */
  private lockOf(node: MapNode): string | null {
    const { opensAfter, needs, needsText, levelId } = node;
    const missing = this.firstMissing(node);
    if (missing) return `過了${this.route.titleOf(missing)}才能進去。`;
    if (levelId && this.cleared.has(levelId) && !this.events.barred(levelId)) return null; // 走過的關卡隨時可以再去
    // 城堡看全隊：到城堡才能換人，不能因為換了人就進不去
    if (opensAfter && !this.cleared.has(opensAfter) && !(node.place === 'castle' && this.events.done(`won-${opensAfter}`))) {
      const before = this.route.ofLevel(opensAfter);
      return `過了${before ? this.route.titleOf(before) : '前一關'}才能進去。`;
    }
    const barred = levelId && this.events.barred(levelId);
    if (barred) return barred;
    return needs && !this.events.done(needs) ? needsText ?? '先到村莊找村長說話，才能進去。' : null;
  }

  /** 點選節點：能進去的走過去並進入，還不能進去的只顯示說明 */
  private choose(node: MapNode): void {
    if (this.walk || this.events.stopped(node)) return;
    if (node.place === 'guard') return;
    if (this.canEnter(node)) this.goTo(node, true);
    else this.ask(node);
  }

  /** 沿道路走到指定節點 */
  private goTo(node: MapNode, enter: boolean): void {
    if (this.walk) return;
    this.asked = null;
    this.returning = true;
    if (node === this.at) {
      if (enter) this.events.enter();
      else this.refresh(); // 已經在這裡：收起剛才那一關的說明
      return;
    }
    const path = this.route.find(this.at, node);
    path.slice(1).forEach((n, i) => { if (n.row > path[i]!.row) this.cameFrom.set(n, path[i]!); });
    const rows = path.slice(1).reduce((sum, n, i) => sum + rowsBetween(path[i]!, n), 0);
    this.walk = { path, rows, start: performance.now(), enter };
    this.strides = 0;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.arrive();
    else this.refresh();
  }

  /** 從關卡回來時，站在剛才的關卡旁；測試場不在地圖上，留在原位 */
  /** 站在路口的人讓到旁邊以後，走到 node 並進入 */
  async makeWay(node: MapNode): Promise<void> {
    this.refresh();
    const guard = this.route.nodes.find((n) => n.place === 'guard' && n.moved);
    if (guard && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.aside = { node: guard, start: performance.now() };
      await new Promise((done) => { setTimeout(done, GUARD.ms); });
      this.aside = null;
    }
    this.dirty = true;
    if (!$('map-screen').hidden) this.goTo(node, true);
  }
  /** 正在讓路的人 */
  private aside: { node: MapNode; start: number } | null = null;
  /** 節點現在的位置 */
  private spotOf(node: MapNode): { x: number; row: number } {
    if (!node.moved || !this.events.done(node.moved.event)) return node;
    const t = this.aside?.node === node ? Math.min(1, (performance.now() - this.aside.start) / GUARD.ms) : 1;
    const bend = t * t * (3 - 2 * t);
    return { x: node.x + (node.moved.x - node.x) * bend, row: node.row + (node.moved.ahead - node.ahead!) * bend };
  }

  /** 從關卡回來時，站在剛才的關卡旁；測試場不在地圖上，留在原位 */
  returnFrom(levelId: string): void { this.standAt(this.route.ofLevel(levelId) ?? this.at); }

  /** 直接移到關卡或地點，例如過關後前往下一個地方 */
  moveTo(node: MapNode): void { this.standAt(node); }

  get here(): MapNode { return this.at; }

  /** 勇者站的地方不是關卡時，例如村莊 */
  get placeHere(): MapNode['place'] { return this.at.place; }

  private arrive(): void {
    const { path, enter } = this.walk!;
    this.standAt(path.at(-1)!);
    if (enter) this.events.enter();
  }

  private standAt(node: MapNode): void {
    while (this.isHidden(node)) node = this.route.previous(node)!; // 換成還沒走到那裡的進度
    this.at = node;
    this.asked = null;
    this.walk = null;
    this.place = { x: node.x, row: node.row, back: node.ahead ?? 0 };
    this.view = this.home;
    this.returning = false;
    this.dirty = true;
    this.refresh();
    const level = node.place === 'hunt' ? this.events.hunt()?.level : node.place === 'cellar' ? this.events.road().level : this.levels.find((l) => l.id === node.levelId);
    if (level) this.events.arrive(level);
  }

  /** 下方正在說明的地方 */
  private get shown(): MapNode { return this.walk?.path.at(-1) ?? this.asked ?? this.at; }

  /** 只顯示說明，例如還不能進去的原因 */
  ask(node: MapNode): void {
    this.asked = node;
    this.refresh();
  }

  /** 更新下方說明與按鈕 */
  private refresh(): void {
    this.dirty = true;
    this.scenery.hide(new Set(this.route.nodes.filter((n) => this.isHidden(n))));
    const node = this.shown;
    const hunt = this.partOf(node);
    const level = this.levelAt(node);
    const open = this.canEnter(node);
    $('map-name').textContent = this.label(node);
    $('map-objective').textContent = hunt ? hunt.text : this.lockOf(node) ?? (level ? `目標：${level.objective}` : node.place ? (node.place === 'village' ? this.away : null) ?? node.about ?? '' : '這一關還沒有製作，先看看其他關卡。');
    const depart = $<HTMLButtonElement>('map-depart');
    depart.hidden = !level && !node.place;
    depart.textContent = node.place === 'mage' ? '說話' : node.about ? `進入${node.name}` : '出發';
    $('map-missing').hidden = !depart.hidden;
    const barred = Boolean(level && this.events.barred(level.id));
    $('map-hero-back').hidden = !barred || Boolean(this.walk);
    if (barred) depart.hidden = true;
    depart.disabled = Boolean(this.walk) || !open;
    $<HTMLButtonElement>('map-equip').disabled = Boolean(this.walk);
    $('map-return').hidden = Boolean(this.walk) || !this.previous;
    for (const [n, disc] of this.buttons) {
      // 討伐不記在通關紀錄裡，五次都完成才算
      const done = n.place === 'hunt' ? this.events.hunt()?.done === HUNT.rounds : n.place === 'cellar' ? this.events.road().done : n.place === 'quest' ? this.events.questDone(n.levelId!) : this.cleared.has(n.levelId ?? '');
      const label = this.label(n);
      disc.querySelector('.name')!.textContent = label;
      this.showStops(n);
      disc.classList.toggle('done', done);
      const gift = this.events.gift(n);
      disc.classList.toggle('has-gift', gift);
      disc.classList.toggle('aside', n.moved !== undefined && this.events.done(n.moved.event));
      disc.classList.toggle('locked', n.about !== undefined && this.lockOf(n) !== null);
      disc.classList.toggle('barred', Boolean(n.levelId && this.events.barred(n.levelId)));
      disc.setAttribute('aria-pressed', String(n === node));
      disc.setAttribute('aria-label', n.place && !n.levelId && n.place !== 'hunt' && n.place !== 'cellar' ? `${n.name}${gift ? '，有謝禮可以領' : ''}` : `${label}，${done ? '已通關' : '未通關'}`);
    }
  }

  /** 關卡周圍的小橢圓；數量由資料決定 */
  private showStops(node: MapNode): void {
    const stops = this.events.stops(node);
    const buttons = this.stops.get(node) ?? [];
    this.stops.set(node, buttons);
    while (buttons.length > stops.length) buttons.pop()!.remove();
    while (buttons.length < stops.length) {
      const button = document.createElement('button');
      button.textContent = String(buttons.length + 1);
      $('map-nodes').append(button);
      buttons.push(button);
    }
    stops.forEach(({ state, label, open }, i) => {
      const button = buttons[i]!;
      button.className = `map-stop ${state}`;
      button.disabled = state === 'later';
      button.setAttribute('aria-label', label);
      button.title = label;
      button.onclick = open ?? (() => this.choose(node));
    });
  }

  /** 每個畫面呼叫一次；風景只在移動或捲動時重畫 */
  render(now: number): void {
    const elapsed = Math.min(0.1, Math.max(0, (now - this.previousTime) / 1000));
    this.previousTime = now;
    const before = this.home;
    let facing: Direction = 'down';
    let cycles: number | null = null;
    if (this.walk) {
      const { path, rows, start } = this.walk;
      const t = Math.min(1, Math.max(0, (now - start) / Math.min(LONGEST_WALK_MS, WALK_MS * rows)));
      if (t >= 1) this.arrive();
      else {
        facing = this.moveAlong(path, (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2) * rows); // 起步與停下時較慢
        cycles = Math.max(0, now - start) / 1000 * CYCLES_PER_SECOND;
        this.dirty = true;
        const strides = Math.floor(cycles * 2);
        if (strides > this.strides) { this.strides = strides; this.events.step(); }
      }
    }
    if (this.aside) this.dirty = true;
    if (this.returning) {
      // 走動時鏡頭同時跟著勇者前進，原本捲開的距離則逐漸歸零
      const offset = (this.view - before) * RETURN_RATE ** elapsed;
      this.view = this.home + offset;
      if (Math.abs(offset) < 0.005 && !this.walk) { this.view = this.home; this.returning = false; }
      this.dirty = true;
    }
    if (this.dirty) {
      this.dirty = false;
      this.scenery.draw(this.camera, this.view, 1 - this.questsShown);
      this.placeNodes();
      $('map-recenter').hidden = Boolean(this.walk) || Math.abs(this.view - this.home) < 0.2;
    }
    this.drawHero(now, facing, cycles);
  }

  /** 移到路線上離起點 distance 段的位置，傳回面向 */
  private moveAlong(path: MapNode[], distance: number): Direction {
    let left = distance;
    for (let i = 0; ; i++) {
      const [a, b] = [path[i]!, path[i + 1]!];
      const rows = rowsBetween(a, b);
      if (left > rows && i < path.length - 2) { left -= rows; continue; }
      const t = Math.min(1, left / rows);
      const forward = b.row > a.row;
      const [backA, backB] = [a.ahead ?? 0, b.ahead ?? 0];
      this.place = { ...(forward ? roadPoint({ from: a, to: b }, t) : roadPoint({ from: b, to: a }, 1 - t)), back: backA + (backB - backA) * t };
      if (a.row === b.row) return b.x > a.x ? 'right' : 'left';
      return forward ? 'up' : 'down';
    }
  }

  /** 鏡頭的左右位置：在勇者附近時跟著勇者，捲開後回到道路中央 */
  private get camera(): number { return this.place.x * CAMERA_FOLLOW * Math.max(0, 1 - Math.abs(this.view - this.home)); }

  /** 請託的關卡顯示多少（0～1）：捲到附近才出現，同時把擋在那裡的泉水收起來。只看捲到哪裡，和勇者在哪裡無關 */
  private get questsShown(): number {
    const spring = this.route.nodes.find((n) => n.landmark?.yields !== undefined);
    if (!spring) return 1;
    if (!this.route.nodes.some((n) => n.place === 'quest' && !this.isHidden(n))) return 0;
    return Math.min(1, Math.max(0, (this.view - spring.row - spring.landmark!.yields!) / SWAP_ROWS));
  }

  private placeNodes(): void {
    const quests = this.questsShown;
    for (const [node, button] of this.buttons) {
      const spot = this.spotOf(node);
      const depth = spot.row - this.view;
      button.hidden = depth <= NEAR || depth >= FAR || this.isHidden(node) || (node.place === 'quest' && quests === 0);
      const scale = scaleAt(depth);
      const stops = this.stops.get(node) ?? [];
      for (const stop of stops) stop.hidden = button.hidden || scale < STOP.far;
      if (button.hidden) continue;
      const size = node.place === 'village' ? VILLAGE : node.place === 'castle' ? CASTLE : node.place === 'quest' ? QUEST : node.place === 'mage' ? PERSON : node.place === 'guard' ? GUARD : node.place === 'cellar' ? CELLAR : { ...NODE, y: 0.5 };
      const width = node.landmark && node.place ? widthAt(node.landmark.kind, size.width, scale, true) : size.width * scale;
      const height = (width * size.height) / size.width;
      Object.assign(button.style, {
        left: `${VIEW.width / 2 + (spot.x - this.camera) * scale - width / 2}px`, top: `${yAt(depth) - height * size.y}px`,
        width: `${width}px`, height: `${height}px`, opacity: String(Math.min(1, (FAR - depth) * 4) * (node.place === 'quest' ? quests : 1)),
      });
      button.style.setProperty('--far', String(Math.min(1, Math.max(0.8, scale)))); // 遠處的關名跟著縮小，不互相蓋住
      // 沿著橢圓的下緣排開
      const small = Math.max(0.8, scale);
      stops.forEach((stop, i) => {
        const x = (i - (stops.length - 1) / 2) * STOP.gap * small;
        const y = height * 0.52 * Math.sqrt(Math.max(0, 1 - (x / (width * 0.56)) ** 2)) + 6;
        Object.assign(stop.style, {
          left: `${VIEW.width / 2 + (node.x - this.camera) * scale + x - STOP.width * small / 2}px`, top: `${yAt(depth) + y - STOP.height * small / 2}px`,
          width: `${STOP.width * small}px`, height: `${STOP.height * small}px`,
        });
      });
    }
  }

  /** cycles：走了幾輪腳步；null 為站著。腳底在節點的正中心 */
  private drawHero(now: number, facing: Direction, cycles: number | null): void {
    const depth = this.place.row - this.view;
    this.hero.hidden = depth <= NEAR || depth >= FAR || !this.sprite.ready; // 剛開啟網頁時人物圖還在載入
    if (this.hero.hidden) return;
    const ctx = this.hero.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.hero.width, this.hero.height);
    ctx.scale(this.hero.width / HERO.size, this.hero.height / HERO.size);
    ctx.fillStyle = 'rgba(25, 55, 15, .42)';
    ctx.beginPath();
    ctx.ellipse(HERO.x, HERO.y, 58, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    const clip = this.sprite.clip(cycles === null ? 'idle' : 'walk', facing);
    const frame = cycles === null ? this.sprite.frameAt(clip, now / 1000, 0) : Math.floor(cycles * clip.frames) % clip.frames;
    this.sprite.draw(ctx, clip, frame, HERO.x, HERO.y, HERO.tile, facing, this.equipped);
    const scale = scaleAt(depth);
    const x = VIEW.width / 2 + (this.place.x - this.camera) * scale;
    this.hero.style.transform = `translate(${x - HERO.x}px, ${yAt(depth) - HERO.y}px) scale(${scale})`;
  }
}

// 第二部開放各職業之路時啟用。
const SHOW_THIEF_ROAD = import.meta.env?.VITE_TEST_MODE === 'on' && typeof sessionStorage !== 'undefined' && sessionStorage.getItem('test-show-cellar') === 'on';
