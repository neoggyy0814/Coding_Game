/**
 * 確定性遊戲世界（可行性驗證用的最小版本）。
 *
 * - 不依賴瀏覽器、Python、時鐘或亂數；相同關卡與相同指令必得相同結果。
 * - 時間只由「會花時間的指令」推進，每推進一刻（tick）所有角色一起更新。
 *   因此指令返回時，世界已是動作完成後的狀態，學生接著查詢就會得到新值。
 * - 每刻只記錄有變動的角色，供畫面播放。
 */
export const TICKS_PER_SECOND = 20; // 候選值，尚未定案

const MOVE_TICKS = 8;
const ATTACK_TICKS = 10;
const ATTACK_HIT_TICK = 5;
const SAY_TICKS = 20;
const ATTACK_DAMAGE = 10;
const ENEMY_STEP_TICKS = 10;
const ENEMY_ATTACK_INTERVAL = 20;
const ENEMY_DAMAGE = 5;

export type Direction = 'right' | 'left' | 'up' | 'down';
const DELTA: Record<Direction, readonly [number, number]> = {
  right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1],
};

export interface LevelData {
  id: string;
  name: string;
  /** 每列一個字串，# 為牆，. 為地面 */
  tiles: string[];
  hero: { x: number; y: number; health: number };
  enemies: { id: string; name: string; health: number; patrol: [number, number][] }[];
  goal: { x: number; y: number };
  timeLimitSeconds: number;
  starterCode: string;
}

export type Action = 'idle' | 'walk' | 'attack' | 'say' | 'dead';

/** 畫面播放所需的角色狀態；x、y 可為小數（移動途中） */
export interface EntityState {
  id: string;
  kind: 'hero' | 'enemy';
  name: string;
  x: number;
  y: number;
  facing: Direction;
  action: Action;
  health: number;
  maxHealth: number;
  say: string | null;
}

export interface Frame { tick: number; changed: EntityState[] }
export type Outcome = 'running' | 'won' | 'lost' | 'timeUp';
export interface CommandRecord { tick: number; line: number; name: string; args: unknown[] }

export class WorldEndedError extends Error {}
/** 訊息直接給學生看，須為繁體中文 */
export class CommandError extends Error {}

interface Enemy { state: EntityState; patrol: [number, number][]; next: number; progress: number; cooldown: number }

const round = (n: number) => Math.round(n * 1000) / 1000;

export class World {
  readonly level: LevelData;
  tick = 0;
  outcome: Outcome = 'running';
  readonly frames: Frame[] = [];
  readonly commands: CommandRecord[] = [];
  readonly hero: EntityState;
  private readonly enemies: Enemy[];
  private readonly lastSeen = new Map<string, string>();

  constructor(level: LevelData) {
    this.level = level;
    this.hero = {
      id: 'hero', kind: 'hero', name: '勇者', x: level.hero.x, y: level.hero.y, facing: 'right',
      action: 'idle', health: level.hero.health, maxHealth: level.hero.health, say: null,
    };
    this.enemies = level.enemies.map((e) => ({
      state: {
        id: e.id, kind: 'enemy', name: e.name, x: e.patrol[0]![0], y: e.patrol[0]![1], facing: 'left',
        action: 'idle', health: e.health, maxHealth: e.health, say: null,
      },
      patrol: e.patrol, next: 1 % e.patrol.length, progress: 0, cooldown: 0,
    }));
    this.record();
  }

  isWall(x: number, y: number): boolean {
    return (this.level.tiles[y]?.[x] ?? '#') === '#';
  }

  // ── 查詢：不花遊戲時間，永遠讀取當下狀態 ──

  entity(id: string): EntityState | null {
    if (id === 'hero') return { ...this.hero };
    const found = this.enemies.find((e) => e.state.id === id);
    return found ? { ...found.state } : null;
  }

  findEnemy(): EntityState | null {
    let best: EntityState | null = null;
    let bestDistance = Infinity;
    for (const { state } of this.enemies) {
      if (state.health <= 0) continue;
      const d = this.distance(state);
      if (d < bestDistance) { best = state; bestDistance = d; }
    }
    return best ? { ...best } : null;
  }

  distance(other: { x: number; y: number }): number {
    return round(Math.hypot(other.x - this.hero.x, other.y - this.hero.y));
  }

  // ── 動作：花費遊戲時間，返回時動作已完成 ──

  /** 走一格；撞牆時仍花時間但留在原地，回傳是否成功 */
  move(direction: Direction, line = 0): boolean {
    this.begin(line, 'move', [direction]);
    const [dx, dy] = DELTA[direction];
    const { x, y } = this.hero;
    const blocked = this.isWall(x + dx, y + dy);
    this.hero.facing = direction;
    this.hero.action = blocked ? 'idle' : 'walk';
    for (let i = 1; i <= MOVE_TICKS; i++) {
      if (!blocked) {
        this.hero.x = i === MOVE_TICKS ? x + dx : round(x + (dx * i) / MOVE_TICKS);
        this.hero.y = i === MOVE_TICKS ? y + dy : round(y + (dy * i) / MOVE_TICKS);
      }
      if (i === MOVE_TICKS) this.hero.action = 'idle';
      this.advance();
    }
    return !blocked;
  }

  /** 攻擊；距離超過 1.5 格則揮空，回傳是否命中 */
  attack(id: string, line = 0): boolean {
    const target = this.enemies.find((e) => e.state.id === id);
    if (!target) throw new CommandError('找不到要攻擊的敵人。');
    this.begin(line, 'attack', [id]);
    this.hero.action = 'attack';
    if (target.state.x !== this.hero.x) this.hero.facing = target.state.x > this.hero.x ? 'right' : 'left';
    let hit = false;
    for (let i = 1; i <= ATTACK_TICKS; i++) {
      if (i === ATTACK_HIT_TICK && target.state.health > 0 && this.distance(target.state) <= 1.5) {
        hit = true;
        target.state.health = Math.max(0, target.state.health - ATTACK_DAMAGE);
        if (target.state.health === 0) target.state.action = 'dead';
      }
      if (i === ATTACK_TICKS) this.hero.action = 'idle';
      this.advance();
    }
    return hit;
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
    this.tick++;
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

  private updateEnemy(enemy: Enemy): void {
    const { state, patrol } = enemy;
    if (state.health <= 0) return;
    if (enemy.cooldown > 0) enemy.cooldown--;
    if (this.distance(state) <= 1.2) {
      state.action = 'attack';
      if (enemy.cooldown === 0) {
        this.hero.health = Math.max(0, this.hero.health - ENEMY_DAMAGE);
        enemy.cooldown = ENEMY_ATTACK_INTERVAL;
      }
      return; // 貼近勇者時停下來攻擊
    }
    if (patrol.length < 2) { state.action = 'idle'; return; }
    const target = patrol[enemy.next]!;
    const from = patrol[(enemy.next + patrol.length - 1) % patrol.length]!;
    state.action = 'walk';
    if (target[0] !== from[0]) state.facing = target[0] > from[0] ? 'right' : 'left';
    const steps = ENEMY_STEP_TICKS * (Math.abs(target[0] - from[0]) + Math.abs(target[1] - from[1]));
    enemy.progress++;
    if (enemy.progress >= steps) {
      [state.x, state.y] = target;
      enemy.progress = 0;
      enemy.next = (enemy.next + 1) % patrol.length;
    } else {
      state.x = round(from[0] + ((target[0] - from[0]) * enemy.progress) / steps);
      state.y = round(from[1] + ((target[1] - from[1]) * enemy.progress) / steps);
    }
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
    if (changed.length > 0) this.frames.push({ tick: this.tick, changed });
  }
}

/** 只憑指令紀錄重新模擬，可用來重播或核對背景執行環境回報的結果 */
export function replay(level: LevelData, commands: CommandRecord[]): World {
  const world = new World(level);
  try {
    for (const c of commands) {
      if (c.name === 'move') world.move(c.args[0] as Direction, c.line);
      else if (c.name === 'attack') world.attack(c.args[0] as string, c.line);
      else if (c.name === 'say') world.say(c.args[0] as string, c.line);
    }
  } catch (e) {
    if (!(e instanceof WorldEndedError)) throw e;
  }
  return world;
}
