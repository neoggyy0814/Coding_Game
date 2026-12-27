/** 第 9C 關「討伐哥布林」：任務進度記在村莊的事件裡，跟著存檔走。數值暫定。 */
import type { LevelData } from '../engine/world.ts';

export const HUNT = { taken: 'goblin-hunt', paid: 'goblin-hunt-paid', rounds: 5, goldEach: 10 };
const LEVEL = /^v1-09c-([1-5])$/;
export const roundEvent = (round: number) => `${HUNT.taken}-${round}`;

/** 第幾次討伐的關卡；不是討伐關卡時為 0 */
export const roundOf = (levelId: string): number => Number(LEVEL.exec(levelId)?.[1] ?? 0);

/** 已經完成幾次 */
export function roundsDone(events: ReadonlySet<string>): number {
  let done = 0;
  while (done < HUNT.rounds && events.has(roundEvent(done + 1))) done++;
  return done;
}

/** 接下來要打的關卡代號；還沒承接或五次都完成了就是 null */
export function nextRound(events: ReadonlySet<string>): string | null {
  const done = roundsDone(events);
  return events.has(HUNT.taken) && done < HUNT.rounds ? `v1-09c-${done + 1}` : null;
}

export interface Bounty {
  /** 這一次第一次完成，才給金幣 */
  first: boolean;
  foes: number;
  /** 打倒數量換得的金幣 */
  gold: number;
  /** 敵人掉落的錢袋；掉錢袋的敵人不另外算數量 */
  drop: number;
}

/** 過關時結算；不是正在進行的這一次就不給。要打倒全部敵人才能過關，所以數量就是全部。回傳 null 表示不屬於任務 */
export function settleHunt(level: LevelData, events: Set<string>, purse: { gold: number }): Bounty | null {
  const round = roundOf(level.id);
  if (!round || !events.has(HUNT.taken)) return null;
  const drops = level.enemies.flatMap(({ drop }) => drop ?? []);
  const bounty = { first: nextRound(events) === level.id, foes: level.enemies.length, gold: (level.enemies.length - drops.length) * HUNT.goldEach, drop: drops.reduce((a, b) => a + b, 0) };
  if (!bounty.first && !events.has(roundEvent(round))) return null; // 還沒輪到這一次
  if (bounty.first) {
    events.add(roundEvent(round));
    purse.gold += bounty.gold + bounty.drop;
  }
  return bounty;
}
