import type { Coin, LevelData } from '../engine/world.ts';
import { moneyName, WORTH } from '../engine/money.ts';
import { HUNT, roundOf, settleHunt } from '../map/hunt.ts';
import { CHEST_GOLD, CLEAR_GOLD, ITEMS, KEEPSAKES, type Loadout } from './loadout.ts';
import { chestKey, coinKey, settleChests, settleCoins, settleDrops, settleJobReward, settlePerfect, settleReward } from './save.ts';

type Ledger = Record<'events'|'cleared'|'own'|'picked'|'opened'|'perfect', Set<string>>;
export interface Gain {
  source: string;
  gold: number;
  claimed: boolean;
  icon: string;
  note: string;
  name?: string;
}

/** 沿用各來源的一次性領取規則，結算與畫面共用同一張明細。 */
export function settleGains(level: LevelData, kit: Loadout, state: Ledger,
  run: { picked: Coin[]; opened: { id: string; usedKey: boolean }[] },
  formal: boolean, quest: boolean, full: boolean, firstPlayback: boolean) {
  const {events, cleared, own, picked, opened, perfect} = state;
  const {id, questChest} = level;
  const hunting = !!roundOf(id);
  const hadIt = !!level.npc && (level.reward?.items ?? []).every(item=>kit.owns(item));
  // 先用暫存金額核對原有的發放規則，實際錢包最後只入帳一次。
  const purse = {gold:0};
  const bounty = settleHunt(level, events, purse);
  const clear = formal && !hunting && !quest ? settleReward(level, cleared, kit, CLEAR_GOLD, own, purse) : null;
  const treasure = clear && settleJobReward(level, own, kit);
  if (clear) own.add(id);
  const entries: Gain[] = [];
  const cash = (source:string, gold:number, claimed=false, icon='reward_coin_pile.webp', note='金幣') => {
    if (gold) entries.push({source, gold, claimed, icon, note});
  };
  const item = (source:string, name:string, icon:string, claimed:boolean, note='') =>
    entries.push({source, name, icon, claimed, note, gold:0});
  if (clear) {
    cash('過關獎勵',clear.gold,!clear.paid,'reward_coin.webp');
    for (const key of clear.items) item('過關獎勵',ITEMS[key]!.name,ITEMS[key]!.icon,!clear.first || hadIt);
    for (const gear of clear.gear?.items ?? []) {
      if (gear.gold) cash('裝備寶箱',gear.gold);
      else item('裝備寶箱',ITEMS[gear.id]!.name,ITEMS[gear.id]!.icon,!clear.first);
    }
    const kept=KEEPSAKES.find(k=>k.id===clear.gear?.keepsake);
    if(kept) item('裝備寶箱',kept.name,kept.icon,!clear.first,kept.text);
    if (clear.gear?.keys) item('裝備寶箱',clear.gear.keys+' 把鑰匙','icon_key.webp',!clear.first);
  }
  if (treasure) item('泉水的禮物',ITEMS[treasure.item]!.name,ITEMS[treasure.item]!.icon,!treasure.first);
  if (bounty) cash('討伐獎金',bounty.gold,!bounty.first,'reward_coin_pile.webp','打倒 '+bounty.gold/HUNT.goldEach+' 隻');
  const drop = bounty?.drop ?? (formal && !hunting ? settleDrops(level,kit,picked, purse) : 0);
  const amount = drop || (formal && !hunting ? level.enemies.reduce((n,e)=>n+(e.drop??0),0) : 0);
  if (amount) cash('敵人掉落',amount,bounty ? !bounty.first : !drop,'reward_coin_pouch.webp','大哥布林的'+moneyName(amount));
  // 隱藏錢袋和隱藏寶箱另外列一項；沒找到的不提
  const secret = new Set((level.coins ?? []).filter(c=>c.hidden).map(c=>coinKey(id,[c.x,c.y])));
  const had = (c:Coin) => picked.has(coinKey(id,[c.x,c.y]));
  const isSecret = (c:Coin) => secret.has(coinKey(id,[c.x,c.y]));
  const worth = (coins:Coin[]) => coins.reduce((n,c)=>n+c.gold,0);
  const oldCoins = worth((level.coins ?? []).filter(c=>had(c) && !isSecret(c)));
  const oldPouch = worth((level.coins ?? []).filter(c=>had(c) && isSecret(c)));
  const pouch = worth(run.picked.filter(c=>!had(c) && isSecret(c)));
  const coinGold = settleCoins(level, run.picked, kit, picked, purse);
  cash('路上撿到',coinGold-pouch);
  cash('路上撿到',oldCoins,true);
  cash('隱藏錢袋',pouch,false,'reward_coin_pouch.webp');
  cash('隱藏錢袋',oldPouch,true,'reward_coin_pouch.webp');
  const oldChests = level.chests?.filter(c=>opened.has(chestKey(id,c.id))) ?? [];
  const chestGold = settleChests(level, run.opened, kit, opened, CHEST_GOLD, purse);
  const chestSource = level.chests?.some(c=>c.alarm) ? '存錢筒' : level.chests?.some(c=>c.hidden) ? '隱藏寶箱' : '寶箱所得';
  // 裝著錢袋的寶箱畫錢袋，一般寶箱畫滿箱金幣
  const chestIcon = level.chests?.every(c=>c.gold===WORTH.pouch) ? 'reward_coin_pouch.webp' : 'reward_coin_chest.webp';
  cash(chestSource,chestGold,false,chestIcon);
  cash(chestSource,oldChests.reduce((n,c)=>n+(c.gold??CHEST_GOLD),0),true,chestIcon);
  for (const chest of level.chests ?? []) if (chest.item && opened.has(chestKey(id,chest.id))) {
    const {name,icon} = ITEMS[chest.item]!;
    item('獲得',name,icon,oldChests.includes(chest),'到「角色資料」就能穿上。');
  }
  if (bounty) for (const souvenir of KEEPSAKES) if (level.enemies.some(e=>e.dropItem===souvenir.id))
    item('獲得',souvenir.name,souvenir.icon,!bounty.first,souvenir.text);
  const perfectGold = settlePerfect(level,formal && full && (!hunting || !!bounty),kit,perfect, purse);
  if (full && perfect.has(id)) cash('毫髮無傷！',level.fullHealthBonus??0,!perfectGold,'reward_coin_pile.webp','滿血過關獎勵');
  let prize: 'skill'|'gold'|null = null;
  if (questChest && formal && firstPlayback) {
    const skill = kit.member===questChest.job;
    const flag = skill ? questChest.seen : questChest.paid;
    const claimed = events.has(flag);
    if (!skill) cash('任務寶箱',questChest.gold,claimed,'reward_coin_chest.webp');
    if (!claimed) {
      events.add(flag);
      prize = skill ? 'skill' : 'gold';
      if (!skill) purse.gold += questChest.gold;
    }
  }
  const fresh = entries.filter(e=>!e.claimed);
  const gold = fresh.reduce((n,e)=>n+e.gold,0);
  kit.gold += gold;
  const gains = [...(gold ? [gold+' 金幣'] : []), ...fresh.flatMap(e=>e.name ?? [])];
  return {expectedGold:purse.gold,entries,clear,hadIt,bounty,treasure,prize,coinGold,chestGold,perfectGold,gold,gains};
}
