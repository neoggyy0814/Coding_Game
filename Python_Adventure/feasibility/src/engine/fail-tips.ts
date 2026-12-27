/** 倒下時依打法給的提示。只看播放紀錄，不影響遊戲結果。 */
import type { Frame, LevelData } from './world.ts';

/**
 * 有大隻敵人（關卡檔的 big）的關卡：
 * 從沒打到小隻的，或大隻的倒下前沒打過小隻的，提示先清小隻（bigFirst）；其餘提示不要輪流打（spread）。
 */
export function defeatTip({ enemies, failTips }: LevelData, frames: Frame[]): string | undefined {
  if (!failTips?.bigFirst && !failTips?.spread) return undefined;
  const big = new Set(enemies.filter((e) => e.big).map((e) => e.id));
  const health = new Map(enemies.map((e) => [e.id, e.health]));
  let bigDown = false;
  for (const { changed } of frames) {
    for (const e of changed) {
      const before = health.get(e.id);
      if (before === undefined || e.health >= before) continue;
      if (!big.has(e.id)) return bigDown ? failTips.bigFirst : failTips.spread;
      health.set(e.id, e.health);
      bigDown ||= e.health <= 0;
    }
  }
  return failTips.bigFirst;
}

/** 倒下時的提示：先是共用的一句，下面加上場職業的一句；有好幾句就每次倒下換一句。提示頁只有勇者看得到，其他人靠這裡 */
export function lostTips({ defeatHint, failTips, byJob }: LevelData, job: string, times: number, owns: (item: string) => boolean): string[] {
  const shared = defeatHint ?? failTips?.lost?.[times > 1 ? 1 : 0];
  const { having, moreHints } = byJob?.[job] ?? {};
  const own = having && owns(having.item) ? having.moreHints : moreHints;
  return [shared, own?.[(times - 1) % own.length]].filter((tip) => tip !== undefined);
}
