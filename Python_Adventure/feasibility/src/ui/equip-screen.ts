/** 進入關卡前的裝備畫面：左側穿戴，右側背包。選取道具後按「換上」，選取欄位後按「卸下」。 */
import { SKILLS } from '../engine/skills.ts';
import { GRANTS, ITEMS, JOBS, Loadout, SLOTS, type Item, type Job, type Part, type SlotId } from './loadout.ts';

const LEFT: SlotId[] = ['head', 'main', 'gloves', 'shoes'];
const RIGHT: SlotId[] = ['body', 'off', 'accessory1', 'accessory2'];
const BAG_CELLS = 15; // 示意，背包容量尚未決定
const PARTS: Part[] = ['主手', '副手', '頭部', '身體', '護手', '鞋子', '飾品'];
/** 勇者展示圖上的劍、盾大圖 */
const PORTRAITS: Record<string, string> = {
  sword_wood: 'sword_wood_512.png', sword_iron: 'sword_iron_512.png',
  shield_wood: 'shield_wood_front_512.png', shield_iron: 'shield_iron_front_512.png',
};
const portraitOf = (item: Item) => PORTRAITS[item.held!] ?? `${item.held}_512.png`;

/** 道具的加成與能力，一項一句 */
export function describe(item: Item): string[] {
  const bonus = ([['attack', '近戰攻擊'], ['ranged', '射擊攻擊'], ['defense', '防禦'], ['health', '生命'], ['mana', '魔力'], ['sight', '視野']] as const)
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

type Selection = { item: string; slot?: SlotId } | { item?: undefined; slot: SlotId };

export class EquipScreen {
  private readonly root: HTMLElement;
  private readonly loadout: Loadout;
  private readonly urls: Record<string, string>;
  private readonly onChange: () => void;
  private selected: Selection;
  /** 背包只顯示這個部位；null 為全部 */
  private part: Part | null = null;

  constructor(root: HTMLElement, loadout: Loadout, urls: Record<string, string>, onChange: () => void) {
    this.root = root;
    this.loadout = loadout;
    this.urls = urls;
    this.onChange = onChange;
    this.selected = { item: loadout.usable[0]! };
    root.addEventListener('click', (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>('button[data-item], button[data-slot], button[data-act], button[data-part]');
      if (button) this.click(button.dataset);
    });
    root.addEventListener('change', (event) => {
      if (!(event.target instanceof HTMLSelectElement)) return;
      loadout.setJob(event.target.value as Job);
      this.selected = { slot: 'main' };
      this.part = null;
      this.onChange();
      this.render();
      root.querySelector<HTMLElement>('#job')!.focus();
    });
    this.render();
  }

  private click({ item, slot, act, part }: DOMStringMap): void {
    if (part !== undefined) {
      this.part = (part || null) as Part | null;
      this.render();
      this.root.querySelector<HTMLElement>(`[data-part="${part}"]`)!.focus();
      return;
    }
    if (item) this.selected = { item, slot: this.selected.slot };
    else if (slot) {
      this.selected = { slot: slot as SlotId };
      this.part = SLOTS[slot as SlotId].part;
    }
    else if (act === 'wear') {
      this.selected = { slot: this.loadout.wear(this.selected.item!, this.selected.slot) };
      this.onChange();
    } else if (act === 'takeOff') {
      this.loadout.takeOff(this.selected.slot!);
      this.onChange();
    }
    this.render();
    // 重新繪製後把鍵盤焦點放回操作的位置
    const focus = item ? `[data-item="${item}"]` : `[data-slot="${this.selected.slot}"]`;
    this.root.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }

  /** 換了進度之後，從頭顯示 */
  refresh(): void {
    this.selected = { slot: 'main' };
    this.part = null;
    this.render();
  }

  private image(name: string, className = '', tint = ''): string {
    return `<img src="${this.urls[name]}" alt="" class="${className}" style="filter: ${tint}">`;
  }

  private slotButton(id: SlotId, target: SlotId | null): string {
    const { part, ghost } = SLOTS[id];
    const item = ITEMS[this.loadout.worn[id] ?? ''];
    const picked = !this.selected.item && this.selected.slot === id;
    return `<button class="slot${picked || target === id ? ' lit' : ''}" data-slot="${id}" aria-pressed="${picked}" aria-label="${part}：${item?.name ?? '空'}">
      ${item ? this.image(item.icon, '', item.tint) : this.image(ghost, 'ghost')}<span class="navy">${part}</span></button>`;
  }

  private bagCell(id: string | undefined, slot: SlotId | null): string {
    if (!id) return '<div class="cell"></div>';
    const item = ITEMS[id]!;
    const picked = this.selected.item === id;
    return `<div class="cell"><button class="${picked ? 'picked' : slot && this.loadout.fits(id, slot) ? 'fits' : ''}" data-item="${id}" aria-pressed="${picked}" aria-label="${item.name}">${this.image(item.icon, '', item.tint)}</button></div>`;
  }

  private detail(target: SlotId | null): string {
    const { worn, usable } = this.loadout;
    const { slot } = this.selected;
    const item = ITEMS[this.selected.item ?? worn[slot!] ?? ''];
    if (!item) {
      const { part, ghost } = SLOTS[slot!];
      const text = usable.some((id) => this.loadout.fits(id, slot!)) ? '背包裡有綠框的道具可以放進來。' : '這個職業沒有適合的道具。';
      return `${this.image(ghost, 'ghost')}<div><strong class="title">還沒有裝備</strong><small>${part}</small><p>${text}</p></div>`;
    }
    const [act, label] = target ? ['wear', worn[target] ? '換上' : '裝備'] : ['takeOff', '卸下'];
    return `${this.image(item.icon, '', item.tint)}<div><strong class="title">${item.name}</strong><small>${item.source}${item.price ? ` ${item.price} 金幣` : ''}</small>${describe(item).map((line) => `<p>${line}</p>`).join('')}</div>
      <button class="blue" data-act="${act}">${label}</button>`;
  }

  render(): void {
    const { worn, usable, job, gear } = this.loadout;
    const target = this.selected.item ? this.loadout.slotFor(this.selected.item, this.selected.slot) : null;
    const slot = this.selected.item ? null : this.selected.slot!;
    // 選了欄位時，連同能放進去的其他部位道具一起列出（盜賊的第二把匕首）
    const shown = usable.filter((id) => !this.part || ITEMS[id]!.part === this.part || (slot !== null && SLOTS[slot].part === this.part && this.loadout.fits(id, slot)));
    const show = (id: string, html: string) => { this.root.querySelector(`#${id}`)!.innerHTML = html; };
    show('slots-left', LEFT.map((id) => this.slotButton(id, target)).join(''));
    show('slots-right', RIGHT.map((id) => this.slotButton(id, target)).join(''));
    show('bag', Array.from({ length: Math.max(BAG_CELLS, shown.length) }, (_, i) => this.bagCell(shown[i], slot)).join(''));
    show('bag-tabs', [null, ...PARTS].map((part) => `<button data-part="${part ?? ''}" aria-pressed="${part === this.part}">${part ?? '全部'}</button>`).join(''));
    const totals: [string, number][] = [['生命', gear.health], ['魔力', gear.mana], ['攻擊', gear.attack], ['防禦', gear.defense], ...(gear.arrow ? [['射擊', gear.arrow.damage] as [string, number]] : [])];
    show('totals', `<select id="job" aria-label="職業">${JOBS.map((j) => `<option value="${j.id}"${j.id === job ? ' selected' : ''}>${j.name}</option>`).join('')}</select>`
      + totals.map(([name, value]) => `<span>${name}<b>${value}</b></span>`).join(''));
    show('purse', `金幣 <b>${this.loadout.gold}</b>　鑰匙 <b>${this.loadout.keys}</b>`);
    show('item-detail', this.detail(target));
    const [main, off] = [ITEMS[worn.main ?? ''], ITEMS[worn.off ?? '']];
    show('portrait', this.image('hero_front_512.png')
      + (off?.held && off.part === '副手' ? this.image(portraitOf(off), 'shield', off.tint) : '')
      + (main ? this.image(portraitOf(main), 'sword', main.tint) + this.image('hero_front_hand_512.png') : ''));
    const held = (id?: string) => (id ? ITEMS[id]!.name : '空手');
    this.root.querySelector('#portrait')!.setAttribute('aria-label', `${this.loadout.jobInfo.name}，主手${held(worn.main)}，副手${held(worn.off)}`);
  }
}
