/**
 * 關卡開場的演出：角色走位與發現勇者的「！」。
 * 只改變畫面上的位置，遊戲不計時也不攻擊；結束或略過後不再使用，畫面自然回到關卡檔的起始位置。
 */
import type { Cell, LevelData, SceneStep } from '../engine/world.ts';
import type { StageEntity } from '../render/stage.ts';

const WALK_MS = 330; // 走一格
const ALERT_MS = 850;
const MS_PER_TICK = 50;

type Act = Exclude<SceneStep, unknown[] | { act: unknown }>;
interface Walker { id: string; from: Cell; to: Cell; ms: number }

// 城門前是開闊的長方形草地。先試兩條直角路徑，同一行或列被擋才繞一格。
export function around(from: Cell, to: Cell, blocked: Cell): Cell[] {
  const [x, y] = from, [tx, ty] = to;
  const via = (corner: Cell): Cell[] => [corner, to];
  const routes = [via([x, ty]), via([tx, y])];
  if (y === ty) {
    const row = y === 4 ? 3 : y + 1;
    routes.push([[x, row], [tx, row], to]);
  }
  if (x === tx) {
    const col = x === 8 ? 7 : x + 1;
    routes.push([[col, y], [col, ty], to]);
  }
  return routes.find(path => path.every(([a,b], i) => {
    const [c,d] = path[i - 1] ?? from;
    return (blocked[0] - a) * (blocked[0] - c) > 0 || (blocked[1] - b) * (blocked[1] - d) > 0;
  }))!.filter(([a,b], i, path) => {
    const prev = path[i - 1] ?? from;
    return a !== prev[0] || b !== prev[1];
  });
}

export class Cutscene {
  private readonly entities: StageEntity[];
  /** 從牆裡（例如洞穴）出來的角色，走出來才看得見 */
  private readonly inside = new Map<string, Cell>();
  private act: { step: Act; walkers: Walker[]; start: number; ms: number; done: () => void } | null = null;

  /** atStart：從關卡檔的開場位置開始；打贏後的演出從現在的位置接著演 */
  constructor(level: LevelData, entities: StageEntity[], atStart = true) {
    this.entities = entities.map((e) => {
      const cell = atStart ? level.introStart?.[e.id] : undefined;
      if (!cell) return { ...e };
      if (level.tiles[cell[1]]?.[cell[0]] === '#') this.inside.set(e.id, cell);
      return { ...e, x: cell[0], y: cell[1] };
    });
  }

  /** 演完一個步驟時完成；減少動態時直接到位 */
  play(step: Act): Promise<void> {
    const walkers = 'move' in step ? Object.entries(step.move).map(([id, to]): Walker => {
      const e = this.find(id);
      return { id, from: [e.x, e.y], to, ms: Math.max(1, Math.hypot(to[0] - e.x, to[1] - e.y) * WALK_MS) };
    }) : [];
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ms = still && walkers.length ? 0 : walkers.length ? Math.max(...walkers.map((w) => w.ms)) : ALERT_MS;
    return new Promise((done) => { this.act = { step, walkers, start: performance.now(), ms, done }; });
  }

  /** 寶箱劇情兩人輪流走，另一人正站在目的地時先讓開。 */
  async approach(id: string, to: Cell, other: string): Promise<void> {
    const e = this.find(id), block = this.find(other);
    if (block.x === to[0] && block.y === to[1]) {
      const side = e.x === block.x && e.y === 4 ? 6 : block.x;
      await this.approach(other, [side, 4], id);
    }
    for (const point of around([e.x, e.y], to, [block.x, block.y])) {
      await this.play({ move: { [id]: point } });
    }
  }

  private find(id: string): StageEntity {
    const found = this.entities.find((e) => e.id === id);
    if (!found) throw new Error(`開場演出找不到角色「${id}」`);
    return found;
  }

  /** 這個畫面上每個角色的樣子 */
  at(now: number): StageEntity[] {
    const { act } = this;
    if (act) {
      const age = Math.max(0, now - act.start);
      const over = age >= act.ms;
      for (const { id, from, to, ms } of act.walkers) {
        const e = this.find(id);
        const t = over ? 1 : Math.min(1, age / ms);
        const [x, y] = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
        e.travelled += Math.hypot(x - e.x, y - e.y);
        [e.x, e.y] = [x, y];
        e.action = t < 1 ? 'walk' : 'idle';
        if (to[0] !== from[0]) e.facing = to[0] > from[0] ? 'right' : 'left';
      }
      if ('alert' in act.step) {
        const hero = this.entities.find((e) => e.kind === 'hero')!;
        for (const id of act.step.alert) {
          const e = this.find(id);
          e.alerted = over ? undefined : age / MS_PER_TICK;
          e.action = over ? 'idle' : 'alert';
          e.facing = hero.x < e.x ? 'left' : 'right';
        }
      }
      if (over) {
        this.act = null;
        act.done();
      }
    }
    for (const [id, [x, y]] of this.inside) {
      const e = this.find(id);
      e.fade = Math.min(1, Math.max(0, (Math.hypot(e.x - x, e.y - y) - 0.4) / 0.5));
    }
    return this.entities;
  }
}
