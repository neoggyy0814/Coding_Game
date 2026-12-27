/**
 * 對話紀錄：列出這次遊玩說過的話，最新的在最下面；有語音的句子可以再聽一次。
 * 只供查看，不重演動畫，也不存檔。對話框、關卡與地圖的「遊戲設置」、村莊、城堡和酒館共用同一個畫面。
 */
import type { Speaker } from './dialogue.ts';

/** 最多留幾句 */
export const LOG_MAX = 100;

export interface Said { speaker: Speaker; text: string; code?: string; /** 玩家選了什麼 */ chosen?: boolean; /** 這段對話的第一句 */ first?: boolean }

interface Voice {
  has(who: string, text: string): boolean;
  /** null 為停止 */
  play(line: [who: string, text: string] | null): void;
  muted(): boolean;
}

export class TalkLog {
  private readonly root: HTMLElement;
  private readonly voice: Voice;
  private readonly said: Said[] = [];
  private closed: () => void = () => {};
  private replayed = false;

  constructor(root: HTMLElement, voice: Voice) {
    this.root = root;
    this.voice = voice;
    root.innerHTML = `<div class="frame navy"><h2 class="title" tabindex="-1">對話紀錄</h2><p class="muted" hidden>現在是靜音，聽不到語音。</p>
      <ol class="paper" tabindex="0" aria-label="說過的話，最新的在最下面"></ol><button class="blue" data-log="close">關閉</button></div>`;
    root.addEventListener('click', (e) => {
      const button = (e.target as Element).closest<HTMLElement>('[data-log]');
      if (button?.dataset.log === 'close' || e.target === root) this.close();
      else if (button) {
        const { speaker, text } = this.said[Number(button.dataset.log)]!;
        this.replayed = true;
        this.showMuted();
        voice.play([speaker.who, text]);
      }
    });
    root.addEventListener('keydown', (e) => {
      e.stopPropagation(); // 按鍵不傳到後面的對話與畫面
      if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      if (e.key !== 'Tab') return;
      const stops = [...root.querySelectorAll<HTMLElement>('ol, button')];
      const at = stops.indexOf(e.target as HTMLElement);
      e.preventDefault();
      stops[(at + (e.shiftKey ? (at < 0 ? 0 : -1) : 1) + stops.length) % stops.length]!.focus();
    });
    // 後面開始說話或出現過關畫面時讓開
    root.addEventListener('focusout', (e) => {
      if (e.relatedTarget && !root.contains(e.relatedTarget as Node)) this.hide();
    });
  }

  get isOpen(): boolean { return !this.root.hidden; }

  add(line: Said): void {
    this.said.push(line);
    if (this.said.length > LOG_MAX) this.said.shift();
  }
  clear(): void {
    this.hide();
    this.said.length = 0;
  }

  /** closed：玩家關掉後，回到原來的地方 */
  open(closed: () => void): void {
    this.closed = closed;
    this.replayed = false;
    const list = this.part('ol');
    list.replaceChildren(...(this.said.length ? this.said.map((line, at) => this.row(line, at)) : [Object.assign(document.createElement('li'), { className: 'empty', textContent: '還沒有人說過話。' })]));
    this.showMuted();
    this.root.hidden = false;
    list.scrollTop = list.scrollHeight;
    list.focus({ preventScroll: true });
  }
  close(): void {
    if (!this.isOpen) return;
    this.hide();
    this.closed();
  }
  /** 直接收起來，不回到原來的地方 */
  hide(): void {
    if (!this.isOpen) return;
    this.root.hidden = true;
    if (this.replayed) this.voice.play(null);
  }

  private part(selector: string): HTMLElement { return this.root.querySelector<HTMLElement>(selector)!; }
  private showMuted(): void { this.part('.muted').hidden = !this.voice.muted(); }

  private row({ speaker, text, code, chosen, first }: Said, at: number): HTMLElement {
    const row = document.createElement('li');
    row.className = [chosen ? 'chosen' : speaker.name ? '' : 'narration', first ? 'first' : ''].join(' ').trim();
    const words = document.createElement('div');
    if (speaker.face) row.append(Object.assign(document.createElement('img'), { src: speaker.face, alt: '' }));
    if (speaker.name) words.append(Object.assign(document.createElement('strong'), { textContent: speaker.name }));
    words.append(Object.assign(document.createElement('p'), { textContent: chosen ? `你選了「${text}」` : text }));
    if (code) words.append(Object.assign(document.createElement('pre'), { textContent: code }));
    row.append(words);
    if (!chosen && this.voice.has(speaker.who, text)) {
      const again = Object.assign(document.createElement('button'), { className: 'blue', textContent: '再聽一次' });
      again.dataset.log = String(at);
      row.append(again);
    }
    return row;
  }
}
