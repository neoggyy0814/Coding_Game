/** 歡迎頁、地圖、關卡及各處喇叭按鈕共用聲音控制項。 */
import type { AudioPlayer } from '../audio/player.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** 按下按鈕時的音效；其他按鈕一律用一般按鈕聲 */
const BUTTON_SOUNDS: [string, string][] = [
  ['#depart, #map-depart, #welcome-start', 'depart'], ['#run', 'run'], ['#to-hero, #to-settings, #tabs button, .to-code', 'page'], ['#next-hint', 'hint'],
  ['#dialogue [data-act=next]', ''], // 換句時另外有翻頁聲
  ['[data-act=wear]', 'equip'], ['[data-act=takeOff]', 'unequip'],
];

export class SoundPanel {
  private readonly audio: AudioPlayer;
  private readonly buttons = [...document.querySelectorAll<HTMLButtonElement>('.sound-button')];

  /** 這一次按下以前，面板是不是開著 */
  private wasOpen = false;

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
    const voice = $<HTMLInputElement>('hero-voice');
    voice.checked = audio.settings.heroVoice;
    voice.onchange = () => audio.change({ heroVoice: voice.checked });
    $('mute').onclick = () => {
      audio.change({ muted: !audio.settings.muted });
      this.render();
    };
    for (const button of this.buttons) button.onclick = () => this.toggle($('sound-panel').hidden !== false);
    document.addEventListener('pointerdown', (e) => {
      this.wasOpen = !$('sound-panel').hidden;
      if (!(e.target as Element).closest('#sound-panel, .sound-button')) this.toggle(false);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.toggle(false); });
    // 在按鈕自己的動作之前觸發，畫面重畫後仍知道按了哪一個
    document.addEventListener('click', (e) => {
      const button = (e.target as Element).closest<HTMLButtonElement>('#game button, #welcome button');
      if (button) audio.play(BUTTON_SOUNDS.find(([selector]) => button.matches(selector))?.[1] ?? 'click');
    }, true);
    this.render();
  }

  /** 關卡放入分頁，地圖併入遊戲設置，其他畫面使用喇叭面板 */
  place(screen: string): void {
    $(screen === 'level' ? 'panel-sound' : screen === 'map' ? 'map-audio' : 'sound-panel').append($('sound-controls'));
  }

  /** 對話蓋住整個畫面時，點在聲音鈕上仍打開面板，點其他地方先關掉；回傳這一下是不是用在聲音上 */
  under({ clientX: x, clientY: y }: MouseEvent): boolean {
    const hit = this.buttons.some((button) => {
      const { left, right, top, bottom } = button.getBoundingClientRect();
      return x > left && x < right && y > top && y < bottom; // 沒有顯示的按鈕大小是 0
    });
    if (hit) this.toggle(!this.wasOpen);
    return hit || this.wasOpen;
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
    $('sound-controls').classList.toggle('muted', muted);
    for (const button of this.buttons) button.classList.toggle('muted', muted);
  }
}
