/**
 * 世界地圖的關卡與道路。內容全部來自 map/world-map.json：
 * 插入關卡時只要新增節點並改前一個節點的 next，位置與編號會自動重算。
 */
export interface MapNodeData {
  /** 節點自己的代號，與編號無關，插入關卡後不會改變 */
  id: string;
  name: string;
  /** 離道路中線的距離，負值在左 */
  x: number;
  /** 往前可以走到的節點 */
  next: string[];
  /** 尚未製作的關卡沒有 levelId */
  levelId?: string;
  /** 節點後方的大型景物；x 為離節點的距離 */
  landmark?: { kind: string; x: number };
}

/** row：離起點幾段路；order：依遠近與資料順序排出的編號，從 1 開始 */
export interface MapNode extends MapNodeData { row: number; order: number }
export interface Road { from: MapNode; to: MapNode }

export class WorldRoute {
  /** 依編號排列，第一個是起點 */
  readonly nodes: MapNode[];
  readonly roads: Road[];
  readonly lastRow: number;

  constructor(data: MapNodeData[]) {
    const rows = new Map(data.map((n) => [n.id, 0]));
    if (rows.size !== data.length) throw new Error('世界地圖有重複的節點代號');
    // 反覆往前推，岔路長短不同時取較長的一邊；超過節點數仍在變動表示道路繞成圈
    for (let changed = true, rounds = 0; changed; rounds++) {
      if (rounds > data.length) throw new Error('世界地圖的道路繞成圈');
      changed = false;
      for (const n of data) for (const id of n.next) {
        if (!rows.has(id)) throw new Error(`世界地圖的「${n.id}」連到不存在的節點「${id}」`);
        if (rows.get(id)! <= rows.get(n.id)!) { rows.set(id, rows.get(n.id)! + 1); changed = true; }
      }
    }
    this.nodes = data.map((n) => ({ ...n, row: rows.get(n.id)!, order: 0 })).sort((a, b) => a.row - b.row);
    this.nodes.forEach((n, i) => { n.order = i + 1; });
    this.roads = this.nodes.flatMap((from) => from.next.map((id) => ({ from, to: this.node(id) })));
    this.lastRow = this.nodes.at(-1)!.row;
  }

  node(id: string): MapNode { return this.nodes.find((n) => n.id === id)!; }

  ofLevel(levelId: string): MapNode | undefined { return this.nodes.find((n) => n.levelId === levelId); }

  previous(node: MapNode): MapNode | undefined { return this.roads.find((r) => r.to === node)?.from; }

  /** 沿道路由 from 走到 to 依序經過的節點，包含起點 */
  find(from: MapNode, to: MapNode): MapNode[] {
    const paths = [[from]];
    const seen = new Set([from]);
    for (const path of paths) {
      const at = path.at(-1)!;
      if (at === to) return path;
      for (const road of this.roads) {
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
