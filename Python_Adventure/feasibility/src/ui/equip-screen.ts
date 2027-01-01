/**
 * 進入關卡前的裝備畫面：左側穿戴，右側背包。
 * 滑鼠移上或鍵盤聚焦顯示說明；點背包的圖示直接裝備，也可以按「裝備」「卸下」。
 */
import { POTIONS, SKILLS } from '../engine/skills.ts';
import equipmentInfo from '../../../assets/equipment/equipment.json';
import { loadoutPortrait } from './loadout-portrait.ts';
import { SwapBar } from './swap-bar.ts';
import { HEROES, figureOf, heroFile, infoOf, type Figure } from '../render/hero.ts';
import type { EquipmentInfo } from '../render/sprite.ts';
import { aimAt } from './aim.ts';
import type { HeroId } from './save.ts';
import { SUPPLIES, compare, stockOf, type Supply } from './shop.ts';
import { GRANTS, ITEMS, KEEPSAKES, JOBS, PARTY, jobImage, Loadout, SLOTS, type Item, type Job, type Outfit, type Part, type SlotId } from './loadout.ts';

/** 裝備畫面兩側的欄位；關卡裡的裝備圖用相同的配置 */
export const LEFT: SlotId[] = ['head', 'main', 'gloves', 'shoes'];
export const RIGHT: SlotId[] = ['body', 'off', 'accessory1', 'accessory2'];
const BAG_CELLS = 10; // 示意，背包容量尚未決定
const PARTS: Part[] = ['主手', '副手', '頭部', '身體', '護手', '鞋子', '飾品'];
/** 勇者展示圖上的劍、盾大圖 */
const PORTRAITS: Record<string, string> = {
  sword_wood: 'sword_wood_512.webp', sword_iron: 'sword_iron_512.webp',
  shield_wood: 'shield_wood_front_512.webp', shield_iron: 'shield_iron_front_512.webp', held_shield_knight: 'held_shield_knight_down_512.webp',
};
const portraitOf = (item: Item) => PORTRAITS[item.held!] ?? `${item.held}_512.webp`;

/** 道具的加成與能力，一項一句 */
export function describe(item: Item): string[] {
  const bonus = ([['attack', '近戰攻擊'], ['ranged', '遠程攻擊'], ['defense', '防禦'], ['health', '生命'], ['mana', '魔力'], ['sight', '視野'], ['range', '射程']] as const)
    .flatMap(([key, name]) => (item[key] ? [`${name} +${item[key]}`] : []));
  if (item.arrowRange) bonus.push(`箭飛 ${item.arrowRange} 格`);
  const grants = (item.grants ?? []).flatMap((g) => GRANTS[g].name || []);
  const skill = item.skill && SKILLS[item.skill];
  return [
    ...(bonus.length ? [bonus.join('、')] : []),
    ...(grants.length ? [`技能：${grants.join('、')}`] : []),
    ...(skill ? [`${skill.name}：${skill.text}${skill.mana ? `魔力 ${skill.mana}` : ''}`] : []),
  ];
}

/** 道具說明的內容：數值加成，以及每項技能的效果與指令寫法（和「目前可用的技能」同樣的文字） */
export function itemText(item: Item): string {
  const rows = (item.grants ?? []).filter((g) => GRANTS[g].name).map((g) => ({ name: GRANTS[g].name as string, text: GRANTS[g].text as string, usage: GRANTS[g].usage as string }));
  if (item.skill) {
    const { name, text, usage, mana, cooldown } = SKILLS[item.skill];
    rows.push({ name, text: `${text}${mana ? `魔力 ${mana}，` : ''}用完等 ${cooldown} 回合。`, usage: `hero.castSkill(${usage})` });
  }
  const bonus = describe({ ...item, grants: undefined, skill: undefined });
  return bonus.map((line) => `<p>${line}</p>`).join('') + rows.map(({ name, text, usage }) => `<p class="ability"><b>${name}</b>　${text} <code>${usage.replaceAll('<', '&lt;')}</code></p>`).join('');
}

/** 換上這件之後，數值與技能的變化 */
export function changesText(item: Item, worn: Item | undefined): string {
  const text = compare(item, worn).map(([name, change]) => `<b class="${change > 0 ? 'more' : 'less'}">${name} ${change > 0 ? '+' : '−'}${Math.abs(change)}</b>`).join('　');
  const lost = (worn?.grants ?? []).filter((g) => !item.grants?.includes(g)).flatMap((g) => GRANTS[g].name || []);
  return `${text || '數值不變'}${lost.length ? `　<b class="less">少了${lost.join('、')}</b>` : ''}`;
}

/** 職業選單的選項；還沒加入的不能選 */
export const jobOptions = ({ job, trial, joined }: Loadout): string => JOBS.map(({ id, name }) =>
  `<option value="${id}"${id === job ? ' selected' : ''}${trial || joined.includes(id) ? `>${name}` : ` disabled>${name}（${PARTY.includes(id) ? '還沒加入' : '之後開放'}）`}</option>`).join('');

export function equipmentPortrait(figure: Figure, worn: Outfit, urls: Record<string, string>): string {
  return loadoutPortrait(figure, ITEMS[worn.main ?? '']?.held, ITEMS[worn.off ?? '']?.held, urls);
}

/** 展示圖是單格圖的兩倍大 */
const PORTRAIT_SCALE = 2;
/** 有自己圖集的職業：武器與盾依說明檔的掛載點擺放 */
function jobPortrait(figure: Figure, main: Item | undefined, off: Item | undefined, urls: Record<string, string>): string {
  const image = (name: string, style = '') => `<img src="${urls[name]}" alt="" style="${style}">`;
  const { sword, shield } = infoOf(figure).animations.idle.down!.mounts!;
  const held = (item: Item | undefined, { x, y }: { x: number; y: number }, angle: number) => {
    if (!item?.held) return '';
    const info = (equipmentInfo.items as Record<string, EquipmentInfo>)[item.held];
    const [gx, gy] = [(info?.grip.x ?? 128) * PORTRAIT_SCALE, (info?.grip.y ?? 192) * PORTRAIT_SCALE];
    return image(portraitOf(item), `left: ${x * PORTRAIT_SCALE - gx}px; top: ${y * PORTRAIT_SCALE - gy}px; transform-origin: ${gx}px ${gy}px; transform: rotate(${info?.upright ? 0 : angle}deg); filter: ${item.heldTint ?? ''}`);
  };
  const [hand, other] = [sword![0]!, shield![0]!];
  const second = off?.part !== '副手';
  const mainHand = held(main, hand, hand.angle);
  return (hand.behind ? mainHand : '') + (second ? held(off, other, -hand.angle) : '')
    + image(heroFile(figure, 'front_512.webp'))
    + (second ? '' : held(off, other, other.angle))
    + (mainHand && !hand.behind ? mainHand + image(heroFile(figure, 'front_hand_512.webp')) : '');
}

/** 上場的人物與手上的裝備；class 為 portrait 的容器大小 512×512 */
export function portrait(figure: Figure, worn: Outfit, urls: Record<string, string>): string {
  const image = (name: string, className = '', tint = '') => `<img src="${urls[name]}" alt="" class="${className}" style="filter: ${tint}">`;
  const [main, off] = [ITEMS[worn.main ?? ''], ITEMS[worn.off ?? '']];
  if (!(figure in HEROES)) return jobPortrait(figure, main, off, urls);
  // 副手的匕首在身體後面，由手蓋住握柄
  return (off?.held && off.part !== '副手' ? image(portraitOf(off), 'second') : '')
    + image(heroFile(figure, 'front_512.webp'))
    + (off?.held && off.part === '副手' ? image(portraitOf(off), 'shield', off.heldTint) : '')
    + (main ? image(portraitOf(main), main.held!.includes('_bow_') ? 'bow' : 'sword', main.heldTint) + image('hero_front_hand_512.webp') : '');
}

type Selection = { item: string; slot?: undefined; supply?: undefined } | { item?: undefined; slot: SlotId; supply?: undefined } | { item?: undefined; slot?: undefined; supply: string };
/** 背包的分類；消耗品不能穿 */
type Shelf = Part | '消耗品';

export class EquipScreen {
  private readonly root: HTMLElement;
  private readonly loadout: Loadout;
  private readonly urls: Record<string, string>;
  private readonly onChange: () => void;
  private readonly sound: (name: string, volume: number) => void;
  hero: HeroId = 'hero';
  /** 最後移上、聚焦或點過的道具或欄位；說明與「裝備」「卸下」都對它 */
  private selected: Selection;
  /** 點過的欄位；接著裝備的道具優先放這一格 */
  private chosen: SlotId | null = null;
  /** 背包只顯示這個部位；null 為全部 */
  private part: Shelf | null = null;
  /** 身上有哪些紀念品：只能看，不能裝備也不能賣 */
  keepsakes: () => string[] = () => [];
  /** 剛換職業：下方顯示職業的特色 */
  private showsJob = false;

  private readonly swap: SwapBar;
  /** 在這裡不能換人時，說明去哪裡換；可以換時為 null */
  swapHint: () => string | null = () => null;

  constructor(root: HTMLElement, loadout: Loadout, urls: Record<string, string>, onChange: () => void, changeJob: (job: Job) => void, sound: (name: string, volume: number) => void) {
    this.root = root;
    this.loadout = loadout;
    this.urls = urls;
    this.onChange = onChange;
    this.sound = sound;
    this.selected = { slot: 'main' };
    root.addEventListener('click', (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>('button[data-item], button[data-slot], button[data-act], button[data-part], button[data-supply]');
      // 連點的第二下可能落在剛換下來的道具上，不算數
      if (button && !(button.dataset.item && event.detail > 1)) this.click(button.dataset);
    });
    aimAt(root, 'button[data-item], button[data-slot], button[data-supply]', ({ dataset: { item, slot, supply } }) => {
      this.selected = supply ? { supply } : item ? { item } : { slot: slot as SlotId };
      this.showsJob = false;
      this.mark();
    });
    this.swap = new SwapBar(root.querySelector<HTMLElement>('#swap-bar')!, loadout, urls, (job) => {
      changeJob(job);
      this.selected = { slot: 'main' };
      this.chosen = null;
      this.part = null;
      this.showsJob = true;
      this.render();
      if (!root.inert) this.swap.focus();
    });
    this.render();
  }

  private click({ item, slot, act, part, supply }: DOMStringMap): void {
    this.showsJob = false;
    if (part !== undefined) {
      this.part = (part || null) as Shelf | null;
      this.render();
      this.root.querySelector<HTMLElement>(`[data-part="${part}"]`)!.focus();
      return;
    }
    if (supply) { // 只能看說明
      this.selected = { supply };
      this.mark();
      return;
    }
    if (item) this.wear(item);
    else if (slot) {
      this.selected = { slot: slot as SlotId };
      this.chosen = slot as SlotId;
      this.part = SLOTS[slot as SlotId].part;
    }
    else if (act === 'wear') this.wear(this.selected.item!);
    else if (act === 'takeOff') {
      this.loadout.takeOff(this.selected.slot!);
      this.onChange();
    }
    this.render();
    // 重新繪製後把鍵盤焦點放回操作的位置
    const at = this.root.querySelector<HTMLElement>(`[data-slot="${this.selected.slot}"]`);
    at?.focus({ preventScroll: true });
    if (item || act === 'wear') at?.classList.add('just');
  }

  private wear(item: string): void {
    if (!this.loadout.usable.includes(item)) return;
    this.selected = { slot: this.loadout.wear(item, this.chosen ?? undefined) };
    this.chosen = null;
    this.sound('equip', 1);
    this.onChange();
  }

  /** 換了進度之後，從頭顯示 */
  refresh(): void {
    this.selected = { slot: 'main' };
    this.chosen = null;
    this.part = null;
    this.showsJob = false;
    this.render();
  }

  private image(name: string, className = '', tint = ''): string {
    return `<img src="${this.urls[name]}" alt="" class="${className}" style="filter: ${tint}">`;
  }

  private slotButton(id: SlotId): string {
    const { part, ghost } = SLOTS[id];
    const item = ITEMS[this.loadout.worn[id] ?? ''];
    return `<button class="slot" data-slot="${id}" aria-label="${part}：${item?.name ?? '空'}">
      ${item ? this.image(item.icon) : this.image(ghost, 'ghost')}<span class="navy">${part}</span></button>`;
  }

  private bagCell(id: string | undefined): string {
    if (!id) return '<div class="cell"></div>';
    const item = ITEMS[id]!;
    return `<div class="cell"><button data-item="${id}" aria-label="${item.name}">${this.image(item.icon)}</button></div>`;
  }

  /** 帶著的消耗品，數量寫在右下角；用完就不顯示 */
  private supplyCell({ id, name, icon }: Supply, count: number): string {
    return `<div class="cell"><button data-supply="${id}" aria-label="${name}，${count} 個">${this.image(icon)}<b class="count">×${count}</b></button></div>`;
  }

  private detail(target: SlotId | null): string {
    const { worn, usable, jobInfo } = this.loadout;
    if (this.showsJob) return `${this.image(jobImage(jobInfo.skill))}<div><strong class="title">${jobInfo.name}</strong><small>${jobInfo.stage}</small><p>${jobInfo.text}</p></div>`;
    const { slot } = this.selected;
    const supply = SUPPLIES.find(({ id }) => id === this.selected.supply);
    if (supply) return `${this.image(supply.icon)}<div><strong class="title">${supply.name}</strong><small>消耗品　有 ${stockOf(supply, this.loadout)} 個</small><p>${supply.text}</p><p class="ability"><code>${supply.usage}</code></p></div>`;
    const keepsake = KEEPSAKES.find(({ id }) => id === this.selected.supply);
    if (keepsake) return `${this.image(keepsake.icon)}<div><strong class="title">${keepsake.name}</strong><small>紀念品</small><p>${keepsake.text}</p></div>`;
    const item = ITEMS[this.selected.item ?? worn[slot!] ?? ''];
    if (!item) {
      const { part, ghost } = SLOTS[slot!];
      const text = usable.some((id) => this.loadout.fits(id, slot!)) ? '背包裡有綠框的道具可以放進來。' : this.loadout.trial ? '這個職業沒有適合的道具。' : '背包裡還沒有這種裝備，過關可以得到新的。';
      return `${this.image(ghost, 'ghost')}<div><strong class="title">還沒有裝備</strong><small>${part}</small><p>${text}</p></div>`;
    }
    const [act, label] = target ? ['wear', worn[target] ? '換上' : '裝備'] : ['takeOff', '卸下'];
    return `${this.image(item.icon)}<div><strong class="title">${item.name}</strong><small>${item.source}${item.price ? ` ${item.price} 金幣` : ''}</small>${itemText(item)}${target && worn[target] ? `<p class="compare">換下${ITEMS[worn[target]]!.name}：${changesText(item, ITEMS[worn[target] ?? ''])}</p>` : ''}</div>
      <button class="blue" data-act="${act}">${label}</button>`;
  }

  /** 標出選到的道具、會放進哪一格，並更新說明；不重畫圖示，滑鼠與焦點都留在原處 */
  private mark(): void {
    const { item, slot, supply } = this.selected;
    for (const button of this.root.querySelectorAll<HTMLElement>('[data-supply]')) {
      button.className = button.dataset.supply === supply ? 'picked' : '';
      button.setAttribute('aria-pressed', String(button.dataset.supply === supply));
    }
    const target = item ? this.loadout.slotFor(item, this.chosen ?? undefined) : null;
    for (const button of this.root.querySelectorAll<HTMLElement>('[data-slot]')) {
      button.classList.toggle('lit', button.dataset.slot === (target ?? slot));
      button.setAttribute('aria-pressed', String(button.dataset.slot === slot));
    }
    const room = slot ?? this.chosen;
    for (const button of this.root.querySelectorAll<HTMLElement>('[data-item]')) {
      const id = button.dataset.item!;
      button.className = id === item ? 'picked' : room && this.loadout.fits(id, room) ? 'fits' : '';
      button.setAttribute('aria-pressed', String(id === item));
    }
    this.root.querySelector('#item-detail')!.innerHTML = this.detail(target);
  }

  render(): void {
    const { worn, usable, job, gear } = this.loadout;
    const slot = this.chosen;
    // 選了欄位時，連同能放進去的其他部位道具一起列出（盜賊的第二把匕首）
    const shown = usable.filter((id) => !this.part || ITEMS[id]!.part === this.part || (slot !== null && SLOTS[slot].part === this.part && this.loadout.fits(id, slot)));
    const show = (id: string, html: string) => { this.root.querySelector(`#${id}`)!.innerHTML = html; };
    show('slots-left', LEFT.map((id) => this.slotButton(id)).join(''));
    show('slots-right', RIGHT.map((id) => this.slotButton(id)).join(''));
    const carried = this.part === null || this.part === '消耗品' ? SUPPLIES.flatMap((supply) => { const count = stockOf(supply, this.loadout); return count > 0 ? [this.supplyCell(supply, count)] : []; }) : [];
    const kept = this.part === null ? KEEPSAKES.filter(({ id }) => this.keepsakes().includes(id)).map(({ id, name, icon }) => `<div class="cell"><button data-supply="${id}" aria-label="${name}">${this.image(icon)}</button></div>`) : [];
    const cells = [...shown.map((id) => this.bagCell(id)), ...carried, ...kept];
    show('bag', [...cells, ...Array.from({ length: Math.max(0, BAG_CELLS - cells.length) }, () => this.bagCell(undefined))].join(''));
    show('bag-tabs', [null, ...PARTS, '消耗品' as const].map((part) => `<button data-part="${part ?? ''}" aria-pressed="${part === this.part}">${part ?? '全部'}</button>`).join(''));
    const totals: [string, number][] = [['生命', gear.health], ['魔力', gear.mana], ['近戰攻擊', gear.attack], ['防禦', gear.defense], ...(gear.arrow ? [['遠程攻擊', gear.arrow.damage] as [string, number]] : [])];
    show('totals', `<strong id="job" class="title">${this.loadout.jobInfo.name}</strong>`
      + totals.map(([name, value]) => `<span>${name}<b>${value}</b></span>`).join(''));
    show('purse', `金幣 <b>${this.loadout.gold}</b>　鑰匙 <b>${this.loadout.keys}</b>${this.loadout.carried.map((id) => `　${POTIONS[id].name} <b>${this.loadout.potions[id]}</b>`).join('')}${this.loadout.potions.smoke ? `　煙霧彈 <b>${this.loadout.potions.smoke}</b>` : ''}`);
    this.root.querySelector('.bag-panel h2')!.textContent = this.loadout.trial ? '試用背包' : '背包';
    this.mark();
    const figure = figureOf(job, this.hero);
    const hint = this.swapHint();
    this.swap.render(this.hero, !hint);
    show('swap-hint', hint ?? '');
    this.root.querySelector<HTMLElement>('#swap-hint')!.hidden = !hint;
    show('portrait', equipmentPortrait(figure, worn, this.urls));
    const held = (id?: string) => (id ? ITEMS[id]!.name : '空手');
    this.root.querySelector('#portrait')!.setAttribute('aria-label', `${this.loadout.jobInfo.name}，主手${held(worn.main)}，副手${held(worn.off)}`);
  }
}
