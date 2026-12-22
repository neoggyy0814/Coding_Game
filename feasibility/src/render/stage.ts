import { TICKS_PER_SECOND, type EntityState, type Frame, type LevelData } from '../engine/world.ts';
import type { Sprite } from './sprite.ts';

/** 將「只記變動」的紀錄還原成任一時刻的畫面狀態；兩刻之間以內插補足 */
export class Timeline {
  private readonly states: EntityState[][] = [];

  constructor(frames: Frame[]) {
    const current = new Map<string, EntityState>();
    let tick = 0;
    for (const frame of frames) {
      for (; tick < frame.tick; tick++) this.states.push([...current.values()]);
      for (const entity of frame.changed) current.set(entity.id, entity);
    }
    this.states.push([...current.values()]);
  }

  get lastTick(): number { return this.states.length - 1; }

  at(time: number): EntityState[] {
    const tick = Math.max(0, Math.min(Math.floor(time), this.lastTick));
    const now = this.states[tick]!;
    const next = this.states[Math.min(tick + 1, this.lastTick)]!;
    const t = Math.min(1, Math.max(0, time - tick));
    return now.map((e, i) => ({
      ...e, x: e.x + (next[i]!.x - e.x) * t, y: e.y + (next[i]!.y - e.y) * t,
    }));
  }
}

const VIEW_HEIGHT = 6;

export class Stage {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly sprite: Sprite;

  constructor(canvas: HTMLCanvasElement, sprite: Sprite) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.sprite = sprite;
  }

  get tile(): number { return this.canvas.height / VIEW_HEIGHT; }

  draw(level: LevelData, entities: EntityState[], tick: number): void {
    const { ctx, tile } = this;
    const seconds = tick / TICKS_PER_SECOND;
    level.tiles.forEach((row, y) => [...row].forEach((cell, x) => {
      ctx.fillStyle = cell === '#' ? '#5d6b63' : (x + y) % 2 ? '#b9d8a0' : '#c4e0ad';
      ctx.fillRect(x * tile, y * tile, tile + 1, tile + 1);
    }));
    ctx.strokeStyle = '#2f7d4f';
    ctx.lineWidth = tile / 14;
    ctx.beginPath();
    ctx.ellipse((level.goal.x + 0.5) * tile, (level.goal.y + 0.7) * tile, tile * 0.36, tile * 0.18, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 依腳底高度排序，較下方的角色蓋住較上方的角色
    for (const e of [...entities].sort((a, b) => a.y - b.y)) {
      const x = (e.x + 0.5) * tile;
      const y = (e.y + 0.85) * tile;
      if (e.kind === 'hero') {
        const animation = e.action === 'walk' ? 'walk' : 'idle';
        this.sprite.draw(ctx, animation, this.sprite.frameAt(animation, seconds), x, y, tile, e.facing === 'left' ? 'left' : 'right');
      } else {
        ctx.globalAlpha = e.health > 0 ? 1 : 0.25;
        ctx.fillStyle = e.action === 'attack' ? '#c2410c' : '#7c3aed';
        ctx.beginPath();
        ctx.ellipse(x, y - tile * 0.25, tile * 0.32, tile * 0.27, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      const top = y - tile * (e.kind === 'hero' ? 1.45 : 0.72);
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(x - tile * 0.35, top, tile * 0.7, tile * 0.08);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(x - tile * 0.35, top, (tile * 0.7 * e.health) / e.maxHealth, tile * 0.08);
      if (e.say) {
        ctx.font = `${tile * 0.24}px "Microsoft JhengHei", "Noto Sans TC", sans-serif`;
        const w = ctx.measureText(e.say).width + tile * 0.3;
        ctx.fillStyle = '#fff';
        ctx.fillRect(x + tile * 0.35, top - tile * 0.05, w, tile * 0.42);
        ctx.fillStyle = '#1f2937';
        ctx.fillText(e.say, x + tile * 0.5, top + tile * 0.25);
      }
    }
  }
}
