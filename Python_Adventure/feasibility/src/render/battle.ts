/**
 * 戰鬥演出：鏡頭拉近、揮砍、命中、格擋與閃避。
 *
 * 全部由已算好的播放紀錄推得，只供畫面使用，不會改變模擬結果。
 * 任一播放位置都算得出同一個畫面，因此暫停、重播與拖曳時間軸都一致。
 * 距離單位為地圖格，時間單位為遊戲刻。
 */
import type { Direction, WorldEvent } from '../engine/world.ts';
import type { StageEntity, Timeline } from './stage.ts';

const ZOOM = 1.75;
/** 交手前先拉近、交手後多停留，避免鏡頭頻繁進出 */
const LEAD_TICKS = 6;
const HOLD_TICKS = 24;
/** 鏡頭跟上目標的速度，越大越快 */
const FOLLOW = 0.22;

const LENGTHS = { slash: 6, strike: 10, hit: 10, hurt: 10, block: 12, dodge: 12 };
/** 技能特效顯示幾刻 */
const MAGIC_TICKS = 16;
const SHAKES: Partial<Record<EffectKind, number>> = { hit: 0.03, hurt: 0.06, block: 0.04 };
/** 重擊撲出時，不論有沒有打中，畫面都會震動 */
const HEAVY_SHAKE = 0.05;
/** 角色往演出方向移動多遠再回來；負值為後退 */
const PUSHES: Partial<Record<EffectKind, number>> = { slash: 0.14, strike: 0.32, hit: 0.08, hurt: 0.12, block: -0.06 };
/** 撞到東西時往前衝多遠再彈回來（地圖格） */
const BUMP_PUSH = 0.4;
/** 同一格有 2、3、4 個敵人時，各自站的位置與大小 */
const STANDS: Record<number, { size: number; places: [number, number][] }> = {
  1: { size: 1, places: [[0, 0]] },
  2: { size: 0.85, places: [[-0.24, -0.1], [0.24, 0.1]] },
  3: { size: 0.72, places: [[-0.26, -0.2], [0.26, -0.2], [0, 0.14]] },
  4: { size: 0.72, places: [[-0.26, -0.24], [0.26, -0.24], [-0.26, 0.14], [0.26, 0.14]] },
};
/** 每一刻往新站位靠近多少 */
const STAND_FOLLOW = 0.25;
const SHAKE_TICKS = 6;
const POPUP_TICKS = 16;

export type EffectKind = keyof typeof LENGTHS;
/** id 為演出所屬的角色 */
interface Effect { kind: EffectKind; id: string; start: number; x: number; y: number; direction: Direction; strong: boolean }
/** side 為左右錯開的方向，連續受擊時數字才不會疊在一起 */
interface Popup { start: number; id: string; text: string; strong: boolean; side: 1 | -1 }

/** 某一刻的演出；age 為開始後經過的刻數，progress 為 0～1 */
export interface Moment {
  /** 0 為平時，1 為完全拉近 */
  closeness: number;
  camera: { zoom: number; x: number; y: number };
  shake: { x: number; y: number };
  effects: (Effect & { progress: number; age: number })[];
  popups: (Popup & { progress: number })[];
  /** 飛行中的箭與施放中的技能 */
  events: (WorldEvent & { progress: number })[];
  /** 各角色目前動作已進行幾刻 */
  ages: Map<string, number>;
  /** 出招前衝、受擊後退的畫面位移 */
  offsets: Map<string, { x: number; y: number }>;
  /** 同格的敵人縮小的倍率 */
  sizes: Map<string, number>;
}
interface Stand { x: number; y: number; size: number }

export const VECTORS: Record<Direction, readonly [number, number]> = { right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1] };
const FIGHTING = { hero: ['attack', 'block', 'stagger', 'jump'], enemy: ['prepare', 'charge', 'attack', 'opening'] };
/** 出招前的動作；瞬間攻擊被閃過時，同一刻就轉為破綻，因此以這些動作結束為出招的時刻 */
export const PREPARING = ['prepare', 'charge'];

const gridDistance = (a: StageEntity, b: StageEntity) =>
  Math.abs(Math.round(a.x) - Math.round(b.x)) + Math.abs(Math.round(a.y) - Math.round(b.y));

function directionBetween(from: StageEntity, to: StageEntity): Direction {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}

export class BattleShow {
  private readonly effects: Effect[] = [];
  private readonly popups: Popup[] = [];
  private readonly events: (WorldEvent & { start: number })[];
  /** 每一刻的鏡頭：拉近程度與注視點 */
  private readonly shots: { closeness: number; x: number; y: number }[] = [];
  /** 每一刻各角色目前動作的開始時間 */
  private readonly starts: Map<string, number>[] = [];

  /** 每一刻各敵人在格子裡的站位 */
  private readonly stands: Map<string, Stand>[] = [];

  constructor(timeline: Timeline) {
    this.events = timeline.events.map((e) => ({ ...e, start: e.tick }));
    const fights: ({ x: number; y: number } | null)[] = [];
    let before = new Map<string, StageEntity>();
    for (let tick = 0; tick <= timeline.lastTick; tick++) {
      const now = new Map(timeline.at(tick).map((e) => [e.id, e]));
      this.scan(tick, before, now);
      const starts = new Map<string, number>();
      for (const e of now.values()) starts.set(e.id, before.get(e.id)?.action === e.action ? this.starts[tick - 1]!.get(e.id)! : tick);
      this.starts.push(starts);
      this.stands.push(this.arrange([...now.values()], this.stands[tick - 1]));
      fights.push(this.fight([...now.values()]));
      before = now;
    }
    this.plan(fights);
  }

  /** 比較前後兩刻，找出要演出的事件 */
  private scan(tick: number, before: Map<string, StageEntity>, now: Map<string, StageEntity>): void {
    const hero = now.get('hero')!;
    const heroBefore = before.get('hero');
    if (!heroBefore) return;
    const add = (kind: EffectKind, at: StageEntity, direction: Direction, strong = false, delay = 0) =>
      this.effects.push({ kind, id: at.id, start: tick + delay, x: at.x, y: at.y, direction, strong });
    const popup = (id: string, text: string, strong = false) => this.popups.push({ start: tick, id, text, strong, side: this.popups.findLast((p) => p.id === id)?.side === 1 ? -1 : 1 });

    if (hero.action === 'attack' && heroBefore.action !== 'attack') add('slash', hero, hero.facing, false, 3);
    for (const enemy of now.values()) {
      const old = before.get(enemy.id);
      if (enemy.kind !== 'enemy' || !old) continue;
      if (PREPARING.includes(old.action) && !PREPARING.includes(enemy.action) && enemy.health > 0) add('strike', enemy, directionBetween(enemy, hero), old.action === 'charge');
      if (enemy.health < old.health) {
        const strong = old.action === 'opening';
        add('hit', enemy, directionBetween(hero, enemy), strong);
        popup(enemy.id, `-${old.health - enemy.health}`, strong);
      }
    }
    if (hero.health < heroBefore.health) {
      const attacker = [...now.values()].find((e) => e.kind === 'enemy' && e.action === 'attack' && gridDistance(e, hero) <= 1);
      const heavy = attacker !== undefined && before.get(attacker.id)?.action === 'charge';
      add('hurt', hero, attacker ? directionBetween(attacker, hero) : 'up', heavy);
      popup('hero', `-${heroBefore.health - hero.health}`, heavy);
    }
    if (hero.health > heroBefore.health) popup('hero', `+${hero.health - heroBefore.health}`);
    if (hero.note !== heroBefore.note && hero.note && !hero.note.startsWith('-')) {
      if (['MISS', '擋下'].includes(hero.note)) add(hero.note === 'MISS' ? 'dodge' : 'block', hero, hero.facing);
      popup('hero', hero.note);
    }
  }

  /** 同一格的敵人錯開站位；人數改變時慢慢移到新位置 */
  private arrange(entities: StageEntity[], before?: Map<string, Stand>): Map<string, Stand> {
    const groups = new Map<string, StageEntity[]>();
    for (const e of entities) {
      if (e.kind !== 'enemy' || e.health <= 0) continue;
      const cell = `${Math.round(e.x)},${Math.round(e.y)}`;
      groups.set(cell, [...groups.get(cell) ?? [], e]);
    }
    const stands = new Map(before); // 倒下的敵人留在原來的站位
    for (const group of groups.values()) {
      const { size, places } = STANDS[group.length] ?? STANDS[4]!;
      group.forEach(({ id }, i) => {
        const [x, y] = places[i % places.length]!;
        const old = before?.get(id) ?? { x, y, size };
        const near = (from: number, to: number) => (Math.abs(to - from) < 0.005 ? to : from + (to - from) * STAND_FOLLOW);
        stands.set(id, { x: near(old.x, x), y: near(old.y, y), size: near(old.size, size) });
      });
    }
    return stands;
  }

  /** 正在交手時傳回注視點，否則為 null */
  private fight(entities: StageEntity[]): { x: number; y: number } | null {
    const hero = entities.find((e) => e.kind === 'hero')!;
    const enemy = entities.find((e) => e.kind === 'enemy' && gridDistance(e, hero) <= 1 && e.health > 0 &&
      (FIGHTING.enemy.includes(e.action) || FIGHTING.hero.includes(hero.action)));
    return enemy ? { x: (hero.x + enemy.x) / 2, y: (hero.y + enemy.y) / 2 } : null;
  }

  /** 由交手區段算出平順的鏡頭路徑 */
  private plan(fights: ({ x: number; y: number } | null)[]): void {
    let last = -Infinity;
    let point = { x: 0, y: 0 };
    let [eased, closeness] = [0, 0];
    let shot = { x: 0, y: 0 };
    for (let tick = 0; tick < fights.length; tick++) {
      const ahead = fights.slice(tick, tick + LEAD_TICKS + 1).find((f) => f !== null);
      if (ahead) { last = tick; point = ahead; }
      eased += ((tick - last <= HOLD_TICKS ? 1 : 0) - eased) * FOLLOW;
      closeness += (eased - closeness) * FOLLOW;
      // 還沒拉近時直接對準，之後才平順移動
      shot = closeness < 0.02 ? point : { x: shot.x + (point.x - shot.x) * FOLLOW, y: shot.y + (point.y - shot.y) * FOLLOW };
      this.shots.push({ closeness: closeness < 0.002 ? 0 : closeness, ...shot });
    }
  }

  at(time: number): Moment {
    const tick = Math.max(0, Math.min(Math.floor(time), this.shots.length - 1));
    const [a, b] = [this.shots[tick]!, this.shots[Math.min(tick + 1, this.shots.length - 1)]!];
    const t = Math.min(1, Math.max(0, time - tick));
    const mix = (from: number, to: number) => from + (to - from) * t;
    const closeness = mix(a.closeness, b.closeness);
    const running = <T extends { start: number }>(list: T[], length: (item: T) => number) => list
      .filter((e) => time >= e.start && time < e.start + length(e))
      .map((e) => ({ ...e, age: time - e.start, progress: (time - e.start) / length(e) }));

    const shake = { x: 0, y: 0 };
    const offsets = new Map<string, { x: number; y: number }>();
    const push = (id: string, direction: Direction, distance: number) => {
      const old = offsets.get(id) ?? { x: 0, y: 0 };
      offsets.set(id, { x: old.x + VECTORS[direction][0] * distance, y: old.y + VECTORS[direction][1] * distance });
    };
    const effects = running(this.effects, (e) => LENGTHS[e.kind]);
    for (const e of effects) {
      const { age } = e;
      const strength = (e.kind === 'strike' && e.strong ? HEAVY_SHAKE : SHAKES[e.kind] ?? 0) * (e.strong ? 2 : 1) * Math.max(0, 1 - age / SHAKE_TICKS);
      shake.x += Math.sin(age * 2.6) * strength;
      shake.y += Math.cos(age * 3.4) * strength * 0.6;
      // 敵人出招的第一格就是撲到最前面
      const swing = e.kind === 'strike' ? 1 - e.progress : Math.sin(Math.PI * e.progress);
      const distance = (PUSHES[e.kind] ?? 0) * (e.strong ? 2 : 1) * swing;
      if (distance) push(e.id, e.direction, distance);
    }
    const events = running(this.events, (e) => e.ticks ?? MAGIC_TICKS);
    for (const { kind, from, to, progress } of events) {
      if (kind === 'bump') offsets.set('hero', { x: (to[0] - from[0]) * BUMP_PUSH * Math.sin(Math.PI * progress), y: (to[1] - from[1]) * BUMP_PUSH * Math.sin(Math.PI * progress) });
    }
    const sizes = new Map<string, number>();
    const next = this.stands[Math.min(tick + 1, this.stands.length - 1)]!;
    for (const [id, stand] of this.stands[tick]!) {
      const then = next.get(id)!;
      const [x, y] = [mix(stand.x, then.x), mix(stand.y, then.y)];
      const old = offsets.get(id) ?? { x: 0, y: 0 };
      offsets.set(id, { x: old.x + x, y: old.y + y });
      sizes.set(id, mix(stand.size, then.size));
      for (const e of effects) if (e.id === id) { e.x += x; e.y += y; }
    }
    return {
      closeness, shake, effects, offsets, sizes, events,
      camera: { zoom: 1 + (ZOOM - 1) * closeness, x: mix(a.x, b.x), y: mix(a.y, b.y) },
      popups: running(this.popups, () => POPUP_TICKS),
      ages: new Map([...this.starts[tick]!].map(([id, start]) => [id, time - start])),
    };
  }
}
