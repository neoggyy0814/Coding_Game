/** 聲音設定：兩個畫面各有一個喇叭按鈕，共用同一個面板。 */
import type { AudioPlayer } from '../audio/player.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** 按下按鈕時的音效；其他按鈕一律用一般按鈕聲 */
const BUTTON_SOUNDS: [string, string][] = [
  ['#depart, #map-depart', 'depart'], ['#run', 'run'], ['#to-hero, #to-help, .to-code', 'page'], ['#next-hint', 'hint'],
  ['[data-act=wear]', 'equip'], ['[data-act=takeOff]', 'unequip'],
];

export class SoundPanel {
  private readonly audio: AudioPlayer;
  private readonly buttons = [...document.querySelectorAll<HTMLButtonElement>('.sound-button')];

  constructor(audio: AudioPlayer) {
    this.audio = audio;
    const { music, effects } = audio.settings;
    for (const [id, value] of [['music', music], ['effects', effects]] as const) {
      const slider = $<HTMLInputElement>(`${id}-volume`);
      slider.value = String(Math.round(value * 100));
      slider.oninput = () => {
        audio.change({ [id]: Number(slider.value) / 100, muted: false });
        this.render();
      };
      if (id === 'effects') slider.onchange = () => audio.play('click'); // 放開時試聽音量
    }
    $('mute').onclick = () => {
      audio.change({ muted: !audio.settings.muted });
      this.render();
    };
    for (const button of this.buttons) button.onclick = () => this.toggle($('sound-panel').hidden !== false);
    document.addEventListener('pointerdown', (e) => {
      if (!(e.target as Element).closest('#sound-panel, .sound-button')) this.toggle(false);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.toggle(false); });
    // 在按鈕自己的動作之前觸發，畫面重畫後仍知道按了哪一個
    document.addEventListener('click', (e) => {
      const button = (e.target as Element).closest<HTMLButtonElement>('#game button');
      if (button) audio.play(BUTTON_SOUNDS.find(([selector]) => button.matches(selector))?.[1] ?? 'click');
    }, true);
    this.render();
  }

  toggle(open: boolean): void {
    $('sound-panel').hidden = !open;
    for (const button of this.buttons) button.setAttribute('aria-expanded', String(open));
  }

  private render(): void {
    const { music, effects, muted } = this.audio.settings;
    $('music-value').textContent = `${Math.round(music * 100)}`;
    $('effects-value').textContent = `${Math.round(effects * 100)}`;
    $('mute').textContent = muted ? '打開聲音' : '全部靜音';
    $('sound-panel').classList.toggle('muted', muted);
    for (const button of this.buttons) button.classList.toggle('muted', muted);
  }
}
