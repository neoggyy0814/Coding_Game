/** 村莊的地點、道路與對話規則；不含畫面。內容全部來自 map/village.json。 */
import type { Line } from '../engine/world.ts';

export type Point = [x: number, y: number];
export interface Gift { item: string; text: string; code: string }
/**
 * 走到地點後要做的事；when、unless 為完成過或沒完成過的事件。
 * ask：說完 say 後讓玩家選擇，選 no 只說 refused，不記事件；gold：說完後得到的金幣，title 為畫面標題。
 */
export interface Rule {
  when?: string; unless?: string; say?: Line[]; ask?: { yes: string; no: string; refused: Line[] };
  extraLine?: {when:string;line:Line}; gift?: Gift; gold?: { levelName?:string; amount: number; title: string; note: string }; event?: string; after?: Line[]; open?: 'shop' | 'tavern' | 'hunt' | 'level' | 'map';
  /** open 為 level 時進入哪一關 */
  level?: string;
  /** 談完後，符合條件時自動進入的關卡 */
  then?: string;
  /** say 說到第幾句時，誰走到哪裡 */
  moves?: Record<string, { place: string; at: Point }>;
  /** 說完 say 問這個人要不要一起走；不管答案都記下 event，refused 為拒絕後說的話 */
  invite?: { job: string; refused: Line[] };
  /** 說完 say 接著說國王的碎碎念 */
  grumble?: true;
  /** 談國王的請託；有 say 時說完再談 */
  quests?: true;
  /** 廚娘把閃電卷軸交給魔法師，見 ui/lightning.ts */
  lesson?: true;
  /** 說一句情報或閒聊，內容在 data/villagers.json */
  chat?: string;
  /** 和已經加入的人談換人上場 */
  person?: string;
}
export interface Place {
  id: string; name: string;
  /** 沒有圖的地點只有名牌與可以點的範圍 */
  image?: string;
  /** 用動作圖畫的人物 */
  actor?: string;
  /** 名牌前的小圖示 */
  icon?: string;
  /** 底部中央的位置與寬度 */
  at: Point; width: number;
  /** 勇者走到哪一個路點 */
  point: string;
  /** 可以點的範圍：左、上、寬、高；沒寫時就是圖的範圍 */
  hit?: [number, number, number, number];
  /** 完成這個事件前畫面變灰；有 before 時改站在那裡，不能點 */
  needs?: string;
  before?: Point;
  /** 完成這個事件後才出現 */
  appears?: string;
  /** 名牌往上移多少像素，避免蓋住勇者 */
  lift?: number;
  rules: Rule[];
}
export interface VillageData {
  background: string;
  start: string;
  /** 剛進來時面向哪裡；沒寫的朝右 */
  facing?: 'up' | 'right';
  arrival?: { event: string; say: Line[] };
  speakers: Record<string, { name: string; face?: string }>;
  /** 右側的提示，由上往下找第一條符合的；place 為要發亮的地點 */
  goals: { when?: string; unless?: string; text: string; reminder?: string; place?: string }[];
  points: Record<string, Point>;
  paths: [string, string][];
  places: Place[];
  /** 疊在人物前後的景物 */
  overlays?: { image: string; at: Point; width: number }[];
  /** after：過了哪一關、完成哪個事件才上架；later 為還沒上架時店員說的話 */
  shelves: { after?: string; later?: string; goods: string[] }[];
}

/** 查得出完成過哪些事件 */
export type Done = Pick<ReadonlySet<string>, 'has'>;

/** 第一條符合目前事件的規則 */
export const pick = <T extends { when?: string; unless?: string }>(rules: T[], events: Done): T | undefined =>
  rules.find(({ when, unless }) => (!when || events.has(when)) && (!unless || !events.has(unless)));

/** 上架的商品；某些職業專用的，等其中一個加入才看得到。jobsOf 為可以用的職業，誰都能用的消耗品不填 */
export const stockOnShelves = ({ shelves }: VillageData, cleared: Done, members: readonly string[], jobsOf: (id: string) => readonly string[] | undefined): Set<string> =>
  new Set(shelves.flatMap(({ after, goods }) => (!after || cleared.has(after) ? goods : [])).filter((id) => jobsOf(id)?.some((job) => members.includes(job)) ?? true));

/** 還有商品沒上架時，店員說的話 */
export const laterOnShelves = ({ shelves }: VillageData, cleared: Done): string | undefined => shelves.find(({ after, later }) => later && after && !cleared.has(after))?.later;

const distance = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(ax - bx, ay - by);

/** 沿著道路走：在兩個路點之間改變目標時，從最近的一端轉彎，不會離開道路 */
export class Walker {
  private readonly data: VillageData;
  at: Point;
  /** 站著的路點，或正在走的兩端 */
  private ends: string[];
  private route: string[] = [];

  constructor(data: VillageData) {
    this.data = data;
    this.at = data.points[data.start]!;
    this.ends = [data.start];
  }

  get walking(): boolean { return this.route.length > 0; }

  goTo(target: string): void {
    const { points, paths } = this.data;
    let best: { length: number; path: string[] } | null = null;
    const visit = (id: string, length: number, path: string[]) => {
      if (id === target) { if (!best || length < best.length) best = { length, path }; return; }
      for (const pair of paths) {
        const next = pair[0] === id ? pair[1] : pair[1] === id ? pair[0] : null;
        if (next && !path.includes(next)) visit(next, length + distance(points[id]!, points[next]!), [...path, next]);
      }
    };
    for (const end of this.ends) visit(end, distance(this.at, points[end]!), [end]);
    if (!best) throw new Error(`村莊的路走不到「${target}」`);
    this.route = (best as { path: string[] }).path;
    if (distance(this.at, points[this.route[0]!]!) < 0.01) this.settle();
  }

  /** 到達下一個路點 */
  private settle(): void {
    const reached = this.route.shift()!;
    this.at = this.data.points[reached]!;
    this.ends = this.route.length ? [reached, this.route[0]!] : [reached];
  }

  /** 往前走 length，回傳這一步的方向；已經到了就是 null */
  step(length: number): Point | null {
    let heading: Point | null = null;
    while (this.route.length && length > 0) {
      const target = this.data.points[this.route[0]!]!;
      const left = distance(this.at, target);
      heading = [target[0] - this.at[0], target[1] - this.at[1]];
      if (left <= length) { length -= left; this.settle(); continue; }
      this.at = [this.at[0] + (heading[0] * length) / left, this.at[1] + (heading[1] * length) / left];
      length = 0;
    }
    return heading;
  }
}

export function followUp({then}: Rule, done: Done): string | undefined {
  if (!then || done.has('won-'+then)) return;
  if (then === 'v1-chief' && (!done.has('village-left') || done.has('owns-glasses_near'))) return;
  return then;
}
