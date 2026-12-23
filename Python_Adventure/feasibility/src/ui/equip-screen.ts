/** 進入關卡前的裝備畫面：左側穿戴，右側背包。選取道具後按「換上」，選取欄位後按「卸下」。 */
import { ITEMS, Loadout, SLOTS, type SlotId } from './loadout.ts';

const LEFT: SlotId[] = ['head', 'main', 'gloves', 'shoes'];
const RIGHT: SlotId[] = ['body', 'off', 'accessory1', 'accessory2'];
const BAG_CELLS = 15; // 示意，背包容量尚未決定
/** 勇者展示圖上的劍、盾大圖 */
const PORTRAITS: Record<string, string> = {
  sword_wood: 'sword_wood_512.png', sword_iron: 'sword_iron_512.png',
  shield_wood: 'shield_wood_front_512.png', shield_iron: 'shield_iron_front_512.png',
};

type Selection = { item: string; slot?: SlotId } | { item?: undefined; slot: SlotId };

export class EquipScreen {
  private readonly root: HTMLElement;
  private readonly loadout: Loadout;
  private readonly urls: Record<string, string>;
  private readonly onChange: () => void;
  private selected: Selection;

  constructor(root: HTMLElement, loadout: Loadout, urls: Record<string, string>, onChange: () => void) {
    this.root = root;
    this.loadout = loadout;
    this.urls = urls;
    this.onChange = onChange;
    this.selected = { item: loadout.bag[0]! };
    root.addEventListener('click', (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>('button[data-item], button[data-slot], button[data-act]');
      if (button) this.click(button.dataset);
    });
    this.render();
  }

  private click({ item, slot, act }: DOMStringMap): void {
    if (item) this.selected = { item, slot: this.selected.slot };
    else if (slot) this.selected = { slot: slot as SlotId };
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

  private image(name: string, className = ''): string {
    return `<img src="${this.urls[name]}" alt="" class="${className}">`;
  }

  private slotButton(id: SlotId, target: SlotId | null): string {
    const { part, ghost } = SLOTS[id];
    const item = ITEMS[this.loadout.worn[id] ?? ''];
    const picked = !this.selected.item && this.selected.slot === id;
    return `<button class="slot${picked || target === id ? ' lit' : ''}" data-slot="${id}" aria-pressed="${picked}" aria-label="${part}：${item?.name ?? '空'}">
      ${this.image(item?.icon ?? ghost, item ? '' : 'ghost')}<span class="navy">${part}</span></button>`;
  }

  private bagCell(id: string | undefined, part: string | null): string {
    if (!id) return '<div class="cell"></div>';
    const item = ITEMS[id]!;
    const picked = this.selected.item === id;
    return `<div class="cell"><button class="${picked ? 'picked' : item.part === part ? 'fits' : ''}" data-item="${id}" aria-pressed="${picked}" aria-label="${item.name}">${this.image(item.icon)}</button></div>`;
  }

  private detail(target: SlotId | null): string {
    const { worn, bag } = this.loadout;
    const { slot } = this.selected;
    const item = ITEMS[this.selected.item ?? worn[slot!] ?? ''];
    if (!item) {
      const { part, ghost } = SLOTS[slot!];
      const text = bag.some((id) => ITEMS[id]!.part === part) ? '背包裡有綠框的道具可以放進來。'
        : Object.values(ITEMS).some((i) => i.part === part) ? '背包裡沒有適合的道具。' : '這個欄位的道具還沒有製作。';
      return `${this.image(ghost, 'ghost')}<div><strong class="title">還沒有裝備</strong><small>${part}</small><p>${text}</p></div>`;
    }
    const [act, label] = target ? ['wear', worn[target] ? '換上' : '裝備'] : ['takeOff', '卸下'];
    const command = item.command ? `<p>可用指令 <code>${item.command}()</code></p>` : '';
    return `${this.image(item.icon)}<div><strong class="title">${item.name}</strong><small>${item.part}</small><p>${item.text}</p>${command}</div>
      <button class="blue" data-act="${act}">${label}</button>`;
  }

  private render(): void {
    const { worn, bag } = this.loadout;
    const target = this.selected.item ? this.loadout.slotFor(this.selected.item, this.selected.slot) : null;
    const part = this.selected.item ? null : SLOTS[this.selected.slot!].part;
    const show = (id: string, html: string) => { this.root.querySelector(`#${id}`)!.innerHTML = html; };
    show('slots-left', LEFT.map((id) => this.slotButton(id, target)).join(''));
    show('slots-right', RIGHT.map((id) => this.slotButton(id, target)).join(''));
    show('bag', Array.from({ length: Math.max(BAG_CELLS, bag.length) }, (_, i) => this.bagCell(bag[i], part)).join(''));
    show('item-detail', this.detail(target));
    show('portrait', this.image('hero_front_512.png')
      + (worn.off ? this.image(PORTRAITS[worn.off]!, 'shield') : '')
      + (worn.main ? this.image(PORTRAITS[worn.main]!, 'sword') + this.image('hero_front_hand_512.png') : ''));
    const held = (id?: string) => (id ? ITEMS[id]!.name : '空手');
    this.root.querySelector('#portrait')!.setAttribute('aria-label', `勇者，主手${held(worn.main)}，副手${held(worn.off)}`);
  }
}
