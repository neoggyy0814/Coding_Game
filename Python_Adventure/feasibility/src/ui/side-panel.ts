/** 關卡畫面右側：程式碼、角色資料、遊戲設置三頁，以及技能清單。切換頁面不影響學生的程式。 */
import { HERO_COMMANDS, keyIndex, type Command } from '../editor/commands.ts';
import type { EntityState, LevelData } from '../engine/world.ts';
import { SKILLS, type SkillId } from '../engine/skills.ts';
import { describe } from './equip-screen.ts';
import { GRANTS, type Loadout } from './loadout.ts';

type Page = 'code' | 'hero' | 'settings';
const TABS = ['goal', 'hints', 'sound', 'save'] as const;
type Tab = (typeof TABS)[number];
const SKILL_IMAGES: Record<string, string> = {
  jumpForward: 'skill_jump_forward.png', jumpPosition: 'skill_jump_position.png', jumpHere: 'skill_jump_here.png', shieldBlock: 'skill_block.png',
};

const keyOf = (name: string) => name[keyIndex(name)]!.toUpperCase();
const $ = (id: string) => document.getElementById(id)!;

export class SidePanel {
  private readonly loadout: Loadout;
  private readonly urls: Record<string, string>;
  private level!: LevelData;
  /** 每一關已打開幾個提示 */
  private readonly opened = new Map<string, number>();
  private readonly filled = new Map<string, string>();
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

  /** 換了進度之後，提示重新收起 */
  closeHints(): void { this.opened.clear(); }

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

  private image(name: string, tint = ''): string {
    return `<img src="${this.urls[name]}" alt="" style="filter: ${tint}">`;
  }

  /** 隨播放更新：勇者的數值，以及觀察過的敵人 */
  update(entities: EntityState[]): void {
    const { arrow, sight } = this.loadout.gear;
    const hero = entities.find((e) => e.kind === 'hero')!;
    const place = (e: EntityState) => `(${Math.round(e.x)}, ${Math.round(e.y)})`;
    const stats: [string, number | string][] = [['生命', hero.health], ['魔力', hero.mana!], ['近戰攻擊', hero.attack], ['防禦', hero.defense], ['位置', place(hero)], ...(arrow ? [['射擊', arrow.damage], ['射程', arrow.range]] as [string, number][] : []), ['視野', sight], ['鑰匙', hero.keys!]];
    this.fill('stats', stats.map(([name, value]) => `<div><small>${name}</small>${value}</div>`).join(''));
    this.fill('foes', entities.filter((e) => e.inspected).map((e) => `<li><strong>${e.name}</strong>${e.health > 0
      ? `<span>生命 <b>${e.health}</b>/${e.maxHealth}</span><span>攻擊 <b>${e.attack}</b></span><span>防禦 <b>${e.defense}</b></span><span>位置 <b>${place(e)}</b></span>`
      : '<span>已經倒下</span>'}</li>`).join(''));
  }

  /** 每個畫面都會呼叫，有變化才重寫 */
  private fill(id: string, html: string): void {
    if (this.filled.get(id) === html) return;
    this.filled.set(id, html);
    $(id).innerHTML = html;
  }

  private renderHero(): void {
    const items = this.loadout.items;
    $('worn').innerHTML = items.length ? items.map((i) => `<div title="${describe(i).join('　')}">${this.image(i.icon, i.tint)}${i.name}</div>`).join('') : '<p>身上沒有裝備。</p>';
    const special = (c: Command) => (c.needs ? 0 : 1);
    $('commands').innerHTML = HERO_COMMANDS.filter(({ needs }) => !needs || this.isShown(needs)).sort((a, b) => special(a) - special(b))
      .map((c) => `<li><kbd>${keyOf(c.name)}</kbd><code>${c.name}</code><span>${c.detail.replace(/^.*：/, '')}</span></li>`).join('');
  }

  /** 這項指令要不要列在清單與自動完成 */
  isShown(needs: NonNullable<Command['needs']>): boolean {
    if (needs === 'chest') return Boolean(this.level.chests);
    if (needs === 'castSkill') return this.loadout.gear.skills.length > 0;
    if (needs === 'shootArrow') return this.loadout.gear.arrow !== null;
    return this.loadout.has(needs);
  }

  private renderSkills(): void {
    const row = (key: string, name: string, from: string, text: string, code: string, images: string) =>
      `<li><span class="medal">${images}${key && `<kbd>${key}</kbd>`}</span><div><strong class="title">${name}</strong><small>${from}</small><p>${text}</p><code>${code}</code></div></li>`;
    const cast = (id: SkillId, from: string, image: string) => {
      const { name, text, usage, mana, cooldown } = SKILLS[id];
      return row('S', name, from, `${text}${mana ? `魔力 ${mana}，` : ''}用完等 ${cooldown} 回合。`, `hero.castSkill(${usage})`, image);
    };
    const skills = this.loadout.items.flatMap((item) => {
      const granted = (item.grants ?? []).filter((g) => GRANTS[g].name && this.isShown(g)).map((g) => {
        const { name, text, usage } = GRANTS[g];
        const command = HERO_COMMANDS.find((c) => c.needs === g);
        const image = SKILL_IMAGES[g] ? this.image(SKILL_IMAGES[g]) + this.image('skill_frame.png') : this.image(item.icon, item.tint);
        return row(command ? keyOf(command.name) : '', name, item.name, text, usage, image);
      });
      if (item.skill) granted.push(cast(item.skill, item.name, this.image(item.icon, item.tint)));
      return granted;
    });
    if (this.loadout.job === 'hero') {
      skills.push(`<li><span class="medal">${this.image('skill_class.png')}</span><div><strong class="title">祝福</strong><small>勇者的職業技能</small><p>女神會給你提示，不用寫指令。在「遊戲設置」的「女神提示」查看。</p></div></li>`);
    }
    const { skill, name: job } = this.loadout.jobInfo;
    if (skill) skills.unshift(cast(skill, `${job}的職業技能`, this.image('skill_class.png')));
    $('skill-list').innerHTML = skills.join('');
  }
}
