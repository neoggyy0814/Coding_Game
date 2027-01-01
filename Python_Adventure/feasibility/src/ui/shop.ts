/** 商店的商品、開放條件與購買規則；不含畫面。價格在 data/items.json，上架的商品在 map/village.json。 */
import data from '../../data/items.json' with { type: 'json' };
import type { PotionId } from '../engine/skills.ts';
import { ITEMS, type Item, type Loadout, type Part } from './loadout.ts';

/** 消耗品：可以買很多個，有上限 */
export interface Supply { id: string; potion?: PotionId | 'smoke'; /** 只有這些職業能用 */ jobs?: string[]; name: string; price: number; max: number; stage: string; icon: string; text: string; /** 程式的寫法 */ usage: string }
export type Category = Part | '消耗品';
export interface Good { id: string; name: string; price: number; stage: string; category: Category; item?: Item; supply?: Supply }

const STAGES: string[] = data.shop.stages;
export const SUPPLIES = data.shop.supplies as Supply[];
/** 現在帶了幾個；沒有寫 potion 的是鑰匙 */
export const stockOf = ({ potion }: Supply, loadout: Loadout): number => (potion ? loadout.potions[potion] ?? 0 : loadout.keys);
/** 只賣取得方式為「商店」的裝備，依階段排列 */
export const GOODS: Good[] = [
  ...Object.values(ITEMS).filter((item) => item.source === '商店').map((item): Good => ({ id: item.id, name: item.name, price: item.price, stage: item.stage, category: item.part, item })),
  ...SUPPLIES.map((supply): Good => ({ id: supply.id, name: supply.name, price: supply.price, stage: supply.stage, category: '消耗品', supply })),
].sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage));

export type GoodState = { kind: 'owned' } | { kind: 'full' } | { kind: 'short'; missing: number } | { kind: 'ready' };

export function stateOf(good: Good, loadout: Loadout): GoodState {
  if (good.item && loadout.owns(good.id)) return { kind: 'owned' };
  if (good.supply && stockOf(good.supply, loadout) >= good.supply.max) return { kind: 'full' };
  return loadout.gold < good.price ? { kind: 'short', missing: good.price - loadout.gold } : { kind: 'ready' };
}

/** 買得起才扣款並放進背包；回傳有沒有買成 */
export function buy(good: Good, loadout: Loadout): boolean {
  if (stateOf(good, loadout).kind !== 'ready') return false;
  loadout.gold -= good.price;
  if (good.item) loadout.gain(good.id);
  else if (good.supply?.potion) loadout.potions[good.supply.potion] = (loadout.potions[good.supply.potion] ?? 0) + 1;
  else loadout.keys++;
  return true;
}

/** 換上這件之後，各項數值差多少；沒有差別的不列 */
export function compare(item: Item, worn: Item | undefined): [string, number][] {
  return ([['attack', '近戰攻擊'], ['ranged', '遠程攻擊'], ['defense', '防禦'], ['health', '生命'], ['mana', '魔力'], ['sight', '視野'], ['arrowRange', '箭飛的格數'], ['range', '射程']] as const)
    .map(([key, name]): [string, number] => [name, (item[key] ?? 0) - (worn?.[key] ?? 0)])
    .filter(([, change]) => change !== 0);
}
