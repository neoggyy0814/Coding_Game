/** 「逐格」播放：由已算好的紀錄推出勇者每個動作結束的時間，不影響模擬。 */
import type { CommandRecord, Frame } from './world.ts';

/**
 * 每個動作結束的時間，最後一項一定是 endTick。
 * 一個動作是一個不走路的指令（揮劍、等待、施法…），或走過的一格；一次走好幾格、走近敵人再出手都會逐格停。
 */
export function stepEnds(frames: Frame[], commands: Pick<CommandRecord, 'tick'>[], totalTicks: number, endTick: number): number[] {
  const ends = new Set(commands.map((c) => c.tick));
  let last = '';
  for (const { tick, changed } of frames) {
    const hero = changed.find((e) => e.kind === 'hero');
    // 跳躍途中經過的格子不算；撞到東西彈回原本的格子也不算
    if (!hero || hero.height !== 0 || !Number.isInteger(hero.x) || !Number.isInteger(hero.y)) continue;
    const cell = `${hero.x},${hero.y}`;
    if (last && cell !== last) ends.add(tick);
    last = cell;
  }
  return [...[...ends].filter((tick) => tick > 0 && tick < totalTicks).sort((a, b) => a - b), endTick];
}
