/**
 * 確定性遊戲世界（可行性驗證用的最小版本）。
 *
 * - 不依賴瀏覽器、Python、時鐘或亂數；相同關卡與相同指令必得相同結果。
 * - 時間只由「會花時間的指令」推進，每推進一刻（tick）所有角色一起更新。
 *   因此指令返回時，世界已是動作完成後的狀態，學生接著查詢就會得到新值。
 * - 每刻只記錄有變動的角色，供畫面播放。
 */
import { EMPOWER, POTIONS, STEALTH_TURNS, FREEZE_TURNS, HEAL, LIGHT_RANGE, SKILLS, SMOKE_BOMB, WARCRY, type SkillId, type SkillRule, type PotionId, type Potions } from './skills.ts';

import { platformAt, type Platform } from './platforms.ts';

export const TICKS_PER_SECOND = 20; // 候選值，尚未定案

// ── 時間：1 回合為 1 秒，每個動作都是半回合的倍數（使用者 2026-12-24 裁決） ──
const TURN_TICKS = TICKS_PER_SECOND;
const HALF_TURN = TURN_TICKS / 2;
/** 直走一格；斜走一格為兩倍。勇者與敵人相同 */
const STEP_TICKS = HALF_TURN;
/** 往前衝到最遠、撞上東西的時刻 */
export const BUMP_TICK = STEP_TICKS / 2;
const ATTACK_TICKS = HALF_TURN;
const ATTACK_HIT_TICK = 5;
const SAY_TICKS = TURN_TICKS;
/** 用鑰匙打開寶箱（暫定） */
const OPEN_TICKS = TURN_TICKS;
/** 射箭：拉弓後放箭，之後收弓 */
const SHOOT_TICKS = TURN_TICKS;
const RELEASE_TICK = HALF_TURN;
/** 箭與火球每刻飛幾格 */
const FLIGHT_SPEED = 2;
const flightTicks = (cells: number) => Math.max(1, Math.ceil(cells / FLIGHT_SPEED));
/** 發現勇者後先愣住多久才追 */
const ALERT_TICKS = HALF_TURN;
const ENEMY_DAMAGE = 5;
/** 可視距離與近戰距離，皆為水平格數加垂直格數。敵人一律看 6 格，勇者可由裝備增加 */
export const SIGHT_RANGE = 6;
/** 在迷霧裡，沒照亮的地方只看得到幾格（暫定） */
export const FOG_SIGHT = 2;
const MELEE_RANGE = 1;

// ── 跳躍：蹲低 → 離地 → 落地，只有離地期間能閃避 ──
const JUMP_CROUCH_TICKS = 5;
const JUMP_LAND_TICKS = 5;
const JUMP_HEIGHT = 0.7; // 地圖格，只影響畫面
const JUMP_RANGE = 3;

export type Shoes = 'normal' | 'upgraded' | 'special';
/** 三種跳躍：哪些鞋能用、離地幾刻、消耗多少魔力 */
const JUMPS: Record<'jumpForward' | 'jumpPosition' | 'jumpHere', { shoes: Shoes[]; needs: string; airTicks: number; mana: number }> = {
  jumpForward: { shoes: ['normal', 'special'], needs: '皮鞋或彈力鞋', airTicks: 10, mana: 0 },
  jumpPosition: { shoes: ['upgraded'], needs: '飛翔鞋', airTicks: 10, mana: 5 },
  jumpHere: { shoes: ['special'], needs: '彈力鞋', airTicks: 20, mana: 0 },
};

/**
 * 敵人的攻擊方式，只打得到相鄰的勇者；activeTicks 為出招後幾刻內有效。
 * instant：瞬間攻擊，抓準時機即可躲過。
 * lasting：持續攻擊；留在相鄰格時只有離地較久的彈力鞋能躲過，其他鞋要離開相鄰格。
 */
const ENEMY_ATTACKS = { instant: 1, lasting: HALF_TURN };
const STRIKE_TICKS = HALF_TURN;
/** 敵人的攻擊速度只有這四種（使用者 2026-12-24 裁決）：出招前預備多久、出招後休息多久。有破綻時，休息接在破綻之後 */
export const ENEMY_SPEEDS = {
  normal: { prepareTicks: TURN_TICKS, restTicks: TURN_TICKS },
  strong: { prepareTicks: TURN_TICKS, restTicks: HALF_TURN },
  boss: { prepareTicks: HALF_TURN, restTicks: HALF_TURN },
  extreme: { prepareTicks: HALF_TURN, restTicks: 0 },
};
/** 蓄力重擊的預備與休息（暫定） */
export const CHARGE = { prepareTicks: TURN_TICKS * 2, restTicks: TURN_TICKS * 1.5 };
const NOTE_TICKS = 14;

// ── 破綻與格擋 ──
/** 攻擊被跳起閃過時露出破綻，期間不能行動，受到的傷害加倍 */
const OPENING_TICKS = TURN_TICKS;
const OPENING_DAMAGE_RATE = 2;
/** 格擋成功後停頓，期間受到正常傷害 */
const BLOCK_STAGGER_TICKS = HALF_TURN;
const BLOCK_RAISE_TICKS = 2; // 候選值：舉盾 0.1 秒後才擋得住
const BLOCK_HOLD_TICKS = 28; // 沒有攻擊時，連同舉起共 1.5 回合

/** 職業與裝備加總後的能力 */
export interface Gear {
  /** 不填時用關卡檔的生命 */
  health?: number;
  mana: number;
  /** 近戰攻擊力 */
  attack: number;
  defense: number;
  /** 弓和箭都拿著才能射擊 */
  arrow: { damage: number; range: number } | null;
  /** 看得到幾格 */
  sight: number;
  shoes: Shoes | null;
  shield: boolean;
  /** 卷軸與職業技能 */
  skills: SkillId[];
  /** 看得見對方設置的陷阱（盜賊） */
  trapSense: boolean;
  /** 帶了幾把鑰匙 */
  keys: number;
  /** 各種藥水與煙霧彈帶了幾個 */
  potions: Potions;
  /** 會丟煙霧彈（盜賊） */
  bomber: boolean;
  /** 帶著魔法書：書裡的魔法省魔力 */
  spellbook: boolean;
}
const BASE_GEAR: Gear = { mana: 20, attack: 10, defense: 0, arrow: null, sight: SIGHT_RANGE, shoes: null, shield: false, skills: [], trapSense: false, keys: 0, potions: { health: 0, mana: 0 }, bomber: false, spellbook: false };

export type Direction = 'right' | 'left' | 'up' | 'down';
const DELTA: Record<Direction, readonly [number, number]> = {
  right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1],
};

/** 地形規則；各關可在關卡檔的 obstacles 改寫，數值皆為暫定 */
export interface TerrainRule {
  /** pass：可以通過；hold：掉進去後要跳躍才能離開；block：不能通過 */
  /** fall：不能站，腳下沒有石台就掉下去 */
  enter: 'pass' | 'hold' | 'block' | 'fall';
  /** 走進或跳進這一格扣多少生命；不能通過的地形則是每撞一次扣一次 */
  damage: number;
  /** 觸發一次後失效，變成普通地面 */
  once?: boolean;
  /** 走不過去時，勇者頭上顯示的提示 */
  hint?: string;
}
export type Obstacle = '#' | '!' | 'o' | '^' | '*' | '~' | 'v';
const GROUND: TerrainRule = { enter: 'pass', damage: 0 };
const OBSTACLES: Record<Obstacle, TerrainRule> = {
  '#': { enter: 'block', damage: 0, hint: '前面被擋住了' },
  '!': { enter: 'block', damage: 10, hint: '好痛！牆上有刺' },
  'o': { enter: 'hold', damage: 20, hint: '掉進坑洞了，要跳躍才能離開' },
  '^': { enter: 'pass', damage: 20, once: true },
  '*': { enter: 'pass', damage: 10 },
  '~': { enter: 'block', damage: 0, hint: '前面是水，過不去' },
  'v': { enter: 'fall', damage: 0 },
};
/** 魔法書裡的魔法：技能在哪一個函式裡施放，以及寫了幾行 */
export interface Spell { name: string; lines: number }
export const SPELL = { lines: 4, manaRate: 0.8, tooLong: '魔法書只寫得下 4 行' };
/** 寶箱不論有沒有打開都擋路，但不遮住視線，也可以跳過去 */
const CHEST: TerrainRule = { enter: 'block', damage: 0, hint: '寶箱擋在前面' };
/** 一格最多站幾個敵人（使用者 2026-12-24 裁決）；勇者不和敵人同格 */
const CELL_CAPACITY = 4;
/** 掉進坑洞的深度（地圖格）；走進坑洞的最後幾刻往下掉，不另外花時間 */
const PIT_DEPTH = 0.35;
const FALL_TICKS = 4;
/** 掉下深谷：幾刻後這次就結束，掉多深（地圖格） */
const DROP_TICKS = HALF_TURN;
const DROP_DEPTH = 3;

export interface ChestData {
  id: string; x: number; y: number;
  /** 裡面有多少金幣；不填為一般寶箱的數量 */
  gold?: number;
  /** 放在牆上的壁龕裡，只影響外觀：true 為城堡的，tower 為魔法塔的 */
  niche?: true | 'tower';
  /** 魔法鎖：鑰匙打不開，只能解除 */
  lock?: 'magic';
  /** 只影響外觀：存錢筒 */
  look?: 'piggy';
  /** 第一次打開時得到的裝備 */
  item?: string;
  /** 打開時響起警報。每次執行都要重新打開，以前拿過的不再給 */
  alarm?: true;
  /** 隱藏寶箱：用探知術找到才現身，現身前程式找不到、也打不開 */
  hidden?: true;
}

/** hidden：隱藏錢袋，用探知術找到以前畫面上只有閃光，走過去也撿不到 */
export interface Coin { x: number; y: number; gold: number; hidden?: true }
/** 對話的一句：說話者與台詞。說話者是敵人代號、hero、goblin（追兵）或 *（旁白） */
export type Line = [speaker: string, text: string, code?: string];
/** 開場的一個步驟：一句話、角色同時走到指定的格子，或頭上跳出「！」 */
export type SceneStep = Line | { move: Record<string, Cell> } | { alert: string[] } | { act: QuestAct | SpringAct | EndingAct };
/** 結局派對的演出：治療的光落在國王身上，見 ui/ending-screen.ts */
export type EndingAct = 'heal';
/** 精靈之泉的演出：把裝備送到手上、飛走 */
export type SpringAct = 'spring' | 'away';
/** 任務寶箱的演出，見 ui/rescue.ts：晃一下、打開、小妖精飛出來、女神的光、學會招式、飛走；gold 為打開金幣寶箱 */
export type QuestAct = 'stir' | 'open' | 'fairy' | 'light' | 'learn' | 'leave' | 'gold';
/** 精靈之泉：(x, y) 為背景圖中水面中央（地圖格，可以有小數），front 為接裝備時站的地方。演出見 ui/spring-gift.ts */
export interface Spring { x: number; y: number; front: Cell }
/** 牆邊的彩色任務寶箱：打贏後上場的人走到 front 打開。job 第一次打贏時演出劇情、學會招式；其他職業第一次打贏時是一箱金幣。兩份分開記錄 */
export interface QuestChest {
  x: number; y: number; front: Cell; ceremony: Cell;
  job: string; learn: SkillId;
  /** 看過劇情、拿過金幣各記成哪個事件 */
  seen: string; paid: string;
  gold: number;
  /** 還沒看過劇情時的開場，以及兩種寶箱打開時的對話 */
  intro: SceneStep[]; outro: SceneStep[]; goldOutro: SceneStep[];
}

/** 走到人物旁邊說對密語就過關；太遠或說錯時，對方回答的話 */
export interface Password { say: string; far: string; wrong: string }
export interface Question { say: Line[]; yes: string; no: string }

export interface LevelData {
  id: string;
  name: string;
  /** 整張背景圖的檔名；有背景時不畫格子與終點圈 */
  background?: string;
  /** 背景上緣預留幾格給人物與血條，僅影響畫面。 */
  topInset?: number;
  /** 背景只有草地：可以走的格子畫上淡淡的踏點，障礙物與出口由程式畫上去。goal 為只畫出口；things 為畫出口、陷阱與坑洞 */
  marks?: boolean | 'goal' | 'things';
  /** 每列一個字串：. 地面、# 牆等高的障礙物、! 帶刺的牆、o 坑洞、^ 陷阱、* 荊棘、~ 水面、v 深谷；只有 # 和 ! 會遮住視線、不能跳過 */
  tiles: string[];
  /** 敵方藏起來的陷阱；找出來或踩到之前，畫面上看不到，勇者也不會避開。盜賊一開始就看得見 */
  hiddenTraps?: [number, number][];
  /** 致命陷阱放在地板上。中立一開始就標明，敵方需發現。 */
  fatalTraps?: {cell: Cell; side: 'enemy' | 'neutral'}[];
  /** 上次執行時踩過的隱藏陷阱，這次先標示出來 */
  knownTraps?: [number, number][];
  /** 寶箱：額外獎勵，過關時才得到，每個只能得到一次 */
  chests?: ChestData[];
  /** 地上的金幣：踏進格子就撿起，過關才得到，每一枚只給一次 */
  coins?: Coin[];
  /** 以前過關時撿過的金幣，不再出現 */
  takenDrops?: string[];
  takenCoins?: Cell[];
  /** 最多寫幾行程式，註解與空行不算；超過會被追上，見 chase.ts */
  maxLines?: number;
  /** 來回移動的石台，可以站在深谷上 */
  platforms?: Platform[];
  /** 這個寶箱沒打開以前，出口是關著的 */
  guardedChest?: string;
  goalLock?: string;
  /** 太多行時不開始執行，也不演出追逐；maxLines 的提示可用 {max}、{lines} */
  strictLines?: true;
  /** 只有這個職業能上場 */
  only?: string;
  /** 一開場警報就響著：畫面邊緣慢慢泛紅 */
  alarmed?: true;
  /** 警報燈的位置（地圖格，圖的中心） */
  lamps?: Cell[];
  /** 身上沒有煙霧彈時，進關前提醒 */
  smokeTip?: Line[];
  /** 沒有對應的裝備也列在清單的指令 */
  shows?: string[];
  /** 技能說明的「如果」只寫 if，先不提 else */
  plainIf?: true;
  /** 省略時由哥布林追逐，boulder 改為巨石，false 只提示 */
  chaser?: false | 'boulder';
  /** 還沒教、先不列在提示清單的指令；steps 表示不提「可填格數」。學生自己寫仍然有效 */
  hidden?: string[];
  /** 開場與過關後的對話 */
  intro?: SceneStep[];
  /** 開場演出開始時的位置；演出結束或略過後，一律回到關卡檔的起始位置 */
  introStart?: Record<string, Cell>;
  outro?: Line[];
  outroEnter?: { from: Cell; to: Cell };
  /** 第一次過關、說完 outro 後，問要不要讓這個人加入 */
  joins?: { job: string; yes: string; no: string; accepted: Line[]; declined: Line[] };
  /** 對話裡的勇者一律是勇者本人；寫職業時，只有這些人上場時才是 */
  heroSpeaks?: true | string[];
  /** 特定情況的失敗提示 */
  /** 倒下時的提示，下面再加上場職業的一句 */
  defeatHint?: string;
  failTips?: { maxLines?: string; /** 敵人都倒下後還留在原地，被巨石壓扁 */ stalled?: string; bigFirst?: string; spread?: string; /** 第一次、之後每次倒下的提示 */ lost?: [first: string, later: string] };
  /** 第一次過關的獎勵；沒寫金幣時用 items.json 的 clearGold，items 為裝備代號。只在正式關卡有效 */
  reward?: { gold?: number; items?: string[] };
  /** 各職業第一次用自己過關得到的專用裝備，不分這一關以前有沒有領過獎勵 */
  jobReward?: Partial<Record<string, string>>;
  /** 出口的紅色裝備寶箱，走到就過關並打開；整份進度只給一次。只在正式關卡有效 */
  /** was：改版以前裝的東西，那時過關的舊存檔繼續擁有 */
  gearChest?: { items?: string[]; keys?: number; keepsake?: string; was?: string[] };
  /** 裝備寶箱以前打開過了 */
  gearOpened?: boolean;
  /** 這一關要用、由前一關寶箱得到的東西：空著的欄位會自動穿上；跳關進來而沒有時補上 */
  uses?: { items?: string[]; keys?: number };
  questChest?: QuestChest;
  /** 第一次用自己過關時，jobReward 由泉水裡的小妖精送來 */
  spring?: Spring;
  /** 不同職業上場時，換掉起始程式與提示；moreHints 接在原本的提示後面，倒下時也一次說一句，learned 為學會這個招式以後改用的提示 */
  byJob?: Partial<Record<string, { /** 有這件道具時，另外加上的提示；倒下時只用這幾句 */ having?: { item: string; moreHints: string[] }; starterCode?: string; hints?: string[]; moreHints?: string[]; learned?: { skill: SkillId; hints: string[] } }>>;
  /** 以前過關時打開過的寶箱 */
  openedChests?: string[];
  /** 整關有迷霧 */
  fog?: boolean;
  /** 這一關的障礙效果，只寫要改的項目，其餘用預設值 */
  obstacles?: Partial<Record<Obstacle, Partial<TerrainRule>>>;
  hero: { x: number; y: number; health: number };
  enemies: {
    id: string; name: string; alias?: string; health: number;
    /** 用哪一種角色圖，不填為史萊姆 */
    look?: 'slime' | 'slime_blue' | 'goblin' | 'goblin_strong' | 'goblin_big' | 'goblin_big_pants' | 'goblin_archer' | 'troll' | 'thief' | 'golem_mini' | 'golem';
    /** 拿弓的敵人：和勇者同排或同列、幾格內沒有牆擋住才射箭；休息時會退開 */
    bow?: { range: number };
    /** 大隻的敵人，倒下時的提示依此判斷，見 fail-tips.ts */
    big?: boolean;
    /** 畫面上再放大幾倍 */
    scale?: number;
    /** 巡邏的轉折點；會追擊的敵人守在第一點 */
    patrol: [number, number][];
    /** 看到勇者就追上去攻擊，追丟後走回原位 */
    chase?: boolean;
    attack?: keyof typeof ENEMY_ATTACKS; damage?: number; defense?: number;
    /** 攻擊速度，不填為一般 */
    speed?: keyof typeof ENEMY_SPEEDS;
    /** 倒下時掉落的錢袋有多少金幣；過關時才得到 */
    drop?: number;
    /** 和錢袋一起掉下來的紀念品，見 items.json 的 keepsakes；過關時得到 */
    dropItem?: string;
    /** 蓄力重擊：每幾次一般攻擊後使出一次，以及造成的傷害 */
    charge?: { after: number; damage: number };
    /** 丟煙霧彈躲起來：生命降到 at 的各個數字時各一次，下次退開時消失，最多 turns 回合，走回來後第一刀加強 */
    smoke?: { at: number[]; turns: number; damage: number; lines: string[]; hit: string };
    /** 生命見底時坐下認輸，不會倒下消失 */
    surrender?: boolean;
    /** 躲著攻擊時不會一下就倒，只受兩倍傷害；有蓄力重擊的頭目都是這樣 */
    sneak?: 'double';
  }[];
  goal: { x: number; y: number };
  /** defeat：打倒所有敵人就過關，不用走到出口，畫面上也不畫出口；reach：走到出口就過關，不用打倒敵人。沒寫就是兩樣都要 */
  win?: 'defeat' | 'reach' | Password;
  /** 不會打鬥的人，站在格子上擋路；giving 為把東西交給勇者的圖 */
  npc?: { id: string; name: string; x: number; y: number; image: string; giving: string; face: string };
  /** 過關時生命全滿，另外得到的金幣；每關一次，之後重玩也能補領 */
  fullHealthBonus?: number;
  /** 沒帶鑰匙時，進關前的提醒 */
  keyTip?: Line[];
  /** 沒穿上這件道具就進來時，開場的第一句換成這句 */
  unready?: { item: string; line: Line };
  /** 最好先準備的招式：還沒有這件道具（missing）或沒穿上（packed）時，進關前先問；直接進去就用 without 的開場與起始程式 */
  wants?: { skill?: SkillId; grants?: 'loop'; item: string; missing: Question; packed: Question; without?: { intro: SceneStep[]; starterCode: string } };
  /** 這一關附的藥水：先喝附的，喝完才喝自己的；沒喝完不帶走，重跑時補滿 */
  lentPotions?: Partial<Record<PotionId | 'smoke', number>>;
  /** 敵人一開始就顯示名字，學生用名字指定要打誰；生命等資料仍要「觀察」 */
  named?: boolean;
  knownEnemyIds?: string[];
  timeLimitSeconds: number;
  /** 播放時的戰鬥音樂；沒有指定時，有敵人的關卡用輕快版 */
  music?: 'battle_light' | 'battle_heroic';
  /** 畫面上的目標說明，以及逐次打開的提示 */
  objective: string;
  hints: string[];
  starterCode: string;
}

export type Action = 'idle' | 'walk' | 'jump' | 'block' | 'stagger' | 'alert' | 'prepare' | 'charge' | 'attack' | 'opening' | 'frozen' | 'shoot' | 'cast' | 'drinkHealth' | 'drinkMana' | 'say' | 'fall' | 'dead' | 'hidden' | 'surrender';

/** 畫面播放所需的角色狀態；x、y 可為小數（移動途中） */
export interface EntityState {
  id: string;
  kind: 'hero' | 'enemy';
  name: string;
  x: number;
  y: number;
  /** 離地高度（地圖格）；x、y 永遠是地面位置。大於 0 為離地，小於 0 為掉在坑洞裡 */
  height: number;
  /** 跳躍動作進度：0～2 蹲低、2～5 離地、5～7 落地，整數部分即為第幾格圖 */
  jumpPose: number;
  facing: Direction;
  action: Action;
  health: number;
  maxHealth: number;
  /** 近戰攻擊力與防禦；戰吼時攻擊力會變 */
  attack: number;
  defense: number;
  /** 只有勇者有魔力、鑰匙與藥水 */
  mana?: number;
  maxMana?: number;
  keys?: number;
  potions?: Potions;
  /** 觀察過的敵人，畫面上會列出它的資料 */
  inspected?: boolean;
  /** 敵人找不到；只有勇者有 */
  unseen?: boolean;
  /** 站在移動中的石台上：畫面上要偏移多少。x、y 是上一個停靠的格子，石台停下時才更新 */
  ride?: [number, number];
  /** 戰吼生效中 */
  boosted?: boolean;
  say: string | null;
  /** 頭上短暫顯示的戰鬥結果，例如 MISS */
  note: string | null;
}

/** 畫面要演出、但看不出角色狀態變化的事。reveal 為找到陷阱，found 為找到隱藏的錢袋或寶箱（item），sprung 為敵人踩到勇者放的陷阱，chest 為打開寶箱，gear 為過關時打開出口的裝備寶箱，smoke 為丟下煙霧彈或由煙霧中出現，coin 為撿起金幣，gold 為金額，drinkHealth、drinkMana 為喝完藥水，bump 為撞到走不過去的格子又彈回來，drop 為敵人掉落錢袋，items 為一起掉落的紀念品，reply 為人物回答的話，alarm 為警報響起，ticks 為箭與火球飛行的刻數，by 為射箭的敵人（勇者射的不寫） */
export interface WorldEvent { kind: 'found' | 'unlock' | 'taunt' | 'arrow' | 'chest' | 'gear' | 'smoke' | 'coin' | 'drinkHealth' | 'drinkMana' | 'bump' | 'drop' | 'reply' | 'alarm' | 'reveal' | 'sprung' | Exclude<SkillId, 'shield' | 'multishot'>; from: Cell; to: Cell; ticks?: number; gold?: number; item?: string; text?: string; by?: string }
/** spent：這一刻失效的陷阱 */
export interface Frame { tick: number; changed: EntityState[]; spent?: Cell; events?: WorldEvent[] }
export type Outcome = 'running' | 'won' | 'lost' | 'timeUp' | 'fell';
export interface CommandRecord { tick: number; line: number; name: string; args: unknown[] }

/** 畫面上的敵人名字。直接顯示名字的關卡，稱呼和程式要寫的名字不同時一起列出，例如「大哥布林 Bruno」 */
export const displayName = (level: Pick<LevelData, 'named'>, { id, name }: { id: string; name: string }): string => (level.named && name !== id ? `${name} ${id}` : name);

export class WorldEndedError extends Error {}
/** 訊息直接給學生看，須為繁體中文 */
export class CommandError extends Error {}

export type Cell = [number, number];
/** 施法完成當下就生效的技能；護盾與火球另外處理 */
type InstantSkill = Exclude<SkillId, 'shield' | 'fireball' | 'multishot'>;
/** 正在走的一格，由一格中央走到另一格中央 */
interface Step { from: Cell; to: Cell; ticks: number; total: number }

/** 追擊的敵人：守在原位、追向最後看到勇者的位置、走回原位 */
interface Hunt {
  mode: 'guard' | 'chase' | 'return';
  home: Cell;
  lastSeen: Cell;
  /** 發現勇者後還要愣住幾個半回合 */
  alert: number;
}

/** beside：走到目標旁邊即可；detour：可以繞路 */
interface RouteOptions { beside?: boolean; detour?: boolean }

/** 敵人射出、還在飛的箭：沿著 path 每刻前進，event 為畫面用的紀錄 */
interface Shot { enemy: Enemy; path: Cell[]; direction: Direction; passed: number; dodged: boolean; event: WorldEvent }

interface Enemy {
  state: EntityState;
  patrol: Cell[]; next: number;
  step: Step | null;
  hunt: Hunt | null;
  activeTicks: number;
  /** 冰凍到第幾刻 */
  frozenUntil: number;
  speed: (typeof ENEMY_SPEEDS)[keyof typeof ENEMY_SPEEDS];
  charge: { after: number; damage: number } | null;
  /** 未觸發的門檻，以及退擊、煙霧截止時間與第一刀的狀態 */
  smokes: number[]; duel?: { active:boolean; back:boolean; pending:boolean; until:number; ambush:boolean; used:number; taunted:boolean };
  /** 弓的射程，沒拿弓為 null；aim 為預備時瞄準的方向，之後不再改；retreated 為這次休息已退過 */
  bow: { range: number } | null; aim: Direction; retreated: boolean;
  /** 上次重擊後已出招幾次 */
  strikes: number;
  /** 從開始預備或露出破綻起經過的刻數 */
  elapsed: number;
  cooldown: number;
  /** 這次出招是否已打中或被擋下、是否曾被跳起躲過 */
  resolved: boolean; dodged: boolean;
}

/** 躲著的時候，做這些事會立刻現身；近戰攻擊打完才現身 */
const REVEALING = new Set(['shootArrow', 'castSkill', 'openChest']);
/** 還在場上、打得到：沒有倒下，也沒有躲在煙霧裡 */
const isPresent = ({ health, action, unseen }: EntityState) => health > 0 && !unseen && action !== 'hidden';
const round = (n: number) => Math.round(n * 1000) / 1000;
const cellOf = (at: { x: number; y: number }): Cell => [Math.round(at.x), Math.round(at.y)];
const gridDistance = (a: Cell, b: Cell) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
const sameCell = (a: Cell, b: Cell) => a[0] === b[0] && a[1] === b[1];
/** 是否占用這一格；走到一半時，離開和進入的兩格都算 */
const occupies = (at: { x: number; y: number }, [x, y]: Cell) => Math.abs(at.x - x) < 1 && Math.abs(at.y - y) < 1;
/** 走這一步會用到的格子；斜走時包含旁邊兩格，避免穿過牆角或其他角色 */
const cellsOfStep = ([x, y]: Cell, to: Cell): Cell[] => (x !== to[0] && y !== to[1] ? [to, [to[0], y], [x, to[1]]] : [to]);
const stepTicks = (from: Cell, to: Cell) => STEP_TICKS * gridDistance(from, to);

export class World {
  readonly level: LevelData;
  readonly gear: Gear;
  tick = 0;
  outcome: Outcome = 'running';
  readonly frames: Frame[] = [];
  readonly commands: CommandRecord[] = [];
  readonly hero: EntityState;
  private readonly enemies: Enemy[];
  /** 盾已舉好，擋得住攻擊 */
  private guarding = false;
  /** 剛才擋下攻擊的時間與方向；同一刻從同方向來的攻擊也擋得住 */
  private blocked: { tick: number; direction: Direction } | null = null;
  /** 跳躍的落點；敵人不會走進去 */
  private landing: Cell | null = null;
  /** 已失效的陷阱 */
  private readonly spent = new Set<string>();
  private justSpent: Cell | null = null;
  /** 找到的隱藏陷阱 */
  private readonly revealed = new Set<string>();
  /** 勇者放的陷阱，敵人看不到 */
  private readonly traps = new Set<string>();
  private boostUntil = 0;
  /** 這次打開的寶箱，以及有沒有用掉鑰匙 */
  readonly opened: { id: string; usedKey: boolean }[] = [];
  /** 探知術找到的隱藏寶箱與錢袋（格子） */
  private readonly found = new Set<string>();
  /** 這次撿到的金幣 */
  readonly picked: Coin[] = [];
  /** 這次喝掉的藥水與丟掉的煙霧彈 */
  readonly drunk: (PotionId | 'smoke')[] = [];
  /** 關卡附的藥水還有幾瓶 */
  private readonly lent: Record<PotionId | 'smoke', number>;
  /** 敵人到第幾刻以前都找不到勇者 */
  private unseenUntil = 0;
  /** 警報在第幾刻響起 */
  alarmAt: number | null = null;
  /** 在第幾刻掉下深谷 */
  fellAt: number | null = null;
  private fatalFall = false;
  /** 腳下的石台 */
  private riding: Platform | null = null;
  /** 忍足：走過陷阱也不會觸發 */
  private sneaking = false;
  private empowerUntil = 0;
  /** 照明放置的位置 */
  private readonly lights: Cell[] = [];
  private events: WorldEvent[] = [];
  /** 各技能到第幾刻才能再用 */
  private readonly readyAt = new Map<SkillId, number>();
  /** 這個動作期間受過傷，用來判斷施法或喝藥水是否中斷 */
  private wounded = false;
  /** 連射挑第二個敵人用的固定種子，重跑結果相同 */
  private dice = 20;
  private shots: Shot[] = [];
  /** 剛對人物說對了密語 */
  private admitted = false;
  private readonly noteUntil = new Map<EntityState, number>();
  private readonly lastSeen = new Map<string, string>();

  constructor(level: LevelData, gear: Partial<Gear> = {}) {
    this.level = level;
    this.gear = { ...BASE_GEAR, ...gear };
    this.lent = { health: 0, mana: 0, smoke: 0, ...level.lentPotions };
    const { potions } = this.gear;
    const health = this.gear.health ?? level.hero.health;
    this.hero = {
      id: 'hero', kind: 'hero', name: '勇者', x: level.hero.x, y: level.hero.y, height: 0, jumpPose: 0, facing: 'right',
      action: 'idle', health, maxHealth: health, attack: this.gear.attack, defense: this.gear.defense, mana: this.gear.mana, maxMana: this.gear.mana, keys: this.gear.keys, potions: { ...potions, health: potions.health + this.lent.health, mana: potions.mana + this.lent.mana, ...(this.lent.smoke > 0 && { smoke: (potions.smoke ?? 0) + this.lent.smoke }) }, say: null, note: null,
    };
    this.enemies = level.enemies.map((e) => ({
      state: {
        id: e.id, kind: 'enemy', name: displayName(level, e), x: e.patrol[0]![0], y: e.patrol[0]![1], height: 0, jumpPose: 0, facing: 'left',
        action: 'idle', health: e.health, maxHealth: e.health, attack: e.damage ?? ENEMY_DAMAGE, defense: e.defense ?? 0, say: null, note: null,
      },
      patrol: e.patrol, next: 1 % e.patrol.length, step: null,
      hunt: e.chase ? { mode: 'guard', home: e.patrol[0]!, lastSeen: e.patrol[0]!, alert: 0 } : null,
      activeTicks: ENEMY_ATTACKS[e.attack ?? 'instant'], frozenUntil: 0,
      speed: ENEMY_SPEEDS[e.speed ?? 'normal'], charge: e.charge ?? null, smokes: e.smoke?.at ?? [], duel: e.smoke ? {active:false,back:false,pending:false,until:0,ambush:false,used:0,taunted:false} : undefined, bow: e.bow ?? null, aim: 'left', retreated: true, strikes: 0, elapsed: 0, cooldown: 0, resolved: false, dodged: false,
    }));
    for (const {cell,side} of level.fatalTraps ?? []) if (side === 'neutral' || this.gear.trapSense) this.markTrap(...cell);
    for (const cell of this.gear.trapSense ? level.hiddenTraps ?? [] : level.knownTraps ?? []) this.markTrap(...cell);
    this.record();
  }

  private tileAt(x: number, y: number): string {
    return this.level.tiles[y]?.[x] ?? '#';
  }

  /** 高的障礙物：遮蔽視線，也不能跳過 */
  isWall(x: number, y: number): boolean {
    return ['#', '!'].includes(this.tileAt(x, y));
  }

  private terrainAt(x: number, y: number): TerrainRule {
    if (this.level.chests?.some((c) => c.x === x && c.y === y)) return CHEST;
    if (this.level.npc?.x === x && this.level.npc.y === y) return { ...CHEST, hint: `${this.level.npc.name}站在前面` };
    const { goal, goalLock } = this.level;
    if (goalLock && goal.x === x && goal.y === y && !this.opened.some((o) => o.id === goalLock)) return { ...CHEST, hint: '門鎖著，要先打開對岸的大寶箱' };
    const hidden = this.isHiddenTrap(x,y);
    const tile = hidden ? '^' : this.tileAt(x, y);
    if (tile === '.' || this.spent.has([x, y].join())) return GROUND;
    const kind = Object.hasOwn(OBSTACLES, tile) ? (tile as Obstacle) : '#';
    return { ...OBSTACLES[kind], ...this.level.obstacles?.[kind] };
  }

  /** 能安全通過：不受傷也不受困。敵人只走這種格子 */
  isSafe(x: number, y: number): boolean {
    if (this.fatalAt(x,y)) return false;
    const { enter, damage } = this.terrainAt(x, y);
    return enter === 'pass' && damage === 0;
  }

  /** 就勇者所知能安全通過；還沒找到的陷阱看起來像普通地面 */
  private looksSafe(x: number, y: number): boolean {
    return this.isSafe(x, y) || (this.isHiddenTrap(x, y) && !this.revealed.has([x, y].join()));
  }

  private fatalAt(x: number, y: number): boolean {
    return Boolean(this.level.fatalTraps?.some(t => sameCell(t.cell,[x,y]))) && !this.spent.has([x,y].join());
  }

  private isHiddenTrap(x: number, y: number): boolean {
    if (this.fatalAt(x,y)) return true;
    return this.level.hiddenTraps?.some((cell) => sameCell(cell, [x, y])) ?? false;
  }

  /** 勇者掉在坑洞裡 */
  private get trapped(): boolean { return this.hero.height < 0; }

  private hasEnemy(x: number, y: number): boolean {
    return this.enemies.some((e) => this.holds(e, [x, y]));
  }

  /** 已經站滿敵人；正要走進來的也算 */
  private isFull(cell: Cell): boolean {
    return this.enemies.filter(({ state, step }) => isPresent(state) && sameCell(step?.to ?? cellOf(state), cell)).length >= CELL_CAPACITY;
  }

  /** 活著的敵人站在這一格，或正要走過這一格 */
  private holds({ state, step }: Enemy, cell: Cell): boolean {
    return isPresent(state) && (occupies(state, cell) || (step !== null && cellsOfStep(step.from, step.to).some((c) => sameCell(c, cell))));
  }

  /** 測試模式的「直接過關」：敵人倒下，寶箱與金幣全部拿到，勇者站到出口 */
  finish(): void {
    const { chests = [], coins = [], goal, win } = this.level;
    for (const enemy of this.enemies) {
      enemy.state.health = 0;
      enemy.state.action = this.dataOf(enemy.state.id)?.surrender ? 'surrender' : 'dead';
    }
    this.findSecrets();
    for (const chest of chests) if (!this.isOpened(chest)) this.unlock(chest, this.hero.keys! > 0 && !chest.lock);
    for (const { x, y } of coins) this.pickUp(x, y);
    if (win !== 'defeat') [this.hero.x, this.hero.y] = [goal.x, goal.y];
    this.admitted = typeof win === 'object';
    try { while (true) this.advance(); } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
  }

  // ── 查詢：不花遊戲時間，永遠讀取當下狀態 ──
  // 移動途中的角色以目前所在的格子計算，因此學生讀到的座標與距離都是整數。

  entity(id: string): EntityState | null {
    id = this.resolveEnemy(id);
    const state = id === 'hero' ? this.hero : this.enemies.find((e) => e.state.id === id)?.state;
    return state ? { ...state, x: Math.round(state.x), y: Math.round(state.y) } : null;
  }

  /** 看得到的敵人中最近的一個；四面八方都看得到，不受面向影響 */
  findEnemy(): EntityState | null {
    let best: EntityState | null = null;
    let bestDistance = Infinity;
    for (const { state } of this.enemies) {
      if (!isPresent(state) || !this.canSee(state)) continue;
      const d = this.distance(state);
      if (d < bestDistance) { best = state; bestDistance = d; }
    }
    return best && this.entity(best.id);
  }

  /** 水平格數加垂直格數 */
  distance(other: { x: number; y: number }): number {
    return Math.abs(Math.round(other.x) - Math.round(this.hero.x)) + Math.abs(Math.round(other.y) - Math.round(this.hero.y));
  }

  /** 眼鏡和長弓都能看得更遠 */
  get sight(): number {
    return Math.max(this.gear.sight, this.gear.arrow?.range ?? 0);
  }

  /** 勇者看得到：在可視距離內，沒有被高的障礙物或迷霧遮住 */
  canSee(other: { x: number; y: number }): boolean {
    return this.distance(other) <= this.sight && this.isLineClear(other, (x, y) => this.isWall(x, y)) && !this.isFoggy(other);
  }

  /** 敵人看得到勇者；不受迷霧與勇者的裝備影響 */
  private isSpotted(enemy: { x: number; y: number }): boolean {
    return !this.hero.unseen && this.distance(enemy) <= SIGHT_RANGE && this.isLineClear(enemy, (x, y) => this.isWall(x, y));
  }

  private isFoggy(other: { x: number; y: number }): boolean {
    return this.level.fog === true && this.distance(other) > FOG_SIGHT &&
      !this.lights.some((light) => gridDistance(light, cellOf(other)) <= LIGHT_RANGE);
  }

  /** 看得到、還沒打開的寶箱中最近的一個 */
  findItem(): ChestData | null {
    const seen = (this.level.chests ?? []).filter((c) => !this.isOpened(c) && this.isFound(c) && this.canSeeChest(c));
    return seen.toSorted((a, b) => this.distance(a) - this.distance(b))[0] ?? null;
  }

  /** 隱藏寶箱可能嵌在牆裡，它自己那一格不算擋住視線 */
  private canSeeChest(chest: ChestData): boolean {
    return this.distance(chest) <= this.sight && this.isLineClear(chest, (x, y) => this.isWall(x, y) && !(chest.hidden && x === chest.x && y === chest.y)) && !this.isFoggy(chest);
  }

  private isOpened({ id, alarm }: ChestData): boolean {
    return (!alarm && (this.level.openedChests?.includes(id) ?? false)) || this.opened.some((o) => o.id === id);
  }

  /** 看得到的寶箱：不是隱藏的，或已經現身、打開過 */
  private isFound(chest: ChestData): boolean {
    return !chest.hidden || this.found.has([chest.x, chest.y].join()) || this.isOpened(chest);
  }

  private isTaken({ x, y }: Coin): boolean {
    return this.picked.some((c) => c.x === x && c.y === y) || (this.level.takenCoins?.some((cell) => sameCell(cell, [x, y])) ?? false);
  }

  /** 探知術：整張地圖還沒拿過的隱藏寶箱與錢袋從此看得到，才能打開或撿起 */
  private findSecrets(): void {
    const show = ({ x, y }: { x: number; y: number }, item: 'chest' | 'pouch') => {
      if (this.found.has([x, y].join())) return;
      this.found.add([x, y].join());
      this.events.push({ kind: 'found', from: cellOf(this.hero), to: [x, y], item });
    };
    for (const chest of this.level.chests ?? []) if (chest.hidden && !this.isOpened(chest)) show(chest, 'chest');
    for (const coin of this.level.coins ?? []) if (coin.hidden && !this.isTaken(coin)) show(coin, 'pouch');
    this.pickUp(...cellOf(this.hero)); // 剛好站在錢袋上
  }

  private chestOf(id: string): ChestData {
    const chest = this.level.chests?.find((c) => c.id === id);
    if (!chest || !this.isFound(chest)) throw new CommandError('找不到這個寶箱。');
    return chest;
  }

  /** 找出範圍內還有效的陷阱，由近到遠；隱藏的陷阱從此看得到。不受牆與迷霧影響 */
  findTraps(range = this.gear.sight): Cell[] {
    const found: Cell[] = [];
    this.level.tiles.forEach((row, y) => [...row].forEach((tile, x) => {
      if ((tile !== '^' && !this.isHiddenTrap(x, y)) || this.spent.has([x, y].join()) || this.distance({ x, y }) > range) return;
      found.push([x, y]);
    }));
    found.sort((a, b) => this.distance({ x: a[0], y: a[1] }) - this.distance({ x: b[0], y: b[1] }));
    for (const cell of found) this.reveal(...cell);
    return found;
  }

  private reveal(x: number, y: number): void {
    if (this.markTrap(x, y)) this.record();
  }

  private markTrap(x: number, y: number): boolean {
    if (!this.isHiddenTrap(x, y) || this.revealed.has([x, y].join())) return false;
    this.revealed.add([x, y].join());
    this.events.push({ kind: 'reveal', from: [x, y], to: [x, y] });
    return true;
  }

  /** 勇者與目標兩格中心的連線是否暢通；不檢查勇者所在的格子 */
  private isLineClear(other: { x: number; y: number }, blocks: (x: number, y: number) => boolean): boolean {
    return this.lineTo(other).every(({ cell, corners }) => !corners?.every((c) => blocks(...c)) && !blocks(...cell));
  }

  /** 從勇者到目標依序經過的格子；剛好穿過格角時，corners 為兩側的格子 */
  private lineTo(other: { x: number; y: number }): { cell: Cell; corners?: [Cell, Cell] }[] {
    const line: { cell: Cell; corners?: [Cell, Cell] }[] = [];
    let [x, y] = [Math.round(this.hero.x), Math.round(this.hero.y)];
    const [dx, dy] = [Math.round(other.x) - x, Math.round(other.y) - y];
    const [nx, ny, sx, sy] = [Math.abs(dx), Math.abs(dy), Math.sign(dx), Math.sign(dy)];
    for (let ix = 0, iy = 0; ix < nx || iy < ny;) {
      const side = (1 + 2 * ix) * ny - (1 + 2 * iy) * nx;
      const corners: [Cell, Cell] | undefined = side === 0 ? [[x + sx, y], [x, y + sy]] : undefined;
      if (side <= 0) { x += sx; ix++; }
      if (side >= 0) { y += sy; iy++; }
      line.push({ cell: [x, y], corners });
    }
    return line;
  }

  /** 面對目標的方向：取相差格數較多的一軸，相同時取左右；同一格則維持原面向 */
  private directionTo(other: { x: number; y: number }): Direction {
    const dx = Math.round(other.x) - Math.round(this.hero.x);
    const dy = Math.round(other.y) - Math.round(this.hero.y);
    if (dx === 0 && dy === 0) return this.hero.facing;
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'right' : 'left';
    return dy > 0 ? 'down' : 'up';
  }

  // ── 動作：花費遊戲時間，返回時動作已完成 ──

  /** 走一格；前方不能通過、有敵人或掉在坑洞裡時，仍花時間但彈回原地，回傳是否成功 */
  move(direction: Direction, line = 0): boolean {
    this.begin(line, 'move', [direction]);
    const [dx, dy] = DELTA[direction];
    const { x, y } = this.hero;
    const ahead = this.terrainAt(x + dx, y + dy);
    // 掉在坑洞裡時，提示與狀況都以腳下的坑洞為準
    const obstacle = this.trapped ? this.terrainAt(x, y) : ahead.enter === 'block' ? ahead : null;
    const blocked = obstacle !== null || this.hasEnemy(x + dx, y + dy);
    this.hero.facing = direction;
    if (!blocked) this.leavePlatform();
    if (blocked) {
      this.hero.action = 'idle';
      this.hero.say = obstacle ? obstacle.hint ?? null : '前面有敵人';
      if (!this.trapped) this.events.push({ kind: 'bump', from: [x, y], to: [x + dx, y + dy], ticks: STEP_TICKS - 1 });
      for (let i = 1; i <= STEP_TICKS; i++) {
        if (i === BUMP_TICK && obstacle?.enter === 'block') this.suffer(obstacle.damage);
        if (i === STEP_TICKS) this.hero.say = null;
        this.advance();
      }
    } else {
      this.walkTo([x + dx, y + dy], 'idle');
    }
    return !blocked;
  }

  /** 踏進一格時，依地形扣生命；一次性的陷阱隨即失效 */
  private enter(x: number, y: number): void {
    const { damage, once } = this.terrainAt(x, y);
    if (once && this.sneaking) return this.pickUp(x, y);
    if (this.fatalAt(x,y)) {
      this.markTrap(x,y);
      this.justSpent = [x,y];
      this.fatalFall = true;
      this.fall();
    }
    this.suffer(damage);
    this.reveal(x, y);
    this.pickUp(x, y);
    if (once) { this.spent.add([x, y].join()); this.justSpent = [x, y]; }
  }

  private pickUp(x: number, y: number): void {
    const at = (c: { x: number; y: number }) => c.x === x && c.y === y;
    const coin = this.level.coins?.find(at);
    if (!coin || this.isTaken(coin) || (coin.hidden && !this.found.has([x, y].join()))) return;
    this.picked.push(coin);
    this.events.push({ kind: 'coin', from: [x, y], to: [x, y], gold: coin.gold });
  }

  private suffer(damage: number): void {
    if (damage > 0) this.hurt(this.hero, damage);
  }

  /** 走到隔壁或斜對角的一格中央；finish 為走到時的動作，接著繼續走就維持 walk */
  private walkTo(to: Cell, finish: Action): void {
    const from = cellOf(this.hero);
    const ticks = stepTicks(from, to);
    const intoPit = this.terrainAt(...to).enter === 'hold';
    this.hero.action = 'walk';
    for (let i = 1; i <= ticks; i++) {
      if (intoPit) this.hero.height = round(-PIT_DEPTH * Math.max(0, 1 - (ticks - i) / FALL_TICKS)) + 0;
      this.hero.x = round(from[0] + ((to[0] - from[0]) * i) / ticks);
      this.hero.y = round(from[1] + ((to[1] - from[1]) * i) / ticks);
      if (i === ticks) { this.hero.action = finish; this.enter(...to); }
      this.advance();
    }
    this.land(...to);
  }

  /** 走下或跳離石台：開始動作的這一刻，石台要停著 */
  private leavePlatform(): void {
    const { riding } = this;
    this.riding = null;
    if (riding && !this.platformNow(riding).rest) this.fall();
  }

  /** 走進或跳到深谷上：這一刻要有石台正好停在這一格 */
  private land(x: number, y: number): void {
    if (this.terrainAt(x, y).enter !== 'fall') return;
    this.riding = this.level.platforms?.find((p) => { const { rest } = this.platformNow(p); return rest !== null && sameCell(rest, [x, y]); }) ?? null;
    if (!this.riding) this.fall();
  }

  private platformNow(platform: Platform) { return platformAt(platform, this.tick, this.alarmAt); }

  private fall(): never {
    this.fellAt = this.tick;
    this.hero.action = 'fall';
    for (;;) {
      const t = (this.tick + 1 - this.fellAt) / DROP_TICKS;
      this.hero.height = round(-DROP_DEPTH * t * t);
      this.advance(); // 掉完就結束，由 advance 停下
    }
  }

  /** 原地轉向，不花時間；target 為方向或敵人編號 */
  lookAt(target: string, line = 0): void {
    target = this.resolveEnemy(target);
    const enemy = this.enemies.find((e) => e.state.id === target);
    if (!enemy && !Object.hasOwn(DELTA, target)) throw new CommandError('找不到要面向的目標。方向可以寫 "right"、"left"、"up"、"down"。');
    this.begin(line, 'lookAt', [target]);
    this.hero.facing = enemy ? this.directionTo(enemy.state) : (target as Direction);
    this.record();
  }

  /**
   * 近戰攻擊：先走到敵人上下左右相鄰的格子，再攻擊一次，回傳是否命中。打完留在原地。
   * 敵人已經倒下時原地揮空，多寫幾次攻擊也不算錯。
   */
  /** 學生可以直接寫的敵人名字；沒有公開名字的關卡為空的 */
  private knows(id: string): boolean {
    return !!this.level.knownEnemyIds?.includes(id) || !!this.enemies.find(e=>e.state.id===id)?.state.inspected;
  }

  get enemyNames(): string[] {
    return this.level.enemies.flatMap(e=>this.level.named ? [e.id] : e.alias && this.knows(e.id) ? [e.alias] : []);
  }

  private resolveEnemy(value: string): string {
    const foe = this.level.enemies.find(e=>e.alias === value);
    if (!foe) return value;
    if (!this.knows(foe.id)) throw new CommandError('還不知道牠的名字，先用觀察看清楚。');
    return foe.id;
  }

  /** 名字寫錯時的提示；沒有公開名字的關卡不透露 */
  private suggestName(text: string): string {
    const typed = text.trim().toLowerCase();
    const near = this.level.named ? this.enemies.find((e) => e.state.id.toLowerCase() === typed) : undefined;
    if (near) return `大小寫和空白要完全相同，請寫 "${near.state.id}"。`;
    return this.level.named ? `這一關的敵人有：${this.enemyNames.map((n) => `"${n}"`).join('、')}。` : '';
  }

  attack(id: string, line = 0): boolean {
    id = this.resolveEnemy(id);
    const target = this.enemies.find((e) => e.state.id === id);
    if (!target) throw new CommandError(`找不到叫「${id.slice(0, 20)}」的敵人。${this.suggestName(id)}`);
    const alive = isPresent(target.state);
    if (alive && !this.canSee(target.state)) throw new CommandError(`現在看不到這個敵人。要在 ${this.sight} 格內，而且中間沒有牆擋住。`);
    this.begin(line, 'attack', [id]);
    if (alive) this.approach(target);
    this.hero.action = 'attack';
    this.hero.facing = this.directionTo(target.state);
    let hit = false;
    for (let i = 1; i <= ATTACK_TICKS; i++) {
      if (i === ATTACK_HIT_TICK && isPresent(target.state) && this.distance(target.state) <= MELEE_RANGE) {
        hit = true;
        const damage = Math.max(1, this.hero.attack - target.state.defense);
        if (this.hero.unseen) this.assassinate(target, damage);
        else this.hitEnemy(target, damage);
      }
      if (i === ATTACK_TICKS) {
        this.hero.action = 'idle';
        if (this.hero.unseen) this.showUp();
      }
      this.advance();
    }
    return hit;
  }

  /** 戰吼時近戰攻擊力加一半，小數捨去；增強再加固定的攻擊與防禦 */
  private boost(): void {
    const [roaring, empowered] = [this.tick < this.boostUntil, this.tick < this.empowerUntil];
    this.hero.boosted = roaring || empowered;
    this.hero.attack = Math.floor(this.gear.attack * (roaring ? WARCRY.rate : 1)) + (empowered ? EMPOWER.attack : 0);
    this.hero.defense = this.gear.defense + (empowered ? EMPOWER.defense : 0);
  }

  /** 躲著的時候近戰打中：一般敵人一下就倒；頭目只受兩倍，不和破綻的兩倍疊加 */
  private assassinate(enemy: Enemy, damage: number): void {
    this.wound(enemy, enemy.charge || this.dataOf(enemy.state.id)?.sneak === 'double' ? damage * 2 : Math.max(damage, enemy.state.health));
  }

  /** 露出破綻時傷害加倍 */
  private hitEnemy(enemy: Enemy, damage: number): void {
    this.wound(enemy, damage * (enemy.state.action === 'opening' ? OPENING_DAMAGE_RATE : 1));
  }

  /** 敵人受傷：生命見底就倒下或認輸，降到門檻就丟煙霧彈 */
  private wound(enemy: Enemy, damage: number): void {
    const { state } = enemy;
    this.hurt(state, damage);
    const left = enemy.smokes.filter((health) => health < state.health);
    if (state.health === 0) {
      state.action = this.dataOf(state.id)?.surrender ? 'surrender' : 'dead';
      delete state.unseen;
      if(this.level.guardedChest) this.events.push({kind:'unlock',from:cellOf(state),to:cellOf(this.level.goal)});
    } else if (enemy.duel) {
      const d=enemy.duel;
      if(!d.active) d.back=true;
      d.active=true;
      if(left.length < enemy.smokes.length) d.pending=true;
      enemy.smokes=left;
    }
  }

  private dataOf(id: string) { return this.level.enemies.find((e) => e.id === id); }

  private warnedLock=false;
  private bubble(from: Cell,text:string):void {
    this.events.push({kind:'taunt',from,to:from,text});
  }

  private revealDuelist(enemy:Enemy, attack:boolean):void {
    const {state,duel:d}=enemy;
    if(!d || !state.unseen) return;
    const [x,y]=cellOf(state);
    if(occupies(this.hero,[x,y])){
      const free=([[x+1,y],[x-1,y],[x,y-1],[x,y+1]] as Cell[]).find(c=>!this.blocksEnemy(c));
      if(free){[state.x,state.y]=free;enemy.step=null;}
    }
    delete state.unseen;
    d.ambush=attack;
    const cell=cellOf(state);
    this.events.push({kind:'smoke',from:cell,to:cell,ticks:4});
  }

  private duelStep(enemy:Enemy):boolean {
    const {state,duel:d}=enemy;
    if(!d?.active) return false;
    if(enemy.cooldown>0) return true;
    if(!d.back) return false;
    d.back=false;
    if(d.pending){
      const rule=this.dataOf(state.id)!.smoke!;
      d.pending=false;
      d.until=this.tick+TURN_TICKS*rule.turns;
      state.unseen=true;
      const cell=cellOf(state);
      this.bubble(cell,rule.lines[d.used++]!);
      this.events.push({kind:'smoke',from:cell,to:cell});
    }
    state.action='idle';
    this.startStep(enemy,[state.x+1,state.y],{});
    return true;
  }

  shootArrow(id: string, line = 0): boolean {
    id = this.resolveEnemy(id);
    const { arrow } = this.gear;
    if (!arrow) throw new CommandError('要拿著弓和箭，才能使用 hero.shootArrow()。');
    const target = this.enemies.find((e) => e.state.id === id);
    if (!target) throw new CommandError('找不到要射擊的敵人。');
    if (isPresent(target.state) && !this.canSee(target.state)) throw new CommandError(`現在看不到這個敵人。要在 ${this.sight} 格內，而且中間沒有牆擋住。`);
    this.requireInRange(target, arrow.range);
    this.begin(line, 'shootArrow', [id]);
    return this.volley(target, arrow.damage);
  }

  private requireInRange({ state }: Enemy, range: number): void {
    const distance = this.distance(state);
    if (isPresent(state) && distance > range) throw new CommandError(`太遠了，射不到。箭最遠飛 ${range} 格，敵人離你 ${distance} 格。`);
  }

  /** 拉弓、放箭、收弓，共一回合；onRelease 在放箭那一刻呼叫，可以再加一個目標。回傳有沒有射中 */
  private volley(target: Enemy, damage: number, onRelease?: () => Enemy | undefined): boolean {
    this.hero.action = 'shoot';
    this.hero.facing = this.directionTo(target.state);
    let hit = false;
    const flying: { enemy: Enemy; landing: number }[] = [];
    for (let i = 1; i <= SHOOT_TICKS; i++) {
      if (i === RELEASE_TICK) {
        const other = onRelease?.();
        for (const enemy of other ? [target, other] : [target]) {
          const ticks = flightTicks(this.distance(enemy.state));
          flying.push({ enemy, landing: i + ticks });
          this.events.push({ kind: 'arrow', from: cellOf(this.hero), to: cellOf(enemy.state), ticks });
        }
      }
      for (const { enemy, landing } of flying) if (i === landing && isPresent(enemy.state)) {
        hit = true;
        this.hitEnemy(enemy, Math.max(1, damage - enemy.state.defense));
      }
      if (i === SHOOT_TICKS) this.hero.action = 'idle';
      this.advance();
    }
    return hit;
  }

  /** 用一把鑰匙打開相鄰的寶箱，回傳是否打開。不會自動走過去 */
  openChest(id: string, line = 0): boolean {
    const chest = this.chestOf(id);
    if (!this.isOpened(chest) && (chest.lock || this.hero.keys !== 0)) this.requireBeside(chest);
    this.begin(line, 'openChest', [id]);
    if (this.isOpened(chest)) return this.fizzle('這個寶箱已經打開了');
    if (chest.lock) return this.fizzle('這是魔法鎖，鑰匙打不開');
    if (this.hero.keys === 0) return this.fizzle('沒有鑰匙，打不開');
    this.faceChest(chest);
    for (let i = 1; i <= OPEN_TICKS; i++) {
      if (i === OPEN_TICKS) this.unlock(chest, true);
      this.advance();
    }
    return true;
  }

  /** 只能打開相鄰的寶箱；太遠時提示，不花時間 */
  private requireBeside(chest: ChestData): void {
    const distance = this.distance(chest);
    if (distance > 1) throw new CommandError(`離寶箱還有 ${distance} 格，打不開。要先走到寶箱旁邊；寶箱的位置可以看 chest.x 和 chest.y。`);
  }

  private faceChest(chest: ChestData): void {
    if (this.trapped) this.giveUp('掉進坑洞了，要跳躍才能離開。');
    this.hero.action = 'idle';
    this.hero.facing = this.directionTo(chest);
  }

  private unlock(chest: ChestData, usedKey: boolean): void {
    this.opened.push({ id: chest.id, usedKey });
    if (usedKey) this.hero.keys!--;
    this.events.push({ kind: 'chest', from: cellOf(this.hero), to: [chest.x, chest.y] });
    this.showNote(this.hero, '打開了');
    if (!chest.alarm) return;
    this.alarmAt = this.tick + 1; // 這一刻結束時才算打開
    this.events.push({ kind: 'alarm', from: [chest.x, chest.y], to: [chest.x, chest.y] });
  }

  /** 喝一瓶藥水，恢復自己的生命或魔力。喝到一半被打中就中斷，藥水還在。回傳有沒有喝完 */
  usePotion(potion: string, line = 0): boolean {
    if (!Object.hasOwn(POTIONS, potion)) throw new CommandError(`沒有「${potion}」這種藥水。生命藥水寫 "health"，魔力藥水寫 "mana"。`);
    const id = potion as PotionId;
    const { name, stat, amount, cast } = POTIONS[id];
    const { hero } = this;
    if (hero.potions![id] === 0) throw new CommandError(`身上沒有${name}了。${this.level.lentPotions?.[id] ? '關卡附的也喝完了。' : '可以到商店買。'}`);
    this.begin(line, 'usePotion', [id]);
    const [now, most] = id === 'health' ? [() => hero.health, hero.maxHealth] : [() => hero.mana!, hero.maxMana!];
    if (now() >= most) return this.fizzle(`${stat}是滿的，不用喝`);
    const drink = id === 'health' ? 'drinkHealth' : 'drinkMana';
    hero.action = drink;
    this.wounded = false;
    const total = cast * TURN_TICKS;
    for (let i = 1; i <= total; i++) {
      if (i === total) {
        hero.action = 'idle';
        const gained = Math.min(amount, most - now());
        if (id === 'health') hero.health += gained;
        else hero.mana! += gained;
        hero.potions = { ...hero.potions!, [id]: hero.potions![id] - 1 };
        if (this.lent[id] > 0) this.lent[id]--;
        else this.drunk.push(id);
        this.events.push({ kind: drink, from: cellOf(hero), to: cellOf(hero) });
        this.showNote(hero, `${stat} +${gained}`);
      }
      this.advance();
      if (this.wounded && i < total) return this.fizzle('喝到一半被打斷了');
    }
    return true;
  }

  /** 使用道具，目前只有盜賊的煙霧彈。丟到一半被打中就中斷，煙霧彈還在。回傳有沒有丟出去 */
  useItem(item: string, line = 0): boolean {
    if (item !== 'smoke') throw new CommandError(`沒有「${item}」這種道具。煙霧彈寫 "smoke"。`);
    if (!this.gear.bomber) throw new CommandError('煙霧彈只有盜賊會用。');
    const { hero } = this;
    const left = hero.potions!.smoke ?? 0;
    if (left === 0) throw new CommandError('身上沒有煙霧彈了。可以到商店買。');
    this.begin(line, 'useItem', [item]);
    hero.action = 'idle'; // 還沒有丟的動作圖；施法姿勢會畫出魔法陣，不合適
    this.wounded = false;
    const total = SMOKE_BOMB.cast * TURN_TICKS;
    for (let i = 1; i <= total; i++) {
      if (i === total) {
        hero.potions = { ...hero.potions!, smoke: left - 1 };
        if (this.lent.smoke > 0) this.lent.smoke--;
        else this.drunk.push('smoke');
        this.events.push({ kind: 'smoke', from: cellOf(hero), to: cellOf(hero) });
        this.vanish(SMOKE_BOMB.turns);
      }
      this.advance();
      if (this.wounded && i < total) return this.fizzle('丟到一半被打斷了');
    }
    return true;
  }

  /** 敵人幾回合內找不到勇者；已經躲著時重新計時，不會變短 */
  private vanish(turns: number): void {
    this.unseenUntil = Math.max(this.unseenUntil, this.tick + 1 + turns * TURN_TICKS);
    this.hero.unseen = true;
  }

  /** 自己出手或時間到了，敵人又看得到勇者 */
  private showUp(): void {
    this.unseenUntil = 0;
    this.sneaking = false;
    delete this.hero.unseen;
  }

  /** 還要幾回合才能再用這個技能，以半回合為單位 */
  countDown(skill: string): number {
    return Math.max(0, Math.ceil(((this.readyAt.get(this.ownSkill(skill)) ?? 0) - this.tick) / HALF_TURN) / 2);
  }

  /** 施放要多少魔力；寫在魔法書裡、沒有超過行數時打八折，小數捨去 */
  private manaFor({ mana }: SkillRule, spell: Spell | null): number {
    return this.gear.spellbook && spell && spell.lines <= SPELL.lines ? Math.floor(mana * SPELL.manaRate) : mana;
  }

  /** 冷卻結束而且魔力足夠 */
  canCast(skill: string, spell: Spell | null = null): boolean {
    return this.countDown(skill) === 0 && this.hero.mana! >= this.manaFor(SKILLS[this.ownSkill(skill)], spell);
  }

  /** 檢查有沒有這個技能，以及是否已經裝備 */
  private ownSkill(skill: string): SkillId {
    if (skill === 'bless') throw new CommandError('祝福一直都在發動，不用施放。提示在「遊戲設置」的「女神提示」。');
    if (!Object.hasOwn(SKILLS, skill)) throw new CommandError(`沒有「${skill}」這個技能，請檢查拼字。`);
    const id = skill as SkillId;
    const { item, job, name, untaught }: SkillRule = SKILLS[id];
    if (!this.gear.skills.includes(id)) throw new CommandError(untaught ? `還沒學會${name}。` : item ? `要裝備${item}，才能使用「${id}」。先回地圖，按「角色資料」把它換上。` : `只有${job}會「${id}」（${name}）。`);
    return id;
  }

  /** 施法時站在原地；中途受傷就中斷，不扣魔力。還在冷卻或魔力不夠時，花半回合並提示。回傳是否成功 */
  castSkill(skill: string, aim: string | Cell | null = null, line = 0, spell: Spell | null = null): boolean {
    if (typeof aim === 'string') aim = this.resolveEnemy(aim);
    const id = this.ownSkill(skill);
    const rule: SkillRule = SKILLS[id];
    const mana = this.manaFor(rule, spell);
    /** 盜賊解除寶箱的鎖，不用鑰匙 */
    let chest = id === 'disarm' && typeof aim === 'string' ? this.chestOf(aim) : null;
    const target = chest ? null : this.aimAt(rule, aim);
    if (chest && !this.isOpened(chest)) this.requireBeside(chest);
    if (rule.reach && isPresent(target!.enemy!.state)) {
      const [here, [x, y]] = [cellOf(this.hero), target!.cell];
      if ((x !== here[0] && y !== here[1]) || gridDistance(here, target!.cell) > rule.reach) throw new CommandError(`${rule.name}只打得到直線 ${rule.reach} 格內的敵人，先走近一點。`);
    }
    const { arrow } = this.gear;
    if (id === 'multishot') {
      if (!arrow) throw new CommandError(`要裝備箭，才能使用「${id}」。`);
      this.requireInRange(target!.enemy!, arrow.range);
    }
    this.begin(line, 'castSkill', spell ? [id, aim, spell] : [id, aim]);
    const wait = this.countDown(id);
    if (wait > 0) return this.fizzle(`${rule.name}還要等 ${wait} 回合`);
    if (this.hero.mana! < mana) return this.fizzle(`魔力不夠，${rule.name}要 ${mana}`);
    if (chest && this.isOpened(chest)) return this.fizzle('這個寶箱已經打開了');
    if (chest) this.faceChest(chest);
    else if (id === 'disarm' && !this.trapAhead()) {
      const [x, y] = this.cellAhead;
      chest = this.level.chests?.find((c) => c.x === x && c.y === y && !this.isOpened(c) && this.isFound(c)) ?? null;
      if (!chest) return this.fizzle('面前沒有陷阱或寶箱');
    }

    if (id === 'shield') {
      this.hero.mana! -= mana;
      const blocked = this.guard();
      this.readyAt.set(id, this.tick + rule.cooldown * TURN_TICKS);
      return blocked;
    }
    if (id === 'multishot') {
      const hit = this.volley(target!.enemy!, arrow!.damage, () => {
        this.hero.mana! -= mana;
        const others = this.enemies.filter((e) => e !== target!.enemy && isPresent(e.state) && this.canSee(e.state) && this.distance(e.state) <= arrow!.range);
        this.dice = (this.dice * 48271) % 2147483647;
        return others[this.dice % others.length];
      });
      this.readyAt.set(id, this.tick + rule.cooldown * TURN_TICKS);
      return hit;
    }
    if (rule.melee && isPresent(target!.enemy!.state)) this.approach(target!.enemy!);
    if (target) this.hero.facing = this.directionTo(target.enemy?.state ?? { x: target.cell[0], y: target.cell[1] });
    this.hero.action = 'cast';
    if (this.gear.spellbook && spell) this.hero.say = spell.lines > SPELL.lines ? SPELL.tooLong : spell.name;
    this.wounded = false;
    const total = rule.cast * TURN_TICKS;
    /** 飛行中的火球；丟出去之後，受傷也不會中斷 */
    let flight: { to: Cell; ticks: number } | null = null;
    for (let i = 1; i <= total; i++) {
      if (id === 'fireball' && !flight) {
        const to = this.pathEnd(target!.enemy ? cellOf(target!.enemy.state) : target!.cell);
        const ticks = flightTicks(this.distance({ x: to[0], y: to[1] }));
        if (total - i <= ticks) {
          flight = { to, ticks: total - i };
          this.events.push({ kind: 'fireball', from: cellOf(this.hero), ...flight });
        }
      }
      if (i === total) {
        this.hero.action = 'idle';
        this.hero.say = null;
        this.hero.mana! -= mana;
        this.readyAt.set(id, this.tick + 1 + rule.cooldown * TURN_TICKS);
        if (flight) {
          const [x, y] = flight.to;
          const there = this.enemies.filter((e) => isPresent(e.state) && occupies(e.state, [x, y]));
          // 指定座標時打中那一格的所有敵人；指定敵人時只打一個，路上先碰到別人就打那一個
          const hits = target!.enemy ? [there.find((e) => e === target!.enemy) ?? there[0]] : there;
          for (const enemy of hits) if (enemy) this.hitEnemy(enemy, rule.damage!);
        } else if (chest) this.unlock(chest, false);
        else this.release(id as InstantSkill, rule, target);
      }
      this.advance();
      if (this.wounded && i < total && !flight && !rule.steady) return this.fizzle('施法被打斷了');
    }
    return true;
  }

  /** 火球飛到哪一格：遇到第一個有敵人的格子就停，牆會擋住 */
  private pathEnd(target: Cell): Cell {
    let end = cellOf(this.hero);
    for (const { cell, corners } of this.lineTo({ x: target[0], y: target[1] })) {
      if (this.isWall(...cell) || corners?.every((c) => this.isWall(...c))) break;
      end = cell;
      if (this.enemies.some((e) => isPresent(e.state) && occupies(e.state, cell))) break;
    }
    return end;
  }

  private get cellAhead(): Cell {
    const [dx, dy] = DELTA[this.hero.facing];
    return [Math.round(this.hero.x) + dx, Math.round(this.hero.y) + dy];
  }

  /** 面前一格還有效、而且已經看得見的陷阱 */
  private trapAhead(): Cell | null {
    const cell = this.cellAhead;
    const seen = this.tileAt(...cell) === '^' || (this.isHiddenTrap(...cell) && this.revealed.has(cell.join()));
    return seen && !this.spent.has(cell.join()) ? cell : null;
  }

  private aimAt({ name, target: allowed = [], range }: SkillRule, aim: string | Cell | null): { enemy?: Enemy; cell: Cell } | null {
    if (allowed.length === 0) {
      if (aim !== null) throw new CommandError(`${name}不用指定目標，括號裡只要放技能名稱。`);
      return null;
    }
    if (typeof aim === 'string' && allowed.includes('enemy')) {
      const enemy = this.enemies.find((e) => e.state.id === aim);
      if (!enemy) throw new CommandError('找不到這個敵人。');
      if (isPresent(enemy.state) && !this.canSee(enemy.state)) throw new CommandError(`現在看不到這個敵人。要在 ${this.sight} 格內，而且中間沒有牆擋住。`);
      return { enemy, cell: cellOf(enemy.state) };
    }
    if (Array.isArray(aim) && allowed.includes('cell')) {
      const [x, y] = aim;
      const farthest = range ?? this.sight;
      const distance = this.distance({ x, y });
      if (distance > farthest) throw new CommandError(`${name}最遠 ${farthest} 格（橫的加直的），(${x}, ${y}) 離你 ${distance} 格。`);
      if (name === SKILLS.teleport.name && (distance === 0 || ['block', 'fall'].includes(this.terrainAt(x, y).enter) || this.hasEnemy(x, y))) {
        throw new CommandError(`不能傳送到 (${x}, ${y})，請換一個座標。`);
      }
      return { cell: aim };
    }
    throw new CommandError(`${name}要指定${allowed.map((t) => (t === 'enemy' ? '一個敵人' : '座標 x, y')).join('或')}。`);
  }

  /** 施法完成的效果。指定敵人時，打在它現在的位置 */
  private release(id: InstantSkill, { damage: fixed = 0, bonus, melee, reach = 0 }: SkillRule, target: { enemy?: Enemy; cell: Cell } | null): void {
    const here = cellOf(this.hero);
    const damage = bonus === undefined ? fixed : this.hero.attack + bonus; // 近戰招式跟著近戰攻擊變，魔法是固定的
    if (id === 'lightwave') return this.sendWave(here, reach, damage);
    const to = target?.enemy ? cellOf(target.enemy.state) : target?.cell ?? here;
    this.events.push({ kind: id, from: here, to });
    if (id === 'light') this.lights.push(here);
    else if (id === 'heal') this.hero.health = Math.min(this.hero.maxHealth, this.hero.health + HEAL);
    else if (id === 'warcry') {
      this.boostUntil = this.tick + 1 + WARCRY.turns * TURN_TICKS;
      this.boost();
    } else if (id === 'empower') {
      this.empowerUntil = this.tick + 1 + EMPOWER.turns * TURN_TICKS;
      this.boost();
    } else if (id === 'stealth') {
      this.vanish(STEALTH_TURNS);
      this.sneaking = true;
    } else if (id === 'trap') this.traps.add(here.join());
    else if (id === 'disarm') {
      const cell = this.trapAhead();
      if (cell) { this.spent.add(cell.join()); this.justSpent = cell; }
    }
    else if (id === 'whirlwind') {
      const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx): Cell => [here[0] + dx, here[1] + dy])).filter(([x, y]) => this.isLineClear({ x, y }, (cx, cy) => this.isWall(cx, cy)));
      for (const enemy of this.enemies) if (isPresent(enemy.state) && around.some((cell) => occupies(enemy.state, cell))) this.hitEnemy(enemy, Math.max(1, damage - enemy.state.defense));
    }
    else if (id === 'inspect') {
      const state = target!.enemy!.state;
      state.inspected = true;
      state.name = this.dataOf(state.id)?.alias ?? state.name;
    }
    else if (id === 'detect') { this.findTraps(Infinity); this.findSecrets(); }
    else if (id === 'teleport') {
      // 要去的格子在施法時被敵人占住，就留在原地
      if (this.hasEnemy(...to)) { this.showNote(this.hero, '被擋住了'); return; }
      [this.hero.x, this.hero.y] = to;
      this.hero.height = this.terrainAt(...to).enter === 'hold' ? -PIT_DEPTH : 0;
      this.enter(...to);
    } else {
      // 指定座標時打中那一格的所有敵人
      const hits = target!.enemy ? [target!.enemy] : this.enemies.filter((e) => sameCell(cellOf(e.state), to));
      for (const enemy of hits) {
        if (!isPresent(enemy.state) || (melee && this.distance(enemy.state) > MELEE_RANGE)) continue;
        this.hitEnemy(enemy, damage);
        if (id !== 'freeze' || !isPresent(enemy.state)) continue;
        enemy.state.action = 'frozen';
        enemy.frozenUntil = this.tick + 1 + FREEZE_TURNS * TURN_TICKS;
      }
    }
  }

  /** 往面前逐格推進的光波，碰到牆就停 */
  private sendWave(from: Cell, reach: number, damage: number): void {
    const [dx, dy] = DELTA[this.hero.facing];
    const path: Cell[] = [];
    for (let i = 1; i <= reach && !this.isWall(from[0] + dx * i, from[1] + dy * i); i++) path.push([from[0] + dx * i, from[1] + dy * i]);
    this.events.push({ kind: 'lightwave', from, to: path.at(-1) ?? from });
    for (const enemy of this.enemies) if (isPresent(enemy.state) && path.some((cell) => occupies(enemy.state, cell))) this.hitEnemy(enemy, damage);
  }

  /** 沒有用出來的技能：頭上顯示原因，等到下一個半回合 */
  private fizzle(reason: string): false {
    this.hero.action = 'idle';
    this.hero.say = reason;
    const end = this.tick + HALF_TURN - (this.tick % HALF_TURN);
    while (this.tick < end) {
      if (this.tick === end - 1) this.hero.say = null;
      this.advance();
    }
    return false;
  }

  /** 走到敵人旁邊。敵人會移動，因此每走完一格就重新判斷；走不到時停下並提示原因 */
  private approach(target: Enemy): void {
    let goal = cellOf(target.state);
    for (;;) {
      if (target.state.unseen || target.state.action==='hidden') return;
      const here = cellOf(this.hero);
      // 敵人正在走時，以它要走到的格子為準
      const next = target.step?.to ?? cellOf(target.state);
      const seen = this.canSee({ x: next[0], y: next[1] });
      if (seen) goal = next;
      else if (this.canSee(target.state)) goal = cellOf(target.state);

      if (seen && gridDistance(here, next) <= MELEE_RANGE) {
        // 敵人正走過來：等它站定
        if (!target.step) return;
        this.pause();
        continue;
      }
      if (!seen && !this.trapped && sameCell(here, goal)) this.giveUp('走到最後看見敵人的地方，還是找不到它。');

      this.stepToward(goal, this.enemies.filter((e) => e !== target && isPresent(e.state)), seen, target);
    }
  }

  /** 等到下一個半回合 */
  private pause(): void {
    this.hero.action = 'idle';
    do this.advance(); while (this.tick % HALF_TURN);
  }

  private giveUp(message: string): never {
    this.pause();
    throw new CommandError(message);
  }

  /** 往目標走一格；路上的敵人正在移動時先等待，走不到時提示原因。others 為要避開的敵人，target 為正要接近的敵人 */
  private stepToward(goal: Cell, others: Enemy[], beside: boolean, target?: Enemy): void {
    const { hero } = this;
    const here = cellOf(hero);
    if (this.trapped) this.giveUp('掉進坑洞了，要跳躍才能離開。');
    const route = (enemies: Enemy[]) =>
      this.nextStep(here, goal, (cell) => !this.looksSafe(...cell) || enemies.some((e) => this.holds(e, cell)), { beside, detour: this.level.fatalTraps?.some(t => this.revealed.has(t.cell.join()) && !this.spent.has(t.cell.join())) });
    const to = route(others);
    if (!to) {
      if (!route([])) this.giveUp('前面有障礙，走不過去。');
      if (!route(others.filter((e) => !e.step))) this.giveUp('前面有其他敵人擋住，走不過去。');
    }
    // 路上的敵人正在移動，等它走完再判斷
    if (!to || (target && cellsOfStep(here, to).some((cell) => this.holds(target, cell)))) { this.pause(); return; }
    // 斜走沿用側面的圖
    if (to[0] !== here[0]) hero.facing = to[0] > here[0] ? 'right' : 'left';
    else hero.facing = to[1] > here[1] ? 'down' : 'up';
    this.walkTo(to, 'walk');
  }

  /** 依面向往前跳兩格 */
  jumpForward(line = 0): void {
    const [dx, dy] = DELTA[this.hero.facing];
    this.jump('jumpForward', this.hero.x + dx * 2, this.hero.y + dy * 2, line);
  }

  /** 跳到指定座標，水平加垂直 1～3 格，消耗魔力 */
  jumpPosition(x: number, y: number, line = 0): void {
    this.jump('jumpPosition', x, y, line);
  }

  /** 原地跳躍，離地較久 */
  jumpHere(line = 0): void {
    this.jump('jumpHere', this.hero.x, this.hero.y, line);
  }

  /** 不合規則的跳躍一律提示錯誤，勇者留在原地，不花時間也不扣血。跳進坑洞、陷阱或荊棘則照樣跳，落地時扣血 */
  private jump(command: keyof typeof JUMPS, x: number, y: number, line: number): void {
    const { shoes, needs, airTicks, mana } = JUMPS[command];
    if (!this.gear.shoes || !shoes.includes(this.gear.shoes)) throw new CommandError(`要穿上${needs}，才能使用 hero.${command}()。`);
    const from = { x: this.hero.x, y: this.hero.y };
    const target = { x, y };
    if (command === 'jumpPosition') {
      const distance = this.distance(target);
      if (distance === 0) throw new CommandError('這裡就是你站的位置，請指定別的格子。');
      if (distance > JUMP_RANGE) throw new CommandError(`最遠只能跳 ${JUMP_RANGE} 格（橫的加直的），(${x}, ${y}) 離你 ${distance} 格。`);
    }
    if (command !== 'jumpHere') {
      if (!this.isLineClear(target, (cx, cy) => this.isWall(cx, cy))) throw new CommandError('前面有太高的障礙物，跳不過去。');
      if (!this.isLineClear(target, (cx, cy) => this.hasEnemy(cx, cy))) throw new CommandError('前面有敵人擋住，跳不過去。');
      if (this.terrainAt(x, y).enter === 'block') throw new CommandError(`(${x}, ${y}) 不能站，請換一個落點。`);
    }

    this.begin(line, command, command === 'jumpPosition' ? [x, y] : []);
    if (this.hero.mana! < mana) { this.fizzle(`魔力不夠，跳過去要 ${mana}`); return; }
    if (command !== 'jumpHere') this.leavePlatform();
    this.hero.mana! -= mana;
    if (command === 'jumpPosition') this.hero.facing = this.directionTo(target);
    this.hero.action = 'jump';
    this.landing = [x, y];
    // 原地跳會落回同一格：不再扣血，也離不開坑洞
    const stays = x === from.x && y === from.y;
    if (stays && this.trapped) this.hero.say = '原地跳離不開坑洞，要往別的格子跳';
    const intoPit = this.terrainAt(x, y).enter === 'hold';
    const total = JUMP_CROUCH_TICKS + airTicks + JUMP_LAND_TICKS;
    for (let i = 1; i <= total; i++) {
      const air = i - JUMP_CROUCH_TICKS;
      if (air <= 0) this.hero.jumpPose = round(((i - 1) / JUMP_CROUCH_TICKS) * 2);
      else if (air <= airTicks) {
        const t = air / (airTicks + 1);
        this.hero.x = round(from.x + (x - from.x) * t);
        this.hero.y = round(from.y + (y - from.y) * t);
        this.hero.height = round(JUMP_HEIGHT * 4 * t * (1 - t));
        this.hero.jumpPose = round(2 + ((air - 1) / airTicks) * 3);
      } else {
        this.hero.x = x;
        this.hero.y = y;
        const landed = air - airTicks;
        this.hero.height = intoPit ? round((-PIT_DEPTH * landed) / JUMP_LAND_TICKS) : 0;
        if (landed === 1 && !stays) this.enter(x, y);
        this.hero.jumpPose = round(5 + ((air - airTicks - 1) / JUMP_LAND_TICKS) * 2);
      }
      if (i === total) { this.hero.action = 'idle'; this.hero.jumpPose = 0; this.hero.say = null; this.landing = null; }
      this.advance();
    }
    if (!stays) this.land(x, y);
  }

  /** 舉盾等待攻擊；擋下後停頓半回合，回傳是否擋下。沒有攻擊時，舉盾一段時間後放下 */
  shieldBlock(line = 0): boolean {
    if (!this.gear.shield) throw new CommandError('要拿著盾，才能使用 hero.shieldBlock()。');
    this.begin(line, 'shieldBlock', []);
    return this.guard();
  }

  private guard(): boolean {
    this.hero.action = 'block';
    for (let i = 1; i <= BLOCK_RAISE_TICKS + BLOCK_HOLD_TICKS; i++) {
      const raised = i > BLOCK_RAISE_TICKS;
      this.guarding = raised;
      this.advance();
      if (this.guarding === raised) continue;
      // 擋下攻擊時，strike 會把 guarding 設回 false
      this.hero.action = 'stagger';
      for (let j = 1; j <= BLOCK_STAGGER_TICKS; j++) {
        if (j === BLOCK_STAGGER_TICKS) this.hero.action = 'idle';
        this.advance();
      }
      return true;
    }
    this.guarding = false;
    this.hero.action = 'idle';
    return false;
  }

  /** 原地等待指定的回合數，須為 0.5 的倍數；等待時站在地面，仍會被打中 */
  wait(turns: number, line = 0): void {
    if (!(turns > 0) || !Number.isInteger(turns * 2)) throw new CommandError('等待的回合數要大於 0，而且是 0.5 的倍數，例如 0.5、1、1.5。');
    this.begin(line, 'wait', [turns]);
    for (let i = 0; i < turns * TURN_TICKS; i++) this.advance();
  }

  say(text: string, line = 0): void {
    this.begin(line, 'say', [text]);
    this.hero.say = text.slice(0, 80);
    this.hero.action = 'say';
    for (let i = 1; i <= SAY_TICKS; i++) {
      if (i === SAY_TICKS) {
        this.hero.say = null;
        this.hero.action = 'idle';
        this.answer(text.trim());
      }
      this.advance();
    }
  }

  /** 人物聽完密語：說對了就過關，否則回一句話，程式照常繼續 */
  private answer(words: string): void {
    const { npc, win } = this.level;
    if (!npc || typeof win !== 'object') return;
    const near = this.distance(npc) <= 1;
    if (near && words === win.say) this.admitted = true;
    else this.events.push({ kind: 'reply', from: [npc.x, npc.y], to: [npc.x, npc.y], text: near ? win.wrong : win.far });
  }

  private begin(line: number, name: string, args: unknown[]): void {
    if (this.outcome !== 'running') throw new WorldEndedError(this.outcome);
    this.commands.push({ tick: this.tick, line, name, args });
    if (this.hero.unseen && REVEALING.has(name)) this.showUp();
  }

  private advance(): void {
    // 敵人的第一個決定；之後都在半回合的整點決定
    if (this.tick === 0) for (const enemy of this.enemies) this.decide(enemy);
    this.tick++;
    for (const [state, until] of this.noteUntil) if (this.tick >= until) state.note = null;
    if (this.riding) this.ride(this.riding);
    if (this.hero.boosted) this.boost();
    if (this.hero.unseen && this.tick >= this.unseenUntil) this.showUp();
    this.shots = this.shots.filter((shot) => this.flies(shot));
    if (!this.fatalFall) for (const enemy of this.enemies) this.updateEnemy(enemy);
    if(this.level.guardedChest && !this.warnedLock && this.hero.x===this.level.goal.x && this.hero.y===this.level.goal.y && this.enemies.some(e=>e.state.health>0)){
      this.warnedLock=true;
      this.bubble(cellOf(this.hero),this.level.guardedChest);
    }
    if (this.fatalFall) {
      if (this.tick - this.fellAt! >= DROP_TICKS) {
        this.hero.health = 0;
        this.outcome = 'lost';
      }
    } else if (this.hero.health <= 0) {
      this.hero.action = 'dead';
      this.outcome = 'lost';
    } else if (this.fellAt !== null) {
      if (this.tick - this.fellAt >= DROP_TICKS) this.outcome = 'fell';
    } else if (this.tick >= this.level.timeLimitSeconds * TICKS_PER_SECOND) {
      this.outcome = 'timeUp';
    } else if (
      typeof this.level.win === 'object' ? this.admitted :
      (this.level.win === 'defeat' || (this.hero.x === this.level.goal.x && this.hero.y === this.level.goal.y)) &&
      (this.level.win === 'reach' || this.enemies.every((e) => e.state.health <= 0))
    ) {
      this.outcome = 'won';
      const { gearChest, gearOpened, goal, npc } = this.level;
      const { x, y } = npc ?? goal;
      if ((gearChest || npc) && !gearOpened) this.events.push({ kind: 'gear', from: [x, y], to: [x, y] });
    }
    this.record();
    if (this.outcome !== 'running') throw new WorldEndedError(this.outcome);
  }

  /** 跟著腳下的石台移動 */
  private ride(platform: Platform): void {
    const { x, y, rest } = this.platformNow(platform);
    const { hero } = this;
    if (rest) { [hero.x, hero.y] = rest; delete hero.ride; }
    else hero.ride = [round(x - hero.x), round(y - hero.y)];
  }

  /** 這一次出招是蓄力重擊 */
  private isCharged({ charge, strikes }: Enemy): boolean {
    return charge !== null && strikes >= charge.after;
  }

  /**
   * 敵人：巡邏或追擊 → 勇者相鄰時預備 → 出招 →（被閃過則露出破綻）→ 休息。一旦開始預備就會打完，途中不移動。
   * 只在半回合的整點決定下一步，因此敵人的每個動作都對齊半回合。
   */
  private updateEnemy(enemy: Enemy): void {
    const { state } = enemy;
    if (state.health <= 0) return;
    if(state.unseen && this.tick >= enemy.duel!.until) this.revealDuelist(enemy,false);
    if (state.action === 'frozen') {
      if (this.tick < enemy.frozenUntil) return;
      // 解凍後從頭開始，凍住前的預備不算
      state.action = enemy.step ? 'walk' : 'idle';
      enemy.cooldown = 0;
    }
    enemy.elapsed++;
    if (enemy.cooldown > 0) enemy.cooldown--;
    if (state.action === 'prepare' || state.action === 'charge') {
      if (enemy.elapsed < (this.isCharged(enemy) ? CHARGE : enemy.speed).prepareTicks) return;
      state.action = 'attack';
      enemy.elapsed = 0;
      enemy.resolved = enemy.dodged = false;
      if (enemy.bow) this.shoot(enemy, enemy.bow.range);
    }
    if (state.action === 'attack' && (enemy.bow ? this.holdBow(enemy) : this.strike(enemy))) return;
    if (state.action === 'opening') {
      if (enemy.elapsed < OPENING_TICKS) return;
      this.rest(enemy);
    }
    if (enemy.step) this.walkStep(enemy);
    if (!enemy.step && this.springTrap(enemy)) return;
    if (this.tick % HALF_TURN === 0 && !enemy.step) this.decide(enemy);
  }

  /** 沒有在出招或走路時，決定接下來做什麼 */
  private decide(enemy: Enemy): void {
    const { state, patrol } = enemy;
    if (this.duelStep(enemy)) return;
    if (enemy.bow && this.decideArcher(enemy, enemy.bow.range)) return;
    if (!enemy.bow && !this.hero.unseen && this.distance(state) <= MELEE_RANGE) {
      if (enemy.hunt) { enemy.hunt.mode = 'chase'; enemy.hunt.lastSeen = cellOf(this.hero); }
      this.faceTo(state, cellOf(this.hero));
      // 等勇者站定才開始預備，走到敵人旁邊的程式才來得及看到並反應
      const settled = Number.isInteger(this.hero.x) && Number.isInteger(this.hero.y) && this.hero.height <= 0;
      state.action = enemy.cooldown > 0 || !settled ? 'idle' : this.isCharged(enemy) ? 'charge' : 'prepare';
      if(state.action==='prepare') this.revealDuelist(enemy,true);
      enemy.elapsed = 0;
      return; // 貼近勇者時停下來
    }
    if (enemy.hunt) { this.updateHunt(enemy, enemy.hunt); return; }
    state.action = 'idle';
    if (patrol.length < 2) return;
    if (sameCell(cellOf(state), patrol[enemy.next]!)) enemy.next = (enemy.next + 1) % patrol.length;
    this.startStep(enemy, patrol[enemy.next]!, { detour: true });
  }

  /** 拿弓的敵人看得到勇者時：休息先退一格，有射擊線就預備，沒有就去找位置。看不到或還沒回神時傳回 false，照一般追擊處理 */
  private decideArcher(enemy: Enemy, range: number): boolean {
    const { state, hunt } = enemy;
    if (!this.isSpotted(state) || (hunt && (hunt.mode !== 'chase' || hunt.alert > 0))) return false;
    const hero = cellOf(this.hero);
    if (hunt) hunt.lastSeen = hero;
    this.faceTo(state, hero);
    state.action = 'idle';
    if (enemy.cooldown > 0) {
      if (hunt && !enemy.retreated) this.retreat(enemy);
      enemy.retreated = true;
      return true;
    }
    const aim = this.lineOfFire(cellOf(state), hero, range);
    // 和近戰一樣，等勇者站定才開始預備
    if (aim) {
      if (Number.isInteger(this.hero.x) && Number.isInteger(this.hero.y) && this.hero.height <= 0) {
        enemy.aim = aim;
        enemy.elapsed = 0;
        state.action = 'prepare';
      }
    } else if (hunt) this.seekLine(enemy, hero, range);
    return true;
  }

  /** 從 from 射得到 to 時傳回方向：同排或同列、在射程內、中間沒有牆 */
  private lineOfFire(from: Cell, to: Cell, range: number): Direction | null {
    const distance = gridDistance(from, to);
    const aim = (Object.keys(DELTA) as Direction[]).find((d) => sameCell([from[0] + DELTA[d][0] * distance, from[1] + DELTA[d][1] * distance], to));
    if (!aim || distance === 0 || distance > range) return null;
    for (let i = 1; i < distance; i++) if (this.isWall(from[0] + DELTA[aim][0] * i, from[1] + DELTA[aim][1] * i)) return null;
    return aim;
  }

  /** 敵人不能走進的格子 */
  private blocksEnemy(cell: Cell): boolean {
    return !this.isSafe(...cell) || this.isFull(cell) || occupies(this.hero, cell) || (this.landing !== null && sameCell(this.landing, cell));
  }

  /** 往遠離勇者的方向退一格；正後方走不了，就改走旁邊能拉開距離的格子，都不行就留在原地 */
  private retreat(enemy: Enemy): void {
    const [from, hero] = [cellOf(enemy.state), cellOf(this.hero)];
    const away = this.directionTo(enemy.state);
    const to = [away, ...(Object.keys(DELTA) as Direction[]).filter((d) => d !== away)]
      .map((d): Cell => [from[0] + DELTA[d][0], from[1] + DELTA[d][1]])
      .find((cell) => gridDistance(cell, hero) > gridDistance(from, hero) && !this.blocksEnemy(cell) && !this.hasEnemy(...cell));
    if (!to) return;
    enemy.step = { from, to, ticks: 0, total: stepTicks(from, to) };
    enemy.state.action = 'walk';
  }

  /** 走一格去最快到得了的射擊位置；一樣快時選離勇者較遠的 */
  private seekLine(enemy: Enemy, hero: Cell, range: number): void {
    const queue: { cell: Cell; cost: number; first: Cell | null }[] = [{ cell: cellOf(enemy.state), cost: 0, first: null }];
    const done = new Set<string>();
    while (queue.length > 0) {
      queue.sort((a, b) => a.cost - b.cost || gridDistance(b.cell, hero) - gridDistance(a.cell, hero));
      const { cell, cost, first } = queue.shift()!;
      if (done.has(cell.join())) continue;
      done.add(cell.join());
      if (first && this.lineOfFire(cell, hero, range)) {
        enemy.step = { from: cellOf(enemy.state), to: first, ticks: 0, total: stepTicks(cellOf(enemy.state), first) };
        enemy.state.action = 'walk';
        this.faceTo(enemy.state, first);
        return;
      }
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
        const next: Cell = [cell[0] + dx, cell[1] + dy];
        if ((dx === 0 && dy === 0) || cellsOfStep(cell, next).some((c) => this.blocksEnemy(c))) continue;
        queue.push({ cell: next, cost: cost + stepTicks(cell, next), first: first ?? next });
      }
    }
  }

  /** 朝瞄準的方向放箭；箭會一直飛到射程盡頭或牆邊 */
  private shoot(enemy: Enemy, range: number): void {
    const from = cellOf(enemy.state);
    const [dx, dy] = DELTA[enemy.aim];
    const path: Cell[] = [];
    for (let i = 1; i <= range && !this.isWall(from[0] + dx * i, from[1] + dy * i); i++) path.push([from[0] + dx * i, from[1] + dy * i]);
    enemy.retreated = false;
    if (!path.length) return;
    const event: WorldEvent = { kind: 'arrow', from, to: path.at(-1)!, ticks: flightTicks(path.length), by: enemy.state.id };
    this.events.push(event);
    this.shots.push({ enemy, path, direction: enemy.aim, passed: 0, dodged: false, event });
  }

  /** 射完後站著收弓，回傳是否還在收 */
  private holdBow(enemy: Enemy): boolean {
    if (enemy.elapsed < STRIKE_TICKS) return true;
    this.rest(enemy);
    return false;
  }

  /** 箭飛一刻，回傳是否還在飛。打中地面上的勇者就停下；跳起來時從腳下飛過 */
  private flies(shot: Shot): boolean {
    const { path, enemy, event } = shot;
    const hero = cellOf(this.hero);
    for (const cell of path.slice(shot.passed, shot.passed + FLIGHT_SPEED)) {
      shot.passed++;
      if (!sameCell(cell, hero)) continue;
      if (this.hero.height > 0) { shot.dodged = true; continue; }
      // 箭停在打中的地方
      event.to = cell;
      event.ticks = flightTicks(shot.passed);
      const back = (Object.keys(DELTA) as Direction[]).find((d) => DELTA[d][0] === -DELTA[shot.direction][0] && DELTA[d][1] === -DELTA[shot.direction][1])!;
      // 盾要朝向箭來的方向才擋得住
      if (this.hero.facing === back && (this.guarding || this.blocked?.tick === this.tick)) {
        this.guarding = false;
        this.blocked = { tick: this.tick, direction: back };
        this.showNote(this.hero, '擋下');
      } else this.hurt(this.hero, Math.max(1, enemy.state.attack - this.hero.defense));
      return false;
    }
    if (shot.passed < path.length) return true;
    if (shot.dodged) {
      this.showNote(this.hero, 'MISS');
      if (enemy.state.health > 0 && enemy.state.action === 'attack') { enemy.state.action = 'opening'; enemy.elapsed = 0; }
    }
    return false;
  }

  /** 看到勇者先愣一下再追；看不到時走到最後看見的位置，仍找不到就回原位 */
  private updateHunt(enemy: Enemy, hunt: Hunt): void {
    const { state } = enemy;
    const seen = this.isSpotted(state);
    if (seen) {
      if (hunt.mode !== 'chase') { hunt.mode = 'chase'; hunt.alert = ALERT_TICKS / HALF_TURN; }
      hunt.lastSeen = cellOf(this.hero);
      this.faceTo(state, hunt.lastSeen);
    }
    if (hunt.alert > 0) { hunt.alert--; state.action = 'alert'; return; }
    state.action = 'idle';
    const here = cellOf(state);
    if (hunt.mode === 'chase' && !seen && sameCell(here, hunt.lastSeen)) hunt.mode = 'return';
    if (hunt.mode === 'return' && sameCell(here, hunt.home)) hunt.mode = 'guard';
    if (hunt.mode === 'guard') return;
    // 看得到勇者時只走最短的路，被擋住就停在原地；看不到時才繞路去找或走回原位
    const goal = hunt.mode === 'chase' ? hunt.lastSeen : hunt.home;
    // 勇者可能站過敵人不肯踩的障礙，這時找到旁邊為止
    const reachable = this.isSafe(...goal);
    const moved = this.startStep(enemy, goal, seen ? { beside: true } : { beside: !reachable, detour: true });
    if (!moved && !seen && !reachable) hunt.mode = 'return';
  }

  private faceTo(state: EntityState, [x]: Cell): void {
    if (x !== Math.round(state.x)) state.facing = x > state.x ? 'right' : 'left';
  }

  /** 敵人往目標走一格，回傳是否走得動；不會走進障礙、勇者、跳躍落點或站滿敵人的格子 */
  private startStep(enemy: Enemy, goal: Cell, options: RouteOptions): boolean {
    const from = cellOf(enemy.state);
    const to = this.nextStep(from, goal, (cell) => this.blocksEnemy(cell), options);
    if (!to) return false;
    enemy.step = { from, to, ticks: 0, total: stepTicks(from, to) };
    enemy.state.action = 'walk';
    this.faceTo(enemy.state, to);
    return true;
  }

  /** 踩到勇者放的陷阱；回傳敵人是否因此倒下 */
  private springTrap(enemy: Enemy): boolean {
    const cell = cellOf(enemy.state);
    if (!this.traps.delete(cell.join())) return false;
    this.events.push({ kind: 'sprung', from: cell, to: cell });
    this.wound(enemy, SKILLS.trap.damage);
    return !isPresent(enemy.state);
  }

  private walkStep(enemy: Enemy): void {
    const step = enemy.step!;
    const t = ++step.ticks / step.total;
    enemy.state.x = round(step.from[0] + (step.to[0] - step.from[0]) * t);
    enemy.state.y = round(step.from[1] + (step.to[1] - step.from[1]) * t);
    if (t >= 1) enemy.step = null;
  }

  /**
   * 最快走到目標的下一格，可以斜走；走不到傳回 null。
   * 一般情況每一步都要更靠近目標，不繞遠路。
   */
  private nextStep(from: Cell, goal: Cell, blocked: (cell: Cell) => boolean, { beside = false, detour = false }: RouteOptions): Cell | null {
    const queue: { cell: Cell; cost: number; first: Cell | null }[] = [{ cell: from, cost: 0, first: null }];
    const done = new Set<string>();
    const isDiagonal = (cell: Cell | null) => Number(cell !== null && gridDistance(from, cell) === 2);
    while (queue.length > 0) {
      // 一樣快時，先選最後和目標同一列的（出手時面向左右），再選先斜走的
      queue.sort((a, b) => a.cost - b.cost || Math.abs(a.cell[1] - goal[1]) - Math.abs(b.cell[1] - goal[1]) || isDiagonal(b.first) - isDiagonal(a.first));
      const { cell, cost, first } = queue.shift()!;
      if (done.has(cell.join())) continue;
      done.add(cell.join());
      if (beside ? gridDistance(cell, goal) === 1 : sameCell(cell, goal)) return first;
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
        if (dx === 0 && dy === 0) continue;
        const closer = (d: number, axis: 0 | 1) => d === 0 || d === Math.sign(goal[axis] - cell[axis]);
        if (!detour && !(closer(dx, 0) && closer(dy, 1))) continue;
        const next: Cell = [cell[0] + dx, cell[1] + dy];
        if (cellsOfStep(cell, next).some(blocked)) continue;
        queue.push({ cell: next, cost: cost + stepTicks(cell, next), first: first ?? next });
      }
    }
    return null;
  }

  /** 出招後的一刻，回傳是否還在出招。有效期間勇者在相鄰格的地面上就會被打中，一次出招最多打中一次。 */
  private strike(enemy: Enemy): boolean {
    const { state, activeTicks, elapsed } = enemy;
    if (elapsed < activeTicks && !enemy.resolved && !this.hero.unseen && this.distance(state) <= MELEE_RANGE) {
      if (this.hero.height > 0) enemy.dodged = true;
      else {
        enemy.resolved = true;
        const direction = this.directionTo(state);
        if (this.guarding || (this.blocked?.tick === this.tick && this.blocked.direction === direction)) {
          this.guarding = false;
          this.blocked = { tick: this.tick, direction };
          this.hero.facing = direction;
          this.showNote(this.hero, '擋下');
        } else {
          const d=enemy.duel;
          const power=d?.ambush ? this.dataOf(state.id)!.smoke!.damage : state.attack;
          this.hurt(this.hero,this.isCharged(enemy) ? enemy.charge!.damage : Math.max(1,power-this.hero.defense));
          if(d && !d.taunted){d.taunted=true;this.bubble(cellOf(state),this.dataOf(state.id)!.smoke!.hit);}
        }
      }
    }
    // 只有被跳起閃過才露出破綻；勇者走開而打空不算。瞬間攻擊當場露出破綻，持續攻擊則等打完
    if (enemy.dodged && !enemy.resolved && (activeTicks === 1 || elapsed >= activeTicks)) {
      this.showNote(this.hero, 'MISS');
      state.action = 'opening';
      enemy.elapsed = 0;
      return true;
    }
    if (elapsed < STRIKE_TICKS) return true;
    this.rest(enemy);
    return false;
  }

  private rest(enemy: Enemy): void {
    const charged = this.isCharged(enemy);
    if(enemy.duel?.active){enemy.duel.back=true;enemy.duel.ambush=false;}
    enemy.state.action = 'idle';
    enemy.cooldown = (charged ? CHARGE : enemy.speed).restTicks;
    enemy.strikes = charged ? 0 : enemy.strikes + 1;
  }

  private hurt(state: EntityState, damage: number): void {
    state.health = Math.max(0, state.health - damage);
    if (state === this.hero) this.wounded = true;
    this.showNote(state, `-${damage}`);
    const { drop, dropItem } = this.dataOf(state.id) ?? {};
    if (drop && state.health === 0 && !this.level.takenDrops?.includes(state.id)) this.events.push({ kind: 'drop', from: cellOf(state), to: cellOf(state), gold: drop, ...(dropItem && { item: dropItem }) });
  }

  private showNote(state: EntityState, text: string): void {
    state.note = text;
    this.noteUntil.set(state, this.tick + NOTE_TICKS);
  }

  private record(): void {
    const changed: EntityState[] = [];
    for (const state of [this.hero, ...this.enemies.map((e) => e.state)]) {
      const key = JSON.stringify(state);
      if (this.lastSeen.get(state.id) !== key) {
        this.lastSeen.set(state.id, key);
        changed.push({ ...state });
      }
    }
    if (changed.length > 0 || this.justSpent || this.events.length > 0) {
      this.frames.push({ tick: this.tick, changed, ...(this.justSpent && { spent: this.justSpent }), ...(this.events.length > 0 && { events: this.events }) });
    }
    this.justSpent = null;
    this.events = [];
  }
}

/** 只憑指令紀錄重新模擬，可用來重播或核對背景執行環境回報的結果 */
export function replay(level: LevelData, commands: CommandRecord[], gear: Partial<Gear> = {}): World {
  const world = new World(level, gear);
  for (const c of commands) {
    try {
      if (c.name === 'move') world.move(c.args[0] as Direction, c.line);
      else if (c.name === 'lookAt') world.lookAt(c.args[0] as string, c.line);
      else if (c.name === 'attack') world.attack(c.args[0] as string, c.line);
      else if (c.name === 'shootArrow') world.shootArrow(c.args[0] as string, c.line);
      else if (c.name === 'openChest') world.openChest(c.args[0] as string, c.line);
      else if (c.name === 'usePotion') world.usePotion(c.args[0] as string, c.line);
      else if (c.name === 'useItem') world.useItem(c.args[0] as string, c.line);
      else if (c.name === 'castSkill') world.castSkill(c.args[0] as string, c.args[1] as string | Cell | null, c.line, (c.args[2] as Spell | undefined) ?? null);
      else if (c.name === 'jumpForward') world.jumpForward(c.line);
      else if (c.name === 'jumpPosition') world.jumpPosition(c.args[0] as number, c.args[1] as number, c.line);
      else if (c.name === 'jumpHere') world.jumpHere(c.line);
      else if (c.name === 'shieldBlock') world.shieldBlock(c.line);
      else if (c.name === 'wait') world.wait(c.args[0] as number, c.line);
      else if (c.name === 'say') world.say(c.args[0] as string, c.line);
    } catch (e) {
      // 走到一半才發現走不過去的攻擊，重播時也會提示同樣的錯誤，之後照常繼續
      if (!(e instanceof WorldEndedError || e instanceof CommandError)) throw e;
    }
  }
  return world;
}
