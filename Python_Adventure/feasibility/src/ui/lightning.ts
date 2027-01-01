/**
 * 閃電卷軸怎麼得到：魔法師打魔像失敗或打贏以後，小妖精飛來指路，城堡的廚娘再把卷軸交給他。
 * 台詞在 map/lightning.json；這裡決定什麼時候演、演到哪裡，存檔與換畫面由呼叫端處理。
 */
import fairies from '../../data/fairies.json' with { type: 'json' };
import type { SceneStep } from '../engine/world.ts';
import { drawFairy, ease, FLIGHT, leavingAt, type FairyArt, type Spot } from '../render/fairy.ts';

export const GOLEM_LEVEL = 'v1-15a';
export const LIGHTNING = 'scroll_lightning';
/** 完成過的事件：求助過、該來讚美、讚美過、拿到後廚娘多說一句 */
export const TOLD = { help: 'lightning-help', due: 'lightning-praise', praise: 'lightning-praised', tip: 'lightning-tip' } as const;
/** 在 12A 救過小妖精 */
const SAVED = 'fairy-saved';

type Step = [string, string] | { act: 'fairy' };
interface Choice { yes: string }
export interface LightningData {
  help: { saved: Step[]; unsaved: Step[]; both: Step[]; yes: string; no: string; again: string };
  praise: { lines: Step[]; yes: string; no: string };
  cook: Record<'help' | 'praise', { before: Step[]; after: Step[] } & Choice> & { reveal: Step[]; got: Step[]; later: Step[]; teach: Step[]; card: { text: string; code: string; worn: string; packed: string }; swap: { text: string; yes: string; no: string }; no: string };
  packed: string;
}

type Events = Pick<ReadonlySet<string>, 'has'>;
/** 小妖精來過、還沒拿到卷軸：廚娘頭上出現記號，點她就給 */
export const cookCalls = (events: Events, owns: boolean): boolean => !owns && (events.has(TOLD.help) || events.has(TOLD.praise));
/** 打贏後該來讚美，還沒來 */
export const praiseDue = (events: Events, owns: boolean): boolean => !owns && events.has(TOLD.due) && !events.has(TOLD.praise);
/** 救過寶箱裡那位就是她來，沒救過時來的是住在泉水裡的那位 */
export const visitorOf = (events: Events): 'fairy' | 'spring' => (events.has(SAVED) ? 'fairy' : 'spring');

/** 小妖精來說的話；最後一句讓玩家選擇，選完才飛走 */
export function visitLines({ help, praise }: LightningData, kind: 'help' | 'praise', events: Events): SceneStep[] {
  const who = visitorOf(events);
  const lines = kind === 'praise' ? praise.lines : [...who === 'fairy' ? help.saved : help.unsaved, ...help.both];
  const named = (text: string) => text.replace(/\{(chest|spring)\}/g, (_, id: 'chest' | 'spring') => fairies[id]);
  return lines.map((step) => (Array.isArray(step) ? [step[0] === 'fairy' ? who : step[0], named(step[1])] : step) as SceneStep);
}

/** 從右上方飛來要幾秒，繞一圈要幾秒；速度與大小沿用 12A */
const COME = { fly: 0.8, round: FLIGHT.round };
/** 來到 (x, y) 身旁 age 秒後在哪裡（地圖格） */
function comingTo([x, y]: [number, number], age: number): Spot {
  const fly = ease(age / COME.fly);
  const angle = -2 * Math.PI * ease((age - COME.fly) / COME.round);
  const bob = Math.sin((age - COME.fly - COME.round) * 2.4) * 0.04 * ease((age - COME.fly - COME.round) * 2);
  return { x: x + Math.cos(angle) * 0.95 + 5 * (1 - fly), y: y - 0.25 + Math.sin(angle) * 0.9 - 2.6 * (1 - fly) + bob, scale: 1 };
}

/** 飛在畫面上的小妖精：疊在關卡或地圖上面，不影響後面的畫面 */
export class Visitor {
  private readonly canvas: HTMLCanvasElement;
  private readonly art: FairyArt;
  private readonly tile: number;
  private readonly at: [number, number];
  private came = 0;
  private left: number | null = null;
  private frame = 0;

  /** at 為要找的人的中心，tile 為一格多大（畫布像素） */
  constructor(canvas: HTMLCanvasElement, art: FairyArt, at: [number, number], tile: number) {
    [this.canvas, this.art, this.tile, this.at] = [canvas, art, tile, [at[0] / tile, at[1] / tile]];
  }

  private get still(): boolean { return matchMedia('(prefers-reduced-motion: reduce)').matches; }

  /** 可以說下一句時完成 */
  play(act: 'enter' | 'leave'): Promise<void> {
    const now = performance.now() / 1000;
    if (act === 'enter') {
      this.came = now;
      this.canvas.hidden = false;
      this.paint();
    } else this.left = now;
    const seconds = this.still ? 0.4 : act === 'enter' ? COME.fly + COME.round : FLIGHT.away;
    return new Promise((done) => { setTimeout(done, seconds * 1000); });
  }

  private readonly paint = (): void => {
    const ctx = this.canvas.getContext('2d')!;
    const now = performance.now() / 1000;
    const [age, away] = [now - this.came, this.left === null ? null : now - this.left];
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const rest = comingTo(this.at, COME.fly + COME.round);
    if (this.still) drawFairy(ctx, this.art, this.tile, rest, 'hover', 0, Math.min(1, age / 0.4) * (away === null ? 1 : Math.max(0, 1 - away / 0.4)));
    else if (away === null) drawFairy(ctx, this.art, this.tile, comingTo(this.at, age), 'hover', age);
    else if (away < FLIGHT.away) drawFairy(ctx, this.art, this.tile, leavingAt(rest, away), 'fly_up', away, 1 - ease((away - FLIGHT.away + 0.4) / 0.4));
    this.frame = requestAnimationFrame(this.paint);
  };

  end(): void {
    cancelAnimationFrame(this.frame);
    this.canvas.hidden = true;
  }
}

/** 廚娘拿出貝殼寶箱並打開，光柔和透出；演完自己收起來 */
export async function openShell(box: HTMLElement, urls: Record<string, string>): Promise<void> {
  const image = (name: string, kind: string) => `<img class="${kind}" src="${urls[name]}" alt="">`;
  box.innerHTML = `<div class="shell">${image('quest_chest_closed_256.webp', 'closed')}${image('quest_chest_open_256.webp', 'opened')}${image('quest_chest_open_glow_256.webp', 'opened glow')}</div>`;
  box.hidden = false;
  await new Promise((done) => { setTimeout(done, 2200); });
  box.hidden = true;
}
