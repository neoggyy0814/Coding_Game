/** 關卡畫面右側：程式碼、角色資料、遊戲設置三頁，以及技能清單。切換頁面不影響學生的程式。 */
import { HERO_COMMANDS, keyIndex, type Command } from '../editor/commands.ts';
import type { LevelData } from '../engine/world.ts';
import type { Loadout } from './loadout.ts';

type Page = 'code' | 'hero' | 'settings';
const TABS = ['goal', 'hints', 'sound'] as const;
type Tab = (typeof TABS)[number];
const SKILL_IMAGES: Record<string, string> = {
  jumpForward: 'skill_jump_forward.png', jumpPosition: 'skill_jump_position.png', jumpHere: 'skill_jump_here.png', shieldBlock: 'skill_block.png',
};
const SKILL_NAMES: Record<string, string> = { jumpForward: '往前跳', jumpPosition: '指定跳躍', jumpHere: '原地跳', shieldBlock: '格擋' };

const keyOf = (name: string) => name[keyIndex(name)]!.toUpperCase();
const $ = (id: string) => document.getElementById(id)!;

export class SidePanel {
  private readonly loadout: Loadout;
  private readonly urls: Record<string, string>;
  private level!: LevelData;
  /** 每一關已打開幾個提示 */
  private readonly opened = new Map<string, number>();
  private hovering = false;
  private pinned = false;
  /** 「出發」與「技能」位置重疊；進入關卡後，滑鼠要先離開技能按鈕，移上時才展開 */
  private hoverReady = false;

  constructor(loadout: Loadout, urls: Record<string, string>) {
    this.loadout = loadout;
    this.urls = urls;
    for (const page of ['hero', 'settings'] as const) $(`to-${page}`).onclick = () => this.show($(`page-${page}`).hidden ? page : 'code');
    for (const button of document.querySelectorAll<HTMLElement>('.to-code')) button.onclick = () => this.show('code');
    for (const tab of TABS) $(`tab-${tab}`).onclick = () => this.showTab(tab);
    $('tabs').onkeydown = (e) => this.moveTab(e);
    $('next-hint').onclick = () => {
      this.opened.set(this.level.id, (this.opened.get(this.level.id) ?? 0) + 1);
      this.renderHints();
    };
    // 技能清單只供查看：滑鼠移上展開，點一下固定，再點一次或按 Esc 收起
    const area = $('actions');
    $('skills-button').onpointerenter = (e) => { if (e.pointerType === 'mouse' && this.hoverReady) this.setSkills(true, this.pinned); };
    $('skills-button').onclick = () => this.setSkills(false, !this.pinned);
    document.addEventListener('pointermove', (e) => { if (!$('skills-button').contains(e.target as Node)) this.hoverReady = true; });
    area.onpointerleave = () => this.setSkills(false, this.pinned);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.setSkills(false, false); });
  }

  open(level: LevelData): void {
    this.level = level;
    this.hoverReady = false;
    const name = level.name.replace(/（.*）$/, '');
    $('level-name').textContent = name;
    $('level-name').classList.toggle('long', name.length > 5);
    for (const element of document.querySelectorAll('.objective')) element.textContent = level.objective;
    this.renderHints();
    this.renderHero();
    this.renderSkills();
    // 提示是勇者的職業技能，其他職業沒有這個分頁
    $('tab-hints').hidden = this.loadout.job !== 'hero';
    this.showTab('goal');
    this.show('code');
  }

  show(page: Page): void {
    for (const id of ['code', 'hero', 'settings']) $(`page-${id}`).hidden = id !== page;
    for (const id of ['hero', 'settings']) $(`to-${id}`).setAttribute('aria-pressed', String(id === page));
    this.setSkills(false, false);
  }

  private showTab(name: Tab): void {
    for (const tab of TABS) {
      const selected = tab === name;
      $(`panel-${tab}`).hidden = !selected;
      $(`tab-${tab}`).setAttribute('aria-selected', String(selected));
      $(`tab-${tab}`).tabIndex = selected ? 0 : -1;
    }
  }

  /** 左右方向鍵切換分頁 */
  private moveTab(e: KeyboardEvent): void {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const shown = TABS.filter((tab) => !$(`tab-${tab}`).hidden);
    const now = shown.findIndex((tab) => $(`tab-${tab}`).getAttribute('aria-selected') === 'true');
    const next = shown[(now + step + shown.length) % shown.length]!;
    this.showTab(next);
    $(`tab-${next}`).focus();
  }

  private setSkills(hovering: boolean, pinned: boolean): void {
    this.hovering = hovering;
    this.pinned = pinned;
    const open = this.hovering || this.pinned;
    $('skills').hidden = !open;
    $('skills-button').setAttribute('aria-expanded', String(open));
  }

  private renderHints(): void {
    const { hints } = this.level;
    const count = Math.min(this.opened.get(this.level.id) ?? 0, hints.length);
    $('hints').innerHTML = hints.map((text, i) => `<li class="${i < count ? 'open' : ''}"><span aria-hidden="true">${i + 1}</span>${i < count ? text : '還沒打開'}</li>`).join('');
    $('next-hint').hidden = count >= hints.length;
    $('next-hint').textContent = `看第 ${count + 1} 個提示`;
  }

  private image(name: string): string {
    return `<img src="${this.urls[name]}" alt="">`;
  }

  private renderHero(): void {
    // 生命取自關卡；攻擊、防禦、魔力尚未裁決，只是示意
    const stats: [string, number][] = [['生命', this.level.hero.health], ['攻擊', 20], ['防禦', 5], ['魔力', 30]];
    $('stats').innerHTML = stats.map(([name, value]) => `<div><small>${name}</small>${value}</div>`).join('');
    const items = this.loadout.items;
    $('worn').innerHTML = items.length ? items.map((i) => `<div>${this.image(i.icon)}${i.name}</div>`).join('') : '<p>身上沒有裝備。</p>';
    const special = (c: Command) => (SKILL_NAMES[c.name] ? 0 : 1);
    $('commands').innerHTML = HERO_COMMANDS.filter((c) => this.loadout.canUse(c.name)).sort((a, b) => special(a) - special(b))
      .map((c) => `<li><kbd>${keyOf(c.name)}</kbd><code>${c.name}</code><span>${c.detail.replace(/^.*：/, '')}</span></li>`).join('');
  }

  private renderSkills(): void {
    const row = (key: string, name: string, from: string, text: string, code: string, images: string) =>
      `<li><span class="medal">${images}<kbd>${key}</kbd></span><div><strong class="title">${name}</strong><small>${from}</small><p>${text}</p><code>${code}</code></div></li>`;
    const skills = this.loadout.items.filter((i) => i.command).map((i) => {
      const call = i.command === 'jumpPosition' ? '(x, y)' : '()';
      return row(keyOf(i.command!), SKILL_NAMES[i.command!]!, `${i.name}的技能`, i.text, `hero.${i.command}${call}`, this.image(SKILL_IMAGES[i.command!]!) + this.image('skill_frame.png'));
    });
    if (this.loadout.job === 'hero') {
      skills.push(`<li><span class="medal">${this.image('skill_class.png')}</span><div><strong class="title">祝福</strong><small>勇者的職業技能</small><p>女神會給你提示，不用寫指令。在「遊戲設置」的「女神提示」查看。</p></div></li>`);
    }
    $('skill-list').innerHTML = skills.join('');
  }
}
