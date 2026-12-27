/** 「我的程式」：過關時用的程式，只能看與複製。關卡裡放在遊戲設置的分頁，地圖上放在遊戲設置的面板；兩處共用同一組控制項。 */
import { showProgram } from '../editor/indent.ts';
import type { Job } from './loadout.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface Program { level: string; job: Job; title: string; jobName: string; code: string }

/** 學校的網頁多半不是 https，沒有 navigator.clipboard，改用選取後複製 */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* 改用下面的作法 */ }
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  const done = document.execCommand('copy');
  area.remove();
  return done;
}

export class ProgramsPanel {
  private readonly all: () => Program[];
  private readonly nowJob: () => Job;
  private chosen: Program | undefined;

  /** all：照關卡順序的全部程式；nowJob：現在上場的職業，同一關有好幾份時先看這個人的 */
  constructor(all: () => Program[], nowJob: () => Job) {
    this.all = all;
    this.nowJob = nowJob;
    $('copy-program').onclick = async () => {
      const done = await copy(this.chosen!.code);
      $('copy-program').focus();
      $('program-status').textContent = done ? '複製好了，可以貼到程式碼裡。' : '這個瀏覽器不能複製，請直接選取文字。';
    };
  }

  place(inLevel: boolean): void {
    $(inLevel ? 'panel-programs' : 'settings-programs').append($('programs-controls'));
    this.refresh();
  }

  /** 打開某一關的程式；沒有留下程式時說明 */
  show(level: string): void {
    const found = this.all().filter((p) => p.level === level);
    this.chosen = found.find((p) => p.job === this.nowJob()) ?? found[0];
    this.refresh();
    if (!found.length) $('program-status').textContent = '這一次沒有留下程式。';
    $('program-list').querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
  }

  refresh(): void {
    const all = this.all();
    this.chosen = all.find((p) => p.level === this.chosen?.level && p.job === this.chosen.job);
    $('program-list').replaceChildren(...all.map((program) => {
      const button = document.createElement('button');
      const job = document.createElement('small');
      job.textContent = program.jobName;
      button.append(program.title, job);
      button.setAttribute('aria-pressed', String(program === this.chosen));
      button.onclick = () => {
        this.chosen = program;
        for (const other of $('program-list').children) other.setAttribute('aria-pressed', String(other === button));
        this.render();
      };
      return button;
    }));
    this.render();
    if (!all.length) $('program-status').textContent = '過關以後，這裡會留下你的程式。';
  }

  private render(): void {
    const { chosen } = this;
    $('program-status').textContent = chosen ? '' : '選一關，看看那時寫的程式。';
    $('program-code').hidden = $('copy-program').hidden = !chosen;
    showProgram($('program-code'), chosen?.code ?? '');
    $('program-code').scrollTop = 0;
  }
}
