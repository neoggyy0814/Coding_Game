/** 「盜賊之路」：魔法塔旁的地下室，六關依序開放，只有盜賊能上場。進度就是盜賊過了哪幾關。 */
export const THIEF_ROAD = {
  levels: 6,
  /** 別的職業來的時候 */
  others: '這裡的鎖只有盜賊會開。換盜賊上場吧！',
  /** 盜賊還沒加入 */
  missing: '這裡的鎖只有盜賊會開。盜賊在村莊的酒館等你。',
  about: '魔法塔旁邊的地下室，裡面有好多機關。',
  done: '六關都完成了。點數字可以再玩一次。',
};
export const roadLevel = (stage: number) => `v1-thief-${stage}`;
/** 盜賊之路的第幾關；不是的話為 0 */
export const stageOf = (levelId: string): number => Number(/^v1-thief-([1-6])$/.exec(levelId)?.[1] ?? 0);
/** 接下來要玩第幾關；都過了為 null */
export function nextStage(cleared: ReadonlySet<string>): number | null {
  for (let n = 1; n <= THIEF_ROAD.levels; n++) if (!cleared.has(roadLevel(n))) return n;
  return null;
}
