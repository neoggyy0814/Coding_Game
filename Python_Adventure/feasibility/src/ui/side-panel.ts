/** 關卡畫面右側：程式碼、角色資料、遊戲設置三頁，以及技能清單。切換頁面不影響學生的程式。 */
import { HERO_COMMANDS, keyIndex, listCommands, type Command } from '../editor/commands.ts';
import type { EntityState, LevelData } from '../engine/world.ts';
import { POTIONS, SKILLS, SMOKE_BOMB, type PotionId, type SkillId } from '../engine/skills.ts';
import { figureOf } from '../render/hero.ts';
import { sidePortraitFit } from './loadout-portrait.ts';
import { LEFT, RIGHT, describe, itemText, jobOptions, equipmentPortrait } from './equip-screen.ts';
import { GRANTS, ITEMS, SLOTS, jobImage, type Job, type Loadout, type SlotId } from './loadout.ts';
import type { HeroId } from './save.ts';
import { SUPPLIES, stockOf, type Supply } from './shop.ts';

type Page = 'code' | 'hero' | 'settings';
const TABS = ['goal', 'hints', 'sound', 'save', 'programs'] as const;
type Tab = (typeof TABS)[number];
const SKILL_IMAGES: Record<string, string> = {
  jumpForward: 'skill_jump_forward.webp', jumpPosition: 'skill_jump_position.webp', jumpHere: 'skill_jump_here.webp', shieldBlock: 'skill_block.webp',
};

const USAGE_NOTE = '點一下寫法，就會放進程式裡。';
const keyOf = (name: string) => name[keyIndex(name)]!.toUpperCase();
const $ = (id: string) => document.getElementById(id)!;

export class SidePanel {
  private readonly insert: (code: string) => void;
  private readonly shopped: () => boolean;
  private readonly loadout: Loadout;
  private readonly urls: Record<string, string>;
  hero: HeroId = 'hero';
  private level!: LevelData;
  /** 每一關已打開幾個提示 */
  private readonly opened = new Map<string, number>();
  /** 角色資料中會變的數值；寫法按鈕固定不變，播放時才能照常點選 */
  private readonly values = new Map<string, HTMLElement>();
  private locked = false;
  private hovering = false;
  private pinned = false;
  /** 「出發」與「技能」位置重疊；進入關卡後，滑鼠要先離開技能按鈕，移上時才展開 */
  private hoverReady = false;

  /** insert：把一段程式放進編輯器的游標處；shopped：到過商店，沒有消耗品時也列出 */
  constructor(loadout: Loadout, urls: Record<string, string>, insert: (code: string) => void, changeJob: (job: Job) => void, shopped: () => boolean) {
    this.insert = insert;
    this.shopped = shopped;
    const job = $('switch-job') as HTMLSelectElement;
    job.onchange = () => changeJob(job.value as Job);
    this.loadout = loadout;
    this.urls = urls;
    $('stats').onclick = (e) => {
      const code = (e.target as Element).closest<HTMLElement>('button')?.dataset.code;
      if (code) this.place(code);
    };
    // 裝備圖只能看：滑鼠移上或鍵盤聚焦時顯示說明
    const worn = $('worn');
    for (const type of ['pointerover', 'focusin'] as const) worn.addEventListener(type, (e) => this.showTip((e.target as Element).closest('button')));
    for (const type of ['pointerleave', 'focusout'] as const) worn.addEventListener(type, () => this.showTip(null));
    for (const page of ['hero', 'settings'] as const) $(`to-${page}`).onclick = () => this.show($(`page-${page}`).hidden ? page : 'code');
    for (const button of document.querySelectorAll<HTMLElement>('.to-code')) button.onclick = () => this.show('code');
    for (const tab of TABS) $(`tab-${tab}`).onclick = () => this.showTab(tab);
    $('tabs').onkeydown = (e) => this.moveTab(e);
    $('next-hint').onclick = () => {
      this.opened.set(this.level.id, (this.opened.get(this.level.id) ?? 0) + 1);
      this.renderHints();
    };
    // 技能清單只供查看：滑鼠移上展開，點一下固定，再點一次或按 Esc 收起
    const equip = $('equip-actions');
    const button = $('equip-skills-button');
    const popup = $('equip-skills');
    let pinned = false;
    const display = (open: boolean, pin = false) => {
      pinned = pin;
      popup.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
      if (open) this.renderSkills(true);
    };
    button.onpointerenter = e => { if (e.pointerType === 'mouse' && !pinned) display(true); };
    button.onclick = () => display(!pinned, !pinned);
    equip.onpointerleave = () => { if (!pinned) display(false); };
    this.closeEquipSkills = () => display(false);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !popup.hidden) {
        if (popup.contains(document.activeElement)) button.focus();
        display(false);
      }
    });
    const area = $('actions');
    $('skills-button').onpointerenter = (e) => { if (e.pointerType === 'mouse' && this.hoverReady) this.setSkills(true, this.pinned); };
    $('skills-button').onclick = () => this.setSkills(false, !this.pinned);
    document.addEventListener('pointermove', (e) => { if (!$('skills-button').contains(e.target as Node)) this.hoverReady = true; });
    area.onpointerleave = () => this.setSkills(false, this.pinned);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.setSkills(false, false); });
  }

  readonly closeEquipSkills: () => void;

  /** 換裝備、買裝備或劇情得到裝備後，身上的裝備、指令和技能說明都跟著更新 */
  refreshGear(): void {
    if (!$('equip-skills').hidden) this.renderSkills(true);
    if (!this.level) return; // 還沒進過關卡
    this.renderGear();
    this.renderSkills();
  }

  /** 換了進度之後，提示重新收起 */
  closeHints(): void { this.opened.clear(); }

  open(level: LevelData): void {
    this.level = level;
    this.hoverReady = false;
    const name = level.name.replace(/（.*）$/, '').replace(/^盜賊之路 /, ''); // 太長放不下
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
    this.showTip(null);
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

  private get hints(): string[] {
    const { hints, moreHints = [], learned, having } = this.level.byJob?.[this.loadout.job] ?? {};
    return learned && this.loadout.extraSkills.includes(learned.skill) ? learned.hints : [...hints ?? this.level.hints, ...moreHints, ...(having && this.loadout.owns(having.item) ? having.moreHints : [])];
  }

  /** 這一關有沒有女神提示可看 */
  get hasHints(): boolean { return this.hints.length > 0; }

  private renderHints(): void {
    const { hints } = this;
    const count = Math.min(this.opened.get(this.level.id) ?? 0, hints.length);
    $('hints').innerHTML = hints.map((text, i) => `<li class="${i < count ? 'open' : ''}"><span aria-hidden="true">${i + 1}</span>${i < count ? `<div>${text}</div>` : '還沒打開'}</li>`).join('');
    $('next-hint').hidden = count >= hints.length;
    $('next-hint').textContent = `看第 ${count + 1} 個提示`;
  }

  private image(name: string): string {
    return `<img src="${this.urls[name]}" alt="">`;
  }

  /** 把寫法放進程式並回到程式碼；執行與播放中不能放 */
  place(code: string): void {
    if (this.locked) return;
    this.show('code');
    this.insert(code);
  }

  /** 隨播放更新勇者的數值。locked 為執行或播放中，這時不能改程式 */
  update(entities: EntityState[], locked: boolean): void {
    const hero = entities.find((e) => e.kind === 'hero')!;
    const place = (e: EntityState) => `(${Math.round(e.x)}, ${Math.round(e.y)})`;
    for (const [name, value] of [['生命', hero.health], ['魔力', hero.mana], ['近戰攻擊', hero.attack], ['防禦', hero.defense], ['位置', place(hero)], ['鑰匙', hero.keys], ['生命藥水', hero.potions!.health], ['魔力藥水', hero.potions!.mana], [SMOKE_BOMB.name, hero.potions!.smoke ?? 0]] as const) {
      const element = this.values.get(name);
      if (element && element.textContent !== String(value)) element.textContent = String(value);
    }
    // 用完的變灰
    for (const row of $('skill-list').querySelectorAll<HTMLElement>('[data-supply]')) {
      const { potion } = SUPPLIES.find(({ id }) => id === row.dataset.supply)!;
      const text = `剩 ${potion ? hero.potions![potion] ?? 0 : hero.keys} 個`;
      const left = row.querySelector('.left')!;
      if (left.textContent === text) continue;
      left.textContent = text;
      row.classList.toggle('empty', text === '剩 0 個');
    }
    this.lock(locked);
  }

  private lock(locked: boolean): void {
    if (this.locked === locked) return;
    this.locked = locked;
    ($('switch-job') as HTMLSelectElement).disabled = locked;
    $('usage-note').textContent = locked ? '播放時不能改程式，先按「停止」。' : USAGE_NOTE;
    // 不用 disabled，以免正在使用的按鈕失去焦點
    for (const button of $('stats').querySelectorAll('button')) button.setAttribute('aria-disabled', String(locked));
  }

  /** 數值的外框與寫法只在進入關卡時建立一次；數字由 update 填入 */
  private renderStats(): void {
    const { arrow, sight } = this.loadout.gear;
    // 遠程攻擊、射程與視野沒有對應的寫法
    const stats: [name: string, codes: string[], value?: number][] = [
      ['生命', ['hero.health']], ['魔力', ['hero.mana']], ['近戰攻擊', ['hero.attack']], ['防禦', ['hero.defense']], ['位置', ['hero.x', 'hero.y']], ['鑰匙', this.loadout.has('countKeys') ? ['hero.countKeys()'] : []],
      ...(arrow ? [['遠程攻擊', [], arrow.damage], ['射程', [], arrow.range]] as [string, string[], number][] : []), ['視野', [], sight],
      ...this.bottles.map((id): [string, string[]] => [POTIONS[id].name, [`hero.usePotion("${id}")`]]),
      ...(this.bombs ? [[SMOKE_BOMB.name, ['hero.useItem("smoke")']]] as [string, string[]][] : []),
    ];
    const isWide = (codes: string[]) => codes.length > 1 || codes.some((code) => code.length > 13);
    $('stats').innerHTML = stats.map(([name, codes, value]) => `<div class="${isWide(codes) ? 'wide' : ''}"><small>${name}</small><span data-value="${name}">${value ?? ''}</span>${codes.length ? `<p>${codes.map((code) => `<button type="button" data-code='${code}' aria-label='把 ${code} 放進程式'><code>${code}</code></button>`).join('')}</p>` : ''}</div>`).join('');
    this.values.clear();
    for (const element of $('stats').querySelectorAll<HTMLElement>('[data-value]')) this.values.set(element.dataset.value!, element);
    this.locked = false;
    $('usage-note').textContent = USAGE_NOTE;
  }

  private renderHero(): void {
    // 測試場才能在這裡換職業；正式關卡不能換人，不放換人欄（使用者 2027-01-01）
    $('on-stage').hidden = !this.loadout.trial;
    $('switch-job').innerHTML = jobOptions(this.loadout);
    this.renderStats();
    this.renderGear();
  }

  /** 身上的裝備與可以使用的指令 */
  private renderGear(): void {
    const slot = (id: SlotId) => {
      const [item, { part, ghost }] = [ITEMS[this.loadout.worn[id] ?? ''], SLOTS[id]];
      return `<button type="button" data-worn="${id}" aria-label="${part}：${item ? [item.name, ...describe(item)].join('，') : '空'}">${item ? this.image(item.icon) : `<img src="${this.urls[ghost]}" alt="" class="ghost">`}</button>`;
    };
    const figure = figureOf(this.loadout.job, this.hero);
    const { main, off } = this.loadout.worn;
    const fit = sidePortraitFit(figure, ITEMS[main ?? '']?.held, ITEMS[off ?? '']?.held);
    $('worn').innerHTML = `<div>${LEFT.map(slot).join('')}</div><div class="portrait" style="${fit}">${equipmentPortrait(figure, this.loadout.worn, this.urls)}</div><div>${RIGHT.map(slot).join('')}</div>`;
    this.showTip(null);
    const special = (c: Command) => (c.needs ? 0 : 1);
    $('commands').innerHTML = listCommands(this.level.hidden, this.level.named).filter(({ needs }) => !needs || this.isShown(needs)).sort((a, b) => special(a) - special(b))
      .map((c) => `<li><kbd>${keyOf(c.name)}</kbd><code>${c.name}</code><span>${c.detail.replace(/^.*：/, '')}</span></li>`).join('');
  }

  /** 說明放在裝備圖的左邊，不蓋住裝備圖 */
  private showTip(button: HTMLElement | null): void {
    const tip = $('item-tip');
    tip.hidden = !button;
    if (!button) return;
    const slot = button.dataset.worn as SlotId;
    const item = ITEMS[this.loadout.worn[slot] ?? ''];
    tip.innerHTML = `<strong class="title">${item?.name ?? '還沒有裝備'}</strong><small>${SLOTS[slot].part}</small>${item ? itemText(item) : ''}`;
    const [screen, at, figure] = [$('level-screen'), button, $('worn')].map((el) => el.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect];
    const scale = screen.width / $('level-screen').offsetWidth;
    tip.style.left = `${(figure.left - screen.left) / scale - tip.offsetWidth - 14}px`;
    tip.style.top = `${Math.min((at.top - screen.top) / scale, $('level-screen').offsetHeight - tip.offsetHeight - 10)}px`;
  }

  /** 可以喝的藥水：自己帶的，加上關卡附的 */
  get bottles(): PotionId[] { return (Object.keys(POTIONS) as PotionId[]).filter((id) => this.loadout.potions[id] > 0 || this.level?.lentPotions?.[id]); }

  /** 可以丟的煙霧彈：自己帶的，加上關卡附的 */
  private get bombs(): number { return this.loadout.bombs + (this.loadout.job === 'thief' ? this.level?.lentPotions?.smoke ?? 0 : 0); }

  /** 技能清單要列的消耗品：身上有的、關卡附的；到過商店以後，用完的也列。煙霧彈只有盜賊能用 */
  private supplies(equipping: boolean): Supply[] {
    return SUPPLIES.filter((supply) => (!supply.jobs || supply.jobs.includes(this.loadout.job))
      && (stockOf(supply, this.loadout) > 0 || this.loadout.trial || this.shopped() || Boolean(!equipping && supply.potion && this.level.lentPotions?.[supply.potion as PotionId])));
  }

  /** 找到過這一關的隱藏寶箱 */
  found: (level: string) => boolean = () => false;
  /** 這一關有寶箱；隱藏的要找到過才算 */
  private get seesChest(): boolean { return Boolean(this.level?.chests?.some((c) => !c.hidden || this.found(this.level.id))); }

  /** 找到隱藏寶箱以後，指令清單多了開寶箱 */
  refreshCommands(): void {
    this.renderHero();
    this.renderSkills();
  }

  /** 這項指令要不要列在清單與自動完成 */
  isShown(needs: NonNullable<Command['needs']>): boolean {
    if (this.level?.hidden?.includes(needs)) return false;
    if (this.level?.shows?.includes(needs)) return true;
    if (needs === 'chest') return this.seesChest && (this.loadout.opensChests || Boolean(this.level.uses?.keys));
    if (needs === 'findItem' && !this.loadout.trial && this.seesChest && (this.loadout.keys > 0 || this.level.uses?.keys)) return true; // 有鑰匙、關卡也有寶箱，或這一關教開寶箱，就會用到
    if (needs === 'potion') return this.bottles.length > 0;
    if (needs === 'smoke') return this.bombs > 0;
    if (needs === 'castSkill') return this.loadout.gear.skills.length > 0;
    if (needs === 'shootArrow') return this.loadout.gear.arrow !== null;
    return this.loadout.has(needs);
  }

  private renderSkills(equipping = false): void {
    const row = (key: string, name: string, from: string, text: string, code: string, images: string) =>
      `<li><span class="medal">${images}${key && `<kbd>${key}</kbd>`}</span><div><strong class="title">${name}</strong><small>${from}</small><p>${text}</p><code>${code}</code></div></li>`;
    const cast = (id: SkillId, from: string, image: string) => {
      const { name, text, usage, mana, cooldown } = SKILLS[id];
      return row('S', name, from, `${text}${mana ? `魔力 ${mana}，` : ''}用完等 ${cooldown} 回合。`, `hero.castSkill(${usage})`, image);
    };
    const listed = new Set<string>(); // 兩件裝備有相同的技能時，只列一次
    const skills = this.loadout.items.flatMap((item) => {
      const granted = (item.grants ?? []).filter((g) => GRANTS[g].name && (equipping ? g !== 'shootArrow' || this.loadout.gear.arrow !== null : this.isShown(g)) && !listed.has(g) && listed.add(g)).map((g) => {
        const { name, text, usage } = GRANTS[g];
        const command = HERO_COMMANDS.find((c) => c.needs === g);
        const image = SKILL_IMAGES[g] ? this.image(SKILL_IMAGES[g]) + this.image('skill_frame.webp') : this.image(item.icon);
        return row(command ? keyOf(command.name) : '', name, item.name, text, g === 'if' && this.level?.plainIf ? 'if enemy:' : usage, image);
      });
      if (item.skill) granted.push(cast(item.skill, item.name, this.urls[jobImage(item.skill)] ? this.image(jobImage(item.skill)) + this.image('skill_frame.webp') : this.image(item.icon)));
      return granted;
    });
    if (this.loadout.job === 'hero') {
      skills.push(`<li><span class="medal">${this.image(jobImage())}${this.image('skill_frame.webp')}</span><div><strong class="title">祝福</strong><small>勇者的職業技能</small><p>女神會給你提示，不用寫指令。在「遊戲設置」的「女神提示」查看。</p></div></li>`);
    }
    for (const supply of this.supplies(equipping)) {
      const { id, name, icon, text, usage } = supply;
      const count = stockOf(supply, this.loadout);
      skills.push(`<li data-supply="${id}" class="${count ? '' : 'empty'}"><span class="medal">${this.image(icon)}</span><div><strong class="title">${name}</strong><small>消耗品　<b class="left">剩 ${count} 個</b></small><p>${text}</p><code>${usage}</code></div></li>`);
    }
    const { skill, name: job } = this.loadout.jobInfo;
    for (const id of this.loadout.extraSkills) skills.unshift(cast(id, `${job}學會的招式`, this.image(jobImage(id)) + this.image('skill_frame.webp')));
    if (skill) skills.unshift(cast(skill, `${job}的職業技能`, this.image(jobImage(skill)) + this.image('skill_frame.webp')));
    $(equipping ? 'equip-skill-list' : 'skill-list').innerHTML = skills.join('');
  }
}
