/** 裝備欄位、道具與換裝規則。只放目前真的有作用的道具；其他欄位等道具設計後再加入。 */
import type { Gear, Shoes } from '../engine/world.ts';

export type Part = '主手' | '副手' | '頭部' | '身體' | '鞋子' | '護手' | '飾品';
export type SlotId = 'main' | 'off' | 'head' | 'body' | 'shoes' | 'gloves' | 'accessory1' | 'accessory2';

/** 使用者 2026-12-23 裁決的 8 個欄位；ghost 為空欄位的灰色提示圖 */
export const SLOTS: Record<SlotId, { part: Part; ghost: string }> = {
  head: { part: '頭部', ghost: 'icon_head.png' },
  main: { part: '主手', ghost: 'icon_sword_wood.png' },
  gloves: { part: '護手', ghost: 'icon_gloves.png' },
  shoes: { part: '鞋子', ghost: 'icon_shoes_normal.png' },
  body: { part: '身體', ghost: 'icon_body.png' },
  off: { part: '副手', ghost: 'icon_shield_wood.png' },
  accessory1: { part: '飾品', ghost: 'icon_ring.png' },
  accessory2: { part: '飾品', ghost: 'icon_amulet.png' },
};
const SLOT_IDS = Object.keys(SLOTS) as SlotId[];

export interface Item {
  name: string;
  part: Part;
  icon: string;
  text: string;
  /** 裝備後才能使用的指令名稱 */
  command?: string;
  shoes?: Shoes;
}

/** 劍、盾的編號與 equipment.json 相同 */
export const ITEMS: Record<string, Item> = {
  sword_wood: { name: '木劍', part: '主手', icon: 'icon_sword_wood.png', text: '勇者手上的劍會換成木劍。' },
  sword_iron: { name: '鐵劍', part: '主手', icon: 'icon_sword_iron.png', text: '勇者手上的劍會換成鐵劍。' },
  shield_wood: { name: '木盾', part: '副手', icon: 'icon_shield_wood.png', text: '舉盾可以擋下攻擊。', command: 'shieldBlock' },
  shield_iron: { name: '鐵盾', part: '副手', icon: 'icon_shield_iron.png', text: '舉盾可以擋下攻擊。', command: 'shieldBlock' },
  shoes_normal: { name: '普通鞋', part: '鞋子', icon: 'icon_shoes_normal.png', text: '往前跳兩格，越過中間一格。', command: 'jumpForward', shoes: 'normal' },
  shoes_upgraded: { name: '升級鞋', part: '鞋子', icon: 'icon_shoes_upgraded.png', text: '跳到三格內的指定座標。', command: 'jumpPosition', shoes: 'upgraded' },
  shoes_special: { name: '特殊鞋', part: '鞋子', icon: 'icon_shoes_special.png', text: '原地跳起，閃避攻擊。', command: 'jumpHere', shoes: 'special' },
};

/** 目前只有勇者可以選，其他職業尚未製作 */
export type Job = 'hero' | 'warrior' | 'mage' | 'archer' | 'thief' | 'monk';

/** 身上與背包的道具；每件道具只會在其中一處 */
export class Loadout {
  readonly job: Job = 'hero';
  readonly worn: Partial<Record<SlotId, string>> = { main: 'sword_wood', off: 'shield_wood', shoes: 'shoes_normal' };
  readonly bag: string[] = ['sword_iron', 'shield_iron', 'shoes_upgraded', 'shoes_special'];

  /** 道具會放進哪一格：優先用指定的格子，其次是空格 */
  slotFor(item: string, preferred?: SlotId): SlotId {
    const fits = SLOT_IDS.filter((id) => SLOTS[id].part === ITEMS[item]!.part);
    return preferred && fits.includes(preferred) ? preferred : fits.find((id) => !this.worn[id]) ?? fits[0]!;
  }

  /** 換上背包裡的道具，原本的道具放回背包的同一格 */
  wear(item: string, preferred?: SlotId): SlotId {
    const slot = this.slotFor(item, preferred);
    const old = this.worn[slot];
    this.bag.splice(this.bag.indexOf(item), 1, ...(old ? [old] : []));
    this.worn[slot] = item;
    return slot;
  }

  takeOff(slot: SlotId): void {
    const item = this.worn[slot];
    if (!item) return;
    this.bag.push(item);
    delete this.worn[slot];
  }

  /** 身上的道具，依欄位順序 */
  get items(): Item[] {
    return SLOT_IDS.flatMap((id) => (this.worn[id] ? [ITEMS[this.worn[id]]!] : []));
  }

  get gear(): Gear {
    return { shoes: ITEMS[this.worn.shoes ?? '']?.shoes ?? null, shield: this.worn.off !== undefined };
  }

  /** 沒有對應裝備就不能用的指令 */
  canUse(command: string): boolean {
    const needsItem = Object.values(ITEMS).some((i) => i.command === command);
    return !needsItem || this.items.some((i) => i.command === command);
  }
}
