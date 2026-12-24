/** 職業、裝備欄位與換裝規則。道具與職業數值都在 data/items.json。 */
import data from '../../data/items.json' with { type: 'json' };
import { SIGHT_RANGE, type Gear, type Shoes } from '../engine/world.ts';
import type { SkillId } from '../engine/skills.ts';
import type { SaveData } from './save.ts';

export type Part = '主手' | '副手' | '頭部' | '身體' | '鞋子' | '護手' | '飾品';
export type SlotId = 'main' | 'off' | 'head' | 'body' | 'shoes' | 'gloves' | 'accessory1' | 'accessory2';
export type Job = 'hero' | 'warrior' | 'mage' | 'archer' | 'thief' | 'monk';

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

/**
 * 裝備帶來的能力。
 * limited：裝備後才能使用。其餘只是「沒裝備時不顯示」，學生自己寫出來仍然有效（使用者 2026-12-24 裁決的隱藏彩蛋）。
 */
export const GRANTS = {
  shieldBlock: { name: '格擋', limited: true, text: '舉盾擋下攻擊。', usage: 'hero.shieldBlock()' },
  shootArrow: { name: '射擊', limited: true, text: '站在原地射箭，要同時拿著弓。', usage: 'hero.shootArrow(enemy)' },
  jumpForward: { name: '往前跳', limited: true, text: '往前跳兩格，越過中間一格。', usage: 'hero.jumpForward()' },
  jumpPosition: { name: '指定跳躍', limited: true, text: '跳到三格內的座標，魔力 5。', usage: 'hero.jumpPosition(x, y)' },
  jumpHere: { name: '原地跳', limited: true, text: '原地跳起，閃避攻擊。', usage: 'hero.jumpHere()' },
  loop: { name: '循環', limited: false, text: '重複做同樣的事。', usage: 'while True:' },
  if: { name: '如果', limited: false, text: '看情況決定要做什麼。', usage: 'if … else' },
  compare: { name: '比較', limited: false, text: '比大小：> 大於、< 小於、== 等於（兩個等號）。可以比生命、魔力和距離。', usage: 'if enemy.health > 10:' },
  canCast: { name: '確認', limited: false, text: '查技能現在能不能用。', usage: 'hero.canCast("技能")' },
  cooldownOf: { name: '計時', limited: false, text: '查技能還要等幾回合。', usage: 'hero.cooldownOf("技能")' },
  /** 戴眼鏡才列出距離與座標的寫法；畫面上併入「觀察」技能，不另外列出 */
  locate: { name: '', limited: false, text: '', usage: '' },
  search: { name: '搜尋', limited: false, text: '找出看得到的範圍內的陷阱。', usage: 'hero.searchGround()' },
} as const;
export type Grant = keyof typeof GRANTS;

export interface Item {
  id: string;
  name: string;
  part: Part;
  stage: string;
  jobs: Job[];
  /** 近戰攻擊、遠程攻擊、防禦、生命、魔力、視野的加成 */
  attack?: number; ranged?: number; defense?: number; health?: number; mana?: number; sight?: number;
  /** 弓：箭能飛幾格 */
  arrowRange?: number;
  /** 盜賊可以主手、副手各拿一把 */
  dual?: boolean;
  shoes?: Shoes;
  /** 卷軸或眼鏡帶來的技能 */
  skill?: SkillId;
  grants?: Grant[];
  price: number;
  source: string;
  icon: string;
  /** 圖示改色，正式圖完成前用來區分同一類道具 */
  tint?: string;
  /** 拿在手上的外觀 */
  held?: string;
}
export interface JobInfo { id: Job; name: string; health: number; mana: number; attack: number; defense: number; skill?: SkillId }

export const ITEMS = Object.fromEntries((data.items as Item[]).map((item) => [item.id, item]));
export const JOBS = data.jobs as JobInfo[];
/** 一般寶箱裡的金幣 */
export const CHEST_GOLD = data.chestGold;

/** 測試頁把所有裝備都放進背包；日後依玩家實際擁有的道具 */
const STARTING: Record<string, string> = { main: 'sword_wood', off: 'shield_wood', body: 'body_cloth', gloves: 'gloves_cloth', shoes: 'shoes_normal' };

/** 身上與背包的道具；每件道具只會在其中一處 */
export class Loadout {
  job: Job = 'hero';
  /** 商店完成前，先給幾把鑰匙測試 */
  gold = data.start.gold;
  keys = data.start.keys;
  readonly worn: Partial<Record<SlotId, string>> = { ...STARTING };
  private bag: string[] = Object.keys(ITEMS).filter((id) => !Object.values(STARTING).includes(id));

  get jobInfo(): JobInfo { return JOBS.find((j) => j.id === this.job)!; }

  /** 回到存檔的職業與裝備；沒有存檔時為最初的樣子。不認得或不能穿的道具留在背包 */
  restore({ job, worn, gold, keys }: Pick<SaveData, 'job' | 'worn' | 'gold' | 'keys'> = { job: 'hero', worn: STARTING, ...data.start }): void {
    this.job = JOBS.find((j) => j.id === job)?.id ?? 'hero';
    this.gold = gold;
    this.keys = keys;
    this.bag = Object.keys(ITEMS);
    for (const slot of SLOT_IDS) {
      delete this.worn[slot];
      const item = Object.hasOwn(worn, slot) ? worn[slot]! : '';
      if (this.bag.includes(item) && this.fits(item, slot)) this.wear(item, slot);
    }
  }

  /** 背包裡這個職業能用的道具 */
  get usable(): string[] {
    return this.bag.filter((id) => ITEMS[id]!.jobs.includes(this.job));
  }

  /** 換職業時，不能用的裝備自動放回背包 */
  setJob(job: Job): void {
    this.job = job;
    for (const slot of SLOT_IDS) if (this.worn[slot] && !this.fits(this.worn[slot], slot)) this.takeOff(slot);
  }

  fits(item: string, slot: SlotId): boolean {
    const { part, jobs, dual } = ITEMS[item]!;
    return jobs.includes(this.job) && (SLOTS[slot].part === part || (slot === 'off' && dual === true && this.job === 'thief'));
  }

  /** 道具會放進哪一格：優先用指定的格子，其次是空格 */
  slotFor(item: string, preferred?: SlotId): SlotId {
    const fits = SLOT_IDS.filter((id) => this.fits(item, id));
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

  /** 職業與裝備加總後的能力 */
  get gear(): Gear & { health: number } {
    const { items, jobInfo: job } = this;
    const sum = (key: 'attack' | 'ranged' | 'defense' | 'health' | 'mana' | 'sight') => items.reduce((total, item) => total + (item[key] ?? 0), 0);
    const range = items.find((i) => i.arrowRange)?.arrowRange;
    return {
      health: job.health + sum('health'), mana: job.mana + sum('mana'), attack: job.attack + sum('attack'), defense: job.defense + sum('defense'),
      arrow: range && this.has('shootArrow') ? { damage: job.attack + sum('ranged'), range } : null,
      sight: SIGHT_RANGE + sum('sight'),
      shoes: items.find((i) => i.shoes)?.shoes ?? null,
      shield: this.has('shieldBlock'),
      skills: [...items.flatMap((i) => i.skill ?? []), ...(job.skill ? [job.skill] : [])],
      trapSense: job.id === 'thief', keys: this.keys,
    };
  }

  has(grant: Grant): boolean {
    return this.items.some((i) => i.grants?.includes(grant));
  }
}
