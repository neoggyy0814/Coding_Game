/** 編輯器自動完成使用的指令表。名稱須與 student_runtime.py 一致，由自動檢測核對。名稱為測試用，尚未定案。 */
export interface Command {
  name: string;
  detail: string;
  /** 完成後填入的括號內容；| 為游標位置，沒有 | 時游標停在最後 */
  call: string;
}

export const HERO_COMMANDS: Command[] = [
  { name: 'moveRight', detail: '往右走，可填格數', call: '()' },
  { name: 'moveLeft', detail: '往左走，可填格數', call: '()' },
  { name: 'moveUp', detail: '往上走，可填格數', call: '()' },
  { name: 'moveDown', detail: '往下走，可填格數', call: '()' },
  { name: 'lookAt', detail: '原地轉向，填方向或敵人', call: '(|)' },
  { name: 'waitMoment', detail: '原地等待，可填回合數', call: '()' },
  { name: 'jumpForward', detail: '普通鞋：往前跳兩格', call: '()' },
  { name: 'jumpPosition', detail: '升級鞋：跳到座標 x, y', call: '(|)' },
  { name: 'jumpHere', detail: '特殊鞋：原地跳，閃避較久', call: '()' },
  { name: 'shieldBlock', detail: '盾：舉盾擋下攻擊', call: '()' },
  { name: 'sayWords', detail: '說出一段文字', call: '("|")' },
  { name: 'attackEnemy', detail: '走到敵人旁邊，攻擊一次', call: '(|)' },
  { name: 'findNearest', detail: '找最近的敵人', call: '()' },
  { name: 'distanceTo', detail: '與目標的距離', call: '(|)' },
];

export const DIRECTIONS: [string, string][] = [['"right"', '右邊'], ['"left"', '左邊'], ['"up"', '上面'], ['"down"', '下面']];
export const HERO_PROPERTIES: [string, string][] = [['x', '勇者的橫向位置'], ['y', '勇者的縱向位置'], ['health', '勇者的生命']];
export const ENEMY_PROPERTIES: [string, string][] = [['x', '敵人的橫向位置'], ['y', '敵人的縱向位置'], ['health', '敵人的生命'], ['name', '敵人的名字'], ['preparing', '敵人是否正要出招']];

export const PYTHON_WORDS: [string, string][] = [
  ['if', '如果'], ['elif', '否則如果'], ['else', '否則'], ['for', '重複固定次數'], ['while', '條件成立就重複'], ['in', '在…之中'],
  ['and', '而且'], ['or', '或者'], ['not', '不是'], ['True', '真'], ['False', '假'], ['None', '沒有東西'],
  ['break', '跳出迴圈'], ['continue', '直接進行下一輪'], ['def', '定義函式'], ['return', '傳回結果'],
  ['print', '顯示內容'], ['range', '產生一串數字'], ['len', '長度'],
];

/** 代表字母的位置：每個指令名稱都有一個大寫字母（使用者 2026-12-23 要求） */
export function keyIndex(name: string): number {
  return name.search(/[A-Z]/);
}
