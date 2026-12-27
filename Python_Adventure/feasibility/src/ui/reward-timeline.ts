/** 過關畫面的時間表與動作曲線。全部由「開始後幾秒」算出，跳到任何時間都能直接畫，不累積狀態。 */

/** 過關後先停一下，看清楚勇者站在終點 */
const LEAD = 0.7;
const TITLE = 0.5;
/** 兩張卡片隔多久；張數多時縮短，全程仍在 4 秒左右 */
const STEP = 0.42;
const MAX_CARDS_SECONDS = 1.7;
/** 卡片彈出後多久落定 */
export const LAND = 0.2;
export const COUNT = 0.65;
/** 金幣分幾批到達總數，為總數開始跑動後的秒數 */
export const BATCHES = [0.13, 0.3, 0.47];

export interface RewardPlan {
  title: number;
  /** 每張卡片開始彈出的時間 */
  cards: number[];
  /** 金幣總數開始跑動；沒有得到金幣時為 null */
  total: number | null;
  buttons: number;
  end: number;
}

export function planReward(cards: number, addsGold: boolean): RewardPlan {
  const first = LEAD + TITLE;
  const step = Math.min(STEP, MAX_CARDS_SECONDS / Math.max(1, cards));
  const starts = Array.from({ length: cards }, (_, i) => first + i * step);
  const shown = (starts.at(-1) ?? first) + LAND + 0.25;
  // 第一張金幣卡的數字跑完，才輪到總數
  const total = addsGold ? Math.max(shown, first + LAND + COUNT + 0.1) : null;
  const buttons = total === null ? shown : total + COUNT + 0.15;
  return { title: LEAD, cards: starts, total, buttons, end: buttons + 0.3 };
}

const clamp = (t: number) => Math.min(1, Math.max(0, t));

/** 彈出：放大超過再回彈，最後停在 1 */
export function pop(seconds: number, size = 1): number {
  if (seconds <= 0) return 0;
  if (seconds < LAND) return clamp(seconds / LAND) ** 0.7 * (1 + 0.22 * size);
  const after = seconds - LAND;
  return 1 + 0.22 * size * Math.exp(-after * 11) * Math.cos(after * 22);
}

/** 標題由大縮小彈入 */
export function slam(seconds: number): number {
  if (seconds <= 0) return 0;
  return seconds < LAND ? 2.4 - 1.5 * (seconds / LAND) ** 2 : 1 - 0.1 * Math.exp(-(seconds - LAND) * 10) * Math.cos((seconds - LAND) * 24);
}

/** 輕彈一下再回到原來大小 */
export const bump = (seconds: number, size = 0.18) => (seconds <= 0 || seconds > 0.35 ? 1 : 1 + size * Math.sin((seconds / 0.35) * Math.PI));

/** 由 from 跑到 to，先快後慢 */
export function countUp(seconds: number, from: number, to: number): number {
  const t = clamp(seconds / COUNT);
  return Math.round(from + (to - from) * (1 - (1 - t) ** 2));
}
