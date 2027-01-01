/**
 * 測試模式：跳到任何一關試玩。進度另外記一份，正式存檔不讀也不寫。
 * 是否在測試模式記在這個分頁：重新整理後仍在，關掉分頁就結束。換模式時一律重新載入網頁，兩份進度不會混在一起。
 * 建置時設環境變數 VITE_TEST_MODE=off，畫面上就沒有測試模式，也進不去。
 */
import type { MapNode, WorldRoute } from '../map/route.ts';
import type { LevelData } from '../engine/world.ts';
import { roadLevel, stageOf } from '../map/thief-road.ts';
import { GUARD } from '../map/guard.ts';
import { HUNT, roundOf, settleHunt } from '../map/hunt.ts';
import { GIFTED, Quests, type QuestData } from '../map/quests.ts';
import { CHEST_GOLD, CLEAR_GOLD, Loadout, type Job, type Outfit, type SlotId } from './loadout.ts';
import { SUPPLIES } from './shop.ts';
import { newGear, settleChests, settleCoins, settleDrops, settleJobReward, settleReward, type HeroId, type SaveData } from './save.ts';

export const TEST_TOOLS = import.meta.env?.VITE_TEST_MODE !== 'off';
const FLAG = 'python-adventure-test-mode-1.3';
const read = (): string | null => { try { return sessionStorage.getItem(FLAG); } catch { return null; } };
export const testing = TEST_TOOLS && typeof sessionStorage !== 'undefined' && read() !== null;

/** 要跳去哪裡、誰上場 */
export interface Jump { to: string; job: Job; everyone: boolean; hero: HeroId }
/** 進入測試模式，重新載入後跳過去；對話或獎勵進行到一半也能跳 */
export function enterTest(jump: Jump): void {
  sessionStorage.setItem(FLAG, JSON.stringify(jump));
  location.reload();
}
/** 剛進來時要跳去的地方；只用一次 */
export function takeJump(): Jump | null {
  const text = read();
  if (!text) return null;
  sessionStorage.setItem(FLAG, '');
  return JSON.parse(text) as Jump;
}
export function leaveTest(): void {
  sessionStorage.removeItem(FLAG);
  location.reload();
}

export interface JumpWorld {
  route: WorldRoute;
  levels: LevelData[];
  companions: { job: Job; wear: Outfit; after?: string; met?: { place: string; event: string } }[];
  /** 這個職業不用再走的關卡 */
  isWalked(level: string, job: Job): boolean;
  /** 這個職業不能進去的關卡 */
  isBarred(level: string, job: Job): boolean;
  /** 不能進去、又需要說明的原因 */
  whyNot?(level: string, job: Job): string | null;
  /** 到村莊以後，出發前一定做完的事與得到的東西 */
  village: { events: string[]; gifts: string[]; bounty: number };
  quests: QuestData;
}
/** 同一個地方的不同情況；都是正常玩會遇到的 */
export type Scene = 'no-glasses' | 'packed-glasses' | 'door-shut' | 'door-open' | 'hunt-key' | 'hunt-won' | 'hunt-paid' | 'quests-paid';
/** 接在哪一個地方後面、叫什麼名字；不寫 level 就只到那個地方 */
const SCENES: { scene: Scene; from: string; name: string; level?: boolean }[] = [
  { scene: 'door-shut', from: 'village', name: '村莊，見過村長（村長家的門還關著）' },
  { scene: 'door-open', from: 'village', name: '村莊，村長家的門開了' },
  { scene: 'hunt-won', from: 'village', name: '村莊，9C 完成五次，找村長回報' },
  { scene: 'hunt-paid', from: 'village', name: '村莊，回報完成，找村長閒聊' },
  { scene: 'hunt-key', from: 'v1-09c-5', name: '9C 討伐 5/5，帶著鑰匙', level: true },
  { scene: 'no-glasses', from: 'v1-09a', name: '9A，還沒拿到眼鏡', level: true },
  { scene: 'packed-glasses', from: 'v1-09a', name: '9A，眼鏡在背包', level: true },
  { scene: 'quests-paid', from: 'castle', name: '城堡，請託都完成，找國王閒聊' },
];
/** to：節點代號、討伐關卡代號或 tavern；scene 不寫就是一般情況 */
export interface Place { id: string; name: string; node: MapNode; level?: LevelData; scene?: Scene }

/** 結局接在這一關後面 */
const TOP = 'tower-top';
export const ENDING = 'ending';
/** 演過結局的事件 */
export const ENDING_SEEN = 'ending-seen';

/** 可以跳去的地方，由地圖與關卡資料產生 */
export function placesOf({ route, levels, quests }: Pick<JumpWorld, 'route' | 'levels' | 'quests'>): Place[] {
  const places = route.nodes.flatMap((node): Place[] => {
    if (node.place === 'hunt') return levels.filter((l) => roundOf(l.id)).map((level) => ({ id: level.id, name: `9C 討伐 ${roundOf(level.id)}/${HUNT.rounds}`, node, level }));
    if (node.place === 'village') return [{ id: node.id, name: node.name, node }, { id: 'tavern', name: '酒館', node }, ...levels.filter((l) => l.npc).map((level) => ({ id: level.id, name: level.name, node, level }))];
    if (node.place === 'castle') return [{ id: node.id, name: node.name, node }, ...quests.quests.map(({ level: id, number }) => {
      const level = levels.find((l) => l.id === id)!;
      return { id, name: `${number} ${level.name.split('　')[1]}`, node, level };
    })];
    if (node.place === 'mage' || node.place === 'guard' || node.place === 'quest') return []; // 請託列在城堡後面
    if (node.place === 'cellar') return levels.filter((l) => stageOf(l.id)).sort((a, b) => stageOf(a.id) - stageOf(b.id)).map((level) => ({ id: level.id, name: level.name, node, level }));
    if (node.place) return [{ id: node.id, name: node.name, node }];
    const level = levels.find((l) => l.id === node.levelId);
    return level ? [{ id: node.id, name: `${node.unnumbered ? '' : `${node.order}${node.line ?? ''} `}${node.name}`, node, level }, ...(node.id === TOP ? [{ id: ENDING, name: '結局', node }] : [])] : [];
  });
  return places.flatMap((place) => [place, ...SCENES.filter(({ from }) => from === (place.level?.id ?? place.id)).map(({ scene, name, level }): Place => ({ id: scene, name, node: place.node, scene, ...(level && { level: place.level! }) }))]);
}

/** 這個人能不能在那裡上場 */
export const canPlay = ({ companions, isBarred }: JumpWorld, { node, level }: Place, job: Job): boolean =>
  (job === 'hero' || companions.some((c) => c.job === job)) && !isBarred(level?.id ?? node.levelId ?? '', job);

/** 正常玩到那裡會有的進度：前面的關卡都過了，金幣與寶箱全部拿到，用現在的獎勵規則結算 */
export function saveAt(world: JumpWorld, place: Place, { job, everyone, hero }: Omit<Jump, 'to'>): SaveData {
  const { route, levels, companions } = world;
  const village = route.node('village');
  const wanted = new Set<MapNode>();
  const addPath = (node: MapNode | undefined) => { for (let n = node; n; n = route.previous(n)) wanted.add(n); };
  addPath(place.id === ENDING ? place.node : route.previous(place.node));
  // 上場的人是在另一條路加入的
  const own = companions.find((c) => c.job === job);
  if (own?.after) addPath(route.ofLevel(own.after));
  // 全隊都在時，另一條路才加入的人（11C 的盜賊）也要先認識
  if (everyone || place.id === ENDING) for (const { after } of companions) {
    const at = after && route.ofLevel(after);
    if (at && at.row < place.node.row) addPath(at);
  }
  const passed = route.nodes.filter((n) => wanted.has(n)).flatMap((node) => { const level = levels.find((l) => l.id === node.levelId); return level ? [{ node, level }] : []; });

  const loadout = new Loadout();
  const [cleared, opened, picked, events, gifts] = [new Set<string>(), new Set<string>(), new Set<string>(), new Set<string>(), new Set<string>()];
  const castle = route.node('castle');
  /** 見過國王，也聽了三年前的事 */
  const visit = () => {
    for (const { met } of companions) if (met?.place === 'castle') events.add(met.event);
    for (const event of ['tower-story', GUARD.met, GUARD.passed]) events.add(event);
  };
  const arrive = () => {
    if (events.size) return;
    for (const event of world.village.events) events.add(event);
    for (const item of world.village.gifts) { loadout.gain(item); loadout.fillSlot(item); }
  };
  for (const { node, level } of passed) {
    if (node.row > village.row) arrive();
    if (level.questChest) { gifts.add(level.id); events.add(level.questChest.seen); }
    settleJobReward(level, cleared, loadout);
    settleReward(level, cleared, loadout, CLEAR_GOLD);
    for (const { id, hidden } of level.chests ?? []) if (!hidden) settleChests(level, [{ id, usedKey: loadout.keys > 0 }], loadout, opened, CHEST_GOLD);
    settleCoins(level, (level.coins ?? []).filter((c) => !c.hidden), loadout, picked); // 隱藏的要自己找
    settleDrops(level, loadout, picked);
  }
  // 選了路或討伐完以前，已經回村長家說過密語
  const chief = levels.find((l) => l.npc)!;
  const hunted = place.scene === 'hunt-won' || place.scene === 'hunt-paid';
  if (place.level !== chief && place.scene !== 'no-glasses' && (hunted || [...passed.map((p) => p.node), place.node].some((n) => n.line === 'A' || n.line === 'C'))) {
    arrive();
    events.add('village-left');
    settleReward(chief, cleared, loadout, CLEAR_GOLD);
  }
  if ((place.node !== village && place.node.row >= village.row) || place.id === 'tavern' || place.scene) arrive();
  if (place.node.row > castle.row) visit();
  if (place.id === ENDING) events.add(ENDING_SEEN);
  if (place.scene === 'door-open') events.add('village-left');
  const round = hunted ? HUNT.rounds + 1 : place.level ? roundOf(place.level.id) : 0;
  if (round) events.add(HUNT.taken);
  for (const level of levels) if (roundOf(level.id) && roundOf(level.id) < round) settleHunt(level, events, loadout);

  if (place.scene === 'hunt-paid') {
    events.add(HUNT.paid);
    loadout.gold += world.village.bounty;
  }
  if (place.scene === 'hunt-key') { // 在村莊商店買的
    loadout.keys++;
    loadout.gold -= SUPPLIES.find((s) => s.id === 'key')!.price;
  }
  const stage = place.level ? stageOf(place.level.id) : 0;

  const quests = new Quests(world.quests, events);
  const allPaid = place.scene === 'quests-paid';
  if (allPaid || (place.level && quests.has(place.level.id))) {
    visit();
    for (const { level } of world.quests.quests) {
      quests.hear(level);
      if (level === place.level?.id) break;
      quests.win(level);
    }
    quests.collect(loadout);
    if (allPaid) {
      events.add(GIFTED);
      loadout.gain(world.quests.gift);
      loadout.fillSlot(world.quests.gift);
    }
  }

  // 跳到認識的地方時，還沒見過面；請託都完成了就一定已經加入
  const after = ({ after, met }: JumpWorld['companions'][number]) => met?.place !== place.id && (after ? cleared.has(after) : place.node.row >= village.row);
  for (const { job: id, wear, met } of companions.filter((c) => c.job === job || (allPaid && c.met?.place === place.node.id) || [place.node, ...wanted].some((n) => [n.needs, n.appears].includes(`joined-${c.job}`)) || ((everyone || place.id === ENDING) && after(c)))) {
    arrive();
    loadout.join(id, wear);
    if (met) events.add(met.event);
  }
  const stages = Array.from({ length: Math.max(0, stage - 1) }, (_, i) => levels.find((l) => l.id === roadLevel(i + 1))!);
  for (const level of stages) {
    settleReward(level, cleared, loadout, CLEAR_GOLD);
    for (const { id, hidden } of level.chests ?? []) if (!hidden) settleChests(level, [{ id, usedKey: false }], loadout, opened, CHEST_GOLD);
    settleCoins(level, (level.coins ?? []).filter((c) => !c.hidden), loadout, picked); // 隱藏的要自己找
  }
  const mine = passed.map(({ level }) => level).filter((l) => !world.isWalked(l.id, job) && !world.isBarred(l.id, job)).concat(stages);
  if (job !== 'hero') {
    loadout.setJob(job);
    events.add(`reminded-${job}`);
    for (const level of mine) {
      settleJobReward(level, new Set(), loadout);
      settleReward(level, cleared, loadout, CLEAR_GOLD, new Set());
    }
    for (const { level } of passed) for (const item of level.gearChest?.items ?? []) loadout.putOn(item);
  }
  if (place.scene === 'packed-glasses') for (const [slot, item] of Object.entries(loadout.worn)) if (item && item === place.level!.wants?.item) loadout.takeOff(slot as SlotId);
  for (const { level } of passed) if (level.gearChest?.was) events.add(newGear(level.id));
  const { members, ...kit } = loadout.saved;
  const clearedOf = (id: string) => (id === 'hero' ? [...cleared] : id === job ? mine.map((l) => l.id) : []);
  return {
    hero, cleared: [...cleared], ...kit, members: Object.fromEntries(Object.entries(members).map(([id, { worn }]) => [id, { worn, codes: {}, cleared: clearedOf(id) }])),
    opened: [...opened], picked: [...picked], seen: [...cleared], events: [...events], gifts: [...gifts], perfect: [], talks: {},
  };
}

/** 測試工具裡的跳關控制，以及畫面下方的「測試模式」 */
export class TestPanel {
  constructor(world: JumpWorld, names: { id: Job; name: string }[], talkers: { id: string; name: string }[], actions: { timesOf(id: string): number; setTimes(ids: string[], times: number): void; jump(jump: Omit<Jump, 'hero'>): void; clear(): void; gold(): void; lightning(): void }) {
    const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
    const [to, job, all] = [$<HTMLSelectElement>('jump-to'), $<HTMLSelectElement>('jump-job'), $<HTMLInputElement>('jump-all')];
    const places = placesOf(world);
    to.append(...places.map(({ id, name }) => new Option(name, id)));
    const chosen = () => places.find((p) => p.id === to.value)!;
    const refresh = () => {
      const old = job.value;
      const able = names.filter(({ id }) => canPlay(world, chosen(), id));
      job.replaceChildren(...able.map(({ id, name }) => new Option(name, id)));
      for (const { id, name } of names) {
        if (able.some((a) => a.id === id)) continue;
        const why = world.whyNot?.(chosen().level?.id ?? '', id);
        if (!why) continue;
        const option = new Option(`${name}：${why}`, id);
        option.disabled = true;
        job.append(option);
      }
      job.value = able.some(({ id }) => id === old) ? old : able[0]!.id;
      all.disabled = able.length < 2;
    };
    to.onchange = refresh;
    refresh();
    $('jump').hidden = false;
    $('jump-go').onclick = () => actions.jump({ to: to.value, job: job.value as Job, everyone: all.checked && !all.disabled });
    $('test-bar').hidden = !testing;
    // 村民說過幾次：只在測試模式能看、能改
    $('talk-times').hidden = !testing;
    const [who, count] = [$<HTMLSelectElement>('talk-who'), $<HTMLInputElement>('talk-count')];
    who.append(...talkers.map(({ id, name }) => new Option(name, id)));
    const read = () => { count.value = String(actions.timesOf(who.value)); };
    who.onchange = read;
    who.onfocus = read;
    $('tools').addEventListener('toggle', read);
    $('talk-nineteen').onclick = () => {
      actions.setTimes(talkers.map(({ id }) => id), 19);
      read();
    };
    $('talk-set').onclick = () => {
      actions.setTimes([who.value], Math.min(999, Math.max(0, Math.floor(Number(count.value)) || 0)));
      read();
    };
    $('test-clear').onclick = () => actions.clear();
    $('test-gold').onclick = () => actions.gold();
    $('test-lightning').onclick = () => actions.lightning();
    $('test-leave').onclick = leaveTest;
    // 在關卡裡，而且沒有正在對話或看獎勵時，才能直接過關
    const level = $('level-screen');
    const update = () => { $<HTMLButtonElement>('test-clear').disabled = Boolean(level.hidden) || level.inert; };
    new MutationObserver(update).observe(level, { attributes: true, attributeFilter: ['hidden', 'inert'] });
    update();
  }
}

