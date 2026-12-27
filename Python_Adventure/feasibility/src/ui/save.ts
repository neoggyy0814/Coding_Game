/** 存檔：自動記在這台電腦的瀏覽器，也可以匯出成檔案，換電腦再匯入。內容不含姓名、學校等個人資料。 */
import type { Cell, Coin, LevelData } from '../engine/world.ts';
import type { PotionId, Potions } from '../engine/skills.ts';
import { roundEvent, roundOf } from '../map/hunt.ts';
import { OWNED_GOLD, PARTY, type Job, type Loadout } from './loadout.ts';

const GAME = 'python-adventure';
/** 改動內容格式時加 1，並在 parseSave 處理舊版 */
const VERSION = 11;
const OLD_GLOVES: Record<string,string> = { 'v1-09a':'gloves_cloth','v1-10a':'gloves_leather','v1-camp':'gloves_timer' };
/** 第 3 版以前的三個關卡現在是測試關；過關得到的裝備不記在存檔裡，讀入舊版時補回來 */
const OLD_REWARDS: Record<string, string[]> = { 'level-01': ['amulet_adventurer', 'sword_wood'], 'level-02': ['shoes_normal'], 'level-03': ['gloves_cloth'] };
/** 第 7 版以前，這些東西是進入哪一關才送；沒進去過的，讀入時補上前一關寶箱裡的 */
const OLD_GIFTS: Record<string, string> = { glasses_near: 'v1-09a', shoes_normal: 'v1-09b', gloves_cloth: 'v1-10a', gloves_leather: 'v1-11a', gloves_timer: 'v1-12a', shield_wood: 'v1-11b', key: 'v1-10b' };
/** 第 10 版起，這一關的寶箱多了戒指 */
const RING = { level: 'v1-09b', item: 'ring_mana' };
/** 第 9 版以前，近視眼鏡在這一關的寶箱；之後改在村長家說密語得到 */
const GLASSES = { level: 'v1-08', item: 'glasses_near' };
/** V1.2 記在自己的一份；第一次開啟時由最近一版的存檔複製過來，之後各版互不影響 */
const STORAGE_KEY = 'python-adventure-save-1.2';
const OLDER_KEYS = ['python-adventure-save-1.1', 'python-adventure-save'];
/** 測試模式另外記一份，不碰正式存檔 */
let storageKey = STORAGE_KEY;
export function useTestSave(): void { storageKey = 'python-adventure-test-save'; }
export const MAX_SAVE_SIZE = 3_000_000;
export const MAX_CODE_LENGTH = 20_000;
const MAX_COUNT = 999_999;

/** 勇者的外觀，只影響圖片 */
export type HeroId = 'hero' | 'heroine';

/** 已加入的一位職業自己的一份；金幣、鑰匙、藥水與裝備是全隊共用的 */
export interface Member {
  /** 欄位 → 道具代號；同一件道具可以同時記在不同職業身上 */
  worn: Record<string, string>;
  /** 每一關寫的程式；沒有改過的不記 */
  codes: Record<string, string>;
  /** 每一關最後一次過關的程式；討伐與請託的每一次各是一關 */
  passed?: Record<string, string>;
  /** 這個職業過了哪些關，也就是領過哪些關的過關金幣 */
  cleared: string[];
}

export interface SaveData {
  /** 選的勇者；空字串為還沒選。第 6 版才有，以前的存檔都是男勇者 */
  hero: HeroId | '';
  /** 隊伍過了的關卡，不分哪個職業過的；裝備寶箱已經打開 */
  cleared: string[];
  /** 現在上場的職業 */
  job: Job;
  /** 已加入的職業，一定有勇者；第 7 版才有，以前的進度全部是勇者的 */
  members: Partial<Record<Job, Member>>;
  gold: number;
  keys: number;
  /** 各種藥水的瓶數；第 3 版才有 */
  potions: Potions;
  /** 買到的道具代號；關卡獎勵由 cleared 推得，不記在這裡 */
  owned: string[];
  /** 打開過的寶箱，見 chestKey */
  opened: string[];
  /** 撿過的金幣，見 coinKey；第 4 版才有 */
  picked: string[];
  /** 看過開場對話的關卡；第 5 版才有 */
  seen: string[];
  /** 村莊裡完成的事件；第 5 版才有 */
  events: string[];
  /** 進去時學過招式的關卡；第 7 版以前也記送過道具的關卡 */
  gifts: string[];
  /** 領過滿血獎勵的關卡；第 10 版才有 */
  perfect: string[];
  /** 和村民、城堡的人各說過幾次話；第 10 版才有 */
  talks: Record<string, number>;
}
/** 舊存檔過了關、但還沒拿到的寶箱內容；gold 為已經有了而改給的金幣 */
export interface Restock { items: string[]; keys: number; gold: number }

/** 內容不能用；訊息直接給學生看 */
export class SaveError extends Error {}

export const chestKey = (level: string, chest: string) => `${level}/${chest}`;
/** 敵人掉落的金幣，和撿過的金幣記在一起 */
export const dropKey = (level: string, enemy: string) => `${level}/${enemy}`;
export const coinKey = (level: string, [x, y]: Cell) => `${level}/${x},${y}`;

export function serialize(data: SaveData): string {
  return JSON.stringify({ game: GAME, version: VERSION, ...data }, null, 2);
}

/** 檔案可能被改過或來自別的程式：逐項檢查，不認得的關卡、寶箱與道具略過 */
export function parseSave(text: string, levels: LevelData[]): SaveData & { restock?: Restock } {
  let raw: Record<string, unknown> | null = null;
  try { raw = JSON.parse(text); } catch { /* 下面一併處理 */ }
  if (typeof raw !== 'object' || raw?.game !== GAME) throw new SaveError('這不是這個遊戲的存檔，請選別的檔案。');
  if (![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, VERSION].includes(raw.version as number)) throw new SaveError('這個存檔的版本和現在的遊戲不同，不能使用。');

  const strings = (value: unknown) => new Set<string>(Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []);
  const record = (value: unknown) => new Map(Object.entries(typeof value === 'object' && value ? value : {}).filter((e): e is [string, string] => typeof e[1] === 'string'));
  const count = (value: unknown) => (Number.isInteger(value) ? Math.min(MAX_COUNT, Math.max(0, value as number)) : 0);
  const [cleared, opened, picked, seen] = [strings(raw.cleared), strings(raw.opened), strings(raw.picked), strings(raw.seen)];
  const known = (ids: Set<string>) => levels.map((l) => l.id).filter((id) => ids.has(id));
  const member = (value: unknown): Member => {
    const from = (typeof value === 'object' && value ? value : {}) as Record<string, unknown>;
    const programs = (written: unknown) => {
      const codes = record(written);
      return Object.fromEntries(known(new Set(codes.keys())).map((id) => [id, codes.get(id)!.slice(0, MAX_CODE_LENGTH)]));
    };
    return { worn: Object.fromEntries(record(from.worn)), codes: programs(from.codes), ...(from.passed !== undefined && { passed: programs(from.passed) }), cleared: known(strings(from.cleared)) };
  };
  // 第 6 版以前只有勇者，欄位直接寫在最外層
  const own = (typeof raw.members === 'object' && raw.members && (raw.version as number) >= 7 ? raw.members : { hero: raw }) as Record<string, unknown>;
  const members: SaveData['members'] = {};
  for (const job of PARTY) if (job === 'hero' || Object.hasOwn(own, job)) members[job] = member(own[job]);
  // 分不出是誰過的關，算在勇者身上；過關金幣每個職業各領一次，不會重給
  const credited = new Set(Object.values(members).flatMap((m) => m.cleared));
  members.hero!.cleared = known(new Set([...members.hero!.cleared, ...[...cleared].filter((id) => !credited.has(id))]));
  // 以前沒有另外留下過關的程式：過了的關卡先帶入現有的那一份
  const past = strings(raw.events);
  for (const own of Object.values(members)) own.passed ??= Object.fromEntries(Object.entries(own.codes).filter(([id]) => own.cleared.includes(id) || past.has(`quest-${id}`) || (roundOf(id) > 0 && past.has(roundEvent(roundOf(id))))));
  const earlier = (raw.version as number) < 4 ? Object.keys(OLD_REWARDS).flatMap((id) => (cleared.has(id) ? OLD_REWARDS[id]! : [])) : [];
  const owned = [...new Set([...(raw.version === 1 ? record(raw.worn).values() : strings(raw.owned)), ...earlier])];
  // 第 8 版的工作手套在第 11A 關的寶箱，之後改到盜賊關；拿過的留著
  if (raw.version === 8 && cleared.has('v1-11a')) owned.push('gloves_timer');
  const had = new Set(owned);
  // 紅箱獎勵依目前的關卡重算。舊版已領的護手另存，補發仍按原版內容計算。
  if ((raw.version as number) <= 10) {
    for (const [id,item] of Object.entries(OLD_GLOVES)) if (cleared.has(id) && !owned.includes(item)) owned.push(item);
    if (members.archer) {
      if (!owned.includes('gloves_cloth')) owned.push('gloves_cloth');
      members.archer.worn.gloves ??= 'gloves_cloth';
    }
  }
  if ((raw.version as number) < 10 && cleared.has(GLASSES.level) && !owned.includes(GLASSES.item)) owned.push(GLASSES.item);
  const restock: Restock = { items: [], keys: 0, gold: 0 };
  // 第 10 版以前，第 9B 關的寶箱只有鑰匙；過了的補上戒指，鑰匙不再給
  if ((raw.version as number) < 10 && cleared.has(RING.level) && !owned.includes(RING.item)) restock.items.push(RING.item);
  const gifts = strings(raw.gifts);
  if ((raw.version as number) < 8) for (const { id, gearChest: current } of levels) if (current && cleared.has(id)) {
    const gearChest = OLD_GLOVES[id] ? {items:[OLD_GLOVES[id]!],keys:0} : current;
    for (const item of [...(id === GLASSES.level ? [GLASSES.item] : []), ...gearChest.items ?? []]) {
      if (!OLD_GIFTS[item] || gifts.has(OLD_GIFTS[item])) continue;
      if (had.has(item)) restock.gold += OWNED_GOLD;
      else restock.items.push(item);
    }
    if (!gifts.has(OLD_GIFTS.key!)) restock.keys += gearChest.keys ?? 0;
  }
  const bottles = (typeof raw.potions === 'object' && raw.potions ? raw.potions : {}) as Record<string, unknown>;
  return {
    hero: raw.hero === 'heroine' || raw.hero === '' ? raw.hero : 'hero',
    cleared: known(cleared),
    job: PARTY.find((job) => job === raw.job && members[job]) ?? 'hero',
    members,
    gold: count(raw.gold) + restock.gold,
    // 第 1 版所有裝備都在背包，鑰匙是測試用的：只留下穿在身上的
    keys: (raw.version === 1 ? 0 : count(raw.keys)) + restock.keys,
    potions: { health: count(bottles.health), mana: count(bottles.mana), ...(count(bottles.smoke) && { smoke: count(bottles.smoke) }) },
    owned,
    opened: levels.flatMap((l) => (l.chests ?? []).map((c) => chestKey(l.id, c.id))).filter((key) => opened.has(key)),
    picked: levels.flatMap((l) => [...(l.coins ?? []).map((c) => coinKey(l.id, [c.x, c.y])), ...l.enemies.filter((e) => e.drop).map((e) => dropKey(l.id, e.id))]).filter((key) => picked.has(key)),
    seen: known(seen),
    gifts: known(gifts),
    perfect: known(strings(raw.perfect)),
    talks: Object.fromEntries(Object.entries(typeof raw.talks === 'object' && raw.talks ? raw.talks : {}).filter(([id]) => /^[a-z0-9-]{1,40}$/.test(id)).slice(0, 50).map(([id, times]) => [id, count(times)])),
    events: [...strings(raw.events)].filter((id) => /^[a-z0-9-]{1,40}$/.test(id)).slice(0, 200),
    ...((restock.items.length || restock.keys || restock.gold) && { restock }),
  };
}

/** 瀏覽器不讓網頁存資料時，只在這次有效，仍可匯出檔案 */
export function storeSave(data: SaveData): void {
  try { localStorage.setItem(storageKey, serialize(data)); } catch { /* 見上 */ }
}
export function loadSave(levels: LevelData[]): ReturnType<typeof parseSave> | null {
  try {
    let text = localStorage.getItem(storageKey);
    if (text === null && storageKey === STORAGE_KEY) {
      text = OLDER_KEYS.map((key) => localStorage.getItem(key)).find((old) => old !== null) ?? null;
      if (text !== null) localStorage.setItem(storageKey, text);
    }
    if (text === null) return null;
    const save = parseSave(text, levels);
    // 舊格式先留一份，之後存檔會換成新格式
    const { version } = JSON.parse(text) as { version: number };
    if (version < VERSION && localStorage.getItem(`${storageKey}-v${version}`) === null) localStorage.setItem(`${storageKey}-v${version}`, text);
    return save;
  } catch { return null; }
}

/** 過關後才結算寶箱：每個寶箱只給一次，鑰匙也在這時扣掉。回傳得到的金幣 */
export function settleChests(level: LevelData, results: { id: string; usedKey: boolean }[], loadout: Loadout, opened: Set<string>, usualGold: number, purse: { gold: number } = loadout): number {
  let gold = 0;
  for (const { id, usedKey } of results) {
    const key = chestKey(level.id, id);
    const chest = level.chests?.find((c) => c.id === id);
    if (!chest || opened.has(key)) continue;
    opened.add(key);
    gold += chest.gold ?? usualGold;
    if (usedKey) loadout.keys--;
    if (chest.item) loadout.gain(chest.item);
  }
  purse.gold += gold;
  return gold;
}

/** 過關後才得到路上撿的金幣，每一枚只給一次。回傳得到的金幣 */
export function settleCoins(level: LevelData, coins: Coin[], loadout: Loadout, picked: Set<string>, purse: { gold: number } = loadout): number {
  let total = 0;
  for (const { x, y, gold } of coins) {
    const key = coinKey(level.id, [x, y]);
    if (picked.has(key)) continue;
    picked.add(key);
    total += gold;
  }
  purse.gold += total;
  return total;
}

/** 過關後得到敵人掉落的金幣，每關只給一次；討伐哥布林的算在獎金裡，見 hunt.ts */
export function settleDrops({ id, enemies }: LevelData, loadout: Loadout, picked: Set<string>, purse: { gold: number } = loadout): number {
  let total = 0;
  for (const { id: enemy, drop } of enemies) {
    const key = dropKey(id, enemy);
    if (!drop || picked.has(key)) continue;
    picked.add(key);
    total += drop;
  }
  purse.gold += total;
  return total;
}

/** 生命全滿過關的獎勵，每關一次；沒有或領過了就是 0 */
export function settlePerfect({ id, fullHealthBonus = 0 }: LevelData, full: boolean, loadout: Loadout, perfect: Set<string>, purse: { gold: number } = loadout): number {
  if (!full || !fullHealthBonus || perfect.has(id)) return 0;
  perfect.add(id);
  purse.gold += fullHealthBonus;
  return fullHealthBonus;
}

/** 過關後才扣掉喝過的藥水與丟掉的煙霧彈。每次執行只能呼叫一次；測試場的不扣 */
export function settlePotions(drunk: (PotionId | 'smoke')[], loadout: Loadout): void {
  if (loadout.trial) return;
  for (const id of drunk) loadout.potions[id] = Math.max(0, (loadout.potions[id] ?? 0) - 1);
}

/** 這些關卡過關得到的裝備 */
export const earnedItems = (levels: LevelData[], cleared: Iterable<string>, clearedBy: Iterable<[Job, Set<string>]> = []): string[] => {
  const done = new Set(cleared);
  const own = [...clearedBy];
  return levels.flatMap((l) => [...(done.has(l.id) ? [...l.reward?.items ?? [], ...l.gearChest?.items ?? []] : []), ...own.flatMap(([job, ids]) => (ids.has(l.id) ? l.jobReward?.[job] ?? [] : []))]);
};

/** 這個職業第一次過這一關才得到的專用裝備；before 為它以前過了哪些關。沒有就回傳 null */
export function settleJobReward(level: LevelData, before: Set<string>, loadout: Loadout): { item: string; first: boolean; worn: boolean } | null {
  const item = level.jobReward?.[loadout.member];
  if (!item) return null;
  const first = !before.has(level.id);
  if (first) loadout.receive(item);
  return { item, first, worn: first && loadout.fillSlot(item) };
}

/** 裝備寶箱的內容；gold 為已經有這件而改給的金幣 */
export interface GearLoot { items: { id: string; worn: boolean; gold: number }[]; keys: number }
/**
 * 過關獎勵。金幣每個職業各領一次，before 為這個職業以前過了哪些關；裝備與出口的裝備寶箱整份存檔只給一次。
 * 回傳這一關的獎勵；paid 為這次有沒有給金幣，first 為 false 時裝備以前已經領過
 */
export function settleReward(level: LevelData, cleared: Set<string>, loadout: Loadout, usualGold: number, before: Set<string> = cleared, purse: { gold: number } = loadout): { first: boolean; paid: boolean; gold: number; items: string[]; worn: string[]; gear?: GearLoot } {
  const first = !cleared.has(level.id);
  const { gold = usualGold, items = [] } = level.reward ?? {};
  const paid = !before.has(level.id);
  if (paid) purse.gold += gold;
  let worn: string[] = [];
  if (first) {
    cleared.add(level.id);
    for (const item of items) loadout.receive(item);
    worn = items.filter((item) => loadout.fillSlot(item));
  }
  if (!level.gearChest) return { first, paid, gold, items, worn };
  const { items: inside = [], keys = 0 } = level.gearChest;
  const gear: GearLoot = { keys, items: inside.map((id) => {
    if (!first) return { id, worn: false, gold: 0 };
    if (loadout.owns(id)) {
      purse.gold += OWNED_GOLD;
      return { id, worn: false, gold: OWNED_GOLD };
    }
    loadout.receive(id);
    return { id, worn: loadout.putOn(id), gold: 0 };
  }) };
  if (first) loadout.keys += keys;
  return { first, paid, gold, items, worn, gear };
}
