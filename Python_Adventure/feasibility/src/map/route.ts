/**
 * 世界地圖的關卡與道路。內容全部來自 map/world-map.json：
 * 插入關卡時只要新增節點並改前一個節點的 next，位置與編號會自動重算。
 */
export interface MapNodeData {
  /** 節點自己的代號，與編號無關，插入關卡後不會改變 */
  id: string;
  name: string;
  /** 名牌放在左邊，避免被前面的村莊擋住 */
  nameLeft?: boolean;
  /** 離道路中線的距離，負值在左 */
  x: number;
  /** 往前可以走到的節點 */
  next: string[];
  /** 離前一個節點幾段路；沒寫的是 1 */
  gap?: number;
  /** 尚未製作的關卡沒有 levelId */
  levelId?: string;
  /** 不是關卡的地點，例如村莊：不編號，也不算在通關裡 */
  place?: 'village' | 'castle' | 'hunt' | 'quest' | 'mage' | 'cellar' | 'guard';
  /** 發生這個事件以後，改站在哪裡 */
  moved?: { event: string; x: number; ahead: number };
  /** 名牌放在下面，和旁邊的關卡擠在一起時用 */
  nameBelow?: boolean;
  /** 請託的名牌放在上面，不蓋住前排 */
  nameAbove?: boolean;
  /** 發生這個事件以後，地圖上才看得到 */
  appears?: string;
  /** 地圖下方的說明 */
  about?: string;
  /** 在另一個節點的旁邊，和它同樣遠，中間不畫路；沒有開放時不顯示 */
  beside?: string;
  /** 比 beside 的節點再往前幾段路 */
  ahead?: number;
  /** 過了哪一關才開放；沒寫的隨時可以進去 */
  opensAfter?: string;
  /** 還要完成村莊的這個事件才開放 */
  needs?: string;
  /** 還沒完成 needs 時的說明；沒寫的是去找村長 */
  needsText?: string;
  /** 岔路是哪一條；兩條路的編號相同，用 A、B 區分 */
  line?: 'A' | 'B' | 'C';
  /** 不編號的關卡，只顯示名稱；後面的編號照舊接下去 */
  unnumbered?: boolean;
  /** 節點後方的大型景物；x 為離節點的距離，row 為在節點後面幾段路，沒寫的用 LANDMARK */
  landmark?: { kind: string; x: number; width?: number; row?: number; /** 捲到離節點幾段路時收起來，讓位給請託的關卡；請託還沒出現時不收 */ yields?: number };
}

/** 大型景物的寬度，以及在節點後面幾段路 */
export const LANDMARK = { width: 600, row: 0.75 };

/** row：離起點幾段路；order：依遠近與資料順序排出的編號，從 1 開始；不是關卡的地點為 0 */
export interface MapNode extends MapNodeData { row: number; order: number }
export interface Road { from: MapNode; to: MapNode }

export class WorldRoute {
  /** 依編號排列，第一個是起點 */
  readonly nodes: MapNode[];
  readonly roads: Road[];
  /** 道路最遠到第幾段；不算旁邊的節點 */
  readonly lastRow: number;

  constructor(data: MapNodeData[]) {
    const rows = new Map(data.map((n) => [n.id, 0]));
    const gaps = new Map(data.map((n) => [n.id, n.gap ?? 1]));
    if (rows.size !== data.length) throw new Error('世界地圖有重複的節點代號');
    // 反覆往前推，岔路長短不同時取較長的一邊；超過節點數仍在變動表示道路繞成圈
    for (let changed = true, rounds = 0; changed; rounds++) {
      if (rounds > data.length) throw new Error('世界地圖的道路繞成圈');
      changed = false;
      for (const n of data) for (const id of n.next) {
        if (!rows.has(id)) throw new Error(`世界地圖的「${n.id}」連到不存在的節點「${id}」`);
        const row = rows.get(n.id)! + gaps.get(id)!;
        if (rows.get(id)! < row) { rows.set(id, row); changed = true; }
      }
    }
    this.lastRow = Math.max(...rows.values());
    for (const { id, beside, ahead = 0 } of data) if (beside !== undefined) {
      if (!rows.has(beside)) throw new Error(`世界地圖的「${id}」在不存在的節點「${beside}」旁邊`);
      rows.set(id, rows.get(beside)! + ahead);
    }
    this.nodes = data.map((n) => ({ ...n, row: rows.get(n.id)!, order: 0 })).sort((a, b) => a.row - b.row);
    this.nodes.filter((n) => !n.place && !n.line).forEach((n, i) => { n.order = i + 1; });
    this.roads = this.nodes.flatMap((from) => from.next.map((id) => ({ from, to: this.node(id) })));
    // 岔路接著前一關的編號；節點已依遠近排好，前一關一定先算過
    for (const n of this.nodes) if (n.line) {
      if(n.beside){ n.order=this.node(n.beside).order; continue; }
      let before = this.previous(n);
      while (before?.place || before?.unnumbered) before = this.previous(before);
      n.order = (before?.order ?? 0) + (n.unnumbered ? 0.5 : 1); // 不編號的排在前後兩關中間
    }
  }

  /** 「第八關」「第九關 A」 */
  titleOf({ order, line, unnumbered, name }: MapNode): string { return unnumbered ? name : levelTitle(order) + (line ? ` ${line}` : ''); }

  node(id: string): MapNode { return this.nodes.find((n) => n.id === id)!; }

  ofLevel(levelId: string): MapNode | undefined { return this.nodes.find((n) => n.levelId === levelId); }

  previous(node: MapNode): MapNode | undefined { return node.beside ? this.node(node.beside) : this.roads.find((r) => r.to === node)?.from; }

  /** 沿道路由 from 走到 to 依序經過的節點，包含起點 */
  find(from: MapNode, to: MapNode): MapNode[] {
    const paths = [[from]];
    const seen = new Set([from]);
    for (const path of paths) {
      const at = path.at(-1)!;
      if (at === to) return path;
      for (const road of [...this.roads, ...this.nodes.flatMap((n) => (n.beside ? [{ from: this.node(n.beside), to: n }] : []))]) {
        const n = road.from === at ? road.to : road.to === at ? road.from : null;
        if (n && !seen.has(n)) { seen.add(n); paths.push([...path, n]); }
      }
    }
    return [from];
  }
}

/** 道路上的位置；t 為 0～1，道路以平滑曲線左右彎 */
export function roadPoint({ from, to }: Road, t: number): { x: number; row: number } {
  const bend = t * t * (3 - 2 * t);
  return { x: from.x + (to.x - from.x) * bend, row: from.row + (to.row - from.row) * t };
}

const DIGITS = '零一二三四五六七八九';
/** 第幾關的標題，由編號產生，插入關卡後自動更新；支援到九十九 */
export function levelTitle(order: number): string {
  const [tens, ones] = [Math.floor(order / 10), order % 10];
  const text = tens === 0 ? DIGITS[ones] : `${tens > 1 ? DIGITS[tens] : ''}十${ones ? DIGITS[ones] : ''}`;
  return `第${text}關`;
}
