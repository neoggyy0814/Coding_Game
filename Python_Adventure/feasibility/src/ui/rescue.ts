/**
 * 任務寶箱：勇者打贏後打開，小妖精飛出來，女神的光落在劍上，學會招式；其他職業是一箱金幣。
 * 這裡決定演到哪裡，畫法在 render/fairy.ts。給不給、有沒有給過由呼叫端記錄。
 */
import type { Cell, QuestAct, QuestChest } from '../engine/world.ts';
import { drawBeam, drawFairy, drawQuestChest, drawSoftGlow, ease, FLIGHT, flightAt, leavingAt, mouthOf, shakeAt, type FairyArt, type Spot } from '../render/fairy.ts';
import type { Ground, StageEntity, StageExtra } from '../render/stage.ts';

const TICKS = 20;
/** 開箱的動作幾秒，第幾秒箱子打開 */
const OPENING = { all: 0.6, lid: 0.3 };
/** 舉劍的光：畫面變暗與光柱、劍身發光各在第幾秒完成，停到第幾秒，第幾秒淡完 */
const LIGHT = { beam: 1, blade: [0.4, 1.4], hold: 2.4, end: 3.2, dim: 0.2 } as const;
/** 舉著劍時劍身中央、空手時手的位置（地圖格，從勇者那一格的左上角算） */
const BLADE: Cell = [0.251, -0.759];
const HAND: Cell = [0.49, -0.5];

export class Rescue implements StageExtra {
  private readonly art: FairyArt | null;
  private readonly data: QuestChest;
  readonly kind: 'skill' | 'gold';
  /** 各個動作從什麼時候開始（秒） */
  private readonly since: Partial<Record<QuestAct, number>> = {};
  private staging = false;
  /** 手上的武器有沒有劍；決定光對準哪裡 */
  private readonly blade: () => string | undefined;

  constructor(art: FairyArt | null, data: QuestChest, kind: 'skill' | 'gold', blade: () => string | undefined) {
    [this.art, this.data, this.kind, this.blade] = [art, data, kind, blade];
  }

  private get still(): boolean { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
  private get now(): number { return performance.now() / 1000; }
  /** 這個動作開始後幾秒；還沒開始是 null */
  private age(act: QuestAct, now = this.now): number | null { const at = this.since[act]; return at === undefined ? null : Math.max(0, now - at); }

  /** 開始打贏後的演出 */
  begin(): void { this.staging = true; }
  /** 演完或略過：寶箱留著打開的樣子，小妖精已經離開 */
  end(): void {
    this.staging = false;
    this.since[this.kind === 'gold' ? 'gold' : 'open'] ??= 0;
    if (this.kind === 'skill') this.since.leave ??= 0;
  }

  /** 演一個動作，可以說下一句時完成 */
  play(act: QuestAct): Promise<void> {
    this.since[act] = this.now;
    const seconds = { stir: 0.9, open: OPENING.all, gold: OPENING.all + 0.9, fairy: this.still ? 0.5 : FLIGHT.out + FLIGHT.round, light: LIGHT.blade[1] + 0.4, learn: 0, leave: this.still ? 0.5 : FLIGHT.away }[act];
    return new Promise((done) => { setTimeout(done, seconds * 1000); });
  }

  /** 演出時勇者的樣子：開箱時面向寶箱，女神的光落下時舉著劍 */
  dress(entities: StageEntity[]): StageEntity[] {
    if (!this.staging) return entities;
    const raised = this.age('light') !== null && this.age('leave') === null;
    const [x, y] = this.data.front;
    const direction = this.data.x !== x ? this.data.x > x ? 'right' : 'left' : this.data.y > y ? 'down' : 'up';
    const facing: StageEntity['facing'] | null = this.age('open') === null && this.age('gold') === null ? null : this.age('fairy') === null ? direction : 'down';
    return entities.map((e) => ({ ...e, note: null, calm: true, ...(e.kind === 'hero' && e.action === 'idle' && { ...(facing && { facing }), ...(raised && { raised }) }) }));
  }

  ground(base: Ground, now: number): Ground {
    if (!this.staging) return base;
    const gold = this.age('gold', now);
    const age = gold ?? this.age('open', now);
    if (age === null) return base;
    const cell: Cell = [this.data.x, this.data.y];
    return { ...base, empty: gold === null, ...(age < OPENING.all ? { opening: age * TICKS } : gold !== null && age < OPENING.all + 1.3 ? { held: { kind: 'chest', cell, age: (age - OPENING.all) * TICKS } } : {}) };
  }

  private get target(): Cell {
    const [x, y] = this.data.ceremony;
    const [dx, dy] = this.blade() === undefined ? HAND : BLADE;
    return [x + dx, y + dy];
  }
  /** 光有多亮：[光柱, 劍身] */
  private lightAt(now: number): [number, number] {
    const age = this.age('light', now);
    if (age === null || age > LIGHT.end || !this.staging) return [0, 0];
    const fade = 1 - ease((age - LIGHT.hold) / (LIGHT.end - LIGHT.hold));
    return [ease(age / LIGHT.beam) * fade, ease((age - LIGHT.blade[0]) / (LIGHT.blade[1] - LIGHT.blade[0])) * fade];
  }

  under(ctx: CanvasRenderingContext2D, tile: number, now: number): void {
    if (this.art && this.kind === 'skill') {
      const { art, data } = this;
      const opened = this.age('open', now);
      const stirred = this.age('stir', now);
      const isOpen = opened !== null && opened >= OPENING.lid;
      const shake = this.still || this.staging ? undefined : stirred !== null && stirred < 1 ? stirred : shakeAt(now);
      drawQuestChest(ctx, art, tile, [data.x, data.y], now, isOpen, { shake, ...(isOpen ? { light: this.still ? 0.8 : undefined } : stirred !== null && stirred < 1.5 ? { light: 1 } : this.still ? { light: 0.65 } : {}) });
    }
    const [beam] = this.lightAt(now);
    if (!beam || !this.art) return;
    ctx.fillStyle = `rgba(12, 14, 40, ${LIGHT.dim * beam})`;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    drawBeam(ctx, this.art.beam, tile, this.target, beam, this.still ? 1 : ease(this.age('light', now)! / LIGHT.beam));
  }

  /** 疊在劍上的光；沒有專用圖時回傳 null，改在 over 畫柔光 */
  get shine(): { image: ImageBitmap; alpha: number } | null {
    const image = this.art?.swords[this.blade() ?? ''];
    const alpha = this.lightAt(this.now)[1];
    return image && alpha ? { image, alpha } : null;
  }

  get prize(): { cell: Cell; opened: boolean } | null {
    return this.kind === 'gold' ? { cell: [this.data.x, this.data.y], opened: (this.age('gold') ?? 0) >= OPENING.lid } : null;
  }

  over(ctx: CanvasRenderingContext2D, tile: number, now: number): void {
    const { art } = this;
    if (!art) return;
    const [beam, blade] = this.lightAt(now);
    if (beam) {
      if (!this.shine) drawSoftGlow(ctx, tile, this.target, blade);
      drawBeam(ctx, art.sparkles, tile, this.target, blade, 1);
    }
    if (this.kind !== 'skill') return;
    this.drawFairy(ctx, art, tile, now);
  }

  private drawFairy(ctx: CanvasRenderingContext2D, art: FairyArt, tile: number, now: number): void {
    const out = this.age('fairy', now);
    if (out === null) return;
    const chest = mouthOf([this.data.x, this.data.y]);
    const away = this.age('leave', now);
    const resting: Spot = flightAt(chest, this.data.ceremony, FLIGHT.out + FLIGHT.round);
    if (this.still) {
      const alpha = Math.min(1, out / 0.4) * (away === null ? 1 : Math.max(0, 1 - away / 0.4));
      if (alpha) drawFairy(ctx, art, tile, resting, 'hover', 0, alpha);
      return;
    }
    if (away !== null) {
      if (away < FLIGHT.away) drawFairy(ctx, art, tile, leavingAt(resting, away), 'fly_up', away, 1 - ease((away - FLIGHT.away + 0.4) / 0.4));
      return;
    }
    const { motion, ...spot } = flightAt(chest, this.data.ceremony, out);
    drawFairy(ctx, art, tile, spot, motion, out);
  }
}
