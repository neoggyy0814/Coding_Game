/**
 * 對話：一次一句，按「下一步」、Enter 或空白鍵到下一句，點畫面其他地方沒有作用（使用者 2026-12-27）。
 * 有選項時一定要點選項；用鍵盤時先以 Tab 或方向鍵選。對話期間後面的畫面由呼叫端鎖住。
 */
import type { SceneStep } from '../engine/world.ts';
import type { Said } from './talk-log.ts';

/** 說話者的名字與頭像，旁白沒有；who 為實際說話的人，用來找語音 */
export interface Speaker { name: string; face?: string; who: string }

/** 換句後這段時間（毫秒）不再換句，按兩下才不會跳過一句 */
const PAUSE = 300;

/** 連點時，換成選項或結束後的這段時間（毫秒）點擊沒有作用；繼續點就重新計算 */
const SETTLE = 400;

export interface DialogueEvents {
  /** 顯示了哪一句；演出或對話結束時為 null。用來播放語音和記下來 */
  said(line: Said | null, upcoming?: [string, string][]): void;
  /** 玩家選了哪一個 */
  chose(label: string): void;
  /** 打開對話紀錄；看完時呼叫 closed */
  log(closed: () => void): void;
}

export class Dialogue {
  private readonly root: HTMLElement;
  private readonly turned: () => void;
  private readonly events: DialogueEvents;
  private steps: SceneStep[] = [];
  private act: (step: Exclude<SceneStep, unknown[]>) => Promise<void> = async () => {};
  /** 換到第幾句時通知 */
  private onLine: (at: number) => void = () => {};
  /** 最後一句的兩個選項 */
  private choices: { yes: string; no: string } | null = null;
  /** 一直聊下去時，用這個按鈕結束 */
  private leave: string | null = null;
  private accepted = true;
  private at = 0;
  private speakerOf: (id: string) => Speaker = (who) => ({ name: '', who });
  private finish: (() => void) | null = null;

  /** turned：換到下一句時通知，用來播放音效；fixed：點到聲音鈕這類固定的控制時由它處理，回傳 true 就不再處理 */
  constructor(root: HTMLElement, turned: () => void, fixed: (e: MouseEvent) => boolean, events: DialogueEvents) {
    this.events = events;
    this.root = root;
    this.turned = turned;
    root.tabIndex = -1;
    root.innerHTML = `<div class="navy talk"><img alt=""><div><strong class="title"></strong><div aria-live="polite"><p></p><pre hidden></pre></div></div>
      <div class="next"><div><button class="blue" data-act="no"></button><button class="go title" data-act="yes"></button><button class="go title" data-act="next">下一步</button></div><button class="log" data-act="log">對話紀錄</button></div></div>`;
    // 結束後蓋住畫面一下子，連點才不會按到底下的東西
    this.guard = document.createElement('div');
    this.guard.id = 'talk-guard';
    this.guard.hidden = true;
    root.after(this.guard);
    this.guard.addEventListener('click', (e) => { e.stopPropagation(); this.cover(); });
    addEventListener('keydown', (e) => {
      if (this.guard.hidden || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      e.stopPropagation();
      this.cover();
    }, true);
    root.addEventListener('click', (e) => {
      if (fixed(e)) { e.stopPropagation(); return; }
      const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act) this.press(act);
    });
    root.addEventListener('keydown', (e) => {
      const chosen = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (e.key === 'Escape') { // 聊天時是離開，有選項時是不要；劇情不能跳過
        e.preventDefault();
        if (this.leave !== null || this.asking) this.answer(false);
      }
      else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (!e.repeat) this.press(chosen);
      } else if (e.key === 'Tab' || (this.asking && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) { // 只在看得到的按鈕之間移動
        e.preventDefault();
        const shown = this.buttons.filter((b) => !b.hidden && (e.key === 'Tab' || b.dataset.act !== 'log'));
        const at = shown.findIndex((b) => b.dataset.act === chosen);
        const back = e.shiftKey || e.key === 'ArrowLeft';
        shown[(at + (back ? (at < 0 ? 0 : -1) : 1) + shown.length) % shown.length]?.focus();
      }
      e.stopPropagation();
    });
  }

  private readonly guard: HTMLElement;
  private guardTimer = 0;
  private settleTimer = 0;
  private pauseTimer = 0;
  private get buttons(): HTMLButtonElement[] { return [...this.root.querySelectorAll<HTMLButtonElement>('[data-act]')]; }

  private cover(): void {
    clearTimeout(this.guardTimer);
    this.guard.hidden = false;
    this.guardTimer = window.setTimeout(() => { this.guard.hidden = true; }, SETTLE);
  }
  /** 剛換成選項時，連點不會選到 */
  private settle(): void {
    clearTimeout(this.settleTimer);
    this.root.classList.add('settling');
    this.settleTimer = window.setTimeout(() => this.root.classList.remove('settling'), SETTLE);
  }

  /** 剛換句時不再換句 */
  private pause(): void {
    clearTimeout(this.pauseTimer);
    this.root.classList.add('fresh');
    this.pauseTimer = window.setTimeout(() => this.root.classList.remove('fresh'), PAUSE);
  }

  private part<T extends HTMLElement>(selector: string): T { return this.root.querySelector<T>(selector)!; }

  get isOpen(): boolean { return this.finish !== null; }

  /** 播完時完成；act 演出走位等步驟 */
  play(steps: SceneStep[], speakerOf: (id: string) => Speaker, { act = async () => {}, onLine = () => {} }: { act?: (step: Exclude<SceneStep, unknown[]>) => Promise<void>; onLine?: (at: number) => void } = {}): Promise<void> {
    return this.start(steps, speakerOf, act, onLine);
  }

  /** 問玩家要不要：說完後按 yes 為 true，按 no 為 false */
  async ask(steps: SceneStep[], speakerOf: (id: string) => Speaker, yes: string, no: string, onLine: (at: number) => void = () => {}, act: Dialogue['act'] = async () => {}): Promise<boolean> {
    await this.start(steps, speakerOf, act, onLine, { yes, no });
    return this.accepted;
  }

  /** 可以一直聊下去的話：按「下一步」為 true，按 leave 的按鈕為 false */
  async chat(steps: SceneStep[], speakerOf: (id: string) => Speaker, leave: string): Promise<boolean> {
    await this.start(steps, speakerOf, async () => {}, () => {}, null, leave);
    return this.accepted;
  }

  private start(steps: SceneStep[], speakerOf: (id: string) => Speaker, act: Dialogue['act'], onLine: (at: number) => void, choices: Dialogue['choices'] = null, leave: string | null = null): Promise<void> {
    this.close();
    if (!steps.length) return Promise.resolve();
    [this.steps, this.at, this.speakerOf, this.act, this.onLine] = [steps, 0, speakerOf, act, onLine];
    [this.choices, this.leave, this.accepted] = [choices, leave, true];
    this.root.hidden = false;
    this.guard.hidden = true;
    const done = new Promise<void>((resolve) => { this.finish = resolve; });
    this.show();
    return done;
  }

  private get asking(): boolean { return this.choices !== null && this.at === this.steps.length - 1; }

  /** 按了某個按鈕；沒有選到按鈕時按 Enter 或空白鍵，等於「下一步」 */
  private press(act = 'next'): void {
    if (act === 'log') this.events.log(() => { if (this.isOpen) this.root.focus(); });
    else if (act === 'no' || act === 'yes') this.answer(act === 'yes');
    else if (!this.asking) this.advance();
    else if (this.root.classList.contains('settling')) this.settle();
  }
  private answer(accepted: boolean): void {
    if (this.root.classList.contains('settling')) return this.settle();
    this.accepted = accepted;
    if (this.choices) this.events.chose(accepted ? this.choices.yes : this.choices.no);
    this.end();
  }

  /** 演出途中不能到下一句 */
  private get acting(): boolean { return !Array.isArray(this.steps[this.at]); }

  private advance(): void {
    if (this.acting || this.root.classList.contains('fresh')) return;
    this.turned();
    if (this.at === this.steps.length - 1) this.end();
    else {
      this.next();
      if (this.asking) this.settle();
    }
  }

  private next(): void {
    if (++this.at >= this.steps.length) this.close();
    else this.show();
  }

  private show(): void {
    const step = this.steps[this.at]!;
    this.onLine(this.at);
    this.root.classList.toggle('acting', !Array.isArray(step));
    this.root.classList.remove('settling');
    this.root.classList.toggle('asking', this.asking);
    this.root.focus(); // 不先選好按鈕，連按 Enter 才不會選到
    const labels: Record<string, string | null | undefined> = { no: this.asking ? this.choices!.no : this.leave, yes: this.asking ? this.choices!.yes : null, next: this.asking ? null : '下一步', log: '對話紀錄' };
    for (const button of this.buttons) {
      const label = labels[button.dataset.act!];
      button.hidden = !label;
      button.textContent = label ?? '';
    }
    if (!Array.isArray(step)) {
      this.events.said(null);
      const { finish } = this;
      void this.act(step).then(() => { if (this.finish === finish && this.steps[this.at] === step) this.next(); }); // 已經離開就不再繼續
      return;
    }
    const [id, text, code] = step;
    const speaker = this.speakerOf(id);
    const { name, face } = speaker;
    this.pause();
    const upcoming: [string, string][] = [];
    for (let i = this.at + 1; i < this.steps.length && upcoming.length < 2; i++) {
      const next = this.steps[i]!;
      if (Array.isArray(next)) upcoming.push([this.speakerOf(next[0]).who, next[1]]);
    }
    this.events.said({ speaker, text, ...(code && { code }), ...(this.leave === null && this.steps.findIndex(Array.isArray) === this.at && { first: true }) }, upcoming);
    this.part('.talk').classList.toggle('narration', !name);
    this.part('strong').textContent = name;
    this.part('p').textContent = text;
    this.part('pre').textContent = code ?? '';
    this.part('pre').hidden = !code;
    this.part('.talk').classList.toggle('with-code', Boolean(code));
    const image = this.part<HTMLImageElement>('img');
    image.hidden = !face;
    if (face && image.getAttribute('src') !== face) {
      image.src = face;
      image.style.visibility = 'hidden'; // 圖還沒換好時，不顯示上一個人的臉
      image.decode().catch(() => {}).then(() => { if (image.getAttribute('src') === face) image.style.visibility = ''; });
    }
  }

  /** 玩家點到結束 */
  private end(): void {
    this.cover();
    this.close();
  }

  close(): void {
    const { finish } = this;
    this.finish = null;
    this.root.hidden = true;
    if (finish) this.events.said(null);
    finish?.();
  }
}
