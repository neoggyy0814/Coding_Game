/** 換人上場的按鈕：整裝畫面、村莊、酒館與城堡共用。只列已經加入的人；測試場裡每個職業都能試 */
import { figureOf } from '../render/hero.ts';
import { JOBS, type Job, type Loadout } from './loadout.ts';
import type { HeroId } from './save.ts';

export class SwapBar {
  private readonly root: HTMLElement;
  private readonly loadout: Loadout;
  private readonly urls: Record<string, string>;

  constructor(root: HTMLElement, loadout: Loadout, urls: Record<string, string>, change: (job: Job) => void) {
    this.root = root;
    this.loadout = loadout;
    this.urls = urls;
    root.addEventListener('click', (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>('button[data-job]');
      if (button && button.dataset.job !== loadout.job) change(button.dataset.job as Job);
    });
  }

  private get people(): (typeof JOBS)[number][] {
    const { trial, joined } = this.loadout;
    return trial ? JOBS : JOBS.filter(({ id }) => joined.includes(id));
  }

  get alone(): boolean { return this.people.length < 2; }

  /** 上場中的人不能點，但仍可以停在上面，換人後鍵盤焦點才不會跑掉 */
  render(hero: HeroId, shown = true): void {
    this.root.innerHTML = this.alone || !shown ? '' : this.people.map(({ id, name }) => {
      const on = id === this.loadout.job;
      return `<button data-job="${id}" ${on ? `aria-disabled="true" aria-label="${name}，上場中"` : ''}><img src="${this.urls[`face_${figureOf(id, hero)}.webp`]}" alt=""><span>${on ? '上場中' : `換成${name}`}</span></button>`;
    }).join('');
  }

  focus(): void { this.root.querySelector<HTMLElement>('[aria-disabled]')?.focus(); }
}

/** 村莊、酒館、城堡右欄「現在上場」：點了打開換人的按鈕，選完收起來，留在原地 */
export class SwapCard {
  private readonly card: HTMLElement;
  private readonly box: HTMLElement;
  private readonly bar: SwapBar;
  private readonly note: HTMLElement;
  private readonly loadout: Loadout;
  private readonly urls: Record<string, string>;

  constructor(screen: HTMLElement, loadout: Loadout, urls: Record<string, string>, change: (job: Job) => void) {
    this.card = screen.querySelector<HTMLElement>('.on-stage')!;
    this.box = screen.querySelector<HTMLElement>('.swap-box')!;
    this.note = screen.querySelector<HTMLElement>('.swap-note')!;
    this.loadout = loadout;
    this.urls = urls;
    this.bar = new SwapBar(this.box.querySelector<HTMLElement>('.swap-bar')!, loadout, urls, (job) => {
      this.open(false);
      this.card.focus();
      change(job);
    });
    this.card.onclick = () => this.open(Boolean(this.box.hidden));
    this.box.onkeydown = (event) => {
      if (event.key !== 'Escape') return;
      this.open(false);
      this.card.focus();
    };
  }

  private open(on: boolean): void {
    this.box.hidden = !on;
    this.card.setAttribute('aria-expanded', String(on));
  }

  render(hero: HeroId): void {
    const { name, id } = this.loadout.jobInfo;
    this.card.innerHTML = `<img src="${this.urls[`face_${figureOf(id, hero)}.webp`]}" alt=""><span>現在上場<b class="title">${name}</b></span><em>換人</em>`;
    this.bar.render(hero);
    this.box.querySelector<HTMLElement>('p')!.hidden = !this.bar.alone;
    this.note.hidden = this.bar.alone;
  }

  /** 離開畫面再回來時是收起來的 */
  close(): void { this.open(false); }
}
