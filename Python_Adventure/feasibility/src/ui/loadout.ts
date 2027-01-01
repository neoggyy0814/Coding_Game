/** 職業、裝備欄位與換裝規則。道具與職業數值都在 data/items.json。 */
import data from '../../data/items.json' with { type: 'json' };
import { WORTH } from '../engine/money.ts';
import { SIGHT_RANGE, type Gear, type Shoes } from '../engine/world.ts';
import { POTIONS, type PotionId, type Potions, type SkillId } from '../engine/skills.ts';

export type Part = '主手' | '副手' | '頭部' | '身體' | '鞋子' | '護手' | '飾品';
export type SlotId = 'main' | 'off' | 'head' | 'body' | 'shoes' | 'gloves' | 'accessory1' | 'accessory2';
export type Job = 'hero' | 'warrior' | 'mage' | 'archer' | 'thief' | 'monk';

/** 使用者 2026-12-23 裁決的 8 個欄位；ghost 為空欄位的灰色提示圖 */
export const SLOTS: Record<SlotId, { part: Part; ghost: string }> = {
  head: { part: '頭部', ghost: 'icon_head.webp' },
  main: { part: '主手', ghost: 'icon_sword_wood.webp' },
  gloves: { part: '護手', ghost: 'icon_gloves.webp' },
  shoes: { part: '鞋子', ghost: 'icon_shoes_normal.webp' },
  body: { part: '身體', ghost: 'icon_body.webp' },
  off: { part: '副手', ghost: 'icon_shield_wood.webp' },
  accessory1: { part: '飾品', ghost: 'icon_ring.webp' },
  accessory2: { part: '飾品', ghost: 'icon_amulet.webp' },
};
const SLOT_IDS = Object.keys(SLOTS) as SlotId[];

/**
 * 裝備帶來的能力。
 * limited：裝備後才能使用。其餘只是「沒裝備時不顯示」，學生自己寫出來仍然有效（使用者 2026-12-24 裁決的隱藏彩蛋）。
 */
export const GRANTS = {
  shieldBlock: { name: '格擋', limited: true, text: '舉盾擋下攻擊。', usage: 'hero.shieldBlock()' },
  shootArrow: { name: '射擊', limited: true, text: '站在原地射箭，傷害看遠程攻擊。要同時拿著弓。', usage: 'hero.shootArrow(enemy)' },
  jumpForward: { name: '往前跳', limited: true, text: '往前跳兩格，越過中間一格。', usage: 'hero.jumpForward()' },
  jumpPosition: { name: '指定跳躍', limited: true, text: '跳到三格內的座標，魔力 5。', usage: 'hero.jumpPosition(x, y)' },
  jumpHere: { name: '原地跳', limited: true, text: '原地跳起，閃避攻擊。', usage: 'hero.jumpHere()' },
  loop: { name: '循環', limited: false, text: '重複做同樣的事。', usage: 'while True:' },
  if: { name: '如果', limited: false, text: '看情況決定要做什麼。', usage: 'if … else' },
  compare: { name: '比較', limited: false, text: '比大小：> 大於、< 小於、== 等於（兩個等號）。可以比生命、魔力和距離。hp = enemy.health 只記下當時的數字；要最新的數字，就再讀一次 enemy.health。', usage: 'if enemy.health > 10:' },
  canCast: { name: '確認', limited: false, text: '查技能現在能不能用。', usage: 'hero.canCast("技能")' },
  countDown: { name: '計時', limited: false, text: '查技能還要等幾回合。', usage: 'hero.countDown("技能")' },
  // 使用者 2026-12-24 分配：首飾、戒指、帽子
  findNearest: { name: '尋敵', limited: false, text: '找出最近的敵人。', usage: 'enemy = hero.findNearest()' },
  lookAt: { name: '轉向', limited: false, text: '站在原地，轉向上下左右或敵人。', usage: 'hero.lookAt("up")' },
  sayWords: { name: '說話', limited: false, text: '讓勇者說出一句話。', usage: 'hero.sayWords("你好")' },
  findItem: { name: '尋寶', limited: false, text: '找出最近的寶箱。', usage: 'chest = hero.findItem()' },
  countKeys: { name: '數鑰匙', limited: false, text: '數一數還有幾把鑰匙。', usage: 'hero.countKeys()' },
  distanceTo: { name: '測距', limited: false, text: '量出和敵人、寶箱或陷阱差幾格。', usage: 'hero.distanceTo(enemy)' },
  /** 戴眼鏡才列出敵人與寶箱座標的寫法；畫面上併入「觀察」技能，不另外列出 */
  locate: { name: '', limited: false, text: '', usage: '' },
  /** 魔法書 */
  spell: { name: '自創魔法', limited: false, text: '程式裡第一個 def 就是書裡的魔法，內容最多 4 行，裡面的技能魔力打八折。', usage: 'def fireStep(enemy):\n    hero.castSkill("fireball", enemy)\n    hero.moveUp()\n    hero.moveDown()\nenemy = hero.findNearest()\nfireStep(enemy)' },
  search: { name: '搜尋', limited: false, text: '找出看得到的範圍內的陷阱。', usage: 'hero.search()' },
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
  /** 射程的加成；沒有弓和箭時無效 */
  range?: number;
  /** 盜賊可以主手、副手各拿一把 */
  dual?: boolean;
  shoes?: Shoes;
  /** 卷軸或眼鏡帶來的技能 */
  skill?: SkillId;
  grants?: Grant[];
  price: number;
  source: string;
  icon: string;
  /** 手持圖改色，正式圖完成前用來區分騎士劍、騎士盾 */
  heldTint?: string;
  /** 拿在手上的外觀 */
  held?: string;
}
export interface JobInfo { id: Job; name: string; health: number; mana: number; attack: number; defense: number; skill?: SkillId;
  /** 什麼時候開放與特色說明；開放職業尚未製作，目前只有測試場可以選其他職業 */
  stage: string; text: string;
  /** 第一次換這個職業上場時說的特色；勇者沒有 */
  trait?: string;
}

export const ITEMS = Object.fromEntries((data.items as Item[]).map((item) => [item.id, item]));
/** 劇情裡得到的紀念品，只能看 */
export const KEEPSAKES: { id: string; name: string; icon: string; text: string }[] = data.keepsakes;
export const JOBS = data.jobs as JobInfo[];
/** 職業技能的圖；勇者是女神的祝福 */
export const jobImage = (skill?: SkillId) => `skill_${skill ?? 'bless'}.webp`;
/** 可以加入隊伍的職業，勇者一開始就在；其他職業還沒製作，只有測試場可以選 */
export const PARTY: Job[] = ['hero', 'warrior', 'archer', 'thief', 'monk', 'mage'];
/** 一般寶箱裡的金幣 */
export const CHEST_GOLD = WORTH.chest;

/** 裝備寶箱裡的東西已經有了，改給的金幣 */
export const OWNED_GOLD = data.ownedGold;

/** 關卡沒有另外指定時，第一次過關得到的金幣 */
export const CLEAR_GOLD = data.clearGold;

/** 一份職業、金錢與裝備；對現在的職業來說，每件道具只會在身上或背包其中一處 */
interface Kit { job: Job; gold: number; keys: number; potions: Potions; worn: Partial<Record<SlotId, string>>; bag: string[] }
export type Outfit = Partial<Record<SlotId, string>>;
/** 存檔裡屬於裝備的部分；members 為每個已加入的職業穿著什麼 */
export interface SavedKit { job: Job; gold: number; keys: number; potions: Potions; owned: string[]; members: Partial<Record<Job, { worn: Record<string, string> }>> }
type KitStart = Pick<Kit, 'job' | 'gold' | 'keys' | 'potions'> & { worn: Record<string, string> };

function makeKit(items: string[], { job, worn, gold, keys, potions }: KitStart): Kit {
  const kit: Kit = { job, gold, keys, potions: { ...potions }, worn: {}, bag: [...new Set(items)].filter((id) => Object.hasOwn(ITEMS, id)) };
  for (const slot of SLOT_IDS) {
    const item = Object.hasOwn(worn, slot) ? worn[slot]! : '';
    if (!kit.bag.includes(item) || !fits(kit.job, item, slot)) continue; // 沒有或不能穿的，不放到身上
    kit.bag.splice(kit.bag.indexOf(item), 1);
    kit.worn[slot] = item;
  }
  return kit;
}
/** 測試場的試用配置：所有道具 */
const trialKit = (): Kit => makeKit(Object.keys(ITEMS), { job: 'hero', ...data.trial });

function fits(job: Job, item: string, slot: SlotId): boolean {
  const { part, jobs, dual } = ITEMS[item]!;
  return jobs.includes(job) && (SLOTS[slot].part === part || (slot === 'off' && dual === true && job === 'thief'));
}

/**
 * 目前使用的職業、金錢與裝備。玩家自己的一份從布衣開始，其他要從關卡或商店獲得（使用者 2026-12-24 裁決）；
 * 測試場用另一份試用配置，兩份互不影響。
 */
export class Loadout {
  private player = makeKit(Object.values(data.start.worn), { job: 'hero', ...data.start });
  private practice = trialKit();
  /** 已加入、現在沒有上場的職業穿著什麼 */
  private outfits = new Map<Job, Outfit>();
  /** 買到的，以及舊存檔留下的道具；關卡獎勵由過關紀錄推得，不記在這裡 */
  private owned: string[] = [];
  /** 自己的進度裡，各職業另外學會的招式；由拿過開場道具的關卡推得，不記在這裡 */
  learned: Partial<Record<Job, SkillId[]>> = {};
  /** 這一關先不能用的招式：打贏才算學會 */
  withheld: SkillId | null = null;
  /** 正在用測試場的試用配置 */
  trial = false;

  static trial(): Loadout {
    const loadout = new Loadout();
    loadout.trial = true;
    return loadout;
  }

  private get kit(): Kit { return this.trial ? this.practice : this.player; }
  get job(): Job { return this.kit.job; }
  /** 玩家自己的進度裡，現在上場的職業；測試場選的職業不影響 */
  get member(): Job { return this.player.job; }
  /** 已加入的職業 */
  get joined(): Job[] { return PARTY.filter((job) => job === this.player.job || this.outfits.has(job)); }
  get worn(): Kit['worn'] { return this.kit.worn; }
  get gold(): number { return this.kit.gold; }
  set gold(value: number) { this.kit.gold = value; }
  get keys(): number { return this.kit.keys; }
  set keys(value: number) { this.kit.keys = value; }
  get potions(): Potions { return this.kit.potions; }
  private get bag(): string[] { return this.kit.bag; }

  get jobInfo(): JobInfo { return JOBS.find((j) => j.id === this.job)!; }

  /** 玩家自己的一份，供存檔使用；不含試用配置 */
  get saved(): SavedKit {
    const { job, worn, gold, keys, potions } = this.player;
    const members = Object.fromEntries(this.joined.map((id) => [id, { worn: { ...(id === job ? worn : this.outfits.get(id)) } }]));
    return { job, members, gold, keys, potions: { ...potions }, owned: [...this.owned] };
  }

  /** 回到存檔的樣子；沒有存檔時從頭開始。earned 為過關得到的裝備；身上沒資格擁有的會移除 */
  restore(save?: SavedKit, earned: string[] = []): void {
    this.outfits.clear();
    this.owned = (save?.owned ?? []).filter((id) => Object.hasOwn(ITEMS, id));
    const items = [...Object.values(data.start.worn), ...earned, ...this.owned];
    const { members, ...kit }: Omit<SavedKit, 'owned'> = save ?? { job: 'hero', ...data.start, members: { hero: data.start } };
    const wornBy = (job: Job) => makeKit(items, { ...kit, job, worn: members[job]?.worn ?? {} });
    this.player = wornBy(kit.job);
    for (const job of PARTY) if (job !== kit.job && (members[job] || job === 'hero')) this.outfits.set(job, wornBy(job).worn);
    this.practice = trialKit();
  }

  /** 某個職業在玩家自己的進度裡穿著什麼 */
  outfitOf(job: Job): Outfit { return job === this.player.job ? this.player.worn : this.outfits.get(job) ?? {}; }

  owns(item: string): boolean { return this.bag.includes(item) || Object.values(this.worn).includes(item); }

  /** 過關獎勵放進背包；已經有的不重複 */
  receive(item: string): void {
    if (!this.owns(item)) this.bag.push(item);
  }

  /** 買到的道具放進背包，並記進存檔 */
  gain(item: string): void {
    this.receive(item);
    if (!this.trial && !this.owned.includes(item)) this.owned.push(item);
  }

  /** 測試工具的「商店試用」：只有布衣和試用金幣，與玩家的進度分開 */
  startShopTrial(): void {
    this.practice = makeKit(Object.values(data.start.worn), { job: 'hero', worn: data.start.worn, gold: data.shop.trialGold, keys: 0, potions: data.start.potions });
    this.trial = true;
  }
  endShopTrial(): void { this.practice = trialKit(); }

  /** 背包裡這個職業能用的道具 */
  get usable(): string[] {
    return this.bag.filter((id) => ITEMS[id]!.jobs.includes(this.job));
  }

  /** 新的職業加入隊伍，先不上場；穿著 worn 裡的道具，還沒有的一併得到 */
  join(job: Job, worn: Outfit): void {
    if (this.joined.includes(job)) return;
    if(job==='thief') this.player.potions.smoke=2;
    for (const item of Object.values(worn)) if (!this.player.bag.includes(item) && !Object.values(this.player.worn).includes(item)) {
      this.player.bag.push(item);
      this.owned.push(item);
    }
    this.outfits.set(job, { ...worn });
  }

  /** 換職業：自己的進度換成那個職業原本的穿著；測試場則保留身上能用的，其他放回背包 */
  setJob(job: Job): void {
    if (!this.trial) {
      if (job === this.job || !this.joined.includes(job)) return;
      const { player } = this;
      const worn = this.outfits.get(job)!;
      const all = [...player.bag, ...Object.values(player.worn)];
      this.outfits.set(player.job, player.worn);
      this.outfits.delete(job);
      [player.job, player.worn] = [job, worn];
      player.bag = all.filter((id) => !Object.values(worn).includes(id));
      return;
    }
    this.kit.job = job;
    for (const slot of SLOT_IDS) if (this.worn[slot] && !this.fits(this.worn[slot], slot)) this.takeOff(slot);
  }

  /** 沒有武器或沒有飾品時，補上一開始帶來的；已經有的不換 */
  equipMissing(start: Outfit): void {
    const groups: SlotId[][] = [['main', 'off'], ['accessory1', 'accessory2']];
    for (const slots of groups) {
      if (slots.some((slot) => slot !== 'off' && this.worn[slot])) continue;
      for (const slot of slots) {
        const item = start[slot];
        if (item && !this.worn[slot] && this.bag.includes(item)) this.wear(item, slot);
      }
    }
  }

  fits(item: string, slot: SlotId): boolean {
    return fits(this.job, item, slot);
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

  /** 欄位空著時直接裝備；已經有裝備就留在背包。回傳有沒有裝備上 */
  fillSlot(item: string): boolean {
    if (!this.usable.includes(item) || this.worn[this.slotFor(item)]) return false;
    this.wear(item);
    return true;
  }

  /** 關卡給的裝備：欄位空著就穿上；護手能做的事比較多時直接換上，舊的放回背包。回傳有沒有換上 */
  putOn(item: string): boolean {
    if (this.fillSlot(item)) return true;
    const old = ITEMS[this.worn.gloves ?? ''];
    if (!old || !this.usable.includes(item) || ITEMS[item]!.part !== '護手') return false;
    const grants = ITEMS[item]!.grants ?? [];
    if (!(old.grants ?? []).every((grant) => grants.includes(grant))) return false;
    this.wear(item);
    return true;
  }

  /** 讓某個已加入的職業裝上道具，不論有沒有上場；force 為換掉原本的。回傳有沒有裝上 */
  equipFor(job: Job, item: string, slot: SlotId, force = false): boolean {
    if (!fits(job, item, slot) || !this.joined.includes(job)) return false;
    const worn = this.outfitOf(job);
    if (worn[slot] && !force) return false;
    if (job === this.player.job) {
      const old = worn[slot];
      const at = this.player.bag.indexOf(item);
      if (at < 0) return worn[slot] === item;
      this.player.bag.splice(at, 1, ...(old ? [old] : []));
    }
    worn[slot] = item; // 沒有上場的人，道具照樣留在共用的背包裡
    return true;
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

  /** 現在的職業另外學會的招式；測試場沒有 */
  get extraSkills(): SkillId[] { return this.trial ? [] : (this.learned[this.job] ?? []).filter((id) => id !== this.withheld); }

  /** 職業與裝備加總後的能力 */
  get gear(): Gear & { health: number } {
    const { items, jobInfo: job } = this;
    const sum = (key: 'attack' | 'ranged' | 'defense' | 'health' | 'mana' | 'sight' | 'range') => items.reduce((total, item) => total + (item[key] ?? 0), 0);
    const range = items.find((i) => i.arrowRange)?.arrowRange;
    return {
      health: job.health + sum('health'), mana: job.mana + sum('mana'), attack: job.attack + sum('attack'), defense: job.defense + sum('defense'),
      arrow: range && this.has('shootArrow') ? { damage: job.attack + sum('ranged'), range: range + sum('range') } : null,
      sight: SIGHT_RANGE + sum('sight'),
      shoes: items.find((i) => i.shoes)?.shoes ?? null,
      shield: this.has('shieldBlock'),
      skills: [...items.flatMap((i) => i.skill ?? []), ...(job.skill ? [job.skill] : []), ...this.extraSkills],
      trapSense: job.id === 'thief', keys: this.keys, potions: { ...this.potions }, bomber: job.id === 'thief', spellbook: this.has('spell'),
    };
  }

  /** 身上帶著的藥水種類 */
  get carried(): PotionId[] { return (Object.keys(POTIONS) as PotionId[]).filter((id) => this.potions[id] > 0); }

  /** 用得到的煙霧彈；只有盜賊會丟 */
  get bombs(): number { return this.job === 'thief' ? this.potions.smoke ?? 0 : 0; }

  /** 有鑰匙，或是不用鑰匙的盜賊；都沒有時不列出開寶箱的指令 */
  get opensChests(): boolean { return this.keys > 0 || this.job === 'thief'; }

  has(grant: Grant): boolean {
    return this.items.some((i) => i.grants?.includes(grant));
  }
}
