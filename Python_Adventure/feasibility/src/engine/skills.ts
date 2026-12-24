/** 技能設定。mana 為消耗魔力，cast 為施法回合數，cooldown 為施放完成後要等幾回合才能再用。數值集中在這裡調整。 */
export interface SkillRule {
  name: string;
  /** 裝備後才能使用的道具；職業技能則為職業名稱 */
  item?: string;
  job?: string;
  mana: number;
  cast: number;
  cooldown: number;
  /** 施法中被打中也不會中斷 */
  steady?: boolean;
  /** 固定傷害，不扣防禦 */
  damage?: number;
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
  freeze: { name: '冰凍', item: '冰凍卷軸', mana: 20, cast: 1, cooldown: 2, damage: 10, target: ['enemy', 'cell'], text: '傷害 10，敵人 2 回合不能行動。指定座標 x, y 會打中整格的敵人。', usage: '"freeze", enemy' },
  lightning: { name: '閃電', item: '閃電卷軸', mana: 30, cast: 1.5, cooldown: 3, damage: 50, target: ['enemy', 'cell'], text: '傷害 50。指定座標 x, y 會打中整格的敵人。', usage: '"lightning", enemy' },
  shield: { name: '護盾', item: '護盾卷軸', mana: 5, cast: 0, cooldown: 1, text: '張開護盾，擋下一次攻擊。', usage: '"shield"' },
  teleport: { name: '傳送', item: '傳送卷軸', mana: 50, cast: 3, cooldown: 5, target: ['cell'], range: 5, text: '瞬間移動到 5 格內的座標。', usage: '"teleport", x, y' },
  light: { name: '照明', item: '照明術', mana: 10, cast: 0.5, cooldown: 3, text: '照亮腳下 6 格內的迷霧。', usage: '"light"' },
  detect: { name: '探知', item: '探知術', mana: 5, cast: 0.5, cooldown: 3, text: '找出整張地圖的陷阱。', usage: '"detect"' },
  inspect: { name: '觀察', item: '近視眼鏡或神秘眼鏡', mana: 0, cast: 0.5, cooldown: 3, target: ['enemy'], text: '顯示敵人的位置、生命、攻擊和防禦。', usage: '"inspect", enemy' },
  warcry: { name: '戰吼', job: '戰士', mana: 5, cast: 0.5, cooldown: 3, steady: true, text: '5 回合內近戰攻擊加一半。', usage: '"warcry"' },
  fireball: { name: '火球', job: '魔法師', mana: 10, cast: 1, cooldown: 1, damage: 20, target: ['enemy', 'cell'], text: '傷害 20，路上碰到敵人就停。指定座標 x, y 會打中整格的敵人。', usage: '"fireball", enemy' },
  trap: { name: '設置', job: '弓箭手', mana: 5, cast: 2, cooldown: 3, damage: 20, text: '在腳下放陷阱，敵人踩到受傷 20。', usage: '"trap"' },
  disarm: { name: '解除', job: '盜賊', mana: 10, cast: 2, cooldown: 3, text: '解除面前的陷阱，或不用鑰匙打開寶箱。', usage: '"disarm"' },
  heal: { name: '恢復', job: '僧侶', mana: 10, cast: 1, cooldown: 3, text: '恢復自己 50 點生命。', usage: '"heal"' },
} satisfies Record<string, SkillRule>;
export type SkillId = keyof typeof SKILLS;

/** 冰凍讓敵人停幾回合 */
export const FREEZE_TURNS = 2;
/** 戰吼的效果持續幾回合、攻擊變成幾倍 */
export const WARCRY = { turns: 5, rate: 1.5 };
/** 恢復多少生命 */
export const HEAL = 50;
/** 照明的範圍，水平加垂直格數 */
export const LIGHT_RANGE = 6;
