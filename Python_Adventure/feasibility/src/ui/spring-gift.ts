/**
 * 精靈之泉：第一次用自己過關時，小妖精從泉水裡飛出來，把專用裝備送到上場的人手上。
 * 只演動作，不說話也不記事件；給什麼、給過沒有由呼叫端決定。
 */
import type { Spring } from '../engine/world.ts';
import { drawBurst, drawFairy, drawGift, drawSoftGlow, drawSpring, ease, FLIGHT, flightAt, leavingAt, type FairyArt, type Spot } from '../render/fairy.ts';
import type { Ground, StageEntity, StageExtra } from '../render/stage.ts';

const TICKS = 20;
/** 第幾秒：小妖精飛出來、裝備浮出水面、開始飄過去、接住、可以說話；still 為減少動態效果時 */
const PLAN = { fairy: 0.8, rise: 2.5, drift: 3.5, take: 4.5, told: 5.1, still: { take: 1, told: 1.6 } } as const;
/** 泉水的光幾秒亮起來，離開時幾秒暗下去 */
const GLOW = { in: 1.2, out: 1.2 };
/** 小妖精繞過上場的人，停在前方偏上（角度） */
const TURN: [number, number] = [65, 325];
/** 舉著武器時武器的中央、空手舉起來的位置（地圖格，從那個人那一格的左上角算） */
const BLADE = [0.251, -0.759] as const;
const HAND = [0.49, -0.61] as const;
/** 比平常拿東西再舉高一點，不碰到頭髮（地圖格） */
const LIFT = 0.16;

export class SpringGift implements StageExtra {
  private readonly art: FairyArt;
  private readonly data: Spring;
  private readonly icon: ImageBitmap;
  /** 舉得高的武器用舉劍的姿勢，其他的用拾取的姿勢拿在手上 */
  private readonly raised: boolean;
  /** 接住的那一刻：換上手裡的圖 */
  private readonly onTake: () => void;
  private start: number | null = null;
  private left: number | null = null;
  private taken = false;
  private ended = false;
  private hurried: (() => void) | null = null;
  private fast = false;

  constructor(art: FairyArt, data: Spring, icon: ImageBitmap, raised: boolean, onTake: () => void) {
    [this.art, this.data, this.icon, this.raised, this.onTake] = [art, data, icon, raised, onTake];
  }

  private get still(): boolean { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
  private get now(): number { return performance.now() / 1000; }
  private get plan(): { take: number; told: number } { return this.still ? PLAN.still : PLAN; }
  private age(now = this.now): number | null { return this.start === null ? null : Math.max(0, now - this.start); }
  readonly shine = null;
  readonly prize = null;

  /** 演到接住為止；fairy、take 為該出聲的時候 */
  play(sound: (at: 'fairy' | 'take') => void): Promise<void> {
    this.start = this.now;
    const { take, told } = this.plan;
    return new Promise((done) => {
      const timers = [
        setTimeout(() => sound('fairy'), this.still ? 0 : PLAN.fairy * 1000),
        setTimeout(() => { this.take(); sound('take'); }, take * 1000),
        setTimeout(done, told * 1000),
      ];
      this.hurried = () => {
        for (const timer of timers) clearTimeout(timer);
        this.hurried = null;
        this.start = this.now - told;
        if (!this.taken) sound('take');
        this.take();
        done();
      };
      if (this.fast) this.hurried();
    });
  }
  /** 點一下：直接到接住裝備的樣子 */
  hurry(): void {
    this.fast = true;
    this.hurried?.();
  }
  private take(): void {
    if (this.taken || this.ended) return;
    this.taken = true;
    this.onTake();
  }
  /** 小妖精往上飛走，泉水暗下來 */
  leave(): Promise<void> {
    this.left = this.now;
    return new Promise((done) => { setTimeout(done, (this.still ? 0.5 : FLIGHT.away * 0.75) * 1000); });
  }
  end(): void { this.ended = true; }

  dress(entities: StageEntity[]): StageEntity[] {
    const standing = entities.filter((e) => e.kind === 'hero' || e.health > 0); // 倒下的敵人已經消失了
    if (this.ended) return standing;
    return standing.map((e) => ({ ...e, calm: true, ...(e.kind === 'hero' && e.action === 'idle' && (this.taken ? { facing: 'down' as const, raised: this.raised } : { facing: 'right' as const })) }));
  }
  ground(base: Ground, now: number): Ground {
    const clean = { ...base, held: undefined, opening: undefined };
    if (!this.taken || this.raised || this.ended) return clean;
    return { ...clean, held: { kind: 'gear', lift: LIFT, cell: this.data.front, age: Math.max(0, this.age(now)! - this.plan.take) * TICKS } };
  }

  /** 泉水的光有多亮 */
  private glow(now: number): number {
    const age = this.age(now);
    if (age === null || this.ended) return 0;
    return ease(age / GLOW.in) * (this.left === null ? 1 : 1 - ease((now - this.left) / GLOW.out));
  }
  under(ctx: CanvasRenderingContext2D, tile: number): void {
    const now = this.now;
    const alpha = this.glow(now);
    if (alpha) drawSpring(ctx, tile, [this.data.x, this.data.y], this.still ? null : this.age(now)!, alpha);
  }

  over(ctx: CanvasRenderingContext2D, tile: number): void {
    const now = this.now;
    const age = this.age(now);
    if (age === null || this.ended) return;
    const { x, y, front } = this.data;
    const { take } = this.plan;
    const rest = this.flight(FLIGHT.out + FLIGHT.round);
    this.fairy(ctx, tile, now, age, rest);
    const [dx, dy] = this.raised ? BLADE : HAND;
    const hand = { x: front[0] + dx, y: front[1] + dy };
    if (age < take) {
      const alpha = ease((age - (this.still ? 0.4 : PLAN.rise)) / 0.5);
      if (!alpha) return;
      // 從水面浮到小妖精下面，再一起飄到手上
      const up = ease((age - PLAN.rise) / (PLAN.drift - PLAN.rise));
      const go = ease((age - PLAN.drift) / (PLAN.take - PLAN.drift));
      const from = { x: x + (rest.x - x) * up, y: y + (rest.y + 0.62 - y) * up };
      const at = this.still ? hand : { x: from.x + (hand.x - from.x) * go, y: from.y + (hand.y - from.y) * go - Math.sin(go * Math.PI) * 0.12 };
      drawGift(ctx, tile, this.icon, at, this.still ? 0 : age, alpha);
    } else {
      const since = age - take;
      const fade = this.left === null ? 1 : 1 - ease((now - this.left) / GLOW.out);
      if (this.raised) drawSoftGlow(ctx, tile, [hand.x, hand.y], ease(since / 0.3) * 0.6 * fade);
      drawBurst(ctx, tile, hand, this.still ? null : since, fade);
    }
  }

  /** 小妖精飛出來 age 秒後在哪裡；武器飄過去時稍微跟著靠近 */
  private flight(age: number): ReturnType<typeof flightAt> { return flightAt([this.data.x, this.data.y], this.data.front, age, TURN); }
  private fairy(ctx: CanvasRenderingContext2D, tile: number, now: number, age: number, rest: Spot): void {
    const away = this.left === null ? null : now - this.left;
    if (this.still) {
      const alpha = ease(age / 0.6) * (away === null ? 1 : Math.max(0, 1 - away / 0.4));
      if (alpha) drawFairy(ctx, this.art, tile, rest, 'hover', 0, alpha);
      return;
    }
    if (away !== null) {
      if (away < FLIGHT.away) drawFairy(ctx, this.art, tile, leavingAt(rest, away), 'fly_up', away, 1 - ease((away - FLIGHT.away + 0.4) / 0.4));
      return;
    }
    const out = age - PLAN.fairy;
    if (out < 0) return;
    const { motion, ...spot } = this.flight(out);
    drawFairy(ctx, this.art, tile, spot, motion, out);
  }
}
