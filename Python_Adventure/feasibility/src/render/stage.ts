import { drawCheer, drawGlint, drawGoldBurst, isOver, type Cheer } from './treasure.ts';
import { CHASER } from '../engine/chase.ts';
import { LIGHT_RANGE } from '../engine/skills.ts';
import { CHARGE, ENEMY_SPEEDS, FOG_SIGHT, type Cell, type Direction, type EntityState, type Frame, type LevelData, type WorldEvent } from '../engine/world.ts';
import type { Moment } from './battle.ts';
import { moneyOf } from '../engine/money.ts';
import { drawBarrier, drawBoost, drawBottle, drawOwnTrap, drawCaption, drawCasting, drawChargeGlow, drawIce, drawEffect, drawEvent, drawPopup, drawStars, drawVignette, drawWarning, swordSwing } from './battle-art.ts';
import { GROUND, pickVariants, type Prop, type Props, type Terrain } from './props.ts';
import { drawAlarm, drawDust, drawEyes, drawPlatform } from './thief-art.ts';
import { platformAt } from '../engine/platforms.ts';
import type { View } from '../ui/map-hand.ts';
import type { Clip, Equipped, Sprite, CharacterInfo } from './sprite.ts';

/**
 * 畫面上的角色。
 * travelled：累計走了幾格（斜走一格也算 1），供腳步與位移同步；walked 為實際距離，供依步幅播放的走路圖使用，沒有時同 travelled。
 * 陰影畫在地面位置 (x, y)，身體才依離地高度往上移。
 */
/** travelled 為累計走過的距離；fade、alerted 只有開場演出使用：不透明度，以及跳出「！」後經過的刻數；raised 為高高舉起劍，calm 為劇情中不畫血條 */
export type StageEntity = EntityState & { travelled: number; walked?: number; fade?: number; alerted?: number; raised?: boolean; calm?: boolean };

/** drops 為敵人掉落、還沒撿起的錢袋，age 為掉落後幾刻。held 為正在高舉的東西。beside 為走到裝備寶箱旁停下時，畫面上離寶箱那一格多遠。地面的變化：失效的陷阱、找到的隱藏陷阱、勇者放的陷阱、打開的寶箱、撿走的金幣、照明的位置 */
export interface Ground { spent: Cell[]; revealed: Cell[]; placed: Cell[]; opened: Cell[]; taken: Cell[]; lights: Cell[]; drops: { cell: Cell; age: number; gold: number; item?: string; from?: StageEntity }[];
  /** 人物正在說的話 */
  reply?: string;
  unlock?: {age:number; from:Cell};
  bubble?: {from:Cell; text:string};
  /** 播放到第幾刻，以及警報在第幾刻響起；沒響為 null */
  tick?: number;
  alarm?: number | null;
  /** 出口的裝備寶箱打開多久了 */
  gear?: { age: number };
  /** 正在開寶箱，開始後幾刻 */
  opening?: number;
  /** 打開的寶箱裡沒有拿起來的東西 */
  empty?: boolean;
  /** lift 為再舉高多少（地圖格） */
  /** 找到的隱藏錢袋或寶箱，各找到幾刻了 */
  found?: { cell: Cell; age: number }[];
  held?: { kind: Pickup['kind']; cell: Cell; age: number; lift?: number };
  beside?: Cell }
/** 撿起東西的演出：從 cell 拿起來，高舉在頭上。只供畫面使用，不影響規則與時間 */
interface Pickup { kind: 'pouch' | 'chest' | 'gear' | 'item'; cell: Cell; start: number }
/** 觀察過、還沒倒下的敵人在畫面上的範圍（畫布像素，已計入鏡頭） */
export interface FoeBox { id: string; name: string; left: number; top: number; right: number; bottom: number }
const NO_CHANGE: Ground = { spent: [], revealed: [], placed: [], opened: [], taken: [], lights: [], drops: [] };

/** 將「只記變動」的紀錄還原成任一時刻的畫面狀態；兩刻之間以內插補足 */
export class Timeline {
  private readonly states: StageEntity[][] = [];
  /** 一次性陷阱失效的時間 */
  private readonly spent: { tick: number; cell: Cell }[] = [];

  /** 箭、技能與找到的陷阱 */
  readonly events: (WorldEvent & { tick: number })[] = [];

  /** 敵人掉落的錢袋什麼時候被撿起來 */
  readonly drops: { cell: Cell; tick: number; taken: number; gold: number; item?: string; from?: StageEntity }[] = [];
  private readonly pickups: Pickup[] = [];
  /** 開寶箱的動作從什麼時候開始 */
  private readonly openings: number[] = [];
  /** 走進裝備寶箱那一格的時間與方向：畫面上停在旁邊 */
  private readonly approach: { from: number; side: Cell; goal: Cell } | null = null;

  /** endTick：最後的等待沒有任何變動，不會出現在紀錄裡，需另外指定結束時間。過關時另外指定 won；gearGoal 為裝備寶箱的位置 */
  constructor(frames: Frame[], endTick = 0, { won = false, gearGoal }: { won?: boolean; gearGoal?: Cell } = {}) {
    const current = new Map<string, StageEntity>();
    let tick = 0;
    for (const frame of frames) {
      for (; tick < frame.tick; tick++) this.states.push([...current.values()]);
      if (frame.spent) this.spent.push({ tick: frame.tick, cell: frame.spent });
      for (const event of frame.events ?? []) this.events.push({ ...event, tick: frame.tick });
      for (const entity of frame.changed) {
        const before = current.get(entity.id);
        // 站在石台上時，畫面上的位置加上石台移動的距離；這段路不是自己走的
        const [rideX, rideY] = entity.ride ?? [0, 0];
        const moved = { ...entity, x: entity.x + rideX, y: entity.y + rideY };
        if (before && (entity.ride || before.ride)) { current.set(entity.id, { ...moved, travelled: before.travelled, walked: before.walked }); continue; }
        const step = before ? Math.max(Math.abs(entity.x - before.x), Math.abs(entity.y - before.y)) : 0;
        current.set(entity.id, { ...entity, travelled: (before?.travelled ?? 0) + step, walked: (before?.walked ?? 0) + (before ? Math.hypot(entity.x - before.x, entity.y - before.y) : 0) });
      }
    }
    for (; tick <= endTick || tick === frames.at(-1)!.tick; tick++) this.states.push([...current.values()]);
    if (won && gearGoal) this.approach = this.findApproach(gearGoal);
    this.findPickups(won, frames.at(-1)!.tick, gearGoal);
    // 過關時演完撿起的動作才結束
    if (won) while (this.lastTick < (this.pickups.at(-1)?.start ?? 0) + HOLD.ticks) this.states.push([...current.values()]);
  }

  private heroAt(tick: number): StageEntity { return this.states[Math.min(tick, this.lastTick)]!.find((e) => e.kind === 'hero')!; }

  private findApproach(goal: Cell): Timeline['approach'] {
    const far = ({ x, y }: StageEntity): Cell => [x - goal[0], y - goal[1]];
    let from = this.lastTick;
    while (from > 0 && Math.max(...far(this.heroAt(from)).map(Math.abs)) < 1) from--;
    const [dx, dy] = far(this.heroAt(from));
    return { from, goal, side: Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx) || -1, 0] : [0, Math.sign(dy)] };
  }

  /** 錢袋落地後，站在那一格就撿起來；走過去的也算。過關時還留在地上的一起撿起來 */
  private findPickups(won: boolean, end: number, gearGoal?: Cell): void {
    for (const { kind, tick, to, gold = 0, item } of this.events) {
      if (kind === 'chest') {
        // 箱子打開的那一刻，正好把東西拿出來
        this.openings.push(tick - OPENING.lid);
        this.pickups.push({ kind, cell: to, start: tick - OPENING.lid + OPENING.ticks });
      } else if (kind === 'gear') {
        if (gearGoal) this.openings.push(tick);
        this.pickups.push({ kind, cell: to, start: tick + OPENING.ticks });
      }
      else if (kind === 'coin' && moneyOf(gold) === 'pouch') this.pickups.push({ kind: 'pouch', cell: to, start: tick });
      else if (kind === 'drop') {
        const landed = tick + DROP.ticks;
        let taken = landed;
        const isHere = ({ x, y, height }: StageEntity) => height <= 0 && Math.abs(x - to[0]) < 0.5 && Math.abs(y - to[1]) < 0.5;
        while (taken <= end && !isHere(this.heroAt(taken))) taken++;
        if (taken > end) taken = won ? Math.max(end, landed) : Infinity;
        const from = this.states[Math.min(tick, this.lastTick)]!.find((e) => e.kind === 'enemy' && e.health <= 0 && Math.round(e.x) === to[0] && Math.round(e.y) === to[1]);
        this.drops.push({ cell: to, tick, taken, gold, item, from });
        if (taken === Infinity) continue;
        if (moneyOf(gold) === 'pouch') this.pickups.push({ kind: 'pouch', cell: to, start: taken });
        if (item) this.pickups.push({ kind: 'item', cell: to, start: taken });
      }
    }
    this.pickups.sort((a, b) => a.start - b.start);
    // 同時拿到好幾樣時一樣一樣來
    this.pickups.forEach((p, i) => { if (i > 0) p.start = Math.max(p.start, this.pickups[i - 1]!.start + HOLD.gap); });
  }

  private heldAt(time: number): Ground['held'] {
    const now = this.pickups.findLast((p) => p.start <= time);
    return now && (now.kind === 'gear' || (now.kind === 'item' && now === this.pickups.at(-1)) || time < now.start + HOLD.ticks) ? { kind: now.kind, cell: now.cell, age: time - now.start } : undefined;
  }

  private openingAt(time: number): number | undefined {
    const start = this.openings.findLast((tick) => tick <= time && time < tick + OPENING.ticks);
    return start === undefined ? undefined : time - start;
  }

  private besideAt(time: number): Cell | undefined {
    if (!this.approach || time < this.approach.from) return undefined;
    const { goal, side } = this.approach;
    const hero = this.at(time).find((e) => e.kind === 'hero')!;
    const left = Math.min(1, Math.max(Math.abs(hero.x - goal[0]), Math.abs(hero.y - goal[1])));
    const push = (side[0] ? BESIDE.x : BESIDE.y) * (1 - left);
    return [side[0] * push, side[1] * push];
  }

  get lastTick(): number { return this.states.length - 1; }

  groundAt(time: number): Ground {
    const happened = (kind: WorldEvent['kind']) => this.events.filter((e) => e.kind === kind && e.tick <= time).map((e) => e.to);
    const gear = this.events.find((e) => e.kind === 'gear' && e.tick <= time);
    const reply = this.events.findLast((e) => e.kind === 'reply' && e.tick <= time && time < e.tick + REPLY_TICKS);
    const unlock=this.events.find(e=>e.kind==='unlock' && e.tick<=time);
    const bubble=this.events.findLast(e=>e.kind==='taunt' && e.tick<=time && time<e.tick+28);
    const found = this.events.filter((e) => e.kind === 'found' && e.tick <= time).map((e) => ({ cell: e.to, age: time - e.tick }));
    return { ...(found.length && { found }), ...(unlock && {unlock:{age:time-unlock.tick,from:unlock.from}}), ...(bubble && {bubble:{from:bubble.from,text:bubble.text!}}),tick: time, alarm: this.events.find((e) => e.kind === 'alarm' && e.tick <= time)?.tick ?? null, ...(gear && { gear: { age: time - gear.tick } }), ...(reply && { reply: reply.text }), held: this.heldAt(time), opening: this.openingAt(time), beside: this.besideAt(time), spent: this.spent.filter((s) => s.tick <= time).map((s) => s.cell), revealed: happened('reveal'), placed: this.placedAt(time), opened: happened('chest'), taken: happened('coin'), lights: happened('light'), drops: this.drops.filter((e) => e.tick <= time && time < e.taken).map((e) => ({ cell: e.cell, age: time - e.tick, gold: e.gold, item: e.item, from: e.from })) };
  }

  /** 勇者放了、敵人還沒踩到的陷阱 */
  private placedAt(time: number): Cell[] {
    const placed = new Map<string, Cell>();
    for (const { kind, tick, to } of this.events) {
      if (tick > time) break;
      if (kind === 'trap') placed.set(to.join(), to);
      else if (kind === 'sprung') placed.delete(to.join());
    }
    return [...placed.values()];
  }

  at(time: number): StageEntity[] {
    const tick = Math.max(0, Math.min(Math.floor(time), this.lastTick));
    const now = this.states[tick]!;
    const next = this.states[Math.min(tick + 1, this.lastTick)]!;
    const t = Math.min(1, Math.max(0, time - tick));
    return now.map((e, i) => ({
      ...e, x: e.x + (next[i]!.x - e.x) * t, y: e.y + (next[i]!.y - e.y) * t,
      height: e.height + (next[i]!.height - e.height) * t,
      travelled: e.travelled + (next[i]!.travelled - e.travelled) * t, walked: e.walked! + (next[i]!.walked! - e.walked!) * t,
    }));
  }
}

const VIEW_HEIGHT = 6;
/** 腳底落在地圖格由上往下的比例 */
const GROUND_LINE = 0.85;
/** 血條與對話距離腳底的高度（地圖格） */
const topOf = (e: EntityState, look: Look, info?: CharacterInfo) => (e.kind === 'hero' ? 1.45 : info?.top ?? (look.startsWith('slime') ? 1.05 : 1.2));
/** 觀察過的敵人，血條上方留給名字的高度（地圖格） */
const NAME_HEIGHT = 0.24;
/** 大隻的敵人在關卡檔指定放大幾倍 */
/** 關卡裡站著的人物有多高（地圖格） */
const NPC_HEIGHT = 1.3;
/** 錢袋掉落的動作：幾刻落定、跳多高（地圖格） */
const DROP = { ticks: 14, height: 0.6 };
/** 從頭上滑落的東西：幾刻落地、一開始多大、落在身後多遠（地圖格） */
const SHED = { ticks: 8, size: 0.4, land: 0.3 };
/** 高舉撿到的東西：共幾刻、最後幾刻變淡、邊走邊撿時幾刻飛到頭上；gap 為接連拿起時隔多久，inHand 為已經拿在手上時略過蹲下的幾刻 */
const HOLD = { ticks: 26, rise: 6, fade: 5, gap: 16, inHand: 3 };
/** 開寶箱：共幾刻、第幾刻箱子打開 */
const OPENING = { ticks: 12, lid: 6 };
/** 人物回答的話顯示幾刻 */
const REPLY_TICKS = 50;
/** 停在裝備寶箱旁多遠的地方（地圖格） */
const BESIDE = { x: 0.74, y: 0.7 };
/** 倒下時武器離手：第幾刻放開、幾刻落地 */
const LET_GO = { at: 3, ticks: 6 };
/** 這些動作做到一半不會改成受傷的圖 */
const CAN_WINCE = ['idle', 'walk', 'stagger'];
const scaleOf = (level: LevelData, id: string) => level.enemies.find((e) => e.id === id)?.scale ?? 1;
const nameOf = (level: LevelData, e: EntityState) => ((e.inspected || (level.named && e.kind === 'enemy')) && e.health > 0 ? e.name : null);
/** 敵人移動時每格彈跳一次，動作圖中離地的起訖比例；高度在角色說明檔 */
const HOP = { from: 1 / 6, to: 5 / 6 };
/** 受傷的圖顯示幾刻 */
const HURT_TICKS = 5;
/** 撲出去的圖顯示幾刻，之後退回原位 */
const LUNGE_TICKS = 5;
/** 預備動作到這個比例時停住不動，表示即將出招 */
const PREPARED = 0.6;
/** 蓄力到最滿時放大幾倍（角色說明檔可另外指定），以及左右抖動的幅度（地圖格） */
const CHARGED = { scale: 1.45, shake: 0.05 };
/** 重擊砸地：整個畫面震動幾刻、最多移動多遠（地圖格）；落點在身前多遠 */
const SLAM = { shake: 10, reach: 0.07, front: 0.75 };
/** 倒下的敵人停留幾刻後消失，最後幾刻逐漸變淡 */
const DEFEAT = { stay: 20, fade: 7 };

function hopHeight(e: StageEntity, height = 0): number {
  if (e.kind !== 'enemy' || e.action !== 'walk') return 0;
  const t = ((e.travelled % 1) - HOP.from) / (HOP.to - HOP.from);
  return t > 0 && t < 1 ? height * 4 * t * (1 - t) : 0;
}

/** 由代號算出固定的 0～1，讓同場的敵人不會整齊地做同一個動作；同一隻每次播放都相同 */
function phaseOf(id: string): number {
  let hash = 7;
  for (const c of id) hash = (hash * 31 + c.codePointAt(0)!) % 9973;
  return (hash * 0.618034) % 1;
}

export type Look = NonNullable<LevelData['enemies'][number]['look']>;
/** 不在關卡檔裡的敵人只有追兵 */
export const lookOf = (level: LevelData, id: string): Look => (id === CHASER ? 'goblin' : level.enemies.find((e) => e.id === id)?.look ?? 'slime');
/** 金幣在地上的寬度（地圖格）；錢堆與錢袋依面額分辨 */
const COIN = { one: 0.34, pile: 0.62, pouch: 0.56 };

/** 站在寶箱正下方時，血條會擋住寶箱，改畫在腳下；頭上跳出數字（受傷、恢復）時照樣在頭上 */
const underChest = (level: LevelData, e: StageEntity, moment: Moment | null | undefined) => e.kind === 'hero' && !moment?.popups.some((p) => p.id === 'hero') && Boolean(level.chests?.some((c) => c.x === e.x && c.y + 1 === e.y));
/** 壁龕圖的上緣比那一格高多少（地圖格） */
const NICHE_TOP = 29 / 128;
/** 石台的圖對齊格子底線的高度比例；存錢筒寶箱落地的位置 */
const PLATFORM_BASE = 922 / 1024;
const PIGGY_LINE = 0.87;
/** 掉下深谷幾格深時完全看不見 */
const DEEP = 3;

interface Placed { cell: Cell; prop: Prop }

/** 坑洞圖中洞口的半徑，佔整張圖的比例 */
const PIT_HOLE = 0.29;

/** 疊在關卡畫面上的演出：under 在人物後面，over 在人物前面；now 為秒 */
export interface StageExtra {
  under(ctx: CanvasRenderingContext2D, tile: number, now: number): void;
  over(ctx: CanvasRenderingContext2D, tile: number, now: number): void;
  /** 勇者舉起的劍上的光 */
  readonly shine: { image: ImageBitmap; alpha: number } | null;
  /** 打贏後才出現的一般寶箱 */
  readonly prize: { cell: Cell; opened: boolean } | null;
}

export class Stage {
  /** 只在過關對話出現的同伴 */
  guest: { sprite: Sprite; equipped: Equipped; path: NonNullable<LevelData['outroEnter']>; start: number } | null = null;
  /** 剛找到隱藏的錢袋或寶箱 */
  cheer: Cheer | null = null;
  /** 任務寶箱與小妖精 */
  extra: StageExtra | null = null;
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  /** 勇者；更換外觀時換掉 */
  sprite: Sprite;
  /** 各種敵人的圖 */
  private readonly enemySprites: Record<Look, Sprite>;
  /** 勇者目前穿戴的劍、盾 */
  equipped: Equipped = {};
  /** 目前關卡的背景圖；沒有時畫格子 */
  boulder: ImageBitmap | null = null;
  background: ImageBitmap | null = null;
  /** 背景還在載入 */
  waiting = false;

  /** 上一次畫出的、觀察過的敵人；較前面的排在後面 */
  readonly optionalChests: FoeBox[] = [];
  foes: FoeBox[] = [];

  /** 寶箱與帶刺石牆的各種款式 */
  props: Props = { chest: [], gearChest: [], spikedWall: [] };
  /** 地上的一枚金幣與金幣堆 */
  coin: ImageBitmap | null = null;
  coinPile: ImageBitmap | null = null;
  coinPouch: ImageBitmap | null = null;
  /** 草地背景外圈的樹叢 */
  hedge: ImageBitmap | null = null;
  /** 敵人手上的武器 */
  readonly foeHeld: Partial<Record<Look, Equipped>> = {};
  /** 裝備寶箱裡的東西，打開時由箱口升起 */
  chestKey?: ImageBitmap;
  gearItems: ImageBitmap[] = [];
  /** 敵人掉落的紀念品 */
  dropItem: ImageBitmap | null = null;
  /** 關卡裡的人物：平常，以及把東西交出來 */
  npc: { image: ImageBitmap; giving: ImageBitmap } | null = null;
  /** 飛行中的箭，箭頭朝右；沒有時用畫的 */
  arrow: ImageBitmap | null = null;
  private looks: { level: LevelData; props: Props; walls: Placed[]; blocks: Placed[]; chests: Placed[] } | null = null;

  private fog: OffscreenCanvas | null = null;

  constructor(canvas: HTMLCanvasElement, sprite: Sprite, enemySprites: Record<Look, Sprite>) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.sprite = sprite;
    this.enemySprites = enemySprites;
  }

  get tile(): number { return this.canvas.height / VIEW_HEIGHT; }

  /** 這一關的寶箱、帶刺石牆與一般的牆各用哪一款 */
  private looksOf(level: LevelData): { walls: Placed[]; blocks: Placed[]; chests: Placed[] } {
    if (this.looks?.level === level && this.looks.props === this.props) return this.looks;
    const place = (cells: Cell[], list: Prop[]): Placed[] => (list.length ? pickVariants(level.id, cells, list.length, list.map((prop) => prop.look)).map((variant, i) => ({ cell: cells[i]!, prop: list[variant]! })) : []);
    const cellsOf = (kind: string) => level.tiles.flatMap((row, y) => [...row].flatMap((cell, x): Cell[] => (cell === kind ? [[x, y]] : [])));
    this.looks = {
      level, props: this.props,
      walls: place(cellsOf('!'), this.props.spikedWall),
      blocks: place(cellsOf('#'), this.props.wall ?? []),
      chests: (level.chests ?? []).flatMap(({ x, y, look }, i, all): Placed[] => {
        const plain = all.filter((c) => !c.look);
        const prop = look ? this.props.piggy?.[0] : place(plain.map((c): Cell => [c.x, c.y]), this.props.chest)[plain.indexOf(all[i]!)]?.prop;
        return prop ? [{ cell: [x, y], prop }] : [];
      }),
    };
    return this.looks;
  }

  /** 地圖物件；(x, ground) 為所在的欄與底部的高度，spread 為陰影的半寬（地圖格） */
  private drawProp({ width }: Prop, image: CanvasImageSource, x: number, ground: number, spread: number): void {
    const { ctx, tile } = this;
    const [cx, bottom, size] = [(x + 0.5) * tile, ground * tile, width * tile];
    ctx.fillStyle = 'rgba(20, 30, 25, .35)';
    ctx.beginPath();
    ctx.ellipse(cx, bottom - tile * 0.02, tile * spread, tile * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.drawImage(image, cx - size / 2, bottom - size * GROUND, size, size);
  }

  /** 平躺在地上的地形，中心在 (x, y)；沒有圖時回傳 false */
  private drawFlat(kind: Terrain, x: number, y: number, used = false): boolean {
    const prop = this.props[kind]?.[0];
    if (!prop) return false;
    const { ctx, tile } = this;
    const [width, height] = [prop.width * tile, (prop.height ?? prop.width) * tile];
    ctx.save();
    if (used) {
      ctx.globalAlpha *= 0.5;
      ctx.filter = 'grayscale(1)';
    }
    ctx.drawImage(prop.image, x - width / 2, y - height / 2, width, height);
    ctx.restore();
    return true;
  }

  private drawGrid(level: LevelData, spent: Cell[]): void {
    const { ctx, tile } = this;
    level.tiles.forEach((row, y) => [...row].forEach((cell, x) => {
      ctx.fillStyle = cell === '#' ? '#5d6b63' : (x + y) % 2 ? '#b9d8a0' : '#c4e0ad';
      ctx.fillRect(x * tile, y * tile, tile + 1, tile + 1);
      const used = spent.some(([sx, sy]) => sx === x && sy === y);
      this.drawObstacle(cell, (x + 0.5) * tile, (y + 0.6) * tile, used);
    }));
    for (const { cell: [x, y], prop } of this.looksOf(level).blocks) {
      const size = prop.width * tile;
      ctx.drawImage(prop.image, (x + 0.5) * tile - size / 2, (y + 1) * tile - size * GROUND, size, size);
    }
    if (level.gearChest) return;
    ctx.strokeStyle = '#2f7d4f';
    ctx.lineWidth = tile / 14;
    ctx.beginPath();
    ctx.ellipse((level.goal.x + 0.5) * tile, (level.goal.y + 0.7) * tile, tile * 0.36, tile * 0.18, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  /** 只有草地的背景：可以走的格子有踏點，外圈是樹叢，裡面的牆與障礙用地圖物件，出口是發光的圈 */
  private drawMarks(level: LevelData, spent: Cell[], seconds: number): void {
    const { ctx, tile } = this;
    const [right, bottom] = [level.tiles[0]!.length - 1, level.tiles.length - 1];
    level.tiles.forEach((row, y) => [...row].forEach((cell, x) => {
      if (cell === '#') return;
      if (cell === '.') {
        ctx.fillStyle = 'rgba(240, 255, 200, .3)';
        ctx.beginPath();
        ctx.ellipse((x + 0.5) * tile, (y + GROUND_LINE) * tile, tile * 0.26, tile * 0.085, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      this.drawObstacle(cell, (x + 0.5) * tile, (y + 0.6) * tile, spent.some(([sx, sy]) => sx === x && sy === y));
    }));
    if (level.win !== 'defeat' && !level.gearChest) this.drawGoal(level.goal, seconds);
    for (const { cell: [x, y], prop } of this.looksOf(level).blocks) {
      if (y === 0) continue; // 第一列是天空
      if (this.hedge && (x === 0 || x === right || y === bottom)) {
        const width = tile * 1.18;
        const height = (width * this.hedge.height) / this.hedge.width;
        ctx.drawImage(this.hedge, (x + 0.5) * tile - width / 2, (y + 1.04) * tile - height, width, height);
      } else this.drawProp(prop, prop.image, x, y + 0.98, 0.42);
    }
  }

  /** 背景已經畫好地面與牆，只補上陷阱、坑洞與出口 */
  private drawThings(level: LevelData, spent: Cell[], seconds: number, opened: boolean): void {
    const { tile } = this;
    level.tiles.forEach((row, y) => [...row].forEach((cell, x) => this.drawObstacle(cell, (x + 0.5) * tile, (y + 0.6) * tile, spent.some(([sx, sy]) => sx === x && sy === y))));
    if (!level.goalLock || opened) this.drawGoal(level.goal, seconds);
  }

  /** 來回移動的石台，由遠到近 */
  private drawPlatforms({ platforms = [] }: LevelData, { tick = 0, alarm = null }: Ground): void {
    const prop = this.props.platform?.[0];
    if (!prop) return;
    const { ctx, tile } = this;
    const size = prop.width * tile;
    platforms.map((p, i) => ({ at: platformAt(p, tick, alarm), i })).sort((a, b) => a.at.y - b.at.y).forEach(({ at, i }) => {
      const [cx, bottom] = [(at.x + 0.5) * tile, (at.y + 1) * tile];
      ctx.drawImage(prop.image, cx - size / 2, bottom - size * PLATFORM_BASE, size, size);
      drawPlatform(ctx, cx, (at.y + 0.5) * tile, tile, [Math.sign(at.next[0] - at.x), Math.sign(at.next[1] - at.y)], Math.ceil(at.left / 10), i);
    });
  }

  private drawGoal({ x, y }: LevelData['goal'], seconds: number): void {
    const { ctx, tile } = this;
    const [cx, cy] = [(x + 0.5) * tile, (y + GROUND_LINE) * tile];
    const pulse = 0.5 + 0.5 * Math.sin(seconds * 3);
    ctx.save();
    const light = ctx.createLinearGradient(0, cy - tile * 0.8, 0, cy);
    light.addColorStop(0, 'rgba(255, 236, 150, 0)');
    light.addColorStop(1, `rgba(255, 236, 150, ${0.45 + 0.25 * pulse})`);
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.ellipse(cx, cy, tile * 0.4, tile * 0.15, 0, 0, Math.PI);
    ctx.lineTo(cx - tile * 0.4, cy - tile * 0.8);
    ctx.lineTo(cx + tile * 0.4, cy - tile * 0.8);
    ctx.fill();
    ctx.strokeStyle = '#fff6c8';
    ctx.lineWidth = tile * 0.04;
    ctx.beginPath();
    ctx.ellipse(cx, cy, tile * 0.4, tile * 0.15, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** 撿到的東西：hand 為手上的位置；沒有時，蹲下去撿的還在地上，邊走邊撿的飛到頭上。裝備一直舉到最後 */
  private drawHeld({ kind, cell: [x, y], age, lift = 0 }: NonNullable<Ground['held']>, hero: StageEntity, hand: Cell | undefined, stooping: boolean): void {
    const { ctx, tile } = this;
    const image = kind === 'item' ? this.dropItem : this.coinPouch;
    const images = kind === 'gear' ? this.gearItems : image ? [image] : [];
    const size = tile * (hand ? 0.46 : kind === 'gear' || kind === 'item' ? 0.62 : COIN.pouch); // 拿在手上時小一點，不擋住臉
    const t = stooping ? 0 : Math.min(1, age / HOLD.rise);
    const rise = 1 - (1 - t) ** 3;
    const from = [x + 0.5, kind === 'chest' || kind === 'gear' ? y - 0.07 : y + 0.9] as const;
    const to = [hero.x + 0.5, hero.y + GROUND_LINE - hero.height - 1.42 - 0.03 * Math.sin(age * 0.5)] as const;
    const half = size * (0.5 + (images.length - 1) * 0.5);
    const cx = Math.min(this.canvas.width - half, Math.max(half, hand ? hand[0] : (from[0] + (to[0] - from[0]) * rise) * tile));
    const bottom = Math.max(size * 1.05, hand ? hand[1] + size * 0.45 - lift * tile : (from[1] + (to[1] - from[1]) * rise) * tile);
    ctx.save();
    ctx.globalAlpha = kind === 'gear' || kind === 'item' ? 1 : Math.min(1, (HOLD.ticks - age) / HOLD.fade);
    images.forEach((image, i) => {
      const [width, height] = [size, (size * image.height) / image.width];
      ctx.shadowColor = 'rgba(255, 226, 130, .95)';
      ctx.shadowBlur = tile * 0.24;
      ctx.drawImage(image, cx + (i - (images.length - 1) / 2) * size - width / 2, bottom - height, width, height);
    });
    ctx.restore();
  }

  /** 敵人掉落的錢袋或錢堆：跳起來再落地，留在原地等人撿；紀念品落在旁邊 */
  private drawDrops(drops: Ground['drops'], level: LevelData, pouches: (() => void)[]): void {
    const { ctx, tile } = this;
    for (const { cell: [x, y], age, item, from } of drops) if (item && from && this.dropItem) {
      const sheds = this.enemySprites[lookOf(level, from.id)].info.sheds;
      if (sheds) this.drawShed(this.dropItem, [x, y], age - sheds.tick, sheds, from.facing === 'left' ? 1 : -1);
    }
    const things = drops.flatMap(({ cell: [x, y], age, gold, item, from }) => {
      const shed = item && from && this.enemySprites[lookOf(level, from.id)].info.sheds;
      const back = from?.facing === 'left' ? 1 : -1;
      return [
        { image: moneyOf(gold) === 'pouch' ? this.coinPouch : this.coinPile, x: item ? x - 0.2 * back : x, y, age },
        ...(item && !shed ? [{ image: this.dropItem, x: x + 0.24 * back, y, age }] : []),
      ];
    });
    for (const { image, x, y, age } of things) {
      if (!image) continue;
      const draw = () => {
        const t = Math.min(1, age / DROP.ticks);
        const width = tile * COIN.pouch * Math.min(1, 0.4 + t);
        const height = (width * image.height) / image.width;
        const bounce = t < 0.65 ? Math.sin((t / 0.65) * Math.PI) * DROP.height : Math.sin(((t - 0.65) / 0.35) * Math.PI) * DROP.height * 0.25;
        ctx.fillStyle = 'rgba(20, 30, 25, .35)';
        ctx.beginPath();
        ctx.ellipse((x + 0.5) * tile, (y + 0.9) * tile, width * 0.46, width * 0.13, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.drawImage(image, (x + 0.5) * tile - width / 2, (y + 0.9 - bounce) * tile - height + width * 0.08, width, height);
      };
      if (image === this.coinPouch) pouches.push(draw);
      else draw();
    }
  }

  /** 從頭上滑落的東西：接著人物圖裡的位置往下掉，落在身後；side 為身後在哪一邊 */
  private drawShed(image: ImageBitmap, [x, y]: Cell, age: number, { back, height }: { back: number; height: number }, side: number): void {
    if (age < 0) return; // 還畫在人物的圖裡
    const { ctx, tile } = this;
    const t = Math.min(1, age / SHED.ticks);
    const width = tile * (SHED.size + (COIN.pouch - SHED.size) * t);
    const high = (width * image.height) / image.width;
    const cx = (x + 0.5 + side * (back + (SHED.land - back) * t)) * tile;
    ctx.fillStyle = `rgba(20, 30, 25, ${0.35 * t})`;
    ctx.beginPath();
    ctx.ellipse(cx, (y + 0.9) * tile, width * 0.46, width * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(cx, (y + 0.9 - height * (1 - t * t)) * tile - high / 2 + (width * 0.08) * t);
    ctx.rotate(side * 0.9 * (1 - t));
    ctx.drawImage(image, -width / 2, -high / 2, width, high);
    ctx.restore();
  }

  /** 還沒撿的金幣，輕輕上下浮動；大小依圖的比例 */
  private drawCoins(level: LevelData, { taken, found = [] }: Ground, seconds: number): void {
    const { ctx, tile } = this;
    for (const { x, y, gold, hidden } of level.coins ?? []) {
      if (hidden && !found.some(({ cell: [fx, fy] }) => fx === x && fy === y)) continue; // 探知術找到才看得到
      if ([...taken, ...level.takenCoins ?? []].some(([tx, ty]) => tx === x && ty === y)) continue;
      const pouch = moneyOf(gold) === 'pouch';
      const pile = pouch || moneyOf(gold) === 'pile';
      const image = pouch ? this.coinPouch : pile ? this.coinPile : this.coin;
      if (!image) continue;
      const width = tile * (pouch ? COIN.pouch : pile ? COIN.pile : COIN.one);
      const height = (width * image.height) / image.width;
      const [cx, bottom] = [(x + 0.5) * tile, (y + 0.9) * tile];
      const lift = pile ? 0 : (0.06 + 0.04 * Math.sin(seconds * 3 + x * 1.7 + y)) * tile;
      ctx.fillStyle = 'rgba(20, 30, 25, .35)';
      ctx.beginPath();
      ctx.ellipse(cx, bottom, width * 0.46, width * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.drawImage(image, cx - width / 2, bottom - height - lift + width * 0.08, width, height);
    }
  }

  /** 站著的人物；勇者拿到東西時換成交出來的圖 */
  private drawNpc({ x, y }: NonNullable<LevelData['npc']>, gave: boolean): void {
    const { ctx, tile, npc } = this;
    if (!npc) return;
    const image = gave ? npc.giving : npc.image;
    const [cx, bottom, height] = [(x + 0.5) * tile, (y + GROUND_LINE) * tile, tile * NPC_HEIGHT];
    const width = (height * image.width) / image.height;
    ctx.fillStyle = 'rgba(20, 30, 25, .35)';
    ctx.beginPath();
    ctx.ellipse(cx, bottom, tile * 0.3, tile * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.drawImage(image, cx - width / 2, bottom - height, width, height);
  }

  /** 角色頭上的一句話；靠右邊時不超出畫面 */
  private drawSaying(text: string, x: number, top: number): void {
    const { ctx, tile } = this;
    ctx.font = `${tile * 0.24}px "Microsoft JhengHei", "Noto Sans TC", sans-serif`;
    const w = ctx.measureText(text).width + tile * 0.3;
    const view=ctx.getTransform();
    const left = Math.max((0-view.e)/view.a+tile*.1,Math.min(x + tile * 0.35, (this.canvas.width-view.e)/view.a - w - tile * 0.1));
    ctx.fillStyle = '#fff';
    ctx.fillRect(left, top - tile * 0.05, w, tile * 0.42);
    ctx.fillStyle = '#1f2937';
    ctx.fillText(text, left + tile * 0.15, top + tile * 0.25);
  }

  /** 坑洞、陷阱、荊棘、水面；沒有圖的由程式畫，失效的陷阱變平、變淡 */
  private drawObstacle(cell: string, x: number, y: number, used: boolean): void {
    const { ctx, tile } = this;
    if (cell === '*' && this.drawFlat('thorns', x, y - tile * 0.1)) return;
    if (cell === '^' && this.drawFlat('trap', x, y, used)) return;
    if (cell === 'o' && this.drawFlat('pit', x, y)) return;
    if (cell === '~') {
      ctx.fillStyle = '#5aa9d6';
      ctx.fillRect(x - tile / 2, y - tile * 0.6, tile + 1, tile + 1);
      ctx.strokeStyle = '#d6eefa';
      ctx.lineWidth = tile / 28;
      for (const [dx, dy] of [[-0.16, -0.3], [0.14, 0], [-0.12, 0.26]] as const) {
        ctx.beginPath();
        ctx.moveTo(x + (dx - 0.2) * tile, y + dy * tile);
        ctx.quadraticCurveTo(x + (dx - 0.1) * tile, y + (dy - 0.09) * tile, x + dx * tile, y + dy * tile);
        ctx.quadraticCurveTo(x + (dx + 0.1) * tile, y + (dy + 0.09) * tile, x + (dx + 0.2) * tile, y + dy * tile);
        ctx.stroke();
      }
      return;
    }
    if (cell === 'o') {
      ctx.fillStyle = '#2b2118';
      ctx.beginPath();
      ctx.ellipse(x, y, tile * 0.4, tile * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (cell === '^' || cell === '*') {
      ctx.fillStyle = used ? '#a3b18a' : cell === '^' ? '#64748b' : '#3f6b2a';
      const height = used ? 0.05 : 0.2;
      for (const dx of [-0.26, 0, 0.26]) {
        ctx.beginPath();
        ctx.moveTo(x + (dx - 0.13) * tile, y + tile * 0.2);
        ctx.lineTo(x + dx * tile, y + tile * (0.2 - height * 2));
        ctx.lineTo(x + (dx + 0.13) * tile, y + tile * 0.2);
        ctx.fill();
      }
    }
  }

  /** 掉在坑洞裡時，坑洞前緣遮住腳 */
  private clipToPit(x: number, y: number): void {
    const { ctx, tile } = this;
    ctx.beginPath();
    ctx.rect(x - tile * 2, y - tile * 4, tile * 4, tile * 4);
    // 有圖時依圖中洞口的大小
    const pit = this.props.pit?.[0];
    const [rx, ry] = pit ? [pit.width * PIT_HOLE, (pit.height ?? pit.width) * PIT_HOLE] : [0.4, 0.28];
    ctx.moveTo(x + tile * rx, y);
    ctx.ellipse(x, y, tile * rx, tile * ry, 0, 0, Math.PI);
    ctx.clip();
  }

  private topOf(e: StageEntity, look: Look): number { return topOf(e, look, this.enemySprites[look]?.info); }

  private drawHealth(e: StageEntity, look: Look, x: number, y: number, size: number, below = false): void {
    const { ctx } = this;
    const tile = this.tile * size;
    const top = below ? y + tile * 0.04 : y - tile * this.topOf(e, look);
    ctx.fillStyle = '#1f2937';
    // 同格時留出間隔，才分得出是誰的生命條
    const width = tile * (size < 0.95 ? 0.56 : 0.7);
    ctx.fillRect(x - width / 2, top, width, tile * 0.08);
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(x - width / 2, top, (width * e.health) / e.maxHealth, tile * 0.08);
  }

  /** 觀察過的敵人，名字寫在血條上方；同格時縮小，撲擊時碰到別的名字就往上讓開。由下往上依序寫 */
  private drawNames(names: { name: string; x: number; bar: number; size: number }[]): void {
    const used: { left: number; right: number; bottom: number }[] = [];
    const height = this.tile * 0.2;
    for (const { name, x, bar, size } of names.sort((a, b) => b.bar - a.bar)) {
      const half = this.nameWidth(name, size) / 2;
      let bottom = bar;
      for (let hit; (hit = used.find((u) => x - half < u.right && x + half > u.left && Math.abs(bottom - u.bottom) < height));) bottom = hit.bottom - height - 0.5; // 多讓一點，小數誤差才不會一直算成重疊
      used.push({ left: x - half, right: x + half, bottom });
      this.drawName(name, x, bottom);
    }
  }

  /** 設定名字的字級，傳回寬度 */
  private nameWidth(name: string, size: number): number {
    const { ctx, tile } = this;
    const room = tile * (size < 0.95 ? 0.48 : 2);
    const font = (pixels: number) => { ctx.font = `bold ${pixels}px "Microsoft JhengHei", "Noto Sans TC", sans-serif`; };
    font(tile * 0.19);
    const width = ctx.measureText(name).width;
    if (width > room) font(tile * 0.19 * (room / width));
    return Math.min(width, room);
  }

  private drawName(name: string, x: number, bottom: number): void {
    const { ctx, tile } = this;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.lineWidth = tile * 0.045;
    ctx.strokeStyle = '#1f2937';
    ctx.strokeText(name, x, bottom - tile * 0.05);
    ctx.fillStyle = '#fff3d0';
    ctx.fillText(name, x, bottom - tile * 0.05);
    ctx.restore();
  }

  /** 角色離地越高，陰影越小、越淡，但位置不變 */
  private drawShadow(e: StageEntity, look: Look, remains: number, scale: number): void {
    if (e.height < 0) return; // 掉在坑洞裡
    const { ctx, tile } = this;
    const lift = Math.min(1, e.height / 2);
    const size = scale * (e.kind === 'hero' ? 1 : 1.2 - hopHeight(e, this.enemySprites[look].info.hop)) * (1 - lift * 0.4);
    ctx.fillStyle = `rgba(20, 30, 25, ${0.35 * remains * (1 - lift * 0.4)})`;
    ctx.beginPath();
    ctx.ellipse((e.x + 0.5) * tile, (e.y + GROUND_LINE) * tile, tile * 0.32 * size, tile * 0.11 * size, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  /** 倒下時離手的武器與盾，掉在身邊的地上 */
  private drawFallen(x: number, y: number, facing: Direction, age: number): void {
    if (age < LET_GO.at) return; // 還拿在手上
    const { ctx, tile } = this;
    const { heightInTiles, frameHeight } = this.sprite.info;
    const t = Math.min(1, (age - LET_GO.at) / LET_GO.ticks);
    const high = 0.45 * (1 - t * t) * tile;
    const scale = (heightInTiles / frameHeight) * tile;
    const side = facing === 'left' ? -1 : 1;
    for (const slot of ['shield', 'sword'] as const) {
      const item = this.equipped[slot];
      if (!item) continue;
      const flat = item.slot === 'shield';
      ctx.save();
      ctx.translate(x + side * (slot === 'shield' ? 0.5 : -0.12) * tile, y + (slot === 'shield' ? -0.04 : 0.09) * tile - high);
      ctx.scale(side * scale, scale * (flat || item.upright ? 1 - 0.5 * t : 1)); // 盾與弓平放在地上
      if (!flat) ctx.rotate(((54 + 42 * t) * Math.PI) / 180);
      ctx.drawImage((flat && item.images.down) || item.images.right, -item.grip.x, -item.grip.y);
      ctx.restore();
    }
  }

  /** 箭離開弓的位置：從腳底往前、往上幾格 */
  private releaseOf(level: LevelData, e: StageEntity): Cell | undefined {
    const { info } = e.kind === 'hero' ? this.sprite : this.enemySprites[lookOf(level, e.id)];
    const { anchor, frameWidth, frameHeight, heightInTiles } = info;
    const release = e.kind === 'hero' ? this.sprite.clip('shoot', e.facing).release : info.release;
    if (!release) return undefined;
    const scale = (heightInTiles / frameHeight) * (e.kind === 'hero' ? 1 : scaleOf(level, e.id));
    const forward = (release.x - anchor.x * frameWidth) * scale;
    return [e.facing === 'left' ? -forward : forward, (anchor.y * frameHeight - release.y) * scale];
  }

  /** 出招與受傷的圖依演出播放：瞬間攻擊被閃過時，敵人的狀態會立刻轉為破綻，仍要看得到撲擊 */
  private drawEnemy(level: LevelData, e: StageEntity, x: number, y: number, seconds: number, age: number, moment?: Moment): void {
    const { ctx } = this;
    const sprite = this.enemySprites[lookOf(level, e.id)];
    let [action, elapsed]: [string, number] = [e.action, age];
    const scale = (moment?.sizes.get(e.id) ?? 1) * scaleOf(level, e.id);
    let size = scale;
    const charged = sprite.info.charged ?? CHARGED.scale;
    const { slam } = sprite.info.animations; // 有砸地圖的敵人，重擊用自己的動作，不放大也不抖動
    let heat: number | undefined;
    // 只有向右的圖；上下移動時面向右
    const facing = e.facing === 'left' ? 'left' : 'right';
    if (e.health > 0 && (action === 'prepare' || action === 'charge')) {
      const speed = ENEMY_SPEEDS[level.enemies.find((n) => n.id === e.id)?.speed ?? 'normal'];
      const progress = Math.min(1, age / (action === 'charge' ? CHARGE : speed).prepareTicks);
      // 攻擊越快，預備動作也播得越快
      elapsed = Math.min(1, progress / PREPARED) * (sprite.clip('prepare', facing).ticks ?? 0);
      if (action === 'charge' && slam) {
        elapsed = age;
        heat = progress;
        drawChargeGlow(ctx, x, y - this.tile * 0.5 * (sprite.info.bulk ?? 1), this.tile * (sprite.info.bulk ?? 1), progress);
        // 出招前舉到最高，砸到地的那一步剛好是出招的時刻
        const clip = slam.right!;
        const step = clip.ticks! / (clip.order?.length ?? clip.frames);
        const left = CHARGE.prepareTicks - age;
        if (left < clip.hitStep! * step) [action, elapsed] = ['slam', clip.hitStep! * step - left];
      } else if (action === 'charge') {
        action = 'prepare';
        size += scale * (charged - 1) * progress;
        x += Math.sin(age * 4) * CHARGED.shake * progress * this.tile;
        const bulk = sprite.info.bulk ?? 1;
        drawChargeGlow(ctx, x, y - this.tile * 0.5 * bulk, this.tile * bulk, progress);
      }
    }
    for (const f of moment?.effects ?? []) {
      if (f.id !== e.id || e.health <= 0) continue;
      if (f.kind === 'strike') {
        if (f.strong && slam) {
          const clip = slam.right!;
          [action, elapsed] = ['slam', (clip.hitStep! * clip.ticks!) / (clip.order?.length ?? clip.frames) + f.age];
          break;
        }
        if (f.strong) size = scale * (charged - (charged - 1) * f.progress);
        if (f.age < LUNGE_TICKS) { [action, elapsed] = ['attack', f.age]; break; }
      }
      if (f.kind === 'hit' && f.age < HURT_TICKS) [action, elapsed] = ['hurt', f.age];
    }
    const clip = sprite.clip(action, facing);
    // 待機的起點各自錯開；走路圖不搭配彈跳時也錯開
    const phase = phaseOf(e.id);
    const steady = scaleOf(level, e.id); // 腳步依平常的大小計算；擠在一起縮小或蓄力放大時不變，才不會跳格
    const distance = (clip.stride ? e.walked ?? e.travelled : e.travelled) + (sprite.info.hop ? 0 : phase * sprite.cycleLength(clip, steady));
    const time = seconds + (clip.fps ? (phase * clip.frames) / clip.fps : 0);
    const frame = sprite.frameAt(clip, time, distance, elapsed, steady);
    sprite.draw(ctx, clip, frame, x, y, this.tile * size, facing, this.foeHeld[lookOf(level, e.id)]);
    if (!clip.lights) return;
    const { eyes, gem, glow } = clip.lights;
    const at = (point: { x: number; y: number }) => { const [dx, dy] = sprite.offsetOf(clip, point, facing); return [x + dx * this.tile * size, y + dy * this.tile * size]; };
    heat ??= clip.lights.heat?.[frame] ?? 0;
    drawEyes(ctx, eyes[frame]!.map(at), glow[frame]!, this.tile * size, heat);
    if (gem) drawEyes(ctx, [at(gem[frame]!)], glow[frame]! * (0.6 + 0.4 * heat), this.tile * size, heat, 0.18 + 0.2 * heat);
  }

  /** 迷霧：勇者身邊與照明的範圍內看得清楚 */
  private drawFog(hero: StageEntity, lights: Cell[]): void {
    const { width, height } = this.canvas;
    const { tile } = this;
    this.fog ??= new OffscreenCanvas(width, height);
    const fog = this.fog.getContext('2d')!;
    fog.globalCompositeOperation = 'source-over';
    fog.clearRect(0, 0, width, height);
    fog.fillStyle = '#000';
    fog.fillRect(0, 0, width, height);
    fog.globalCompositeOperation = 'destination-out';
    for (const [x, y, range] of [[hero.x, hero.y, FOG_SIGHT], ...lights.map(([lx, ly]) => [lx, ly, LIGHT_RANGE] as const)] as const) {
      const [cx, cy, radius] = [(x + 0.5) * tile, (y + 0.5) * tile, (range + 0.2) * tile];
      const hole = fog.createRadialGradient(cx, cy, range * tile, cx, cy, radius);
      hole.addColorStop(0, '#000');
      hole.addColorStop(1, 'rgba(0, 0, 0, 0)');
      fog.fillStyle = hole;
      fog.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    }
    this.ctx.drawImage(this.fog, 0, 0);
  }

  /** 拿著劍；弓與法杖不算 */
  private get holdsSword(): boolean { return this.equipped.sword !== undefined && !this.equipped.sword.upright; }
  /** 高高舉起劍的姿勢：正面揮劍的第一格，劍朝正上方；沒有劍時舉起手 */
  private raisedClip(): { clip: Clip; facing: Direction } {
    const facing = 'down' as const;
    if (!this.holdsSword) return { clip: this.sprite.clip('pickup', facing), facing };
    const clip = this.sprite.clip('attack', facing);
    return { clip: { ...clip, mounts: { ...clip.mounts, sword: clip.mounts?.sword?.map((m) => m && { ...m, angle: 0 }) } }, facing };
  }

  /** 還藏著的錢袋與寶箱在哪些格子 */
  private secretsOf(level: LevelData, ground: Ground): Cell[] {
    const is = (x: number, y: number) => ([cx, cy]: Cell) => cx === x && cy === y;
    const found = ground.found?.map(({ cell }) => cell) ?? [];
    return [
      ...(level.coins ?? []).filter(({ x, y, hidden }) => hidden && ![...found, ...level.takenCoins ?? []].some(is(x, y))),
      ...(level.chests ?? []).filter(({ id, x, y, hidden }) => hidden && !level.openedChests?.includes(id) && !found.some(is(x, y))),
    ].map(({ x, y }): Cell => [x, y]);
  }

  private inFog(e: { x: number; y: number }, hero: StageEntity, lights: Cell[]): boolean {
    return Math.abs(e.x - hero.x) + Math.abs(e.y - hero.y) > FOG_SIGHT && lights.every(([x, y]) => Math.abs(e.x - x) + Math.abs(e.y - y) > LIGHT_RANGE);
  }

  /** 系統要求減少動態時，泛紅固定不變 */
  private get still(): boolean { return matchMedia('(prefers-reduced-motion: reduce)').matches; }

  /** 正在砸地的敵人，以及砸到地幾刻了 */
  private slamOf(level: LevelData, moment?: Moment): (Moment['effects'][number] & { reach: number }) | undefined {
    for (const f of moment?.effects ?? []) {
      if (f.kind !== 'strike' || !f.strong) continue;
      const { info } = this.enemySprites[lookOf(level, f.id)];
      if (info.animations.slam) return { ...f, reach: info.bulk ?? 1 };
    }
    return undefined;
  }

  /** 鏡頭拉近時不露出畫面以外的地方；bulk 為場上最大的體型，特別高大時少拉近一點、看高一點 */
  private aim({ camera: { zoom: close, x, y }, shake }: Moment, inset: number, bulk: number, adjust: (auto: View) => View): void {
    const tall = Math.max(0, bulk - 1.45);
    const zoom = 1 + (close - 1) / (1 + tall * 1.4);
    const { width, height } = this.canvas;
    const clamp = (center: number, size: number) => Math.min(0, Math.max(size - size * zoom, size / 2 - center * zoom));
    const view = adjust({
      zoom,
      x: clamp((x + 0.5 + shake.x) * this.tile, width),
      y: clamp((y + inset + GROUND_LINE - 0.55 - tall * 1.2 + shake.y) * this.tile, height),
    });
    this.ctx.translate(view.x, view.y);
    this.ctx.scale(view.zoom, view.zoom);
  }

  /** seconds 只供待機等循環動作使用，與遊戲進度無關；moment 為戰鬥演出，沒有時畫平時的畫面；adjust 換成玩家自己縮放的視角 */
  draw(level: LevelData, states: StageEntity[], seconds: number, moment?: Moment, ground: Ground = NO_CHANGE, adjust: (auto: View) => View = (auto) => auto): void {
    const { ctx, tile } = this;
    this.optionalChests.length = 0;
    if (this.waiting) return ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const bulkOf = (e: StageEntity) => (e.kind === 'hero' ? 1 : this.enemySprites[lookOf(level, e.id)].info.bulk ?? 1);
    const rock = level.chaser === 'boulder' ? states.find(e => e.id === CHASER) : undefined;
    const entities = states.filter((e) => e !== rock && e.action !== 'hidden' && !(e.kind==='enemy' && e.unseen)).map((e) => {
      const offset = moment?.offsets.get(e.id);
      // 停在裝備寶箱旁邊打開
      if (e.kind === 'hero' && ground.beside) return { ...e, x: e.x + ground.beside[0] + (offset?.x ?? 0), y: e.y + ground.beside[1] + (offset?.y ?? 0) };
      return offset ? { ...e, x: e.x + offset.x, y: e.y + offset.y } : e;
    });
    const slam = this.slamOf(level, moment);
    ctx.save();
    if (slam && slam.age < SLAM.shake && !this.still) { // 沒有拉近也要震；先鋪一張不動的背景，邊緣才不會露空
      if (this.background) ctx.drawImage(this.background, 0, 0, this.canvas.width, this.canvas.height);
      const reach = SLAM.reach * tile * (1 - slam.age / SLAM.shake);
      ctx.translate(Math.sin(slam.age * 2.6) * reach * 0.6, Math.cos(slam.age * 3.4) * reach);
    }
    if (moment) this.aim(level.fog ? { ...moment, camera: { zoom: 1, x: 0, y: 0 }, shake: { x: 0, y: 0 } } : this.still ? { ...moment, shake: { x: 0, y: 0 } } : moment, level.topInset ?? 0, Math.max(...entities.map(bulkOf)), adjust);
    const inset = (level.topInset ?? 0) * tile;
    ctx.translate(0, inset);
    const view = ctx.getTransform();
    const hero = entities.find((e) => e.kind === 'hero');
    this.foes = [];
    const inHand: (() => void)[] = []; // 高舉的東西最後才畫
    const names: Parameters<Stage['drawNames']>[0] = [];
    if (this.background) {
      ctx.drawImage(this.background, 0, -inset, this.canvas.width, this.canvas.height);
      if (level.marks === 'goal') { if (!level.gearChest) this.drawGoal(level.goal, seconds); }
      else if (level.marks === 'things') this.drawThings(level, ground.spent, seconds, ground.alarm != null);
      else if (level.marks) this.drawMarks(level, ground.spent, seconds);
    }
    else this.drawGrid(level, ground.spent);
    const alarmed = level.alarmed || ground.alarm != null;
    for (const [x, y] of level.lamps ?? []) {
      const lamp = this.props.lamp?.[0];
      if (lamp) ctx.drawImage(alarmed ? lamp.opened : lamp.image, x * tile - (lamp.width * tile) / 2, y * tile - (lamp.width * tile) / 2, lamp.width * tile, lamp.width * tile);
    }
    this.drawPlatforms(level, ground);
    // 側面的刺會伸到隔壁格，等地面都畫好再畫；背景圖裡不畫刺牆
    for (const { cell: [x, y], prop } of this.looksOf(level).walls) this.drawProp(prop, prop.image, x, y + 0.98, 0.42);
    this.drawCoins(level, ground, seconds);
    const pouches: (() => void)[] = [];
    this.drawDrops(ground.drops, level, pouches);
    for (const [x, y] of ground.revealed) {
      const used = ground.spent.some(([sx, sy]) => sx === x && sy === y);
      const falling = hero?.action === 'fall' && hero.x === x && hero.y === y;
      this.drawObstacle(falling ? 'o' : '^', (x + 0.5) * tile, (y + 0.6) * tile, used);
    }

    for (const [x, y] of ground.placed) {
      if (!this.drawFlat('ownTrap', (x + 0.5) * tile, (y + 0.6) * tile)) drawOwnTrap(ctx, (x + 0.5) * tile, (y + 0.7) * tile, tile);
    }

    this.looksOf(level).chests.forEach(({ cell: [x, y], prop }, i) => {
      const { id, niche, hidden } = level.chests![i]!;
      const wall = niche && this.props[niche === 'tower' ? 'nicheTower' : 'niche']?.[0];
      if (wall) ctx.drawImage(wall.image, (x + 0.5 - wall.width / 2) * tile, (y - NICHE_TOP) * tile, wall.width * tile, wall.width * tile);
      const opened = level.openedChests?.includes(id) || ground.opened.some(([ox, oy]) => ox === x && oy === y);
      const showing = hidden && !opened ? ground.found?.find(({ cell }) => cell[0] === x && cell[1] === y) : null;
      if (showing === undefined) return; // 還藏著
      if (!opened && /^v1-(09c-5|10b|13[a-e])$/.test(level.id) && level.chests![i]!.lock !== 'magic') {
        const size = tile * 0.78;
        const left = (x + 0.11) * tile * view.a + view.e;
        const bottom = (y + GROUND_LINE) * tile * view.d + view.f;
        this.optionalChests.push({ id, name: '要用鑰匙打開，不開也能過關', left, right: left + size * view.a, top: bottom - size * view.d, bottom });
      }
      const grow = showing && !this.still ? Math.min(1, 0.3 + showing.age * 0.14) + 0.18 * Math.sin(Math.min(1, showing.age / 9) * Math.PI) : 1;
      ctx.save();
      ctx.translate((x + 0.5) * tile, (y + GROUND_LINE) * tile);
      ctx.scale(grow, grow);
      ctx.translate(-(x + 0.5) * tile, -(y + GROUND_LINE) * tile);
      this.drawProp(prop, opened ? prop.opened : prop.image, x, y + (level.chests![i]!.look ? PIGGY_LINE : GROUND_LINE), level.chests![i]!.look ? 0.5 : 0.36);
      ctx.restore();
    });

    for (const cell of this.secretsOf(level, ground)) {
      if (level.fog && hero && this.inFog({ x: cell[0], y: cell[1] }, hero, ground.lights)) continue;
      drawGlint(ctx, tile, cell, seconds, this.still);
    }

    const gear = level.gearChest && this.props.gearChest[0];
    if (gear) {
      const { x, y } = level.goal;
      this.drawProp(gear, (level.guardedChest ? (ground.unlock?.age??0)>=16 : level.gearOpened) || (ground.gear && ground.gear.age >= OPENING.lid) ? gear.opened : gear.image, x, y + GROUND_LINE, 0.36);
    }

    // 倒下的敵人逐漸消失
    const ageOf = (e: StageEntity) => moment?.ages.get(e.id) ?? 0;
    const remains = (e: StageEntity) => (e.kind === 'enemy' && e.health <= 0 && e.action !== 'surrender' && !this.enemySprites[lookOf(level, e.id)].info.stays ? Math.min(1, Math.max(0, (DEFEAT.stay - ageOf(e)) / DEFEAT.fade)) : e.fade ?? 1);
    // 陰影先畫，才不會蓋住其他角色
    const sizeOf = (e: StageEntity) => (moment?.sizes.get(e.id) ?? 1) * scaleOf(level, e.id) * bulkOf(e);
    for (const e of entities) this.drawShadow(e, lookOf(level, e.id), remains(e), sizeOf(e));

    const prize = this.extra?.prize;
    const box = this.props.chest[0];
    if (prize && box) this.drawProp(box, prize.opened ? box.opened : box.image, prize.cell[0], prize.cell[1] + GROUND_LINE, 0.36);
    this.extra?.under(ctx, tile, seconds);
    if (this.guest) {
      const { sprite, equipped, path: { from, to }, start } = this.guest;
      const t = Math.max(0, Math.min(1, (seconds - start) / 0.85));
      const x = from[0] + t * (to[0] - from[0]);
      const y = from[1] + t * (to[1] - from[1]);
      const facing = t < 1 ? 'right' : 'left';
      const clip = sprite.clip(t < 1 ? 'walk' : 'idle', facing);
      ctx.save();
      ctx.globalAlpha *= Math.min(1, t * 3);
      sprite.draw(ctx, clip, sprite.frameAt(clip, seconds, t), (x + 0.5) * tile, (y + GROUND_LINE) * tile, tile, facing, equipped);
      ctx.restore();
    }
    if (level.npc) this.drawNpc(level.npc, ground.gear !== undefined);
    // 依地面位置排序，較下方的角色蓋住較上方的角色；同一排時高大的在後面，才不會擋住勇者
    const visible = (e: StageEntity) => !level.fog || !hero || e.kind === 'hero' || !this.inFog(e, hero, ground.lights);
    if (rock && this.boulder) {
      const radius = tile * 0.96;
      ctx.save();
      ctx.translate((rock.x + 0.5) * tile, (rock.y + GROUND_LINE) * tile);
      ctx.fillStyle = 'rgba(45, 23, 10, .38)';
      ctx.beginPath();
      ctx.ellipse(0, 0, radius * .84, radius * .19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.translate(0, -radius);
      ctx.rotate(rock.x * tile / radius);
      ctx.drawImage(this.boulder, -radius, -radius, radius * 2, radius * 2);
      ctx.restore();
    }
    for (const e of entities.filter(visible).sort((a, b) => a.y - b.y || bulkOf(b) - bulkOf(a))) {
      const x = (e.x + 0.5) * tile;
      const y = (e.y + GROUND_LINE - e.height) * tile;
      if (e.kind === 'hero') {
        if (!this.sprite.ready) continue; // 剛開啟網頁就進關卡，人物圖還在載入
        const { held, opening } = ground;
        let facing: Direction = e.action === 'dead' && e.facing === 'up' ? 'down' : e.facing; // 倒下沒有背面的圖
        let [action, elapsed]: [string, number] = [e.action === 'dead' ? 'down' : e.action, ageOf(e)];
        // 站著時才做開箱與拾取的動作；邊走邊撿時，東西飛到頭上
        if (e.action === 'idle' && opening !== undefined) [action, elapsed] = ['open', opening];
        else if (e.action === 'idle' && held) [action, elapsed] = ['pickup', held.age + (held.kind === 'chest' || held.kind === 'gear' ? HOLD.inHand : 0)];
        else if (CAN_WINCE.includes(e.action)) {
          const hurt = moment?.effects.findLast((f) => f.id === e.id && f.kind === 'hurt' && f.age < HURT_TICKS);
          if (hurt) [action, elapsed] = ['hurt', hurt.age];
        }
        let clip = this.sprite.clip(action, facing);
        // 舉著盾，擋下後停頓時也還舉著；沒拿盾的護盾咒沿用站姿
        const guard = this.equipped.shield?.slot === 'shield' ? moment?.guard : undefined;
        const raising = guard !== undefined && this.sprite.clip('block', facing).raised !== undefined;
        if (raising) clip = this.sprite.clip('block', facing);
        // 四個方向都有揮劍圖；說明檔缺少某方向時，才以轉動劍代替
        const swing = e.action === 'attack' && !clip.ticks ? swordSwing(ageOf(e)) : 0;
        if (swing) clip = { ...clip, mounts: { ...clip.mounts, sword: clip.mounts?.sword?.map((m) => m && { ...m, angle: m.angle + swing }) } };
        // 有施法圖的職業：舉起法杖等著，技能發出那一刻才揮出去
        const thrown = moment?.thrown !== undefined && (action === 'idle' || (e.action === 'cast' && ageOf(e) >= moment.thrown)) ? moment.thrown : undefined;
        const spell = e.action === 'cast' || thrown !== undefined ? this.sprite.clip('cast', e.facing) : null;
        if (spell?.point) clip = spell;
        ctx.save();
        if (rock) {
          const crush = Math.max(0, Math.min(1, (rock.x - e.x + .82) / .82));
          ctx.translate(x, y);
          ctx.scale(1 + .52 * crush, 1 - .86 * crush);
          ctx.translate(-x, -y);
        }
        ctx.globalAlpha = remains(e) * (e.unseen ? 0.45 : 1); // 敵人找不到的時候變淡
        if (e.action === 'fall') { // 掉下深谷：越來越小，漸漸看不見
          const t = Math.min(1, -e.height / DEEP);
          ctx.globalAlpha = 1 - t;
          const [px, py] = [x, (e.y + GROUND_LINE) * tile];
          if (level.fatalTraps?.some(({cell})=>cell[0]===e.x && cell[1]===e.y)) this.clipToPit(px,(e.y+.6)*tile);
          ctx.translate(px, py + tile * 0.5 * t);
          ctx.scale(1 - 0.6 * t, 1 - 0.6 * t);
          this.sprite.draw(ctx, this.sprite.clip('hurt', facing), 0, 0, 0, tile, facing, this.equipped);
          ctx.restore();
          continue;
        }
        if (e.height < 0) this.clipToPit((e.x + 0.5) * tile, (e.y + 0.6) * tile);
        if (e.boosted) drawBoost(ctx, x, y, tile, seconds);
        if (e.action === 'cast') drawCasting(ctx, x, y, tile, ageOf(e));
        if (e.raised) ({ clip, facing } = this.raisedClip());
        const frame = e.raised ? (clip.ticks && this.holdsSword ? 0 : clip.frames - 1) : raising ? guard : spell?.point ? this.sprite.castFrame(spell, ageOf(e), thrown) : e.action === 'jump' ? Math.floor(e.jumpPose) : this.sprite.frameAt(clip, seconds, e.travelled, elapsed);
        const taking = action === 'open' ? held ?? { kind: level.gearChest && ground.gear ? 'gear' as const : 'chest' as const, cell: [e.x, e.y] as Cell, age: 0 } : held;
        const point = action === 'open' || action === 'pickup' ? clip.itemAt?.[frame] : undefined;
        const [dx, dy] = point && frame >= (clip.item ?? 0) ? this.sprite.offsetOf(clip, point, facing) : [0, 0];
        const hand: Cell | undefined = dx || dy ? [x + dx * tile, y + dy * tile] : undefined;
        const show = () => { if (taking && !ground.empty && (hand || action !== 'open')) this.drawHeld(taking, e, hand, action === 'pickup'); };
        const behind = hand && clip.itemBehind?.[frame];
        if (behind) show();
        else inHand.push(show);
        this.sprite.draw(ctx, clip, frame, x, y, tile, facing, this.equipped, e.raised ? this.extra?.shine : null);
        if (e.action === 'dead') this.drawFallen(x, y, facing, ageOf(e));
        if (e.action === 'drinkHealth' || e.action === 'drinkMana') drawBottle(ctx, x, y - tile * 0.95, tile, ageOf(e), e.action === 'drinkHealth' ? '#e0384a' : '#3f7fe8');
        if (e.action === 'block' && !this.equipped.shield) drawBarrier(ctx, x, y - tile * 0.6, tile);
        ctx.restore();
      } else {
        const age = ageOf(e);
        const size = tile * sizeOf(e);
        const named = nameOf(level, e) ? tile * NAME_HEIGHT : 0;
        ctx.globalAlpha = remains(e);
        this.drawEnemy(level, e, x, y - hopHeight(e, this.enemySprites[lookOf(level, e.id)].info.hop) * tile, seconds, age, moment);
        ctx.globalAlpha = 1;
        if (e.action === 'frozen' && e.health > 0) drawIce(ctx, x, y, size, age);
        if (moment && e.health > 0 && e.action === 'prepare') drawWarning(ctx, x + size * 0.42, y - size * 0.42, size, age);
        if (moment && e.health > 0 && e.action === 'charge') drawCaption(ctx, '蓄力！', x, Math.max(y - size * 1.85, tile * 0.55 - view.f / view.d), size, age); // 高大的敵人站在上排時，字也不超出畫面
        if (moment ? e.action === 'alert' : e.alerted !== undefined) drawWarning(ctx, x, y - size * (this.topOf(e, lookOf(level, e.id)) + 0.08) - named, size, e.alerted ?? age, '#fff');
        if (moment && e.health > 0 && e.action === 'opening') drawStars(ctx, x, y - size * 0.72, size, age);
      }
      if (level.enemies.length > 0 && (e.health > 0 || !moment) && e.fade !== 0 && e.action !== 'surrender' && !e.calm) this.drawHealth(e, lookOf(level, e.id), x, y, sizeOf(e), underChest(level, e, moment));
      const bar = y - tile * sizeOf(e) * this.topOf(e, lookOf(level, e.id));
      const name = nameOf(level, e);
      const top = bar - (name ? tile * NAME_HEIGHT : 0);
      if (name) {
        names.push({ name, x, bar, size: sizeOf(e) }); // 最後才寫，不會被前面的敵人蓋住
        const half = tile * 0.42 * sizeOf(e);
        if (e.inspected && (!level.fog || !hero || !this.inFog(e, hero, ground.lights))) {
          this.foes.push({ id: e.id, name, left: (x - half) * view.a + view.e, right: (x + half) * view.a + view.e, top: top * view.d + view.f, bottom: (y + tile * 0.08) * view.d + view.f });
        }
      }
      const note = (moment ? null : e.note) ?? (e.action === 'opening' ? '破綻' : null);
      if (note) {
        ctx.font = `bold ${tile * 0.26}px "Microsoft JhengHei", "Noto Sans TC", sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.lineWidth = tile * 0.05;
        ctx.strokeStyle = '#fff';
        ctx.strokeText(note, x, top - tile * 0.08);
        ctx.fillStyle = note.startsWith('-') ? '#b91c1c' : '#1d4ed8';
        ctx.fillText(note, x, top - tile * 0.08);
        ctx.textAlign = 'start';
      }
      if (e.say) this.drawSaying(e.say, x, top);
    }
    this.extra?.over(ctx, tile, seconds);
    if (level.npc && ground.reply) this.drawSaying(ground.reply, (level.npc.x + 0.5) * tile, (level.npc.y + GROUND_LINE - NPC_HEIGHT - 0.4) * tile);
    // 錢袋在倒地者之上，高舉的物品和名牌仍在最前方。
    for (const draw of pouches) draw();
    if(level.guardedChest){
      const {unlock,bubble}=ground;
      const x=(level.goal.x+.5)*tile,y=(level.goal.y+.56)*tile;
      const t=Math.min(1,(unlock?.age??0)/16);
      if(t<1){
        ctx.save();ctx.translate(x,y);ctx.scale(tile/100,tile/100);
        ctx.strokeStyle='#381e12';ctx.lineWidth=15;ctx.beginPath();ctx.arc(0,-9,13,Math.PI,2*Math.PI);ctx.stroke();
        ctx.strokeStyle='#ffe498';ctx.lineWidth=8;ctx.stroke();
        const gold=ctx.createLinearGradient(0,-10,0,25);
        gold.addColorStop(0,'#fff8ab');gold.addColorStop(.5,'#f7b62d');gold.addColorStop(1,'#c56912');
        ctx.lineWidth=4;ctx.strokeStyle='#502912';ctx.fillStyle=gold;
        ctx.beginPath();ctx.roundRect(-22,-10,44,34,6);ctx.fill();ctx.stroke();
        ctx.fillStyle='#431e15';ctx.beginPath();ctx.arc(0,2,5,0,Math.PI*2);ctx.fill();ctx.fillRect(-3,4,6,11);ctx.restore();
        if(unlock && this.chestKey){
          const [a,b]=unlock.from;
          const kx=(a+.5)*tile*(1-t)+x*t,ky=(b+.35)*tile*(1-t)+y*t-tile*1.4*Math.sin(t*Math.PI);
          ctx.drawImage(this.chestKey,kx-.32*tile,ky-.32*tile,.64*tile,.64*tile);
        }
      }
      if(bubble)this.drawSaying(bubble.text,(bubble.from[0]+.5)*tile,(bubble.from[1]-.68)*tile);
    }
    for (const draw of inHand) draw();
    this.drawNames(names);
    if (moment) {
      for (const e of moment.events) drawEvent(ctx, e, tile, GROUND_LINE, this.arrow, e.kind === 'arrow' ? this.releaseOf(level, entities.find((n) => n.id === (e.by ?? 'hero'))!) : undefined);
      if (slam) {
        const side = slam.direction === 'left' ? -1 : slam.direction === 'right' ? 1 : 0;
        const down = slam.direction === 'down' ? 0.5 : slam.direction === 'up' ? -0.5 : 0.08;
        drawDust(ctx, (slam.x + 0.5 + side * SLAM.front) * tile, (slam.y + GROUND_LINE + down) * tile, tile * slam.reach * 0.8, slam.progress);
      }
      for (const f of moment.effects) if (!level.fog || states.some(e => e.id === f.id && visible(e))) drawEffect(ctx, f, (f.x + 0.5) * tile, (f.y + GROUND_LINE) * tile, tile);
      for (const p of moment.popups) {
        const e = states.find((n) => n.id === p.id)!; // 躲進煙霧那一刻仍要看到傷害
        if (!visible(e)) continue;
        const above = (e.action === 'opening' ? 0.42 : 0.1) + (nameOf(level, e) ? NAME_HEIGHT : 0); // 讓開「破綻」兩字
        drawPopup(ctx, p, (e.x + 0.5) * tile, (e.y + GROUND_LINE - this.topOf(e, lookOf(level, e.id)) * sizeOf(e) - above) * tile, tile, -view.f / view.d);
      }
    }
    if (level.fog && hero) this.drawFog(hero, ground.lights);
    if (this.cheer && isOver(this.cheer, seconds)) this.cheer = null;
    if (this.cheer) drawGoldBurst(ctx, tile, this.cheer, seconds, this.still);
    ctx.restore();
    if (this.cheer) drawCheer(ctx, this.cheer, seconds, this.still);
    if (alarmed) drawAlarm(ctx, seconds, this.still);
    if (!moment || level.fog) return;
    drawVignette(ctx, moment.closeness);
    const heavy = moment.effects.find((f) => f.kind === 'hurt' && f.strong);
    if (heavy) {
      ctx.fillStyle = `rgba(230, 30, 20, ${0.45 * (1 - heavy.progress)})`;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }
}
