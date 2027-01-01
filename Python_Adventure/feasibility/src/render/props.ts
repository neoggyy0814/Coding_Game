import type { Cell, LevelData } from '../engine/world.ts';

/** 款式資料，見 assets/props/props.json */
export interface PropInfo { image: string; width: number; opened?: string; look?: string; height?: number }
/** 沒有背景圖時的地形；沒有圖的由程式畫 */
const TERRAIN = ['wall', 'thorns', 'trap', 'ownTrap', 'pit'] as const;
export type Terrain = typeof TERRAIN[number];
/** 只有少數關卡用到的 */
type Extra = 'niche' | 'nicheTower' | 'piggy' | 'platform' | 'lamp';
export type PropsInfo = { chest: PropInfo[]; gearChest: PropInfo[]; spikedWall: PropInfo[] } & Partial<Record<Terrain | Extra, PropInfo[]>>;

export interface Prop { image: CanvasImageSource; opened: CanvasImageSource; width: number; height?: number; look?: string }
export type Props = { chest: Prop[]; gearChest: Prop[]; spikedWall: Prop[] } & Partial<Record<Terrain | Extra, Prop[]>>;

/** 物件落地的高度在圖中由上往下的比例，與 tools/make-props.mjs 相同 */
export const GROUND = 244 / 256;

/** 由關卡與座標算出的固定數字 */
function hash(text: string): number {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.codePointAt(0)!, 16777619);
  value = Math.imul(value ^ (value >>> 15), 0x85ebca6b);
  return (value ^ (value >>> 13)) >>> 0;
}

/**
 * 每一格用第幾款。同一關每次相同；左邊與上面已經用過的款式盡量避開，相鄰的才不會重複；
 * 其餘優先用出現最少次的款式，數量少時也看得到變化。
 * looks 為各款的外觀分類，分類相同的（看起來相近）也盡量避開。只影響外觀，不使用遊戲的亂數。
 */
export function pickVariants(levelId: string, cells: Cell[], count: number, looks: (string | undefined)[] = []): number[] {
  const alike = (a: number, b: number | undefined) => b !== undefined && (a === b || (looks[a] !== undefined && looks[a] === looks[b]));
  const picked = new Map<string, number>();
  const used = Array<number>(count).fill(0);
  for (const [x, y] of [...cells].sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
    const near = [picked.get(`${x - 1},${y}`), picked.get(`${x},${y - 1}`)];
    const start = hash(`${levelId}:${x},${y}`) % count;
    const order = Array.from({ length: count }, (_, i) => (start + i) % count).sort((a, b) => used[a]! - used[b]!);
    const variant = order.find((variant) => !near.some((n) => alike(variant, n))) ?? order.find((variant) => !near.includes(variant)) ?? order.find((variant) => variant !== near[0]) ?? start;
    used[variant]!++;
    picked.set(`${x},${y}`, variant);
  }
  return cells.map(([x, y]) => picked.get(`${x},${y}`)!);
}

/** 只留圖檔存在的款式：先登記、圖還沒放進來時略過，不會去下載不存在的檔案 */
export function availableProps(list: PropInfo[], urls: Record<string, string>): PropInfo[] {
  const found = list.filter(({ image }) => urls[image]);
  if (!found.length) throw new Error(`找不到圖片「${list.map(({ image }) => image).join('、')}」`);
  return found;
}

/** 這一關會畫到哪幾種物件；bare 為沒有背景圖，牆也要用物件畫。會放陷阱的人上場時，另外載入 ownTrap */
export function kindsIn({ tiles, chests, gearChest, hiddenTraps, fatalTraps, platforms, lamps }: LevelData, bare: boolean): (keyof PropsInfo)[] {
  const has = (cell: string) => tiles.some((row) => row.includes(cell));
  return [
    ...(chests?.some((c) => !c.look) ? ['chest'] as const : []), ...(chests?.some((c) => c.look === 'piggy') ? ['piggy'] as const : []), ...(platforms ? ['platform'] as const : []), ...(lamps ? ['lamp'] as const : []), ...(chests?.some((c) => c.niche === true) ? ['niche'] as const : []), ...(chests?.some((c) => c.niche === 'tower') ? ['nicheTower'] as const : []), ...(gearChest ? ['gearChest'] as const : []), ...(has('!') ? ['spikedWall'] as const : []),
    ...(bare ? ['wall'] as const : []), ...(has('*') ? ['thorns'] as const : []), ...(has('^') || hiddenTraps || fatalTraps ? ['trap'] as const : []), ...(has('o') || fatalTraps ? ['pit'] as const : []),
  ];
}

/** 載入這幾種物件；沒有列出的留空，畫面會改用程式畫或不畫 */
export async function loadProps(info: PropsInfo, kinds: (keyof PropsInfo)[], urls: Record<string, string>, load: (name: string) => Promise<ImageBitmap>): Promise<Partial<Props>> {
  const all = (list: PropInfo[]) => Promise.all(list.map(async ({ image: name, width, height, opened, look }) => {
    const image = await load(name);
    return { image, opened: opened && urls[opened] ? await load(opened) : image, width, height, look };
  }));
  const lists = await Promise.all(kinds.map(async (kind) => {
    const list = info[kind] ?? [];
    // 地形沒有圖時由程式畫；寶箱與刺牆一定要有圖
    return [kind, await all((TERRAIN as readonly string[]).includes(kind) ? list.filter(({ image }) => urls[image]) : availableProps(list, urls))] as const;
  }));
  return Object.fromEntries(lists.filter(([, list]) => list.length));
}
