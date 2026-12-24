/**
 * 確定性遊戲世界（可行性驗證用的最小版本）。
 *
 * - 不依賴瀏覽器、Python、時鐘或亂數；相同關卡與相同指令必得相同結果。
 * - 時間只由「會花時間的指令」推進，每推進一刻（tick）所有角色一起更新。
 *   因此指令返回時，世界已是動作完成後的狀態，學生接著查詢就會得到新值。
 * - 每刻只記錄有變動的角色，供畫面播放。
 */
export const TICKS_PER_SECOND = 20; // 候選值，尚未定案

// ── 時間：1 回合為 1 秒，每個動作都是半回合的倍數（使用者 2026-12-24 裁決） ──
const TURN_TICKS = TICKS_PER_SECOND;
const HALF_TURN = TURN_TICKS / 2;
/** 直走一格；斜走一格為兩倍。勇者與敵人相同 */
const STEP_TICKS = HALF_TURN;
const ATTACK_TICKS = HALF_TURN;
const ATTACK_HIT_TICK = 5;
const SAY_TICKS = TURN_TICKS;
const ATTACK_DAMAGE = 10;
/** 發現勇者後先愣住多久才追 */
const ALERT_TICKS = HALF_TURN;
const ENEMY_DAMAGE = 5;
/** 可視距離與近戰距離，皆為水平格數加垂直格數；可視距離為候選值 */
const SIGHT_RANGE = 6;
const MELEE_RANGE = 1;

// ── 跳躍：蹲低 → 離地 → 落地，只有離地期間能閃避 ──
const JUMP_CROUCH_TICKS = 5;
const JUMP_LAND_TICKS = 5;
const JUMP_HEIGHT = 0.7; // 地圖格，只影響畫面
const JUMP_RANGE = 3;

/** 鞋子決定能用哪一種跳躍，以及離地幾刻 */
const SHOES = {
  normal: { name: '普通鞋', command: 'jumpForward', airTicks: 10 },
  upgraded: { name: '升級鞋', command: 'jumpPosition', airTicks: 10 },
  special: { name: '特殊鞋', command: 'jumpHere', airTicks: 20 },
} as const;
export type Shoes = keyof typeof SHOES;

/**
 * 敵人的攻擊方式，只打得到相鄰的勇者；activeTicks 為出招後幾刻內有效。
 * instant：瞬間攻擊，抓準時機即可躲過。
 * lasting：持續攻擊；留在相鄰格時只有離地較久的特殊鞋能躲過，其他鞋要離開相鄰格。
 */
const ENEMY_ATTACKS = { instant: 1, lasting: HALF_TURN };
const STRIKE_TICKS = HALF_TURN;
/** 敵人的攻擊速度只有這四種（使用者 2026-12-24 裁決）：出招前預備多久、出招後休息多久。有破綻時，休息接在破綻之後 */
export const ENEMY_SPEEDS = {
  normal: { prepareTicks: TURN_TICKS, restTicks: TURN_TICKS },
  strong: { prepareTicks: TURN_TICKS, restTicks: HALF_TURN },
  boss: { prepareTicks: HALF_TURN, restTicks: HALF_TURN },
  extreme: { prepareTicks: HALF_TURN, restTicks: 0 },
};
/** 蓄力重擊的預備與休息（暫定） */
export const CHARGE = { prepareTicks: TURN_TICKS * 2, restTicks: TURN_TICKS * 1.5 };
const NOTE_TICKS = 14;

// ── 破綻與格擋 ──
/** 攻擊被跳起閃過時露出破綻，期間不能行動，受到的傷害加倍 */
const OPENING_TICKS = TURN_TICKS;
const OPENING_DAMAGE_RATE = 2;
/** 格擋成功後停頓，期間受到正常傷害 */
const BLOCK_STAGGER_TICKS = HALF_TURN;
const BLOCK_RAISE_TICKS = 2; // 候選值：舉盾 0.1 秒後才擋得住
const BLOCK_HOLD_TICKS = 28; // 沒有攻擊時，連同舉起共 1.5 回合

/** 影響指令的裝備；劍目前只影響外觀 */
export interface Gear { shoes: Shoes | null; shield: boolean }
const NO_GEAR: Gear = { shoes: null, shield: false };

export type Direction = 'right' | 'left' | 'up' | 'down';
const DELTA: Record<Direction, readonly [number, number]> = {
  right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1],
};

/** 地形規則；各關可在關卡檔的 obstacles 改寫，數值皆為暫定 */
export interface TerrainRule {
  /** pass：可以通過；hold：掉進去後要跳躍才能離開；block：不能通過 */
  enter: 'pass' | 'hold' | 'block';
  /** 走進或跳進這一格扣多少生命；不能通過的地形則是每撞一次扣一次 */
  damage: number;
  /** 觸發一次後失效，變成普通地面 */
  once?: boolean;
  /** 走不過去時，勇者頭上顯示的提示 */
  hint?: string;
}
export type Obstacle = '#' | 'o' | '^' | '*' | '~';
const GROUND: TerrainRule = { enter: 'pass', damage: 0 };
const OBSTACLES: Record<Obstacle, TerrainRule> = {
  '#': { enter: 'block', damage: 0, hint: '前面被擋住了' },
  'o': { enter: 'hold', damage: 20, hint: '掉進坑洞了，要跳躍才能離開' },
  '^': { enter: 'pass', damage: 20, once: true },
  '*': { enter: 'pass', damage: 10 },
  '~': { enter: 'block', damage: 0, hint: '前面是水，過不去' },
};
/** 掉進坑洞的深度（地圖格）；走進坑洞的最後幾刻往下掉，不另外花時間 */
const PIT_DEPTH = 0.35;
const FALL_TICKS = 4;

export interface LevelData {
  id: string;
  name: string;
  /** 整張背景圖的檔名；有背景時不畫格子與終點圈 */
  background?: string;
  /** 每列一個字串：. 地面、# 牆等高的障礙物、o 坑洞、^ 陷阱、* 荊棘、~ 水面；只有 # 會遮住視線、不能跳過 */
  tiles: string[];
  /** 這一關的障礙效果，只寫要改的項目，其餘用預設值 */
  obstacles?: Partial<Record<Obstacle, Partial<TerrainRule>>>;
  hero: { x: number; y: number; health: number };
  enemies: {
    id: string; name: string; health: number;
    /** 巡邏的轉折點；會追擊的敵人守在第一點 */
    patrol: [number, number][];
    /** 看到勇者就追上去攻擊，追丟後走回原位 */
    chase?: boolean;
    attack?: keyof typeof ENEMY_ATTACKS; damage?: number;
    /** 攻擊速度，不填為一般 */
    speed?: keyof typeof ENEMY_SPEEDS;
    /** 蓄力重擊：每幾次一般攻擊後使出一次，以及造成的傷害 */
    charge?: { after: number; damage: number };
  }[];
  goal: { x: number; y: number };
  timeLimitSeconds: number;
  /** 播放時的戰鬥音樂；沒有指定時，有敵人的關卡用輕快版 */
  music?: 'battle_light' | 'battle_heroic';
  /** 畫面上的目標說明，以及逐次打開的提示 */
  objective: string;
  hints: string[];
  starterCode: string;
}

export type Action = 'idle' | 'walk' | 'jump' | 'block' | 'stagger' | 'alert' | 'prepare' | 'charge' | 'attack' | 'opening' | 'say' | 'dead';

/** 畫面播放所需的角色狀態；x、y 可為小數（移動途中） */
export interface EntityState {
  id: string;
  kind: 'hero' | 'enemy';
  name: string;
  x: number;
  y: number;
  /** 離地高度（地圖格）；x、y 永遠是地面位置。大於 0 為離地，小於 0 為掉在坑洞裡 */
  height: number;
  /** 跳躍動作進度：0～2 蹲低、2～5 離地、5～7 落地，整數部分即為第幾格圖 */
  jumpPose: number;
  facing: Direction;
  action: Action;
  health: number;
  maxHealth: number;
  say: string | null;
  /** 頭上短暫顯示的戰鬥結果，例如 MISS */
  note: string | null;
}

/** spent：這一刻失效的陷阱 */
export interface Frame { tick: number; changed: EntityState[]; spent?: Cell }
export type Outcome = 'running' | 'won' | 'lost' | 'timeUp';
export interface CommandRecord { tick: number; line: number; name: string; args: unknown[] }

export class WorldEndedError extends Error {}
/** 訊息直接給學生看，須為繁體中文 */
export class CommandError extends Error {}

export type Cell = [number, number];
/** 正在走的一格，由一格中央走到另一格中央 */
interface Step { from: Cell; to: Cell; ticks: number; total: number }

/** 追擊的敵人：守在原位、追向最後看到勇者的位置、走回原位 */
interface Hunt {
  mode: 'guard' | 'chase' | 'return';
  home: Cell;
  lastSeen: Cell;
  /** 發現勇者後還要愣住幾個半回合 */
  alert: number;
}

/** beside：走到目標旁邊即可；detour：可以繞路 */
interface RouteOptions { beside?: boolean; detour?: boolean }

interface Enemy {
  state: EntityState;
  patrol: Cell[]; next: number;
  step: Step | null;
  hunt: Hunt | null;
  activeTicks: number;
  damage: number;
  speed: (typeof ENEMY_SPEEDS)[keyof typeof ENEMY_SPEEDS];
  charge: { after: number; damage: number } | null;
  /** 上次重擊後已出招幾次 */
  strikes: number;
  /** 從開始預備或露出破綻起經過的刻數 */
  elapsed: number;
  cooldown: number;
  /** 這次出招是否已打中或被擋下、是否曾被跳起躲過 */
  resolved: boolean; dodged: boolean;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const cellOf = (at: { x: number; y: number }): Cell => [Math.round(at.x), Math.round(at.y)];
const gridDistance = (a: Cell, b: Cell) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
const sameCell = (a: Cell, b: Cell) => a[0] === b[0] && a[1] === b[1];
/** 是否占用這一格；走到一半時，離開和進入的兩格都算 */
const occupies = (at: { x: number; y: number }, [x, y]: Cell) => Math.abs(at.x - x) < 1 && Math.abs(at.y - y) < 1;
/** 走這一步會用到的格子；斜走時包含旁邊兩格，避免穿過牆角或其他角色 */
const cellsOfStep = ([x, y]: Cell, to: Cell): Cell[] => (x !== to[0] && y !== to[1] ? [to, [to[0], y], [x, to[1]]] : [to]);
const stepTicks = (from: Cell, to: Cell) => STEP_TICKS * gridDistance(from, to);

export class World {
  readonly level: LevelData;
  readonly gear: Gear;
  tick = 0;
  outcome: Outcome = 'running';
  readonly frames: Frame[] = [];
  readonly commands: CommandRecord[] = [];
  readonly hero: EntityState;
  private readonly enemies: Enemy[];
  /** 盾已舉好，擋得住攻擊 */
  private guarding = false;
  /** 跳躍的落點；敵人不會走進去 */
  private landing: Cell | null = null;
  /** 已失效的陷阱 */
  private readonly spent = new Set<string>();
  private justSpent: Cell | null = null;
  private readonly noteUntil = new Map<EntityState, number>();
  private readonly lastSeen = new Map<string, string>();

  constructor(level: LevelData, gear: Gear = NO_GEAR) {
    this.level = level;
    this.gear = gear;
    this.hero = {
      id: 'hero', kind: 'hero', name: '勇者', x: level.hero.x, y: level.hero.y, height: 0, jumpPose: 0, facing: 'right',
      action: 'idle', health: level.hero.health, maxHealth: level.hero.health, say: null, note: null,
    };
    this.enemies = level.enemies.map((e) => ({
      state: {
        id: e.id, kind: 'enemy', name: e.name, x: e.patrol[0]![0], y: e.patrol[0]![1], height: 0, jumpPose: 0, facing: 'left',
        action: 'idle', health: e.health, maxHealth: e.health, say: null, note: null,
      },
      patrol: e.patrol, next: 1 % e.patrol.length, step: null,
      hunt: e.chase ? { mode: 'guard', home: e.patrol[0]!, lastSeen: e.patrol[0]!, alert: 0 } : null,
      activeTicks: ENEMY_ATTACKS[e.attack ?? 'instant'], damage: e.damage ?? ENEMY_DAMAGE,
      speed: ENEMY_SPEEDS[e.speed ?? 'normal'], charge: e.charge ?? null, strikes: 0, elapsed: 0, cooldown: 0, resolved: false, dodged: false,
    }));
    this.record();
  }

  private tileAt(x: number, y: number): string {
    return this.level.tiles[y]?.[x] ?? '#';
  }

  /** 高的障礙物：遮蔽視線，也不能跳過 */
  isWall(x: number, y: number): boolean {
    return this.tileAt(x, y) === '#';
  }

  private terrainAt(x: number, y: number): TerrainRule {
    const tile = this.tileAt(x, y);
    if (tile === '.' || this.spent.has([x, y].join())) return GROUND;
    const kind = Object.hasOwn(OBSTACLES, tile) ? (tile as Obstacle) : '#';
    return { ...OBSTACLES[kind], ...this.level.obstacles?.[kind] };
  }

  /** 能安全通過：不受傷也不受困。自動接近敵人與敵人移動時只走這種格子 */
  isSafe(x: number, y: number): boolean {
    const { enter, damage } = this.terrainAt(x, y);
    return enter === 'pass' && damage === 0;
  }

  /** 勇者掉在坑洞裡 */
  private get trapped(): boolean { return this.hero.height < 0; }

  private hasEnemy(x: number, y: number): boolean {
    return this.enemies.some((e) => this.holds(e, [x, y]));
  }

  /** 活著的敵人站在這一格，或正要走過這一格 */
  private holds({ state, step }: Enemy, cell: Cell): boolean {
    return state.health > 0 && (occupies(state, cell) || (step !== null && cellsOfStep(step.from, step.to).some((c) => sameCell(c, cell))));
  }

  // ── 查詢：不花遊戲時間，永遠讀取當下狀態 ──
  // 移動途中的角色以目前所在的格子計算，因此學生讀到的座標與距離都是整數。

  entity(id: string): EntityState | null {
    const state = id === 'hero' ? this.hero : this.enemies.find((e) => e.state.id === id)?.state;
    return state ? { ...state, x: Math.round(state.x), y: Math.round(state.y) } : null;
  }

  /** 看得到的敵人中最近的一個；四面八方都看得到，不受面向影響 */
  findEnemy(): EntityState | null {
    let best: EntityState | null = null;
    let bestDistance = Infinity;
    for (const { state } of this.enemies) {
      if (state.health <= 0 || !this.canSee(state)) continue;
      const d = this.distance(state);
      if (d < bestDistance) { best = state; bestDistance = d; }
    }
    return best && this.entity(best.id);
  }

  /** 水平格數加垂直格數 */
  distance(other: { x: number; y: number }): number {
    return Math.abs(Math.round(other.x) - Math.round(this.hero.x)) + Math.abs(Math.round(other.y) - Math.round(this.hero.y));
  }

  /** 在可視距離內，且沒有被高的障礙物遮住 */
  canSee(other: { x: number; y: number }): boolean {
    return this.distance(other) <= SIGHT_RANGE && this.isLineClear(other, (x, y) => this.isWall(x, y));
  }

  /** 勇者與目標兩格中心的連線是否暢通；不檢查勇者所在的格子 */
  private isLineClear(other: { x: number; y: number }, blocks: (x: number, y: number) => boolean): boolean {
    let [x, y] = [Math.round(this.hero.x), Math.round(this.hero.y)];
    const [dx, dy] = [Math.round(other.x) - x, Math.round(other.y) - y];
    const [nx, ny, sx, sy] = [Math.abs(dx), Math.abs(dy), Math.sign(dx), Math.sign(dy)];
    // 沿連線逐格前進；剛好穿過格角時，兩側都擋住才算不通
    for (let ix = 0, iy = 0; ix < nx || iy < ny;) {
      const side = (1 + 2 * ix) * ny - (1 + 2 * iy) * nx;
      if (side === 0 && blocks(x + sx, y) && blocks(x, y + sy)) return false;
      if (side <= 0) { x += sx; ix++; }
      if (side >= 0) { y += sy; iy++; }
      if (blocks(x, y)) return false;
    }
    return true;
  }

  /** 面對目標的方向：取相差格數較多的一軸，相同時取左右；同一格則維持原面向 */
  private directionTo(other: { x: number; y: number }): Direction {
    const dx = Math.round(other.x) - Math.round(this.hero.x);
    const dy = Math.round(other.y) - Math.round(this.hero.y);
    if (dx === 0 && dy === 0) return this.hero.facing;
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'right' : 'left';
    return dy > 0 ? 'down' : 'up';
  }

  // ── 動作：花費遊戲時間，返回時動作已完成 ──

  /** 走一格；前方不能通過、有敵人或掉在坑洞裡時，仍花時間但留在原地，回傳是否成功 */
  move(direction: Direction, line = 0): boolean {
    this.begin(line, 'move', [direction]);
    const [dx, dy] = DELTA[direction];
    const { x, y } = this.hero;
    const ahead = this.terrainAt(x + dx, y + dy);
    // 掉在坑洞裡時，提示與狀況都以腳下的坑洞為準
    const obstacle = this.trapped ? this.terrainAt(x, y) : ahead.enter === 'block' ? ahead : null;
    const blocked = obstacle !== null || this.hasEnemy(x + dx, y + dy);
    this.hero.facing = direction;
    if (blocked) {
      this.hero.action = 'idle';
      if (obstacle?.enter === 'block') this.suffer(obstacle.damage);
      this.hero.say = obstacle?.hint ?? null;
      for (let i = 1; i <= STEP_TICKS; i++) {
        if (i === STEP_TICKS) this.hero.say = null;
        this.advance();
      }
    } else {
      this.walkTo([x + dx, y + dy], 'idle');
    }
    return !blocked;
  }

  /** 踏進一格時，依地形扣生命；一次性的陷阱隨即失效 */
  private enter(x: number, y: number): void {
    const { damage, once } = this.terrainAt(x, y);
    this.suffer(damage);
    if (once) { this.spent.add([x, y].join()); this.justSpent = [x, y]; }
  }

  private suffer(damage: number): void {
    if (damage > 0) this.hurt(this.hero, damage);
  }

  /** 走到隔壁或斜對角的一格中央；finish 為走到時的動作，接著繼續走就維持 walk */
  private walkTo(to: Cell, finish: Action): void {
    const from = cellOf(this.hero);
    const ticks = stepTicks(from, to);
    const intoPit = this.terrainAt(...to).enter === 'hold';
    this.hero.action = 'walk';
    for (let i = 1; i <= ticks; i++) {
      if (intoPit) this.hero.height = round(-PIT_DEPTH * Math.max(0, 1 - (ticks - i) / FALL_TICKS)) + 0;
      this.hero.x = round(from[0] + ((to[0] - from[0]) * i) / ticks);
      this.hero.y = round(from[1] + ((to[1] - from[1]) * i) / ticks);
      if (i === ticks) { this.hero.action = finish; this.enter(...to); }
      this.advance();
    }
  }

  /** 原地轉向，不花時間；target 為方向或敵人編號 */
  lookAt(target: string, line = 0): void {
    const enemy = this.enemies.find((e) => e.state.id === target);
    if (!enemy && !Object.hasOwn(DELTA, target)) throw new CommandError('找不到要面向的目標。');
    this.begin(line, 'lookAt', [target]);
    this.hero.facing = enemy ? this.directionTo(enemy.state) : (target as Direction);
    this.record();
  }

  /**
   * 近戰攻擊：先走到敵人上下左右相鄰的格子，再攻擊一次，回傳是否命中。打完留在原地。
   * 敵人已經倒下時原地揮空，多寫幾次攻擊也不算錯。
   */
  attack(id: string, line = 0): boolean {
    const target = this.enemies.find((e) => e.state.id === id);
    if (!target) throw new CommandError('找不到要攻擊的敵人。');
    const alive = target.state.health > 0;
    if (alive && !this.canSee(target.state)) throw new CommandError(`現在看不到這個敵人。要在 ${SIGHT_RANGE} 格內，而且中間沒有牆擋住。`);
    this.begin(line, 'attack', [id]);
    if (alive) this.approach(target);
    this.hero.action = 'attack';
    this.hero.facing = this.directionTo(target.state);
    let hit = false;
    for (let i = 1; i <= ATTACK_TICKS; i++) {
      if (i === ATTACK_HIT_TICK && target.state.health > 0 && this.distance(target.state) <= MELEE_RANGE) {
        hit = true;
        this.hurt(target.state, ATTACK_DAMAGE * (target.state.action === 'opening' ? OPENING_DAMAGE_RATE : 1));
        if (target.state.health === 0) target.state.action = 'dead';
      }
      if (i === ATTACK_TICKS) this.hero.action = 'idle';
      this.advance();
    }
    return hit;
  }

  /** 走到敵人旁邊。敵人會移動，因此每走完一格就重新判斷；走不到時停下並提示原因 */
  private approach(target: Enemy): void {
    const { hero } = this;
    /** 等到下一個半回合 */
    const pause = () => { hero.action = 'idle'; do this.advance(); while (this.tick % HALF_TURN); };
    const stop = (message: string): never => { pause(); throw new CommandError(message); };
    let goal = cellOf(target.state);
    for (;;) {
      const here = cellOf(hero);
      // 敵人正在走時，以它要走到的格子為準
      const next = target.step?.to ?? cellOf(target.state);
      const seen = this.canSee({ x: next[0], y: next[1] });
      if (seen) goal = next;
      else if (this.canSee(target.state)) goal = cellOf(target.state);

      if (seen && gridDistance(here, next) <= MELEE_RANGE) {
        // 敵人正走過來：等它站定
        if (!target.step) return;
        pause();
        continue;
      }
      if (this.trapped) stop('掉進坑洞了，要跳躍才能離開。');
      if (!seen && sameCell(here, goal)) stop('走到最後看見敵人的地方，還是找不到它。');

      const others = this.enemies.filter((e) => e !== target && e.state.health > 0);
      const route = (enemies: Enemy[]) =>
        this.nextStep(here, goal, (cell) => !this.isSafe(...cell) || enemies.some((e) => this.holds(e, cell)), { beside: seen });
      const to = route(others);
      if (!to) {
        if (!route([])) stop('前面有障礙，走不過去。');
        if (!route(others.filter((e) => !e.step))) stop('前面有其他敵人擋住，走不過去。');
      }
      // 路上的敵人正在移動，等它走完再判斷
      if (!to || cellsOfStep(here, to).some((cell) => this.holds(target, cell))) { pause(); continue; }
      // 斜走沿用側面的圖
      if (to[0] !== here[0]) hero.facing = to[0] > here[0] ? 'right' : 'left';
      else hero.facing = to[1] > here[1] ? 'down' : 'up';
      this.walkTo(to, 'walk');
    }
  }

  /** 普通鞋：依面向往前跳兩格 */
  jumpForward(line = 0): void {
    const [dx, dy] = DELTA[this.hero.facing];
    this.jump('jumpForward', this.hero.x + dx * 2, this.hero.y + dy * 2, line);
  }

  /** 升級鞋：跳到指定座標，水平加垂直 1～3 格 */
  jumpPosition(x: number, y: number, line = 0): void {
    this.jump('jumpPosition', x, y, line);
  }

  /** 特殊鞋：原地跳躍，離地較久 */
  jumpHere(line = 0): void {
    this.jump('jumpHere', this.hero.x, this.hero.y, line);
  }

  /** 不合規則的跳躍一律提示錯誤，勇者留在原地，不花時間也不扣血。跳進坑洞、陷阱或荊棘則照樣跳，落地時扣血 */
  private jump(command: (typeof SHOES)[Shoes]['command'], x: number, y: number, line: number): void {
    const needed = Object.values(SHOES).find((s) => s.command === command)!;
    if (!this.gear.shoes || SHOES[this.gear.shoes] !== needed) throw new CommandError(`要穿上${needed.name}，才能使用 hero.${command}()。`);
    const from = { x: this.hero.x, y: this.hero.y };
    const target = { x, y };
    if (command === 'jumpPosition') {
      const distance = this.distance(target);
      if (distance === 0) throw new CommandError('這裡就是你站的位置，請指定別的格子。');
      if (distance > JUMP_RANGE) throw new CommandError(`最遠只能跳 ${JUMP_RANGE} 格（橫的加直的），(${x}, ${y}) 離你 ${distance} 格。`);
    }
    if (command !== 'jumpHere') {
      if (!this.isLineClear(target, (cx, cy) => this.isWall(cx, cy))) throw new CommandError('前面有太高的障礙物，跳不過去。');
      if (!this.isLineClear(target, (cx, cy) => this.hasEnemy(cx, cy))) throw new CommandError('前面有敵人擋住，跳不過去。');
      if (this.terrainAt(x, y).enter === 'block') throw new CommandError(`(${x}, ${y}) 不能站，請換一個落點。`);
    }

    this.begin(line, command, command === 'jumpPosition' ? [x, y] : []);
    if (command === 'jumpPosition') this.hero.facing = this.directionTo(target);
    this.hero.action = 'jump';
    this.landing = [x, y];
    // 原地跳會落回同一格：不再扣血，也離不開坑洞
    const stays = x === from.x && y === from.y;
    if (stays && this.trapped) this.hero.say = '原地跳離不開坑洞，要往別的格子跳';
    const intoPit = this.terrainAt(x, y).enter === 'hold';
    const { airTicks } = needed;
    const total = JUMP_CROUCH_TICKS + airTicks + JUMP_LAND_TICKS;
    for (let i = 1; i <= total; i++) {
      const air = i - JUMP_CROUCH_TICKS;
      if (air <= 0) this.hero.jumpPose = round(((i - 1) / JUMP_CROUCH_TICKS) * 2);
      else if (air <= airTicks) {
        const t = air / (airTicks + 1);
        this.hero.x = round(from.x + (x - from.x) * t);
        this.hero.y = round(from.y + (y - from.y) * t);
        this.hero.height = round(JUMP_HEIGHT * 4 * t * (1 - t));
        this.hero.jumpPose = round(2 + ((air - 1) / airTicks) * 3);
      } else {
        this.hero.x = x;
        this.hero.y = y;
        const landed = air - airTicks;
        this.hero.height = intoPit ? round((-PIT_DEPTH * landed) / JUMP_LAND_TICKS) : 0;
        if (landed === 1 && !stays) this.enter(x, y);
        this.hero.jumpPose = round(5 + ((air - airTicks - 1) / JUMP_LAND_TICKS) * 2);
      }
      if (i === total) { this.hero.action = 'idle'; this.hero.jumpPose = 0; this.hero.say = null; this.landing = null; }
      this.advance();
    }
  }

  /** 舉盾等待攻擊；擋下後停頓半回合，回傳是否擋下。沒有攻擊時，舉盾一段時間後放下 */
  shieldBlock(line = 0): boolean {
    if (!this.gear.shield) throw new CommandError('要拿著盾，才能使用 hero.shieldBlock()。');
    this.begin(line, 'shieldBlock', []);
    this.hero.action = 'block';
    for (let i = 1; i <= BLOCK_RAISE_TICKS + BLOCK_HOLD_TICKS; i++) {
      const raised = i > BLOCK_RAISE_TICKS;
      this.guarding = raised;
      this.advance();
      if (this.guarding === raised) continue;
      // 擋下攻擊時，strike 會把 guarding 設回 false
      this.hero.action = 'stagger';
      for (let j = 1; j <= BLOCK_STAGGER_TICKS; j++) {
        if (j === BLOCK_STAGGER_TICKS) this.hero.action = 'idle';
        this.advance();
      }
      return true;
    }
    this.guarding = false;
    this.hero.action = 'idle';
    return false;
  }

  /** 原地等待指定的回合數，須為 0.5 的倍數；等待時站在地面，仍會被打中 */
  wait(turns: number, line = 0): void {
    if (!(turns > 0) || !Number.isInteger(turns * 2)) throw new CommandError('等待的回合數要大於 0，而且是 0.5 的倍數，例如 0.5、1、1.5。');
    this.begin(line, 'wait', [turns]);
    for (let i = 0; i < turns * TURN_TICKS; i++) this.advance();
  }

  say(text: string, line = 0): void {
    this.begin(line, 'say', [text]);
    this.hero.say = text.slice(0, 80);
    this.hero.action = 'say';
    for (let i = 1; i <= SAY_TICKS; i++) {
      if (i === SAY_TICKS) { this.hero.say = null; this.hero.action = 'idle'; }
      this.advance();
    }
  }

  private begin(line: number, name: string, args: unknown[]): void {
    if (this.outcome !== 'running') throw new WorldEndedError(this.outcome);
    this.commands.push({ tick: this.tick, line, name, args });
  }

  private advance(): void {
    // 敵人的第一個決定；之後都在半回合的整點決定
    if (this.tick === 0) for (const enemy of this.enemies) this.decide(enemy);
    this.tick++;
    for (const [state, until] of this.noteUntil) if (this.tick >= until) state.note = null;
    for (const enemy of this.enemies) this.updateEnemy(enemy);
    if (this.hero.health <= 0) {
      this.hero.action = 'dead';
      this.outcome = 'lost';
    } else if (this.tick >= this.level.timeLimitSeconds * TICKS_PER_SECOND) {
      this.outcome = 'timeUp';
    } else if (
      this.hero.x === this.level.goal.x && this.hero.y === this.level.goal.y &&
      this.enemies.every((e) => e.state.health <= 0)
    ) {
      this.outcome = 'won';
    }
    this.record();
    if (this.outcome !== 'running') throw new WorldEndedError(this.outcome);
  }

  /** 這一次出招是蓄力重擊 */
  private isCharged({ charge, strikes }: Enemy): boolean {
    return charge !== null && strikes >= charge.after;
  }

  /**
   * 敵人：巡邏或追擊 → 勇者相鄰時預備 → 出招 →（被閃過則露出破綻）→ 休息。一旦開始預備就會打完，途中不移動。
   * 只在半回合的整點決定下一步，因此敵人的每個動作都對齊半回合。
   */
  private updateEnemy(enemy: Enemy): void {
    const { state } = enemy;
    if (state.health <= 0) return;
    enemy.elapsed++;
    if (enemy.cooldown > 0) enemy.cooldown--;
    if (state.action === 'prepare' || state.action === 'charge') {
      if (enemy.elapsed < (this.isCharged(enemy) ? CHARGE : enemy.speed).prepareTicks) return;
      state.action = 'attack';
      enemy.elapsed = 0;
      enemy.resolved = enemy.dodged = false;
    }
    if (state.action === 'attack' && this.strike(enemy)) return;
    if (state.action === 'opening') {
      if (enemy.elapsed < OPENING_TICKS) return;
      this.rest(enemy);
    }
    if (enemy.step) this.walkStep(enemy);
    if (this.tick % HALF_TURN === 0 && !enemy.step) this.decide(enemy);
  }

  /** 沒有在出招或走路時，決定接下來做什麼 */
  private decide(enemy: Enemy): void {
    const { state, patrol } = enemy;
    if (this.distance(state) <= MELEE_RANGE) {
      if (enemy.hunt) { enemy.hunt.mode = 'chase'; enemy.hunt.lastSeen = cellOf(this.hero); }
      this.faceTo(state, cellOf(this.hero));
      // 等勇者站定才開始預備，走到敵人旁邊的程式才來得及看到並反應
      const settled = Number.isInteger(this.hero.x) && Number.isInteger(this.hero.y) && this.hero.height <= 0;
      state.action = enemy.cooldown > 0 || !settled ? 'idle' : this.isCharged(enemy) ? 'charge' : 'prepare';
      enemy.elapsed = 0;
      return; // 貼近勇者時停下來
    }
    if (enemy.hunt) { this.updateHunt(enemy, enemy.hunt); return; }
    state.action = 'idle';
    if (patrol.length < 2) return;
    if (sameCell(cellOf(state), patrol[enemy.next]!)) enemy.next = (enemy.next + 1) % patrol.length;
    this.startStep(enemy, patrol[enemy.next]!, { detour: true });
  }

  /** 看到勇者先愣一下再追；看不到時走到最後看見的位置，仍找不到就回原位 */
  private updateHunt(enemy: Enemy, hunt: Hunt): void {
    const { state } = enemy;
    const seen = this.canSee(state);
    if (seen) {
      if (hunt.mode !== 'chase') { hunt.mode = 'chase'; hunt.alert = ALERT_TICKS / HALF_TURN; }
      hunt.lastSeen = cellOf(this.hero);
      this.faceTo(state, hunt.lastSeen);
    }
    if (hunt.alert > 0) { hunt.alert--; state.action = 'alert'; return; }
    state.action = 'idle';
    const here = cellOf(state);
    if (hunt.mode === 'chase' && !seen && sameCell(here, hunt.lastSeen)) hunt.mode = 'return';
    if (hunt.mode === 'return' && sameCell(here, hunt.home)) hunt.mode = 'guard';
    if (hunt.mode === 'guard') return;
    // 看得到勇者時只走最短的路，被擋住就停在原地；看不到時才繞路去找或走回原位
    const goal = hunt.mode === 'chase' ? hunt.lastSeen : hunt.home;
    // 勇者可能站過敵人不肯踩的障礙，這時找到旁邊為止
    const reachable = this.isSafe(...goal);
    const moved = this.startStep(enemy, goal, seen ? { beside: true } : { beside: !reachable, detour: true });
    if (!moved && !seen && !reachable) hunt.mode = 'return';
  }

  private faceTo(state: EntityState, [x]: Cell): void {
    if (x !== Math.round(state.x)) state.facing = x > state.x ? 'right' : 'left';
  }

  /** 敵人往目標走一格，回傳是否走得動；不會走進障礙、勇者、跳躍落點或其他敵人的格子 */
  private startStep(enemy: Enemy, goal: Cell, options: RouteOptions): boolean {
    const from = cellOf(enemy.state);
    const to = this.nextStep(from, goal, (cell) => !this.isSafe(...cell) || this.hasEnemy(...cell) ||
      occupies(this.hero, cell) || (this.landing !== null && sameCell(this.landing, cell)), options);
    if (!to) return false;
    enemy.step = { from, to, ticks: 0, total: stepTicks(from, to) };
    enemy.state.action = 'walk';
    this.faceTo(enemy.state, to);
    return true;
  }

  private walkStep(enemy: Enemy): void {
    const step = enemy.step!;
    const t = ++step.ticks / step.total;
    enemy.state.x = round(step.from[0] + (step.to[0] - step.from[0]) * t);
    enemy.state.y = round(step.from[1] + (step.to[1] - step.from[1]) * t);
    if (t >= 1) enemy.step = null;
  }

  /**
   * 最快走到目標的下一格，可以斜走；走不到傳回 null。
   * 一般情況每一步都要更靠近目標，不繞遠路。
   */
  private nextStep(from: Cell, goal: Cell, blocked: (cell: Cell) => boolean, { beside = false, detour = false }: RouteOptions): Cell | null {
    const queue: { cell: Cell; cost: number; first: Cell | null }[] = [{ cell: from, cost: 0, first: null }];
    const done = new Set<string>();
    const isDiagonal = (cell: Cell | null) => Number(cell !== null && gridDistance(from, cell) === 2);
    while (queue.length > 0) {
      // 一樣快時，先選最後和目標同一列的（出手時面向左右），再選先斜走的
      queue.sort((a, b) => a.cost - b.cost || Math.abs(a.cell[1] - goal[1]) - Math.abs(b.cell[1] - goal[1]) || isDiagonal(b.first) - isDiagonal(a.first));
      const { cell, cost, first } = queue.shift()!;
      if (done.has(cell.join())) continue;
      done.add(cell.join());
      if (beside ? gridDistance(cell, goal) === 1 : sameCell(cell, goal)) return first;
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
        if (dx === 0 && dy === 0) continue;
        const closer = (d: number, axis: 0 | 1) => d === 0 || d === Math.sign(goal[axis] - cell[axis]);
        if (!detour && !(closer(dx, 0) && closer(dy, 1))) continue;
        const next: Cell = [cell[0] + dx, cell[1] + dy];
        if (cellsOfStep(cell, next).some(blocked)) continue;
        queue.push({ cell: next, cost: cost + stepTicks(cell, next), first: first ?? next });
      }
    }
    return null;
  }

  /** 出招後的一刻，回傳是否還在出招。有效期間勇者在相鄰格的地面上就會被打中，一次出招最多打中一次。 */
  private strike(enemy: Enemy): boolean {
    const { state, activeTicks, elapsed } = enemy;
    if (elapsed < activeTicks && !enemy.resolved && this.distance(state) <= MELEE_RANGE) {
      if (this.hero.height > 0) enemy.dodged = true;
      else {
        enemy.resolved = true;
        if (this.guarding) {
          this.guarding = false;
          this.hero.facing = this.directionTo(state);
          this.showNote(this.hero, '擋下');
        } else this.hurt(this.hero, this.isCharged(enemy) ? enemy.charge!.damage : enemy.damage);
      }
    }
    // 只有被跳起閃過才露出破綻；勇者走開而打空不算。瞬間攻擊當場露出破綻，持續攻擊則等打完
    if (enemy.dodged && !enemy.resolved && (activeTicks === 1 || elapsed >= activeTicks)) {
      this.showNote(this.hero, 'MISS');
      state.action = 'opening';
      enemy.elapsed = 0;
      return true;
    }
    if (elapsed < STRIKE_TICKS) return true;
    this.rest(enemy);
    return false;
  }

  private rest(enemy: Enemy): void {
    const charged = this.isCharged(enemy);
    enemy.state.action = 'idle';
    enemy.cooldown = (charged ? CHARGE : enemy.speed).restTicks;
    enemy.strikes = charged ? 0 : enemy.strikes + 1;
  }

  private hurt(state: EntityState, damage: number): void {
    state.health = Math.max(0, state.health - damage);
    this.showNote(state, `-${damage}`);
  }

  private showNote(state: EntityState, text: string): void {
    state.note = text;
    this.noteUntil.set(state, this.tick + NOTE_TICKS);
  }

  private record(): void {
    const changed: EntityState[] = [];
    for (const state of [this.hero, ...this.enemies.map((e) => e.state)]) {
      const key = JSON.stringify(state);
      if (this.lastSeen.get(state.id) !== key) {
        this.lastSeen.set(state.id, key);
        changed.push({ ...state });
      }
    }
    if (changed.length > 0 || this.justSpent) this.frames.push({ tick: this.tick, changed, ...(this.justSpent && { spent: this.justSpent }) });
    this.justSpent = null;
  }
}

/** 只憑指令紀錄重新模擬，可用來重播或核對背景執行環境回報的結果 */
export function replay(level: LevelData, commands: CommandRecord[], gear: Gear = NO_GEAR): World {
  const world = new World(level, gear);
  for (const c of commands) {
    try {
      if (c.name === 'move') world.move(c.args[0] as Direction, c.line);
      else if (c.name === 'lookAt') world.lookAt(c.args[0] as string, c.line);
      else if (c.name === 'attack') world.attack(c.args[0] as string, c.line);
      else if (c.name === 'jumpForward') world.jumpForward(c.line);
      else if (c.name === 'jumpPosition') world.jumpPosition(c.args[0] as number, c.args[1] as number, c.line);
      else if (c.name === 'jumpHere') world.jumpHere(c.line);
      else if (c.name === 'shieldBlock') world.shieldBlock(c.line);
      else if (c.name === 'wait') world.wait(c.args[0] as number, c.line);
      else if (c.name === 'say') world.say(c.args[0] as string, c.line);
    } catch (e) {
      // 走到一半才發現走不過去的攻擊，重播時也會提示同樣的錯誤，之後照常繼續
      if (!(e instanceof WorldEndedError || e instanceof CommandError)) throw e;
    }
  }
  return world;
}
