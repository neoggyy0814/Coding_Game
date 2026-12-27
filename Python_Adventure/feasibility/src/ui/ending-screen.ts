/**
 * 結局：補上咒語的最後一行 → 大家變回原來的大小 → 草莓蛋糕派對與合照。內容在 map/ending.json。
 * 只負責畫面與順序；對話由外面播放，途中離開時 say 回傳 false，後面就不再繼續。
 */
import type { EndingAct } from '../engine/world.ts';

type Line = [string, string];
type Step = Line | { act: EndingAct };
export interface EndingData {
  speakers: Record<string, { name: string; face?: string }>;
  tower: { background: string; lines: Line[]; spell: string[]; blank: string; choices: string[]; answer: string; ask: string; wrong: string; right: string };
  gate: { background: string; lines: Line[]; troll: Line[] };
  party: { background: string; king: Line[]; goblin: Line[]; /** 一句話，或依序的幾句話與演出 */
  members: Record<string, string | (string | { act: EndingAct })[]>; goddess: Line[] };
}
export interface EndingEvents {
  /** act 演出穿插在中間的動作，演完自動接下一句 */
  say(lines: Step[], act: () => Promise<void>): Promise<boolean>;
  /** 勇者與已經加入的人，勇者在最前面；html 為正面的全身圖 */
  party(): { job: string; name: string; html: string }[];
  /** 敵人站著的動作圖 */
  idle(look: string): { url: string; frames: number };
  sound(name: string): void;
  leave(): void;
}
/** x、foot 為腳底中間的位置，height 為圖的高度（像素） */
interface Figure { id: string; html: string; x: number; foot: number; height: number; label?: string }

const WIDTH = 1440;
/** 草莓的高度；選錯一次換下一個，最後一個不再變大 */
const BERRY = [500, 610, 700];
/** 全身圖是 512×512，人物高 390、腳底在 471 */
const BODY = { size: 512, height: 390, foot: 471 };
/** 治療的光多久（毫秒） */
const HEAL_MS = 1400;
const wait = (ms: number) => new Promise((resolve) => { setTimeout(resolve, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms); });

export class EndingScreen {
  private readonly root: HTMLElement;
  private readonly data: EndingData;
  private readonly urls: Record<string, string>;
  private readonly events: EndingEvents;
  /** 每次進來加一；離開或重來以後，前一次就停下 */
  private visit = 0;

  constructor(root: HTMLElement, data: EndingData, urls: Record<string, string>, events: EndingEvents) {
    [this.root, this.data, this.urls, this.events] = [root, data, urls, events];
    this.part('.leave').addEventListener('click', () => events.leave());
  }

  private part<T extends HTMLElement>(selector: string): T { return this.root.querySelector<T>(selector)!; }

  async play(): Promise<void> {
    const visit = ++this.visit;
    const { tower, gate, party } = this.data;
    const going = () => visit === this.visit && !this.root.hidden;
    const say = async (lines: Step[]) => await this.events.say(lines, () => this.heal()) && going();
    this.part('.the-end').hidden = this.part('.spell').hidden = true;

    this.scene('tower', tower.background);
    this.swell(0);
    if (!await say(tower.lines)) return;
    for (let wrong = 0; ; wrong++) {
      const right = await this.choose(wrong > 0);
      if (!going()) return;
      if (right) break;
      this.events.sound('warn');
      this.swell(Math.min(wrong + 1, BERRY.length - 1));
    }
    this.events.sound('hint');
    this.part('.berry').classList.add('fading');
    await wait(1600);
    if (!going()) return;
    this.part('.spell').hidden = true;

    this.scene('gate', gate.background);
    this.cast([this.enemy('slime', 'slime', 380, 610, 130), this.enemy('hobgoblin', 'goblin_big_pants', 640, 610, 250)]);
    if (!await say(gate.lines)) return;
    this.cast([this.enemy('slime', 'slime', 250, 610, 130), this.enemy('hobgoblin', 'goblin_big_pants', 470, 610, 250), this.picture('troll', 'troll_mini.webp', 800, 560, 170)]);
    if (!await say(gate.troll)) return;

    this.scene('party', party.background);
    const members = this.events.party();
    this.cast([this.picture('king', 'king.webp', 160, 590, 250), this.enemy('goblin', 'goblin', 1290, 590, 210), ...this.row(members, 330, 1130, 590, 215)]);
    const speeches = members.flatMap(({ job }) => [party.members[job] ?? []].flat().map((step): Step => (typeof step === 'string' ? [job, step] : step)));
    for (const lines of [party.king, party.goblin, speeches, party.goddess]) if (!await say(lines)) return;

    this.scene('photo', party.background);
    this.cast([this.picture('king', 'king.webp', 190, 610, 270), this.picture('troll', 'troll_mini.webp', 1270, 610, 180), ...this.row(members, 360, 1100, 640, 260)]);
    this.part('.the-end').hidden = false;
    this.part('.leave').focus();
  }

  /** 治療的光：國王腳下的光圈與身後的柔光；減少動態時只淡入淡出 */
  private async heal(): Promise<void> {
    const light = document.createElement('div');
    light.className = 'heal';
    light.style.setProperty('--time', `${HEAL_MS}ms`);
    light.innerHTML = '<b></b><u></u><s></s><s></s><s></s><s></s>';
    this.part('.cast [data-id=king]').prepend(light);
    this.events.sound('hint');
    await new Promise((resolve) => { setTimeout(resolve, HEAL_MS); });
    light.remove();
  }

  private scene(name: string, background: string): void {
    this.root.dataset.scene = name;
    this.part<HTMLImageElement>('.view').src = this.urls[background]!;
    this.part('.cast').replaceChildren();
    this.part('.berry').hidden = name !== 'tower';
    this.part('.berry').classList.remove('fading');
  }

  /** 草莓變大，兩邊的人往牆邊擠 */
  private swell(size: number): void {
    const height = BERRY[size]!;
    const berry = this.part<HTMLImageElement>('.berry');
    berry.src = this.urls['giant_strawberry.webp']!;
    berry.style.height = `${height}px`;
    const members = this.events.party();
    const half = Math.ceil(members.length / 2);
    const inner = WIDTH / 2 - height * 0.38; // 草莓的寬約為高的 0.76
    this.cast([...this.row(members.slice(0, half), 70, inner - 60, 520, 180), ...this.row(members.slice(half), WIDTH - inner + 60, WIDTH - 70, 520, 180)]);
  }

  /** 從 left 到 right 平均站開 */
  private row(members: ReturnType<EndingEvents['party']>, left: number, right: number, foot: number, height: number): Figure[] {
    return members.map(({ job, name, html }, i) => {
      const scale = height / BODY.height;
      const x = members.length === 1 ? (left + right) / 2 : left + ((right - left) * i) / (members.length - 1);
      return { id: job, label: name, x, foot, height, html: `<i class="portrait" style="left:${-BODY.size / 2}px; top:${-BODY.foot}px; transform: scale(${scale}); transform-origin: 50% ${BODY.foot}px">${html}</i>` };
    });
  }
  private picture(id: string, image: string, x: number, foot: number, height: number): Figure {
    return { id, x, foot, height, html: `<img src="${this.urls[image]}" alt="" style="height:${height}px; bottom:0; transform: translateX(-50%)">` };
  }
  private enemy(id: string, look: string, x: number, foot: number, height: number): Figure {
    const { url, frames } = this.events.idle(look);
    return { id, x, foot, height, html: `<i style="width:${height}px; height:${height}px; left:${-height / 2}px; bottom:0; background: url(${url}) 0 0 / ${frames * 100}% 100%"></i>` };
  }

  /** 已經在場的人移過去，新的人直接出現 */
  private cast(figures: Figure[]): void {
    const box = this.part('.cast');
    const old = new Map([...box.children].map((el) => [(el as HTMLElement).dataset.id, el as HTMLElement]));
    box.replaceChildren(...figures.map(({ id, html, x, foot, label }) => {
      const who = old.get(id) ?? document.createElement('div');
      if (!old.has(id)) {
        who.dataset.id = id;
        who.innerHTML = html;
      }
      who.setAttribute('aria-label', label ?? '');
      Object.assign(who.style, { left: `${x}px`, top: `${foot}px` });
      return who;
    }));
  }

  /** 選一行補在咒語最後；回傳選對了沒 */
  private choose(again: boolean): Promise<boolean> {
    const { spell, blank, choices, answer, ask, wrong, right } = this.data.tower;
    const [panel, code, status] = [this.part('.spell'), this.part('.spell pre'), this.part('.spell p')];
    panel.hidden = false;
    code.textContent = [...spell, blank].join('\n');
    status.textContent = again ? wrong : ask;
    return new Promise((resolve) => {
      this.part('.choices').replaceChildren(...choices.map((choice) => {
        const button = document.createElement('button');
        button.textContent = choice;
        button.onclick = () => {
          for (const other of this.part('.choices').children) (other as HTMLButtonElement).disabled = true;
          code.textContent = [...spell, `        ${choice}`].join('\n');
          if (choice === answer) status.textContent = right;
          this.events.sound('page');
          resolve(choice === answer);
        };
        return button;
      }));
    });
  }
}
