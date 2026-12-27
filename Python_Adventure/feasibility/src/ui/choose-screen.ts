/** 第一次進入遊戲時選勇者。兩位並排、大小相同，不預先選好哪一位。 */
import { HEROES, heroFile, infoOf } from '../render/hero.ts';
import type { HeroId } from './save.ts';

export class ChooseScreen {
  private readonly root: HTMLElement;

  /** choose 回傳的工作完成前按鈕不能再按；失敗時請學生再試 */
  constructor(root: HTMLElement, urls: Record<string, string>, choose: (id: HeroId) => Promise<void>) {
    this.root = root;
    const { frames, fps = 4 } = infoOf('hero').animations.idle.down!;
    root.querySelector('.heroes')!.innerHTML = Object.entries(HEROES).map(([id, name]) =>
      `<button data-hero="${id}"><i style="--sheet:url(${urls[heroFile(id as HeroId, 'idle_down_sheet_256.webp')]});--frames:${frames};--time:${frames / fps}s"></i><b class="title">${name}</b></button>`).join('');
    const buttons = [...root.querySelectorAll('button')];
    const status = root.querySelector('.status')!;
    for (const button of buttons) {
      button.onclick = async () => {
        for (const b of buttons) b.disabled = true;
        status.textContent = '勇者準備中…';
        try {
          await choose(button.dataset.hero as HeroId);
          status.textContent = '';
        } catch {
          status.textContent = '圖片沒有載入成功，請再選一次。';
        }
        for (const b of buttons) b.disabled = false;
      };
    }
    root.addEventListener('keydown', (e) => {
      const to = ['ArrowLeft', 'ArrowRight'].indexOf(e.key);
      if (to >= 0) buttons[to]?.focus();
    });
  }

  /** 焦點放在標題，不放在任何一位勇者 */
  focus(): void {
    this.root.querySelector<HTMLElement>('h1')!.focus();
  }
}
