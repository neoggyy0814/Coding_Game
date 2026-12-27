/** 往魔法塔的路口擋路的衛兵：聽國王講過魔法塔才讓路。內容在 map/guard.json。 */
import data from '../../map/guard.json' with { type: 'json' };
import type { Line } from '../engine/world.ts';

export const GUARD = data as unknown as {
  /** 聽過這個才讓路 */
  heard: string;
  /** 問過衛兵、衛兵已經讓路的事件 */
  met: string; passed: string;
  first: Line[]; again: Line[]; yes: string; no: string; pass: Line[];
};
