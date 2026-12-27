/**
 * 觀察過的敵人：滑鼠移上（觸控點一下、鍵盤選取）時，在旁邊顯示名字、數值與寫法。
 * 位置由 Stage 每次畫完後提供，因此鏡頭拉近、暫停與拖曳播放條時都一致。
 */
import type { FoeBox, StageEntity } from '../render/stage.ts';

/** 卡片與敵人、舞台邊緣的距離（介面像素） */
const GAP = 8;
/** 滑鼠離開敵人後，卡片多留一下，才來得及移到卡片上 */
const LINGER_MS = 350;
const ROWS: [name: string, code: string, value: (e: StageEntity) => string][] = [
  ['生命', 'enemy.health', (e) => `${e.health}/${e.maxHealth}`],
  ['攻擊', 'enemy.attack', (e) => String(e.attack)],
  ['防禦', 'enemy.defense', (e) => String(e.defense)],
  ['位置 x', 'enemy.x', (e) => String(Math.round(e.x))],
  ['位置 y', 'enemy.y', (e) => String(Math.round(e.y))],
];

const setText = (element: Element, text: string) => { if (element.textContent !== text) element.textContent = text; };

export class FoeCard {
  private readonly stage: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  /** 蓋在敵人身上的透明按鈕，供點選與鍵盤操作 */
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly card = document.createElement('div');
  private readonly head: HTMLTableRowElement;
  private readonly rows: HTMLTableRowElement[];
  private readonly note = document.createElement('p');
  private readonly find = document.createElement('p');
  private pointer: { x: number; y: number } | null = null;
  private hovered: string | null = null;
  private leftAt = 0;
  private pinned: string | null = null;
  private side: 'right' | 'left' = 'right';

  /** insert：把一段程式放進編輯器；播放中不能放，由呼叫端判斷 */
  constructor(stage: HTMLElement, canvas: HTMLCanvasElement, insert: (code: string) => void) {
    this.stage = stage;
    this.canvas = canvas;
    this.card.id = 'foe-card';
    this.card.hidden = true;
    this.card.setAttribute('role', 'group');
    this.card.setAttribute('aria-label', '敵人的資料');
    const table = document.createElement('table');
    this.head = table.createTHead().insertRow();
    this.head.insertCell().colSpan = 2;
    const body = table.createTBody();
    // 寫法按鈕只建立一次，數值改變時不重建
    this.rows = ROWS.map(([name, code]) => {
      const row = body.insertRow();
      row.insertCell().textContent = name;
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', `把 ${code} 放進程式`);
      button.append(Object.assign(document.createElement('code'), { textContent: code }));
      button.onclick = () => insert(code);
      row.insertCell().append(button);
      return row;
    });
    this.find.append('先用 ', Object.assign(document.createElement('code'), { textContent: 'enemy = hero.findNearest()' }), ' 找到敵人。');
    this.card.append(table, this.note, this.find);
    stage.append(this.card);

    document.addEventListener('pointermove', (e) => { this.pointer = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null; });
    document.documentElement.addEventListener('pointerleave', () => { this.pointer = null; });
    // 點別處取消固定；播放控制與編輯器除外，才能先停止、選好游標位置再放寫法
    document.addEventListener('click', (e) => {
      if (!(e.target as Element).closest('#foe-card, .foe, #player, #stop, #stop-here, #editor')) this.pinned = null;
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || this.card.hidden) return;
      const back = this.card.contains(document.activeElement) ? this.buttons.get(this.pinned ?? '') : null;
      this.close();
      back?.focus();
    });
  }

  close(): void {
    this.pinned = this.hovered = null;
    this.leftAt = 0;
  }

  /** 有「尋敵」時才提到它的寫法 */
  set teachesFind(on: boolean) { this.find.hidden = !on; }

  /** boxes 為目前看得到、觀察過的敵人，座標單位為畫布像素 */
  update(all: FoeBox[], entities: StageEntity[], locked: boolean, now: number): void {
    // 地圖放大後，只留看得到的部分
    const { width, height } = this.canvas;
    const boxes = all.map((b) => ({ ...b, left: Math.max(0, b.left), top: Math.max(0, b.top), right: Math.min(width, b.right), bottom: Math.min(height, b.bottom) })).filter((b) => b.right > b.left && b.bottom > b.top);
    const scale = this.canvas.clientWidth / this.canvas.width;
    this.placeButtons(boxes, scale);

    const over = this.under(boxes);
    if (over) this.hovered = over;
    if (over || this.pointerOnCard()) this.leftAt = now;
    else if (now - this.leftAt > LINGER_MS) this.hovered = null;
    const focused = boxes.find(({ id }) => this.buttons.get(id)?.matches(':focus-visible'))?.id;

    const anchor = [this.pinned, over, this.hovered, focused].map((id) => boxes.find((b) => b.id === id)).find((b) => b);
    const opening = this.card.hidden;
    this.card.hidden = !anchor;
    if (!anchor) return;
    this.card.classList.toggle('pinned', anchor.id === this.pinned);
    const byId = new Map(entities.map((e) => [e.id, e]));
    const cellOf = ({ id }: FoeBox) => { const e = byId.get(id)!; return `${Math.round(e.x)},${Math.round(e.y)}`; };
    const group = boxes.filter((b) => cellOf(b) === cellOf(anchor));
    this.fill(group.map((b) => byId.get(b.id)!), locked);
    const hero = entities.find((e) => e.kind === 'hero')!;
    this.placeCard(group, scale, opening || !locked ? (hero.x > byId.get(anchor.id)!.x ? 'left' : 'right') : this.side);
  }

  private placeButtons(boxes: FoeBox[], scale: number): void {
    for (const [id, button] of this.buttons) if (!boxes.some((b) => b.id === id)) button.hidden = true;
    for (const { id, name, left, top, right, bottom } of boxes) {
      let button = this.buttons.get(id);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'foe';
        button.onclick = (e) => {
          this.pinned = this.pinned === id ? null : id;
          if (!this.pinned) { this.hovered = null; this.pointer = null; } // 再點一次就收起，滑鼠移動後才會再出現
          else if (e.detail === 0) { // 用鍵盤打開時，接著就能選寫法
            this.card.hidden = false;
            this.card.querySelector('button')!.focus();
          }
        };
        this.buttons.set(id, button);
        this.card.before(button);
      }
      button.hidden = false;
      const label = `${name}的資料`;
      if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', String(this.pinned === id));
      Object.assign(button.style, { left: `${left * scale}px`, top: `${top * scale}px`, width: `${(right - left) * scale}px`, height: `${(bottom - top) * scale}px` });
    }
  }

  /** 滑鼠所在的敵人；重疊時取最前面的。敵人自己走到滑鼠底下也算 */
  private under(boxes: FoeBox[]): string | null {
    if (!this.pointer) return null;
    const rect = this.canvas.getBoundingClientRect();
    const [x, y] = [((this.pointer.x - rect.left) / rect.width) * this.canvas.width, ((this.pointer.y - rect.top) / rect.height) * this.canvas.height];
    if (x < 0 || y < 0 || x > this.canvas.width || y > this.canvas.height || this.pointerOnCard()) return null;
    return boxes.findLast((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)?.id ?? null;
  }

  private pointerOnCard(): boolean {
    if (!this.pointer || this.card.hidden) return false;
    const rect = this.card.getBoundingClientRect();
    return this.pointer.x >= rect.left && this.pointer.x <= rect.right && this.pointer.y >= rect.top && this.pointer.y <= rect.bottom;
  }

  /** 每個敵人一欄，寫法共用同一列 */
  private fill(foes: StageEntity[], locked: boolean): void {
    const fit = (row: HTMLTableRowElement, fixed: number, tag: 'th' | 'td') => {
      while (row.cells.length > fixed + foes.length) row.deleteCell(-1);
      while (row.cells.length < fixed + foes.length) row.append(document.createElement(tag));
    };
    this.card.classList.toggle('many', foes.length > 2);
    fit(this.head, 1, 'th');
    foes.forEach((e, i) => setText(this.head.cells[i + 1]!, e.name));
    this.rows.forEach((row, r) => {
      fit(row, 2, 'td');
      foes.forEach((e, i) => setText(row.cells[i + 2]!, ROWS[r]![2](e)));
      row.querySelector('button')!.setAttribute('aria-disabled', String(locked));
    });
    setText(this.note, locked ? '播放時不能改程式，先按「停止」。' : '點一下寫法，就會放進程式裡。');
  }

  /** 放在敵人左邊或右邊：優先放在離勇者較遠的那一側；播放中只要放得下就不換邊，才不會跳來跳去 */
  private placeCard(group: FoeBox[], scale: number, prefer: 'right' | 'left'): void {
    this.side = prefer;
    const [left, right] = [Math.min(...group.map((b) => b.left)) * scale, Math.max(...group.map((b) => b.right)) * scale];
    const middle = ((Math.min(...group.map((b) => b.top)) + Math.max(...group.map((b) => b.bottom))) / 2) * scale;
    const { offsetWidth: width, offsetHeight: height } = this.card;
    const [stageWidth, stageHeight] = [this.stage.clientWidth, this.stage.clientHeight];
    const room = { right: stageWidth - right, left };
    if (room[this.side] < width + GAP * 2) this.side = room.right >= room.left ? 'right' : 'left';
    const x = this.side === 'right' ? right + GAP : left - GAP - width;
    this.card.style.left = `${Math.max(GAP, Math.min(stageWidth - width - GAP, x))}px`;
    this.card.style.top = `${Math.max(GAP, Math.min(stageHeight - height - GAP, middle - height / 2))}px`;
  }
}
