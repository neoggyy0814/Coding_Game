/** 技能設定。mana 為消耗魔力，cast 為施法回合數，cooldown 為施放完成後要等幾回合才能再用。數值集中在這裡調整。 */
export interface SkillRule {
  name: string;
  /** 裝備後才能使用的道具；職業技能則為職業名稱 */
  item?: string;
  job?: string;
  /** 在劇情裡學會的招式：還沒學會時這樣說，不說要哪個職業 */
  untaught?: true;
  mana: number;
  cast: number;
  cooldown: number;
  /** 施法中被打中也不會中斷 */
  steady?: boolean;
  /** 先走到敵人旁邊才出招，出招時敵人已經離開就打不到 */
  melee?: boolean;
  /** 只打得到直線幾格內，逐格往前 */
  reach?: number;
  /** 固定傷害，不扣防禦 */
  damage?: number;
  /** 近戰招式：傷害是近戰攻擊再加這麼多 */
  bonus?: number;
  /** 可以指定的目標；沒有就是對自己施放 */
  target?: ('enemy' | 'cell')[];
  /** 指定座標時最遠幾格；沒有就是看得到的距離 */
  range?: number;
  /** 編輯器與技能清單的說明、寫法 */
  text: string;
  usage: string;
}

/** 照明、探知、觀察的冷卻依「一般技能 3 回合」，其餘為使用者 2026-12-24 裁決 */
export const SKILLS = {
  freeze: { name: '冰凍', item: '冰凍卷軸', mana: 20, cast: 1, cooldown: 2, damage: 10, target: ['enemy', 'cell'], text: '魔法傷害 10，不受武器影響。敵人 2 回合不能行動。指定座標 x, y 會打中整格的敵人。', usage: '"freeze", enemy' },
  lightning: { name: '閃電', item: '閃電卷軸', mana: 30, cast: 1.5, cooldown: 3, damage: 80, target: ['enemy', 'cell'], text: '魔法傷害 80，不受武器影響。指定座標 x, y 會打中整格的敵人。', usage: '"lightning", enemy' },
  shield: { name: '護盾', item: '護盾卷軸', mana: 5, cast: 0, cooldown: 1, text: '張開護盾，擋下一次攻擊。', usage: '"shield"' },
  teleport: { name: '傳送', item: '傳送卷軸', mana: 50, cast: 3, cooldown: 5, target: ['cell'], range: 5, text: '瞬間移動到 5 格內的座標。', usage: '"teleport", x, y' },
  light: { name: '照明', item: '照明術', mana: 10, cast: 0.5, cooldown: 3, text: '照亮腳下 6 格內的迷霧。', usage: '"light"' },
  detect: { name: '探知', item: '探知術', mana: 10, cast: 0.5, cooldown: 3, text: '找出整張地圖隱藏的陷阱、寶箱和錢袋。', usage: '"detect"' },
  inspect: { name: '觀察', item: '近視眼鏡或神秘眼鏡', mana: 0, cast: 0.5, cooldown: 3, target: ['enemy'], text: '顯示敵人的名字；滑鼠移到敵人身上，看生命、攻擊、防禦和位置。', usage: '"inspect", enemy' },
  warcry: { name: '戰吼', job: '戰士', mana: 5, cast: 0.5, cooldown: 3, steady: true, text: '5 回合內近戰攻擊加一半。', usage: '"warcry"' },
  holyslash: { name: '聖光斬', job: '學會招式的勇者', untaught: true, mana: 5, cast: 0.5, cooldown: 3, steady: true, melee: true, bonus: 20, target: ['enemy'], text: '走到敵人旁邊，用聖光斬下去。傷害是近戰攻擊加 20，不扣防禦。', usage: '"holyslash", enemy' },
  lightwave: { name: '聖光波', item: '聖劍', mana: 5, cast: 0.5, cooldown: 3, steady: true, reach: 2, bonus: 10, target: ['enemy'], text: '打中面前 2 格內所有的敵人，傷害是近戰攻擊加 10，不扣防禦。', usage: '"lightwave", enemy' },
  whirlwind: { name: '迴旋斬', item: '裂地巨斧', mana: 5, cast: 0.5, cooldown: 3, steady: true, bonus: 10, text: '揮一圈，打中身邊 8 格的敵人，傷害是近戰攻擊加 10。', usage: '"whirlwind"' },
  multishot: { name: '連射', item: '獵風長弓', mana: 5, cast: 1, cooldown: 1, steady: true, target: ['enemy'], text: '一次射兩個敵人，每箭的傷害看遠程攻擊。要裝備箭。', usage: '"multishot", enemy' },
  stealth: { name: '忍足', item: '影牙匕首', mana: 10, cast: 0.5, cooldown: 8, steady: true, text: '5 回合內敵人找不到你，也不會踩到陷阱。自己攻擊、施法或開寶箱，就會現身。', usage: '"stealth"' },
  empower: { name: '增強', item: '聖力卷軸', mana: 10, cast: 0.5, cooldown: 5, steady: true, text: '5 回合內近戰攻擊加 10、防禦加 3。', usage: '"empower"' },
  fireball: { name: '火球', job: '魔法師', mana: 10, cast: 1, cooldown: 1, damage: 20, target: ['enemy', 'cell'], text: '魔法傷害 20，不受武器影響。路上碰到敵人就停。指定座標 x, y 會打中整格的敵人。', usage: '"fireball", enemy' },
  trap: { name: '設置', job: '弓箭手', mana: 5, cast: 2, cooldown: 3, damage: 20, text: '在腳下放陷阱，敵人踩到固定受傷 20，不受武器影響。', usage: '"trap"' },
  disarm: { name: '解除', job: '盜賊', mana: 10, cast: 2, cooldown: 3, text: '解除面前的陷阱，或不用鑰匙打開寶箱。', usage: '"disarm"' },
  heal: { name: '恢復', job: '僧侶', mana: 10, cast: 1, cooldown: 3, text: '恢復自己 50 點生命。', usage: '"heal"' },
} satisfies Record<string, SkillRule>;
export type SkillId = keyof typeof SKILLS;

/** 藥水：stat 為恢復的項目，amount 為恢復多少，cast 為喝的回合數。價格與上限在 items.json */
export const POTIONS = {
  health: { name: '生命藥水', stat: '生命', amount: 50, cast: 1 },
  mana: { name: '魔力藥水', stat: '魔力', amount: 30, cast: 1 },
} as const;
export type PotionId = keyof typeof POTIONS;
/** 消耗品；smoke 為煙霧彈，沒寫就是沒有 */
export type Potions = Record<PotionId, number> & { smoke?: number };
/** 煙霧彈：丟的回合數，以及敵人找不到上場的人幾回合 */
export const SMOKE_BOMB = { name: '煙霧彈', cast: 0.5, turns: 2, text: '敵人 2 回合內找不到你。自己攻擊、射箭、施法或開寶箱，就會現身。' } as const;

/** 冰凍讓敵人停幾回合 */
export const FREEZE_TURNS = 2;
/** 戰吼的效果持續幾回合、攻擊變成幾倍 */
export const WARCRY = { turns: 5, rate: 1.5 };
/** 忍足讓敵人幾回合找不到人，也不觸發陷阱 */
export const STEALTH_TURNS = 5;
/** 增強的效果持續幾回合、近戰攻擊與防禦各加多少；再放一次只重新計時 */
export const EMPOWER = { turns: 5, attack: 10, defense: 3 };
/** 恢復多少生命 */
export const HEAL = 50;
/** 照明的範圍，水平加垂直格數 */
export const LIGHT_RANGE = 6;
