/** 同伴加入與換人上場的對話，酒館與城堡共用 */
import type { Line } from '../engine/world.ts';
import type { Point } from '../map/village.ts';
import { presentGift } from './gift.ts';
import { JOBS, type Job, type Loadout, type Outfit } from './loadout.ts';

/** 可以加入的人；accepted、declined 為答應與拒絕後說的話，starts 為加入後從哪裡開始玩，after 為過了哪一關才出現，met 為在哪裡、經過哪個事件認識 */
export interface Person { job: Exclude<Job, 'hero'>; wear: Outfit; gift?: string; meet: Line[]; swap: Line[]; ready: Line[]; yes?: string; no?: string; accepted?: Line[]; declined?: Line[]; starts?: string; after?: string; at?: Point; met?: { place: string; event: string } }

export interface PartyEvents {
  /** 對話後讓玩家選擇；畫面已經離開時回傳 null。onLine 在換到第幾句時呼叫 */
  ask(lines: Line[], yes: string, no: string, onLine?: (at: number) => void): Promise<boolean | null>;
  /** 說幾句話 */
  say(lines: Line[]): Promise<unknown>;
  /** 說明去哪裡換人 */
  whereToSwap(): string;
  /** 這個畫面能不能換人；塔門口不行 */
  swaps: boolean;
  /** 換人上場 */
  change(job: Job): Promise<void>;
  /** 有人加入，立刻存檔 */
  changed(): void;
  sound(name: string, volume: number): void;
}

/** 加入時的說明；帶來的東西都已經有了，就不說得到什麼 */
export const joinText = (loadout: Loadout, { job, wear, gift }: Pick<Person, 'job' | 'wear' | 'gift'>) => (gift && (job==='thief' || Object.values(wear).some((item) => !loadout.owns(item))) ? gift : '多了一位可以上場的同伴。');

/** 加入畫面下方的說明 */
export const joinNote = (whereToSwap: string) => `${whereToSwap}每個人的進度分開。`;

export const nameOf = (job: Job) => JOBS.find((j) => j.id === job)!.name;

/** 走到還沒加入的人旁邊；answered 在回答之後、其他事情之前呼叫。回傳答案，途中離開時為 null */
export async function invite(root: HTMLElement, person: Person, loadout: Loadout, urls: Record<string, string>, events: PartyEvents, { yes, no, onLine, answered }: { yes: string; no: string; onLine?: (at: number) => void; answered?: (joined: boolean) => void }): Promise<boolean | null> {
  const { job, wear, meet, accepted } = person;
  const agreed = await events.ask(meet, yes, no, onLine);
  if (agreed === null) return null;
  if (agreed && accepted) await events.say(accepted);
  if (root.hidden) return null;
  const text = joinText(loadout, person);
  if (agreed) loadout.join(job, wear);
  answered?.(agreed);
  if (!agreed) return false;
  events.changed();
  events.sound('equip', 0.9);
  await presentGift(root.querySelector<HTMLElement>('.gift')!, { title: `${nameOf(job)}加入了！`, icon: urls[`face_${job}.webp`]!, text, note: joinNote(events.whereToSwap()) });
  if (events.swaps && !root.hidden && await events.ask([[job, '現在就換我上場嗎？']], '換上場', '先不用')) await events.change(job);
  return true;
}

/** 和已經加入的人說話，換人上場 */
export async function swap({ job, swap, ready }: Person, loadout: Loadout, events: PartyEvents): Promise<void> {
  if (loadout.member === job) {
    if (await events.ask(ready, '換勇者上場', `由${nameOf(job)}上場`)) await events.change('hero');
  } else if (await events.ask(swap, '換上場', '不用')) await events.change(job);
}
