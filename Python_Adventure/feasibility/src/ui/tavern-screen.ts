/** 酒館：點人物說話，讓同伴加入，或換人上場。內容在 map/tavern.json。 */
import type { Point } from '../map/village.ts';
import { figureOf } from '../render/hero.ts';
import { portrait } from './equip-screen.ts';
import type { Loadout } from './loadout.ts';
import { invite, nameOf, swap, type PartyEvents, type Person } from './party.ts';
import type { HeroId } from './save.ts';

/** 坐著與起身的動作圖；hit、stand 與 headTop 從 at 算起 */
interface Frames { image: string; frames: number; frameMs: number[]; headTop: number[][] }
interface Pose { hit: number[]; stand: number[]; sit: Frames & { order: number[] }; rise: Frames }
/** at 為腳底的位置 */
export interface TavernData { background: string; height: number; stool: string; poses: Record<string, Pose>; yes: string; no: string; people: (Person & { at: Point })[] }

const VIEW = { width: 1280, height: 768 };
/** 畫面上的寬度 */
const SHOWN_WIDTH = 1050;
/** 名牌最高到這裡，再上去會被「酒館」的橫幅擋住 */
const NAME_TOP = 88;
/** 展示圖裡，人物從頭頂到腳底的高度，以及腳底的位置（512×512） */
const FIGURE = { height: 390, foot: 471, size: 512 };
const SHRINK = SHOWN_WIDTH / VIEW.width;
const isStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface TavernEvents extends PartyEvents {
  /** 過了這一關沒有 */
  passed(level: string): boolean;
}

export class TavernScreen {
  private readonly root: HTMLElement;
  private readonly data: TavernData;
  private readonly urls: Record<string, string>;
  private readonly loadout: Loadout;
  private readonly events: TavernEvents;
  /** 起身或對話途中不能再點人 */
  private busy = false;
  /** 每個人起身到第幾步：0 坐著，中間是起身的每一格，STANDING 站好了 */
  private readonly steps = new Map<string, number>();
  /** 每次進來加一；離開前還沒做完的事就不再繼續 */
  private visit = 0;
  /** 每個人最近一次起身或坐下；換方向時，前一次就停下 */
  private readonly moves = new Map<string, number>();
  hero: HeroId = 'hero';

  constructor(root: HTMLElement, data: TavernData, urls: Record<string, string>, loadout: Loadout, events: TavernEvents) {
    this.root = root;
    this.data = data;
    this.urls = urls;
    this.loadout = loadout;
    this.events = events;
    root.querySelector('.people')!.addEventListener('click', (e) => {
      const job = (e.target as Element).closest('button')?.dataset.job;
      const person = data.people.find((p) => p.job === job);
      if (person && !this.busy) void this.meet(person);
    });
  }

  open(): void {
    // 進來才載入背景
    this.root.querySelector<HTMLImageElement>('.tavern-view > img')!.src = this.urls[this.data.background]!;
    this.busy = false;
    this.steps.clear();
    this.moves.clear();
    const visit = ++this.visit;
    this.render();
    // 坐著的動作；離開或再次進來就停
    const loop = (now: number) => {
      if (visit !== this.visit || this.root.hidden) return;
      this.breathe(now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  private async meet(person: Person): Promise<void> {
    const { root, loadout, urls, events, data, visit } = this;
    const left = () => visit !== this.visit || root.hidden;
    this.busy = true;
    await this.shift(person.job, true);
    if (left()) return;
    if (loadout.joined.includes(person.job)) await swap(person, loadout, events);
    else await invite(root, person, loadout, urls, events, { yes: person.yes ?? data.yes, no: person.no ?? data.no, answered: () => this.render() });
    if (left()) return;
    this.busy = false;
    this.render();
    this.focus(person.job);
    void this.shift(person.job, false);
  }

  /** 一格一格起身或坐下，從現在的姿勢接著做 */
  private async shift(job: string, up: boolean): Promise<void> {
    const { frameMs } = this.data.poses[job]!.rise;
    const standing = frameMs.length + 1;
    const [visit, move] = [this.visit, (this.moves.get(job) ?? 0) + 1];
    this.moves.set(job, move);
    let step = this.steps.get(job) ?? 0;
    if (isStill()) step = up ? standing - 1 : 1; // 直接換到最後的姿勢
    while (step !== (up ? standing : 0)) {
      step += up ? 1 : -1;
      this.steps.set(job, step);
      this.place(job);
      const wait = frameMs[step - 1];
      if (wait === undefined) continue;
      await new Promise((resolve) => { setTimeout(resolve, wait); });
      if (visit !== this.visit || this.moves.get(job) !== move) return;
    }
  }

  /** 換成現在姿勢的圖，名牌跟著頭頂 */
  private place(job: string): void {
    const button = this.root.querySelector<HTMLElement>(`[data-job="${job}"]`);
    if (!button) return;
    const { hit, stand, sit, rise } = this.data.poses[job]!;
    const foot = this.data.people.find((p) => p.job === job)!.at[1];
    const step = this.steps.get(job) ?? 0;
    const pose = step === 0 ? 'sit' : step <= rise.frames ? 'rise' : 'stand';
    button.dataset.pose = pose;
    if (pose === 'rise') this.show(button, 'rise', step - 1);
    const [x, y] = pose === 'sit' ? sit.headTop[0]! : pose === 'rise' ? rise.headTop[step - 1]! : stand;
    Object.assign(button.querySelector<HTMLElement>('.name')!.style, { left: `${(x! - hit[0]!) * SHRINK}px`, top: `${(Math.max(y!, NAME_TOP - foot) - hit[1]!) * SHRINK}px` });
  }

  private show(button: HTMLElement, sheet: 'sit' | 'rise', frame: number): void {
    button.querySelector<HTMLElement>(`.${sheet}`)!.style.backgroundPositionX = `${-frame * FIGURE.size}px`;
  }

  /** 坐著時的小動作；每個人錯開，不會同時眨眼 */
  private breathe(now: number): void {
    if (isStill()) return;
    this.root.querySelectorAll<HTMLElement>('.people [data-pose=sit]').forEach((button, i) => {
      const { order, frameMs } = this.data.poses[button.dataset.job!]!.sit;
      let left = (now + i * 900) % frameMs.reduce((a, b) => a + b, 0);
      let at = 0;
      while (left >= frameMs[at]!) left -= frameMs[at++]!;
      this.show(button, 'sit', order[at]!);
    });
  }

  /** 換了人，重畫標示 */
  refresh(): void { if (!this.root.hidden) this.render(); }

  private focus(job: string): void { this.root.querySelector<HTMLElement>(`[data-job="${job}"]`)?.focus(); }

  private render(): void {
    const { loadout, data, urls } = this;
    const scale = (data.height / FIGURE.height) * SHRINK;
    this.root.querySelector('.people')!.innerHTML = data.people.filter(({ after }) => !after || this.events.passed(after)).map(({ job, at: [x, y], wear }) => {
      const joined = loadout.joined.includes(job);
      const state = loadout.member === job ? '上場中' : joined ? '已加入' : '';
      const { hit, sit, rise } = data.poses[job]!;
      const [left, top, width, height] = hit.map((n) => n * SHRINK) as [number, number, number, number];
      // 每張圖都以腳底對準同一點
      const same = `left: ${-left - 256}px; top: ${-top - FIGURE.foot}px; transform: scale(${scale}); transform-origin: 256px ${FIGURE.foot}px`;
      const sheet = (name: string, { image, frames }: Frames) => `<i class="${name}" style="${same}; background: url(${urls[image]}) 0 0/${frames * FIGURE.size}px ${FIGURE.size}px no-repeat"></i>`;
      return `<button data-job="${job}" style="left:${x * SHRINK + left}px; top:${y * SHRINK + top}px; width:${width}px; height:${height}px; --foot-x:${-left}px; --foot-y:${-top}px" aria-label="${nameOf(job)}${state && `，${state}`}">
        <i class="stool" style="${same}; background: url(${urls[data.stool]}) 0 0/100% no-repeat"></i>${sheet('sit', sit)}${sheet('rise', rise)}
        <i class="portrait" style="${same}">${portrait(figureOf(job, this.hero), joined ? loadout.outfitOf(job) : wear, urls)}</i>
        <span class="title name">${nameOf(job)}${state && `<small>${state}</small>`}</span></button>`;
    }).join('');
    for (const { job } of data.people) this.place(job);
    const { member } = loadout;
    this.root.querySelector('.on-stage')!.innerHTML = `<img src="${urls[`face_${figureOf(member, this.hero)}.webp`]}" alt=""><span>現在上場<b class="title">${nameOf(member)}</b></span>`;
    this.root.querySelector('.goal')!.textContent = member === 'hero' ? '點同伴，和他們說話。' : `離開後選一條路出發，就由${nameOf(member)}上場。`;
  }
}
