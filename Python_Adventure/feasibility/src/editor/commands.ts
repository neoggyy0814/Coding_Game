/** 編輯器自動完成使用的指令表。名稱須與 student_runtime.py 一致，由自動檢測核對。名稱為測試用，尚未定案。 */
import type { Grant } from '../ui/loadout.ts';

export interface Command {
  name: string;
  detail: string;
  /** 完成後填入的括號內容；| 為游標位置，沒有 | 時游標停在最後 */
  call: string;
  /** 沒有這項能力時不列出；castSkill 為裝備卷軸，chest 為這一關有寶箱，而且身上有鑰匙（盜賊不用鑰匙），potion 為帶著藥水，smoke 為盜賊帶著煙霧彈 */
  needs?: Grant | 'castSkill' | 'chest' | 'potion' | 'smoke';
}

export const HERO_COMMANDS: Command[] = [
  { name: 'moveRight', detail: '往右走，可填格數', call: '()' },
  { name: 'moveLeft', detail: '往左走，可填格數', call: '()' },
  { name: 'moveUp', detail: '往上走，可填格數', call: '()' },
  { name: 'moveDown', detail: '往下走，可填格數', call: '()' },
  { name: 'lookAt', detail: '原地轉向，填方向或敵人', call: '(|)', needs: 'lookAt' },
  { name: 'waitMoment', detail: '原地等待，可填 0.5 的倍數', call: '()' },
  { name: 'jumpForward', detail: '往前跳兩格', call: '()', needs: 'jumpForward' },
  { name: 'jumpPosition', detail: '跳到座標 x, y，魔力 5', call: '(|)', needs: 'jumpPosition' },
  { name: 'jumpHere', detail: '原地跳，閃避較久', call: '()', needs: 'jumpHere' },
  { name: 'shieldBlock', detail: '舉盾擋下攻擊', call: '()', needs: 'shieldBlock' },
  { name: 'sayWords', detail: '說出一段文字', call: '("|")', needs: 'sayWords' },
  { name: 'attackEnemy', detail: '走到敵人旁邊，近戰攻擊一次', call: '(|)' },
  { name: 'findNearest', detail: '找最近的敵人', call: '()', needs: 'findNearest' },
  { name: 'distanceTo', detail: '與目標的距離', call: '(|)', needs: 'distanceTo' },
  { name: 'search', detail: '找出附近的陷阱', call: '()', needs: 'search' },
  { name: 'shootArrow', detail: '站在原地射箭', call: '(|)', needs: 'shootArrow' },
  { name: 'castSkill', detail: '施放技能，填名稱和目標', call: '("|")', needs: 'castSkill' },
  { name: 'findItem', detail: '找最近的寶箱', call: '()', needs: 'findItem' },
  { name: 'openChest', detail: '打開旁邊的寶箱，用掉一把鑰匙', call: '(|)', needs: 'chest' },
  { name: 'countKeys', detail: '還有幾把鑰匙', call: '()', needs: 'countKeys' },
  { name: 'usePotion', detail: '喝藥水，填 "health" 或 "mana"', call: '("|")', needs: 'potion' },
  { name: 'useItem', detail: '丟煙霧彈，讓敵人找不到你', call: '("smoke")', needs: 'smoke' },
  { name: 'canCast', detail: '技能現在能不能用', call: '("|")', needs: 'canCast' },
  { name: 'countDown', detail: '技能還要等幾回合', call: '("|")', needs: 'countDown' },
];

/** 這一關要列出的指令；hidden 為關卡檔裡還沒教的，steps 表示不提「可填格數」；named 為用名字指定敵人的關卡 */
export const listCommands = (hidden: string[] = [], named = false): Command[] => HERO_COMMANDS.filter(({ name }) => !hidden.includes(name))
  .map((c) => (named && c.name === 'attackEnemy' ? { ...c, detail: '走到敵人旁邊，近戰攻擊一次，填名字', call: '("|")' } : c))
  .map((c) => (hidden.includes('steps') ? { ...c, detail: c.detail.replace('，可填格數', '') } : c));

export const DIRECTIONS: [string, string][] = [['"right"', '右邊'], ['"left"', '左邊'], ['"up"', '上面'], ['"down"', '下面']];
/** 數值，不是指令，後面不加括號，也沒有代表字母 */
export const HERO_PROPERTIES: [string, string][] = [['health', '數值：勇者的生命'], ['mana', '數值：勇者的魔力'], ['attack', '數值：勇者的近戰攻擊'], ['defense', '數值：勇者的防禦'], ['x', '數值：勇者的橫向位置'], ['y', '數值：勇者的縱向位置']];
/** 敵人的座標要有「定位」才列出 */
export const LOCATE_PROPERTIES = ['x', 'y'];
export const ENEMY_PROPERTIES: [string, string][] = [['x', '敵人的橫向位置'], ['y', '敵人的縱向位置'], ['health', '敵人的生命'], ['attack', '敵人的攻擊'], ['defense', '敵人的防禦'], ['name', '敵人的名字'], ['preparing', '敵人是否正要出招']];

export const CHEST_PROPERTIES: [string, string][] = [['x', '寶箱的橫向位置'], ['y', '寶箱的縱向位置']];

/** 完成選單才套用，直接打字仍可自由輸入條件。| 是插入點。 */
export const PYTHON_TEMPLATES: Partial<Record<string, string>> = {
  while: 'while True:', if: 'if |:', elif: 'elif |:', else: 'else:',
  for: 'for i in range(|):', def: 'def |():',
  print: 'print(|)', range: 'range(|)', len: 'len(|)',
};

export const PYTHON_WORDS: [string, string][] = [
  ['if', '如果'], ['elif', '否則如果'], ['else', '否則'], ['for', '重複固定次數'], ['while', '條件成立就重複'], ['in', '在…之中'],
  ['and', '而且'], ['or', '或者'], ['not', '不是'], ['True', '真'], ['False', '假'], ['None', '沒有東西'],
  ['break', '跳出迴圈'], ['continue', '直接進行下一輪'], ['def', '定義函式'], ['return', '傳回結果'],
  ['print', '顯示內容'], ['range', '產生一串數字'], ['len', '長度'],
];

/** 要戴護手才列出的 Python 關鍵字；def 要帶著魔法書 */
export const WORD_NEEDS: Record<string, Grant> = {
  for: 'loop', while: 'loop', in: 'loop', break: 'loop', continue: 'loop', range: 'loop', if: 'if', elif: 'if', else: 'if', def: 'spell', return: 'spell',
};

/** 比較大小的符號；拿著法杖時，在 if、elif、while 的條件裡列出 */
export const COMPARISONS: [string, string][] = [['>', '大於'], ['<', '小於'], ['==', '等於，要寫兩個等號']];

/** 代表字母的位置：指令名稱裡的大寫字母（使用者 2026-12-23 要求）；search 沒有大寫，用第一個字母 */
export function keyIndex(name: string): number {
  return Math.max(0, name.search(/[A-Z]/));
}
