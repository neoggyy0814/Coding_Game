import { mapProgress, welcome } from "./ui/welcome.ts";
import tavernInfo from '../map/tavern.json';
import castleInfo from '../map/castle.json';
import towerInfo from '../map/tower.json';
import villagerInfo from '../data/villagers.json';
import questInfo from '../map/quests.json';
import villageInfo from '../map/village.json';
import enemyLooks from '../../assets/characters/enemies.json';
import equipmentInfo from '../../assets/equipment/equipment.json';
import { priced, type LevelFile } from './engine/money.ts';
import backgroundInfo from '../../assets/levels/backgrounds.json';
import propsInfo from '../../assets/props/props.json';
import { FOUND_WORDS, soundCues } from './audio/cues.ts';
import { AudioPlayer, type Spoken } from './audio/player.ts';
import worldMap from '../map/world-map.json';
import { GUARD } from './map/guard.ts';
import { runChecks, type CheckResult } from './checks.ts';
import { setAvailable, setLesson } from './editor/completion.ts';
import { CodeEditor } from './editor/editor.ts';
import { chase, isTooLong, rollBehind, roughLines } from './engine/chase.ts';
import { defeatTip, lostTips } from './engine/fail-tips.ts';
import { SKILLS, type SkillId } from './engine/skills.ts';
import { stepEnds } from './engine/steps.ts';
import { TICKS_PER_SECOND, World, displayName, type Cell, type EndingAct, type LevelData, type Line, type QuestAct, type SceneStep, type SpringAct } from './engine/world.ts';
import { WorldRoute, type MapNode, type MapNodeData } from './map/route.ts';
import { GIFTED, Quests, type QuestData, type QuestState } from './map/quests.ts';
import { THIEF_ROAD, nextStage, roadLevel, stageOf } from './map/thief-road.ts';
import { stopsOf } from './engine/platforms.ts';
import { PLATFORM_COLORS } from './render/thief-art.ts';
import { HUNT, nextRound, roundOf, roundsDone, roundEvent } from './map/hunt.ts';
import { stockOnShelves, laterOnShelves, type VillageData } from './map/village.ts';
import { chatWith, settle, type VillagerData } from './map/villagers.ts';
import { BattleShow } from './render/battle.ts';
import { kindsIn, loadProps, type PropsInfo } from './render/props.ts';
import { figureOf, loadHero, type Figure } from './render/hero.ts';
import { Sprite, loadEquipment, loadImage, type CharacterInfo, type Equipment, type EquipmentInfo, type Slot } from './render/sprite.ts';
import { lookOf, Stage, Timeline, type Look } from './render/stage.ts';
import type { RunResult } from './runtime/protocol.ts';
import { PythonRunner, RunStoppedError } from './runtime/runner.ts';
import { EquipScreen, portrait } from './ui/equip-screen.ts';
import { MapScreen } from './ui/map-screen.ts';
import { ITEMS, JOBS, KEEPSAKES, Loadout, jobImage, type Job } from './ui/loadout.ts';
import { Cutscene } from './ui/cutscene.ts';
import { fairyImage, loadFairy } from './render/fairy.ts';
import fairies from '../data/fairies.json' with { type: 'json' };
import { Rescue } from './ui/rescue.ts';
import { SpringGift } from './ui/spring-gift.ts';
import { Dialogue, type Speaker } from './ui/dialogue.ts';
import { TalkLog } from './ui/talk-log.ts';
import { presentGift } from './ui/gift.ts';
import { FoeCard } from './ui/foe-card.ts';
import { QuestBoard } from './ui/quest-board.ts';
import { MapHand } from './ui/map-hand.ts';
import { RewardScreen, type RewardAction, type RewardResult } from './ui/reward-screen.ts';
import { invite, joinNote, joinText, swap, type PartyEvents, type Person } from './ui/party.ts';
import { SwapCard } from './ui/swap-bar.ts';
import { TavernScreen } from './ui/tavern-screen.ts';
import { VillageScreen, type VillageEvents } from './ui/village-screen.ts';
import { ChooseScreen } from './ui/choose-screen.ts';
import { SavePanel } from './ui/save-panel.ts';
import { settleGains } from './ui/gains.ts';
import { MAX_CODE_LENGTH, chestKey, coinKey, earnedItems, loadSave, newGear, parseSave, serialize, dropKey, settlePotions, storeSave, useTestSave, type HeroId, type Member, type SaveData } from './ui/save.ts';
import lightningInfo from '../map/lightning.json' with { type: 'json' };
import { visitorOf, cookCalls, GOLEM_LEVEL, LIGHTNING, openShell, praiseDue, TOLD, visitLines, Visitor, type LightningData } from './ui/lightning.ts';
import ending from '../map/ending.json' with { type: 'json' };
import { EndingScreen, type EndingData } from './ui/ending-screen.ts';
import { ENDING, ENDING_SEEN, TestPanel, enterTest, placesOf, saveAt, takeJump, testing, TEST_TOOLS, type Jump, type JumpWorld } from './ui/test-mode.ts';
import { ShopScreen } from './ui/shop-screen.ts';
import { SUPPLIES } from './ui/shop.ts';
import { SidePanel } from './ui/side-panel.ts';
import { ProgramsPanel } from './ui/programs-panel.ts';
import { SoundPanel } from './ui/sound-panel.ts';
import { SpeedButton } from './ui/speed.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const route = new WorldRoute(worldMap.nodes as MapNodeData[]);
/** 所有關卡檔。地圖上的關卡排在前面，依編號稱為第幾關；測試場在後，用自己的名稱 */
/** 依視窗等比縮放，下方留一列給測試工具 */
function fit(): void {
  const scale = Math.min(document.documentElement.clientWidth / 1440, (window.innerHeight - (TEST_TOOLS ? 36 : 0)) / 720);
  document.documentElement.style.setProperty('--scale', String(Math.max(0.5, scale)));
}
window.addEventListener('resize', fit);
fit();

const levels = Object.values(import.meta.glob<LevelFile>('../levels/*.json', { eager: true, import: 'default' })).map(priced)
  .map((data) => ({ data, node: route.ofLevel(data.id) }))
  .sort((a, b) => ((a.node?.order ?? Infinity) === (b.node?.order ?? Infinity) ? a.data.id.localeCompare(b.data.id) : (a.node?.order ?? Infinity) - (b.node?.order ?? Infinity)))
  .map(({ data, node }) => (node && !node.place && !node.beside ? { ...data, name: route.titleOf(node) } : data));
const testLevel = levels.find((l) => l.id === 'test-01')!;
let level = levels[0]!;
const buttons = {
  run: $<HTMLButtonElement>('run'), stop: $<HTMLButtonElement>('stop'), speed: $<HTMLButtonElement>('speed'),
  reset: $<HTMLButtonElement>('reset'), check: $<HTMLButtonElement>('check'), save: $<HTMLButtonElement>('save'),
};
const seek = $<HTMLInputElement>('seek');

const OUTCOMES: Record<RunResult['outcome'], string> = {
  running: '程式執行完畢，還沒有完成目標。', won: '完成目標！', lost: '倒下了。', timeUp: '時間到，停下來了。如果用了重複的寫法，檢查它會不會停。', caught: '太慢了，被追上了！', fell: '掉下去了。',
};

function showMessage(text: string, good = false): void {
  $('message').textContent = text;
  $('message').classList.toggle('good', good);
  $('to-map').hidden = true;
}

const editor = new CodeEditor($('editor'), level.starterCode, () => { showLines(); autosave(); });
/** 限制行數的關卡，在編輯區顯示寫了幾行；Python 準備好以前先顯示大約的行數 */
async function showLines(): Promise<void> {
  const { maxLines } = level;
  $('line-count').hidden = maxLines === undefined;
  if (maxLines === undefined) return;
  const { code } = editor;
  if (!pythonReady) return drawLines(roughLines(code), maxLines); // 就緒後再算一次
  const lines = await runner.count(code) ?? roughLines(code);
  if (code === editor.code && maxLines === level.maxLines) drawLines(lines, maxLines); // 等待時又改了程式或換了關卡，就不顯示
}
function drawLines(lines: number, maxLines: number): void {
  $('line-count').textContent = `程式行數 ${lines}/${maxLines}`;
  $('line-count').classList.toggle('over', lines > maxLines);
}
// 檔名在 assets/ 內不重複，直接以檔名對應網址
const imageUrls = Object.fromEntries(
  Object.entries(import.meta.glob<string>('../../assets/**/*.{png,webp}', { eager: true, query: '?url', import: 'default' }))
    .map(([path, url]) => [path.split('/').pop()!, url]),
);
if (testing) useTestSave();
const saved = loadSave(levels) ?? undefined;
/** 選的勇者決定圖片和劇情語音；null 為還沒選 */
let heroId = saved?.hero || null;
/** 現在上場的人，畫在關卡與世界地圖上 */
const activeHero = loadHero(heroId && figureOf(saved!.job, heroId), imageUrls);
const characters = import.meta.glob<CharacterInfo>('../../assets/characters/*/*.json', { eager: true, import: 'default' });
function enemyInfo(look: Look): CharacterInfo {
  const name = enemyLooks.looks[look];
  const info = characters[`../../assets/characters/${name}/${name}.json`];
  if (!info) throw new Error(`找不到角色說明檔「${name}」`);
  return info;
}
/** 敵人的圖，進到有這種敵人的關卡才載入 */
const enemySprites = {} as Record<Look, Sprite>;
const loadingEnemies = new Map<Look, Promise<void>>();
async function loadEnemies(next: LevelData): Promise<void> {
  const looks = new Set(next.enemies.map((e) => lookOf(next, e.id)));
  if (next.chaser === 'boulder') stage.boulder ??= await loadImage('rolling_boulder.webp', imageUrls);
  else if (next.maxLines && next.chaser !== false) looks.add('goblin'); // 追兵
  await Promise.all([...looks].map((look) => {
    const held = Object.entries((enemyLooks.held as Partial<Record<Look, Partial<Record<Slot, string>>>>)[look] ?? {});
    let loading = loadingEnemies.get(look);
    if (!loading) {
      loading = Promise.all([Sprite.load(enemyInfo(look), imageUrls), needHeld(held.map(([, id]) => id))]).then(([loaded]) => {
        enemySprites[look] = loaded;
        stage.foeHeld[look] = Object.fromEntries(held.map(([slot, id]) => [slot, equipment.get(id)]));
      });
      loading.catch(() => loadingEnemies.delete(look)); // 下次進關卡時再試
      loadingEnemies.set(look, loading);
    }
    return loading;
  }));
}
const mapFiles = Object.entries(import.meta.glob<string>('../../assets/worldmap/*', { eager: true, query: '?url', import: 'default' }));
const loadedMapFile = mapProgress(mapFiles.length);
const [initialHero, mapEntries] = await Promise.all([activeHero, Promise.all(mapFiles.map(async ([path, url]) => {
  const name = path.split('/').pop()!;
  const image = await loadImage(name, { [name]: url });
  loadedMapFile();
  return [name.split('.')[0]!, image] as const;
}))]);
let sprite = initialHero;
const mapImages = Object.fromEntries(mapEntries);
// 地圖按鈕一出現就要能按，因此在建立地圖之前載入
/** 可以走來走去的地方 */
type Town = 'village' | 'castle';
const villagers = villagerInfo as unknown as VillagerData;
const towns = Object.fromEntries(Object.entries({ village: villageInfo, castle: castleInfo }).map(([id, town]) => [id, settle(town as unknown as VillageData, id, villagers.people)])) as Record<Town, VillageData>;
const isTown = (place: string | undefined): place is Town => place !== undefined && place in towns;
const picturesOf = ({ background, places, overlays = [] }: VillageData) => [background, ...places.flatMap((place) => place.image ?? []), ...overlays.map((thing) => thing.image)];
const stage = new Stage($<HTMLCanvasElement>('stage'), sprite, enemySprites);
[stage.coin, stage.coinPile, stage.coinPouch, stage.arrow] = await Promise.all(['reward_coin.webp', 'reward_coin_pile.webp', 'reward_coin_pouch.webp', 'held_arrow.webp'].map((name) => (imageUrls[name] ? loadImage(name, imageUrls) : null))) as [ImageBitmap, ImageBitmap, ImageBitmap, ImageBitmap | null];
stage.hedge = mapImages.bush ?? null;
const runner = new PythonRunner();
let pythonReady = false;
const audio = new AudioPlayer(() => heroId);
const talkLog = new TalkLog($('talk-log'), { has: (who, text) => audio.resolve([who, text]) !== undefined, play: (line) => audio.tell(line), muted: () => audio.settings.muted });
const soundPanel = new SoundPanel(audio);
let adventureStarted = false;

const loadout = new Loadout();
/** 在村莊屋子裡、地圖上沒有的關卡 */
const isIndoors = (id: string) => levels.some((l) => l.id === id && l.npc);
/** 在世界地圖上的正式關卡、村長家、討伐關卡與國王的請託；其餘是測試場，使用試用配置，不記進度也沒有獎勵 */
const isFormal = (id: string) => route.ofLevel(id) !== undefined || roundOf(id) > 0 || quests.has(id) || isIndoors(id) || stageOf(id) > 0;
const cleared = new Set<string>();
/** 每個職業各自過了哪些關 */
const clearedBy = new Map<Job, Set<string>>();
/** 村莊以前的關卡只有勇者走過，視為全隊都完成了 */
const isHeroOnly = (id: string) => (route.ofLevel(id)?.row ?? Infinity) < route.node('village').row;
/** 可以加入的同伴 */
const companions = ([...tavernInfo.people, ...castleInfo.people, ...towerInfo.people] as unknown as Person[]).map((person): Person => {
  const joins = levels.find((l) => l.id === person.after)?.joins;
  return joins ? { ...person, yes: joins.yes, no: joins.no, accepted: joins.accepted, declined: joins.declined } : person;
});
/** 加入以前隊伍已經走過、這個職業不用再走的關卡：村莊以前的，以及加入那一關和同一條路上更前面的 */
function isWalked(id: string, job: Job): boolean {
  if (job === 'hero') return false;
  if (isHeroOnly(id)) return true;
  const [node, last] = [route.ofLevel(id), route.ofLevel(companions.find((p) => p.job === job)?.after ?? '')];
  if(!node || !last) return false;
  const parent=last.beside ? route.node(last.beside) : last;
  return node===last || (node.line===parent.line && node.row<=parent.row);
}
/** 遇到魔法師的關卡 */
const MAGE_LEVEL = companions.find((p) => p.job === 'mage')!.after!;
/** 村莊以前的關卡要不要讓夥伴重玩、各領過關獎勵；還沒決定（2026-12-25），先關著 */
const OPEN_EARLY = false;
/** 這個職業不能進去的關卡 */
const isBarred = (id: string, job: Job) => isLocked(id, job) || (!OPEN_EARLY && job !== 'hero' && isHeroOnly(id)) || isOwnFight(id, job);
/** 這一關的對手就是這個職業自己：打完才加入的那一關 */
const isOwnFight = (id: string, job: Job) => levels.some((l) => l.id === id && l.joins?.job === job && l.enemies.some((e) => e.look === job));
/** 只有某個職業能上場的關卡 */
const isLocked = (id: string, job: Job) => levels.some((l) => l.id === id && l.only !== undefined && l.only !== job);
const lockedText = () => (loadout.joined.includes('thief') ? THIEF_ROAD.others + whereToSwap() : THIEF_ROAD.missing);
const ownFightText = (job: Job) => `這關的對手就是${JOBS.find((j) => j.id === job)!.name}自己，換別人上場吧！`;
/** 只有村莊、酒館和城堡能換人；城堡還沒開放時先不提 */
const whereToSwap = () => `想換人，請到${cleared.has(route.node('castle').opensAfter!) ? '村莊、酒館或城堡' : '村莊或酒館'}。`;
/** 這個職業自己過了這一關 */
const hasPlayed = (id: string) => clearedBy.get(loadout.member)?.has(id) === true;
/** 現在上場的職業過了哪些關；加入以前隊伍走過的也算，才能往下走 */
const clearedHere = () => new Set([...cleared].filter((id) => isHeroOnly(id) || isWalked(id, loadout.member) || clearedBy.get(loadout.member)?.has(id)));
/** 以前過關時打開過的寶箱 */
const openedChests = new Set<string>();
/** 以前過關時撿過的金幣 */
const pickedCoins = new Set<string>();
/** 播過開場對話的關卡 */
const introduced = new Set<string>();
/** 拿過開場道具的關卡 */
const gifts = new Set<string>();
/** 這次開啟網頁後，每一關倒下幾次 */
const losses = new Map<string, number>();
/** 村莊裡完成的事件 */
const events = new Set<string>();
/** 領過滿血獎勵的關卡 */
const perfect = new Set<string>();
/** 和村民、城堡的人各說過幾次話 */
const talks = new Map<string, number>();
const quests = new Quests(questInfo as unknown as QuestData, events);
let result: RunResult | null = null;
/** 這次播放用的關卡：加上以前的執行留下的紀錄 */
let played: LevelData = level;
let previewKnownTraps = false;
let timeline = new Timeline(new World(level, loadout.gear).frames);
let show = new BattleShow(timeline);
let cues = soundCues(timeline);
/** 下一個還沒播的音效 */
let nextCue = 0;
let position = 0; // 播放位置，單位為遊戲刻
let playing = false;
/** Python 正在執行程式或檢測 */
let busy = false;
/** 逐格第一次要等 Python 算出紀錄。短時間內的連按也算步數，久候仍可停止。 */
let initialSteps = 0;
let stepTimer: number | undefined;
/** 播到這裡就停；逐格時為這個動作結束的時間 */
let playUntil = 0;
/** 逐格時每個動作結束的時間 */
let steps: number[] = [];
/** 逐格停在兩個動作之間，下一次按「逐格」接著播；值為這次執行的程式 */
let steppingCode: string | null = null;
/** 剛執行完、還沒播到最後；重播不再跳出過關畫面 */
let fresh = false;
/** 警報在第幾刻響起、演過沒有；沒有警報為 null */
let alarmAt: number | null = null;
let alarmShown = true;
/** 正在播警報演出，遊戲時間暫停 */
let alarming = false;
/** 進到警報已經響的關卡後，小聲響幾秒 */
const ALARM_GREETING_MS = 8000;
let alarmUntil = 0;
let previousTime = 0;

/** 畫面更新率由瀏覽器決定；遊戲進度只依經過時間換算，不受更新率影響 */
const ZOOM_OUT_MS = 450;
/** 交手的鏡頭拉近幾成；停下來時漸漸變成 0 */
let closeUp = 0;
let wasRunning = false;
/** 玩家自己縮放、拖曳的視角 */
const hand = new MapHand($('stage').parentElement!, $<HTMLCanvasElement>('stage'), () => !scene && $('stage-loading').hidden === true);
let handView: ReturnType<MapHand['update']> = null;
function advancePlayback(target: number): void {
  if (!playing || alarming || !$('stage-loading').hidden) return;
  position = Math.min(playUntil, target);
  if (!alarmShown && alarmAt !== null && position >= alarmAt) {
    position = alarmAt;
    void playAlarm();
  }
  playCues();
  if (alarming) { /* 演完再繼續 */ }
  else if (position >= timeline.lastTick) void finishPlayback();
  else if (position >= playUntil) setPlaying(false);
  seek.value = String(position);
}

function render(now: number): void {
  if (playing) advancePlayback(speed.isStep ? playUntil : position + ((now - previousTime) / 1000) * TICKS_PER_SECOND * speed.rate);
  // 停下來時退回全地圖，才好看著地圖寫程式；逐格走到一半時維持原本的遠近
  const running = playing || (steppingCode !== null && position < timeline.lastTick);
  if (wasRunning && !running) hand.release();
  wasRunning = running;
  handView = hand.update(now - previousTime);
  const close = running && !hand.touched ? 1 : 0;
  closeUp = matchMedia('(prefers-reduced-motion: reduce)').matches ? close : closeUp + Math.sign(close - closeUp) * Math.min(Math.abs(close - closeUp), (now - previousTime) / ZOOM_OUT_MS);
  previousTime = now;
  if (!$('level-screen').hidden) drawLevel(now);
  const ringing = !$('level-screen').hidden && !alarming && (level.alarmed ? playing || now < alarmUntil : playing && alarmAt !== null && position >= alarmAt);
  audio.ambient(ringing ? 'alarm_loop' : null);
  if (!$('map-screen').hidden) map.render(now);
  reward.update(now);
  shopScreen.update(now);
  if (!$('village-screen').hidden) townScreens.village.render(now);
  if (!$('castle-screen').hidden) townScreens.castle.render(now);
  requestAnimationFrame(render);
}

/** 有人拿走存錢筒：時間停住，警告和對話說完再繼續 */
const ALARM_LINES: SceneStep[] = [
  ['*', '警告！有人拿走存錢筒！'],
  ['mage', '啊，我忘了關警報。'], ['thief', '你還有什麼忘了說？'], ['mage', '……守衛也會醒來。'],
];
const WARNING_MS = 1500;
async function playAlarm(): Promise<void> {
  alarmShown = true;
  alarming = true;
  const during = result;
  const box = $('dialogue');
  let shake = 0;
  $('level-screen').inert = $('dev-tools').inert = true;
  await dialogue.play(ALARM_LINES, speakerOf, { onLine: (at) => {
    clearTimeout(shake);
    box.classList.toggle('warning', at === 0);
    box.classList.toggle('shaking', at === 0);
    if (at > 0) return;
    audio.play('alarm');
    shake = window.setTimeout(() => box.classList.remove('shaking'), WARNING_MS);
  } });
  clearTimeout(shake);
  box.classList.remove('warning', 'shaking');
  $('level-screen').inert = $('dev-tools').inert = false;
  alarming = false;
  if (result === during && !$('level-screen').hidden) (speed.isStep ? buttons.run : buttons.stop).focus();
}

/** 找到過的隱藏寶箱：從此指令清單列出開寶箱的寫法 */
const foundEvent = (id: string) => `found-${id}`;
function knowChest(): void {
  if (events.has(foundEvent(level.id))) return;
  events.add(foundEvent(level.id));
  panel.refreshCommands();
  setAvailable((needs) => panel.isShown(needs), loadout.gear.skills, panel.bottles);
  autosave();
}
/** 盜賊在隊伍裡，而且這一關的隱藏寶箱還沒拿過，進來時就會說 */
const SNIFF: Line = ['thief', '我嗅到了隱藏寶箱的味道。'];
const smells = ({ id, chests }: LevelData): boolean => isFormal(id) && loadout.joined.includes('thief') && Boolean(chests?.some((c) => c.hidden && !openedChests.has(chestKey(id, c.id))));

/** 只在正常播放時出聲；離開分頁再回來時，中間錯過的音效不補播 */
const LATE_TICKS = 4;
function playCues(): void {
  for (; nextCue < cues.length && cues[nextCue]!.tick <= position; nextCue++) {
    const cue = cues[nextCue]!;
    if (cue.found?.kind === 'chest') knowChest();
    if (position - cue.tick <= LATE_TICKS * speed.rate) {
      if (cue.found) stage.cheer = { ...cue.found, start: previousTime / 1000 };
      if (cue.words) audio.tell(cue.words);
      else audio.play(cue.sound);
    }
  }
}

/** 正在播放的開場演出 */
let scene: Cutscene | null = null;
/** 這一關的任務寶箱；看過劇情的勇者進來時沒有 */
let rescue: Rescue | null = null;
/** 正在演打贏後開寶箱的劇情 */
let rescueOn = false;
/** 正在演小妖精從泉水送裝備 */
let springGift: SpringGift | null = null;
// 僅記住此關播放時已觀察的對象，不把尚未播放的模擬結果寫進提示。
const observed = new Set<string>();
function drawLevel(now: number): void {
  const entities = timeline.at(position);
  for (const foe of entities) {
    if (!foe.inspected || observed.has(foe.id) || !level.enemies.some(e=>e.id===foe.id && e.alias)) continue;
    observed.add(foe.id);
    setLesson(level.hidden,level.enemies.flatMap(e=>e.alias && observed.has(e.id) ? [{id:e.alias,name:e.name}] : []));
  }
  if (scene) {
    const ending = rescueOn ? rescue! : springGift;
    const ground = timeline.groundAt(ending ? timeline.lastTick : 0);
    const actors = scene.at(now);
    stage.draw(played, ending ? ending.dress(actors) : actors, now / 1000, undefined, ending ? ending.ground(ground, now / 1000) : ground);
  }
  else {
    const ground = timeline.groundAt(position);
    // 按「再試一次」立即顯示陷阱，拖曳舊紀錄仍依當時視野回放。
    if (previewKnownTraps) for (const cell of stepped.get(level.id) ?? []) {
      if (!ground.revealed.some(([x,y]) => x === cell[0] && y === cell[1])) ground.revealed.push(cell);
    }
    const unlock = played.guardedChest && timeline.events.find(e=>e.kind==='unlock');
    const focus = unlock ? Math.min(1,Math.max(0,(unlock.tick-position)/10)) : 1;
    stage.draw(played, entities, now / 1000, show.at(position, closeUp*focus), ground, (auto) => hand.blend(auto, handView));
  }
  const locked = playing || busy;
  panel.update(entities, locked);
  updateChestTips();
  foeCard.update(stage.foes, entities, locked, now);
  const { health, maxHealth, mana = 0, maxMana = 0 } = entities.find((e) => e.id === 'hero')!;
  $('health-fill').style.width = `${(health / maxHealth) * 100}%`;
  $('health-value').textContent = String(health);
  $('mana-fill').style.width = `${maxMana ? (mana / maxMana) * 100 : 0}%`;
  $('mana-value').textContent = String(mana);
  seek.value = String(position);
  $('clock').textContent = `${(Math.min(position, result?.totalTicks ?? 0) / TICKS_PER_SECOND).toFixed(1)} 秒`;
  if (result) {
    let line = 0;
    // 逐格停下時標示剛做完的那一行，不是下一行
    const stopped = !playing && steppingCode !== null;
    for (const [tick, n] of result.trace) { if (tick > position || (stopped && tick === position)) break; line = n; }
    editor.highlight(playing || (position > 0 && position < timeline.lastTick) ? line : 0);
    const text = result.prints.filter((p) => p.tick <= position).map((p) => p.text).join('\n');
    if ($('output').textContent !== text) {
      $('output').textContent = text;
      $('output').scrollTop = $('output').scrollHeight; // 輸出較多時，顯示最新的一行
    }
  }
}

// ── 世界地圖、裝備畫面與關卡畫面 ──

/** 每個職業各寫各的程式；測試場的不分職業，記在勇者那一份 */
const codesBy = new Map<Job, Map<string, string>>();
function codesFor(id: string): Map<string, string> {
  const job = isFormal(id) ? loadout.member : 'hero';
  if (!codesBy.has(job)) codesBy.set(job, new Map());
  return codesBy.get(job)!;
}
/** 第幾關與關名，例如「第一關　草原起點」 */
function fullTitle({ id, name }: LevelData): string {
  const node = route.ofLevel(id);
  return !node || node.place || node.unnumbered ? name : `${route.titleOf(node)}　${node.name}`;
}
/** 每個職業在每一關最後一次過關的程式 */
const passedBy = new Map<Job, Map<string, string>>();
/** 正在播放的是哪一份程式；播放時可能又改了編輯器裡的 */
let ranCode = '';
const programs = new ProgramsPanel(
  () => levels.flatMap((l) => JOBS.flatMap(({ id, name }) => { const code = passedBy.get(id)?.get(l.id); return code === undefined ? [] : [{ level: l.id, job: id, title: fullTitle(l), jobName: name, code }]; })),
  () => loadout.member,
);
/** 有些關卡依上場的職業換起始程式 */
const starterOf = ({ byJob, starterCode }: LevelData, job: Job) => byJob?.[job]?.starterCode ?? starterCode;
/** 還是起始程式，沒有改過 */
const isStarter = (data: LevelData, job: Job, code: string) => code === starterOf(data, job) || code === data.wants?.without?.starterCode;
function codeOf(data: LevelData): string {
  const job = isFormal(data.id) ? loadout.member : 'hero';
  const code = codesFor(data.id).get(data.id);
  return code === undefined || isStarter(data, job, code) ? starterOf(tailored(data), job) : code;
}
/** 沒有準備好該有的招式就進來：換成另一種開場與起始程式 */
const tailored = (data: LevelData): LevelData => (data.wants?.skill && data.wants.without && !loadout.gear.skills.includes(data.wants.skill) ? { ...data, ...data.wants.without } : isUnseen(data) ? { ...data, intro: data.questChest!.intro }
  : data.unready && !Object.values(loadout.worn).includes(data.unready.item) ? { ...data, intro: [data.unready.line, ...data.intro!.slice(1)] } : data);
/** 上場的人還沒看過任務寶箱的劇情 */
const isUnseen = ({ questChest: chest }: LevelData) => chest !== undefined && loadout.member === chest.job && !events.has(chest.seen);
/** 任務寶箱：還沒看過劇情的人一進來就看得到，這一關先不能用要學的招式 */
async function placeQuestChest(next: LevelData): Promise<void> {
  stage.extra = rescue = null;
  if (next.spring && !clearedHere().has(next.id)) void loadFairy(imageUrls, 'spring').catch(() => {}); // 過關時才不用等
  loadout.withheld = isUnseen(next) ? next.questChest!.learn : null;
  if (!isUnseen(next)) return;
  const art = await loadFairy(imageUrls, 'fairy');
  if (level === next && isUnseen(next)) stage.extra = rescue = new Rescue(art, next.questChest!, 'skill', heldSword);
}
const heldSword = () => { const { sword } = stage.equipped; return sword && !sword.upright ? sword.id : undefined; };
/** 打贏後任務寶箱裡的東西，各給一次；要在存檔前結算 */
/** 走到任務寶箱旁打開，演完為止 */
async function openQuestChest(kind: 'skill' | 'gold'): Promise<void> {
  const chest = level.questChest!;
  const entered = level;
  if (kind === 'gold') await needProps(['chest']);
  const art = kind === 'skill' ? await loadFairy(imageUrls, 'fairy') : null;
  if (level !== entered || $('level-screen').hidden) return;
  stage.extra = rescue = new Rescue(art, chest, kind, heldSword);
  rescue.begin();
  rescueOn = true;
  await talk(kind === 'skill' ? chest.outro : chest.goldOutro);
  rescue.end();
}
/** 揮武器的第一格是高高舉起的職業；盜賊的匕首拿在腰間，和其他人一樣用雙手舉起來 */
const RAISES: Job[] = ['hero', 'warrior'];
/** 第一次用自己過 12B：小妖精從泉水裡把裝備送到手上，再說結尾的話。圖載不到時只說話 */
async function takeSpringGift(item: string, outro: SceneStep[]): Promise<void> {
  const entered = level;
  const { icon, held } = ITEMS[item]!;
  const ready = await Promise.all([loadFairy(imageUrls, 'spring'), loadImage(icon, imageUrls), needHeld([held])]).catch(() => null);
  if (level !== entered || $('level-screen').hidden) return;
  if (!ready) return talk(outro);
  const weapon = equipment.get(held ?? '');
  const raised = RAISES.includes(loadout.job) && weapon?.slot === 'sword' && !weapon.upright;
  const gift = new SpringGift(ready[0], level.spring!, ready[1], raised, () => {
    if (raised) stage.equipped = { ...stage.equipped, sword: weapon };
  });
  if (!raised) stage.gearItems = [ready[1]];
  stage.extra = springGift = gift;
  // 演到一半點一下，直接到接住的樣子
  const hurry = (e: Event) => { if (!(e instanceof KeyboardEvent) || ((e.key === 'Enter' || e.key === ' ') && !e.repeat)) gift.hurry(); };
  const box = $('dialogue');
  box.addEventListener('click', hurry);
  box.addEventListener('keydown', hurry);
  await talk([{ act: 'spring' }, ...outro, { act: 'away' }]);
  box.removeEventListener('click', hurry);
  box.removeEventListener('keydown', hurry);
  gift.end();
  stage.gearItems = [];
  dress(); // 手上換回真正裝備的
}
/** 學會招式的卡片 */
async function showLearned(skill: SkillId): Promise<void> {
  const { name, text, usage } = SKILLS[skill];
  const talking = $('dialogue');
  talking.hidden = true;
  audio.play('equip', 0.9);
  await presentGift($('level-gift'), { title: `習得：${name}`, icon: imageUrls[jobImage(skill)]!, text, code: `hero.castSkill(${usage})`, note: '按「技能」可以再看一次說明。' });
  if (dialogue.isOpen) talking.hidden = false;
}
const keepCode = () => codesFor(level.id).set(level.id, editor.code);
const backgrounds = new Map<string, Promise<ImageBitmap | null>>();
/** 用到哪一關才載入哪一關的背景；載入失敗時由程式畫地形 */
function backgroundOf({ background }: LevelData): Promise<ImageBitmap | null> {
  if (!background) return Promise.resolve(null);
  const official = (backgroundInfo.official as Record<string, string>)[background];
  const name = official && imageUrls[official] ? official : background;
  let image = backgrounds.get(name);
  if (!image) {
    image = loadImage(name, imageUrls).catch(() => { backgrounds.delete(name); return null; });
    backgrounds.set(name, image);
  }
  return image;
}
/** 這一關會畫到的地圖物件；載入過的留著 */
const loadingProps = new Map<keyof PropsInfo, Promise<void>>();
async function needProps(kinds: (keyof PropsInfo)[]): Promise<void> {
  await Promise.all(kinds.map((kind) => {
    let loading = loadingProps.get(kind);
    if (!loading) {
      loading = loadProps(propsInfo, [kind], imageUrls, (name) => loadImage(name, imageUrls)).then((props) => { stage.props = { ...stage.props, ...props }; });
      loading.catch(() => loadingProps.delete(kind));
      loadingProps.set(kind, loading);
    }
    return loading;
  }));
}
const propsOf = (data: LevelData) => needProps(kindsIn(data, !data.background || data.marks === true));
/** 接下來可能要去的地方，先在背後載入；失敗了進去時會再試 */
function prefetch(node: MapNode | undefined): void {
  if (isTown(node?.place)) return void loadTown(node.place).catch(() => {});
  const next = levels.find((l) => l.id === (node?.place === 'hunt' ? nextRound(events) : node?.place === 'cellar' ? roadLevel(nextStage(cleared) ?? 1) : node?.levelId));
  if (next) prefetchLevel(next);
}
function prefetchLevel(next: LevelData): void {
  void Promise.all([backgroundOf(next), loadEnemies(next), propsOf(next)]).catch(() => {});
}
/** 換成目前關卡的背景與敵人；載入完成前不畫地圖 */
async function showScenery(): Promise<void> {
  const shown = level;
  stage.waiting = true;
  $('stage-loading').hidden = false;
  let image: ImageBitmap | null;
  try {
    [image] = await Promise.all([backgroundOf(shown), loadEnemies(shown), propsOf(shown), loadExtras(shown), dressing, showFigure()]);
    if (!image) await needProps(['wall']);
  } catch (e) {
    if (level === shown) $('stage-loading').hidden = true;
    if (level === shown) showMessage(`圖片沒有載入成功，請回到地圖再進來一次。（${(e as Error).message}）`);
    return;
  }
  if (level !== shown) return;
  stage.background = image;
  stage.waiting = false;
  $('stage-loading').hidden = true;
  reward.prepare();
  // 玩的時候先載入下一個地方
  if (isFormal(shown.id) && !$('level-screen').hidden) prefetch(nextPlace());
}
const levelSelect = $<HTMLSelectElement>('level');
levelSelect.append(...levels.map((l) => new Option(l.name, l.id)));

/** 裝備寶箱打開時升起的圖示 */
async function loadGear(next: LevelData): Promise<void> {
  stage.gearItems = [];
  const inside = next.npc ? next.reward : next.gearChest;
  if (!inside) return;
  const { items = [], keys }: { items?: string[]; keys?: number } = inside;
  const own = next.jobReward?.[loadout.member];
  if(next.guardedChest) stage.chestKey=await loadImage('icon_key.webp',imageUrls);
  const souvenir=KEEPSAKES.find(k=>k.id===next.gearChest?.keepsake);
  const icons = await Promise.all([...(souvenir?[souvenir.icon]:[]), ...items.map((id) => ITEMS[id]!.icon), ...(own ? [ITEMS[own]!.icon] : []), ...(keys ? ['icon_key.webp'] : [])].map((name) => loadImage(name, imageUrls)));
  if (level === next) stage.gearItems = icons;
}
/** 人物，以及敵人會掉落的紀念品 */
async function loadExtras(next: LevelData): Promise<void> {
  const { npc, enemies } = next;
  const keepsake = KEEPSAKES.find(({ id }) => enemies.some((e) => e.dropItem === id));
  const [image, giving, dropItem] = await Promise.all([npc?.image, npc?.giving, keepsake?.icon].map((name) => (name ? loadImage(name, imageUrls) : null)));
  if (level !== next) return;
  stage.npc = image && giving ? { image, giving } : null;
  stage.dropItem = dropItem ?? null;
}
function openLevel(next: LevelData): void {
  keepCode();
  level = next;
  endScene();
  void placeQuestChest(next).catch((e: Error) => showMessage(`圖片沒有載入成功，請回到地圖再進來一次。（${e.message}）`));
  applyLoadout(); // 這一關能用的招式可能不同
  restart();
  void showScenery();
  void loadGear(next);
  guestReady = prepareGuest(next);
  audio.prepare([...(level.intro ?? []), ...(level.outro ?? []), ...level.enemies.flatMap(({ id, smoke }): Line[] => smoke ? [...smoke.lines, smoke.hit].map((text): Line => [id, text]) : []), ...(level.platforms ? ALARM_LINES : []), ...(smells(level) ? [SNIFF] : []), ...(level.coins?.some((c) => c.hidden) ? [FOUND_WORDS.pouch] : []), ...(level.chests?.some((c) => c.hidden) ? [FOUND_WORDS.chest] : [])].flatMap((step): Spoken[] => (Array.isArray(step) ? [[castOf(step[0]), step[1]]] : [])));
  editor.code = codeOf(level);
  observed.clear();
  setLesson(level.hidden, level.named ? level.enemies : []);
  panel.open(level);
  showLines();
  foeCard.teachesFind = panel.isShown('findNearest');
  $('replay-intro').hidden = !level.intro;
  $('replay-outro').hidden = !level.outro || !cleared.has(level.id);
}

/** 各關踩過的隱藏陷阱；重新執行時先標示出來 */
const stepped = new Map<string, Cell[]>();
function rememberTraps({ frames }: RunResult): void {
  const known = stepped.get(level.id) ?? [];
  for (const { spent } of frames) {
    const isSame = ([x, y]: Cell) => x === spent![0] && y === spent![1];
    if (spent && (level.hiddenTraps?.some(isSame) || level.fatalTraps?.some(t=>t.side==='enemy' && isSame(t.cell))) && !known.some(isSame)) known.push(spent);
  }
  stepped.set(level.id, known);
}

/** 在出口撿到金幣或打開寶箱時，過關畫面晚一點出現，才看得到撿取的效果；只影響播放，不算遊戲時間 */
/** 倒下後多停一下，看得到倒下的動作 */
const LOST_LINGER = 34;
const COIN_LINGER = 16;
const GEAR_LINGER = 30;
function lingerTicks({ frames, outcome }: RunResult): number {
  if (outcome === 'lost') return LOST_LINGER;
  if (outcome !== 'won') return 0;
  const last = frames.at(-1)!.events ?? [];
  return last.some((e) => e.kind === 'gear') ? GEAR_LINGER : last.some((e) => e.kind === 'coin') ? COIN_LINGER : 0;
}

/** 標示踩過的陷阱、打開過的寶箱與撿過的金幣 */
function prepared(): LevelData {
  return { ...level, knownEnemyIds: [...observed], knownTraps: stepped.get(level.id),
    takenDrops: level.enemies.filter(e=>e.drop && (pickedCoins.has(dropKey(level.id,e.id)) || (roundOf(level.id) && events.has(roundEvent(roundOf(level.id)))))).map(e=>e.id),
    takenCoins: level.coins?.map(({ x, y }): Cell => [x, y]).filter((cell) => pickedCoins.has(coinKey(level.id, cell))), gearOpened: level.npc ? (level.reward?.items ?? []).every((id) => loadout.owns(id)) : (level.jobReward ? clearedHere() : cleared).has(level.id), openedChests: level.chests?.map((c) => c.id).filter((id) => openedChests.has(chestKey(level.id, id))) };
}

/** 關卡回到一開始的狀態，不影響程式碼 */
function restart(): void {
  previewKnownTraps = false;
  stage.cheer = null;
  result = null;
  alarmAt = null;
  showStops([]);
  $('fallen').hidden = true;
  played = prepared();
  const { frames } = new World(played, loadout.gear);
  timeline = new Timeline(played.chaser === 'boulder' ? rollBehind(frames, [], 0, false).frames : frames);
  show = new BattleShow(timeline);
  position = 0;
  halt();
  hand.clear();
  foeCard.close();
  seek.max = '0';
  seek.disabled = true;
  editor.showError(null);
  editor.highlight(0);
  $('output').textContent = '';
  showMessage('');
}

const equipment = new Map<string, Equipment>();
const loadingHeld = new Map<string, Promise<void>>();
/** 手上拿的東西，用到才載入 */
async function needHeld(ids: (string | undefined)[]): Promise<void> {
  await Promise.all(ids.map((id) => {
    const info = id && (equipmentInfo.items as unknown as Record<string, EquipmentInfo>)[id];
    if (!info || equipment.has(id)) return undefined;
    let loading = loadingHeld.get(id);
    if (!loading) {
      loading = loadEquipment(info, imageUrls, id).then((item) => { equipment.set(id, item); });
      loading.catch(() => loadingHeld.delete(id));
      loadingHeld.set(id, loading);
    }
    return loading;
  }));
}
/** 正在載入現在身上的裝備 */
let dressing: Promise<void> = Promise.resolve();

const map = new MapScreen(route, mapImages, sprite, levels, {
  arrive: (next) => setDestination(next),
  enter: () => enterHere(),
  done: (event) => isKnown(event),
  barred: (id) => (isLocked(id, loadout.member) ? lockedText() : isOwnFight(id, loadout.member) ? ownFightText(loadout.member) + whereToSwap() : isBarred(id, loadout.member) ? `這是勇者走過的路，只有勇者能再走一次。${whereToSwap()}` : null),
  stops: (node) => (node.place === 'cellar' ? Array.from({ length: THIEF_ROAD.levels }, (_, i) => {
    const next = nextStage(cleared) ?? THIEF_ROAD.levels + 1;
    const { name } = levels.find((l) => l.id === roadLevel(i + 1))!;
    if (i + 1 < next) return { state: 'done' as const, label: `${name}，已完成。再玩一次`, open: () => enterRoad(i + 1) };
    return i + 1 === next ? { state: 'now' as const, label: `${name}，出發` } : { state: 'later' as const, label: `${name}，還沒到` };
  }) : node.place !== 'hunt' || !events.has(HUNT.taken) ? [] : Array.from({ length: HUNT.rounds }, (_, i) => {
    const done = roundsDone(events);
    const { id, name } = levels.find((l) => roundOf(l.id) === i + 1)!;
    if (i < done) return { state: 'done', label: `${name}，已完成。看那一次的程式`, open: () => { savePanel.openPrograms(); programs.show(id); } };
    return i === done ? { state: 'now', label: `${name}，出發` } : { state: 'later', label: `${name}，還沒到` };
  })),
  hunt: () => {
    if (!events.has(HUNT.taken)) return null;
    const next = levels.find((l) => l.id === nextRound(events));
    if (next) return { open: true, level: next, done: roundsDone(events), text: `討伐哥布林 ${roundsDone(events)}/${HUNT.rounds}。目標：${next.objective}` };
    return { open: false, done: HUNT.rounds, text: events.has(HUNT.paid) ? '哥布林都跑光了。' : '哥布林都跑光了，回村莊找村長回報。' };
  },
  road: () => {
    const stage = nextStage(cleared);
    const next = stage === null ? undefined : levels.find((l) => l.id === roadLevel(stage));
    if (loadout.member !== 'thief') return { open: false, level: next, done: !next, text: lockedText() };
    return next ? { open: true, level: next, done: false, text: `${next.name.split('　')[0]}。目標：${next.objective}` } : { open: false, done: true, text: THIEF_ROAD.done };
  },
  step: () => audio.play('step'),
  stopped: (node) => {
    const tower = route.ofLevel(MAGE_LEVEL)!;
    if ((node !== tower && node.place !== 'guard') || isKnown(GUARD.passed)) return false;
    void meetGuard(tower);
    return true;
  },
  questDone: (id) => quests.stateOf(id) !== 'open',
  gift: (node) => node.place === 'castle' && quests.knows('quests-won'),
});
const panel = new SidePanel(loadout, imageUrls, (code) => editor.insert(code), (job) => void changeJob(job), () => cleared.has(route.node('village').opensAfter!));
panel.found = (id) => events.has(foundEvent(id));
const chestTips: HTMLButtonElement[] = [];
function updateChestTips(): void {
  const canvas = stage.canvas;
  const scale = canvas.clientWidth / canvas.width;
  stage.optionalChests.forEach(({ name, left, right, top, bottom }, i) => {
    if (!chestTips[i]) {
      const button = document.createElement('button');
      button.className = 'chest-tip';
      button.ariaLabel = name;
      button.onclick = () => button.focus();
      button.onkeydown = e => { if (e.key === 'Escape') button.blur(); };
      canvas.after(button);
      chestTips.push(button);
    }
    const tip = chestTips[i]!;
    tip.hidden = right <= 0 || left >= canvas.width || bottom <= 0 || top >= canvas.height;
    tip.classList.toggle('west', left > canvas.width / 2);
    Object.assign(tip.style, { left: left * scale + 'px', top: top * scale + 'px', width: (right - left) * scale + 'px', height: (bottom - top) * scale + 'px' });
  });
  while (chestTips.length > stage.optionalChests.length) chestTips.pop()!.remove();
}
const foeCard = new FoeCard(stage.canvas.parentElement!, stage.canvas, (code) => panel.place(code));
/** 手上拿的東西 */
const heldBy = ({ main, off }: Loadout['worn']) => ({ sword: equipment.get(ITEMS[main ?? '']?.held ?? ''), shield: equipment.get(ITEMS[off ?? '']?.held ?? '') });
const heldIn = ({ main, off }: Loadout['worn']) => [ITEMS[main ?? '']?.held, ITEMS[off ?? '']?.held];
/** 換上手中的裝備；圖還沒載入時，先維持原來的樣子 */
function dress(): void {
  const put = () => {
    stage.equipped = map.equipped = townScreens.village.equipped = townScreens.castle.equipped = heldBy(loadout.worn);
  };
  const wanted = heldIn(loadout.worn);
  if (wanted.every((id) => !id || equipment.has(id))) return put();
  dressing = needHeld(wanted).then(dress, (e: Error) => showMessage(`裝備的圖片沒有載入成功，請重新整理。（${e.message}）`));
}
const applyLoadout = () => {
  dress();
  if (loadout.gear.skills.includes('trap')) needProps(['ownTrap']).catch(() => {}); // 沒有圖時由程式畫
  void showFigure().catch((e: Error) => showMessage(`人物的圖片沒有載入成功，請重新整理。（${e.message}）`));
  panel.refreshGear();
  setAvailable((needs) => panel.isShown(needs), loadout.gear.skills, panel.bottles);
  foeCard.teachesFind = panel.isShown('findNearest');
  showMember();
  autosave();
};
/** 同伴從哪裡開始玩 */
const startsOf = (job: Job) => companions.find((p) => p.job === job)?.starts ?? '';
/** 有同伴以後，地圖、村莊與酒館都標出現在上場的人 */
function showMember(): void {
  if (!heroId) return;
  const { member } = loadout;
  const name = JOBS.find((j) => j.id === member)!.name;
  const face = `<img src="${imageUrls[`face_${figureOf(member, heroId)}.webp`]}" alt="">`;
  $('map-member').hidden = loadout.joined.length < 2;
  $('map-member').innerHTML = `${face}<span>現在上場<b class="title">${name}</b><small>${whereToSwap()}</small></span>`;
  for (const card of Object.values(swapCards)) card.render(heroId);
  for (const town of ['village', 'castle'] as const) {
    $(`${town}-screen`).querySelector('.walker')!.textContent = name;
    townScreens[town].member = member;
    townScreens[town].refresh();
  }
  map.awayText = startsOf(member) ? `${name}${startsOf(member)}` : null;
  tavernScreen.refresh();
}
const swapCards = Object.fromEntries((['village', 'castle', 'tavern'] as const).map((place) => [place, new SwapCard($(`${place}-screen`), loadout, imageUrls, (job) => void changeJob(job))])) as Record<Town | 'tavern', SwapCard>;
const shopScreen = new ShopScreen($('shop-screen'), loadout, imageUrls, {
  changed: () => {
    storeSave(progress());
    applyLoadout();
  },
  sound: (name, volume) => audio.play(name, volume),
});
const equipScreen = new EquipScreen($('equip-screen'), loadout, imageUrls, applyLoadout, (job) => void changeJob(job), (name, volume) => audio.play(name, volume));
equipScreen.swapHint = () => (loadout.trial || dressingInVillage || loadout.joined.length < 2 ? null : whereToSwap());
// 找回褲子以後、還給村長以前帶在身上
equipScreen.keepsakes = () => loadout.trial ? [] : [
  ...(events.has(`${HUNT.taken}-${HUNT.rounds}`) && !events.has(HUNT.paid) ? ['elder_pants'] : []),
  ...(cleared.has('v1-camp') && !events.has('crown-returned') ? ['crown'] : [])
];
/** 關卡與世界地圖換成現在上場的人；圖片載入前維持原來的樣子 */
let shownFigure = '';
async function showFigure(): Promise<void> {
  if (!heroId) return;
  const wanted = () => figureOf(loadout.job, heroId!);
  const figure = wanted();
  if (figure === shownFigure) return;
  const next = await loadHero(figure, imageUrls);
  if (wanted() !== figure) return; // 等待時又換了人
  shownFigure = figure;
  sprite = stage.sprite = map.sprite = townScreens.village.sprite = townScreens.castle.sprite = next;
  $<HTMLImageElement>('face').src = imageUrls[`face_${figure}.webp`]!;
}
/** 每個職業各有通關紀錄，途中換人等於跳關：只有村莊、酒館、城堡，和從村莊打開的裝備畫面能換。測試場不限 */
const canSwap = () => loadout.trial || dressingInVillage || (['village', 'tavern', 'castle'] as const).some((place) => !$(`${place}-screen`).hidden);

/** 換人上場。每個職業的程式與過關紀錄分開；第一次換成別的職業時，提醒沒有女神提示 */
async function changeJob(job: Job): Promise<void> {
  if (busy || playing || job === loadout.job) return;
  if (!canSwap()) return tell([['*', whereToSwap()]]);
  keepCode();
  loadout.setJob(job);
  if (loadout.job !== job) return;
  const person = companions.find((p) => p.job === job);
  if (person && !loadout.trial) loadout.equipMissing(person.wear);
  if (editor.code !== codeOf(level)) editor.code = codeOf(level);
  map.setCleared(clearedHere());
  applyLoadout();
  audio.play('equip', 0.9);
  const { name } = loadout.jobInfo;
  if (!$('level-screen').hidden) {
    restart();
    panel.open(level);
    panel.show('hero');
    showLines();
    showMessage(`換${name}上場了。每個職業的程式分開存放。`, true);
    $('switch-job').focus();
  }
  const reminder = `reminded-${job}`;
  if (loadout.trial || job === 'hero' || events.has(reminder)) return storeSave(progress());
  events.add(reminder);
  storeSave(progress());
  await tell([
    ...($('level-screen').hidden ? [['*', `${name}上場了！${startsOf(job)}`] as Line] : []),
    ['*', `${name}沒有女神的提示，要靠自己想。${whereToSwap()}`],
    ...(loadout.jobInfo.trait ? [['*', loadout.jobInfo.trait] as Line] : []),
  ]);
}
/** 在目前的畫面上說幾句話，期間後面不能操作 */
async function tell(lines: Line[]): Promise<void> { await behind(() => dialogue.play(lines, speakerOf)); }
async function behind<T>(talking: () => Promise<T>): Promise<T> {
  const screens = [...document.querySelectorAll<HTMLElement>('.screen, #dev-tools')]; // 跳關留著可以用
  const focused = document.activeElement as HTMLElement | null;
  for (const part of screens) part.inert = true;
  const answer = await talking();
  for (const part of screens) part.inert = false;
  focused?.focus();
  return answer;
}

/** 換成另一位勇者的圖片。圖片載入前維持原來的樣子，載入失敗時不換 */
async function changeHero(id: HeroId): Promise<void> {
  const before = heroId;
  heroId = id;
  try {
    await showFigure();
    if (heroId !== id) return; // 等待時又換了一位
  } catch (e) {
    if (heroId === id) heroId = before;
    throw e;
  }
  equipScreen.hero = panel.hero = tavernScreen.hero = id;
  equipScreen.refresh();
  autosave();
}
const chooseScreen = new ChooseScreen($('choose-screen'), imageUrls, async (id) => {
  await changeHero(id);
  showMap(map.here);
});

/** 在這個畫面上說話，期間後面不能操作 */
function talkOn(screen: HTMLElement): Pick<PartyEvents, 'ask'> & Pick<VillageEvents, 'say'> & { more(line: Line): Promise<boolean | null> } {
  const during = async <T>(work: Promise<T>): Promise<T> => {
    screen.inert = $('dev-tools').inert = true;
    const answer = await work;
    screen.inert = $('dev-tools').inert = false;
    return answer;
  };
  return {
    say: async (lines) => {
      await during(dialogue.play(lines, speakerOf));
      return !screen.hidden;
    },
    ask: async (lines, yes, no, onLine) => {
      const accepted = await during(dialogue.ask(lines, speakerOf, yes, no, onLine));
      return screen.hidden ? null : accepted;
    },
    more: async (line) => {
      const more = await during(dialogue.chat([line], speakerOf, '離開'));
      return screen.hidden ? null : more;
    },
  };
}
/** 同伴加入與換人的對話要做的事 */
function partyOn(screen: HTMLElement): PartyEvents {
  const { say, ask } = talkOn(screen);
  return {
    ask, say, whereToSwap, change: changeJob,
    swaps: screen.id !== 'map-screen',
    changed: () => {
      storeSave(progress());
      applyLoadout();
    },
    sound: (name, volume) => audio.play(name, volume),
  };
}

/** 完成過的事件；「joined-職業」為這個人已經加入，「owns-道具」為有這件裝備，「mage-waiting」為魔法師在塔門口等 */
function isKnown(event: string): boolean {
  if (event === 'cook-calls') return cookCalls(events, loadout.owns(LIGHTNING));
  if (event === 'mage-waiting') return cleared.has(MAGE_LEVEL) && !loadout.joined.includes('mage');
  if (event === GUARD.passed) return events.has(event) || cleared.has(MAGE_LEVEL);
  const towerNext = () => events.has(GUARD.heard) && !cleared.has(MAGE_LEVEL);
  if (event === 'tower-next') return towerNext();
  if (event === 'tower-first') return towerNext() && quests.knows('quests-open');
  if (event.startsWith('won-')) return cleared.has(event.slice('won-'.length));
  if (event.startsWith('joined-')) return loadout.joined.includes(event.slice('joined-'.length) as Job);
  return events.has(event) || (event.startsWith('owns-') && loadout.owns(event.slice('owns-'.length))) || quests.knows(event);
}
const known = {
  has: isKnown,
  add: (event: string) => events.add(event),
};
/** 上場的人自己的招式，給衛兵的例子用 */
const ownSkill = () => loadout.extraSkills[0] ?? loadout.jobInfo.skill ?? null;
/** 說情報或閒聊：按「下一步」一直聽下去，按「離開」結束；次數只在背後計算 */
async function chat(screen: HTMLElement, id: string, once = false): Promise<boolean> {
  const talking = talkOn(screen);
  for (;;) {
    const times = (talks.get(id) ?? 0) + 1;
    talks.set(id, times);
    storeSave(progress());
    const line = chatWith(villagers, id, times, ownSkill());
    if (once) return talking.say([line]);
    const more = await talking.more(line);
    if (!more) return more !== null; // null 為已經離開這個畫面
  }
}
const townEvents = (town: Town): VillageEvents => ({
  ...talkOn($(`${town}-screen`)),
  chat: (id, once) => chat($(`${town}-screen`), id, once),
  invite: (job, lines, onLine, answered) => {
    const person = companions.find((p) => p.job === job)!;
    return invite($(`${town}-screen`), { ...person, meet: lines }, loadout, imageUrls, partyOn($(`${town}-screen`)), { yes: person.yes!, no: person.no!, onLine, answered });
  },
  grumble: () => quests.grumble(),
  quests: () => questBoard.talk(),
  lesson: () => learnLightning(),
  swap: (job) => swap(companions.find((p) => p.job === job)!, loadout, partyOn($(`${town}-screen`))),
  give: (id) => {
    const { name, icon } = ITEMS[id]!;
    const had = loadout.owns(id);
    const worn = () => Object.values(loadout.worn).includes(id);
    loadout.gain(id);
    // 有空的欄位就直接戴上
    if (!worn() && !loadout.worn[loadout.slotFor(id)]) loadout.wear(id);
    applyLoadout();
    return { name: had ? `你已經有${name}了` : `得到${name}！`, icon: imageUrls[icon]!, note: worn() ? '已經幫你戴在身上。' : '飾品欄滿了。到「角色資料」換上，就能使用。' };
  },
  pay: ({ amount, title, note, levelName='討伐哥布林' }) => {
    loadout.gold += amount;
    return { show: () => showReward(town, { levelName, objective: note, heading: title, close: '知道了', clear: null, bounty: { title: '獎金', first: true, cards: [{ gold: amount, note: '金幣', icon: 'pouch' }] }, chestGold: 0, coinGold: 0, totalGold: loadout.gold, next: null }) };
  },
  open: (what, id) => {
    if (what === 'shop') return showShop(false);
    if (what === 'tavern') return showTavern();
    if (what === 'map') return leaveTown();
    if (id && isIndoors(id)) return enterIndoors(id);
    map.moveTo(what === 'hunt' ? route.node('hunt') : route.ofLevel(id!)!);
    enterLevel();
  },
  changed: () => storeSave(progress()),
  sound: (name, volume) => audio.play(name, volume),
});
const townScreens = {
  village: new VillageScreen($('village-screen'), towns.village, imageUrls, sprite, known, townEvents('village')),
  castle: new VillageScreen($('castle-screen'), towns.castle, imageUrls, sprite, known, townEvents('castle')),
};

const questBoard = new QuestBoard($('quest-board'), quests, (id) => levels.find((l) => l.id === id)!.name, {
  ...talkOn($('castle-screen')),
  idle: async () => (loadout.joined.includes('monk') ? chat($('castle-screen'), 'king') : true),
  pay: () => {
    const paid = quests.collect(loadout);
    storeSave(progress());
    return showReward('castle', { levelName: paid.length > 1 ? '國王的請託' : levels.find((l) => l.id === paid[0])!.name, objective: paid.length > 1 ? `完成了 ${paid.length} 件` : '完成了', heading: '國王的謝禮', close: '知道了', clear: null, bounty: { title: '獎金', first: true, cards: [{ gold: quests.data.gold * paid.length, note: '金幣', icon: 'pouch' }] }, chestGold: 0, coinGold: 0, totalGold: loadout.gold, next: null });
  },
  gift: () => {
    const { gift } = quests.data;
    events.add(GIFTED);
    const gear = { keys: 0, items: [{ id: gift, gold: 0, worn: false }] };
    loadout.gain(gift);
    gear.items[0]!.worn = loadout.fillSlot(gift);
    applyLoadout();
    storeSave(progress());
    return showReward('castle', { levelName: '國王的請託', objective: '四個都完成了', heading: '國王的謝禮', close: '知道了', clear: { first: true, paid: true, gold: 0, items: [], worn: [], gear }, job: loadout.job, chestGold: 0, coinGold: 0, totalGold: loadout.gold, next: null });
  },
  enter: (id) => void enterQuest(id),
});

const tavernScreen = new TavernScreen($('tavern-screen'), { ...tavernInfo, people: companions.flatMap((person) => (person.at ? [{ ...person, at: person.at }] : [])) }, imageUrls, loadout, {
  passed: (id) => cleared.has(id),
  ...partyOn($('tavern-screen')),
});

// ── 存檔 ──

let saveTimer = 0;
/** 有變動就自動記下來；連續打字時，停一下才記 */
function autosave(): void {
  if (!adventureStarted) return; // 尚未開始前保留原存檔
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => storeSave(progress()), 500);
}
window.addEventListener('pagehide', () => { if (adventureStarted) storeSave(progress()); });

function progress(): SaveData {
  keepCode();
  const { members, ...kit } = loadout.saved;
  const own = Object.entries(members).map(([job, { worn }]) => {
    const codes = codesBy.get(job as Job);
    const written = levels.flatMap((l) => { const code = codes?.get(l.id); return code === undefined || isStarter(l, job as Job, code) ? [] : [[l.id, code]]; });
    return [job, { worn, codes: Object.fromEntries(written), passed: Object.fromEntries(passedBy.get(job as Job) ?? []), cleared: [...clearedBy.get(job as Job) ?? []] }];
  });
  return { hero: heroId ?? '', cleared: [...cleared], ...kit, members: Object.fromEntries(own), opened: [...openedChests].filter((key) => isFormal(key.split('/')[0]!)), picked: [...pickedCoins], seen: [...introduced].filter(isFormal), events: [...events], gifts: [...gifts], perfect: [...perfect], talks: Object.fromEntries(talks) };
}

/** 接著要去的地方：村莊以前第一個還沒過的關卡；之後是走到一半的那條路，走到城堡門口就是城堡；兩條路都還沒走或走完了就是村莊 */
function furthest(): MapNode {
  const done = clearedHere();
  const open = route.nodes.filter((n) => n.levelId && !n.place && !n.beside && !done.has(n.levelId) && levels.some((l) => l.id === n.levelId));
  const castle = route.node('castle');
  const ahead = open.find((n) => !n.line) ?? open.find((n) => route.previous(n)?.line && done.has(n.opensAfter!));
  if (ahead) return ahead;
  if (cleared.has(castle.opensAfter!) && !isKnown(GUARD.passed) || quests.knows('quests-won')) return castle;
  if (isKnown('mage-waiting')) return route.node('mage-door');
  return open.find((n) => route.previous(n)?.place === 'castle' && done.has(n.opensAfter!)) ?? route.node('village');
}
/** 看過劇情、學會招式的關卡教了哪些招式 */
function learnedFrom(given: Set<string>): Loadout['learned'] {
  const learned: Loadout['learned'] = {};
  for (const { id, questChest: chest } of levels) if (chest && given.has(id)) (learned[chest.job as Job] ??= []).push(chest.learn);
  return learned;
}
/** 換成另一份進度；沒有指定時回到最初 */
function applyProgress(save?: ReturnType<typeof parseSave>): void {
  talkLog.clear();
  cleared.clear();
  openedChests.clear();
  pickedCoins.clear();
  introduced.clear();
  events.clear();
  gifts.clear();
  perfect.clear();
  talks.clear();
  losses.clear();
  stepped.clear();
  for (const id of save?.cleared ?? []) if (isFormal(id)) cleared.add(id);
  for (const key of save?.opened ?? []) if (isFormal(key.split('/')[0]!)) openedChests.add(key);
  for (const key of save?.picked ?? []) if (isFormal(key.split('/')[0]!)) pickedCoins.add(key);
  for (const id of save?.seen ?? []) introduced.add(id);
  for (const id of save?.events ?? []) events.add(id);
  for (const id of save?.perfect ?? []) perfect.add(id);
  for (const [id, times] of Object.entries(save?.talks ?? {})) talks.set(id, times);
  clearedBy.clear();
  codesBy.clear();
  passedBy.clear();
  for (const [job, own] of Object.entries(save?.members ?? {}) as [Job, Member][]) {
    clearedBy.set(job, new Set(own.cleared.filter(isFormal)));
    codesBy.set(job, new Map(Object.entries(own.codes)));
    passedBy.set(job, new Map(Object.entries(own.passed ?? {}).filter(([id]) => isFormal(id))));
  }
  for (const id of save?.gifts ?? []) if (isFormal(id)) gifts.add(id);
  loadout.learned = learnedFrom(gifts);
  loadout.restore(save, earnedItems(levels, cleared, clearedBy, events));
  if (save?.hero) void changeHero(save.hero);
  else heroId = null;
  restart();
  editor.code = codeOf(level);
  map.setCleared(clearedHere());
  panel.closeHints();
  programs.refresh();
  equipScreen.refresh();
  applyLoadout();
}

const savePanel = new SavePanel({
  ...(testing && { noExport: '現在是測試模式的進度，不能匯出。先按下方的「離開測試模式」。' }),
  exportText: () => serialize(progress()),
  importText: (text) => {
    const save = parseSave(text, levels);
    applyProgress(save);
    openGame(furthest());
  },
  restart: () => {
    applyProgress();
    openGame(furthest());
  },
});
applyProgress(saved);

/** 裝備只能在進入關卡前更換，因此進入關卡時才套用並清除上次的播放 */
let destination = level;
/** 站在村莊或城堡換裝備時，接著要去的是那裡，不是關卡 */
let toTown: Town | null = null;
let dressingInVillage = false;
/** 這一關是用測試工具選的，不檢查進度；回到地圖就恢復 */
let picked = false;
function aimAt(town: Town): void {
  toTown = town;
  useTrial(false);
  $('destination').textContent = route.node(town).name;
  $('destination').classList.remove('long');
}
/** 測試場換成試用配置，正式關卡換回玩家自己的裝備 */
function useTrial(trial: boolean): void {
  if (loadout.trial === trial) return;
  loadout.trial = trial;
  equipScreen.refresh();
  applyLoadout();
}
function setDestination(next: LevelData): void {
  destination = next;
  toTown = null;
  // 只在玩家進關時載入該關的圖，地圖移動不觸發下載。
  useTrial(!isFormal(next.id));
  levelSelect.value = next.id;
  $('destination').textContent = next.name.replace(/（.*）$/, '');
  $('destination').classList.toggle('long', next.name.length > 7);
}
function showScreen(name: 'ending' | 'choose' | 'map' | 'equip' | 'level' | 'shop' | Town | 'tavern'): void {
  closeReward();
  talkLog.hide();
  dialogue.close();
  if (!$('shop-screen').hidden && name !== 'shop') {
    loadout.endShopTrial();
    applyLoadout();
  }
  $('ending-screen').hidden = name !== 'ending';
  $('choose-screen').hidden = name !== 'choose';
  $('dev-tools').inert = name === 'choose'; // 還沒選勇者，不能進關卡
  $('shop-screen').hidden = name !== 'shop';
  $('map-screen').hidden = name !== 'map';
  $('village-screen').hidden = name !== 'village';
  $('castle-screen').hidden = name !== 'castle';
  $('tavern-screen').hidden = name !== 'tavern';
  panel.closeEquipSkills();
  $('equip-screen').hidden = name !== 'equip';
  $('level-screen').hidden = name !== 'level';
  soundPanel.toggle(false);
  soundPanel.place(name);
  savePanel.closePrograms(false);
  savePanel.toggle(false);
  savePanel.place(name === 'level');
  programs.place(name === 'level');
  if (name === 'equip') {
    $('equip-back').lastChild!.textContent = dressingInVillage ? '回到村莊' : '回到地圖';
    $('depart').textContent = dressingInVillage ? '完成換裝' : '出發';
    equipScreen.refresh();
  } else dressingInVillage = false;
  audio.hush();
  audio.music(name === 'map' || name === 'ending' || isTown(name) ? 'world' : name === 'shop' || name === 'choose' || name === 'tavern' ? 'equip' : name);
}
/** 新的進度先選勇者，再到地圖 */
function openGame(at = map.here): void {
  map.moveTo(at);
  if (heroId) return showMap(at);
  showScreen('choose');
  chooseScreen.focus();
}
/** 還沒過第 1 關時，地圖上的女神開場 */
const FIRST_LEVEL = 'v1-01';
const MAP_OPENING: Spoken = ['goddess', '你的勇者之路，由這裡開始。'];
/** at：站在哪裡，沒有指定時站在剛才的關卡 */
function showMap(at?: MapNode): void {
  picked = false;
  halt();
  if (at) map.moveTo(at);
  else if (toTown) map.moveTo(route.node(toTown));
  else if (roundOf(destination.id)) map.moveTo(route.node('hunt'));
  else if (isIndoors(destination.id)) map.moveTo(route.node('village'));
  else if (stageOf(destination.id)) map.moveTo(route.node('cellar'));
  else map.returnFrom(destination.id);
  useTrial(false);
  applyLoadout(); // 過關時可能自動裝備了新道具
  // 第一次打贏魔像，先演完結局才回到地圖
  if (cleared.has(GOLEM_LEVEL) && !events.has(ENDING_SEEN)) return showEnding();
  showScreen('map');
  if (map.here.place) prefetch(map.here);
  const fresh = !cleared.has(FIRST_LEVEL);
  map.guide = fresh ? MAP_OPENING[1] : null;
  if (fresh) audio.tell(MAP_OPENING); // 過第 1 關以前，每次進地圖都出聲（使用者 2027-01-01）
  if (praiseDue(events, loadout.owns(LIGHTNING))) void visit('praise', $('map-screen'), () => placeIn($('map-hero'), 0.5, 0.45));
}
/** 這一關要用的裝備，空著的欄位先穿上，換了職業也一樣。用測試工具跳關、前一關還沒過時，把寶箱裡的東西補上。回傳剛穿上的 */
function readyGear({ id, uses }: LevelData): string[] {
  if (!uses || !isFormal(id) || hasPlayed(id) || quests.stateOf(id) !== 'open') return [];
  const node = route.ofLevel(id)!;
  const inside = ({ items = [], keys }: { items?: string[]; keys?: number }) => [...items, ...(keys ? ['key'] : [])];
  const before = levels.find((l) => l.gearChest && inside(l.gearChest).some((item) => inside(uses).includes(item)));
  if (node && before && !cleared.has(before.id)) {
    for (const item of uses.items ?? []) if (!loadout.owns(item)) loadout.gain(item);
    loadout.keys = Math.max(loadout.keys, uses.keys ?? 0);
  }
  return (uses.items ?? []).filter((item) => loadout.putOn(item));
}
/** 進關前的提醒：少了好用的招式可以先回村莊或戴上，沒帶鑰匙就說一聲。不用提醒時回傳 null；完成時回傳要不要進去 */
function remind({ id, wants, keyTip, smokeTip, chests = [] }: LevelData): Promise<boolean> | null {
  if (!isFormal(id) || hasPlayed(id)) return null;
  if (smokeTip && loadout.bombs === 0) return tell(smokeTip).then(() => true);
  if (keyTip && !loadout.opensChests && chests.some((c) => !c.hidden && !openedChests.has(chestKey(id, c.id)))) return tell(keyTip).then(() => true);
  if (!wants || (wants.skill && loadout.gear.skills.includes(wants.skill)) || (wants.grants && loadout.has(wants.grants))) return null;
  const packed = loadout.usable.includes(wants.item) ? wants.item : loadout.usable.find((item) => wants.skill ? ITEMS[item]!.skill === wants.skill : wants.grants && ITEMS[item]!.grants?.includes(wants.grants));
  if (!packed && loadout.owns(wants.item)) return null; // 這個職業不能用
  const { say: lines, yes, no } = packed ? wants.packed : wants.missing;
  const say = packed && wants.grants ? lines.map(([who,text]): Line=>[who,text.replaceAll(ITEMS[wants.item]!.name,ITEMS[packed]!.name)]) : lines;
  // 飾品兩格都滿了，會換下第二格的
  const full = packed && ITEMS[packed]!.part === '飾品' && loadout.worn[loadout.slotFor(packed)] ? ITEMS[loadout.worn.accessory2!]!.name : null;
  return behind(() => dialogue.ask(full ? [...say.slice(0, -1), [say.at(-1)![0], `${say.at(-1)![1]}飾品欄滿了，戴上會換下「${full}」。`]] : say, speakerOf, yes, no)).then((agreed) => {
    if (!agreed) return true;
    if (packed) {
      loadout.wear(packed, full ? 'accessory2' : undefined);
      applyLoadout();
      audio.play('equip', 0.9);
      return true;
    }
    if (events.has('village-elder')) events.add(LEFT_VILLAGE);
    map.moveTo(route.node('village'));
    void showTown('village', true);
    return false;
  });
}
async function enterLevel(): Promise<void> {
  if (isBarred(destination.id, loadout.member)) { // 在裝備畫面換了人
    showMap();
    return map.ask(route.ofLevel(destination.id) ?? map.here);
  }
  const heading = destination;
  // 和地圖用同一套判斷，不能靠換人跳關；測試工具選的關卡不擋
  if (!testing && !picked && map.whyLocked(heading.id)) {
    showMap();
    return map.ask(route.ofLevel(heading.id)!);
  }
  const reminded = remind(heading);
  if (reminded && (!await reminded || destination !== heading)) return;
  const dressed = readyGear(destination);
  applyLoadout();
  openLevel(tailored(destination));
  showScreen('level');
  const tellDressed = () => { if (dressed.length) showMessage(`已經幫你穿上${dressed.map((id) => ITEMS[id]!.name).join('、')}。`, true); };
  tellDressed();
  const tellPacked = () => { if (level.id === GOLEM_LEVEL && loadout.job === 'mage' && loadout.owns(LIGHTNING) && !loadout.gear.skills.includes('lightning')) showMessage(lightning.packed); };
  tellPacked();
  audio.speak('voice_depart', 0.6);
  // 過關後重玩、或這次已經看過，就不再自動播放
  // 別人先過了這一關，勇者還沒看過寶箱的劇情，也要播一次
  const rescued = isUnseen(level) && cleared.has(level.id) ? `${level.id}/rescue` : level.id;
  const first = level.intro && (rescued !== level.id || !cleared.has(level.id)) && !introduced.has(rescued);
  introduced.add(level.id).add(rescued);
  void (async () => {
    const entered = level;
    if (first) await talk(level.intro!);
    if (level === entered && !$('level-screen').hidden && smells(level)) await talk([SNIFF]);
    if (first && level === entered && !$('level-screen').hidden) {
      tellDressed();
      tellPacked();
    }
  })();
  alarmUntil = performance.now() + ALARM_GREETING_MS;
  autosave();
}
$('depart').onclick = () => {
  if (dressingInVillage) return finishDressing();
  if (toTown) return void showTown(toTown, true);
  void enterLevel();
};
/** 去國王的請託，從地圖或國王那裡都一樣：第一次先聽國王說 */
async function enterQuest(id: string): Promise<void> {
  const lines = quests.hear(id);
  if (lines.length) {
    storeSave(progress());
    if (!await talkOn($($('map-screen').hidden ? 'castle-screen' : 'map-screen')).say(lines)) return;
  }
  map.moveTo(route.ofLevel(id)!);
  enterLevel();
}
/** 進「盜賊之路」的某一關；人留在地下室門口 */
function enterRoad(stage: number): void {
  const next = levels.find((l) => l.id === roadLevel(stage))!;
  map.moveTo(route.node('cellar'));
  if (isBarred(next.id, loadout.member)) return map.ask(map.here);
  setDestination(next);
  void enterLevel();
}
/** 進村莊裡的屋子；人留在村莊 */
function enterIndoors(id: string): void {
  map.moveTo(route.node('village'));
  setDestination(levels.find((l) => l.id === id)!);
  void enterLevel();
}
/** 進入世界地圖上目前所站的地方 */
function enterHere(): void {
  if (isTown(map.placeHere)) void showTown(map.placeHere, true);
  else if (map.placeHere === 'mage') void meetMage();
  else if (quests.has(destination.id)) void enterQuest(destination.id);
  else void enterLevel();
}
/** 往魔法塔的路口：聽國王講過才讓路 */
async function meetGuard(tower: MapNode): Promise<void> {
  const talking = talkOn($('map-screen'));
  map.ask(tower);
  if (events.has(GUARD.heard)) {
    if (!await talking.say(GUARD.pass)) return;
    events.add(GUARD.passed);
    storeSave(progress());
    return map.makeWay(tower);
  }
  const go = await talking.ask(events.has(GUARD.met) ? GUARD.again : GUARD.first, GUARD.yes, GUARD.no);
  if (go === null) return;
  events.add(GUARD.met);
  storeSave(progress());
  if (!go) return;
  map.moveTo(route.node('castle'));
  void showTown('castle', true);
}
/** 沒有一起上去的魔法師在塔門口等，可以再談 */
async function meetMage(): Promise<void> {
  const screen = $('map-screen');
  const person = companions.find((p) => p.job === 'mage')!;
  const joined = await invite(screen, person, loadout, imageUrls, partyOn(screen), { yes: person.yes!, no: person.no! });
  if (screen.hidden) return;
  if (joined === false) await tell(person.declined!);
  map.moveTo(map.here); // 加入以後，門口就沒有人了
}
$('map-equip').onclick = () => {
  if (isTown(map.placeHere)) aimAt(map.placeHere);
  showScreen('equip');
};
/** 離開過村莊的事件：第二次進村時記下 */
const LEFT_VILLAGE = 'village-left';
/** 現在在哪裡逛；從商店出來時回到那裡 */
let inTown: Town = 'village';
/** fromMap：從世界地圖進來；否則是從商店出來，留在原地 */
async function showTown(town: Town, fromMap: boolean): Promise<void> {
  inTown = town;
  swapCards[town].close();
  if (town === 'village' && fromMap && events.has('village-elder')) events.add(LEFT_VILLAGE);
  showScreen(town);
  const [screen, hint] = [$(`${town}-screen`), $(`${town}-loading`)];
  hint.textContent = '載入中…';
  hint.hidden = false;
  try { await loadTown(town); } catch (e) {
    hint.textContent = `圖片沒有載入成功，請回到地圖再進來一次。（${(e as Error).message}）`;
    return;
  }
  hint.hidden = true;
  if (inTown === town && !screen.hidden) townScreens[town].enter(fromMap);
}
/** 進去才載入，載入過就留著 */
const loadingTowns = new Map<Town, Promise<void>>();
function loadTown(town: Town): Promise<void> {
  let loading = loadingTowns.get(town);
  if (!loading) {
    loading = Promise.all([Promise.all(picturesOf(towns[town]).map(async (name) => [name, await loadImage(name, imageUrls)] as const)), loadActors(town)])
      .then(([images]) => townScreens[town].furnish(Object.fromEntries(images)));
    loading.catch(() => loadingTowns.delete(town));
    loadingTowns.set(town, loading);
  }
  return loading;
}
/** 用動作圖畫的人物，進來才載入；手上拿著加入時的裝備 */
async function loadActors(town: Town): Promise<void> {
  const { actors } = townScreens[town];
  for (const { actor } of towns[town].places) if (actor && !actors[actor]) {
    const wear = companions.find((p) => p.job === actor)!.wear;
    const [sprite] = await Promise.all([loadHero(actor as Figure, imageUrls), needHeld(heldIn(wear))]);
    actors[actor] = { sprite, equipped: heldBy(wear) };
  }
}
function leaveTown(): void {
  map.setCleared(clearedHere()); // 可能剛承接任務，地圖上多了一關
  showScreen('map');
}
function showTavern(): void {
  swapCards.tavern.close();
  showScreen('tavern');
  tavernScreen.open();
}
$('tavern-back').onclick = () => showTown('village', false);
/** 上架的條件：過了某一關、完成某個事件，或國王的請託都解決了 */
const stocked = { has: (id: string) => cleared.has(id) || events.has(id) || (id === 'quests-cleared' && !quests.first('open')) };
function showShop(trial: boolean): void {
  goldAtDoor = loadout.gold;
  shopScreen.open(trial ? null : stockOnShelves(towns[inTown], stocked, loadout.joined, (id) => ITEMS[id]?.jobs ?? SUPPLIES.find((s) => s.id === id)?.jobs), !trial && inTown === 'castle' ? 'castle_merchant_face.webp' : undefined, trial ? undefined : laterOnShelves(towns[inTown], stocked));
  $('shop-back').lastChild!.textContent = trial ? '回到地圖' : `回到${route.node(inTown).name}`;
  showScreen('shop');
  if (!trial) audio.tell(['shop_' + inTown, '歡迎光臨！慢慢看。']);
}
$('village-back').onclick = $('castle-back').onclick = leaveTown;
$('try-shop').onclick = () => {
  halt();
  loadout.startShopTrial();
  applyLoadout();
  showShop(true);
};
/** 還有商品沒進貨時，第一次離開前店員會說一聲；之後看貨架下面那一行 */
$('shop-back').onclick = async () => {
  if (loadout.trial) return showMap();
  const [later, told] = [laterOnShelves(towns[inTown], stocked), `shop-later-${inTown}`];
  if (later && !events.has(told)) {
    events.add(told);
    autosave();
    $('shop-screen').inert = true;
    await dialogue.play([['shop_' + inTown, later]], speakerOf);
    $('shop-screen').inert = false;
    if ($('shop-screen').hidden) return;
    return void showTown(inTown, false);
  }
  const words = loadout.gold < goldAtDoor ? '謝謝光臨，再見。' : '下次再來。';
  void showTown(inTown, false);
  sayBye(inTown, words);
};
/** 進店時的金幣，離開時比較就知道有沒有買東西 */
let goldAtDoor = 0;
/** 離開商店後，店員在店門口說再見；不擋操作 */
function sayBye(town: Town, words: string): void {
  const bubble = document.createElement('p');
  bubble.className = 'bye';
  bubble.ariaHidden = 'true'; // 放在地點的按鈕裡，不算按鈕的名稱
  bubble.textContent = words;
  for (const old of document.querySelectorAll('.bye')) old.remove();
  $(`${town}-screen`).querySelector(`[data-place=${town === 'castle' ? 'stall' : 'shop'}]`)?.append(bubble);
  setTimeout(() => bubble.remove(), 2600);
  audio.tell(['shop_' + town, words]);
}
$('village-equip').onclick = () => {
  swapCards.village.close();
  aimAt('village');
  dressingInVillage = true;
  showScreen('equip');
  $('equip-back').focus();
};
async function finishDressing(): Promise<void> {
  await showTown('village', false);
  if (!$('village-screen').hidden) $('village-equip').focus();
}
$('equip-back').onclick = () => dressingInVillage ? finishDressing() : showMap();
$('back').onclick = $('to-map').onclick = () => showMap();
$<HTMLButtonElement>('depart').disabled = false; // 圖片載入完才能出發
levelSelect.onchange = () => {
  setDestination(levels.find((l) => l.id === levelSelect.value)!);
  picked = true;
  dressingInVillage = false;
  halt();
  showScreen('equip');
};
map.moveTo(furthest()); // 開啟網頁時站在上次玩到的地方

for (const [id, name] of [['health-icon', 'icon_health.webp'], ['magic-icon', 'icon_magic.webp']] as const) {
  $<HTMLImageElement>(id).src = imageUrls[name]!;
}



/** 過關畫面開啟時，後面的關卡畫面不能操作 */
const reward = new RewardScreen($('reward-screen'), imageUrls, (name, volume) => audio.play(name, volume), (action: RewardAction) => {
  const next = nextPlace();
  closeReward();
  if (action === 'map') showMap();
  else if (action === 'replay') play();
  else if (action === 'next' && level.id === GOLEM_LEVEL) showEnding();
  else if (action === 'next' && next) {
    // 直接進入，不經過地圖；之後回到地圖時站在新的地方
    if (next.place === 'cellar') return enterRoad(stageOf(level.id) + 1);
    map.moveTo(next);
    enterHere();
  } else applyLoadout();
});

const dialogue = new Dialogue($('dialogue'), () => audio.play('page', 0.5), (e) => soundPanel.under(e), {
  said: (line, upcoming) => {
    if (line) talkLog.add(line);
    audio.tell(line && [line.speaker.who, line.text]);
    audio.prepare(upcoming ?? []);
  },
  chose: (label) => talkLog.add({ speaker: { name: '', who: loadout.job }, text: label, chosen: true }),
  log: (closed) => talkLog.open(closed),
});
for (const button of document.querySelectorAll<HTMLButtonElement>('.open-log')) button.onclick = () => talkLog.open(() => (button.offsetParent ? button : $('map-save').offsetParent ? $('map-save') : $('to-settings')).focus());
function speakerOf(id: string): Speaker {
  return { ...lookOfSpeaker(id), who: $('level-screen').hidden ? id : castOf(id) };
}
/** 關卡裡的「勇者」由上場的人說時，換成那個職業 */
const castOf = (id: string) => (id === 'hero' && !(Array.isArray(level.heroSpeaks) ? level.heroSpeaks.includes(loadout.job) : level.heroSpeaks) ? loadout.job : id);
function lookOfSpeaker(id: string): Omit<Speaker, 'who'> {
  if (id === '*') return { name: '' };
  const guest = !$('ending-screen').hidden && (ending as unknown as EndingData).speakers[id];
  if (guest) return { name: guest.name, face: imageUrls[guest.face ?? ''] };
  if (id === 'guard' && !$('map-screen').hidden) return { name: '衛兵', face: imageUrls['villager_guard_face.webp'] };
  if (id === 'unknown') return { name: '？？？' };
  if (id.startsWith('shop_')) return id === 'shop_castle' ? { name: '城堡商人', face: imageUrls['castle_merchant_face.webp'] } : { name: '商店老闆', face: imageUrls['shop_keeper.webp'] };
  if (id === 'spring') return { name: fairies.spring, face: imageUrls[fairyImage('spring', 'fairy_face.webp')] };
  if (id === 'fairy') return { name: fairies.chest, face: imageUrls['fairy_face.webp'] };
  // 關卡裡說話的是上場的人；村莊、城堡與酒館的劇情一直由勇者說
  if (id === 'hero' && !$('level-screen').hidden && !(Array.isArray(level.heroSpeaks) ? level.heroSpeaks.includes(loadout.job) : level.heroSpeaks)) return { name: loadout.jobInfo.name, face: imageUrls[`face_${figureOf(loadout.job, heroId!)}.webp`] };
  if (id === 'hero') return { name: '勇者', face: imageUrls[`face_${heroId}.webp`] };
  // 在地圖上說話的是國王（請託）
  const town = (['village', 'castle'] as const).find((name) => !$(`${name}-screen`).hidden) ?? ($('map-screen').hidden ? undefined : 'castle');
  const villager = town && towns[town].speakers[id];
  if (villager) return { name: villager.name, face: imageUrls[villager.face ?? ''] };
  if (level.npc?.id === id) return { name: level.npc.name, face: imageUrls[level.npc.face] };
  const indoors = level.npc && towns.village.speakers[id]; // 村長在屋子裡說話
  if (indoors) return { name: indoors.name, face: imageUrls[indoors.face ?? ''] };
  const member = JOBS.find((j) => j.id === id);
  if (member) return { name: member.name, face: imageUrls[`face_${id}.webp`] };
  const foe = level.enemies.find((e) => e.id === id);
  return { name: foe ? displayName(level, foe) : '哥布林', face: imageUrls[enemyInfo(foe ? lookOf(level, foe.id) : 'goblin').face ?? ''] };
}
/** 結局：第十五關 A 過關後演 */
const endingScreen = new EndingScreen($('ending-screen'), ending as unknown as EndingData, imageUrls, {
  say: async (lines, act) => {
    $('ending-screen').inert = true;
    await dialogue.play(lines, speakerOf, { act });
    $('ending-screen').inert = false;
    return !$('ending-screen').hidden;
  },
  opening: (figure) => {
    const info = characters[`../../assets/characters/${figure}/${figure}.json`]!;
    const { image, frames, itemAt } = info.animations.open!.right!;
    return { url: imageUrls[image]!, frames, points: itemAt!.map(({ x, y }) => ({ x: x / info.frameWidth, y: y / info.frameHeight })) };
  },
  rescued: () => events.has('fairy-saved'),
  party: () => loadout.joined.map((job) => ({ job, name: JOBS.find((j) => j.id === job)!.name, figure: figureOf(job, heroId!), html: portrait(figureOf(job, heroId!), {}, imageUrls) })),
  idle: (look) => {
    const { image, frames } = enemyInfo(look as Look).animations.idle.right!;
    return { url: imageUrls[image]!, frames };
  },
  sound: (name) => audio.play(name),
  finish: async () => {
    const gifts = ['gloves_magic','glasses_mystic'];
    const claimed = events.has('ending-gift');
    if (!claimed) {
      for (const id of gifts) loadout.gain(id);
      events.add('ending-gift');
      storeSave(progress());
    }
    const entries = gifts.map(id => ({ source:'獲得', name:ITEMS[id]!.name, icon:ITEMS[id]!.icon, gold:0, claimed, note:claimed ? '已經領過' : '放入背包' }));
    await showReward('ending', { entries, levelName:'草莓蛋糕派對', objective:'', note:'之後所有關卡都能重玩。', close:'回到地圖',
      clear:null, chestGold:0, coinGold:0, totalGold:loadout.gold, next:null });
    if ($('ending-screen').hidden) return;
    events.add(ENDING_SEEN);
    storeSave(progress());
    showMap(map.here);
  },
});
/** 離開後記下演過了；途中關掉網頁，下次回到地圖再從頭演 */
function showEnding(): void {
  showScreen('ending');
  void endingScreen.play();
}

// ── 閃電卷軸 ──

const lightning = lightningInfo as unknown as LightningData;
/** 小妖精的一格多大（畫面像素） */
const VISIT_TILE = 92;
/** 元素裡某個位置在畫面上的座標；x、y 為 0～1 */
function placeIn(element: HTMLElement, x: number, y: number): [number, number] {
  const [game, box] = [$('game').getBoundingClientRect(), element.getBoundingClientRect()];
  const scale = game.width / 1440;
  return [(box.left + box.width * x - game.left) / scale, (box.top + box.height * y - game.top) / scale];
}
/** 小妖精飛來說話，選完飛走；回傳要不要去找廚娘，畫面已經換掉時為 null */
async function visit(kind: 'help' | 'praise', screen: HTMLElement, at: () => [number, number]): Promise<boolean | null> {
  screen.inert = $('dev-tools').inert = true;
  const art = await loadFairy(imageUrls, visitorOf(events)).catch(() => null); // 圖載不到就只說話
  let go: boolean | null = null;
  if (!screen.hidden) {
    const visitor = art && new Visitor($<HTMLCanvasElement>('visitor'), art, at(), VISIT_TILE);
    const { yes, no } = lightning[kind];
    go = await dialogue.ask(visitLines(lightning, kind, events), speakerOf, yes, no, () => {}, async () => {
      audio.play('hint', 0.7);
      await visitor?.play('enter');
    });
    if (screen.hidden) go = null;
    else {
      events.add(kind === 'help' ? TOLD.help : TOLD.praise);
      storeSave(progress());
      await visitor?.play('leave');
      if (screen.hidden) go = null;
    }
    visitor?.end();
  }
  screen.inert = $('dev-tools').inert = false;
  if (go) {
    map.moveTo(route.node('castle'));
    void showTown('castle', true);
  }
  return go;
}
/** 魔法師第一次打不贏魔像 */
async function askForHelp(): Promise<void> {
  const { x, y } = level.hero;
  const go = await visit('help', $('level-screen'), () => placeIn($('stage'), (x + 0.5) / 10, (y + 0.4) / 6));
  if (go === false) editor.view.focus();
}
/** 廚娘把閃電卷軸交給魔法師；誰上場都一樣 */
async function learnLightning(): Promise<void> {
  const screen = $('castle-screen');
  const box = screen.querySelector<HTMLElement>('.gift')!;
  const talking = talkOn(screen);
  const { cook } = lightning;
  const part = cook[clearedBy.get('mage')?.has(GOLEM_LEVEL) ? 'praise' : 'help'];
  if (!await talking.say([...part.before, ...cook.reveal] as Line[])) return;
  audio.play('equip', 0.7);
  await openShell(box, imageUrls);
  if (screen.hidden) return;
  loadout.gain(LIGHTNING);
  events.add('cook-mage'); // 同一件事她已經說過了
  const worn = loadout.equipFor('mage', LIGHTNING, 'off');
  storeSave(progress());
  applyLoadout();
  if (!await talking.say(cook.got as Line[])) return;
  const { name, icon } = ITEMS[LIGHTNING]!;
  await presentGift(box, { title: `得到${name}！`, icon: imageUrls[icon]!, text: cook.card.text, code: cook.card.code, note: worn ? cook.card.worn : cook.card.packed });
  if (screen.hidden || !await talking.say(cook.teach as Line[])) return;
  const old = loadout.outfitOf('mage').off;
  if (!worn && old) {
    const now = await talking.ask([['*', cook.swap.text.replace('{道具}', ITEMS[old]!.name)]], cook.swap.yes, cook.swap.no);
    if (now === null) return;
    if (now) {
      loadout.equipFor('mage', LIGHTNING, 'off', true);
      storeSave(progress());
      applyLoadout();
      audio.play('equip', 0.9);
    }
  }
  // 魔法師自己還沒走到魔像那裡：卷軸先收著，不出發
  const before = route.ofLevel(GOLEM_LEVEL)!.opensAfter!;
  if (!clearedBy.get('mage')?.has(before)) return void await talking.say(cook.later as Line[]);
  if (!await talking.ask(part.after as Line[], part.yes, cook.no)) return;
  await changeJob('mage');
  map.moveTo(route.ofLevel(GOLEM_LEVEL)!);
  setDestination(levels.find((l) => l.id === GOLEM_LEVEL)!);
  void enterLevel();
}

/** 過關後問要不要一起走；拒絕了，之後可以到酒館再談 */
/** 只在過關劇情中繪製，不把同伴加進戰鬥或可走格。 */
async function prepareGuest(next: LevelData) {
  if (!next.outroEnter || !next.joins) return null;
  const { job } = next.joins;
  const person = companions.find(p => p.job === job);
  if (!person) return null;
  try {
    const sprite = await loadHero(job as Figure, imageUrls);
    return { sprite, equipped: {}, path: next.outroEnter };
  } catch { return null; } // 圖片不可用時仍可完成原有對話
}
let guestReady: ReturnType<typeof prepareGuest>;
async function withGuest(play: () => Promise<void>): Promise<void> {
  if (!level.outroEnter || level.joins?.job === loadout.job) return play();
  const entered = level;
  const screen = $('level-screen');
  const left = () => level !== entered || screen.hidden;
  screen.inert = $('dev-tools').inert = true;
  try {
    const art = await guestReady;
    if (left()) return;
    if (!art) return await play();
    $('level-gift').classList.add('with-guest');
    const guest = stage.guest = { ...art, start: performance.now() / 1000 };
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await new Promise<void>(resolve => {
        const finish = (event?: Event) => {
          if (event instanceof KeyboardEvent) {
            if (event.repeat || !['Escape', 'Enter', ' '].includes(event.key)) return;
          }
          event?.preventDefault();
          event?.stopImmediatePropagation();
          window.clearTimeout(timer);
          window.removeEventListener('keydown', finish, true);
          window.removeEventListener('click', finish, true);
          resolve();
        };
        const timer = window.setTimeout(finish, 850);
        window.addEventListener('keydown', finish, true);
        window.addEventListener('click', finish, true);
      });
    }
    guest.start = -1;
    if (!left()) {
      drawLevel(performance.now());
      await play();
    }
  } finally {
    $('level-gift').classList.remove('with-guest');
    stage.guest = null;
    screen.inert = $('dev-tools').inert = false;
  }
}

async function offerJoin(lines: Line[], { job, yes, no, accepted, declined }: NonNullable<LevelData['joins']>): Promise<void> {
  const entered = level;
  const left = () => level !== entered || $('level-screen').hidden;
  const behind = (inert: boolean) => { $('level-screen').inert = $('dev-tools').inert = inert; };
  behind(true);
  const agreed = await dialogue.ask(lines, speakerOf, yes, no);
  if (!left()) await dialogue.play(agreed ? accepted : declined, speakerOf);
  if (agreed && !left()) {
    const person = companions.find((p) => p.job === job)!;
    const text = joinText(loadout, person);
    loadout.join(person.job, person.wear);
    storeSave(progress());
    applyLoadout();
    panel.open(level); // 角色資料裡的隊伍多一位
    audio.play('equip', 0.9);
    await presentGift($('level-gift'), { title: `${JOBS.find((j) => j.id === job)!.name}加入了！`, icon: imageUrls[`face_${job}.webp`]!, text, note: joinNote(whereToSwap()) });
  }
  behind(false);
}
/** 播放對話，期間後面的畫面不能操作 */
async function talk(steps: SceneStep[]): Promise<void> {
  $('level-screen').inert = $('dev-tools').inert = true;
  const playing = steps.some((step) => !Array.isArray(step)) ? new Cutscene(level, timeline.at(rescueOn || springGift ? timeline.lastTick : 0), !rescueOn && !springGift) : null;
  scene = playing;
  await dialogue.play(steps, speakerOf, { act: (step) => {
    if ('act' in step) return stageAct(step.act, playing!);
    if (rescueOn && 'move' in step && step.move.troll1) return playing!.approach('troll1', step.move.troll1, 'hero');
    if ('alert' in step) audio.play('alert');
    return playing!.play(step);
  } });
  if (scene === playing && !rescueOn && !springGift) scene = null;
  $('level-screen').inert = $('dev-tools').inert = false;
}
/** 任務寶箱的演出；要打開時先走過去 */
async function stageAct(act: QuestAct | SpringAct | EndingAct, playing: Cutscene): Promise<void> {
  if (act === 'spring' || act === 'away') {
    const gift = springGift;
    if (!gift) return;
    if (act === 'away') return gift.leave();
    await playing.play({ move: { hero: level.spring!.front } });
    return gift.play((at) => { if (springGift === gift && dialogue.isOpen) audio.play(at === 'fairy' ? 'hint' : 'equip', 0.7); });
  }
  if (!rescue || act === 'heal') return; // 圖還沒載入好就只說話；治療只在結局
  if (act === 'learn') return showLearned(level.questChest!.learn);
  if (act === 'open' || act === 'gold') {
    await playing.approach('hero', level.questChest!.front, 'troll1');
    if (!dialogue.isOpen || scene !== playing) return;
    audio.play('equip', 0.7);
  } else if (act === 'fairy' || act === 'light') audio.play('hint', 0.7);
  if (act === 'fairy') await playing.play({ move: { hero: level.questChest!.ceremony } });
  if (dialogue.isOpen && scene === playing) await rescue?.play(act);
}
/** 開寶箱的劇情結束，畫面回到播放的位置 */
function endScene(): void {
  if (springGift) {
    scene = null;
    stage.extra = springGift = null;
  }
  if (!rescueOn) return;
  scene = null;
  rescueOn = false;
  stage.extra = rescue = null; // 寶箱已經打開過了
}
for (const [id, part] of [['replay-intro', 'intro'], ['replay-outro', 'outro']] as const) {
  $(id).onclick = async () => {
    if (busy) return; // 程式還在執行
    halt();
    if (part === 'outro') await withGuest(() => talk(level.outro!));
    else await talk(level[part]!);
    $(id).focus();
  };
}
/** 村莊與城堡的獎金畫面關掉後，接著說後面的話 */
let rewardClosed = () => {};
function showReward(town: Town | 'ending', result: RewardResult): Promise<void> {
  $(`${town}-screen`).inert = $('dev-tools').inert = true;
  reward.open(result);
  return new Promise((resolve) => { rewardClosed = resolve; });
}
function closeReward(): void {
  if (!reward.isOpen) return;
  reward.close();
  $('level-screen').inert = $('village-screen').inert = $('castle-screen').inert = $('ending-screen').inert = $('dev-tools').inert = false;
  if (!$('level-screen').hidden) buttons.run.focus();
  rewardClosed();
  rewardClosed = () => {};
}
/** 過關後可以直接前往的地方：做好的下一關，或村莊 */
function nextPlace(): MapNode | undefined {
  if (quests.has(level.id)) return route.node('castle');
  if (isIndoors(level.id)) return route.node('village');
  if (stageOf(level.id)) return stageOf(level.id) < THIEF_ROAD.levels ? route.node('cellar') : undefined;
  if (roundOf(level.id)) return route.node(nextRound(events) ? 'hunt' : 'village');
  const side=route.ofLevel(level.id)?.beside;
  if(side) return route.node(side).next.map(id=>route.node(id)).find(n=>n.levelId && !cleared.has(n.levelId));
  return route.ofLevel(level.id)?.next.map((id) => route.node(id)).find((node) => node.place || levels.some((l) => l.id === node.levelId));
}

/** 國王的請託過關後的說明；獎勵要回城堡領 */
const QUEST_NOTES: Partial<Record<QuestState, string>> = { won: '完成了！國王準備了謝禮，有空回城堡領。', paid: '已經領過謝禮了，隨時可以再玩。', open: '還沒聽國王說過，不算完成。' };
/** 倒下時的說明，沒有提示的關卡為 undefined */
const TRAP_TIP = '這裡有陷阱！想想看，能不能走別的路？';
const fellInTrap = () => result?.outcome === 'lost' && result.frames.at(-1)?.changed.some(e=>e.kind==='hero' && e.action==='fall');
function lostTip(): string | undefined {
  if (fellInTrap()) return TRAP_TIP;
  const tips = lostTips(level, loadout.job, losses.get(level.id) ?? 1, (id) => loadout.owns(id));
  return tips.length ? `倒下了！${tips.map((tip) => (/[。！？]$/.test(tip) ? tip : `${tip}。`)).join('\n')}` : undefined;
}

/** 掉下深谷時，說明是第幾回合 */
function fellText({ frames }: RunResult): string {
  const first = frames.find((f) => f.changed.some((e) => e.action === 'fall'))!;
  return `第 ${(first.tick - 1) / TICKS_PER_SECOND} 回合掉下去了。那時石台不在那裡。先寫 hero.waitMoment(12)，看清楚它什麼時候停。`;
}

async function finishPlayback(): Promise<void> {
  halt();
  if (!result) return;
  const isFirst = fresh;
  fresh = false;
  if (isFirst && result.outcome === 'lost') losses.set(level.id, (losses.get(level.id) ?? 0) + 1);
  editor.showError(result.error);
  if (result.error) showMessage(`第 ${result.error.line} 行：${result.error.message}`);
  else showMessage((result.outcome === 'fell' && fellText(result)) || (result.outcome === 'caught' && (result.stalled ? level.failTips?.stalled : level.failTips?.maxLines)) || (result.outcome === 'lost' && (defeatTip(level, result.frames) ?? lostTip())) || (['lost', 'timeUp'].includes(result.outcome) ? OUTCOMES[result.outcome].replace(/倒下|停下/, `${loadout.jobInfo.name}$&`) : OUTCOMES[result.outcome]), result.outcome === 'won');
  if (isFirst && !result.error && (result.outcome === 'lost' || result.outcome === 'fell' || (result.outcome === 'timeUp' && level.id === GOLEM_LEVEL))) showFallen();
  if (!result.error && result.outcome === 'won') {
    const hunting = roundOf(level.id) > 0;
    const quest = quests.has(level.id);
    if (quest) quests.win(level.id);
    if (!clearedBy.has(loadout.member)) clearedBy.set(loadout.member, new Set());
    const last = timeline.at(timeline.lastTick).find((e) => e.kind === 'hero')!;
    const {clear, hadIt, bounty, treasure, prize, coinGold, chestGold, perfectGold, entries, gains} =
      settleGains(level, loadout, {events, cleared, own:clearedBy.get(loadout.member)!, picked:pickedCoins, opened:openedChests, perfect},
        result, isFormal(level.id), quest, last.health === last.maxHealth, isFirst);
    if (clear?.first && level.gearChest?.was) events.add(newGear(level.id));
    if (prize === 'skill') {
      gifts.add(level.id);
      loadout.learned = learnedFrom(gifts);
      loadout.withheld = null;
    }
    if (clear && level.id === GOLEM_LEVEL && loadout.member === 'mage' && !loadout.owns(LIGHTNING)) events.add(TOLD.due);
    if (isFirst && isFormal(level.id) && (!hunting || bounty)) {
      if (!passedBy.has(loadout.member)) passedBy.set(loadout.member, new Map());
      passedBy.get(loadout.member)!.set(level.id, ranCode.slice(0, MAX_CODE_LENGTH));
      programs.refresh();
    }
    map.setCleared(clearedHere());
    if (isFirst) settlePotions(result.drunk, loadout);
    storeSave(progress());
    const skill = prize === 'skill' ? level.questChest!.learn : null;
    if (gains.length || skill) showMessage(`${OUTCOMES.won}${gains.length ? `得到 ${gains.join('、')}。` : ''}${skill ? `學會「${SKILLS[skill].name}」！` : ''}`, true);
    else if (hunting && !bounty) showMessage(`${OUTCOMES.won}還沒輪到這一次討伐，不算次數。`, true); // 由測試工具直接進來
    $('to-map').hidden = false;
    $('replay-outro').hidden = !level.outro;
    // 測試場沒有過關獎勵，打開寶箱才顯示
    if (isFirst && (clear || bounty || quest || chestGold || coinGold || perfectGold)) {
      const { outro } = level;
      if (prize) await openQuestChest(prize);
      else if (outro && (level.questChest || clear?.first || treasure?.first || bounty?.first)) {
        if (clear?.first && level.joins) await withGuest(() => offerJoin(outro, level.joins!));
        else if (treasure?.first && level.spring) await takeSpringGift(treasure.item, outro);
        else await talk(outro);
      }
      if ($('level-screen').hidden) return endScene(); // 對話途中離開了
      $('level-screen').inert = $('dev-tools').inert = true;
      const next = nextPlace();
      reward.open({ levelName: level.name.replace(/（.*）$/, ''), objective: level.objective, clear: clear && hadIt ? { ...clear, first: false } : clear, perfectGold, entries, ...(skill && { learned: { name: SKILLS[skill].name, icon: imageUrls[jobImage(skill)]!, note: '勇者的招式' } }), job: loadout.job, treasure, chestGold, coinGold, totalGold: loadout.gold, ...(quest && { note: QUEST_NOTES[quests.stateOf(level.id)] }), next: clear && level.id === GOLEM_LEVEL ? '前往塔頂' : (!clear && !bounty && !quest) || !next ? null : quest ? '回到城堡' : isIndoors(level.id) ? '回到村莊' : next.place === 'hunt' ? '下一次討伐' : hunting ? '回村莊回報' : next.place && next.place !== 'cellar' ? `前往${next.name}` : '下一關' });
    }
  }
  if (result.error) {
    audio.play('error');
    audio.speak('voice_error', 0.4);
  }
  if (result.error || result.outcome === 'running') audio.music('level');
  else {
    void audio.jingle(result.outcome === 'won' ? 'clear' : 'fail', 'level');
    if (result.outcome === 'won') audio.speak('voice_clear', 1.5);
    else if (!cues.some(cue => cue.reply)) audio.speak('voice_retry', 1.5);
  }
}

/** 倒下後的畫面：說明怎麼做，按「再試一次」回到開始的樣子，程式碼不變 */
function showFallen(): void {
  $('fallen').querySelector('h2')!.textContent = result?.outcome === 'timeUp' ? '時間到了' : `${loadout.jobInfo.name}${result?.outcome === 'fell' || fellInTrap() ? '掉下去' : '倒下'}了`;
  const tip = $('message').textContent!.replace(/^[^。！]*倒下了[。！]/, '');
  // 魔法師第一次打不贏魔像，按下去小妖精就來；之後只提醒去找廚娘
  const stuck = level.id === GOLEM_LEVEL && loadout.member === 'mage' && !loadout.trial && !loadout.owns(LIGHTNING);
  helpComes = stuck && !events.has(TOLD.help) && !events.has(TOLD.praise);
  $('fallen-tip').textContent = `${tip || '看看敵人什麼時候出手，再改改程式。'}${stuck && !helpComes ? `\n${lightning.help.again}` : ''}${loadout.member === 'hero' && panel.hasHints ? '\n可以到遊戲設置看看女神提示。' : ''}`;
  // 放在另一半，不擋住倒下的人
  $('fallen').classList.toggle('low', timeline.at(position).find((e) => e.kind === 'hero')!.y < 3);
  $('fallen').hidden = false;
}
let helpComes = false;
$('fallen-retry').onclick = () => {
  previewKnownTraps = true;
  $('fallen').hidden = true;
  position = 0;
  editor.showError(null);
  editor.highlight(0);
  if (helpComes) {
    helpComes = false;
    void askForHelp();
    return;
  }
  editor.view.focus();
};

function setPlaying(on: boolean): void {
  endScene();
  playing = on;
  if (on) $('fallen').hidden = true;
  showRunButton();
}
/** 停在目前的畫面；下一次按「執行」從頭執行 */
function halt(): void {
  steppingCode = null;
  setPlaying(false);
}

/** 從頭播放；逐格時只播第一個動作 */
function play(): void {
  audio.hush();
  position = 0;
  hand.restart();
  steppingCode = speed.isStep ? editor.code : null;
  nextCue = 0;
  playOn(initialSteps || 1);
}
/** 從目前位置播下去，逐格時播到這個動作結束 */
function playOn(count = 1): void {
  const first = speed.isStep ? steps.findIndex(tick => tick > position) : -1;
  playUntil = first < 0 ? timeline.lastTick : steps[first + count - 1] ?? timeline.lastTick;
  setPlaying(true);
  audio.music(level.enemies.length > 0 ? level.music ?? 'battle_light' : 'level');
  showMessage('');
  if (speed.isStep) advancePlayback(playUntil);
}

/** 停止與執行共用同一個位置：執行或播放中為「停止」，其他時候為「執行」 */
function showRunButton(): void {
  const active = (busy && stepTimer === undefined) || (playing && !speed.isStep);
  $('stop-here').hidden = !playing || speed.isStep;
  if (buttons.run.hidden === active) return;
  const [shown, gone] = active ? [buttons.stop, buttons.run] : [buttons.run, buttons.stop];
  const focused = document.activeElement === gone;
  shown.hidden = false;
  gone.hidden = true;
  if (focused) shown.focus();
}

function setBusy(on: boolean): void {
  busy = on;
  if (on) showRunButton(); // 按鈕可以按的時候才接得到鍵盤焦點，因此先換再停用
  savePanel.setBusy(busy);
  buttons.run.disabled = busy && stepTimer === undefined;
  buttons.speed.disabled = buttons.reset.disabled = buttons.check.disabled = levelSelect.disabled = $<HTMLButtonElement>('try-shop').disabled = $<HTMLButtonElement>('back').disabled = busy;
  buttons.stop.disabled = false;
  showRunButton();
}

/** 倒下時是關機的敵人 */
const machinesIn = ({ enemies }: LevelData) => new Set(enemies.filter((e) => e.look && enemyInfo(e.look).stays).map((e) => e.id));
/** 重擊會砸地的敵人 */
const slammersIn = ({ enemies }: LevelData) => new Set(enemies.filter((e) => e.look && 'slam' in enemyInfo(e.look).animations).map((e) => e.id));
/** 時間軸上標出每座石台停靠的時刻；沒有石台時清空 */
function showStops(platforms: { tick: number; cell: Cell }[][]): void {
  const marks = $('seek-marks');
  marks.hidden = !platforms.length;
  marks.replaceChildren(...platforms.flatMap((stops, i) => stops.map(({ tick, cell: [x, y] }) => {
    const mark = document.createElement('i');
    mark.textContent = String(i + 1);
    mark.style.left = `${(tick / timeline.lastTick) * 100}%`;
    mark.style.top = `${i * 12}px`;
    mark.style.background = PLATFORM_COLORS[i % PLATFORM_COLORS.length]!;
    mark.title = `第 ${tick / TICKS_PER_SECOND} 回合：石台 ${i + 1} 停在 (${x}, ${y})`;
    return mark;
  })));
}

/** 巨石跟在後面滾；敵人都倒下後還留在原地就被壓扁，包含沒有任何動作的迴圈 */
function withBoulder(done: RunResult): RunResult {
  const { stalled, ...rolled } = rollBehind(done.frames, done.commands, done.totalTicks, done.outcome === 'won', done.status === 'stepLimit');
  return { ...done, ...rolled, ...(stalled && { stalled, error: null, outcome: 'caught' as const }) };
}

/** 從頭播放執行的結果；setup 為執行時的關卡 */
function showResult(next: RunResult, setup: LevelData): void {
  previewKnownTraps = false;
  result = next;
  played = setup;
  rememberTraps(result);
  const { gearChest, goal } = setup;
  timeline = new Timeline(result.frames, result.totalTicks + lingerTicks(result), { won: result.outcome === 'won', gearGoal: gearChest && [goal.x, goal.y] });
  show = new BattleShow(timeline);
  alarmAt = timeline.events.find((e) => e.kind === 'alarm')?.tick ?? null;
  alarmShown = false;
  const stops = (setup.platforms ?? []).map((p) => stopsOf(p, result!.totalTicks, alarmAt));
  cues = soundCues(timeline, { speaker:loadout.job, password:typeof setup.win==='object' ? setup.win.say : undefined, machines: machinesIn(setup), slammers: slammersIn(setup), platforms: stops.flat().filter((s) => s.kind === 'leave').map((s) => s.tick) });
  showStops(stops.map((list) => list.filter((s) => s.kind === 'arrive')));
  seek.max = String(timeline.lastTick);
  steps = stepEnds(result.frames, result.commands, result.totalTicks, timeline.lastTick);
  seek.disabled = false;
  fresh = true;
  play();
}

buttons.run.onclick = async () => {
  if (busy || playing) {
    if (busy && stepTimer !== undefined) initialSteps++;
    return;
  }
  if (steppingCode !== null && steppingCode === editor.code) return playOn();
  halt();
  if (speed.isStep) {
    initialSteps = 1;
    stepTimer = window.setTimeout(() => {
      stepTimer = undefined;
      showRunButton();
      buttons.run.disabled = true;
    }, 600);
  }
  setBusy(true);
  seek.disabled = true;
  foeCard.close();
  audio.hush();
  editor.showError(null);
  editor.highlight(0);
  showMessage('');
  try {
    if (level.strictLines) {
      const lines = await runner.count(editor.code);
      if (lines !== null && lines > level.maxLines!) return showMessage(level.failTips!.maxLines!.replace('{max}', String(level.maxLines)).replace('{lines}', String(lines)));
    }
    const setup = prepared();
    ranCode = editor.code;
    const done = await runner.run(editor.code, setup, loadout.gear);
    // 寫太長時照常播放，但到出口前會被追上；程式有錯時先看錯誤
    const tooLong = !done.error && !level.strictLines && isTooLong(level, done.lines ?? 0);
    showResult(tooLong ? { ...done, ...(level.chaser !== false && chase(done.frames, done.totalTicks, done.outcome === 'won', level.chaser)), outcome: 'caught' } : level.chaser === 'boulder' ? withBoulder(done) : done, setup);
  } catch (e) {
    showMessage(e instanceof RunStoppedError ? `${e.message}正在重新準備 Python…` : `執行環境發生問題：${(e as Error).message}`);
    await runner.ready;
    if (e instanceof RunStoppedError) showMessage(`${e.message}可以修改後再執行。`);
    void showLines();
    seek.disabled = !result;
  } finally {
    clearTimeout(stepTimer);
    stepTimer = undefined;
    initialSteps = 0;
    setBusy(false);
  }
};
buttons.stop.onclick = () => {
  audio.hush();
  if (busy) return runner.stop('user');
  halt();
  audio.music('level');
};
/** 角色資料頁看不到「停止」，播放時在那一頁另外放一顆 */
$('stop-here').onclick = () => {
  buttons.stop.click();
  document.querySelector<HTMLElement>('#page-hero .to-code')!.focus();
};
/** 程式碼與關卡都回到最初的樣子，不再詢問；接著按 Ctrl+Z 可以找回程式碼 */
buttons.reset.onclick = () => {
  audio.hush();
  audio.music('level');
  restart();
  editor.code = starterOf(level, isFormal(level.id) ? loadout.member : 'hero');
  editor.view.focus();
};
/** 換速度後回到最初並停下，要再按一次「執行」 */
const speed = new SpeedButton(buttons.speed, $('speed-hint'), () => {
  if (pythonReady) $('run-label').textContent = speed.isStep ? '逐格' : '執行';
  if (!result) return;
  audio.hush();
  halt();
  position = 0;
  editor.showError(null);
  showMessage('');
});
seek.oninput = () => {
  previewKnownTraps = false;
  $('fallen').hidden = true;
  audio.hush();
  // 逐格時從拖到的地方接著走；其他速度只供查看，再按「執行」從頭開始
  if (steppingCode === null) halt();
  else setPlaying(false);
  position = Number(seek.value);
  nextCue = cues.findIndex((c) => c.tick > position);
  if (nextCue < 0) nextCue = cues.length;
};

let bootMs = 0;
let loadMs = 0;
let report = '';

function environment(): Record<string, unknown> {
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  return {
    瀏覽器: navigator.userAgent, 網址: location.origin, 安全內容環境: isSecureContext, 跨來源隔離: crossOriginIsolated,
    處理器執行緒: navigator.hardwareConcurrency, 螢幕: `${screen.width}×${screen.height}，像素比 ${devicePixelRatio}`,
    WebGL2: gl && info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : Boolean(gl),
    首次可執行毫秒: Math.round(loadMs), Python啟動毫秒: Math.round(bootMs),
  };
}

buttons.check.onclick = async () => {
  if ($('level-screen').hidden) enterLevel(); // 編輯器要在畫面上才能檢測
  if ($('level-screen').hidden) return;
  halt();
  setBusy(true);
  buttons.stop.disabled = true;
  $('results').replaceChildren();
  $('summary').textContent = '檢測中…';
  const addRow = (r: CheckResult) => {
    const row = $<HTMLTableSectionElement>('results').insertRow();
    row.dataset.check = r.id;
    row.className = r.passed ? 'passed' : 'failed';
    for (const text of [r.passed ? '通過' : '未通過', r.title, r.detail]) row.insertCell().textContent = text;
  };
  const results = await runChecks({ runner, level: testLevel, sprite, editor, bootMs, onResult: addRow });
  const passed = results.filter((r) => r.passed).length;
  $('summary').textContent = `${results.length} 項中通過 ${passed} 項`;
  report = JSON.stringify({ 時間: new Date().toISOString(), 環境: environment(), 結果: results }, null, 2);
  $('results').dataset.report = report;
  buttons.save.disabled = false;
  setBusy(false);
};
buttons.save.onclick = () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([report], { type: 'application/json' }));
  link.download = 'Python冒險_本機檢測結果.json';
  link.click();
  URL.revokeObjectURL(link.href);
};

// ── 測試模式 ──

if (!TEST_TOOLS) { // 給學生的版本：下方什麼都不顯示；還沒備妥時，執行按鈕寫著「準備中…」
  $('tools').hidden = true;
  $('dev-tools').hidden = true;
  $('tools').querySelector('summary')!.firstChild!.textContent = '';
}
let jumped = false;
if (TEST_TOOLS) {
  const { village } = towns;
  const elder = village.places.flatMap((p) => p.rules).find((r) => r.event === 'village-elder')!;
  const world: JumpWorld = { route, levels, companions, isWalked, isBarred, whyNot: (id, job) => (isOwnFight(id, job) ? ownFightText(job) : null), quests: quests.data, village: { events: [village.arrival!.event, 'village-elder'], gifts: [elder.gift!.item], bounty: village.places.flatMap((p) => p.rules).find((r) => r.event === HUNT.paid)!.gold!.amount } };
  const jumpTo = ({ to, ...who }: Jump) => {
    const place = placesOf(world).find((p) => p.id === to)!;
    applyProgress(parseSave(serialize(saveAt(world, place, who)), levels));
    storeSave(progress());
    map.moveTo(place.node);
    showMap(place.node);
    if (place.id === ENDING) showEnding();
    else if (place.level && quests.has(place.level.id)) void enterQuest(place.level.id);
    else if (place.level && stageOf(place.level.id)) enterRoad(stageOf(place.level.id));
    else if (place.level) {
      setDestination(place.level); // 村長家裡的關卡，地圖上沒有自己的位置
      enterLevel();
    }
    else if (place.scene === 'door-shut') showTown('village', false); // 從地圖再進來一次，門就開了
    else enterHere();
    if (to === 'tavern') showTavern();
  };
  new TestPanel(world, JOBS, [...villagers.people, { id: 'elder', name: '村長（閒聊）' }, { id: 'king', name: '國王（閒聊）' }], {
    timesOf: (id) => talks.get(id) ?? 0,
    setTimes: (ids, times) => {
      for (const id of ids) talks.set(id, times);
      storeSave(progress());
    },
    jump: (jump) => {
      storeSave(progress());
      enterTest({ ...jump, hero: heroId ?? 'hero' });
    },
    gold: () => {
      useTrial(false);
      loadout.gold += 500;
      storeSave(progress());
      applyLoadout();
      if (!$('shop-screen').hidden) showShop(false);
    },
    lightning: () => {
      useTrial(false);
      loadout.gain(LIGHTNING);
      loadout.equipFor('mage', LIGHTNING, 'off');
      storeSave(progress());
      applyLoadout();
      if (!$('castle-screen').hidden) townScreens.castle.refresh();
    },
    clear: () => {
      if (busy || $('level-screen').hidden) return;
      halt();
      const setup = prepared();
      const skipped = new World(setup, loadout.gear);
      skipped.finish();
      ranCode = editor.code;
      const { frames, commands, opened, picked, drunk, outcome, tick } = skipped;
      showResult({ status: 'ended', error: null, lines: 0, trace: [], frames, commands, prints: [], opened, picked, drunk, outcome, totalTicks: tick, wallMs: 0 }, setup);
    },
  });
  const jump = testing && takeJump();
  if (jump) {
    // 先解除模態視窗，讓跳關後的提示可以取得鍵盤焦點。
    ($('welcome') as HTMLDialogElement).close();
    jumpTo(jump);
  }
  jumped = Boolean(jump);
}

function enterGame(imported?: SaveData): void {
  adventureStarted = true;
  if (imported) {
    applyProgress(imported);
    storeSave(progress());
    openGame(furthest());
  } else if (!jumped) openGame();
  requestAnimationFrame(render);
}
if (jumped) {
  enterGame();
} else {
  await Promise.all(Array.from($('welcome').querySelectorAll('img'), image => image.decode()));
  welcome(text => parseSave(text, levels), enterGame, Boolean(heroId));
  audio.autoplay('world');
}
try {
  const boot = await runner.start(new URL('runtime/', document.baseURI).href);
  bootMs = boot.bootMs;
  loadMs = performance.now();
  $('status').textContent = `Python ${boot.pythonVersion} 已就緒`;
  $('run-label').textContent = speed.isStep ? '逐格' : '執行';
  pythonReady = true;
  void showLines();
  setBusy(false);
} catch (e) {
  $('status').textContent = `Python 載入失敗：${(e as Error).message}`;
  $('run-label').textContent = '未就緒';
  $('boot-failed').hidden = false;
}
