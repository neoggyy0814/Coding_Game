/** 存檔的操作：地圖上由「遊戲設置」按鈕打開，另有「我的程式」分頁；關卡畫面放在「遊戲設置」的存檔分頁。兩處共用同一組控制項。 */
import { MAX_SAVE_SIZE, SaveError } from './save.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** 地圖上「遊戲設置」的分頁 */
const TABS = ['save', 'programs'] as const;
const RESTART = '重新開始';

interface SaveActions {
  /** 目前進度的檔案內容 */
  exportText(): string;
  /** 換成檔案裡的進度；內容不對時丟出 SaveError */
  importText(text: string): void;
  restart(): void;
  /** 現在不能匯出的原因 */
  noExport?: string;
}

function fileName(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `Python冒險_存檔_${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`;
}

export class SavePanel {
  private readonly button = $<HTMLButtonElement>('map-save');
  private readonly restart = $<HTMLButtonElement>('restart-game');

  constructor(actions: SaveActions) {
    const file = $<HTMLInputElement>('save-file');
    $('export-save').onclick = () => {
      if (actions.noExport) return this.say(actions.noExport, true);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([actions.exportText()], { type: 'application/json' }));
      link.download = fileName();
      link.click();
      URL.revokeObjectURL(link.href);
      this.say('存檔已經下載。換電腦時，把這個檔案帶過去匯入。');
    };
    $('import-save').onclick = () => file.click();
    file.onchange = async () => {
      const chosen = file.files![0];
      if (!chosen) return;
      try {
        if (chosen.size > MAX_SAVE_SIZE) throw new SaveError('這個檔案太大了，不是這個遊戲的存檔。');
        actions.importText(await chosen.text());
        this.say('匯入完成，可以接著玩了。');
      } catch (e) {
        this.say(e instanceof SaveError ? e.message : '讀不到這個檔案，請再試一次。', true);
      }
      file.value = ''; // 同一個檔案可以再選一次
    };
    // 會清掉全部進度，要按兩次才執行
    this.restart.onclick = () => {
      if (!this.restart.classList.contains('sure')) {
        this.say('全部進度和程式都會清掉。要保留的話，先匯出存檔。', true);
        this.restart.classList.add('sure');
        this.restart.textContent = '確定清掉';
        return;
      }
      actions.restart();
      this.say('已經回到最初，可以重新開始。');
    };
    this.button.onclick = () => this.toggle($('save-panel').hidden !== false);
    for (const tab of TABS) $(`set-${tab}`).onclick = () => this.showTab(tab);
    $('settings-tabs').onkeydown = (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const next = TABS.find((tab) => $(`settings-${tab}`).hidden)!;
      this.showTab(next);
      $(`set-${next}`).focus();
    };
    document.addEventListener('pointerdown', (e) => {
      if (!(e.target as Element).closest('#save-panel, #map-save')) this.toggle(false);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.toggle(false); });
  }

  place(inLevel: boolean): void {
    $(inLevel ? 'panel-save' : 'settings-save').append($('save-controls'));
    this.say('');
  }

  toggle(open: boolean): void {
    if ($('save-panel').hidden !== open) return;
    $('save-panel').hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
    this.showTab('save');
    this.say('');
  }

  /** 直接打開「我的程式」 */
  openPrograms(): void {
    this.toggle(true);
    this.showTab('programs');
    $('set-programs').focus();
  }

  private showTab(name: (typeof TABS)[number]): void {
    for (const tab of TABS) {
      $(`settings-${tab}`).hidden = tab !== name;
      $(`set-${tab}`).setAttribute('aria-selected', String(tab === name));
      $(`set-${tab}`).tabIndex = tab === name ? 0 : -1;
    }
    $('save-panel').classList.toggle('wide', name === 'programs');
  }

  /** 程式正在執行時不能換進度 */
  setBusy(busy: boolean): void {
    this.restart.disabled = $<HTMLButtonElement>('import-save').disabled = busy;
  }

  private say(text: string, warning = false): void {
    $('save-status').textContent = text;
    $('save-status').classList.toggle('warning', warning);
    this.restart.classList.remove('sure');
    this.restart.textContent = RESTART;
  }
}
